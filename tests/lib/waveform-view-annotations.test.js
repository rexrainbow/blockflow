import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { layoutWaveform, renderWaveformLayoutSvg } from '../../src/lib/waveform/index.js';
import { textSize } from '../../src/lib/shared/text.js';

function fixture(markers = []) {
  return {
    format: 'blockflow-waveform',
    version: 1,
    title: 'Marker budgets',
    timescale: 'clk',
    length: 3000,
    signals: [
      {
        id: 'a',
        width: 1,
        changes: [
          [0, 0],
          [2570, 1, 'rise'],
          [2620, 0, 'fall'],
        ],
      },
      {
        id: 'b',
        width: 1,
        changes: [
          [0, 0],
          [2580, 1, 'sample'],
        ],
      },
    ],
    links: [{ from: 'rise', to: 'sample', label: 'Sample', delay: 10 }],
    markers,
    views: [{ id: 'detail', windows: [{ id: 'stage', from: 2560, to: 2680 }] }],
  };
}
const options = { view: 'detail', width: 848, labelWidth: 360 };
const panel = (raw, opts = options) => layoutWaveform(raw, opts).panels[0];
const visibleTicks = (p) => p.ticks.filter((t) => t.labelVisible !== false);
function clearTicks(p, width) {
  const ticks = visibleTicks(p);
  assert.ok(ticks.length > 0);
  for (let i = 0; i < ticks.length; i++) {
    const b = ticks[i].labelBox;
    assert.ok(b.x >= -1e-6 && b.x + b.width <= width + 1e-6, 'text stays within the panel');
    if (i)
      assert.ok(ticks[i - 1].labelBox.x + ticks[i - 1].labelBox.width + 10 <= b.x + 1e-6, '10px text gap');
  }
}

for (const width of [848, 1200, 1600])
  for (const linkRoute of ['auto', 'local', 'rail'])
    test(`Marker text never changes the fixed plot (${width}, ${linkRoute})`, () => {
      const raw = fixture([
        { id: 'end', t: 2679, label: 'A very long annotation near the right edge '.repeat(20) },
      ]);
      const l = layoutWaveform(raw, { ...options, width, linkRoute }),
        p = l.panels[0];
      const without = panel(fixture(), { ...options, width, linkRoute });
      const rails = p.linkRoutes.filter((r) => r.route === 'rail').length;
      const routingMargin = rails ? 16 + (rails - 1) * 10 + 8 : 0;
      assert.ok(Math.abs(p.layout.right - p.layout.left - (width - 360 - routingMargin)) < 1e-6);
      assert.equal(p.layout.width, width);
      assert.equal(p.pixelsPerTick, (width - 360 - routingMargin) / 120);
      assert.deepEqual(p.tickToX, without.tickToX);
      const dy = p.annotationRow.box.height;
      assert.deepEqual(
        p.lanes.map((l) => ({ ...l, y: l.y - dy })),
        without.lanes,
      );
      const point = (p) => ({ ...p, y: p.y - dy });
      const normalize = (r) => ({
        ...r,
        from: point(r.from),
        to: point(r.to),
        points: r.points.map(point),
        ...(r.samples ? { samples: r.samples.map(point) } : {}),
        ...(r.curves ? { curves: r.curves.map((c) => c.map(point)) } : {}),
        ...(r.arrow
          ? { arrow: { ...r.arrow, tip: point(r.arrow.tip), points: r.arrow.points.map(point) } }
          : {}),
        ...(r.label ? { label: point(r.label) } : {}),
        ...(r.dimension ? { dimension: point(r.dimension) } : {}),
      });
      assert.deepEqual(p.linkRoutes.map(normalize), without.linkRoutes);
      for (const route of p.linkRoutes) {
        assert.ok(route.points.every((point) => point.x <= width));
        if (route.label) assert.ok(route.label.x + route.label.width <= width);
      }
      assert.ok(p.markerLabels[0].x < p.markerLabels[0].anchorX);
      assert.equal(p.markerLabels[0].lines.length, 1);
      assert.equal(p.markerLabels[0].truncated, true);
      clearTicks(p, width);
    });

test('bounded labels stay on one line, ellipsize and retain exact full text in an escaped title', () => {
  const full = '<not-script>& "完整標籤" ' + 'longtokenwithoutspaces'.repeat(40);
  const raw = fixture([{ id: 'last', t: 2680, label: full }]);
  const l = layoutWaveform(raw, { view: 'detail', width: 320, labelWidth: 240 }),
    p = l.panels[0],
    label = p.markerLabels[0];
  assert.equal(label.fullText, full);
  assert.equal(label.lines.length, 1);
  assert.match(label.lines.at(-1), /…$/);
  for (const line of label.lines) assert.ok(textSize(line).width <= 69);
  assert.ok(label.x >= p.layout.left);
  assert.ok(label.x + label.width <= l.width - 8);
  assert.equal(p.markers[0].labelBox.height, label.height);
  const doc = new DOMParser().parseFromString(renderWaveformLayoutSvg(l), 'image/svg+xml');
  const node = Array.from(doc.getElementsByTagName('text')).find(
    (n) => n.getAttribute('data-role') === 'marker-label',
  );
  assert.equal(node.parentNode.getElementsByTagName('title')[0].textContent, full);
  assert.equal(node.getElementsByTagName('tspan').length, 0);
  assert.equal(doc.getElementsByTagName('not-script').length, 0);
});

