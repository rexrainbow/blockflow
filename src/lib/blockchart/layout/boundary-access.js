import { otherNodeLabelBounds, netLabelBounds } from './boundary-labels.js';
import { ancestors } from '../hierarchy.js';
import { routeFixed } from './fixed.js';
import { boundaryPortPlans } from './boundary-port-plan.js';
import { reuseFanoutRails } from './fanout-rails.js';
import { shareBoundaryPrefixes } from './boundary-fanout.js';
import { spaceFanoutCorridors } from './fanout-clearance.js';
import { directBoundaryFanouts } from './fanout-direct.js';
import { netRouteQuality, uniqueNetLength } from './route-quality.js';
import { parallelApproachIssues } from './approach-spacing.js';
import {
  EPS,
  sectionSegments,
  segmentCrossesInterior,
  pointInBounds,
  rectanglesOverlap,
  simplifyForwardPath,
} from './routing-geometry.js';

export function boundaryAccessQuality(result) {
  const overlapPairs = new Map();
  const q = netRouteQuality(result, (key, a, b, c, d) => {
    const axis = Math.abs(a.x - b.x) < EPS ? 'y' : 'x';
    const span =
      Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) -
      Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
    overlapPairs.set(key, (overlapPairs.get(key) ?? 0) + span);
  });
  const issues = parallelApproachIssues(result.connections);
  const uniqueLength = uniqueNetLength(result);
  return {
    ...q,
    uniqueLength,
    issues,
    overlapPairs,
    score: [
      q.overlaps,
      issues.length,
      issues.reduce((v, i) => v + i.span * i.missing, 0),
      q.crossings,
      uniqueLength,
      q.bends,
      q.length,
    ],
  };
}
export const betterBoundaryQuality = (a, b) =>
  a.score.some(
    (v, i) => v < b.score[i] - EPS && a.score.slice(0, i).every((n, j) => Math.abs(n - b.score[j]) < EPS),
  );
export function safeBoundaryQuality(next, old) {
  const pair = (i) => JSON.stringify([i.a, i.b].sort()),
    pairs = new Set(old.issues.map(pair));
  return (
    next.overlaps <= old.overlaps &&
    [...next.overlapPairs].every(([key, length]) => length <= (old.overlapPairs.get(key) ?? 0) + EPS) &&
    next.crossings <= old.crossings &&
    next.issues.length <= old.issues.length &&
    next.issues.every((i) => pairs.has(pair(i)))
  );
}

export function acceptableBoundaryQuality(next, old) {
  return (
    safeBoundaryQuality(next, old) &&
    next.uniqueLength <= old.uniqueLength + EPS &&
    betterBoundaryQuality(next, old)
  );
}

/** Validate candidate paths against fixed hardware, Boundary headings and pinned names. */
export function boundaryRoutesClear(result, model, selected) {
  const nodes = [...result.modules, ...result.groups],
    owners = new Map(nodes.map((n) => [n.id, n]));
  const refs = new Map(model.connections.map((e) => [e.id, e]));
  const labels = netLabelBounds(result);
  for (const edge of result.connections) {
    if (!selected.has(edge.id)) continue;
    const ref = refs.get(edge.id);
    if (!ref) return false;
    const path = simplifyForwardPath(edge.sections.flatMap((s) => s.points));
    for (let i = 2; i < path.length; i++) {
      const [a, b, c] = path.slice(i - 2, i + 1),
        u = { x: b.x - a.x, y: b.y - a.y },
        v = { x: c.x - b.x, y: c.y - b.y };
      if (Math.abs(u.x * v.y - u.y * v.x) < EPS && u.x * v.x + u.y * v.y < -EPS) return false;
    }
    const exempt = new Set([
      ...ancestors(model, ref.source.moduleId),
      ...ancestors(model, ref.target.moduleId),
      ref.scope,
    ]);
    for (const end of [ref.source, ref.target])
      if (owners.get(end.moduleId)?.members) exempt.add(end.moduleId);
    const scope = owners.get(ref.scope);
    for (const [a, b] of sectionSegments(edge.sections)) {
      if (!pointInBounds(a, scope) || !pointInBounds(b, scope)) return false;
      if (Math.abs(a.x - b.x) > EPS && Math.abs(a.y - b.y) > EPS) return false;
      if (nodes.some((n) => !exempt.has(n.id) && segmentCrossesInterior(a, b, n))) return false;
      if (
        result.groups.some(
          (g) =>
            !g.collapsed &&
            g.portMode === 'boundary' &&
            !g.style.label.hidden &&
            g.labelBounds &&
            segmentCrossesInterior(a, b, g.labelBounds),
        )
      )
        return false;
      if (labels.some((box) => segmentCrossesInterior(a, b, box))) return false;
      for (const node of nodes)
        for (const p of node.ports ?? []) {
          if (
            p.style.hidden ||
            [ref.source, ref.target].some((end) => end.moduleId === node.id && end.portId === p.id)
          )
            continue;
          if (p.labelBounds && segmentCrossesInterior(a, b, p.labelBounds)) return false;
        }
    }
  }
  return true;
}

