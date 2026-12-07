// Exact de Casteljau subdivisions bound continuous curves, not just sample points.
const box = (x, y, width, height) => ({ x, y, width, height });
const bounds = (points) => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return box(
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  );
};
const intersects = (a, b, gap = 4) =>
  a.x + a.width + gap > b.x &&
  b.x + b.width + gap > a.x &&
  a.y + a.height + gap > b.y &&
  b.y + b.height + gap > a.y;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
function hulls(points, depth = 6) {
  if (!depth) return [bounds(points)];
  const [a, b, c, d] = points,
    ab = mid(a, b),
    bc = mid(b, c),
    cd = mid(c, d),
    abc = mid(ab, bc),
    bcd = mid(bc, cd),
    m = mid(abc, bcd);
  return [...hulls([a, ab, abc, m], depth - 1), ...hulls([m, bcd, cd, d], depth - 1)];
}
const labelBox = (label) => box(label.x, label.y - 12, label.width, label.height ?? 16);
const dimensionBox = (dim) => box(Math.min(dim.x1, dim.x2), dim.y - 10, Math.abs(dim.x2 - dim.x1), 14);

/** Initial interval packing is independent of lane y and therefore of gutter growth. */
export function annotationRows(plans, count, x) {
  const rows = Array.from({ length: count }, () => []);
  const stable = plans.some((p) => p.route === 'arc');
  for (const p of plans) {
    if (p.route === 'rail' || (!p.labelText && p.link.delay === undefined)) continue;
    const a = x(p.a.t),
      b = x(p.b.t),
      center = (a + b) / 2;
    const low = Math.min(
      p.labelText ? center - p.labelWidth / 2 : Infinity,
      p.link.delay !== undefined ? Math.min(a, b) : Infinity,
    );
    const high = Math.max(
      p.labelText ? center + p.labelWidth / 2 : -Infinity,
      p.link.delay !== undefined ? Math.max(a, b) : -Infinity,
    );
    const span = Math.max(1, Math.ceil(((p.labelHeight ?? 16) + (p.link.delay !== undefined ? 18 : 0)) / 36));
    let row = stable ? rows[p.gutter].length : 0;
    while (
      !stable &&
      Array.from({ length: span }, (_, i) => rows[p.gutter][row + i] ?? []).some((items) =>
        items.some(([l, r]) => !(high + 8 <= l || r + 8 <= low)),
      )
    )
      row++;
    if (stable) p.annotationRow = row;
    for (let i = 0; i < span; i++) {
      rows[p.gutter][row + i] ??= [];
      rows[p.gutter][row + i].push([low, high]);
    }
  }
  return rows.map((r) => r.length);
}

