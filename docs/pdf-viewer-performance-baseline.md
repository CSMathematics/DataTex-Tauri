# PDF viewer performance baseline

2026-12-15. Linux Tauri release builds with the performance probe, based on
`78b3004`. Phase 1 precedes the rendering fixes.

## Reproduce

```bash
pnpm exec vitest run src/components/database/PdfViewerRendering.test.tsx
pnpm run perf:tauri --runs=3 --cold-cache --require-pdf --label=pdf-cold
pnpm run perf:tauri --skip-build --runs=4 --require-pdf --label=pdf-warm
pnpm run perf:tauri --skip-build --runs=3 --cold-cache --pdf-resize --label=pdf-resize
pnpm run perf:tauri --skip-build --runs=3 --cold-cache --pdf-recompile --label=pdf-recompile
pnpm run perf:tauri --skip-build --runs=3 --cold-cache --pdf-scroll --label=pdf-scroll
pnpm run perf:tauri --skip-build --runs=3 --cold-cache --pdf-search --label=pdf-search
```

The real-app runs use the `testLatex` collection and `file_1.tex` with an
existing PDF. Set `--collection=... --file=...` for another local fixture.
Rebuild after code changes. `--cold-cache` gives each run a fresh XDG cache;
it does not clear the OS file cache. The warm directory persists between
runs. Count a run as fully warm only if every request was a cache hit.
`--require-pdf` fails if the target image did not load, or a request failed
or remained in flight.

Inspect `.perf/results/<label>-*.json`:

- `runs[].payload.pdfEvents` preserves repeated events from the first file
  selection, before any optional second open. Match `pdf:render-start` and
  `pdf:render-end` by `data.id`. These are actual queue dispatches to Tauri,
  including work that finishes after the React component is gone.
- `runs[].pdf.byPage` groups requested scales by document ID and page.
  `rasters` counts successful non-cache responses, independently of
  `cacheHits`. A request cancelled before dispatch counts as neither.
- `pdf:image` is the first image DOM insertion. `pdf:target-loaded` is the
  active image's load event at the requested zoom with a visible, nonzero
  viewport. It is not a GPU paint timestamp. `imageLoadMs` includes React
  commit and asset loading after the IPC response.
- `rssKb` and `cpuMs` are Linux live-process-tree RSS and cumulative CPU time
  at probe completion, including WebKit and the editor. They are not peak
  or PDF-only values. `cacheBytesBefore/After` measure the PDF cache only.

## Phase 1: baseline

Three-page document, fit-width, 599 × 586 px viewport, render DPR 1.5.
Medians of three cold and three fully warm runs; the first shared-cache
run was mixed (two hits, two rasters) and excluded. Compare timings only
under matching conditions. The click includes opening the editor.

| Metric | Cold | Fully warm |
|---|---:|---:|
| Requests / rasters / hits | 4 / 4 / 0 | 4 / 0 / 4 |
| Open IPC to document ready | 10 ms | 11 ms |
| Document ready to first image load | 109 ms | 76 ms |
| Document ready to target image load | 207 ms | 160 ms |
| First image load to target image load | 98 ms | 84 ms |
| Row click to target image load | 615 ms | 487 ms |
| Target IPC response to image load | 4 ms | 7 ms |
| Total native rendering time | 80 ms | <1 ms per request |
| Total rasterization / JPEG encoding | 7 / 68 ms | 0 / 0 ms |
| PDF cache growth | 188,450 bytes | 0 bytes |
| Live tree RSS / CPU time | 758 MiB / 3,980 ms | 748 MiB / 3,140 ms |

Both pages 1 and 2 requested 100% and then 93.9% in every run. The two
initial 100% requests accounted for a median 45 ms of native work on cold
opens. This is not a prediction of wall-clock savings. The next acceptance
criterion is a single dispatch at the target scale for each of those two
pages, with no intermediate image. Track timings separately from counts.

## Phase 2: initial fit

The same document, viewport and DPR, three cold and three fully warm runs
(`pdf-phase2-cold`, `pdf-phase2-warm`). All six dispatched exactly one
request per page for pages 1 and 2 at 93.9%. No 100% image, render errors
or unfinished requests were observed.

| Median | Cold | Fully warm |
|---|---:|---:|
| Requests / rasters / hits | 2 / 2 / 0 | 2 / 0 / 2 |
| Open IPC to document ready | 11 ms | 9 ms |
| Document ready to first and target image load | 97 ms | 88 ms |
| First image load to target image load | 0 ms | 0 ms |
| Row click to target image load | 507 ms | 508 ms |
| Target IPC response to image load | 37 ms | 40 ms |
| Total native rendering time | 32 ms | <1 ms per request |
| Total rasterization / JPEG encoding | 3 / 27 ms | 0 / 0 ms |
| PDF cache growth | 89,227 bytes | 0 bytes |
| Live tree RSS / CPU time | 871 MiB / 4,070 ms | 881 MiB / 4,030 ms |

