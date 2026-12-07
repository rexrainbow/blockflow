import { ancestors } from '../hierarchy.js';
import { obstacleClearance } from './routing-spacing.js';
import { EPS, sectionSegments, segmentCrossesInterior, pointInBounds } from './routing-geometry.js';

export function sameStroke(a, b) {
  return (
    a.strokeColor === b.strokeColor &&
    a.strokeWidth === b.strokeWidth &&
    a.lineStyle === b.lineStyle &&
    a.opacity === b.opacity
  );
}

export const eligibleFanoutRail = (e) =>
  Boolean(e.netId) &&
  e.routingInfo?.boundaryFanout === 'shared' &&
  e.routingInfo.channelStatus !== 'routed' &&
  e.routingInfo.method !== 'outer-aabb' &&
  !e.signalLabel &&
  !e.signalEndLabel &&
  !e.labelInstances?.length &&
  (e.label === undefined || e.style.label.hidden);

export function railOf(edge) {
  const index = edge.sections.length - 1;
  if (index < (edge.netTrunkSections ?? 0)) return null;
  const points = edge.sections[index].points;
  if (points.length < 4) return null;
  const [before, a, b, target] = points.slice(-4),
    axis = Math.abs(a.x - b.x) < EPS ? 'x' : 'y',
    cross = axis === 'x' ? 'y' : 'x';
  if (
    Math.abs(a[axis] - b[axis]) > EPS ||
    Math.abs(a[cross] - b[cross]) < EPS ||
    Math.abs(before[cross] - a[cross]) > EPS ||
    Math.abs(b[cross] - target[cross]) > EPS
  )
    return null;
  return { index, points, before, a, b, target, axis, cross };
}

export function hardwareClear(result, model, ref, changed) {
  const exempt = new Set([
    ...ancestors(model, ref.source.moduleId),
    ...ancestors(model, ref.target.moduleId),
    ref.scope,
  ]);
  const nodes = [...result.modules, ...result.groups];
  if (nodes.find((n) => n.id === ref.source.moduleId)?.members) exempt.add(ref.source.moduleId);
  const scope = nodes.find((n) => n.id === ref.scope),
    gap = obstacleClearance(ref);
  return (
    changed.every((p) => pointInBounds(p, scope)) &&
    sectionSegments([{ points: changed }]).every(([a, b]) =>
      nodes.every((n) => {
        if (exempt.has(n.id)) return true;
        const pad = n.id === ref.target.moduleId ? 0 : gap;
        return !segmentCrossesInterior(a, b, {
          x: n.x - pad,
          y: n.y - pad,
          width: n.width + 2 * pad,
          height: n.height + 2 * pad,
        });
      }),
    )
  );
}
