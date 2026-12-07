import { parseWaveform, waveformProblems, edgeIndex, object, fail } from './model.js';
import { markerVisible, translateMarkerAnnotation } from './marker-layout.js';
import { textSize } from '../shared/text.js';
import { readableViewTickStep } from './view-annotations.js';

function captionLines(value, width) {
  const lines = [''];
  for (const char of String(value).replace(/\s/g, ' ')) {
    if (textSize(lines.at(-1) + char).width > width && lines.at(-1)) lines.push('');
    lines[lines.length - 1] += char;
  }
  return lines;
}
function translatedRoute(route, offset, index, viewId, windowId, signalIndices) {
  const point = (p) => ({ ...p, y: p.y + offset });
  const out = {
    ...route,
    index,
    viewId,
    windowId,
    from: {
      ...point(route.from),
      laneIndex: route.from.signalIndex,
      signalIndex: signalIndices.get(route.from.signalId),
    },
    to: {
      ...point(route.to),
      laneIndex: route.to.signalIndex,
      signalIndex: signalIndices.get(route.to.signalId),
    },
    points: route.points.map(point),
  };
  if (route.samples) out.samples = route.samples.map(point);
  if (route.curves) out.curves = route.curves.map((c) => c.map(point));
  if (route.arrow)
    out.arrow = { ...route.arrow, tip: point(route.arrow.tip), points: route.arrow.points.map(point) };
  if (route.label) out.label = point(route.label);
  if (route.dimension) out.dimension = point(route.dimension);
  return out;
}

/** Compose independently fitted timelines. The single-timeline callback is kept
 * untouched so absent/unselected views retain the original SVG bytes. */