Document-ready to target fell by 110 ms cold and 72 ms warm. The target
is now the first image, so its IPC-to-load interval includes initial UI
work. The warm click-to-target median rose by 21 ms and process-tree RSS
and CPU samples increased. These runs show less PDF rendering work, not
an across-the-board improvement in editor startup or memory usage.

## Phase 3: viewport resize

`--pdf-resize` requires a fit-width PDF in a right-hand split. After the
initial queue drains, the probe drives the actual splitter through four
pointer moves and holds it for 180 ms, longer than the 100 ms debounce.
It checks the preview width before release, zero dispatches during the
drag, one request per rendered page at the settled scale, and agreement
between preview and final page widths. Inspect `payload.pdfResizeEvents`
and the `pdf:resize-complete` mark separately from the opening trace.
Process and disk totals for this scenario include both operations.

The first resize build detected a 10 px change when WebKit added its
scrollbar: both pages rendered at 93.9% and again at 92.2% on open.
`scrollbar-gutter: stable` alone did not prevent that in this WebView.
Fit now uses the borderless viewport's outer dimensions, keeping the
scrollbar within the margins. The probe rejects duplicate opening requests
before starting the drag.

All three `pdf-phase3-final` cold runs opened with two requests at 93.9%
(median document-ready to target: 103 ms). Dragging from 599 to 479 px
produced a 439 px page preview with **zero** IPC dispatches during the
drag. Release produced one request each for pages 1 and 2 at 73.7%.
The active replacement image loaded 404–455 ms after release (median
414 ms, including UI work and debounce); the previous image stays in
the resized slot while the replacement is pending.

## Phase 4: same-path compilation

`--pdf-recompile` requires Node with `node:sqlite`, `pdflatex`, auto-refresh
enabled and the normal editor split. It redirects the selected file row in
the temporary database copy to a generated six-page document under a
temporary non-hidden directory in `$HOME`. It refuses `--data`. The probe
checks the selected editor path, changes zoom, scrolls into page 3 and
clicks the editor's Compile button. `payload.pdfRefreshEvents` starts at
that click, separate from the initial open and zoom. The probe waits a
further 1,250 ms after image load to catch duplicate opens.

All three `pdf-phase4-final` cold runs opened a new native document ID
exactly once and requested pages 3, 2 and 4, once each, in that order.
The active page stayed at 3, zoom at 118.9%, scrollLeft at 46 px and
scrollTop at 2,159 px. Median Compile click to image load was 833 ms
(663–843 ms), including saving and TeX execution. Median native open
invocation to image load was 225 ms; document ready to image load was
168 ms. Before the fix a successful compilation could leave the previous
image in place indefinitely, so there is no comparable refresh latency.

## Phase 5: render queue and scrolling

`--pdf-scroll` uses the same disposable fixture as `--pdf-recompile`.
After pages 1 and 2 have loaded, the probe scrolls one page at a time
to page 6 and back to page 1. Each step waits for the queue to settle
and checks that the requested image loaded at the viewport centre.
The probe requires one dispatch per page across opening and scrolling,
including zero requests on the return trip. See `payload.pdfScrollEvents`
and the `pdf:scroll-complete` mark; the opening trace is separate.

The queue coalesces waiting and running work by document ID, page,
rotation, scale and DPR. Active/buffer transitions change priority without
restarting the request. The 32-entry LRU holds response metadata and JPEG
paths, not decoded images. Releasing a document invalidates its paths,
including late results. Reusing a path avoids IPC entirely and does not
count as a native cache hit.

2026-12-16, three cold release runs each (`pdf-phase5-before` and
`pdf-phase5-final`). Both builds opened pages 1 and 2 at 93.9%. The
following figures exclude those two initial requests.

| Scroll only, median per round trip | Before | After |
|---|---:|---:|
| IPC requests / rasters / native cache hits | 28 / 4 / 24 | 4 / 4 / 0 |
| Requests on the return trip | 14 | 0 |
| Sum of IPC round-trip durations | 197 ms | 58 ms |
| Sum of native rendering durations | 54 ms | 53 ms |

Every final run dispatched only pages 3, 4, 5 and 6, once each. The 24
eliminated native cache lookups took 139 ms in the median baseline run.
IPC durations pair `pdf:render-start` and `pdf:render-end` by ID and
include native rendering. Their sum fell from 197–198 ms to 57–59 ms;
it does not measure scroll latency or frame rate. The number of new
rasters stayed the same.

