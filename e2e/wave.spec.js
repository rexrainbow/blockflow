// End-to-end checks for the Waveform editor (wave.html, src/wave).
// Format, edits, drawing and VCD import are the runtime's (src/lib/waveform): the page must
// show the runtime SVG and turn pointer input into its operations.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { renderWaveformSvg, parseWaveform } from '../src/lib/waveform/index.js';

const fixture = async (name) =>
  readFile(new URL(`../tests/fixtures/waveform/${name}`, import.meta.url), 'utf8');
const DSHOT = JSON.parse(await fixture('dshot.json'));
const AXI_LITE = JSON.parse(
  await readFile(new URL('../examples/waveform/axi-lite-write.json', import.meta.url), 'utf8'),
);
const APB = JSON.parse(await readFile(new URL('../examples/waveform/apb.json', import.meta.url), 'utf8'));

/** Page coordinates of tick `t` on lane `lane` (offset `dy` from the lane centre). */
const at = (page, lane, t, dy = 0) =>
  page.evaluate(
    ([lane, t, dy]) => {
      const w = window.__wave,
        r = w.canvas.getBoundingClientRect(),
        l = w.geo.lanes.find((x) => x.id === lane);
      return { x: r.left + w.x(t), y: r.top + l.y + dy };
    },
    [lane, t, dy],
  );
const changes = (page, id) =>
  page.evaluate((id) => window.__wave.doc.signals.find((s) => s.id === id).changes, id);
const doc = (page) => page.evaluate(() => window.__wave.doc);
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
async function openExample(page) {
  await page.getByRole('button', { name: 'DShot example' }).click();
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  await page.evaluate(() => {
    window.__wave.zoom = 30;
    window.__wave.render();
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/wave.html');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('start screen, then the runtime drawing of the DShot example; diagrams are refused', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(page.locator('.story-start')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({
    name: 'diagram.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, modules: [] })),
  });
  await expect(page.locator('.toast.error')).toContainText('Diagrams open in the Studio');
  await openExample(page);
  expect(await doc(page)).toEqual(parseWaveform(DSHOT));
  const { svg, options } = await page.evaluate(() => ({
    svg: window.__wave.sheet.innerHTML,
    options: window.__wave.viewOptions(),
  }));
  // The browser serializes the same markup the renderer wrote.
  const reference = await page.evaluate(
    (text) => {
      const box = document.createElement('div');
      box.innerHTML = text;
      return box.innerHTML;
    },
    renderWaveformSvg(DSHOT, options),
  );
  expect(svg).toBe(reference);
  await expect(page.locator('.wv-list .row')).toHaveCount(1 + DSHOT.signals.length + 2 + 2);
  await expect(page.locator('.statusbar')).toContainText('No problems');
  expect(errors).toEqual([]);
});

test('the APB example: start screen and File menu, no problems, links join neighbouring lanes', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.getByRole('button', { name: 'APB example' }).click();
  await expect(page.locator('.wv-sheet svg [data-signal]').first()).toBeAttached();
  expect(await doc(page)).toEqual(parseWaveform(APB));
  await expect(page.locator('.statusbar')).toContainText('No problems');
  await expect(page.locator('.wv-list .row')).toHaveCount(1 + APB.signals.length + 4 + 2);
  // Control signals sit together, so every causal link stays between neighbouring lanes.
  const lanes = APB.signals.map((s) => s.id);
  const laneOf = (edge) => lanes.indexOf(APB.signals.find((s) => s.changes.some((c) => c[2] === edge)).id);
  for (const link of APB.links) expect(Math.abs(laneOf(link.to) - laneOf(link.from)), link.label).toBe(1);
  expect(
    await page.evaluate(() =>
      [...window.__wave.sheet.querySelectorAll('[data-link]')].map((g) => g.dataset.route),
    ),
  ).toEqual(['local', 'local', 'local', 'local']);
  // The grid is labelled in clock cycles (runtime text "T N"); the Label field edits it and an
  // empty Label removes it, which brings back the default "bit N".
  const gridText = () =>
    page.evaluate(() =>
      [...window.__wave.sheet.querySelectorAll('text')]
        .map((t) => t.textContent)
        .filter((t) => /^(T|C|bit) \d+$/.test(t))
        .slice(0, 2),
    );
  expect(await gridText()).toEqual(['T 0', 'T 1']);
  await page.locator('.wv-list .row', { hasText: 'Waveform settings' }).click();
  await expect(page.locator('[data-fid="w-grid-label"]')).toHaveValue('T');
  await page.locator('[data-fid="w-grid-label"]').fill('C');
  await page.locator('[data-fid="w-grid-label"]').press('Enter');
  expect(await gridText()).toEqual(['C 0', 'C 1']);
  expect((await doc(page)).grid).toEqual({ ticksPerBit: 10, offset: 5, label: 'C' });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const { current, options } = await page.evaluate(() => ({
    current: window.__wave.doc,
    options: window.__wave.exportOptions(),
  }));
  expect(await readFile(await file.path(), 'utf8')).toBe(renderWaveformSvg(current, options) + '\n');
  await page.locator('[data-fid="w-grid-label"]').fill('');
  await page.locator('[data-fid="w-grid-label"]').press('Enter');
  expect(await gridText()).toEqual(['bit 0', 'bit 1']);
  expect((await doc(page)).grid).toEqual({ ticksPerBit: 10, offset: 5 });
  // Both edits are undoable (the toolbar button: the focused field keeps its own text undo).
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await gridText()).toEqual(['T 0', 'T 1']);
  // Each link label sits beside its own curve (within 16 px of the curve's x-span) and clear of
  // every other curve, at the default scale and at Fit.
  const labelGaps = () =>
    page.evaluate(() =>
      [...window.__wave.sheet.querySelectorAll('[data-link]')].map((g) => {
        const path = g.querySelector('[data-role="link-path"]'),
          L = path.getTotalLength(),
          xs = Array.from({ length: 51 }, (_, i) => path.getPointAtLength((L * i) / 50).x),
          b = g.querySelector('[data-role="link-label"]').getBBox();
        const lo = Math.min(...xs),
          hi = Math.max(...xs);
        return Math.max(0, b.x - hi, lo - (b.x + b.width));
      }),
    );
  for (const zoom of [24, 7]) {
    await page.evaluate((z) => ((window.__wave.zoom = z), window.__wave.render()), zoom);
    for (const gap of await labelGaps()) expect(gap, `zoom ${zoom}`).toBeLessThanOrEqual(16);
  }
  // The File menu offers both examples. Loading one is an undoable replacement, so the
  // next switch asks first.
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'DShot bit encoding' }).click();
  await expect(page.locator('.statusbar')).toContainText('6 signals');
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'APB write and read' }).click();
  await page.getByRole('button', { name: 'Replace' }).click();
  expect(await doc(page)).toEqual(parseWaveform(APB));
  expect(errors).toEqual([]);
});

