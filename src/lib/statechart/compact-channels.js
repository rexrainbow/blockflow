import { labelConflicts, labelPathClear, segmentCrossesBox, transitionPaths } from './label-conflicts.js';
import { routeQuality } from './topology.js';
import { textSize } from '../shared/text.js';

const EPS = 1e-6;
const inflate = (b, n) => ({ x: b.x - n, y: b.y - n, width: b.width + 2 * n, height: b.height + 2 * n });
const overlaps = (a, b) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

function clearLabel(states, paths, edge, box) {
  const padded = inflate(box, 4);
  if (states.some((s) => overlaps(padded, s))) return false;
  for (const [other, path] of paths) {
    if (other !== edge && other.labelBounds && overlaps(padded, other.labelBounds)) return false;
    if (!labelPathClear(path, box, other === edge, other)) return false;
  }
  return true;
}

// Slide text only on its current supporting line, never onto a different branch.
function staggerLabels(layout, axis, paths) {
  const along = axis === 'x' ? 'y' : 'x',
    extent = along === 'y' ? 'height' : 'width';
  const labels = paths.filter(([edge]) => edge.labelBounds);
  for (let pass = 0; pass < 2; pass++) {
    for (const [edge, path] of labels) {
      if (clearLabel(layout.states, paths, edge, edge.labelBounds)) continue;
      const box = edge.labelBounds,
        center = edge.labelPosition;
      const margin = Math.max(14, edge.style.fontSize, edge.arrow ? edge.style.strokeWidth * 3 + 3 : 0),
        half = box[extent] / 2;
      const candidates = [];
      for (const [a, b] of path) {
        if (
          Math.abs(a[axis] - b[axis]) > EPS ||
          Math.abs(a[axis] - center[axis]) > EPS ||
          !segmentCrossesBox(a, b, box)
        )
          continue;
        const lo = Math.min(a[along], b[along]) + half + margin;
        const hi = Math.max(a[along], b[along]) - half - margin;
        const positions = [center[along], (lo + hi) / 2, lo, hi];
        // Candidate bands account for unequal and multiline text, not fixed rows.
        for (const [other] of labels)
          if (other !== edge) {
            const r = other.labelBounds;
            positions.push(r[along] - half - 8, r[along] + r[extent] + half + 8);
          }
        for (const p of [...new Set(positions)]
          .filter((p) => p >= lo && p <= hi)
          .sort((a, b) => Math.abs(a - center[along]) - Math.abs(b - center[along]) || a - b)) {
          const delta = p - center[along];
          candidates.push({ ...box, [along]: box[along] + delta });
        }
      }
      const next = candidates.find((b) => clearLabel(layout.states, paths, edge, b));
      if (next) {
        center[along] += next[along] - box[along];
        edge.labelBounds = next;
      }
    }
  }
  return labels.every(([e]) => clearLabel(layout.states, paths, e, e.labelBounds));
}

function shiftLabel(item, axis, delta) {
  item.labelPosition = { ...item.labelPosition, [axis]: item.labelPosition[axis] + delta };
  item.labelBounds = { ...item.labelBounds, [axis]: item.labelBounds[axis] + delta };
}

// A monotone coordinate transform preserves wire topology. Never shorten a state.
// Trials own their geometry. Styles and other metadata remain read-only until framing.
function squeeze(layout, axis, a, b, amount) {
  const map = (x) => (x <= a ? x + amount : x >= b ? x : b - ((b - x) * (b - a - amount)) / (b - a));
  const states = layout.states.map((state) => {
    const delta = map(state[axis]) - state[axis];
    const moved = { ...state, [axis]: state[axis] + delta };
    shiftLabel(moved, axis, delta);
    return moved;
  });
  const transitions = layout.transitions.map((edge) => {
    const sections = edge.sections.map((section) => ({
      ...section,
      points: section.points.map((p) => ({ ...p, [axis]: map(p[axis]) })),
    }));
    const moved = { ...edge, sections };
    if (edge.labelBounds) shiftLabel(moved, axis, map(edge.labelPosition[axis]) - edge.labelPosition[axis]);
    return moved;
  });
  return { ...layout, states, transitions };
}

function gaps(layout, axis) {
  const extent = axis === 'x' ? 'width' : 'height';
  const keys = [
    ...layout.states.flatMap((s) => [s[axis], s[axis] + s[extent]]),
    ...layout.transitions.flatMap((e) => [
      ...e.sections.flatMap((s) => s.points.map((p) => p[axis])),
      ...(e.labelPosition ? [e.labelPosition[axis]] : []),
    ]),
  ];
  const sorted = [...new Set(keys)].sort((a, b) => a - b);
  const clearance = Math.max(12, ...layout.transitions.map((e) => e.style.strokeWidth * 2 + 4));
  return sorted
    .slice(1)
    .map((b, i) => [sorted[i], b, clearance])
    .filter(
      ([a, b]) =>
        b - a > clearance + 1 &&
        !layout.states.some((s) => a < s[axis] + s[extent] - EPS && b > s[axis] + EPS),
    );
}

