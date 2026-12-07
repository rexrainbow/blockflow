import { textSize, textBounds } from '../shared/text.js';

export const vectors = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};
export const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
export function measureNode(node) {
  const size = textSize(node.label, node.style),
    pad = node.style.padding + node.style.borderWidth;
  const diamond = node.type === 'decision';
  return {
    width: Math.max(
      diamond ? 140 : 120,
      (size.width + 2 * pad) * (diamond ? 2 : 1) + (node.type === 'note' ? 14 : 0),
      node.width ?? 0,
    ),
    height: Math.max(diamond ? 80 : 50, (size.height + 2 * pad) * (diamond ? 2 : 1), node.height ?? 0),
  };
}
export function sidePoint(node, side) {
  return {
    x: side === 'left' ? node.x : side === 'right' ? node.x + node.width : node.x + node.width / 2,
    y: side === 'top' ? node.y : side === 'bottom' ? node.y + node.height : node.y + node.height / 2,
  };
}
export function nodeText(node) {
  const position = {
    x: node.x + node.width / 2 - (node.type === 'note' ? 7 : 0),
    y: node.y + node.height / 2,
    anchor: 'middle',
  };
  return { position, bounds: textBounds(node.label, position, { ...node.style, padding: 0 }) };
}

/** Drop duplicate and collinear forward points while retaining reversals. */
export const simplifyOrthogonalPoints = (points) => {
  const out = [];
  for (const p of points) {
    if (out.length && Math.hypot(p.x - out.at(-1).x, p.y - out.at(-1).y) < 1e-6) continue;
    out.push({ ...p });
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      if (
        ((Math.abs(a.x - b.x) < 1e-6 && Math.abs(b.x - c.x) < 1e-6) ||
          (Math.abs(a.y - b.y) < 1e-6 && Math.abs(b.y - c.y) < 1e-6)) &&
        (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) >= 0
      )
        out.splice(-2, 1);
      else break;
    }
  }
  return out;
};
