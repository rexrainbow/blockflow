import { routeFixed } from './fixed.js';
import { movableBoundaryEdge } from './boundary-port-plan.js';
import { simplifyForwardPath, samePoint, EPS } from './routing-geometry.js';
import { routeMetrics } from './route-quality.js';

/** Reuse a proven source-to-corridor prefix. Pinned named trunks already share
 * their source through signal compilation, and are deliberately left intact. */
export function shareBoundaryPrefixes(
  result,
  model,
  repair,
  { quality, accept, better, clear, createTrial = (scene) => structuredClone(scene) },
) {
  const refs = new Map(model.connections.map((e) => [e.id, e])),
    nets = new Map();
  for (const edge of result.connections) {
    if (!edge.netId) continue;
    const key = JSON.stringify([edge.netId, edge.source.moduleId, edge.source.portId]);
    if (!nets.has(key)) nets.set(key, []);
    nets.get(key).push(edge.id);
  }
  let budget = 16;
  for (const ids of [...nets.values()].slice(0, 8)) {
    if (budget <= 0) break;
    if (ids.length < 2 || ids.length > 8) continue;
    const edges = ids.map((id) => result.connections.find((e) => e.id === id));
    const source = edges[0].source,
      group = result.groups.find((g) => g.id === source.moduleId);
    if (!group || group.collapsed || group.type === 'collection' || group.portMode !== 'boundary') continue;
    if (edges.some((e) => !movableBoundaryEdge(e) || refs.get(e.id)?.scope !== group.id)) continue;
    const selected = new Set(ids),
      old = quality(result),
      proposals = [],
      seen = new Set();
    for (const edge of edges) {
      const points = simplifyForwardPath(edge.sections.flatMap((s) => s.points));
      for (let i = 1; i < points.length - 1; i++) {
        const prefix = points.slice(0, i + 1),
          key = JSON.stringify(prefix);
        if (seen.has(key) || routeMetrics(prefix).length < EPS) continue;
        seen.add(key);
        proposals.push({ owner: edge.id, prefix, tail: points.slice(i) });
      }
    }
    let best,
      bestQuality = old;
    const portIds = new Set([source.portId]);
    for (const plan of proposals.slice(0, 6)) {
      if (budget-- <= 0) break;
      const trial = createTrial(result, group, portIds),
        port = trial.groups.find((g) => g.id === group.id).ports.find((p) => p.id === source.portId);
      const anchor = { x: port.x, y: port.y },
        fork = plan.prefix.at(-1);
      port.x = fork.x;
      port.y = fork.y;
      try {
        routeFixed(trial, model, {
          selected: new Set(ids.filter((id) => id !== plan.owner)),
          reason: 'boundary-fanout',
        });
      } catch {
        continue;
      }
      port.x = anchor.x;
      port.y = anchor.y;
      for (const edge of trial.connections.filter((e) => selected.has(e.id))) {
        const tail = edge.id === plan.owner ? [{ points: structuredClone(plan.tail) }] : edge.sections;
        if (!samePoint(tail[0].points[0], fork)) throw new Error('Boundary fanout fork mismatch');
        edge.sections = [{ points: structuredClone(plan.prefix) }, ...tail];
        edge.netTrunkSections = 1;
        edge.routingInfo = { ...edge.routingInfo, boundaryFanout: 'shared' };
      }
      try {
        repair(trial);
      } catch {
        continue;
      }
      if (!clear(trial, model, selected)) continue;
      const q = quality(trial);
      if (!accept(q, old) || !better(q, bestQuality)) continue;
      best = trial;
      bestQuality = q;
    }
    if (best) Object.assign(result, best);
  }
}
