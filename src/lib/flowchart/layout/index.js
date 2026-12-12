import { placeFlowNodes } from './node-placement.js';
import { createFlowchartModel } from '../model.js';
import { measureNode, opposite, nodeText } from '../geometry.js';
import { routeFlowEdge } from './loop-routing.js';
import { placeEdgeLabels } from './labels.js';
import { textSize } from '../../shared/text.js';

export class FlowchartLayoutError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'FlowchartLayoutError';
  }
}
const inflate = (r, gap) => ({
  x: r.x - gap,
  y: r.y - gap,
  width: r.width + 2 * gap,
  height: r.height + 2 * gap,
});
/** Pure, deterministic layout. Input JSON and normalized models remain untouched. */
export async function layoutFlowchart(input) {
  const model = createFlowchartModel(input);
  return layoutGraph(model);
}
/** Internal Flowchart geometry seam; the model is already validated. */
export async function layoutGraph(model, geometry = { measureNode, nodeText }, route = routeGraph) {
  try {
    return finishLayout(model, await route(model, geometry));
  } catch (error) {
    if (error instanceof FlowchartLayoutError) throw error;
    throw new FlowchartLayoutError(error.message, { cause: error });
  }
}
export async function routeGraph(model, geometry) {
  const { nodes, groups, sides, ancestors, common, vertical, forward, loopSide } = await placeFlowNodes(
    model,
    geometry,
  );
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const edges = [],
    routingInputs = new Map(),
    lanes = new Map();
  for (const edge of model.edges) {
    const a = nodeMap.get(edge.from),
      b = nodeMap.get(edge.to),
      side = sides.get(edge.id);
    if (edge.kind === 'association') {
      const note = a.type === 'note' ? a : b,
        owner = a.type === 'note' ? b : a;
      const outward = note.side ?? (vertical ? 'right' : 'bottom');
      side.from = a === owner ? outward : opposite[outward];
      side.to = b === note ? opposite[outward] : outward;
    }
    const exempt = new Set([...ancestors(a.id), ...ancestors(b.id)]),
      scope = groupMap.get(common(a.id, b.id));
    const obstacles = [...nodes, ...groups.filter((g) => !exempt.has(g.id))].map((n) => inflate(n, 5));
    for (const g of groups.filter((g) => exempt.has(g.id))) obstacles.push(inflate(g.labelBounds, 4));
    const bounds = scope
      ? {
          x: scope.x + 8,
          y: scope.y + scope.style.fontSize * 1.5 + 20,
          width: scope.width - 16,
          height: scope.height - scope.style.fontSize * 1.5 - 28,
        }
      : undefined;
    const routing = {
      edge,
      a,
      b,
      side,
      loopSide,
      auto: model.layout.loopSide === 'auto',
      vertical,
      forward,
      nodes,
      groups,
      localGroups: groups.filter((g) => !exempt.has(g.id)),
      obstacles,
      bounds,
      scope,
      lanes,
      clearance: model.layout.layerSpacing,
    };
    routingInputs.set(edge.id, routing);
    const route = routeFlowEdge(routing);
    edges.push({
      ...structuredClone(edge),
      fromSide: route.side.from,
      toSide: route.side.to,
      sections: [{ points: route.points }],
    });
  }
  const { warnings, labelBoxes } = placeEdgeLabels({
    edges,
    nodes,
    groups,
    reroute(edge, boxes) {
      const input = routingInputs.get(edge.id);
      try {
        const route = routeFlowEdge({
          ...input,
          side: { from: edge.fromSide, to: edge.toSide },
          auto: false,
          lanes: new Map(lanes),
          obstacles: [
            ...input.obstacles,
            ...boxes.map((box) => inflate(box, edge.style.strokeWidth / 2 + 4)),
          ],
        });
        const length = (points) =>
          points
            .slice(1)
            .reduce((sum, p, i) => sum + Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y), 0);
        const box = boxes.at(-1);
        if (
          length(route.points) >
          length(edge.sections[0].points) + 2 * (box.width + box.height + input.clearance)
        )
          return undefined;
        return {
          ...edge,
          fromSide: route.side.from,
          toSide: route.side.to,
          sections: [{ points: route.points }],
        };
      } catch {
        // An unsuccessful local trial must retain the valid original route.
        return undefined;
      }
    },
  });
  return { nodes, groups, edges, warnings, labelBoxes };
}

// Apply the viewport shift only after node text has been measured in routing coordinates.
function finishLayout(model, { nodes, groups, edges, warnings, labelBoxes }) {
  const all = [
    ...nodes,
    ...groups,
    ...labelBoxes,
    ...edges.flatMap((e) =>
      e.sections.flatMap((s) =>
        s.points.map((p) => {
          const half = Math.max(8, e.style.strokeWidth * 1.5);
          return { x: p.x - half, y: p.y - half, width: 2 * half, height: 2 * half };
        }),
      ),
    ),
  ];
  const minX = Math.min(...all.map((n) => n.x)) - 24,
    minY = Math.min(...all.map((n) => n.y)) - 24;
  const width = Math.max(...all.map((n) => n.x + n.width)) - minX + 24,
    height = Math.max(...all.map((n) => n.y + n.height)) - minY + 24;
  const shift = (p) => {
    p.x -= minX;
    p.y -= minY;
  };
  for (const n of [...nodes, ...groups]) {
    shift(n);
    shift(n.labelPosition);
    shift(n.labelBounds);
  }
  for (const e of edges) {
    for (const s of e.sections) s.points.forEach(shift);
    if (e.labelBounds) {
      shift(e.labelBounds);
      shift(e.labelPosition);
    }
  }
  const result = {
    version: 1,
    diagram: structuredClone(model.diagram),
    width,
    height,
    nodes,
    groups,
    edges,
    ...(warnings.length ? { warnings } : {}),
  };
  if (model.diagram.caption) {
    const size = textSize(model.diagram.caption, { fontSize: 11 });
    result.caption = {
      text: model.diagram.caption,
      position: { x: 24, y: height + size.height / 2, anchor: 'start' },
    };
    result.height += size.height + 24;
    result.width = Math.max(width, size.width + 48);
  }
  return result;
}
