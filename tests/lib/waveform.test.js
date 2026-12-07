import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { DOMParser } from '@xmldom/xmldom';
import {
  parseWaveform,
  waveformProblems,
  applyWaveformOps,
  layoutWaveform,
  renderWaveformSvg,
  importVcd,
  listVcdSignals,
  snapWaveformTime,
} from '../../src/lib/waveform/index.js';

const fixture = () =>
  JSON.parse(readFileSync(new URL('../fixtures/waveform/dshot.json', import.meta.url), 'utf8'));
const vcd = () => readFileSync(new URL('../fixtures/waveform/small.vcd', import.meta.url), 'utf8');
const lane = (document, id) => document.signals.find((s) => s.id === id);

test('waveform normalization owns input, agrees with schema and retains edge IDs and scopes', () => {
  const raw = fixture(),
    saved = structuredClone(raw),
    document = parseWaveform(raw);
  assert.deepEqual(parseWaveform(document), document);
  assert.deepEqual(waveformProblems(document), []);
  const schema = JSON.parse(readFileSync(new URL('../../schema/waveform.schema.json', import.meta.url)));
  const validate = new Ajv2020({ strict: false }).compile(schema);
  assert.equal(validate(document), true, JSON.stringify(validate.errors));
  document.signals[0].changes[0][1] = 1;
  assert.deepEqual(raw, saved);
});

test('structural errors carry field paths, with integer times and width limits', () => {
  for (const change of [
    (d) => {
      d.signals[1].id = d.signals[0].id;
    },
    (d) => {
      d.signals[1].changes[1][2] = 'clock_start';
    },
    (d) => {
      d.signals[1].changes[1][0] = 1.5;
    },
    (d) => {
      d.signals[1].changes[2][0] = 2;
    },
    (d) => {
      d.signals[1].changes[0][0] = 1;
    },
    (d) => {
      d.signals[1].changes[1][1] = 2;
    },
    (d) => {
      d.signals[5].changes[0][1] = 16;
    },
    (d) => {
      d.signals[5].changes[0][1] = 'b10000';
    },
    (d) => {
      d.signals[5].changes[0][1] = '0x10';
    },
    (d) => {
      d.signals[1].changes[1][1] = 0;
    },
    (d) => {
      d.signals[1].changes[0].push('initial');
      d.links[0].from = 'initial';
    },
  ]) {
    const document = fixture();
    change(document);
    assert.throws(
      () => parseWaveform(document),
      (error) => Boolean(error.path) && /signals|links/.test(error.message),
    );
  }
});

test('draft problems retain missing links and report delay and duration paths', () => {
  const raw = fixture();
  raw.links.push({ from: 'missing', to: 'hi_start' });
  raw.links[0].delay = 9;
  raw.signals[0].changes.push([25, 1]);
  raw.markers[0].t = 26;
  const parsed = parseWaveform(raw),
    problems = waveformProblems(parsed);
  assert.equal(parsed.links.at(-1).from, 'missing');
  assert.ok(problems.some((p) => p.code === 'MISSING_EDGE' && p.path === 'links[2].from'));
  assert.ok(problems.some((p) => p.code === 'DELAY_MISMATCH' && p.path === 'links[0].delay'));
  assert.ok(problems.some((p) => p.path === 'signals[0].changes[7]'));
  assert.ok(problems.some((p) => p.path === 'markers[0]'));
});

test('moving an edge follows locked chains atomically and rejects neighbour crossings', () => {
  const raw = fixture(),
    saved = structuredClone(raw);
  const result = applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'trigger_start', to: 1 }]);
  assert.equal(lane(result.document, 'trigger').changes[1][0], 1);
  assert.equal(lane(result.document, 'hi').changes[1][0], 2);
  assert.equal(lane(result.document, 'sample').changes[1][0], 4);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(raw, saved);
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'trigger_start', to: 4 }]),
    /ops\[0\]/,
  );
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'trigger_start', to: 6 }]),
    /ops\[0\]/,
  );
  assert.throws(() => applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'gone', to: 2 }]), /Unknown edge/);
  const unnamed = applyWaveformOps(raw, [{ op: 'moveEdge', signalId: 'tx', t: 6, to: 7 }]);
  assert.equal(lane(unnamed.document, 'tx').changes[1][0], 7);
  const draft = applyWaveformOps(
    raw,
    [{ op: 'moveEdge', edgeId: 'trigger_start', to: 1, followLocked: false }],
    { allowProblems: true },
  );
  assert.equal(draft.problems[0].code, 'DELAY_MISMATCH');
  assert.deepEqual(raw, saved);
});

test('locked graphs terminate for cycles and reject conflicting constraints', () => {
  const raw = fixture();
  lane(raw, 'hi').changes[1][0] = 2;
  raw.links = [
    { from: 'trigger_start', to: 'hi_start', delay: 0, locked: true },
    { from: 'hi_start', to: 'trigger_start', delay: 0, locked: true },
  ];
  const result = applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'trigger_start', to: 1 }]);
  assert.equal(lane(result.document, 'hi').changes[1][0], 1);
  raw.links[1].delay = 1;
  assert.throws(() => applyWaveformOps(raw, [{ op: 'followLocked' }]), /Conflicting/);
  const stale = fixture();
  lane(stale, 'hi').changes[1][0] = 4;
  assert.deepEqual(applyWaveformOps(stale, [{ op: 'followLocked' }]).document, parseWaveform(fixture()));
});

test('shift, insertion and deletion preserve time 0, markers and valid edge references', () => {
  const raw = fixture();
  const shifted = applyWaveformOps(raw, [
    { op: 'shiftRange', signalIds: ['trigger', 'hi', 'sample'], from: 1, to: 8, delta: 1 },
  ]).document;
  assert.equal(lane(shifted, 'trigger').changes[1][0], 3);
  assert.equal(lane(shifted, 'sample').changes[1][0], 6);
  const inserted = applyWaveformOps(raw, [{ op: 'insertTicks', at: 8, count: 2 }]).document;
  assert.equal(inserted.length, 26);
  assert.equal(inserted.markers[0].t, 10);
  assert.deepEqual(
    applyWaveformOps(inserted, [{ op: 'deleteTicks', from: 8, to: 10 }]).document,
    parseWaveform(raw),
  );
  const origin = applyWaveformOps(raw, [{ op: 'insertTicks', at: 0, count: 2 }]).document;
  assert.ok(origin.signals.every((s) => s.changes[0][0] === 0));
  assert.ok(
    applyWaveformOps(raw, [{ op: 'deleteTicks', from: 0, to: 1 }]).document.signals.every(
      (s) => s.changes[0][0] === 0,
    ),
  );
  assert.throws(() => applyWaveformOps(raw, [{ op: 'deleteTicks', from: 2, to: 4 }]), /referenced edge/);
});

