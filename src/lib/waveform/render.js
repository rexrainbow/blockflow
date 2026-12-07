import { escapeXml as escape } from '../shared/svg.js';
import { renderMarkerAnnotations } from './marker-render.js';
import { layoutWaveform } from './layout.js';
import { renderWaveformViewLayoutSvg } from './view-render.js';

export { layoutWaveform } from './layout.js';

/** Draw deterministic, selectable SVG from synchronous value changes. */
export function renderWaveformSvg(value, options = {}) {
  const layout = layoutWaveform(value, options);
  return renderWaveformLayoutSvg(layout, options.idPrefix);
}

/** Paint geometry from layoutWaveform, including its resolved link routes and label positions. */
export function renderWaveformLayoutSvg(l, idPrefix = 'blockflow-waveform') {
  if (l.panels) return renderWaveformViewLayoutSvg(l, idPrefix, renderWaveformLayoutSvg);
  const axisTop = l.axisTop ?? l.top;
  const prefix = escape(idPrefix);
  const x = (t) => l.left + (t - l.from) * l.pixelsPerTick;
  const text = (value, x, y, attrs = '') =>
    `<text x="${x}" y="${y}" ${attrs}>${escape(String(value))}</text>`;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}" font-family="monospace" font-size="12">`,
    `<rect width="${l.width}" height="${l.height}" fill="#ffffff"/>`,
    `<defs><clipPath id="${prefix}-lane-labels"><rect width="${l.left - 8}" height="${l.height}"/></clipPath></defs>`,
    text(l.document.title, 12, 20, 'data-role="waveform-title"'),
    text(l.document.timescale, 12, 44),
  ];
  if (l.tickLabels)
    for (const tick of l.tickLabels) {
      lines.push(
        `<path data-role="tick-grid" data-t="${tick.t}" d="M ${tick.x} ${axisTop - 8} V ${l.plotBottom}" stroke="#e3e8ef"/>`,
        ...(tick.labelVisible === false
          ? []
          : [text(tick.t, tick.labelX, tick.labelY, 'data-role="tick-label" text-anchor="middle"')]),
      );
    }
  else
    for (let t = Math.ceil(l.from / l.tickStep) * l.tickStep; t <= l.to; t += l.tickStep) {
      lines.push(
        `<path data-role="tick-grid" data-t="${t}" d="M ${x(t)} ${axisTop - 8} V ${l.plotBottom}" stroke="#e3e8ef"/>`,
        text(t, x(t), axisTop - 14, 'text-anchor="middle"'),
      );
    }
  if (l.document.grid) {
    const { ticksPerBit, offset } = l.document.grid;
    for (
      let i = Math.max(0, Math.ceil((l.from - offset) / ticksPerBit));
      offset + i * ticksPerBit <= l.to;
      i++
    ) {
      const t = offset + i * ticksPerBit;
      lines.push(
        `<path data-role="bit-grid" data-bit="${i}" data-t="${t}" d="M ${x(t)} 32 V ${l.plotBottom}" stroke="#8da0b8" stroke-dasharray="4 3"/>`,
        text(`${l.document.grid.label ?? 'bit'} ${i}`, x(t) + 3, 34),
      );
    }
  }
  lines.push(...renderMarkerAnnotations(l.markerAnnotations));
  l.lanes.forEach((s, si) => {
    const color = s.style?.color ?? '#2457a6';
    lines.push(
      `<g data-signal="${escape(s.id)}" data-role="waveform-lane"${s.port ? ` data-port="${escape(s.port)}"` : ''}>`,
      text(
        s.scope ? `${s.scope}/${s.label}` : s.label,
        12,
        s.description ? s.y - 4 : s.y + 4,
        `data-role="signal-label" clip-path="url(#${prefix}-lane-labels)"`,
      ),
    );
    if (s.description)
      lines.push(
        text(
          s.description,
          12,
          s.y + 12,
          `data-role="signal-description" font-size="10" fill="#64748b" clip-path="url(#${prefix}-lane-labels)"`,
        ),
      );
    s.segments.forEach((segment, j) => {
      const { x1, x2, value, from, to } = segment,
        clip = `${prefix}-segment-${si}-${j}`;
      lines.push(
        `<g data-role="value-segment" data-signal="${escape(s.id)}" data-from="${from}" data-to="${to}">`,
      );
      if (s.width === 1 && (value === 0 || value === 1))
        lines.push(
          `<path d="M ${x1} ${s.y + (value ? -12 : 12)} H ${x2}" fill="none" stroke="${color}" stroke-width="2"/>`,
        );
      else {
        const diagonal = Math.min(6, (x2 - x1) / 3),
          fill = value === 'x' ? '#ffeded' : value === 'z' ? '#eef0ff' : '#eef5ff';
        lines.push(
          `<path d="M ${x1} ${s.y} L ${x1 + diagonal} ${s.y - 12} H ${x2 - diagonal} L ${x2} ${s.y} L ${x2 - diagonal} ${s.y + 12} H ${x1 + diagonal} Z" fill="${fill}" stroke="${color}"${value === 'z' ? ' stroke-dasharray="3 3"' : ''}/>`,
        );
        lines.push(
          `<defs><clipPath id="${clip}"><rect x="${x1}" y="${s.y - 12}" width="${x2 - x1}" height="24"/></clipPath></defs>`,
          text(
            value,
            (x1 + x2) / 2,
            s.y + 4,
            `text-anchor="middle" clip-path="url(#${clip})" data-role="segment-value"`,
          ),
        );
      }
      lines.push('</g>');
    });
    for (const e of s.edges) {
      lines.push(
        `<path data-edge="${escape(s.id + ':' + e.t)}"${e.id ? ` data-edge-id="${escape(e.id)}"` : ''} data-signal="${escape(s.id)}" data-t="${e.t}" d="M ${e.x} ${s.y - 12} V ${s.y + 12}" stroke="${color}" stroke-width="2"/>`,
      );
    }
    lines.push('</g>');
  });
  const linkLines = [];
  for (const route of l.linkRoutes) {
    const { link, points, label, dimension, arrow } = route;
    const path =
      route.pathKind !== 'polyline'
        ? `M ${points[0].x} ${points[0].y} ${(route.curves ?? [points])
            .map(
              (curve) =>
                `C ${curve
                  .slice(1)
                  .map((p) => `${p.x} ${p.y}`)
                  .join(' ')}`,
            )
            .join(' ')}`
        : points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
    linkLines.push(
      `<g data-link="${escape(link.from + ' -> ' + link.to)}" data-from-edge="${escape(link.from)}" data-to-edge="${escape(link.to)}" data-route="${route.route}">`,
    );
    if (link.description !== undefined) linkLines.push(`<title>${escape(link.description)}</title>`);
    if (route.route === 'arc')
      linkLines.push(
        `<path data-role="link-halo" d="${path}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" pointer-events="none"/>`,
      );
    linkLines.push(
      `<path data-role="link-path" d="${path}" fill="none" stroke="#c2410c" stroke-width="1.6"/>`,
      `<polygon data-role="link-arrow" points="${arrow.points.map((p) => `${p.x},${p.y}`).join(' ')}" fill="#c2410c"/>`,
    );
    if (dimension) {
      const { x1, x2, y, delay } = dimension,
        lo = Math.min(x1, x2),
        hi = Math.max(x1, x2),
        tip = Math.min(3, (hi - lo) / 3);
      linkLines.push(
        `<g data-role="delay-dimension" data-delay="${delay}" stroke="#c2410c" stroke-width="0.7" stroke-opacity="0.55" fill="none">`,
        `<path d="M ${x1} ${y - 10} V ${y + 4} M ${x2} ${y - 10} V ${y + 4} M ${lo} ${y} H ${hi}"/>`,
      );
      if (tip)
        linkLines.push(
          `<path d="M ${lo + tip} ${y - 2} L ${lo} ${y} L ${lo + tip} ${y + 2} M ${hi - tip} ${y - 2} L ${hi} ${y} L ${hi - tip} ${y + 2}"/>`,
        );
      linkLines.push('</g>');
    }
    if (label) {
      const anchor =
        route.labelPlacement === 'center' ? 'middle' : route.labelPlacement === 'left' ? 'end' : undefined;
      const labelX = label.x + (anchor === 'middle' ? label.width / 2 : anchor === 'end' ? label.width : 0);
      if (label.lines)
        linkLines.push(
          `<text x="${labelX}" y="${label.y}" data-role="link-label" fill="#c2410c"${anchor ? ` text-anchor="${anchor}"` : ''}>${label.lines.map((line, i) => `<tspan x="${labelX}" y="${label.y + i * 14}">${escape(line)}</tspan>`).join('')}</text>`,
        );
      else
        linkLines.push(
          text(
            label.text,
            labelX,
            label.y,
            `data-role="link-label" fill="#c2410c"${anchor ? ` text-anchor="${anchor}"` : ''}`,
          ),
        );
    }
    linkLines.push('</g>');
  }
  lines.push(...linkLines);
  lines.push('</svg>');
  return lines.join('\n');
}
