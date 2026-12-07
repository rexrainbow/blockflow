// End-to-end checks for the Story editor (story.html, src/story).
// The diagram is input only: the player must show exactly the Block runtime's SVG.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { convertDiagram } from '../src/cli/blockchart-converter.js';
import { layoutWaveform } from '../src/lib/waveform/index.js';

// The Story editor's own test diagram and story (tests/fixtures/story): terminals at both
// ends, a group and a start Net that fans out over a shared trunk.
const fixture = async (name) =>
  JSON.parse(await readFile(new URL(`../tests/fixtures/story/${name}`, import.meta.url), 'utf8'));
const DIAGRAM = await fixture('signal-path.json');
const STORY = await fixture('signal-path.story.json');
const json = (name, value) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(value)),
});

async function laidOut(page) {
  await page.waitForFunction(() => window.__story?.layout && !window.__story.layoutPending, null, {
    timeout: 30000,
  });
}
async function openDiagram(page, doc, name = 'diagram.json') {
  await page.locator('input[type=file]').first().setInputFiles(json(name, doc));
  await laidOut(page);
}
const blur = (page) => page.evaluate(() => document.activeElement?.blur());

test.beforeEach(async ({ page }) => {
  await page.goto('/story.html');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('start screen, then a Block diagram drawn exactly as the runtime draws it', async ({ page }) => {
  await expect(page.locator('.story-start')).toBeVisible();
  await expect(page.locator('.story-stage')).toBeHidden();
  await expect(page.locator('.workspace > .outline')).toBeHidden();

  // Other diagram kinds belong to the Studio.
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(json('flow.json', { version: 1, nodes: [{ id: 'a', label: 'A' }], edges: [] }));
  await expect(page.locator('.toast.error')).toContainText('Flowcharts and statecharts open in the Studio');

  const doc = structuredClone(DIAGRAM);
  await openDiagram(page, doc);
  await expect(page.locator('.story-start')).toBeHidden();
  await expect(page.locator('.story-stage .pv-svg')).toBeVisible();
  await expect(page.locator('.workspace > .outline')).toBeVisible();
  await expect(page.locator('.workspace > .inspector')).toBeVisible();
  const reference = await convertDiagram(doc, { format: 'svg' });
  expect(await page.evaluate(() => window.__story.layout.svg)).toBe(reference.text.trimEnd());
  expect(await page.locator('.story-stage .pv-svg [data-role="connection-layer"]').count()).toBe(1);
  await expect(page.locator('.story-source')).toHaveText(doc.diagram.name);
});

test('authoring: picks, notes, story Undo/Redo, reload, story JSON with its diagram, export and reopening the export', async ({
  page,
  context,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const doc = structuredClone(DIAGRAM);
  await openDiagram(page, doc);

  // Wires: a click adds to the selected hop, Shift+click starts a new hop.
  const refs = await page.locator('.pv-wire-hit').evaluateAll((els) => els.map((e) => e.dataset.wire));
  expect(refs.length).toBeGreaterThan(1);
  await page.locator(`.pv-wire-hit[data-wire="${refs[0]}"]`).dispatchEvent('click');
  await page.locator(`.pv-wire-hit[data-wire="${refs[1]}"]`).dispatchEvent('click', { shiftKey: true });
  await expect(page.locator('.story-hop')).toHaveCount(2);
  await expect(page.locator('.story-hop.selected .story-wires li')).toHaveText([refs[1]]);

  // Blocks: a real click adds a note and focuses its text.
  await page.locator('.pv-module-hit').first().click();
  await expect(page.locator('[data-fid="story-note-0"]')).toBeFocused();
  await page.keyboard.type('Hello');
  await page.keyboard.press('Enter');
  await page.locator('[data-fid="story-step-title"]').fill('Start');
  await page.locator('[data-fid="story-step-title"]').press('Enter');
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('Start');
  await expect(page.locator('.pv-chip text', { hasText: 'Hello' })).toHaveCount(1);

  // Undo/Redo keys and buttons apply to the story.
  await blur(page);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('New step');
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('Start');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('New step');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('Start');

  // Reload: the diagram and its story come back from this browser.
  await page.reload();
  await laidOut(page);
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('Start');
  await expect(page.locator('.story-hop')).toHaveCount(2);

  // Story JSON names the diagram it was made for.
  await blur(page);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const story = JSON.parse(await readFile(await saved.path(), 'utf8'));
  expect(saved.suggestedFilename()).toMatch(/\.story\.json$/);
  expect(story.format).toBe('blockflow-story');
  expect(story.diagram.name).toBe(doc.diagram.name);
  expect(story.diagram.sha256).toMatch(/^[0-9a-f]{16}$/);

  // Export: one offline HTML page with the same player, steps and both sources.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export HTML' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/-presentation\.html$/);
  const html = await readFile(await download.path(), 'utf8');
  expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
  expect(html).toContain('id="blockflow-sources"');
  const shown = await context.newPage();
  const exportErrors = [];
  shown.on('pageerror', (e) => exportErrors.push(e.message));
  await shown.setContent(html);
  await expect(shown.locator('.pp-caption h2')).toHaveText('Start');
  await expect(shown.locator('.pv-svg [data-role="connection-layer"]')).toHaveCount(1);
  await expect(shown.locator('.pv-chip text', { hasText: 'Hello' })).toHaveCount(1);
  expect(await shown.locator('.pv-wire-hit').count()).toBe(0);
  expect(exportErrors).toEqual([]);
  await shown.close();

  // The exported page opens here again with its diagram and story, even in a fresh browser.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.story-start')).toBeVisible();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'p.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await laidOut(page);
  expect(await page.evaluate(() => JSON.stringify(window.__story.diagram))).toBe(JSON.stringify(doc));
  expect(await page.evaluate(() => JSON.stringify(window.__story.story.chapters))).toBe(
    JSON.stringify(story.chapters),
  );
  await expect(page.locator('.story-step.selected .row-label')).toHaveText('Start');
  expect(errors).toEqual([]);
});

test('a story for another diagram keeps its references and marks the missing ones', async ({ page }) => {
  await openDiagram(page, structuredClone(DIAGRAM));
  const foreign = {
    format: 'blockflow-story',
    title: 'Other',
    diagram: { name: 'Another diagram' },
    chapters: [
      {
        title: 'C',
        steps: [
          {
            title: 'S',
            hops: [{ kind: 'data', wires: ['Gone.out -> Nowhere.in'] }],
            notes: [{ module: 'Missing', text: 'x' }],
          },
        ],
      },
    ],
  };
  await page.locator('input[type=file]').first().setInputFiles(json('other.story.json', foreign));
  await expect(page.locator('.toast.error')).toContainText('made for “Another diagram”');
  await expect(page.locator('.story-step.warn')).toHaveCount(1);
  await expect(page.locator('.statusbar')).toContainText('2 story problems');
  await expect(page.locator('.story-wires li.missing')).toHaveText(['Gone.out -> Nowhere.in']);
  // Undo returns to the previous story.
  await blur(page);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.story-step.warn')).toHaveCount(0);
});

test('the test story plays over the test diagram: terminals, a shared fan-out and an overview', async ({
  page,
}) => {
  await openDiagram(page, structuredClone(DIAGRAM));
  // Every wire is pickable, including the later owner of the shared start trunk and both terminals.
  const refs = await page.locator('.pv-wire-hit').evaluateAll((els) => els.map((e) => e.dataset.wire));
  expect(refs.sort()).toEqual(
    [
      '@terminal:Clock -> Timer.clk',
      'Controller.start -> FIFO.start',
      'Controller.start -> Serializer.start',
      'FIFO.q -> Serializer.q',
      'Serializer.line -> @terminal:Pad',
      'Source.data -> FIFO.data',
      'Timer.tick -> Controller.tick',
    ].sort(),
  );
  await page.locator('input[type=file]').first().setInputFiles(json('signal-path.story.json', STORY));
  await expect(page.locator('.story-step')).toHaveCount(5);
  await expect(page.locator('.story-step.warn')).toHaveCount(0);
  await expect(page.locator('.statusbar')).toContainText('2 chapters · 5 steps');
  await expect(page.locator('.statusbar')).not.toContainText('missing');

  // The fan-out step draws both branches, shared trunk included, with their arrows.
  await page.locator('.story-step', { hasText: 'Start both stages' }).click();
  const fan = await page.evaluate(() => {
    const stage = window.__story.player.stage;
    const trunk = stage
      .querySelector('svg.pv-svg [data-role="connection-path"][data-endpoints]')
      .getAttribute('d');
    return {
      cores: stage.querySelectorAll('.pv-core').length,
      arrows: stage.querySelectorAll('.pv-arrow[opacity="1"]').length,
      trunkCovered: [...stage.querySelectorAll('.pv-core')].some((p) => p.getAttribute('d').includes(trunk)),
    };
  });
  expect(fan).toEqual({ cores: 3, arrows: 3, trunkCovered: true });
  await expect(page.locator('.pv-chip text', { hasText: 'Starts a bit' })).toHaveCount(1);

  // The overview shows every wire of its chapter; a terminal takes a note like a block.
  await page.locator('.story-step', { hasText: 'Overview' }).click();
  expect(await page.locator('.story-stage .pv-core').count()).toBe(7);
  await page.locator('.story-step', { hasText: 'Line to pad' }).click();
  await expect(page.locator('.pv-chip text', { hasText: 'Output pin' })).toHaveCount(1);
});

test('chapter waveforms: the strip, step focus and sweep, port wires, the Waveform editor round trip and export', async ({
  page,
  context,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openDiagram(page, structuredClone(DIAGRAM));
  await page.locator('input[type=file]').first().setInputFiles(json('signal-path.story.json', STORY));
  const strip = () =>
    page.evaluate(() => {
      const box = document.querySelector('.story-stage .pv-wave');
      const sheet = box?.querySelector('svg');
      const on = (attr) => [
        ...new Set(
          [...(sheet?.querySelectorAll(`[${attr}].pv-wf-on`) ?? [])].map((n) => n.getAttribute(attr)),
        ),
      ];
      return {
        visible: Boolean(box && !box.hidden),
        focus: sheet?.classList.contains('pv-wf-focus') ?? false,
        signals: on('data-signal'),
        links: [...(sheet?.querySelectorAll('[data-link].pv-wf-on') ?? [])].map(
          (n) => `${n.dataset.fromEdge} -> ${n.dataset.toEdge}`,
        ),
        markers: on('data-marker'),
        band: Boolean(sheet?.querySelector('.pv-wave-band')),
        portWires: document.querySelectorAll('.story-stage .pv-port-wire').length,
        idPrefix: sheet?.querySelector('[id]')?.id.replace(/-lane-labels$/, '') ?? null,
      };
    });
  const step = async (title) => {
    await page.locator('.story-step', { hasText: title }).click();
    return strip();
  };
  // Step 1 focuses `tick` (port Timer.tick) over ticks 0-8: its wire lights though no hop names it.
  expect(await step('Clock to timer')).toEqual({
    visible: true,
    focus: true,
    signals: ['tick'],
    links: [],
    markers: [],
    band: true,
    portWires: 1,
    idPrefix: 'blockflow-story-waveform-0',
  });
  // Band and cursor cover the lanes (runtime lanesBottom), not the footer rows or marker labels.
  const { top, lanesBottom } = layoutWaveform(STORY.chapters[0].waveform);
  expect(
    await page.evaluate(() => {
      const band = document.querySelector('.pv-wave-band'),
        head = document.querySelector('.pv-wave-head');
      return [
        +band.getAttribute('y'),
        +band.getAttribute('y') + +band.getAttribute('height'),
        +head.getAttribute('y2'),
      ];
    }),
  ).toEqual([top - 4, lanesBottom, lanesBottom]);
  // Step 2 focuses `start` and the locked link; its port wires are already hops, so none are added.
  expect(await step('Start both stages')).toMatchObject({
    signals: ['start'],
    links: ['timer_tick -> start_edge'],
    portWires: 0,
  });
  // Selecting a step shows its end; playing it sweeps the cursor from the window start.
  await blur(page);
  const x0 = await page.evaluate(() => +document.querySelector('.pv-wave-head').getAttribute('x1'));
  await page.keyboard.press('r');
  await expect
    .poll(() => page.evaluate(() => +document.querySelector('.pv-wave-head').getAttribute('x1')))
    .toBeLessThan(x0); // replay restarts the sweep at the window start
  expect(await step('Data out')).toMatchObject({ markers: ['packet'], band: false });
  expect(await step('Overview')).toMatchObject({ visible: true, focus: false });
  expect((await step('Line to pad')).visible).toBe(false); // that chapter has no waveform
  // The step editor lists the waveform's signals, links and markers to focus.
  await page.locator('.story-step', { hasText: 'Clock to timer' }).click();
  await expect(page.locator('[data-fid="story-wf-signals-tick"]')).toBeChecked();
  await page.locator('[data-fid="story-wf-signals-start"]').check();
  expect(await page.evaluate(() => window.__story.story.chapters[0].steps[0].waveform.signals)).toEqual([
    'tick',
    'start',
  ]);
  await blur(page);
  await page.keyboard.press('Control+z');

  // A waveform file for the second chapter: a second strip with its own id prefix.
  await page.locator('.story-chapter', { hasText: 'Pad' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open waveform JSON…' }).click(),
  ]);
  await chooser.setFiles({
    name: 'dshot.json',
    mimeType: 'application/json',
    buffer: await readFile(new URL('../examples/waveform/dshot.json', import.meta.url)),
  });
  expect(await step('Line to pad')).toMatchObject({ visible: true, idPrefix: 'blockflow-story-waveform-1' });

  // Round trip: edit chapter 1's waveform in the Waveform editor and send it back.
  await page.locator('.story-chapter', { hasText: 'Transmit' }).click();
  const [wave] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Edit in Waveform editor' }).click(),
  ]);
  await wave.waitForFunction(() => window.__wave?.returnTo, null, { timeout: 15000 });
  expect(new URL(wave.url()).pathname).toMatch(/\/wave\.html$/);
  await wave.evaluate(() =>
    window.__wave.apply([{ op: 'updateDocument', patch: { title: 'Edited there' } }]),
  );
  await wave.getByRole('button', { name: 'Send to Story editor' }).click();
  await expect
    .poll(() => page.evaluate(() => window.__story.story.chapters[0].waveform.title))
    .toBe('Edited there');
  await wave.close();

  // Export: both chapter SVGs, playable; the page reopens with both waveforms.
  const story = await page.evaluate(() => window.__story.story);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export HTML' }).click(),
  ]);
  const html = await readFile(await download.path(), 'utf8');
  expect([...new Set([...html.matchAll(/blockflow-story-waveform-(\d+)/g)].map((m) => m[1]))]).toEqual([
    '0',
    '1',
  ]);
  const shown = await context.newPage();
  await shown.setContent(html);
  await expect(shown.locator('.pv-wave svg')).toHaveCount(1);
  await expect(shown.locator('.pv-wave svg.pv-wf-focus')).toHaveCount(1);
  await shown.close();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'p.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await laidOut(page);
  expect(await page.evaluate(() => window.__story.story)).toEqual(story);
  expect(errors).toEqual([]);
});

