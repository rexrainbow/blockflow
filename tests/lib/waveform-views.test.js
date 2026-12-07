import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020.js';
import { DOMParser } from '@xmldom/xmldom';
import {
  parseWaveform,
  waveformProblems,
  applyWaveformOps,
  layoutWaveform,
  renderWaveformSvg,
  renderWaveformLayoutSvg,
} from '../../src/lib/waveform/index.js';
import { waveformIndex, parseStory, storyProblems, presentationData } from '../../src/lib/story/model.js';
import { applyStoryOps } from '../../src/lib/story/edit.js';

function fixture() {
  return {
    format: 'blockflow-waveform',
    version: 1,
    title: 'Window test',
    timescale: 'clk',
    length: 20,
    signals: [
      {
        id: 'a',
        width: 1,
        changes: [
          [0, 0],
          [2, 1, 'a_up'],
          [8, 0, 'a_down'],
          [14, 1, 'a_again'],
        ],
      },
      {
        id: 'b',
        width: 1,
        changes: [
          [0, 0],
          [5, 1, 'b_up'],
          [12, 0, 'b_down'],
          [18, 1, 'b_again'],
        ],
      },
      {
        id: 'bus',
        width: 8,
        changes: [
          [0, 'idle'],
          [9, 'DATA'],
          [15, 'idle'],
        ],
      },
    ],
    links: [
      { from: 'a_up', to: 'b_up' },
      { from: 'b_up', to: 'a_down' },
      { from: 'a_down', to: 'b_down' },
      { from: 'a_again', to: 'b_again' },
    ],
    markers: [
      { id: 'phase', from: 4, to: 10, label: 'Phase' },
      { id: 'point', t: 12, label: 'Point' },
    ],
    views: [
      {
        id: 'stages',
        label: 'Stages',
        windows: [
          { id: 'early', from: 0, to: 10, hide: ['bus'] },
          { id: 'middle', from: 4, to: 15 },
          { id: 'late', from: 10, to: 20, hide: ['a'] },
        ],
      },
    ],
  };
}
const schema = JSON.parse(readFileSync(new URL('../../schema/waveform.schema.json', import.meta.url)));
const validate = new Ajv2020({ strict: false }).compile(schema);
const data = (d) => {
  const { views, ...rest } = parseWaveform(d);
  return rest;
};
const edit = (d, ops, options) => applyWaveformOps(d, ops, options).document;

test('views normalize as owned data, agree with schema and have separate ID namespaces', () => {
  const raw = fixture(),
    saved = structuredClone(raw),
    parsed = parseWaveform(raw);
  assert.equal(validate(parsed), true, JSON.stringify(validate.errors));
  assert.deepEqual(parseWaveform(parsed), parsed);
  parsed.views[0].windows[0].hide.push('a');
  assert.deepEqual(raw, saved);
  raw.views.push({ id: 'a', windows: [{ id: 'early', from: 1, to: 3 }] });
  assert.doesNotThrow(() => parseWaveform(raw));
});

test('malformed view structures reject types, unknown fields and duplicate IDs', () => {
  for (const corrupt of [
    (d) => (d.views = null),
    (d) => (d.views[0].windows = []),
    (d) => (d.views[0].windows[0].from = 0.5),
    (d) => (d.views[0].windows[0].to = Number.MAX_SAFE_INTEGER + 1),
    (d) => d.views.push(structuredClone(d.views[0])),
    (d) => d.views[0].windows.push(structuredClone(d.views[0].windows[0])),
    (d) => (d.views[0].windows[0].show = ['a']),
    (d) => (d.views[0].windows[0].hide = ['a', 'a']),
    (d) => (d.views[0].windows[0].label = '\u0001'),
  ]) {
    const raw = fixture();
    corrupt(raw);
    assert.throws(() => parseWaveform(raw), /views/);
  }
});

