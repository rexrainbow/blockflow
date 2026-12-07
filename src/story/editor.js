import './player.css';
import './story.css';
import { h, fill, replaceKeepingFocus, storage, store as save, singleLine, modKey } from '../studio/ui/dom.js';
import { iconButton, button, field, textInput, select, segmented, checkbox, showMenu, closeMenu, modal } from '../studio/ui/controls.js';
import { icon } from '../studio/ui/icons.js';
import { PREFS_KEY } from '../studio/core/store.js';
import { downloadBlob } from '../lib/shared/export/browser.js';
import { LayoutService } from '../editor/blockchart/services/layout.js';
import { validateDocument } from '../editor/blockchart/commands.js';
import { createPlayer } from './player.js';
import {
  presentationData,
  svgIndex,
  storyProblems,
  parseStory,
  waveformIndex,
  emptyStory,
  newStep,
  newHop,
  newChapter,
  flatSteps,
  isStoryFile,
  readPresentationSources,
  diagramFingerprint,
  STORY_KINDS,
} from './model.js';
import { presentationHtml } from './export.js';
import { receiveHandoff, pageUrl, STUDIO_PAGE, openInWaveEditor } from './handoff.js';
import { parseWaveform } from '../lib/waveform/index.js';

/** Browser copies of stories, one per diagram name. */
export const STORIES_KEY = 'blockflow.story.stories';
/** Stories written by the former Story mode of the Studio; read when no newer copy exists. */
const LEGACY_STORIES_KEY = 'blockflow.studio.stories';
/** The diagram this page last showed, so a reload continues where it was. */
export const SESSION_KEY = 'blockflow.story.session';
const PANES_KEY = 'blockflow.story.panes';
const THEMES = ['system', 'light', 'dark'];
const KIND_LABEL = { event: 'Trigger', level: 'Waveform', data: 'Data', control: 'Stop' };
const KIND_COLOR = { event: '#2563eb', level: '#059669', data: '#7c3aed', control: '#dc2626' }; // as player.css
const safeName = (name) => (name || 'diagram').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'diagram';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const escapeXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A sheet with a message, shown in the player where a chapter's drawing is not available. */
const placeholderSvg = (message) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400"><rect width="640" height="400" fill="#f8fafc" stroke="#cbd5e1" stroke-dasharray="6 4"/><text x="320" y="200" text-anchor="middle" font-family="system-ui, sans-serif" font-size="14" fill="#64748b">${escapeXml(message.length > 90 ? message.slice(0, 89) + '…' : message)}</text></svg>`;

/**
 * The Story editor (story.html): authors a stepped presentation of signal flow over a Block
 * diagram. The diagram is input only; it is laid out and drawn by the Block diagram runtime
 * (the same SVG the Studio exports) and never edited here. The story refers to wires by their
 * endpoints and to blocks by id. The left pane lists chapters and steps, the centre is the
 * presentation player in edit mode and the right pane edits the selected step or chapter.
 * Export writes one offline HTML page with the same player, the SVG and both sources.
 */
export class StoryEditor {
  constructor(root) {
    this.root = root;
    this.cleanups = [];
    /** Open Block diagrams by id: { id, doc, file, service, svg, error, pending }, in open order. */
    this.drawings = new Map();
    this.story = emptyStory();
    this.sel = { ci: 0, si: 0 };
    this.hop = 0;
    this.past = [];
    this.future = [];
    this.problems = [];
    this.build();
    this.applyTheme();
    this.bindKeys();
    this.bindDrop();
    /** Settles once a hand-off or the restored session (if any) has been opened. */
    this.started = this.start();
  }