test('annotation rows protect complete one-line marker boxes', () => {
  const raw = fixture(
    Array.from({ length: 8 }, (_, i) => ({
      id: 'm' + i,
      t: 2675,
      label: 'Long marker near the endpoint '.repeat(4),
    })),
  );
  const l = layoutWaveform(raw, options),
    p = l.panels[0],
    boxes = p.markers.map((m) => m.labelBox);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    assert.ok(a.y + a.height <= p.box.y + p.box.height);
    for (const b of boxes.slice(i + 1))
      assert.ok(
        a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
      );
  }
});

test('changing marker text only changes caption geometry, never data or time geometry', () => {
  const raw = fixture([{ id: 'm', from: 2579, to: 2629, label: 'Guard' }]),
    saved = structuredClone(raw),
    a = panel(raw);
  raw.markers[0].label = 'A long marker '.repeat(100);
  const b = panel(raw);
  assert.deepEqual(a.tickToX, b.tickToX);
  assert.deepEqual(a.lanes, b.lanes);
  assert.deepEqual(a.linkRoutes, b.linkRoutes);
  assert.deepEqual(a.markers[0].box, b.markers[0].box);
  assert.deepEqual(raw.signals, saved.signals);
  assert.deepEqual(raw.links, saved.links);
  assert.equal(raw.markers[0].label, 'A long marker '.repeat(100));
});

test('a late window selects automatic ticks from measured pixel distance', () => {
  for (const width of [320, 848, 1200, 1600]) {
    const labelWidth = Math.min(360, width - 160),
      p = panel(fixture(), { view: 'detail', width, labelWidth });
    clearTicks(p, width);
    assert.ok(p.layout.tickStep * p.pixelsPerTick >= Math.max(18, textSize('2680').width + 10));
    assert.ok(p.ticks.every((t) => t.t >= 2560 && t.t <= 2680));
  }
});

test('explicit dense tick steps keep grid ticks while suppressing colliding labels', () => {
  const l = layoutWaveform(fixture(), { view: 'detail', width: 320, labelWidth: 160, tickStep: 1 }),
    p = l.panels[0];
  assert.equal(p.layout.tickStep, 1);
  assert.equal(p.ticks.length, 121);
  assert.ok(visibleTicks(p).length < 121);
  clearTicks(p, 320);
  const svg = renderWaveformLayoutSvg(l);
  assert.equal((svg.match(/data-role="tick-grid"/g) ?? []).length, 121);
  assert.equal((svg.match(/data-role="tick-label"/g) ?? []).length, visibleTicks(p).length);
});

test('maximum safe absolute ticks retain readable bounded labels without overflow', () => {
  const raw = fixture();
  raw.length = Number.MAX_SAFE_INTEGER;
  raw.links = [];
  raw.views[0].windows[0] = { id: 'stage', from: 0, to: raw.length };
  const p = panel(raw, { view: 'detail', width: 320, labelWidth: 240 });
  clearTicks(p, 320);
  assert.ok(p.ticks.length <= 2);
  assert.ok(Number.isSafeInteger(p.layout.tickStep));
  raw.views[0].windows[0].from = raw.length - 120;
  clearTicks(panel(raw, { view: 'detail', width: 320, labelWidth: 240 }), 320);
});

test('expanded plots keep near-end Link text within the page instead of clipping it', () => {
  for (const width of [848, 1200, 1600]) {
    const raw = fixture();
    raw.views[0].windows[0] = { id: 'stage', from: 0, to: 3000 };
    raw.signals[0].changes = [
      [0, 0],
      [2979, 1, 'rise'],
    ];
    raw.signals[1].changes = [
      [0, 0],
      [2979, 1, 'sample'],
    ];
    raw.links[0].label = 'A late transfer sample';
    raw.links[0].delay = 0;
    const p = panel(raw, { ...options, width });
    assert.ok(Math.abs(p.layout.right - p.layout.left - (width - 360)) < 1e-6);
    assert.ok(p.linkRoutes[0].label.x >= p.layout.left);
    assert.ok(p.linkRoutes[0].label.x + p.linkRoutes[0].label.width <= width - 8);
  }
});
