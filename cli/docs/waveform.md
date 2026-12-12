[CLI home](../README.md)

Run examples from the CLI root.

# Waveform CLI

Build `waveform-cli-d7b6f7f30c34aa4fe362` supplies `waveform-edit.mjs` and `waveform.schema.json`.
Requires Node.js 22.12+; the module and CLI run offline after copying the Kit,
without npm install, a browser or the project checkout. The waveform format is
separate from Blockchart, Story and VCD. Story chapter waveform documents use this
same format; this tool edits standalone waveform JSON files.

## Start with a waveform

Save this as `timing.json`:

```json
{
  "format": "blockflow-waveform",
  "version": 1,
  "title": "Timing example",
  "timescale": "clk",
  "length": 24,
  "grid": { "ticksPerBit": 8, "offset": 0 },
  "signals": [
    {
      "id": "tx",
      "label": "TX",
      "width": 1,
      "changes": [
        [0, 0],
        [1, 1, "tx_rise"],
        [4, 0]
      ]
    }
  ],
  "markers": [{ "id": "packet", "from": 0, "to": 24, "label": "Packet" }]
}
```

```sh
node waveform-edit.mjs inspect timing.json
node waveform-edit.mjs check timing.json
node waveform-edit.mjs export timing.json -o timing.svg
node waveform-edit.mjs export timing.json --from 0 --to 8 -o window.svg
node waveform-edit.mjs export timing.json --format json -o normalized.json
```

Time is nonnegative safe integer ticks; length is positive. Each signal has an ID,
width 1..4096 and ordered changes beginning at 0. Each change is `[tick,value,edgeId?]`.
Bit values are 0, 1, "x", "z". Buses accept bounded numbers and display/vector text.
Optional scope is display text; optional port is `Module.port` association text.
Signal labels default to IDs. Optional style is `{color:"#RRGGBB"}`. Tick 0 is an
initial state, not a movable/linkable edge. Actual changes must change value and
have strictly increasing times. Signal/marker IDs are unique in their lists;
edge names are unique across signals. Schema describes shape; runtime validation
also checks ordering, values, uniqueness and references.

Links are `{from:"edgeId",to:"edgeId",label?,delay?,locked?}`. `delay` is an integer
expected difference; locked edits follow targets. Markers are points `{id,t,label?,description?}`
or spans `{id,from,to,label?,description?}`. Dangling links, unexpected delay and changes/markers
past length remain readable as problems (`MISSING_EDGE`, `DELAY_MISMATCH`,
`BEYOND_LENGTH`, each with path/code/message). Structural errors are always refused.

`inspect` prints `{document,edges,problems}` with the owned normalized document
(including all signals, links and markers) and named actual transitions
`{id,signalId,t}`. `check` prints problems, exits 0 when empty and 1 when problems
or structural errors exist. Errors go to stderr; successful data goes to stdout.

Grid may carry `label`, for example `{"ticksPerBit":10,"offset":0,"label":"T"}`.
It is nonblank single-line plain text of 1..32 Unicode code points, without control
characters. Markup characters are escaped. Labels always use a separator space:
`T 0`, `T 1`; absent label keeps `bit 0` and the same SVG bytes as before.
Selection metadata remains data-role="bit-grid" / data-bit for compatibility.
Set it with `updateDocument` and a complete grid patch. Display naming does not
change bit snapping, encodeBits or tick units. VCD import still creates no grid.

## Signal, link and marker descriptions

Marker descriptions are tooltip-only plain text, never sheet captions. The SVG
`data-marker` group title holds the full label (or ID when absent), followed by
the description on a new line. `waveformIndex.markers` retains descriptions.
`{op:"setMarkerDescription",markerId,description}` targets an existing marker;
`description:null` removes it. Missing IDs, unknown fields, invalid types and
XML-invalid characters fail atomically without changing the source. `setMarkers`
also supports the optional field. Labels containing `|` are never split.

Signals, links and markers optionally accept `description`, an XML-representable plain
string. Absent descriptions remain absent on normalization; no text/defaults are
injected. Empty strings are supported. Existing setSignal/setLinks replacements
and inspect/JSON/Story exports preserve supplied descriptions. Story waveformIndex
also carries signal descriptions; they never change endpoint identity or timing.

