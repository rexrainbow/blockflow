import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020.js';
import { DOMParser } from '@xmldom/xmldom';
import {
  parseWaveform,
  applyWaveformOps,
  layoutWaveform,
  renderWaveformSvg,
} from '../../src/lib/waveform/index.js';
import { waveformIndex } from '../../src/lib/story/references.js';

const doc = (markers) => ({
  format: 'blockflow-waveform',
  version: 1,
  length: 100,
  timescale: 'clk',
  signals: [
    {
      id: 's',
      width: 1,
      changes: [
        [0, 0],
        [50, 1, 'rise'],
      ],
    },
  ],
  markers,
  views: [
    {
      id: 'stages',
      windows: [
        { id: 'a', from: 20, to: 80 },
        { id: 'b', from: 50, to: 100 },
      ],
    },
  ],
});
const opts = { from: 20, to: 80, pixelsPerTick: 5 };
const overlap = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('marker descriptions normalize, validate, edit atomically and reach Story indexes', () => {
  const raw = doc([{ id: 'p', t: 50, label: 'Event', description: '<details> & context' }]);
  const saved = structuredClone(raw);
  const parsed = parseWaveform(raw);
  const schema = JSON.parse(readFileSync(new URL('../../schema/waveform.schema.json', import.meta.url)));
  assert.equal(new Ajv2020({ strict: false }).compile(schema)(parsed), true);
  assert.equal(waveformIndex(parsed).markers[0].description, raw.markers[0].description);
  const changed = applyWaveformOps(raw, [
    { op: 'setMarkerDescription', markerId: 'p', description: 'new' },
  ]).document;
  assert.equal(changed.markers[0].description, 'new');
  assert.equal(
    Object.hasOwn(
      applyWaveformOps(changed, [{ op: 'setMarkerDescription', markerId: 'p', description: null }]).document
        .markers[0],
      'description',
    ),
    false,
  );
  for (const description of [42, {}, 'bad\u0000text', 'bad\ud800text'])
    assert.throws(() => applyWaveformOps(raw, [{ op: 'setMarkerDescription', markerId: 'p', description }]));
  assert.throws(
    () => applyWaveformOps(raw, [{ op: 'setMarkerDescription', markerId: 'missing', description: 'x' }]),
    /Unknown marker/,
  );
  assert.throws(() =>
    applyWaveformOps(raw, [
      { op: 'setMarkerDescription', markerId: 'p', description: 'valid' },
      { op: 'setMarkerDescription', markerId: 'p', description: false },
    ]),
  );
  assert.deepEqual(raw, saved);
  const dom = new DOMParser().parseFromString(renderWaveformSvg(raw, opts), 'image/svg+xml');
  const group = Array.from(dom.getElementsByTagName('g')).find((n) => n.getAttribute('data-marker') === 'p');
  assert.equal(group.getElementsByTagName('title')[0].textContent, 'Event\n<details> & context');
  assert.equal(group.getElementsByTagName('text')[0].textContent, 'Event');
});

test('spans use positive overlap, points inclusive; clipped ends have arrows and only true boundary lines', () => {
  const raw = doc([
    { id: 'whole', from: 0, to: 100, label: 'Whole' },
    { id: 'leftTouch', from: 0, to: 20 },
    { id: 'rightTouch', from: 80, to: 90 },
    { id: 'start', t: 20 },
    { id: 'end', t: 80 },
    { id: 'inside', from: 30, to: 70 },
  ]);
  const l = layoutWaveform(raw, opts),
    m = l.markerAnnotations.find((m) => m.id === 'whole');
  assert.deepEqual(l.markerAnnotations.map((m) => m.id).sort(), ['end', 'inside', 'start', 'whole']);
  assert.equal(m.clippedStart, true);
  assert.equal(m.clippedEnd, true);
  assert.equal(m.continuation.length, 2);
  assert.deepEqual(m.boundaryXs, []);
  assert.equal(m.muted, true);
  assert.deepEqual(l.markerAnnotations.find((m) => m.id === 'inside').boundaryXs, [210, 410]);
  for (const m of l.markerAnnotations) {
    assert.ok(m.box.y >= l.axisTop);
    assert.ok(m.box.y + m.box.height <= l.top);
  }
  const svg = renderWaveformSvg(raw, opts);
  assert.equal(svg.includes('fill-opacity="0.2"'), false);
  assert.equal((svg.match(/data-role="marker-span-bar"/g) || []).length, 2);
  assert.ok(
    l.markerAnnotations.every((m) => m.boundaryLines.every((b) => b.y1 === l.top && b.y2 === l.lanesBottom)),
  );
});

