import { defaultSide, sideVector } from '../port-sides.js';
import { endpointEscape } from './routing-spacing.js';
import { EPS, sectionSegments } from './routing-geometry.js';
import { sameStroke, eligibleFanoutRail, railOf, hardwareClear } from './fanout-geometry.js';

/** Reuse an overlapping receiver rail already owned by this Net. Unlike a new
 * search this only slides two interior bends; prefixes and all anchors stay fixed. */
export function reuseFanoutRails(result, model, { quality, accept, better, clear }) {
  if (!result.connections.some((e) => eligibleFanoutRail(e) && railOf(e))) return;
  const refs = new Map(model.connections.map((e) => [e.id, e]));
  let budget = 32;
  for (let pass = 0; pass < 4 && budget > 0; pass++) {
    const old = quality(result);
    let best,
      bestQuality = old;
    for (const edge of result.connections) {
      if (!eligibleFanoutRail(edge)) continue;
      const rail = railOf(edge),
        ref = refs.get(edge.id);
      if (!rail || !ref) continue;
      const node = [...result.modules, ...result.groups].find((n) => n.id === ref.target.moduleId);
      const port = node?.ports.find((p) => p.id === ref.target.portId);
      if (!port || node.members || node.type === 'concat') continue;
      const vector = sideVector(port.side ?? defaultSide(port, model.layout.direction));
      if (Math.abs(vector[rail.axis]) !== 1) continue;
      const { axis, cross, a, b, before, target } = rail;
      const needed = Math.min((b[axis] - target[axis]) * vector[axis], endpointEscape(ref, false));
      if (needed < EPS) continue;
      const positions = new Set();
      for (const peer of result.connections) {
        if (
          peer === edge ||
          peer.netId !== edge.netId ||
          !eligibleFanoutRail(peer) ||
          !sameStroke(peer.style, edge.style)
        )
          continue;
        const other = railOf(peer);
        if (!other || other.axis !== axis) continue;
        const span =
          Math.min(Math.max(a[cross], b[cross]), Math.max(other.a[cross], other.b[cross])) -
          Math.max(Math.min(a[cross], b[cross]), Math.min(other.a[cross], other.b[cross]));
        if (span > EPS && Math.abs(other.a[axis] - a[axis]) > EPS) positions.add(other.a[axis]);
      }
      for (const coordinate of [...positions].sort((a, b) => a - b).slice(0, 8)) {
        if (budget-- <= 0) break;
        if (
          (coordinate - before[axis]) * (a[axis] - before[axis]) <= EPS ||
          (target[axis] - coordinate) * (target[axis] - b[axis]) <= EPS ||
          (coordinate - target[axis]) * vector[axis] < needed - EPS
        )
          continue;
        // A compatible peer may itself share a rail with a differently painted
        // branch. Do not extend that mixed-style overlap onto this branch.
        const mixed = result.connections.some(
          (peer) =>
            peer !== edge &&
            peer.netId === edge.netId &&
            peer.sections.some((section, i) => {
              const style = peer.netStyle && i < (peer.netTrunkSections ?? 0) ? peer.netStyle : peer.style;
              if (sameStroke(style, edge.style)) return false;
              return sectionSegments([section]).some(
                ([p, q]) =>
                  Math.abs(p[axis] - q[axis]) < EPS &&
                  Math.abs(p[axis] - coordinate) < EPS &&
                  Math.min(Math.max(a[cross], b[cross]), Math.max(p[cross], q[cross])) -
                    Math.max(Math.min(a[cross], b[cross]), Math.min(p[cross], q[cross])) >
                    EPS,
              );
            }),
        );
        if (mixed) continue;
        const trial = structuredClone(result),
          candidate = trial.connections.find((e) => e.id === edge.id);
        const points = candidate.sections[rail.index].points;
        points.at(-3)[axis] = points.at(-2)[axis] = coordinate;
        if (!hardwareClear(trial, model, ref, points.slice(-4)) || !clear(trial, model, new Set([edge.id])))
          continue;
        const q = quality(trial);
        if (!accept(q, old) || !better(q, bestQuality)) continue;
        candidate.routingInfo = { ...candidate.routingInfo, sameNetRail: 'reused' };
        best = trial;
        bestQuality = q;
      }
    }
    if (!best) break;
    Object.assign(result, best);
  }
}
