import { ancestors } from '../hierarchy.js';
import { endpointEscape } from './routing-spacing.js';
import { EPS, sectionSegments } from './routing-geometry.js';
import { sameStroke, eligibleFanoutRail, railOf, hardwareClear } from './fanout-geometry.js';
import { uniqueNetLength } from './route-quality.js';

// Include every touching collinear piece, including duplicated section joins.
// Moving the complete run preserves shared forks rather than splitting branches.
function runOf(edges, axis, coordinate, start, end) {
  const cross = axis === 'x' ? 'y' : 'x';
  let lo = Math.min(start, end),
    hi = Math.max(start, end),
    changed;
  do {
    changed = false;
    for (const edge of edges)
      for (const [a, b] of sectionSegments(edge.sections)) {
        if (Math.abs(a[axis] - coordinate) > EPS || Math.abs(b[axis] - coordinate) > EPS) continue;
        const min = Math.min(a[cross], b[cross]),
          max = Math.max(a[cross], b[cross]);
        if (min > hi + EPS || max < lo - EPS) continue;
        if (min < lo - EPS || max > hi + EPS) changed = true;
        lo = Math.min(lo, min);
        hi = Math.max(hi, max);
      }
  } while (changed);
  return { axis, cross, coordinate, lo, hi };
}

function channel(result, model, edge, run, desired) {
  const { axis, cross, coordinate, lo, hi } = run;
  const nodes = [...result.modules, ...result.groups],
    scope = nodes.find((n) => n.id === edge.scope);
  if (!scope) return null;
  const size = axis === 'x' ? 'width' : 'height',
    crossSize = cross === 'x' ? 'width' : 'height';
  let lower = scope[axis],
    upper = lower + scope[size],
    walls = 0;
  const excluded = new Set([
    ...ancestors(model, edge.source.moduleId),
    ...ancestors(model, edge.target.moduleId),
    edge.scope,
    edge.source.moduleId,
  ]);
  for (const node of nodes) {
    if (excluded.has(node.id) || node[cross] >= hi - EPS || node[cross] + node[crossSize] <= lo + EPS)
      continue;
    const min = node[axis],
      max = min + node[size];
    if (max <= coordinate + EPS) {
      lower = Math.max(lower, max);
      walls++;
    } else if (min >= coordinate - EPS) {
      upper = Math.min(upper, min);
      walls++;
    } else return null;
  }
  if (!walls || upper - lower < EPS) return null;
  const gap = Math.min(desired, (upper - lower) / 2);
  const next = Math.max(lower + gap, Math.min(upper - gap, coordinate));
  if (Math.min(coordinate - lower, upper - coordinate) >= gap - EPS || Math.abs(next - coordinate) < EPS)
    return null;
  return next;
}

function moveRun(edges, run, coordinate, refs) {
  const { axis, cross, lo, hi } = run;
  const onRun = (p) =>
    Math.abs(p[axis] - run.coordinate) < EPS && p[cross] >= lo - EPS && p[cross] <= hi + EPS;
  for (const edge of edges) {
    const points = edge.sections.flatMap((s) => s.points);
    if (onRun(points[0]) || onRun(points.at(-1))) return false;
    const oldEnds = [
      [points[0], points[1]],
      [points.at(-1), points.at(-2)],
    ];
    const oldVectors = oldEnds.map(([a, b]) => ({ x: b.x - a.x, y: b.y - a.y }));
    for (const p of points) if (onRun(p)) p[axis] = coordinate;
    for (let i = 0; i < 2; i++) {
      const [a, b] = oldEnds[i],
        old = oldVectors[i],
        length = Math.hypot(old.x, old.y);
      const next = { x: b.x - a.x, y: b.y - a.y },
        needed = Math.min(length, endpointEscape(refs.get(edge.id), i === 0));
      if (
        next.x * old.x + next.y * old.y < needed * length - EPS ||
        Math.abs(next.x * old.y - next.y * old.x) > EPS
      )
        return false;
    }
  }
  return true;
}

/** Spend a small, bounded amount of wire length on whitespace inside an existing
 * channel. Hardware, anchors, branch paint and shared forks remain fixed. */
export function spaceFanoutCorridors(result, model, { quality, safe, clear }) {
  const nets = new Map(),
    refs = new Map(model.connections.map((e) => [e.id, e]));
  for (const e of result.connections)
    if (e.netId) {
      if (!nets.has(e.netId)) nets.set(e.netId, []);
      nets.get(e.netId).push(e.id);
    }
  let budget = 16;
  for (const ids of [...nets.values()].slice(0, 8)) {
    if (budget <= 0 || ids.length < 2 || ids.length > 8) continue;
    let edges = ids.map((id) => result.connections.find((e) => e.id === id));
    if (
      edges.some(
        (e) =>
          !eligibleFanoutRail(e) ||
          !refs.has(e.id) ||
          !sameStroke(e.style, edges[0].style) ||
          e.scope !== edges[0].scope,
      )
    )
      continue;
    if (
      edges.some((e) => {
        const node = [...result.modules, ...result.groups].find((n) => n.id === e.target.moduleId);
        return !node || node.members || node.type === 'concat';
      })
    )
      continue;
    const selected = new Set(ids),
      baseline = uniqueNetLength({ connections: edges });
    const limit = baseline + Math.min(128, baseline * 0.1);
    // Receiver rail first; its perpendicular feed can then use the same channel.
    for (const feed of [false, true]) {
      const seen = new Set();
      edges = ids.map((id) => result.connections.find((e) => e.id === id));
      for (const edge of edges) {
        const rail = railOf(edge);
        if (!rail) continue;
        const peers = edges.filter((e) => {
          const r = railOf(e);
          return r && r.axis === rail.axis && Math.abs(r.a[r.axis] - rail.a[rail.axis]) < EPS;
        });
        if (peers.length < 2) continue;
        const axis = feed ? rail.cross : rail.axis;
        const run = runOf(
          edges,
          axis,
          rail.a[axis],
          feed ? rail.before[rail.axis] : rail.a[rail.cross],
          feed ? rail.a[rail.axis] : rail.b[rail.cross],
        );
        const key = JSON.stringify(run);
        if (seen.has(key)) continue;
        seen.add(key);
        const coordinate = channel(result, model, edge, run, feed ? 24 : 32);
        if (coordinate === null || budget-- <= 0) continue;
        const trial = structuredClone(result),
          candidates = trial.connections.filter((e) => selected.has(e.id));
        if (
          !moveRun(candidates, run, coordinate, refs) ||
          candidates.some(
            (e) =>
              !hardwareClear(
                trial,
                model,
                refs.get(e.id),
                e.sections.flatMap((s) => s.points),
              ),
          ) ||
          !clear(trial, model, selected)
        )
          continue;
        const old = quality(result),
          next = quality(trial);
        if (
          !safe(next, old) ||
          next.bends > old.bends ||
          uniqueNetLength({ connections: candidates }) > limit + EPS
        )
          continue;
        for (const e of candidates) e.routingInfo = { ...e.routingInfo, fanoutClearance: 'spaced' };
        Object.assign(result, trial);
        break;
      }
    }
  }
}