test('range, unknown hide and empty-window problems remain editable soft state', () => {
  const raw = fixture(),
    w = raw.views[0].windows[0];
  w.from = -1;
  w.to = 30;
  w.hide = ['missing', 'a', 'b', 'bus'];
  assert.doesNotThrow(() => parseWaveform(raw));
  assert.equal(validate(raw), true);
  assert.deepEqual(
    new Set(waveformProblems(raw).map((p) => p.code)),
    new Set(['WINDOW_RANGE', 'MISSING_SIGNAL', 'EMPTY_WINDOW']),
  );
  const l = layoutWaveform(raw, { view: 'stages' });
  assert.equal(l.panels[0].invalid, true);
  assert.equal(l.panels[0].lanes.length, 0);
  assert.match(renderWaveformLayoutSvg(l), /window-problem/);
  const fixed = edit(raw, [
    { op: 'updateWindow', viewId: 'stages', windowId: 'early', patch: { from: 0, to: 10 } },
    { op: 'showSignal', viewId: 'stages', windowId: 'early', signalId: 'missing' },
    { op: 'showSignal', viewId: 'stages', windowId: 'early', signalId: 'a' },
  ]);
  assert.deepEqual(waveformProblems(fixed), []);
});

test('overlapping windows repeat eligible Links and retain original source indices', () => {
  const raw = fixture(),
    before = structuredClone(raw),
    l = layoutWaveform(raw, { view: 'stages', width: 900 });
  assert.deepEqual(
    l.panels.map((p) => p.linkRoutes.map((r) => r.index)),
    [[0, 1], [1, 2], []],
  );
  assert.deepEqual(l.linkPanels[1].windows, ['early', 'middle']);
  assert.deepEqual(
    l.notDrawnLinks.map((r) => r.index),
    [3],
  );
  assert.ok(l.notDrawnLinks[0].windows.every((w) => w.reasons.length));
  assert.deepEqual(
    l.panels.map((p) => p.lanes.map((s) => s.id)),
    [
      ['a', 'b'],
      ['a', 'b', 'bus'],
      ['b', 'bus'],
    ],
  );
  assert.equal(l.panels[1].lanes[0].segments[0].value, 1);
  assert.equal(l.panels[1].lanes[0].segments[0].from, 4);
  assert.ok(l.panels[1].pixelsPerTick < l.panels[2].pixelsPerTick);
  assert.ok(l.panels[0].ticks.every((t) => t.t >= 0 && t.t <= 10));
  assert.ok(l.panels[1].ticks.every((t) => t.t >= 4 && t.t <= 15));
  assert.deepEqual(raw, before);
  assert.deepEqual(layoutWaveform(raw, { view: 'stages', width: 900 }), l);
});

test('global hit geometry translates curves, dimensions, marker boxes and panel bounds together', () => {
  const l = layoutWaveform(fixture(), { view: 'stages' });
  assert.doesNotThrow(() => structuredClone(l));
  for (const p of l.panels) {
    assert.ok(p.bodyBox.y >= p.titleBox.y + p.titleBox.height);
    assert.ok(p.box.y + p.box.height <= l.height);
    for (let i = 0; i < p.linkRoutes.length; i++) {
      const r = p.linkRoutes[i],
        local = p.layout.linkRoutes[i];
      assert.equal(r.windowId, p.id);
      assert.equal(r.from.y, local.from.y + p.bodyBox.y);
      assert.equal(r.arrow.tip.y, local.arrow.tip.y + p.bodyBox.y);
      if (r.label) assert.equal(r.label.y, local.label.y + p.bodyBox.y);
      if (r.dimension) assert.equal(r.dimension.y, local.dimension.y + p.bodyBox.y);
    }
    for (const m of p.markers) assert.ok(m.box.y >= p.bodyBox.y);
  }
});

test('SVG scoping keeps repeated edges, links, clips and escaped titles unambiguous', () => {
  const raw = fixture();
  raw.views[0].label = '<script>&';
  raw.views[0].windows[0].description = 'safe <desc>';
  const svg = renderWaveformSvg(raw, { view: 'stages', idPrefix: 'custom' }),
    doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  assert.equal(doc.getElementsByTagName('parsererror').length, 0);
  assert.equal(doc.getElementsByTagName('script').length, 0);
  const elements = Array.from(doc.getElementsByTagName('*')),
    ids = elements.map((n) => n.getAttribute('id')).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => id.startsWith('custom-panel-')));
  assert.equal(elements.filter((n) => n.getAttribute('data-role') === 'waveform-panel').length, 3);
  assert.match(svg, /&lt;script&gt;&amp;/);
  assert.match(svg, /safe &lt;desc&gt;/);
});

