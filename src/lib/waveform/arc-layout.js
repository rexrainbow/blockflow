/** A side bow stays inside the plot, with separate offsets for coincident ticks. */
export function arcControls(ax, bx, distance, usedOffsets, left, right, score = () => 0, minReach = 0) {
  const base = Math.max(minReach, distance ? 24 + Math.min(distance, 32) * 4 : 12);
  const choices = [
    { side: 1, room: right - Math.max(ax, bx) },
    { side: -1, room: Math.min(ax, bx) - left },
  ].sort((a, b) => b.room - a.room);
  let best,
    bestScore = Infinity;
  for (const c of choices)
    for (let offset = 0, tried = 0; tried < 513; offset++) {
      const reach = base + offset * 2,
        sideX = c.side > 0 ? Math.max(ax, bx) + reach : Math.min(ax, bx) - reach;
      if (sideX < left + 4 || sideX > right - 4) break;
      if (!usedOffsets.every((old) => Math.abs(old - sideX) >= 8)) continue;
      tried++;
      const bow = { side: c.side, sideX, reach },
        penalty = score(bow);
      if (penalty < 1e-6) return bow;
      if (penalty < bestScore) {
        best = bow;
        bestScore = penalty;
      }
    }
  return best
    ? {
        ...best,
        clearance: {
          status: 'limited',
          reason: 'no-clear-position',
          margin: 2,
          step: 2,
          maxCandidatesPerSide: 513,
          penalty: bestScore,
        },
      }
    : undefined;
}

export function arcCurves(a, b, c, gutter) {
  const end = { x: b.x + c.side * 2, y: b.y };
  if (a.signalIndex !== b.signalIndex) {
    const direction = Math.sign(b.y - a.y),
      bend = Math.min(6, Math.abs(b.y - a.y) / 4);
    const start = { x: c.sideX, y: a.y + direction * bend },
      finish = { x: c.sideX, y: b.y - direction * bend };
    return [
      [{ x: a.x, y: a.y }, { x: c.sideX, y: a.y }, { x: c.sideX, y: a.y + (direction * bend) / 2 }, start],
      [
        start,
        { x: c.sideX, y: start.y + (finish.y - start.y) / 3 },
        { x: c.sideX, y: start.y + (2 * (finish.y - start.y)) / 3 },
        finish,
      ],
      [finish, { x: c.sideX, y: b.y - (direction * bend) / 2 }, { x: c.sideX, y: b.y }, end],
    ];
  }
  const midY = (gutter.top + gutter.bottom) / 2,
    dy = midY - a.y;
  const mid = { x: c.sideX, y: midY };
  return [
    [{ x: a.x, y: a.y }, { x: c.sideX, y: a.y }, { x: c.sideX, y: midY - dy * 0.6 }, mid],
    [mid, { x: c.sideX, y: midY + dy * 0.6 }, { x: c.sideX, y: b.y }, end],
  ];
}
