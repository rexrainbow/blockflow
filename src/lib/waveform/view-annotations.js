import { textSize } from '../shared/text.js';

const LABEL_GAP = 10;
const niceStep = (minimum) => {
  const base = 10 ** Math.floor(Math.log10(Math.max(1, minimum)));
  return Math.min(Number.MAX_SAFE_INTEGER, [1, 2, 5, 10].find((n) => n * base >= minimum) * base);
};

/** Actual tick x and bounded text x are distinct; neither changes the time scale. */
export function viewTickLabels({
  from,
  to,
  left,
  pixelsPerTick,
  tickStep,
  width,
  top = 64,
  suppressOverlaps = false,
}) {
  const result = [];
  for (let t = Math.ceil(from / tickStep) * tickStep; t <= to; t += tickStep) {
    if (result.length >= 10000) break;
    result.push({ t, x: left + (t - from) * pixelsPerTick });
  }
  if (!result.length) result.push({ t: from, x: left });
  const labels = result.map((tick) => {
    const size = textSize(String(tick.t));
    const labelX = Math.max(8 + size.width / 2, Math.min(width - 8 - size.width / 2, tick.x));
    return {
      ...tick,
      labelX,
      labelY: top - 14,
      labelBox: { x: labelX - size.width / 2, y: top - 26, width: size.width, height: 14 },
    };
  });
  if (!suppressOverlaps) return labels;
  // At MAX_SAFE_INTEGER there may be no larger legal tick step. Keep a
  // readable subset rather than draw two colliding boundary labels.
  const visible = [];
  for (const label of labels) {
    const previous = visible.at(-1);
    label.labelVisible =
      !previous || previous.labelBox.x + previous.labelBox.width + LABEL_GAP <= label.labelBox.x + 1e-6;
    if (label.labelVisible) visible.push(label);
  }
  return labels;
}

/** Nice absolute steps must also fit endpoint labels after edge clamping. */
export function readableViewTickStep(from, to, pixelsPerTick, left, width) {
  const gap = Math.max(18, textSize(String(from)).width + LABEL_GAP, textSize(String(to)).width + LABEL_GAP);
  let step = niceStep(gap / pixelsPerTick);
  for (let pass = 0; pass < 20; pass++) {
    const labels = viewTickLabels({ from, to, left, pixelsPerTick, tickStep: step, width });
    if (
      labels.every(
        (label, i) =>
          !i ||
          labels[i - 1].labelBox.x + labels[i - 1].labelBox.width + LABEL_GAP <= label.labelBox.x + 1e-6,
      )
    )
      return step;
    const next = niceStep(step * 1.01);
    if (next === step) return step;
    step = next;
  }
  return step;
}
