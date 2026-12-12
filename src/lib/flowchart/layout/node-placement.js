import ELK from 'elkjs/lib/elk.bundled.js';
import { sidePoint, opposite } from '../geometry.js';
import { textSize } from '../../shared/text.js';
import { cachePlacements } from './placement-cache.js';

const placeGraph = cachePlacements((graph) => new ELK().layout(graph));

/** Pack attached notes into their owners and convert ELK's nested coordinates to diagram space. */
export async function placeFlowNodes(model, { measureNode, nodeText }) {
  const forward = { down: 'bottom', up: 'top', right: 'right', left: 'left' }[model.layout.direction];
  const vertical = ['down', 'up'].includes(model.layout.direction);
  const loopSide = model.layout.loopSide === 'auto' ? (vertical ? 'right' : 'bottom') : model.layout.loopSide;
  const parents = new Map(model.groups.flatMap((g) => g.members.map((id) => [id, g.id])));
  const ancestors = (id) => {
    const out = [];
    for (let p = parents.get(id); p; p = parents.get(p)) out.push(p);
    return out;
  };
  const common = (a, b) => {
    const other = ancestors(b);
    return ancestors(a).find((id) => other.includes(id));
  };
  const sizes = new Map(model.nodes.map((n) => [n.id, measureNode(n)])),
    packs = new Map();
  const notes = new Map(model.nodes.filter((n) => n.type === 'note').map((n) => [n.attachTo, n]));
  for (const n of model.nodes.filter((n) => n.type !== 'note')) {
    const size = sizes.get(n.id),
      note = notes.get(n.id),
      gap = model.layout.noteGap;
    let x = 0,
      y = 0,
      nx = 0,
      ny = 0;
    if (note) {
      const ns = sizes.get(note.id);
      nx =
        note.side === 'right'
          ? size.width + gap
          : note.side === 'left'
            ? -gap - ns.width
            : (size.width - ns.width) / 2;
      ny =
        note.side === 'bottom'
          ? size.height + gap
          : note.side === 'top'
            ? -gap - ns.height
            : (size.height - ns.height) / 2;
      x = -Math.min(0, nx);
      y = -Math.min(0, ny);
    }
    const ns = note ? sizes.get(note.id) : { width: 0, height: 0 };
    packs.set(n.id, {
      x,
      y,
      nx: nx + x,
      ny: ny + y,
      width: Math.max(size.width, note ? nx + ns.width : 0) + x,
      height: Math.max(size.height, note ? ny + ns.height : 0) + y,
    });
  }
  const sides = new Map();
  for (const e of model.edges) {
    const loop = e.kind === 'loop';
    sides.set(e.id, {
      from: e.fromSide ?? (loop ? loopSide : forward),
      to: e.toSide ?? (loop && e.from !== e.to ? loopSide : opposite[forward]),
    });
  }
  const compiled = new Map();
  for (const [id, pack] of packs) {
    compiled.set(id, {
      id,
      width: pack.width,
      height: pack.height,
      ports: [],
      layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
    });
  }
  for (const edge of model.edges) {
    if (edge.kind === 'association') continue;
    for (const end of ['from', 'to']) {
      const id = edge[end];
      const side = sides.get(edge.id)[end];
      const pack = packs.get(id);
      const point = sidePoint({ x: pack.x, y: pack.y, ...sizes.get(id) }, side);
      compiled.get(id).ports.push({
        id: '@flowchart:port:' + edge.id + ':' + end,
        width: 0,
        height: 0,
        ...point,
        layoutOptions: {
          'elk.port.side': { left: 'WEST', right: 'EAST', top: 'NORTH', bottom: 'SOUTH' }[side],
        },
      });
    }
  }
  for (const g of model.groups) {
    const header = Math.max(36, g.style.fontSize * 1.5 + 16),
      padding = { left: 24, right: 24, top: header + 12, bottom: 24 };
    const count = model.edges.filter((e) => e.kind === 'loop' && common(e.from, e.to) === g.id).length;
    if (model.layout.loopSide === 'auto') {
      for (const side of vertical ? ['left', 'right'] : ['top', 'bottom']) padding[side] += count * 40;
    } else padding[loopSide] += count * 40;
    compiled.set(g.id, {
      id: g.id,
      labels: [{ text: g.label, ...textSize(g.label, g.style) }],
      layoutOptions: {
        'elk.padding': `[top=${padding.top},left=${padding.left},bottom=${padding.bottom},right=${padding.right}]`,
      },
      children: [],
    });
  }
  for (const g of model.groups)
    compiled.get(g.id).children = g.members.filter((id) => compiled.has(id)).map((id) => compiled.get(id));
  const graph = {
    id: '@flowchart:root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': model.layout.direction.toUpperCase(),
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.spacing.nodeNode': String(model.layout.nodeSpacing),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(model.layout.layerSpacing),
      'elk.randomSeed': '1',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]',
    },
    children: [...compiled.values()].filter((n) => !parents.has(n.id)),
    edges: model.edges
      .filter((e) => e.kind === 'flow')
      .map((e) => ({
        id: '@flowchart:edge:' + e.id,
        sources: ['@flowchart:port:' + e.id + ':from'],
        targets: ['@flowchart:port:' + e.id + ':to'],
        ...(e.label ? { labels: [{ text: e.label, ...textSize(e.label, e.style) }] } : {}),
      })),
  };
  const laid = await placeGraph(graph),
    absolute = new Map();
  function collect(n, x = 0, y = 0) {
    const point = { x: x + (n.x ?? 0), y: y + (n.y ?? 0) };
    absolute.set(n.id, { ...n, ...point });
    for (const child of n.children ?? []) collect(child, point.x, point.y);
  }
  collect(laid);
  const nodes = model.nodes.map((node) => {
    const isNote = node.type === 'note';
    const owner = isNote ? node.attachTo : node.id;
    const placed = absolute.get(owner);
    const pack = packs.get(owner);
    const result = {
      ...structuredClone(node),
      x: placed.x + (isNote ? pack.nx : pack.x),
      y: placed.y + (isNote ? pack.ny : pack.y),
      ...sizes.get(node.id),
    };
    const text = nodeText(result);
    result.labelPosition = text.position;
    result.labelBounds = text.bounds;
    return result;
  });
  const groups = model.groups.map((g) => {
    const p = absolute.get(g.id);
    return {
      ...structuredClone(g),
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      labelPosition: { x: p.x + 16, y: p.y + 20, anchor: 'start' },
      labelBounds: { x: p.x + 12, y: p.y + 8, ...textSize(g.label, g.style) },
    };
  });
  groups.sort((a, b) => ancestors(a.id).length - ancestors(b.id).length);
  return { nodes, groups, sides, ancestors, common, vertical, forward, loopSide };
}
