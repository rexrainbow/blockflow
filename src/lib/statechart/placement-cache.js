// Four candidates per spacing round. Keep several recent edits per Worker.
const maxEntries = 16;
const maxEntryLength = 256 * 1024; // Input + geometry, in serialized UTF-16 code units.

function placementGeometry({ width, height, children, edges }) {
  return {
    width,
    height,
    children: children.map(({ id, x, y, width, height, ports }) => ({
      id,
      x,
      y,
      width,
      height,
      ports: ports.map(({ id, x, y }) => ({ id, x, y })),
    })),
    edges: edges.map(({ id, sections }) => ({
      id,
      sections: sections?.map(({ startPoint, bendPoints, endPoint }) => ({
        startPoint,
        bendPoints,
        endPoint,
      })),
    })),
  };
}

/** Input order, priorities and spacing all affect ELK. Capture the key before ELK runs. */
export function cachePlacements(compute) {
  const entries = new Map();
  return async (graph) => {
    const key = JSON.stringify(graph);
    if (key.length >= maxEntryLength) return compute(graph);
    const hit = entries.get(key);
    if (hit !== undefined) {
      entries.delete(key);
      entries.set(key, hit);
      return JSON.parse(hit);
    }

    const layout = await compute(graph);
    const snapshot = JSON.stringify(placementGeometry(layout));
    if (key.length + snapshot.length <= maxEntryLength) {
      entries.set(key, snapshot);
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    }
    return layout;
  };
}