## Phase 6: native rendering and the JPEG cache

2026-12-16. Linux x86-64, release test binary, DPR 1.5, seven independent
processes per case. The two A4 pages in `scripts/fixtures/pdf-render.tex`
exercise grayscale math and a colour TikZ plot. Each run forces a miss
then checks that the same request hits disk. Medians in milliseconds:

| Page / zoom | Cold total before → after | PDFium raster before → after | JPEG + write before → after |
|---|---:|---:|---:|
| Math 125% | 28 → 9 | 2 → 2 | 24 → 5 |
| Colour 125% | 32 → 19 | 4 → 3 | 27 → 13 |
| Math 300% | 134 → 41 | 9 → 7 | 124 → 32 |
| Colour 300% | 142 → 89 | 12 → 12 | 129 → 76 |

Warm hits took under 1 ms in both versions. At 125% both builds produced
1120 × 1579 images. At 300%, the old stride rounding exceeded the 10 MP
limit (2660 × 3761); the new raster is 2660 × 3759. The main gain is in
encoding, not PDFium rasterization. `jpeg-encoder` uses SIMD where supported.
Quality stays at 92 with 4:4:4 colour; only strictly neutral RGB pages are
packed into one channel in place. At 125% decoded mean absolute differences
versus the previous JPEGs were 0.049 and 0.095 per channel on a 0–255 scale
(Pillow, both converted to RGB). The files changed from 142,440 to 114,825
bytes and 269,709 to 270,616 bytes respectively.

Snapshot retries and JPEG encoding no longer hold the document lock.
A separate render gate limits simultaneous raster buffers to one. Cache
writes flush to a temporary file before atomic rename. Warm reads check
the start and end markers, not the entire JPEG stream. Existing complete
cache entries remain usable. Inactive cache maintenance moved from opening
each document to final release or clear, at most once per minute. A usage
marker records read-only visits; active IDs are rechecked before eviction.
The inactive budget is still 512 MiB with a 64 MiB cleanup target.

With 100 extra inactive folders of 100 empty JPEGs each, median process
time for the 20% page 1 smoke test changed from 6.13 to 15.26 ms before
the fix, versus 5.25 to 5.36 ms after. This includes process startup,
open, cold and warm rendering, **not** release-time cleanup. The old
`openTimeMs` stopped before the directory scan and could not show its cost.

Reproduce the native checks from the repository root with the local PDFium
build (change `DATATEX_PDF_BENCH_PAGE` to 2 or scale to 3 as needed):

```bash
work=$(mktemp -d)
pdflatex -no-shell-escape -halt-on-error -interaction=batchmode -output-directory="$work" scripts/fixtures/pdf-render.tex
XDG_CACHE_HOME="$work/cache" DATATEX_PDF_BENCH_PATH="$work/pdf-render.pdf" \
  DATATEX_PDFIUM_LIBRARY_PATH="$PWD/src-tauri/target/release/pdfium/lib/libpdfium.so" \
  DATATEX_PDF_BENCH_PAGE=1 DATATEX_PDF_BENCH_SCALE=1.25 \
  cargo test --manifest-path src-tauri/Cargo.toml --locked --release --lib pdf_renderer::tests -- --nocapture
```

For timing, select only `benchmark_pdfium_document_when_configured`, run
the compiled test executable repeatedly with those environment variables,
and exclude compilation. The fixture should be older than 120 ms.

### Six-page Tauri release check

The same `--pdf-scroll` scenario as Phase 5, including the initial two
pages this time. Three cold runs each (`pdf-phase5-final` versus
`pdf-phase6-cold`), medians across the six pages:

| Metric | Before | After |
|---|---:|---:|
| Requests / new rasters / return requests | 6 / 6 / 0 | 6 / 6 / 0 |
| Summed native render time | 84 ms | 24 ms |
| Summed JPEG + write time | 79 ms | 18 ms |
| Cache growth | 176,801 bytes | 81,600 bytes |
| Document ready to active image | 72 ms | 67 ms |

These are sparse grayscale pages. The image-load ranges overlap
(66–79 versus 60–75 ms), so the native savings do not establish an
equivalent improvement in visible latency. After one priming run,
all three `pdf-phase6-warm` runs reused all six JPEGs with zero new
rasters and zero cache growth. `pdf-phase6-refresh` also verified one
open after compiling, page 3 at 118.9%, scrollLeft 46 and scrollTop 2,159.

## Phase 7: text, search and SyncTeX

