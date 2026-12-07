import { parseWaveform, tick, fail, object } from './model.js';
import { textSize } from '../shared/text.js';
import { layoutLinks } from './link-layout.js';
import { layoutWaveformView } from './view-layout.js';
import { viewTickLabels } from './view-annotations.js';

import { layoutMarkerAnnotations, markerLabelDtos } from './marker-layout.js';

export function layoutWaveform(value, options = {}) {
  if (options?.view !== undefined) return layoutWaveformView(value, options, layoutTimeline);
  return layoutTimeline(value, options);
}

function layoutTimeline(value, options = {}, viewportWidth) {
  object(
    options,
    ['from', 'to', 'pixelsPerTick', 'laneHeight', 'labelWidth', 'tickStep', 'idPrefix', 'linkRoute'],
    'options',
  );
  if (
    options.idPrefix !== undefined &&
    (typeof options.idPrefix !== 'string' || !/^[A-Za-z_][\w.-]*$/.test(options.idPrefix))
  )
    fail('options.idPrefix', 'expected an identifier');
  const linkRoute = options.linkRoute ?? 'auto';
  if (!['auto', 'local', 'rail'].includes(linkRoute))
    fail('options.linkRoute', 'expected auto, local or rail');
  const document = parseWaveform(value),
    from = tick(options.from ?? 0, 'options.from'),
    to = tick(options.to ?? document.length, 'options.to');
  if (from >= to || to > document.length) fail('options.to', 'expected from < to <= length');
  const pixelsPerTick = options.pixelsPerTick ?? 24,
    laneHeight = options.laneHeight ?? 56,
    labelWidth = options.labelWidth ?? 160;
  for (const [key, v] of Object.entries({ pixelsPerTick, laneHeight, labelWidth }))
    if (!Number.isFinite(v) || v <= 0) fail(`options.${key}`, 'expected a positive finite number');
  if (laneHeight < 40 || labelWidth < 40) fail('options', 'laneHeight and labelWidth must be at least 40');
  const tickStep = tick(options.tickStep ?? 1, 'options.tickStep', 1);
  const tickCount = Math.max(0, Math.floor(to / tickStep) - Math.ceil(from / tickStep) + 1);
  const bitCount = document.grid
    ? Math.max(
        0,
        Math.floor((to - document.grid.offset) / document.grid.ticksPerBit) -
          Math.max(0, Math.ceil((from - document.grid.offset) / document.grid.ticksPerBit)) +
          1,
      )
    : 0;
  const gridCount = tickCount + bitCount;
  if (
    gridCount > 10000 ||
    document.signals.length > 512 ||
    (document.links?.length ?? 0) > 512 ||
    (document.markers?.length ?? 0) > 2048
  )
    fail('render', 'display limit exceeded; use a shorter time window or larger tickStep');
  const left = labelWidth,
    axisTop = 64,
    right = left + (to - from) * pixelsPerTick;
  if (!Number.isFinite(right) || right <= left) fail('render', 'SVG dimensions exceed the display limit');
  const annotations = layoutMarkerAnnotations(document, { from, to, left, right, axisTop });
  const top = axisTop + annotations.annotationRow.box.height;
  const routing = layoutLinks(document, {
    from,
    to,
    left,
    right,
    top,
    laneHeight,
    pixelsPerTick,
    linkRoute,
    labelRight: viewportWidth,
  });
  const hasArc = routing.linkRoutes.some((r) => r.route === 'arc');
  const width =
      viewportWidth ??
      Math.max(
        right + (hasArc ? 32 : 48),
        24 + textSize(document.title).width,
        ...routing.linkRoutes.map((r) =>
          r.label ? r.label.x + r.label.width + 16 : Math.max(...r.points.map((p) => p.x)) + 16,
        ),
      ),
    baseHeight = routing.laneAreaBottom + routing.footerHeight + 32,
    plotBottom = baseHeight - 16;
  const x = (t) => left + (t - from) * pixelsPerTick;
  const lanes = document.signals.map((s, i) => {
    const y = routing.laneYs[i];
    const segments = s.changes.flatMap((c, j) => {
      const start = Math.max(from, c[0]),
        end = Math.min(to, s.changes[j + 1]?.[0] ?? document.length);
      return start < end ? [{ from: start, to: end, value: c[1], x1: x(start), x2: x(end) }] : [];
    });
    const edges = s.changes.flatMap((c, j) =>
      j && c[0] >= from && c[0] <= to ? [{ t: c[0], id: c[2], x: x(c[0]) }] : [],
    );
    return { ...s, y, segments, edges };
  });
  if (lanes.reduce((count, lane) => count + lane.segments.length + lane.edges.length, 0) > 50000)
    fail('render', 'visible change limit exceeded; use a smaller time window');
  const markerAnnotations = annotations.markerAnnotations.map((m) => ({
    ...m,
    boundaryLines: m.boundaryXs.map((x) => ({ x, y1: top, y2: routing.laneAreaBottom })),
  }));
  const markerLabels = markerLabelDtos(markerAnnotations);
  const height = baseHeight;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width > 1e7 || height > 1e7)
    fail('render', 'SVG dimensions exceed the display limit');
  return {
    document,
    from,
    to,
    pixelsPerTick,
    tickStep,
    left,
    top,
    right,
    width,
    height,
    laneHeight,
    lanes,
    lanesBottom: routing.laneAreaBottom,
    plotBottom,
    markerLabels,
    axisTop,
    annotationRow: annotations.annotationRow,
    markerAnnotations,
    markers: markerAnnotations,
    ...(viewportWidth === undefined
      ? {}
      : {
          tickLabels: viewTickLabels({
            from,
            to,
            left,
            pixelsPerTick,
            tickStep,
            width,
            top: axisTop,
            suppressOverlaps: true,
          }),
        }),
    linkRoutes: routing.linkRoutes,
    gutters: routing.gutters,
  };
}
