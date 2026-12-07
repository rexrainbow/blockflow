// Presentation story: plain data, no DOM. A story names wires by their endpoints
// ("Module.port -> Module.port", terminals as "@terminal:ID"), never by layout ids, so it
// survives connection reordering. The same endpoint pairs are what the runtime SVG exposes.

import { parseWaveform } from '../waveform/model.js';

export const STORY_FORMAT = 'blockflow-story';
export const STORY_KINDS = ['event', 'level', 'data', 'control'];

export const normalizeRef = (ref) =>
  String(ref)
    .replace(/\s*->\s*/, ' -> ')
    .trim();

export const newStep = (title = 'New step') => ({ title, body: '', hops: [] });
export const newHop = (kind = 'event') => ({ kind, wires: [] });
export const newChapter = (title = 'New chapter') => ({ title, steps: [newStep()] });
export const emptyStory = (title = 'Presentation') => ({
  format: STORY_FORMAT,
  version: 1,
  title,
  chapters: [newChapter('Chapter 1')],
});

export function validateStory(value) {
  parseStory(value);
  return { ok: true };
}

export const fail = (path, message) => {
  throw Object.assign(new Error(`${path}: ${message}`), { path });
};
const text = (value, path, fallback = '') => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') fail(path, 'must be text.');
  return value;
};
const list = (value, path) => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(path, 'must be a list.');
  return value;
};
function diagramId(value, path) {
  if (typeof value !== 'string' || !value.trim()) fail(path, 'expected a nonempty diagram ID.');
  return value;
}

/** Validates a story file (or the earlier prototype format) and returns a clean copy. */
export function parseStory(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('story', 'must be an object.');
  if (value.format !== undefined && value.format !== STORY_FORMAT)
    fail('format', `must be "${STORY_FORMAT}".`);
  if (value.version !== undefined && value.version !== 1) fail('version', 'must be 1.');
  if (!Array.isArray(value.chapters)) fail('chapters', 'must be a list.');
  const story = { format: STORY_FORMAT, version: 1, title: text(value.title, 'title', 'Presentation') };
  if (value.diagrams !== undefined) {
    if (value.diagram !== undefined) fail('diagrams', 'choose either diagram or diagrams.');
    if (!Array.isArray(value.diagrams) || !value.diagrams.length)
      fail('diagrams', 'expected a nonempty list.');
    const ids = new Set();
    story.diagrams = value.diagrams.map((entry, i) => {
      const at = `diagrams[${i}]`;
      const id = diagramId(entry?.id, at + '.id');
      if (ids.has(id)) fail(at + '.id', 'duplicate diagram ID ' + id);
      ids.add(id);
      if (typeof entry.name !== 'string') fail(at + '.name', 'expected text.');
      if (entry.sha256 !== undefined && typeof entry.sha256 !== 'string')
        fail(at + '.sha256', 'expected text.');
      return { id, name: entry.name, ...(entry.sha256 !== undefined ? { sha256: entry.sha256 } : {}) };
    });
  }
  if (value.diagram !== undefined) {
    if (!value.diagram || typeof value.diagram !== 'object' || Array.isArray(value.diagram))
      fail('diagram', 'must be an object.');
    story.diagram = { name: text(value.diagram.name, 'diagram.name') };
    if (value.diagram.sha256 !== undefined)
      story.diagram.sha256 = text(value.diagram.sha256, 'diagram.sha256');
  }
  return {
    ...story,
    chapters: value.chapters.map((ch, ci) => {
      const at = `chapters[${ci}]`;
      if (!ch || typeof ch !== 'object' || Array.isArray(ch)) fail(at, 'must be an object.');
      const chapter = { title: text(ch.title, `${at}.title`), steps: [] };
      if (ch.diagram !== undefined) chapter.diagram = diagramId(ch.diagram, at + '.diagram');
      if (ch.waveformViewId !== undefined) {
        if (typeof ch.waveformViewId !== 'string' || !/^[A-Za-z_][\w.-]*$/.test(ch.waveformViewId))
          fail(at + '.waveformViewId', 'expected a waveform view identifier.');
        chapter.waveformViewId = ch.waveformViewId;
      }
      if (ch.waveform !== undefined) {
        try {
          chapter.waveform = parseWaveform(ch.waveform);
        } catch (error) {
          const path = (error.path ?? '').replace(/^waveform(?:\.|$)/, '');
          fail(`${at}.waveform${path ? '.' + path : ''}`, error.message);
        }
      }
      chapter.steps = list(ch.steps, `${at}.steps`).map((s, si) => parseStep(s, `${at}.steps[${si}]`));
      return chapter;
    }),
  };
}

