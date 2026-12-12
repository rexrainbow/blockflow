import { BLOCK_SIZE_UNIT, moduleGeometry } from '../geometry.js';

// Eight edit states can each have a full and a scoped view. Large layouts
// still evict earlier under the shared serialized-size budget.
const maxEntries = 16;
const maxEntryLength = 512 * 1024;
const maxTotalLength = 2 * 1024 * 1024;

// A plain rectangle's width is a minimum. Receiver slots can only raise it.
// All other geometry inputs, including ordered Port definitions, stay in key.
function viewKey(view) {
  const widths = [];
  const modules = view.modules?.map((node, i) => {
    if (
      node.width === undefined ||
      node.type === 'concat' ||
      (node.appearance?.type ?? 'rectangle') !== 'rectangle'
    )
      return node;
    const { width, ...rest } = node;
    const natural = moduleGeometry(rest, view.layout.direction);
    if (width * BLOCK_SIZE_UNIT.width > natural.width) widths.push([i, width]);
    return rest;
  });
  return { key: JSON.stringify(modules ? { ...view, modules } : view), widths: JSON.stringify(widths) };
}

/** Cache completed views only. Lengths count serialized UTF-16 units, not heap bytes. */
export function cacheLayouts(compute) {
  const entries = [];
  let total = 0;

  return async (view) => {
    const { key, widths } = viewKey(view);
    const size = key.length + widths.length;
    if (size >= maxEntryLength) return compute(view);
    const exact = (entry) => entry.widths === widths && entry.key === key;
    const hit = entries.find(exact);
    if (hit) {
      entries.splice(entries.indexOf(hit), 1);
      entries.push(hit);
      return structuredClone(hit.layout);
    }

    // Only the current first pass can select Auto receivers. Once selected,
    // equal compiled minima plus the same view imply identical fixed Ports.
    let final, shared;
    const reuse = (receivers, compiled) => {
      final = JSON.stringify([[...receivers], compiled.modules.map((node) => node.width)]);
      shared = entries.find((entry) => entry.final === final && entry.key === key);
      if (shared) return structuredClone(shared.layout);
    };
    const layout = await compute(structuredClone(view), reuse);
    // Equivalent Auto results share a private snapshot. Charge its full size
    // to each entry so eviction cannot leave an unaccounted layout behind.
    const layoutSize = shared?.layoutSize ?? JSON.stringify(layout).length;
    const length = size + (final?.length ?? 0) + layoutSize;
    // Another request for this view may have finished while ELK was running.
    if (length <= maxEntryLength && !entries.some(exact)) {
      while (entries.length >= maxEntries || total + length > maxTotalLength) {
        total -= entries.shift().length;
      }
      entries.push({
        key,
        widths,
        final,
        layout: shared?.layout ?? structuredClone(layout),
        layoutSize,
        length,
      });
      total += length;
    }
    return layout;
  };
}
