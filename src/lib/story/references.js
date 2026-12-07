import { parseWaveform } from '../waveform/model.js';

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (v) =>
  v.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-f]+|#\d+);/gi, (m, e) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : XML_ENTITIES[e.toLowerCase()],
  );
const attrsOf = (tag) =>
  Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unescapeXml(v)]));

/** Endpoint pairs a rendered path or arrow belongs to (rendered SVG identity contract). */
export function ownersOf(attrs) {
  if (attrs['data-endpoints']) {
    try {
      const list = JSON.parse(attrs['data-endpoints']);
      if (Array.isArray(list)) return list.filter((e) => e?.from && e?.to);
    } catch {
      /* fall through to the singular attributes */
    }
  }
  return attrs['data-from'] && attrs['data-to'] ? [{ from: attrs['data-from'], to: attrs['data-to'] }] : [];
}
export const endpointRef = ({ from, to }) => `${from} -> ${to}`;

/**
 * Wires and blocks the runtime SVG identifies, read from its data-* metadata without a DOM:
 * { wires: { "A.out -> B.in": { from, to } }, modules: { id: { label } } }.
 */
export function svgIndex(svg) {
  const wires = Object.create(null),
    modules = Object.create(null);
  for (const [tag] of String(svg ?? '').matchAll(
    /<(?:path|polygon)\b[^>]*\bdata-role="connection-path"[^>]*>/g,
  ))
    for (const owner of ownersOf(attrsOf(tag)))
      wires[endpointRef(owner)] ??= { from: owner.from, to: owner.to };
  for (const [tag] of String(svg ?? '').matchAll(
    /<(?:rect|g)\b[^>]*\bdata-role="(?:block|block-body)"[^>]*>/g,
  )) {
    const id = attrsOf(tag)['data-module'];
    if (id) modules[id] ??= { label: id };
  }
  for (const [, tag, body] of String(svg ?? '').matchAll(
    /(<text\b[^>]*\bdata-role="block-label"[^>]*>)([\s\S]*?)<\/text>/g,
  )) {
    const id = attrsOf(tag)['data-module'];
    const lines = [...body.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/g)].map(([, t]) => t);
    const label = unescapeXml((lines.length ? lines.join('\n') : body).replace(/<[^>]*>/g, ''));
    if (modules[id] && label) modules[id].label = label;
  }
  for (const [tag] of String(svg ?? '').matchAll(/<g\b[^>]*\bdata-role="terminal"[^>]*>/g)) {
    const id = attrsOf(tag)['data-terminal'];
    if (id) modules[`@terminal:${id}`] ??= { label: id };
  }
  return { wires, modules };
}

export function viewOf(svg) {
  const m = /viewBox="([-\d.e]+)[ ,]+([-\d.e]+)[ ,]+([-\d.e]+)[ ,]+([-\d.e]+)"/.exec(svg ?? '');
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
}

/** References in the story that the rendered diagram does not identify (index from svgIndex). */
export function storyProblems(story, index) {
  const problems = [];
  const declared = new Set(story.diagrams?.map((d) => d.id));
  const used = new Set();
  story.chapters.forEach((chapter, ci) => {
    const id = chapter.diagram ?? story.diagrams?.[0].id;
    const geo =
      id === undefined
        ? index
        : declared.has(id) && index.diagrams && Object.hasOwn(index.diagrams, id) && index.diagrams[id];
    const scoped = id === undefined ? {} : { diagram: id };
    used.add(id);
    if (!geo || !geo.wires || !geo.modules) {
      problems.push({ ci, ...scoped, type: 'diagram', ref: id ?? 'diagram' });
    }
    const waveform = chapter.waveform;
    const selectedView = waveform?.views?.find((v) => v.id === chapter.waveformViewId);
    if (chapter.waveformViewId !== undefined && !selectedView)
      problems.push({ ci, ...scoped, type: 'waveformView', ref: chapter.waveformViewId });
    const signals = new Set(waveform?.signals.map((s) => s.id));
    const links = new Set(waveform?.links?.map(endpointRef));
    const markers = new Set(waveform?.markers?.map((m) => m.id));
    chapter.steps.forEach((step, si) => {
      for (const hop of step.hops ?? [])
        for (const ref of hop.wires)
          if (geo?.wires && !Object.hasOwn(geo.wires, ref))
            problems.push({ ci, si, ...scoped, type: 'wire', ref });
      for (const n of step.notes ?? [])
        if (geo?.modules && !Object.hasOwn(geo.modules, n.module))
          problems.push({ ci, si, ...scoped, type: 'module', ref: n.module });
      const focus = step.waveform;
      if (!focus) return;
      if (!waveform) {
        problems.push({ ci, si, ...scoped, type: 'waveform', ref: 'waveform' });
        return;
      }
      const window = selectedView?.windows.find((w) => w.id === focus.windowId);
      if (focus.windowId !== undefined && !window)
        problems.push({ ci, si, ...scoped, type: 'waveformWindow', ref: focus.windowId });
      const from = focus.from ?? window?.from ?? 0,
        to = focus.to ?? window?.to ?? waveform.length;
      if (
        from < 0 ||
        from >= to ||
        to > waveform.length ||
        (window && (from < window.from || to > window.to))
      )
        problems.push({ ci, si, ...scoped, type: 'window', ref: `${from} -> ${to}` });
      for (const [key, type, ids] of [
        ['signals', 'signal', signals],
        ['links', 'link', links],
        ['markers', 'marker', markers],
      ])
        for (const ref of focus[key] ?? [])
          if (!ids.has(ref)) problems.push({ ci, si, ...scoped, type, ref });
    });
  });
  for (const id of declared) {
    if (!used.has(id) && (!index.diagrams || !Object.hasOwn(index.diagrams, id)))
      problems.push({ diagram: id, type: 'diagram', ref: id });
  }
  return problems;
}

/** All rendered branches touching an exact port, including every fan-out destination.
 * An absent or unconnected port yields an empty list, without a missing-port problem. */
export function wiresForPort(index, port) {
  return Object.values(index.wires)
    .filter((wire) => wire.from === port || wire.to === port)
    .map(({ from, to }) => ({ from, to }));
}

/** Stable authoring identities available to step focus and CLI inspection. */
export function waveformIndex(value) {
  const waveform = parseWaveform(value);
  return {
    signals: waveform.signals.map(({ id, label, description, port }) => ({
      id,
      label,
      ...(description !== undefined ? { description } : {}),
      ...(port ? { port } : {}),
    })),
    edges: waveform.signals.flatMap((signal) =>
      signal.changes.flatMap(([t, , id], i) => (id && i > 0 ? [{ id, signal: signal.id, t }] : [])),
    ),
    links: (waveform.links ?? []).map((link) => ({ ref: endpointRef(link), ...link })),
    markers: structuredClone(waveform.markers ?? []),
    ...(waveform.views !== undefined ? { views: structuredClone(waveform.views) } : {}),
  };
}