test('the AXI4-Lite write example: File menu, no problems, each handshake link joins neighbouring lanes', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'New waveform' }).click();
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'AXI4-Lite write' }).click();
  await expect(page.locator('.wv-sheet svg [data-signal]').first()).toBeAttached();
  expect(await doc(page)).toEqual(parseWaveform(AXI_LITE));
  await expect(page.locator('.statusbar')).toContainText('No problems');
  const lanes = AXI_LITE.signals.map((s) => s.id);
  const laneOf = (edge) =>
    lanes.indexOf(AXI_LITE.signals.find((s) => s.changes.some((c) => c[2] === edge)).id);
  for (const link of AXI_LITE.links)
    expect(Math.abs(laneOf(link.to) - laneOf(link.from)), link.label).toBe(1);
  expect(
    await page.evaluate(() =>
      [...window.__wave.sheet.querySelectorAll('[data-link]')].map((g) => g.dataset.route),
    ),
  ).toEqual(['local', 'local', 'local', 'local']);
  const texts = await page.evaluate(() =>
    [...window.__wave.sheet.querySelectorAll('text')].map((t) => t.textContent),
  );
  expect(texts).toEqual(expect.arrayContaining(['T 0', 'OKAY']));
  // Marker captions are one line and may be cut with "…"; the full label is the marker's title.
  const titles = await page.evaluate(() =>
    [...window.__wave.sheet.querySelectorAll('[data-marker] > title')].map((t) => t.textContent),
  );
  expect(titles).toEqual(['AW handshake', 'W handshake', 'B handshake']);
});