test('unselected views do not change legacy SVG bytes', () => {
  const raw = fixture(),
    without = structuredClone(raw);
  delete without.views;
  assert.equal(renderWaveformSvg(raw), renderWaveformSvg(without));
  const old = JSON.parse(readFileSync(new URL('../fixtures/waveform/dshot.json', import.meta.url)));
  assert.equal(
    createHash('sha256')
      .update(renderWaveformSvg({ ...old, markers: [] }, { pixelsPerTick: 2, tickStep: 100 }))
      .digest('hex'),
    '3acd9a95551970677d839917832aa89b9c45d35b20fd7ccd8f93255f3eeb57ee',
  );
});

test('view layout rejects ambiguous scale/window options and validates even invalid-panel options', () => {
  for (const options of [
    { view: 'missing' },
    { view: 'stages', from: 0 },
    { view: 'stages', pixelsPerTick: 1 },
    { view: 'stages', width: 50 },
    { view: 'stages', panelGap: -1 },
    { view: 'stages', labelWidth: 1190 },
  ])
    assert.throws(() => layoutWaveform(fixture(), options), /options/);
  const raw = fixture();
  for (const w of raw.views[0].windows) w.from = -1;
  assert.throws(() => layoutWaveform(raw, { view: 'stages', idPrefix: 'bad<id' }), /idPrefix/);
  assert.throws(() => layoutWaveform(raw, { view: 'stages', laneHeight: 10 }), /laneHeight/);
});

test('window edits add, update, rename, reorder, hide/show and remove without editing timing data', () => {
  const raw = fixture();
  const ops = [
    { op: 'setView', view: { id: 'review', windows: [{ id: 'one', from: 0, to: 20 }] } },
    { op: 'updateView', viewId: 'review', patch: { label: 'Review', description: 'All phases' } },
    { op: 'setWindow', viewId: 'review', window: { id: 'two', from: 3, to: 10 } },
    {
      op: 'updateWindow',
      viewId: 'review',
      windowId: 'two',
      patch: { label: 'Middle', description: 'detail', from: 4 },
    },
    { op: 'hideSignal', viewId: 'review', windowId: 'two', signalId: 'bus' },
    { op: 'renameWindow', viewId: 'review', windowId: 'two', name: 'detail' },
    { op: 'reorderWindows', viewId: 'review', ids: ['detail', 'one'] },
    { op: 'renameView', viewId: 'review', name: 'review2' },
    { op: 'reorderViews', ids: ['review2', 'stages'] },
  ];
  const edited = edit(raw, ops);
  assert.deepEqual(data(edited), data(raw));
  assert.deepEqual(
    edited.views[0].windows.map((w) => w.id),
    ['detail', 'one'],
  );
  const cleaned = edit(edited, [
    { op: 'showSignal', viewId: 'review2', windowId: 'detail', signalId: 'bus' },
    { op: 'updateWindow', viewId: 'review2', windowId: 'detail', patch: { description: null } },
    { op: 'removeWindow', viewId: 'review2', windowId: 'one' },
    { op: 'removeView', viewId: 'review2' },
  ]);
  assert.deepEqual(cleaned, parseWaveform(raw));
});

test('view transactions reject invalid identities, last-window removal and bad permutations atomically', () => {
  for (const op of [
    { op: 'renameWindow', viewId: 'stages', windowId: 'early', name: 'middle' },
    { op: 'reorderViews', ids: ['missing'] },
    { op: 'hideSignal', viewId: 'stages', windowId: 'early', signalId: 'bad' },
    { op: 'updateWindow', viewId: 'stages', windowId: 'early', patch: { show: ['a'] } },
    { op: 'setView', view: { id: 'bad', windows: [] } },
  ]) {
    const raw = fixture(),
      saved = structuredClone(raw);
    assert.throws(() => edit(raw, [op]));
    assert.deepEqual(raw, saved);
  }
  const raw = fixture();
  raw.views[0].windows.splice(1);
  assert.throws(
    () => edit(raw, [{ op: 'removeWindow', viewId: 'stages', windowId: 'early' }]),
    /at least one/,
  );
});

