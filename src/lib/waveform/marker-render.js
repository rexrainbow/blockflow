import { escapeXml as escape } from '../shared/svg.js';

/** Render measured annotations without recomputing geometry. */
export function renderMarkerAnnotations(annotations) {
  const lines = [],
    points = (ps) => ps.map((p) => `${p.x},${p.y}`).join(' ');
  for (const m of annotations) {
    const title = [m.fullText || m.id, m.marker.description].filter((v) => v !== undefined).join('\n');
    lines.push(
      `<g data-marker="${escape(m.id)}" data-marker-kind="${m.kind}" data-marker-row="${m.row}"><title>${escape(title)}</title>`,
    );
    for (const l of m.boundaryLines)
      lines.push(
        `<path data-role="marker-boundary" d="M ${l.x} ${l.y1} V ${l.y2}" stroke="#be185d" stroke-width="0.75" stroke-opacity="0.4"${m.kind === 'point' ? ' stroke-dasharray="3 3"' : ''}/>`,
      );
    if (m.barBox) {
      const b = m.barBox;
      lines.push(
        `<rect data-role="marker-span-bar" x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="#fef3c7" stroke="#d6b767" stroke-width="0.5"/>`,
      );
    }
    for (const ps of m.continuation)
      lines.push(
        `<polyline data-role="marker-continuation" points="${points(ps)}" fill="none" stroke="#92400e"/>`,
      );
    if (m.flagBox)
      lines.push(
        `<path data-role="marker-flag-stem" d="M ${m.anchorX} ${m.flagBox.y} V ${m.flagBox.y + m.flagBox.height}" stroke="#be185d"/>`,
        `<polygon data-role="marker-flag" points="${points(m.flagPoints)}" fill="#be185d"/>`,
      );
    if (m.captionBox)
      lines.push(
        `<text data-role="marker-label" x="${m.captionBox.x}" y="${m.captionBox.y + 11}" fill="${m.muted ? '#78716c' : '#713f12'}">${escape(m.caption)}</text>`,
      );
    lines.push('</g>');
  }
  return lines;
}