test('a long waveform: full names, tick numbers apart, Fit uses the width, names and time axis stay pinned while scrolling', async ({
  page,
}) => {
  // 5000 ticks, a 10-tick clock and long scoped names, like a captured controller trace.
  const clock = [[0, 0]];
  for (let t = 5; t < 5000; t += 5) clock.push([t, clock.length % 2]);
  const long = {
    format: 'blockflow-waveform',
    version: 1,
    title: 'Long capture',
    timescale: 'clk',
    length: 5000,
    signals: [
      { id: 'clk', label: 'Timer0 waveform / Overlay 0 to 16', scope: 'FC.TX', width: 1, changes: clock },
      {
        id: 'smp',
        label: 'TriggerSampleInput / FIFOESC sample',
        scope: 'ESC.RX',
        width: 1,
        changes: [
          [0, 0],
          [100, 1],
          [2600, 0],
        ],
      },
      {
        id: 'rdy',
        label: 'Ready',
        width: 1,
        changes: [
          [0, 0],
          [4000, 1],
        ],
      },
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `d${i}`,
        label: `Data ${i}`,
        width: 1,
        changes: [
          [0, 0],
          [400 * (i + 1), 1],
        ],
      })),
    ],
  };
  await page.locator('input[type=file]').setInputFiles({
    name: 'long.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(long)),
  });
  await page.waitForFunction(() => window.__wave.geo && window.__wave.zoom !== 24);
  const view = () =>
    page.evaluate(() => {
      const w = window.__wave,
        svg = w.sheet.querySelector('svg');
      const nums = [...svg.querySelectorAll(':scope > text')]
        .filter((t) => /^\d+$/.test(t.textContent))
        .map((t) => t.getBBox())
        .sort((a, b) => a.x - b.x);
      return {
        room: w.scroller.clientWidth - 32,
        width: w.geo.width,
        left: w.geo.left,
        tickGaps: nums.slice(1).map((b, i) => b.x - (nums[i].x + nums[i].width)),
        cut: [...svg.querySelectorAll('[data-role="signal-label"]')].filter((t) => {
          const b = t.getBBox();
          return b.x + b.width > w.geo.left - 8;
        }).length,
        pins: ['pin-x', 'pin-y'].filter((c) => w.canvas.classList.contains(c)),
      };
    });

  // Fit: the whole drawing fits the scroller and uses most of it; no names cut; numbers apart.
  let v = await view();
  expect(v.width).toBeLessThanOrEqual(v.room);
  expect(v.width).toBeGreaterThan(v.room * 0.9);
  expect(v.left).toBeGreaterThan(160);
  expect(v.cut).toBe(0);
  expect(Math.min(...v.tickGaps)).toBeGreaterThanOrEqual(4);
  expect(v.pins).toEqual([]);
  for (const zoom of [0.5, 1, 4, 12]) {
    await page.evaluate((z) => ((window.__wave.zoom = z), window.__wave.render()), zoom);
    expect(Math.min(...(await view()).tickGaps), `${zoom} px/tick`).toBeGreaterThanOrEqual(4);
  }

  // Scrolled right and down: copies of the names and the axis stay at the edges.
  await page.evaluate(() => {
    window.__wave.scroller.scrollLeft = 8000;
    window.__wave.scroller.scrollTop = 120;
  });
  await expect.poll(async () => (await view()).pins).toEqual(['pin-x', 'pin-y']);
  const names = page.locator('.wv-pin-names');
  await expect(names).toBeVisible();
  expect((await names.locator('text').allTextContents()).slice(0, 4)).toEqual([
    'FC.TX/Timer0 waveform / Overlay 0 to 16',
    'ESC.RX/TriggerSampleInput / FIFOESC sample',
    'Ready',
    'Data 0',
  ]);
  const scroller = await page.locator('.wv-scroll').boundingBox();
  const box = await names.boundingBox();
  expect(Math.abs(box.x - scroller.x)).toBeLessThan(1);
  expect(Math.abs((await page.locator('.wv-pin-axis').boundingBox()).y - scroller.y)).toBeLessThan(1);
  // A pinned name selects its signal. The pinned axis acts like the axis at rest (clears the
  // selection); the lane scrolled under it gets no range or edit.
  const lane = await page.evaluate(() => {
    const w = window.__wave;
    return w.canvas.getBoundingClientRect().top + w.geo.lanes[6].y;
  });
  await page.mouse.click(box.x + 30, lane);
  expect(await page.evaluate(() => window.__wave.sel)).toEqual({ type: 'signal', signalId: 'd3' });
  const before = JSON.stringify(await doc(page));
  await page.mouse.click(scroller.x + scroller.width / 2, scroller.y + 30);
  expect(await page.evaluate(() => window.__wave.sel)).toBeNull();
  expect(JSON.stringify(await doc(page))).toBe(before);

  // Back at the start the pins hide and the sheet is the runtime SVG alone.
  await page.evaluate(() => window.__wave.scroller.scrollTo(0, 0));
  await expect.poll(async () => (await view()).pins).toEqual([]);
  await expect(names).toBeHidden();
});

test('descriptions: a second line under a signal name, a tooltip on a link, list hints, Undo', async ({
  page,
}) => {
  await openExample(page);
  const left = () => page.evaluate(() => window.__wave.geo.left);
  const before = await left();
  // Signal: a muted second line, kept inside the names column, which widens for it.
  await page.evaluate(() => window.__wave.select({ type: 'signal', signalId: 'clock' }));
  const text = 'Timer0 overlay output, 8 slots per DShot bit';
  await page.locator('[data-fid="s-description"]').fill(text);
  await page.locator('[data-fid="s-description"]').press('Enter');
  const drawn = page.locator('.wv-sheet [data-signal="clock"] [data-role="signal-description"]');
  await expect(drawn).toHaveText(text);
  expect(await left()).toBeGreaterThan(before);
  expect(
    await drawn.evaluate((t) => {
      const b = t.getBBox();
      return b.x + b.width <= window.__wave.geo.left - 8;
    }),
  ).toBe(true);
  await expect(page.locator('.wv-list .row-label[title]').first()).toHaveAttribute(
    'title',
    `Bit clock — ${text}`,
  );
  // Link: only its label is drawn; the description is a <title> tooltip in its group.
  await page.evaluate(() => window.__wave.select({ type: 'link', index: 0 }));
  const why = 'The HI timer starts one clock after the trigger';
  await page.locator('[data-fid="l-description"]').fill(why);
  await page.locator('[data-fid="l-description"]').press('Enter');
  const group = page.locator('.wv-sheet [data-link]').first();
  await expect(group.locator(':scope > title')).toHaveText(why);
  await expect(group.locator('[data-role="link-label"]')).not.toContainText(why);
  expect((await doc(page)).links[0].description).toBe(why);
  // The export carries both, exactly as the renderer writes them.
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const { current, options } = await page.evaluate(() => ({
    current: window.__wave.doc,
    options: window.__wave.exportOptions(),
  }));
  expect(await readFile(await file.path(), 'utf8')).toBe(renderWaveformSvg(current, options) + '\n');
  // Clearing removes the field; Undo walks back to the original document.
  await page.locator('[data-fid="l-description"]').fill('');
  await page.locator('[data-fid="l-description"]').press('Enter');
  expect((await doc(page)).links[0]).not.toHaveProperty('description');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Undo' }).click();
  const back = await doc(page);
  expect(back.signals[0]).not.toHaveProperty('description');
  expect(back.links[0]).not.toHaveProperty('description');
  expect(await left()).toBe(before);
});