test('waveform focus problems are marked and skipped; legacy timing strips are not drawn', async ({
  page,
}) => {
  await openDiagram(page, structuredClone(DIAGRAM));
  const missing = await fixture('signal-path-missing.story.json');
  await page.locator('input[type=file]').first().setInputFiles(json('missing.story.json', missing));
  await expect(page.locator('.story-step.warn')).toHaveCount(1);
  await page.locator('.story-step.warn').click();
  await expect(page.locator('.story-wires li.missing')).toHaveText(['removed_signal']);
  await expect(page.locator('.statusbar')).toContainText('1 story problem');
  // The strip still shows; the missing signal is skipped.
  await expect(page.locator('.story-stage .pv-wave')).toBeVisible();
  // Old chapter.wave / step.wave data: dropped, no strip, no problem.
  const legacy = structuredClone(STORY);
  delete legacy.chapters[0].waveform;
  for (const s of legacy.chapters[0].steps) delete s.waveform;
  legacy.chapters[0].wave = { period: 8, bits: [1], rows: [{ name: 'old', perBit: { 1: [[0, 4]] } }] };
  legacy.chapters[0].steps[0].wave = { rows: ['old'], from: 0, to: 8 };
  await page.locator('input[type=file]').first().setInputFiles(json('legacy.story.json', legacy));
  await page.locator('.story-step', { hasText: 'Clock to timer' }).click();
  await expect(page.locator('.story-stage .pv-wave')).toBeHidden();
  expect(await page.evaluate(() => 'wave' in window.__story.story.chapters[0])).toBe(false);
  await expect(page.locator('.statusbar')).not.toContainText('problem');
});

