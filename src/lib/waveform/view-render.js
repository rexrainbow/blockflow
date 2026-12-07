import { escapeXml as escape } from '../shared/svg.js';

/** Paint only runtime-owned geometry; each nested SVG has a scoped definition namespace. */
export function renderWaveformViewLayoutSvg(layout, idPrefix, renderTimeline) {
  const text = (value, x, y, role, attrs = '') =>
    `<text data-role="${role}" x="${x}" y="${y}" ${attrs}>${escape(String(value))}</text>`;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" font-family="monospace" font-size="12">`,
    `<rect width="${layout.width}" height="${layout.height}" fill="#ffffff"/>`,
  ];
  layout.titleLines.forEach((s, i) => lines.push(text(s, 12, 20 + i * 18, 'waveform-view-title')));
  for (const [index, p] of layout.panels.entries()) {
    lines.push(
      `<g data-role="waveform-panel" data-view="${escape(layout.viewId)}" data-window="${escape(p.id)}">`,
      `<rect x="${p.box.x}" y="${p.box.y}" width="${p.box.width}" height="${p.box.height}" fill="#ffffff" stroke="#cbd5e1"/>`,
    );
    p.headingLines.forEach((s, i) => lines.push(text(s, 12, p.titleBox.y + 20 + i * 18, 'window-title')));
    const descriptionY = p.titleBox.y + 20 + p.headingLines.length * 18;
    p.descriptionLines.forEach((s, i) =>
      lines.push(text(s, 12, descriptionY + i * 14, 'window-description', 'font-size="10" fill="#64748b"')),
    );
    const meta = `${p.from}–${p.to} · ${p.to - p.from} ticks · ${p.invalid ? 'invalid window' : `${Number(p.pixelsPerTick.toPrecision(6))} px/tick`}`;
    lines.push(
      text(meta, 12, p.titleBox.y + p.titleBox.height - 6, 'window-range', 'font-size="10" fill="#475569"'),
    );
    if (p.layout) {
      const svg = renderTimeline(p.layout, `${idPrefix}-panel-${index}`);
      lines.push(svg.replace('<svg ', `<svg x="${p.bodyBox.x}" y="${p.bodyBox.y}" `));
    } else
      lines.push(
        text(
          p.problems.map((v) => v.message).join('; '),
          12,
          p.bodyBox.y + 24,
          'window-problem',
          'fill="#b91c1c"',
        ),
      );
    lines.push('</g>');
  }
  lines.push('</svg>');
  return lines.join('\n');
}