test('Copy JSON puts exactly the saved waveform on the clipboard from the File and Export menus', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'APB example' }).click();
  await expect(page.locator('.wv-sheet svg [data-signal]').first()).toBeAttached();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.saveJson()),
  ]);
  const saved = await readFile(await download.path(), 'utf8');
  // The OS clipboard may turn \n into \r\n on Windows; the text is otherwise identical.
  const clipboard = async () =>
    (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');

  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Copy JSON to clipboard' }).click();
  await expect(page.locator('.toasts')).toContainText(`Copied JSON · ${APB.signals.length} signals`);
  expect(await clipboard()).toBe(saved);

  // The Export menu repeats it under Source with the same name.
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('menuitem', { name: 'Save JSON', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Copy JSON to clipboard', exact: true }).click();
  await expect.poll(clipboard).toBe(saved);
});

test('Copy JSON falls back to a dialog with the waveform selected when the clipboard is blocked', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'APB example' }).click();
  await expect(page.locator('.wv-sheet svg [data-signal]').first()).toBeAttached();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('blocked')) },
    });
    document.execCommand = () => false;
  });
  const text = await page.evaluate(() => window.__wave.jsonText());
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Copy JSON to clipboard' }).click();
  const dialog = page.getByRole('dialog', { name: 'Copy JSON' });
  await expect(dialog).toContainText('The whole waveform is selected below');
  const box = dialog.getByRole('textbox', { name: 'Waveform JSON' });
  await expect(box).toHaveValue(text);
  await expect(box).toBeFocused();
  expect(await box.evaluate((el) => [el.selectionStart, el.selectionEnd])).toEqual([0, text.length]);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
});