test('drawings: one Block diagram per chapter, picked per chapter, exported and reopened together', async ({
  page,
  context,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Two drawings with the same name and overlapping ids; only "wide" has the Extra block.
  const base = structuredClone(DIAGRAM);
  const wide = structuredClone(DIAGRAM);
  wide.modules.push({
    id: 'Extra',
    label: 'Extra block',
    ports: [{ id: 'in', direction: 'input', width: 1 }],
  });
  wide.connections.find((c) => c.from === 'Timer.tick').to.push('Extra.in');
  const story = {
    format: 'blockflow-story',
    version: 1,
    title: 'Two drawings',
    diagrams: [
      { id: 'base', name: base.diagram.name },
      { id: 'wide', name: wide.diagram.name },
    ],
    chapters: [
      {
        title: 'Base',
        steps: [{ title: 'Tick', hops: [{ kind: 'event', wires: ['Timer.tick -> Controller.tick'] }] }],
      },
      {
        title: 'Wide',
        diagram: 'wide',
        steps: [
          {
            title: 'Extra',
            hops: [{ kind: 'event', wires: ['Timer.tick -> Extra.in'] }],
            notes: [{ module: 'Extra', text: 'Only here' }],
          },
        ],
      },
    ],
  };
  const settled = () =>
    page.waitForFunction(() => window.__story.isOpen && !window.__story.layoutPending, null, {
      timeout: 30000,
    });
  const stageHasExtra = () =>
    page.evaluate(() =>
      Boolean(window.__story.player.stage.querySelector('svg.pv-svg [data-module="Extra"]')),
    );

  // A story with drawings brings them along; files opened with it are matched by name here.
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles([json('base.json', base), json('wide.json', wide), json('two.story.json', story)]);
  await settled();
  await expect(page.locator('.story-source')).toHaveText('2 drawings · base');
  await expect(page.locator('.story-drawing')).toHaveCount(2);
  await expect(page.locator('.statusbar')).not.toContainText('problem');
  expect(await page.evaluate(() => window.__story.drawings.get('base').svg)).toBe(
    (await convertDiagram(base, { format: 'svg' })).text.trimEnd(),
  );

  // Each chapter plays over its own drawing.
  await page.locator('.story-step', { hasText: 'Tick' }).click();
  expect(await stageHasExtra()).toBe(false);
  await page.locator('.story-step', { hasText: 'Extra' }).click();
  expect(await stageHasExtra()).toBe(true);
  await expect(page.locator('.story-stage .pv-core')).toHaveCount(1);
  await expect(page.locator('.pv-chip text', { hasText: 'Only here' })).toHaveCount(1);
  // A chapter row shows its drawing too.
  await page.locator('.story-chapter', { hasText: 'Base' }).click();
  expect(await stageHasExtra()).toBe(false);

  // Picking another drawing re-checks the chapter's references against it; Undo restores.
  await page.locator('.story-chapter', { hasText: 'Wide' }).click();
  await expect(page.locator('[data-fid="story-chapter-drawing"]')).toHaveValue('wide');
  await page.locator('[data-fid="story-chapter-drawing"]').selectOption('base');
  await expect(page.locator('.statusbar')).toContainText('2 story problems');
  expect(await page.evaluate(() => window.__story.problems)).toEqual([
    { ci: 1, si: 0, diagram: 'base', type: 'wire', ref: 'Timer.tick -> Extra.in' },
    { ci: 1, si: 0, diagram: 'base', type: 'module', ref: 'Extra' },
  ]);
  await blur(page);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.statusbar')).not.toContainText('problem');

  // Export: one page with both drawings; its chapters switch drawings.
  const authored = await page.evaluate(() => window.__story.story);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export HTML' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('Two-drawings-presentation.html');
  const html = await readFile(await download.path(), 'utf8');
  const shown = await context.newPage();
  const exportErrors = [];
  shown.on('pageerror', (e) => exportErrors.push(e.message));
  await shown.setContent(html);
  await expect(shown.locator('svg.pv-svg [data-module="Extra"]')).toHaveCount(0);
  await shown.locator('.pp-chapters button', { hasText: 'Wide' }).click();
  await expect(shown.locator('svg.pv-svg [data-module="Extra"]').first()).toBeAttached();
  await expect(shown.locator('svg.pv-svg')).toHaveCount(1);
  await shown.keyboard.press('ArrowLeft');
  await expect(shown.locator('svg.pv-svg [data-module="Extra"]')).toHaveCount(0);
  expect(exportErrors).toEqual([]);
  await shown.close();

  // Reload keeps both drawings; the export reopens with both, editable.
  await page.reload();
  await settled();
  expect(await page.evaluate(() => window.__story.drawingIds())).toEqual(['base', 'wide']);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'p.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await settled();
  expect(await page.evaluate(() => JSON.stringify(window.__story.drawings.get('wide').doc))).toBe(
    JSON.stringify(wide),
  );
  expect(await page.evaluate(() => window.__story.story)).toEqual(authored);

  // The story alone: its drawings are missing until their JSON is opened.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('input[type=file]').first().setInputFiles(json('two.story.json', story));
  await expect(page.locator('.story-chapter.warn')).toHaveCount(2);
  await page.getByRole('button', { name: 'Export HTML' }).click();
  await expect(page.locator('.toast.error').first()).toContainText(
    'Open the Block diagram JSON of base, wide first',
  );
  for (const [id, doc] of [
    ['base', base],
    ['wide', wide],
  ]) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: `Open the Block diagram JSON of ${id}` }).click(),
    ]);
    await chooser.setFiles(json(`${id}.json`, doc));
  }
  await settled();
  await expect(page.locator('.story-chapter.warn')).toHaveCount(0);

  // One diagram, then another: Add drawing keeps the chapters on the first one; Undo.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openDiagram(page, base, 'base.json');
  const single = await page.evaluate(() => JSON.stringify(window.__story.story));
  await page.locator('input[type=file]').first().setInputFiles(json('wide.json', wide));
  await page.getByRole('button', { name: 'Add drawing', exact: true }).click();
  await settled();
  expect(await page.evaluate(() => window.__story.story.diagrams.map((d) => d.id))).toEqual(['base', 'wide']);
  expect(await page.evaluate(() => window.__story.drawingOf(0))).toBe('base');
  await blur(page);
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => JSON.stringify(window.__story.story))).toBe(single);
  expect(errors).toEqual([]);
});