test('setting a range splits and coalesces values and protects named transitions', () => {
  const raw = fixture(),
    before = structuredClone(raw);
  const edited = applyWaveformOps(raw, [
    { op: 'setValue', signalId: 'tx', from: 4, to: 10, value: 0 },
  ]).document;
  assert.deepEqual(lane(edited, 'tx').changes, [
    [0, 1],
    [4, 0],
    [10, 1],
    [11, 0],
    [16, 1],
    [22, 0],
  ]);
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'setValue', signalId: 'trigger', from: 1, to: 4, value: 1 }]),
    /named edge/,
  );
  assert.deepEqual(raw, before);
});

test('bit encoding uses the bit grid including its offset', () => {
  const raw = fixture();
  const encoded = applyWaveformOps(raw, [
    { op: 'encodeBits', signalId: 'tx', bits: [1, 0, 1], zeroHigh: 3, oneHigh: 6 },
  ]).document;
  assert.deepEqual(lane(encoded, 'tx').changes, lane(raw, 'tx').changes);
  const offset = applyWaveformOps(raw, [
    { op: 'updateDocument', patch: { grid: { ticksPerBit: 8, offset: 2 } } },
    { op: 'encodeBits', signalId: 'tx', bits: [1, 0], zeroHigh: 3, oneHigh: 6 },
  ]).document;
  assert.deepEqual(lane(offset, 'tx').changes, [
    [0, 0],
    [2, 1],
    [8, 0],
    [10, 1],
    [13, 0],
  ]);
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'encodeBits', signalId: 'tx', bits: [0], zeroHigh: 9, oneHigh: 6 }]),
    /exceed/,
  );
  const nrz = applyWaveformOps(raw, [
    { op: 'encodeBits', signalId: 'tx', bits: [1, 1, 0], zeroHigh: 0, oneHigh: 8 },
  ]).document;
  assert.deepEqual(lane(nrz, 'tx').changes, [
    [0, 1],
    [16, 0],
  ]);
});

test('tick and bit snapping return bounded integer coordinates', () => {
  const raw = fixture();
  assert.equal(snapWaveformTime(raw, 1.6), 2);
  assert.equal(snapWaveformTime(raw, -4), 0);
  assert.equal(snapWaveformTime(raw, 100), 24);
  assert.equal(snapWaveformTime(raw, 5, 'bit'), 8);
  raw.grid.offset = 2;
  assert.equal(snapWaveformTime(raw, 0, 'bit'), 2);
  assert.equal(snapWaveformTime(raw, 24, 'bit'), 18);
  const generated = applyWaveformOps(fixture(), [
    { op: 'updateDocument', patch: { grid: { ticksPerBit: 8 } } },
    { op: 'encodeBits', signalId: 'tx', bits: [1], oneHigh: 6, zeroHigh: 3 },
  ]);
  assert.equal(generated.document.grid.offset, 0);
});

test('batch failures and reference repair are atomic', () => {
  const raw = fixture(),
    before = structuredClone(raw);
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'updateDocument', patch: { title: 'New' } }, { op: 'bad' }]),
    /ops\[1\]/,
  );
  assert.deepEqual(raw, before);
  const replaced = applyWaveformOps(raw, [
    { op: 'setLinks', links: [{ from: 'future', to: 'hi_start' }] },
    { op: 'nameEdge', signalId: 'clock', t: 8, name: 'future' },
  ]);
  assert.deepEqual(replaced.problems, []);
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'moveEdge', edgeId: 'hi_start', to: 4, followLocked: 'no' }]),
    /boolean/,
  );
});

test('waveform SVG is deterministic, escaped, immutable and exposes selectable timing identities', () => {
  const raw = fixture();
  raw.title = '<script>&';
  raw.signals[0].label = '<Clock>';
  const saved = structuredClone(raw),
    svg = renderWaveformSvg(raw);
  assert.equal(renderWaveformSvg(raw), svg);
  assert.deepEqual(raw, saved);
  const errors = [],
    doc = new DOMParser({ onError: (l, m) => errors.push(m) }).parseFromString(svg, 'image/svg+xml');
  assert.deepEqual(errors, []);
  assert.equal(doc.getElementsByTagName('script').length, 0);
  const elements = Array.from(doc.getElementsByTagName('*'));
  assert.ok(elements.some((e) => e.getAttribute('data-edge-id') === 'trigger_start'));
  assert.ok(elements.some((e) => e.getAttribute('data-link') === 'trigger_start -> hi_start'));
  assert.ok(elements.some((e) => e.getAttribute('data-marker') === 'cursor'));
  assert.ok(
    elements.some((e) => e.getAttribute('data-role') === 'bit-grid' && e.getAttribute('data-t') === '8'),
  );
  assert.ok(
    elements.some(
      (e) => e.getAttribute('data-role') === 'value-segment' && e.getAttribute('data-signal') === 'bus',
    ),
  );
  const window = layoutWaveform(raw, { from: 8, to: 16 });
  assert.ok(window.lanes.every((s) => s.segments.every((v) => v.from >= 8 && v.to <= 16)));
  assert.throws(() => renderWaveformSvg({ ...raw, length: 1000000 }), /display limit/);
  assert.throws(() => renderWaveformSvg({ ...raw, length: 8888 }), /display limit/);
});

test('VCD imports scoped vectors, x/z, initial values and shared identifier aliases', () => {
  const parsed = importVcd(vcd());
  assert.deepEqual(waveformProblems(parsed), []);
  assert.equal(parsed.timescale, '1ns');
  assert.equal(parsed.length, 16);
  assert.equal(parsed.signals[1].scope, 'top');
  assert.equal(parsed.signals[1].changes[1][1], 'b1010');
  assert.equal(parsed.signals[1].changes[2][1], 'bxxzz');
  assert.equal(parsed.signals[2].changes[0][1], 'x');
  assert.equal(parsed.signals[2].changes[1][1], 'z');
  const alias = vcd().replace('$upscope $end', '$var wire 1 ! alias $end\n$upscope $end');
  const imported = importVcd(alias);
  assert.deepEqual(imported.signals[0].changes, imported.signals[3].changes);
  assert.equal(imported.signals[3].label, 'alias');
});

test('VCD windows rebase held values and conversion requires exact integer ticks', () => {
  const window = importVcd(vcd(), { signals: ['top.data'], from: 2, to: 8 });
  assert.equal(window.signals.length, 1);
  assert.equal(window.length, 6);
  assert.deepEqual(window.signals[0].changes, [
    [0, 'b1010'],
    [6, 'bxxzz'],
  ]);
  const fine = importVcd(vcd(), { timescale: '1ps' });
  assert.equal(fine.length, 16000);
  assert.throws(() => importVcd(vcd(), { timescale: '10ns' }), /fractional ticks/);
  assert.throws(() => importVcd(vcd(), { signals: ['missing'] }), /unknown VCD name/);
});