test('pointer edits: locked drag, refused drag, range values, double-click, links, Undo and reload', async ({
  page,
}) => {
  await openExample(page);
  // Dragging hi_start 3 → 2 moves sample_edge 5 → 4 through the locked link.
  await drag(page, await at(page, 'hi', 3), await at(page, 'hi', 2));
  expect(await changes(page, 'hi')).toEqual([
    [0, 0],
    [2, 1, 'hi_start'],
    [7, 0, 'hi_done'],
  ]);
  expect((await changes(page, 'sample')).slice(0, 2)).toEqual([
    [0, 0],
    [4, 1, 'sample_edge'],
  ]);
  await expect(page.locator('.statusbar')).toContainText('1 problem'); // trigger_start → hi_start delay
  // Dragging it to 4 would push sample_edge onto its own fall: refused, nothing changes.
  const before = JSON.stringify(await doc(page));
  await drag(page, await at(page, 'hi', 2), await at(page, 'hi', 4));
  await expect(page.locator('.toast.error').first()).toBeVisible();
  expect(JSON.stringify(await doc(page))).toBe(before);
  await page.keyboard.press('Control+z');
  expect((await changes(page, 'hi'))[1]).toEqual([3, 1, 'hi_start']);

  // A drag along a lane selects ticks; X sets them.
  await drag(page, await at(page, 'tx', 12.1, 10), await at(page, 'tx', 16, 10));
  expect(await page.evaluate(() => window.__wave.sel)).toEqual({
    type: 'range',
    signalId: 'tx',
    from: 12,
    to: 16,
  });
  await page.keyboard.press('x');
  expect(await changes(page, 'tx')).toContainEqual([12, 'x']);

  // Double-click flips a bit segment; a named transition in the way refuses.
  const c = await at(page, 'clock', 12, 10);
  await page.mouse.dblclick(c.x, c.y);
  expect(await changes(page, 'clock')).toEqual([
    [0, 0],
    [1, 1, 'clock_start'],
    [2, 0],
    [8, 1],
    [17, 0],
  ]);
  const n = await at(page, 'trigger', 10, 10);
  await page.mouse.dblclick(n.x, n.y);
  await expect(page.locator('.toast.error').first()).toContainText('trigger_done');
  // Error toasts stay until dismissed; this one sits over the clock lane.
  const errorToasts = page.locator('.toast.error');
  while (await errorToasts.count())
    await errorToasts.first().getByRole('button', { name: 'Dismiss' }).click();

  // Link two unnamed transitions: both are named and the link is locked at their distance.
  const c8 = await at(page, 'clock', 8);
  await page.mouse.click(c8.x, c8.y);
  await page.getByRole('button', { name: 'Link to…' }).click();
  const t8 = await at(page, 'tx', 8);
  await page.mouse.click(t8.x, t8.y);
  expect((await doc(page)).links.at(-1)).toEqual({ from: 'clock_8', to: 'tx_8', delay: 0, locked: true });
  // Its drawing selects it; Delete removes it.
  const box = await page.evaluate(() => {
    const g = [...window.__wave.sheet.querySelectorAll('[data-link]')].find(
      (x) => x.dataset.fromEdge === 'clock_8',
    );
    const b = g.querySelector('path').getBoundingClientRect();
    return { x: b.right - 1, y: b.top + b.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  expect(await page.evaluate(() => window.__wave.sel.type)).toBe('link');
  await page.keyboard.press('Delete');
  expect((await doc(page)).links).toHaveLength(2);

  // Reload keeps the waveform; Undo history starts over.
  const kept = JSON.stringify(await doc(page));
  await page.reload();
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  expect(JSON.stringify(await doc(page))).toBe(kept);
});

test('inspector edits: bus value, generated bits, markers, signals; SVG export equals the renderer', async ({
  page,
}) => {
  await openExample(page);
  const p = await at(page, 'bus', 4);
  await page.mouse.click(p.x, p.y);
  await page.locator('[data-fid="r-value"]').fill('0xF');
  await page.locator('[data-fid="r-value"]').press('Enter');
  expect((await changes(page, 'bus'))[0]).toEqual([0, '0xF']);

  await page.locator('.wv-list .row', { hasText: 'TX 1 / 0 / 1' }).click();
  await page.locator('[data-fid="enc-bits"]').fill('010');
  await page.getByRole('button', { name: 'Generate' }).click();
  expect(await changes(page, 'tx')).toEqual([
    [0, 1],
    [3, 0],
    [8, 1],
    [14, 0],
    [16, 1],
    [19, 0],
  ]);

  await drag(page, await at(page, 'tx', 0.1, 12), await at(page, 'tx', 8, 12));
  await page.getByRole('button', { name: 'Span marker' }).click();
  expect((await doc(page)).markers.at(-1)).toMatchObject({ from: 0, to: 8 });

  await page.getByRole('button', { name: 'Add signal' }).click();
  await page.getByRole('menuitem', { name: 'Bus (8 bits)' }).click();
  await page.locator('[data-fid="s-id"]').fill('addr');
  await page.locator('[data-fid="s-id"]').press('Enter');
  expect((await doc(page)).signals.at(-1)).toMatchObject({ id: 'addr', width: 8 });
  // A lane id the runtime refuses shows its message in the field.
  await page.locator('[data-fid="s-id"]').fill('9bad');
  await page.locator('[data-fid="s-id"]').press('Enter');
  await expect(page.locator('.toast.error').first()).toBeVisible();

  // Without a grid the snap switch leaves the canvas head and nothing prints in its place.
  await page.locator('.wv-list .row', { hasText: 'Waveform settings' }).click();
  await page.getByText('Show a grid').click();
  await expect(page.locator('[data-fid="snap-tick"]')).toHaveCount(0);
  await expect(page.locator('.canvas-tools')).not.toContainText('null');
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-fid="snap-tick"]')).toHaveCount(1);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const svg = await readFile(await file.path(), 'utf8');
  const { current, options } = await page.evaluate(() => ({
    current: window.__wave.doc,
    options: window.__wave.exportOptions(),
  }));
  expect(svg).toBe(renderWaveformSvg(current, options) + '\n');
  const [json] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  expect(JSON.parse(await readFile(await json.path(), 'utf8'))).toEqual(current);
});

test('VCD import: a checklist from the runtime, the capture window by default, errors in the dialog', async ({
  page,
}) => {
  const vcd = await fixture('small.vcd');
  // Unreadable VCDs are reported before any dialog.
  await page.locator('input[type=file]').setInputFiles({
    name: 'broken.vcd',
    mimeType: 'text/plain',
    buffer: Buffer.from('$timescale 1ns $end\n$var wire 1 ! clk $end\n$enddefinitions $end\n#5\n1?\n'),
  });
  await expect(page.locator('.toast.error')).toContainText('Could not read broken.vcd');

  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'small.vcd', mimeType: 'text/plain', buffer: Buffer.from(vcd) });
  const dialog = page.locator('.modal');
  await expect(dialog).toContainText('3 signals · timescale 1ns · ticks 0–16');
  const rows = dialog.locator('.wv-vcd-row');
  await expect(rows).toHaveText([
    /top\.clk.*1 bit · wire/,
    /top\.data\[3:0\].*4 bits · reg/,
    /top\.ready.*1 bit · wire/,
  ]);
  await expect(rows.locator('input')).toHaveCount(3);
  await expect(dialog.locator('.wv-vcd-list')).not.toContainText('null');
  for (const box of await rows.locator('input').all()) await expect(box).toBeChecked();
  await expect(page.locator('[data-fid="vcd-from"]')).toHaveValue('0');
  await expect(page.locator('[data-fid="vcd-to"]')).toHaveValue('16');

  // Filter, None and an empty choice.
  await page.locator('[data-fid="vcd-filter"]').fill('data');
  await expect(rows).toHaveCount(1);
  await dialog.getByRole('button', { name: 'None' }).click();
  await page.locator('[data-fid="vcd-filter"]').fill('');
  await expect(dialog.locator('.count')).toHaveText('2 of 3');
  await dialog.getByRole('button', { name: 'All' }).click();
  await expect(dialog.locator('.count')).toHaveText('3 of 3');
  await rows.filter({ hasText: 'top.ready' }).locator('input').uncheck();
  // A window the runtime refuses keeps the dialog open with its message.
  await page.locator('[data-fid="vcd-timescale"]').fill('1us');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(dialog.locator('.field-error')).toBeVisible();
  await page.locator('[data-fid="vcd-timescale"]').fill('');
  await page.locator('[data-fid="vcd-from"]').fill('2');
  await page.locator('[data-fid="vcd-to"]').fill('10');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  const imported = await doc(page);
  expect(imported.title).toBe('small');
  expect(imported.length).toBe(8);
  expect(imported.signals).toHaveLength(2);
  expect(imported.signals[0].changes[0]).toEqual([0, 1]); // held value at the window start
  // The first document of the page has nothing to undo to.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('marker labels at the same and nearby ticks stack without overlapping and stay selectable', async ({
  page,
}) => {
  await openExample(page);
  // DShot has a span "packet" at 0 and a cursor "bit 1" at 8; add a span and a cursor at 0 and 1.
  await page.evaluate(() =>
    window.__wave.apply([
      {
        op: 'setMarkers',
        markers: [
          ...window.__wave.doc.markers,
          { id: 'head', from: 0, to: 4, label: 'header' },
          { id: 'near', t: 1, label: 'near the start' },
        ],
      },
    ]),
  );
  const labels = await page.evaluate(() =>
    [...window.__wave.sheet.querySelectorAll('[data-role="marker-label"]')].map((t) => {
      const b = t.getBoundingClientRect();
      return { id: t.closest('[data-marker]').dataset.marker, x: b.x, y: b.y, r: b.right, bottom: b.bottom };
    }),
  );
  expect(labels.map((l) => l.id).sort()).toEqual(['cursor', 'head', 'near', 'packet']);
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i],
        b = labels[j];
      const overlap = a.x < b.r && b.x < a.r && a.y < b.bottom && b.y < a.bottom;
      expect(overlap, `${a.id} and ${b.id}`).toBe(false);
    }
  // The canvas grows with the label rows, so every label is inside it and clickable.
  const canvas = await page.locator('.wv-canvas').boundingBox();
  for (const l of labels) {
    expect(l.bottom).toBeLessThanOrEqual(canvas.y + canvas.height + 0.5);
    await page.mouse.click(l.x + 2, (l.y + l.bottom) / 2);
    expect(await page.evaluate(() => window.__wave.sel), l.id).toEqual({ type: 'marker', id: l.id });
  }
  // SVG download equals the renderer with the stacked rows.
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const { current, options } = await page.evaluate(() => ({
    current: window.__wave.doc,
    options: window.__wave.exportOptions(),
  }));
  expect(await readFile(await file.path(), 'utf8')).toBe(renderWaveformSvg(current, options) + '\n');
});

