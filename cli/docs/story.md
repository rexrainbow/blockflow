[CLI home](../README.md)

Run examples from the CLI root.

# Story CLI

Build `story-cli-d7b6f7f30c34aa4fe362` supplies `story-edit.mjs`, `story.schema.json` and `waveform.schema.json` for stepped
Blockchart presentations. Node.js 22.12+ suffices. The single module includes the
Blockchart layout/renderer and the existing Story player, CSS and page assembly.

```sh
node story-edit.mjs inspect diagram.json
node story-edit.mjs inspect diagram.json draft.story.json
node story-edit.mjs check diagram.json draft.story.json
node story-edit.mjs edit diagram.json draft.story.json --ops changes.json
node story-edit.mjs edit diagram.json draft.story.json --ops changes.json --write
node story-edit.mjs export diagram.json draft.story.json -o presentation.html
node story-edit.mjs extract presentation.html
```

Create a draft as `{ "format": "blockflow-story", "version": 1, "title": "Demo", "chapters": [] }`.

### Compare diagrams by chapter

Give each drawing a unique Story-local ID. The first chapter below uses the first
declared drawing by default. Both drawings may have the same display name and
contain the same module IDs.

```json
{
  "format": "blockflow-story",
  "version": 1,
  "title": "Register buses",
  "diagrams": [
    { "id": "single", "name": "Multiple ports register access" },
    { "id": "dual", "name": "Multiple ports register access" }
  ],
  "chapters": [
    { "title": "Single port", "steps": [] },
    { "title": "Dual ports", "diagram": "dual", "steps": [] }
  ]
}
```

```sh
node story-edit.mjs check buses.story.json --diagram single=single-port.json --diagram dual=dual-ports.json
node story-edit.mjs export buses.story.json --diagram single=single-port.json --diagram dual=dual-ports.json -o buses.html
node story-edit.mjs extract buses.html
```

`inspect` and `edit` accept the same repeated flags. Add/remove entries at
`/diagrams/-` or `/diagrams/1` and set `/chapters/1/diagram` with the usual JSON
Patch operations in one batch. Supply diagrams for the final Story. Use either
the singular `diagram` descriptor or the plural list in a Story. Wire, module and
waveform-port lookup uses each chapter's drawing. Missing-reference records
include its diagram ID; an unknown chapter selector produces a chapter-level
`type: "diagram"`. Each listed drawing may have an advisory `sha256`.

Pass an object such as `{single, dual}` as the first argument of `inspectStory`,
`checkStory`, `editStory` or `exportStory`. Inspect exposes each source's index
and fingerprint under `diagrams[id]`. `diagramFingerprint({single,dual})` returns
the two fingerprints keyed by ID. Export embeds all declared drawings, including
unused ones, and excludes unlisted inputs. Extraction returns `{diagrams,story}`;
single-diagram exports still yield `{diagram,story}`.

### Inspect, edit and validate

`inspect` returns the SVG's referable `wires` and `modules`, including terminals
named `@terminal:ID`. With a Story it includes normalized chapters/steps, missing
references and advisory `fingerprintMatches`. The `waveforms` array lists each chapter's
`{ci,signals,edges,links,markers}`; signals use IDs, named edges include signal/tick,
links include their `from -> to` ref, and markers retain their IDs. Empty chapters
have empty lists. `check` prints missing references as
`{ci, si, type, ref}` records and exits 1 when any exist. A fingerprint mismatch
alone does not fail reference checks.

`edit` accepts a JSON array of RFC 6902 `add`, `replace`, `remove` and `move`
operations. Paths are non-root JSON Pointers. Array indices are zero-based; `-`
appends. `add` inserts array items and can set object properties. `replace` and
`remove` require an existing target. `move` uses `from` and inserts after removing
the source. All operations apply to a private copy and the complete result is
normalized/validated once the batch finishes. Unknown structural fields and invalid paths fail the batch.
Chapter, step, hop, note and embedded waveform content use these same operations.
Legacy chapter.wave/step.wave fields are dropped without validation or conversion.

```json
[
  { "op": "add", "path": "/chapters/-", "value": { "title": "Transmit", "steps": [] } },
  {
    "op": "add",
    "path": "/chapters/0/steps/-",
    "value": { "title": "Start", "body": "Start both stages", "hops": [] }
  },
  {
    "op": "add",
    "path": "/chapters/0/steps/0/hops/-",
    "value": { "kind": "control", "wires": ["Controller.start -> FIFO.start"] }
  }
]
```

