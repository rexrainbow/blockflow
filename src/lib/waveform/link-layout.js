import { fail } from './model.js';
import { textSize } from '../shared/text.js';
import { arcControls, arcCurves } from './arc-layout.js';
import { arcClearance } from './arc-clearance.js';
import { annotationRows, placeLocalAnnotations } from './link-label-layout.js';

const TRACK_HEIGHT = 36;
function curveControls(ax, bx, track, left, right) {
  const dx = bx - ax;
  if (dx && Math.abs(dx) <= 4) return;
  if (!dx) {
    const reach = 16 + track * 8,
      side = right - ax >= ax - left ? 1 : -1;
    const bulge = ax + side * reach;
    if (bulge < left || bulge > right) return;
    return { x1: bulge, x2: bulge, end: bx + side * 2, arrowX: -side };
  }
  const sign = Math.sign(dx),
    end = bx - sign * 2,
    reach = Math.abs(end - ax) / 2 + track * 6;
  const x1 = ax + sign * reach,
    x2 = end - sign * reach;
  if (Math.min(ax, end, x1, x2) < left || Math.max(ax, end, x1, x2) > right) return;
  return { x1, x2, end, arrowX: sign };
}

function curveSamples(points) {
  return Array.from({ length: 65 }, (_, i) => {
    const t = i / 64,
      u = 1 - t,
      w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return {
      x: points.reduce((v, p, j) => v + p.x * w[j], 0),
      y: points.reduce((v, p, j) => v + p.y * w[j], 0),
    };
  });
}

const textWidth = (value) => textSize(value.replace(/\s/g, ' ')).width;

function linkText(link, document) {
  const delayText =
    link.delay === undefined
      ? ''
      : `${link.delay} ${/^\d/.test(document.timescale) ? '\u00d7 ' : ''}${document.timescale}`;
  const labelText = [link.label, delayText].filter((s) => s !== undefined && s !== '').join(' \u00b7 ');
  return labelText;
}

export function wrapLabel(text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && textWidth(line + ' ' + word) > maxWidth) {
      lines.push(line);
      line = '';
    }
    for (const char of word) {
      if (textWidth(line + char) > maxWidth && line) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
    line += ' ';
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.map((l) => l.trimEnd());
}