test('links: a curve between neighbouring lanes, an arc across lanes, every part selects its link, linked transitions still drag, route option', async ({
  page,
}) => {
  await openExample(page);
  const routes = () =>
    page.evaluate(() => [...window.__wave.sheet.querySelectorAll('[data-link]')].map((g) => g.dataset.route));
  // start HI joins neighbouring lanes and is one S-curve; sample after HI crosses the TX lane
  // as a side arc instead of leaving the plot for a rail.
  expect(await routes()).toEqual(['local', 'arc']);
  const curves = () =>
    page.evaluate(() =>
      [...window.__wave.sheet.querySelectorAll('[data-role="link-path"]')].map((p) =>
        / C /.test(p.getAttribute('d')),
      ),
    );
  expect(await curves()).toEqual([true, true]);
  // A real click on the label, the delay dimension or the path selects "start HI"; its arrow
  // sits on hi_start, so a click there selects that transition (the one to drag).
  const parts = await page.evaluate(() => {
    const g = window.__wave.sheet.querySelector('[data-link]');
    const centre = (el) => {
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    };
    const path = g.querySelector('[data-role="link-path"]');
    const p = path.getPointAtLength(path.getTotalLength() * 0.5);
    const m = path.getScreenCTM();
    return {
      arrow: centre(g.querySelector('[data-role="link-arrow"]')),
      label: centre(g.querySelector('[data-role="link-label"]')),
      dimension: centre(g.querySelector('[data-role="delay-dimension"]')),
      path: { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f },
    };
  });
  for (const [part, at] of Object.entries(parts)) {
    await page.keyboard.press('Escape');
    await page.mouse.click(at.x, at.y);
    expect(await page.evaluate(() => window.__wave.sel), part).toEqual(
      part === 'arrow' ? { type: 'edge', signalId: 'hi', t: 3, id: 'hi_start' } : { type: 'link', index: 0 },
    );
  }
  // Where the arc crosses the TX lane next to its fall at t 6, the stroke under the pointer
  // selects the arc rather than that transition (which belongs to neither end of the link).
  // At 30 px/tick the arc passes 2 px from the fall (its runtime clearance), inside the 6 px
  // transition grab zone.
  const crossing = await page.evaluate(() => {
    const w = window.__wave;
    w.zoom = 30;
    w.render();
    const g = w.sheet.querySelectorAll('[data-link]')[1];
    const path = g.querySelector('[data-role="link-path"]'),
      L = path.getTotalLength();
    const tx = w.geo.lanes.find((l) => l.id === 'tx'),
      fall = tx.edges.find((e) => e.t === 6);
    const m = path.getScreenCTM();
    for (let i = 0; i <= 400; i++) {
      const p = path.getPointAtLength((L * i) / 400);
      if (Math.abs(p.y - tx.y) < 4 && Math.abs(p.x - fall.x) <= 6)
        return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
    }
    return null;
  });
  expect(crossing).not.toBeNull();
  await page.keyboard.press('Escape');
  await page.mouse.click(crossing.x, crossing.y);
  expect(await page.evaluate(() => window.__wave.sel)).toEqual({ type: 'link', index: 1 });
  // trigger_start starts a link path, yet its transition still drags (and the link follows its rule).
  await page.keyboard.press('Escape');
  const from = await at(page, 'hi', 7);
  const to = await at(page, 'hi', 6);
  await drag(page, from, to);
  expect(await changes(page, 'hi')).toContainEqual([6, 0, 'hi_done']);
  // Local routes like Auto.
  await page.locator('[data-fid="link-route-local"]').click();
  expect(await routes()).toEqual(['local', 'arc']);
  // The route option is a view preference: never written into the waveform, kept after reload.
  await page.locator('[data-fid="link-route-rail"]').click();
  expect(await routes()).toEqual(['rail', 'rail']);
  expect(await curves()).toEqual([false, false]);
  await page.reload();
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  expect(await routes()).toEqual(['rail', 'rail']);
  expect(JSON.stringify(await doc(page))).not.toContain('linkRoute');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const { current, options } = await page.evaluate(() => ({
    current: window.__wave.doc,
    options: window.__wave.exportOptions(),
  }));
  expect(options.linkRoute).toBe('rail');
  expect(await readFile(await file.path(), 'utf8')).toBe(renderWaveformSvg(current, options) + '\n');
  await page.locator('[data-fid="link-route-auto"]').click();
});