Preview and write both print `{diff, problems}`. Only `--write` replaces the Story,
using an exclusive lock, adjacent temporary file, source-content check and atomic
rename. Failure leaves the original file intact. Existing indentation, newline
style and BOM are retained. The diagram is read-only. `--ops -` reads stdin.
Missing wire/module/waveform focus references and invalid waveform windows refuse editing by default; `--allow-missing` keeps
them and returns diagnostics. A legacy draft's default filling and cleanup appear
in the diff. Export accepts missing references, matching the GUI player's behavior
of skipping them. Export refuses overwriting either source file and writes a
complete offline HTML page with its editable diagram/Story sources. `extract`
prints both sources as JSON and validates the embedded Blockchart.

```js
import {
  emptyStory,
  parseStory,
  validateStory,
  svgIndex,
  storyProblems,
  applyStoryOps,
  inspectStory,
  checkStory,
  editStory,
  exportStory,
  readPresentationSources,
  diagramFingerprint,
  waveformIndex,
  wiresForPort,
} from './story-edit.mjs';

const result = await editStory(diagram, draft, operations);
const page = await exportStory(diagram, result.document);
```

`applyStoryOps(story, operations, index, {allowMissing: false})` is the pure
transaction API; `index` comes from `svgIndex(svg)` or `inspectStory`. It returns
`{document, diff, problems}` without mutating its inputs. File writes belong to the
CLI. `parseStory` preserves prototype/default normalization and wire spacing, with
field-path errors. `story.schema.json` describes normalized output, so validate
legacy input after `parseStory`. Register the supplied waveform.schema.json with its
`$id` before compiling story.schema.json, which references it by URN. Version must
be 1 when supplied.

A chapter may embed one `waveform` in `blockflow-waveform` format. A step may use
`waveform: {from?,to?,signals?,links?,markers?}`: safe integer tick window endpoints
(default 0/length), signal IDs, edge-name pairs and marker IDs. For example:

```json
{
  "op": "add",
  "path": "/chapters/0/steps/0/waveform",
  "value": {
    "from": 0,
    "to": 8,
    "signals": ["start"],
    "links": ["timer_tick -> start_edge"],
    "markers": ["packet"]
  }
}
```

Add the chapter waveform and its step focuses in the same batch. Embedded waveform
structure is validated by parseWaveform. Missing focus references stay stored, with
problem types `signal`, `link`, `marker`; invalid effective windows use `window`
(`ref: "from -> to"`). Focus without a chapter waveform uses `waveform`
(`ref: "waveform"`). `--allow-missing` accepts these draft problems too.
A signal's optional `port` associates it with diagram wires;
`wiresForPort(index, port)` returns all touching endpoint pairs, including fan-out.
Absent/unconnected ports return an empty list without a Story problem.
`waveformIndex` lists referable waveform objects; both helpers are exported.

Export uses `presentationData` to add chapter `waveformView` SVG and full-capture
cursor geometry, per-signal lane y and port-to-wire pairs, plus top-level `problems`.
Its `lanesBottom` bounds lanes and grown local gutters; `plotBottom` additionally
includes rail measurement rows and 16px plot padding. Both include the offset reserved by marker annotation rows above the lanes; `height` includes the complete sheet. These fields are generated player data,
not editable source fields. Older exported pages may omit the bounds.
Waveform SVG definition IDs are prefixed per chapter. Renderer display limits apply.
Editable sources include the embedded waveform, not generated geometry. GUI/player
presentation uses the same shared data and HTML assembly. Legacy timing strips are
ignored. For standalone waveform files, use waveform-edit.mjs and the Waveform guide
linked from the CLI README.

Fingerprinting is the first 16 hex digits of SHA-256 over `JSON.stringify(diagram)`.
It is advisory and does not silently rewrite a Story's saved diagram reference.
The HTML uses the GUI's player and assembly unchanged. Embedded source JSON escapes
`<`, U+2028 and U+2029 and can be reopened by the Story editor. No browser, network,
project checkout or installed modules are needed when running the generated kit.

Embedded waveform views stay with their source document. Select one with chapter
waveformViewId; a step's waveform focus may name windowId in that selected view.
Inspect exposes views/windows through waveformIndex. Unknown selections are soft
waveformView/waveformWindow problems. Normal Story JSON Pointer operations can
update selections and embedded views in one batch. Source extraction retains views
and selections, never generated panel geometry. With a selected view, runtime
presentation data exposes panels and per-panel tick mappings rather than a single
cursor scale. GUI/player support consumes that contract separately; existing
single-timeline exports retain their current behavior.

Marker hit/focus geometry is generated by the Waveform runtime: waveformView has
annotationRow and markerAnnotations (alias markers) on a single timeline, or on
each view panel. Boxes and boundary lines are global on panels. Use barBox/flagBox,
captionBox (nullable), clippedStart/clippedEnd and boundaryXs without repacking.
Marker descriptions stay in source data, waveformIndex.markers and SVG titles;
they never become sheet captions. See the Waveform guide for the complete DTO.
