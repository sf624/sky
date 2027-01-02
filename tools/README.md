# Tools

Tools that test the page in headless Chrome. They prove that a change leaves the picture as it was, or show how it changed. They are not part of the site: the Pages workflow leaves `tools/` out.

What to look at in a change, and why (stills, flight, the wrap, GPU time), is in [docs/development.md](../docs/development.md#judging-a-change). This file says how the tools do it.

`make-stars.py`, which builds the star catalogue, is described in [The star catalogue](../docs/development.md#the-star-catalogue). The recording tool below shares the test clock and the browser with the checks.

They need Node 22 and a Chrome or Chromium. The page's modules (`js/*.js`) are ES modules to Node through `package.json` (`"type": "module"`), so the unit tests import them on any Node 22. The tools have no npm dependency; `package.json` names only ESLint and its list of globals, for the lint (see [Checking the code](../docs/development.md#checking-the-code)). Python only for the two data builders.

`lib/shader-loader.mjs` reads a page's `js/shaders.js` synchronously on all
versions of Node 22. It joins the module's imports before it and supplies the
module's own file URL. `stamp.mjs` uses it for the shader and data lists.
`ref/air.mjs` uses it to read the page and still exports `PAGE`, `joinModules`
and `shaderLoader`. The reader returns `null` for older pages without `js/shaders.js`.

```sh
node tools/sky.mjs check --base origin/main     # every check, this tree against main
node tools/sky.mjs help                         # all commands and options
```

## Commands

Every command that loads the page takes `--page DIR`: the directory that holds `index.html`. The default is this repository. A local server serves it (no cache, the right MIME types for `.js`, `.mjs`, `.css`, `.glsl`, `.bin`), so pages that load modules and shader files work too.

Output goes to a folder of its own for each run, under `tools/out/` (ignored by git): `tools/out/check/<time>-<pid>/`, for example. `--out` names another place.

`--base` takes a directory, or a git revision of this repository (`origin/main`, `HEAD~1`, a SHA). A revision is exported with `git archive` into a temporary directory, which is deleted at the end.

| Command | What it does |
|---|---|
| `trace [--view NAME \| --q QUERY] [--frames N] [--ms MS] [--size WxH] [--out FILE]` | Writes the GL trace of a view of `views.json` to the end of its run, or of a query (default: the page as it opens, flying, 12 frames of 16 ms). The size is 480x270 unless `--size` says otherwise. |
| `trace-diff A B [--ignore CLASSES] [--max N]` | Compares two traces. Prints the first differences by canvas, frame and call, then a summary. Exit status 0 if identical, 1 if not. |
| `stills [--views a,b] [--base DIR\|REV] [--size WxH]` | Stills of the views in `tools/views.json`, and `index.html` to look at them. With `--base`, also the base's stills, the difference of each, and a difference picture (x8). |
| `img-diff A.png B.png [--out D.png] [--gain G] [--box x,y,w,h]` | Mean and max difference of two pictures (8-bit levels), the share of pixels that differ by more than 2 and 8 levels, and the worst tile of an 8 x 8 grid. |
| `sample --seed N [--only a,b] [--plan] [--size WxH] [--page DIR\|REV] [--base DIR\|REV]` | [Fresh views](#fresh-views) and a short climb drawn at the same places on both pages. |
| `look [--quick] [--only a,b] [--plan] [--page DIR\|REV] [--size WxH] [--from DIR] [--sheet [--base DIR\|REV]]` | The look invariants: a still of each view of `look.json`, measured against its limits. See [Look invariants](#look-invariants). |
| `check [NAME...] [--base DIR\|REV] [--size WxH] [--ignore CLASSES] [--views a,b]` | Runs `look` on the GPU (unless names are given without `look`; on SwiftShader it is skipped, with a line saying so), then the checks below, or those named. One line each, `PASS`, `FAIL` or `SKIP`, then a last line `PASS` or `FAIL` for the whole set. Exit status 0 only if none fails. |
| `proof --base DIR\|REV [--views a,b] [--size WxH]` | The refactor proof, for a change that only moves code: `check trace stills` with no ignored class, on a short list of views, page against base. See [The refactor proof](#the-refactor-proof). |
| `smoke [--size WxH] [--frames N]` | The page starts: no shader that fails to compile or link, no console error or exception, no failed request, a first picture within `SKY_SMOKE_FIRST_MS` (default 360 s), not blank. 320x180, 4 frames. Opens each group in the panel and checks that Escape restores focus. Presses I twice and checks that the readout and copy button belong to the element that goes full screen. Prints `PASS` or one `FAIL` line for each cause; exit status 1 on failure. CI runs it (see [What CI checks](../docs/development.md#what-ci-checks)). The server answers the files the page's loader fetches, the shaders' files of `glsl/` and the star catalogue of `data/` (`fetchedFile`), 1 s late (`SMOKE.filesMs`), as a slow network would: a page that starts without waiting for them fails. A page whose shader's file or star catalogue does not load (a 404, a 500) says `data-sky="failed"` and fails the run at once. A page that throws at start, or whose module does not load (a 404, a wrong MIME type), never becomes ready: the run ends after `SKY_READY_MS` (default 180 s) with the errors it logged. Then the page opened as a file (`file://`), where a browser does not load its modules: its hero must show the notice, in both languages, with no console error but the failed loads of its modules, shaders' files and data files (lines that name a file of its `js/`, `glsl/` or `data/`; a page without a module skips this). |
| `glsl [--levels a,b] [--out DIR]` | Validates each distinct shader text collected at the selected quality levels and in `GLSL_STATES` (`lib/glsl.mjs`) with glslangValidator (on PATH, or `SKY_GLSLANG`). The page runs on SwiftShader or the GPU, 160x90, with a stand-in for each fragment shader. `RECORD` records the texts first and answers `getShaderSource` with them, so `window.__programs()` names each program. For collected `fs` fragments, validation adds the hardware middle-cloud roll size (`64.0` at `low`/`mid`, the shader's `128.0` default at `high`/`max`), the air-table-off fallback for passes other than `AIR_LUT`, and four-target `AIR_LUT` from seven-target inputs. It pairs the hardware roll size with either applicable fallback. Coverage counts collected programs only. WebGL linking of the actual fragments and worker, D3D and GPU runtime behavior are outside this check. Prints one `FAIL` line for each message outside `GLSL_KNOWN` (with its location in `glsl/` as `file:line`), each known message that no longer appears, and each missing shader, level or preprocessor name. Prints `PASS` or `FAIL` with the count of programs and texts. The output folder contains `NNN.frag`, `NNN.vert` and `index.txt` with the programs of each text. `--levels` selects some levels and skips the coverage check. CI runs it (see [Checking the code](../docs/development.md#checking-the-code)). |
| `record [--q QUERY] [--seconds N] [--out FILE.webm]` | [Record a flight](#record-a-flight) on the page clock. Only this command uses FFmpeg. |
| `cloud --view wall\|north\|south [--pad KM] [--out DIR]` | A still and the extinction of its low clouds for [the cloud reference](#the-cloud-reference). |
| `drive SCRIPT.json` | A scripted capture, for anything else. See below. |
| `d3d [page\|programs\|switch\|fxc] [--base DIR\|REV] [--runs N] [--q QUERY] [--size WxH] [--frames N] [--limit S] [--shot S --out PREFIX] [--weather W] [--at S] [--warm]` | On WSL only: the start on Windows Chrome's Direct3D 11 (with `--warm`, also a reload and a second visit), the wait for a weather chosen after it, or each program's compile alone (see [Direct3D 11 on Windows](#direct3d-11-on-windows)). Not one of the checks. |
| `d3dperf [--base DIR\|REV] [--rounds N] [--views a,b] [--frames N] [--size WxH] [--speed KMH] [--fail RATIO] [--limit S]` | On WSL only: the frame time on Direct3D 11 of eleven views, the page against the base (default `origin/main`) in turns, a verdict for each and one line for the pull request (see [Frame time on Direct3D 11](#frame-time-on-direct3d-11-d3dperf)). Not one of the checks. |
| `perf [--q QUERY] [--size WxH] [--dpr R] [--mobile] [--cpu N] [--no-gpu] [--seconds S] [--revisit]` | Measures startup and steady frames in real time, with optional GPU timing and a paired repeat visit. See [Measuring performance](#measuring-performance-perf). |

The default size is 1280x720 on the GPU and 480x270 on SwiftShader; a view may set its own (`dpr2-fhd`).

Every page the tools load gets `quality=max` in its query, unless the query names a level (`quality=low`, or `quality=auto` for the automatic choice): the pictures are those of before there were levels, and the same on every machine.

## Record a flight

With a checkout of this repository, Node 22, Chrome and FFmpeg with
libvpx-vp9, you can make a silent 1280 × 720 WebM at 60 frames a second.
The first example records ten seconds from the left window. The second
uses the right seat, with the glass effects switched off.

```sh
SKY_GPU=1 node tools/sky.mjs record --out left.webm
SKY_GPU=1 node tools/sky.mjs record --seconds 20 --out right.webm \
  --q 'wing=right&pane=0&heading=73&alt=0.5&speed=500&climb=7'
```

To film a scene you chose, set the aircraft moving, press **I** on
the page and use **Copy URL**. Pass the address in quotes to `--q`.
The tool takes just the query from the address and opens the local page.
An explicit query uses the page's usual exterior view unless it includes
`wing=left` or `wing=right`. A `yaw` in the query keeps the direction you
were looking in, which may put the wing outside the picture.
Use `row=wing` for a closer view.
The recorder also accepts `flaps=auto`, `up`, `takeoff`, `landing` and
`ground`. Only `ground` shows the raised spoilers.

The tool sets full resolution, hides the HUD and captures the canvas.
For a map with `aerial=gsi`, the tool also keeps the GSI credit on
the recording if photographs appear. The page requests these images
directly from GSI, even when the other land tiles are local.
It keeps the chosen quality, using max for auto or when omitted. At low
or medium quality the page can draw a smaller canvas. In that case the
tool reports the native size and scales the view to 720p. Speed
defaults to 500 km/h and must keep the aircraft moving after the page
rounds it to a control setting. For land it waits at rest for
the tiles. It then flies two seconds for the exposure and the moving
average to settle. The first recorded frame is after that run-up. The
page clock advances by 1/60 s per picture, however long rendering and
encoding take. Long flights may need a larger `SKY_TIMEOUT`.

`--seconds` is a positive whole number, by default 10. Give a new file
name ending in `.webm` or leave out `--out` for a fresh directory under
`tools/out/record/`. The tool reports the path and frame count on success.
FFmpeg receives one stream of full-quality canvas JPEGs over a pipe.
It converts full-range BT.601 to limited-range BT.709 for the VP9 video.
It writes in a temporary directory next to the destination, so allow
space for two copies of the finished video.

## The views

`views.json` holds the fixed views. Each runs its own frames from a fresh page: 46 frames of 50 ms for a still, so that the running mean settles (see [Judging a change](../docs/development.md#judging-a-change)). `speed=0` is added to every view that does not set a speed.

| View | What it takes |
|---|---|
| `default` | the page's defaults, at rest |
| `dusk`, `night-moon`, `night-dark` | twilight; a full moon over clouds; a moonless night (the stars, `uNight`) |
| `crescent` | a crescent moon (`moon=4`) in the evening: the earthshine term |
| `haze4` | strong haze: the table of multiple scattering is built again |
| `overcast-0.5km`, `in-cloud` | under the cloud deck; inside the cloud at 1.5 km |
| `cirrus1`, `up-cirrus-11.5km` | thick cirrus; cirrus overhead from near its base |
| `sea-low-sun`, `gale`, `clear` | sun glitter at 0.3 km; wind of 15 m/s; no cloud at all |
| `near-clouds-3km` | low clouds seen from near |
| `at-the-wrap` | a still at 255.999 km, where the way flown wraps |
| `dpr2-fhd` | a device pixel ratio of 2 at 1280x720 with `pixels=fhd`: the drawing-size cap applies, and the page enlarges the picture of 1920x1080 to the canvas of 2560x1440 (3 frames) |
| `dpr1.5-fhd` | a still of the overcast deck under cirrus at a ratio of 1.5 at 1792x1008 with `pixels=fhd`: the picture of 1920x1080 enlarged 1.4 times to 2688x1512, as on a WQHD-limited 4K screen at 150 % |
| `flight` | 40 frames of 16 ms at 900 km/h |
| `banked` | the aircraft banked 30 degrees and climbing 4, at rest: the rolled camera |
| `turning` | 40 frames of 16 ms at 900 km/h in a turn at a bank of 25 degrees, heading 135 |
| `time-lapse` | the play button, pressed after 2 frames |
| `drag` | a mouse drag across the hero after 2 frames |
| `south-night`, `midnight-sun-69.6` | other places: the Southern Cross high at 33.9 S on the UTC clock, on a moonless night (`year=2031`: on the UTC clock the moon is the real one); the midnight sun at 69.6 N |
| `weather-random` | a weather drawn by the die from a seed (`weather=random&seed=1`: altocumulus over cumulus), at 4 km |
| `altostratus-0.3km` | under a sheet of middle clouds at 0.3 km (`weather=altostratus`): the air under 2 km, dimmed by the sheet above |
| `ui-en`, `ui-ja` | the text and the controls in English and in Japanese. `ui-ja` is skipped, with a line saying so, on a machine without a Japanese font |

## The checks

| Check | Needs `--base` | Passes when |
|---|---|---|
| `trace` | yes | The GL trace of every view, to the end of its run, equals the base's. `--ignore` applies. |
| `stills` | yes | Every view gives the base's picture exactly (max difference 0). |
| `wrap` | no | No seam where the way flown wraps at 256 km. The pictures are compared tile by tile (8 x 8), so that a seam in one part of the picture shows. Two stills 2.8 m apart across the wrap differ no more than two stills 2.8 m apart elsewhere (worst tile at most 1.5 times, plus 1 level). A flight across the wrap, after 27 and 61 frames, matches stills at those places within the same margin of a flight elsewhere. |
| `loop` | no | The drawing stops at rest (no frame queued); nothing is drawn in a hidden tab; drawing starts again when the tab is shown. |
| `res` | no | With `?res=0.5`, the frame is drawn at half size in flight and at full size soon after the aircraft stops. No frame is shifted against a still at that place (the best shift within 6 pixels is 0, 0), and the settled picture is within 0.9 levels (mean) of the still, drawn at the settled picture's exposure (`?expo=`, read from `window.__exposure`; a page without them, like main, is compared as it comes). Without `res`, at `quality=high`, slow frames (60 ms) make the frame smaller while the picture keeps its size. Frames of 33 ms (30 a second) return to full size. At `max` both stay at full size. Then frame times that follow the pixels drawn, at `high`: at `41 a` ms (`a` their share of the canvas's, plus a seeded noise of 2 ms) the frame grows to at least 0.9 of the canvas's width and changes size at most once after frame 300; on a screen of 60 Hz with a GPU time of `35 a` ms (frames of 16.7, 33.3 or 50 ms, 110 s), it grows to at least 0.9, stays at 0.88 or more after that, and shrinks once or twice after the first 10 s (the tries at full size after the ceiling's hold), the second at least 55 s after the first. |
| `flight` | no | Two flights of 61 frames (cruise, and near the clouds at 3 km) each stay within a limit (mean levels, per renderer, below) of a settled still at the place reached, drawn at the exposure the flight ended with (`?expo=`; a page without `window.__exposure` is compared as it comes). The flight's exposure over its last 20 frames also moves no more than 0.01 stops (no pumping). With a base, each also does no worse than the base's (at most 1.1 times, plus 0.03). |
| `steer` | no | Steering. Flights along headings 0, 90, 180 and 270 (61 frames at 900 km/h), a turn at a bank of 45 degrees (121 frames at 300 km/h) and a whole circle (60 degrees at 200 km/h, frames of 32 ms) reach the place and heading of the check's own sum of the turn (within 1 mm), the circle closes (within 10 m and 0.6 degrees), and each last frame is within the flight check's cruise limit of a still drawn directly there (heading, eye, bank, `?expo=`). The banked turn keeps the detail of a level turn by the rudder over the same first view (the mean step between neighbouring pixels, against their stills, at most 0.03 less), measured over the same part of the view: the level turn's box, turned by the camera's roll. A banked flight on a diagonal across the wrap matches its still within the wrap check's margin of one elsewhere. The sun stays where the camera puts it (within 3 px) after the rudder key turns the heading by about 20 degrees and the bank key banks 30, and its direction does not change. Looking ahead at 0.3 km, the sea's horizon tilts by the bank (0, 30, 60 degrees, within 1). A climb of 5 degrees reaches the altitude of the sum and matches the picture settled there; a climb into 13 km levels off. Stills at bank 0, 30 and 60 at a low sun (`banked-*.png`) are for looking at. The HUD (`hud=1`): its glass, fixed to the airframe, in views ahead, 20 degrees aside, up and down, banked and climbing, and one on a phone's profile (411x781 at a ratio of 2.625): its anchor (`window.__hud()`) is where the camera puts the nose within 1 px, and the glass is in view (`airframe`); its horizon line lies on the camera's plane of zero pitch within 1 px at both edges of the picture, and so does the green line found in the picture; the flight path marker drawn is at the nose within 1 px, and with the eye 20 degrees aside it has moved by the camera's shift of the nose within 1 px; looking 90 degrees aside the glass is out of view and the HUD's canvas holds only the helmet's readouts (pixels painted, none outside their zones, `helmet`); looking ahead at 0.3 km over a clear sea, the sea's horizon in a still without the HUD lies below the HUD's line by the dip of the altitude (0.56 degrees) within 2 px. `window.__flight()` gives the page's flight. |

The trace and the stills of a view come from one run of it, so the two checks together load each view once per page.

Without `--base`, the checks that need one are skipped (`SKIP`), and the others still run. A check that fails prints its numbers; its pictures are in its own folder of the run.

**The trace and the stills prove different things.** Equal traces mean that the page sent WebGL the same commands with the same values, and got the same buffers back. Equal stills mean that the composited picture is the same, with the CSS around the canvas and the overlays. A CSS filter on the canvas changes the stills and not the trace; a frame drawn in another order may change the trace and not the stills.

## The refactor proof

`node tools/sky.mjs proof --base DIR|REV` is for a change that only moves code (splitting `index.html` into modules, renaming, reordering): the picture must not change at all. It runs the checks `trace` and `stills` (see [The checks](#the-checks)) with nothing ignored, on six views, with the page of this tree against the base. Both pages are measured by the tools of this tree, so a change of the tools does not read as a change of the page. The default size is 160x90 (`PROOF_SIZE`; `--size` sets another): on a two-core runner each run of a view costs about a minute of loading and the pixels the rest. Pictures of that size are still compared byte for byte. It runs on SwiftShader; `SKY_GPU=1` uses the GPU instead.

The views (`PROOF_VIEWS` in `lib/run.mjs`): `default` (day, low clouds), `dusk`, `night-dark` (stars), `cirrus1` (thin clouds), `up-cirrus-11.5km` (cruising height, clouds below and cirrus above) and `limb-40km` (orbit: the planet's limb). Together they build every program the page draws with in the common cases and read each part of the picture: sky, sun glare, stars, low clouds, cirrus, sea, exposure. `--views` takes another list from `views.json`.

It passes when, for every view, the GL trace is identical (every call, argument, upload and read-back hash) and the still is the same pixel for pixel (max difference 0). On a difference it prints `FAIL trace` or `FAIL stills`, then for each view the first differing calls (canvas, frame, call, with a `-` and a `+` line) or the picture difference (mean, max, share of pixels, worst tile), and exits 1. The pictures of the run, with a difference picture of each view, are in its folder.

What it does not prove: views and states the six views do not reach (the land with `?land=1`, the HUD, other weathers and places, a drag or the play button, the interface text); anything that depends on the GPU's rounding (it runs on SwiftShader, where the same page gives the same pixels twice on one machine); the look in flight; the time it takes. For a change that is allowed to change the picture, use [the judging of a change](../docs/development.md#judging-a-change) instead. A change that moves code and also changes the picture shows up here as a difference: split it.

CI runs it for pull requests with the label `refactor` (see [What CI checks](../docs/development.md#what-ci-checks)).

## Fresh views

Pick a seed once after you finish a change. Use the same command and
version of these tools for both pages. Keep a case you used to tune the
picture as an example or a regression. Leave it out of the next fresh
sample. The seed here is a worked example.

```sh
node tools/sky.mjs sample --seed 112 --plan --base origin/main
node tools/sky.mjs sample --seed 112 --base origin/main
node tools/sky.mjs sample --seed 112 --only climb --size 960x540
```

The seed is an integer from 0 to 4294967295. The plan lists the queries,
step numbers, time per step and cost in visits, steps and pictures, without
opening Chrome. Use `--only` to select views. The other views keep their
places in the random sequence. No other command runs this sample.

- `side` looks across heaps at 2 km. In `sunset` at 3 km check the rays
  between the clouds and the light on their edges.
- `cruise` at 11 km and `high` at 40 km show the shapes of groups and gaps.
- `climb` follows one flight through an overcast sky from 320 m to about
  2 km. It runs at 900 km/h and 15° to cover both sides of the layer in
  27 seconds. The clock steps by 100 ms. The first step starts the clock.
  After step 270 it sets the speed to zero and keeps the same tab open.

The default is 960×540 on Max. A full sample saves 34 pictures per page.
In the output directory, `sample.png` puts the same steps together.
`sample.json` records the generator version, seed, queries, sizes and
timing, then the browser, renderer, applied query, camera, exposure, quality, viewports
and measurements. To replay, use the same seed, selection, size and tools
with `--page` and `--base` set to the saved revisions. Keep local edits
separately. A stalled climb or a difference in flight, Sun position,
resolved query, canvas, device scale or quality between pages fails the comparison.

Read `mean` as average luma in 8-bit sRGB levels. Consecutive frames give
the mean absolute change in luma (`change`) and in the sum of horizontal
and vertical edge strengths (`edgeChange`). Three in a row also give the
mean absolute `secondDifference`. After stopping, `fromRest` compares
each picture with the last one. Inspect nearby frames for flashes, edges
that jump and trails that linger. Motion and adaptation also move these
numbers. There is no pass threshold. Check any suspect interval at the
frame rate of the flight you are comparing.

## Look invariants

`node tools/sky.mjs look --quick` draws eight views of daylight, dusk and
night, from the sea to 40 km. Add the cases the change affects with
`--only`. Names are comma-separated. A final star selects a prefix.
Quote the list so the shell leaves it alone.

```sh
node tools/sky.mjs look --quick --only 'window-*' --plan
node tools/sky.mjs look --quick --only 'window-*' --sheet --base origin/main
node tools/sky.mjs look --only land-open-sea-11km
```

`--plan` lists exactly what would run without starting a browser.
`--only` on its own takes just that selection and any references.
A sweep keeps all its values. A missing name or empty match is an error.
Without either selector, `look` runs all entries. The selection also
applies to `--from`, both sides of a sheet and the look step in `check`.
See [Choosing the visual checks](../docs/development.md#judging-a-change)
for the scope to use before pushing.

`look.json` holds the flaws the owner reported, one entry each: the view (the query of the debug overlay, as reported), the date, what was wrong, the measures with their limits, and the commits where the flaw was seen (`bad`) and fixed (`fixed`). An entry with `?land=1` names the land's tiles of level 2 its view needs (`land`: `K/IX_IY`); `look` stops before it renders if the folder of tiles lacks one (see [The land's tiles](#the-lands-tiles)). `look` renders each view once (one still of 46 frames of 50 ms at 1280x720, the registry's `size`; two entries with the same query share it) and prints a line per entry:

- `PASS`: every measure within its limits.
- `FAIL`: a measure out of its limits (marked `!`), or the page logged errors.
- `KNOWN`: a known open flaw (`expected: "fail"`) still fails. It does not fail the run.
- `PASS?`: a known open flaw passes. The run fails until the mark is removed (or the limit is set where the fix leaves it).

For a pull request, summarize the selection and the last line, for example `look: 9 PASS, 5 KNOWN, 0 FAIL at efd2b2f` (`+changes` when the page's files, `index.html`, `sky.css`, `js/`, `glsl/` or `data/`, have uncommitted changes). Exit status 0 when no entry is `FAIL` or `PASS?`.

The limits are absolute: no base is needed, and a flaw that was merged is still flagged after. They are set from the stills of the bad and the fixed pull requests (`bad`, `fixed`: `#N`), with a margin both ways; they change only on purpose, in a commit that says why. `--page REV` renders a commit (exported like a base): `look --page REV --only overcast-rows-11km` shows the proof of an entry, REV being the last commit of its pull request on main (`gh pr view N --json mergeCommit -q .mergeCommit.oid`). `--from DIR` measures the stills of an earlier run again, without Chrome (to try a limit). `--sheet` writes `sheet.png`, a grid of stills labelled by entry and sweep value. With `--base REV` each pair is base | page (`look --sheet --base origin/main` for a pull request).
The grid groups entries that share a query and a size. Each value in a sweep stays beside its counterpart in the base.
Thumbnails fit a square up to 640 px wide. Their size falls as the list grows, so the sheet and its copy in the PNG writer fit the queue's memory limit. The stills used for measurement keep their full resolution.

The 238 entries (368 distinct stills with their sweeps) took 59 minutes on a desktop GPU shared with two other renders. Allow twice the time with `--sheet --base REV`. With `--from DIR` only the base needs rendering. It is not meant for SwiftShader: there the stills take minutes each, and the limits were set on the GPU.

An entry whose query sets `speed` is not a still: its 46 frames are flown (stars dragged in flight, for example).

An entry with a `size` (`"2560x1440"`) is drawn at that size instead of the registry's: the stars drawn at two sizes, measured one against the other (`against`), for example.

A measure with `against: NAME` is divided by the same measure of entry NAME's still (over `againstRegion`, else the same region): a ratio between two views, such as the Earth's band looking up and looking level. `--only` brings that entry along.

The measures (`lib/measures.mjs`), each on a region `[x, y, w, h]` (fractions of the picture), in 8-bit sRGB levels as shown:

| Measure | What it gives | What it cannot tell |
|---|---|---|
| `edgeBow` | Vertical drop in pixels of the centre of an edge from the line between its ends. Averages the first RGB step of length 14 or more in each of three bands, each 4% of the box width. | Needs a plain background and a fixed camera. Returns zero if the edge is missing. This is a projected curve, not a distance in metres. |
| `lumaPct` | The `p`-th percentile of the luma. A moonlit night is dark; sunlit tops are near white; the sky at 40 km is near black. | Whether the brightness is right for the scene: it holds a limit, not a photograph's value. |
| `brightColour` | The mean r/g, b/g or saturation (`of`) of the brightest pixels (over the `p`-th percentile), of their levels as shown (not of linear light: `meanColour`): white tops near 1, 1 and 0. | Which pixels are cloud: in a view with sun glitter or a bright sky, those are the brightest. |
| `regularity` | The rebound of the luma's autocorrelation, in square windows of the region (the largest over them): how far the autocorrelation rises again after falling, along any direction. A lattice or rows rebound 0.9 to 2; natural cloud 0.3 to 0.6. Each window alone, so that the period may change with perspective. | A regular pattern larger than half a window (64 px), or one in a small part of a window. A single large cloud edge can rebound too (the many-clouds view at 3 km gives 0.58 on main). |
| `tileRepeat` | The largest correlation of the luma with itself moved by `r` px (`r` = [330, 440] by default, every 6 px), along any direction (every 3 degrees): one tile on. Straight down from 400 km, a tile of the weather map (256 km) is some 384 px of a still 720 px high: 0.61 with cloud 0.9 at 5472698 (the map in a grid); weather that does not repeat, some 0.2. | A repeat seen aslant (its period changes across the picture), or of another size: set `r`. |
| `straightRun` | The longest run, in px, of strong edges (the luma's gradient over its `pct`-th percentile, 80, after a blur of about 1 px) on one straight line (within a px), running along it (their gradient within `tol`, 8 degrees, of the line's normal), with gaps of at most `gap` (3) px; the longest over the lines, every 2 degrees. A deck cut along straight lines where two cells' records met without their blend (`mapCells`' cache at #194, 70 km straight down over a border): 90; the same deck blended: 44; natural decks from orbit 30 to 55. | Whether the line is a flaw: a long straight edge of a sheet, the horizon, a coastline count too. It depends on the picture's size; compare one view with itself. |
| `spectrumPeak` | The sharpest peak of the luma's power spectrum, in the same windows: a frequency's power over the median of those about it (within 4 bins), for periods of 6 to 40 px (`pmin`, `pmax` set others). A tile of noise shown again and again: 45 to 60 (the middle clouds' cells from 40 km on main at #122: 46.7); natural cloud 10 to 25 (18.5 once fixed). Over periods of 2 to 5 px, a lattice of dots that the mean over frames kept (`base-lattice-*` on main at #129): 263 to 6013; grain and cloud 15 to 40. | A repeat with fewer than some three periods in a window (128 px), or one whose period changes much across it. Keep the horizon out of the region: its edge is a peak too. |
| `speckDensity`, `specksCv` | The dark (or bright, `dark: false`) specks: blobs whose local contrast (against a box of `k` px) is beyond `t`, of 4 px or more. Their count per 10 000 px, and the spread of their areas (coefficient of variation). | The count depends on the size of the picture (keep the registry's size). The spread did not separate the fields of equal specks from the fixed decks (1.2 to 1.6 on both): only the count is used. |
| `grain` | The root mean square of the luma's local contrast over 3 x 3 px (`k` = 1), in % of the region's median luma: the finest detail. A pepper of dark pixels that the mean over frames left on a deck's base in flight: 2.6 at civil twilight, 1.3 at noon (`base-grain-*` on main at #136); the smooth base's own texture 0.3 to 0.5. | Which detail is noise: fine texture, sharp edges and the horizon count too. Keep the region on a smooth part. |
| `pixelPairs` | How strongly the luma steps differ on alternate pixels. Along each axis, take the mean absolute step on odd and even links separately. Divide their absolute difference by the mean of the two and sum over both axes. The range is 0 to 4. | A single straight edge can score high too. Use a view with many cloud edges, at the drawing size. Blurring can lower the score, so check the detail alongside it. |
| `verticalWalls` | The share of the strong edges (over the `p`-th percentile of the gradient) that are near-vertical and run down at least `run` px. | Walls that are not shaded as edges; a tower outside the region. Natural turrets give some (0.004 on the clouds before #104). |
| `edgeRatio` | The horizontal gradient against the vertical one: clouds seen obliquely are below 1. | It moved little for the needle tower (0.66 against 0.60). Kept for views where walls fill the region. |
| `darkPieces` | Number of dark silhouettes against a bright sky. Count connected pixels at or below luma `t` (110), joined along their sides. Skip groups smaller than `area` (25 px) or touching the crop. | Two clouds can overlap in the picture. The count says nothing about roundness or depth. Check how much cloud is left as well. |
| `outlineWidth` | How wide the outlines are, in px: the area between a quarter and three quarters of the way from the dark side to the bright one, over the length of the half-way line, where the two sides (the extremes over a box of 2 `k` + 1 px, `k` = 12) differ by `t` = 50 levels or more. A cut-out edge: 1 to 1.5; cumulus from some km away in photographs 1280 px wide: 3.6 to 3.8. | Whether a wide outline is a thin rim, torn, or only a blur. Folds and shadows of that contrast count too. |
| `relief` | The mean gradient of the luma inside the cloud mask, over the mean luma, at scales of 1, 2 and 4 px: knobs, shade and folds. | The cloud mask (luma at least `cloudLuma`, saturation at most `cloudSat`) is rough: grey sky near the sun and haze pass it. Grain and noise count as relief. |
| `blobSize` | The connected parts of the cloud mask: the area-weighted mean of their areas, as a share of the region. Large merged heaps: large. | Clouds that touch are one blob; only for views down onto clouds over the sea, where the mask is clean. |
| `blobRelief` | The relief inside each cloud at its own scale: for each part of the cloud mask (as `blobSize`'s) at least 32 px across (`s`, the root of its area), the luma band-passed between boxes of about `s`/64 and `s`/16, over its lit inside (its pixels at or over its median luma whose outer box lies in cloud), its root mean square over the part's mean luma; the area-weighted mean of the parts, x100. Large heaps of round turrets with shaded clefts: high; a smooth raft: low. | How large the clouds are (`blobSize`); the sunlit side only, so a heap lit from the side counts its shade as a cleft. |
| `meanColour` | The colour of the whole region in the page's linear light: each level undone with the power 2.2 the page encodes with, the mean of each channel, their ratio b/g (`of: 'bg'`, default) or r/g (`rg`). The twilit Earth from 40 km: 2.97 (navy) on main at #142. Undone with the sRGB curve instead, whose straight foot near black flattens dim colours, the same picture gives some 2.2. | Whether the colour is the camera's or the scene's: it holds the colour as shown, after the white balance and the look. |
| `cover` | The share of the region in the cloud mask. | The same rough mask. |
| `coverRise`, `coverFall` | For an entry with a `sweep` (one still for each value of a parameter of the page, `NAME@VALUE.png`): the largest rise and the largest fall of `cover` between neighbouring stills. The slider from heaps to a sheet: steady growth, no fall. | One view: a raft that comes into it at once is a step of a few hundredths. |
| `exposureStep` | For an entry with a `sweep`: the largest change of the exposure (`window.__exposure`, log2, in stops) between neighbouring stills. `look` keeps each still's exposure beside it (`NAME.json`). A sweep of the sun's height: the meter does not jump. | Whether the picture looks right at each step: only that the exposure moves steadily. Stills from `--from DIR` need their `NAME.json` (a run before this measure has none). |
| `balanceStep` | For an entry with a `sweep`: the largest change of the white balance (`window.__balance`, kept beside each still in `NAME.json`) between neighbouring stills, as the log of red over green (`of: 'rg'`, the default) or of blue over green (`'bg'`). A sweep of the view's direction at dusk: the colour does not jump as the view turns. | Whether the balance is right at each step, and how it moves in time (a turn drawn frame by frame shows that): only that it changes steadily with the view. Stills from `--from DIR` need their `NAME.json` with the balance. |
| `lumaRise` | For an entry with a `sweep`: the largest rise of the region's mean luma from any still to a later one, in levels of 255. A sweep of the sun's height, going down: the picture never grows brighter (about 0). `from` (an index into the sweep) leaves out the stills before it: from sunset on, say. | Parts of the picture: the sky half may rise while the Earth half falls and the mean holds (give a `region`). Nor whether the picture is too dark: a black frame passes. |
| `flatPlate` | The largest connected part of the bright pixels (luma at least `luma`, 150) whose relief (the mean of the luma's steps over `k` px, 7) is under `grad` (3), as a share of the region: a flat pale plate among knobbly clouds. With `over`, a pixel counts by its contrast instead, `over` levels above the mean luma over `wide` px (121) round it (a pale patch on a darker base); with `cloud`, only pixels in the cloud mask (`cloudLuma`, `cloudSat`). | A smooth sheet far off, or a bright calm sea, counts too: keep the region near. |
| `clumping` | The cover of the cloud mask in the windows of a grid (`nx` by `ny`, 8 by 5) over the region: the standard deviation over the windows, over their mean. An even sprinkle of heaps: low; clusters and clear lanes: high. | The same rough mask. Perspective: far windows hold more sea per pixel, so compare one view with itself. A single large cloud also gives a high value: use it with views from far above. |
| `detailScale` | The lag at which the autocorrelation falls to 0.5, over the picture's width: the size of the detail. | It is dominated by the finest grain; it did not separate the cumulus before and after #104. |
| `lineDip` | A thin dark line across the region: per row, the dip of rows y, y + 1 below the rows on both sides, the median over `cols` strips, the largest over rows. `tilt`: rows down per pixel across, for a line that slopes. `bright`: a pale line (over the lighter side) instead; `wander`: each strip (by default each column) at its own row, the median over them of their largest, for a line that wanders, as a coast. | A line across less than half the strips; a line that is not darker than both sides. |
| `columnJump` | A straight seam down the region: the largest step between the mean luma of neighbouring columns, in levels. A seam fixed in the world that the view crosses upright. | A seam that is not upright in the picture; a cloud's straight edge (one in the region gives a step of its own). |
| `patchStops` | The contrast of light and dark patches across the region, in stops: the 95th less the 5th percentile of log2 of the mean luminance (linear) of the blocks of a grid (`nx` by `ny`, 24 by 14), without the blocks that hold a pixel of luma `top` (250) or more (the sun's disc). With `flat`, less the plane that fits the blocks best: a gradient across the frame does not count. An altostratus from below: 0.2 to 0.3 as an even card, 0.4 to 0.9 with thick and thin places (photographs: 0.35 to 1.2). | What the patches are: a cloud's edge against the sky, or the horizon in the region, is a contrast too. Detail finer than a block (a 24th of the region) does not count. |
| `stars` | The points of light per 10 000 px: pixels at least `t` levels (default 12) over the mean of their surroundings (`k` px, default 4) and the brightest in 5 x 5 px. Levels as shown, so a darker night that hides the stars lowers it. With `scale` (a width, 1280 say), each pixel at that width takes the mean linear light of the area it covers. A source pixel split between bins contributes to each in proportion to the overlap, whether shrinking or enlarging. | Which points are stars: glints and sparkles on the sea count too, so use it on the sky. Like `speckDensity`, it depends on the picture's size, unless binned. |
| `starLight` | The stars' light as shown: for each point of light (as `stars`, at `t` = 6 levels), the linear luminance within `r` px (2) over the median of that square's rim, summed, per million px of the frame; the picture binned to `scale` px across (1280) first. Compare the light at the same angular scale. A star a pixel wide at every size gave a quarter of the light at 2560 x 1440. | Bright points that touch each other; light that falls under `t` levels (a star spread so thin that it no longer stands out) is not counted. |
| `starColour` | The colour of the faint stars' light: the light (as `starLight`, within `r` = 1 px) of the points between `t` (12) and `tMax` (40) levels over their surroundings, summed by channel, blue over green (`of: 'bg'`) or red over green (`'rg'`), linear. Faint stars are white to the eye: near 1 and 1, less the night's white balance. | Which stars are in the region: a region of hot stars comes out bluer. |
| `starDrift` | For a `sweep` of two pictures of the same size, the median distance in pixels from each of the `n` brightest points (default 12, as `stars` with `t` = 20) to the nearest point in the other picture, both ways. The measure gives infinity if either view has fewer than `n` points. | It detects a shift when the drawing scale changes. A few stars can move or fade without moving the median. |
| `starShape` | For the `n` (default 12) brightest points found by `stars` at least `t` levels (default 30) above the sky, take the median axis ratio of their light. A point scores 1.1 to 1.4 and a streak 2 or more. With `of: 'radius'`, take the median RMS distance in pixels from the light's centroid. Both use luma above the median on the rim of a 13 × 13 window (`r` = 6), counting pixels at least a quarter as bright as the peak above that background. | Close pairs can look like one broad star. A uniform image scores zero, so check the number of stars too. |
| `texture` | The contrast of detail some 5 to 50 px across: the luma, cleared of points (a median over `2 m + 1` px square, `m` 2), averaged over boxes of `2 k1 + 1` and `2 k2 + 1` px (`k1` 2, `k2` 24), the RMS of their difference over the mean of the larger. Streaks of cirrus against the sky some 0.02 to 0.1; a flat veil or a clear sky by day under 0.01. | Whether the detail is cloud: the horizon, the sea's waves and a moon's edge count too, so keep them out of the region. On a dark night the grain of the picture alone gives 0.02 to 0.03. |
| `fringe` | Foam beside the white of the whitecaps: the pixels within `k` px (default 10) of a white one (luma at least `white`, 235) that are brighter than their surroundings (over the mean of 33 x 33 px by more than `t`, 25) without being white, per white pixel. Whitecaps as flat white blobs on dark water: 0.43 at 15 m/s from 0.3 km (main at #141); with trails of foam torn into streaks behind them: 0.69. | Which bright pixels are foam: glitter and a bright mirrored sky beside a whitecap count too; and how real the trails look. |
| `waterChannels` | Count of separate blue areas that reach both top and bottom (four neighbours). In the clear, downward Nōbi river view, water has red below 121, blue over red by more than 28 and over green by more than 5 (sRGB levels). A bridge or strong reflection can split one area. |
| `foamCover` | The share of the region, in %, whose luminance (linear) is over `k` (2.2) times the water's (the median of its row and of the 8 rows either side): the whitecaps' cover as a photograph is read for it. Monahan and O'Muircheartaigh (1980): 0.98 % at 10 m/s, 1.86 at 12, 4.1 at 15. | Foam from glitter: a sparkle counts, so use views away from the sun. The page shows foam some 40 times the water where a hazy photograph shows 3 to 4 times: a faint patch that no photograph would count passes 2.2. |
| `foamLight` | The foam's light over the region, in % of the water's: the mean of the luminance over the water's, less 1, of the pixels over `k` (1.6) times the water, spread over the whole region. | The same view at another exposure or tone curve: the page clips foam at white. It compares stills of one view. Unlike `foamCover` it does not grow when the same foam lies in smaller pieces. |
| `foamRepeat` | Foam that stands again one tile on: the correlation of the foam (the pixels over `k`, 4, times the water) with itself moved `shift` px along the rows. Breakers drawn from a map that repeats, seen straight down with the rows along the map: 0.27 at a shift of one tile (#169); foam that does not repeat: within some 0.05 of 0. | A repeat along another direction, or at another shift than the one given: it tests the tile it is told. |
| `foamBig` | The white pieces: the connected parts of the pixels over `k` (1.6) times the water, of `min` (4) px or more. The area, in px, that half of the foam lies in pieces larger than. Straight down from 0.3 km a pixel is 0.5 m: breakers stamped as splats 18 m across gave 1026 (main at #163), breakers on the crests 125; a photograph's pieces are about 3 m. | Metres: only for a view whose scale is known (straight down). Pieces that touch count as one. |
| `foamWind` | Alignment of the long axes with `wind` (degrees clockwise from the right in the image). The mean cosine of twice the angle to the wind is 1 along it, −1 across it and near 0 for mixed directions. Count pieces at least `area` (12) pixels in size and `long` (1.5) times as long as wide. | Use a view straight down. Count pixels above `k` (1.6) times the water up to `ceiling` (no upper limit by default). Brightness only approximates the age of foam. Fewer than eight pieces score 0. |
| `foamLong`, `foamWays` | How drawn out the pieces of `min` (12) px or more are: the median of the long axis of their second moments over the short one (`foamLong`: photographs 1.8 to 2.0; comets with trails 3.4 to 5.2 from 0.3 km); and how far the long axes of the drawn-out ones agree (`foamWays`: 1 all one way, near 0 every way; photographs 0.1 to 0.55). | Seen aslant every piece is drawn out along the horizon, so `foamWays` tells little there: use it straight down. A head and a tail: the second moments do not tell one end from the other. |
| `rollEven` | Rolls side by side at an even distance: in windows of the region (as `regularity`'s), along each of 36 directions, the autocorrelation at its first peak after its first trough (less the trough where that is over 0); the largest over the directions is the window's (the direction across its rolls); the mean of the upper quarter of the windows. A grating 1; rolls whose distances are spread by a share c about exp(-2 pi² c²) (0.8 at 0.1, 0.45 at 0.2); the middle clouds' rolls from 40 km 0.41, photographs of rolls from orbit 0.2 to 0.45; long lumps that begin and end anywhere 0.18 (#135's rolls at #135); cells 0.1 to 0.2. | Rolls further apart than a third of a window (some 40 px), as from 11 km looking down; rolls whose distance changes much across a window (perspective). A lattice of dots is even too: use it with `rollLong`. With `max`, it tells a wave as even as a grating. |
| `rollLong` | How long the rolls are: how far the autocorrelation stays over 0.3 along the rolls, over how far across them (the direction of `rollEven`; without a peak, the direction where it falls fastest), the mean of the upper quarter of the windows. Rolls from 40 km 3.3 to 3.6, photographs from orbit 2.7 to 3.4; cells 1.6 to 1.9. | Noise has long lumps by chance in some windows (value noise 2.6), and noise drawn out one way is long too (#135's rolls 2.35 to 4.5 by the view): use it with `rollEven`. |

## The fake clock

Every page (except under `perf`) runs on a fake clock, so that two runs give the same frames:
- `performance.now()`, `requestAnimationFrame` and `cancelAnimationFrame` advance or act only when the tool steps a frame (`__step(n, ms)` in the page).
- `setTimeout`, `setInterval` and `requestIdleCallback` run on the fake clock too: in a step, the timers due run first (in the order of their time), then the animation frames. The page's fades of the overlays (6 s and 4 s) wait for the fake clock.
- `Date` starts at 2026-11-15 00:00 UTC and advances with the fake clock. The page reads the date for its default day, and the wall clock for the frame time that sets its drawing size in flight.
- The time zone is UTC and the language `en-US` (Chrome's `--lang`, and the DevTools locale), `Math.random` is seeded (mulberry32), and local storage is cleared.
- CSS transitions and animations are turned off: they would run on the real clock.
- The text and the controls over the hero (`.title`, `.panel`, `.hint`, `.fs`) and the scroll bar are hidden from the first frame on, except in the views marked `ui`.

**When is the page ready?** At the load event; where an element has `data-sky`, when its value is `ready` (`failed` stops the run); and when the network has been quiet for 300 ms (no request in flight, as the DevTools Network domain counts them), so that files fetched after the load, one after another, are in. (A request of a `blob:` or `data:` URL, such as a worker made from a script's text, is not counted: DevTools never sees it finish.) A page that loads in parts should still mark itself `data-sky="loading"` in its markup: a pause longer than 300 ms between two requests would otherwise end the wait. While it says `loading` after the load event, the tools run the timers due and the animation frames it asks for, every 10 ms, without moving the fake clock (`__loading()` in the page): the page's loading, which waits a frame at a time, goes on, and all of it is frame 0. Its own frames must not start before it says `ready` (the page's `kick()` waits for the end of the loading). Then the tools let two real frames of the browser pass, so that the resize and intersection observers have run, before the first fake frame.

## The GL trace

The trace records what the page asks of WebGL, per canvas, in order: every call of every method of the context, with its arguments and its result. It also records `getContext` and every change of a canvas's size.

- Objects get names in the order they are made: `prog1`, `shader3`, `tex7`, `fb2`. A uniform location is named by its program and name: `prog1.uSun`.
- Numbers are written as the 32-bit floats that the GPU receives (the shortest decimal that gives the same float). Enums are named where an argument is an enum.
- A shader's text is named by a hash (`src:…`); each text is given once, at the end of the file.
- A large array (an upload) is written as its type, length and a hash of its bytes. An upload from an image, a canvas, a bitmap or an `ImageData` is written with a hash of its pixels.
- After each frame, every texture that the frame drew into is read back and hashed (`readback tex7 level 0 RGBA16F 480x420 = #…`, SHA-256 cut to 64 bits), and so is the canvas, if it was drawn. A 3D texture drawn layer by layer gets one hash for all its layers. A texture that the page deletes in the frame it drew into (the 1x1 targets that warm a program up, a target of one pass) is read back just before `deleteTexture`, so its line stands before that call: after it, the texture can no longer be attached. A texture the trace cannot read back (an unknown format or size, a texture that cannot be attached, a failed `readPixels`) is an error of the run, not a line that two traces could share; the error names the GL error or the framebuffer status.
- The read-back keeps the GL errors already pending for the page's own `getError`, and takes all of its own errors off the queue (WebGL keeps one flag per kind, so a failed call can leave two), so that one failed read-back does not fail the next.
- A call made outside a stepped frame after the setup (in an event or an observer) is marked `outside a frame:`: when it runs depends on the browser.

Frame 0 is everything before the first fake frame: the whole loading (compiling, linking, building the noise, weather and wave textures, drawing the first frame once as a probe).

The trace leaves out the calls whose number depends on how fast the GPU is, not on the page: the sync objects (`fenceSync`, `getSyncParameter`, `clientWaitSync`, `waitSync`, `deleteSync`, `isSync`), `flush`, and `getProgramParameter` and `getShaderParameter` with `COMPLETION_STATUS_KHR`. A page that polls them while it loads still gives the same trace run after run. Frame k ends after the timers and the animation frames of the k-th step.

On one renderer, the same page gives the same trace byte for byte, run after run: the trace has no time in it and no GPU noise. The GPU and SwiftShader give different pixels, and the page asks some things that depend on the renderer (extensions). So compare traces of one renderer with each other; `--ignore readback` compares the commands alone, across renderers.

`trace-diff` and `check trace` can ignore classes of difference:

| Class | Ignores |
|---|---|
| `shader` | the text of shaders (the calls that pass a text still count) |
| `line` | the lines `#line L S` (exactly that form, as the joiner writes them) and the empty lines in shader texts: what step 6 of #4 added (`#line` directives) and left in place of the lines `midLines` takes out. Nothing else; never on by default, and `proof` takes no `--ignore` |
| `comments` | comments, blank lines and spacing in shader texts (for moves of shader code) |
| `readback` | the hashes of what the frames drew |
| `query` | calls that only ask (`get…`, `is…`, `checkFramebufferStatus`), for example a different order of `getUniformLocation` |
| `start` | frames 0 and 1: a change to the loading may do the same work in another order, or do in frame 0 what the first frame did (make the pictures, upload a table, read the meter). The frames after must be the same |

Example: `node tools/sky.mjs trace-diff a.trace b.trace --ignore shader,readback`. A difference is printed like this:

```
canvas sky, frame 1, call 113 of 133 in A, 113 of 133 in B:
    uniform1f(prog1.uExposure, 0.57246)
    uniform1f(prog1.uLook, 1.4)
  - uniform1f(prog1.uAlt, 11)
  + uniform1f(prog1.uAlt, 10)
```

## drive scripts

```json
{ "q": "time=17&speed=0", "w": 1280, "h": 720, "hide": true,
  "steps": [["step", 46, 50], ["shot", "a.png"], ["eval", "document.title"], ["draws"],
            ["mouse", {"type": "mousePressed", "x": 600, "y": 300, "button": "left", "clickCount": 1}],
            ["size", 800, 600], ["frames", 2], ["sleep", 100], ["shot", "b.png", {"x": 0, "y": 0, "width": 200, "height": 100}]] }
```

A file may also hold a list of such scripts: they run one after another in the same Chrome (one wait in the queue), each printed after its `name`, each on its own `page` directory if it gives one (else `--page`).

`step` takes frames and ms. `shot` takes a file and an optional clip. `eval` prints the value of a JavaScript expression in the page. `draws` counts the calls to each canvas on and off screen. It reports the largest offscreen viewport since the last screen draw (`size`) and the viewports of the scene and the temporal mean (`frame` and `picture`). `res` checks the last two when a frame shrinks. `mouse` sends a DevTools `Input.dispatchMouseEvent`; `size` changes the viewport; `frames` waits for real browser frames; `sleep` waits real ms. Optional: `dpr`, `mobile` (true: the mobile viewport and touch, as `perf --mobile`), `seed`, `realDate` (true: the real `Date`).

`land` (optional ms a frame, default 50) steps frames until the page says its land's tiles are on and drawn (`data-land="ready"` on the hero, `?land=1` only; see docs/design.md), within `SKY_LAND_MS`; a tile that failed, or the time out, stops the script with the page's `__land()`. `stills`, `look` and `check` do the same before a view's frames, so that a view with `land=1` is measured with its tiles.

## Environment

| Variable | Meaning |
|---|---|
| `SKY_GPU` | `1`: draw on the GPU. Unset or `0`: SwiftShader, Chrome's software renderer, which works anywhere (CI too) and gives the same pixels on every run. |
| `SKY_GPU_ADAPTER` | On WSL2, the D3D12 adapter to use (default `NVIDIA`). |
| `SKY_CHROME` | The Chrome to start. Else the newest Chromium in Playwright's cache (`~/.cache/ms-playwright`), else `google-chrome` or `chromium` on PATH. |
| `SKY_FFMPEG` | FFmpeg executable for `record`. By default the `ffmpeg` on PATH, then a Linux build in Playwright’s cache. |
| `SKY_CHROME_LIBS` | Directories put before `LD_LIBRARY_PATH` for Chrome, where it lacks system libraries. |
| `SKY_WRAP` | The queue for heavy runs: a path to a program that runs its arguments (like `heavy`). Default: `~/.claude/bin/heavy` if it exists. `none`: no queue. |
| `SKY_MEMORY_MAX` | The memory cap under the queue (default `3G`). |
| `SKY_TIMEOUT` | The time limit in seconds (defaults: trace 900, stills 2400, look 5400 for one page or 10800 for two, check 5400, record 7200, drive and cloud 900, perf 300). |
| `SKY_READY_MS` | How long to wait for the page to be ready (default 180000). |
| `SKY_LAND_MS` | How long to wait for the land's tiles (`?land=1`) to be on and drawn (default 60000). |
| `SKY_LAND_TILES` | The folder serving the fine colour (2) and height (4) grids (`K/IX_IY.webp`; see [The land's tiles](#the-lands-tiles)). Default `tools/land`. `net`: the index as it is, level 2 from the data site. |

With a queue, the command runs again inside it: `heavy timeout --foreground -k 10 T systemd-run --user --scope -p MemoryMax=… -p MemorySwapMax=0 -p TasksMax=500 -p RuntimeMaxSec=… node tools/sky.mjs …` (without `systemd-run` where there is none). It prints one line when it queues. The queue and everything under it run in a process group of their own, and the command passes `SIGINT`, `SIGTERM` and `SIGHUP` on to that group: Ctrl-C stops the run and frees the queue's slot. Without a queue, the command runs directly, with its own time limit.

Chrome always dies with the command: it is started in a process group of its own, under `setpriv --pdeathsig KILL`, and the group is killed on exit, on a signal and on an error. If Chrome or the page's renderer dies, every call waiting on it fails at once, and the run ends with the reason. Its profile goes in a short temporary directory (`/tmp/sky-…`): Chrome puts sockets there, and a long path makes it fail at start. Do not set `TMPDIR` to a long path. A run killed outright leaves its profile behind; each run removes this user's `sky-…` and `sky-base-…` folders older than a day.

### The land's tiles

With `?land=1` the page reads `land/tiles.json`. It normally fetches fine
colour (level 2), height (level 4) and land cover (level 5) tiles from the data site. For
local tests, `landIndex` in `lib/browser.mjs` rewrites each external
base to `/land-tiles/` and lists the locally available tiles in `only`.
Missing detail gives way to the coarse level without network requests.
A look entry can require specific files in its `land` list.

The default folder, `tools/land`, has four colour tiles at the mouth
of the Amazon, a colour tile in Japan, two height tiles around Mount
Fuji and two land cover tiles in central Japan. For the whole globe,
set `SKY_LAND_TILES` to a directory containing `2/` from the data
site's `v1/`, `4/` from `relief-v1/` and `5/` from `cover-v1/`.
A missing `4/` or `5/` selects that level from `tools/land`.
If the directory exists, only the files in it count for that level.
`SKY_LAND_TILES=net` explicitly opts in to the live site.

### WSL2

With `SKY_GPU=1` and `/dev/dxg` present, the tools start Chrome with `--use-angle=gl-egl --ignore-gpu-blocklist` and set `GALLIUM_DRIVER=d3d12` and `MESA_D3D12_DEFAULT_ADAPTER_NAME` (from `SKY_GPU_ADAPTER`). Mesa then renders through D3D12 on the GPU; without `GALLIUM_DRIVER` it falls back to llvmpipe, on the CPU. `DISPLAY` is removed: with it, headless Chrome got no WebGL2. These flags live in `renderer()` in `lib/browser.mjs`. Every command prints the renderer: on the GPU it names the adapter (`D3D12 (…)`). Without a Japanese font, `ui-ja` is skipped. This GPU stack ignores the alpha of `blendColor` (see the [GLSL rules](../docs/development.md#glsl-rules)); SwiftShader does not.

## Direct3D 11 on Windows

Chrome and Edge on Windows draw WebGL through ANGLE on Direct3D 11, which
compiles shaders with Microsoft's HLSL compiler: far slower than this
machine's stack for large programs (see the GLSL rules in
[development.md](../docs/development.md#glsl-rules)). On WSL, `d3d` runs
Windows Chrome itself, headless (`--headless=new --use-angle=d3d11`, no
window, no focus), with a profile of its own in the Windows temporary
directory and the program cache off, one Chrome at a time. The page is
served from WSL (Windows reaches its localhost) and posts what it measures
back over HTTP. Each run ends after `done` or `--limit` s (default 300);
then exactly its own processes are killed (found by the profile's path,
never by name) and its profile is deleted. `SKY_WIN_CHROME` names another
Chrome (default `/mnt/c/Program Files/Google/Chrome/Application/chrome.exe`).

- `d3d page`: the page with `?timing&res=1` (and `--q`): its console lines
  (each program compiled, the textures, the first picture, in seconds since
  the page was opened), then the GPU time of `--frames` frames (default 60,
  `EXT_disjoint_timer_query_webgl2`) at `--size` (default 1920x1080):
  their mean, median and p90. Read the mean: in some views the frames
  alternate between cheap and dear ones, nearly half of each, and the
  median jumps from one kind to the other from run to run. Then the dearest
  frames, of the GPU and of the script (the frame's callback on the main
  thread): median, p99, max and how many are over 1.25 times the median (a
  frame in some that makes a table again hides in the mean). Before that, the
  gaps over 250 ms between animation frames before the first picture (the
  script asks for a frame each frame meanwhile): while the GPU process
  waits, the whole browser stands still, the loading screen with it. With
  `--runs` over 1, a last line per page (per load, with `--warm`) gives
  the median and range of the first picture and of the longest gap.
  With `--shot S`, instead of the GPU time: the canvas as a PNG, S s (real
  time) after the first picture, at the canvas's size (the page's own
  drawing size at this window's device pixel ratio of 1; no `res=1`), written to `PREFIX-<page>-<run>.png`. In flight, that is a
  picture of S s flown on Direct3D 11. With `?land=1` it also prints the
  page's `__land()` as the shot is taken (the tiles on, the place, the
  loader).
  With `--warm`, a reader's later visits: each run loads the page three
  times on one profile, with Chrome's shader cache on disk as a browser
  keeps it (the other runs turn it off): `cold`, then `reload` (the same
  address again in that Chrome, once the first load is done), then `second
  visit` (Chrome closed and started again on the profile). Each prints as
  a run of its own.
- `d3d switch`: the page as for `page`; `--at` s (default 5) after the
  first picture it chooses the weather `--weather` (default
  `altocumulus`) in the panel, and prints how long after the choice the
  console says `middle clouds built` (a weather without middle clouds
  waits 8 s), the longest gap between animation frames from the choice to
  1 s after that, and every gap over 100 ms. With `--runs` over 1, a last
  line per page gives the median and range of the first picture, the wait
  and the longest gap. The control is a weather without middle clouds
  (`--weather fair`, whose haze is the page's own: another haze rebuilds
  a table, some 0.4 s of script in slices between the frames).
- `d3d programs`: each program the page links at its start (with `--q`),
  alone: the time to compile and link it, and of its first draw into one
  target and into all its outputs (ANGLE compiles a program again for a
  draw into more than one target). The programs and the text of their
  fragment shaders come from a first run of the page itself, which posts
  `window.__programs()` (makeSky's names, and each fragment shader as
  given to `shaderSource`: the middle clouds' lines chosen, the quality's
  defines in), so the tool does not make the sources a second way. A page
  from before `window.__programs` (an older `--base`) gives the
  fragment shaders of its `linkProgram` calls instead, named by their
  script and the defines without a value after `#version`. The middle
  clouds' programs that a worker compiles ahead are not among them.
- `d3d fxc`: the same programs, each compiled alone by Microsoft's HLSL
  compiler, as ANGLE does on Direct3D 11: one run of the page for its
  programs, one of a harness that links each and keeps the HLSL ANGLE
  handed the compiler (the part `COMPILER INPUT HLSL` of
  `WEBGL_debug_shaders`; this Chrome alone gets
  `--enable-privileged-webgl-extensions`), then `D3DCompile` of Windows'
  own `d3dcompiler_47.dll` from PowerShell (`ps_5_0`, optimization level
  2, ANGLE's macro `ANGLE_ENABLE_LOOP_FLATTEN`), `--runs` times, the
  pages' programs in turns. It prints, for each program and page, the
  compiler's CPU time in s (median and range of the runs) and the number
  of instructions, the page's time against the base's, and their sum.
  The files live in a folder of the Windows temporary directory of the
  run's own (`sky-fxc-<pid>`), deleted at its end. The compile runs on
  one CPU core and takes seconds, not a whole start (a minute or so for
  two pages and three runs, after the two Chromes): measure a change of a
  shader here first, then its start with `d3d page`. Other work on the
  machine moves a time by some 0.5 s of 8: compare medians of several
  runs. A link of `d3d programs` takes longer, as it also holds the
  driver's work (2026-11-27: the scene 7.1 s here, its link 8.9 s).

With `--base`, the base and the page take turns, `--runs` times each. Every
line names the renderer: it must say `Direct3D11`. Headless Chrome did
not lose the context even where a draw held the GPU process for 143 s
(also with `--gpu-watchdog-timeout-seconds=2`), where a browser with a
window does: watch the times of the second compiles, not for a loss.

Measured on the owner's machine on 2026-11-24, main at #117:
`d3d programs`, two runs, link in s: `fs (CIRRUS_PASS)` 9.0 and 9.3,
`fs` 8.2 and 8.2, `fs (CLOUD_PASS)` 5.3 and 5.1, `ice` 3.3 and 3.4 (its
draw into three targets 3.6), `fs (SKY_LIGHT)` 2.6 and 2.7, `noise` 0.9,
`fs (SHADOW_MAP)` 0.3, `fs (TOPS_MAP)` 0.25. The harness's draw of `fs`
alone ends in GL error 1282, and its copy of `fs (AIR_LUT)` does not
compile; the page draws both. In the page (`d3dperf`, a window of
1920 x 1080, 15 runs), the first picture comes 12.9 to 14.1 s after the
navigation; `fs (CLOUD_PASS)` is ready at 9.2 to 9.8 s, `fs` at 10.8 to
12.4 s, `fs (CIRRUS_PASS)` at 12.0 to 13.4 s. The frame times of the
views of `d3dperf` are below.

Earlier, on 2026-11-19 (`d3d programs`, each
program alone, in s: its link, then its first draw into all its targets):
main's `fs` 6.4 and 6.0; round 19's 98.9 and 114.9; #34's 124.0 and
121.5; now `fs` 8.9 and `fs (CIRRUS_PASS)` 9.7, one target each, and
`ice` 3.9 and 4.4 (three targets). `d3d page`, three runs each at
2560 x 1440, the first picture: main 17.1 to 18.7 s, round 19 253 to
297 s, #34 252 to 292 s, now 13.4 to 17.2 s.

The low clouds of #33, round 21 (2026-11-19, against main at #34):
`d3d programs`, link in s: `fs (CLOUD_PASS)` 3.9, `fs` 7.4 (main 6.8),
`fs (CIRRUS_PASS)` 8.5, `fs (SKY_LIGHT)` 2.6, `fs (TOPS_MAP)` 1.3, one
target each (the harness's draw of `fs` alone ends in GL error 1282; the
page draws it). Round 20 rebased on that main did not link: its `fs`
read 20 textures, where Direct3D 11 allows 16. `d3d page`, three runs at
2560 x 1440: the first picture 12.5 to 13.7 s (main 10.9 to 12.8 s), the
GPU time per frame 24.1 to 24.9 ms (main 16.5 to 16.9 ms).

### Frame time on Direct3D 11 (`d3dperf`)

Microsoft's compiler may fold or flatten a branch after a harmless-looking
edit: the frame gets a fifth slower on Direct3D 11 with the same picture,
and GL shows nothing (see the GLSL rules). `d3dperf` watches for it, on
the owner's machine; GitHub's runners have no such GPU.

```sh
node tools/sky.mjs d3dperf                  # this tree against origin/main, some 15 minutes
node tools/sky.mjs d3dperf --views tower --rounds 7
```

It times eleven views, flying at 50 km/h (the page draws nothing at rest;
at that speed a view moves some 20 m while it is timed), with `res=1`, at
`quality=max`, in a window of `--size` (default 1920x1080, drawn at
1898 x 982): `default` (11 km), `overcast` (11 km over a deck),
`heaps-3km`, `tower` (a tower close ahead at 3 km), `cirrus` (12.5 km,
level inside the cirrus), `night` (a full moon over clouds), `altocumulus`
(the middle clouds' cells from 11 km), `altocumulus-0.3km` (the same
from below, looking up 30 degrees), and three under the low clouds at
0.3 km, whose base fills the upper half of the picture: `under-deck-0.3km`
(`cloud=1`, a closed deck), `under-0.9-0.3km` (nearly closed) and
`under-0.65-0.3km` (heaps among sheets). Six more are timed only when named
with `--views`: `heaps-40km`, 30 degrees down over heaps from 40 km,
`orbit-100` and `orbit-400`, 20 degrees down from 100 and 400 km (against
a base whose range ends lower, give a base with the same range), and
`near-1km`, a thin cloud a few tens of metres under the eye at 1 km, 10
degrees down, and two far from the start, where the weather at large
rules: `far-orbit-400`, decks and clear regions 45 degrees down from
400 km, and `far-deck-11km`, a deck 30 degrees down from 11 km (against
a base before the two-sided weather at large, not like for like: it drew
few heaps there). Each round
runs the base, then the page: one Windows Chrome each (as `d3d`), which
goes through the views in its tab, so the later views' programs may
come from the GPU process's cache. A view times `--frames` frames (default
120) after the first picture and 10 more; its frame time is their mean.
The verdict of a view takes the median of the `--rounds` rounds (default
5, at least 3) on each side, and their ratio, page over base. The ratio is
known to within the larger run-to-run spread of the two sides (the range
of the rounds as a share of their median; from five rounds on, without the
lowest and the highest). `PASS`: the ratio, plus that spread, is at most
`--fail` (default 1.10, the working limit of one pull request). `FAIL`:
the ratio, less the spread, is over it. Else `undecided`, with the range
the ratio may have: run it again, with more rounds or that view alone; it
is never a pass. The start comes as information: the first picture and the
three programs ready last (seconds since the navigation, the first view of
each round only, whose programs are compiled cold), page against base.
The last line is for the pull request's description:

```
d3dperf: 8 views, worst 1.00x (cirrus), 0 FAIL, 0 undecided, spread up to 3.2 % at 9de3e45 vs origin/main (9de3e45)
```

Exit status 0 when every view passes, 1 when one fails, 3 when none fails
and one is undecided; 0 with a `SKIP` line on a machine without Windows
Chrome. Every frame's GPU time is kept in `frames.json` in the run's
folder (`tools/out/d3dperf/…`, or `--out DIR`). Run nothing else on the GPU
meanwhile: the tools' GL runs on WSL share it.

It is not one of the checks: it needs Windows Chrome, it takes minutes,
and it measures time, which drifts with the machine's load, where `check`
compares pictures and traces that do not drift.

Measured on 2026-11-24 (main at #117; drawn at 1898 x 982; the median
of five rounds, ms; the spread of three runs of main against itself):

| View | main | spread, main against main | #111 (before #113 and #117) | a copy of main without the `UNSEEN` of `all` |
|---|---|---|---|---|
| `default` | 16.1 to 16.3 | 0.2 to 1.5 % | 14.5 | 17.6 (1.08x, undecided) |
| `overcast` | 12.8 to 12.9 | 0.2 to 0.5 % | 10.8 | 13.5 (1.05x, PASS) |
| `heaps-3km` | 16.5 to 16.6 | 0.2 to 0.8 % | 17.9 | 21.6 (1.30x, FAIL) |
| `tower` | 16.0 to 16.6 | 0.3 to 3.5 % | 12.7 | 18.1 (1.095x, undecided) |
| `cirrus` | 17.7 to 17.8 | 0.1 to 0.7 % | 16.9 | 21.0 (1.18x, FAIL) |
| `night` | 15.3 to 16.2 | 0.1 to 6.0 % | 13.2 | 16.6 (1.09x, undecided) |

Main against main passed twice, and once was undecided in `night` (1.05x)
with no FAIL. `tower` and `night` have two states: their frames
alternate between cheap and dear ones (14 and 19 ms in `tower`, 12 and
17 ms in `night`), and the share of each changes from run to run (in
`night` a fifth to two fifths cheap), so a run's mean takes one of two
values (16.0 or 16.5 ms in `tower`, 15.1 or 16.1 ms in `night`). Their
spread is the largest; the median of five rounds is seldom moved by it.


## The cloud reference

Compare one wall of cumulus with light traced through the same cloud. This
is an offline experiment. The first command uses Chrome, the second only
Node. Both write into the same directory. Choose a fresh one for each view.

```sh
SKY_GPU=1 node tools/sky.mjs cloud --view wall --out tools/out/wall
node tools/ref/cloud.mjs tools/out/wall 256    # quick look
node tools/ref/cloud.mjs tools/out/wall        # 2048 paths per pixel, several minutes on one core
```

The 3 km wall (`wall`) faces west at yaw 90°. The two 2.2 km views are
named by the side of the cloud where the camera sits. From the north
(`north`, yaw 0°) look south. From the south (`south`, yaw 180°) look north.
Each uses
1280 × 720, maximum quality, a stopped camera, and exposure fixed at that
view's meter reading on 0942453. The white balance still follows the meter.
The capture needs the page's WebGL 2 programs. Tested in Linux Chrome on
the GPU. As with `drive`, allow more time on a software renderer.

`ref/cloud-grid.mjs` takes `page.png` after 56 frames of 33 ms. It then
links a probe to the cloud pass's shader source in the same tab, reads
its uniforms and samples `cloudDensity(p, -1., true)`. The result is
`camera.json` (query, eye in cells, light direction, pitch in radians,
half field tangent) and `grid.bin` (192 × 128 × 192, 24 cells/km, bytes
0 to 255 for extinction 0 to 180/km). The grid runs 8 km ahead of the
eye, 4 km each side and from sea level up. Its axes are forward along the
horizon, up, left, stored in y, z, x order with x fastest. Try `--pad 1`
or `--pad 2` to include another 1 or 2 km on all four horizontal sides,
including behind the eye. Clouds beyond the box cannot cast shadows.

`ref/cloud-mc.mjs` traces paths back from the eye through the cells with
Henyey–Greenstein g = 0.85, no absorption, a ray to the sun at every
collision and a fixed seed per pixel. In `reference.json`, each of the
160 × 90 pixels, row by row from the top left, holds sunlight scattered
once, sunlight scattered more than once (both per unit irradiance), the
weights of paths escaping upwards and downwards, and the fraction hitting
cloud. Misses contribute zero. The two weights multiply boundary radiances
of 0.065 and 0.009. There is no air or other cloud layer in the solver.

For each pixel with at least 97% hits, `ref/cloud.mjs` compares the mean
luma of the corresponding 8 × 8 block of the still with the reference
level `252 sqrt(L / (0.12 + L))`, where L is radiance per hit. It reports
Pearson correlation with both boundary radiances at zero, normal and
double strength, and mean page luma by fifth of the normal reference,
darkest first. The latter shows how much contrast the page kept.
`reference.png` shows that reference in grey with partial pixels faded
by their hit fraction. The display curve is only for comparing shading.
Clouds smaller than a 42 m cell, light from outside the grid and sampling
noise can all affect the comparison.

Use `node tools/ref/cloud.mjs DIR PATHS --probe X Y` for one pixel. Supply
a positive safe integer path count and integer coordinates from the top
left (X = 0–159, Y = 0–89). Use the matching, unmodified `camera.json`
and `grid.bin` from one capture above (24 cells/km, 128 layers of bytes,
same padding). This reads no still, writes no files and applies neither
the opacity cut nor the display curve.

Standard output is one JSON object `{x,y,paths,values}`. In order, `values`
holds `[one, many, up, down, hit, second, higher]`, averaged over all paths.
`one`, `second` and `higher` give radiance per unit solar irradiance (sr⁻¹)
at cloud collisions 1, 2 and 3+ respectively. `many` combines `second` and
`higher`. The dimensionless escape weights `up` and `down` multiply assumed
sky and ground radiances after a cloud hit. No boundary light is added.
`1 - hit` estimates unscattered transmission through the finite grid.
For the same capture, pixel and seed, shorter runs are prefixes of longer
runs, so they are not independent.

After `--probe X Y`, an optional `--seed N` chooses the random seed, a
decimal integer from 1 to 4294967295. The default is `1 + Y * 160 + X`.
The output does not record it, so keep it with the measurement. A shared
seed can pair runs on different fields, but it need not keep their paths
aligned after they diverge.

## The reference

`tools/ref` holds a Monte Carlo solver of the page's atmosphere, to check the air's light against (see "Against a reference, again" in [docs/design.md](../docs/design.md#the-air)). It runs in Node alone, without Chrome, and is not one of the checks. It reads the page's model out of the page itself (`pageText`; the block from "The atmosphere" to "Axes" in the script: the constants, the three density profiles, the phase functions, and the page's own tables to compare), and uses none of the page's approximations: a sphere, the planet's shadow, every order of scattering, ozone, the aerosol with its phase functions by height, and a ground (Lambert, or `--ground sea`: a flat mirror by Fresnel over water with a Lambert albedo). Backward paths from the eye, free paths by delta tracking against a majorant per shell, the sun's light taken at every collision, absorption as a weight, one wavelength at a time (the page's twelve). The light scattered once is a quadrature; the paths give the rest, by order. Radiance is per unit of the sun's irradiance, and as the page's linear sRGB before exposure (`col` in `fs`).

```sh
node tools/ref/validate.mjs                        # the checks of the solver itself, some 5 minutes on one core
node tools/ref/run.mjs --sun -2 --out sun-2.json   # rays from 11 km: 4 azimuths from the sun, 20 elevations
node tools/ref/table.mjs 100000                    # the page's table of multiple scattering against the mean light
node tools/ref/shape.mjs 200000                    # the table's shape (second moments) against the reference's
node tools/ref/haze.mjs 100000                     # what the aerosol scatters of the mean light towards a view, against the reference's
```

| File | What it does |
|---|---|
| `air.mjs` | The page's text as one string (`pageText`: `index.html` with its module `js/main.js` put back in its place as an inline script, the modules it imports joined in before it, depth first in the order of their `import` lines, each once, without the `import` and `export` lines, and the shaders' files of `glsl/` before it as the `<script id="fs" type="x-shader/x-fragment">` blocks they were; so the tools read a page of one file, of one module or of many alike. The joined text is for reading, not for running as one script: the hooks of the split declare `fly`, `fall`, `drawHud`, `setDebug` and `showQuality` twice), the page's fragment shaders by name (`pageShaders`: the blocks of a page from before step 4 of #4, or the files of `glsl/` as the page's `js/shaders.js` lists and joins them (`joinShaders`; from step 5 the scene's root `glsl/scene.glsl` with its parts in `glsl/scene/`, joined by the page's own `assemble`, so a page of any step gives the scene as one text; from step 6 with the joiner's `#line` directives, the text the page compiles before its defines), the page's star catalogue as bytes (`pageStars`: the base64 of the `stars` block of a page from before step 7 of #4, or its file `data/stars.bin`, named by its `js/shaders.js`); `shaderLoader` runs that module, its imports joined in, as the body of a function, so that it is read at once on any Node 22, and the stamp reads its list of files through it), the page's model read from it (`loadPage`; `PAGE` is this repository's `index.html`), the reference's own air from its constants (`makeAir`: the haze, ozone and the aerosol's absorption can be set), the optical depth to the top (`makeDepth`: a table for rays that go up, the rest by symmetry about the ray's lowest point), spectrum to the page's linear sRGB (`toRGB`). |
| `mc.mjs` | The solver: `path` (one path, its light by order; the surface's light apart from the air's; with `accBy`, the higher orders by the species that sends the light to the eye: the air, the boundary layer's aerosol, the higher aerosol), `once` (the light scattered once along a ray, by quadrature: air, aerosol, ground, and the ray's transmittance), `sunT`. `screen` takes the sun's beam in a layer of clouds far off (an experiment of issue #40). |
| `validate.mjs` | `depth`: the depth table against a direct sum. `closure`: in air that absorbs nothing over a white ground, under a sky equally bright from all sides, every ray sees that brightness: the sun's light summed over all its directions plus the unscattered way out is 1 (it tests the tracking, the phase functions and their sampling, the ground and the sun's depths at every order). `once`: the first order by paths against the quadrature. `twice`: the second order against a direct triple sum, without aerosol. `zenith`: the zenith from sea level in cd/m2 beside measurements. |
| `run.mjs` | Rays from an eye (`--alt`, `--sun`, `--az`, `--el`, `--n` paths a wavelength, `--haze`, `--albedo`, `--ground`): a JSON file with each ray's spectrum by order and its linear sRGB (`rgb`, and `rgbR`, `rgbM`, `rgbMore`, `rgbSurf`: scattered once by the air and by the aerosol, the higher orders, the surface's light). `--index` takes another build's `index.html`. |
| `table.mjs`, `shape.mjs`, `haze.mjs` | The page's table of multiple scattering against the reference's mean radiance at a point (every order), its lean, its shape, and what the aerosol scatters of it towards a view. |

The sun's elevation is at the eye's place, in parallel light without refraction, as the page's. To set the page beside it, show the page's linear light: in a copy of the page, replace the lines of `fs` (in `glsl/scene/main.glsl`) from `col *= uExposure;` to the display encoding by `col = min(col * uExposure, 1.0);`, set `uExposure` to a fixed power of two, switch the glare off (`GLARE`) and the sea where the air alone is wanted (`addSea`), and undo the power 2.2 of the stills (`drive`, `cloud=0&cirrus=0&speed=0`). Two stills four stops apart hold a ray's light within 3 %. A pixel's ray: the camera's field is 62 degrees high.

100 000 paths a wavelength take some 3 s a ray by day and in civil twilight. In twilight the noise grows: with the sun 8 to 10 degrees down the red channel of a ray is good to 20 % or worse at that count.

## Measuring performance (`perf`)

Run a first visit or a first/repeat pair on the real clock. Without a
query, Sky starts at 11 km and 900 km/h, with today's date and the current
year. The examples fix the starting conditions for cruise, a flight at
0.3 km under an overcast deck, and a flight near the clouds at 3 km.

```sh
scene='year=2026&date=172&clock=solar&time=15&lat=35&lon=135&speed=900&at=0,0&heading=0&yaw=60&pixels=wqhd'
node tools/sky.mjs perf --q "$scene&alt=11&pitch=-8"
node tools/sky.mjs perf --revisit --q "$scene&alt=11&pitch=-8"
node tools/sky.mjs perf --revisit --q "$scene&alt=0.3&pitch=4&weather=overcast&cloud=1"
node tools/sky.mjs perf --revisit --q "$scene&alt=3&pitch=-8&cloud=0.5"
node tools/sky.mjs perf --revisit --q "$scene&alt=11&pitch=-8&stats" --no-gpu
```

`date` is the one-based day of `year` (1900–2100), and `time` is in hours
on the selected clock. Keep the clock fixed in the query and leave
`now=1` and `play=1` off for these flights. `alt` is in km, `speed` is
in km/h, and `at=x,z` fixes the starting weather offset in km. With
`land=1`, `lat` and `lon` set the geographic start. `heading` sets the
flight direction and `yaw` and `pitch` set the camera, all in degrees.
For reproducible random weather, use `weather=random&seed=42`, for example.
An explicit `at` overrides the offset drawn from the seed. Keep a nonzero
flight speed for steady rendering. At `speed=0` Sky can stop drawing once
the picture has settled.

The launcher defaults to SwiftShader. Set `SKY_GPU=1` to request hardware
rendering. The tool supplies `quality=max` unless the query sets quality.
`--no-gpu` disables the tool's draw timers while leaving the
renderer and any page timers active. `stats` opts in to the page's own
instrumentation and memory estimate. `timing` in the query adds the page's
startup console lines. The readable startup report includes main-thread
tasks over 50 ms and their total time beyond 50 ms.

`--revisit` opens a fresh tab for each visit, in order, in the same browser
session with the same URL and emulation. The cache policy stays as configured
and the first visit has no cold-cache guarantee. Paired `weather=random`
uses seed `1` if the query supplies no valid seed.

For machine-readable output, split each recognized line at the first space
and parse the rest as JSON. `perf-pair` starts with `event: "start"`
(`cachePolicy: "unchanged"`, `coldCacheGuaranteed: false`). `visit-start`
and `visit-end` enclose each visit's records (`visit: "first"` or
`"revisit"`). A complete pair has `event: "end"`, `status: "complete"`
and `completedVisits: 2`. An error can leave partial records and an `end`
with `status: "incomplete"`, `completedVisits` and `failedVisit`. A stopped
process may leave no `end`. Require the complete marker before using the
output as a pair. A visit fails if the page was observed hidden since
navigation, reports a load or render failure, or makes no ready Sky draw
to its canvas during the steady sample. Animation callbacks supply the
frame rate. A Sky canvas draw establishes rendering activity before
compositing. A single visit emits its records without pair markers.

- `perf-sample` records the launch mode, requested and measured quality
  and DPR, CSS size in CSS pixels, and canvas, scene pass and temporal
  picture sizes in pixels. The measured values and the resolved `scene`
  (`alt` in km, `speed` in km/h) are a snapshot after timing and query
  drain. Keep the query for the starting conditions. The real-time flight
  and adaptive rendering can advance between startup, the sample and the
  snapshot. `startupMs` records the sky's first draw and first canvas
  picture in milliseconds from navigation, at draw entry. `gpuTimer`
  records whether the tool enabled timing and whether the sky context
  supports the timer extension. Missing measurements are `null`.
- `startup-summary` measures from navigation through the return of the first
  ready sky draw to the canvas, before compositor presentation.
  `longestGapMs` includes both partial intervals (`firstPartialMs` from
  navigation to the first animation-frame timestamp, `lastPartialMs` from
  the last timestamp to `firstPictureMs`) and the gaps between observed
  timestamps. The maximum is `null` when the picture time or frame
  observations are missing. The printed steady frame rate and longest gap
  come from a separate animation-frame sample after loading and a first
  picture. That gap includes the wait for the sample's first callback.
  `--seconds` sets the steady sample duration (default 5 s).
- `gpu-summary.frames` counts distinct frames with returned canvas draw
  timings. `frameMs` is the sum of timed WebGL draws divided by frames shown
  when every measured draw and frame is accounted for. It includes offscreen
  work such as the wing and counts sky and glare in the same canvas frame.
  It excludes CPU time and compositor work. `passes` maps each draw kind to
  `draws`, `medianMs` and `p90Ms` from valid returned samples (zero-based ranks
  `floor(0.5 × draws)` and `floor(0.9 × draws)`). Pass timings can survive
  when `frameMs` is `null`. The readable output gives the reason, such as
  `--no-gpu`, a missing timer extension, disjoint queries, no frames shown,
  or incomplete or invalid draw timings. Timing JSON keeps the measured
  millisecond values before display rounding. With `--no-gpu`, `frames`
  is zero and `passes` is empty. A missing `frameMs` stays `null` even when
  the visit completes, and cannot be used in a GPU time comparison.
- `perf-context` records the browser engine and major version, observed
  backend and GPU vendor labels, and emulation flags. `rendererMode` is the
  launch choice, and the backend can be `software` or `unknown` even for a
  GPU launch. `--size` and `--dpr` set viewport metrics, `--mobile` enables
  mobile viewport and touch emulation, and `--cpu N` applies DevTools CPU
  throttling. Measure physical phones on the handset. `wsl-angle-d3d12`
  describes WSL, and `native-d3d11` requires matching Windows renderer
  evidence. Use native Windows Chrome for [Direct3D 11 measurements](#direct3d-11-on-windows).
- `perf-memory.textureCanvasEstimateMB` is the ready page's stats estimate
  for the sky context's tracked textures (including mip levels) and canvas
  buffers, rounded to whole decimal MB (1 MB = 1,000,000 bytes). It excludes
  GL buffer objects, renderbuffers, driver overhead and browser or process
  memory. It describes logical allocations independent of VRAM residency.
  Without a usable stats overlay the value is `null`.
- `perf-observation` reports the published page's revision stamp and the
  final drawing scale read from `stats`. Either can be `null`. The line
  is omitted when both are unknown. The stats overlay refreshes every
  500 ms, so its rounded memory and scale values can lag the snapshot.
  Scale is rounded to two decimals and accepted only from a unique row
  with sizes matching the debug snapshot. Even matching sizes cannot
  establish that the scale was current or held throughout the timed window.

Keep the exact command, the measured checkout's revision (`git rev-parse HEAD`
in that checkout) and any local changes with the output. Record separate CLI
invocations as independent runs and keep each first/repeat pair together.
Keep the starting scene, viewport, DPR, quality and instrumentation the
same unless one is the variable under test. Check the measured backend,
quality and drawing sizes for differences that change the workload.
Matching context labels alone cannot prove the same hardware, driver or
browser build. Shared CPU or GPU work, other tabs and concurrent runs can
skew startup and frame times. Keep the tab visible and the machine free
of competing work. Discard incomplete pairs and comparisons affected by
uncontrolled load or unintended changes in workload, renderer or cache
conditions between comparable visits.

## Timings and limits

Measured on the owner's machine (WSL2, RTX 3090, 16 CPU threads) on 2026-11-16, with `main` at #30 against itself. Other runs shared the machine, so take the times as rough.

| Run | GPU (1280x720) | SwiftShader (480x270) |
|---|---|---|
| `trace` of the page as it opens (12 frames, 480x270) | 4 to 5 s | 14 to 15 s |
| `check` (all six; `ui-ja` skipped) | 6.3 min | 43 min |
| of which `trace` and `stills` (20 views, page and base, one run each) | 4.8 min | 24 min |
| of which `wrap` | 39 s | 7.7 min |
| of which `loop`, `res`, `flight` | 6 to 32 s each | 0.7 to 7 min each |

A trace of the page as it opens is 3065 lines, 138 kB. The same page gave the same trace byte for byte, twice on each renderer.

The limits, from `main` and from copies of it broken on purpose (8-bit levels; "worst tile": the largest mean over an 8 x 8 grid):

| Check, measure | `main`, GPU | `main`, SwiftShader | broken, GPU | broken, SwiftShader | limit |
|---|---|---|---|---|---|
| `wrap`: worst tile of stills across the wrap (elsewhere) | 0.93 (1.24) | 0.61 (0.77) | 4.07 | 4.07 | 1.5 x elsewhere + 1 |
| `wrap`: worst tile at frame 27 of a flight, across (elsewhere) | 2.84 (2.80) | 3.46 (3.50) | 6.21 | 6.52 | 1.5 x elsewhere + 1 |
| `res`: settled picture against the still, mean | 0.63 (0.71 with the exposure meter) | 0.61 | 1.03 | 1.15 | 0.9 |
| `flight`: cruise, mean | 1.13 (1.21 with the exposure meter, same exposure) | 1.16 | 2.79 | 2.10 | 1.8 |
| `flight`: exposure range over the last 20 frames, stops | (none) | (none) | | | 0.01 (0.0024 cruise, 0.0030 at 3 km, GPU) |
| `flight`: near the clouds, mean | 1.09 | 1.34 | 4.73 | 4.53 | 1.6 (GPU), 1.9 (SwiftShader) |

The broken copies: for `wrap`, the sea's gusts read at `x / 250.0` instead of `x / WEATHER_KM` (a seam on the sea only); for `res`, the mean at rest trusting 3 frames instead of 63; for `flight`, `uWay` always 0 (no reprojection). With a base, `flight` also fails above 1.1 times the base's mean plus 0.03.

Other copies broken on purpose, each caught: the loop stopping one frame early (`trace`: frame 39 of every still view; `stills`: max 1 to 6), `HERO_PIXELS.fhd` changed (`trace` and `stills` of `dpr2-fhd`), the earthshine doubled in the shader (`stills` of `crescent` only, max 22; the trace sees the shader text in every view), a CSS filter on the canvas (`stills` only: the trace is identical), the loop never stopping (`loop`), the picture kept small after a stop (`res`).

## Files

| File | What it holds |
|---|---|
| `sky.mjs` | The command line; the queue and the time limit. |
| `make-stars.py`, `test/make_stars_test.py` | Builds the star catalogue, `data/stars.bin` (not a test tool; see above); its test runs the script's way from the chosen stars to the file without the network (stars given in the test; every record of `data/stars.bin` read as the page reads it and written again, to the same bytes): `python3 -m unittest discover -s tools/test -p 'make_stars_test.py'` (standard library only; CI runs it). |
| `test/stars.test.mjs` | Unit tests of the star catalogue and its texture: the file's length a multiple of 6, 8873 stars, brightest first, Sirius and Canopus in their places; `buildStars` from the bytes: no cell over `SLOTS`, each cell filled from its first slot, brightest first, and the stars a full cell drops (33) all fainter than magnitude 5.4; `pageStars` from a page's block or its file. |
| `views.json` | The fixed views. |
| `lib/browser.mjs` | Finding and starting Chrome (the renderer flags), the DevTools connection, the local server (its `delay(pathname)` holds answers back, as a slow network would). |
| `lib/page.mjs` | The driver: a page in a fresh tab on the fake clock, ready, stepped, shot. |
| `lib/inpage.mjs` | The script that runs in the page first: the fake clock, the draw counts, the GL trace. |
| `lib/glsl.mjs`, `test/glsl-check.test.mjs` | The command `glsl`: the page's states, the recording of the texts, the coverage, glslang's findings and the known ones; and their unit tests, with the house rule on blending (no `CONSTANT_ALPHA`). |
| `lib/modules.mjs` | The page's modules read as text (a small tokenizer): the imports and exports, the names each declares and uses, the names that would fail silently, the classic scripts of `index.html` and their names. For `test/modules.test.mjs` and `eslint.config.js`. |
| `lib/trace.mjs` | The trace file: writing, reading, comparing. |
| `lib/png.mjs` | PNG reading and writing (Node's zlib), picture differences, the shift between two pictures. |
| `lib/run.mjs` | Running a view; the commands `trace`, `stills`, `drive`, `perf`; base revisions. |
| `lib/checks.mjs` | The checks and their limits. |
| `look.json` | The look invariants: the flaws reported, their views, measures and limits. |
| `lib/sample.mjs`, `test/sample.test.mjs` | Selection and replay of fresh views, including motion and the stop. |
| `lib/look.mjs`, `lib/measures.mjs`, `lib/sheet.mjs` | The command `look`; the measures of a still; the contact sheet. |
| `test/proof.test.mjs` | Unit tests of the proof's list of views (they exist and cover day, dusk, night, thin clouds, cruising height and orbit), and of the trace class `line` (it leaves out the lines `#line L S` and empty lines of shader texts, nothing else). |
| `test/measures.test.mjs` | Unit tests of the measures on synthetic pictures, and of the registry: `node --test tools/test/*.test.mjs`. |
| `lib/d3d.mjs` | The command `d3d`: Windows Chrome on Direct3D 11, its harness pages, its cleanup. |
| `lib/d3dperf.mjs` | The command `d3dperf`: its views, the rounds in turns, the verdict. |
| `land/2/`, `land/4/` | Test data for both fine levels (see [The land's tiles](#the-lands-tiles)). |
| `test/land-wait.test.mjs`, `test/land.test.mjs` | Unit tests of the land's loader and of the tools' wait and server for it; of the land's place, windows and colours in the page. |
| `make-relief.py`, `make-cover.py`, `make-parcels.py` | Build the height grids, the water and land use tiles and the shared parcel texture. See [the build instructions](../docs/development.md#judging-a-change). The Python tile tests include round trips through the cover encoding and shared borders. |
| `make-land-tiles.py`, `test/land_tiles_test.py` | The land's tiles for `?land=1` (see `docs/design.md`, "Land"), in Python with Pillow and NumPy; its unit tests (the TIFF reader, the Land Cover map's shares by area, Natural Earth's shapes drawn into cells, the two joined, the land and the colour at a coast): `python3 -m unittest discover -s tools/test -p '*_test.py'`. |
| `test/aurora.test.mjs`, `test/aurora-extra.test.mjs` | Field directions at the poles, the oval at its seam, motion across the map and at New Year, and the activity in a shared address. |
| `test/page-text.test.mjs` | Unit tests of `pageText`: this repository's page with every module of `js/` put back once, a page of one file, a stamped and a missing module, a split page (the join's order, a module imported twice, a missing import); `pageShaders` of this page (its ten shaders) and of a page with its shaders as blocks and as files of `glsl/` (the same `pageText`; a missing file, blocks beside the list); the shader loader as the module gives it, read on a Node without `require()` of an ES module. |
| `test/modules.test.mjs` | Unit tests of the modules as files: the import graph (no cycle, every file of `js/` reached from `main.js`, every imported name exported, one `modulepreload` link for each file), and the names that would fail silently: each module must declare or import every top-level name of another module it uses, among them the 29 that are also element ids (`level`, `sound`, `clock` …) and `closed`, a property of `window` (a forgotten import would give the element or the property, with no error). It reads the JS with the small tokenizer of `lib/modules.mjs`, no dependency; ESLint takes the same names out of the browser's globals (see `eslint.config.js`). |
| `test/pure-modules.test.mjs` | Unit tests that import the pure modules (`constants`, `sizes`, `atmosphere`, `state`, `astronomy`, `stars`, `exposure`, `camera`, `slices`, `gl`, `glsl`, `shaders`) in Node, with no browser global, and check a few plain facts of each. |
| `stamp.mjs`, `test/stamp.test.mjs` | The stamp of the published page, its `?v=` and import map, and its check of the loader's lists of shaders and data files against the files of `glsl/` and `data/` (see "Publishing" in `docs/development.md`), and its unit tests. |
| `test/shaders.test.mjs` | Unit tests of the shaders' files, the data files and their loader (`js/shaders.js`): every file of `glsl/` and `data/` listed and every listed file there, every shader the renderer links listed; no star block left in the page, the stars built from `starBytes()`; a `preload` link for each file, at the loader's address and in its mode, on the sources and stamped; one fetch per file, all at once, at `?v=` when asked, relative to the module; a 404, a 500 or no network on a shader's file or on the star catalogue fails the loading with the file's name, logged once, not tried again; the page's loading asked for once (`shadersLoaded`) and waited for first in `load()`, outside its levels, a failed one final, never an unhandled rejection; `joinShaders` (each shader's text, and its files by source number: `shaderFiles`), and a failed join (a missing file, an include that names a file not fetched) fails the loading, with the file's name, as a failed fetch does. |
| `test/glsl.test.mjs` | Unit tests of the shaders' joiner (`js/glsl.js`, `assemble`): includes joined in place, nested, one newline at each file's end, the files in include order; a missing file, a file included twice, a cycle and a malformed include line each throw with the file and line. And of the files on disk: every shader joins, every include resolves and none twice, the loader's list of parts (`SHADER_PARTS`) is each root's includes in order and every file under the root's folder (`glsl/scene/`) is included, each file's `#if` frames and middle clouds' markers open and close inside it, no part starts or ends with a blank line, and `midLines` on each file before the join gives the lines of the joined text's `midLines`, with and without the middle clouds. The `#line` directives: before and after each part, after each `#elif`, `#else` and `#endif` of a file that includes others; `withDefines`; `nameLog` (each `ERROR:`/`WARNING:` place named, other forms and sources left as they are). Then a walk of every program's text as the compiler counts its lines (`places`: `#line`, and the `#if` frames that ask whether a name is defined; a `#line` in a skipped branch does nothing), for every set of the names the root asks for, with and without the middle clouds: every line of the files is read in some program and keeps its file and number there, except an `#elif`, `#else` or `#endif` of the root after a skipped part. |
| `test/d3dperf.test.mjs` | Unit tests of `d3dperf`'s arithmetic (the medians, the spread, the verdict, the summary line). |
| `ref/` | The Monte Carlo reference of the page's atmosphere (see [The reference](#the-reference)); `ref/sky.mjs` reads the page's places of the sun and the moon out of the page (`pageText`, from `onSky` to `moonOnSky`, up to `horizonDip`). |
| `test/sound.test.mjs` | Unit tests of when the page's sound plays (`SkySound.attach` on a fake Web Audio): silent under the loading state, back with the picture; and the page's side of it (`showPicture`, the `covered` option), read from the page's source. |
| `test/moon.test.mjs` | Unit tests of the moon on the UTC clock against Meeus's worked example and JPL Horizons, the parallax, eclipses and the lunar standstills. |
| `test/shake.test.mjs` | Unit tests of the shake of the low clouds' reads of the noise near the eye (`shake`, read out of the page): each pixel's run of frames as long as a still's spread evenly over the cube, and within a frame noise from pixel to pixel (a patch does not move together). |
| `test/air.test.mjs` | Unit tests of the page's table of multiple scattering (read between its columns against a finer table) and of the reference's closure. |
| `test/balance.test.mjs` | Unit tests of the white balance under a low deck (`balanceFor`, read out of the page with the air's tables): the shader and the balance take the deck's light from one source (`DECK_LIGHT`); nothing changes at a cover of 0.5 and under or over the deck's tops; the balance goes over smoothly with the cover, the eye's height and the sun; how far it goes at a low sun and by day. |