export function layoutWaveformView(value, options, timeline) {
  object(
    options,
    ['view', 'width', 'panelGap', 'laneHeight', 'labelWidth', 'tickStep', 'idPrefix', 'linkRoute'],
    'options',
  );
  const document = parseWaveform(value);
  const view = document.views?.find((v) => v.id === options.view);
  if (!view) fail('options.view', 'unknown waveform view ' + options.view);
  if (view.windows.length > 64) fail('render', 'at most 64 panels may be displayed');
  const width = options.width ?? 1200,
    gap = options.panelGap ?? 24,
    labelWidth = options.labelWidth ?? 160;
  if (!Number.isFinite(width) || width < 320 || width > 100000) fail('options.width', 'expected 320..100000');
  if (!Number.isFinite(gap) || gap < 0 || gap > 10000) fail('options.panelGap', 'expected 0..10000');
  if (!Number.isFinite(labelWidth) || labelWidth < 40 || labelWidth > width - 80)
    fail('options.labelWidth', 'expected room for the plot within page width');
  // Validate shared options even if every stored window is invalid.
  timeline(
    {
      ...document,
      title: '',
      length: 1,
      grid: undefined,
      views: undefined,
      signals: [],
      links: [],
      markers: [],
    },
    {
      from: 0,
      to: 1,
      pixelsPerTick: 1,
      tickStep: options.tickStep ?? 1,
      laneHeight: options.laneHeight,
      labelWidth,
      idPrefix: options.idPrefix,
      linkRoute: options.linkRoute,
    },
  );
  const edges = edgeIndex(document),
    viewsProblems = waveformProblems(document);
  const signalIndices = new Map(document.signals.map((s, i) => [s.id, i]));
  const viewIndex = document.views.indexOf(view);
  const titleLines = captionLines(`${document.title} — ${view.label ?? view.id}`, width - 24);
  const titleBox = { x: 0, y: 0, width, height: 20 + titleLines.length * 18 };
  let y = titleBox.height,
    laneCount = 0,
    changeCount = 0,
    linkCount = 0;
  const panels = [],
    linkPanels = (document.links ?? []).map((l, index) => ({ index, from: l.from, to: l.to, windows: [] }));
  const omissions = (document.links ?? []).map((link, index) => ({ index, link, windows: [] }));
  for (const [wi, window] of view.windows.entries()) {
    const path = `views[${viewIndex}].windows[${wi}]`;
    const problems = viewsProblems.filter((p) => p.path === path || p.path.startsWith(path + '.'));
    const invalid = problems.some((p) => p.code === 'WINDOW_RANGE' || p.code === 'EMPTY_WINDOW');
    const hidden = new Set(window.hide ?? []),
      signals = document.signals.filter((s) => !hidden.has(s.id));
    const visible = new Set(signals.map((s) => s.id));
    const indices = [];
    for (const [index, link] of (document.links ?? []).entries()) {
      const a = edges.get(link.from),
        b = edges.get(link.to),
        reasons = [];
      if (!a || !b) reasons.push('missing-edge');
      if (a && b && (!visible.has(a.signal.id) || !visible.has(b.signal.id))) reasons.push('hidden-signal');
      if (
        a &&
        b &&
        (a.change[0] < window.from ||
          a.change[0] > window.to ||
          b.change[0] < window.from ||
          b.change[0] > window.to)
      )
        reasons.push('outside-window');
      if (invalid) reasons.push('invalid-window');
      if (!reasons.length) indices.push(index);
      else omissions[index].windows.push({ windowId: window.id, reasons });
    }
    const headingLines = captionLines(window.label ?? window.id, width - 24);
    const descriptionLines = window.description ? captionLines(window.description, width - 24) : [];
    const headerHeight = 34 + 18 * headingLines.length + 14 * descriptionLines.length;
    const title = { x: 0, y, width, height: headerHeight };
    const bodyY = y + headerHeight;
    let local = null,
      scale = null;
    if (!invalid) {
      const { views, ...data } = document;
      const projected = {
        ...data,
        title: '',
        signals,
        links: indices.map((i) => document.links[i]),
        markers: (document.markers ?? []).filter((m) => markerVisible(m, window.from, window.to)),
      };
      const duration = window.to - window.from;
      scale = (width - labelWidth) / duration;
      local = timeline(
        projected,
        {
          from: window.from,
          to: window.to,
          pixelsPerTick: scale,
          labelWidth,
          laneHeight: options.laneHeight,
          tickStep:
            options.tickStep ?? readableViewTickStep(window.from, window.to, scale, labelWidth, width),
          linkRoute: options.linkRoute,
          idPrefix: options.idPrefix,
        },
        width,
      );
      // Reserve actual exterior rail geometry if that route mode is requested.
      // Text is already bounded and never contributes to this geometry budget.
      const railCount = local.linkRoutes.filter((r) => r.route === 'rail').length;
      if (railCount) {
        const railWidth = 16 + (railCount - 1) * 10 + 8;
        if (width - labelWidth - railWidth < 32) fail('options.width', 'too narrow for exterior link rails');
        scale = (width - labelWidth - railWidth) / duration;
        local = timeline(
          projected,
          {
            from: window.from,
            to: window.to,
            pixelsPerTick: scale,
            labelWidth,
            laneHeight: options.laneHeight,
            tickStep:
              options.tickStep ?? readableViewTickStep(window.from, window.to, scale, labelWidth, width),
            linkRoute: options.linkRoute,
            idPrefix: options.idPrefix,
          },
          width,
        );
      }
    }
    const bodyHeight = local?.height ?? 52;
    const box = { x: 0, y, width, height: headerHeight + bodyHeight };
    const lanes = (local?.lanes ?? []).map((l, laneIndex) => ({
      ...l,
      y: l.y + bodyY,
      signalIndex: signalIndices.get(l.id),
      laneIndex,
    }));
    const links = (local?.linkRoutes ?? []).map((r) =>
      translatedRoute(r, bodyY, indices[r.index], view.id, window.id, signalIndices),
    );
    for (const r of links) linkPanels[r.index].windows.push(window.id);
    laneCount += lanes.length;
    linkCount += links.length;
    changeCount += lanes.reduce((n, l) => n + l.segments.length + l.edges.length, 0);
    if (laneCount > 4096 || linkCount > 8192 || changeCount > 200000)
      fail('render', 'stacked view display limit exceeded; hide lanes or use fewer windows');
    const ticks = (local?.tickLabels ?? []).map((t) => ({
      ...t,
      y: t.labelY + bodyY,
      labelY: t.labelY + bodyY,
      labelBox: { ...t.labelBox, y: t.labelBox.y + bodyY },
    }));
    const markerLabels = (local?.markerLabels ?? []).map((m) => ({ ...m, y: m.y + bodyY }));
    const markers = (local?.markerAnnotations ?? []).map((m) => translateMarkerAnnotation(m, bodyY));
    const annotationRow = local
      ? { ...local.annotationRow, box: { ...local.annotationRow.box, y: local.annotationRow.box.y + bodyY } }
      : null;
    panels.push({
      id: window.id,
      viewId: view.id,
      windowIndex: wi,
      window,
      box,
      titleBox: title,
      headingLines,
      descriptionLines,
      bodyBox: { x: 0, y: bodyY, width, height: bodyHeight },
      invalid,
      problems,
      from: window.from,
      to: window.to,
      pixelsPerTick: scale,
      tickToX: local ? { origin: window.from, xAtOrigin: local.left, pixelsPerTick: scale } : null,
      lanes,
      ticks,
      linkRoutes: links,
      markers,
      markerAnnotations: markers,
      annotationRow,
      markerLabels,
      layout: local,
    });
    y += box.height + (wi === view.windows.length - 1 ? 0 : gap);
  }
  if (!Number.isFinite(y) || y > 1e7) fail('render', 'stacked SVG dimensions exceed the display limit');
  return {
    document,
    viewId: view.id,
    width,
    height: y,
    titleBox,
    titleLines,
    panels,
    linkPanels,
    linkRoutes: panels.flatMap((p) => p.linkRoutes),
    notDrawnLinks: omissions.filter((l) => !linkPanels[l.index].windows.length),
    problems: viewsProblems.filter((p) => p.path.startsWith(`views[${viewIndex}].`)),
  };
}
