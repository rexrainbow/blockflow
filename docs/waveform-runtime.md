# Synchronous waveform runtime

Phase 1 implements integer-time waveforms in `schema/waveform.schema.json` and
`src/lib/waveform/index.js`. The runtime owns normalization, validation, stored-state
checks, editing, SVG geometry and VCD import. Claude owns the editor page and GUI
acceptance. Story chapter embedding is covered by [Story runtime](story-runtime.md).
The standalone [Waveform CLI](waveform-cli-readme.md) provides
waveform-edit.mjs for editing/rendering/VCD. WaveDrom remains a later phase.

## API

```js
import {
  parseWaveform,
  validateWaveform,
  waveformProblems,
  snapWaveformTime,
  applyWaveformOps,
  layoutWaveform,
  renderWaveformSvg,
  importVcd,
  listVcdSignals,
} from '../src/lib/waveform/index.js';

const document = parseWaveform(input);
const problems = waveformProblems(document);
const result = applyWaveformOps(document, [{ op: 'moveEdge', edgeId: 'trigger_start', to: 1 }]);
const svg = renderWaveformSvg(result.document);
```

All calls are synchronous, DOM independent and perform no filesystem/network work.
Input objects are retained intact. Normalized results and edit results own their
data. Errors contain `path` and a field/operation path in the message.
`validateWaveform` checks structure and returns `{ok:true}`. `waveformProblems`
checks structurally valid stored state. Parsing/rendering never follows a link or
moves an edge as a side effect.

## Document

A document contains format `blockflow-waveform`, version 1, title (default
`Waveform`), nonempty timescale text, positive length and ordered signals. All
times are nonnegative safe integer ticks; phase 1 rejects fractional times.
The time interval displayed is `[0,length]`, with value segments half-open.
A change exactly at length is permitted. Timescale is descriptive, such as `clk`
or `1ns`. It does not silently convert timestamps.

Optional `grid: {ticksPerBit,offset,label?}` defines a uniform bit grid. ticksPerBit is a
positive integer and offset defaults to 0. It is a drawing/snapping guide, not a
constraint that every transition must land on a bit boundary. `snapWaveformTime`
rounds finite interaction coordinates to the nearest integer tick or existing bit
boundary (`level: 'tick' | 'bit'`). Ties go later, results are bounded by the capture,
and bit snapping requires a bit boundary in the capture. It does not scan lanes.