test('signal rename/removal keeps hide references while added signals are visible by default', () => {
  const raw = fixture();
  const renamed = edit(raw, [{ op: 'renameSignal', signalId: 'a', name: 'source' }]);
  assert.deepEqual(renamed.views[0].windows[2].hide, ['source']);
  assert.deepEqual(renamed.links, raw.links);
  const added = edit(renamed, [{ op: 'setSignal', signal: { id: 'extra', width: 1, changes: [[0, 0]] } }]);
  assert.ok(
    layoutWaveform(added, { view: 'stages' }).panels.every((p) => p.lanes.some((l) => l.id === 'extra')),
  );
  const removed = edit(added, [{ op: 'removeSignal', signalId: 'source' }], { allowProblems: true });
  assert.equal(removed.views[0].windows[2].hide, undefined);
  assert.ok(waveformProblems(removed).some((p) => p.code === 'MISSING_EDGE'));
});

test('Story view/window references are indexed, soft-checked and prepared using panel geometry', () => {
  const waveform = fixture(),
    story = {
      chapters: [
        {
          title: 'Stage',
          waveform,
          waveformViewId: 'stages',
          steps: [{ title: 'Detail', waveform: { windowId: 'middle' } }],
        },
      ],
    };
  const parsed = parseStory(story);
  assert.deepEqual(storyProblems(parsed, { wires: {}, modules: {} }), []);
  assert.deepEqual(waveformIndex(waveform).views, parseWaveform(waveform).views);
  const schemaStory = JSON.parse(readFileSync(new URL('../../schema/story.schema.json', import.meta.url)));
  const ajv = new Ajv2020({ strict: false });
  ajv.addSchema(schema);
  assert.equal(ajv.compile(schemaStory)(parsed), true);
  const result = presentationData({ svg: '<svg viewBox="0 0 100 100"></svg>', story });
  assert.equal(result.chapters[0].waveformView.panels.length, 3);
  assert.equal(result.chapters[0].waveformView.viewId, 'stages');
  assert.ok(result.chapters[0].waveformView.panels[0].box.height > 0);
  const updated = applyStoryOps(
    parsed,
    [{ op: 'replace', path: '/chapters/0/steps/0/waveform/windowId', value: 'early' }],
    { wires: {}, modules: {} },
  ).document;
  assert.equal(updated.chapters[0].steps[0].waveform.windowId, 'early');
  parsed.chapters[0].waveformViewId = 'gone';
  assert.ok(storyProblems(parsed).some((p) => p.type === 'waveformView'));
  assert.ok(storyProblems(parsed).some((p) => p.type === 'waveformWindow'));
});

test('renderer refuses excessive panels and retains safe tick limits at large absolute time', () => {
  const raw = fixture();
  raw.length = 1000000000;
  raw.grid = { ticksPerBit: 100 };
  raw.views[0].windows = [{ id: 'last', from: 999999990, to: 1000000000 }];
  assert.ok(layoutWaveform(raw, { view: 'stages' }).panels[0].ticks.every((t) => t.t >= 999999990));
  raw.views[0].windows = Array.from({ length: 65 }, (_, i) => ({ id: 'window' + i, from: 0, to: 10 }));
  assert.throws(() => layoutWaveform(raw, { view: 'stages' }), /64 panels/);
});

test('hidden leading lanes retain source indices and separate visible lane indices', () => {
  const raw = fixture();
  raw.signals[2].changes[1].push('bus_set');
  raw.links.push({ from: 'b_up', to: 'bus_set' });
  raw.views[0].windows[1].hide = ['a'];
  const panel = layoutWaveform(raw, { view: 'stages' }).panels[1],
    route = panel.linkRoutes.find((r) => r.index === 4);
  assert.equal(route.from.signalIndex, 1);
  assert.equal(route.from.laneIndex, 0);
  assert.equal(route.to.signalIndex, 2);
  assert.equal(route.to.laneIndex, 1);
  assert.deepEqual(
    panel.lanes.map((l) => l.signalIndex),
    [1, 2],
  );
});

test('renaming a signal resolves and deduplicates an existing orphan hide reference', () => {
  const raw = fixture();
  raw.views[0].windows[0].hide = ['bus', 'payload'];
  const result = edit(raw, [{ op: 'renameSignal', signalId: 'bus', name: 'payload' }]);
  assert.deepEqual(result.views[0].windows[0].hide, ['payload']);
  assert.deepEqual(waveformProblems(result), []);
});
