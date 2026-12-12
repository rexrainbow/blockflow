// Both the generated ELK graph and its layout are JSON data. Keep a private
// snapshot so every pass owns its ports, nested nodes and routed edge sections.
const layouts = new Map();
// Two Auto passes across multiple views can outlive the completed layout LRU.
// Let small placements share the previous eight-entry worst-case budget.
const maxEntries = 20;
const maxEntryLength = 256 * 1024;
const maxTotalLength = 2 * 1024 * 1024; // Combined input and output, in UTF-16 code units.
let total = 0;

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
  // A concurrent miss may have populated this key while ELK was running.
  if (layouts.has(key)) return layout;
  const snapshot = JSON.stringify(layout);
  const length = key.length + snapshot.length;
  if (length <= maxEntryLength) {
    while (layouts.size >= maxEntries || total + length > maxTotalLength) {
      const oldest = layouts.keys().next().value;
      total -= oldest.length + layouts.get(oldest).length;
      layouts.delete(oldest);
    }
    layouts.set(key, snapshot);
    total += length;
  }
  return layout;
}