A nonempty signal description moves the label to the first line (baseline y-4)
and draws a second line at y+12 in 10px muted #64748b. Both clip to the names column;
the second exposes data-role="signal-description". No-description/empty-description
lanes retain their existing label geometry. The renderer does not measure a wider
names column automatically; pass labelWidth for the desired width.

A link description becomes an escaped SVG `<title>` in its identity group only.
It never affects the drawn label/delay, wrapping, geometry or sheet width. Omitting
all descriptions adds no markup or drawing changes; arc routing independently
changes sheets that previously used automatic rails.

Targeted edits retain all other fields, list order and references:

```json
[
  { "op": "setSignalDescription", "signalId": "tx", "description": "Output to ESC" },
  { "op": "setLinkDescription", "from": "tx_rise", "to": "rx_sample", "description": "Sampling context" }
]
```

Use description:null to remove the property. The selector is an existing signalId
or exact from/to edge-name pair. Duplicate links with that pair all update, matching
the shared SVG selection identity. Unknown selectors and non-string/non-null values
fail with the operation index and relevant ID; the batch/file remains unchanged.
CLI apply uses the same operations, preview default, --write validation and atomic
replacement. No signal, link or description is renamed implicitly.

## Preview and apply operations

Save `changes.json`:

```json
[
  { "op": "moveEdge", "edgeId": "tx_rise", "to": 2 },
  { "op": "updateDocument", "patch": { "title": "Adjusted timing" } }
]
```

```sh
node waveform-edit.mjs apply timing.json --ops changes.json
node waveform-edit.mjs apply timing.json --ops changes.json --write
node waveform-edit.mjs apply timing.json --ops changes.json --allow-problems --write
```

`edit` is an alias for `apply`. Both preview and write print the same
`{diff,problems}` JSON. Diff uses JSON Pointer entries. `--ops -` reads the JSON
operation array from stdin. Only `--write` replaces the source; writes use the
existing exclusive-lock/adjacent-temporary-file protocol with a source-content
check and atomic rename, preserving indentation, line endings and BOM. Any failed
operation leaves the source unchanged. Imports of the JavaScript module never
write files. Do not run preview then reuse the same move operation after writing:
operations target the document state at execution time.

| Operation      | Fields                                                   |
| -------------- | -------------------------------------------------------- |
| moveEdge       | `edgeId,to` or `signalId,t,to`                           |
| shiftRange     | `from,to,delta,signalIds?,includeMarkers?,followLocked?` |
| insertTicks    | `at,count`                                               |
| deleteTicks    | `from,to`                                                |
| setValue       | `signalId,from,to,value`                                 |
| encodeBits     | `signalId,bits,zeroHigh,oneHigh`                         |
| nameEdge       | `edgeId,name` or `signalId,t,name`                       |
| followLocked   | optional `edgeId`                                        |
| setSignal      | `signal` adds a lane or replaces the same ID in place    |
| setLinks       | `links` replaces the complete link list                  |
| setMarkers     | `markers` replaces the complete marker list              |
| updateDocument | `patch` with title/timescale/length/grid                 |

Ranges are half-open. Every operation must produce structurally valid state;
soft problems are checked after the complete batch. By default problems reject
apply; `--allow-problems` permits drafts, never structural errors. Named transition
loss, neighbour crossings and inconsistent locked plans are refused. moveEdge and
shiftRange follow locked links by default (`followLocked:false` opts out).
Specified delay controls target time; otherwise the previous offset is preserved.
Time insertion/deletion also warps annotations and grid offset. setValue splits
and restores range boundaries; setValue/encodeBits refuse to erase named edges.
For complex lane replacement/removal, prepare a validated replacement JSON or use
the module; unsupported operations are not silently accepted.

DShot encoding uses a bit grid. For a bit lane without protected names, with
24 ticks and 8 ticks/bit, encode 101 with:

```json
[{ "op": "encodeBits", "signalId": "tx", "bits": [1, 0, 1], "zeroHigh": 3, "oneHigh": 6 }]
```

High durations may be 0..ticksPerBit, so NRZ is supported too. The lane is replaced
with low idle outside the packet. This encoding example needs a fresh lane with
`changes:[[0,0]]`; the earlier example's tx_rise name protects its transition.

## SVG and JSON export

