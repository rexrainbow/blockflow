export const segments = (edge) =>
  edge.sections.flatMap((s) => s.points.slice(1).map((p, i) => [s.points[i], p]));
export function segmentCrossesBox(a, b, r, margin = 0) {
  const x = r.x - margin,
    y = r.y - margin,
    w = r.width + 2 * margin,
    h = r.height + 2 * margin,
    eps = 1e-6;
  return Math.abs(a.y - b.y) < eps
    ? a.y > y + eps && a.y < y + h - eps && Math.max(a.x, b.x) > x + eps && Math.min(a.x, b.x) < x + w - eps
    : a.x > x + eps && a.x < x + w - eps && Math.max(a.y, b.y) > y + eps && Math.min(a.y, b.y) < y + h - eps;
}
const overlaps = (a, b) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
export function labelConflicts(layout) {
  const issues = [];
  const paths = layout.transitions.map((edge) => [edge, segments(edge)]);
  for (const [edge, path] of paths) {
    if (
      !path.length ||
      path.some(
        ([a, b]) =>
          !Number.isFinite(a.x + a.y + b.x + b.y) ||
          (Math.abs(a.x - b.x) > 1e-6 && Math.abs(a.y - b.y) > 1e-6),
      )
    )
      issues.push({ edgeId: edge.id, reason: 'Invalid orthogonal route' });
    for (const state of layout.states)
      if (path.some(([a, b]) => segmentCrossesBox(a, b, state)))
        issues.push({ edgeId: edge.id, stateId: state.id });
  }
  for (const edge of layout.transitions.filter((e) => e.labelBounds)) {
    const box = edge.labelBounds;
    for (const [other, path] of paths) {
      const hits = path.filter(([a, b]) =>
        segmentCrossesBox(a, b, box, other.id === edge.id ? 0 : 3 + other.style.strokeWidth / 2),
      );
      if (other.id === edge.id ? hits.length !== 1 : hits.length > 0)
        issues.push({ labelId: edge.id, edgeId: other.id });
    }
    for (const state of layout.states)
      if (overlaps(box, state)) issues.push({ labelId: edge.id, stateId: state.id });
    for (const other of layout.transitions)
      if (other.labelBounds && other.id !== edge.id && overlaps(box, other.labelBounds))
        issues.push({ labelId: edge.id, labelId2: other.id });
  }
  return issues;
}
