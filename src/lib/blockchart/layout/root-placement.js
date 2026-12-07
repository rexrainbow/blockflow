// Both the generated ELK graph and its layout are JSON data. Keep a private
// snapshot so every pass owns its ports, nested nodes and routed edge sections.
const layouts = new Map();
const maxEntries = 8;
const maxEntryLength = 256 * 1024; // Combined input and output, in UTF-16 code units.

export async function placeRoot(elk, graph) {
  const key = JSON.stringify(graph);
  if (key.length >= maxEntryLength) return elk.layout(graph);
  const cached = layouts.get(key);
  if (cached !== undefined) {
    layouts.delete(key);
    layouts.set(key, cached);
    return JSON.parse(cached);
  }

  const layout = await elk.layout(graph);
  const snapshot = JSON.stringify(layout);
  if (key.length + snapshot.length <= maxEntryLength) {
    layouts.set(key, snapshot);
    if (layouts.size > maxEntries) layouts.delete(layouts.keys().next().value);
  }
  return layout;
}