`--pdf-search` creates a disposable 100-page PDF with text and inline math.
Use it separately from `--pdf-scroll` and `--pdf-recompile`. The probe
opens the search field in WebKit, types `quartz` (20 hits on 10 pages)
then `granite` (90 hits on 90 pages). Inspect the `pdf:search-complete`
mark in `runs[].payload.marks`. `indexMs` is elapsed time between the
start and end of the scan, including IPC. `inputMs` starts at the input
event and includes the 250 ms debounce. Neither measures the next paint.
The probe checks both counts, two distinct highlights on page one,
Enter/Shift+Enter navigation and a DOM range selection after the scan.

2026-12-16, three cold-cache release runs per version. Medians from
`pdf-phase7-before` and `pdf-phase7-verified`:

| Metric | Before | Phase 7 |
|---|---:|---:|
| First scan | 171 ms | 41 ms |
| First input to completed scan | 432 ms | 306 ms |
| Second scan | 722 ms | <1 ms |
| Second input to completed scan | 984 ms | 254 ms |
| Extra layouts / glyph boxes on first query | 98 / 67,457 | 0 / 0 |
| Plain-text batches, first / second query | 0 / 0 | 13 / 0 |

First scans ranged from 169–192 ms before to 39–41 ms after. Cached
scans took 721–722 ms before and registered 0 ms in all three final runs
at integer timing resolution, not literally zero work.
The debounce accounts for almost all the remaining cached-query delay.
The `pdf-phase7-refresh` run also confirmed one document open after a
recompile, preserving page 3 at 118.9%, scrollLeft 46 and scrollTop 2,159.

The original viewer already had two page layouts at search time. It
loaded another 98, then yielded once per page even for the cached query.
The new index takes text from existing layouts and requests plain text
for the remaining pages in batches of up to eight, releasing the native
document lock between pages. It retains up to 4 million normalized UTF-16
code units per open viewer; larger documents remain searchable but pages
outside the budget require new reads. The separate geometry cache keeps
24 recent layouts, populated on demand for visible pages and navigation.
The probe rejects additional geometry requests during either scan or
new batch requests during the second scan.

SyncTeX CLI smoke check (TeX Live 2024, run from the project root):

```bash
work=$(mktemp -d)
pdflatex -no-shell-escape -synctex=1 -halt-on-error -interaction=batchmode -jobname=pdf-sync -output-directory="$work" scripts/fixtures/pdf-render.tex
synctex view -i 13:1:scripts/fixtures/pdf-render.tex -o "$work/pdf-sync.pdf"
synctex edit -o "1:124.801979:165.864670:$work/pdf-sync.pdf"
```

The first forward result on page 1 returned the point above. Inverse
lookup mapped it back to `scripts/fixtures/pdf-render.tex`, line 13.
Use the first reported point if font or engine versions differ.

## Regression cases

`PdfViewerRendering.test.tsx` runs the real React viewer and queue with
fake time, mocked Tauri and fixed viewport measurements. Phase 1 reproduced
six failures. Phase 2 promotes four to passing tests: initial fit-width,
initial fit-page, adjacent-page preloading and hidden-panel sizing. It also
covers delayed measurement, a landscape saved page in a portrait document,
manual zoom coalescing and switching documents during a pending zoom.
Phase 3 covers both resize axes, pausing during a drag, rotation, zoom
limits, preserving reading position, thumbnails, fullscreen and restoring
fit or manual zoom after a hidden tab becomes visible again.
Phase 4 promotes same-path refresh to a passing test and covers late or
failed opens, temporary truncation, hidden previews, stale SyncTeX jumps,
page count and paper size changes, and preserving zoom and scroll.
`useCompilation.test.ts` covers build ownership, watcher filtering,
fallback polling, disabled refresh, failure and cancellation. Phase 5
promotes the last expected failure (scrolling to a preloaded page) and
covers promoted waiting and running requests, rapid reversals, bounded
virtual slots in a 500-page document, thumbnails and retries.
`pdfRenderQueue.test.ts` checks independent cancellation, priority changes,
shared failures, exact cache keys, eviction and document invalidation.
Phase 7 covers normalized Greek, ligatures, multiline highlights, missing
glyph boxes, separate columns, rotated selection and page coordinates,
single and repeated hits, failed pages, hidden viewers and cancellation
across queries and revisions. `usePdfState.test.ts` checks out-of-order
SyncTeX results, stale tabs, signed coordinates and relative source paths.
The native batch test compares plain text against the layout text on
the first and last pages of `DATATEX_PDF_BENCH_PATH`.

The separate Rust `benchmark_pdfium_document_when_configured` smoke test
also read 1, 10, 100 and 500-page synthetic math/TikZ documents and verified
cold rendering and warm cache reuse for page 1. Its debug-profile timings
are not comparable with the release numbers above.
