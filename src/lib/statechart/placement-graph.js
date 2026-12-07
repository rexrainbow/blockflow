import { measureNode, opposite } from '../flowchart/geometry.js';
import { textSize } from '../shared/text.js';
import { STATECHART_LAYOUT_DEFAULTS } from './model.js';

export function wrapCondition(value, style, maxWidth) {
  const out = [];
  for (const row of value.replace(/\r\n?/g, '\n').split('\n')) {
    const firstLine = out.length;
    let line = '';
    for (const token of row.split(/(\s+)/).filter(Boolean)) {
      if (textSize(line + token, style).width <= maxWidth) {
        line += token;
        continue;
      }
      if (line.trim()) {
        out.push(line.trimEnd());
        line = '';
      }
      if (!token.trim()) continue;
      for (const char of token) {
        if (line && textSize(line + char, style).width > maxWidth) {
          out.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line || out.length === firstLine) out.push(line.trimEnd());
  }
  return out.join('\n');
}
const sideName = { left: 'WEST', right: 'EAST', top: 'NORTH', bottom: 'SOUTH' };
const portPoint = (side, w, h) => ({
  x: side === 'left' ? 0 : side === 'right' ? w : w / 2,
  y: side === 'top' ? 0 : side === 'bottom' ? h : h / 2,
});
export function buildPlacementGraph(model, graph, scale, plan) {
  const vertical = ['down', 'up'].includes(graph.layout.direction),
    forward = { down: 'bottom', up: 'top', right: 'right', left: 'left' }[graph.layout.direction];
  const statesById = new Map(model.states.map((s) => [s.id, s]));
  const pairs = new Set(),
    transitions = graph.edges.map((edge) => {
      const e = structuredClone(edge),
        pair = JSON.stringify([e.from, e.to]);
      if (pairs.has(pair)) e.kind = 'loop';
      pairs.add(pair);
      return e;
    });
  const nodes = new Map(
    graph.nodes.map((n) => {
      const state = statesById.get(n.id),
        diameter = Math.max(20, 2 * n.style.borderWidth + 10);
      return [
        n.id,
        {
          id: n.id,
          ...(state.kind === 'state' ? measureNode(n) : { width: diameter, height: diameter }),
          ports: [],
          layoutOptions: { 'elk.portConstraints': state.kind === 'state' ? 'FIXED_SIDE' : 'FIXED_POS' },
        },
      ];
    }),
  );
  const labels = new Map(),
    edges = [],
    connections = new Map();
  function priorities(edge) {
    if (!plan || plan.baseline) return {};
    const owner = plan.topology.satellites;
    const branch = owner.get(edge.to) === edge.from,
      resume = owner.get(edge.from) === edge.to;
    const backbone = plan.backbone.has(JSON.stringify([edge.from, edge.to]));
    return {
      'elk.layered.priority.direction': String(
        backbone ? 100 : branch ? 30 : resume || edge.kind === 'loop' ? 1 : 10,
      ),
      'elk.layered.priority.straightness': String(backbone ? 100 : branch || resume ? 20 : 1),
      'elk.layered.priority.shortness': String(branch || resume ? 20 : backbone ? 10 : 1),
    };
  }
  transitions.forEach((edge, index) => {
    const loop = edge.kind === 'loop',
      self = edge.from === edge.to;
    const fromSide =
      edge.fromSide ?? (self ? (vertical ? 'right' : 'bottom') : loop ? opposite[forward] : forward);
    const toSide = edge.toSide ?? (self ? opposite[forward] : loop ? forward : opposite[forward]);
    const fromId = `@statechart:port:${index}:from`,
      toId = `@statechart:port:${index}:to`;
    for (const [id, owner, side] of [
      [fromId, edge.from, fromSide],
      [toId, edge.to, toSide],
    ]) {
      const n = nodes.get(owner);
      n.ports.push({
        id,
        width: 0,
        height: 0,
        ...(statesById.get(owner).kind !== 'state' ? portPoint(side, n.width, n.height) : {}),
        layoutOptions: { 'elk.port.side': sideName[side] },
      });
    }
    const parts = [];
    if (edge.label !== undefined) {
      const displayLabel = wrapCondition(
          edge.label,
          edge.style,
          model.layout?.labelMaxWidth ?? STATECHART_LAYOUT_DEFAULTS.labelMaxWidth,
        ),
        size = textSize(displayLabel, edge.style),
        guard = Math.max(8, edge.style.strokeWidth * 2 + 4);
      const width = size.width + 8,
        height = size.height + 6,
        id = `@statechart:label:${index}`,
        w = width + 2 * guard,
        h = height + 2 * guard;
      const inSide = loop && !self ? forward : opposite[forward],
        outSide = opposite[inSide];
      const input = id + ':in',
        output = id + ':out';
      nodes.set(id, {
        id,
        width: w,
        height: h,
        ports: [
          [input, inSide],
          [output, outSide],
        ].map(([pid, side]) => ({
          id: pid,
          width: 0,
          height: 0,
          ...portPoint(side, w, h),
          layoutOptions: { 'elk.port.side': sideName[side] },
        })),
        layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
      });
      labels.set(edge.id, { nodeId: id, displayLabel, width, height, guard });
      for (const [suffix, source, target] of [
        ['in', fromId, input],
        ['out', output, toId],
      ]) {
        const eid = `@statechart:edge:${index}:${suffix}`;
        edges.push({ id: eid, sources: [source], targets: [target], layoutOptions: priorities(edge) });
        parts.push(eid);
      }
    } else {
      const id = `@statechart:edge:${index}`;
      edges.push({ id, sources: [fromId], targets: [toId], layoutOptions: priorities(edge) });
      parts.push(id);
    }
    connections.set(edge.id, { parts, fromId, toId });
  });
  for (const [id, n] of nodes)
    if (statesById.get(id)?.kind === 'state') {
      const count = (side) =>
        n.ports.filter((p) => p.layoutOptions['elk.port.side'] === sideName[side]).length;
      n.width = Math.max(n.width, (Math.max(count('top'), count('bottom')) + 1) * 14 + 12);
      n.height = Math.max(n.height, (Math.max(count('left'), count('right')) + 1) * 14 + 12);
    }
  let children = [...nodes.values()];
  if (plan && !plan.baseline) {
    const order = new Map(plan.order.map((id, i) => [id, i]));
    const edgeOrder = [...transitions].sort((a, b) => {
      const key = (e) =>
        plan.labelOrder === 'target'
          ? [order.get(e.to), order.get(e.from)]
          : [order.get(e.from), order.get(e.to)];
      const left = key(a),
        right = key(b);
      return left[0] - right[0] || left[1] - right[1];
    });
    const labelOrder = new Map(
      edgeOrder.filter((e) => labels.has(e.id)).map((e, i) => [labels.get(e.id).nodeId, i]),
    );
    children.sort(
      (a, b) =>
        (order.get(a.id) ?? plan.order.length + labelOrder.get(a.id)) -
        (order.get(b.id) ?? plan.order.length + labelOrder.get(b.id)),
    );
    const partOrder = new Map(
      edgeOrder.flatMap((e, i) => connections.get(e.id).parts.map((id, j) => [id, i * 2 + j])),
    );
    edges.sort((a, b) => partOrder.get(a.id) - partOrder.get(b.id));
  }
  const elkGraph = {
    id: '@statechart:root',
    children,
    edges,
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': graph.layout.direction.toUpperCase(),
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.randomSeed': '1',
      ...(plan && !plan.baseline ? { 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES' } : {}),
      'elk.layered.mergeEdges': 'false',
      'elk.spacing.nodeNode': String(graph.layout.nodeSpacing * scale),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(graph.layout.layerSpacing * scale),
      'elk.spacing.edgeNode': '12',
      'elk.spacing.edgeEdge': '12',
      'elk.spacing.portPort': '12',
      'elk.layered.spacing.edgeNodeBetweenLayers': '16',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '16',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]',
    },
  };
  return { elkGraph, transitions, statesById, connections, labels };
}