test('a link stroke under the pointer wins over the padded box of another link’s label or dimension', async ({
  page,
}) => {
  const local = await fixture('local-routing.json');
  await page.locator('input[type=file]').setInputFiles({
    name: 'local-routing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(local),
  });
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  // At 24 px/tick, the e3 -> e2 curve crosses the 4 px pad around the e0 -> e6 delay dimension.
  // Candidates are found in sheet units (1:1 with CSS px), then scrolled to the middle of the view.
  const spot = await page.evaluate(() => {
    const w = window.__wave;
    w.zoom = 24;
    w.render();
    const groups = [...w.sheet.querySelectorAll('[data-link]')];
    const labels = groups.flatMap((g) =>
      [...g.querySelectorAll('[data-role="link-label"], [data-role="delay-dimension"]')].map((t) => ({
        g,
        b: t.getBBox(),
      })),
    );
    const inside = (p, b, pad) =>
      p.x >= b.x - pad && p.x <= b.x + b.width + pad && p.y >= b.y - pad && p.y <= b.y + b.height + pad;
    for (const g of groups) {
      const path = g.querySelector('[data-role="link-path"]');
      const L = path.getTotalLength();
      for (let i = 0; i <= 600; i++) {
        const q = path.getPointAtLength((L * i) / 600);
        if (!labels.some(({ g: o, b }) => o !== g && inside(q, b, 4) && !inside(q, b, 0))) continue;
        const r = w.scroller.getBoundingClientRect();
        let m = path.getScreenCTM();
        w.scroller.scrollLeft += m.a * q.x + m.e - (r.left + r.width / 2);
        w.scroller.scrollTop += m.d * q.y + m.f - (r.top + r.height / 2);
        m = path.getScreenCTM();
        const v = { x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f };
        const top = document.elementsFromPoint(v.x, v.y).find((el) => el.closest('[data-link]'));
        if (top?.dataset.role === 'link-path' && top.closest('[data-link]') === g)
          return {
            ...v,
            index: w.doc.links.findIndex((l) => l.from === g.dataset.fromEdge && l.to === g.dataset.toEdge),
          };
      }
    }
    return null;
  });
  expect(spot).not.toBeNull();
  await page.keyboard.press('Escape');
  await page.mouse.click(spot.x, spot.y);
  expect(await page.evaluate(() => window.__wave.sel)).toEqual({ type: 'link', index: spot.index });
});