function labelsClear(result, group, moves) {
  for (const { id } of moves) {
    const port = group.ports.find((p) => p.id === id);
    if (port.style.hidden) continue;
    const boxes = otherNodeLabelBounds(result, port);
    if (boxes.some((b) => rectanglesOverlap(port.labelBounds, b, 3))) return false;
  }
  return true;
}

/** Optional post-routing trials. No node placement/ranks/authoring data are edited. */
function alignBoundaryPorts(result, model, repair, createTrial) {
  const ids = result.groups
    .filter((g) => !g.collapsed && g.type !== 'collection' && g.portMode === 'boundary')
    .map((g) => g.id)
    .sort()
    .slice(0, 4);
  let budget = 16;
  for (const id of ids)
    for (const side of ['left', 'right', 'top', 'bottom']) {
      if (budget <= 0) break;
      const group = result.groups.find((g) => g.id === id),
        plans = boundaryPortPlans(result, model, group, side);
      if (!plans.length) continue;
      const old = boundaryAccessQuality(result);
      let best,
        bestQuality = old;
      for (const plan of plans) {
        if (budget-- <= 0) break;
        const trial = createTrial(result, group, new Set(plan.moves.map((move) => move.id))),
          g = trial.groups.find((g) => g.id === id);
        for (const move of plan.moves) {
          const port = g.ports.find((p) => p.id === move.id),
            delta = move.value - port[plan.axis];
          port[plan.axis] = move.value;
          port.labelPosition[plan.axis] += delta;
          port.labelBounds[plan.axis] += delta;
        }
        if (!labelsClear(trial, g, plan.moves)) continue;
        try {
          routeFixed(trial, model, { selected: plan.selected, reason: 'boundary-access' });
          repair(trial);
        } catch {
          continue;
        }
        if (!boundaryRoutesClear(trial, model, plan.selected)) continue;
        const quality = boundaryAccessQuality(trial);
        if (!acceptableBoundaryQuality(quality, old) || !betterBoundaryQuality(quality, bestQuality))
          continue;
        best = trial;
        bestQuality = quality;
      }
      if (best) {
        for (const port of best.groups.find((g) => g.id === id).ports)
          if (
            Math.abs(port.x - group.ports.find((p) => p.id === port.id).x) > EPS ||
            Math.abs(port.y - group.ports.find((p) => p.id === port.id).y) > EPS
          )
            port.boundaryAlignment = 'peer';
        Object.assign(result, best);
      }
    }
}

// Each stage reads the geometry accepted by the preceding stage. Both rerouting
// stages repair the compiled layout while selectors use restored semantic Nets.
export function optimizeBoundaryAccess(
  result,
  compiled,
  repair,
  createTrial = (scene) => structuredClone(scene),
) {
  if (result.connections.length > 128) return;
  const model = compiled._signalOriginal ?? compiled;
  const repairTrial = (trial) => repair(trial, compiled);
  const policy = {
    createTrial,
    quality: boundaryAccessQuality,
    accept: acceptableBoundaryQuality,
    better: betterBoundaryQuality,
    safe: safeBoundaryQuality,
    clear: boundaryRoutesClear,
  };
  alignBoundaryPorts(result, model, repairTrial, createTrial);
  shareBoundaryPrefixes(result, model, repairTrial, policy);
  reuseFanoutRails(result, model, policy);
  spaceFanoutCorridors(result, model, policy);
  directBoundaryFanouts(result, model, policy);
}