test('row packing shares adjacent spans, truncates instead of adding rows, and keeps all boxes disjoint', () => {
  const markers = [
    { id: 'a', from: 0, to: 30, label: 'A'.repeat(100) },
    { id: 'b', from: 30, to: 60, label: 'B'.repeat(100) },
    { id: 'c', from: 60, to: 100, label: 'C'.repeat(100) },
    { id: 'p', t: 25, label: 'A point' },
  ];
  const l = layoutWaveform(doc(markers), { pixelsPerTick: 3 });
  assert.equal(l.annotationRow.rowCount, 2);
  assert.ok(l.markerAnnotations.filter((m) => m.kind === 'span').every((m) => m.row === 0 && m.truncated));
  const boxes = l.markerAnnotations.flatMap((m) => [m.box, ...(m.captionBox ? [m.captionBox] : [])]);
  for (let i = 0; i < l.markerAnnotations.length; i++)
    for (const b of l.markerAnnotations.slice(i + 1)) {
      const a = l.markerAnnotations[i];
      for (const ab of [a.box, a.captionBox].filter(Boolean))
        for (const bb of [b.box, b.captionBox].filter(Boolean)) assert.equal(overlap(ab, bb), false);
    }
  assert.ok(boxes.every((b) => b.x >= l.left && b.x + b.width <= l.right));
});

test('short span captions use the free right side, while a following left caption cannot collide', () => {
  const l = layoutWaveform(
    doc([
      { id: 'a', from: 0, to: 2, label: 'Short' },
      { id: 'p', t: 90, label: 'Long point '.repeat(20) },
    ]),
    { pixelsPerTick: 3 },
  );
  assert.equal(l.annotationRow.rowCount, 1);
  const [a, p] = l.markerAnnotations;
  assert.ok(a.captionBox.x >= a.barBox.x + a.barBox.width);
  assert.equal(a.truncated, false);
  assert.equal(overlap(a.captionBox, p.captionBox), false);
});

test('overlapping views repeat data with globally translated row geometry', () => {
  const raw = doc([
    { id: 's', from: 10, to: 95, label: 'Span' },
    { id: 'p', t: 60, label: 'Point' },
  ]);
  const l = layoutWaveform(raw, { view: 'stages', width: 848, labelWidth: 360 });
  for (const panel of l.panels) {
    assert.equal(panel.markerAnnotations.length, 2);
    assert.equal(panel.annotationRow.box.y, panel.bodyBox.y + 64);
    for (const m of panel.markerAnnotations) {
      const local = panel.layout.markerAnnotations.find((a) => a.id === m.id);
      assert.equal(m.box.y, local.box.y + panel.bodyBox.y);
      assert.equal(m.captionBox.y, local.captionBox.y + panel.bodyBox.y);
      assert.deepEqual(
        m.boundaryLines,
        local.boundaryLines.map((b) => ({ ...b, y1: b.y1 + panel.bodyBox.y, y2: b.y2 + panel.bodyBox.y })),
      );
    }
  }
  assert.equal(raw.markers.length, 2);
  assert.equal(raw.views[0].windows[0].markers, undefined);
});

test('marker-free fixture bytes retain the pre-change hash', () => {
  const raw = JSON.parse(readFileSync(new URL('../fixtures/waveform/local-routing.json', import.meta.url)));
  assert.equal(
    createHash('sha256')
      .update(renderWaveformSvg(raw, { pixelsPerTick: 2, tickStep: 100 }))
      .digest('hex'),
    '4d98bb958476b5f7f98b9be2a2d019cac13bbf8f4383b53a0e6c0870e4f2f749',
  );
  assert.equal(layoutWaveform(raw).annotationRow.rowCount, 0);
});