test('views: stacked windows drawn by the runtime, hits scoped by window, lanes hidden per window, Undo', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const staged = await readFile(new URL('../examples/waveform/staged-capture.json', import.meta.url), 'utf8');
  await page.locator('input[type=file]').setInputFiles({
    name: 'staged.json',
    mimeType: 'application/json',
    buffer: Buffer.from(staged),
  });
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  const original = await doc(page);
  await page.locator('[data-fid="wave-view"]').selectOption('stages');
  await expect(page.locator('.wv-sheet [data-role="waveform-panel"]')).toHaveCount(3);
  // The stage is the runtime's view SVG, parsed as the browser parses any markup.
  const same = await page.evaluate(
    (text) => {
      const probe = document.createElement('div');
      probe.innerHTML = text;
      return probe.innerHTML === window.__wave.sheet.innerHTML;
    },
    renderWaveformSvg(original, await page.evaluate(() => window.__wave.viewOptions())),
  );
  expect(same).toBe(true);

  // guard_start (t 40) is drawn in two windows: either copy selects the one transition.
  const point = (win, sig, t) =>
    page.evaluate(
      ({ win, sig, t }) => {
        const w = window.__wave,
          p = w.viewLayout.panels.find((x) => x.id === win);
        const lane = p.lanes.find((l) => l.id === sig);
        const r = w.scroller.getBoundingClientRect();
        w.scroller.scrollTop += lane.y + w.canvas.getBoundingClientRect().top - (r.top + r.height / 2);
        const c = w.canvas.getBoundingClientRect();
        return { x: c.left + lane.edges.find((e) => e.t === t).x, y: c.top + lane.y };
      },
      { win, sig, t },
    );
  for (const win of ['transmit', 'turnaround']) {
    await page.keyboard.press('Escape');
    const at = await point(win, 'guard', 40);
    await page.mouse.click(at.x, at.y);
    expect(await page.evaluate(() => window.__wave.sel)).toEqual({
      type: 'edge',
      signalId: 'guard',
      t: 40,
      id: 'guard_start',
    });
  }

  // A panel title selects its window; unchecking a lane hides it there only.
  await page.evaluate(() => window.__wave.select({ type: 'window', viewId: 'stages', windowId: 'receive' }));
  await page.locator('[data-fid="win-lane-reply"]').uncheck();
  expect((await doc(page)).views[0].windows[2].hide).toEqual(['request', 'tx', 'guard', 'reply']);
  expect(
    await page.evaluate(() => window.__wave.viewLayout.panels.map((p) => p.lanes.map((l) => l.id).join(','))),
  ).toEqual(['request,tx,guard', 'tx,guard,rx', 'rx']);
  // An invalid range is kept as a problem and drawn as the runtime's placeholder.
  await page.locator('[data-fid="win-from"]').fill('130');
  await page.locator('[data-fid="win-from"]').press('Enter');
  expect(await page.evaluate(() => window.__wave.problems.map((p) => p.code))).toContain('WINDOW_RANGE');
  // A new signal shows in every window; renaming it renames it in the hide lists.
  await page.evaluate(() => window.__wave.addSignal(1));
  await page.locator('[data-fid="s-win-stages-transmit"]').uncheck();
  await page.locator('[data-fid="s-id"]').fill('extra');
  await page.locator('[data-fid="s-id"]').press('Enter');
  expect((await doc(page)).views[0].windows[0].hide).toEqual(['rx', 'reply', 'extra']);
  await page.evaluate(() => document.activeElement?.blur());
  for (let i = 0; i < 5; i++) await page.keyboard.press('Control+z');
  expect(await doc(page)).toEqual(original);

  // Export draws the view at the page width; the timeline comes back unchanged.
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(() => window.__wave.exportSvg()),
  ]);
  const options = await page.evaluate(() => window.__wave.exportOptions());
  expect(options).toMatchObject({ view: 'stages', width: 1200 });
  expect(await readFile(await file.path(), 'utf8')).toBe(renderWaveformSvg(original, options) + '\n');
  await page.locator('[data-fid="wave-view"]').selectOption('');
  await expect(page.locator('.wv-sheet [data-role="waveform-panel"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('markers: the annotation row under the axis selects them; descriptions are tooltips only', async ({
  page,
}) => {
  const staged = await readFile(new URL('../examples/waveform/staged-capture.json', import.meta.url), 'utf8');
  await page.locator('input[type=file]').setInputFiles({
    name: 'staged.json',
    mimeType: 'application/json',
    buffer: Buffer.from(staged),
  });
  await expect(page.locator('.wv-sheet svg')).toBeVisible();
  // A bar, a flag and a caption, at their runtime boxes, on the timeline and in a window.
  const clickBox = async (box) => {
    const at = await page.evaluate((b) => {
      const w = window.__wave,
        r = w.scroller.getBoundingClientRect();
      let c = w.canvas.getBoundingClientRect();
      w.scroller.scrollLeft += c.left + b.x + b.width / 2 - (r.left + r.width / 2);
      w.scroller.scrollTop += c.top + b.y + b.height / 2 - (r.top + r.height / 2);
      c = w.canvas.getBoundingClientRect();
      w.select(null);
      return { x: c.left + b.x + b.width / 2, y: c.top + b.y + b.height / 2 };
    }, box);
    await page.mouse.click(at.x, at.y);
    return page.evaluate(() => window.__wave.sel);
  };
  for (const view of ['', 'stages']) {
    await page.locator('[data-fid="wave-view"]').selectOption(view);
    const annotations = await page.evaluate(() => {
      const w = window.__wave;
      return w.viewLayout ? w.viewLayout.panels.flatMap((p) => p.markerAnnotations) : w.geo.markerAnnotations;
    });
    expect(annotations.length).toBeGreaterThan(0);
    for (const m of annotations)
      for (const box of [m.barBox, m.flagBox, m.captionBox].filter(Boolean))
        expect(await clickBox(box)).toEqual({ type: 'marker', id: m.id });
  }
  // No span tint over the lanes: marker groups hold only row items, boundaries and captions.
  const roles = await page.evaluate(() => [
    ...new Set(
      [...window.__wave.sheet.querySelectorAll('[data-marker] [data-role]')].map((n) => n.dataset.role),
    ),
  ]);
  expect(roles.every((r) => r.startsWith('marker-'))).toBe(true);
  expect(roles).not.toContain('marker-span');
  // Description: set in the inspector, shown in the tooltip and the list hint, never drawn.
  await page.evaluate(() => window.__wave.select({ type: 'marker', id: 'turnaround' }));
  await page.locator('[data-fid="m-description"]').fill('Line released, receiver not yet enabled');
  await page.locator('[data-fid="m-description"]').press('Enter');
  const shown = await page.evaluate(() => ({
    title: window.__wave.sheet.querySelector('[data-marker="turnaround"] title').textContent,
    drawn: [...window.__wave.sheet.querySelectorAll('[data-marker="turnaround"] text')]
      .map((t) => t.textContent)
      .join(' '),
  }));
  expect(shown.title).toContain('Line released, receiver not yet enabled');
  expect(shown.drawn).not.toContain('receiver');
  await page.locator('[data-fid="m-description"]').fill('');
  await page.locator('[data-fid="m-description"]').press('Enter');
  expect((await doc(page)).markers.find((m) => m.id === 'turnaround')).not.toHaveProperty('description');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  expect((await doc(page)).markers.find((m) => m.id === 'turnaround').description).toBe(
    'Line released, receiver not yet enabled',
  );
});