test('VCD rejects malformed and oversized input with explicit bounds', () => {
  assert.throws(() => importVcd(vcd(), { maxSignals: 1 }), /maxSignals/);
  assert.equal(importVcd(vcd(), { maxSignals: 1, signals: ['top.clk'] }).signals.length, 1);
  assert.throws(() => importVcd(vcd(), { maxBytes: 20 }), /maxBytes/);
  assert.throws(() => importVcd(vcd(), { maxChanges: 4 }), /maxChanges/);
  assert.throws(() => importVcd(vcd().replace('#8', '#1')), /time must not decrease/);
  assert.throws(() => importVcd(vcd().replace('b1010', 'b11111')), /width/);
  assert.throws(() => importVcd('$scope module top'), /unterminated/);
  assert.throws(() => importVcd(vcd().replace(/\$end\r?\n#2/, '\n#2')), /dump/);
  assert.deepEqual(
    importVcd(vcd().replaceAll('!', '$end')).signals[0].changes,
    importVcd(vcd()).signals[0].changes,
  );
});

test('VCD inspection lists aliases and ranges without allocating imported lanes', () => {
  const source = vcd().replace('$upscope $end', '$var wire 1 ! alias $end\n$upscope $end');
  const result = listVcdSignals(source);
  assert.deepEqual(result, listVcdSignals(source));
  assert.equal(result.timescale, '1ns');
  assert.equal(result.firstTimestamp, 0);
  assert.equal(result.lastTimestamp, 16);
  assert.equal(result.signals.length, 4);
  assert.deepEqual(result.signals[1], {
    name: 'top.data[3:0]',
    reference: 'top.data',
    width: 4,
    type: 'reg',
    scope: 'top',
  });
  assert.equal(result.signals[3].name, 'top.alias');
  for (const { name, reference } of result.signals) {
    assert.equal(importVcd(source, { signals: [name] }).signals.length, 1);
    assert.equal(importVcd(source, { signals: [reference] }).signals.length, 1);
  }
  const declarations = Array.from({ length: 300 }, (_, i) => `$var wire 4096 c${i} s${i} $end`).join('\n');
  const header = `${declarations}\n$enddefinitions $end`;
  assert.equal(listVcdSignals(header, { maxChanges: 1 }).signals.length, 300);
  assert.deepEqual(listVcdSignals('$enddefinitions $end'), {
    signals: [],
    timescale: 'tick',
    firstTimestamp: 0,
    lastTimestamp: 0,
  });
  assert.equal(listVcdSignals('$enddefinitions $end #7 #9').firstTimestamp, 7);
});

test('VCD inspection shares import validation paths and enforces declaration and input bounds', () => {
  const badSources = [
    vcd().replace('#8', '#1'),
    vcd().replace('b1010', 'b11111'),
    vcd().replace('0!', '0unknown'),
    '$scope module top',
    vcd().replace(/\$end\r?\n#2/, '\n#2'),
    vcd().replace('$var wire', '$var real'),
  ];
  for (const source of badSources) {
    let importedError;
    try {
      importVcd(source);
    } catch (error) {
      importedError = error.message;
    }
    assert.ok(importedError);
    assert.throws(
      () => listVcdSignals(source),
      (error) => error.message === importedError,
    );
  }
  for (const api of [listVcdSignals, importVcd]) {
    assert.throws(() => api(vcd(), { maxDeclarations: 2 }), /vcd.var:.*maxDeclarations/);
    assert.throws(() => api(vcd(), { maxBytes: 20 }), /vcd:.*maxBytes/);
    assert.throws(() => api(vcd(), { maxChanges: 4 }), /vcd.changes:.*maxChanges/);
    assert.throws(() => api(vcd(), { maxDeclarations: 0 }), /options.maxDeclarations/);
  }
  assert.throws(() => listVcdSignals(vcd(), { signals: [] }), /options.signals/);
});

test('marker labels use nonoverlapping deterministic rows and clipped window starts', () => {
  const raw = fixture();
  raw.links = [];
  raw.markers = [
    { id: 'a', from: 0, to: 24, label: 'packet' },
    { id: 'b', from: 0, to: 8, label: 'second packet' },
    { id: 'c', t: 1, label: '<nearby>' },
    { id: 'd', t: 16, label: 'later' },
    { id: 'unlabelled', t: 2 },
  ];
  const saved = structuredClone(raw);
  const layout = layoutWaveform(raw);
  assert.deepEqual(
    layout.markerLabels.map((m) => m.row),
    [0, 1, 2, 1],
  );
  for (const a of layout.markerLabels) {
    for (const b of layout.markerLabels) {
      if (a.id !== b.id && a.row === b.row) assert.ok(a.x + a.width + 8 <= b.x || b.x + b.width + 8 <= a.x);
    }
    assert.ok(a.y < layout.height);
    assert.ok(a.x + a.width <= layout.width);
  }
  const single = layoutWaveform({ ...raw, markers: [raw.markers[0]] });
  assert.equal(layout.annotationRow.rowCount, 4);
  assert.equal(layout.height, single.height + 72);
  assert.equal(layout.plotBottom, single.plotBottom + 72);
  const window = layoutWaveform(raw, { from: 4, to: 12 });
  assert.deepEqual(
    window.markerLabels.map((m) => m.id),
    ['a', 'b'],
  );
  assert.equal(window.markerLabels[0].x, window.markerLabels[1].x);
  assert.notEqual(window.markerLabels[0].y, window.markerLabels[1].y);
  const multiline = layoutWaveform({ ...raw, markers: [{ id: 'multiline', t: 24, label: 'long\nlabel' }] });
  assert.ok(multiline.markerLabels[0].x + multiline.markerLabels[0].width <= multiline.width);
  const svg = renderWaveformSvg(raw);
  assert.equal(svg, renderWaveformSvg(raw));
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const labels = Array.from(doc.getElementsByTagName('text')).filter(
    (e) => e.getAttribute('data-role') === 'marker-label',
  );
  assert.equal(labels.length, 4);
  assert.equal(labels[2].textContent, '<nearby>');
  assert.equal(new Set(labels.slice(0, 3).map((e) => e.getAttribute('y'))).size, 3);
  assert.deepEqual(raw, saved);
});

const routingFixture = () =>
  JSON.parse(readFileSync(new URL('../fixtures/waveform/local-routing.json', import.meta.url), 'utf8'));
const routeLength = (r) =>
  r.points.slice(1).reduce((n, p, i) => n + Math.abs(p.x - r.points[i].x) + Math.abs(p.y - r.points[i].y), 0);

test('DShot local links reflect causal distance and keep their complete identity groups', () => {
  const raw = fixture(),
    saved = structuredClone(raw),
    local = layoutWaveform(raw),
    rail = layoutWaveform(raw, { linkRoute: 'rail' });
  assert.deepEqual(
    local.linkRoutes.map((r) => r.route),
    ['local', 'arc'],
  );
  assert.deepEqual(
    local.linkRoutes.map((r) => r.dimension.x2 - r.dimension.x1),
    [24, 48],
  );
  for (const [i, r] of local.linkRoutes.entries()) {
    if (r.route === 'local') {
      assert.ok(routeLength(r) < routeLength(rail.linkRoutes[i]) / 2);
      const g = local.gutters[r.gutter];
      assert.ok(r.dimension.y + 4 < g.bottom);
      assert.equal(r.pathKind, 'cubic');
    } else {
      assert.equal(r.route, 'arc');
      assert.equal(r.reason, undefined);
      assert.ok(r.dimension.y < local.lanesBottom);
    }
    if (r.route === 'local')
      assert.ok(
        r.samples.every((p) => p.x >= Math.min(r.from.x, r.to.x) && p.x <= Math.max(r.from.x, r.to.x)),
      );
    assert.ok(r.label.x + r.label.width <= local.width);
  }
  const svg = renderWaveformSvg(raw);
  assert.equal(svg, renderWaveformSvg(raw));
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const groups = Array.from(doc.getElementsByTagName('g')).filter((g) => g.hasAttribute('data-link'));
  assert.equal(groups.length, 2);
  for (const [index, g] of groups.entries()) {
    assert.equal(g.getAttribute('data-route'), local.linkRoutes[index].route);
    assert.ok(g.getAttribute('data-from-edge'));
    assert.ok(g.getAttribute('data-to-edge'));
    const children = Array.from(g.getElementsByTagName('*'));
    for (const role of ['link-path', 'link-arrow', 'link-label', 'delay-dimension'])
      assert.ok(children.some((e) => e.getAttribute('data-role') === role));
    assert.match(g.textContent, /clk/);
  }
  assert.deepEqual(raw, saved);
});

test('shared gutters grow in author order and rail measurements have separate footer rows', () => {
  const raw = routingFixture(),
    l = layoutWaveform(raw),
    old = layoutWaveform({ ...raw, links: [] });
  assert.deepEqual(
    l.linkRoutes.map((r) => r.route),
    ['arc', 'arc', 'arc', 'local', 'arc'],
  );
  assert.deepEqual(
    l.linkRoutes.slice(0, 3).map((r) => r.track),
    [0, 1, 2],
  );
  assert.equal(l.gutters[1].trackCount, 5);
  assert.ok(l.linkRoutes.slice(0, 3).every((r) => r.reason === 'annotation-space'));
  assert.equal(l.gutters[1].linkCount, 3);
  assert.ok(l.lanes[2].y > old.lanes[2].y);
  const far = l.linkRoutes.at(-1);
  assert.equal(far.route, 'arc');
  assert.ok(far.points.every((p) => p.x >= l.left && p.x <= l.right));
  assert.ok(far.dimension.y < l.lanesBottom);
  assert.ok(far.dimension.y + 4 < l.plotBottom);
  for (const r of l.linkRoutes) {
    if (!r.label) continue;
    for (const other of l.linkRoutes) {
      if (other.pathKind !== 'polyline')
        for (const curve of other.curves ?? [other.points]) {
          for (let i = 0; i <= 2000; i++) {
            const t = i / 2000,
              u = 1 - t,
              w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
            const p = {
              x: curve.reduce((v, q, j) => v + q.x * w[j], 0),
              y: curve.reduce((v, q, j) => v + q.y * w[j], 0),
            };
            assert.ok(
              p.x < r.label.x - 1 ||
                p.x > r.label.x + r.label.width + 1 ||
                p.y < r.label.y - 13 ||
                p.y > r.label.y + 5 + (r.label.height ?? 16) - 16,
            );
          }
        }
    }
  }
});

test('auto fallback and forced routing have explicit lane and track thresholds', () => {
  const raw = routingFixture();
  raw.links = [
    { from: 'e0', to: 'e1' },
    { from: 'e0', to: 'e2' },
  ];
  for (const linkRoute of ['auto', 'local'])
    assert.deepEqual(
      layoutWaveform(raw, { linkRoute }).linkRoutes.map((r) => r.route),
      ['local', 'arc'],
    );
  raw.links = Array.from({ length: 9 }, () => ({ from: 'e1', to: 'e2', delay: 1 }));
  const l = layoutWaveform(raw, { pixelsPerTick: 200 });
  assert.equal(l.linkRoutes.filter((r) => r.route === 'local').length, 8);
  assert.equal(l.linkRoutes[8].route, 'arc');
  assert.equal(layoutWaveform(raw, { linkRoute: 'local', pixelsPerTick: 200 }).linkRoutes[8].route, 'arc');
  raw.links = Array.from({ length: 33 }, () => ({ from: 'e1', to: 'e2' }));
  const crowded = layoutWaveform(raw, { linkRoute: 'local', pixelsPerTick: 200 });
  assert.equal(crowded.linkRoutes.length, 33);
  assert.ok(crowded.linkRoutes.some((r) => r.route === 'arc'));
  assert.throws(() => layoutWaveform(raw, { linkRoute: 'unknown' }), /options.linkRoute/);
});

test('link routing handles upward arrows, same-lane loops, zero delay and skipped endpoints', () => {
  const raw = routingFixture();
  raw.links = [
    { from: 'e3', to: 'e2', label: 'up <&' },
    { from: 'e0fall', to: 'e1', delay: 0 },
  ];
  const l = layoutWaveform(raw);
  assert.equal(l.linkRoutes[0].arrow.direction.x, -1);
  assert.equal(l.linkRoutes[0].arrow.direction.y, 0);
  assert.equal(l.linkRoutes[1].dimension.x1, l.linkRoutes[1].dimension.x2);
  assert.match(renderWaveformSvg(raw), /up &lt;&amp;/);
  const svgDoc = new DOMParser().parseFromString(renderWaveformSvg(raw), 'image/svg+xml');
  const arrow = Array.from(svgDoc.getElementsByTagName('polygon')).find(
    (e) => e.getAttribute('data-role') === 'link-arrow',
  );
  const coords = arrow.getAttribute('points').split(/[ ,]/).map(Number);
  assert.ok(coords[2] > coords[0]); // Left-pointing horizontal arrow.
  const single = { ...raw, signals: [raw.signals[0]], links: [{ from: 'e0', to: 'e0fall', delay: 1 }] };
  const one = layoutWaveform(single);
  assert.ok(one.linkRoutes[0].dimension.y < one.plotBottom);
  assert.equal(one.linkRoutes[0].route, 'arc');
  assert.equal(one.linkRoutes[0].pathKind, 'cubic-chain');
  assert.deepEqual(layoutWaveform({ ...raw, links: [{ from: 'gone', to: 'e2' }] }).linkRoutes, []);
  assert.deepEqual(layoutWaveform(fixture(), { from: 8, to: 16 }).linkRoutes, []);
  assert.throws(() => layoutWaveform(raw, { pixelsPerTick: 1e308 }), /dimensions/);
  assert.deepEqual(layoutWaveform({ ...raw, signals: [], links: [] }).gutters, []);
});

test('lane bounds include grown gutters and exclude rail measurements and marker labels', () => {
  for (const raw of [fixture(), routingFixture()]) {
    for (const linkRoute of ['auto', 'local', 'rail']) {
      const l = layoutWaveform(raw, { linkRoute });
      assert.ok(l.lanesBottom >= l.lanes.at(-1).y + l.laneHeight / 2);
      assert.ok(l.plotBottom >= l.lanesBottom + 16);
      assert.ok(l.height > l.plotBottom);
      for (const r of l.linkRoutes) {
        if (r.route !== 'rail') assert.ok(r.dimension === undefined || r.dimension.y + 4 < l.lanesBottom);
        else if (r.dimension)
          assert.ok(r.dimension.y - 10 > l.lanesBottom && r.dimension.y + 4 < l.plotBottom);
      }
      const labels = Array.from({ length: 4 }, (_, i) => ({
        id: 'label' + i,
        t: 0,
        label: 'same tick ' + i,
      }));
      const grown = layoutWaveform({ ...raw, markers: labels }, { linkRoute });
      const dy = grown.annotationRow.box.height - l.annotationRow.box.height;
      assert.equal(grown.lanesBottom, l.lanesBottom + dy);
      assert.equal(grown.plotBottom, l.plotBottom + dy);
      assert.ok(grown.height > l.height);
      assert.ok(grown.markerLabels.every((label) => label.y + 3 <= grown.top));
    }
  }
  const raw = routingFixture();
  const base = layoutWaveform({ ...raw, links: [] });
  assert.ok(layoutWaveform(raw).lanesBottom > base.lanesBottom);
  assert.equal(layoutWaveform(raw, { linkRoute: 'rail' }).lanesBottom, base.lanesBottom);
  const one = layoutWaveform({
    ...raw,
    signals: [raw.signals[0]],
    links: [{ from: 'e0', to: 'e0fall', delay: 1 }],
  });
  assert.ok(one.lanesBottom >= one.gutters[0].bottom);
  assert.ok(one.lanesBottom >= one.lanes[0].y + one.laneHeight / 2);
  const empty = layoutWaveform({ ...raw, signals: [], links: [] });
  assert.equal(empty.lanesBottom, empty.top);
});

test('custom grid labels preserve default SVG bytes and timing semantics', () => {
  const raw = fixture(),
    saved = structuredClone(raw);
  const explicit = { ...raw, grid: { ...raw.grid, label: 'bit' } };
  for (const linkRoute of ['auto', 'local', 'rail'])
    assert.equal(renderWaveformSvg(raw, { linkRoute }), renderWaveformSvg(explicit, { linkRoute }));
  assert.equal(Object.hasOwn(parseWaveform(raw).grid, 'label'), false);
  const named = { ...raw, grid: { ...raw.grid, label: 'T' } };
  const parsed = parseWaveform(named);
  assert.equal(parsed.grid.label, 'T');
  assert.equal(snapWaveformTime(parsed, 5, 'bit'), 8);
  const plain = applyWaveformOps(raw, [
    { op: 'encodeBits', signalId: 'tx', bits: [1, 0, 1], zeroHigh: 3, oneHigh: 6 },
  ]);
  const tagged = applyWaveformOps(named, [
    { op: 'encodeBits', signalId: 'tx', bits: [1, 0, 1], zeroHigh: 3, oneHigh: 6 },
  ]);
  assert.deepEqual(tagged.document.signals, plain.document.signals);
  assert.equal(tagged.document.grid.label, 'T');
  const updated = applyWaveformOps(raw, [
    { op: 'updateDocument', patch: { grid: { ...raw.grid, label: 'C' } } },
  ]);
  assert.equal(updated.document.grid.label, 'C');
  const doc = new DOMParser().parseFromString(renderWaveformSvg(named), 'image/svg+xml');
  const texts = Array.from(doc.getElementsByTagName('text')).map((e) => e.textContent);
  assert.ok(texts.includes('T 0'));
  assert.ok(texts.includes('T 3'));
  assert.ok(
    Array.from(doc.getElementsByTagName('path')).some(
      (e) => e.getAttribute('data-role') === 'bit-grid' && e.getAttribute('data-bit') === '3',
    ),
  );
  const escaped = renderWaveformSvg({ ...raw, grid: { ...raw.grid, label: '<T>&' } });
  assert.match(escaped, /&lt;T&gt;&amp; 0/);
  assert.deepEqual(raw, saved);
});

test('grid labels have matching runtime/schema short plain-text validation', () => {
  const schema = JSON.parse(readFileSync(new URL('../../schema/waveform.schema.json', import.meta.url)));
  const validate = new Ajv2020({ strict: false }).compile(schema);
  for (const label of ['T', 'C', 'a'.repeat(32), '\u{1f552}'.repeat(32), '<Cycle>&']) {
    const raw = fixture();
    raw.grid.label = label;
    assert.equal(validate(raw), true, JSON.stringify(validate.errors));
    assert.equal(parseWaveform(raw).grid.label, label);
  }
  for (const label of [
    '',
    '  ',
    'a'.repeat(33),
    '\u{1f552}'.repeat(33),
    'T\n',
    'T\t',
    'T\r',
    'T\u007f',
    'T\u0085',
    'T\u2028',
    42,
    null,
  ]) {
    const raw = fixture();
    raw.grid.label = label;
    assert.equal(validate(raw), false, JSON.stringify(label));
    assert.throws(
      () => parseWaveform(raw),
      (e) => e.path === 'grid.label',
    );
  }
});

test('curves have horizontal tangents, mirrored arrow directions and separated duplicate controls', () => {
  const raw = routingFixture();
  raw.links = [
    { from: 'e1', to: 'e2' },
    { from: 'e1second', to: 'e2' },
    { from: 'e1fall', to: 'e2', delay: 0 },
  ];
  const l = layoutWaveform(raw);
  assert.deepEqual(
    l.linkRoutes.map((r) => r.route),
    ['local', 'local', 'local'],
  );
  for (const r of l.linkRoutes) {
    const [a, c1, c2, b] = r.points;
    assert.equal(a.y, c1.y);
    assert.equal(b.y, c2.y);
    assert.equal(Math.abs(r.to.x - b.x), 2);
    assert.equal(r.arrow.tip.x, r.to.x);
    assert.equal(r.arrow.tip.y, r.to.y);
    assert.equal(r.samples.length, 65);
    assert.equal(r.pathKind, 'cubic');
    assert.ok(r.samples.every((p) => p.y >= Math.min(r.from.y, r.to.y) && p.y <= Math.max(r.from.y, r.to.y)));
  }
  assert.equal(l.linkRoutes[0].arrow.direction.x, 1);
  assert.equal(l.linkRoutes[1].arrow.direction.x, -1);
  const zero = l.linkRoutes[2];
  assert.ok(Math.abs(zero.points[1].x - zero.from.x) >= 16);
  assert.ok(zero.samples.some((p) => Math.abs(p.x - zero.from.x) > 8));
  const duplicates = layoutWaveform(
    { ...raw, links: Array.from({ length: 8 }, () => ({ from: 'e1', to: 'e2' })) },
    { pixelsPerTick: 200 },
  );
  assert.equal(new Set(duplicates.linkRoutes.map((r) => JSON.stringify(r.points))).size, 8);
  const blocked = layoutWaveform({ ...raw, links: [{ from: 'e1', to: 'e2' }] }, { pixelsPerTick: 1 });
  assert.equal(blocked.linkRoutes[0].route, 'rail');
  assert.equal(blocked.linkRoutes[0].reason, 'arc-no-space');
  const doc = new DOMParser().parseFromString(renderWaveformSvg(raw), 'image/svg+xml');
  assert.ok(
    Array.from(doc.getElementsByTagName('path'))
      .filter((p) => p.getAttribute('data-role') === 'link-path')
      .every((p) => p.getAttribute('d').includes(' C ')),
  );
});

test('link accent meets text contrast on white/span shading and dimensions stay subordinate', () => {
  const luminance = (rgb) =>
    rgb
      .map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      })
      .reduce((v, c, i) => v + c * [0.2126, 0.7152, 0.0722][i], 0);
  const color = [194, 65, 12];
  for (const background of [
    [255, 255, 255],
    [254.8, 252, 231.6],
  ])
    assert.ok((luminance(background) + 0.05) / (luminance(color) + 0.05) >= 4.5);
  const doc = new DOMParser().parseFromString(renderWaveformSvg(fixture()), 'image/svg+xml');
  const all = Array.from(doc.getElementsByTagName('*'));
  const lastMarker = Math.max(...all.map((e, i) => (e.hasAttribute('data-marker') ? i : -1)));
  assert.ok(all.findIndex((e) => e.hasAttribute('data-link')) > lastMarker, 'links paint above span shading');
  const paths = all.filter((e) => e.getAttribute('data-role') === 'link-path');
  assert.ok(
    paths.every((p) => p.getAttribute('stroke') === '#c2410c' && p.getAttribute('stroke-width') === '1.6'),
  );
  assert.ok(
    all
      .filter((e) => e.getAttribute('data-role') === 'link-label')
      .every((e) => e.getAttribute('fill') === '#c2410c'),
  );
  assert.ok(
    all
      .filter((e) => e.getAttribute('data-role') === 'delay-dimension')
      .every((e) => e.getAttribute('stroke-opacity') === '0.55' && e.getAttribute('stroke-width') === '0.7'),
  );
});

test('APB label rows stay local at normal and Fit scales and share disjoint intervals', () => {
  const apb = JSON.parse(readFileSync(new URL('../../examples/waveform/apb.json', import.meta.url), 'utf8'));
  for (const pixelsPerTick of [24, 7]) {
    const l = layoutWaveform(apb, { pixelsPerTick });
    const gate = l.linkRoutes.find((r) => r.link.label === 'wait state').gutter;
    assert.ok(l.gutters[gate].trackCount <= 2);
    for (const r of l.linkRoutes) {
      const xs = r.samples.map((p) => p.x),
        lo = Math.min(...xs),
        hi = Math.max(...xs);
      assert.ok(
        r.label.x <= hi + 16 && r.label.x + r.label.width >= lo - 16,
        `${pixelsPerTick}: ${r.link.label}`,
      );
    }
    const a = l.linkRoutes.find((r) => r.link.label === 'transfer done'),
      b = l.linkRoutes.find((r) => r.link.label === 'wait state');
    if (pixelsPerTick === 24) assert.equal(a.row, b.row);
    assert.equal(renderWaveformSvg(apb, { pixelsPerTick }), renderWaveformSvg(apb, { pixelsPerTick }));
  }
});

test('centred labels use free sub-curve hull space and final annotation boxes never overlap', () => {
  const raw = routingFixture();
  raw.links = [{ from: 'e1', to: 'e2', label: 'ok' }];
  const l = layoutWaveform(raw, { pixelsPerTick: 300 });
  const r = l.linkRoutes[0];
  assert.equal(r.labelPlacement, 'center');
  assert.match(
    renderWaveformSvg(raw, { pixelsPerTick: 300 }),
    /data-role="link-label" fill="#c2410c" text-anchor="middle"/,
  );
  const xs = r.samples.map((p) => p.x);
  assert.equal(r.label.x + r.label.width / 2, (Math.min(...xs) + Math.max(...xs)) / 2);
  const hit = (a, b) => a.x + a.w > b.x && b.x + b.w > a.x && a.y + a.h > b.y && b.y + b.h > a.y;
  for (const file of ['apb', 'axi-lite-write'])
    for (const pixelsPerTick of [7, 24]) {
      const doc = JSON.parse(
        readFileSync(new URL(`../../examples/waveform/${file}.json`, import.meta.url), 'utf8'),
      );
      const layout = layoutWaveform(doc, { pixelsPerTick });
      const boxes = layout.linkRoutes.flatMap((r) => [
        ...(r.label ? [{ x: r.label.x, y: r.label.y - 12, w: r.label.width, h: r.label.height ?? 16 }] : []),
        ...(r.dimension
          ? [
              {
                x: Math.min(r.dimension.x1, r.dimension.x2),
                y: r.dimension.y - 10,
                w: Math.abs(r.dimension.x2 - r.dimension.x1),
                h: 14,
              },
            ]
          : []),
      ]);
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) assert.equal(hit(boxes[i], boxes[j]), false);
    }
});

test('dense annotations use actual box clearance without redundant row growth', () => {
  const raw = routingFixture();
  raw.links = Array.from({ length: 8 }, () => ({ from: 'e1', to: 'e2', label: 'cause', delay: 1 }));
  const l = layoutWaveform(raw, { pixelsPerTick: 200 });
  assert.equal(l.gutters[1].linkCount, 8);
  assert.ok(l.gutters[1].trackCount <= 8);
  assert.equal(l.linkRoutes.filter((r) => r.route === 'local').length, 8);
});

test('fractional positive pixel scales render whole captures while invalid scales still fail', () => {
  const raw = fixture();
  for (const pixelsPerTick of [0.05, 0.2, 0.999]) {
    const l = layoutWaveform(raw, { pixelsPerTick });
    assert.equal(l.pixelsPerTick, pixelsPerTick);
    assert.ok(Math.abs(l.right - l.left - raw.length * pixelsPerTick) < 1e-10);
    assert.ok(renderWaveformSvg(raw, { pixelsPerTick }).startsWith('<svg'));
  }
  for (const pixelsPerTick of [0, -0.05, NaN, Infinity, -Infinity, '0.2'])
    assert.throws(() => layoutWaveform(raw, { pixelsPerTick }), /options.pixelsPerTick/);
  assert.throws(() => layoutWaveform(raw, { laneHeight: 39.9 }), /at least 40/);
  assert.throws(() => layoutWaveform(raw, { labelWidth: 39.9 }), /at least 40/);
});

test('cross-lane arcs stay in the plot, offset shared ticks, and expose continuous geometry with halos', () => {
  const raw = routingFixture();
  raw.links = [
    { from: 'e0', to: 'e6', label: 'far', delay: 6 },
    { from: 'e0', to: 'e4', label: 'other' },
    { from: 'e0', to: 'e0fall', label: 'loop', delay: 1 },
  ];
  for (const linkRoute of ['auto', 'local']) {
    const l = layoutWaveform(raw, { linkRoute });
    assert.ok(l.linkRoutes.every((r) => r.route === 'arc'));
    assert.equal(new Set(l.linkRoutes.map((r) => r.bow.sideX)).size, 3);
    for (const r of l.linkRoutes) {
      assert.ok(r.samples.every((p) => p.x >= l.left && p.x <= l.right));
      assert.ok(r.curves.length >= 1);
      assert.equal(r.arrow.direction.y, 0);
      assert.equal(Math.abs(r.samples.at(-1).x - r.to.x), 2);
      for (let i = 1; i < r.curves.length; i++) assert.deepEqual(r.curves[i][0], r.curves[i - 1][3]);
      assert.ok(r.label.y < l.lanesBottom);
    }
    const doc = new DOMParser().parseFromString(renderWaveformSvg(raw, { linkRoute }), 'image/svg+xml');
    const halos = Array.from(doc.getElementsByTagName('path')).filter(
      (p) => p.getAttribute('data-role') === 'link-halo',
    );
    assert.equal(halos.length, 3);
    assert.ok(
      halos.every((p) => p.getAttribute('stroke') === '#ffffff' && p.getAttribute('stroke-width') === '5'),
    );
  }
  const rail = layoutWaveform(raw, { linkRoute: 'rail' });
  assert.ok(rail.linkRoutes.every((r) => r.route === 'rail' && r.pathKind === 'polyline'));
  const noRoom = layoutWaveform({ ...raw, length: 24 }, { pixelsPerTick: 0.01 });
  assert.ok(noRoom.linkRoutes.every((r) => r.route === 'rail' && r.reason === 'arc-no-space'));
});

test('signal/link descriptions are owned, schema-valid, escaped and editable without changing identity', () => {
  const raw = fixture(),
    saved = structuredClone(raw);
  raw.signals[0].description = 'Clock <source> & detail';
  raw.signals.at(-1).description = 'Bus value stays centred';
  raw.links[0].description = 'A tooltip </title> & context';
  const parsed = parseWaveform(raw);
  assert.equal(parsed.signals[0].description, raw.signals[0].description);
  assert.equal(parsed.links[0].description, raw.links[0].description);
  const schema = JSON.parse(readFileSync(new URL('../../schema/waveform.schema.json', import.meta.url)));
  assert.equal(new Ajv2020({ strict: false }).compile(schema)(parsed), true);
  const ops = [
    { op: 'setSignalDescription', signalId: 'clock', description: 'new' },
    { op: 'setLinkDescription', from: 'trigger_start', to: 'hi_start', description: 'new link' },
  ];
  const result = applyWaveformOps(raw, ops);
  assert.equal(result.document.signals[0].description, 'new');
  assert.equal(result.document.links[0].description, 'new link');
  assert.deepEqual(result.document.links[0].from, parsed.links[0].from);
  assert.equal(result.document.links[0].locked, true);
  const duplicates = structuredClone(raw);
  duplicates.links.push({ ...duplicates.links[0], label: 'Another reason', locked: false });
  const editedPair = applyWaveformOps(duplicates, [ops[1]]).document;
  assert.equal(editedPair.links.at(-1).description, 'new link');
  assert.equal(editedPair.links.at(-1).label, 'Another reason');
  assert.equal(editedPair.links.at(-1).locked, false);
  assert.deepEqual(raw.signals, parsed.signals);
  const removed = applyWaveformOps(
    result.document,
    ops.map((op) => ({ ...op, description: null })),
  ).document;
  assert.equal(Object.hasOwn(removed.signals[0], 'description'), false);
  assert.equal(Object.hasOwn(removed.links[0], 'description'), false);
  const doc = new DOMParser().parseFromString(renderWaveformSvg(raw), 'image/svg+xml');
  const all = Array.from(doc.getElementsByTagName('*'));
  const desc = all.find((e) => e.getAttribute('data-role') === 'signal-description');
  assert.equal(desc.textContent, raw.signals[0].description);
  assert.equal(desc.getAttribute('font-size'), '10');
  assert.ok(desc.getAttribute('clip-path'));
  const busValue = all.find((e) => e.getAttribute('data-role') === 'segment-value');
  const busLane = layoutWaveform(raw).lanes.at(-1);
  assert.equal(Number(busValue.getAttribute('y')), busLane.y + 4);

  const group = all.find((e) => e.getAttribute('data-link') === 'trigger_start -> hi_start');
  assert.equal(group.getElementsByTagName('title')[0].textContent, raw.links[0].description);
  assert.equal(group.getElementsByTagName('text')[0].textContent.includes('tooltip'), false);
  const withLinkDescription = {
    ...saved,
    links: saved.links.map((l) => ({ ...l, description: 'x'.repeat(10000) })),
  };
  assert.equal(layoutWaveform(withLinkDescription).width, layoutWaveform(saved).width);
  for (const op of [
    { op: 'setSignalDescription', signalId: 'missing', description: 'x' },
    { op: 'setLinkDescription', from: 'missing', to: 'edge', description: null },
    { op: 'setSignalDescription', signalId: 'clock', description: 42 },
  ]) {
    assert.throws(
      () => applyWaveformOps(raw, [{ op: 'updateDocument', patch: { title: 'changed' } }, op]),
      /ops\[1\]/,
    );
    assert.equal(raw.title, saved.title);
  }
  assert.throws(
    () => parseWaveform({ ...raw, signals: raw.signals.map((s, i) => (i ? s : { ...s, description: 42 })) }),
    /signals\[0\].description/,
  );
});

test('long captures keep same-tick arcs offset, nearby wrapped labels and no unnecessary rail width', () => {
  const raw = {
    format: 'blockflow-waveform',
    version: 1,
    length: 5381,
    timescale: 'clk',
    signals: Array.from({ length: 18 }, (_, i) => ({
      id: 's' + i,
      width: 1,
      changes: [
        [0, 0],
        [2500, 1, 'e' + i],
      ],
    })),
    links: [2, 5, 8, 11, 14, 17].map((i) => ({
      from: 'e0',
      to: 'e' + i,
      delay: 0,
      label: 'A complete explanatory link label across lanes ' + i,
    })),
  };
  const options = { pixelsPerTick: 0.05, tickStep: 500 };
  const l = layoutWaveform(raw, options);
  assert.equal(l.linkRoutes.length, 6);
  assert.ok(l.linkRoutes.every((r) => r.route === 'arc'));
  assert.ok(l.width < 800);
  for (const r of l.linkRoutes) {
    const xs = r.samples.map((p) => p.x),
      low = Math.min(...xs),
      high = Math.max(...xs);
    const gap = Math.max(0, r.label.x - high, low - r.label.x - r.label.width);
    assert.ok(gap <= 16, `${r.index}: gap ${gap}`);
    assert.ok(r.label.lines.length > 1);
    assert.ok(r.label.y - 12 >= l.gutters[r.gutter].top);
    assert.ok(r.label.y - 12 + r.label.height <= l.gutters[r.gutter].bottom);
    // The actual cubic at each intermediate lane centre stays off the shared tick.
    for (let i = 1; i < r.to.signalIndex; i++) {
      const y = l.lanes[i].y;
      const curve = r.curves.find((c) => y >= Math.min(c[0].y, c[3].y) && y <= Math.max(c[0].y, c[3].y));
      assert.ok(curve);
      let lo = 0,
        hi = 1;
      for (let n = 0; n < 40; n++) {
        const t = (lo + hi) / 2,
          u = 1 - t;
        const cy = r.curves[0].reduce(
          (v, p, j) => v + p.y * [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t][j],
          0,
        );
        if (cy < y) lo = t;
        else hi = t;
      }
      const t = (lo + hi) / 2,
        u = 1 - t;
      const cx = r.curves[0].reduce(
        (v, p, j) => v + p.x * [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t][j],
        0,
      );
      assert.ok(Math.abs(cx - r.from.x) > 1, `arc ${r.index} follows crossed transition ${i}`);
    }
  }
  const xml = new DOMParser().parseFromString(renderWaveformSvg(raw, options), 'image/svg+xml');
  assert.ok(xml.getElementsByTagName('tspan').length > 6);
});

test('arc sheets keep Link wrapping stable and pack marker rows at each zoom', () => {
  const raw = {
    format: 'blockflow-waveform',
    version: 1,
    length: 5381,
    timescale: 'clk',
    signals: Array.from({ length: 18 }, (_, i) => ({
      id: 's' + i,
      width: 1,
      changes: [
        [0, 0],
        [2500, 1, 'e' + i],
      ],
    })),
    links: [2, 5, 8, 11, 14, 17].map((i) => ({
      from: 'e0',
      to: 'e' + i,
      delay: 0,
      label: 'Complete explanatory timing label ' + i,
    })),
    markers: [0, 4, 8, 12].map((t, i) => ({ id: 'm' + i, t, label: 'Marker ' + i })),
  };
  const saved = structuredClone(raw),
    baseline = layoutWaveform(raw, { pixelsPerTick: 1, tickStep: 500 });
  for (const pixelsPerTick of [0.045, 0.05, 0.2, 1, 24]) {
    const l = layoutWaveform(raw, { pixelsPerTick, tickStep: 500 });
    assert.deepEqual(
      l.linkRoutes.map((r) => r.label.lines),
      baseline.linkRoutes.map((r) => r.label.lines),
    );
    assert.equal(l.height - l.annotationRow.box.height, baseline.height - baseline.annotationRow.box.height);
    assert.ok(l.annotationRow.rowCount >= 1 && l.annotationRow.rowCount <= 4);
    for (const m of l.markerAnnotations) assert.ok(m.box.y + m.box.height <= l.top);
    assert.ok(
      l.linkRoutes.every(
        (r) =>
          r.route === 'arc' &&
          r.pathKind === 'cubic-chain' &&
          r.curves.length === 3 &&
          r.samples.length === 193,
      ),
    );
  }
  assert.deepEqual(raw, saved);
});

test('converging labelled links use side bows and nearby disjoint complete label boxes', () => {
  const raw = routingFixture(),
    saved = structuredClone(raw);
  for (const pixelsPerTick of [24, 31.5]) {
    const l = layoutWaveform(raw, { pixelsPerTick });
    assert.ok(l.linkRoutes.slice(0, 3).every((r) => r.route === 'arc' && r.reason === 'annotation-space'));
    const boxes = [];
    for (const r of l.linkRoutes) {
      assert.equal(r.labelClearance, undefined);
      const xs = r.samples.map((p) => p.x),
        label = r.label;
      assert.ok(Math.max(0, label.x - Math.max(...xs), Math.min(...xs) - label.x - label.width) <= 16);
      const box = { x: label.x, y: label.y - 12, w: label.width, h: label.height ?? 16 };
      for (const old of boxes)
        assert.ok(
          box.x + box.w <= old.x ||
            old.x + old.w <= box.x ||
            box.y + box.h <= old.y ||
            old.y + old.h <= box.y,
        );
      boxes.push(box);
      for (const route of l.linkRoutes)
        for (const p of route.samples)
          assert.ok(p.x < box.x || p.x > box.x + box.w || p.y < box.y || p.y > box.y + box.h);
    }
  }
  // In a much narrower plot a nearby column may be unavailable: retain a renderable
  // sheet and report the fallback rather than throwing or covering other geometry.
  const narrow = layoutWaveform(raw, { pixelsPerTick: 7 });
  assert.ok(narrow.linkRoutes.some((r) => r.labelClearance?.reason === 'no-nearby-space'));
  assert.deepEqual(raw, saved);
});

test('arc middles clear crossed transitions/grid by two pixels and explain bounded-search limits', () => {
  const raw = {
    format: 'blockflow-waveform',
    version: 1,
    length: 4000,
    timescale: 'clk',
    grid: { ticksPerBit: 100, offset: 0 },
    signals: [
      {
        id: 'source',
        width: 1,
        changes: [
          [0, 0],
          [1000, 1, 'a'],
        ],
      },
      {
        id: 'crossed',
        width: 1,
        changes: [
          [0, 0],
          [1640, 1],
          [1800, 0],
        ],
      },
      {
        id: 'target',
        width: 1,
        changes: [
          [0, 0],
          [1000, 1, 'b'],
        ],
      },
    ],
    links: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
    ],
  };
  const l = layoutWaveform(raw, { pixelsPerTick: 0.05, tickStep: 500 });
  const used = [];
  for (const r of l.linkRoutes) {
    assert.equal(r.bow.clearance, undefined);
    assert.ok(used.every((x) => Math.abs(x - r.bow.sideX) >= 8));
    used.push(r.bow.sideX);
    assert.ok(r.curves[1].every((p) => p.x === r.bow.sideX));
    for (const lane of l.lanes)
      for (const edge of lane.edges) assert.ok(Math.abs(r.bow.sideX - edge.x) >= 2 - 1e-9);
    for (let t = 0; t <= raw.length; t += 100)
      assert.ok(Math.abs(r.bow.sideX - (l.left + t * 0.05)) >= 2 - 1e-9);
    assert.equal(r.curves[0][0].y, r.curves[0][1].y);
    assert.equal(r.curves.at(-1)[2].y, r.curves.at(-1)[3].y);
    for (let i = 1; i < r.curves.length; i++) assert.deepEqual(r.curves[i][0], r.curves[i - 1][3]);
  }
  const saturated = structuredClone(raw);
  delete saturated.grid;
  saturated.length = 100;
  saturated.signals[0].changes = [
    [0, 0],
    [20, 1, 'a'],
  ];
  saturated.signals[2].changes = [
    [0, 0],
    [20, 1, 'b'],
  ];
  saturated.signals[1].changes = Array.from({ length: 101 }, (_, i) => [i, i % 2]);
  const blocked = layoutWaveform(saturated, { pixelsPerTick: 1 });
  assert.ok(
    blocked.linkRoutes.every(
      (r) =>
        r.route === 'arc' &&
        r.bow.clearance.status === 'limited' &&
        r.bow.clearance.reason === 'no-clear-position',
    ),
  );
  assert.ok(renderWaveformSvg(saturated, { pixelsPerTick: 1 }).startsWith('<svg'));
});
