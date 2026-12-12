const maxEntries = 8;
const maxEntryLength = 256 * 1024; // Key + geometry, in UTF-16 code units.

function geometry({ id, x, y, width, height, children }) {
  return { id, x, y, width, height, children: children?.map(geometry) };
}

/** Snapshot only the nested rectangles. ELK may mutate its input, so key it first. */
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

    const result = await compute(graph);
    const snapshot = JSON.stringify(geometry(result));
    if (key.length + snapshot.length <= maxEntryLength) {
      entries.set(key, snapshot);
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
    }
    return result;
  };
}
