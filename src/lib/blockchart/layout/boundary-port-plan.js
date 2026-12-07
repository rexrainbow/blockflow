import { descendants } from '../hierarchy.js';
import { defaultSide } from '../port-sides.js';
import { endpointEscape, preferredClearance } from './routing-spacing.js';
import { EPS } from './routing-geometry.js';

export const movableBoundaryEdge = (e) =>
  e.routingInfo?.channelStatus !== 'routed' &&
  e.routingInfo?.method !== 'outer-aabb' &&
  !e.netTrunkSections &&
  !e.signalLabel &&
  !e.signalEndLabel &&
  !e.labelInstances?.length &&
  (e.label === undefined || e.style.label.hidden);

// Pack targets into authored order with label-aware separation. Fixed/unconnected
// ports are hard pins. Infeasible walls leave the baseline, never resize a frame.
export function packBoundaryPorts(items, group, axis) {
  const extent = axis === 'x' ? 'width' : 'height';
  const limits = items.map(({ port, fixed }) => {
    const b = port.style.hidden ? null : port.labelBounds;
    const lo = Math.min(0, b ? b[axis] - port[axis] : 0);
    const hi = Math.max(0, b ? b[axis] + b[extent] - port[axis] : 0);
    let min = group[axis] + 12 - lo,
      max = group[axis] + group[extent] - 12 - hi;
    if (axis === 'y' && !group.style.label.hidden && group.labelBounds)
      min = Math.max(min, group.labelBounds.y + group.labelBounds.height + 8 - lo);
    if (fixed) min = max = port[axis];
    return { min, max, lo, hi };
  });
  const gaps = items.map((_, i) => (i ? Math.max(24, limits[i - 1].hi - limits[i].lo + 6) : 0));
  for (let i = 1; i < limits.length; i++)
    limits[i].min = Math.max(limits[i].min, limits[i - 1].min + gaps[i]);
  for (let i = limits.length - 2; i >= 0; i--)
    limits[i].max = Math.min(limits[i].max, limits[i + 1].max - gaps[i + 1]);
  if (limits.some((l) => l.min > l.max + EPS)) return null;
  const values = [];
  for (let i = 0; i < items.length; i++)
    values.push(
      Math.max(
        limits[i].min,
        i ? values[i - 1] + gaps[i] : -Infinity,
        Math.min(limits[i].max, items[i].desired),
      ),
    );
  return values;
}

/** Derive geometric targets only: Placement flags are never promoted to ranks. */
export function boundaryPortPlans(result, model, group, side) {
  const axis = ['left', 'right'].includes(side) ? 'y' : 'x',
    extent = axis === 'x' ? 'width' : 'height';
  const ports = group.ports.filter((p) => (p.side ?? defaultSide(p, model.layout.direction)) === side);
  if (!ports.length || ports.length > 16) return [];
  const inside = descendants(model, group.id),
    nodes = new Map([...result.modules, ...result.groups].map((n) => [n.id, n]));
  const refs = new Map(model.connections.map((e) => [e.id, e]));
  const entries = ports.map((port) => {
    const incident = result.connections.filter((e) =>
      [e.source, e.target].some((p) => p.moduleId === group.id && p.portId === port.id),
    );
    const peers = incident.flatMap((e) => {
      const end = e.source.moduleId === group.id && e.source.portId === port.id ? e.target : e.source;
      const node = nodes.get(end.moduleId),
        p = node?.ports.find((p) => p.id === end.portId);
      return inside.has(end.moduleId) && p ? [{ node, port: p }] : [];
    });
    const unique = [...new Map(peers.map((p) => [p.node.id + '.' + p.port.id, p])).values()];
    return {
      port,
      incident,
      peers: unique,
      fixed: !unique.length || incident.some((e) => !movableBoundaryEdge(e)),
    };
  });
  if (entries.every((e) => e.fixed)) return [];
  const plans = [];
  for (const end of [-1, 1]) {
    const items = entries.map((e) => {
      let desired = e.port[axis];
      if (!e.fixed) {
        if (e.peers.length === 1) desired = e.peers[0].port[axis];
        else {
          const gap = Math.max(
            12,
            ...e.incident.map((edge) => {
              const ref = refs.get(edge.id);
              return endpointEscape(ref, true) + preferredClearance(ref) + 6;
            }),
          );
          desired =
            end < 0
              ? Math.min(...e.peers.map((p) => p.node[axis])) - gap
              : Math.max(...e.peers.map((p) => p.node[axis] + p.node[extent])) + gap;
        }
      }
      return { ...e, desired };
    });
    const values = packBoundaryPorts(items, group, axis);
    if (!values) continue;
    const moves = items.flatMap((e, i) =>
      !e.fixed && Math.abs(values[i] - e.port[axis]) > EPS ? [{ id: e.port.id, value: values[i] }] : [],
    );
    if (!moves.length || plans.some((p) => JSON.stringify(p.moves) === JSON.stringify(moves))) continue;
    const moved = new Set(moves.map((p) => p.id));
    const selected = new Set(
      items.filter((e) => moved.has(e.port.id)).flatMap((e) => e.incident.map((edge) => edge.id)),
    );
    if (selected.size <= 32) plans.push({ groupId: group.id, side, axis, moves, selected });
  }
  return plans;
}
