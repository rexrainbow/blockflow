import { validateDiagram } from '../blockchart/model.js';
import { layoutWaveform } from '../waveform/layout.js';
import { renderWaveformLayoutSvg } from '../waveform/render.js';
import { fail, parseStory } from './document.js';
import { svgIndex, viewOf, storyProblems, wiresForPort } from './references.js';

/** Select all declared inputs, in declaration order, including unused diagrams. */
export function storyDiagramEntries(story, inputs) {
  return story.diagrams.map(({ id }) => {
    if (!inputs || !Object.hasOwn(inputs, id)) fail('diagrams.' + id, 'missing diagram source.');
    return [id, inputs[id]];
  });
}

// Blockchart renders definition IDs and local fragment references as XML attributes.
// Keep text, endpoint metadata and authored IDs untouched.
function scopeDiagramSvg(svg, i) {
  const prefix = `blockflow-story-diagram-${i}-`;
  return svg.replace(/<[a-zA-Z][^>]*>/g, (tag) =>
    tag.replace(/([\w:-]+)="([^"]*)"/g, (attr, key, value) => {
      if (key === 'id') return `id="${prefix}${value}"`;
      if ((key === 'href' || key === 'xlink:href') && value.startsWith('#'))
        return `${key}="#${prefix}${value.slice(1)}"`;
      if (
        [
          'mask',
          'clip-path',
          'filter',
          'fill',
          'stroke',
          'marker-start',
          'marker-mid',
          'marker-end',
        ].includes(key)
      )
        return `${key}="${value.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}${id})`)}"`;
      return attr;
    }),
  );
}

/** Offline player data: owned Story, pre-rendered chapter waveforms and cursor geometry. */
export function presentationData({ svg, svgs, story }) {
  story = parseStory(story);
  const diagrams =
    story.diagrams &&
    Object.fromEntries(
      storyDiagramEntries(story, svgs).map(([id, source], i) => {
        if (typeof source !== 'string') fail('svgs.' + id, 'expected rendered SVG.');
        const scoped = scopeDiagramSvg(source, i);
        return [id, { svg: scoped, view: viewOf(scoped) }];
      }),
    );
  const indexes = diagrams
    ? { diagrams: Object.fromEntries(Object.entries(diagrams).map(([id, d]) => [id, svgIndex(d.svg)])) }
    : svgIndex(svg);
  const chapters = story.chapters.map((chapter, ci) => {
    const id = chapter.diagram ?? story.diagrams?.[0].id;
    if (id !== undefined && (!diagrams || !Object.hasOwn(diagrams, id)))
      fail(`chapters[${ci}].diagram`, 'unknown diagram ' + id);
    const index = diagrams ? indexes.diagrams[id] : indexes;
    if (diagrams) chapter = { ...chapter, diagram: id, view: diagrams[id].view };
    if (!chapter.waveform) return chapter;
    const options = { idPrefix: `blockflow-story-waveform-${ci}` };
    if (chapter.waveformViewId !== undefined) options.view = chapter.waveformViewId;
    const l = layoutWaveform(chapter.waveform, options);
    return {
      ...chapter,
      waveformView: {
        svg: renderWaveformLayoutSvg(l, options.idPrefix),
        ...(l.panels
          ? {
              viewId: l.viewId,
              panels: l.panels.map(({ layout, ...panel }) => panel),
              linkPanels: l.linkPanels,
              notDrawnLinks: l.notDrawnLinks,
              problems: l.problems,
            }
          : {
              left: l.left,
              pixelsPerTick: l.pixelsPerTick,
              from: l.from,
              to: l.to,
              right: l.right,
              width: l.width,
              height: l.height,
              top: l.top,
              lanesBottom: l.lanesBottom,
              annotationRow: l.annotationRow,
              markerAnnotations: l.markerAnnotations,
              markers: l.markers,
              plotBottom: l.plotBottom,
              lanes: Object.fromEntries(l.lanes.map((lane) => [lane.id, lane.y])),
            }),
        portWires: Object.fromEntries(
          chapter.waveform.signals
            .filter((signal) => signal.port)
            .map((signal) => [signal.id, wiresForPort(index, signal.port)]),
        ),
      },
    };
  });
  const first = diagrams?.[chapters[0]?.diagram ?? story.diagrams?.[0].id];
  return {
    title: story.title,
    svg: first?.svg ?? svg,
    view: first?.view ?? viewOf(svg),
    ...(diagrams ? { diagrams } : {}),
    chapters,
    problems: storyProblems(story, indexes),
  };
}

/** Id of the script element in an exported presentation that holds its editable sources. */
export const SOURCES_ID = 'blockflow-sources';

/**
 * The Block diagram and story an exported presentation was made from. The exporter writes them
 * as JSON in `<script type="application/json" id="blockflow-sources">`, with `<` escaped, so
 * the element ends at the first closing script tag.
 */
export function readPresentationSources(html) {
  html = String(html ?? '');
  const open = new RegExp(`<script\\b[^>]*\\bid="${SOURCES_ID}"[^>]*>`, 'i').exec(String(html ?? ''));
  if (!open)
    fail(
      'presentation',
      'has no editable sources. Only presentations exported by the Story editor can be reopened.',
    );
  const start = open.index + open[0].length;
  const end = html.toLowerCase().indexOf('</script', start);
  let value;
  try {
    value = JSON.parse(html.slice(start, end < 0 ? undefined : end));
  } catch (error) {
    fail('presentation', `sources are not valid JSON (${error.message}).`);
  }
  if (value && Object.hasOwn(value, 'diagrams')) {
    const story = parseStory(value.story);
    if (
      !story.diagrams ||
      Object.hasOwn(value, 'diagram') ||
      !value.diagrams ||
      typeof value.diagrams !== 'object' ||
      Array.isArray(value.diagrams)
    )
      fail('presentation.diagrams', 'expected sources keyed by Story diagram ID.');
    const entries = storyDiagramEntries(story, value.diagrams);
    if (entries.length !== Object.keys(value.diagrams).length)
      fail('presentation.diagrams', 'unexpected diagram ID.');
    for (const [id, diagram] of entries) validateSource(diagram, 'presentation.diagrams.' + id);
    return { diagrams: Object.fromEntries(entries), story };
  }
  validateSource(value?.diagram, 'presentation.diagram');
  const story = parseStory(value.story);
  if (story.diagrams) fail('presentation.diagrams', 'missing multi-diagram sources.');
  return { diagram: value.diagram, story };
}

function validateSource(diagram, path) {
  if (!diagram || typeof diagram !== 'object' || !Array.isArray(diagram.modules))
    fail(path, 'must be a Block diagram.');
  try {
    validateDiagram(diagram);
  } catch (error) {
    fail(path + (error.path ? '.' + error.path : ''), error.message);
  }
}

/** Short fingerprint of a diagram document, saved in a story to notice a different diagram. */
export async function diagramFingerprint(diagram) {
  if (!Array.isArray(diagram?.modules)) {
    const entries = Object.entries(diagram);
    for (const [id, source] of entries) validateSource(source, 'diagrams.' + id);
    return Object.fromEntries(
      await Promise.all(entries.map(async ([id, source]) => [id, await fingerprint(source)])),
    );
  }
  return fingerprint(diagram);
}

async function fingerprint(diagram) {
  const bytes = new TextEncoder().encode(JSON.stringify(diagram));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
