import { textSize } from '../shared/text.js';

export const markerVisible = (m, from, to) =>
  m.t !== undefined ? m.t >= from && m.t <= to : m.to > from && m.from < to;
const flat = (text) => (text ?? '').replace(/\s/g, ' ');
const size = (text) => textSize(text).width;
function fit(text, width) {
  if (size(text) <= width) return text;
  if (width < size('…')) return '';
  let used = size('…'),
    result = '';
  for (const char of text) {
    if (used + size(char) > width) break;
    used += size(char);
    result += char;
  }
  return result.trimEnd() + '…';
}

/** Partition reserved time intervals into minimum rows, then expand captions
 * into remaining space. Text never adds rows or changes the time scale. */
export function layoutMarkerAnnotations(document, { from, to, left, right, axisTop }) {
  const x = (t) => left + ((t - from) * (right - left)) / (to - from);
  const items = (document.markers ?? [])
    .filter((m) => markerVisible(m, from, to))
    .map((marker, index) => {
      const point = marker.t !== undefined,
        start = x(Math.max(marker.t ?? marker.from, from)),
        end = x(Math.min(marker.t ?? marker.to, to));
      let lo = start,
        hi = end,
        side = 'right';
      const fw = Math.min(8, right - left);
      if (point) {
        side =
          start + fw + 4 + size(flat(marker.label)) <= right || start - left < right - start
            ? 'right'
            : 'left';
        const reserve = marker.label ? Math.min(size(flat(marker.label)), size('…')) + 4 : 0;
        if (side === 'right') hi = Math.min(right, start + fw + reserve);
        else lo = Math.max(left, start - fw - reserve);
      }
      return { marker, index, id: marker.id, kind: point ? 'point' : 'span', start, end, lo, hi, side };
    })
    .sort((a, b) => a.lo - b.lo || a.index - b.index);
  const rows = [];
  for (const item of items) {
    let row = rows.findIndex(
      (r) => r.at(-1).hi <= item.lo && !(r.at(-1).hi === r.at(-1).lo && item.hi === item.lo),
    );
    if (row < 0) {
      row = rows.length;
      rows.push([]);
    }
    item.row = row;
    rows[row].push(item);
  }
  const annotations = [];
  for (const row of rows)
    for (let i = 0; i < row.length; i++) {
      const item = row[i],
        { marker, start, end, side } = item,
        y = axisTop + 4 + item.row * 24;
      const before = i ? row[i - 1].occupiedHi + 4 : left,
        after = i + 1 < row.length ? row[i + 1].lo - 4 : right;
      const fullText = marker.label ?? '',
        text = flat(fullText);
      let barBox, flagBox, captionX, budget;
      if (item.kind === 'span') {
        barBox = { x: start, y, width: end - start, height: 16 };
        captionX = start + 4;
        budget = Math.max(0, end - start - 8);
        if (size(text) > budget && size(text) <= after - end - 4) {
          captionX = end + 4;
          budget = after - captionX;
        }
      } else {
        const flagWidth = Math.min(8, side === 'right' ? right - start : start - left);
        flagBox = {
          x: side === 'right' ? start : start - flagWidth,
          y,
          width: flagWidth,
          height: 16,
        };
        if (side === 'right') {
          captionX = flagBox.x + flagBox.width + 4;
          budget = Math.max(0, after - captionX);
        } else {
          budget = Math.max(0, flagBox.x - 4 - before);
          captionX = flagBox.x - 4 - Math.min(size(text), budget);
        }
      }
      const caption = fit(text, budget),
        captionBox = caption ? { x: captionX, y: y + 1, width: size(caption), height: 14 } : null;
      const boundaryXs =
        item.kind === 'point' ? [start] : [marker.from, marker.to].filter((t) => t >= from && t <= to).map(x);
      const clippedStart = item.kind === 'span' && marker.from < from,
        clippedEnd = item.kind === 'span' && marker.to > to;
      const tip = Math.min(5, (end - start) / 2),
        continuation = [];
      if (clippedStart)
        continuation.push([
          { x: start + tip, y },
          { x: start, y: y + 8 },
          { x: start + tip, y: y + 16 },
        ]);
      if (clippedEnd)
        continuation.push([
          { x: end - tip, y },
          { x: end, y: y + 8 },
          { x: end - tip, y: y + 16 },
        ]);
      const flagPoints = flagBox
        ? [
            { x: start, y },
            { x: start + (side === 'right' ? flagBox.width : -flagBox.width), y: y + 4 },
            { x: start, y: y + 8 },
          ]
        : undefined;
      item.occupiedHi = Math.max(item.hi, captionBox ? captionBox.x + captionBox.width : item.hi);
      annotations.push({
        ...marker,
        id: item.id,
        marker,
        kind: item.kind,
        row: item.row,
        anchorX: start,
        ...(barBox ? { barBox } : { flagBox, flagPoints }),
        box: barBox ?? flagBox,
        captionBox,
        labelBox: captionBox,
        caption,
        fullText,
        truncated: caption !== text,
        clippedStart,
        clippedEnd,
        continuation,
        boundaryXs,
        muted: item.kind === 'span' && (end - start) / (right - left) >= 0.95,
      });
    }
  annotations.sort((a, b) => a.anchorX - b.anchorX || a.row - b.row);
  return {
    annotationRow: {
      box: { x: left, y: axisTop, width: right - left, height: rows.length ? rows.length * 24 + 8 : 0 },
      rowCount: rows.length,
      rowHeight: 24,
    },
    markerAnnotations: annotations,
  };
}

export function markerLabelDtos(annotations) {
  return annotations
    .filter((m) => m.captionBox)
    .map((m) => ({
      id: m.id,
      row: m.row,
      anchorX: m.anchorX,
      x: m.captionBox.x,
      y: m.captionBox.y + 11,
      width: m.captionBox.width,
      height: m.captionBox.height,
      lines: [m.caption],
      fullText: m.fullText,
      truncated: m.truncated,
    }));
}

export function translateMarkerAnnotation(m, dy) {
  const box = (b) => (b ? { ...b, y: b.y + dy } : null),
    point = (p) => ({ ...p, y: p.y + dy });
  return {
    ...m,
    box: box(m.box),
    barBox: box(m.barBox),
    flagBox: box(m.flagBox),
    captionBox: box(m.captionBox),
    labelBox: box(m.labelBox),
    ...(m.flagPoints ? { flagPoints: m.flagPoints.map(point) } : {}),
    continuation: m.continuation.map((ps) => ps.map(point)),
    boundaryLines: m.boundaryLines.map((l) => ({ ...l, y1: l.y1 + dy, y2: l.y2 + dy })),
  };
}