SVG uses the shared deterministic renderer, including bus/x/z text, causal links,
markers with collision-separated labels and tick/bit grids. Selection metadata
includes data-signal, data-edge-id, data-link and data-marker. Rendering flags:
`--from`, `--to`, `--tick-step`, `--pixels-per-tick`, `--lane-height`, `--label-width`
and `--id-prefix`, plus `--link-route auto|local|rail`. Window defaults to the whole capture. Pixel scales can be
fractional and below 1 (for example --pixels-per-tick 0.05), but must be finite
and strictly positive; times/tick-step stay integer. Prefix defaults to blockflow-waveform;
choose unique prefixes for multiple SVGs in one page. Rendering flags require SVG.

`--format json` writes normalized authoring data. `-o -` writes only SVG/JSON to
stdout. Export requires `-o`; output can overwrite an existing output file atomically,
but cannot alias the input source. Renderer display limits include 10000 grid lines,
512 lanes/links, 2048 markers, 50000 visible segments/edges and 10 million pixels.
Auto/local share a routing policy: adjacent lanes use S-curves with horizontal
tangents (up to eight control tracks/gutter); non-adjacent/same-lane links and
unsafe/overflow S-curves use side arcs through the lanes. Arc control offset is
24 + 4*min(lane distance,32) px (12px for same-lane loops). Candidates advance
2px while retaining 8px separation for arcs sharing a tick or overlapping vertical
spans. Three joined cubics make the horizontal end turns (within 6px of height)
and a fixed-x vertical middle. The middle clears spanned transitions/bit-grid lines
by 2px. A same-lane loop keeps its two joined cubics.
Three distinct labelled sources converging on one target/gutter may use side bows
with a text inset (reason="annotation-space"), preserving nearby labels. Same-lane
loops also avoid adjoining local label columns. A bounded 513-free-candidate search
per side retains the best arc if necessary, exposing bow.clearance with status
"limited", reason "no-clear-position", margin/step 2, maxCandidatesPerSide 513 and
penalty (margin deficits plus blocked text-corridor height). This reports a clearance
limitation rather than silently claiming every arc is clear. The roomier side is tried first, then the opposite side. White 5px halos
under arc strokes distinguish crossings from traces. Only no-room arcs fall back
to rail (reason="arc-no-space"). --link-route rail forces the unchanged exterior
orthogonal topology. The old 32-track local limit no longer applies; 512 links
remain the sheet limit.
Arc labels use the middle lane gutter of their endpoint span, never the footer.
Sheets containing arcs wrap long non-rail labels to a fixed 144px width,
independent of zoom. Full text is retained; Fit and normal views keep the same lines.
Arc sheets reserve Link annotation rows in author order independent of x intervals.
Link annotation rows remain independent of marker packing; marker bars and flags
share minimum rows above the lanes, with one-line bounded captions. For Link label DTOs, annotationRow is the reserved
first row; row is actual placement. The top-level annotationRow describes Markers.
After bounded nearby row growth, an unavailable nearby text column is reported as
labelClearance:{reason:"no-nearby-space",gap}, retaining a drawable sheet.
label.lines and label.height appear for wrapped text; y remains the first baseline.
The normal label box height is 16px. Use the full height for interaction boxes.
Curve-control slots stay independent from packed label/dimension rows. Rows reserve
36px and share disjoint final boxes, so only real overlaps grow gutter spacing.
Text tries centred placement above/below its curve, then nearby right-side rows;
if blocked, the nearby left side precedes the final farther-right fallback.
A wide label is centred only when it clears its own and neighbouring curves.
Certified de Casteljau sub-curve hulls replace the broad whole-curve obstacle.
APB stays within 2 rows at both 24px/tick and Fit (7px/tick); final compaction
currently uses one row at both scales.