/** Plan in author order. Growth is calculated before any endpoint y is positioned. */
export function layoutLinks(
  document,
  { from, to, left, right, top, laneHeight, pixelsPerTick, linkRoute, labelRight = Infinity },
) {
  const edges = new Map();
  document.signals.forEach((s, signalIndex) =>
    s.changes.forEach(([t, , id], i) => {
      if (i && id && t >= from && t <= to) edges.set(id, { signalIndex, signalId: s.id, t });
    }),
  );
  const x = (t) => left + (t - from) * pixelsPerTick;
  const tracks = Array(document.signals.length ? Math.max(1, document.signals.length - 1) : 0).fill(0);
  const plans = [],
    arcs = [];
  for (const [index, link] of (document.links ?? []).entries()) {
    const a = edges.get(link.from),
      b = edges.get(link.to);
    if (!a || !b) continue;
    const distance = Math.abs(a.signalIndex - b.signalIndex);
    let gutter =
      a.signalIndex < b.signalIndex
        ? b.signalIndex - 1
        : Math.min(b.signalIndex, Math.max(0, document.signals.length - 2));
    const candidate = curveControls(x(a.t), x(b.t), tracks[gutter], left, right);
    const localSafe = distance === 1 && candidate && tracks[gutter] < 8;
    let route = linkRoute === 'rail' ? 'rail' : localSafe ? 'local' : 'arc',
      bow;
    if (route === 'arc') {
      const used = arcs
        .filter((old) => [old.a.t, old.b.t].some((t) => t === a.t || t === b.t))
        .map((old) => old.bow.sideX);
      bow = arcControls(x(a.t), x(b.t), distance, used, left, right);
      if (!bow) route = 'rail';
      else {
        gutter = distance ? Math.floor((a.signalIndex + b.signalIndex - 1) / 2) : gutter;
        arcs.push({ a, b, bow });
      }
    }
    const reason = route === 'rail' ? (linkRoute === 'rail' ? 'forced' : 'arc-no-space') : undefined;
    const track = route !== 'rail' ? tracks[gutter]++ : undefined;
    plans.push({
      index,
      link,
      route,
      reason: route === 'rail' ? reason : undefined,
      gutter,
      track,
      a,
      b,
      controls: candidate,
      bow,
      labelText: linkText(link, document),
      labelWidth: textWidth(linkText(link, document)),
    });
  }
  // Converging local curves can occupy every nearby text column, regardless of
  // gutter height. Give that dense bundle side bows, leaving its middle for labels.
  for (const p of plans)
    if (p.route === 'local' && p.labelText) {
      const sources = new Set(
        plans
          .filter(
            (other) =>
              other.route === 'local' &&
              other.labelText &&
              other.gutter === p.gutter &&
              other.link.to === p.link.to,
          )
          .map((other) => other.link.from),
      );
      if (sources.size < 3) continue;
      const bow = arcControls(
        x(p.a.t),
        x(p.b.t),
        1,
        [],
        left,
        right,
        undefined,
        Math.min(144, p.labelWidth) + 12,
      );
      if (bow) {
        p.dense = true;
        p.bow = bow;
        p.reason = 'annotation-space';
      }
    }
  for (const p of plans) if (p.dense) p.route = 'arc';
  if (plans.some((p) => p.route === 'arc') || Number.isFinite(labelRight)) {
    for (const p of plans) {
      const cap = Number.isFinite(labelRight) ? Math.min(144, labelRight - left - 16) : 144;
      if ((p.route !== 'rail' || Number.isFinite(labelRight)) && p.labelWidth > cap) {
        p.lines = wrapLabel(p.labelText, cap);
        p.labelWidth = Math.max(...p.lines.map(textWidth));
        p.labelHeight = 16 + (p.lines.length - 1) * 14;
      }
    }
  }
  const rows = annotationRows(plans, tracks.length, x);
  for (const p of plans)
    if (p.route === 'arc' && p.a.signalIndex === p.b.signalIndex)
      rows[p.gutter] = Math.max(1, rows[p.gutter]);
  const minimumRows = [...rows];
  function build(allowFar = false) {
    const required = rows.map((count) => (count ? 16 + count * TRACK_HEIGHT : 0));
    const laneYs = [];
    document.signals.forEach((s, i) => {
      laneYs.push(
        i
          ? laneYs[i - 1] + laneHeight + Math.max(0, required[i - 1] - (laneHeight - 24))
          : top + laneHeight / 2,
      );
    });
    let laneAreaBottom = laneYs.length ? laneYs.at(-1) + laneHeight / 2 : top;
    if (laneYs.length === 1 && tracks[0])
      laneAreaBottom = Math.max(laneAreaBottom, laneYs[0] + 24 + required[0]);
    const gutters = required.map((height, index) => ({
      index,
      trackCount: rows[index],
      linkCount: tracks[index],
      top: (laneYs[index] ?? top) + 12,
      bottom: laneYs[index + 1] === undefined ? laneAreaBottom : laneYs[index + 1] - 12,
    }));
    const clearanceLanes = document.signals.map((s, i) => ({
      index: i,
      y: laneYs[i],
      xs: s.changes.filter((c, j) => j && c[0] >= from && c[0] <= to).map((c) => x(c[0])),
    }));
    const grid = [];
    if (document.grid) {
      const { offset, ticksPerBit } = document.grid;
      for (
        let t = offset + Math.max(0, Math.ceil((from - offset) / ticksPerBit)) * ticksPerBit;
        t <= to;
        t += ticksPerBit
      )
        grid.push(x(t));
    }
    const busyGutters = gutters.filter(
      (g) => plans.filter((p) => p.dense && p.gutter === g.index && p.labelText).length > 1,
    );
    const corridors = busyGutters.map((g) => {
      const locals = plans.filter((p) => p.dense && p.gutter === g.index && p.labelText);
      return {
        ...g,
        left: Math.min(...locals.flatMap((p) => [x(p.a.t), x(p.b.t)])),
        right: Math.max(...locals.map((p) => Math.max(x(p.a.t), x(p.b.t)) + p.labelWidth + 8)),
      };
    });
    const builtArcs = [];
    let railCount = 0,
      footerRows = 0;
    const linkRoutes = plans.map((plan) => {
      const { link, route } = plan;
      const a = { ...plan.a, x: x(plan.a.t), y: laneYs[plan.a.signalIndex] },
        b = { ...plan.b, x: x(plan.b.t), y: laneYs[plan.b.signalIndex] };
      let points, curves, y, labelX, bow;
      const labelText = plan.labelText,
        width = plan.labelWidth;
      if (route === 'local') {
        y = gutters[plan.gutter].top + 26 + plan.track * TRACK_HEIGHT;
        const c = plan.controls;
        points = [
          { x: a.x, y: a.y },
          { x: c.x1, y: a.y },
          { x: c.x2, y: b.y },
          { x: c.end, y: b.y },
        ];
      } else if (route === 'arc') {
        y = gutters[plan.gutter].top + 26 + plan.track * TRACK_HEIGHT;
        const extent =
          a.signalIndex === b.signalIndex
            ? [Math.min(a.y, gutters[plan.gutter].top), Math.max(a.y, gutters[plan.gutter].bottom)]
            : [Math.min(a.y, b.y) + 6, Math.max(a.y, b.y) - 6];
        const used = builtArcs
          .filter(
            (old) =>
              [old.a.t, old.b.t].some((t) => t === a.t || t === b.t) ||
              (extent[0] < old.extent[1] && old.extent[0] < extent[1]),
          )
          .map((old) => old.bow.sideX);
        const obstacles = corridors.filter(
          (g) =>
            g.index > Math.min(a.signalIndex, b.signalIndex) &&
            g.index + 1 < Math.max(a.signalIndex, b.signalIndex),
        );
        if (a.signalIndex === b.signalIndex)
          for (const other of plans) {
            if (other.route !== 'local' || other.gutter !== plan.gutter || !other.labelText) continue;
            const rightOfCurve =
              Math.max(x(other.a.t), x(other.b.t)) +
              4 +
              (other.a.t === other.b.t ? 0.75 * (16 + other.track * 8) : 0);
            obstacles.push({
              left: rightOfCurve,
              right: rightOfCurve + other.labelWidth + 8,
              top: gutters[plan.gutter].top,
              bottom: gutters[plan.gutter].bottom,
            });
          }
        bow =
          arcControls(
            a.x,
            b.x,
            Math.abs(a.signalIndex - b.signalIndex),
            used,
            left,
            right,
            arcClearance(a, b, clearanceLanes, obstacles, grid),
            plan.dense ? plan.labelWidth + 12 : 0,
          ) ?? plan.bow;
        builtArcs.push({ a, b, bow, extent });
        curves = arcCurves(a, b, bow, gutters[plan.gutter]);
        points = curves.flatMap((curve, i) => (i ? curve.slice(1) : curve));
      } else {
        const rail = right + 16 + railCount++ * 10;
        const ay = a.y + 16,
          by = b.y + (b.y <= a.y ? 16 : -16);
        points = [
          { x: a.x, y: a.y },
          { x: a.x, y: ay },
          { x: rail, y: ay },
          { x: rail, y: by },
          { x: b.x, y: by },
          { x: b.x, y: b.y },
        ];
        // A fallback has no free local track. Its measurement gets its own footer row,
        // so dimension text never occupies a waveform or an already allocated gutter.
        if (Number.isFinite(labelRight)) {
          y = laneAreaBottom + 26 + footerRows * TRACK_HEIGHT;
          footerRows += Math.max(
            1,
            Math.ceil(((plan.labelHeight ?? 16) + (link.delay !== undefined ? 18 : 0)) / TRACK_HEIGHT),
          );
        } else if (link.delay !== undefined) y = laneAreaBottom + 26 + footerRows++ * TRACK_HEIGHT;
        else {
          y = (ay + by) / 2 + 8;
          labelX = rail + 3;
        }
      }
      const dimension =
        link.delay === undefined
          ? undefined
          : {
              x1: a.x,
              x2: b.x,
              y:
                y +
                10 +
                (route === 'rail' && Number.isFinite(labelRight)
                  ? Math.max(0, (plan.labelHeight ?? 16) - 16)
                  : 0),
              delay: link.delay,
            };
      const label = labelText
        ? {
            text: labelText,
            width,
            ...(plan.lines ? { lines: plan.lines, height: plan.labelHeight } : {}),
            x:
              labelX ?? (Math.abs(a.x - b.x) >= width + 8 ? (a.x + b.x - width) / 2 : Math.max(a.x, b.x) + 8),
            y: y - 8,
          }
        : undefined;
      if (label && route === 'rail' && Number.isFinite(labelRight))
        label.x = Math.max(left + 3, Math.min(label.x, labelRight - label.width - 8));
      const arrowDirection =
        route === 'local'
          ? { x: plan.controls.arrowX, y: 0 }
          : route === 'arc'
            ? { x: -bow.side, y: 0 }
            : { x: 0, y: Math.sign(b.y - points.at(-2).y) };
      const tip = { x: b.x, y: b.y },
        tail = { x: tip.x - arrowDirection.x * 9, y: tip.y - arrowDirection.y * 9 };
      const arrow = {
        tip,
        direction: arrowDirection,
        points: [
          tip,
          { x: tail.x - arrowDirection.y * 4.5, y: tail.y + arrowDirection.x * 4.5 },
          { x: tail.x + arrowDirection.y * 4.5, y: tail.y - arrowDirection.x * 4.5 },
        ],
      };
      return {
        index: plan.index,
        link,
        route,
        reason: plan.reason,
        gutter: route !== 'rail' ? plan.gutter : undefined,
        track: plan.track,
        ...(plan.annotationRow !== undefined ? { annotationRow: plan.annotationRow } : {}),
        from: a,
        to: b,
        points,
        pathKind: route === 'rail' ? 'polyline' : curves?.length > 1 ? 'cubic-chain' : 'cubic',
        ...(curves ? { curves, bow } : {}),
        samples:
          route === 'rail'
            ? points.map((p) => ({ ...p }))
            : curves
              ? curves.flatMap((curve, i) => curveSamples(curve).slice(i ? 1 : 0))
              : curveSamples(points),
        arrow,
        label,
        dimension,
      };
    });
    // Labels have a dedicated row but short tick intervals cannot contain the text.
    // Move text past any route stroke or earlier label occupying its measured band.
    const failed = placeLocalAnnotations(linkRoutes, gutters, left, allowFar, labelRight);
    if (failed !== undefined) return { failed };
    const placed = linkRoutes.filter((r) => r.route !== 'rail' && r.label).map((r) => r.label);
    for (const route of linkRoutes) {
      const label = route.label;
      if (!label || route.route !== 'rail') continue;
      if (Number.isFinite(labelRight)) {
        placed.push(label);
        continue;
      }
      const low = label.y - 12,
        high = label.y + 4,
        obstacles = [];
      for (const other of linkRoutes) {
        if (other.pathKind !== 'polyline') {
          // A cubic stays within its control hull; reserve the hull's x interval
          // rather than assuming sampled segments bound a continuous curve.
          const xs = other.points.map((p) => p.x),
            ys = other.points.map((p) => p.y);
          if (Math.max(...ys) >= low && Math.min(...ys) <= high)
            obstacles.push([Math.min(...xs) - 4, Math.max(...xs) + 4]);
        } else
          other.points.slice(1).forEach((p, i) => {
            const q = other.points[i];
            if (Math.max(p.y, q.y) >= low && Math.min(p.y, q.y) <= high)
              obstacles.push([Math.min(p.x, q.x) - 4, Math.max(p.x, q.x) + 4]);
          });
      }
      for (const other of placed)
        if (other.y + 4 >= low && other.y - 12 <= high)
          obstacles.push([other.x - 4, other.x + other.width + 4]);
      obstacles.sort((a, b) => a[0] - b[0]);
      for (const [start, end] of obstacles)
        if (label.x <= end && label.x + label.width >= start) label.x = end + 8;
      placed.push(label);
    }
    return { laneYs, laneAreaBottom, linkRoutes, gutters, footerHeight: footerRows * TRACK_HEIGHT };
  }
  let result;
  for (let attempt = 0; attempt <= plans.length; attempt++) {
    result = build();
    if (result.failed === undefined) break;
    rows[result.failed]++;
  }
  if (result.failed !== undefined) result = build(true);
  if (result.failed === undefined) {
    const compact = rows.map((_, gutter) =>
      Math.max(
        plans.some((p) => p.route === 'arc') ? minimumRows[gutter] : 0,
        ...result.linkRoutes
          .filter((r) => r.route !== 'rail' && r.gutter === gutter && (r.label || r.dimension))
          .map((r) =>
            Math.max(
              r.row + 1,
              Math.ceil(
                (Math.max(
                  r.label ? r.label.y + 4 + (r.label.height ?? 16) - 16 : -Infinity,
                  r.dimension ? r.dimension.y + 4 : -Infinity,
                ) -
                  result.gutters[gutter].top -
                  16) /
                  36,
              ),
            ),
          ),
      ),
    );
    if (compact.some((count, i) => count < rows[i])) {
      const previous = [...rows];
      rows.splice(0, rows.length, ...compact);
      const smaller = build(result.linkRoutes.some((r) => r.labelClearance));
      if (smaller.failed === undefined) result = smaller;
      else rows.splice(0, rows.length, ...previous);
    }
    return result;
  }
  fail('render.links', 'annotation row allocation exceeded link count');
}