function parseStep(s, at) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) fail(at, 'must be an object.');
  const step = { title: text(s.title, `${at}.title`), body: text(s.body, `${at}.body`) };
  if (s.scope) step.scope = true;
  if (s.camera === 'all') step.camera = 'all';
  else if (s.camera !== undefined && s.camera !== 'step') fail(`${at}.camera`, 'must be "all" or "step".');
  step.hops = list(s.hops, `${at}.hops`).map((hop, hi) => {
    const hp = `${at}.hops[${hi}]`;
    if (!hop || typeof hop !== 'object' || Array.isArray(hop)) fail(hp, 'must be an object.');
    const kind = hop?.kind ?? 'event';
    if (!STORY_KINDS.includes(kind)) fail(`${hp}.kind`, `must be one of ${STORY_KINDS.join(', ')}.`);
    const out = {
      kind,
      wires: list(hop.wires, `${hp}.wires`).map((w, wi) => normalizeRef(text(w, `${hp}.wires[${wi}]`))),
    };
    if (hop.badge) out.badge = text(hop.badge, `${hp}.badge`);
    return out;
  });
  const notes = list(s.notes, `${at}.notes`).map((n, ni) => ({
    module: text(n?.module, `${at}.notes[${ni}].module`),
    text: text(n?.text, `${at}.notes[${ni}].text`),
  }));
  if (notes.length) step.notes = notes;
  if (s.waveform !== undefined) {
    const w = s.waveform,
      wp = `${at}.waveform`;
    if (!w || typeof w !== 'object' || Array.isArray(w)) fail(wp, 'must be an object.');
    step.waveform = {};
    if (w.windowId !== undefined) {
      if (typeof w.windowId !== 'string' || !/^[A-Za-z_][\w.-]*$/.test(w.windowId))
        fail(wp + '.windowId', 'expected a waveform window identifier.');
      step.waveform.windowId = w.windowId;
    }
    for (const k of ['from', 'to']) {
      if (w[k] !== undefined) {
        if (!Number.isSafeInteger(w[k])) fail(`${wp}.${k}`, 'must be a safe integer tick.');
        step.waveform[k] = w[k];
      }
    }
    for (const k of ['signals', 'links', 'markers']) {
      if (w[k] !== undefined)
        step.waveform[k] = list(w[k], `${wp}.${k}`).map((ref, i) => {
          const value = text(ref, `${wp}.${k}[${i}]`);
          return k === 'links' ? normalizeRef(value) : value;
        });
    }
  }
  return step;
}

/** A chapter timing strip: { period, bits: [0|1], rows: [{ name, perBit } | { name, tick, showBit }] }. */
export function parseWave(w, at = 'wave') {
  if (!w || typeof w !== 'object' || Array.isArray(w)) fail(at, 'must be an object.');
  if (!(Number(w.period) > 0) || !Number.isFinite(Number(w.period)))
    fail(`${at}.period`, 'must be a positive finite number.');
  const bits = list(w.bits, `${at}.bits`);
  if (!bits.length) fail(`${at}.bits`, 'needs at least one bit.');
  bits.forEach((bit, i) => {
    if (bit !== 0 && bit !== 1) fail(`${at}.bits[${i}]`, 'must be 0 or 1.');
  });
  const rows = list(w.rows, `${at}.rows`).map((r, ri) => {
    if (!r || typeof text(r.name, `${at}.rows[${ri}].name`) !== 'string' || !r.name)
      fail(`${at}.rows[${ri}].name`, 'is required.');
    if (r.tick === undefined && (typeof r.perBit !== 'object' || !r.perBit))
      fail(`${at}.rows[${ri}]`, 'needs perBit or tick.');
    if (r.tick !== undefined && !Number.isFinite(r.tick)) fail(`${at}.rows[${ri}].tick`, 'must be finite.');
    if (r.showBit !== undefined && typeof r.showBit !== 'boolean')
      fail(`${at}.rows[${ri}].showBit`, 'must be a boolean.');
    if (r.perBit !== undefined) {
      if (!r.perBit || typeof r.perBit !== 'object' || Array.isArray(r.perBit))
        fail(`${at}.rows[${ri}].perBit`, 'must be an object.');
      for (const [bit, ranges] of Object.entries(r.perBit)) {
        const path = `${at}.rows[${ri}].perBit.${bit}`;
        if (!Array.isArray(ranges)) fail(path, 'must be a list of intervals.');
        ranges.forEach((range, i) => {
          if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite))
            fail(`${path}[${i}]`, 'must be a pair of finite numbers.');
        });
      }
    }
    return structuredClone(r);
  });
  return { ...structuredClone(w), period: Number(w.period), bits: structuredClone(bits), rows };
}

/** Flat step list in presentation order. */
export const flatSteps = (story) =>
  story.chapters.flatMap((chapter, ci) => chapter.steps.map((step, si) => ({ ci, si, step })));

/** True when the value is a story file rather than a diagram. */
export const isStoryFile = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (value.format === STORY_FORMAT || (Array.isArray(value.chapters) && !Array.isArray(value.modules)));