Links use #c2410c, 1.6px strokes, opaque accent text and thinner/lighter delay marks
(0.7px, 55% opacity). Link groups paint above marker boundary lines; spans never shade lanes. Delays retain their tick
measurements; rail measurements use footer rows. Text avoids exact subdivided curve hulls,
rail strokes, arrows, dimensions and earlier labels. Existing data-link/data-route and child roles remain.
layoutWaveform linkRoutes adds pathKind, samples and arrow: cubic points is the four
control points, samples has 65 uniform evaluations. Arc routes additionally expose
curves (four-point control polygons) and bow {side,sideX,reach}. Arcs use
pathKind="cubic-chain": cross-lane arcs have three curves, ten flattened points and
193 samples; same-lane loops have two curves, seven points and 129 samples. Shared
joins occur once. Use each cubic for precise geometry. Rail points is its
polyline vertices. Arc halos use data-role="link-halo" and pointer-events="none". Gutter trackCount counts packed annotation rows, linkCount counts non-rail
curves; route track is its control slot, row is its annotation row and labelPlacement
is center/right/left/shift. Centre/end text anchoring keeps visible text aligned
inside its conservative runtime box. Existing label/dimension field meanings are unchanged.
Use SVG getPointAtLength for precise GUI hit sampling, not the control
polygon as a polyline. Rendering options are never stored in authoring data.
Use actual lane y/height geometry for overlays; lane-height is a nominal minimum.
Use a smaller window/coarser tick step when needed. Export retains draft problems;
use check when strict diagnostics are required. There is no PNG/browser dependency.

## Inspect and import VCD

```sh
node waveform-edit.mjs vcd-list capture.vcd
node waveform-edit.mjs import-vcd capture.vcd --signals top.clk,top.data --from 2 --to 8 -o imported.json
node waveform-edit.mjs import-vcd capture.vcd --timescale 1ps -o imported-ps.json
```

vcd-list prints `{signals:[{name,reference,width,type,scope}],timescale,firstTimestamp,lastTimestamp}`.
`name` includes a declared range suffix; `reference` omits it. Both scoped names
work with `--signals` (comma separated). Aliases retain declaration order.
Inspection validates the full capture without allocating initial/change buffers.
Source timestamp bounds include an implicit time-0 value event; both are 0 for
empty/time-0-only data. A time-0-only import defaults to length 1.

import-vcd writes normalized JSON to stdout unless `-o` is supplied. It never
replaces its VCD source. Supported declarations are wire/reg, including scopes,
aliases, scalar and binary x/z values. Values at the same timestamp keep the last
write. Unknown initial values are x. `--from/--to` are source ticks, rebase to 0
and retain the held initial state. `--timescale` converts 1/10/100 s/ms/us/ns/ps/fs
exactly; fractional resulting ticks are refused. Missing timescale uses tick.
`--title` overrides the imported title.

Both VCD commands accept `--max-bytes` (16 MiB), `--max-declarations` (100000),
`--max-changes` (200000). Import also accepts `--max-signals` (256 selected lanes).
An independent cap bounds tokens to 2 million. Bad declarations, values, scopes,
widths, timestamps and limits produce the same field-path errors as runtime APIs.

## JavaScript module

```js
import {
  inspectWaveform,
  parseWaveform,
  validateWaveform,
  waveformProblems,
  snapWaveformTime,
  applyWaveformOps,
  layoutWaveform,
  renderWaveformSvg,
  listVcdSignals,
  importVcd,
} from './waveform-edit.mjs';

const before = parseWaveform(raw);
const result = applyWaveformOps(before, operations, { allowProblems: false });
const svg = renderWaveformSvg(result.document);
const report = inspectWaveform(result.document);
```

The same runtime functions power the GUI and this CLI. APIs are synchronous and
pure with owned outputs; apply returns `{document,diff,problems}` and never mutates
the input. File writes belong to the CLI. inspectWaveform is a module convenience
wrapper. Snapping uses `snapWaveformTime(document,time,'tick'|'bit')`; layout returns
lane/segment/edge geometry and marker label geometry for SVG interaction.

`layoutWaveform().lanesBottom` bounds the lane area including grown local gutters;
it excludes rail measurement rows, marker labels and bottom margin. `plotBottom`
also includes rail measurement rows and 16px plot padding, but excludes marker labels.
`height` covers the complete SVG sheet. Both include the vertical offset reserved by annotationRow; no marker footer is added.

## Views over shared data

Optional views live in the same waveform JSON. A view has id, optional label and
description, and a nonempty ordered windows list. A window has id, from/to safe
integer ticks, optional label/description and hide (distinct signal IDs). IDs are
unique per view list and per window list. There is no show list. Newly added
signals appear in every window unless hidden. Windows may overlap or have gaps;
every eligible window draws a Link whose two ends are in range and visible.

