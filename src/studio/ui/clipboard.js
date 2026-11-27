import { h, modKey } from './dom.js';
import { modal } from './controls.js';

/** "4.2 KB" below 10 KB, whole kilobytes above. */
export function sizeText(text) {
  const kb = new Blob([text]).size / 1024;
  return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
}

/**
 * Copies JSON text inside a user gesture. Tries the Clipboard API, then the legacy copy
 * command, then shows a dialog with the text selected so the user can always get it.
 * Resolves true when the text reached the clipboard, false when the dialog was shown.
 */
export async function copyJsonText(text, { what = 'diagram', label = 'Diagram JSON' } = {}) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API missing or refused; try the legacy path inside this user gesture.
  }
  const area = h('textarea', { class: 'clip-buffer', readonly: '', 'aria-hidden': 'true' });
  area.value = text;
  document.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  if (copied) return true;
  const box = h('textarea', {
    class: 'input mono copy-json',
    readonly: '',
    rows: 16,
    spellcheck: 'false',
    'aria-label': label,
  });
  box.value = text;
  modal({
    title: 'Copy JSON',
    wide: true,
    body: [
      h(
        'p',
        { class: 'insp-hint' },
        `The browser blocked clipboard access. The whole ${what} is selected below: press ${modKey}+C to copy it.`,
      ),
      box,
    ],
    actions: [{ label: 'Close', variant: 'primary' }],
  });
  box.focus();
  box.select();
  return false;
}