Signals contain `id`, optional label (defaults to id), positive width, optional
scope text, optional Blockchart `port: 'Module.port'`, changes and optional
`style: {color: '#RRGGBB'}`. Scope is a display path, not a clock domain. Port is
syntax-checked here. Story integration uses `wiresForPort` to resolve rendered
connectivity; absent/unconnected ports have no associated wires. See
[Story runtime](story-runtime.md#references-and-fingerprints).
Signal, edge and marker IDs use `[A-Za-z_][\w.-]*`, with separate namespaces.
Signal IDs and marker IDs are unique in their lists; edge IDs are document-wide.
Text must be XML representable. Bus text is limited to 4096 characters; widths to
4096 bits.

Changes use `[t,value,edgeId?]`. Each lane requires an initial value at 0, followed
by strictly increasing times and actual value changes. Equality is exact JSON
scalar equality. Bit values are numeric 0/1 or lowercase x/z. Bus values are
nonnegative safe integers or nonempty display text. Numeric decimal/0x/0b text
must fit the bus. Explicit `b[01xz]+` vectors must fit its width. General text and
whole-bus x/z labels are supported. Wider exact values can use vector/numeric text.
Only real transitions after time 0 can be link endpoints. Initial values may carry
names but cannot be linked or moved away from 0.

Phase-1 tuples remain readable when later phases widen time types or introduce
optional per-change min/max metadata. Phase 1 accepts only two/three-item tuples
and has no uncertainty or clock-domain interpretation today.

## Links, markers and checks

Links contain `from`/`to` edge IDs and optional label, nonnegative expected delay
and boolean locked. References use names, never stored indices or timestamps.
Dangling links are retained and produce `MISSING_EDGE` problems at links[i].from/to.
A reference resolving to an initial/non-transition value is structurally invalid.
Duplicate links may describe the same pair and share its SVG selection identity.

`DELAY_MISMATCH` reports actual target-minus-source time differing from delay.
`BEYOND_LENGTH` reports changes and markers outside length. Every problem contains
`{path,code,message}`. A cursor marker is `{id,t,label?,description?}`; a span is
`{id,from,to,label?,description?}` with from < to. Markers do not create edge identities.

## Grid labels

Optional `grid.label` names the grid period for display, for example
`{ticksPerBit:10, offset:0, label:"T"}` for clock-cycle notation. It is nonblank,
single-line plain text, 1..32 Unicode code points, without control characters
(including tabs/newlines or Unicode line separators). XML markup characters are
escaped as text. Whitespace is preserved; choose a concise prefix.

The renderer always inserts **one separator space**: `T 0`, `T 1`, or `C 0`.
Absent label uses `bit`, rendering `bit 0` as before; normalization does not add a
label property when absent. Existing unlabeled SVG bytes are unchanged.
The compatibility metadata stays `data-role="bit-grid"` and `data-bit`; consumers
continue using those attributes for all grid types. No neutral alias is added.

This field is display-only: ticksPerBit/offset, bit snapping, encodeBits and edit
time-warp rules retain their existing meaning. encodeBits still uses a bit period,
even if the grid prefix says T/C. VCD import does not synthesize a grid or label;
it continues to import source-tick changes and timescale as before.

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

## Transactional operations

`applyWaveformOps(document, operations, {allowProblems:false})` returns
`{document,diff,problems}`. Diff uses the existing JSON Pointer format. The original
is unchanged on success or failure. Operations must produce structurally valid
state individually; stored-state problems are checked after the complete batch.
Missing links can therefore be repaired by a later operation. Unknown operation
fields fail. `allowProblems:true` permits draft missing/delay/length problems; it
never bypasses structural errors or named-edge protections.

| Operation      | Fields and behavior                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| moveEdge       | `edgeId,to`, or `signalId,t,to` for an unnamed transition. It never sorts across neighbours.                                                                                                                 |
| shiftRange     | `from,to,delta`, optional distinct `signalIds`. Moves changes in [from,to). Initial values remain at 0; an attempt to shift one fails.                                                                       |
| insertTicks    | `at,count` with positive count. Extends length, holds existing values, shifts later transitions/annotations and the first-bit offset. Inserting at 0 retains initial values at 0.                            |
| deleteTicks    | `from,to` within length. Removes that duration, rebases later changes, holds the state at to at the cut boundary, coalesces unnamed repeats and shortens length. A full-duration cut is refused.             |
| setValue       | `signalId,from,to,value`. Sets [from,to), splits boundaries and coalesces values.                                                                                                                            |
| encodeBits     | `signalId,bits,zeroHigh,oneHigh`. Replaces a bit lane using grid period/offset, with low idle outside the packet. High durations range from 0 through ticksPerBit, supporting NRZ as well as DShot 6/3 of 8. |
| nameEdge       | Select by `signalId,t` or an existing `edgeId`, and supply `name`. References can be updated in the same batch with setLinks.                                                                                |
| followLocked   | Optional `edgeId` chooses the starting source; otherwise follows all locked components.                                                                                                                      |
| setSignal      | `signal` adds a lane or replaces the lane of the same id at its existing position.                                                                                                                           |
| setLinks       | `links` replaces the complete link list.                                                                                                                                                                     |
| setMarkers     | `markers` replaces the complete annotation list.                                                                                                                                                             |
| updateDocument | `patch` can set title, timescale, length and grid.                                                                                                                                                           |

moveEdge/shiftRange follow outgoing locked links by default; `followLocked:false`
disables that behavior for that operation. With expected delay, target time is
source time plus delay. Without delay, the previous source-target offset is
preserved. Plans are committed together; conflicting converging paths, impossible
cycles, negative times and crossings of neighbours reject the operation. Consistent
cycles terminate. Reading a file never performs this editing behavior.

shiftRange moves annotations by default when all lanes are selected, and leaves
them in place when signalIds is supplied. `includeMarkers` overrides that choice.
Time insertion/deletion moves marker endpoints and offset but preserves the bit
period and declared expected link delays. It can therefore produce a delay problem;
repair links/follow them explicitly in the batch or allow a draft problem. Deleting
referenced edges is refused; remove their links first if deletion is intended.
Spans entirely erased by a cut are removed, while point markers inside it clamp
to its start. setValue/encodeBits refuse to erase named transitions. Explicit lane
replacement remains available, with final reference checking.

## SVG and geometry

`layoutWaveform` returns an owned document and display geometry including lane y,
visible segments and edges. `renderWaveformSvg` uses this geometry. Options are
`from`, `to` (default entire capture), pixelsPerTick (24), laneHeight (56, minimum
40), labelWidth (160, minimum 40), tickStep (1) and idPrefix (default
`blockflow-waveform`, identifier syntax), and linkRoute (auto). pixelsPerTick accepts every finite value greater than 0, including subpixel zoom
(e.g. 0.05); laneHeight/labelWidth still have their 40px minimum. Pixel dimensions can be fractional;
model times remain integer. Choose different idPrefix values for multiple inline
SVGs sharing a page. Labels are on the left, with clipping; bus segment text is
clipped to the segment. x/z have distinct labelled drawing.

The vertical bounds have distinct purposes:

| Geometry      | Included region                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lanesBottom` | Lane area from `top` through the last lane's lower allocation edge, including grown local gutters. Excludes rail measurement footer rows, the annotation area above top and bottom margin. |
| `plotBottom`  | Tick-grid extent: lane area plus rail measurement footer rows and 16px of plot padding. Includes no marker footer.                                                                         |
| `height`      | Complete SVG sheet, including the annotation area above top and bottom margin.                                                                                                             |

`lanesBottom` is the internal `laneAreaBottom`, not the last waveform stroke
(which is at lane centre +/-12). An empty lane list has lanesBottom equal to top.
Captions do not affect plot width or time scale. A changed annotation-row count shifts lanesBottom and plotBottom by its reserved height. Use actual lane
and gutter geometry; nominal laneHeight cannot recover grown bounds. Story exposes
both bounds unchanged in waveformView. Consumers choose which bound to use.

### Local causal links and rail fallback

`linkRoute: 'auto' | 'local' | 'rail'` is a **renderer option only**. Authoring
schema/data stay unchanged; do not save route/linkRoute on a waveform or link.
Local links use a single cubic Bezier between **adjacent, distinct lanes**.
Both endpoint tangents are horizontal. The path begins at the source edge centre
and stops 2px before the target centre, toward the source; its 9x9px arrow points
horizontally into the actual target anchor. Reversed tick order mirrors the curve.
Equal ticks use a 16px horizontal bulge (8px more per allocated track), choosing
the side with more room, ties to the right. Default controls meet at mid-x; further
tracks separate controls by 6px per side to keep repeated links distinguishable.

Auto and local have the same routing policy. Adjacent lanes use an S-curve
(up to eight controls per gutter); other links, same-lane links, short nonzero
intervals <=4px, and overflow controls use a side arc. The arc leaves and enters
horizontally, bows through the intermediate lanes, and stays inside the plot.
Choose the side with more room (right on ties), then the opposite side if needed.
Cross-lane arcs use three joined cubics: a horizontal-to-vertical turn within
6px of the source, a fixed-x vertical middle, then a turn into the target. End
and join tangents remain continuous in direction. The base offset is
24 + 4 * min(lane distance,32) px; same-lane loops use a 12px base and retain two
joined cubics. Candidates move in 2px steps, reserving 8px separation from earlier
arcs sharing a tick or overlapping vertical spans. The fixed-x middle stays at
least 2px off transitions in all spanned lanes (including endpoints) and bit-grid
lines, and avoids text corridors of dense local bundles. End turns span at most
6px of height, so an isolated crossing is distinct from a sustained run.

Three or more distinct labelled sources converging on one target in one gutter
may replace their local S-curves with side bows (reason="annotation-space"). The
bows reserve a label-width inset, leaving a clear text column between endpoints
and their vertical middles. Repeated copies of one source do not trigger this rule.
A same-lane loop also avoids the adjoining local label's right-side column.

Clearance search evaluates up to 513 free candidates per side (occupied offsets
do not consume that budget). If there is geometric room but no zero-penalty
candidate in that bounded search, retain the best arc and expose bow.clearance:
{status:"limited",reason:"no-clear-position",margin:2,step:2,
maxCandidatesPerSide:513,penalty}. Penalty sums transition/grid margin deficits
and blocked text-corridor height; this is an explicit limitation, not a claim of
full clearance. No sample points are filtered. A white 5px halo below
arc strokes distinguishes crossings from lane traces/value boxes. Crossings are
intentional; consumers must not mistake a crossing for running along a transition.

Only an arc whose control hull cannot fit on either side uses a rail
(`reason: "arc-no-space"`). Forced rail retains the exterior orthogonal geometry
(`reason: "forced"`). Visible links allocate in author order, including duplicates;
missing/out-of-view endpoints consume no tracks and are skipped in SVG while
retained in authoring data. The former forced-local 32-track limit is removed;
the overall 512-link render limit still applies.

Curve control tracks and annotation rows are independent. Annotation rows reserve
36px, with 16px total padding and 24px reserved waveform bands. They grow
gutters/lane spacing only for overlapping final label/dimension boxes;
laneHeight remains nominal minimum pitch. Use actual lane y geometry. Rail path
vertices, label/dimension placement and nominal lane geometry are unchanged when
all links are forced to rail; its arrow follows the incoming vertical tangent.

A delayed link adds thin tick-extension/dimension strokes between actual endpoint
x coordinates. Its label combines optional authored text and expected delay/unit,
e.g. start HI / 1 clk (a middle dot separates them in SVG). SI scales use a multiplier,
e.g. 2 x 1ns. The value is the authored expected delay, even for a draft mismatch;
rendering does not change endpoints. Zero-distance measurements remain explicit.
Without delay, only the optional authored label is shown. Local text first tries
horizontal centring on its curve's x-span, in each free row above/below the middle.
This centring is tried even for text wider than the curve; if its own curve blocks
that box, the same candidate is not accepted by hiding the stroke. Next choice is
4px beyond the rightmost curve/endpoint anchor, across available rows. If both are blocked, a position
4px before the left end is preferred over moving far away; the final fallback
moves further right past obstacles. Candidates preserve at least 2px clearance
from certified sub-curve hulls/arrows and 4px between annotation boxes.

Arc labels use the middle lane gutter of their endpoint span, rather than the
footer, with centre/left/right/shift placement. When a sheet contains arcs, long
non-rail labels wrap to a fixed 144px width, independent of zoom; complete text remains in
label.text and label.lines holds the drawn lines. This keeps the same line breaks at Fit and normal scales; full text is retained. label.height is 16 + 14*(line count-1), with y still
the first baseline. Unwrapped labels omit lines/height. Use the complete height
for hit boxes. Gutter rows grow to hold all lines and the dimension. Without arcs,
the existing single-line packing/width behavior remains unchanged.
Arc sheets reserve annotation rows in author order, independent of horizontal
intervals, with ceil((label height + 18px if delayed)/36) rows per annotation.
annotationRow exposes the reserved first row; row is the actual chosen row.
This intentionally forgoes some wide-view row sharing to keep zoom height stable.
Placement tries boxes within 16px of the curve's horizontal span, growing nearby
rows before a farther placement. If no nearby box is available in the bounded
row search, preserve a drawable, collision-free sheet and expose
labelClearance:{reason:"no-nearby-space",gap}. Narrow crowded plots may need this
fallback (for example local-routing at 7px/tick); proximity is not silently claimed.

On sheets without arcs, initial row assignment packs label/dimension x intervals;
non-overlapping boxes can share rows. Exact final boxes are checked in 2D, adding rows for true overlaps and
removing unused trailing rows when the compacted placement remains valid. Row/side
choices are deterministic in author order. Labels may use lower gutter padding in
the last row. A curve without a label/dimension needs no annotation row. Curves
keep their existing control-track index and control-point x rule; endpoint y changes
follow the compacted lane spacing. APB uses at most two PENABLE/PREADY rows at 24px/tick and 7px/tick
(currently one after final box compaction). This is layout geometry only, not a stored document change.
SVG width grows only for actual annotations. On arc sheets, the right margin
uses actual Link geometry rather than a generic extra rail allowance. Marker captions never add width.
Fit still depends on the caller's viewport, name-column width and minimum zoom;
the runtime cannot guarantee a sheet fits an arbitrarily narrow viewport. A rail link with delay has a dedicated measurement
row below the lanes (36 pixels/row), since no free local track is guaranteed;
marker annotation rows sit above the lanes, independently of these measurements. The rail path retains the exterior
orthogonal topology and does not traverse that measurement row.

`layoutWaveform` adds `gutters:[{index,top,bottom,trackCount,linkCount}]` and `linkRoutes`:
`{index,link,route,reason?,gutter?,track?,from,to,pathKind,points,curves?,bow?,samples,arrow,row?,labelPlacement?,label?,dimension?}`.
Endpoint geometry contains signalIndex/signalId/t/x/y. For pathKind="cubic",
points is the four-point control polygon `[start,control1,control2,end]`, **not** a
polyline or sampled curve; end differs from the target anchor by 2px. samples has
65 evaluations at t=0..1 (64 uniform steps), for approximate lengths/hit utilities.
Use the cubic itself or SVG getPointAtLength for precise hit sampling. For an arc, curves is an array of four-point cubic polygons and bow contains
side (+1 right/-1 left), sideX and reach. Arcs have pathKind="cubic-chain": cross-lane arcs have three curves, ten flattened
points and 193 samples; same-lane loops have two curves, seven points and 129
samples. Shared joins occur once in the flattened points/samples. Render/hit-test each curves entry as a cubic. For
pathKind="polyline" (rail), points is the existing ordered path vertices and samples
copies those vertices. arrow includes tip/direction/three polygon points.
Label collision avoidance subdivides each cubic exactly with six de Casteljau
bisections and reserves the resulting 64 control hulls' bounds. These are certified
bounds of continuous sub-curves, not samples or the overly broad original hull.
Rail stroke intervals, arrows, dimension boxes and prior text boxes are also checked;
labels contain text/x/y/width; dimension contains x1/x2/y/delay. Only rendered links
appear. Gutter index is the lane above it. Gutter trackCount now means packed
annotation rows; linkCount counts non-rail curves. Route track retains its original
curve-control slot; row is the independently packed annotation row, and
labelPlacement is center/right/left/shift. Centred text uses SVG middle anchoring;
left-side text uses end anchoring at x+width. label.x remains the conservative
box left edge, so the visible text aligns with the selected side despite font metrics. label x/y/width and dimension x1/x2/y/delay
retain their field meanings. Forced rail geometry and placement remain unchanged. Geometry is owned
and deterministic for the same input/options. Existing explicit display limits apply.

Link stroke/arrow/text use the dark orange accent #c2410c. Path width is 1.6px;
dimensions remain 0.7px at 0.55 stroke opacity. Link text remains fully opaque.
Text contrast exceeds 4.5:1 against white and the span's 20%-yellow-on-white fill.
Link groups paint after marker boundary lines; spans never tint the lane area.
Unlinked SVG bytes remain unchanged; linked SVGs intentionally change.

The outer link group keeps data-link/data-from-edge/data-to-edge and adds data-route.
All route strokes, incoming arrow, label and dimension strokes remain inside it;
roles are link-path, link-arrow, link-label and delay-dimension (with data-delay).
Arcs also have link-halo (pointer-events="none") inside the identity group.
Consumers select the whole link group by its existing identity. Story waveformView
uses these final lane y values and SVG dimensions without recomputing layout.

### Marker labels and SVG identity

Every timeline and view panel reserves `annotationRow` immediately below the time
axis and above the first lane. Spans are 16px bars at their clipped times; a
continuation chevron marks each clipped end. Only true span endpoints inside the
window draw thin boundary lines through lanes. There is no lane-area tint. Point
markers draw a small flag and a dashed lane boundary. Points are inclusive at
both ends; spans require positive overlap (a zero-length boundary touch draws
nothing). Overlapping windows independently repeat the same marker data.

Packing sorts reserved time intervals, then uses earliest-start interval
partitioning into the minimum non-overlapping rows for those intervals. Point
reservations include their flag and minimal caption room, preferring right,
switching left near the right edge. Adjacent spans can share a row. Captions
expand into free space without adding rows: inside a span if they fit, otherwise
right of it if the full caption fits, otherwise ellipsized inside. A point caption
uses its flag side. All captions are one line, XML-escaped, Unicode-safe and
bounded by the plot; an extremely narrow bar may have no visible caption. The
full label/description always remains in the group's `<title>`. Spans covering
at least 95% of a window have muted text. No text changes plot width or scale.

`axisTop` stays at 64; `top` is the start of the lane allocation, after annotation
space. `annotationRow` contains `box`, `rowCount` and `rowHeight` (24px, plus 8px
outer padding when nonempty). Empty rows reserve no height or SVG markup.
`markerAnnotations` (also `markers`) carries original marker fields and `marker`,
`kind`, `row`, `anchorX`, `barBox` or `flagBox`, `box`, `caption`, `captionBox`
(also `labelBox`, null when no caption fits), `fullText`, `truncated`,
`clippedStart`, `clippedEnd`, `muted`, `boundaryXs`, `boundaryLines`, continuation
polygons and point flag geometry. All boxes are top-left rectangles. Boundary
lines contain x/y1/y2 from lane top to lanesBottom. Consumers use these DTOs for
hits and highlighting, never measure or repack them. Panel DTOs translate every
box, polygon and line into page coordinates; local `layout` remains body-local.
Story presentationData exposes the same fields for legacy timelines and panels.
`markerLabels` remains a caption-only list with id/x/y/width/height/row, anchorX,
lines (one item), fullText and truncated; y is the text baseline.

SVG roles are marker-span-bar, marker-continuation, marker-flag,
marker-flag-stem, marker-boundary and marker-label, all within data-marker groups
with data-marker-kind and data-marker-row. Authoring data and marker ordering
are not modified. Views have no copied marker list and no hideMarkers option.
Marker-containing SVG intentionally changes; marker-free SVG is byte-identical.

| SVG identity                               | Meaning                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------- |
| data-signal                                | Lane/segment/edge signal ID. Lane groups optionally expose data-port.                 |
| data-role=value-segment, data-from/data-to | The visible half-open tick interval of a value segment.                               |
| data-edge                                  | Transient signal:t selector for each visible transition.                              |
| data-edge-id                               | Stable edge name, present only when authored.                                         |
| data-link                                  | Stable `from -> to` edge-name pair on the group containing its path, arrow and label. |
| data-from-edge/data-to-edge                | The two edge IDs of that link.                                                        |
| data-marker                                | Marker or span ID on its drawing group.                                               |
| data-role=tick-grid / bit-grid             | Tick/bit grid lines, with data-t and optional data-bit.                               |

SVG is escaped and deterministic for identical input/options. Grid output is
limited to 10000 lines, lanes/links to 512 each, annotations to 2048, visible
segments plus edges to 50000, and dimensions
to 10 million pixels. Exceeding a limit
reports a field-path error. Use a narrower time window or coarser tickStep for
large captures; a smaller window also bounds bit-grid output.

## VCD import

`importVcd(text, options)` reads the wire/reg subset: timescale, scope/upscope,
var declarations including identifier aliases and optional ranges, enddefinitions,
dump blocks, nondecreasing integer timestamps, scalar 0/1/x/z and binary vectors.
Real/strength/other declaration types are rejected clearly. Short vectors are
zero-extended, or x/z-extended when their leading state is unknown/high impedance.
Bus vectors remain exact padded b-text; scalars become bit values. Same-timestamp
writes keep the last value; redundant changes coalesce. Undumped initial state is
x. Generated IDs are sanitized full hierarchy names with deterministic collision
suffixes; label/scope retain the original reference and hierarchy. Import creates
no edge IDs or causal links.

Options `signals` chooses exact scoped VCD references, with or without the declared
range suffix (for example top.data or top.data[3:0]). Unknown selections fail.
`from/to` select a source-tick window; output rebases to 0 with the held value at
its beginning. The default end is the final timestamp, or 1 for a time-0-only dump.
Changes exactly at the end are retained. `timescale` optionally converts SI
1/10/100 s/ms/us/ns/ps/fs units using exact arithmetic. Fractional converted ticks
are refused. `title` sets the resulting title.

Defaults bound UTF-8 input to 16 MiB, selected signals to 256 and processed/stored
changes to 200000. maxBytes/maxSignals/maxChanges can be supplied explicitly.
Declarations default to a limit of 100000 (`maxDeclarations` can override it);
an independent cap bounds tokens to 2 million. Aliases
count toward selected lanes and stored changes. Unselected vectors do not allocate
initial-value buffers. Unknown identifier codes, width mismatches, decreasing time,
unsupported values and unterminated directives/dumps fail with paths. Data with
no timescale uses tick and can be imported without physical conversion.

### Inspect VCD before importing

`listVcdSignals(text, { maxBytes, maxDeclarations, maxChanges })` uses the same
parser and field-path errors as import, validating the full capture without
allocating initial values or change buffers. Options have the same defaults as
import. `maxChanges` bounds processed value tokens; selected/stored lane limits
do not apply to inspection. Malformed values/dumps after the header still fail.

```js
import { listVcdSignals, importVcd } from '../src/lib/waveform/index.js';
const capture = listVcdSignals(text);
// capture.signals: [{ name: 'top.data[3:0]', reference: 'top.data',
//                     width: 4, type: 'reg', scope: 'top' }, ...]
// capture.timescale: '1ns'
// capture.firstTimestamp: 0; capture.lastTimestamp: 16
const waveform = importVcd(text, { signals: [capture.signals[0].name] });
```

`name` includes the declared range suffix; `reference` omits that suffix.
Both are scoped names accepted by `importVcd` selection. `scope` is the dotted
scope path, empty at the root. Aliases are separate entries in declaration order.
The result contains no imported waveform or `changes`. Timestamps are source ticks:
the first explicit timestamp or implicit time-0 value event, and the last timestamp.
Both are 0 for a capture with no timestamps/value events. A time-0-only import
still defaults to duration 1, as documented above; inspection reports the actual 0.
Missing timescale returns `tick`; inspection does not perform time conversion.

## Fixtures and integration

`tests/fixtures/waveform/dshot.json` includes a bit clock, trigger, HI timer,
1/0/1 DShot data, receiver sampling, locked links, a bus and annotations.
`small.vcd` covers scope, vector, scalar and x/z input. Runtime tests cover schema
agreement, ownership, editing rollback, locked chains/cycles, integer snapping,
SVG identities/XML, local/arc gutter growth and no-space rail fallback and bounded VCD/window/conversion behavior.
`local-routing.json` adds shared gutters, an upward link and a cross-lane arc. The renderer needs
no GUI geometry, and the GUI can consume the same API and metadata directly.

## Named views and stacked windows

Optional `views` stays inside the waveform document. A view has `id`, optional
`label`/`description`, and a nonempty ordered `windows` array. Each window has `id`,
safe-integer `from`/`to`, optional `label`/`description`, and optional distinct `hide`
signal IDs. View IDs are unique in the document; window IDs are unique in their
view. Neither list is an include list: every existing or newly added signal is
visible unless explicitly hidden. Empty `views: []` is supported.

Windows are independent absolute ranges: overlaps and gaps are allowed. Signals,
links, grid and markers remain a single shared dataset. A Link is drawn in **every**
window containing both endpoint ticks (inclusive) with both signals visible.
Signals retain declaration order and their value at the window's starting tick.
Marker points are inclusive; marker spans are clipped to the visible range.
View edits never edit data timing. insertTicks/deleteTicks do not silently warp
view ranges; shrinking data can leave a window with an authoring problem.

`parseWaveform`/schema reject malformed structure, unsafe/fractional ticks, duplicate
IDs, duplicate hide entries and unknown fields. Negative/out-of-capture ranges or
from >= to remain stored and produce `WINDOW_RANGE`. Unknown hidden IDs produce
`MISSING_SIGNAL`; no visible signals produces `EMPTY_WINDOW`. These are soft
`waveformProblems`, not parse errors. The selected renderer draws an explicit
problem placeholder for range/empty windows; unknown hide IDs are reported while
known visible lanes still render. It never silently clamps authoring ranges.

Use `layoutWaveform(document, {view:'stages',width:1200})` or
`renderWaveformSvg(document, {view:'stages',width:1200})`. Without `view`, even a
file containing views keeps the original single timeline and byte-identical SVG.
Unknown selected views are option errors. `from`/`to`/`pixelsPerTick` cannot be
combined with a selected view. width defaults to 1200 (320..100000), panelGap to 24
(0..10000). laneHeight, labelWidth, tickStep, linkRoute and idPrefix remain options;
labelWidth must leave 80 units for the plot. Each window uses a fixed plot width: width minus labelWidth. Marker text never
widens the page or reduces its scale. Forced/fallback exterior Link rails alone
reserve their actual geometry margin; text never contributes to that margin.
Auto tick steps use the widest absolute tick number plus 10 pixels, at least 18
pixels per step, with 1/2/5 nice integer steps. Endpoint text is bounded inside the
page; step selection also checks those clamped boxes. An explicit dense step keeps
its grid lines while colliding labels may be suppressed. At the maximum safe tick
step the same suppression protects otherwise-colliding endpoint labels. Per-window fixed scale is not authored yet;
the separate window model leaves room for it without changing the signal model.

### Layout and SVG contract

A selected layout contains document, viewId, width/height, titleBox/titleLines,
ordered panels, flat linkRoutes, linkPanels, notDrawnLinks and selected-view
problems. The DTO is structured-cloneable. Each panel contains:

- `id` (window ID), viewId/windowIndex, source window, from/to and pixelsPerTick;
- global `box`, `titleBox`, `bodyBox`, lanes/y, ticks/x/y, marker boxes/label boxes
  and resolved link geometry (including points, samples, curves, arrows, labels
  and dimensions);
- `tickToX: {origin,xAtOrigin,pixelsPerTick}` so x is xAtOrigin +
  (absoluteTick - origin) * pixelsPerTick;
- `invalid`, problems and the local single-timeline `layout` used to paint the
  nested SVG. Local geometry uses the bodyBox origin; public panel/hit geometry
  above is in page coordinates. Invalid panels have layout/tickToX null.
- `ticks` keep their true time x, with separate labelX/labelY/labelBox and
  labelVisible. Hiding a number never changes its tick grid or tickToX mapping.
- `annotationRow` and `markerAnnotations` expose the geometry described in
  [Marker labels and SVG identity](#marker-labels-and-svg-identity), in global
  coordinates. Captions are one line, not footer text.

Each global link route carries its original data `index`, viewId and windowId.
`linkPanels` maps every original Link index to its ordered window IDs, preserving
separate duplicate Link records. `notDrawnLinks` contains each Link drawn nowhere,
with its original index/link and per-window reasons: missing-edge, hidden-signal,
outside-window or invalid-window. Nothing is deleted or rewired.

`renderWaveformLayoutSvg(layout,idPrefix?)` paints that DTO without recomputing
layout. SVG groups expose data-role="waveform-panel", data-view and data-window;
existing signal/edge/link/marker attributes remain inside them. Definition IDs are
scoped by panel index under the requested idPrefix. Consumers must scope hits by
window, since one data identity can appear in several panels. GUI/Story must use
runtime geometry, not independently crop, route or re-stack panels.

Limits: 64 panels, 4096 displayed lanes, 8192 displayed Links and 200000 displayed
segments/edges across panels; the existing per-timeline limits and maximum scene
height 1e7 still apply. These are render limits, not authoring restrictions.

### View operations

All use applyWaveformOps and retain atomic preview/diff/allowProblems behavior:

| Operation                   | Fields                                                        |
| --------------------------- | ------------------------------------------------------------- |
| setView                     | `view` adds/replaces a complete view at its existing position |
| removeView / renameView     | `viewId`; rename also requires `name`                         |
| reorderViews                | `ids`, a permutation of all current view IDs                  |
| updateView                  | `viewId,patch` with label/description; null removes either    |
| setWindow                   | `viewId,window` adds/replaces a complete window               |
| removeWindow / renameWindow | `viewId,windowId`; rename also requires `name`                |
| reorderWindows              | `viewId,ids`, a permutation of that view's windows            |
| updateWindow                | `viewId,windowId,patch` with from/to/label/description        |
| hideSignal / showSignal     | `viewId,windowId,signalId`                                    |
| renameSignal / removeSignal | `signalId`; rename also requires `name`                       |

Removing the final window is a structural error. Removing the final view leaves
views: []. hideSignal requires an existing signal, is idempotent and uses hide
only. showSignal can remove an orphan hide reference; an empty hide list is
omitted after these edits. renameSignal updates/deduplicates all hide references,
retaining display text, edge IDs, links and ticks. removeSignal cleans hide but
retains Links; missing-edge diagnostics require fixing links in the same batch or
allowProblems:true. View/window renames do not silently edit external Story files;
Story reference checking reports stale selections. XML-invalid labels and bad
permutations roll back the batch.

Example: `examples/waveform/staged-capture.json`. Runtime and offline CLI tests
cover overlap, omission, initial state, soft drafts, edits, byte compatibility,
global hit geometry and isolated CLI export.
