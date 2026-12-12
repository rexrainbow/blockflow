import ELK from 'elkjs/lib/elk.bundled.js';
import { nodeText, simplifyOrthogonalPoints } from '../flowchart/geometry.js';
import { textSize } from '../shared/text.js';
import { buildPlacementGraph } from './placement-graph.js';
import { cachePlacements } from './placement-cache.js';

export { wrapCondition } from './placement-graph.js';
export { segments, segmentCrossesBox, labelConflicts } from './label-conflicts.js';

const placeGraph = cachePlacements((graph) => new ELK().layout(graph));

export class StatechartLayoutError extends Error {
  constructor(message, path = '') {
    super(message);
    this.name = 'StatechartLayoutError';
    this.path = path;
  }
}
function stateSide(port, node) {
  return ['left', 'right', 'top', 'bottom'].sort((a, b) => {
    const distance = (side) =>
      side === 'left'
        ? Math.abs(port.x)
        : side === 'right'
          ? Math.abs(port.x - node.width)
          : side === 'top'
            ? Math.abs(port.y)
            : Math.abs(port.y - node.height);
    return distance(a) - distance(b);
  })[0];
}
export async function placeStatechart(model, graph, scale = 1, plan = null) {
  const { elkGraph, transitions, statesById, connections, labels } = buildPlacementGraph(
    model,
    graph,
    scale,
    plan,
  );
  const laid = await placeGraph(elkGraph);
  const positions = new Map(laid.children.map((n) => [n.id, n])),
    laidEdges = new Map(laid.edges.map((e) => [e.id, e]));
  const states = graph.nodes.map((n) => {
    const state = statesById.get(n.id),
      p = positions.get(n.id),
      descriptionAlign = state.style?.descriptionAlign ?? model.diagram.style?.state?.descriptionAlign;
    const node = {
      ...structuredClone(n),
      ...state,
      label: state.label ?? state.id,
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      style: { ...n.style, ...(descriptionAlign !== undefined ? { descriptionAlign } : {}) },
    };
    const text = nodeText({ ...node, label: n.label });
    return { ...node, labelPosition: text.position, labelBounds: text.bounds };
  });
  const result = {
    version: 1,
    diagram: graph.diagram,
    width: laid.width,
    height: laid.height,
    states,
    transitions: transitions.map((edge) => {
      const info = connections.get(edge.id),
        parts = info.parts.map((id) => laidEdges.get(id)),
        points = [];
      for (const part of parts) {
        for (const section of part.sections ?? [])
          points.push(section.startPoint, ...(section.bendPoints ?? []), section.endPoint);
      }
      const a = positions.get(edge.from),
        b = positions.get(edge.to),
        from = a.ports.find((p) => p.id === info.fromId),
        to = b.ports.find((p) => p.id === info.toId);
      const result = {
        ...edge,
        fromSide: stateSide(from, a),
        toSide: stateSide(to, b),
        sections: [{ points: simplifyOrthogonalPoints(points) }],
      };
      const label = labels.get(edge.id);
      if (label) {
        const p = positions.get(label.nodeId);
        result.displayLabel = label.displayLabel;
        result.labelBounds = {
          x: p.x + label.guard,
          y: p.y + label.guard,
          width: label.width,
          height: label.height,
        };
        result.labelPosition = { x: p.x + p.width / 2, y: p.y + p.height / 2, anchor: 'middle' };
      }
      return result;
    }),
  };
  if (graph.diagram.caption) {
    const size = textSize(graph.diagram.caption, { fontSize: 11 });
    result.caption = {
      text: graph.diagram.caption,
      position: { x: 24, y: result.height + size.height / 2, anchor: 'start' },
    };
    result.height += size.height + 24;
    result.width = Math.max(result.width, size.width + 48);
  }
  return result;
}