test('a chapter shows a waveform view: stacked windows, a step focuses one window, the export keeps both', async ({
  page,
  context,
}) => {
  const staged = JSON.parse(
    await readFile(new URL('../examples/waveform/staged-capture.json', import.meta.url), 'utf8'),
  );
  await openDiagram(page, structuredClone(DIAGRAM));
  const story = {
    format: 'blockflow-story',
    version: 1,
    title: 'Staged',
    chapters: [
      {
        title: 'Capture',
        waveform: staged,
        steps: [
          { title: 'All windows', hops: [] },
          { title: 'Guard', hops: [], waveform: { from: 40, to: 50 } },
        ],
      },
    ],
  };
  await page.locator('input[type=file]').first().setInputFiles(json('staged.story.json', story));
  // The chapter picks the view; the strip stacks its three windows.
  await page.locator('.story-chapter').click();
  await page.locator('[data-fid="story-wf-view"]').selectOption('stages');
  await page.locator('.story-step', { hasText: 'All windows' }).click();
  await expect(page.locator('.pv-wave [data-role="waveform-panel"]')).toHaveCount(3);
  await expect(page.locator('.pv-wave .pv-wf-dim')).toHaveCount(0);
  // A step focuses one window: the others dim; band and cursor stay in that window.
  await page.locator('.story-step', { hasText: 'Guard' }).click();
  await page.locator('[data-fid="story-wf-window"]').selectOption('turnaround');
  await expect(page.locator('.pv-wave .pv-wf-dim')).toHaveCount(2);
  await expect(page.locator('.pv-wave .pv-wave-head')).toHaveCount(1);
  await expect(page.locator('.statusbar')).not.toContainText('problem');
  // An unknown window is a story problem, kept in the story.
  await page.evaluate(() => {
    const s = window.__story;
    s.commit((st) => (st.chapters[0].steps[1].waveform.windowId = 'gone'));
  });
  await expect(page.locator('.statusbar')).toContainText('1 story problem');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Control+z');
  // The exported page plays the same windows; its sources keep the view and window, no geometry.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export HTML' }).click(),
  ]);
  const html = await readFile(await download.path(), 'utf8');
  const sources = JSON.parse(html.match(/id="blockflow-sources">([\s\S]*?)<\/script>/)[1]);
  expect(sources.story.chapters[0].waveformViewId).toBe('stages');
  expect(sources.story.chapters[0].steps[1].waveform.windowId).toBe('turnaround');
  expect(JSON.stringify(sources)).not.toContain('tickToX');
  const shown = await context.newPage();
  await shown.setContent(html);
  await shown.locator('.pp-steps button', { hasText: 'Guard' }).click();
  await expect(shown.locator('.pv-wave [data-role="waveform-panel"]')).toHaveCount(3);
  await expect(shown.locator('.pv-wave .pv-wf-dim')).toHaveCount(2);
  await shown.close();
});
