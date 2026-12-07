// One bounded LRU per runtime or layout worker. The caller builds an ordered,
// JSON-only ELK graph and only reads the returned local coordinates.
const placements = new Map();
const maxEntries = 16;
const maxKeyLength = 64 * 1024;

export async function placePartialGrid(elk, graph) {
  const key = JSON.stringify(graph);
  const cached = placements.get(key);
  if (cached) {
    placements.delete(key);
    placements.set(key, cached);
    return cached;
  }

  const { width, height, children } = await elk.layout(graph);
  const placement = { width, height, children: children.map(({ id, x, y }) => ({ id, x, y })) };
  if (key.length <= maxKeyLength) {
    placements.set(key, placement);
    if (placements.size > maxEntries) placements.delete(placements.keys().next().value);
  }
  return placement;
}
