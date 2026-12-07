import { object } from './model.js';

export const viewOperationFields = {
  setView: ['view'],
  removeView: ['viewId'],
  renameView: ['viewId', 'name'],
  reorderViews: ['ids'],
  updateView: ['viewId', 'patch'],
  setWindow: ['viewId', 'window'],
  removeWindow: ['viewId', 'windowId'],
  renameWindow: ['viewId', 'windowId', 'name'],
  reorderWindows: ['viewId', 'ids'],
  updateWindow: ['viewId', 'windowId', 'patch'],
  hideSignal: ['viewId', 'windowId', 'signalId'],
  showSignal: ['viewId', 'windowId', 'signalId'],
  renameSignal: ['signalId', 'name'],
  removeSignal: ['signalId'],
};
function find(items, id, kind) {
  const item = items?.find((v) => v.id === id);
  if (!item) throw new Error(`Unknown ${kind}: ${id}`);
  return item;
}
function reorder(items, ids) {
  if (
    !Array.isArray(ids) ||
    ids.length !== items.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !items.some((v) => v.id === id))
  )
    throw new Error('ids must be a permutation of all existing ids');
  return ids.map((id) => items.find((v) => v.id === id));
}
function patch(target, value, fields) {
  object(value, fields, 'patch');
  for (const [key, field] of Object.entries(value)) {
    if (field === null && ['label', 'description'].includes(key)) delete target[key];
    else target[key] = field;
  }
}
function put(items, value) {
  const index = items.findIndex((v) => v.id === value?.id);
  if (index < 0) items.push(value);
  else items[index] = value;
}

/** Mutate only the transaction's private draft; the caller reparses each operation. */
export function editView(document, op) {
  if (op.op === 'renameSignal' || op.op === 'removeSignal') {
    const item = find(document.signals, op.signalId, 'signal');
    if (op.op === 'renameSignal') item.id = op.name;
    else document.signals = document.signals.filter((s) => s !== item);
    for (const view of document.views ?? [])
      for (const window of view.windows) {
        if (!window.hide) continue;
        window.hide =
          op.op === 'renameSignal'
            ? [...new Set(window.hide.map((id) => (id === op.signalId ? op.name : id)))]
            : window.hide.filter((id) => id !== op.signalId);
        if (!window.hide.length) delete window.hide;
      }
    return;
  }
  if (op.op === 'setView') {
    document.views ??= [];
    put(document.views, op.view);
    return;
  }
  if (op.op === 'reorderViews') {
    document.views = reorder(document.views ?? [], op.ids);
    return;
  }
  const view = find(document.views, op.viewId, 'view');
  if (op.op === 'removeView') {
    document.views = document.views.filter((v) => v !== view);
    return;
  }
  if (op.op === 'renameView') {
    view.id = op.name;
    return;
  }
  if (op.op === 'updateView') {
    patch(view, op.patch, ['label', 'description']);
    return;
  }
  if (op.op === 'setWindow') {
    put(view.windows, op.window);
    return;
  }
  if (op.op === 'reorderWindows') {
    view.windows = reorder(view.windows, op.ids);
    return;
  }
  const window = find(view.windows, op.windowId, 'window');
  switch (op.op) {
    case 'removeWindow':
      view.windows = view.windows.filter((w) => w !== window);
      break;
    case 'renameWindow':
      window.id = op.name;
      break;
    case 'updateWindow':
      patch(window, op.patch, ['from', 'to', 'label', 'description']);
      break;
    case 'hideSignal':
      find(document.signals, op.signalId, 'signal');
      if (!window.hide?.includes(op.signalId)) (window.hide ??= []).push(op.signalId);
      break;
    case 'showSignal':
      if (window.hide) {
        window.hide = window.hide.filter((id) => id !== op.signalId);
        if (!window.hide.length) delete window.hide;
      }
      break;
  }
}
