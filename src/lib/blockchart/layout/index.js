import { scopeModel } from './scope.js';
import { visibleModel } from './visibility.js';
import { receiverLabels, signalModel } from './signals.js';
import { layoutPass } from './pipeline.js';
import { withGridBlockMinimums } from './grid-minimums.js';
import { cacheLayouts } from './layout-cache.js';

export class DiagramLayoutError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'DiagramLayoutError';
  }
}

const layoutView = cacheLayouts(async (model, reuse) => {
  const selected = receiverLabels(model);
  const first = await layoutPass(signalModel(model, selected));
  const final = receiverLabels(model, first);
  if (![...final].some((id) => !selected.has(id))) return first;
  const compiled = signalModel(model, final);
  return reuse?.(final, compiled) ?? layoutPass(compiled);
});

/** Scope and project before lookup so invalid view requests always fail. */
export async function layoutDiagram(model, options = {}) {
  try {
    const view = visibleModel(scopeModel(withGridBlockMinimums(model), options.rootGroupId));
    return await layoutView(view);
  } catch (cause) {
    if (cause instanceof DiagramLayoutError) throw cause;
    throw new DiagramLayoutError(`Layout failed: ${cause.message}`, { cause });
  }
}
