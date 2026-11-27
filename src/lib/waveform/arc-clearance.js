// Cross-lane arcs turn within 6px at each end and have a fixed-x middle.
// Keep that whole middle at least 2px off crossed transitions/grid lines.
export function arcClearance(a, b, lanes, corridors, grid) {
  if (a.signalIndex === b.signalIndex)
    return (bow) =>
      corridors.reduce(
        (v, c) => v + (bow.sideX >= c.left - 2 && bow.sideX <= c.right + 2 ? c.bottom - c.top : 0),
        0,
      );
  const low = Math.min(a.signalIndex, b.signalIndex),
    high = Math.max(a.signalIndex, b.signalIndex);
  const transitions = lanes
    .filter((lane) => lane.index >= low && lane.index <= high)
    .flatMap((lane) => lane.xs);
  const lines = [...transitions, ...grid];
  return (bow) => {
    let penalty = 0;
    for (const x of lines) penalty += Math.max(0, 2 - Math.abs(bow.sideX - x));
    for (const c of corridors)
      if (bow.sideX >= c.left - 2 && bow.sideX <= c.right + 2) penalty += c.bottom - c.top;
    return penalty;
  };
}