  dispose() {
    this.stopWave?.();
    for (const d of this.drawings.values()) d.service.dispose();
    this.player?.destroy();
    closeMenu();
    for (const undo of this.cleanups.splice(0)) undo();
  }

  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  /* ---------------- page ---------------- */
  build() {
    this.undoBtn = iconButton('undo', 'Undo', () => this.undo(), { shortcut: modKey + '+Z' });
    this.redoBtn = iconButton('redo', 'Redo', () => this.redo(), { shortcut: modKey + '+Shift+Z' });
    this.themeBtn = iconButton('system', 'Theme', () => this.cycleTheme());
    this.themeBtn.classList.add('theme-btn');
    this.sourceEl = h('span', { class: 'story-source' });
    const topbar = h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand', title: 'blockflow Story editor' }, h('span', { class: 'logo' }, icon('logo')), h('span', { class: 'brand-name' }, 'blockflow')),
      iconButton('panelLeft', 'Toggle story list', () => this.togglePane('outline'), { class: 'pane-toggle' }),
      h('span', { class: 'kind-chip', 'data-kind': 'story', title: 'Story editor: presentations of Block diagrams' }, icon('nextStep', 14), h('span', { class: 'kind-chip-text' }, 'Story editor')),
      this.sourceEl,
      h('div', { class: 'spacer' }),
      this.undoBtn,
      this.redoBtn,
      h('span', { class: 'bar-sep' }),
      this.themeBtn,
      button('File', (e) => this.fileMenu(e.currentTarget), { variant: 'ghost', class: 'menu-btn', attrs: { 'aria-haspopup': 'menu' } }),
      button('Export', (e) => this.exportMenu(e.currentTarget), { variant: 'primary', icon: 'download', class: 'export-btn', attrs: { 'aria-haspopup': 'menu', 'aria-label': 'Export' } }),
      iconButton('panelRight', 'Toggle step editor', () => this.togglePane('inspector'), { class: 'pane-toggle' }),
    );
    this.crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Presentation' });
    this.tools = h('div', { class: 'canvas-tools' });
    this.startEl = h('div', { class: 'story-start' });
    this.host = h('div', { class: 'story-stage', 'aria-label': 'Presentation preview' });
    this.status = h('footer', { class: 'statusbar', role: 'status', 'aria-live': 'polite' });
    this.toasts = h('div', { class: 'toasts', 'aria-live': 'polite' });
    const center = h('main', { class: 'center', 'aria-label': 'Presentation' }, h('div', { class: 'canvas-head' }, this.crumbs, h('div', { class: 'spacer' }), this.tools), this.startEl, this.host, this.status, this.toasts);
    this.listHead = h('div', { class: 'pane-head' });
    this.listBody = h('div', { class: 'story-list' });
    this.listEl = h('aside', { class: 'pane outline', 'aria-label': 'Story steps' }, this.listHead, this.listBody);
    this.editHead = h('div', { class: 'insp-head' });
    this.editBody = h('div', { class: 'insp-body' });
    this.editEl = h('aside', { class: 'pane inspector', 'aria-label': 'Step editor' }, this.editHead, this.editBody);
    this.scrim = h('div', { class: 'scrim', onclick: () => (this.el.dataset.drawer = '') });
    this.fileInput = h('input', {
      type: 'file',
      accept: '.json,application/json,.html,.htm,text/html',
      multiple: true,
      hidden: true,
      onchange: (e) => {
        this.openFiles([...e.target.files]);
        e.target.value = '';
      },
    });
    // Block diagram JSONs added as drawings (or opened for one drawing, this.drawingTarget).
    this.drawingInput = h('input', {
      type: 'file',
      accept: '.json,application/json',
      multiple: true,
      hidden: true,
      onchange: (e) => {
        this.openDrawingFiles([...e.target.files], this.drawingTarget);
        e.target.value = '';
      },
    });
    // A chapter's waveform file (Open waveform JSON… in the chapter pane).
    this.waveInput = h('input', {
      type: 'file',
      accept: '.json,application/json',
      hidden: true,
      onchange: (e) => {
        this.openWaveformFile(e.target.files[0], this.waveTarget);
        e.target.value = '';
      },
    });
    this.el = h('div', { class: 'studio story-app', 'data-kind': 'story' }, topbar, h('div', { class: 'workspace' }, this.listEl, center, this.editEl, this.scrim), this.fileInput, this.waveInput, this.drawingInput);
    this.root.replaceChildren(this.el);
    const narrow = matchMedia('(max-width: 1000px)');
    const sync = () => this.el.classList.toggle('narrow', narrow.matches);
    this.listen(narrow, 'change', sync);
    sync();
    this.player = createPlayer(this.host, { edit: true, onStep: (i) => this.onPlayerStep(i), onPick: (pick) => this.pick(pick) });
  }

  togglePane(which) {
    if (this.el.classList.contains('narrow')) {
      this.el.dataset.drawer = this.el.dataset.drawer === which ? '' : which;
      return;
    }
    const panes = storage(PANES_KEY, {});
    panes[which] = !panes[which];
    save(PANES_KEY, panes);
    this.el.classList.toggle(`${which}-hidden`, panes[which]);
  }

  /** The Studio's theme preference, so both pages look the same. */
  applyTheme() {
    const theme = storage(PREFS_KEY, {}).theme ?? 'system';
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.dataset.theme = theme;
    this.themeBtn.replaceChildren(icon(theme === 'system' ? 'system' : theme === 'dark' ? 'moon' : 'sun'));
    const label = `Theme: ${theme[0].toUpperCase() + theme.slice(1)} (click to change)`;
    this.themeBtn.title = label;
    this.themeBtn.setAttribute('aria-label', label);
  }

  cycleTheme() {
    const prefs = storage(PREFS_KEY, {});
    const next = THEMES[(THEMES.indexOf(prefs.theme ?? 'system') + 1) % THEMES.length];
    save(PREFS_KEY, { ...prefs, theme: next });
    this.applyTheme();
    this.notify(`Theme: ${next}. The diagram itself always shows on white.`);
  }

  notify(message, kind = 'info', action) {
    if (!message) return;
    const toast = h(
      'div',
      { class: ['toast', kind], role: kind === 'error' ? 'alert' : 'status' },
      icon(kind === 'error' ? 'error' : 'check', 14),
      h('span', { class: 'toast-text' }, message),
      action ? h('button', { type: 'button', class: 'link-btn', onclick: () => (action.run(), toast.remove()) }, action.label) : null,
      h('button', { type: 'button', class: 'icon-btn small', 'aria-label': 'Dismiss', onclick: () => toast.remove() }, icon('close', 12)),
    );
    this.toasts.prepend(toast);
    while (this.toasts.children.length > 3) this.toasts.lastChild.remove();
    if (kind !== 'error') setTimeout(() => toast.remove(), action ? 6000 : 3200);
  }

  fileMenu(anchor) {
    showMenu(
      anchor,
      [
        { label: 'Open…', icon: 'file', shortcut: modKey + '+O', action: () => this.fileInput.click() },
        { label: 'Save story JSON', icon: 'download', shortcut: modKey + '+S', disabled: !this.isOpen, action: () => this.saveStory() },
        { label: 'New story', icon: 'file', disabled: !this.isOpen, action: () => this.newStory() },
        { label: 'Add a drawing for chapters…', icon: 'plus', disabled: !this.isOpen, action: () => this.pickDrawing(null) },
        '-',
        { label: 'Open the Studio', icon: 'enter', action: () => window.open(pageUrl(STUDIO_PAGE), '_blank') },
      ],
      { label: 'File' },
    );
  }

  exportMenu(anchor) {
    showMenu(
      anchor,
      [
        { heading: this.multi ? 'Presentation of every drawing' : 'Presentation of the whole diagram' },
        { label: 'Presentation HTML', icon: 'download', action: () => this.exportHtml() },
        { label: 'Preview in a new tab', icon: 'enter', action: () => this.preview() },
        '-',
        { heading: 'Story source' },
        { label: 'Save story JSON', icon: 'download', action: () => this.saveStory() },
      ],
      { label: 'Export', align: 'right' },
    );
  }

  bindKeys() {
    this.listen(document, 'keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'o') return e.preventDefault(), this.fileInput.click();
      if (mod && key === 's') return e.preventDefault(), this.saveStory();
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.modal-backdrop, .menu')) return;
      if (mod && key === 'z') return e.preventDefault(), e.shiftKey ? this.redo() : this.undo();
      if (mod && key === 'y') return e.preventDefault(), this.redo();
      if (this.isOpen && this.player.key(e)) e.preventDefault();
    });
  }

  bindDrop() {
    this.listen(this.el, 'dragover', (e) => {
      e.preventDefault();
      this.el.classList.add('file-over');
    });
    this.listen(this.el, 'dragleave', () => this.el.classList.remove('file-over'));
    this.listen(this.el, 'drop', (e) => {
      e.preventDefault();
      this.el.classList.remove('file-over');
      this.openFiles([...e.dataTransfer.files]);
    });
  }

  /* ---------------- diagrams ---------------- */
  // A story shows one Block diagram, or declares several drawings (story.diagrams) and each
  // chapter selects one (chapter.diagram; omitted = the first). The editor keeps every open
  // diagram in this.drawings, laid out by its own LayoutService. Without story.diagrams the
  // first drawing is the story's diagram.
  get multi() {
    return Boolean(this.story.diagrams);
  }
  get isOpen() {
    return this.drawings.size > 0 || this.multi;
  }
  /** The drawing ids the story uses: its declared list, or the one open diagram. */
  drawingIds() {
    if (this.multi) return this.story.diagrams.map((d) => d.id);
    const first = this.drawings.keys().next();
    return first.done ? [] : [first.value];
  }
  /** The drawing id a chapter shows (it may name a drawing the story does not declare). */
  drawingOf(ci = this.sel.ci) {
    if (!this.multi) return this.drawingIds()[0];
    return this.story.chapters[ci]?.diagram ?? this.story.diagrams[0].id;
  }
  /** The selected chapter's open drawing, if any. */
  current() {
    return this.drawings.get(this.drawingOf()) ?? null;
  }
  get diagram() {
    return this.current()?.doc ?? null;
  }
  get diagramName() {
    return this.multi ? this.story.title : this.diagram?.diagram?.name || 'diagram';
  }
  get layout() {
    const d = this.current();
    return d?.svg ? { svg: d.svg } : null;
  }
  get layoutError() {
    const d = this.current();
    return d?.error ? { message: d.error } : null;
  }
  get layoutPending() {
    return this.drawingIds().some((id) => this.drawings.get(id)?.pending);
  }
  /** A drawing's name for lists: its id, then the diagram's own name. */
  drawingLabel(id) {
    const name = this.story.diagrams?.find((d) => d.id === id)?.name ?? this.drawings.get(id)?.doc.diagram?.name;
    return name ? `${id} · ${name}` : id;
  }

  /** A new id from the file name (else the diagram's name), unique in the editor and story. */
  newDrawingId(doc, file) {
    const base =
      (file ?? '')
        .replace(/\.[^.]*$/, '')
        .replace(/[^\w-]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
      safeName(doc.diagram?.name).toLowerCase() ||
      'diagram';
    const taken = new Set([...this.drawings.keys(), ...(this.story.diagrams ?? []).map((d) => d.id)]);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    return id;
  }
  /** Checks a Block diagram; throws with the reason the Story editor cannot present it. */
  checkDiagram(doc) {
    validateDocument(doc);
    if (!doc.modules.length) throw new Error('the diagram has no blocks to present.');
  }
  /** Opens (or replaces) one drawing and starts its layout. */
  setDrawing(id, doc, file) {
    this.drawings.get(id)?.service.dispose();
    const d = { id, doc: structuredClone(doc), file, svg: null, error: null, pending: true };
    d.service = new LayoutService((result) => this.onLayout(d, result));
    this.drawings.set(id, d);
    d.service.request(d.doc, { rootGroupId: null });
    return d;
  }
  clearDrawings() {
    for (const d of this.drawings.values()) d.service.dispose();
    this.drawings.clear();
  }

  /** A hand-off from the Studio wins; otherwise the last diagram(s) of this page; otherwise the start screen. */
  async start() {
    this.waiting = Boolean(window.opener);
    this.render();
    const incoming = await receiveHandoff();
    this.waiting = false;
    if (incoming?.html) return this.tryOpen(() => this.openSources(readPresentationSources(incoming.html), incoming.name));
    if (incoming?.diagram) {
      this.tryOpen(() => this.openDiagram(incoming.diagram, { name: incoming.diagram.diagram?.name, message: 'Opened the diagram from the Studio.' }));
      if (incoming.story) this.tryOpen(() => this.openStory(incoming.story, incoming.name ?? 'the story'));
      return;
    }
    const session = storage(SESSION_KEY, null);
    if (session?.drawings && session.story)
      this.tryOpen(() => this.openDrawings(session.drawings, parseStory(session.story), { message: null }));
    else if (session?.diagram) this.tryOpen(() => this.openDiagram(session.diagram, { message: null }));
    this.render();
  }

  tryOpen(run, name) {
    const fail = (error) => {
      this.notify(`${name ? `Could not open ${name}: ` : ''}${error.message}`, 'error');
      this.render();
    };
    try {
      const result = run();
      return result instanceof Promise ? result.catch(fail) : result;
    } catch (error) {
      fail(error);
    }
  }

  /**
   * Opened or dropped files: Block diagrams, a story JSON or an exported presentation HTML.
   * Several Block diagrams become drawings of one story; with a story among them, they are its
   * drawings.
   */
  async openFiles(files) {
    files = files.filter(Boolean);
    if (!files.length) return;
    const read = [];
    for (const file of files) {
      const text = await file.text();
      const kind = this.tryOpen(() => this.fileKind(file.name, text), file.name);
      if (kind) read.push({ ...kind, file: file.name });
    }
    const html = read.find((r) => r.html);
    if (html) return this.tryOpen(() => this.openSources(readPresentationSources(html.html), html.file), html.file);
    const stories = read.filter((r) => r.story);
    const diagrams = read.filter((r) => r.doc);
    if (stories.length > 1) this.notify(`Opened ${stories[0].file} only: open one story at a time.`, 'error');
    const story = stories[0];
    if (story) {
      const parsed = this.tryOpen(() => parseStory(story.story), story.file);
      if (!parsed) return;
      if (parsed.diagrams) return this.tryOpen(() => this.openMultiStory(parsed, story.file, diagrams), story.file);
      if (diagrams[0]) this.tryOpen(() => this.openDiagram(diagrams[0].doc, { message: null }), diagrams[0].file);
      return this.tryOpen(() => this.openStory(parsed, story.file), story.file);
    }
    if (!diagrams.length) return;
    if (!this.isOpen && diagrams.length === 1)
      return this.tryOpen(() => this.openDiagram(diagrams[0].doc, { file: diagrams[0].file, message: `Opened ${diagrams[0].file}.` }), diagrams[0].file);
    if (!this.isOpen) {
      const [first, ...rest] = diagrams;
      this.tryOpen(() => this.openDiagram(first.doc, { file: first.file, message: null }), first.file);
      return this.tryOpen(() => this.addDrawings(rest), 'the diagrams');
    }
    this.askAddOrReplace(diagrams);
  }

  /** What a file is: { doc } for a Block diagram, { story } or { html }; throws otherwise. */
  fileKind(name, text) {
    if (/\.html?$/i.test(name) || /^\s*<(!doctype|html)/i.test(text)) return { html: text };
    let value;
    try {
      value = JSON.parse(text.replace(/^﻿/, ''));
    } catch (error) {
      throw new Error(`not valid JSON (${error.message}).`);
    }
    if (isStoryFile(value)) return { story: value };
    if (value && typeof value === 'object' && Array.isArray(value.modules)) return { doc: value };
    if (value && typeof value === 'object' && (Array.isArray(value.nodes) || Array.isArray(value.states)))
      throw new Error('the Story editor presents Block diagrams. Flowcharts and statecharts open in the Studio.');
    throw new Error('expected a Block diagram, a story JSON or an exported presentation HTML.');
  }

  /** A Block diagram opened while a story is open: another drawing for chapters, or a fresh start. */
  askAddOrReplace(diagrams) {
    const names = diagrams.map((d) => d.file).join(', ');
    modal({
      title: diagrams.length > 1 ? 'Add these diagrams to the story?' : 'Add this diagram to the story?',
      body: h(
        'div',
        h('p', `${names}: add ${diagrams.length > 1 ? 'them as drawings' : 'it as a drawing'} that chapters can show, for example one chapter per architecture. The story and its chapters stay.`),
        h('p', 'Or start over with only this diagram and the story kept in this browser for its name.'),
      ),
      actions: [
        { label: 'Cancel' },
        { label: 'Start over', run: () => (this.tryOpen(() => this.openDiagram(diagrams[0].doc, { file: diagrams[0].file, message: `Opened ${diagrams[0].file}.` }), diagrams[0].file), true) },
        { label: diagrams.length > 1 ? 'Add drawings' : 'Add drawing', variant: 'primary', run: () => (this.tryOpen(() => this.addDrawings(diagrams), names), true) },
      ],
    });
  }

  /** Opens the file picker for drawings: to add (id null) or to open the JSON of drawing `id`. */
  pickDrawing(id) {
    this.drawingTarget = id;
    this.drawingInput.multiple = id == null;
    this.drawingInput.click();
  }

  async openDrawingFiles(files, id) {
    const diagrams = [];
    for (const file of files.filter(Boolean)) {
      const text = await file.text();
      const read = this.tryOpen(() => {
        const k = this.fileKind(file.name, text);
        if (!k.doc) throw new Error('expected a Block diagram JSON.');
        this.checkDiagram(k.doc);
        return k;
      }, file.name);
      if (read) diagrams.push({ doc: read.doc, file: file.name });
    }
    if (!diagrams.length) return;
    if (id == null) return this.tryOpen(() => this.addDrawings(diagrams), 'the diagrams');
    this.replaceDrawing(id, diagrams[0]);
  }

  /**
   * Adds Block diagrams as drawings of the story. A story with one diagram first declares it
   * as its first drawing, so its chapters keep showing it. One undoable story change.
   */
  addDrawings(diagrams) {
    if (!diagrams.length) return;
    for (const d of diagrams) this.checkDiagram(d.doc);
    const firstId = this.drawingIds()[0];
    const added = diagrams.map((d) => {
      const id = this.newDrawingId(d.doc, d.file);
      this.setDrawing(id, d.doc, d.file);
      return { id, name: d.doc.diagram?.name || id };
    });
    this.commit(
      (st) => {
        if (!st.diagrams) {
          const first = this.drawings.get(firstId);
          st.diagrams = [{ id: firstId, name: first.doc.diagram?.name || firstId }];
          delete st.diagram;
        }
        st.diagrams.push(...added);
      },
      { keepCamera: false },
    );
    this.notify(`Added ${added.map((a) => a.id).join(', ')}. Pick a chapter’s drawing in the chapter pane.`, 'info', { label: 'Undo', run: () => this.undo() });
  }

  /** Opens a JSON for one declared drawing: a missing one, or a newer version. */
  replaceDrawing(id, { doc, file }) {
    this.tryOpen(() => {
      this.checkDiagram(doc);
      this.setDrawing(id, doc, file);
      const name = doc.diagram?.name || id;
      const entry = this.story.diagrams?.find((d) => d.id === id);
      if (entry && entry.name !== name) this.commit((st) => (st.diagrams.find((d) => d.id === id).name = name));
      else (this.persist(), this.refresh({ keepCamera: false }), this.render());
      this.notify(`Opened ${file} for drawing ${id}.`);
    }, file);
  }

  /** Removes a drawing no chapter shows. */
  removeDrawing(id) {
    this.commit((st) => {
      st.diagrams = st.diagrams.filter((d) => d.id !== id);
    });
    this.notify(`Removed drawing ${id}.`, 'info', { label: 'Undo', run: () => this.undo() });
  }

  /** Shows a Block diagram and the story kept in this browser for its name (or a new one). */
  openDiagram(doc, { story = null, file = null, message = '' } = {}) {
    this.checkDiagram(doc);
    this.clearDrawings();
    this.story = emptyStory(); // single-diagram mode until the story below is set
    const d = this.setDrawing(this.newDrawingId(doc, file), doc, file);
    if (!save(SESSION_KEY, { diagram: d.doc })) this.notify('This browser is out of storage; the diagram will not be restored after a reload.', 'error');
    this.story = story ?? this.storedStory() ?? emptyStory(this.diagramName);
    this.past = [];
    this.future = [];
    this.resetSelection();
    if (story) this.persist();
    this.refresh({ keepCamera: false });
    this.render();
    if (message) this.notify(message);
  }

  /** Several drawings with their story: an exported presentation or this page's last session. */
  openDrawings(drawings, story, { message = '' } = {}) {
    for (const d of drawings) this.checkDiagram(d.doc);
    this.clearDrawings();
    for (const d of drawings) this.setDrawing(d.id, d.doc, d.file ?? null);
    this.story = story;
    this.past = [];
    this.future = [];
    this.resetSelection();
    this.persist();
    this.refresh({ keepCamera: false });
    this.render();
    if (message) this.notify(message);
  }

  /** An exported presentation: its own diagram(s) and story, all editable again. */
  openSources(sources, name) {
    const message = `Opened ${name ?? 'the presentation'}: ${sources.diagrams ? 'drawings' : 'diagram'} and story are editable again.`;
    if (!sources.diagrams) return this.openDiagram(sources.diagram, { story: sources.story, message });
    const drawings = Object.entries(sources.diagrams).map(([id, doc]) => ({ id, doc }));
    this.openDrawings(drawings, sources.story, { message });
  }

  /**
   * A story that declares drawings. Its drawings come from the open diagrams and `pool` (files
   * opened with it): first by fingerprint, then by id or file name, then by a name only one has.
   * Drawings it declares but nobody supplied are listed as missing, to open later.
   */
  async openMultiStory(story, name, pool = []) {
    for (const p of pool) this.checkDiagram(p.doc);
    const candidates = [...pool.map((p) => ({ ...p, id: null })), ...[...this.drawings.values()].map((d) => ({ doc: d.doc, file: d.file, id: d.id }))];
    const prints = await Promise.all(candidates.map((c) => diagramFingerprint(c.doc)));
    const free = new Set(candidates.keys());
    const found = new Map();
    const take = (entry, test) => {
      if (found.has(entry.id)) return;
      const hits = [...free].filter(test);
      if (hits.length !== 1) return;
      found.set(entry.id, candidates[hits[0]]);
      free.delete(hits[0]);
    };
    for (const e of story.diagrams) if (e.sha256) take(e, (i) => prints[i] === e.sha256);
    for (const e of story.diagrams) take(e, (i) => candidates[i].id === e.id);
    for (const e of story.diagrams) take(e, (i) => (candidates[i].file ?? '').replace(/\.[^.]*$/, '') === e.id);
    for (const e of story.diagrams) take(e, (i) => (candidates[i].doc.diagram?.name ?? '') === e.name);
    const drawings = [...found].map(([id, c]) => ({ id, doc: c.doc, file: c.file }));
    this.openDrawings(drawings, story);
    const missing = story.diagrams.filter((e) => !found.has(e.id)).map((e) => e.id);
    const unused = [...free].map((i) => candidates[i].file).filter((f) => f && pool.some((p) => p.file === f));
    this.notify(
      `Opened story ${name}.${missing.length ? ` Open the JSON of ${missing.join(', ')} in the Drawings list.` : ''}${unused.length ? ` Not one of its drawings: ${unused.join(', ')}.` : ''}`,
      missing.length || unused.length ? 'error' : 'info',
    );
  }

  /** A story JSON. One with drawings brings its own; otherwise it belongs to the open diagram. */
  openStory(value, name) {
    const story = parseStory(value);
    if (story.diagrams) return this.openMultiStory(story, name);
    if (!this.drawings.size) throw new Error('open its Block diagram first, then the story.');
    this.replaceStory(story, `Opened story ${name}.`);
    const ref = story.diagram;
    if (ref?.name && ref.name !== this.diagramName) this.notify(`This story was made for “${ref.name}”, not “${this.diagramName}”. Missing wires and blocks are marked.`, 'error');
    else if (ref?.sha256)
      diagramFingerprint(this.diagram).then((sha) => {
        if (sha !== ref.sha256) this.notify('This story was saved with a different version of this diagram. Missing wires and blocks are marked.');
      });
  }

  onLayout(d, result) {
    if (this.drawings.get(d.id) !== d) return; // replaced or closed meanwhile
    d.pending = false;
    d.svg = result.error ? null : result.svg;
    d.error = result.error ? result.error : null;
    this.refresh({ keepCamera: d.id !== this.drawingOf() });
    this.render();
  }

  /* ---------------- storage and history ---------------- */
  storedStory() {
    for (const key of [STORIES_KEY, LEGACY_STORIES_KEY]) {
      const saved = storage(key, {})[this.diagramName];
      if (!saved) continue;
      try {
        return parseStory(saved);
      } catch {
        /* a damaged copy: start a new story */
      }
    }
    return null;
  }

  /**
   * Keeps the story in this browser. A story with drawings is kept with them in the session,
   * since several drawings may share one diagram name; a one-diagram story is kept per name.
   */
  persist() {
    if (this.multi) {
      const drawings = this.drawingIds()
        .map((id) => this.drawings.get(id))
        .filter(Boolean)
        .map((d) => ({ id: d.id, file: d.file, doc: d.doc }));
      if (!save(SESSION_KEY, { drawings, story: this.story })) this.notify('The story could not be saved in this browser: storage is full.', 'error');
      return;
    }
    if (!this.drawings.size) return;
    const first = this.drawings.get(this.drawingIds()[0]);
    if (storage(SESSION_KEY, null)?.drawings) save(SESSION_KEY, { diagram: first.doc }); // back to one diagram (Undo)
    const all = storage(STORIES_KEY, {});
    all[this.diagramName] = this.story;
    if (!save(STORIES_KEY, all)) this.notify('The story could not be saved in this browser: storage is full.', 'error');
  }

  /** Applies a change to a copy of the story; Undo restores the previous copy. */
  commit(change, { keepCamera = true } = {}) {
    const before = JSON.stringify(this.story);
    const next = structuredClone(this.story);
    change(next);
    if (JSON.stringify(next) === before) return;
    this.past.push(before);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.story = next;
    this.afterChange(keepCamera);
  }

  undo() {
    if (!this.past.length) return false;
    this.future.push(JSON.stringify(this.story));
    this.story = JSON.parse(this.past.pop());
    this.afterChange(true);
    this.notify('Undone.');
    return true;
  }

  redo() {
    if (!this.future.length) return false;
    this.past.push(JSON.stringify(this.story));
    this.story = JSON.parse(this.future.pop());
    this.afterChange(true);
    this.notify('Redone.');
    return true;
  }

  afterChange(keepCamera) {
    this.fixSelection();
    this.persist();
    this.refresh({ keepCamera });
    this.render();
  }

  replaceStory(story, message) {
    this.past.push(JSON.stringify(this.story));
    this.future = [];
    this.story = story;
    this.resetSelection();
    this.persist();
    this.refresh({ keepCamera: false });
    this.render();
    this.notify(message, 'info', { label: 'Undo', run: () => this.undo() });
  }

  newStory() {
    if (!this.isOpen) return;
    // A story with drawings starts over with the same drawings.
    const drawings = this.story.diagrams?.map(({ id, name }) => ({ id, name }));
    this.replaceStory({ ...emptyStory(this.multi ? 'Presentation' : this.diagramName), ...(drawings ? { diagrams: drawings } : {}) }, 'Started a new story.');
  }

  /* ---------------- selection ---------------- */
  resetSelection() {
    this.sel = { ci: 0, si: this.story.chapters[0]?.steps.length ? 0 : null };
    this.hop = 0;
  }

  fixSelection() {
    const chapters = this.story.chapters;
    if (!chapters.length) return (this.sel = { ci: -1, si: null });
    const ci = Math.min(Math.max(this.sel.ci, 0), chapters.length - 1);
    const steps = chapters[ci].steps;
    const si = this.sel.si == null || !steps.length ? null : Math.min(this.sel.si, steps.length - 1);
    this.sel = { ci, si };
    const hops = this.step()?.hops.length ?? 0;
    this.hop = Math.max(0, Math.min(this.hop, hops - 1));
  }

  step(sel = this.sel) {
    return sel.si == null ? null : (this.story.chapters[sel.ci]?.steps[sel.si] ?? null);
  }

  flatIndex(sel = this.sel) {
    let i = 0;
    for (let c = 0; c < this.story.chapters.length; c++) {
      if (c === sel.ci) return i + (sel.si ?? 0);
      i += this.story.chapters[c].steps.length;
    }
    return 0;
  }

  select(sel, { play = false } = {}) {
    this.sel = sel;
    this.hop = 0;
    this.fixSelection();
    this.render();
    if (this.step()) this.player.show(this.flatIndex(), { instant: !play, hop: play ? null : this.hop });
    else this.showEmptyChapter();
  }

  /** With drawings, a selected chapter (no step) shows its own drawing whole. */
  showEmptyChapter() {
    if (this.multi && this.story.chapters[this.sel.ci] && this.sel.si == null) this.player.showChapter(this.sel.ci);
  }

  /** The player moved (its own buttons, keys or autoplay): follow it in the panes. */
  onPlayerStep(i) {
    const at = flatSteps(this.story)[i];
    if (!at || (at.ci === this.sel.ci && at.si === this.sel.si)) return;
    this.sel = { ci: at.ci, si: at.si };
    this.hop = 0;
    this.render();
  }

  /* ---------------- player ---------------- */
  refresh({ keepCamera = true } = {}) {
    if (!this.isOpen) return;
    if (this.multi) return this.refreshDrawings(keepCamera);
    if (!this.layout) {
      this.problems = [];
      return this.player.setData({ message: this.layoutError ? `The diagram could not be laid out: ${this.layoutError.message}` : 'Laying out the diagram…', chapters: [] });
    }
    this.problems = storyProblems(this.story, svgIndex(this.layout.svg));
    this.player.setData(presentationData({ svg: this.layout.svg, story: this.story }), { index: this.flatIndex(), instant: true, keepCamera, hop: this.step() ? this.hop : null });
  }

  /**
   * Player data and problems for a story with drawings. References are checked by the runtime
   * against each chapter's drawing. A drawing that is missing, still laying out or failed shows
   * a placeholder sheet in its chapters so the rest of the story still plays; only missing
   * sources and unknown selections are story problems.
   */
  refreshDrawings(keepCamera) {
    const ids = this.drawingIds();
    const indexes = {};
    const svgs = {};
    for (const id of ids) {
      const d = this.drawings.get(id);
      if (d?.svg) (indexes[id] = svgIndex(d.svg)), (svgs[id] = d.svg);
      else svgs[id] = placeholderSvg(!d ? `Drawing “${id}” is missing: open its Block diagram JSON in the Drawings list.` : d.error ? `Drawing “${id}” could not be laid out: ${d.error}` : `Laying out drawing “${id}”…`);
    }
    this.problems = storyProblems(this.story, { diagrams: indexes }).filter((p) => !(p.type === 'diagram' && this.drawings.has(p.ref) && ids.includes(p.ref)));
    // Chapters that select an undeclared drawing play over a placeholder too.
    const view = structuredClone(this.story);
    const unknown = view.chapters.filter((c) => c.diagram != null && !ids.includes(c.diagram));
    if (unknown.length) {
      const id = 'unknown drawing';
      for (const c of unknown) c.diagram = id;
      view.diagrams.push({ id, name: id });
      svgs[id] = placeholderSvg('This chapter selects a drawing the story does not list. Pick one in the chapter pane.');
    }
    this.player.setData(presentationData({ svgs, story: view }), { index: this.flatIndex(), instant: true, keepCamera, hop: this.step() ? this.hop : null });
    this.showEmptyChapter();
  }

  pick({ type, id, shift }) {
    const step = this.step();
    if (!step) return this.notify('Select a step first, then click wires or blocks to add them.');
    if (type === 'wire') {
      if (step.scope) return this.notify('A chapter overview shows every wire of its chapter. Switch it to Animated hops to pick wires.');
      let added = false;
      this.commit((story) => {
        const s = story.chapters[this.sel.ci].steps[this.sel.si];
        if (!s.hops.length || shift) {
          s.hops.push({ ...newHop(s.hops.at(-1)?.kind ?? 'event'), wires: [id] });
          this.hop = s.hops.length - 1;
          added = true;
          return;
        }
        const hop = s.hops[this.hop];
        const at = hop.wires.indexOf(id);
        if (at >= 0) hop.wires.splice(at, 1);
        else hop.wires.push(id), (added = true);
      });
      this.notify(`${added ? 'Added' : 'Removed'} ${id} ${added ? 'to' : 'from'} hop ${this.hop + 1}.`);
    } else if (type === 'module') {
      const index = step.notes?.findIndex((n) => n.module === id) ?? -1;
      if (index < 0)
        this.commit((story) => {
          (story.chapters[this.sel.ci].steps[this.sel.si].notes ??= []).push({ module: id, text: '' });
        });
      const n = index < 0 ? this.step().notes.length - 1 : index;
      requestAnimationFrame(() => this.editBody.querySelector(`[data-fid="story-note-${n}"]`)?.focus());
    }
  }

  /* ---------------- files ---------------- */
  /** Player data and editable sources once every drawing is laid out; otherwise null with a message shown. */
  ready(what) {
    if (!this.isOpen) return this.notify(`Open a Block diagram first, then ${what}.`, 'error'), null;
    if (!this.multi) {
      if (!this.layout) return this.notify(this.layoutError ? 'The diagram could not be laid out; nothing to export.' : `Wait for the layout to finish, then ${what} again.`, 'error'), null;
      return { data: presentationData({ svg: this.layout.svg, story: this.story }), sources: { diagram: this.diagram, story: this.story } };
    }
    // Every listed drawing goes into the page, used or not, and every chapter needs a listed one.
    const ids = this.drawingIds();
    const missing = ids.filter((id) => !this.drawings.has(id));
    if (missing.length) return this.notify(`Open the Block diagram JSON of ${missing.join(', ')} first (Drawings list), then ${what}.`, 'error'), null;
    const failed = ids.filter((id) => this.drawings.get(id).error);
    if (failed.length) return this.notify(`Drawing ${failed.join(', ')} could not be laid out; nothing to ${what}.`, 'error'), null;
    if (this.layoutPending) return this.notify(`Wait for the layout to finish, then ${what} again.`, 'error'), null;
    const unknown = this.story.chapters.findIndex((c) => c.diagram != null && !ids.includes(c.diagram));
    if (unknown >= 0) return this.notify(`Chapter ${unknown + 1} selects drawing “${this.story.chapters[unknown].diagram}”, which the story does not list. Pick its drawing first.`, 'error'), null;
    const svgs = Object.fromEntries(ids.map((id) => [id, this.drawings.get(id).svg]));
    const diagrams = Object.fromEntries(ids.map((id) => [id, this.drawings.get(id).doc]));
    return { data: presentationData({ svgs, story: this.story }), sources: { diagrams, story: this.story } };
  }

  /** File names: the diagram's name, or the story title for a story with drawings. */
  get fileBase() {
    return safeName(this.multi ? this.story.title : this.diagramName);
  }

  exportHtml() {
    const ready = this.ready('export');
    if (!ready) return;
    if (!flatSteps(this.story).length) return this.notify('Add at least one step before exporting.', 'error');
    downloadBlob(new Blob([presentationHtml(ready.data, ready.sources)], { type: 'text/html' }), `${this.fileBase}-presentation.html`);
    const missing = this.problems.length;
    this.notify(`Exported presentation HTML. Open it here again to keep editing.${missing ? ` ${plural(missing, 'story problem')} skipped when playing.` : ''}`);
  }

  preview() {
    const ready = this.ready('preview');
    if (!ready) return;
    const url = URL.createObjectURL(new Blob([presentationHtml(ready.data, ready.sources)], { type: 'text/html' }));
    const win = window.open(`${url}#step-${this.flatIndex() + 1}`, '_blank');
    if (!win) this.notify('The browser blocked the preview tab. Export the HTML instead.', 'error');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /** The story JSON, naming the diagram (or each open drawing) with its fingerprint. */
  async saveStory() {
    if (!this.isOpen) return this.notify('Open a Block diagram first; a story belongs to a diagram.', 'error');
    let story;
    if (this.multi) {
      const open = this.story.diagrams.filter((d) => this.drawings.has(d.id));
      const prints = await diagramFingerprint(Object.fromEntries(open.map((d) => [d.id, this.drawings.get(d.id).doc])));
      story = { ...this.story, diagrams: this.story.diagrams.map((d) => (prints[d.id] ? { ...d, sha256: prints[d.id] } : d)) };
    } else {
      const doc = this.drawings.get(this.drawingIds()[0]).doc;
      story = { ...this.story, diagram: { name: this.diagramName, sha256: await diagramFingerprint(doc) } };
    }
    downloadBlob(new Blob([JSON.stringify(story, null, 2) + '\n'], { type: 'application/json' }), `${this.fileBase}.story.json`);
    this.notify('Saved the story JSON.');
  }

  /* ---------------- panes ---------------- */
  render() {
    const open = this.isOpen;
    const panes = storage(PANES_KEY, {});
    this.startEl.hidden = open;
    this.host.hidden = !open;
    // Without a diagram there is nothing to list or edit: the start screen takes the width.
    this.el.classList.toggle('outline-hidden', !open || Boolean(panes.outline));
    this.el.classList.toggle('inspector-hidden', !open || Boolean(panes.inspector));
    this.undoBtn.disabled = !this.past.length;
    this.redoBtn.disabled = !this.future.length;
    document.title = open ? `${this.story.title} — blockflow Story editor` : 'blockflow Story editor';
    this.sourceEl.textContent = !open ? '' : this.multi ? `${plural(this.story.diagrams.length, 'drawing')} · ${this.drawingOf()}` : this.diagramName;
    this.sourceEl.title = !open ? '' : this.multi ? `Drawings: ${this.drawingIds().join(', ')}. This chapter shows ${this.drawingLabel(this.drawingOf())}.` : `Block diagram: ${this.diagramName}`;
    this.renderHead();
    this.renderStatus();
    if (!open) return this.renderStart();
    this.renderList();
    this.renderEditor();
  }

  renderHead() {
    fill(this.crumbs, h('span', { class: 'crumb current', 'aria-current': 'page' }, this.isOpen ? this.story.title : 'No diagram'));
    this.tools.replaceChildren(
      ...(this.isOpen
        ? [
            button('Preview', () => this.preview(), { variant: 'ghost', icon: 'enter', title: 'Open the presentation in a new tab' }),
            button('Export HTML', () => this.exportHtml(), { variant: 'ghost', icon: 'download', title: 'Download the presentation as one HTML file' }),
          ]
        : []),
    );
  }

  renderStart() {
    if (this.waiting) return fill(this.startEl, h('h2', 'Receiving the diagram from the Studio…'));
    fill(
      this.startEl,
      h('h2', 'Present a Block diagram step by step'),
      h('p', 'Open a Block diagram JSON to start a story, a story JSON for the open diagram, or a presentation HTML exported here to keep editing it. You can also drop the file on this page.'),
      h('p', 'To compare several diagrams, one per chapter, open or drop them together (with their story JSON, if you have one).'),
      h('div', { class: 'insp-actions' }, button('Open a file…', () => this.fileInput.click(), { variant: 'primary', icon: 'file' })),
      h('p', 'In the Studio, Export › Open in Story editor brings the current Block diagram here.'),
    );
  }

  renderStatus() {
    const steps = this.story.chapters.reduce((n, c) => n + c.steps.length, 0);
    const state = !this.isOpen
      ? null
      : this.layoutError
        ? h('span', { class: 'st error' }, icon('error', 12), ' Layout failed')
        : this.layoutPending
          ? h('span', { class: 'st busy' }, h('span', { class: 'spinner small' }), ' Laying out…')
          : h('span', { class: 'st ok' }, icon('check', 12), ' Up to date');
    fill(
      this.status,
      this.isOpen ? h('span', `${plural(this.story.chapters.length, 'chapter')} · ${plural(steps, 'step')}`) : h('span', 'No diagram open'),
      state,
      this.problems.length ? h('span', { class: 'st warn' }, icon('warn', 12), ` ${plural(this.problems.length, 'story problem')}`) : null,
      h('div', { class: 'spacer' }),
      this.isOpen ? h('span', { class: 'hints' }, 'Click wires to add them to the selected hop · Shift+click starts a new hop · ← → steps') : h('span', { class: 'hints' }, `${modKey} O opens a file`),
    );
  }

  storyMenu(anchor) {
    showMenu(
      anchor,
      [
        { label: 'Preview presentation', icon: 'enter', action: () => this.preview() },
        { label: 'Export presentation HTML', icon: 'download', action: () => this.exportHtml() },
        '-',
        { label: 'Open…', icon: 'file', action: () => this.fileInput.click() },
        { label: 'Save story JSON', icon: 'download', action: () => this.saveStory() },
        { label: 'New story', icon: 'file', action: () => this.newStory() },
        { label: 'Add a drawing for chapters…', icon: 'plus', action: () => this.pickDrawing(null) },
      ],
      { label: 'Story' },
    );
  }

  renderList() {
    fill(this.listHead, h('h2', 'Story'), h('div', { class: 'spacer' }), iconButton('plus', 'Add step', () => this.addStep()), iconButton('more', 'Story actions', (e) => this.storyMenu(e.currentTarget)));
    const bad = new Set(this.problems.map((p) => `${p.ci}:${p.si}`));
    const rows = [];
    this.story.chapters.forEach((ch, ci) => {
      const chapterSelected = this.sel.ci === ci && this.sel.si == null;
      const noDrawing = this.problems.some((p) => p.ci === ci && (p.type === 'diagram' || p.type === 'waveformView'));
      rows.push(
        h(
          'button',
          { type: 'button', class: ['row', 'story-row', 'story-chapter', chapterSelected && 'selected', noDrawing && 'warn'], 'aria-current': chapterSelected ? 'true' : undefined, onclick: () => this.select({ ci, si: null }) },
          icon('layers', 14),
          h('span', { class: 'row-label' }, ch.title || 'Untitled chapter'),
          this.multi ? h('span', { class: 'story-tag story-drawing-tag', title: `Drawing: ${this.drawingLabel(this.drawingOf(ci))}` }, this.drawingOf(ci)) : null,
          noDrawing ? h('span', { class: 'story-warn', title: 'Its drawing or waveform view is missing' }, icon('warn', 12)) : null,
          h('span', { class: 'count' }, String(ch.steps.length)),
        ),
      );
      ch.steps.forEach((s, si) => {
        const selected = this.sel.ci === ci && this.sel.si === si;
        rows.push(
          h(
            'button',
            {
              type: 'button',
              class: ['row', 'story-row', 'story-step', selected && 'selected', bad.has(`${ci}:${si}`) && 'warn'],
              'aria-current': selected ? 'true' : undefined,
              onclick: () => this.select({ ci, si }),
              ondblclick: () => this.select({ ci, si }, { play: true }),
            },
            h('span', { class: 'story-n' }, String(si + 1)),
            h('span', { class: 'row-label' }, singleLine(s.title) || 'Untitled step'),
            s.scope ? h('span', { class: 'story-tag' }, 'overview') : null,
            bad.has(`${ci}:${si}`) ? h('span', { class: 'story-warn', title: 'Refers to wires or blocks the diagram does not have' }, icon('warn', 12)) : null,
          ),
        );
      });
    });
    replaceKeepingFocus(
      this.listBody,
      h('div', { class: 'story-title' }, field('Presentation title', textInput({ value: this.story.title, fidKey: 'story-title', commit: (v) => this.commit((st) => (st.title = v.trim() || 'Presentation')) }))),
      h('div', { class: 'rows story-rows' }, rows.length ? rows : h('div', { class: 'empty-row' }, 'No chapters yet')),
      h('div', { class: 'insp-actions' }, button('Add chapter', () => this.addChapter(), { icon: 'plus', variant: 'ghost' })),
      this.problems.length ? h('p', { class: 'insp-hint story-problems' }, icon('warn', 12), ` ${plural(this.problems.length, 'reference')} the ${this.multi ? 'drawings' : 'diagram'} or a chapter waveform lacks. They are kept in the story and skipped when playing.`) : null,
      this.multi ? this.drawingsSection() : null,
    );
  }

  /** The story's drawings: which chapters show each, and the JSON of any that is not open. */
  drawingsSection() {
    const used = (id) => this.story.chapters.map((c, ci) => ci).filter((ci) => this.drawingOf(ci) === id);
    const rows = this.story.diagrams.map(({ id, name }) => {
      const d = this.drawings.get(id);
      const chapters = used(id);
      const state = !d ? 'missing' : d.error ? 'failed' : d.pending ? 'laying out' : chapters.length ? `${chapters.length === 1 ? 'chapter' : 'chapters'} ${chapters.map((ci) => ci + 1).join(', ')}` : 'not shown';
      return h(
        'div',
        { class: ['story-drawing', !d && 'missing'], 'data-drawing': id },
        h(
          'div',
          { class: 'story-drawing-text' },
          h('span', { class: 'mono story-drawing-id' }, id),
          h('span', { class: 'story-drawing-name', title: d?.file ? `${name} (${d.file})` : name }, name),
          h('span', { class: ['story-drawing-state', (!d || d.error) && 'warn'] }, !d || d.error ? icon('warn', 12) : null, ` ${state}`),
        ),
        !d
          ? button('Open JSON…', () => this.pickDrawing(id), { variant: 'primary', icon: 'file', attrs: { 'aria-label': `Open the Block diagram JSON of ${id}` } })
          : iconButton('more', `Drawing ${id} actions`, (e) =>
              showMenu(
                e.currentTarget,
                [
                  { label: 'Open a newer JSON…', icon: 'file', action: () => this.pickDrawing(id) },
                  { label: 'Remove drawing', icon: 'trash', danger: true, disabled: chapters.length > 0 || this.story.diagrams.length < 2, action: () => this.removeDrawing(id) },
                ],
                { label: `Drawing ${id}`, align: 'right' },
              ),
            ),
      );
    });
    return h(
      'div',
      { class: 'story-drawings' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Drawings'), h('span', { class: 'count' }, String(rows.length))),
      h('p', { class: 'insp-hint' }, 'Each chapter shows one drawing; pick it in the chapter pane. A drawing no chapter shows can be removed.'),
      ...rows,
      h('div', { class: 'insp-actions' }, button('Add drawing…', () => this.pickDrawing(null), { icon: 'plus', variant: 'ghost' })),
    );
  }

  renderEditor() {
    const step = this.step();
    const chapter = this.story.chapters[this.sel.ci];
    if (!chapter) {
      fill(this.editHead, h('div', { class: 'insp-title' }, h('div', { class: 'insp-title-text' }, h('h2', 'Story'))));
      return replaceKeepingFocus(this.editBody, h('div', { class: 'insp-section' }, h('p', { class: 'insp-hint' }, 'Add a chapter to start.')));
    }
    if (!step) return this.renderChapter(chapter);
    const chapterName = chapter.title || `Chapter ${this.sel.ci + 1}`;
    fill(
      this.editHead,
      h('div', { class: 'insp-title' }, h('div', { class: 'insp-title-text' }, h('h2', `Step ${this.sel.si + 1}`), h('div', { class: 'insp-sub' }, chapterName))),
      iconButton('nextStep', 'Play this step', () => this.player.show(this.flatIndex())),
      iconButton('more', 'Step actions', (e) =>
        showMenu(
          e.currentTarget,
          [
            { label: 'Move up', icon: 'up', disabled: this.sel.si === 0 && this.sel.ci === 0, action: () => this.moveStep(-1) },
            { label: 'Move down', icon: 'down', action: () => this.moveStep(1), disabled: this.sel.ci === this.story.chapters.length - 1 && this.sel.si === chapter.steps.length - 1 },
            { label: 'Duplicate', icon: 'copy', action: () => this.duplicateStep() },
            '-',
            { label: 'Delete step', icon: 'trash', danger: true, action: () => this.deleteStep() },
          ],
          { label: 'Step actions', align: 'right' },
        ),
      ),
    );
    const edit = (fn, opts) => this.commit((st) => fn(st.chapters[this.sel.ci].steps[this.sel.si], st), opts);
    const sections = [
      h(
        'div',
        { class: 'insp-section stack' },
        field('Title', textInput({ value: step.title, fidKey: 'story-step-title', commit: (v) => edit((s) => (s.title = v)) })),
        field('Caption', textInput({ value: step.body, multiline: true, fidKey: 'story-step-body', commit: (v) => edit((s) => (s.body = v)) }), { hint: 'Shown beside the diagram while this step plays.' }),
        field(
          'Shows',
          segmented(
            [
              { value: 'hops', label: 'Animated hops', title: 'Wires travel hop by hop' },
              { value: 'scope', label: 'Chapter overview', title: 'Every wire of this chapter at once' },
            ],
            step.scope ? 'scope' : 'hops',
            (v) => edit((s) => (v === 'scope' ? (s.scope = true) : delete s.scope), { keepCamera: false }),
            { fidKey: 'story-scope', ariaLabel: 'What the step shows' },
          ),
        ),
        field(
          'Camera',
          segmented(
            [
              { value: 'step', label: 'Follow the step', title: 'Zoom to the step, following each hop' },
              { value: 'all', label: 'Whole diagram', title: 'Keep the whole diagram in view' },
            ],
            step.camera === 'all' ? 'all' : 'step',
            (v) => edit((s) => (v === 'all' ? (s.camera = 'all') : delete s.camera), { keepCamera: false }),
            { fidKey: 'story-camera', ariaLabel: 'Camera' },
          ),
        ),
      ),
    ];
    if (!step.scope) sections.push(this.hopsSection(step, edit));
    sections.push(this.notesSection(step, edit));
    if (chapter.waveform) sections.push(this.stepWaveformSection(step, chapter.waveform, edit));
    else if (step.waveform) sections.push(this.orphanFocusSection(edit));
    replaceKeepingFocus(this.editBody, ...sections);
  }

  hopsSection(step, edit) {
    const missing = new Set(this.problems.filter((p) => p.type === 'wire' && p.ci === this.sel.ci).map((p) => p.ref));
    return h(
      'div',
      { class: 'insp-section' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Hops'), h('span', { class: 'count' }, String(step.hops.length))),
      h('p', { class: 'insp-hint' }, 'Click wires on the diagram to add or remove them in the selected hop. Shift+click starts a new hop. Hops play in order; wires in one hop travel together.'),
      ...step.hops.map((hop, hi) =>
        h(
          'div',
          {
            class: ['story-hop', hi === this.hop && 'selected'],
            onclick: (e) => {
              if (hi === this.hop || e.target.closest('input, select, button')) return;
              this.hop = hi;
              this.render();
              this.player.show(this.flatIndex(), { instant: true, keepCamera: true, hop: hi });
            },
          },
          h(
            'div',
            { class: 'story-hop-head' },
            h('span', { class: 'story-hop-n', style: { '--k': KIND_COLOR[hop.kind] } }, `Hop ${hi + 1}`),
            select(
              STORY_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] })),
              hop.kind,
              (v) => edit((s) => (s.hops[hi].kind = v)),
              { ariaLabel: `Hop ${hi + 1} kind`, fidKey: `story-hop-${hi}-kind` },
            ),
            textInput({ value: hop.badge ?? '', placeholder: 'Badge', ariaLabel: `Hop ${hi + 1} badge`, fidKey: `story-hop-${hi}-badge`, commit: (v) => edit((s) => (v.trim() ? (s.hops[hi].badge = v.trim()) : delete s.hops[hi].badge)) }),
            iconButton('up', 'Move hop earlier', () => edit((s) => s.hops.splice(hi - 1, 0, ...s.hops.splice(hi, 1))), { disabled: hi === 0 }),
            iconButton('trash', `Delete hop ${hi + 1}`, () => edit((s) => s.hops.splice(hi, 1))),
          ),
          hop.wires.length
            ? h(
                'ul',
                { class: 'story-wires' },
                hop.wires.map((ref, wi) =>
                  h(
                    'li',
                    { class: missing.has(ref) && 'missing', title: missing.has(ref) ? 'This wire is not in the diagram' : ref },
                    missing.has(ref) ? icon('warn', 12) : null,
                    h('span', { class: 'mono' }, ref),
                    iconButton('close', `Remove ${ref}`, () => edit((s) => s.hops[hi].wires.splice(wi, 1)), { class: 'small' }),
                  ),
                ),
              )
            : h('p', { class: 'insp-hint story-empty' }, hi === this.hop ? 'Click a wire on the diagram.' : 'No wires.'),
        ),
      ),
      h('div', { class: 'insp-actions' }, button('Add hop', () => edit((s) => (s.hops.push(newHop(s.hops.at(-1)?.kind)), (this.hop = s.hops.length - 1))), { icon: 'plus', variant: 'ghost' })),
    );
  }

  notesSection(step, edit) {
    const modules = this.layout ? svgIndex(this.layout.svg).modules : {};
    const notes = step.notes ?? [];
    return h(
      'div',
      { class: 'insp-section' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Notes'), h('span', { class: 'count' }, String(notes.length))),
      h('p', { class: 'insp-hint' }, 'Click a block on the diagram to add a note above it.'),
      ...notes.map((n, ni) =>
        h(
          'div',
          { class: ['story-note', this.layout && !modules[n.module] && 'missing'] },
          h('span', { class: 'story-note-block', title: n.module }, singleLine(modules[n.module]?.label ?? n.module).split(' / ')[0]),
          textInput({ value: n.text, placeholder: 'Note text', ariaLabel: `Note on ${n.module}`, fidKey: `story-note-${ni}`, commit: (v) => edit((s) => (s.notes[ni].text = v)) }),
          iconButton('trash', `Delete note on ${n.module}`, () => edit((s) => (s.notes.splice(ni, 1), s.notes.length || delete s.notes))),
        ),
      ),
    );
  }

  /** Step focus on its chapter's waveform: the window the cursor sweeps and what to emphasise. */
  stepWaveformSection(step, waveform, edit) {
    const index = waveformIndex(waveform);
    const focus = step.waveform ?? {};
    // With a chapter view, the step can focus one of its windows: the window gives the range.
    const viewId = this.story.chapters[this.sel.ci].waveformViewId;
    const view = viewId ? index.views?.find((v) => v.id === viewId) : null;
    const win = view && focus.windowId ? view.windows.find((w) => w.id === focus.windowId) : null;
    const refs = (type) => new Set(this.problems.filter((p) => p.ci === this.sel.ci && p.si === this.sel.si && p.type === type).map((p) => p.ref));
    const tidy = (s) => {
      for (const key of ['signals', 'links', 'markers']) if (s.waveform?.[key] && !s.waveform[key].length) delete s.waveform[key];
      if (s.waveform && s.waveform.windowId == null) delete s.waveform.windowId;
      if (s.waveform && !Object.keys(s.waveform).length) delete s.waveform;
    };
    const setList = (key, id, on) =>
      edit((s) => {
        const f = (s.waveform ??= {});
        const list = new Set(f[key] ?? []);
        if (on) list.add(id);
        else list.delete(id);
        f[key] = [...list];
        tidy(s);
      });
    const num = (key) =>
      textInput({
        type: 'number',
        value: focus[key] == null ? '' : String(focus[key]),
        placeholder: String(key === 'from' ? (win?.from ?? 0) : (win?.to ?? waveform.length)),
        ariaLabel: key === 'from' ? 'Window from tick' : 'Window to tick',
        fidKey: `story-wf-${key}`,
        min: 0,
        commit: (v) => {
          if (!v.trim()) return edit((s) => (s.waveform && delete s.waveform[key], tidy(s)));
          const n = Number(v);
          if (!Number.isSafeInteger(n) || n < 0) throw new Error('Enter a whole tick, 0 or more.');
          edit((s) => ((s.waveform ??= {})[key] = n));
        },
      });
    const group = (title, key, items, idOf, label) =>
      items.length
        ? h(
            'div',
            { class: 'story-wf-group' },
            h('div', { class: 'story-wf-label' }, title),
            h('div', { class: 'story-wave-rows' }, items.map((it) => checkbox(label(it), (focus[key] ?? []).includes(idOf(it)), (on) => setList(key, idOf(it), on), { fidKey: `story-wf-${key}-${idOf(it)}` }))),
          )
        : null;
    const missing = [...refs('signal'), ...refs('link'), ...refs('marker')];
    const windowOptions = view
      ? [{ value: '', label: 'Every window' }, ...view.windows.map((w) => ({ value: w.id, label: `${w.label || w.id} · ${w.from}–${w.to}` })), ...(focus.windowId && !win ? [{ value: focus.windowId, label: `${focus.windowId} (not in the view)` }] : [])]
      : null;
    return h(
      'div',
      { class: 'insp-section stack' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Waveform focus')),
      h('p', { class: 'insp-hint' }, 'The ticks the cursor sweeps while this step plays, and what to emphasise: when anything is checked, the rest is dimmed. A signal with a Block port also lights the wires at that port.'),
      windowOptions
        ? field(
            'Window',
            select(windowOptions, focus.windowId ?? '', (v) => edit((s) => ((s.waveform ??= {}).windowId = v || null, tidy(s))), { fidKey: 'story-wf-window', ariaLabel: 'Window of the chapter view' }),
            { hint: 'The other windows dim while this step plays; From and To default to the window.' },
          )
        : null,
      refs('waveformWindow').size ? h('p', { class: 'insp-hint story-problems' }, icon('warn', 12), ` Window ${[...refs('waveformWindow')].join(', ')} is not in the chapter’s view; every window plays.`) : null,
      h('div', { class: 'grid2' }, field('From tick', num('from')), field('To tick', num('to'))),
      refs('window').size ? h('p', { class: 'insp-hint story-problems' }, icon('warn', 12), ` From ${focus.from ?? win?.from ?? 0} to ${focus.to ?? win?.to ?? waveform.length} is not inside ${win ? `window ${win.id} (${win.from}–${win.to})` : `this waveform (0–${waveform.length})`}; ${win ? 'the whole window' : 'the whole capture'} plays.`) : null,
      group('Signals', 'signals', index.signals, (s) => s.id, (s) => `${s.label ?? s.id}${s.port ? ` · ${s.port}` : ''}`),
      group('Links', 'links', index.links, (l) => l.ref, (l) => l.label || l.ref),
      group('Markers', 'markers', index.markers, (m) => m.id, (m) => m.label || m.id),
      missing.length
        ? h(
            'ul',
            { class: 'story-wires' },
            missing.map((ref) =>
              h(
                'li',
                { class: 'missing', title: 'Not in this chapter’s waveform' },
                icon('warn', 12),
                h('span', { class: 'mono' }, ref),
                iconButton('close', `Remove ${ref}`, () => edit((s) => { for (const key of ['signals', 'links', 'markers']) if (s.waveform?.[key]) s.waveform[key] = s.waveform[key].filter((x) => x !== ref); tidy(s); }), { class: 'small' }),
              ),
            ),
          )
        : null,
    );
  }

  /** A step that focuses a waveform its chapter does not have: say so and offer to clear it. */
  orphanFocusSection(edit) {
    return h(
      'div',
      { class: 'insp-section stack' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Waveform focus')),
      h('p', { class: 'insp-hint story-problems' }, icon('warn', 12), ' This step focuses a waveform, but its chapter has none. Add one in the chapter, or clear the focus.'),
      h('div', { class: 'insp-actions' }, button('Clear the focus', () => edit((s) => delete s.waveform), { variant: 'ghost', icon: 'trash' })),
    );
  }

  /** The chapter's waveform: open a saved one, or create/edit it in the Waveform editor. */
  chapterWaveformSection(chapter, ci) {
    const wf = chapter.waveform;
    const viewId = chapter.waveformViewId;
    const views = wf?.views ?? [];
    const known = views.some((v) => v.id === viewId);
    const setView = (v) => this.commit((st) => (v ? (st.chapters[ci].waveformViewId = v) : delete st.chapters[ci].waveformViewId), { keepCamera: true });
    return h(
      'div',
      { class: 'insp-section stack' },
      h('div', { class: 'insp-section-head' }, h('h3', 'Waveform')),
      wf
        ? h('p', { class: 'insp-hint' }, `${wf.title} · ${plural(wf.signals.length, 'signal')} · ${wf.length} ${wf.timescale}. Shown under the diagram while this chapter plays.`)
        : h('p', { class: 'insp-hint' }, 'Optional. A waveform shown under the diagram while this chapter plays; each step can focus a window, signals, links and markers of it.'),
      wf && (views.length || viewId)
        ? field(
            'Shown as',
            select(
              [{ value: '', label: 'Timeline (whole capture)' }, ...views.map((v) => ({ value: v.id, label: `View: ${v.label || v.id} · ${plural(v.windows.length, 'window')}` })), ...(viewId && !known ? [{ value: viewId, label: `${viewId} (not in the waveform)` }] : [])],
              viewId ?? '',
              (v) => setView(v),
              { fidKey: 'story-wf-view', ariaLabel: 'How this chapter shows its waveform' },
            ),
            { hint: viewId && !known ? 'The waveform has no view with this ID; the timeline plays. Pick a view or the timeline.' : 'A view stacks its windows (stages) under the diagram; each step can focus one window.' },
          )
        : null,
      h(
        'div',
        { class: 'insp-actions' },
        button(wf ? 'Edit in Waveform editor' : 'Create in Waveform editor', () => this.editWaveform(ci), { variant: wf ? 'ghost' : 'primary', icon: 'enter' }),
        button('Open waveform JSON…', () => ((this.waveTarget = ci), this.waveInput.click()), { variant: 'ghost', icon: 'file' }),
        wf ? button('Remove', () => (this.commit((st) => (delete st.chapters[ci].waveform, delete st.chapters[ci].waveformViewId)), this.notify('Removed the chapter waveform.', 'info', { label: 'Undo', run: () => this.undo() })), { variant: 'ghost', icon: 'trash' }) : null,
      ),
    );
  }

  /** Opens the chapter's waveform in the Waveform editor; its "Send to Story editor" comes back here. */
  editWaveform(ci) {
    const chapter = this.story.chapters[ci];
    const waveform = chapter.waveform ?? {
      format: 'blockflow-waveform',
      version: 1,
      title: chapter.title || `Chapter ${ci + 1}`,
      timescale: 'clk',
      grid: { ticksPerBit: 8, offset: 0 },
      length: 32,
      signals: [{ id: 'sig1', label: 'Signal 1', width: 1, changes: [[0, 0]] }],
    };
    this.stopWave?.();
    this.stopWave = openInWaveEditor({ waveform, ci, label: `${this.story.title} · ${chapter.title || `Chapter ${ci + 1}`}` }, (data) => this.receiveWaveform(data));
    if (!this.stopWave) this.notify('The browser blocked the Waveform editor tab. Allow pop-ups for this page, then try again.', 'error');
  }

  /** A waveform sent back by the Waveform editor (or opened from a file) replaces the chapter's. */
  receiveWaveform({ ci, waveform }, source = 'the Waveform editor') {
    try {
      const wf = parseWaveform(waveform);
      const chapter = this.story.chapters[ci];
      if (!chapter) throw new Error(`chapter ${ci + 1} no longer exists.`);
      this.commit((st) => (st.chapters[ci].waveform = wf), { keepCamera: true });
      this.notify(`Updated the waveform of “${chapter.title || `Chapter ${ci + 1}`}” from ${source}.`, 'info', { label: 'Undo', run: () => this.undo() });
    } catch (error) {
      this.notify(`The waveform was not applied: ${error.message}`, 'error');
    }
  }

  async openWaveformFile(file, ci) {
    if (!file || ci == null) return;
    try {
      const value = JSON.parse((await file.text()).replace(/^﻿/, ''));
      this.receiveWaveform({ ci, waveform: value }, file.name);
    } catch (error) {
      this.notify(`Could not open ${file.name}: ${error.message}`, 'error');
    }
  }

  renderChapter(chapter) {
    const ci = this.sel.ci;
    fill(
      this.editHead,
      h('div', { class: 'insp-title' }, h('div', { class: 'insp-title-text' }, h('h2', chapter.title || `Chapter ${ci + 1}`), h('div', { class: 'insp-sub' }, `Chapter ${ci + 1} of ${this.story.chapters.length}`))),
      iconButton('more', 'Chapter actions', (e) =>
        showMenu(
          e.currentTarget,
          [
            { label: 'Move up', icon: 'up', disabled: ci === 0, action: () => this.moveChapter(-1) },
            { label: 'Move down', icon: 'down', disabled: ci === this.story.chapters.length - 1, action: () => this.moveChapter(1) },
            '-',
            { label: 'Delete chapter', icon: 'trash', danger: true, action: () => this.deleteChapter() },
          ],
          { label: 'Chapter actions', align: 'right' },
        ),
      ),
    );
    replaceKeepingFocus(
      this.editBody,
      h('div', { class: 'insp-section stack' }, field('Chapter title', textInput({ value: chapter.title, fidKey: 'story-chapter-title', commit: (v) => this.commit((st) => (st.chapters[ci].title = v)) })), this.chapterDrawingField(chapter, ci)),
      this.chapterWaveformSection(chapter, ci),
      h('div', { class: 'insp-actions' }, button('Add step to this chapter', () => this.addStep(ci), { icon: 'plus', variant: 'ghost' })),
    );
  }

  /** Which drawing the chapter shows; with one diagram, how to add another. */
  chapterDrawingField(chapter, ci) {
    if (!this.multi)
      return field('Drawing', h('div', { class: 'insp-actions' }, button('Add another drawing…', () => this.pickDrawing(null), { variant: 'ghost', icon: 'plus' })), {
        hint: `Every chapter shows ${this.diagramName}. Add more Block diagrams to give each chapter its own, for example one per architecture.`,
      });
    const ids = this.drawingIds();
    const id = this.drawingOf(ci);
    const options = ids.map((d) => ({ value: d, label: this.drawingLabel(d) }));
    if (!ids.includes(id)) options.unshift({ value: id, label: `${id} (not listed)` });
    const hint = !ids.includes(id) ? 'The story does not list this drawing. Pick one.' : chapter.diagram == null ? 'Not set: the first drawing in the list.' : 'The wires and blocks of this chapter refer to this drawing.';
    return field('Drawing', select(options, id, (v) => this.commit((st) => (st.chapters[ci].diagram = v), { keepCamera: false }), { fidKey: 'story-chapter-drawing', ariaLabel: 'Drawing this chapter shows' }), { hint });
  }

  /* ---------------- structure edits ---------------- */
  addStep(ci = this.sel.ci) {
    if (!this.story.chapters.length) return this.addChapter();
    const chapter = Math.max(0, ci);
    const at = this.sel.ci === chapter && this.sel.si != null ? this.sel.si + 1 : this.story.chapters[chapter].steps.length;
    this.commit((st) => st.chapters[chapter].steps.splice(at, 0, newStep(`Step ${at + 1}`)));
    this.select({ ci: chapter, si: at });
    requestAnimationFrame(() => this.editBody.querySelector('[data-fid="story-step-title"]')?.select());
  }

  addChapter() {
    const at = this.story.chapters.length;
    // A new chapter shows the selected chapter's drawing.
    const drawing = this.multi && this.story.chapters.length ? this.drawingOf() : null;
    const own = drawing != null && drawing !== this.story.diagrams[0].id ? { diagram: drawing } : {};
    this.commit((st) => st.chapters.push({ ...newChapter(`Chapter ${at + 1}`), ...own }));
    this.select({ ci: at, si: null });
  }

  moveStep(delta) {
    const flat = flatSteps(this.story);
    const j = this.flatIndex() + delta;
    if (j < 0 || j >= flat.length) return;
    const { ci, si } = this.sel;
    const target = flat[j];
    this.commit((st) => {
      const [s] = st.chapters[ci].steps.splice(si, 1);
      // Across a chapter boundary the step joins the end or start of the neighbour chapter.
      if (target.ci === ci) st.chapters[ci].steps.splice(target.si, 0, s);
      else if (delta < 0) st.chapters[target.ci].steps.push(s);
      else st.chapters[target.ci].steps.unshift(s);
    });
    this.select(target.ci === ci ? { ci, si: target.si } : { ci: target.ci, si: delta < 0 ? this.story.chapters[target.ci].steps.length - 1 : 0 });
  }

  moveChapter(delta) {
    const ci = this.sel.ci;
    this.sel = { ci: ci + delta, si: null };
    this.commit((st) => st.chapters.splice(ci + delta, 0, ...st.chapters.splice(ci, 1)), { keepCamera: false });
  }

  duplicateStep() {
    const { ci, si } = this.sel;
    this.commit((st) => st.chapters[ci].steps.splice(si + 1, 0, { ...structuredClone(st.chapters[ci].steps[si]), title: `${st.chapters[ci].steps[si].title} (copy)` }));
    this.select({ ci, si: si + 1 });
  }

  deleteStep() {
    const { ci, si } = this.sel;
    const title = this.step()?.title || 'Untitled step';
    this.commit((st) => st.chapters[ci].steps.splice(si, 1));
    this.select({ ci, si: this.story.chapters[ci].steps.length ? Math.min(si, this.story.chapters[ci].steps.length - 1) : null });
    this.notify(`Deleted step “${title}”.`, 'info', { label: 'Undo', run: () => this.undo() });
  }

  deleteChapter() {
    const ci = this.sel.ci;
    const chapter = this.story.chapters[ci];
    const go = () => {
      this.commit((st) => st.chapters.splice(ci, 1));
      this.select({ ci: Math.min(ci, this.story.chapters.length - 1), si: null });
      this.notify(`Deleted chapter “${chapter.title || 'Untitled chapter'}”.`, 'info', { label: 'Undo', run: () => this.undo() });
    };
    if (!chapter.steps.length) return go();
    modal({
      title: 'Delete this chapter?',
      body: h('p', `“${chapter.title || 'Untitled chapter'}” and its ${plural(chapter.steps.length, 'step')} are removed. You can undo this.`),
      actions: [{ label: 'Cancel' }, { label: 'Delete chapter', variant: 'primary', run: () => (go(), true) }],
    });
  }
}