function frame(layout, axis) {
  const extent = axis === 'x' ? 'width' : 'height';
  const boxes = [
    ...layout.states,
    ...layout.transitions.filter((e) => e.labelBounds).map((e) => e.labelBounds),
    ...layout.transitions.flatMap((e) =>
      e.sections.flatMap((s) =>
        s.points.map((p) => {
          const guard = Math.max(8, e.style.strokeWidth * 1.5);
          return { [axis]: p[axis] - guard, [extent]: 2 * guard };
        }),
      ),
    ),
  ];
  const lo = Math.min(...boxes.map((b) => b[axis])),
    hi = Math.max(...boxes.map((b) => b[axis] + b[extent]));
  const shift = 24 - lo;
  for (const state of layout.states) {
    state[axis] += shift;
    state.labelPosition[axis] += shift;
    state.labelBounds[axis] += shift;
  }
  for (const edge of layout.transitions) {
    for (const section of edge.sections) for (const p of section.points) p[axis] += shift;
    if (edge.labelBounds) {
      edge.labelBounds[axis] += shift;
      edge.labelPosition[axis] += shift;
    }
  }
  layout[extent] = hi - lo + 48;
  if (layout.caption) {
    const size = textSize(layout.caption.text, { fontSize: 11 });
    if (axis === 'y') {
      layout.caption.position.y = layout.height + size.height / 2;
      layout.height += size.height + 24;
    } else layout.width = Math.max(layout.width, size.width + 48);
  }
}

/** Internal, bounded compaction. Unsafe or non-improving trials retain the baseline. */
export function compactStatechartChannels(input, direction = 'down', nodeSpacing = 40) {
  if (!input.states.length || !input.transitions.some((e) => e.labelBounds)) return input;
  const axis = ['left', 'right'].includes(direction) ? 'y' : 'x';
  const extent = axis === 'x' ? 'width' : 'height';
  const original = routeQuality(input);
  const along = axis === 'x' ? 'y' : 'x',
    alongSize = axis === 'x' ? 'height' : 'width';
  const peers = input.states.flatMap((a, i) =>
    input.states.slice(i + 1).flatMap((b) => {
      if (a[along] >= b[along] + b[alongSize] || b[along] >= a[along] + a[alongSize]) return [];
      const [first, second] = a[axis] < b[axis] ? [a, b] : [b, a];
      return [
        {
          first: first.id,
          second: second.id,
          gap: Math.min(nodeSpacing, second[axis] - first[axis] - first[extent]),
        },
      ];
    }),
  );
  const stateSpacingSafe = (trial) => {
    const states = new Map(trial.states.map((s) => [s.id, s]));
    return peers.every(
      (p) =>
        states.get(p.second)[axis] - states.get(p.first)[axis] - states.get(p.first)[extent] >= p.gap - EPS,
    );
  };
  let current = input,
    accepted = false,
    budget = 96;
  for (let pass = 0; pass < 2 && budget > 0; pass++) {
    let progress = false;
    // Increasing coordinate order keeps later gap boundaries unchanged by a squeeze.
    for (const [a, b, clearance] of gaps(current, axis)) {
      if (budget <= 0) break;
      let lo = 0,
        hi = b - a - clearance,
        best;
      for (let round = 0; round < 8 && hi - lo >= 0.5 && budget-- > 0; round++) {
        const amount = round ? (lo + hi) / 2 : hi;
        const trial = squeeze(current, axis, a, b, amount);
        // Only labels move during staggering. Discard the paths before the next squeeze.
        const paths = stateSpacingSafe(trial) && transitionPaths(trial);
        if (paths && staggerLabels(trial, axis, paths) && !labelConflicts(trial, paths).length) {
          lo = amount;
          best = trial;
        } else hi = amount;
      }
      if (best && lo >= 1) {
        current = best;
        accepted = true;
        progress = true;
      }
    }
    if (!progress) break;
  }
  if (!accepted) return input;
  // Detach the caption before framing and all remaining metadata before returning.
  current = structuredClone(current);
  frame(current, axis);
  const after = routeQuality(current);
  if (
    labelConflicts(current).length ||
    current[extent] >= input[extent] - 1 ||
    current.width > input.width + EPS ||
    current.height > input.height + EPS ||
    after.overlaps > original.overlaps ||
    after.crossings > original.crossings ||
    after.overlapLength > original.overlapLength + EPS ||
    after.bends > original.bends ||
    after.length > original.length + EPS
  )
    return input;
  return current;
}