/** Returns a gutter needing one more row, or undefined once placement succeeds. */
export function placeLocalAnnotations(routes, gutters, left, allowFar = false, labelRight = Infinity) {
  const arcSheet = routes.some((r) => r.route === 'arc');
  const keepNearby = !allowFar && arcSheet;
  const strokeGroups = routes.map((r) => ({
    bounds: bounds(r.points),
    boxes:
      r.pathKind !== 'polyline'
        ? (r.curves ?? [r.points]).flatMap((curve) => hulls(curve))
        : r.points.slice(1).map((p, i) => bounds([p, r.points[i]])),
  }));
  const arrows = routes.map((r) => bounds(r.arrow.points));
  const placed = routes
    .filter((r) => r.route === 'rail')
    .flatMap((r) => (r.dimension ? [dimensionBox(r.dimension)] : []));
  for (const route of routes) {
    if (route.route === 'rail' || (!route.label && !route.dimension)) continue;
    const g = gutters[route.gutter],
      width = route.label?.width ?? 0;
    const strokes = strokeGroups
      .filter((group) => group.bounds.y + group.bounds.height >= g.top - 4 && group.bounds.y <= g.bottom + 4)
      .flatMap((group) => group.boxes);
    const xs = route.samples.map((p) => p.x),
      low = Math.min(...xs),
      high = Math.max(...xs);
    const center = Math.min(labelRight - width - 8, Math.max(left + 3, (low + high - width) / 2)),
      right = Math.min(labelRight - width - 8, Math.max(high, route.from.x, route.to.x) + 4),
      leftSide = Math.max(left + 3, low - width - 4);
    let chosen;
    const modes =
      route.route === 'arc' ? ['center', 'left', 'right', 'shift'] : ['center', 'right', 'left', 'shift'];
    if (Number.isFinite(labelRight)) modes.push('shift-left');
    for (const mode of modes) {
      for (let row = route.annotationRow ?? 0; row < g.trackCount && !chosen; row++)
        for (const position of ['above', 'below', ...(row === g.trackCount - 1 ? ['bottom'] : [])]) {
          const below = position !== 'above';
          const y = g.top + row * 36;
          const label = route.label
            ? {
                ...route.label,
                x: mode === 'center' ? center : mode === 'left' ? leftSide : right,
                y:
                  position === 'bottom'
                    ? g.bottom - 5 - (route.label.height ?? 16) + 16
                    : y + (below ? 30 : 14),
              }
            : undefined;
          const dimension = route.dimension
            ? { ...route.dimension, y: y + (below ? 10 : 36 + (route.label?.height ?? 16) - 16) }
            : undefined;
          if (label && (label.y - 12 < g.top || label.y + 4 + (label.height ?? 16) - 16 > g.bottom - 1))
            continue;
          const dimBox = dimension ? dimensionBox(dimension) : undefined;
          if (dimBox && placed.some((b) => intersects(dimBox, b))) continue;
          if (label && mode === 'shift' && arcSheet) {
            const l = labelBox(label),
              obstacles = [
                ...[...strokes, ...arrows].map((b) => ({ b, gap: 2 })),
                ...[...placed, ...(dimBox ? [dimBox] : [])].map((b) => ({ b, gap: 4 })),
              ]
                .filter(({ b, gap }) => l.y + l.height + gap > b.y && b.y + b.height + gap > l.y)
                .sort((a, b) => a.b.x - b.b.x);
            for (const { b, gap } of obstacles)
              if (intersects(labelBox(label), b, gap)) label.x = b.x + b.width + gap + 0.01;
          }
          if (label && mode === 'shift' && !arcSheet) {
            const l = labelBox(label),
              obstacles = [...strokes, ...arrows, ...placed, ...(dimBox ? [dimBox] : [])]
                .filter((b) => l.y + l.height + 4 > b.y && b.y + b.height + 4 > l.y)
                .sort((a, b) => a.x - b.x);
            for (const b of obstacles) if (intersects(labelBox(label), b)) label.x = b.x + b.width + 8;
          }
          if (label && mode === 'shift-left') {
            const l = labelBox(label);
            const obstacles = [
              ...[...strokes, ...arrows].map((b) => ({ b, gap: 2 })),
              ...[...placed, ...(dimBox ? [dimBox] : [])].map((b) => ({ b, gap: 4 })),
            ]
              .filter(({ b, gap }) => l.y + l.height + gap > b.y && b.y + b.height + gap > l.y)
              .sort((a, b) => b.b.x - a.b.x);
            for (const { b, gap } of obstacles)
              if (intersects(labelBox(label), b, gap)) label.x = b.x - label.width - gap - 0.01;
          }
          const l = label ? labelBox(label) : undefined;
          if (l && (l.x < left + 3 || l.x + l.width > labelRight - 8)) continue;
          if (keepNearby && l && Math.max(0, l.x - high, low - l.x - l.width) > 16) continue;
          if (
            (l && [...strokes, ...arrows].some((b) => intersects(l, b, 2))) ||
            (l && [...placed, ...(dimBox ? [dimBox] : [])].some((b) => intersects(l, b)))
          )
            continue;
          chosen = { label, dimension, row, placement: mode };
          break;
        }
      if (chosen) break;
    }
    if (!chosen) return route.gutter;
    route.label = chosen.label;
    route.dimension = chosen.dimension;
    route.row = chosen.row;
    route.labelPlacement = chosen.placement;
    if (chosen.label) {
      const gap = Math.max(0, chosen.label.x - high, low - chosen.label.x - chosen.label.width);
      if (gap > 16) route.labelClearance = { reason: 'no-nearby-space', gap };
      placed.push(labelBox(chosen.label));
    }
    if (chosen.dimension) placed.push(dimensionBox(chosen.dimension));
  }
}
