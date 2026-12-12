import { createFlowchartModel, renderFlowchartSvg } from '../../lib/flowchart/index.js';
import { layoutGraph, routeGraph } from '../../lib/flowchart/layout/index.js';
import { nodeText } from '../../lib/flowchart/geometry.js';
import { geometryKey } from './geometry-key.js';

function repaint(snapshot, model) {
  const routed = structuredClone(snapshot);
  // Nodes and edges follow model order. Groups are sorted by nesting depth.
  routed.nodes.forEach((node, i) => {
    node.label = model.nodes[i].label;
    node.style = model.nodes[i].style;
    const text = nodeText(node);
    node.labelPosition = text.position;
    node.labelBounds = text.bounds;
  });
  const styles = new Map(model.groups.map((g) => [g.id, g.style]));
  for (const group of routed.groups) group.style = styles.get(group.id);
  routed.edges.forEach((edge, i) => {
    edge.style = model.edges[i].style;
  });
  return routed;
}

/** Keep one successful, unshifted route snapshot private to this Worker. */
export function createLayoutJobRunner(compute = routeGraph) {
  let baseline;
  let generation = 0;
  return async (data) => {
    const current = ++generation;
    let next;
    const reply = await executeJob(data, async (model, geometry) => {
      const key = geometryKey(model);
      if (key === baseline?.key) return repaint(baseline.routed, model);
      const routed = await compute(model, geometry);
      next = { key, routed: structuredClone(routed) };
      return routed;
    });
    if (next && reply?.layout && current === generation) baseline = next;
    return reply;
  };
}

export function runLayoutJob(data) {
  return executeJob(data);
}

async function executeJob(data, route) {
  if (!data?.document || !Number.isInteger(data.revision)) return null;
  try {
    const layout = await layoutGraph(createFlowchartModel(data.document), undefined, route);
    // SVG is rendered before editor-only metadata is added.
    const svg = renderFlowchartSvg(layout) + '\n';
    for (const edge of layout.edges) edge.editorKey = edge.id;
    return { revision: data.revision, layout, svg };
  } catch (error) {
    return { revision: data.revision, error: error.message, path: error.path ?? error.cause?.path };
  }
}
