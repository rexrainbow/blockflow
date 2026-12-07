import { defaultSide, sideVector } from '../port-sides.js';
import { endpointEscape } from './routing-spacing.js';
import {
  EPS,
  simplifyForwardPath,
  sectionSegments,
  segmentCrossesInterior,
  rectanglesOverlap,
} from './routing-geometry.js';
import { otherNodeLabelBounds, netLabelBounds } from './boundary-labels.js';
import { sameStroke, eligibleFanoutRail, hardwareClear } from './fanout-geometry.js';
import { movableBoundaryEdge, packBoundaryPorts } from './boundary-port-plan.js';

// Only move a source when every incident branch belongs to this disposable trial.
// Other ports are fixed packing constraints, including disconnected ports.
function sourcePositions(result, model, group, source, targets, selected, cross) {
  const positions = [source[cross]];
  if (
    result.connections.some(
      (e) =>
        !selected.has(e.id) &&
        [e.source, e.target].some((p) => p.moduleId === group.id && p.portId === source.id),
    )
  )
    return positions;
  const side = source.side ?? defaultSide(source, model.layout.direction);
  const wall = group.ports.filter((p) => (p.side ?? defaultSide(p, model.layout.direction)) === side);
  if (wall.length > 16) return positions;
  const values = targets.map((p) => p[cross]).sort((a, b) => a - b),
    middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  const items = wall.map((port) => ({
    port,
    fixed: port !== source,
    desired: port === source ? median : port[cross],
  }));
  const packed = packBoundaryPorts(items, group, cross);
  if (packed && Math.abs(packed[wall.indexOf(source)] - source[cross]) > EPS)
    positions.push(packed[wall.indexOf(source)]);
  return positions;
}

function sourceLabelClear(result, source, selected) {
  if (source.style.hidden || !source.labelBounds) return true;
  const box = source.labelBounds;
  const boxes = [...otherNodeLabelBounds(result, source), ...netLabelBounds(result).filter(Boolean)];
  if (boxes.some((b) => rectanglesOverlap(box, b, 3))) return false;
  // Unlike ancestor frame rectangles, ordinary module bodies are real obstacles.
  if (result.modules.some((n) => rectanglesOverlap(box, n, 3))) return false;
  return result.connections
    .filter((e) => !selected.has(e.id))
    .every((e) =>
      sectionSegments(e.sections).every(
        ([a, b]) =>
          !segmentCrossesInterior(a, b, {
            x: box.x - 3,
            y: box.y - 3,
            width: box.width + 6,
            height: box.height + 6,
          }),
      ),
    );
}

/** Treat an unobstructed aligned fanout as a tree. Internal forks have no port
 * normal: only the actual Boundary anchor and receivers impose escape rays. */