```sh
node waveform-edit.mjs inspect staged.json
node waveform-edit.mjs export staged.json --view stages --width 1200 -o stages.svg
node waveform-edit.mjs export staged.json --format json -o normalized.json
```

Without --view, files with or without views keep the original timeline/SVG.
--view cannot combine with --from/--to/--pixels-per-tick. Each panel uses --width (default 1200), has absolute ticks, its own scale and title, and keeps
data lane order minus hide. --panel-gap defaults to 24. Shared --lane-height,
--label-width, --tick-step, --link-route and --id-prefix still apply. Markers clip
to the window. Definition IDs and data-view/data-window metadata scope repeated
signals/links. Inspect additionally exposes views when authored.

Malformed types, duplicate IDs and empty window lists are errors. Unknown hide
IDs, invalid ranges and no visible signals remain editable problems (MISSING_SIGNAL,
WINDOW_RANGE, EMPTY_WINDOW); use apply --allow-problems to save drafts. An invalid
selected window renders an explicit placeholder. The runtime layoutWaveform API
returns panel/hit geometry, linkPanels and notDrawnLinks with per-window omission
reasons; consumers must not recompute layout. Marker text never changes plot width: it stays on one line above lanes,
using bounded captions with ellipsis and full text in an SVG title. The plot uses width minus labelWidth; only actual exterior Link rails can
reserve a routing margin. Auto tick steps measure the widest number plus 10px
(at least 18px), including edge clamping. Dense explicit tick grids keep their
lines while colliding numbers are suppressed. Per-panel tick DTOs expose label
boxes/visibility, and marker boxes describe bar/flag and one-line caption geometry. No PNG export is added.

Operations: setView {view}, removeView {viewId}, renameView {viewId,name},
reorderViews {ids}, updateView {viewId,patch}, setWindow {viewId,window},
removeWindow {viewId,windowId}, renameWindow {viewId,windowId,name},
reorderWindows {viewId,ids}, updateWindow {viewId,windowId,patch}, and
hideSignal/showSignal {viewId,windowId,signalId}. Each object also has its op name.
set operations add or replace; reorder lists must be complete permutations.
View patch fields: label/description. Window patch fields: from/to/label/description;
null removes label/description. The final window cannot be removed.

renameSignal {signalId,name} updates hide references; removeSignal {signalId}
cleans them but retains dangling Links for an explicit repair/--allow-problems.
View-only edits leave normalized signals, edges, links, markers and timing intact.
insertTicks/deleteTicks keep windows at absolute ticks; fix ranges explicitly if
length changes invalidate a view. Copy a source file before --write if a separate
view variant is needed; views are data in that same document, not a sidecar file.

## Marker annotation rows

Timeline and selected-view exports place marker bars/flags directly below the
time axis, above lanes. Span tint across lanes is removed; only true boundary
lines remain. Points are inclusive; spans require positive window overlap and
clip with continuation chevrons. Shared data markers automatically repeat in
every overlapping view window; there is no hideMarkers or per-view marker copy.

Captions are one line, inside span bars when possible, otherwise right when
free, otherwise ellipsized. Point captions go beside flags (left near the right
edge). Full labels and optional descriptions remain in an escaped SVG title.
No automatic splitting of labels at `|` occurs. Spans covering >=95% of the
window use muted text. Captions never widen/squeeze the time plot.

`layoutWaveform` returns annotationRow:{box,rowCount,rowHeight} and
markerAnnotations (alias markers). Entries include original marker data, kind,
row, barBox/flagBox, box, captionBox (alias labelBox, nullable), caption,
truncated, clippedStart/clippedEnd, boundaryXs/boundaryLines and drawing geometry.
Earliest-start interval partitioning minimizes rows for reserved bars/flags and
minimal point captions; caption expansion uses remaining free space. Row height
is 24px with 8px outer padding when nonempty. axisTop is 64; top and lanes move
down by the reserved height. markerLabels is a caption-only one-line DTO list.
Panel coordinates are global, local panel.layout coordinates are body-relative.
Story export data includes these same hit/focus boxes. Consumers do not repack.
Marker-free SVG bytes stay unchanged; Marker-containing SVG intentionally moves
its former footer captions. JSON export retains source data only.