export function directBoundaryFanouts(result, model, { quality, accept, clear }) {
  const nets = new Map(),
    refs = new Map(model.connections.map((e) => [e.id, e]));
  for (const edge of result.connections)
    if (edge.netId) {
      if (!nets.has(edge.netId)) nets.set(edge.netId, []);
      nets.get(edge.netId).push(edge.id);
    }
  let budget = 16;
  for (const ids of [...nets.values()].slice(0, 8)) {
    if (budget <= 0) break;
    if (ids.length < 2 || ids.length > 8) continue;
    const edges = ids.map((id) => result.connections.find((e) => e.id === id));
    const first = edges[0],
      group = result.groups.find((g) => g.id === first.source.moduleId);
    if (!group || group.collapsed || group.portMode !== 'boundary' || group.type === 'collection') continue;
    if (
      edges.some(
        (e) =>
          !(eligibleFanoutRail(e) || movableBoundaryEdge(e)) ||
          refs.get(e.id)?.scope !== group.id ||
          e.source.moduleId !== first.source.moduleId ||
          e.source.portId !== first.source.portId ||
          !sameStroke(e.style, first.style) ||
          !sameStroke(e.netStyle ?? e.style, first.style),
      )
    )
      continue;
    const anchor = group.ports.find((p) => p.id === first.source.portId);
    if (!anchor) continue;
    const vector = sideVector(anchor.side ?? defaultSide(anchor, model.layout.direction));
    const axis = vector.x ? 'x' : 'y',
      cross = axis === 'x' ? 'y' : 'x',
      sign = -vector[axis];
    const targets = edges.map((e) => {
      const node = result.modules.find((n) => n.id === e.target.moduleId);
      if (!node || node.members || node.type === 'concat') return null;
      const port = node.ports.find((p) => p.id === e.target.portId);
      if (!port) return null;
      const normal = sideVector(port.side ?? defaultSide(port, model.layout.direction));
      return normal[axis] === -sign ? port : null;
    });
    if (targets.some((p) => !p)) continue;
    const targetU = sign * targets[0][axis];
    if (targets.some((p) => Math.abs(sign * p[axis] - targetU) > EPS)) continue;
    const selected = new Set(ids);
    let best, bestQuality, oldQuality;
    for (const value of sourcePositions(result, model, group, anchor, targets, selected, cross)) {
      const source = structuredClone(anchor),
        delta = value - source[cross],
        moved = Math.abs(delta) > EPS;
      source[cross] = value;
      if (moved) {
        if (source.labelBounds) source.labelBounds[cross] += delta;
        if (source.labelPosition) source.labelPosition[cross] += delta;
        source.boundaryAlignment = 'peer';
      }
      const minCross = Math.min(source[cross], ...targets.map((p) => p[cross]));
      const maxCross = Math.max(source[cross], ...targets.map((p) => p[cross]));
      if (maxCross - minCross < EPS) continue;
      let lower = sign * source[axis] + Math.max(...edges.map((e) => endpointEscape(refs.get(e.id), true)));
      const label = source.style.hidden ? null : source.labelBounds;
      if (label) {
        const extent = axis === 'x' ? 'width' : 'height',
          crossExtent = cross === 'x' ? 'width' : 'height';
        if (label[cross] < maxCross + EPS && label[cross] + label[crossExtent] > minCross - EPS)
          lower = Math.max(lower, sign > 0 ? label[axis] + label[extent] + 8 : -label[axis] + 8);
      }
      const upper = targetU - Math.max(24, ...edges.map((e) => endpointEscape(refs.get(e.id), false)));
      if (lower > upper + EPS) continue;
      const preferred = Math.max(lower, Math.min(upper, targetU - 32));
      for (const u of new Set([preferred, (lower + upper) / 2, upper])) {
        if (budget-- <= 0) break;
        const trial = structuredClone(result),
          candidates = trial.connections.filter((e) => selected.has(e.id));
        const trialGroup = trial.groups.find((g) => g.id === group.id),
          trialSource = trialGroup.ports.find((p) => p.id === anchor.id);
        Object.assign(trialSource, source);
        if (moved && !sourceLabelClear(trial, trialSource, selected)) continue;
        const fork = { x: source.x, y: source.y, [axis]: sign * u };
        for (const e of candidates) {
          const target = targets[ids.indexOf(e.id)];
          e.sections = [
            { points: [{ x: source.x, y: source.y }, { ...fork }] },
            {
              points: simplifyForwardPath([
                { ...fork },
                { ...fork, [cross]: target[cross] },
                { x: target.x, y: target.y },
              ]),
            },
          ];
          e.netTrunkSections = 1;
          const { sameNetRail, fanoutClearance, ...info } = e.routingInfo ?? {};
          e.routingInfo = {
            ...info,
            method: 'shared-rail',
            reason: 'aligned-boundary-fanout',
            boundaryFanout: 'shared',
            fanoutTopology: 'single-rail',
          };
        }
        // An already preferred topology must not drift toward shorter but tighter
        // fallback coordinates on subsequent refinement calls.
        if (
          candidates.every(
            (e) =>
              JSON.stringify(e.sections) === JSON.stringify(edges.find((old) => old.id === e.id).sections),
          )
        )
          break;
        if (
          candidates.some(
            (e) =>
              !hardwareClear(
                trial,
                model,
                refs.get(e.id),
                e.sections.flatMap((s) => s.points),
              ) ||
              (label && sectionSegments(e.sections).some(([a, b]) => segmentCrossesInterior(a, b, label))),
          ) ||
          !clear(trial, model, selected)
        )
          continue;
        const old = (oldQuality ??= quality(result)),
          next = quality(trial);
        if (!accept(next, old) || next.bends > old.bends) break;
        if (!best || accept(next, bestQuality)) {
          best = trial;
          bestQuality = next;
        }
        break;
      }
    }
    if (best) Object.assign(result, best);
  }
}
