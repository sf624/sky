# How Sky draws a frame

This document follows one frame from the address bar to the pixel. It
describes the code on `main` as it is. Names are those of `index.html`,
the modules in `js/` and the shaders in `glsl/`: functions, constants, uniforms and element ids. Plans and known flaws are
in the [issues](https://github.com/sf624/sky/issues), not here.

**[First picture](#from-the-address-bar-to-the-first-frame).** `index.html`
requests preloads of the shaders and star catalogue and shows the loading
screen. [`startview.js`](../js/startview.js) sets the initial view from the
controls and URL. [`main.js`](../js/main.js) calls `shadersLoaded` in
[`shaders.js`](../js/shaders.js) to fetch the files and join the shaders.
[`quality.js`](../js/quality.js) starts the renderer at a working quality
level. [`renderer.js`](../js/renderer.js) links programs, builds tables and
textures, and draws a probe to prime the exposure meter. The first live
frame sets exposure. The next puts the picture on the canvas.

**A frame.** [`loop.js`](../js/loop.js) advances flight, updates the celestial
state as needed and calls the renderer. The renderer refreshes air tables
and cloud light and shadow maps as needed, then runs the active land, cloud
and aurora passes.
[`scene/main.glsl`](../glsl/scene/main.glsl) combines their results with
the rest of the view and applies exposure and the tone curve.
[`mean.glsl`](../glsl/mean.glsl) uses distance to reproject history and
blend it with the new frame. [`meter.glsl`](../glsl/meter.glsl) samples the
mean to guide later exposures. The renderer copies or enlarges the mean for
display, with the cabin and other overlays added as needed.

Middle clouds and cirrus can be prepared on demand. When land is enabled,
its tile loading and pass setup start after the first picture.

**Where to look**

- [Air](#the-air) — optical depth and scattering tables in [`atmosphere.js`](../js/atmosphere.js). Scattered light at each sample in [`scene/light.glsl`](../glsl/scene/light.glsl).
- [Low clouds](#low-clouds) — density in [`clouds/shape.glsl`](../glsl/scene/clouds/shape.glsl) and ray marching in [`clouds/march.glsl`](../glsl/scene/clouds/march.glsl).
- [Cloud shadows](#the-clouds-shadow) — depth maps from [`pass/shadow-map.glsl`](../glsl/scene/pass/shadow-map.glsl), sampled in [`clouds/shadows.glsl`](../glsl/scene/clouds/shadows.glsl).
- [Middle clouds](#middle-clouds) — density and lighting in [`scene/middle.glsl`](../glsl/scene/middle.glsl) and the ray pass in [`pass/middle.glsl`](../glsl/scene/pass/middle.glsl).
- [Cirrus](#cirrus) — textures from [`ice.glsl`](../glsl/ice.glsl) and ray marching in [`cirrus/march.glsl`](../glsl/scene/cirrus/march.glsl).
- [Sea](#the-sea) — wave maps from [`waves.glsl`](../glsl/waves.glsl) and shading in [`scene/sea.glsl`](../glsl/scene/sea.glsl).
- [Land](#land-a-probe) — tile streaming in `renderer.js`, surface hits and materials in [`pass/relief.glsl`](../glsl/scene/pass/relief.glsl), and shading in [`scene/land.glsl`](../glsl/scene/land.glsl).
- Aircraft — [steering](#steering) in [`steering.js`](../js/steering.js) and [wing and pane](#the-window-seat) draws in [`seat.js`](../js/seat.js), using geometry from `wing.js`.
- [Sun, moon and stars](#sun-moon-stars) — directions and sky rotation in [`celestial.js`](../js/celestial.js), star grid in `stars.js`, and drawing in `scene/main.glsl` with [`scene/night.glsl`](../glsl/scene/night.glsl). [Aurora](#aurora) has its own [`aurora.glsl`](../glsl/aurora.glsl) pass.
- Pipeline — [`scene.glsl`](../glsl/scene.glsl) selects the shader parts for each scene pass. See [exposure](#exposure-and-the-tone-curve), [frame history](#the-heros-mean-over-frames) and [drawing size](#the-drawing-size).

## The page

`index.html` holds the markup and the `<script>` blocks below; the CSS is
in `sky.css` beside it, the page's main script in `js/`, ES modules:
`js/main.js` and the modules it imports (the table below), the
fragment shaders in `glsl/`, one file each (the table after it), and the
star catalogue in `data/stars.bin` (see [Stars](#sun-moon-stars); its
layout in `data/stars.md`). The page loads no other file but these and the
land's tiles. A module does not load from a file (`file://`): the page must be
served over HTTP (see "Running the page" in
[development.md](development.md#running-the-page)).

| Block | Kind | What it is |
|---|---|---|
| (no id) | JS | `TEXT`, the strings in Japanese and English, `WEATHERS` (the weathers of the panel's list, see [Weathers](#weathers)) and `applyLanguage`. It runs right after the panel. |
| (no id) | JS | Explains how to serve a local copy and links to Sky online when opened from a file. Over HTTP it wires up the retry button and reports a module that could not load. |
| (no id) | JS | `SkySound`: the background sound (see [Sound](#sound)). |
| `js/*.js` | JS modules | Everything else: `js/main.js` and the modules it imports (below). They run once the page is parsed, and `main.js` starts the loading. A `modulepreload` link in the head for each file starts every fetch at once. The classic scripts above define globals they read (`TEXT`, `WEATHERS`, `LANG`, `applyLanguage`, `SkySound`). |

The fragment shaders, each with a root file in `glsl/` (until December 2026
each was a `<script type="x-shader/x-fragment">` block of `index.html`,
with the id in the second column). The renderer
links each by that name (`link('fs')`); `js/shaders.js` gives the file of
each name (`SHADERS`) and the files each root includes (`SHADER_PARTS`),
and fetches them all at once, with the star catalogue (`DATA_FILES`). A
`preload` link in the head for each of these files (`as="fetch"
crossorigin`, the address and mode of the script's fetch) starts every
fetch while the page is parsed. The full-screen vertex shader is a string in
`js/renderer.js` (`VS`). The wing has its own in `js/seat.js` (`wingVertex`).

| File | Name | What it is |
|---|---|---|
| `noise.glsl` | `noise` | Draws the cloud noise and the weather map once, at start. |
| `rolls.glsl` | `rolls` | Grows the map of the middle clouds' rolls once, when middle clouds are first shown (see [Middle clouds](#middle-clouds)). Five programs, one for each of its draws. |
| `ice.glsl` | `ice` | Draws the cirrus's map, ice and way once, at start or when cirrus is first shown (see [Cirrus](#cirrus)). |
| `waves.glsl` | `waves` | Draws the map of the waves on the sea once, at start. |
| `far.glsl` | `far` | Smooths the weather map over tens of km for `cloudLayer`. In [Local climate](#local-climate), a second pass updates the regional cloud amounts. |
| `aurora.glsl` | `aurora` | Integrates [auroral light](#aurora) along the camera rays before the scene. |
| `scene.glsl` | `fs` | The scene draws air, clouds, sea, cirrus, sun, moon and stars. Its other `main` functions have programs of their own. `CLOUD_PASS` draws the [low clouds](#low-clouds) in two stages before the scene, with separate programs for the stages except in the view from orbit. `CIRRUS_PASS` draws the [cirrus](#cirrus) before the scene. `SHADOW_MAP` makes the clouds' depth maps, `TOPS_MAP` the map of the tops and `SKY_LIGHT` the sky's light on the clouds. On a page with middle clouds, more programs with their lines in the text (see [Middle clouds](#middle-clouds)). |
| `mean.glsl` | `mean` | Joins each new frame of the aircraft's view to the picture so far. |
| `show.glsl` | `show` | Copies that picture to the canvas, with dither. |
| `enlarge.glsl` | `enlarge` | Shows that picture on a canvas with more pixels, enlarged and sharpened, with dither (at `high` and `max`; see [The drawing size](#the-drawing-size)). |
| `dazzle.glsl` | `dazzle` | Adds light round a bright sun to the finished picture on the canvas. |
| `wing.glsl` | `wing` | Shades the wing, including its moving flaps and track fairings, into a separate colour and depth buffer. |
| `pane.glsl` | `pane` | Combines the exterior with the wing and adds the optional light on the pane. |
| `meter.glsl` | `meter` | Meters the picture for the exposure, block by block. |
| `cupola.glsl` | `cupola` | Draws the seven windows and the inside of the [ISS Cupola](#iss-cupola) over the finished canvas when selected. |

Five shaders include `glsl/tone.glsl`. The scene applies the tone curve
and display power (`toned`), the meter undoes them (`untoned`), and the
sun's dazzle does both. The wing and the pane use its sunlight scale.
Each root includes it once. The page fetches
the file only once.

The scene also has parts in `glsl/scene/` (step 5 of
[#4](https://github.com/sf624/sky/issues/4), December 2026). The root,
`glsl/scene.glsl`, holds the `#version` line, one line
`#include "scene/….glsl"` for each part, the blank lines between the
sections, and the frames that span parts: the passes' frame
(`#ifdef CIRRUS_PASS` … `#else`, one part for each pass's `main`),
and the middle clouds' markers around
`middle.glsl` and around the `#elif` lines of their passes. So the root
reads as the list of what each program compiles. Each part is a run of
whole lines in the order of the one file it was cut from, and holds whole
frames: no `#if` frame and no pair of markers opens in one file and closes
in another.

The loader joins the parts once, right after the fetch: `joinShaders`
calls `assemble` of `js/glsl.js` for each shader. Each include line
becomes the text of the file it names (names relative to `glsl/`), which
ends in one newline. A missing file, a file included twice, a cycle or a
malformed include line fails the loading, with the file's name, as a
failed fetch does. The joiner does not run the preprocessor: every program
starts from the same joined text. For each version of the scene,
`sceneSource` applies `midLines`, then removes line comments and
indentation. If there are block comments or backslashes it skips that
last step. `fragment()` keeps these two sources and adds each pass's
defines when needed. For a root without includes,
the joiner gives the file's own text.

The joined text keeps each file's own line numbers for the compiler's
messages. `assemble` returns the files in the order they were included
(the root first): a file's place in that list is its source number.
It puts `#line 1 k` before the text of part `k` and, after it, `#line n 0`
for the root's next line `n`. A skipped branch (every pass but the
program's own) skips the `#line` that follows its
part too, while its lines still count, so the root's line is given again
after each of its `#elif`, `#else` and `#endif` lines. A directive right
before another is left out. `withDefines` puts the defines after the
`#version` line and `#line 2 0` after them (in the one-file shaders as
well), and `midLines` leaves an empty line in place of each line it takes
out, keeping the joiner's directives. So `ERROR: 1:45:` from the
compiler is line 45 of `files[1]`, and `nameLog` writes it
`ERROR: scene/head.glsl:45:` (`WARNING:` too) in the message that the
page shows and logs (`check` in the renderer passes each compiler's log
through it; a link's log and a log of another form are left as they are).
One kind of line is out of reach: an `#elif`, `#else` or `#endif` of the
root that ends a skipped branch holding a part is counted after that
part's lines, so an error on it names a line past the root's end.

| Part (in `glsl/scene/`) | What it holds |
|---|---|
| `head.glsl` | Precision, the quality knobs (`Q_*`) and their defaults, the passes' macros (`CLOUD_FRAME`, `CI_JIT`, `PASS_PIX`), common uniform declarations, the outputs of each program, the light map's bits (`halfBits`, `halfPair`, `lightMapAt`). |
| `air.glsl` | The air's constants, and with them the eye's and the night's (`STAR_*`, `GLOW_*`, `GLARE`, `DISC_SEEN`, `MOON_R`, `GRID`, `SLOTS`); `glareShape`, `discSeen`, `raySphere`, the density profiles, `depthToTop`, the scattering tables (`msTable`, `multiScatter`, `msHaze`, `ciSky`). |
| `night.glsl` | `hash3`, `noise3`, the moon's disc (`moonPixel`), the star catalogue's cells, the Milky Way, the zodiacal light, `glowSeen`. |
| `light.glsl` | The phase functions; the light the air scatters towards the eye (`addLight`, `addSharp`, `lightOnce`); `airDeck`. |
| `air-table.glsl` | `tAir`, `lutD`, `lutRay`; the air's table (`Q_AIR_LUT`, `AIR_LUT`): its axes, slices and reads. |
| `helpers.glsl` | Small functions the later parts use: the planet's shadow (`shadowSpan`), `hash` (included from `glsl/hash.glsl`, shared with `mean.glsl`, `show.glsl` and `enlarge.glsl`), `ign`, the view from the aircraft (`eyeSphere`, `airIn`, `orbitShare`), the airglow's depth, `ihash` (included from `glsl/ihash.glsl`, shared with `noise.glsl`, `rolls.glsl`, `ice.glsl`, `waves.glsl` and `far.glsl`). |
| `clouds/weather.glsl` | The low clouds' constants, `eye()`, `LONG_N`, `UNSEEN`, the shape's state, the weather at large, the cells from orbit (`CELLS`), the layer's record (`Layer`), the heads. |
| `clouds/shape.glsl` | `cloudShape`, `cloudField`, `cloudExtinction`, `cloudDensity`. |
| `clouds/maps.glsl` | The clouds' depth maps: their uniforms, axes and reads (`mapAt`, `mapDepth`). |
| `middle.glsl` | The middle clouds, whole: their uniforms, rolls, cells, sheet, density, columns and light. The root's middle clouds' markers stand around its include line. |
| `clouds/shadows.glsl` | `cloudShadow`, `lightSpread`, `columnDepth`, the sea's shadow and light under the clouds (`seaShadow`, `seaThrough`), the shadow map's texel (`SHADOW_MAP`). |
| `clouds/mist.glsl` | `mistFor`, `mistStep`, `mistShare`, the light and thickness of the mist beside a wet low layer. |
| `clouds/march.glsl` | `throughDeck`, `skyThrough`, `hg`, `airRun`, `marchReach`, and `clouds()`: the low clouds' march and light, one function of some 1,000 lines. |
| `sea.glsl` | The sea: `SEA`, its body's colour, `skyAt`, the waves' slopes, the glitter, the tilt of the footprint, `addSea`. |
| `cirrus/sheets.glsl` | The cirrus's decks and sheets, the ice texture, its noise, warp and veil. |
| `cirrus/ice.glsl` | The fibres, the tufts and the kinds of ice, `ciDensityAll`, `ciDensity`, the ice's height by its age (`ciHeight`, `ciSpread`). |
| `cirrus/march.glsl` | The ice's depth and phases, the low sun along the decks, `highCloud` (the march), `cirrusLight`. |
| `distance.glsl` | `distanceCode` (its other half is `decode` in `mean.glsl`). |
| `pass/cirrus.glsl` | `main` of `CIRRUS_PASS`. |
| `pass/shadow-map.glsl` | `main` of `SHADOW_MAP`. |
| `pass/tops-map.glsl` | `main` of `TOPS_MAP`, with `topsBound` and `topAt`. |
| `pass/air-table.glsl` | `main` of `AIR_LUT`. |
| `pass/sky-light.glsl` | `main` of `SKY_LIGHT`, with `skyLightTexel`. |
| `pass/view-ray.glsl` | `viewRay` gives the pixel's ray. The clouds and the scene read the surface distance through `surfaceEnd`. |
| `pass/clouds.glsl` | `main` of `CLOUD_PASS`. |
| `pass/mid-map.glsl` | `main` of `MID_MAP`. |
| `pass/middle.glsl` | `main` of `MID_PASS`, with `midClouds`. |
| `land.glsl` | Map colours, spectra and lighting. `materialAt` samples the tiles, `materialRead` unpacks the result and `addLand` lights the surface. |
| `pass/relief.glsl` | `LAND_PASS` finds the ground and computes slope, shadow, water boundaries, land cover and colours. |
| `main.glsl` | The picture's star uniforms (`uStars`, `uStarRows`, `uStarMoon`, `uStarGap`) and its `main` (one function of some 1,000 lines), which joins the passes and draws the air, the sky, the sea, the land, the sun and the moon. |

Some code stands where the text first needed it rather than with its
topic, since GLSL declares before use and the cut moved no line: the
night's and the eye's constants in `air.glsl`; `eye()`, `LONG_N` and
`UNSEEN` with the low clouds' weather; `hg`, `throughDeck` and `airRun` in
the clouds' march; `skyAt` and `SEA` in the sea; the light map's bits in
`head.glsl`; `lightOnce` and `addSharp`, which only the air's table pass
uses, in `light.glsl`.

The modules, in the order they run (each after the modules it imports;
`main.js` imports them in this order). Each is a set of whole statements
of the script as it was in one file, with their text and indentation; one
`export { … };` list ends each. A `let` that another module assigns has a
setter beside it (`setHeroPixels`, `setBuiltHaze`, `setYEAR`, `setRender`,
`setLoaded`). Imported bindings are read-only. The imports form no
cycle: three modules call functions of modules that run after them, through
a hook that `main.js` fills before anything can call it (`connectLoop` hands
`fly`, `fall` and `drawHud` to the frame loop, `connectSteering` hands
`setDebug` to the I key, `connectPanel` hands `showQuality` to the language
select).

| Module | What it holds |
|---|---|
| `constants.js` | Geometry, flight, texture, meter and exposure constants; the quality levels (`QUALITY`, `LEVELS`); `towerLobes`. |
| `sizes.js` | The drawing limit (`heroPixels`), the drawn and shown sizes of a canvas, the size of a smaller frame. |
| `atmosphere.js` | The model of the air and its tables: depths, multiple scattering, haze (see [The air](#the-air)). |
| `state.js` | The low and middle layers' records, `state` (the view, the light, the weather), `builtHaze`. |
| `astronomy.js` | Directions, the sun, sidereal time, the clocks, the moon's place, `horizonDip`. |
| `aurora.js` | The magnetic frame, oval boundaries, activity and light for the [aurora](#aurora). |
| `stars.js` | The star texture, built from the catalogue's bytes (`buildStars(bin)`, `data/stars.bin`). |
| `exposure.js` | Exposure, white balance, saturation, the eye. |
| `flags.js` | What the address asks for at load: `?res`, `?enlarge=0`, `?land=1`, `?relief=0`, `?aerial=gsi`, `?greys=0` and `?aurora`. Also the address's parameters (`params`) and the record of `?stats` (`stats`). |
| `climate.js` | Loads the monthly cloud field, interpolates the season and updates the regional map. |
| `relief.js` | Decodes the height grid and samples the ground below the eye. |
| `aerial.js` | Selects visible GSI photo tiles and manages their texture, arrival and credit. |
| `world.js` | The share of orbit, the weather at large, the land's place and axes, `farElev`. |
| `celestial.js` | `celestial()`: the sun, the moon and the lights in `state`; the year asked for (`?year=`). |
| `cupola.js` | The eye, field of view, station axes, the Sun through each opening and the window draw. |
| `camera.js` | The camera of a view from the aircraft (`cameraOf`), the aircraft's own axes (`airframe`), and the view of the moment (`view`). |
| `slices.js` | Work done a slice at a time between frames (`slices`, `nextFrame`, `soon`) and the order of shadow layers (`shadowLayers`). |
| `gl.js` | The counts for `?stats` (`countMemory`, `countDraws`), and `fs` with or without the middle clouds' lines (`midLines`, an empty line for each line taken out). |
| `glsl.js` | The shaders' joiner: `assemble` puts a root file and the files it includes together into one text, with `#line` directives; `withDefines` puts the defines after the `#version` line; `nameLog` names the file and line of each place in a compiler's log. |
| `shaders.js` | The shaders' files and the data files: the file of each shader (`SHADERS`), the files each root includes (`SHADER_PARTS`), every shader file to fetch (`SHADER_FILES`), the data files fetched with them (`DATA_FILES`: the star catalogue, `STARS`), the fetch of all of them in one round (`loadShaders`; the data files as bytes), the files' texts made the shaders' texts once, right after it, each root joined with its parts (`joinShaders`), the page's one loading of them that every loading of the renderer waits for (`shadersLoaded`), each shader's text and files once it is in (`shaderText`, `shaderFiles`), and the star catalogue's bytes (`starBytes`). |
| `labels.js` | The panel's elements and the hero's (`hero`, `panel`, `fsButton`, `langSelect`), their labels (`showLabels`, `altText`, `speedText`), the land's line of place names (`landSayPlace`). |
| `wing.js` | A tapered wing in metres, its controls and elastic bend. |
| `seat.js` | The wing's projection, indexed mesh, buffers and two draws for the window view. |
| `renderer.js` | `makeSky`, whole: the renderer (see the next sections), and the land's colours before it (`landBasis`). Its parts share some 45 `let`s across their closures; it cannot be cut without rewriting. |
| `loop.js` | The frame loop: a frame asked for (`kick`, `update`), the frame itself, the haze rebuilt in slices; the renderer in use (`render`), `loaded`, and the `debug` record of the last frame. |
| `controls.js` | The panel's sliders and selects: the date and the moon, the weather (`?weather=`), the drawing limit, the altitude, the speed, the time-lapse (`playing`, `pace`, `schedule`), the clock, "here". |
| `hud.js` | The head-up display (`?hud=1`, the H key), on its own 2D canvas, and `window.__hud`, `window.__flight` for the tools. |
| `sound.js` | The page's link to `SkySound` (the sound select, the volume, the air following the altitude and the speed), and `showPicture`. |
| `steering.js` | Steering by keys and by the stick: turning, climbing, banking, levelling off (`fly`, `steers`). |
| `panel.js` | Opening one group of controls at a time and closing it on Escape, dragging to look around, the overlays that get out of the sky's way (`showIntro`, `wake`), the language, full screen. |
| `startview.js` | The first view from the address (`?time`, `?moon`, `?now`, `?rate`, `?play`, the place and the attitude), run once. |
| `compiler.js` | Starts a WebGL2 context in a worker while the files arrive (`prepareDevice`). On Direct3D 11 it can also prepare the middle cloud programs (`prepareMiddle`). |
| `loading.js` | Shows completed work in four stages, elapsed time on a slow start and the reason for a restart (`loadingPanel`). |
| `quality.js` | `?stats` (its overlay and the bench), the quality levels and their automatic choice, `load` (it waits for the shaders' and data files first), `fail`, `fall` and `restart`. |
| `debug.js` | `?debug=1` and the I key: the build, the address that draws this view again, the renderer, the size drawn, the canvas and the frame time, in a corner (`setDebug`). |
| `main.js` | The entry: it imports every module in the order in which they run, fills the three hooks, asks for the shaders' and data files (`shadersLoaded`), and starts the loading after the first paint (`load`, which waits for the files, then the first frame). |

There is one canvas, `#sky`, the hero: the view from an aircraft. Clouds,
sea, cirrus, glare. It flies (900 km/h by default) and is drawn as a mean
over frames. It fills the window, and the page does not scroll.
`makeSky(canvas, view, { done, shown })` makes its renderer, a step at a
time (see the next section).

### Weathers

`WEATHERS`, a table in the first script, holds the weathers of the panel's
list. Each has an id (its name in the address), its names in English and
Japanese, a weight, the values of the sliders it sets (`cloud`, `mid`,
`cirrus`, `haze`, `wind`; one not named goes to 0, or for `haze` and
`wind` to its first value), the low layer (`low`), the middle layer (`midform`,
`midbase`, `middepth`, `midrolls`, as in the address; not named, its first
values) and a place on the weather map (`at`, km; 0,0 if not named). A
value is a number or `[low, usual, high]`. The list's options and their
text are made from the table. Rain clouds (`rain`) pairs a wet sheet
(`low.form=1`, `low.smooth=0.85`, `low.depth=0.77`, `low.wet=1`) with
a broken middle layer starting at 2.095 km. Its weight is zero so the die
still gives the same skies for old seeds. Each new choice restores the
defaults of any fields it leaves out.

- Chosen from the list, a weather sets its usual values and moves the
  aircraft to its place. The place jumps, so the picture starts again
  without its past (`reset` in the frame, a move of more than 1 km).
  Middle clouds raised from 0 are built as when their slider is raised
  (`midWanted`, see [Middle clouds](#middle-clouds)): the frames go on
  without the layer until its programs are ready (on Direct3D 11 they are
  compiled ahead, from the first picture on).
  A weather with another haze also rebuilds `msData` (see the frame loop
  in [From the address bar to the first frame](#from-the-address-bar-to-the-first-frame)):
  in slices between the frames, while the frames draw the old table.
- The die draws a weather from a seed: one of the table by weight, then
  each value between its low and its high, and any whole-km place on the
  map. The seed's numbers are xorshift32 started from the seed through
  lowbias32. The same seed gives the same weather, values and place. The
  ranges are those under which each weather was looked at, so a draw
  stays a real combination of layers, not noise over the sliders.
- The list shows the weather while the five sliders and both layers hold
  what it set (after the sliders' rounding); once one is moved it shows
  "custom", an option that is hidden and disabled otherwise. Without
  `weather` in the address, it shows the weather whose usual values the
  sliders and both layers hold: the page's first values are those of
  "Partly cloudy" (`mixed`, cumulus and cirrus).
- A choice in the panel writes `weather` (and `seed`) into the address
  with `history.replaceState`, and takes out the parameters it sets
  (`cloud`, `mid`, `cirrus`, `haze`, `wind`, `midform`, `midbase`,
  `middepth`, `midrolls`, `low.*`, `at`), so that the address can be shared.
  `?weather=random` without a seed only adds the seed drawn.
- A preset stays fixed through a time-lapse. The seasonal option below
  follows the calendar.

#### Local climate

With the map on, `weather=local` lets clouds change across the view.
This is the default for a map link with no weather settings. Explicit
cloud amounts and low or middle layer fields always take precedence.
Presets, including seeded draws, still use the fixed weather map. A
link with only `at`, `seed`, `haze` or `wind` among the weather parameters
also keeps the earlier behaviour unless it requests `weather=local`.

`climate.js` loads a single global file on first use. The first 223,488
bytes hold twelve months of total cloud cover from NCEP/NCAR Reanalysis 1,
in order from January. Each plane has 192 columns east from Greenwich
and 97 rows from the north pole to the south. Linear filtering between
month centres wraps from December to January. The next 518,400 bytes
hold 720 × 360 cells from 180° W, north to south. Each pair gives the
land fraction and `sqrt(mean height / 9 km)`. All
values use the full byte range. The surface uses the global grids, so
the cloud pattern is independent of delays or gaps in detailed tiles.

The `far` shader projects the same frame as the ground onto a unit sphere.
It varies the monthly mean with smooth noise in Earth coordinates at
roughly 700, 220 and 75 km. It estimates the three layers from this total.
There is more low cloud over water, less where the ground rises through
the low layer, and more middle cloud over high ground. The low layer
uses the resulting cover. The other two get a fraction of the density
at middle and thin cloud settings of 0.46 and 0.58. These are visual
choices. The map contains no observations of individual layers or days.

`uBigOn.x = 2` selects this field in the scene, lighting and cloud passes.
It occupies level 0 of `uFar`, leaving the original map at level 2.
For each eye-relative coordinate x in km, the texture coordinate is
`0.5 + 0.5 x / (768 + |x|)`. This puts samples about 3 km apart near
the aircraft. Only a change of Earth frame or season redraws this map.
The small field starts at a phase set by latitude and longitude, then
moves with the existing flight integrator. **Copy URL** preserves this
phase, the Earth rotation and the calendar year.

Until the data arrive, or after a failure, Sky uses its ordinary cloud
maps with the local option's layer settings. Choosing another preset
and switching back retries a failed load.

## Conventions

- **Lengths** are in km, in the shaders and in the JS.
- **Axes**: x west, y up, z south. The centre of the planet is the origin.
  The eye is at `(0, RG + uAlt, 0)`, with `RG` = 6360 km (the ground) and
  `RT` = 6460 km (the top of the air). `uAlt` runs from 0.3 to 400 km (see
  [The altitude](#from-the-address-bar-to-the-first-frame)): above 100 km
  the eye is outside the air, and the air along a view ray starts where the
  ray enters it (`tAir`, see [The air](#the-air)); everything else starts
  at the eye.
- **From orbit** (`ORBIT_KM` = 40 to 100 km, in the JS, and passed to the
  shaders as a `#define`): the rules tuned at cruise and in the
  stratosphere that end or count at the eye go over, as the eye climbs
  from 40 to 100 km (a smoothstep, `orbitShare` in both), to the geometry
  of a view from orbit: how far the clouds' march reaches (`marchReach`,
  [Low clouds](#low-clouds)), the airglow's layer (`airglowDepth`,
  [Sun, moon, stars](#sun-moon-stars)) and the sun's height at which the
  clouds' light turns to the moon (`farElev`, [Sun, moon and sky in the
  JS](#sun-moon-and-sky-in-the-js)). Up to 40 km none of it changes the
  picture: measured on stills at 11, 20 and 40 km and on the views of
  `check`, which were the ones before pixel for pixel.
- **Directions**: `yaw` 0 looks south, 90 degrees west, -90 degrees east;
  a larger `yaw` turns the view to the right (clockwise seen from above),
  and a drag to the right lowers it. `pitch` is positive upwards.
  `camera(yaw, pitch)` gives the column-major `uCam`: right, up, forward.
  With the aircraft banked or climbing, `cameraOf(view)` turns it by the
  aircraft's attitude (see [Steering](#steering)).
  `uTan` is the tangent of half the vertical field of view (62 degrees
  by default, 34 over the wing, variable in the [Cupola](#iss-cupola)).
- **Spectra** are twelve wavelengths, 405 to 680 nm in steps of 25 (`WL`),
  stored as `vec4 X[3]`: four wavelengths per `vec4`. Loops run
  `for (int k = 0; k < 3; k++)`. `uWL` holds each wavelength divided by
  550 nm.
- **Light** is in units of the sun's irradiance. The weights `uWR`, `uWG`,
  `uWB` turn a spectrum into linear sRGB with the solar spectrum folded in
  (`W` in the JS, from the CIE 1931 functions `CMF` and `SOLAR`); the bare
  sun has luminance 1. `main` multiplies by `ISUN` = 20.
- **The way flown.** The aircraft does not move: the world does. `state.drift`
  is the way made over the sea, in km, wrapped to `[0, WEATHER_KM)` with
  `WEATHER_KM` = 256 so that it keeps its precision in single-precision
  floats. The shader reads clouds, sea and cirrus at `p.xz + uDrift`. When
  the drift wraps, every pattern read there jumps by 256 km, so **every
  pattern must repeat a whole number of times in 256 km**, or a seam shows.
  Hence `BASE_KM` = 8 (32 tiles of the noise), `DETAIL` = 7 (whole tiles of
  the fine noise per tile), the wave bands and the cells of the foam
  rounded to whole numbers per map (`rep`, `cells`), the swells with whole
  numbers of crests (`SWELL`), the cirrus frames stepping by whole numbers
  (the tile of the ice twice or four times in a unit of each, and every
  noise in the ice with a whole number of cells to the tile), and the bands
  of the cirrus's map written with whole-number frequencies in its frame.
- Comments in the code are plain English sentences that say what and why.

## From the address bar to the first frame

HTML and CSS show the horizon, the four stages and the first status
message immediately. The title, controls and full-screen button stay
hidden until there is a picture. Each segment tracks work in its own
stage. Their widths say nothing about the time left. The current
segment pulses unless the reader prefers reduced motion. The status
names the stage for screen readers and the progress bar includes the
counts. After six seconds the page shows elapsed time.

1. **Inputs.** `weather` sets the sliders of a weather, both layers
   and the place (see [Weathers](#weathers)). Then URL
   parameters with the id of a slider set that slider's value (the
   browser clamps it to the slider's range and step): they win over the
   weather, as `low.*`, `midform` and the others and `at` do. Then
   `readInputs()` copies the sliders into `state`. `now`, `rate` and `play`
   then act as the now button, the select and the play button, but the
   time does not run yet (see below). `alt`, `yaw`, `pitch`, `heading`, `bank`,
   `climb`, `at`, `pixels` and `res` are read directly (see
   [development.md](development.md#url-parameters)). Without `yaw`, the view
   starts 65 degrees to the side of the sun; without `heading`, the
   aircraft flies 60 degrees to the left of the view.
2. **The loading.** The shaders' files of `glsl/` and the star catalogue,
   `data/stars.bin`, are asked for as soon as the modules have run, all at
   once, once a visit (`shadersLoaded`); when every file is in, the
   files' texts become the shaders' texts (`joinShaders`; the scene's
   root joined with its parts by `assemble`), and the catalogue's bytes
   are kept for `buildStars` (`starBytes`).
   **Data** counts completed files. While they arrive, desktop browsers
   with `navigator.userAgentData` can start WebGL2 on an `OffscreenCanvas`
   in a worker. That gives the browser a chance to start its graphics
   process away from the page. The page gives the worker up to 1.25 s
   from its launch. If it fails or takes longer, startup continues.
   Two animation frames and a message give the browser a chance to paint
   before `load` waits for the files and this preparation.
   - **Graphics.** `makeSky` still needs its own WebGL2 context on
     `#sky`. It asks for extensions and links the programs for this view.
     On Direct3D 11 with `KHR_parallel_shader_compile` it submits the
     long jobs together. Elsewhere it waits at fences between groups
     of expensive links (`settle`). The extension lets the page poll
     `COMPLETION_STATUS_KHR` once a frame. Without it, a check can block,
     so the page checks one program per frame. The counter shows programs
     checked or completed against the number requested. The bar also
     counts the optical depth and star tables.
   - Meanwhile the tables of the CPU, in slices of about 8 ms, one a task
     (`slices`). Each is a generator (a job) that yields every little while.
     - `depths` (`buildDepths`): the optical depths from a point to the
       top of the air, the table of `depthToTop` (see [The air](#the-air)).
       The JS reads the same table (`sunDepth()`).
     - `starData` (`buildStars(starBytes())`): the star texture.
     - `msData` (`buildMultiScatter(haze)`): the multiple-scattering table
       (see [The air](#the-air)), for the haze given, the longest (some
       0.5 s; 0.2 to 0.3 s until the gathering had 8 azimuths and the
       aerosol's views). It reads `depths` (through `sunDepth`), so it starts when
       that is done, and goes on beside the star table, while the
       GPU compiles the programs and draws the textures; the first frame
       waits for it.
     - The slices of all these are paced by timers (`soon`), not by frames:
       while the page starts and the GPU draws the textures, a frame comes
       only every 50 ms or so. Paced by frames, after the other tables, the
       multiple-scattering table took 1.8 s and held the first picture back
       by 0.4 s.
     - With them goes a constant, `NIGHT`: the moonless night sky
       (airglow), 8.59e-10 of the sun's irradiance, about 4e-8 of the
       daytime sky.
   - **Sky.** The textures (see [Textures made at start](#textures-made-at-start)).
     The noise and the weather map are drawn in batches (`batches`), the
     weather map in strips of 64 rows (the scissor; each pixel is the
     same as from one draw); then, on a page that starts with middle
     clouds, the map of their rolls (its 483 draws, see
     [Middle clouds](#middle-clouds)); and so is the cirrus's ice in
     pieces of 512 × 512 (128 × 128 on software renderers) after the noise
     if the page starts with cirrus
     (else `render` draws them all at once when cirrus is first shown; see
     [Cirrus](#cirrus)). The cirrus's map is drawn before the noise, as soon
     as the programs are linked: some drivers finish a program only at its
     first draw (see `prime`), and the ice program is large; its driver
     works on it while the noise is built. After each batch the page waits for a fence
     (`batcher`). Startup batches start at four pieces on hardware and
     one on software. They double under 100 ms, up to 1,024, and halve
     over 250 ms. This leaves room for the browser to draw its own UI.
   - **First frame.** `prime` measures a trial picture. During that
     probe, `frameSteps` and `drawSteps` can pause for a fence between
     passes, including batches of the air tables. The probe restores
     the renderer's state. Ordinary flight runs the same steps without
     these waits. The programs that show the picture also run
     once without a pixel (the scissor). Some drivers finish a program only at
     its first draw, which can take a second: that happens now. ANGLE on
     Direct3D 11 (Chrome and Edge on Windows) compiles a program at link
     for one target, and again at its first draw into two or more, while
     the GPU process waits: the scene and the cirrus's pass draw into one
     target each (and the depth), the ice program into one target a draw,
     and the air's
     table's program, which draws into several (`LUT_MRT`), is drawn once
     into a pixel of as many as soon as it is linked (`warm`), while the others still
     compile. Once a
     fence says the GPU is done, that frame is metered, and once another
     says the meter is drawn, it is read: the read does not wait. (Metered
     right after its draws, the meter sometimes read the picture before it
     was drawn, about one load in fifteen on the test machine with the
     256^3 body: the first frame then began some 17 stops too bright.)
     Where the night eye hangs on the exposure (late twilight and night),
     the frame is drawn and metered again, at the exposure the last reading
     gave, until a reading lies within `ADAPT_START` of the exposure it was
     drawn at (see [Exposure](#exposure-and-the-tone-curve)); by day one
     reading does.
   - A context lost meanwhile (`webglcontextlost`: the GPU process
     restarted, or its driver gave up) ends the loading with an error at the
     next wait, instead of waiting for a fence for ever.
   - With `?timing` in the address, each part prints to the console as it
     ends (seconds since the page was opened: the tables, each program
     compiled, the noise, the cirrus, the waves, the first frame, the first
     picture), and every 5 s the programs it still waits for.
3. **Hand-over and errors.** The hero's `data-sky` becomes `ready` once
   the renderer is available. A page that cannot load the module or a
   required file reports the error and offers **Try again**, which
   reloads the page. Each shader or data file has a 30-second deadline
   covering its response and body. A file failure sets `data-sky` to
   `failed` and shows the file's path and the reason on screen.
   Changing the quality cannot repair the download. A failure while
   building the renderer can instead trigger a lower quality level
   (see [Quality levels](#quality-levels)). The page keeps the downloaded
   files and restarts at Graphics. If WebGL2 is unavailable or no level
   works, `data-sky` becomes `failed`. The error stays on screen with
   the available diagnostics and the retry button.
   `kick()` queues a frame. `resumeClock()` starts the clock if requested.
   It also resets the time base for accelerated playback when a quality
   change or GPU reset interrupts a flight. Real time stays on the clock.
4. **The first picture.** The first frame is only metered, as always (see
   [Exposure](#exposure-and-the-tone-curve)); if what it is drawn from is
   what `prime` drew, prime's reading stands, else it reads the meter at
   once. The second frame goes to the canvas, and `render` calls `shown()`:
   the last segment fills, the elapsed timer stops and the hero gets
   `.shown`. The loading screen lets the pointer through immediately.
   Its fade lasts 0.72 s, or ends immediately with reduced motion.

These pauses let the browser process input between jobs. A single call
such as `getContext`, a driver compilation or a draw can still delay
input or the next paint.

A hidden tab has no animation frames: there `nextFrame` waits 100 ms
instead (the browser slows that down further), so the loading goes on
slowly; the first frame waits until the tab is shown.

**The loop.** `update()` marks the state changed and calls `kick()`,
which asks for one `requestAnimationFrame(frame)`.

`frame(now)` then:

- does nothing in a hidden tab;
- if something changed: starts to rebuild `msData` and `upData` when the
  haze has changed (`buildHaze`). While the haze slider moves it waits,
  and starts `HAZE_WAIT` = 250 ms after the last move (on the first frame
  at once). The job takes some 1.05 to 1.25 s of script in node (see
  [Multiple scattering](#the-air)): `slices` runs it in
  slices of about 8 ms, one a task, between the frames, which draw the old
  table meanwhile. Built in one go, in one frame, it held the picture for
  0.32 to 0.47 s on Direct3D 11. Its last slice writes both tables; then
  `builtHaze` takes the new haze and `update()` asks for a frame: the
  table is uploaded, and the picture, the air's table and the sky's light
  on the clouds are drawn again, as at a change of the light (`builtHaze`
  is in their keys). A change of the haze while the job runs ends it, and
  the wait begins again. Then `frame` runs `celestial()` and sets the
  panel's labels;
- flies the aircraft (`fly`, see [Steering](#steering)): the controls,
  the turn, the climb, and `state.drift` grows by `speed / 3600 * dt`
  along `state.heading` (`dt` capped at 0.1 s, and 0 after a pause, so the
  aircraft never jumps);
- calls the renderer, which draws the clouds' depth maps first when they
  are out of date (see [The clouds' shadow](#the-clouds-shadow));
- asks for another frame only if the renderer returned true, or a
  control of the steering is held.

The renderer returns true while the aircraft flies, while its picture is
still settling, or while the exposure moves. So the page draws nothing at rest once the picture is
clean, or in a hidden tab. `visibilitychange` calls `kick()` again.

**Playing.** The play button runs the time at the rate of the select beside
it (`pace`, a factor of real time; 960 at first, a day in a minute and a
half). Each `tick()` moves the time by the time elapsed since the last tick
(`performance.now()`) times the rate. A gap longer than a quarter of a second
is not a frame (the tab was hidden): at real time the time catches up with
it, at the faster rates it counts as 0.25 s, so the time does not leap. A
new rate applies from the moment it is chosen. Past 24:00 the date moves
on by a day, and from the last day of the year to the first. The moon's age
runs on with the time, a day of age a day, and so does the sun on the
ecliptic (`state.dayShift`, see below): nothing jumps at midnight. At the
faster rates, ticks come with the frames (`requestAnimationFrame`), and
every frame is drawn again.

**Real time.** The sun moves a quarter of a degree a minute. At the default
drawing limit (WQHD, 1440 rows over the 62 degrees of the view) that is
less than a pixel in 10 s. So at real time the ticks come from a timer,
once a second, and the time that is drawn (`state.time`) moves in steps of
10 s (`REAL_STEP`): each step draws the picture again and lets it settle
(39 frames), and nothing is drawn in between, about 6 % of the frames.
The panel's clock shows the minute, which changes only on a step. In a
hidden tab the timer runs on (the browser slows it); `visibilitychange`
brings the time to the present at once. In flight every frame is drawn
anyway.

**Now.** The now button sets the date to today, the time to the device's
clock (taken as local solar time), the moon's age as moving the date does,
the rate to real time, and plays. On the UTC clock it sets the date, the
time and the year in UTC, and the moon is the moon of now.

**The altitude.** `state.alt` runs from `ALT_MIN` = 0.3 to `ALT_MAX` = 400
km, the height of the International Space Station. Its slider (`#alt`) has
a row of its own under the time's, as long as the panel, and is not in km:
up to `ALT_LINEAR` = 13 km it is even in km, 635 steps of `ALT_STEP` = 20
m, then even in log(h) over `ALT_LOG_STEPS` = 600 steps, 0.57 % of the
height a step: 74 m at 13 km, 230 m at 40 km, 2.3 km at 400 km.
`altPlace` and `altAt` turn a height into the slider's place and back;
every height in steps of 0.1 km up to 13 km has a place of its own. The
heights of `ALT_TICKS` (1, 5, 11, 20, 40, 100 and 400 km) are written
under the track (`.ticks`). On the desktop's panel (a track of 778 px) a
pixel is 32 m up to 13 km, 180 m at 20 km, 360 m at 40 km and 3.6 km at
400 km; on a phone 411 px wide (329 px), 75 m, 430 m, 860 m and 8.6 km.
While the range ended at 40 km (400 log steps), a pixel was 27 m up to 13
km on the desktop and 63 m on the phone. Before that, the slider shared a
row with three others and was even from 0.3 to 13 km in steps of 0.1 km:
77 m a pixel on the desktop, 86 m on the phone, 100 m a step. The value beside it
(`#altOut`) is a text field: it shows the height as the other values do
(in m below 20 km, to 10 m; in km above, to 0.1 km, and from 100 km in
whole km) and reads a number typed into it (`altTyped`): in km below 300,
in metres from 300 on, or as `m` or `km` after it says. (The rule is older
than the range above 40 km, and is kept, so that a number typed means what
it meant: "400" is 400 m. Heights from 300 to 400 km are typed with their
unit, "400 km", as the field shows them.) The state keeps the height itself, not the slider's
place: `?alt=11` draws at 11 km exactly, as before; a height set by the
slider is rounded to 10 m.

**The speed.** `state.speed` runs from 0 to `SPEED_MAX` = 30 000 km/h
(a satellite in a low orbit flies at some 27 600). Its slider (`#speed`)
holds places, as the altitude's: up to `SPEED_LINEAR` = 1000 km/h even,
20 steps of `SPEED_STEP` = 50 km/h, then even in log(v) over
`SPEED_LOG_STEPS` = 40 steps (9 % a step), each rounded to two digits
(1100, 1200, ... 3000, 3300, ... 28 000, 30 000); `speedAt` and
`speedPlace` turn one into the other. The state keeps the speed itself.
`?speed=` up to `SPEED_OLD` = 3000 is read by a range input made like
the old slider (0 to 3000, step 50: the nearest step, ties up, and the
browser's own reading of the number, so `?speed=abc` still gives 1500),
and every address of before flies as it did; a number above is taken as
given, up to 30 000. The readout, the panel's and the HUD's (whose box
holds four digits), is in km/h up to 9999 and in km/s from 10 000 km/h
on (`speedText`: 7.78 km/s at 28 000). Before, the slider ran from
0 to 3000 km/h in steps of 50, and `?speed=` above 3000 flew at 3000.

## The window seat

The rear seat looks 85° from the heading. The seat over the wing
moves the eye 5.35 m forward, 0.36 m lower and 0.12 m inboard.
It looks 77.5° to the side, 7° down, with a 34° vertical field.
The sky, wing, HUD and drag sensitivity use the same choice of lens.
Changing seats keeps the heading and flight controls in place. In metres relative to the eye, the wing runs along
the aircraft's right axis or its negative. Its vertices follow a
cambered section along a swept span. The planform follows the
[767-300 without winglets](https://www.boeing.com/commercial/airports/3-view).
From the window to the tip is about 21.35 m. The quarter chord sweeps
back about 31° on the outer panel. The reference plane rises at 6°
([B767 basic data, appendix B](https://ansv.it/wp-content/uploads/2020/07/EI-CXO-ansv.pdf#page=72)).
The chord, thickness and incidence decrease towards the rounded cap.
The trailing edge changes sweep on both sides of the inner aileron.
The exposed outboard flap tapers from about 0.87 m to 0.39 m along
the direction of flight.
Two tracks sit below the outboard flap and one below the inner panel.
A short tube projects beside the flap and six static wicks extend
from the outer trailing edge.

The moving surfaces follow the description and drawings in
[Rudolph, *High-Lift Systems on Commercial Subsonic Airliners*, §2.1.6](https://ntrs.nasa.gov/api/citations/19960052267/downloads/19960052267.pdf#page=66).
The mesh includes the leading part of the flap under the spoiler.
At takeoff it slides aft through about 85% of this overlap and turns
down 15°. The links carry the rounded nose below the spoiler as
the flap rolls out. Check the curved skin and the small fins against
the underside of the spoiler throughout the stroke. At takeoff the
lip still hides a narrow slot from the seat. Its shadow travels across the curved surface. The
single outer flap runs normal to its leading edge,
about 25° inboard of straight aft. On approach it turns down to
[43° on the 767-300](https://ntrs.nasa.gov/api/citations/19960052267/downloads/19960052267.pdf#page=69).
The inner flap runs straight aft and reaches 36°. Its smaller second
element turns another 24.5° relative to the first. The aileron between
the flaps droops on its own hinge.

Each main flap has one driving arm. Its lower pin carries the flap
while a rod rocks a beam on the rear spar. A short link from the beam
sets the angle of the flap. In a section across the hinge we find
each joint by intersecting two circles, keeping the length of each
link fixed. See Rudolph's
[inboard sketch, figure 1.29](https://ntrs.nasa.gov/api/citations/19960052267/downloads/19960052267.pdf#page=43)
and [outboard sketch, figure 2.12](https://ntrs.nasa.gov/api/citations/19960052267/downloads/19960052267.pdf#page=68).

The fairings have rounded corners, flat sides and a broad underside.
The channels are open above the links and at the facing ends of
adjacent sections. The outer flap runs inboard as it travels back.
Its front pin starts towards the outboard wall of the pocket. Each
link swings in its own plane perpendicular to the pin. The stack of
links at each joint sets the length of the pin.

With the flaps up, a lower panel extends from the spar under the
rounded leading edge of each flap. A narrow seal follows the edge.
Only the drive stations need openings inside the fairings. The
[767 inspection video](https://www.youtube.com/shorts/ikJBw7GeR3c)
shows more of the recess as the flap travels aft. Three ribs appear
near the outer end. The [fixed trailing-edge service bulletin entry,
SB 767-57-0086](https://www.mlit.go.jp/notice/noticedata/pdf/20250929/20250929_koukuu_1.pdf#page=12)
identifies a lower panel support and seal. The overlap and the shape
of the lip are estimates.

The shoulders of each fairing follow the local underside on either
side of the track. Short returns back the seams when stowed.
The channel above the links is open. Aft of the last link the
painted skin wraps over the tail, starting under the flap. The
overlap is an estimate. From the [window in cruise](https://commons.wikimedia.org/wiki/File:767_Wing_%283837849595%29.jpg)
the two exposed tails have continuous upper surfaces.

Each of the two outboard drives has a three-piece fairing. See
[ATA 27-50, outboard flap drive](https://studylib.net/doc/25825954/286742389-b767-ata-27-student-book--1-).
The nose stays on the wing. A rod from the drive arm tips the middle
cover down early, then brings it back towards the nose. The joint
opens wider at the top and narrows again, as seen in the inspection
video. The tail travels with the flap.

Viewed from the fuselage, the next seam slopes aft down the side
wall. It turns at the lower corner and runs forward across the belly
towards the wingtip. Both rims follow this cut, including the return
on the tail. The middle shell spans roughly a quarter to just over
half the length of the stowed fairing, measured along its underside.
The split and the rocker pivot are visual estimates from oblique
views. The flap linkage sets the path of the tail, while the rocker
sets the angle of the middle shell.

The outer drive on the inboard flap also has three covers. A rod
from the main flap sets the angle of the long middle cover. Its
upright rear edge passes below the moving flap. The tail follows
the short aft flap around a low hinge on the main flap. The second
slot opens late. The
[767-3S2F training manual, ATA 27-50, p. 97](https://studylib.net/doc/25825954/286742389-b767-ata-27-student-book--1-)
describes a cam separating the aft flap between lever positions 25
and 30. We approximate its effect over the last 30% of travel from
takeoff to landing. Those lever positions are settings, not angles.

One inner and five outer slats keep their lips against the fixed
leading edge at takeoff. As the slot opens on approach, each lip
descends in proportion to the depth of its recess. A uniform drop
would cut through the thinner nose near the tip.
Two inner and four outer spoilers cover recesses above the flaps.
Only the touchdown setting lifts all six to 60° and unloads
the wing. See the [Boeing figures in NTSB report NYC96IA116, p. 8](https://data.ntsb.gov/carol-repgen/api/Aviation/ReportMain/GenerateNewestReport/39102/pdf#page=8).
The scene models neither a runway nor wheel contact. Pivots, clearances,
fairings and link shapes are visual approximations. Each vertex
names a track and pivot. Each end of a strut can follow its own track.

In automatic mode, two smooth ramps reduce flap extension, one from
1.42 to 1.93 km and one from 570 to 740 km/h. The remaining fractions
multiply. A nose-down attitude of about 2.3°, a speed below 320 km/h
and a height below 530 m give the full landing setting. The extra
stroke eases out by level flight, 425 km/h or 1.12 km.

A new selection in flight starts from the current extension, even
when a previous command is still in progress. The three strokes use
the flight clock. Allow 19 seconds to reach takeoff, ten more for
approach and 1.1 to raise the spoilers. The first two timings
approximate the motion in [this view from below the wing](https://www.youtube.com/shorts/ikJBw7GeR3c).
They describe the animation. Retraction runs in reverse order.
A link or a selection at zero speed sets the position immediately.

After moving the parts, the vertex shader adds one quadratic bend to the
reference shape. In straight flight it lifts the tip by about 1.2 m. This is
a visual estimate from a [767-300 in cruise](https://mattari55.com/jal-b767flight-23years/)
and a [closer view of a 767 wing](https://commons.wikimedia.org/wiki/File:767_Wing_%283837849595%29.jpg).
The model has no fuel distribution or structural analysis. Banking
adds load and the flight clock drives a small vibration. Setting speed
to zero stops this clock and holds the speed used for bend and flap
extension. A still view starts with the wing as at 500 km/h. The
position and normal use the same bend. The projection uses the
aircraft's basis in the camera's axes and the sky's field of view.

The wing and the window never enter the running mean or the light
meter. On a settled view a change of side or glass can reuse the last
sky picture. The renderer only has to present the view again. Entering
or leaving a window seat under a wet deck also changes the meter, so
the renderer includes that choice in the key for a change of light.

In daylight `dayCloud` weighs the wet cover above the seat. It eases
to zero as the aircraft climbs out through the top, including the
middle layer when it covers the low deck. Under a closed ceiling the
camera can adapt to the dimmer light and lift a flat grey view. In the
cloud it limits how much a bright gap near the sun affects exposure.
The balance removes part of a warm cast only where the measured
picture is warmer than the light. Switching off the glass leaves this
exposure in place. Choosing **Off** under **Wing** restores the usual
reading even in wet cloud.

The optional passes run after the mean and meter. The exterior goes to
a texture at canvas size. With a seat selected, `wing` draws a mesh to
a transparent target with its own depth test. At up to 1080p it draws
twice the width and height where the texture limit permits. The sky's
picture, current frame and packed distances are on units 6, 7 and 8.
The centre panels take less light than the pale trailing panels.
Under a low deck or a middle sheet, `wingSky` uses the light from
the white balance calculation and the mean optical depth of each
layer to estimate the daylight on a level white surface. The upper
skin still receives that light when a look down fills the view with
sea. The shader reduces the contribution on tilted surfaces and
where the direct beam gets through. It shades the linkages in the
opening after adding the light from above.
Small changes in surface slope at ribs and hinges move the highlights
as the wing bends. The clear coat reflects a blurred sample of the
visible sky in the mirror direction, falling back to the upper sky
when the ray leaves the view. The shader undoes the tone curve to
add this light, the direct glint and the diffuse light on the paint.
The fuselage can shade the root and the flap shades the track fairing.
The [767 equipment list, pp. 33-11 and 33-13](https://wwwapps2.tc.gc.ca/saf-sec-sur/2/MEL-LEM/tcbbs/mmels/B_767.pdf#page=223)
distinguishes forward and aft position lights from the white strobes.
The shader draws each pair of steady lamps as one small patch of
light. The leading edge hides most of the red or green lens from
this seat. Only a little colour reaches the top of the cap at night.
The white aft light has a small bright core. The strobe uses the
flight clock and starts between flashes. Lens sizes, brightness
and the amount of spill are visual estimates.

The fog between the window and the wing is an estimate. The stored
distances describe scattering along much longer rays. A single short
path along the edge of a cloud can hide the wingtip for one frame.
The shader averages the local extinction over 16 rays. Above a light
haze it also samples 12 rays over a wider angle, including a row at
the height of the point on the wing. Their harmonic mean limits the
local estimate. Adding 0.8 per kilometre to each of these 12 values
keeps a clear ray at finite weight. A thin streak across clear air has
little effect. In uniform fog the local estimate passes unchanged.

The canvas draw `pane` reads the exterior, the frame and the wing on
those units. Linear sampling resolves the premultiplied wing over the
exterior. Dust and reflections follow the intersection of the view ray
with a plane 18 cm from the eye. Under a wet deck, light catches the
drops at different angles as the camera moves. The same cover gives
the paint a wetter sheen. Both `pane` and `dazzle` include
`glsl/window.glsl` to estimate the fraction of the solar disc that the
wing covers. They apply this to the light on the window and to the
glare around the sun. The default view allocates no cabin
targets and links neither program. Switching off releases the extra
textures and framebuffers. No previous sky picture contains the wing.

## Steering

The aircraft is steered (`fly`, in the wiring of the script, once a frame
before the renderer). A simple model, not a simulator:

- **State.** `state.heading` (radians, the `yaw` convention), `state.climb`
  (the angle of the flight path, nose up positive) and `state.bank` (right
  wing down positive). The eye's `state.yaw` and `state.pitch` stay in the
  world as before; when the aircraft turns by d (`turnBy`), the eye turns
  by d too, so one keeps looking out of the same window. The sun, the moon
  and the stars do not move.
- **The camera.** Level (`bank` and `climb` both 0), `cameraOf` is
  `camera(yaw, pitch)`, to the last bit: a view without steering draws as
  before. Otherwise it is the aircraft's frame (`basis(heading, climb)`,
  rolled by the bank about the nose) times the eye's direction within it
  (`basis(yaw - heading, pitch)`). Looking ahead the horizon tilts by the
  bank; out of the side window the bank also raises or lowers the view.
  Every reader of `uCam` (the frame, the light pass, the meter's weights
  near the sun, the lens glare, `whence`) takes any rotation; the glare
  lies along the picture's axes, as in a photograph.
- **The turn.** A coordinated turn: the heading changes at g tan(bank) / v
  (`G`, v the speed in km/s), plus the rudder's `YAW_RATE` (3 degrees a
  second), at most `TURN_MAX` (30 degrees a second). The way of a frame
  follows the heading of its middle (the chord of the arc flown), at
  `v cos(climb)`; the altitude changes at `v sin(climb)`, through
  `climbTo` (the sound) and `setAltitude` (the state, the slider, the field,
  the limits `ALT_MIN` and `ALT_MAX`; the one path of every altitude),
  within 0.3 to 400 km. At the top or the bottom of the range the
  climb eases back to 0 at `PITCH_RATE`.
- **The controls** give rates from -1 to 1: the keys (by `code`, so WASD
  sits in the same place on every layout; not while the focus is in a
  control, and they do not wake the panel) and the stick (its deflection
  to the rim; shown on a touch screen or with `?stick=1`, and where the
  panel would cover it, only while the panel has faded; held, it keeps
  the panel away). Roll at `ROLL_RATE` (30 degrees a second) up to
  `BANK_MAX` (60), pitch at `PITCH_RATE` (5) up to `CLIMB_MAX` (15). Let
  go, the attitude stays. Level (`L`, the panel's button, the stick's)
  moves both back to 0 at those rates. The panel has no slider for the
  attitude: the HUD shows it.
- **Speed 0.** The aircraft stands: bank and climb only tilt the view, the
  rudder turns it on the spot. `fly` returns true
  while a control acts, and `frame` then asks for the next frame even when
  the renderer has settled.
- **What follows the place, not the heading:** the clouds, the sea, the
  cirrus (read at `p.xz + uDrift`), the towers' grids (`state.drift`), the
  clouds' depth maps. The sea's wind is fixed in the world. The sound
  follows the speed and the altitude only.

## ISS Cupola

[ESA's description](https://www.esa.int/ga/articles/about-us/directorates/human-and-robotic-exploration/low-earth-orbit/international-space-station/node-3-cupola/cupola)
gives six trapezoidal windows around a round one 80 cm across. The
[section in the ESA fact sheet](https://wsn.spaceflight.esa.int/docs/Factsheets/4%20Cupola%20HR%20web.pdf#page=3)
shows how the sides slope. The drawing places those panes in the
six sides of a truncated pyramid. The central opening faces Earth.
Allowing for the retaining ring leaves 78 cm clear in the model.
The 76 mm recess, fittings and position of the eye are estimates
from the views inside. All the shutters are open. The rest of the
station and any visiting spacecraft are outside the model.

- The camera still looks into the same scene. Turn its three axes and
  the Sun into station coordinates with `station`. The axes run across
  the track, along it and down. Turning a head changes the camera, leaving
  the windows fixed relative to the direction of travel. The heading and
  speed give a straight path over Sky's weather map. There is no orbit
  calculation or live station position.
- `eye` moves towards the round window as the viewer turns towards a side
  window. At the same time `cupolaFov` narrows the view from 98 degrees
  straight down to 66 degrees looking level on a wide screen. It widens
  on a portrait screen to keep the frame in view. The HUD and drag
  sensitivity follow the lens.
- Trace a ray through the end plate or the closest side. The ray has
  to clear both ends of the recess. The two distances also give the
  visible depth along the inside wall. Its metal picks up a reflection
  of the bright Earth and sunlight through the outer opening.
- `admitted` tests the same two rims along the ray to the Sun before
  `dazzle`. Approximate the nearest edge across the disc by a straight
  line. The fraction of the disc above it fades the glare as the Sun
  slips behind a post. The shader draws the frame last at canvas
  resolution. The motion of the clouds and the exposure calculation
  only see the world outside.

## The HUD

A head-up display over the picture (`drawHud`, `paintHud`, after Steering
in the script), on a 2D canvas of its own (`.hud`) between the picture and
the overlays; it takes no pointer, so a drag on it turns the eye.

- **On and off.** Off at first: the page's aim is a picture like a
  photograph. `?hud=1` / `?hud=0`, else the stored choice (`sky.hud`, as
  `sky.lang`), else off. The panel's switch and `H` (a steering key: the
  same focus rule, it does not wake the panel) turn it over and store the
  choice. Off, the canvas is hidden and never gets a context: no pixels,
  no drawing, and every other picture as before.
- **When it draws.** `frame` calls `drawHud` after the renderer; it draws
  only when its key (the CSS size, the device pixel ratio, `cameraOf(view())`,
  heading, bank, climb, speed, altitude) has changed. At rest nothing is
  drawn; in flight, once a frame (2D lines and text).
- **Two parts, as a helmet's display.** The readouts are fixed to the
  screen (to the eye), so they are always in view; the attitude is drawn
  on a glass fixed to the airframe, so it is seen only where the view
  takes in the direction of flight. Both are laid out in degrees
  (`HUD_DEG`, about 28 degrees across and 25 high): the readouts from the
  middle of the screen, the glass from the nose, at the same size. Looking
  ahead the nose is in the middle of the screen, and the two make one HUD.
- **The helmet's readouts**, upright on the screen (they bank with a view
  from the aircraft, as the head does): the speed (km/h, in km/s from
  10 000 km/h on) in a box on the left; the altitude (`altText`, the panel's unit) in a box on the right,
  with the vertical speed (m/s) under it; the aircraft's heading (compass
  bearing, `bearing`, with `?land=1` at the place under the eye,
  `landBearing`; not the direction of view) in a box at the top. The
  heading is a number, not a tape: a tape fixed to the screen would put
  bearings where the world shows other ones whenever the eye looks aside.
  On a narrow screen (a phone upright) the side boxes come in to stay
  `HUD_SIDE_PX` from the edges.
- **A glass fixed to the airframe.** A plane square to the nose at a
  distance of 1, with the aircraft's right and up as its axes
  (`airframe`, which `cameraOf` uses too); every point of it is projected
  with the picture's own camera (`cameraOf`, the vertical field of view, the
  canvas's CSS size). So it sits round the nose wherever the eye looks:
  ahead it fills the middle of the view, with the eye 20 degrees aside it
  is seen 20 degrees aside (a little askew, as a glass seen at a slant),
  and out of the side window it is out of view. Lines are cut where they
  would pass behind the eye; the canvas's edge and the ladder's area clip
  the rest, so nothing pops in or out. Where the glass passes under a
  readout it is wiped out (`destination-out`), at full in the readout's
  zone and fading over 0.8 of a degree round it, so the readouts stay
  readable and nothing is shown twice.
- **True to the world.** The horizon line and the pitch ladder (every 5
  degrees, solid above, dashed below, numbered, their tips towards the
  horizon) lie on the glass where the world's directions cross it: the
  horizon line is the plane of zero pitch through the eye, the rungs are
  the elevations on the vertical through the nose, each along its circle
  of elevation. They are clipped to the ladder's area of the glass; a
  rung's number is drawn only where it fits in the area whole, never cut.
  The sea's horizon lies below the line by the dip of the altitude (0.56
  degrees at 0.3 km, 3.4 at 11 km): that is right, not an error.
- **Upright on the glass:** the flight path marker at the nose (the model
  has no angle of attack nor sideslip: the aircraft flies where the nose
  points) and the bank scale round it (10, 20, 30, 45, 60 degrees; its
  pointer at minus the bank, square to the horizon). They bank with the
  airframe; the eye, which turns with the aircraft, sees them upright
  when it looks ahead. Text takes the glass's local transform.
- **Look.** Green (`HUD_GREEN`) over a thin dark edge (each layer is
  stroked dark first, then green), so it reads on a bright cloud deck,
  the blue sky, at dusk and at night. Numbers 1 degree high (12 CSS px on
  a phone upright, 16 at 1080 lines, 21 at 1440), but never smaller than
  `HUD_MIN_PX` (10 CSS px): on a short screen (a phone on its side) the
  whole layout, the glass's too, grows to that, while the ladder's rungs
  stay at their true elevations. Lines of whole device pixels; the canvas
  holds the screen's pixels (`devicePixelRatio`). System fonts only,
  numbers and units only: no language.
- **The panel**, while it is shown, lies over the middle of the screen on
  most screens (on a phone, over nearly all of it), and so over the HUD;
  it fades a few seconds after the last touch, and the HUD is clear. The
  HUD does not move out of its way: no place would be clear of it on a
  phone, and readouts that jump as the panel comes and goes read worse.
- **The default view** looks 60 degrees right of the nose: the glass is
  then out of view (its right edge may touch the left of a wide screen),
  and only the readouts show. A drag to the right (the view turns left),
  or `?yaw=` equal to `?heading=`, looks ahead; the page has no control of
  its own for that.
- `window.__hud()` gives the glass's anchor (the nose on the screen), its
  horizon line as drawn, whether any of it is on the screen (`airframe`),
  the scale of the glass and of a degree of the layout, and the zones of
  the readouts (`helmet`), for the tools (`check steer`).

## Sun, moon and sky in the JS

`celestial()` places the sun, the moon and the stars for `state.day` and
`state.time`:

- The observer is at `state.lat` (35 degrees north at first, `?lat=`), at
  any latitude from pole to pole: `onSky` turns a declination and an hour
  angle into the local sky there, and the star map, the Milky Way and the
  zodiacal light follow through `uSky`. Nothing else depends on the
  latitude: the air's tables take only the sun's elevation, so a new
  latitude costs what a new time does.
- `state.clock` says what the date and the time are. On the solar clock (at
  first) the time is local solar time: the sun is highest at 12:00 (due
  south north of the tropics), and the sun moves evenly along the ecliptic
  (`OBLIQUITY` = 23.44 degrees), at longitude 0 on day 80 (up to 1.5
  degrees from the real sun). At a fixed latitude, date and solar time,
  changing the longitude moves the magnetic poles but leaves the sun,
  moon and stars in place.
- On the UTC clock (`?clock=utc`) the date and the time are a moment in
  UTC, and the observer stands at `state.lon` (135 degrees east at first).
  `sunAndSidereal` gives the sun's longitude and the local sidereal time
  from the Astronomical Almanac's low-precision formulas (the sun within
  0.01 degree of NOAA's solar calculator). The stars keep their J2000
  places (precession is left out: up to 0.3 degree in 2026, and about 1.4
  degrees at the year's range's ends, 1900 and 2100). The panel's
  clock keeps the moment when it changes (`setClock`); the sun then moves by
  the solar clock's error, at most 1.5 degrees.
- The place button asks the browser for the place (only when it is
  pressed; the browser asks the reader first), rounds it to 0.1 degree, and
  sets the UTC clock and now. The place stays in the page.
- On the solar clock the moon runs ahead of the sun along the ecliptic by
  its age (`state.moonAge / 29.53` of a turn, the moon slider's). Its
  orbit's tilt (5.1 degrees) is left out there: the moon is up to 5 degrees
  from the real one of its age, as before, and every address of the solar
  clock draws as it did.
- On the UTC clock the moon is the real moon of the moment (`moonOnSky`).
  `moonPlace` gives its geocentric ecliptic longitude, latitude and
  distance from the largest terms of the series in Meeus, "Astronomical
  Algorithms" (2nd ed.), chapter 47 (32 terms of longitude and distance,
  29 of latitude), with TT taken as UTC plus 69 s (`DELTA_T`). Against JPL
  Horizons (DE441) at 14 moments from 2000 to 2040 it is within 0.01 degree
  and 50 km (`tools/test/moon.test.mjs`, with the eclipses and the
  standstills). The direction from the eye then takes the parallax, on a
  round earth (`EARTH_KM`): the moon is up to a degree lower near the
  horizon than from the earth's centre. The eye's height (0.002 degree at
  13 km), nutation (0.005) and the stars' precession are left out. The
  phase and the tilt of the crescent come from the directions of the sun
  and the moon as before (the disc is a sphere lit by `uSun`); the
  moonlight takes the phase angle from the real elongation. The moon's
  size and its light do not change with its distance (14 % larger at
  perigee than at apogee), and the earth's shadow at a lunar eclipse and
  the moon before the sun's light at a solar one are not drawn.
- The moon slider is greyed out on the UTC clock and shows the age of the
  real moon (`state.moonAge`, set by `celestial`): the days its longitude
  has run ahead of the sun's, at the mean month's 29.53 days. A new clock
  keeps the age: to the UTC clock, the moon goes to the real moon and the
  slider shows its age; back to the solar clock, the moon keeps that age
  and goes back onto the ecliptic (at most 5.3 degrees away, its latitude).
- Moonlight is 2.5e-6 of sunlight at full moon, falling with the phase
  angle (`state.moonI`). It is there at every hour, by day too. Only its
  light in the air (`uMoonI`, `moonAirFor`) is left out where it cannot
  show: it fades out as the moonlit air (the air's mean light, `airLevel`,
  for each light) goes from 11 to 14 stops below the sunlit air
  (`MOON_AIR`), a twentieth of a step of the screen or less. By day that
  saves a second light in every march (4.8 ms of 22 at 2560 x 1440); with
  a full moon it comes in fully with the sun 5 degrees down.
- A light below the horizon still lights the air in view until it is some
  18 degrees under the eye's horizon. `state.sunOn` (`uSunI`) fades from 1
  to 0 as the sun goes from 18 to 21 degrees under that horizon (a
  smoothstep, `lit`, of the sun's height plus the dip of the horizon,
  `horizonDip(alt)`), so that no step shows when it stops mattering; the
  moon's light fades the same way. On the ground the dip is 0 (the rule
  is the sun's height alone); it is 3.4 degrees at 11 km and 19.8 at
  400 km. Everything in view, the ground and the air up to its top beyond
  the limb, lies up to that dip further round the planet towards the
  light, where the light stands as much higher: the ground's rule holds
  for the farthest air in view from every height. From 400 km with the
  sun 21 degrees down at the eye, the limb towards it is in daylight. The
  fade only saves work (the shader skips a light whose `uSunI` is 0).
- One light for the clouds and the sea (`uLight`, `uLightI`): the sun,
  then the moon. It never steps: the sun's share (`state.lightShare`,
  `uLightShare`) fades from 1 to 0 as the sun goes from 3 to 4.5 degrees
  down, the light turns to the moon there, and the moon's share comes in
  by 6 degrees down (`LIGHT_SWAP`). The clouds' shadows (on the sea, in
  the air, and the light of the lit clouds around a shaded side) come and
  go with the share. In between, both lights are faint beside the light of
  the twilight's sky. Before, the light turned from the sun to the moon at
  once at -3 degrees, and with it the shadows on the sea.
- The sun's height that this hand-over follows is `farElev(e, alt)`:
  up to 40 km the height at the eye, as tuned; from 100 km on its height
  over the eye's own horizon, `e + horizonDip(alt)` (in between by
  `orbitShare`, see [Conventions](#conventions)). From orbit the Earth in
  view goes through its dusk across the view, from under the eye at the
  eye's height of the sun to the limb towards it at that one, and the limb
  is what the sun lights last: from 400 km the clouds there are in
  daylight with the sun 20 degrees down at the eye. Before, the light
  turned to the moon with the sun 4.5 degrees down at the eye. The
  exposure's twilight (`DUSK`) still counts the sun's height at the eye:
  counted from the eye's horizon, it darkened a view straight down at
  sunset from 400 km by a stop, and opened a view of the limb towards the
  set sun (12 degrees down at the eye) by 2.7 stops, its band burnt white,
  both further from photographs from the station.
- The cirrus has two lights of its own, with no hand-over (`ciLightsFor`,
  `uCiLights`; see [Cirrus](#cirrus)): the sun, while its rays can reach any
  cirrus in view past the planet (the sun higher than `2 CI_DIP` plus the
  dip of the eye's horizon plus `CI_REFR` under it: some 9 degrees from
  0.3 km, 12 from 13 km), and the moon, faded in as the sun goes from 0 to 2 degrees down
  (while the sun is up the moon's light on the cirrus is under a thousandth
  of the sky's).
- The eye's night vision (`nightEyeFor`, `uNightEye`) follows the eye's
  adaptation, not the hour: it comes in from 0 to 1 as the exposure (log2)
  goes from 5.5 to 9 (`NIGHT_EYE`, a smoothstep). In a view away from the
  sun that is with the sun from about 3 to 6 degrees down; towards the
  glow of the sunset, which holds the exposure down, a degree or two later.
  It sets the rods' grey and the night's tone curve ([Exposure and the
  tone curve](#exposure-and-the-tone-curve)) and the moon's glitter as
  sparkles ([The sea](#the-sea)). At the start the sky is still some 30
  cd/m2, far too bright for the rods to matter. Before, it came in with the
  sun from -3 to -6 degrees, and also raised the Milky Way and set which
  stars were drawn.
- `state.sky` (`uSky`) turns J2000 equatorial directions into local axes.

The date slider covers a year: `?year=` (a whole number from `YEAR_MIN` =
1900 to `YEAR_MAX` = 2100), else the current one; the year stays in that
range. On the UTC clock the year is that of the moment: playing past the
last day goes on into the next year, and stops at the end of 2100 (23:59
on 31 December); the now button sets the present year. A new clock moves
the year too when the moment crosses New Year (`onClock`: 03:00 solar
time on 1 January at 135 degrees east is 18:03 UTC on 31 December of the
year before). The debug overlay's address gives the year on the UTC clock,
and on either clock when the address gave one.
The moon's age starts from the date (`moonAgeOn(year, day)` in `astronomy.js`:
the mean lunation from the new moon of 6 January 2000, evaluated at 03:00 UTC)
and is set again whenever the date slider moves; the moon slider then
changes it alone. With `date` and no `moon` in the address, it follows the
given date.

The sun's place on the ecliptic comes from the day number, one step a day.
While the time plays past midnight, `state.dayShift` (in days) holds the
sun where the time has carried it: it grows with the time and loses a day
when the date moves on, so the sun and the stars turn on smoothly. Setting
the date or the time sets it back to 0.

## The air

`main` in `fs` marches along the view ray from the eye to the top of the
air, or to the sea. The air is three species, with densities from
`density(h)`:

- Rayleigh: `exp(-h / HR)`, `HR` = 8 km; scattering `uBR` = 13.558e-3 per km
  at 550 nm, falling with the fourth power of the wavelength (`BR`).
- Mie (aerosol), after published profiles of the background aerosol
  (OPAC, Hess et al. 1998; Shettle and Fenn 1979; SAGE II for the
  stratosphere). The haze of the lowest kilometres, the boundary layer,
  is well mixed up to `BL` = 1.5 km and falls off over about 0.3 km above
  it (`boundaryLayer`: a logistic step, 1 at sea level); above it two thin
  layers (`AERO_FREE`, `AERO_STRAT` in `fs`, `AERO_UP` and `mieUp` in
  the JS): 0.048 of the sea level's density at 6 km (half-width 5 km, the
  free troposphere) and 0.004 at 20 km (half-width 8 km, the
  stratosphere). Scattering `BETA_M` = 0.044 per km at sea level times
  `uHaze` (the haze slider, 1 by default), extinction `MIE_EXT` = 1.05
  times that (a single-scattering albedo of 0.95: between maritime air,
  0.99, and continental, 0.92). By wavelength, times
  `(550 nm / wavelength)^ANGSTROM`, `ANGSTROM` = 1.3 (`MA` in the JS,
  `uMA` in `fs`): a little bluer. At the default haze the optical depth
  at 550 nm is 0.070 in the boundary layer, 0.019 in the free troposphere
  and 0.0026 in the stratosphere, 0.091 in all: a clear day of fair
  weather (0.05 to 0.15 over the sea and the coast; a visibility of about
  65 km at sea level). The slider scales all three: 0.3 is very clean air
  (0.03), 3 to 6 hazy (0.3 to 0.55).
  The default was chosen from a series of haze values beside photographs
  of clear days, from the sea and from the air, by day and at dusk
  (round 10). Round 9 had 0.14 in all, and with the phase function
  of the time the sky near a sun at 30 degrees, seen from near the sea,
  was a milky beige column from the top of the picture down to the
  horizon, and a sun 2 degrees up dimmed so much that its glitter was
  nearly gone.
  Before (round 8), the boundary layer was `exp(-h / 1.2)` with 0.0014 per
  km: an optical depth of 0.002, some 50 times less than real air; the
  horizon was crisp, distant clouds and sea did not fade, and at dusk the
  ground below the band of glow was dark blue where photographs show a
  brown-orange haze.
- Ozone: a triangle from 10 to 40 km, peaking at 25 km; absorption `uBO`
  from the Chappuis cross-sections (`OZONE`) for 300 Dobson units.

Phase functions (`phases`): Rayleigh, and for the aerosol the
Cornette-Shanks form (`cornetteShanks`), by height:

- In the boundary layer, two lobes: a sharp one, `MIE_PHASE` = (0.149,
  0.932, 0.609) — 0.149 of the light with parameter 0.932, from the
  larger particles (sea salt, dust) — and a broad one with 0.609. Fitted
  to Mie theory (computed for this, from Bohren and Huffman's
  recurrences) for humid maritime and continental aerosol after OPAC: the
  mean of the two is matched within 8 % from 2.5 to 90 degrees off the
  light. The asymmetry is 0.715. The sun's aureole is round and bright
  within a few degrees and falls off fast: 2 to 4 times the single
  lobe's (`g` = 0.7) within 2.5 degrees of the sun, 0.8 of it from 10
  to 20 degrees. The
  single lobe of round 9 made the sky from 10 to 30 degrees off the sun
  too bright, and as bright near the horizon as up by the sun: from near
  the sea it drew a pale column under a high sun, with a nearly vertical
  edge.
- Above it (`MIE_G_UP` = 0.6, an asymmetry of 0.66), one broad lobe: the
  free troposphere and the stratosphere hold small sulphate particles,
  whose Mie phase function has no sharp peak (fitted the same way). With
  the boundary layer's lobes there, the stratospheric layer drew a small
  white core over the set sun from cruise.
- `densities(h)` gives the boundary layer's share of the aerosol at `h`
  (its `w`), and `addLight` mixes the two by it. `buildMultiScatter`
  does the same (`phaseM`, `phaseUp`).

**The march.** `NV` = 20 samples at
`t = tmax * f * f`: denser near the eye. In twilight the view ray may pass
through the planet's shadow: in parallel light, a cylinder of radius `RG`
behind the planet (`shadowSpan`: the part of the ray inside the cylinder
and behind the plane through the planet's centre facing the light). By
day the eye is inside the cylinder on the light's side; until issue #54
the span was cut by the chord's middle alone, so that every ray above a
curve through the sun was marched as if it crossed the shadow, with 8
samples instead of 20: a step of about 1 % across the sky. Then the
march has three runs, each
denser at its start (from 40 km up see below): `NV` samples from the eye to the shadow, `NSHADE` = 8
in it, and `NFAR` = 16 in the lit air beyond (a run of no length is
skipped). The light scattered once rises steeply from the shadow's edge;
20 samples over the whole ray left layers of colour above the band of
glow that came and went with the angle (a purple one at 7 degrees with the
sun 14 degrees down). A ray that misses the shadow is marched as before,
so the day's picture is unchanged. From orbit each run (before, in and
beyond the shadow) is denser where its air is densest, where it comes
nearest the ground: at its end on a ray to the sea, about its lowest point
along the limb, a share of its samples on each side as long as it is
(`airRun`, going over from 40 to 100 km; the air's table marches its runs
alike, and already from 12 km up, where its slices count the heights: see
the air's table below). With the first run alone, a ray that crossed the shadow and
reached the sunlit sea read the aerosol as before, and the veil had a step
where the shadow's span began. Denser at its start from
the top of the air, the last of 20 steps of a ray straight down was 10 km
long and read the air 5 km up: the aerosol, within 2 km of the sea, gave
less than half its light (0.016 of green straight down from 100 or 400 km
alike, the eye above the air; 0.038 from 11 km; the reference's 0.034), and the Earth by day was too blue
under too thin a veil. Each sample adds, for the sun and for
the moon, `addLight`:

- light scattered once, if the planet does not hide the source: the
  transmittance from the eye to the sample and from the sample to the top
  (`depthToTop`) times the phase functions, times `direct`: the share of
  the light that the clouds let through there (below);
- light scattered many times: the multiple-scattering table times the
  local scattering coefficient, times the transmittance to the eye; each
  species scatters it by its own phase function: the air by the light's
  shape, the aerosol by its table of views (both below).

**From above the air.** Above 100 km the eye is outside the air. Each
view ray enters it at `tAir` (`airIn`: the near crossing of the top's
sphere, from the heights, as `eyeSphere` finds it without rounding), and
the march runs from there to its end: `NV` samples from `tAir`, not from
the eye. From an eye inside the air `tAir` is 0, so the same formula holds
below and above the top, with no switch on the height: as the eye comes
down to 100 km the entry comes to the eye, and below it every number is
the one it was before. A ray that misses the air (from above, the sky over
the limb) has none to march, and space is black behind it. The same holds
for the depths: the sun's light at the eye (its disc and glare) is dimmed
by the depth from where its ray enters the air (`depthToTop` from there),
none for a ray that misses it, and so are `sunDepth` and `litBy` in the
JS. (`depthToTop` itself is read only inside the air: the samples of the
march and the clouds.) The
air's table counts its slices from `tAir` too (see below). Before, the
range ended at 40 km and a ray always started inside the air; above 100
km, marched from the eye, the samples spent between the eye and the air
were lost (from 400 km 300 to 1160 km of empty space), and the table's
slices, counted from the eye, mostly fell there, and ended before the
ground at the horizon (2290 km away from 400 km).

The clouds and the cirrus enter the march as two layers (see
[Low clouds](#low-clouds) and [Cirrus](#cirrus)). At each layer the march
ends a sample exactly there (`tLayer`), adds the layer's light (`C` or
`H`) dimmed by the air before it, and multiplies what lies beyond by the
layer's transmittance (`vis *= Tc` or `Th`). Behind a thick cloud
(`vis` = 0) the march stops.

Light from below the local horizon grazes the planet on its way, through
hundreds of kilometres of the boundary layer, which takes it out. Until
round 8 the air was so clean that this light came through deep red, and
a cut (`grazeCut`) removed light that passed lower than 1 km; with the
real boundary layer the reference and the page agree without it (to 2 %
in the planet's shadow), so it is gone.

**Shafts.** Below the tops of the clouds, `direct` comes from the clouds'
shadow map (`cloudShadow`), sampled more finely than the march: `SHAFTS`
= 16 samples over the part of the ray below `CT` (`ca` to `cb`), denser
near the eye (`f * f`), at new places each frame (`ign`). Each step of the
march takes the mean of `exp(-tau)` over the samples that fall in it,
weighed by the air's scattering there (Rayleigh at 550 nm and Mie), or
reads the map once at its middle if none does. Lit and shaded air
alternate along the ray: shafts of light between the clouds, and the
clouds' shadows in the haze. Above the tops `direct` is 1. Without low
clouds, or without a light, nothing is sampled.

**`depthToTop(p, d)`**, the optical depth from `p` to the top of the air:

- One filtered read of the depth table (512 by 128, `DEPTH_MU` by
  `DEPTH_R`; in `uMS`, after the multiple scattering: one texture less for
  Direct3D 11's 16), made at start by `buildDepths`. Its axes follow
  Bruneton (2017): the distance to the top, between its least and its most
  at that height, and the distance to the horizon (`rho / H_TOP`). The
  table is RGBA32F where the GPU can filter full floats
  (`OES_texture_float_linear`), else RGBA16F.
- The JS reads the same table, the same way (`sunDepth`: the sun's light
  in the table of multiple scattering and in the exposure). Until issue
  #176 it had a table of its own (48 heights, 96 cosines from -0.2, even in
  the cosine): near the horizon one column was 0.7 degrees, and what the
  sun's beam keeps came out 0.78 to 0.96 of the true share with the sun 0
  to 2 degrees up from the ground, and far less from high up, where a
  column moved the ray's lowest point by 14 km.
- The sum (`depthsToTop`) is split where the ray crosses fixed heights
  (`SHELLS`: 19 shells, 0.3 km apart where the haze of the lowest
  kilometres ends, and with the corners of the ozone's layer among them),
  and each piece, between two crossings, is summed with three
  Gauss-Legendre points along the ray. A ray that looks down passes its
  lowest point first: twice the pieces from there to its own height, then
  those above. Within a shell the densities are smooth, and the sum is
  within 0.1 % of a sum of 40 000 steps.
  - Until issue #176 it was 16 even steps from the point to the top. From
    the ground towards a sun 5 degrees up a step is 44 km long, and the
    first one's middle lies 2 km up, above the haze: the aerosol's depth
    came out 0.25 of the true one straight up and 0.58 at 5 degrees, and
    the sun's beam 1.1 to 1.8 times too bright (blue) from the ground with
    the sun 5 to 90 degrees up, 0.65 to 0.75 at 2 degrees, where a step's
    middle happened to fall into the haze. At haze 4: 9 times at 5 degrees.
    From 3 km up it was right within 2 %.
  - The densities are read from a list by height (`densityRows`, 64 to a
    km, straight between) instead of an exp for each layer at each point:
    the table takes 60 ms (node), where the 16 steps took 120 ms.
  - Read between its nodes, the table gives what the beam keeps within
    1.1 % (2.4 % at haze 4) wherever a hundredth of the beam is left
    (`tools/test/air.test.mjs`). The rest is at the top of the haze near
    the horizon, where a row is 0.2 km.
- The table repeats the density profile. The profile is written out twice:
  `densities()` in `fs`, and in the JS (`boundaryLayer`, `mieUp` and
  `mieDensity` for the aerosol, used by `densityRows` and
  `buildMultiScatter`).
  Change both.

**Multiple scattering** (`buildMultiScatter`): for each altitude (`NH` =
16 rows, squared spacing) and cosine of the sun's zenith angle (`NMU` = 40
columns from `MS_MU_MIN` = -0.35), the mean light that reaches a point, to
be times the scattering coefficient there. It is made order by order:

- The light scattered once is gathered over the sphere, with the phase
  functions of the air and the aerosol (each layer's) for the sun's light
  scattered towards the point, and with sunlight bounced off the ground
  (`ALBEDO` = 0.07). 16 bands of height, narrower near the horizon (edges
  at `x |x|` for even `x`), each counted by its share of the sphere, times
  8 directions over half the sphere, mirrored, with 14 steps each.
  The mean light and the light from above accumulate sample by sample.
  All 14 samples and any light from the ground have the same direction,
  so their sum enters the first and second angular moments once per ray.
  The aerosol uses that sum divided by the ray's weight.
  In twilight that light comes from the lit air low on the horizon: 8 even bands, the
  nearest 3.6 degrees off it, missed most of it, and the sky of nautical
  twilight came out 3 to 5 times too dark. The phase functions are the
  means over each direction's cell (`cellPhases`: 48 x 48 points where
  the cell's middle is within 59 degrees of the sun, 4 x 4 elsewhere), not their values at its
  middle: the aerosol's sharp lobe, a few degrees wide, fell between the
  directions or on one, and the light scattered once near the sea came out
  0.93 to 0.96 of the reference's by day.
- That light is gathered again, the second order, and that again, the
  third. Each order is scattered on towards the point by each species'
  phase function, from its own spread: the aerosol's share from the
  order's own table of views and the air's from its shape (both below);
  and the ground gives back each order's light from above (the light from
  above there, `ALBEDO` of it). These two gatherings take every other
  azimuth (their light is spread wider).
- The orders after the third follow as a geometric series. Its ratio is,
  at each height and wavelength, the third order's over the second's under
  a high sun (the sun's cosine 0.5 to 1, `ratio`). Far along the orders the
  ratio depends less on the source: in the reference the fourth order
  over the third near the sea is 0.41 to 0.43 in the blue with the sun
  from 30 degrees up to the horizon and 0.42 to 0.44 at 2 down, as the
  third over the second is under a high sun, while the third over the
  second near the sea with the sun on the horizon is 0.46 to 0.48. (At 4
  and 6 down the reference gives 0.38 to 0.58, with more noise; the
  table's mean light there is 0.99 to 1.07 of the reference's.) With the
  ratio of the point itself, the
  tail came out 1.2 to 1.6 times too bright there; it is capped at
  `MS_RATIO_MAX` = 0.9.
- Deeper in twilight the later orders grow relative to the earlier ones:
  in the page's own gathering, run on to a fifth order, the fourth over
  the third near the sea rises in the blue from 0.39 by day to 0.43, 0.45,
  0.46 and 0.47 with the sun 6, 8, 10 and 12 degrees down (0.32 to 0.35 in
  the green), against the series' 0.38 (0.27). The table's mean light
  there is then 0.98, 0.97, 0.95 and 0.94 of five gathered orders in the
  blue (0.99 to 0.97 in the green; at 11 km 0.997 or more). The views do
  not show it: against the reference along away, side and up rays from
  0.3 and 11 km, the page's air is 0.92 to 1.16 of it in the blue at 8
  down (the reference's noise 0.03 to 0.08) and 0.85 to 1.28 at 10 down
  (0.07 to 0.17), and five gathered orders would raise it by up to 8 %
  more. At 12 down the reference's noise (0.12 to 0.4 in the blue) is too
  large to tell.

Until issue #40 (November 2026) the table followed Hillaire (2020): the
light scattered twice was gathered as if the light around each point were
even, and the higher orders followed as a series of the light that the
air would scatter back of an even light at that point. Near the ground
that light is far from even: half of it, from below, is dark, while the
orders above it are fed by air lit from all sides. The reference's third
order is 0.4 to 0.55 of its second in the blue at sea level, the series'
0.28. The table's mean light near the sea came out 0.85 to 0.92 of the
reference's by day and 0.74 to 0.83 at haze 4 (one more gathering, made
while the sun stood lower than 17 degrees, brought twilight to 0.94 to
1.0). With 12 rows the table had one row in the haze of the lowest
kilometres (0.83 km) and its light, read between the ground's row and
that one, came out 1.04 to 1.09 times the reference's at 0.05 to 0.3 km
with the sun near the horizon (1.06 to 1.13 at haze 4); with 16 rows the
first is at 0.44 km.

Now the table's mean light is within 0.97 to 1.05 of the reference's
from 0.05 to 11 km with the sun from 30 degrees up to 6 down (the
reference's noise 0.01 to 0.05), and 0.95 to 1.07 at haze 4 (from
`tools/ref/table.mjs`).

The paths from a height (their points, densities and depths, and for
the later orders the light's loss along them) do not depend on the sun:
they are made once a height for the 40 columns. The cell means of the
phase functions read the aerosol's two between 16 384 steps of the
angle. In node on a loaded machine the first table takes 1.35 to 1.5 s
(1.05 to 1.25 s before the orders; 2.5 to 2.7 s with the paths made
again for each column), a later one, when the haze changes, 1.05 to
1.25 s (0.8 to 0.95 s). At start it is built while the programs
compile: the first picture comes no later (`perf`, three runs in turns
with main: 7.43 to 7.63 s against 7.46 to 9.39 s; it is ready at
4.6 s, against 4.0 s). On a CPU four times slower (`perf --cpu 4`) the
table holds the first picture back on main too, and the orders add
2.3 s (12.65 s against 10.3 s; 6.2 s with the paths made for each
column). Taking every other band in the later gatherings would save
some 0.2 s more a table, and change it by up to 3 % in twilight from 3
and 11 km (within the reference's noise there); it is not done.

A second table holds the sky's light on the low clouds (`cloudSky`): as
bright as the mean light, but in the colour of the light from above on a
level surface (gathered over the upper half of the sphere times the
cosine, all orders). It is the mean light itself while the sun stands
higher than 6 degrees, and fully the light from above from -3 degrees
down. By day the mean light stands for all that lights a cloud besides
the sun, the sunlit cloud and sea around it among them; once the sun is
down only the sky is left. The colour was taken relative to that of the
mean light with the sun at 30 degrees: it kept the day's warm share into
the twilight, and a deck after sunset came out grey-brown where
photographs show it blue-grey. With the mean light alone, the clouds
were mauve and brown under a blue sky.

A third and fourth hold the mean light's lean (`msLean`): the light
gathered times the direction it comes from (pass 0 and the computed
order), towards the sun's side and up. The clouds' faces and the cirrus
take it (see [Low clouds](#low-clouds) and `ciSky` below). Until issue
#40 the aerosol took it too: the mean light plus `MIE_LEAN` = 6 times
the lean along the view, where that was positive (the first moment would
give 3 times the asymmetry, 2.1; 6 fitted the reference under the glow
seen from cruise). Away from the glow that left the aerosol with the
mean light, as if it scattered evenly: see the aerosol's table below.

**What the aerosol scatters of that light, by the view** (`msHaze`,
`hazeData`). The aerosol scatters forwards, and in twilight the light
that reaches a point is far from even: most of it comes level, from the
glow. At a point 50 m over the sea with the sun 4 degrees down, the
reference's aerosol sends towards a view that looks at the glow 4.1
times (red) to 2.1 times (blue) what it would send of an even light, to
the side 0.9 to 1, and away from the glow 0.50 (red) to 0.73 (blue);
with the sun 2 degrees down 0.77 to 0.91 away, at 6 down 0.4 to 0.7.
With 1 away from the glow, and a table whose mean was low, the air in the
Earth's shadow away from the sun came out too red: seen from 0.3 km under
5 degrees up, 1.08 to 1.22 times the reference's red with the sun 3
degrees down, 1.18 to 1.41 at 4 and 1.17 to 1.63 at 6; seen from 11 km, 6
to 10 degrees under the eye's level, 1.15 to 1.25 (there more than half
of the red is light scattered many times that the aerosol sends to the
eye). No moment of the light gives this: the first two (the lean and the
shape) put the view away from the glow at 0.86 where the reference has
0.50, and a lobe of light about the lean misses the side (0.65 for 0.9).

So the gathering does the sum itself. It has the light along each of its
128 directions (16 bands by 8 azimuths); for `HZ_NA` x `HZ_NE` = 6 x 9
views it sums that light times the aerosol's own phase function about the
view (the boundary layer's two lobes and the higher aerosol's lobe, mixed
by their shares at the table's height), over the mean light: 1 for an
even light. The weights are made once (`hazeWeights`: each band and
azimuth cut into 4 x 4 parts, 16 x 16 within some 40 degrees of the view
where the phase function peaks, the light of a part read between the
gathering's directions). The views are the azimuth from the sun's side,
even in the sine of its half (0, 23, 47, 74, 106 and 180 degrees: closer
towards the glow), and the height, even in the signed root of the cosine
from the vertical (0, 3.6, 14.5 and 34 degrees either side of level, and
straight up and down). One texel a view, the shape's four wavelengths;
`addLight` reads the four views about its own (`msHaze`) and takes the
mean light times that share for the aerosol in the open. For the
part of the light that arrives through a low deck it takes the mean
alone (see `airSky` below).
Each order of the table has its own table of views (the gatherings
above), and the sum of the orders' views, the series' among them, is
the table's. (Until issue #40 only the light scattered once and, under
a sun lower than 17 degrees, the second gathering kept their own spread,
and the series' part was taken as even.) Over all views the
share comes to 1 (0.95 to 1.04): the aerosol adds no light.
Against the reference (`tools/ref/haze.mjs`), the table's share is
within 0.9 to 1.1 of it from 0.05 to 11 km with the sun from 30 degrees
up to 4 down, towards the sun's side, across and away (0.65 to 0.85
towards a sun 0 to 5 degrees up from under 1 km: the sun's own aureole,
finer than the gathering's 22 degrees of azimuth).

A sixth holds the mean light's shape (`msShape`): its second moments
(the light gathered times the direction twice: along the sun's side, up,
and the two together), less those of an even light (a third of the light
along each axis), over the mean light. The air scatters by its own phase
function, 3 / 4 (1 + the cosine squared): as much again along the line
the light comes along as across it. So it takes the mean light plus 3 / 4
of the shape along the view (`addLight`): exact for the air, with no
factor to fit. In twilight most of the light comes level, from the glow:
the air then sends more of it on towards the glow and back from it (the
sky opposite the sun) and less across and down. With the table's light
taken as even, the sky opposite a sun 4 to 5 degrees down, seen from
cruise, was 0.73 to 0.88 of the reference's once the table itself was
right, and the air seen from above too red. The shape changes little from
one wavelength to the next, so the table keeps it at four of the twelve
(405, 505, 580 and 680 nm, one texel for each of its three parts) and the
shader reads between them. Against the reference's own second moments
(`tools/ref/shape.mjs`) it is within 0.04 of them from 0.05 to 11 km, the
sun from 30 degrees up to 6 down (they run from -0.3 to 0.44).

**Between the table's columns** (`msFall`). In twilight the mean light
falls e-fold with each degree of the sun's (57 per unit of its cosine),
and the columns stand 2 degrees apart. Read straight between two of them,
it came out 1.1 to 1.4 times too bright with the sun 1 to 5 degrees down
and up to 1.8 times further down, most half way between columns (against
a table eight times as fine); the later gatherings, which read the
earlier the same way, carried that into the columns themselves. So the light of
the air in twilight rose and fell against the light scattered once with
every 2 degrees of the sun's: this was the "1.6 to 1.8 times the
reference" of side views in deep twilight. Now the table holds its light
over `msFall`, a fixed curve that falls as twilight does (57 per unit of
the cosine well under the horizon, level well above it, going over within
0.04 on either side), and every reader takes what it reads between two
columns times the curve at the sun's own height: the shader (`msTable`),
the later gatherings (`readPrev`) and the exposure's `airLevel`. Read so,
the table is within 5 % of the fine one from 12 degrees up to 10 down
(13 % at most to 12 down; a unit test holds it: `tools/test/air.test.mjs`),
and by day it is as it was (the curve is level there). The light from
above for the white balance (`upData`, `lightOn`) is still read straight.

A fifth holds the sky's light on the cirrus (`ciSky`): the mean light
while the sun is over the sheet's horizon; as it goes from 1.5 to 4.5
degrees under it (`CI_SKY`, at the cirrus's own place), the light that
enters the sheet through its two faces, `4 up - 2 lean up` (the light
from above and from below on a level surface over 2 pi: the mean light
where the sky is even). In twilight most of the mean light at 12 km
comes from the glow on the sheet's own horizon, which reaches the sheet
edgewise, through tens of km of its ice, and is mostly spent on the way:
the cirrus takes of it only what finds its way between the strands
(`ciGlow`, see [Cirrus](#cirrus)). Lit by the mean light, cirrus in the
Earth's shadow stood paler than the glow behind it and lavender overhead
(the glow's red with the sky's blue), where photographs show it darker
than the glow. At 12.5 km with the sun 9 degrees down, the mean light is
4.2e-6, the light from above 7.8e-7 and from below 6.2e-7 (the table's
units): five times as much comes level as from either face.

One value per wavelength. The texture is `NMU` by `MS_GROUPS * NH` (18
groups of `NH` rows): the three
groups of four wavelengths of the air stacked in y, then those of the
clouds, then the lean towards the sun's side and up, then the cirrus's,
then the shape's three parts. Beside them, from x = `NMU`, the aerosol's
table (`hazeData`): `HZ_NA` blocks of `NMU` across by `HZ_NE` blocks of
`NH` down, one a view. It depends on the haze, so `frame` rebuilds it when the haze
changes, and the renderer uploads it again. `fs` reads it through the
GPU's filter (`textureLod`; RGBA16F when full floats cannot be filtered).

**Against measurements** (a float64 copy of the model of round 8, with
its thin aerosol and `grazeCut`; not measured again since). Integrated
over the sky at sea level (haze 0.35 of that aerosol, 128 klx of sunlight outside the air), the model gives, against the
horizontal illuminance table in Schlyter, "Radiometry and photometry in
astronomy": sun at 0 degrees, 937 lx (measured 759); -6, 6.3 lx (3.4);
-12, 0.016 lx (0.008). The zenith, against a fit to sky quality meter
readings (hnsky.org, "SQM twilight"): 0 degrees, 148 cd/m2 (216); -6, 0.89
(0.63); -10, 0.014 (0.013); -14, 5.1e-4 (4.7e-4). Within a factor of two
throughout. The layers and the cut change these figures by less than
10 %: they matter for the colours low in the sky, not for these totals. Before the bands, the extra order and the shadow's runs, the
zenith at -10 and -14 degrees was 3 and 6 times too dark.

**Against a reference** (November 2026). A Monte Carlo solver of the same
atmosphere (spherical shells, the twelve wavelengths, Rayleigh, the
aerosol profile above with its phase functions by height, ozone, a ground
of albedo 0.07, every order; the light scattered once by a fine march,
the rest by paths with a track-length estimate of the sun's light on each
segment and the hero wavelength scheme of Wilkie et al., 2014), against a
float64 copy of `fs`'s march with the page's own tables, over elevations
-10 to 60 degrees at 0, 90 and 180 degrees from the sun, from 0.3, 4 and
11 km, the sun at 30, 2, -2, -4, -6 and -10 degrees (round 10, the
default haze, 4096 paths a ray). Medians over each set of rays:

- The light scattered once agrees within 3 % (1.00 almost everywhere).
- The sky (from the horizon up): 0.90 to 1.0 of the reference by day and
  towards and away from the sun in twilight (0.97 to 1.0 from 4 and
  11 km), with its colour (the r-chromaticity within 0.02). The
  anti-twilight arch and the planet's shadow away from the sun follow the
  reference closely: the pink band is a narrow one in the reference too
  (warm from 0 to 5 degrees, at its warmest at 3). Away from the sun in
  deep twilight from 0.3 and 4 km, 1.2 to 1.35.
- To the side in deep twilight the page is too bright: 1.1 to 1.2 at -6,
  1.6 to 1.8 at -10 (the table's light gathered as a mean).
- Below the horizon towards the sun in twilight (the haze over the ground
  under the band of glow): 0.7 to 1.0 of the reference (0.96 to 0.98 from
  11 km), a little bluer (r-chromaticity up to 0.06 lower); before the
  lean, 0.44 and blue where the reference is brown-orange. By day below
  the horizon, 0.8 to 0.96 (the sea there is the page's own, not the
  reference's grey ground).

So the light of the sky is the page's atmosphere's; what still differs
from photographs is mostly how much aerosol there is, and the exposure
and tone curve (see [Exposure](#exposure-and-the-tone-curve)).

**Against a reference, again** (November 2026, issue #40: the air below
and opposite a low sun seen from cruise). Round 10's solver was not kept,
so this one is in the repository: `tools/ref` (see
[tools/README.md](../tools/README.md#the-reference)), written anew: paths
from the eye through spherical shells, free paths by delta tracking, the
sun's light taken at every collision, one wavelength at a time, the
twelve of the page; the light scattered once by quadrature. It was
checked on cases with a known answer before use: its depths against a
direct sum (2.7e-4 at most), its first order by paths against the
quadrature (within 0.3 %, 18 cases), its second order against a direct
triple sum without aerosol (within 0.7 %, the paths' noise), and its
closure: in air that absorbs nothing over a white ground, under a sky
equally bright from all sides, every ray must see that brightness (0.98
to 1.02 over 36 cases, their noise). The zenith from sea level comes out
at 153 cd/m2 with the sun on the horizon and 0.92 with it 6 degrees down
(measured 216 and 0.63, as above).

The page's linear light (before the exposure, the balance and the tone
curve, read from a copy of the page that shows it) against it, from
11 km, along rays from 10 degrees over the horizon to 15 under it,
towards the sun, 20 degrees beside it, across and away, medians of the
three channels over groups of rays (sea off below the horizon: the
reference's ground is grey):

- The sun 30 degrees up to 2 down: 0.93 to 1.05, before and after the
  changes above. The light scattered once: 0.97 to 1.05.
- So the flat warm haze under the horizon with the sun between 2 degrees
  up and 2 down is the light of this atmosphere, not an error of the
  page: 64 to 76 % of its red and green is sunlight scattered once by the
  air between 2 and 11 km under the eye. The sun stands 3.4 degrees over
  the horizon of an eye at 11 km when it is level with the eye; the air
  at 5 km still has its light, reddened to a sixth of the red (655 nm) and
  a twentieth of the green (555 nm), and scatters it as a dull tan (r/g
  1.4, b/g 0.45),
  under the blue of the light scattered many times. The ground under it
  gives 2 to 3 % of what is seen 15 degrees down. A layer of cloud far off
  that takes the sun's beam below 2 to 3.8 km changes this by 10 % of the
  red or less (tried in the reference: the air above the clouds keeps the
  beam).
- The sun 3 to 5 degrees down, the Earth's shadow: before, 1.0 to 1.5 in
  the green and up to 1.8 in the red, across and away from the sun (the
  table between its columns, and its light taken as even); now 0.89 to
  1.16 in the green; the red was still 1.1 to 1.3 away from the sun and
  0.85 to 0.89 under the glow (the aerosol: cured with its table of
  views, below).
- The sun 6 to 10 degrees down, to the side: 1.1 to 2.1 before, 0.9 to
  1.5 now (the reference is noisy there).
- From 0.3 and 3 km the sky is as it was by day and with the sun on the
  horizon (0.85 to 1.0), and nearer the reference with the sun 4 degrees
  down (to the side 1.05 to 1.11 before, 0.89 to 0.98 now).
- The table itself (`tools/ref/table.mjs`): 0.80 to 0.92 of the
  reference's mean light at sea level and 0.90 to 0.98 at 11 km, the same
  at every height of the sun (before: 0.9 at its columns, 1.3 between
  them). A third of what is missing at sea level is the sky's light off
  the ground (the table bounces the sun's alone), the rest the orders
  taken as a series.
- Over a flat mirror of a sea in place of the grey ground, the
  reference's light under the horizon is 1.0 to 1.3 times as much with the
  sun on the horizon (the sea then gives up to 17 % of it) and 1.1 to 3
  times under the glow of a sun 3 to 5 degrees down: the ground matters
  there, which is why the air was compared with the sea off.

**Against the reference, the air in the Earth's shadow** (November 2026,
issue #40: the aerosol's table of views, the second gathering by the
phase functions, the sky's light off the ground). The reference's higher
orders were split by the species that sends the light to the eye
(`path`'s `accBy` in `tools/ref/mc.mjs`). The page's linear light over
the reference's, red, green and blue, before and now (clear air, the
reference's noise 0.01 to 0.04; from 11 km under the horizon the sea off
and the reference without its ground's light):

- Away from the sun from 0.3 km, 0.5 to 5 degrees up: the sun 3 degrees
  down, 1.08 to 1.22, 1.00 to 1.08, 0.86 to 0.92 before; 0.90 to 0.96,
  0.89 to 0.94, 0.80 to 0.90 now. At 4 down: 1.18 to 1.41, 1.04 to 1.17,
  0.92 to 0.97; now 0.88 to 1.00, 0.87 to 0.92, 0.82 to 0.88. At 6 down:
  1.17 to 1.63, 1.07 to 1.34, 0.94 to 0.97; now 0.83 to 1.02, 0.85 to
  0.91, 0.75 to 0.86.
- Away from the sun from 11 km, 6 to 10 degrees under the eye's level:
  1.15 to 1.25, 1.03 to 1.09, 0.92 to 1.00 before; 0.89 to 1.01, 0.89 to
  0.96, 0.89 to 0.94 now (the sun 3 to 6 degrees down).
- The sky from 5 to 45 degrees up is as it was (0.94 to 1.03).
- What is worse: the blue of those low rays from 0.3 km, 0.75 to 0.90
  where it was 0.86 to 0.97. The aerosol sends less of the blue back too,
  and the table's blue is still low there (the series, above).

Photographs of the band opposite the sun from airliners were set against
these numbers too (their profiles from the sky down, in linear light).
They fit the reference with the sun 1 to 2.5 degrees down by the page's
clock, not with the sun on the eye's horizon: there the band is as orange
and as bright against the sky (r/g 1.5 to 2.1, 0.7 to 0.85 of the sky
over it) and the ground under it half to a fifth of the band. What still
sets them apart from the page is the camera: they are exposed about a
stop lower, so that the ground under the band reads dark where the page
shows it mid grey, and their sky is bluer (see
[issue #40](https://github.com/sf624/sky/issues/40)).

**The sun's beam from inside the haze** (November 2026, issue #176). The
table of `depthToTop` summed 16 even steps and missed the haze of the
lowest kilometres (see `depthToTop` above): near the ground the sun's
beam was too bright at a sun of 5 degrees and more, and too dim at 2.
With the table summed along the ray's pieces, the page's linear light
over the reference's from 0.3 km, on rays 1 to 5 degrees up (red, green,
blue; before, then now; the reference's noise 0.01):

- The sun 5 degrees up. Towards the sun (1 to 3 up): 1.23 to 1.27, 1.30
  to 1.37, 1.45 to 1.58; now 0.95 to 0.97, 0.94 to 0.96, 0.94 to 0.96. To
  the side: 1.05 to 1.14, 1.04 to 1.13, 1.00 to 1.05; now 0.99 to 1.01,
  0.98 to 1.00, 0.96 to 0.98. Away: 1.02 to 1.11, 1.02 to 1.12, 1.00 to
  1.05; now 0.96 to 0.97, 0.96 to 0.97, 0.93 to 0.95.
- The sun 10 degrees up. Towards: 1.09 to 1.12, 1.12 to 1.17, 1.18 to
  1.25; now 0.95 to 0.97, 0.94 to 0.97, 0.93 to 0.96. To the side and
  away: 0.99 to 1.07; now 0.92 to 0.99.
- The sun 2 degrees up: 0.93 to 1.04 away and to the side, now 0.93 to
  1.01; towards the sun, 5 degrees up, 1.11, 1.12, 1.07, now 0.97.
- At haze 4 with the sun 5 degrees up, towards the sun (1 to 3 up): 2.7
  to 4.0 times the reference; now 0.89 to 0.92. To the side and away:
  1.06 to 1.29 in red and green, 0.90 to 0.94 in blue; now 0.92 to 1.02
  and 0.86 to 0.90.
- What is worse: the day near the sea. With the sun 30 degrees up the low
  rays were 0.92 to 1.00 of the reference and are now 0.87 to 0.97 (blue
  0.87 to 0.93); at haze 4, 0.88 to 1.08 before and 0.78 to 0.90 now.
  The beam was 1.1 to 1.2 times too bright there, and that hid the low
  level of the table of multiple scattering by day (the series for the
  third order and beyond, above; issue #40).
- In twilight the JS reads the same table now (`sunDepth`), and the table
  of multiple scattering is 3 to 8 % brighter: away from the sun from 0.3
  km, 0.5 to 5 up, with the sun 2 degrees down 0.91 to 0.96, 0.92 to
  0.94, 0.86 to 0.91 before and 0.98 to 1.01, 0.96 to 0.98, 0.89 to 0.94
  now; at 4 down 0.87 to 0.94, 0.87 to 0.93, 0.82 to 0.85 and now 0.94 to
  1.01, 0.92 to 0.98, 0.86 to 0.90. From 11 km with the sun 4 down, away
  and to the side, the air alone: 0.88 to 1.04 before, 0.93 to 1.11 now
  (the reference's noise there 0.03 to 0.06).

**Against the reference, the table by orders** (November 2026, issue
#40). The page's light of the air (a float64 copy of `addLight` with the
page's tables, a fine march; the air alone, without the ground's light)
over the reference's, red, green and blue, before and now (the
reference's noise 0.01 to 0.04):

- From 0.3 km, away from the sun, 1 and 3 degrees up: the sun 2 degrees
  down 0.99, 0.97 to 0.98, 0.91 to 0.93 before; 1.02, 1.01 to 1.02, 0.99
  to 1.01 now. At 4 down 0.98, 0.95 to 0.97, 0.90; now 1.03 to 1.04, 1.02
  to 1.03, 0.99. At 6 down 0.96 to 1.04, 0.95 to 0.96, 0.88 to 0.90; now
  1.05 to 1.11, 1.05 to 1.06, 1.03 to 1.04. This was the low blue of
  twilight.
- From 4 km towards the sun under the horizon, 4 degrees down: 0.90 to
  0.96 before, 0.97 to 1.01 now.
- By day near the sea at haze 4 (0.3 km, the sun 30 degrees up, 1 to 8
  degrees up): away from the sun 0.82 to 0.93 before, 0.92 to 0.97 now;
  to the side 0.79 to 0.91, now 0.96 to 1.02.
- The sky 10 to 89 degrees up, and from 4 to 40 km above the horizon:
  0.98 to 1.02, as before.
- What is worse: the red to the side in twilight near the ground, 1 and
  3 degrees up from 0.3 km, 1.02 to 1.06 before and 1.07 to 1.14 now (the
  sun 4 to 6 degrees down); and under the horizon from 4 and 11 km at 4
  to 6 down, 1.05 to 1.17 (1.01 to 1.12 before). What the aerosol
  scatters towards a level view to the side is 1.10 of the reference's
  in the red there (the light of the side's horizon, which the
  gathering's bands, 0.9 degrees wide near the level, see coarsely), and
  the light scattered once at 11 km with the sun 4 to 6 degrees down is
  1.06 to 1.10 of the reference's in the red (before and now). The table
  no longer hides them.

The twilit Earth seen from above is blue in the reference too: from 11
km, 60 degrees down, over a flat sea, linear blue over green 2.25, 2.97
and 2.78 with the sun 2, 4 and 6 degrees down; from 40 km 2.1 to 3.2; and
from 40 km at 3 down still 2.0 to 2.2 over a grey ground of albedo 0.6,
as bright as cloud. The page over that sea is 0.74 to 0.85 of it in the
red, 0.79 to 0.92 in the green and 0.91 to 0.98 in the blue (its sea has
the water's own blue, the reference's a grey albedo of 0.02). So the
navy of the twilit Earth is the air's light, not an error of the air:
photographs from orbit (blue over green 1.2 to 1.5) are of land and
cloud, under a camera's balance.

**The air as a table** (`low`, `high` and `max`: the level's `airLut`,
`Q_AIR_LUT` in `fs`; `mid` marches). A phone spent most of the scene's
time on the march above (`?stats=bench3` on an Adreno 660: 107 ms of a
frame without clouds at full scale, 24 ms without the air's march), and a
desktop GPU a third of the frame at `max` (an RTX 3090 at 1920 x 1080, flying at
cruise: the scene 4.9 ms of 13.9; 2.2 ms with the table). There the
scene reads the air from a table made ahead instead, as Hillaire (2020) makes his sky-view and
aerial-perspective tables (written here from the paper's ideas): `fs`
compiled with `AIR_LUT` marches the air (as above, with the level's own
samples but at least 14, 6 and 10: 20, 8 and 16 at `high` and `max`, 14, 6
and 10 at `low`; up to 4 times as many on a ray longer than 150 km, so
that its first step is some 0.4 km; and without the clouds' shadows) for
`LUT_AZ` x `LUT_EL`
directions round the eye and `LUT_S` distances along each (the level's
`airLut`: 64 x 48 and 16 at `low`, 128 x 128 and 64 at `high` and `max`), from `LUT_T0` (0.05 km) to `LUT_T1` (1200 km),
evenly in their log, counted from where the ray enters the air (from an
eye above 100 km; from inside it, the eye: see
[From above the air](#the-air); `lutZ` takes `tAir` off the distance it
is given); a ray that ends sooner (at the sea) keeps its end's
values beyond. From high up the slices also count the heights the ray
passes (`lutQ`): their coordinate mixes the log of the distance (running
linearly in the distance between two slices, as the read below 12 km does,
so that nothing steps as the eye climbs past 12 km) with the
sum of the changes of the log of the height plus 1 km (`lutV`) along the
ray, down to its lowest point and up again, as a share of that from the
eye (or the top of the air) to the sea; the heights' share
(`lutHeightShare`) rises from 0 at 12 km to 1 at 40 km (`LUT_UP`). `AIR_LUT`
finds each slice's distance by halving (`lutSliceT`). Evenly in log t
alone, a ray straight down from 200 km spent 48 of its 64 slices on the
thin air above 7 km, and one slice ran from there to the sea; mixed
linearly between the two, the air to a deck at 1.3 km was up to 6 % off in
its transmittance, and those slices changed fast from one direction of the
table to the next. Round the nadir lay rings at fixed angles (about 24, 38
and 47 degrees), the same from 40 to 400 km, 4 to 6 levels deep against a
march of the air at a sun of 10 degrees. With the heights, a slice there
spans some 0.17 km of height. Where the heights count, `AIR_LUT` also
spreads its samples as from orbit (`airRunOf` with the larger of
`orbitShare` and `lutHeightShare`): many slices then end in the dense air
far from the eye, where `f^2` left the last steps longest (heaps 25 to 30
degrees down from 40 km came out 2.5 levels darker than a march of six
times the samples). The views straight down and 20 to 30 degrees down from
20 to 400 km now come within 0.4 levels of such a march. Below 12 km the slices are as before: there the air is
densest near the eye, and along the horizon the heights hardly change for
hundreds of km. The directions are the azimuth from the stronger light's (the sun's,
or the moon's at night: `uLutLight`; from the sun's, the moonlit sky
stepped at the table's seam behind it), squeezed towards it (a square
root: its glow), and the elevation from the horizon,
squeezed towards the horizon (a square root on either side), which lies at
5/12 of the rows (`LUT_VH`: 53 of 128, 20 of 48; the rows below it that
it had at the middle serve above it), with some 5 more rows where the rays above the horizon
graze the top of the boundary layer, seen from above 1.6 km (`lutWarp`,
an arctangent step; `lutUV`, `lutDir`). Along such a ray the haze ends
within some 0.6 km of height, and its depth and light change several
times over within a degree; with the square root alone a row spanned 0.8
km of that height at 4 km and 1.5 km at 11 km, the table mixed rays on
either side of the top, and the sky at the horizon in twilight showed a
band a few levels deep, the lower edge of a setting sun a red row (the
depth from the table some 50 % too deep in the haze there). With 96 rows
at `high` and `max`, the sunset's colour along rays that graze 5 to 10 km
up, seen from 11 km and higher, still showed rows 1 to 2 levels deep: 128
halve them, for 28 MB and some 1 ms a frame of a time-lapse on GL. The
whole ray's light (`LUT_END`, and `LUT_SEA`) once came from 20 samples
over the 1000 km or so of a ray along the horizon, its first steps 2.5,
7.5 and 12.5 km long, where a slice of 150 km had steps of 0.4 to 3 km:
in haze, whose light comes from the first km, the whole ray came out
darker than a slice, and clouds at the horizon, whose air comes from the
slices, stood out pale against the haze beside them. Five more slices
hold the sky as the sea sees it, from its surface through the whole air,
for `skyAt` (round `LUT_SEA`), and one the whole ray from the eye, to the
sea or out of the air (`LUT_END`); `LUT_N` = `LUT_S` + 6 slices a part.
The sea's five are for places on the sea where the light stands higher or
lower than over the eye's: they are made with the sky turned about the
axis square to the light's vertical, the light raised by -1, -0.5, 0, 0.5
and 1 times the angle round the Earth to the farthest sea seen
(`lutSeaSpan`), and `skyAt` reads between them by the light's height over
its place on the sea. The sea seen from 40 km reaches 700 km, 6 degrees
round the Earth; with one slice made under the eye, the sea towards a
setting sun seen from 40 km mirrored a sky too dark, 2 to 7 degrees below
the horizon 8 levels darker than a march of many samples (main's skyAt, a
march from each place on the sea, 4). With five, the sea below the horizon
is within 0.0 to 1.9 levels of that march on average (main 0.1 to 2.9).
The light's height is read linearly between slices, where the sky's light
grows several times a degree in twilight: the sea below a light 4 degrees
down comes out 1 to 3 levels too bright. Slices spaced more finely near the
eye's place and coarsely beyond made the sea from 40 km worse again. The table is
one 3D texture of half floats on unit 29, thirteen times as deep
(thirteen parts of `LUT_N` slices, `LUT_PARTS`): the light's three
`vec4`, the optical depth, the three `vec4` of the part of the light
scattered once from the light the clouds' map is of (the part their
shadows take: the moon's, where it lights the clouds while the sun still
lights the air; before, those shadows were left out there, and a low full
moon over clouds showed the march's darker disc round it), and three
`vec4` each of the light of the boundary layer's sharp lobe (`sharpLobe`:
`MIE_PHASE.x` of its light, `MIE_PHASE.y` = 0.932) from the sun and from
the moon, scattered once, without that phase (`addSharp`). The scene
applies the phase for each pixel, towards the sun and towards the moon
(`airSlice`): the lobe is some 4 degrees wide round the light, where the
table's texels lie 1 to 3 degrees apart high in the sky. The rest of the
light keeps its phase in the table (the air's, the broad lobes', 0.609 in
the boundary layer and 0.6 above it: `phases(mu, true)`), and the part the
clouds' shadows take keeps the sharp lobe's light of the map's light apart
too. (Before, the pixels within 8 degrees of the sun or the moon marched
the air as `mid` does: a second way through the air in the scene's
program, which took Direct3D 11 some 1.5 s longer to compile, and which
needed twice `NSHADE` there: with 8, the low air under a full moon 12
degrees up in twilight, seen from 0.3 km, came out up to 20 levels darker
than a march of 160, 64 and 128 samples, and the circle showed its edge.
So the march of `mid`, and of `max` before the table, is that much too
dark there.) Each slice is drawn straight into its layers of the thirteen
parts: in two draws into seven targets where the GPU has seven
(`LUT_MRT`, `Q_LUT_MRT`; `uLutPart` 0: the parts 0 to 6; 1: the sharp
lobe's), else in four into four (`uLutPart` 0: the light and the depth; 1:
the light scattered once; 2 and 3: the sharp lobe's). A draw that writes
fewer parts fills its other targets with two spare layers at the end of
the texture, which nothing reads (`LUT_DRAWS`): ANGLE on Direct3D 11
compiles the program again for each count of targets, and with draws into
seven and six the first frame there took 1.7 to 1.9 s instead of 0.3. The
program is drawn
once into a pixel of seven targets as soon as it links (`warm`), so that
its second compile runs while the scene's programs still compile. A draw of the sharp lobe's
light marches the same samples but for that light alone (no light
scattered many times, no transmittance of the view by itself). A
framebuffer is made once for each draw of each slice, and all are drawn
when the
sun, the moon, the haze, the height or the amount of cloud has changed
(`lut.for`); in flight, none of these changes. (The parts once lay side by
side in its width, each slice drawn into 2D targets and copied in: 462
copies a table at `max`, which took Direct3D 11 some 2 s, before the first
picture and on every frame of a time-lapse.) The light is kept divided by
the light of the air that the stronger of the sun and the moon makes
(`uLutScale`: the light's strength times the air's mean light at the eye
with it at its elevation, `airLevel`), so that half floats hold the
night's, and the azimuth is measured from that one. (Divided by the sun's
strength alone, at the end of twilight, the sun 18 degrees down and still
counted at 0.97, the air's light was some 1e-8 of it, below what half
floats hold: it came out brighter and in steps, a bright block at the
horizon under a crescent moon.)

The scene then takes, for each segment of its ray (the eye to the first
layer, to the second, to the end), the table's light at its end less at
its start, through the layers before it, and the layers' light through the
table's depth at them (`airSlice`), as the march adds them. Between two
slices of distance it mixes them linearly in the distance (from high up,
linearly in `lutQ`, which counts the heights too). The end of the
ray is read from its own slice: mixed from the slices on either side, a
ray that met the sea between them lost the light of the dense air near
its end, and the sea seen from above came out darker (down from 40 km, 10
levels of 255). The table holds
the clouds' shadows only by their mean (the direct light below the tops
times 1 to 0.15 as the amount of cloud goes from 0.4 to 1: without it, the
air under a deck shone orange at its far edge at dusk), `shadeMean`: the
amount at the place, the slider's moved by the weather at large (`bigCloud`;
the table is drawn again when the place has moved 20 km where that field
acts). (With the slider's amount alone, where the weather at large had
cleared the sea the pieces below gave back up to 6.7 times their light, a
piece at a time: rings round the glint from orbit.) So the part of each
segment below the tops is cut into `Q_LUT_SHADE` pieces (16; 4 at `low`),
shorter near the eye, and each takes the shadow at a place in it, new each
frame (`shaftJitter`, as the march's shafts; and across the light, over
`lightSpread`, see [The clouds' shadow](#the-clouds-shadow)), over that mean: the piece's
light scattered once, for each wavelength, times the light let through
there over the table's mean. (One shadow, the mean of its places,
over the whole part: at sunset the shafts of light and shadow under the
clouds towards the sun faded to a haze. With one place, the mean at rest kept the jitter's
pattern over the far air.) The light scattered many times, the sky's,
keeps the table's mean. (With a share of 0.65 of the light taken as
scattered once, the low air at sunset, lit almost only by the sky, went
dark under the clouds' long shadows; with the true share but one for all
wavelengths, the shadows took too little of the red light scattered once
and too much of the sky's blue, and the horizon under an overcast towards
a low sun turned yellow.) With the mean
alone, the air between the eye and a cloud towards the sun, which lies in
that cloud's shadow, shone with the sun's glow, and a deck overhead looked
thin enough to show the sun through it; and the shafts of shadow over the
sea were gone. The sky the sea mirrors (`skyAt`) is the table's too, the
sharp lobe's phase as for a pixel (with the table's phase alone, the
sun's glow spread over its texels, and mirrored in the glitter it filled
the clouds' shadows on the sea). The pieces take the thin cloud's shade
on the air below 2 km too, as the march does; without low clouds they
cover that part alone (`low` has no such shade, `Q_CI_SHADE` 0).
With 32 slices of distance at `high` and `max`, a deck seen from 11 km
showed rings a few levels deep where its rays end between two slices;
64 halve them. The
sky's light on the clouds (`SKY_LIGHT`) keeps its own march.

## Low clouds

Low clouds live in a shell from `CB` = 0.6 km to `CT` = 5 km. `CB` is
the shell's lower bound, not the height of the bases: they stand 150 to
300 m higher (below), so that nothing that reads `CB` (the march's range,
the shade of the clouds on the sea and the low air) has to change.

Places in the clouds are given from the eye (`p` less `eye()`), and
`heightAt` finds their height. At the Earth's radius a float steps by half
a metre, and the finest noise showed those steps as terraces.

**The field.** One density says where every low cloud is, after
Schneider's clouds for games (2015, 2017): a base shape from the noise,
times a profile over the height of the layer, less what the layer's amount
takes away, all of it in 3D; finer noise then works on its edge.
`cloudShape` gives `CF_K` = 0.5 times that density before it is clamped:
nought at the surface, positive inside, negative outside, where it falls
about as fast as the shape does per km (the march strides by it).
(Until #77 the field was a height field with analytic terms for each kind
of cloud, heaps drawn into the weather map as discs, a baked body of
turrets, rolls, and blends between them; its clouds were hard solids, and
the joins between its kinds drew flat-topped blocks, walls and rims.)

- **A layer** (`cloudLayer`, a record): the level of its bases, its depth,
  its amount, its form and how much of a tower it is, at a place on the
  weather map. From `uWeather` read over 1 km at least (R: amount, G:
  depth, B: the gusts' map, A: where the air rises) and the Clouds slider:
  - `level`: 150 to 300 m over `CB`, higher or lower across tens of km
    (B elsewhere on the map, smoothed: `far`).
  - `form`: 1 for heaps (cumulus), 0 for a sheet of cells (stratocumulus);
    it falls as the slider and the cover over some 20 km (`region`, the
    map's mip 6.5) go from 0.5 to 0.85.
  - `amount`: `0.44 + 0.44 uCloud`, a little less from 0.5 to 0.7, 0.09
    more from 0.6 to 0.8 and 0.04 less again to the top, plus the map:
    2.2 times its R about 0.5 with few clouds (they stand in fields, the
    map's clumps and streets, with clear sea between), 0.6 times from 0.8
    on, and a seventh of that at the top of the slider (the cover is whole
    everywhere). At most 0.72 for heaps: clear air between them inside a
    field. Set so that the share of the sea covered, seen straight down
    from 11 km, is 0.25, 0.46, 0.60, 0.87, 0.92 and 1 at `cloud` 0.25, 0.5,
    0.65, 0.8, 0.9 and 1 (measured on stills). With heaps (cloud
    up to about 0.5) the heaps' own thresholds set the cover (below): 0.30
    and 0.38 at 0.25 and 0.5, seen so over one place.
  - `tower`: how far the layer lets towers grow (0 to 1): from `uCloud`
    0.15 to 0.4, among heaps only (a form over 0.6 to 0.95), and where
    some air rises within 20 km (A of the map's mip 6.5 over 0.01 to
    0.025). Where they stand is the field's own business (Towers, below).
  - `depth`: a sheet's 0.3 to 1.4 km (G and R); a heap's 0.6 to 1.8 km, most of them under 1 km (G squared: deeper, a heap
    before the sun was two lobes one on the other).
- **The layer's record** (`state.low` in the JS, `uLow`, `uLowTowers` and `uWet`). Six
  values beside the amount describe the layer. As the page opens they
  default to 0, 1, 0, 0, 1 and 0. Rain clouds sets four of them (see
  [Weathers](#weathers)). Each can be set in the
  [address](development.md#url-parameters).
  - `base` (0 to 2.25 km): added to `level`.
  - `depth` (a factor, 0.4 to 1.5): on `depth`, a sheet's and a heap's.
  - `form` (-1 to 1): a bias added to the slider and the region inside the
    form's `smoothstep`: at -1 heaps at every amount, at 1 a sheet. (Set
    in a branch, `if (set) a.form = …`, the form cost 5 % of the frame
    over a deck on Direct3D 11 with the same picture: Microsoft's compiler
    no longer knew that it lies from 0 to 1. See the GLSL rules.) The
    helpers of the change from heaps to a sheet (`turn`, the towers' share)
    still read the slider.
  - `smooth` (0 to 1): from a sheet of cells (stratocumulus) to one even
    sheet (stratus). At 1:
    - *Depth*: 0.85 of it is the depth of the sheets of the region (the
      map's mip 6.5), the rest the place's own. (Under a depth that changed
      every few km, the base was mottled dark and light like a
      stratocumulus's.)
    - *Shape*: no cells. The top stands in long swells, up to some 100 m
      over 8 km and half of that over 2 km (the Perlin-Worley noise at both
      sizes, in place of the cells' relief and within its bound, which the
      map of the tops takes). The fine noise takes a quarter of `CF_ERODE`:
      soft billows that a low sun shows.
    - *Amount*: gaps open where that same noise is low. The sheet thins out
      to nothing over 0.2 of the noise about a mark, 0.72 at an amount of
      0.69 (half the sea covered) and 0.06 less for each 0.1 of amount; over
      `CF_CLOSE` the floor closes the gaps, and they are shallow hollows in
      the top. So at `cloud` 0.6 to 0.9 an even sheet has rounded gaps of a
      few km, not cells or heaps. (With the cells only filled in, the sheet
      stayed whole at every amount.)
    - *Edge*: no sharper near the eye than far off (a sheet's fringe is
      else up to twice as dense where a pixel is finer than 24 m: a pale
      blob under the eye from 11 km).
    - *The march*: far off (from 12 to 30 km on), steps in clear air just
      over the sheet are no shorter than `ds`. A ray that skims a level top
      for tens of km crept along it, ran out of steps and showed the sea: a
      dark band with blocks under the horizon from just above the tops.
    - *The light*: its first step is 50 m at every distance (`LIGHT_MIN`
      near the eye left the billows of the fine noise unshaded within a few
      km under a low sun: a flat zone that met the textured sheet in an
      arc). From below, the cells of the base show 0.3 as much.
  - `wet` (0 to 1) runs from dry weather to rain. The base of a wet
    sheet hangs lower under its clumps. Its two noises already read for
    shape (`n` and `m`) move it by up to `baseDrop`, 145 m in rain.
    The distance falls with the square of the share of sheet, to zero
    among heaps. The first test of height and the stride up to the layer
    allow for that drop. Both the veil that closes the gaps and the
    smoothing of the fine noise fade from this local base. Fading only
    one left a level line across the view on the way into cloud.
    - The mist (`mist.glsl`) depends on the share of sheet and the
      square of its cover, and on `haze` to the power 0.65. At `haze` 1,
      in rain under a whole sheet, the extinction at its mean base is
      9 per km. At a distance x below the base divide this by
      `1 + x / MIST_X` (`MIST_X` = 18 m). Above the base the mist dies
      away in 120 m as cloud takes over. On the tops a thinner mist
      reaches 2.05 per km over a smooth sheet in rain, a twentieth
      of it over cells. It falls by a factor of e each 320 m upward
      and each 30 m downward. Neither mist changes the exposure rule.
      The column map and picture share `uWet` and the layer key.
    - `mistStep` takes the mean extinction between the heights at the
      ends of a piece of the ray, from an integral at each end. Below
      2 m of height difference it uses the middle height. `mistShare`
      weighs both lights where air and mist share a path. The lower
      mist takes the light of the base, also on the sea's reflected ray.
      The upper mist takes diffuse light. A second forward lobe gave
      a gold band across the horizon in the direction of a low sun.
    - On the table path, split the ray in the mist at 1.5, 4.5, 13.5,
      40.5 and 121.5 km, as well as at the layers. Each cut reads the
      table at its own distance, including the last sample in shade.
      One interval out to the horizon coloured the mist with the light
      at the far end. A cut leaves the next cloud layer to be taken
      when the ray actually reaches it. In the intervals that the mist
      divides, each one gets a quarter of the usual shadow samples
      (at least two), with the same spacing law within it. A cloud
      before the first cut gets all the samples as usual.
    - Close to the base a ray can cross a nearby cloud and then meet
      the same deck again far away. Where the ray just misses the sea
      the second cloud can put the mean distance kilometres into fog,
      leaving a dark line along the horizon. In the second pass in
      mist, take the mean of the shares of light that get through the
      mist instead. For each contribution at distance `t` with weight
      `w` take `w * exp(-loss * (t - firstMist))`, using the extinction
      at the eye and measuring from the first cloudy sample. Give each
      light the same weights. Divide their sums by the mean share so
      that the mist on the final ray, applied once at the distance
      given by that share, leaves the right amount of each light.
      As the extinction drops below 0.01 per km, ease back to the
      ordinary mean distance to avoid loss of precision in the log.
  - An even or a thin sheet (`even`: `smooth`, or twice what `depth` is
    under 1) has a level top, and on it the depth over the light's first
    two steps (`tauF`) was all or nothing: the first step's middle, 25 m
    towards the light, lies inside the cloud where the view is steep and
    over it where the view grazes. From 11 km that was a ring round the
    eye, darker and bluer inside, with blocks where the depth changed (the
    patch reported at `low.depth` 0.5; no sea shows through: a picture of
    what the sheet lets through was dark all over). So those steps start anywhere in the first step, new for
    each pixel and frame (`jit`), and `tauF` comes from the first stage at
    every distance. What is left is a smooth fall of a tenth from far to
    straight down, as over a deck of the default record.
  - `towers` (0 to 1): a factor on `tower`.

  `setLow` keeps the record within the shell: what stands over `CT` is cut
  off flat, so a lifted base takes from the depth (at most `(3.8 - base) /
  1.8`), and over a base lifted by more than 0.1 km no towers grow (their
  height, 2.1 to 3.7 km, is not a field yet). The record is part of the
  keys of what is built from the layer: the map of the tops, both depth
  maps, and the frame's look (a still is drawn again).
- **The weather at large** (`bigCloud`): the weather map repeats every
  256 km, and from orbit it showed as a grid of like tiles, an even
  speckle to the limb. So the slider's cloud is moved by a field `m` over
  thousands of km: every rule of the layer above that reads the slider
  (amount, form, towers, the clusters' mark, `turn`) reads the cloud here
  (`cloudLayer`'s `cloud`), `σ(logit(slider) + G (m − m₀))`, with
  `BIG_TWO` = (G, m₀) = (6, 1.5354), m₀ the median of `m` over the torus.
  It is two-sided: where `m` is high the place is a deck, where it is
  low the sea is clear, and the slider's middle (0.5) gives as much of
  one as of the other. The slider is the weather of the start, and of
  the middle place elsewhere. (Written as `s e / (1 − s + s e)`, `e` the
  exponential of the move: no log, whole at 1 and none at 0.) (Before,
  the slider times a field of at most 1: no place was ever a deck unless
  the slider was, and from orbit at the slider's middle the clouds were
  an even speckle, with no decks, no edges and no clear regions.)
  - Beyond the start the cloud is no more than `DECK_TOP` = 0.88 (or
    the slider's, if more): a deck of the weather at large is the weather
    map's stratocumulus at that amount, with its streets, open cells and
    holes of 10 to 50 km, not a closed sheet. (Up to 1, the decks seen
    from orbit were even white plates without structure.)
  - The field is A of far's map (unused before; the shader `far` draws it
    once, no new sampler): gradient noise of whole cells to a torus of
    `BIG_KM` = 8192 km, regions of 1000 to 3000 km cloudy or clear, what
    lies between over some hundreds of km, fronts along the lines where a
    third noise crosses nought, all read at a place moved by a slow noise
    and turned about two lows (spirals of some 1000 km); and a quarter of
    it more or less over 250 to 500 km. It is read twice: at its own size,
    and `BIG_FINE.x` = 7 times smaller (tiles of 1170 km, 4.57 weather
    maps); `m` is the sum of the two reads (the middle and thin clouds'
    field, `bigField`, takes up to `BIG_FINE.y` = 0.25 of the cloud from
    the second). No two
    weather maps side by side meet the same of it, so the same tile shows
    other holes, or heaps instead of a deck. (Read at its own size alone,
    the decks still showed the grid: a correlation of the picture with
    itself one tile on of 0.47 from 400 km 45 degrees down, against 0.51
    before.)
  - It is read at the place on the field (`uPlace`, `state.place`: the way
    flown, as `uDrift` but wrapped at `BIG_KM`). `?at=x,z` sets it
    unwrapped.
  - **A rule of the place alone, the same at every height.** The cloud is
    exactly the slider's within `BIG_NEAR.x` = 1250 km of the place 0,0
    (where the page opens; the weathers' places and every view of the
    tools are within 256 km of it, and the clouds' marches reach 600 to
    970 km below 40 km), and the field's own from `BIG_NEAR.y` = 2000 km.
    In between the move in logit grows from none with the distance
    (a smoothstep), so the start's weather goes over to the field's along
    the field's own shapes, not on a circle, and without a step. From orbit over
    the start it is a region of cloud among the others. A flight at 11 km
    meets the weather at large some 1250 km from the start (80 minutes at
    900 km/h). (Before, it was whole near the start only below 40 km, and
    applied everywhere above 100 km: climbing over one place changed the
    clouds below.)
  - **The middle and thin clouds** follow the field too (`bigShare`, by
    the same rule of the place): their amount stands where the field read
    some 300 km off (`BIG_CI.xy`, `BIG_MID.xy`) is over a mark (`BIG_CI.zw`
    0.5 to 0.85, `BIG_MID.zw` 0.4 to 0.75). Clear regions are clear; cirrus lies in
    shields and bands ahead of the cloud. Read only where a place in view
    may be thinned (`uBigOn.x`, `bigOn` in the JS). The cirrus's depth and
    every read beside it (its body, veil and plain depth, and the wide
    read that draws the glow round the sun) are thinned by the same share,
    in `ciDensity`: thinned in the depth alone, a sky cleared of cirrus
    still drew its glow round the sun at full strength.
  - **Every term that goes by the amount of low cloud reads it at its
    place** (`cloudAt` in `fs`, `bigCloud`): the record,
    the clouds' mean shade on the air (`shadeMean`), what they leave of the
    sky's light in the air and on the water under them (`underAt`, see
    [The clouds' shadow](#the-clouds-shadow)), the light they send up to
    the cirrus (`cloudAt` itself) and to the middle clouds (`groundAt`). Within 1250 km of the
    start it is the slider's, exactly. (By the slider's alone, a clear
    region at `cloud` 0.9 was lit as under the slider's deck: the sea got
    some 0.35 of its sky's light.) The map of the tops holds the slider's
    cloud; beyond `BIG_NEAR.x`, where the weather at large moves it, the
    march does not stride by it (a deck thinned to heaps has towers above
    its sheet, a thicker one a higher top). The test is of the place, not
    of the cloud there: by `cloudAt` the cloud pass took 29 instructions
    more on Direct3D 11, and the frame at the start, where nothing of it
    runs, up to 1.09 times as long.
- **The weather map turned from cell to cell** (`mapCells`, `cellPlace`):
  from orbit the 256 km map showed as a grid, and its systems (some 85 km,
  three to the map, on the lattice of their noise) as a lattice of blotches
  across the whole planet. So the place on the field is cut into cells of
  `SHIFT.x` = `BIG_KM` / 26 = 315 km, and each cell reads the low and the
  middle clouds' record (`cloudLayer`, the middle clouds' `wm`, `wf`, `wq`
  and streets) in the map turned by an angle of its own about its middle
  and shifted, both from the cell's hash. The tiles' noise is read at the
  place itself, so the clouds' own shapes do not turn, nor the wind's
  lean. Across a border the records of the two cells (four at a corner)
  are blended over `SHIFT.y` = 12 km on each side, and the borders bend by
  up to `SHIFT.z` = 24 km (`bend`, sines of whole numbers of turns over
  the torus), so that no straight line shows. Every cell is turned, the
  one under the start too: a rule of the place alone. The last place found
  clear of the borders' blend is kept with the room to them (`cellsR`),
  and the march's next reads within it take its cell as it is; a place in
  the blend keeps none. (Kept there too, by a negative room squared, the
  reads after a place in the blend took one cell's record unblended:
  straight cuts through the holes of a deck along the borders, and a
  cloud's shadow from the other cell, plain from 50 to 200 km.)
  - **Only from orbit, by programs of their own.** The map repeats in
    sight only from orbit, and on Direct3D 11 the cells' code cost every
    view under 40 km 1.06 to 1.14 times the frame time even where it never
    ran (1.12 to 1.34 run, in every form tried). So the programs that read
    the low and middle clouds' field (the scene, the low clouds' pass, the
    light's maps, and the middle clouds' scene, pass and map) come in two
    variants: without the cells' code (`#ifdef CELLS` in `fs`), which draw
    below `ORBIT_KM[0]`, and with it (`cells` in the JS), which draw above.
    Over 40 km the share of the turned map (`uBigOn.y`) is `orbitShare`, 0
    at 40 km and 1 at 100 km. While it is between 0 and 1, each place
    reads one record or the other, the low and the middle clouds alike
    (`turnedAt`): the turned one where a smooth noise of the place
    (`uNoise`, tiles of `TURN_KM` = 128 km at its mip 3, its texels of
    8 km read with smooth steps between them) lies under the share, and
    both, mixed (`layerAdd`; the middle clouds' reads weighed), only
    within `TURN_W` = 0.06 of the share round it; the turned one alone
    over 100 km. So the clouds change their arrangement place by place as
    the eye climbs from 40 to 100 km. (The two records mixed everywhere by
    the share, as until #208, had far less cloud than either: the lanes
    of one over the heaps of the other. Heaps straight down from 70 km had
    some 57 % less cloud than the same ground from 11 km; the middle
    clouds at 0.4 a fifth of what the places' own records give.)
  - Where a place has both records mixed, a band some 3 km wide round
    each place that is switching (10 to 18 % of the ground from 60 to
    76 km), the heaps have a fifth to a quarter less cloud than either
    record gives: 4 to 6 % of the cover of the whole view at those
    heights. Read straight from the noise's texels, the band was a line
    of straight pieces with corners, which swept across the view in a
    climb; read with smooth steps, it bends.
  - The variants with the cells are linked only once the eye is over
    `CELLS_KM` = 30 km (`cellsWanted`; on a page that opens over it, with
    the others, and the start waits for them; one that fails leaves the
    page without them, the share at 0), compiled in the background
    (`KHR_parallel_shader_compile`) while the frames go on with the others
    and the share held at 0; once done, the share comes in over
    `CELLS_EASE` = 1 s. The middle clouds' variants with the cells, linked
    when their slider is raised, hold back the middle clouds only where
    the share is drawn (over 40 km); under it the layer comes with the
    others, and those are set up once done (the share held at 0 while the
    layer draws without them). `?stats=bench3`'s variants of the scene and
    the low clouds' pass have none with the cells: the share is 0 while
    they draw. A page that stays under 30 km compiles and draws
    what it did without them, call for call. On Direct3D 11 the three
    take 11, 9 and 0.5 s of the compiler (`d3d programs`, December 2026),
    on its threads. At share 0 the two variants draw the same picture, but
    for the low clouds' pass, which differs by 1 to 3 levels in a few
    pixels (the compiler orders the record's read otherwise); the page
    draws with the others there.
  - Straight down from 400 km, the correlation of the picture with itself
    one map on (`tileRepeat`) falls from 0.40 to some 0.1 over a deck and
    0.2 at half cover; weather that does not repeat gives about 0.2.
  - The map of the tops (see Over the tops) is not read where the map is
    read turned: the noise is not turned, so the heaps' tops are not those
    of the map. Its stride is for clouds within some 100 km, where the map
    is read at its own level.
- **The profile**: `1 - t^k`, `t` the height over the level as a share of
  the depth: flat under, round over, `k` = 2.
- **The base shape**, from `uNoise` (128^3; R Perlin-Worley, G, B, A Worley
  cells of 2 km, 1 km and 500 m in a tile of `BASE_KM` = 8 km), read at a
  depth that drifts from place to place (`far`) so that no two tiles look
  alike (`far`: the weather map's level 5.5, from a map of its own,
  `uFar`, drawn once from the levels 5 and 6 and finer than what it holds;
  read from level 5.5 itself, through the GPU's filter, which keeps 8 bits
  of the place within a texel, it stepped every 31 m along straight lines
  of x and z, and the noise jumped by up to 25 m there, cutting clouds
  along straight seams), and at a place that leans with the wind's shear (`CF_LEAN`, 0.25
  km per km of height). For heaps: the Perlin-Worley remapped by its
  Worley cells, mixed `CF_BIG` = 0.25 with the same read 4 times larger
  (which gathers heaps), stretched from `CF_LO` to `CF_HI`, plus `CF_SMALL`
  = 0.35 of the 1 km cells by themselves (small heaps between the large).
  (Until #117 a tower was this shape under a taller profile, the larger
  read weighing 0.55: a broad smooth dome, and rare. Before that it was
  read 0.45 as fast upwards, with `k` = 3: its cells became columns, which
  the carving fluted into bundles of needles, like a ridge of rock.) For a
  sheet: the Worley cells themselves at every size from 8 km to 500 m,
  which meet in creases; the small ones are read through a matrix that
  draws them out across the wind (whole 32nds, so the pattern still wraps
  with the map), here more and there less (`far.g`).
- **The amount**: the density is `(shape profile - (1 - am)) / am`, with
  `am` the amount, at most `CF_CLOSE` = 0.68. So no cloud stands over
  `tTop = (am (1 + 0.2 CF_KNOB form))^(1/k)` of the depth: the bound of the
  early way out, and of the map of the tops (`uTops`, exact but for a
  margin of 30 m and 6 % of the depth). Over `CF_CLOSE` (to 0.86) a floor
  `CF_FLOOR` = 0.6 under the shape closes the cover instead: the amount
  takes no more, and a closed sheet keeps the relief of its top. A veil
  lies at the base of a closed sheet (`CF_VEIL`: density 0.4, fading over
  the lowest 0.3 of the depth). Through the thinnest places between cells
  one sees grey cloud. Holes down to the sea looked like dark specks from
  far above. As the sheet breaks into heaps (`formAt` from 0 to 0.16),
  the fine noise also thins the veil. Its density follows the field
  after erosion, before sharpening (`smoothstep` from −0.18 to 0.2).
  A smooth lip of cloud used to show where the noise had cut back the
  cloud above it at the edge of a gap. The veil lies only
  under a sheet that the fine noise cannot take away (its field before the
  noise over 0.28 to 0.33 of the amount; a closed deck's is over 0.33 at
  its base everywhere): where the cover was closing and the sheet thin, the
  noise took the sheet and left the veil, a smooth film of haze over the
  sea in the gaps of a deck, its edge the crisp contour of the amount
  (cloud 0.78 to 0.9). The floor and the veil
  only where the sheet's own shape is (nearly) whole (`keep` over 0.95, see
  the heaps below): under a shape held back they were flat pale plates
  with straight edges among the heaps, like floes. The top of a sheet
  stands higher over the largest of its cells of 4 km to 1 km, by up to
  0.7 `CF_RELIEF` = 0.35 of its height (some 100 m; the profile is read at
  `t / (1 + rise)`): relief without holes, which a low sun shows and a
  high one hardly. Over that, domes of unlike size packed edge to edge:
  the top sinks between them by up to `CF_DOMES.x` = 0.35 of its height,
  as a shift of the profile (`(t + dip) / (1 + rise)`, so that the lumps
  on it keep their size). The domes are the balls of `uHeads` of 2 km,
  1 km and 500 m (one read), each taken as a paraboloid `1 - d^2 / 2`
  of its radius `d`, wider than the ball, to the read's floor at
  `d^2 = 2`: every place lies under some dome, and neighbours meet in
  V-shaped creases. The highest of the three wins, by weights
  (`CF_DOME_W`, `CF_DOME_B`) that swap the 2 km and the 1 km domes over
  patches of the noise read at 32 km (`m.r`): here large cells, there
  small. The dip is `(1 - dome)^1.5` (broad crowns, narrow creases);
  from afar, where the domes are a few pixels wide (the read's level
  from -1.75 to -0.25), the top sinks by its mean instead (`CF_DOME_MEAN`,
  from a Monte Carlo of the balls): their creases were fields of equal
  dark specks from 40 km and from cruise height. Only in a sheet
  (`1 - form`), not in the record's smooth. (As the balls themselves, half-spheres on a floor, the largest
  read as a flat pancake a km wide from 3 km, and the floor between
  them as broad soft hollows. A power over 1.5 on a narrower dome made
  mesas: flat tops with cliffs. A second read drawn out along the wind,
  for rows, drew streaks towards the horizon from cruise height.)
  The dip only lowers the field, so it is worked out only where the
  sheet may hold cloud without it (elsewhere the place is outside either
  way): where its field is over 0, or under it by no more than the knobs
  that the fine noise raises where the form is high (`0.2 * CF_KNOB *
  form`, the margin of `cloudField`'s own gate). It is read only where it
  does not fade to its mean. The early way
  out (`tTop`) is lower by the least dip, its mean from afar, where no
  heap stands. In clear air between the top without the dip and the
  sunk top the march takes longer steps (see the march). Counted per
  pixel in the overcast view of `d3dperf` (1920 x 1080, the second
  stage), the dip read at every place under the bound took a read of
  `uHeads` at 14.3 of the 19.5 reads of the field, mostly in clear air
  over the top, and the sunk top 1.7 more reads with the whole shape
  worked out; the low clouds' two stages took 45 % longer on GL and the
  frame a third longer on Direct3D 11. Now 7.1 reads of `uHeads`, and
  a few more whole shapes than before the domes (13.2 against 12.6);
  the two stages take about a fifth longer than without the domes on GL.
- **The fine noise** (`cloudField`): `uNoise` again, 7 times finer
  (`DETAIL`: Worley cells of 285, 143 and 71 m), read at the pixel's own
  mip level (from far, cells of a few pixels thin the cloud evenly and do
  not speckle it), at a place moved by the base shape's noise (`CF_SWIRL`,
  in place of the talks' curl noise), and 8 times finer again near the
  eye (`Q_MICRO`). Low in a cloud the cells' middles go (wisps); from 5 to
  30 % of the depth up, their seams (billows).
  - A sheet is eroded: a remap that takes up to `CF_ERODE` = 0.5 of
    density, the thin places first, less half of `CF_CUT`, and what is
    left is twice as dense (half a heap's sharpness). Reads without the
    fine noise (the light's long steps, the depth maps) take its mean,
    0.45: with none taken, the map of the clouds' shadow held a sheet's top
    some 50 m over the top drawn, and with the sun at 3 degrees no crest
    of a deck was lit. The fine noise is not read where a sheet is dense
    whatever it takes (over 0.6 of density: it was half the cost of the
    clouds' pass).
  - A heap is carved about its surface, by the fine noise and half by the
    base shape's own cells of 1 km and 500 m: `CF_KNOB` = 0.8 of density
    times the noise less 0.2 (heads stand out where it is lower, creases
    go in elsewhere; reads without the fine noise take its mean, 0.54).
    Less `CF_CUT` = 0.1 (the thinnest of it, specks smaller than a step,
    was a grain round a tower, and thin fragments grey ghosts), and what
    is left is `CF_SHARP` = 4 times as dense, up to 1: a hard, knobbly
    outline, dense right behind the surface. Where a pixel is wider than
    that edge, only as sharp as a pixel and a half, for the view's own
    reads; the light's take the full sharpness (thinner, they let the sun
    through a heap, which glowed evenly from behind). On heaps the small
    cells of the fine noise weigh more (0.4, 0.33, 0.27), and the read 8
    times finer twice as much: grain down to some 10 m near the eye.
- **Near the eye** the base shape's reads (`uNoise` and the heads of
  `uHeads`) move by up to half a texel each frame (`shake`), 30 % of that
  from 300 m on, where a pixel is finer than about 1 m (within some
  hundreds of metres of the eye): through the GPU's filter the noise bends
  where its texels meet, every 62 m, and from inside a cloud's fringe the
  fog showed flat grey polygons with straight edges; the mean over the
  frames is the read smoothed over a texel. Each pixel's shake starts
  where a hash of the pixel says, and steps each frame by the fractions of
  the golden ratio, the silver ratio and root 3, which spread any run of a
  pixel's frames evenly along each axis and over the cube (Roberts's R3
  sequence did as well over the cube, but its step of 0.67, near 2/3, left
  gaps along one axis in 39 frames). Within a frame the shake is noise
  from pixel to pixel; over the frames of a still each pixel's mean comes
  out nearer the smoothed read than with draws apart. Until #206 each
  pixel drew a new shake each frame (a hash): within some 100 m of the eye
  a cloud then changed from pixel to pixel by as much as from cloud to sea,
  and the mean of the 39 frames at rest kept a spray of light and dark dots
  over the thin part of a cloud just under the eye (the `near-veil-*`
  entries of `tools/look.json`: the fine contrast 3.4 and 4.2 before, 2.2
  and 2.7 after; the clear sea alone 2.0). One shake for every pixel of a
  frame settled finer at rest (1.7 and 2.2), but in flight, where the mean
  holds some ten frames, each frame moved the whole near cloud at once: it
  brightened and darkened patch by patch, with blocky sprays, and the
  change from frame to frame over 8 pixels and more was up to 50 times
  main's (at 50 km/h); per pixel it is main's. Starts with little coarse
  content (interleaved gradient noise, the R2 dither) settled no finer
  than the hash (2.3 and 2.9). Read as its mean in one frame instead (a
  quadratic B-spline, in eight reads), it came out at 1.6 and 2.1, but the
  frame took 1.13 to 1.3 times main's on Direct3D 11 in views far from any
  cloud (`overcast`, `default`), whether the reads were written out, in a
  loop, or behind a bound the compiler cannot know.
- **The base**: `min` with the field of a flat floor at the level, 8 per
  km: only the lowest 60 m count as a base (`fb`, for the light under a
  deck).
- **The extinction** (`cloudExtinction`): `SIGMA` = 90 per km times the
  density over `CF_FULL` = 0.18 (at most 1), times the water for the
  height over the base (in km) raised to the power 2/3. In a dry sheet
  the lower bound rises from 0.07 to 0.37 over the first 90 m and then
  stays at 0.37. This spreads the loss of contrast on entering the cloud
  over more of the climb and leaves about the same optical depth through
  a full column. As `uWet` rises to 1, the bound blends back to a constant
  0.3. The upper bound is 1.2. A heap takes 1.6 times the height term,
  clamped to 0.6 to 1.2.

**Heaps** (cumulus). Where the layer's `form` is 1 and no tower stands
(cloud up to about 0.5), the low clouds are heaps with a shape of their
own inside the same field; the base shape and the carving above are then
the towers' and the forming sheet's only. (Until #113 a heap was the base
shape thresholded: because the density rises fast upwards and slowly
sideways, the carving moved a top by tens of metres and a side by hundreds:
wide low rafts with frayed edges and nearly flat tops, in an even sprinkle
seen from far above.)

- **Where**: the slider says how many heaps there are (`fair`, 0.63 +
  0.44 `uCloud`), and the weather map where. A mask of clusters
  (`cloudLayer`: `lane`, `core`) is the map's amount read over 3 km and
  more (mip 3.5), less 0.6 of its largest systems (mip 6.5), elsewhere on
  the map (so that the place where the page opens has heaps about it).
  Where little air rises the lanes open further in the shallow parts of
  the layer and narrow along streaks of wind. Add 0.13 of the depth
  channel and 0.07 of the gust channel at the place (both relative to
  0.5), less 0.01. This correction fades to zero as the rise channel
  at mip 6.5 goes from 0.01 to 0.025, the same ramp that lets towers
  grow. Varying the mask in the updraughts too broke up the foreground
  heap in the view of a tower at 3 km. The layer reads all three channels
  already.
  Where the sum is under a mark (`CF_MESO`: 0.54 with few clouds, 0.52 from half on,
  eased over 0.05 either way) the discs' thresholds are `CF_LANE` = 0.4
  higher and there are no heaps: clusters, streets and the walls of open
  cells, with clear lanes between. The map's amount at 1 km (`gather`)
  moves the thresholds too (`CF_GATHER`).
- **Discs**: Worley cells of 4 km and 2 km (the noise's G and B, cells
  of 2 km and 1 km, read at half their frequency) and of 500 m (A, at its
  own), read at one level (a cut through balls: discs of many sizes) and
  smoothed: the large ones at mip 2 to 2.5 (texels of 500 m), the small
  ones as much as the noise's 2 km cells at mip 1.5 to 2.5 (smoother,
  their smaller cells stood as columns; smoother still, from afar or in
  the depth maps, the discs melted away): two reads. (The large discs at
  mip 0.5 to 1.5: the filter made each texel of 180 m a sloped flat face
  of a dome 2 km tall, and each thin fringe of the field over its
  threshold a wall, slabs and blades under the heads. At mip 2 the faces
  are 500 m wide and the heads hide them.) A disc is where its
  channel is over the threshold `CF_DISC` - `CF_DISC_AM` `fair` -
  `CF_GATHER` `gather`, `CF_DISC` (1.02, 1.05, 1.05), at least
  `CF_DISC_MIN` (0.52, 0.58, 0.52): discs
  merge into one body only so far. The large discs' least lies over the
  level of the field's saddles between two cells, so each large heap is
  one cell's, some 4 km wide at most. So straight
  down from 11 km at half cover (pooled over nine places) the heaps have
  area-weighted chords of some 1.2 km at the median and 2.9 km at nine
  tenths, the largest 4.3 km, and many small ones between them (by count about `D^-2`), as the
  photographs of trade cumulus from orbit (0.84 and 1.6 km, 2.7 and
  4.1 km). (With cells of 2 km, 1 km and 500 m, the largest heaps were
  some 2 km wide: 0.54 and 1.4 km, cut by the heads, and 0.9 and 1.6 km
  without them. With a least of 0.46 to 0.56, under the saddles, the large
  discs ran together into masses of 5 to 16 km: from 0.3 km one flat dark
  base over half the sky. At 0.42,
  with a core that pulled the largest discs' threshold down by 0.12, the
  heaps in a cluster's core merged into dark masses that filled half the
  sky from 0.3 km.)
- **A dome over each disc**: half an ellipsoid round its cell's middle,
  as wide as the widest disc the threshold lets the cell have (`rmax`: the
  field reaches `CF_PEAK` = 0.8 at most, and its first octave, `CF_FBM` =
  0.625 of it, falls by `CF_SLOPE` per km from the middle), and `CF_TALL`
  = 1.2 of that high, less where `rmax` is under 1.5 km (in step with it)
  and 2.3 km at most (`hcap`: less where a lifted base leaves less room
  under the shell's top, `CT`, for the dome and its heads; else the shell
  cut the tallest flat); never lower than the layer lets a whole cell's be
  (`CF_DOME` = 1 of the layer's depth for the 4 km cells, `CF_SIZES` =
  0.65 of that for the 2 km cells). The 500 m cells' domes have no such
  floor: some 0.1 km high. (At 0.4 of the layer's depth, a cell whose
  field just passed its threshold had a disc of some 70 m under a dome
  sized for 0.7 km and 0.6 km high: a thin slice of the ellipsoid's wall,
  a needle 0.3 km tall, dark against a low sun.) A disc that is a cut through the
  side of its cell's ball is a lower dome on the same ellipsoid, so a heap
  of 1 km and one of 4 km stand alike, some half their width, highest in
  the middle; the tallest, 2 to 2.5 km with their heads, are as tall as the
  low towers. (Measured against the full cell, which the field never
  reaches, the domes were low flat caps: a heap of 4 km was a raft 0.35 as
  high as wide from 0.3 km; photographs of cumulus show 0.5 to 0.7.) The
  layer's bound over the heaps, `tHeap`, and their sinking into a forming
  sheet, `sink`, count that height. As a distance in km to first order
  (`heapKm`: `(1 - E) E` over the gradient's length, `E` the ellipsoid's
  own measure). Discs that overlap keep their domes, with a cleft
  between; the nearest of the three sizes counts.
  In the 500 m cells a dome can be much wider than it is tall. Far
  outside its disc the distance estimate can then be as small as the
  height above the base. A thin fringe can fill a clear lane. Bound
  the distance from below by the distance to the cylinder enclosing
  the dome. Its radius is the disc radius and its top is level with
  the crown. Above and outside the rim both gaps count.
- **Heads** (`uHeads`, see [Textures made at start](#textures-made-at-start)):
  round heads on jittered lattices, the height of a ball's surface, meeting
  in sharp creases. Before drawing the four sizes into the texture,
  the noise shader shifts each horizontal coordinate by a periodic function of the
  other two. Two passes with 6 and 19 periods across the tile bend the
  large lobes and their rims. Each shear preserves volume and all four
  sizes follow the same displacement. Read three times: heads of 2 km, 1 km, 500 m and 250 m
  with the field without the fine noise (the light sees them), of 285 to
  36 m with it (within mip 1.5), and of 38 to 5 m near the eye. Each moves
  the dome's surface out by `CF_HEAD` km per unit of its height over
  `CF_HEAD0` = 0.36 (about the mean): the large heads, broad masses, 0.6,
  0.45, 0.28 and 0.15 km for those of 2 km to 250 m; the fine heads, each
  half its cell deep, 0.14, 0.085, 0.05 and 0.03 km for those of 285 to
  36 m. Each size carves the crowns of the
  size above it fully and its seams `CF_GATE` = 0.6 as much. A seam goes no
  deeper than `CF_SEAM` = 0.3: it has a floor, which bears the smaller
  heads. The two largest sizes' seams go in by half the dome's height here
  at most (no pit through a heap), and all the seams together, eased in,
  by no more than `CF_SEAMS` = 0.25 km and 0.45 of the dome's height over
  the place: the heads are relief, a few hundred metres deep, on one
  cloud, deepest in its middle, and cut only its rim and its thinnest
  parts, so its outline stays ragged. (With no such floor the seams of the heads of 1 km to
  250 m went in up to 0.9 km together and cut every dome into lumps of
  0.3 to 0.6 km: from 11 km, grains of one size. With 0.1 km and 0.3 of
  the height, a large heap's rim and its low parts were smooth: a raft
  with a soft rounded rim from 3 km, a lens from below.) They grow in over
  the lowest 0.4 of the heap's height. Each size of heads is as large as
  the heap lets it fit: whole where `CF_FIT_W` = 2/3 of the widest disc
  its cell may have (`rmax`) is at least the head's size, none where under
  half that. So a small heap keeps knobbly heads of its own size, and a
  heap of 4 km bears the heads of 2 km. Where domes meet, the width
  that sets the head size and the height that limits the seams are
  weighted means. For each dome within `CF_JOIN` (200 m) of the nearest,
  the weight is the square of the remaining distance to that cutoff.
  `CF_BRIM` (0.05) eases in the height at the edge of a disc. Using
  only the nearest dome made the displacement jump at the join. These
  jumps showed through the thin rim as cracks, plates and an arch.
  (Fitted by the dome's height over
  the place, the large heads shrank on a large heap's flat rim, and a tall
  heap needed them larger again by its height: soft walls with small
  lumps.)
  Outwards, the large heads together are eased to `heapOut`, by the
  tallest dome at the place: 0.28 km on a heap under 0.8 km (as before
  the tall heaps), up to 0.4 km (`CF_OUT` - `CF_FINE_OUT`, 0.6 and 0.2 km)
  on one of 2 km; the fine heads are added after that, never cut: they
  stay on every crown. The march reads the heads within `heapOut` and the
  fine heads' share (`heapReach`) of a dome: over low heaps a thinner
  shell. No head
  stands out farther than it is high over the base (a heap widens upwards
  from its base; no head hangs free beside it). (The sum of the large
  heads, cut 0.28 km out of a dome 2 km tall, left the dome's own shell
  moved out, its facets kept and the fine heads erased: a smooth waxen
  mass from 4 km, the share of smooth patches on it 0.27, against 0.01 on
  heaps half as tall. Uneased, the large heads were marshmallows. As
  cones, the Worley cells of the noise, heads were soft lobes. Clamped all
  together, the seams' floor was the dome itself, smooth wherever two
  large seams met.)
  Over the upward side of a dome the heads are read up to 50 m higher,
  so that a crown over a thin neck comes down onto its cloud. The shift
  grows from zero on the dome to its full extent 250 m outside it. From
  100 m out the heads also lose the distance the crown came nearer the
  dome, or it would swell. The inverse of the outward easing gives the
  amount to take off before easing. The heads still fit inside `heapOut`.
  In the neck, 20 to 240 m out, the 500 m and 250 m heads cut up to
  half as deep as before. The effect fades out on steep flanks, small
  heaps and towers. These distances are empirical. They help seat a
  crown on its dome. Other loose puffs remain.
- **Small heaps and loose pieces** (`RAG_*`). On a thin dome, two
  hollows between heads can meet. A row of separate round heads survives
  where a single heap should be. To see how small a heap is here, read
  the noise that made the discs again, smoothed over 2 and 1 km. The
  margin over each threshold at this place counts, since even a large
  disc can end in a narrow tip. Take the same shares of the nearby domes
  as for the heads. Where a tower takes over, the change fades away.
  Two ranges of that margin control the shape.
  - At a narrow place (`RAG_LITTLE`), stretched noise shapes the
    surface. Keep the depth of the seams to preserve the dark hollows.
    The further it stands outside the dome the less it can add, down to
    nothing at 250 m. It can always cut in.
  - On a smaller piece (`RAG_SIZE`, `heapRag`), that noise takes over
    from the large heads. It changes faster upwards than across, slants
    with height and bends round the dome with the depth in it
    (`ragPlace`). It lowers the highest parts by up to 100 m. Finer
    noise at the same slant frays the outline. Outside the surface of
    the larger heads, new growth from fine heads tapers off from 20 to
    120 m (`RAG_CRUMB`).
- **The base** is level, at the layer's `level`, and not smooth: the seams
  reach up into it by up to `CF_RAG` = 80 m, eased in and out (cut off at
  that, the hollows had flat roofs with hard edges: angular patches from
  below; as a plane, a large heap's base was a featureless slab).
- **The density** rises from the surface over `CF_EDGE` = 0.25 km, times
  `CF_SHARP` as the towers' does. Outside the heads' reach the field falls
  twice as fast as the distance (the march strides by it).
- **The rim of a loose piece.** The rising head of a broad heap
  keeps a sharp edge. Dry air mixes into its lower flanks and the
  pieces outside the dome. To see where that happens, look at the
  height over the base and the depth inside the large heads. Small
  pieces lose up to 1 km of the height term (`heapRag`).
  - Move this part of the surface out by up to 80 m, easing in
    over the first 300 m of height. The pieces stay connected.
    Over the outer 75 m water comes in with the square of the
    depth. The fine noise of the shreds breaks up that transition.
    The density returns to the full slope near the inner edge.
  - The extra width falls away between 1.5 and 5.5 km from the
    viewer. Distant scraps keep their shape. Carrying the thin part
    out to the horizon made many more rays search for cloud.
  - At short steps in a heap, allow the march in a faint fringe to
    advance a full step up to an optical depth of 0.12. In the air
    beside it the minimum step can grow by a factor of 1.42. Fade
    that allowance as the ordinary step grows from 14 to 44 m.
    The nearest mapped cloud still limits the step in air.
- **With sheets and towers**: a union (`max` of the fields). The sheet's
  shape (with main's old heaps' share) is held back where the form is near
  1 (`keep`: 1 below `form` 0.6, 0 at 1). From a slider of 0.575 to 0.75
  (`turn`, eased in from 0.5 and out to 0.8) it comes back sooner: 0.88 of
  it by `form` 0.92, the rest slowly over a form of 0.92 to 0.4 (a slider
  of 0.575 to 0.7 at a mean region), and the heaps sink into the layer by
  the square of `1 - form` only as that rest comes (and twice as fast
  where a tower stands). So the heaps grow and merge and the sheet forms
  among them: the cover straight down from 11 km rises steadily, by 0.09
  at most for each 0.025 of the slider (main: 0.07 at most), where the shape that
  came back over a form of 1 to 0.6 alone covered the sea within 0.05 of
  the slider (a rise of 0.35), after the heaps had sunk. At 0.5 and 0.8
  `turn` is 0, and all is as before: the form there also follows the
  region, and from 40 km some places have a form of 0.8 at 0.5. The sheet's erosion and
  the towers' carving read their own field (`co`): read from the union, a
  heap kept a smooth dome 90 m under its surface, which showed wherever a
  seam between heads went deeper.
- **The map of the tops** takes the heaps' own domes within the heads'
  reach of each place, not the layer's bound.
- **Towers** (towering cumulus) are models, not noise: noise gives lumps,
  and a taller dome is a bullet, where a tower is a broad foot, shoulders
  and stacked turrets (after the modelled clouds of Guerrilla's Nubis
  talks, 2022 and 2023; the models here are made at start, not drawn by
  hand).
  - *The models* (`towerLobes` in the JS, `uTower`, see [Textures made at
    start](#textures-made-at-start)): `TW_N` = 6, each a union of 140 to
    180 balls from a seeded generator: a broad mass that narrows upwards.
    The tower's own pile (half as wide as the tower is high at its foot,
    0.7 to 0.85 of that at its top), three shoulders round it that reach
    0.55 to 0.85 of its height, and four or five lower piles round those,
    of 0.22 to 0.48 of its height. Each pile is a core along an axis that
    bends, lobes of a third to a half of its width standing out of its
    sides in a spiral, and a crown of a few domes of unlike heights; each
    overlaps the tower's or a shoulder's, so the mass is one, with clefts
    (set apart, they stood as a row of columns). One lobe joins their
    feet, and a skirt of 6 to 9 low domes round them makes the foot wider
    still. So the whole is about as wide as high at half its height (0.8
    to 1.2, by the way it is seen) and keeps its lobes at every height.
    (With two shoulders and a skirt of a third of its height the mass was
    half as wide as high, a column among the heaps from 11 km; with low
    shoulders and a top as wide as its foot, a stalk with a head.) The
    texture holds how far inside the nearest lobe a place is (-0.25 to
    0.07 of the box's side as 0 to 1): where two lobes meet, a sharp
    cleft. A lobe whose middle is in the lowest seventh of the tower goes
    straight down from its middle, so the foot is as wide at the base as
    just over it. The top is at `TW_TOP` = 0.45 of the box, the widest
    reach 0.4 of the side from the middle axis at most (a model that
    reaches farther is drawn again).
  - *Where*: one tower at most in each cell of `TW_CELL` = 16 km of the
    weather map. The cell's hash gives its place (anywhere in the middle
    half of the cell), its turn and its height (`TW_HEIGHT`: 1.2 to 3.7 km,
    by the square of a hash, so many low and few tall); the model
    follows from the cell's place (`(x + 3 z) mod 6`: no two cells that
    touch hold the same one). Every third cell along x and along z holds
    none (`(x + 2 z) mod 3 = 1`), so that no three stand in a row. The others
    hold one as far as the air rises at the tower's place (A at mip 4 over
    `TW_RISE` = 0.03 to 0.16, with a share of the hash, `TW_CHANCE` =
    0.36) and the layer lets it (`tower`): a tower that grows less is a
    smaller whole tower, foot and shoulders and all. (With a share of
    0.12 one stood in nearly every cell where the air rose, all of one
    build: on the horizon at dusk, a row of teeth. In cells of 8 km with the tower
    within 0.8 km of the middle, towers in neighbouring cells stood in a
    row, 8 km apart.)
  - *In the field*: the tower leans as the heaps do, and its distance
    (`towerKm`) is joined to the nearest dome's by a `max`: so it has the
    heaps' flat base, their density at the surface and their light. Its
    heads are the heaps' but smaller (`TW_HEAD`: none of 2 km, 0.35, 0.6
    and 0.8 of the next three; `TW_SMALL` = 0.4 of the finer ones), the
    large ones eased out to two thirds of `TW_OUT` = 0.13 km and the fine
    ones added after (out as far as the heaps' large heads, they were cut
    loose, crumbs beside the outline), and their seams go in 80 m at most
    (`TW_SEAM`): the model holds the forms of a km and of half a km.
    Within 150 m of where a dome and the tower meet the two kinds of
    heads blend. Outside the model's bounds (a cylinder about its box, up
    to its top) the field says no nearer than those bounds; inside them
    the layer's early way out is not taken, and the map of the tops holds
    the tower's top.
  - *Round its foot* the heaps gather: within `TW_FOOT` = 1.4 km of the
    tower's middle the thresholds of the 4 km and 2 km discs are 0.14
    lower, less and less out to 3.1 km, and no lane is clear there.
  - *Cost*: the cell's hash and the read of its air are made at every read
    of the field where the layer lets towers grow; the model is read
    inside its bounds only.
- **The light** is the heaps' as any cloud's (below). The deck's light
  from below (`basal`) goes by the sheet's base only: it is a slab's, and a
  heap is as wide as deep and loses light by its sides. (Lit so, a heap's
  base was a bright patch with the column map's texels in it.) A heap's
  base is as light as the heap is narrow: no term of its own. The deck's
  light also fades out as the layer's form (`formAt`, read where the light
  is worked out) goes from 0.5 to 0.7, by the form and not by the heaps'
  share there: where the form is that of heaps, a piece of sheet whose
  base was whole took it, and from 0.3 km such pieces hung under the
  heaps as flat pale patches with clean outlines, like holes cut out of
  paper (#197). At the same depth over a base, the deck's light is 2 to 8
  times the heaps' from the sun and 1 to 4 times from the sky, so a third
  of it is enough to show: faded out by 0.9, the patches stayed at cloud
  0.65, whose form is 0.7 to 0.8. Where `basal` fades so, so does the
  depth of a flat sheet towards the light (`slabbed`, below): those bases
  are lit as the heaps'.

**The march** (`clouds`) runs from where the ray enters the shell (`ta`) to
where it leaves it (`tb`). A ray that goes on to the sea leaves it at the
cloud base; from under the base, such a ray has no clouds. Up to 40 km
the march ends 600 km from the eye at the latest (the middle clouds' 400
km), as tuned: the farthest rays reach further (a ray just over the
horizon leaves the tops 626 km off at 11 km, 967 at 40), but there the
clouds are lost in the haze along the horizon (without the limit, stills
at 11 and 20 km differ by at most 3 and 4 levels, at 40 km by 19 and, with
the middle clouds, 59). From 40 to 100 km the limit goes over to the
farthest a ray can meet the layer's top, past the limb (`marchReach`; 2540
km from 400 km): before, from 400 km the low clouds filled only a disc of
436 km under the eye, where the horizon is 2290 km off, and the middle
clouds one of some 60 km. The far clouds take no more steps than the near
ones did: the steps grow with the distance to fit the march's budget over
the whole plan (below), and the noise is read at a level of detail that
grows with them.

- The steps grow with the distance: `ds = max(DS_NEAR, t * min(DS_REL *
  (1 + t / L), rel))`, with `DS_NEAR` = 8 m and `DS_REL` = 0.0045 (the
  steps were 20 m up to 4.4 km). Strides through clear air use
  `dsAir = max(DS_MIN, ds)` with `DS_MIN` = 20 m. Under a base, where
  the field has no fine noise, the shortest step is a fraction of that
  same length. Steps of 3 m looked the same and cost half as much again. On a
  long path the march must end within its budget (`COARSE * 80` steps'
  worth), all of it for the part beyond the knee (`DS_MIN / DS_REL`, 4.4
  km), wherever the ray enters the shell. The budget used to pay for the
  part before the knee too: once the eye came within about 6 km of the
  tops (below some 6.5 km, looking down 20 degrees), that part ate it,
  the steps beyond grew up to three times longer and the noise read with
  them was smoothed as much, so the clouds went soft between 6.5 and
  5.2 km of altitude. `CLOUD_STEPS` pays for the near part. `rel` is the one rate for the whole ray that does so; `L` the
  distance past which steps of `DS_REL * t` grow by `1 + t / L` and do so
  too (the sum of `dt / ds` from `max(ta, DS_MIN / DS_REL)` to the end has
  a closed form). The lesser of the two keeps the steps fine near the eye
  and as before far off. With `rel` alone, clouds 2 to 5 km off were
  marched in steps of 100 to 200 m on rays that end far away, and their
  edges came out as thin dark squiggles and a hatch. At most
  `CLOUD_STEPS` = 400 steps, and the march stops when less than 1 % gets
  through (320 ran out on a few rays along the horizon under a deck once
  the near part no longer took from the budget). With 160, rays that pass under a deck towards the horizon ran
  out of steps before they met it, and the sky behind showed as a thin
  pale-blue line.
- A ray that skims the tops of clouds can spend all its steps
  (`CLOUD_STEPS`: 400 at `max`, 333 at `high`, 133 at `mid`, 100 at `low`)
  in clear air near their surface. When all nine rays of the first stage
  round a pixel do this, the second stage skips the cloud: a band of sea
  cut through a heap (the `heap-gap-low-1.8km` view in `tools/look.json`),
  and a closed deck seen from up to some 600 m over its tops stopped short
  of the horizon, with square corners (`deck-reaches-horizon-1.5km`). In
  clear air both stages raise their minimum step from `FINE * dsIn` to
  `COARSE * dsAir` with a smooth step from 40 to 60% of that budget.
  A long stride from clear air into a cloud still steps back. A stride can
  miss a thin fringe. Against a march with four times the steps, no more
  than 0.004% of the pixels just over the deck differ by over 25 levels at
  `max` (1.8% before).
- Seen from far above, the steps are no longer than `DS_UP` = 0.4 km of
  height (`upStep`, from the ray's slope where it enters the shell): from
  400 km, 45 degrees down, steps of a share of the distance were 2.5 km
  long and crossed a deck of some hundreds of metres in one or two,
  landing in it or not by the jitter, so the deck was a grey, see-through,
  grainy sheet (the same with 300 frames; with steps four times shorter, a
  smooth white sheet). It goes over with the eye's height from 40 to
  100 km (`orbitShare`), so that up to 40 km the steps are as before on
  every level of quality (`DS_REL` grows with `Q_MARCH`: on `low` a cap
  alone bit from some 27 km of distance on, and the steps over a deck
  39 km down were 35 % shorter). From orbit at `max` it bites where the
  clouds are more than some 90 km below the eye (`DS_UP / DS_REL`),
  continuous in the distance. On the levels with longer steps the cap
  grows as the square root of `Q_MARCH` (0.8 km on `low`, 0.69 on `mid`):
  a deck from 400 km is still a smooth sheet there, where 1.6 km on `low`
  (as `Q_MARCH` itself) was grainy and see-through again; with 0.4 km the
  frame on `low` took 1.14 ms on GL against 0.81. It
  caps the step's share of the distance (`rel`) at `upStep` over the
  distance where the ray enters the shell, once a ray: through the shell
  the distance grows by a few km of some hundreds. (As a cap on each step
  the picture was the same, but the frame over a deck at 0.5 km took 1.15x
  as long on Direct3D 11.)
- With the eye inside the clouds' layer, the march reads the field within
  a third of a fine step of the eye, and only its first stride through
  clear air is a random share of a whole one. It used to start at that
  share, up to 60 m out: of two neighbouring rays in a thin mist, one
  landed past it and saw clear sky, the other landed in it, stepped back
  and drew it, so that the mist broke into dots in flight
  (`fog-veil-grain-1.2km-flown` in `tools/look.json`) and came out too
  thin at rest. The march passes its mean distance (`tBar`) to the
  scene unchanged. Varying it at random to hide bands in the moving
  picture made the light inside a cloud break into dots. The mean over
  frames now deals with those bands at the edge of the picture.
- The plan must not jump where the end of the ray does: a ray that meets
  the sea is planned as if the sea were a mirror and the ray went on up to
  `CT`. So a cloud in front of the horizon looks the same above and below
  it.
- In clear air the field tells roughly how far the next surface is: steps
  of `0.6 * |f|`, between `FINE * ds` and `COARSE * dsAir`. A long stride
  that lands inside a cloud steps back, and the next three steps in clear
  air are at most `ds`, so edges come out crisp.
  Just below the base the ray can use up all its steps (100 on Low,
  133 on Mid) in clear air while the base stays a few metres overhead.
  On those two settings, up to `ORBIT_KM.x`, it can also step up to
  that base at the ray's steepest rise over the stride, allowing for
  a fall of 20 m per km in the base and up to 10 m of fine noise
  below a heap. The same limit of `COARSE * dsAir` and the same
  step back apply. From orbit the base can be steeper where the
  weather map turns.
  Under a sheet's top as it
  stands without its domes but over the top sunk between them
  (`sheetGap`, how far over it, from the profile solved for the field's
  0), a ray going down steps 0.5 to 0.8 of the way down to the sunk top
  (less a share new for each pixel and frame, as over the tops): the
  field there is the sheet's density, near 0, and the march crept through
  that band at `FINE * ds`. Only for rays going down by more than 0.05
  to 0.1 (faded in; a grazing ray goes far sideways in such a stride and
  may cut a crown there), and not where heaps or towers stand in the
  sheet (`heapMix`): the stride does not see them, and it cut the heads
  off a heap standing into a gap. (Steps no finer than `1.5 ds` there
  besides went into the deck without stepping back where `ds` is long:
  from 40 km, a field of dark specks.)
- Inside a cloud take the larger of `2 * f` and `FINE * dsIn`.
  The usual upper limit is `dsIn`, which grows to `dsAir` at a
  smooth base. Where little light gets through, or a step takes less
  than a seventh of it, the limit can also grow to `dsAir`.
  Near the eye cap the result at the larger of `ds` and 5% of the
  distance. On Max this resolves the first 160 m in steps of at most
  8 m and lets them grow to 20 m at 400 m.
- Count the full step once. Stepping back over a length already
  integrated can hide the sea too early. Near the eye on Max, a 20 m
  step followed by a return to 8 m used to count 12 m of the same
  cloud twice.
- A grazing ray can also use up its budget in a thin fringe. It then
  leaves dark dots along a bright opening at the base of a deck. Over
  the same 40 to 60% of the budget as in air, raise the minimum step
  towards `COARSE * dsAir`. Limit that increase to a step of optical
  depth 0.12, about 11% of the incident light lost. Loose edges of
  nearby heaps already have a minimum step towards `ds` with this
  same limit.
- The detail of the noise read (`lod`) follows the pixel's footprint at
  that distance, or a fifth of the step if that is larger. On `low`,
  looking down on a nearby deck, the first stage uses a tenth. It also
  halves the part of the first step towards the light set by the view
  step (from 0.6 to 0.3 of it). With the wider filter the folds ran
  together, and with the longer steps the gaps between them went dark.
  The change fades in as the layer goes from heaps to sheet, and out
  towards the horizon. It also fades out as the original spacing
  towards the light at entry grows from 90 to 135 m. Far above the
  deck, finer reads made spots.
- On `low` the first stage also takes shorter steps in cloud when
  looking down at a deck. This brings out the lit faces between dark
  hollows. Leave the stride in clear air alone. On hitting cloud, cut
  `ds` by up to 70 % before deciding how far to walk back. Return to
  the usual length between 15 and 50 % of the step budget. Limit the
  view step used to set the spacing towards the light to 50 m before
  applying its share and the usual lower bound.
  Both changes fade in as the downward component of the ray goes
  from 0.1 to 0.3. Shortening the stride on shallower rays too left
  holes in the deck seen from 2.3 km. They also fade in with cover
  as above, and out as the view step at entry grows from 450 to
  800 m. At orbital heights the deck keeps its old spacing.
- From far above, the reads of a heap's shape (its heads large and small,
  the sharpness of its edge) keep a level of detail: no coarser than
  `HEAP_LOD` = -2.4, as finely as from 11 km at 720 lines, and the mean
  over frames takes a pixel's share of each heap, as a camera does. Read
  at the pixel's own level, a heap's heads were smoothed to their mean
  from some 15 km up and its edge was softer: the same ground had 26 to
  28 % less cloud from 40 km than from 11 km, 9 to 11 % with the hold.
  The sheets' domes keep the pixel's level: held so fine, they speckled a
  deck from 40 km. The large heads' read is never finer than level 0, so
  the hold changes it only where the pixel's own level is over 0 (from
  some 50 km straight down at 720 lines); the discs' read is never finer
  than 1.5, which a held pixel reaches only on pictures of under some 470
  lines. The light's reads near the surface (steps of 30 and 90 m) take
  the held level too, finer than their steps.
  - **Where it begins**: by the pixel's footprint over the height the ray
    looks down (0.8 of its footprint where the ray enters the layer,
    times the cosine of the ray to the vertical there), from 9 to 40 m
    (`HEAP_HOLD.xy`). From 11 km at 720 lines that is some 8 m at every
    distance, so the views from aircraft heights read as before. It
    depends on the size of the picture: straight down it comes in from
    some 12 to 35 km up at 720 lines, 18 to 52 km at 1080, and from 35 km
    on at 2160 lines, where the pixel's own level is finer. So from 40 km
    straight down the same ground has 23 % more cloud than main at 720
    lines, 13 % at 1080 and 1 % at 2160.
  - **Where it ends**: by the march's finest step in a cloud (`FINE` of
    the step where the ray enters the layer), from 90 to 135 m
    (`HEAP_HOLD.zw`), two thirds to nine tenths of the largest fine heads
    (143 m). That is the same at every size of the picture: straight down
    from some 62 to 91 km on `max`, 53 to 76 km on `high`, and 20 to 30 km
    on `mid` and `low`, whose steps are longer; on a ray aslant, nearer
    (the steps grow with the distance). So from 100 km the picture is as
    without the hold. Thirty degrees down from 40 km, the near half of the
    view (pitch -60 to -36) has 19 to 38 % more cloud than without it, the
    hold ends between pitch -36 and -24 (1 to 2 % less there), and above
    that the view is as without it. Straight down from 70 km, the hold
    adds 26 to 42 % within 25 degrees of the nadir and nothing in the
    corners, 35 degrees out: a disc of more cloud, which the turned map's
    1.5 to 2.4 times main's cloud everywhere hides.
  - (Ended by the pixel's own footprint, 80 to 120 m, as at first, the
    hold went on to 100 km at 1080 lines and to 275 km at 2160, and was
    over by 50 km on `low`. On `low`, held from 40 km, its steps of
    0.6 km stepped over more of a heap than the held detail added: 16 %
    less cloud than without it. On `max` from orbit it was no loss: the
    same ground straight down from 100 and 200 km had 0.142 of cloud held,
    at every size, and 0.106 to 0.171 at the pixel's own level, by the
    size of the picture; held, the low clouds' pass took 12 % longer at
    1080 lines.)
- The start is jittered per pixel and per frame
  (`ign(gl_FragCoord.xy + 5.588238 * uPass)`, interleaved gradient noise)
  over a whole stride (`COARSE * dsAir`); the mean over frames removes the
  noise. Jittered over a fine step only, the strides landed in the same
  places frame after frame, and clouds 3 to 5 km off showed ripples.
  With the eye in a cloud, the first stride lands in it and steps back to
  the eye: there the start keeps a jitter over one fine step. It went back
  to the eye itself in every frame, the steps through the fog were the
  same each time, and where the fog thinned out its edge came out as
  flat facets with stepped outlines.
- **Over the tops** (`uTops`): in clear air, the ray also strides as far
  as it surely meets no cloud. For each texel of the weather map, `uTops`
  holds how high the march may meet cloud within 250 m, 500 m, 1 km and 2
  km of it; a ray above those tops strides until it has come down to them
  or gone that far sideways, less a share of a stride new for each pixel
  and frame (landing in the same places, the steps after it drew
  ripples). The tops are the layer's own bound (see the amount, above),
  found at four
  places in each texel by halving the height between the base and `CT`
  eleven times, 50 m higher, rounded up, then the highest round each.
  Only where the map is read at its own level (`lod` under 2: within some
  100 km), and not again over a stride that met cloud. Above the heaps
  (from 4.6 and 5 km) it saved a third of the march; the picture is the
  same within the noise of the mean (outlines change where steps land).
  Not from orbit where the map is read turned (`mapCells`): there the march
  strides by the field alone.
  (A second map, of how far the nearest tops over four heights stood,
  saved nothing: a heap's bound stands up to 800 m out of it, where its
  bumps may be, so no gap was clear. Radii up to 16 km for far rays did
  not either: some tower within them always stands higher.)
- **The light after the loop.** The march stops at each sample that needs
  the light worked out, and works it out after its loop, then marches on
  (in passes). The pixels that the GPU runs together then work out their
  light together: inside the loop, each pixel that met a cloud at
  another step made the others wait through its light in turn. The same
  picture; the first stage took a third of the time (17.5 to 5.8 ms at
  `alt=2`).
- **Held through the march**: what is worked out before the march stays
  in registers through it, and fewer pixels run at once. The cirrus, the
  phases of the sun and the moon (`main`) and the clouds' own phase terms
  (`p0`, the lobes) are worked out after it or in the light: 0.5 to 0.9 ms
  less in every view, the same picture. (Round 12, rebased on main with
  the night's work, took a third longer for the same reason.)

**Two stages.** Much of the light changes slowly across the picture.
The hero draws the low clouds' pass (`CLOUD_PASS`) twice a frame.
At every quality level, `linkClouds` compiles each stage separately, with
`uStage` set by `CLOUD_STAGE`. This lets the compiler leave out the other
stage's work, including all the reads of the light map in the program
that draws it. The two draws use the same textures and sample positions
as before. In the view from orbit (`CELLS`), both draws use one program
and `uStage` is a uniform.

Stage 0 draws at half the width and height. It marches each ray to the
first cloud it meets and keeps the slow parts of its light there
(`uLightMap`: seven half floats, two to each of four 32-bit integers,
rounded towards zero as the GPU rounds into a target of half floats:
the distance where the ray entered that cloud, the depth towards the
light past its first two steps with the long shadows,
the depth straight up (`above`), how much of the sky the place sees, the
sky's lean towards the sun's side, the depth towards the light over its
first two steps, and over its own steps past those without the map of the
clouds' shadow, `tauN`, and over those of them within 175 m, `tauNn`).
Stage 0 samples light at optical depth one in a sheet. Sampling at the
entry lit the faint fringe and drew dark lines around nearby lobes.
In heaps a fixed depth also left contours in the shade. The sampling
depth now varies uniformly from 0.4 to 1.6 in each pixel and frame.
The range widens as the form rises from 0.5 to 0.7.

Each map stores the light of the first cloud along its ray. A sunlit
shred just in front of a shaded cloud can give its light to the cloud
behind it, leaving a pale line on a flank or in a hollow. In heaps
both stages count short gaps between shreds as part of one cloud.
The maximum gap grows from zero at form 0.7 to the map's depth
tolerance at form 0.92 (`mapNear`, 30 m plus 4% of the entry distance).

Looking down at a sheet, stage 0 also bridges gaps up to that
tolerance, capped at the 70 m scale of the local shading (`DARK_KM`)
so that separate banks stay apart at a distance. The limit fades to
zero as the vertical component of the ray rises from −0.1 to zero and
as the form rises from 0 to 0.5. Stage 1
still lights the shreds separately where it takes its own samples.
Bridging gaps in mixed forms could flatten a sunlit flank near the eye.

If the ray leaves a thin cloud before reaching
the chosen depth, use the mean position of the samples, weighted by
their contribution. At the exit a grazing ray could pick up the light
from the far side of a lobe.

Stage 0 keeps its last four maps, the layers of one texture
(`uLightMap`). Each frame it draws one of them, and its ray of a block of
2 by 2 pixels goes through one of the four, all four in turn
(`uMapShift`: layers 0 to 3, (0, 0), (1, 0), (1, 1), (0, 1)), at a jitter
of the layer's own (`uMapJitter`, Halton (2, 3) of the layer's own count,
so that over its frames each layer's rays cover their pixels evenly).
For each layer the page keeps the camera it was drawn with, where the eye
was, and the frame's size (`uMapCam`, `uMapWay`, `uMapView`); a jump of
the view or a change of the light makes the older layers unread. Stage 1
draws the picture and, at a cloud's light, finds where each layer saw
the place at which its ray enters the cloud (the eye's way since taken
in, as in the shader `mean`), as a frame pixel less this frame's jitter.
It takes the nearest texel of each layer by a tent one pixel wide
either way if that ray entered the cloud at the same distance from
its own eye (within `mapNear`, 4 % plus 30 m, a bilateral upsampling after Kopf
et al. 2007). In flight that reads the map bilinearly where the
clouds have gone. At rest the four layers give one texel per pixel,
at a quarter of the cost of drawing the whole map each frame.

In half-size frames (Low and Mid) a step every second pixel showed
on cloud edges as the picture settled. Each layer has a jitter of
its own. After eight still frames with the same light, ease the
difference between each layer's jitter and the frame's into its
offset (`uMapShift`) over `SETTLE` frames. The tent then follows
the sample within its pixel. Its weights can sum to more or less
than one. The new layer keeps its integer offset (`uMapNewShift`)
for drawing and for the separate soft read, which already accounts
for both jitters.

The values kept are of places on the cloud (the depths towards the
light and up, the sky the place sees); only the distance is the eye's,
and it is checked against the place's distance from that layer's eye.
The tent gives `tauF`, the crisp shadows of the small billows, which
carry the light's detail, and the depths up and towards the clouds'
shadow (`above`, `tauN`, `tauNn`). The depth towards the light past the
billows (`tauCM`) and the sky the place sees (`sky`, `skyLean`) are the
plain mean of the four layers' nearest texels that met the cloud (a box
of 2 by 2 pixels, `Box` in the shader; where less than `MAP_HELD` of it
met, on the tent's scale, the tent's values make up the rest): they
change little from pixel to pixel, and from one texel alone, a sample a
pixel every fourth frame, they left a grain of single pixels in the
shade of a tower. Where a pixel is 15 to 30 m wide at the cloud
(`0.8 pix tE`) and wider, `tauF` too goes over to the box by degrees:
there the billows are under a pixel, and their shadows read a pixel
apiece were a fixed sand over the overcast seen from 40 km (no fewer
specks after 128 frames) and a grain on the heaps seen from cruise. In
motion and at the start, all the values come by degrees from the layer
drawn last, read bilinearly round the pixel where the pixel's ray
crossed that layer's grid, as on main (`uMapSoft`: it rises by 0.5 a
frame while the view moves, to 1, and falls by 0.125 a frame at rest;
after a jump of the view or a change of the light, while fewer than four
layers may be read, at least 1, 2/3 and 1/3 as the first three are
drawn): the mean then
holds a few frames only, and a sample a pixel from every fourth of them
left the flight 1.4 times as noisy as main's. In flight the picture is
then as soft as main's, a little crisper (at 2 to 3.5 pixels 0.18 of the
full-size map's still, main 0.16); at rest it keeps the four layers'
detail.
Where less than `MAP_HELD` (0.5) of that weight met the cloud (after the
view jumped, at outlines the eye's way has uncovered), the layer drawn
last makes up the rest, read round the pixel by bilinear weights. (Until
#80 there was one map, its rays went through the corner between the
four, and stage 1 read it with weights fixed to its pixels: on a deck
seen at a grazing angle its light lay in a pattern two rows high that
stayed on the screen while the clouds moved, the clouds' outlines
stepped in blocks of 2 pixels, and the light of the small billows, three
quarters of its energy at 2 to 3.5 pixels, was lost. The map drawn at the
frame's full size cost 1.3 to 1.5 times the frame on Direct3D 11.) The
cost of keeping four: three more layers, 12 bytes more a frame pixel (44
MB at 2676 by 1378). Stage 1
reads the layers so for any cloud along the ray whose distance matches, not only the
first: a ray that grazes the fringe of a billow and goes on to the one
behind it worked out the second in full, 4 ms of the frame among the
tops. Where none of the last layer's four texels round the pixel did (along outlines), it takes the one of the twelve
texels round those four that matches best (by distance, and by nearness
to the pixel); else it works them out itself, with one direction to the
sky and one column overhead: a few such pixels made whole groups of their
neighbours on the GPU wait. Stage 1 also starts its rays later: the first
stage's rays round a pixel (3 by 3 of them, 6 pixels across) met no cloud
before the nearest that one of them met, so the clear air before it is not
marched again (the ray starts at 95 % of that distance less 30 m, a share
of a stride further for each pixel and frame, but not past that distance);
and where none of them met
any cloud, nor does this ray (a cloud that all of them miss is under 2
pixels wide; a few specks of a pixel or two go, from 11 km). Together
these took a third off the second stage among the heaps and under a deck.
At `low`, `high` and `max` (`Q_GAP`), the ray can also end once it is
clear of the farthest cloud the others met, by a fifth of that distance
and 2 km. One neighbour must have found the air clear beyond it.
A first-stage ray that ran out of steps (`-2`) cannot tell us that.
A ray that met no cloud on its way to the sea (`-1.5`) counts only for
another ray to the sea. A ray going on above the horizon needs one that
went on too (`-1`, see `cloudMiss`). Otherwise the sun can shine through
the foot of a closed deck in a narrow orange line. Rays that slipped past the edge of
a near cloud marched on towards the horizon, up to `CLOUD_STEPS` steps,
and the GPU runs a pixel with its neighbours: a block of 8 by 8 pixels
took as long as its slowest. Counted at `low` on a phone's screen (411 x
781 CSS pixels, November 2026), the most reads of the field in each such
block fell by 18 % in the cruise view and 14 % at 4 km, and next to
nothing under a deck, where every ray meets cloud.
At `high` the same cut took the mean GPU time per frame from 22.36 to
21.23 ms (median of three runs each, RTX 3090 on WSL, 1920 x 1080,
`date=172&time=15&speed=900&res=1&alt=3&cloud=0.5`). The clear ray
is an estimate. A thin cloud in the distance that only the centre ray
meets can lose a few pixels.
The depth away from the light (`tauB`, below) is not among them: stage 1
works it out at its own point. Taken from the first stage, where the ray
entered the cloud at half the size, the shaded sides of near towers were
flat plates of one grey with angular outlines (the light that went into
the mass grows fivefold as `tauB` goes from 0 to 20, so it followed each
head's own value; measured with the terms of the light drawn one by one
on the view `cE8c`). It costs 2.5 to 4.5 ms of the frame at 1440p near the
heaps. Its stray (below) turns by a hash of its own: by the interleaved
gradient noise of the other draws, the mean over the frames kept a
diagonal hatch.
Stage 1 keeps what the scene takes of the clouds (`tBar`, the sun's light
on them, the sky's and its lean, as their bits, and `Tc` as the depth) in
the second layer of `uPasses` (see [The hero's mean over frames](#the-heros-mean-over-frames)).

Inside dense cloud, a patch can pass across the whole view in a few
frames. The mean over time has too few samples to smooth the light.
The scene averages the three light values of stage 1 over a 3 by 3
grid in the low cloud pass. Adjacent rays share light samples, so
the grid takes every second pixel. A neighbour has full weight up to
120 m and 1% transmission. Its weight falls smoothly to zero at 300 m
or 20% transmission. Clear rays have zero weight. The centre always
counts once. These light values already include opacity. Divide their
weighted sum by the weighted sum of the opacities and multiply by the
centre's opacity. Blend that result into the centre according to the
same distance and transmission limits. Each ray keeps its own distance
and transmission, including at the blue opening above the cloud.

**The light** is worked out from optical depths at points inside each
cloud. For a low light behind the eye the return from a lit wall also
takes in the slope of its heads.

- *Where.* Light comes to the eye from the first few metres of a dense
  cloud (a mean free path is 11 m at `SIGMA` = 90 per km). So each cloud
  the ray enters is lit at one point, at a view's optical depth into the
  cloud between 0 and `LIGHT_TAU` = 4.5, drawn per pixel and frame as the
  light seen through the cloud falls off (`e^-tau`, by interleaved gradient
  noise). The samples before the point wait for its light (their weight is
  kept in `pend`). Later samples use the same light. For a thin cloud
  the ray can leave before it reaches the chosen depth. Use the weighted
  mean position in that case, with the same rule for small gaps as
  in the lighting maps above. The mean over the
  frames is the integral of the light through the cloud's first few
  metres, as the eye sees them. (Two strata, 0 to 1.5 and 1.5 to 4.5, each
  with its point, cost 0.6 to 0.8 ms more among the heaps; with one, the
  frames in flight differ from one another no more than before.) A
  cloud seen through others that already hide more than 85 % of what lies
  behind takes their light (it would show little of its own). (The light
  used to be worked out once, on the surface, and held through the cloud:
  made of normals of the field at two sizes and nine factors that each
  dimmed hollows, creases, clefts, the side turned away. Several measured
  the same shade at sizes that had nothing in common, so a 36 m crease went
  as dark as a 2 km cleft, and their product had a long dark tail: as the
  weights went up, heaps were mottled like rock; as they went down, smooth
  like whipped cream. Fourteen rounds of tuning moved between the two.)
- *The depths*, at each point: `tauF`, towards the light over its first two
  steps (from `0.00625 t`, at least `LIGHT_MIN` = 15 m and at most 50 m,
  growing by 1.6), with the fine noise: the crisp shadows of the small
  billows (where a pixel is wider than 10 m, beyond some 12 km at 1440p,
  from the first stage: its billows are many pixels wide there; worked out
  in the second stage everywhere, it cost 0.5 ms in cruise); `tauCM`, past them until the steps have passed 27.8 first steps
  (`reach`; five more steps: growing by 1.6, the last ends at 43 first
  steps, 2.15 km for steps of 50 m; moved
  sideways by up to `PENUMBRA` = 60 m each frame, a third of a turn apart:
  light strays in a cloud, and the shadows soften; the stray grows with
  the depth the light has come through, by 1 + `tau` / `STRAY_TAU` (8), at
  most `STRAY_MAX` = 12 times: light that went far through a cloud comes
  from a wide part of it; every step reads the field at the level of the
  first: read half a level coarser at each step, as until #68, a small
  heap had too little depth towards the light, because the smoothed field
  falls under the cloud's edge where the field itself does not: seen
  towards the sun from 0.3 km, the heaps of `g1` had a median depth
  towards the light of 3.2 where a march of 20 m steps through the field
  finds 6.4, now 5.0, and glowed through; towers did not change, and the
  cost did not change measurably. With the fine noise in the later steps
  too the depth came out at 7, but the shaded sides of towers turned
  mottled), and beyond that the
  map of the clouds' shadow (`cloudShadow`, read where the steps ended:
  it holds the depth along the line of light from that height up; until
  #215 it and the way to it below started at the reach, 27.8 first steps
  on, so the stretch to 43 was counted twice, and the shaded sides of
  towers and heaps under a low sun were 2 to 6 % darker), so that
  heaps shade one another out to tens of km, as with the sun low. With the
  light under 15 degrees it is read one step of the map's heights (275 m)
  farther up the line of light, and that step by degrees less up to 27
  degrees. That lies up to 14 km farther along a light on the horizon
  (5 km at 3 degrees): the way to it is marched in 8 more steps, at about
  the map's own level. (Without them, the cloud on that way was left out,
  the more the lower in each height of the map: lit slabs with flat tops
  across the shaded sides of heaps at dusk.) There the place's line of
  light lies between the map's next two heights above the place, which
  both cross it ahead of the place. Read at the place itself between its
  two heights, which lie kilometres apart along a low light, the depth from
  the one below took in the cloud itself behind the place and drew a band
  across the lit walls of towers for each height of the map (#63). Read
  at the next height above the place alone, the way to it went from a few
  metres to 14 km as the place rose through a height of the map: a small
  heap lit by a light on the horizon was cut at that height, red over a
  straight edge and grey under it. (A few short dashes on towers were
  seen where the place lies just under a height of the map, whose line of
  light still starts inside the same heap; not looked at since); `tauB`,
  away from the light, out to 1.58 km (three steps of 25 m growing by 2,
  out to 175 m, with the fine noise and a sideways stray that grows; the
  rest, with the light more than 27 degrees high, from the map of the
  clouds' shadow, the depth between two places on the line of light, moved
  aside by the stray; with it under 15 degrees three more steps that read
  the field smoothed over 100 to 400 m, as until round 20 of #33, and by
  degrees between: with the light low, the map's heights lie kilometres
  apart along it, and its depth read between them drew bands across the
  sides of heaps, one every 275 m of height): how much of the mass lies behind the place, as the light
  sees it, so that the side of a head turned from the light, with little
  behind it, is grey, as the Monte Carlo has it for small spheres (read
  without the fine noise, the heads were lit as their smooth body: soft
  lobes like cream); `P`, how
  deep the point lies under the surface: its view depth over that of
  `DARK_KM` = 70 m of dense cloud, eased (from the field smoothed over 70 m,
  `P` came out in blotches: 0 or 1 over whole billows). Under a deck, on
  its lower part (where its base bounds it, `basal`, which fades out where
  the layer's form is that of heaps: see the heaps' light), with more than 8 to 14
  of depth overhead and the light above, the depth towards the light is that
  of a flat sheet (`above / sunUp`), as before.
- *Scattered once*: `p0 e^-(tauF + tauCM)`, with `p0` two Henyey-Greenstein
  lobes (the forward one halved with the sun on the horizon: thin fringes
  towards it glowed like red-hot wire).
- *Scattered many times*. With `K` = `MSD.y`, the first few orders give
  a forward lobe (`ms`) of `MS1.x HG(mu, MS1.y) e^(-MS1.z tauS) *
  (MS_UP + K tauB) / (1 + K tauB)`. It grows with the depth of cloud
  behind the point.
  The light that spreads through the whole mass and comes back out
  (`diffuse`) is `MSD.x / (4 pi) * (MSD.z + K tauB) /
  (1 + K (tauCM + tauB))` times `mix(DARK, 1, P)`. A larger mass behind
  the point makes the lit face brighter. More cloud between the point
  and the sun makes it darker. The last factor applies only to `diffuse`.
  It goes from `DARK` at the surface to 1 at the optical depth of 70 m
  of dense cloud along the line of sight. The eye sees through a thin
  rim before this light builds up.
- *In a crease on the lit side* both are less (`crease`; not from the
  Monte Carlo, whose spheres have no creases): by up to `CREASE.x` = 0.8
  as `1 - e^(-tauLoc / CREASE.y)`, `CREASE.y` = 4, where `tauLoc` is the
  depth towards the light near the place, out to `CREASE_KM` = 175 m
  (`tauF`, and `tauNn`: the light's own steps past the first two that end
  within 175 m), and only on the side of a mass that the light falls on:
  by `smoothstep(0.5, 0.9, tauBn / (tauBn + tauLoc))` (`CREASE.zw`), with
  `tauBn` the first three steps of `tauB` (out to 175 m): much more cloud
  behind the place than towards the light.
  On a sphere, a place with much cloud behind it and some depth
  towards the light lies near the edge of the lit face, where light goes
  in right beside it, and the fit keeps it bright (`K` = 0.0074: a depth of
  20 takes 13 % off); in a crease the heads round it take that light. With
  the fit alone, creases on the lit side were 0.85 to 0.9 as bright as the
  heads round them (on the picture, the darkest tenth of the cloud against
  the brightest within 25 pixels at 1280x720), the heaps smooth white
  mounds like snow; photographs of heaps from above and of towers from the
  side show 0.57 to 0.79 (0.84 to 0.89 with the sun behind the eye: then
  the creases are lit too). Then 0.72 to 0.81, and still 0.86 to 0.88 with
  the sun behind the eye or looking straight down (measured before the
  crease read its depths within 175 m; not measured again since).
  A crease is shaded by the heads beside it: read over all the light's
  steps, out to 1.4 km, and with `tauB` out to 1.58 km, with the sun high
  every wall of a tower had the deck and the tower under it behind and the
  tower's top towards the light, and was darkened as a crease: grey walls
  under white ledges, like snow on rocks. With the sun behind the eye
  `tauF` counts less, by `smoothstep(-0.95, -0.6, mu)`: the eye then sees
  what the sun sees, and the depth over the first steps found only the
  shadows of small heads just beside the place, grey blotches on the lit
  walls.
  The map of the clouds' shadow is left out of `tauLoc`: its heights lie
  hundreds of metres apart, and with the sun low it drew bands across the
  towers. The shaded side keeps its light (more cloud towards the light
  than behind), and so do small heaps and thin cloud (little behind).
- *The shaded sides of tall heaps*. In a view along a wall at 3 km the
  light that comes back out of the mass left the lower wall almost as
  bright as the crown. A random walk in the same field, sampled on a
  grid of 42 m, showed a broader fall in light down the wall. Reduce
  this part alone (`diffuse`) by a share `0.85 tauCM / (42 + tauCM)`
  where the sun is high. At 42 of depth towards the light (about 470 m
  of dense cloud) the reduction is half its limit. It comes in by
  degrees over the sun's sine from 0.25 to 0.6, the layer's form from
  0.5 to 0.7 and the height over the base from 120 to 550 m. The
  undersides, already dark, keep their light. The form and height are
  those of the view's march, before the steps for light read the field
  elsewhere. This uses the same depths as the light of the mass.
- *With a low light behind the eye* (#63). Over a deep, lit wall the
  depths towards the light and into the cloud say little about which
  way a head faces. Take the outward slope of the heap with its heads
  where the eye's ray enters, from three pairs of reads a first step
  either way on the axes (at most `DARK_KM` = 70 m). The field's signed
  distance counts up to the span of a pair. The normal falls to zero
  where the three differences together are shorter than one step.
  Let `v` and `s` be its positive cosines with the eye and the light.
  Replace a share `v exp(−MS1.z tauCM)` of the return (`diffuse`) by that
  share times `1.5 (s + v) / 2`. This estimates the light projected on a
  head by the mean of the two directions. Both cosines average 2/3 on
  the projected disc of a sphere with the light behind the eye. The
  share falls in shadow and at a grazing edge, where the light that
  went round the head matters more. Applied in full even there, this
  turned a wisp in front of the heap into a grey patch. Use the angles
  over which the crease leaves out `tauF`, fade out from 0.25 to 0.45
  in the light's sine and come in over the height of one to two heads'
  reaches above the base (`CF_OUT`, 600 m). The six extra reads only
  run there in the second stage, in the loop of the light's marches.
- *On a heap, crowns and seams* (`heapCav`, `CAV`): the light scattered
  many times goes from `CAV.x` = 0.62 in a seam between heads to 1 on a
  crown, over its mean (`CAV_MEAN` = 0.77, set so that a heap's light is
  about what it was without it), by the heads' own heights at the lit
  place: 1.2 of the fine heads' height over 0.7 of their reach and 0.8 of
  the large heads' over theirs, through `smoothstep(-1, 1, …)`. The
  heights are those of the march's last read in the cloud (`cavE`), some
  metres from the place: no read more (read again at the place itself,
  the picture was the same, at a field's read more per pixel). Elsewhere
  (sheets, decks, where no heap is) it is 1, and over a heap's lowest
  50 to 300 m, its flat base, it fades out (there the crowns lit more
  were pale flat plates on the base from below). A crown and a seam on
  a mass 2 km thick can both have little depth towards the light and
  much behind them. Without this term a tall heap was evenly lit, a
  waxen mass from 4 km. This term is independent of the sun's direction.
  It acts as the heads' occlusion of the light that has gone round the heap, on
  the shaded side and from below too. (Steeper, 1.8 and 1.2, crowns
  became bright patches with straight edges.)
- *The sky's light*: how much of the sky the place sees (`sky`): the light
  that comes through the cloud along directions drawn over the sky's
  hemisphere by the cosine to the up, new for each pixel and frame, two of
  them mirrored about the vertical (on a wall, one goes into it and one
  away), each through five steps out to 2.4 km (30, 90, 270 and 810 m,
  then the rest; the first two with the fine noise, so that a seam
  between heads sees less of the sky than a crown) and `1 / (1 + SKYV.y
  tau)`.
  The mean over the frames is the whole sky: a top sees all of it, a wall
  half, a base under a deep cloud the little that comes through it. It has
  the gain `SKYV.x` and is less near the surface as above (`SKYV.z`). The
  same directions, times how far each lies towards the sun's side and
  `e^-tau` that way (only the sky seen unscattered keeps its direction;
  through the two streams, a face turned from the glow got nearly as much
  as one turned to it, and a deck at dusk had no relief), give the sky's
  lean with the sun low (`skyLean`; `main` adds it with the lean
  of the mean light, `msLean`, so that a face towards the glow gets 1.4
  times the mean at +2 degrees, as a Monte Carlo study found; 3 pi / 4
  makes a wall towards the sun's side get what it got by its normal). Not
  through a deck, and not by day.
  The second stage leaves the sky's directions out where the light that
  came down through a deck takes over (`below` over 0.999, `under0`), and
  so do both stages in fog. Out of fog the first stage works them out
  there too: its maps give the sky to pixels nearby whose own share of
  that light is less, where a base goes over into a cloud's inside. Left
  at 0 there, such an edge under a deck was a thin dark jagged line
  (#197). It costs the first stage some 0.2 ms under a closed deck at
  1920 x 1080 (GL; 3 % of the frame on Direct3D 11, `under-deck-0.3km` of
  `d3dperf`).
- *The constants* come from a Monte Carlo (forward photons with a
  next-event estimate to an orthographic camera; extinction 90 per km,
  Henyey-Greenstein g = 0.85 at every order, no absorption) of spheres 50 m
  to 2 km in radius, the sun behind the eye, beside it and ahead (mu -0.95
  to 0.9), and of the same lit by a uniform sky over the upper hemisphere
  (6 % from below). The model was integrated along the same rays with the
  same depths and fitted on the logarithm of the light scattered two times
  and more (`MS1` = 1.386, 0.429, 0.111; `MS_UP` = 0.704; `MSD` = 5, 0.0074,
  0.039; `DARK` = 0.589) and of the sky's (`SKYV` = 2.205, 0.0382, 0.317).
  What it leaves (the ratio model to reference, 10th to 90th percentile of
  the pixels): 0.62 to 1.64 on the spheres' light from the sun, rims too
  bright and the middles of big masses seen beside or towards the sun 1.2
  to 2.3 times too bright; 0.77 to 1.69 on the sky's, with no dependence
  on the view (a small cloud seen from above 2.5 times too bright). Without
  `tauB` (only the depth towards the light) no constants did better than a
  factor 1.8 on the spheres: a big mass's lit face is 7 times as bright as a
  50 m head's, and a sphere's shaded side 3.5 times darker than a slab's
  base at the same depth (light leaks out sideways), which nothing along
  the light alone can tell. A two-stream `1 / (1 + 0.11 tau)` along the light
  over-lit the shaded sides of heaps: the fit's `K` came out at 0.004 to
  0.014. The same form fails on slabs (their tops 2 to 4 times too bright
  with the sun 10 degrees high, half as bright with it 60 degrees high: it
  has no factor for the light per unit area of a flat top), so decks keep
  their own terms (below). The sky's unit, a white matt surface facing up
  under the sky as drawn, is worked out (`uSkyLight`, below), against `2
  cloudSky`: 0.29 to 0.71 of it, more low down and at dusk. (Round 15 took
  0.35, measured on the picture by day; it is right at 3 km by day, but
  the cosine-weighted mean of `skyAt` over the sky, which matches the sky
  as drawn within 2 %, is 1.7 times that at 0.6 km and 1.5 to 2 times
  from sunset to 3 degrees after, and a deck at dusk was a dark slab.)
  The moon's and the night's light on the clouds keep 0.35.
- *`uSkyLight`*: 16 heights from `CB` to `CT` by the three `vec4` of
  wavelengths; each texel the sun's part of the sky's light on a white
  matt surface facing up (64 directions by the cosine, `skyAt`), over `2
  uSunI cloudSky`. `fs` draws it (with `SKY_LIGHT`, `skyLightTexel`) before a
  frame whose sun or haze has changed. (In the scene's program, its 64
  directions of `skyAt` took 5.7 s of Microsoft's compiler.) The sky's
  light through a deck, seen from under it or from inside it (the fog), is
  in this unit too, as the sky's light marched in the heaps beside it: the
  two agree within a quarter at every depth and height of the sun. (Until
  #204 it kept the unit it was set in, `2 cloudSky`, some twice as bright:
  where a deck's base met the heaps', the two lights drew pale ovals and
  arcs, most with the sun low.) The moon's and the night sky's light on a
  deck, and the middle clouds' light on it (`midDown`), go through the
  same share (`sAmb`), so they changed with it: a closed deck by the full
  moon is 0.7 times as bright as before, on a moonless night 0.35 times;
  the fog by day is a tenth darker and neutral grey (it was bluish), at
  dusk a quarter darker and slate grey (it was sky blue).
- *Seen from below*, the lower part of a closed deck (`based`) under more than
  2 to 6 of depth (`below`) shows the light that came down through the
  cloud, of the sun and of the sky, spread out (`throughDeck`, which the
  sea's mirror uses too): a slab lets through `tDown = 1 / (1 + COLUMN
  above)` of what falls on it (two streams, `COLUMN` = 0.11), the sun's
  light a little more with the sun high (`0.5 + 0.75 mu0`), and what comes
  out of the base is brighter overhead than aslant (`3 (1 + 2 cos) / 7`, the
  overcast sky of the CIE). The sun's part has a gain of 0.5, set
  against photographs; the sky's part none, plus the 6 % the sea sends
  back up: `DECK_LIGHT` = (0.5, 1.06), defined in the script, which
  compiles `fs` with it (`glslFloat`: the shader gets the script's numbers
  as they are). The white balance takes these same gains, before the
  local changes for the depth and folds of the base (see
  [Exposure and the tone curve](#exposure-and-the-tone-curve)).
  (Until #205 the shader had its own `BELOW` = 0.5 and the balance did not
  take it.) The light that the deck lets
  down onto the sea (`seaThrough`, below) takes the sun's part without
  `DECK_LIGHT.x`, twice the base's share in the slab. The meter has a
  third model for the air under low clouds (`LOW_BEAM`, `LOW_SKY`).
  The base follows the depth over each place, dark under thick
  cells and rolls, light under thin parts. `above`, the depth straight up:
  the map of the columns (`columnDepth`, see [The clouds'
  shadow](#the-clouds-shadow)), the mean of two columns up to `SPREAD` =
  150 m to either side at angles new each frame (light spreads sideways on
  its way down through a deck). (Until
  round 20 of #33 each point marched its columns, seven steps each.)

  From below a deck also shows folds smaller than the columns resolve.
  The shader reads the noise at 3.5, 10 and 33 times the tile's frequency
  (the largest cells about 570, 200 and 60 m across). Each read stays at
  one height in the noise. Crossing between heights drew long straight
  lines at the bends of the GPU's filter. The pattern follows the entry
  into the cloud (`tIn`). At the light point, which moves along the ray
  each frame, the smallest folds blurred into streaks.

  In thin parts the Worley cells of the two larger sizes have dark
  middles and bright rims. Their light runs from 0.5 to 1.6 times the
  light of the column. Across a thick deck this left round blobs on a
  flat base. There the shader mixes Perlin-Worley and Worley noise at
  all three sizes. The larger cells bend the smallest ones and the
  light approaches its limits (0.35 and 1.65) smoothly. The two patterns
  blend by the light that gets through (`tDown` for the bright rims).
  Both fade from 2 to 6 km away, where the cells seen aslant made streaks.

  Whether the point is in the lower part goes by the field at the point
  or where the ray came into the cloud, whichever is more (`fbIn`): the
  point lies at a depth drawn anew each frame, and some tens of metres
  into a deck the base's field no longer bounds the cloud. There the point
  took the light of the cloud's inside, far darker under a deck (at civil
  twilight, overcast at 0.3 km looking up: 20 levels as shown with the
  point at a depth of 3.5, against 97 at 1). Drawn that deep in one frame
  in twenty-five, those frames left the mean over about ten frames in
  flight a grain of dark dots on the bases (2.7 % of the luma).
  The bottom of a mixed layer can be a heap one metre beyond where
  it was a piece of sheet. The sheet's field (`basal`) ends there. It
  used to set the share of light from a slab and the share from the
  march, and the two gave the base quite different colours (#314).
  Even with one share over both, the optical depth behind the light
  sample (`tauB`) changed abruptly where the ray left one body for the
  other. The outline remained, dark where it had been pale.
  - At low sun use the same weight over both bases. Keep `basal` where it is
    larger, including the view along a sheet. Else judge a base by
    how much of the column lies above the sample (0.4 to 0.7 of it),
    how steeply the view looks up (cosine 0 to 0.25) and the layer's
    form (`formSheet`, all at 0.5 and below, none at 0.7 and above).
    A wall seen from the side and a rim seen from above keep their
    relief. A single read of the column at its foot gives `colUnder`
    for both the weight and the light inside the cloud.
  - Under a low sun, the share of a slab (`closed`) goes from all at
    form 0.1 to none at 0.45. A closed deck has the level of a slab.
    Multiply the diffuse term by `deck.x / dSlab`, where `dSlab` is
    the same term with a slab's depth towards the light, `above /
    sunUp`. This keeps the relief. The sky lights the slab too.
  - In a mixed base keep the light that reaches the sides of both
    bodies. For the depth behind the point take 0.7 divided by the
    light's cosine to the up (at least 0.1). The depth *towards*
    the light varies with the actual folds. Scale the diffuse light by
    `1 + 2 mu0 (1 - tDown)`. Give both lights 0.65 of the cells'
    relief. The factors are a fit to views from below.
  - A higher light crosses fewer gaps in the layer. Between 10 and
    48 degrees (`upright`) move from light entering at the sides to
    light from above. Under a high sun a closed sheet takes the
    weight `basal`. In a broken layer (form 0.1 to 0.45) keep the
    column weight on both sides of the join and taper it from the
    base to zero 45 m above it (`floorShare`). Over a wider region the
    light of the slab left pale ovals across the folds. The sides of
    the heaps keep their relief at the level of the slab.
- *The colour under a thick deck by day.* The base was brighter and
  warmer than in photographs. Leaving out the forward lobe (`ms`) under
  the deck took away much of the extra light but little of the warmth.
  The shader gives the sky more weight as less light gets through.
  It multiplies the sky's part (`amb`) by `1 + spread` and the
  sun's light scattered many times (`many`, including the lobe) by
  `1 - spread`. The two parts have different brightnesses. With the
  sun high the latter is much brighter, so the base dims too.
  After the marched light blends with the slab's, both take the
  same change. Its strength (`spread`) starts at `slabLevel` times
  the share of light held back by the column (`1 - tDown`), times
  half the square of the sine of the sun's height when above the
  horizon. This is a fit to photographs. The square keeps the change
  small at a low sun. There is none at night or looking down on the
  deck.
  Light from a gap does not pass through the column. The shader
  scales the change by the share of light coming through cloud.
  For effective cover `c` (a smooth step from 40 to 100% on the
  low cloud control), that is `c × tDown` out of
  `1 − c + c × tDown`. This keeps the change small under the last
  pieces of a broken deck, even where individual heaps are thick.
  The reflection on the sea follows the same rule. The light
  scattered once, the light falling on the water and the estimate
  for the white balance keep their own values. The dimmer deck can
  raise the exposure.
- *Inside a cloud* (the eye in it), the light is that of two streams in a
  slab, one down and one back up: the stream down goes from about all of
  it near the top to `tDown` at the base, as the depth under the place
  (`under`, the column at the base less the column at the place) is to the whole: `(1 + COLUMN under)
  / (1 + COLUMN (above + under))`; the stream up is that less what the
  whole slab lets through (`r` of the stream down). Looking along a
  direction at cosine `cv` to the up, the eye sees `3 / 7` of
  `(1 + 2 cv) + r (1 - 2 cv)` (Eddington's form): brighter looking up,
  darker looking down, the same grey all round deep in a thick deck.

`clouds` returns what gets through (`Tc`), the light per unit of sunlight
scattered once (`sOne`) and many times (`sMany`), the light per unit of
skylight (`sAmb`, with `sLean` its part on faces towards the sun), and
the mean distance it comes from (`tBar`).

Looking down with the light high, the thin edges of a deck returned
nearly as much multiple light as its thick parts. More light escapes
there before scattering again. Before adding `sOne` and `sMany`, the
cloud pass keeps `(1 - t) / (1 + 12 t)` of `sMany`. Here `t` is the
transmission of the whole ray, scaled from 0 at the march's cutoff
(`CLOUD_MIN_T`, 1 %) to 1 in clear air. The thick parts keep their light.
The 12 is empirical, from comparing the relative light at different
optical depths with [traced paths in a broken deck](https://github.com/sf624/sky/issues/216#issuecomment-7891154943).
Heaps already come close to the paths at their edges. The correction
fades out as the layer turns to heaps, from a form of 0.5 to 0.7.
The march averages the form along the ray with the same weights as
the distance. If the eye is in cloud, the samples up to the first
clear air count as form 1. The light there already takes account of
the depth overhead. A short path down to the base can otherwise
darken the fog underneath a thick deck.
The ray through the layer tells less about the path of
the light as either direction nears the horizon. Two smooth steps
also weight the correction, from 0 to 0.8 on the cosine from
straight down and from 0.25 to 0.75 on the sine of the elevation of
the sun (or the moon at night), both at the cloud.

Looking across a bank, the hollows between the domes receive less
light than the tops. The march knows how far each dome sinks below
its crown (`dip` in the profile above). It subtracts the local mean
dip, in units of `CF_DOMES.x`, and averages the difference along the
ray with the same weights as the form. A crown in front can thus
hide a hollow. Far away the profile itself uses the mean and the
difference vanishes. No extra texture read is needed.

For this estimate of shade the weights are empirical. From a mean
difference of 0 to 0.36 the direct and multiple terms lose up to 36%
and 38% respectively. The light of the sky and its lean lose up to
13%. The shade applies to sheets, with the same weight by form as
above. It fades in as the light rises (sine 0 to 0.06) and as the
eye looks down (cosine from straight down 0.05 to 0.35). From 0.55
to 0.90 it gives way to the slope estimate below. The narrow shadows
can leave dark specks in the distance. Fade this estimate out as the
width of a pixel of the cloud pass at the mean distance grows from
1/64 to 1/32 km.

With the light low, the side of a fold facing the light catches more
of it. On top of a thick sheet the march misses some of this difference,
especially with the long steps from high above. The cloud pass estimates
the slope along the light (`deckSlope`) from two entry distances in
the current light map. It projects 210 m each way along the local
horizontal. At each end it interpolates the four nearest distances,
then turns the result back into a point in space. A missing entry
at either end cancels the estimate. Taking just the nearest distance
made the shade flicker as the map shifted.
A fixed number of pixels lost the folds when the canvas grew. The
offset has a floor of 0.78 map pixels to separate the samples and a
limit of 32 in either axis. At a frame edge it uses a shorter pair
with less weight. The estimate dies away across steep jumps, gaps
and spans wider than the folds (450 to 800 m).

The change in light is proportional to the rise towards the light
with its sign reversed, divided by the slant distance (at least
420 m), times the cotangent of the light's elevation (with a floor
of 0.2 on the sine). It scales `sMany` by up to ±25 % at a step of
60 m or less, rising to ±59 % at 160 m. For this rise use the last
step divided by `Q_MARCH`. Using the step directly made the folds
too dark at cruise height on Low.
When the actual step exceeds 210 m the gain falls in proportion
to 210 m divided by that step on every quality level. The error in
the entry distances can then be large next to the height change,
and the shading flickered in flight on Low. The gains are empirical,
from comparing local contrast with
[traced paths in the same clouds](https://github.com/sf624/sky/issues/216#issuecomment-7907019877).
The change fades out near the horizon, with a high light, on a
slanting view, and as transmission rises from 0.5 to 10 % on the
scale above. It shares the thin sheet correction's weight for form.

`main` turns the light into the spectrum `C` at `tBar`: sunlight through the air above (and
through the cirrus, its shadow), plus skylight from the
table of the sky's light on the clouds (`cloudSky`, see
[The air](#the-air)), plus airglow.

The clouds' own light is worked out inside them, as above; past its own
steps it reads their shadow from the same map as everything outside them
(the air, the sea, the glare): the next section.

## The clouds' shadow

Two maps hold the optical depth of the clouds along straight lines, up to
the tops: one towards the light (`uShadow`; `uLight` is the sun, or the
moon at night), how deep in the clouds' shadow a point is, and one
straight up (`uColumn`), how much cloud stands over a place. They are
drawn by `fs` itself, compiled again with `SHADOW_MAP` defined
(`shadowProg` in `makeSky`), with the direction of the lines as a uniform
(`uDir`), into `SHADOW` = 1024 and `COLUMN` = 512 texel square textures of
four layers on units 14 and 20. After the opacity shadow maps of Kim and
Neumann (2001). The air, the sea and the glare read the light's map, and
so does the clouds' own light: past its own steps towards the light (the
long shadows of heaps on one another) and away from it (`tauB`). The
clouds' light from below and inside reads the column's (see the light,
above). The column holds the sheet alone, not the heaps (`columnOnly`,
set from `uColumnMap`): it is the depth of a deck, which the light from
below goes by. (With the heaps in it, a heap of 2 km spread its column
over the map's texels round it, and the sheet's base beside it took the
light of a deck that deep: dark blocks with straight edges in front of
the heap, from 0.3 km a straight cut across it.)

- **Climbing through changing light.** On High and Max a climb or
  descent can make all four layers of the light's map due on each
  frame. Their lines have the same origin and step grid, so a second
  program (`SHADOW_FOUR`) samples the density once per step and writes
  the four layers in a single draw. It keeps a separate start index and
  sum for each layer, so that they round as in the usual program. A
  separate draw updates the eye's corner texel. The column map and
  partial updates keep their usual path. The program is linked and
  drawn once while the page loads, before the first picture: on Mesa's
  D3D12 its link held up a frame in flight by about 0.15 s, and its
  first draw could hold up another. That draw covers one texel of each
  layer, and the layers are then cleared. Every eligible page pays this
  cost at its start, even if it never climbs. The program needs
  parallel compilation. It is neither linked nor drawn on software
  renderers, on Direct3D 11 or on Windows, where changing targets can
  trigger a blocking compile. If it fails, or is not ready within 120
  frames of loading, the usual program draws a layer at a time for the
  rest of the session. Where the program is not linked, the GLSL check
  asks the renderer for its source without compiling it.
- **The plane.** A map lies on a plane across its lines, through the
  eye, with axes from `mapAxes` (the light's are `shX` and `shY`,
  `shadowAxes`). Each texel is a line. The plane is warped,
  `x / (scale + |x|)` per axis. The usual scale `SHADOW_K` is 40 km.
  A texel of the 1024-wide light map is 78 m wide at the eye, 310 m at
  40 km and 1.25 km at 120 km. The 512-wide column map's is twice that.
  On Low the light map is 256 wide. At the usual scale its lines could
  miss a cloud hiding the sun from the eye and let the glare through.
  Below the clouds `shadowScale` gives it a 10 km scale, bringing the
  lines to 78 m apart at the eye at the cost of coarser shadows far out
  on the sea. High and Max (`SHADOW_FINE`) take the same scale, which
  brings their lines from 78 m to 20 m apart at the eye and makes texels
  coarser beyond 20 km along an axis of the plane. From `CB` to `CT` the
  scale returns smoothly to 40 km (`shadowClimb`). Mid keeps 40 km.
  The column and the middle clouds keep their scale throughout.
  At any scale the map's edge is infinitely far. So the
  map has no edge to fade at: far shadows blur into a mean shade. Across
  the light, a low sun's long shadows take few texels: a shadow 100 km long
  on the sea under a sun 3 degrees high is 5 km long on the plane.
- **A texel** (`shadowTexel`) marches its line from where it rises
  through the base `CB` (or its lowest point, if that is higher) to the
  tops `CT`, in equal steps of `cloudDensity`, without the fine noise
  except in the light's map on High and Max:
  about `SHADOW_DS` = 0.2 km each, as many as the line's slope asks for,
  between 24 and 96. On High and Max the light's map takes 96 steps below
  `CB`, and the lower bound eases to 24 at `CT`. The fine noise stays on
  at every altitude there, because it is on or off and a switch would
  change the shadows at once. Above `CT` it is the only extra cost, at the
  old step count. The field is smoothed to half a step or to the
  texel, whichever is larger. Under a sun on the horizon a line climbs
  the shell over some 240 km; its steps are then 2.5 km long, and the
  shadows as smooth along the light. In the column, each step counts
  `(1 + relief)^2` of its depth: a deck's water is not spread evenly, there
  is more of it where its cells and rolls stand higher (in a cloud that
  rises as one, the water grows with the height over the base). (As one
  mean for the whole column, at one height, the creases of its cells,
  straight lines between Worley cells, showed from below as tiles with
  sharp edges.)
- **Heights.** Each texel keeps the depth from `SHADOW_N` = 16 heights
  along its line up to the tops, every 275 m from `CB` (four to a layer,
  in its RGBA): all of it below the base, less higher up. It is 0 at
  `CT`. `mapDepth` takes the depth at a point's height, linearly between
  them (one or two reads). A line that passes its lowest point in the air
  (a sun below the horizon of a point) is read as if it only rose: the
  clouds on its way down are left out. Until round 20 of #33 the light's
  map kept four heights (0.6, 1.3, 2.3, 3.5 km): read between them, a
  point just over a deck or a heap's top took a share of the cloud below
  it as its shadow, and the tops of heaps came out greyer.
- **Storage**: `tau / (tau + SHADOW_ENC)`, `SHADOW_ENC` = 4, in RGBA16F
  where the GPU can draw to half floats, else RGBA8: 8 bits keep thin
  shadows and deep ones apart. It is read through the GPU's filter.
- **When it is drawn.** A layer a draw (`uLayer`), into one target:
  ANGLE on Direct3D 11 compiles a program again, on the GPU's thread, for
  a draw into several targets. A layer marches its lines from its lowest
  height on, in the same steps as the lowest layer, so the four together
  cost 2.5 times one march of the lines. Changes of altitude or clouds
  redraw the light's map in full. A change of clouds also redraws the
  column's map.
- **A moving light.** A small step (up to about 0.75 degrees, one tick
  of the time slider) within 30 degrees of the horizon leaves some of
  the light's map to the next frame. The lines are longest here. Layer
  0 follows every step, as skipping it made the shadows on the sea jump.
  Layer 1 takes turns with the shorter marches of layers 2 and 3. The
  first frame with the light at rest draws the remaining layers. Larger
  steps, a change from sun to moon or back, and a new view after a reset
  get all four at once. Land keeps its own schedule.
- **In flight.** A layer is drawn again once the
  aircraft has flown `SHADOW_STALE` = 0.5 km since it was drawn (every 2 s
  at 900 km/h, every 0.6 s at 3000), one layer a frame (the first stale
  one, the light's before the column's; but a layer, or the middle
  clouds' map, more than three times `SHADOW_STALE` out of date goes
  first, the most out of date: when a frame flies far, the light's
  layers grew stale again before the others had their turn, and the
  column's last layers and the middle clouds' map were never drawn again,
  at 30 000 km/h in frames of 16 ms and at 3000 km/h in frames over 76 ms
  (86 ms without middle clouds); at 900 km/h, and at 3000 km/h at 13
  frames a second or more, no layer gets that late, and the order is as
  before): so in flight a frame draws at
  most one layer, the lowest at most as long as the whole map of round 19
  took. Drawn again, a layer is centred on the eye anew; its texels near
  the eye are fine for a few km. In between, the frames read each layer
  where each point was when it was drawn (`uShadowShift`, `uColumnShift`:
  four each, wrapped like the way flown), so the shadows stay fixed to the
  clouds; a depth between two layers reads each at its own place. At rest
  each layer is drawn once. Without low clouds (and the light's without a
  light) they are not drawn, and `mapDepth` returns 0 without low
  clouds.

What reads the light's map:

- the air: `direct` in the march (see [Shafts](#the-air)), and the pieces
  below the tops where the air is read from the table, each at a place of
  its own across the light within `lightSpread` (`acrossLight`; below):
  read at one line, the map's needles of texels drew the shaded air over
  the sea from orbit as straight streaks along the light. The cirrus is
  not in the map: as before, its shadow where the ray meets the sea
  (`ciShade`) dims the air below 2 km;
- the sea: the shadow passed to `addSea`, with the cirrus's
  (`ciSea`). The sea reads it through `seaShadow`, with soft
  edges: the light `exp(-tau)` is averaged over `SHADOW_TAPS` = 8 points
  across the light, out to a radius of `SHADOW_PEN` (0.035) times the way
  along the light from clouds `SHADOW_OCC` = 1.5 km high (at most 0.75 km),
  spaced evenly out from the middle and turned by a new angle each frame
  (`ign`), and only then made a depth again. That is about 60 m under a
  high sun and 500 m under a sun 6 degrees high; on the sea the edge is
  longer along the light by 1 / sin of its height. On High and Max the
  angular radius below `CB` is the sun's own (`SUN_R`). This omits the
  allowance for forward scattering by droplets at a thin cloud edge.
  The wider filter there let too much direct sunlight into shadow when
  checked against rays traced across the sun's disc. The width eases back
  to `SHADOW_PEN` at `CT` as the map gets coarser. That transition accounts
  for the map's resolution. The shadow on the water does not soften just
  because the viewer climbs. Read once, the map's contour was the edge of the
  glitter, which shows white down to a hundredth of its light: the glitter
  was cut out along it, hard, and with a low sun into blocks (one texel is
  drawn out along the light on the sea). Points spaced evenly over a disc
  left round blots; spaced evenly out from the middle, they weigh it more.
  Far from the eye a texel is drawn out along one axis of the plane: from
  400 km, on the sea 1300 km off towards a sun 7 degrees high, some 0.1 km
  across the light and 24 km along the plane (about 100 km on the sea,
  along the light). So the taps also cover, evenly (the root of the
  share), a disc as wide as the texel is longer one way than the other
  (`lightSpread`; nil where a texel is square, as near the eye), and each
  reads the line it lies on at the sea's height (`cloudShadow(p, off)`,
  an offset on the plane). Until #208 the taps had the radius of the
  map's texel from orbit (`orbitShare`), spaced as the penumbra's: the
  middle kept the map's sharp outlines across the light, and the glint from
  100 to 400 km was hatched with straight streaks a pixel or two wide
  along the view; and a tap moved across the light up the plane rose over
  the clouds' tops and was lit, half of the shadow. The glint from orbit is
  now a patch with the far clouds' shadows as soft dimmings in it
  (photographs show the clouds and their sharp, darker shadows standing in
  it); from 11 and 40 km under a high sun, the shadows in the glint lost
  the square steps of the texels. Below 40 km the other stills are as
  before but for one to five levels in a few hundred pixels (the
  compiler).
  And `seaThrough` reads it for the light that the clouds let down onto
  the water diffusely (see [The sea](#the-sea));
- the glare of the light that casts the shadows. Here the map's first
  texel at layer 0 holds the optical depth from the eye towards the light
  (`eyeShadow`). A frame that leaves this layer in place redraws just
  that texel. Its 96 steps grow along the ray, with the finest detail
  near the eye. Interpolating between the map's heights, 275 m apart,
  took in cloud below the eye. The sun could be clear of a cloud for
  seconds before the glare came through.
- the clouds' own light: past its own steps towards the light (`tauCM`), and
  `tauB` past its first three steps, as the depth between two places on a
  line of light. The steps near each point see the cloud in finer detail
  than the map can hold: read between its heights, the map's depth is
  wrong by up to a quarter of the cloud between two heights where a
  surface lies between them, so a point needs its own steps out to about
  a height's spacing along the light.

The light of the sky in the air below 2 km is dimmed by the cloud amount
at the place (`deckCover`, by `cloudAt`), to `UNDER` = 30 % under a full
deck. Otherwise the air under a deck, a hundred km of it towards the
horizon, glowed as a pale-blue band.

The aerosol scatters this light according to how it got there. For
effective cover `c` at that height, `1 − c` of the open sky's light
comes through gaps and `c × UNDER` through the cloud. `airSky` gives
their sum and the share of the sum that came through the cloud. The
gaps keep the open sky's forward peak (`msHaze`). Scattering in a
thick cloud spreads the light over the sky. For this part the march
and the air table use the mean in every direction. Keeping the
forward peak on both parts drew an orange line under a closed deck
towards a low sun. The beam still takes the cloud's shadow.

With middle clouds, the light's map has a fifth layer, their depth
straight up, and the air, the sea, the low clouds and the glare read
their shade from it (see [Middle clouds](#middle-clouds)).

## The sea

`addSea`, where the ray meets the sphere `RG`:

- **Wind.** `uWind`, varied by gusts (B of the weather map) and streaks (A of
  the wave map). The slopes have the variance of Cox and Munk (1954):
  `s2 = 0.003 + 0.00512 * wind`.
- **Rougher and smoother water.** The wave map `uWaves` has two layers;
  layer 1 holds three noises (mean 0.5, rms 0.125; R, G and B), each a
  sum of plane waves drawn at start, and in A the breakers' slope (see
  the foam below). Patches (R, read at two sizes: some 50 m to 3 km)
  vary the wind by a factor of about e^±0.45 in light airs, e^±0.2 from
  9 m/s: cat's paws and gusts. Slicks: where a smooth noise (G, waves of
  1 to 5 km) crosses its mean, a meandering line some 300 m wide has the
  slopes of Cox and Munk's slick sea (`0.008 + 0.00156 U`); waves of over
  7 m/s break them up, and seen from far a line is spread over the
  footprint with its share kept. Windrows (B, 25 to 100 m apart, along
  the wind) make the water some 7 % smoother or rougher. They change
  the glitter (brighter where smoother in its middle, darker at its edges)
  and what the water mirrors at a slant, so that from high up the glitter
  is mottled, as in photographs; before, it was an even blur, and the sea
  outside it was smooth.
- **Waves the picture shows.** Three bands of wind waves read from layer 0
  of the wave map (R, G: slopes) at sizes a factor 6 apart, the longest set
  by the wind (0.96 U^2 metres; in light airs by the old sea, below); and
  28 swells (`SWELL`), each smoothed over the footprint:
  two trains, twenty waves of about 260 m spread over some 20 degrees and
  eight of about 150 m from elsewhere (rms slopes 0.010 and 0.004), each
  of an amplitude drawn at random, so that the crests break into groups a
  few crests long. Before, eight waves of two trains crossed as a
  regular lattice in the glitter from 1 to 11 km.
  Reads use `textureGrad` with the pixel's footprint on the sea (long when
  seen aslant). What the footprint averages away stays in the variance
  (`hidden`, from B of the wave map), so the glitter has the same light
  from near and from far. A band is no longer read where the footprint is
  0.12 of its tile or wider: it is the map's mean there. The read still
  holds some of the longest waves at that size, so it fades into the mean
  over the factor of three before (R, G and B together, and `hidden` after
  the fade): no edge shows where the read stops.
- **The old sea.** A sea is not grown by the wind of the hour alone: in
  light airs it still carries the waves that the days before left. So the
  lengths of the bands follow `w2`, the square of a wind that never falls
  under some 4 m/s: `U^2 + OLD_SEA (1 - U^2 / 36)^2` under 6 m/s (`OLD_SEA`
  = 18: at 2 m/s the longest waves are 17 m, not 3.8 m), and the wind's
  own square from 6 m/s on, where nothing changes. The slopes stay those
  of Cox and Munk for the wind that blows (each band's share of them), so
  the glitter is as wide as before; the breakers' noises take the same
  lengths. Before, a sea in light airs had no wave that a pixel shows:
  from 0.3 km at 2 m/s it was a flat gradient (0.6, 0.2 and 0.1 % of
  contrast per octave in the bands of sigma 0.5 to 1, 1 to 2 and 2 to
  4 px, looking 45 degrees down; 0.9, 0.7 and 0.5 % now, and 2.1, 1.0
  and 0.9 % looking 20 degrees down, where it was 0.6, 0.4 and 0.7).
- **A read as wide as the pixel** (`SHARP`). The bands are read with
  `textureGrad` at 0.62 of the footprint's size. A trilinear read at the
  footprint's own size blurs more than a pixel does: it keeps what the
  mean over a box 1.6 times as wide keeps (computed on the map: of a
  band's variance 0.39 for a footprint of 6 texels, where the mean over
  the footprint keeps 0.66). At 0.62 it keeps what the footprint's mean
  keeps (within 8 %, down to a fifth of the variance), and the waves near
  a pixel's size come back as waves. Measured on a copy of the page that
  draws the footprint's slope along the view as a grey level (0.3 km, 45
  degrees down, 12 m/s; the slope of a footprint's mean computed from the
  map's own waves: 26.8, 22.9, 23.3 thousandths per octave): 17.6, 20.7,
  22.8 before, 21.4, 22.1, 23.2 now. `hidden` follows by itself (B is
  read the same way), and the breakers' slope (A of layer 1) is read as
  its band is.
- **The few waves in a footprint** (`footprintTilt`). A footprint far
  wider than the waves holds many of them and shows their mean. A
  footprint about as wide as the waves holds a few, and a photograph
  shows those few: one pixel brighter, the next darker. Inside the
  glitter, photographs from aircraft and from orbit have 6 to 20 % of
  contrast per octave at 1 to 4 px (the rms of the luminance in a band,
  over its mean); the mean alone gave the page 1 to 4 % from 4 km up, a
  blur whose patches read as thin cloud. The glitter of n waves, each
  tilted by its own slope, differs from the mean of all as that of one
  tilt of a variance n times smaller (to first order: it is the light
  that is averaged, not the slope, whose own mean over a footprint falls
  off much faster). So of the variance that the footprint averages away
  (`hidden`), a share (`few`) becomes a tilt of the whole footprint for
  the glitter, and only the rest spreads its light (`s2g`):
  - **How much.** `GRAIN_FEW` = 0.5 of a band's lost variance while the
    footprint is no longer and no wider than the band's longest wave
    (the waves just under the footprint's size are few; the shorter ones
    are many), and less beyond: as that wave's length over the
    footprint's, along the view and across it, each on its own. A
    footprint seen aslant is long and narrow: it holds many waves one
    behind the other, though it is narrower than one. The same for the
    swells, by the lengths of their two trains (0.26 and 0.15 km; a
    length of its own for each of the 28, with a root and two divisions
    apiece, took the scene's draw from 1.43 to 1.80 ms at 1280 x 720). Seen aslant, the eye sees the faces turned towards it and
    none turned away, so the tilt also stays small against the slope of
    the view (an rms of a third of the view's cosine to the vertical
    along each axis).
    For sunlight take three quarters of this share before the limit
    on the tilt. Giving the whole share to a tilt makes the grain
    stronger around the reflection than in the middle.
  - **Where.** Two numbers of variance 1 for each cell of a grid on the
    sea as wide as the footprint is long (`GRAIN_CELL` = 1; cells of
    0.5 m times a power of 2, read between the cells and between that
    grid and the next one, as the moon's grain is), from an integer hash
    of the cell, in one loop over the eight cells. Seen aslant, the
    cells are streaks along the horizon a pixel high, as the crests one
    behind the other are. The cells stay put on the sea: a still holds
    still, and in flight the grain moves with the water (the change from
    one flown frame to the next stays a fifth of the difference between
    neighbouring pixels from 11 km).
  - **At the centre.** Tilting a bell curve changes its height most
    on its flanks. Even for the same tilt, the few faces in a patch
    need not mirror the sun in the same numbers. The tilt uses the
    sums of two pairs of bytes. The sign of each difference still has
    mean zero for any sum, since the bytes can trade places. Mix the
    sum of the two signs divided by √2 over the same cells and limit
    it to ±1. Call this number times `min(0.6, 1.85 √(few/s2r))`
    the contrast `a`. It fades as the footprint holds more waves.
    For `t` the squared distance in slope from the peak divided by `s2g`
    and `z = exp(−t)`, multiply the density by `1 + a P(z)`, with
    `P(z) = 0.5 − 4z + 4.5z²`. The factor stays between 0.4 and 1.6.
    The share of the bell in a ring is `exp(−t) dt = −dz`. The integrals
    of `P(z)` and `−log(z) P(z)` from 0 to 1 both vanish
    (`1/2 − 4/2 + 4.5/3` and `1/2 − 4/4 + 4.5/9`). So at every tilt the
    bell keeps its weight and spread, and the average at each slope
    stays the same over the two orders of the bytes. The moon keeps
    the full tilt and its own sparkles.
  - **On the glitter only.** The glitter is the light of the rare faces
    that mirror the sun: a small tilt changes their number much, most at
    the glitter's edges, where the grain is strongest, as in
    photographs. The mirrored sky is the light of all the faces, whose
    slopes are spread far wider than the tilt: it keeps its mean (the
    slope and the variance of before), and outside the glitter the
    picture is as it was. With the tilt on the mirror too (the first
    state of #163), the far sea from 0.3 km away from the sun was a
    grain of bright dots that drowned the forms of the waves: 11, 9 and
    6 % of contrast per octave at 1 to 4 px, where photographs from low
    level under a low sun have 5, 3 and 2 %, as the waves drawn give (6,
    4.5, 2.4); and it was up to 2 levels lighter (the Fresnel curve
    bends upwards towards grazing, so tilts to both sides do not
    cancel).
  - **With the tilt alone.** The mean over many pixels was the glitter
    as before (variances add). The meter's exposure moved by 0.015 stops
    at most. As shown, the middle of the glitter was darker where its
    sparkles clip at white (by 10 levels from 0.3 km at noon, 6 from
    3 km, 1.5 from 11 km).
  - Measured after (2026-11-28; the bands of sigma 0.5 to 1, 1 to 2 and
    2 to 4 px, main in brackets): from 4 km 10.9, 8.3, 5.6 % (4.0, 2.2, 2.4); from 11 km 6.0, 4.9, 3.6 (1.2, 1.6, 2.0), at a low sun 4.4, 3.9, 2.7 (1.1, 1.3, 0.8); from 40 km 2.6, 2.3, 2.1 (1.2, 1.5, 1.8). In light airs (2 m/s) the
    waves are a few metres long and every footprint from 11 km holds
    hundreds: there the glitter stays the soft patches it was.
- **Glitter.** The share of slopes that mirror the light to the eye, with
  Fresnel and Smith's shadowing term (`waveShade`, in the rational form of
  Walter et al., 2007).
- **Sparkles at night** (`sparkle`, as the night eye comes in, `uNightEye`). The eye
  sees the moon's glitter as separate glints on black water, not as their
  mean. The sea is cut into facets of `FACET` = 0.5 m, each with a slope
  of its own drawn from the ripples' share of the variance (`s2r`); a facet
  sparkles where its slope is within `FACET_TOL` = 0.02 of that variance
  of the slope that mirrors the moon, as a spot at a place of its own,
  read over the pixel's footprint (as the breakers of the foam). The sum
  is divided by its mean over all facets, so the glitter keeps its light.
  Where the footprint is wider than a facet, the facets are taken four at
  a time, level by level, as one that sparkles four times as often.
  Where the footprint holds more than a few sparkles (from 1 to 8 at the
  middle of the path; `sparkleCount`), they are counted instead: cells of
  the sea about as wide as the footprint (or a sixth of its length) each
  hold a number of sparkles drawn as a lognormal of mean 1 and variance
  `GRAIN` = 4 over the count expected in the cell, read as value noise at
  `GRAIN_N` = 6 points along the footprint. The mean stays the glitter's
  at every distance, and the grain gets finer and fainter as the count
  grows, so that the separate sparkles near the sea merge into a grainy
  band and, towards the horizon, a bright streak, with no line where one
  way hands over to the other. The facets and the cells stay put on the
  sea, so a still holds still; in flight the slope that mirrors the moon
  moves on, and the sparkles twinkle, while the far grain moves with the
  sea. By day the sun's glitter is drawn as before. Before (round 1), the
  moon's path from near the sea was a smooth pale column with a grey halo;
  photographs of short exposure (B4, 1/5 s) show separate sparkles on
  black water. In round 2 the sparkles merged into their mean beyond a
  footprint of some 20 m: from 0.3 km a horizontal line crossed the path
  at about 2 km, beyond which it was a smooth white column striped by the
  swell.
- **Mirrored sky.** `skyAt` marches 8 steps of air in the mirrored
  direction of the tilted footprint. Rough water mirrors less at grazing
  angles (the mean Fresnel factor of Bruneton et al., 2010), times
  Fresnel's own reflectance of water over Schlick's form of it where that
  is over 1 (`waterOverSchlick`: the factor is fitted to Schlick's form,
  which is too low from 30 to 65 degrees from the face's normal: 0.0221
  against 0.0288 at 45 degrees; beyond 67 degrees Schlick's is the
  higher, and the factor stays as fitted). For both the footprint and its
  four facets the shader clamps the cosine to [0, 1] before raising one
  minus the cosine to a power. A dot product rounded just above 1 could
  otherwise give an undefined result near normal incidence.
  Rough water mirrors a higher part
  of the sky than a level sea: the level sea's mirrored direction is
  lifted by `LIFT` = 0.3 of the vertical, and the slope of the footprint
  then turns it by its whole angle. Before, the direction was lifted
  after the slope had turned it: 45 degrees down, a slope moved the
  mirrored sky by two thirds of its turn. (Tried in round 2: a lift that
  falls off with the view's slant, the slopes' variance over the cosine
  of the view, as the faces that the eye sees give it. It mirrors a lower
  and lighter sky from 10 to 40 degrees down, as the model below asks,
  whose mean mirrored light main is 12 to 30 % under from 20 to 60
  degrees down. But the sea from 0.3 and 1 km was then 5 to 12 % lighter
  by day and 13 to 28 % at dusk and under the moon, and taken from the
  variance at the place it showed the patches of rougher and smoother
  water as soft light blotches. Not taken: the sea's light is a question
  of its own.)
- **Relief outside the glitter** (2026-11-29, #11). What shows the faces
  of the waves away from the sun's glitter is the mirrored sky alone: a
  face turned away from the eye mirrors more (Fresnel) and a lower,
  brighter part of the sky. The water's own light does not change with
  the slope. To bring out the relief at steep angles, the mirrored sky
  and clouds take a gain of 1 minus six times the resolved slope along
  the horizontal component of the view ray, limited to 0.34 to 1.66.
  Let it in from a little above the horizon so that low waves seen
  obliquely still show their faces in the light between whitecaps.
  This adjustment fades in as the cosine of the viewing angle to the
  vertical goes from 0.12 to 0.62 and fades out as the local fraction
  of whitecaps rises from 0.002 to 0.02. It leaves direct glitter alone.
  The gain is a visual estimate. It tends to one again looking straight
  down, where the horizontal component of the ray goes to zero.
  The unadjusted reflection was checked on a model of a real sea (Gaussian waves of
  Phillips' spectrum with Cox and Munk's slopes, the CIE's clear sky,
  Fresnel's formulas, every face of a footprint weighed as the eye sees
  it): at 6 m/s, 45 degrees down from 0.3 km, the mirror alone has 9.2,
  7.8, 7.0 % of contrast per octave (sigma 0.5 to 1, 1 to 2, 2 to 4 px),
  two thirds of it Fresnel's and a third the sky's gradient; but the
  mirror is 28 % of the surface's light there, so the surface has 2.6,
  2.2, 1.9 %, and 8.8, 5.6, 2.7 % looking 20 degrees down, where the
  mirror is 69 %. Times the look's 1.4, that is within a factor of 1.5 of
  three sunlit photographs at 0.7 m to a pixel (4.5, 2.8, 1.9 and 4.7,
  3.3, 2.3 steeply down; 13.1, 8.1, 4.1 some 20 degrees down under a low
  sun).
  - The page by its parts (copies that draw one part alone; main at
    #169, 0.3 km, 45 degrees down, 6 m/s, away from the sun): of the
    luminance at the eye, the air in front is 46 %, the water's own
    light 41 %, the mirrored sky 14 % (20 degrees down: 46, 18, 36 %;
    from 1 km: 75, 16, 9 %; from 4 km: 89, 6, 5 %). The mirror alone had
    6.6, 7.0, 7.4 % of its own light, near the model's; as shown, 1.0 %.
    The air's share is the atmosphere's: the reference (`tools/ref`, over
    a flat sea) gives 41 to 51 % looking 45 degrees down from 0.3 km and
    33 to 37 % at 20 degrees.
  - So, at a sun 45 degrees up and outside the glitter, the sea from 1 km
    and higher is a smooth sheet in the model too (4 km, 12 m/s: 5.0 and
    2.4 % of the surface's light is 0.8 and 0.4 % behind the air; the
    page 0.7 and 0.4 % without foam). Photographs from aircraft that show
    the waves' faces all over have a high sun: every steep view then lies
    in the skirt of the glitter, as on the page (4 km, 45 degrees down,
    12 m/s, the sun 78 degrees up: 8.9, 7.5, 5.6 %; two photographs: 11.8,
    7.4, 4.5 and 8.4, 7.9, 6.2).
  - What the page lacked against the model: the read's blur (`SHARP`,
    above), the mirror's weak answer to a slope (the lift and Schlick's
    form, above), and any wave in light airs (the old sea). With those,
    the water alone (specks of foam and sparkles replaced by the median
    around them) has 1.6, 1.3, 1.2 % at 6 m/s looking 45 degrees down
    from 0.3 km, away from the sun (1.3, 1.1, 1.0 before; to the sun's
    side 2.2, 2.0, 1.8, before 1.8, 1.6, 1.5), and all of the picture
    5.5, 3.3, 1.9 % looking 20 degrees down (4.2, 3.0, 1.8 before), 8.8,
    7.6, 6.2 % under a low sun at 9 m/s (7.4, 7.0, 5.9; the photograph:
    13.1, 8.1, 4.1). From 1 km and from 4 km it is as before. The sea is
    some 6 % lighter from 0.3 km (the median level 49.7 before, 51.0 now,
    looking 20 degrees down; 54.7 and 56.2 at 45 degrees: Fresnel's
    reflectance), and as it was from 11 km. A photograph's 3 to
    5 % steeply down is not reached: the rest is the camera's black point
    and contrast under the air's veil (the display, #56), not the
    surface.
- **Clouds in the mirror.** The waves too small to show (`s2r`) spread
  what the sea mirrors over some ten to twenty degrees each way, so the
  sea shows the mean light of a wide patch of the clouds, never their
  single cells. Four facets stand for the spread, at every quality level,
  drawn anew for each pixel and frame (`mirrorSlope`): their slopes are
  normal numbers round the footprint's, of spread `sigma`, along the view
  only of those that face the eye (one from each quarter of that part),
  and across it a quarter apart. Each is weighed by its area as the eye
  sees it times its reflectance (`mirrorWeight`), and the mean of the
  reflectance over the same facets takes the place of the fitted factor
  above, so that the sea shows the mean of light times reflectance. Seen
  aslant, that smears a cloud over some tens of degrees of height, as a
  rough sea does. A base is seen through the air under it: what the air
  takes of the base's light, its own light gives back (`haze`, dimmed
  under the clouds). So a base low in the sky mirrors as light as it is
  drawn: under an altostratus at noon 0.09 to 0.11 of the unit from 3 to
  8 degrees up, where the sky as drawn has 0.08 to 0.09 and the mirror
  without that light had 0.03 to 0.07. That matters for the waves: a face
  turned away from the eye mirrors more (Fresnel) but a lower part of the
  sky, and with a base far too dark there the two cancelled: under a
  closed sheet the near waves had next to no relief. (Until December 2026 they were four fixed slopes, plus or minus
  `sigma` along and across the view. Near the horizon the two turned away
  from the eye counted for nothing, and the other two mirrored one height
  of the sky, some 18 degrees: each cloud and each gap at that height
  stood in the sea as a patch with a cut edge, an island, or a blue lake
  under an overcast. Low and Mid drew one of the four at each pixel and
  frame: with the slopes spread, that left grain in flight.) Each
  reads the cloud straight up through the shell where it meets the
  clouds' middle (four reads, from 0.2 km under to 1.8 km over it),
  smoothed over the patch it stands for (the spread of a quarter of the
  slopes at that distance and slant: kilometres towards the horizon), with
  the edge of the field as narrow as near (widened with the smoothing, it
  let nearly all the light through a deck far off, and the sea towards
  the horizon mirrored a white sky). From that depth the mirror takes
  what is left of the sky behind it and the base's light from the slab.
  It uses `throughDeck`, the sun's part times `DECK_LIGHT.x` and the
  sky's part from `2 cloudSky` at the base times the white
  surface's light there, `uSkyLight`, by the moon `SKY_UNIT` times `2
  cloudSky`, and the night sky's own light, seen aslant. Under a thick
  deck by day the reflection gives the sky more weight just as the base
  does (`baseSpread`). The mirror sees the bottom of the layer, so it
  takes the depth of the whole column and the lowest form value among
  the four samples in cloud. It leaves out the folds of the base.
  (Until #204 the
  sky's part was `2 multiScatter` at sea level, the air's mean light
  there, while the deck itself was drawn in `2 cloudSky`. Kept so after
  #204 moved the deck to the clouds' unit, the sea under an overcast deck
  came out a tenth brighter while the deck grew darker, and at dusk a
  warm grey under a blue-grey deck.) Mirrored
  along one direction, three samples up the layer made a deck's cells
  sharp dark ovals on a pale sheet, like wet sand; under a deck the sea is
  now a dull grey, darker than the sky and lighter towards the horizon, as
  in photographs. Without clouds the old blend stays, so that `cloud=0`
  draws as before, bit for bit.
- **Light from below.** `SEA`: blue light scattered back out of clear
  water, per unit of the light that falls on it. The twelve values lie
  within what Morel and Maritorena (2001) give for open-ocean water with
  0.03 to 0.1 mg of chlorophyll per m3 (their reflectance just below the
  surface, times 0.529 pi / Q above it, Q 3.5 to 4.5: 0.017 to 0.022 at
  430 nm and 0.0033 to 0.0042 at 555 nm for 0.1 mg, against the page's
  0.028 and 0.0038). From 11 km it is 1 to 6 % of the sea's luminance at
  the eye; the mirrored sky is 5 to 7 %, and the air in front of the sea
  nearly all the rest (72 to 94 %; measured 2026-11-28, #156), so a
  cloud's shadow outside the glitter is faint: mostly the shaded air
  under the cloud.
- **Foam.** Whitecaps cover `2.95e-6 U^3.52` of the sea (Monahan and
  O'Muircheartaigh, 1980). They are drawn from the waves of the picture,
  in three parts:
  - **Fresh foam, where a crest breaks.** Where the slope of the waves
    down the wind is over a threshold, the water is breaking: on the
    steep front of a crest. The slope is that of the middle band's longer
    waves (A of layer 1 of the wave map: the first 53 of the map's 96
    waves, read where the band is read; given `BODY` = 0.36 of a band's
    variance), with `CAP` = 0.25 of the long band's and 0.3 of the short
    one's. So waves of some metres break (waves a tenth to a third as
    long as the longest break most; Gemmrich et al., 2008), more of them
    on the front of a long wave, and the short ones fray the edge. A
    breaker is a ragged piece of the crest it lies on, from a speck to
    some metres, and it stands where the waves of the picture stand. It
    sends back `FOAM.x` = 0.5 of the light, white. (With the whole middle
    band, the crests of its shortest waves broke the foam into chains of
    specks. Read wide instead, to leave them out, the slope kept a share
    of its variance that depends on how the GPU filters: hence a channel
    of the map.)
  - **Which crests break.** The middle band's map repeats every ten of
    its longest waves (231 m at 12 m/s), and the short band's tile
    divides it: with those alone, a quarter of the breakers stood again
    one tile on (straight down from 0.3 km, the foam's correlation with
    itself moved one tile: 0.22 at 8 m/s, 0.28 at 12, 0.20 at 15). So a
    noise counts as slope too (R of layer 1 at 0.6 of the band's tile:
    some 6 to 46 m at 12 m/s; `GROUP` = 0.5 of a band's variance, for the
    fresh foam and for the aged): 0.06, 0.05 and 0.04. Tried first: the
    patches of rougher water (55 to 440 m), which gathered the foam into
    clumps 80 m wide; and the long band's slope across the wind, which
    made the breakers 28 m across at 15 m/s.
  - **The threshold gives the cover.** It is the one that a share `FRESH`
    = 0.3 of the cover passes, were the slope a normal variable of its
    variance (`tailAt`: the inverse of `tail`, Page's logistic form of the
    normal tail, 1977). A footprint that hides waves shows the share of it
    that is over the threshold: `tail` of the threshold less the
    footprint's mean slope, over the root of the variance hidden in it
    (`hid`: `h` of the long and the short band, of the middle band's
    longer waves what the footprint hides beyond the shorter ones, and of
    the noise what the footprint does not keep).
    Seen sharp that is a step at the crest; far off, where every band is
    its mean, it is the cover itself. One expression from near to far,
    and from light airs (the threshold out of reach: no foam) to the
    slider's top. Checked on the map: the mean stays within a third of
    the wanted share from a footprint of 0.2 m to one of 100 m.
  - **Specks, not a wash.** A footprint that holds a few of the waves it
    hides shows those few, as the glitter does (`footprintTilt`, the same
    numbers): their share of the hidden variance (`steep.w`, as `few`)
    moves the footprint's slope by a number drawn for the place. Foam too
    small to show stays separate specks, some pixels white and most none;
    without it, the far sea from 0.3 km and the whole sea from 1 km were
    a pale wash of soft dashes.
  - **Aged foam, where crests broke of late** (`dens`): the share of the
    water around that is over a lower threshold (`AGED` = 0.35 of the
    cover on average): the middle band's slope read `WIDE` of its tile
    wide (8 texels, and up to 20 along the wind from 8 to 18 m/s), a
    little down the wind (the crest has run on), with `LONG0` = 0.3 of
    the long band's as it is at the place. What that read hides is in B
    of the map, whatever the GPU's filter. A patch has no sharp edge, and
    some lie where no crest breaks now.
    - A **lace** of thin foam on the surface (`FOAM.y` = 0.18 of
      the light, grey-white). In a breeze its cover follows `dens`.
      As the wind rises from 10 to 15 m/s, blend in up to a quarter
      of the mean cover (`AGED * white`). This lets streaks run through
      the gaps between groups of breakers. The bubbles below the
      surface still follow `dens`.
      - The streaks are the parts of a noise field (R of layer 1)
        above the threshold for that cover (`drift`). A tile spans
        about `U^2 / 8` m across the wind. Its length along the wind
        grows from one width at 10 m/s to four at 20 m/s. Fit a whole
        number of tiles each way so the pattern repeats with the map.
        The mean over a large footprint tends to `drift` as the noise
        loses contrast (`keep` is the fraction of variance left).
      - Aerial observations distinguish breaking crests across the wind
        from streaks along it ([Kerman and Szeto, 1994](https://doi.org/10.1080/07055900.1994.9649511)).
        The blend and the stretch are choices for the picture.
    - Under it the **plume** of bubbles that the breaker left in the
      water: smooth, `FOAM.z` = 0.08 of the light times `PLUME`, the
      colour of white light that has gone some 3 m through clear water
      (the absorption of Pope and Fry, 1997): pale blue-green.
  - From far, the three add up to about 0.23 of the light over the cover
    (0.5 x 0.3, 0.18 x 0.35 and 0.08 x 0.35 x the plume's 0.8; Koepke,
    1984: 0.22; the page before: 0.23 to 0.30).
  - The sea does not move in time, only the aircraft: breakers stand on
    their crests and pass with the water. None is born or fades while one
    watches.
  - Before, a breaker was a white blob of a size and place drawn by lot in
    a cell of a grid (0.3 of the longest wave), with a trail of streaks
    3 to 9 times its length up the wind: from 0.3 km the same comet
    everywhere, pointing one way, 11 to 20 m across where photographs
    have pieces of about 3 m and specks; from 1 to 4 km equal dots.
  - Measured (2026-11-29; `look`'s foam measures, views away from the
    sun, main at #163 in brackets). Straight down from 0.3 km at
    12 m/s, 0.5 m to a pixel: half of the foam lies in pieces larger than
    126 px, 6 m across (1026 px, 18 m; a photograph from an aircraft,
    its scale estimated within a factor of 2: 3 m); the pieces are 1.7
    times as long as wide (2.4; photographs 1.8 to 2.0) and their long
    axes agree by 0.13 (0.42; photographs 0.1 to 0.55). From 0.3 km
    looking 30 degrees down: 2.5 times as long as wide (4.2). The foam's
    light over the water's, over the view: 8, 32 and 68 % at 8, 12 and
    15 m/s (13, 35 and 69 %): the cover is kept. Counted as pixels over
    2.2 times the water it is 1.3, 3.8 and 6.0 % (0.8, 2.0 and 3.3 %;
    Monahan 0.45, 1.9 and 4.1 %): the same foam in smaller pieces lights
    more pixels a little, and the page shows foam some 40 times the water
    where a hazy photograph shows 3 to 4 times, so that the faint aged
    foam counts too.

The shadow on the sea is the `tau` passed in: in `main`, the depth of the
low clouds (`low`, from `seaShadow`: the map, with soft edges) and of the
sheets above (`over`: the cirrus's `ciSea`) towards the light. It hides
the glitter. The water's own light and the foam take `down`, the light
that comes down onto the sea there as a share of what open water gets,
the light's own (x) and the sky's (y):

- **The light's own under the low clouds**: what comes straight through,
  `exp(-low)`, and what the clouds let down diffusely (`seaThrough`).
  That light leaves their bases over a wide patch: a place on the sea
  takes half of it from within the bases' height around (a matt base
  lights a level sea as `h^2 / (h^2 + r^2)^2`). So `LIGHT_TAPS` places on
  the bases' level (half of `SHADOW_TAPS`: 4), drawn by that weight and
  new each frame, each read the light's map: the depth of the cloud above
  that place towards the light, times the sine of the light's height (no
  less than `LIGHT_MU` = 0.03: a light on the horizon has lines some 37
  times as long through the shell as it is deep), is about the depth
  straight up; a slab of that depth lets `(0.5 + 0.75 mu0) / (1 + COLUMN
  tau)` of the light through (two streams, as `throughDeck`), of which
  `exp(-t)` came straight. Their mean is the diffuse light. Under a deck
  that is a slab's light. Under one heap among open sky it is that heap's
  small share: its shadow takes the sun's light off the water. (The
  estimate is rough under a low light, whose lines pass many clouds; the
  water then takes little of the light's own, by its cosine. The column's
  map would give the depth straight up, but the scene's program reads 16
  textures already, all Direct3D 11 gives it.)
- **The sky's under the low clouds**: `under`, the share that the air
  below the clouds keeps of the sky's light (1 to `UNDER` = 0.3 as the
  amount of cloud at the place, `underAt`, goes from 0.4 to 1; see [The clouds'
  shadow](#the-clouds-shadow)): the same under a heap as beside it,
  whatever the light's height.
- Before, the water under any cloud kept `1 / (1 + 0.1 tau)` of both, a
  slab's share at every shaded place: half the sun's light under a heap
  of depth 10, with no slab there; and never less than 0.42 of them,
  since `seaShadow` gives no more than a depth of 13.8, so the water
  under a thick deck was too light.
- **Under the sheets above**: `1 / (1 + 0.1 over)`, a slab where the ray
  meets the sea.

Measured on photographs from aircraft and from orbit (2026-11-28, #156):
outside the glitter a cumulus's shadow on open sea is 8 to 15 % darker
than the sea beside it under a high sun (from "none seen" from 11 km over
small heaps to 25 % looking steeply down under a lower sun), with soft
edges; in the glitter it is 0.1 to 0.45 of the lit sea. The page from
11 km, 25 degrees down, sun 78 degrees up: 0.93 before, 0.92 now (as
shown; the shaded air under the cloud is 4 of those points, whether the
air is read from the table or marched); from 3 km 0.89 before, 0.84
now.

With middle clouds, the mirror shows them too (`midMirror`), in the same
four directions (with or without low clouds): each reads the layer's
depth straight up, smoothed over a kilometre, where it meets the layer's
middle. From that depth: what is left of the sky behind, and the base's
light as their pass lights a base from below (two streams), seen through
the air under the layer (half the molecules, all the haze; what the air
takes, its own light gives back, lit through the layer). They stand
behind the low clouds in the mirror, dim the low bases and light them as
a sky, with half of what they scatter down, as the scene does (`midDown`;
before, the low bases in the mirror had only the clear sky's blue light,
and stood as dark blue streaks on a pale grey sea; they stay darker than
the layer's base there, as the low bases are). So the sea
under an altostratus is grey, not the blue of a clear sky. Their shadow
(`midShadow`) joins `over`.

## Land (a probe)

The map (`?land=1`, `LAND_ON` in JS) adds a surface pass once the
first picture is on screen. The compiler can reuse every startup program
between the sea and map views. The index request starts once that
picture is shown. The level 0 tile under the aircraft is requested first.
The extra program (`LAND_PASS`) waits a frame so the browser can present
the picture. A fence lets the GPU allocate the colour tiles before
the page checks for errors. A one-pixel draw lets the driver finish
its work while tiles download. The page waits on a GPU fence before
reading the exposure meter again or uploading the first bitmap.
Without a map it makes no tile requests and
binds a one-pixel texture for the scene's integer sampler.

- **Elevation.** `tools/make-relief.py` reads the 30 arc-second surface
  grid from [ETOPO 2022](../THIRD_PARTY_NOTICES.md#etopo-2022).
  It places the cell centres on the colour map's geographic grid.
  Negative heights become zero. Heights up to 9 km are encoded in
  eight bits along the sRGB curve to give the finest steps near sea
  level. Lossless WebP preserves those codes. Some basins and lakes do
  not follow the water surface. The colour mask and elevations come
  from different surveys and can disagree near a coast.
- **Height tiles.** Level 3 has eight tiles of 90° at 12 samples per
  degree (10 by 10 source cells averaged per sample). Level 4 comes
  from [the data site](development.md#publishing). It follows
  the eye in a 2 by 2 window of 9° tiles at 120 samples per degree.
  Its spacing from north to south is about 930 m. In each direction
  the fine grid hands over to the coarse one from 0.23 to 0.40 tile
  away. Across a join, both sides ease to the smaller fade of the two
  tiles over 32 samples. At a corner all four tiles count.
  An absent level leaves the coarser grid in place. A tile known to
  have no heights above sea level takes the surface down to zero.
  `?land=1&relief=0` skips both grids. An older index and a GPU unable
  to hold the height array also give the flat map.
- **Altitude.** `groundHeight` in `js/relief.js` decodes the same
  samples as the GPU and interpolates them below the aircraft.
  `state.terrain` holds that height in km. The eye, instruments and
  atmosphere use `state.alt`, the higher of the selected altitude and
  300 m above the ground. The field and copied URL keep
  `state.selectedAlt`. When the eye rises over a mountain the panel
  shows the actual altitude too.
- **Nearby terrain.** Below 200 km the browser can derive four 1.8°
  patches from the surrounding 9° tiles. The sample spacing is 6 arc
  seconds (about 185 m north to south). The source is still 30 arc
  seconds. These patches contain plausible small features, not survey data.
  The nearest patch runs first in short slices. It uses the parent tile's
  border for the filter and needs no further downloads. The browser skips
  flat blocks and patches beyond the visible area and its margin.
  It discards an unfinished patch if the flight has moved
  away. A missing patch leaves the 30 arc-second grid visible.
  - Before interpolation, a limited combination of second differences
    at one and two cells compensates for smoothing. We chose its weights
    by averaging each group of 5 by 5 back to the source grid. Separable
    Catmull–Rom interpolation gives the surface between those samples.
    Flat stretches use zero tangents at each end to avoid a ripple.
  - On rough slopes, waves with phases fixed to the Earth add grooves
    that run roughly downhill. Their angle accounts for the decreasing
    distance between meridians. Slopes, curvature and latitude limit the
    amplitude. The effect fades away towards the poles. An interpolated
    lower bound from the minimum of each original 3 by 3 neighbourhood
    keeps the filter from carving a pit beside a steep shore. Water and
    other surfaces below 60 m retain the original heights. The effect
    reaches full strength above 240 m.
  - The GPU and the altitude control both fade to the original heights
    between altitudes of 120 and 200 km. The GPU also fades out the patch
    from 0.26 to 0.40 patch widths from the eye, using the same edge and
    corner rules as the source tiles. The GPU filters the resulting grid
    linearly. Finer texture comes from the lighting.
- **Visibility.** `firstLand` searches the part of the view ray in
  the lowest 9 km of the atmosphere. Steps grow with distance from
  entry. Neighbouring rays under 9 km sample at the same distances so
  a ridge stays solid against the sky. Even a grazing chord fits inside
  479 steps. The spacing starts at 80 m near the ground, growing
  faster after the first 55 km. From orbit it starts at 120 m.
  Four bisections narrow the interval. A secant step between its
  endpoints, with up to 3 m extra on either side, estimates the hit.
  In this step the shader interpolates four local height samples itself
  to avoid hardware rounding of the weights. For a short ray it uses
  the difference of squared radii divided by their sum for clearance
  and the product of roots for the sea intersection. This keeps small
  distances when the two radii nearly agree.
  The view, Sun and Moon rays share one call to `firstLand`. The
  shader uses `LONG_N` for the search and slope loops to discourage
  the driver from unrolling them when the map first draws.
  A narrow ridge can still fall
  between samples. The first hit ends the view through the air and
  through low and middle clouds. Their coverage still comes from
  the weather controls.
- **Lighting.** Heights on either side of the hit give the slope.
  A second march towards the light estimates the shadow of ridges.
  Four pairs of closer samples locate the ridge nearest to blocking
  the light, measured in apparent disc radii.
  Finer variations of slope and exposed rock on snowy faces come from
  noise fixed to the globe. They do not change the silhouette.
  Two texels in an extra row store the fractions of the Sun and Moon
  visible over the terrain, each estimated over 16 directions. These
  dim the glare, the Sun's rays and the sharp forward peak of haze
  against a mountain. This approximates the shade in the air between
  the ridge and the eye. The entire sky above the ridge stays lit.
- **Photography.** With `?land=1&aerial=gsi` and relief, the surface
  program also defines `AERIAL`. It reads zoom 14 of
  [GSI Tiles](../THIRD_PARTY_NOTICES.md#gsi-tiles) near the aircraft.
  The centre must be within 24–46° N, 122–146° E and less than 14 km
  above the ground. The actual coverage is smaller. The visible part
  of a circle of radius 3.4 tiles, with a margin for relief and turns,
  fits an 8 × 8 texture. At 35° N a tile spans about 2 km.
  - The CPU computes the eye in Web Mercator and sends only the
    remainder within the texture. `aerialColour` works relative to
    this point. It integrates the local Mercator scale to third order
    in the change of latitude. The two gradients include that scale.
    The last mip has eight texels per tile. A missing neighbour lowers
    the weight to zero before a bilinear read can cross into it.
  - Each new tile fades in over 600 ms. The effect fades away
    from 2.1 to 3.4 tiles and from 8 to 14 km above the ground.
    The ratio of local luminance to a filtered sample restores
    street and field contrast. The tint mixes in some photographic
    colour. The surface pass still applies the terrain lighting and
    uses the map for water. Survey dates, shorelines and shadows
    in the photos can disagree with the simulation.
  - Requests go to GSI one at a time, with at least 100 ms between
    the end of one and the start of the next. A 404 leaves the
    existing map in place. Other failures stop further photo requests.
    The page keeps the current texture in memory. It makes no offline
    copy. At rest the map status includes pending photos and fades.
    In flight they can arrive after the map is ready. `__land().aerial`
    reports completed uploads, bytes, misses, pending work and errors.
- **Land cover.** `tools/make-cover.py` builds level 5 from the
  [2017 Copernicus classification](../THIRD_PARTY_NOTICES.md#copernicus-global-land-service-land-cover-100-m)
  used for colour. It keeps one water bit per sample at 1/1008°
  (about 110 m north to south). Four bits, in row order, occupy the low
  half of a byte. The high half encodes the counts of built-up cells
  `u` and crop cells `c` in that block as `u*(11-u)/2 + c`.
  Code 14 with water means sea, 14 without water means four built-up
  cells and 15 means use the coarser map. This last case includes
  open sea far from the surveyed coast, where Natural Earth can still
  supply an island. A tile spans 2° and includes 16 extra samples on
  each side. Four 1024 × 1024 tiles fit in 4 MiB (`R8`, unit 22,
  slots 56 to 59). They load below 68 km. The mask fades between
  altitudes of 34 and 68 km, between footprints of 36 and 110 m and
  between distances of 0.23 and 0.40 tile along either axis. Shared
  borders use the smaller fade of the adjoining tiles.
- **Shorelines.** `coverAt` reconstructs the water fraction from the
  bits with a widened quadratic B-spline. A second interpolation uses
  the four nearest samples with cubic easing in each direction.
  It bounds the first estimate, so a one-cell-wide river or island
  keeps its centre. Up to six bands of noise break up the edge.
  They weaken in developed areas and drop out as their wavelengths
  approach a pixel. With valid data at full weight, adjacent samples
  of the same class stay connected along their row or column.
  The last step cuts the bank to the width of a pixel. A channel
  with no water colour of its own gets a dark tint inland.
- **Fields and towns.** `groundDetail` varies the base colour with
  noise at several scales. Built-up and crop counts control how much
  of a shared texture to use. `tools/make-parcels.py` fills periodic
  Voronoi regions with streets, yards, roofs and farm plots using a
  fixed seed. The red channel holds towns and alpha holds fields.
  A value of 128 is neutral. Each hemisphere uses a stereographic
  projection, blended across the equator. The shader uses the
  projected pixel footprint to select mip levels. The texture
  (`land/parcels.webp`, unit 2, 1536 × 1536, about 12 MiB with mips)
  loads once the first cover tile arrives. These details change the
  surface colour. The elevation grid still determines the silhouette.
- **Between passes.** One `RGBA32UI` texel per scene pixel holds
  the hit distance (zero for sky), three 10-bit land channels, three
  8-bit water channels and a weight, and two half floats for the
  land fraction and direct light. The two colours use square roots.
  The pass costs 16 bytes per pixel plus at most one row. The height
  array uses another 39.6 MB on the GPU. The page keeps up to 14.8 MB
  of source codes and 19.8 MB of reconstructed heights in memory for
  sampling beneath the eye, apart from temporary work buffers.
- **The tiles.** Levels 0 and 1 in `land/` beside `index.html`, level 2
  on the data site (`base`, below): NASA's Blue Marble: Next
  Generation, the base map of August 2004 (no relief, no bathymetry), from
  its full resolution (500 m a pixel, 240 a degree; see
  `THIRD_PARTY_NOTICES.md`; `tools/make-land-tiles.py` builds them). Three
  levels, each in square WebP tiles of 1080 texels plus a border of 16 of
  their neighbours' on each side (1112 squared), `land/L/ix_iy.webp` (ix
  east from 180 W, iy south from the north pole):

  | Level | Texels a degree | At the equator | A tile | Tiles |
  | --- | --- | --- | --- | --- |
  | 0 | 12 | 9.3 km | 90 degrees | 4 x 2 |
  | 1 | 60 | 1.9 km | 18 degrees | 20 x 10 |
  | 2 | 240 | 0.46 km | 4.5 degrees | 80 x 40 |

  RGB: the colour (of the land and of the water, below); A: the share of
  land. The share comes from
  Copernicus's Land Cover map at 100 m (2017; its permanent inland water and
  open sea are water), taken by area over each source pixel (4.2 x 4.2 of
  its cells): turbid and green water (the Amazon and its mouth, the Rio de
  la Plata, the Bohai Sea) is water. Where that map has no land, Natural
  Earth's land and lakes at 1:10 million decide: on the remote islands it
  leaves out (Tahiti, Samoa, Guam, Kerguelen, South Georgia; the two maps
  meet in the open sea, 4.6 km off Natural Earth's coast, where both are
  sea), where it has no data, and beyond its latitudes (north of 78.25 N,
  south of 60 S; over the last 0.25 degree inside those lines the two are
  mixed, so that Spitsbergen and Greenland show no seam); there its land is
  water where the image shows its own flat open sea, as its coast is a few
  pixels off the image's, more in north Greenland and round the Antarctic
  Peninsula; and an island of its of which the image shows no colour of
  land at all is dropped (a wedge of open water in the Maldives). Ice in the image
  (every channel at least 170: the ice shelves) is land. North of 83.7 N
  (`POLE_SEA`), where no land lies, the image is taken as the open sea: it
  holds there the fill of its polar cap, whose seam along 180 degrees
  (white smears up to 7 degrees of longitude wide from 83.8 N to the pole,
  and its first rows) the ice rule took for land, drawn as pale wedges
  from the pole. Level 2's alpha is
  that share; level 1 is the 4 x 4 mean of level 2 (its alpha the share
  of land of the texel), level 0 the 5 x 5 mean of level 1. On the land
  within 2 source pixels of water or of the colour of water, the colour is
  that of the land further in: no sea-coloured fringe is drawn as land. On
  the water the colour is the water's: the image's own open sea (a flat
  colour, sRGB 2, 5, 20, painted where it has no measure, and the halo its
  coding left round it) as that flat colour; its measured water as its
  colour where that is a colour of its own, brown, green, tea-black,
  turquoise or pale (its distance from the line of clear water, k times
  the flat colour, over its brightness: the Amazon, the Rio Negro, the Rio
  de la Plata, the Bohai Sea, the Maldives' reefs), mixed into the flat
  colour over a pixel or two where wide water meets the open sea (a plume,
  a turbid coast: more than a fifth to two fifths of the pixels within
  some 4 are its own colour); a reef's rim or a lagoon a pixel or two wide
  among the open sea is kept whole, as sharp as the image's, and the halo
  round the flat colour is that colour only where it has no colour of its
  own (a dim rim lies within it); else the flat colour. Water that the
  image shows in the colour of the land round it (within 6 to 16 levels:
  a narrow river, a flooded forest the map calls water) has no colour of
  its own to give. Its measured deep
  water is darker than its flat sea ((0, 0, 8) off Naples, in the
  Maldives' basin, in Lake Superior), darker than clear water is: that
  counts as the open sea. Within 2 source pixels of land, and where it
  shows the land's colour, the water's colour is the mean of the water of
  a colour of its own within some 3 pixels, falling to the flat colour
  where there is little of it. A texel's colour is the mean of its
  land's and its water's by its share of land. A tile with neither land nor
  water of a colour of its own is not written; `land/tiles.json` lists the
  tiles of each level that are (as `land`). Each level names where its
  tiles are fetched from (`base`: the directory that holds
  `K/IX_IY.webp`; empty, beside the page; `--base` of the tool): levels 0
  and 1 are beside the page (`land/0`, `land/1`), level 2 is on the data
  site, https://sf624.github.io/sky-land/v1/ (see
  [Publishing](development.md#publishing)). On another host they are
  fetched with CORS, as GitHub Pages serves them. A level may also list
  the tiles of its land that are there (`only`: the others are not known,
  and the coarser level shows; the test tools' index has it, the page's
  never: see `tools/README.md`). A tile that is
  not there, or a host that does not answer, leaves the level under it
  in its place without a word from the page (see `landMiss`; the browser
  itself still logs each failed request).
- **Colour on the GPU.** One array on unit 31, `SRGB8_ALPHA8`, 1112 squared, 40
  layers with all their mips (264 MB), trilinear and anisotropic: layers 0
  to 7 hold level 0, 8 to 23 a window of 4 x 4 tiles of level 1, 24 to 39
  one of level 2. A window is 4 x 4 tiles round the eye; a tile's
  layer is its slot `(ix mod 4) + 4 (iy mod 4)` in its level's sixteen
  (`landWindow`), so that a window moves a column or a row at a time and
  the others keep their layers. A new window has the eye in its middle
  tile's width (1.5 to 2.5 tiles from its edges), and is kept while the
  eye stays 1.25 tiles from them: an eye going back and forth over a
  tile's middle fetches nothing again (in between, the level fades out
  towards the tiles past the window's edge, as towards any tile not
  there). `uLandSlot` (per layer: ix, iy, fade, kind)
  says what each layer holds; `uLandEye` the eye in level 1's and 2's
  tiles.
- **Loading.** After the first picture, `makeSky` requests the index
  (`land/tiles.json`) and prepares the map pass. Once both are ready
  it allocates the arrays and requests the global tiles.
  Each frame `landTick` asks for the windows' tiles, the nearest to the eye
  first, two fetches at a time. For level 1, the browser can skip tiles
  beyond the horizon in every viewing direction. It bounds the visible
  region by the sum of the horizon angles at the eye and a 9 km summit.
  It allows for the eye rising to 9.3 km as heights arrive, then adds
  one degree for flight and the blend with adjacent tiles. The window
  keeps its 16 layers. A tile already there stays until its slot moves.
  A tile is decoded off the main thread
  (`createImageBitmap`). Each upload has its own task. `landPut` decodes
  heights from the red channel to km, uploads the cover bytes unchanged
  or builds colour mipmaps in `land.one` and copies them into the array. The tile fades in over
  0.5 s of the page's time. (The array's own `generateMipmap` made the
  mips of all 40 layers for each tile: on Direct3D 11, RTX 3090, 0.85 ms
  of the GPU a tile, median, against 0.25 now; the picture is the same
  within the frames' noise.) With `?timing` the console has each tile's
  time on the main thread and on the GPU. A tile without land takes its layer at once (fading in as well),
  with nothing fetched. A fetch has 20 s (`LAND_WAIT`); a tile that does
  not come is tried again after 2, 8 and 32 s while a layer still wants
  it, then given up (`landMiss`). If the GPU has no memory for the array,
  the land stays off and the page goes on. Until level 0 is there, and if it fails, the sea is
  drawn. `window.__land()` says where it is and what the uploads cost
  (and the sun as placed for the tables, the compass's heading);
  `data-land` on the hero tells the test tools when the tiles the view
  wants are on and drawn at their full fade (`ready`; `loading` meanwhile
  and while a tile waits to be tried again, `failed` when one was given
  up; not there without `?land=1`).
  The debug panel reports this state. Until the initial load finishes,
  `mapNotice` also shows the progress at the top right. When space is
  tight, the debug panel replaces the notice. Routine tile changes stay
  quiet. A failed index or program leaves a map unavailable message.
  A missing required tile leaves a map incomplete message.
  The tile index on its own changes no pixel. Its arrival leaves the
  running mean alone. While a tile fades in, the frames go on as while the exposure
  moves (`landEasing`): the picture follows within a few frames, and its
  mean over frames is not started again (counted as a change of the look,
  each tile restarted it, and a flight showed the clouds' grain for half a
  second).
- **The place.** The eye's place on the Earth is `lat` and `lon` at the
  start, the page's -z north there. The way flown since turns the page's
  axes round the Earth's centre, a step at a time, along the way the step
  points in the eye's own axes (`landStep`, `state.landTurn`): a flight
  follows a great circle, over the poles and across 180 degrees as
  anywhere, and the ground moves under the eye as the eye moves in the
  page (on a flat map of degrees, the probe's first mapping, the ground
  slid sideways: 15 km flown north after 2000 km east at 60 N went 8 km
  east). A great circle and not a rhumb line, because a rhumb line keeps
  the page's -z north, and north cannot stay one way over a pole: the
  ground would turn half round under the eye there. So, flown far, the
  page's -z is no longer north; the sun, the moon and the stars turn with
  the page's axes (`landSky` in `celestial`), so that they stand where
  they stand over the place reached at that moment, and the stars' north
  is the land's. In flight they follow the axes every frame (`celestial`,
  their uniforms), and so do the lights' heights. The tables made from
  them follow the sky as last placed (`state.placed`, `placed`), placed
  again each time the axes have turned by 0.02 degrees (`LAND_SKY_STEP`, a
  third of a pixel, some 2 km flown): the air's table is then made again a
  part a frame over 16 frames (`LUT_SPREAD`, `lut.job`), each part for the
  lights of its frame (it is the same for lights turned round the
  vertical: the scene reads it from the stronger light's azimuth, this
  frame's), the light's depth map a layer a frame (its layers left stale,
  `m.old`), the sky's light on the clouds and the meter's weights at once
  (cheap, or on the meter's own reading). Made again every frame, the
  tables cost 5.4 ms a frame more on Direct3D 11; made at once at each
  placing, the frames that did took as long, some four a second at
  30 000 km/h, and the sun and the stars moved in steps of up to 0.02
  degrees. (The clock and the panel's latitude and longitude stay the
  start's. The HUD's compass shows the bearing at the place under the eye,
  `landBearing`: flown far, the page's north is no longer north there. A
  read-only line of the panel, under the longitude (`#landOut`, only with
  `?land=1`, `landSayPlace`), says that place (`landPlace`) and the local
  solar time there: the sun's hour angle at that longitude, from the sun
  the picture draws (`state.sun`, turned to the Earth's axes by
  `landAxes`). The sun's place on the Earth is fixed at the moment of the
  start (the turn only carries it to the eye's axes), so flown east by 15
  degrees the time is an hour later, the equation of time being the sun's
  own. It is written when its text changes, at most four times a second
  and when a slider moves; on the UTC clock it is the solar time of the
  place, not the clock's UTC.)
  Copy URL saves the flight rotation in `turn` as two angles for the
  local vertical in the original frame, then the remaining rotation
  around it. The independent weather offset `at` repeats along a flight.
  `uLandFrame` holds the page's axes there (x west, y up, z
  south) on the Earth's: a point of the sphere `RG` is turned into its
  latitude and longitude exactly, from orbit too. The weather knows
  nothing of the land.
- **Precision near the ground.** `groundOrigin` starts with the
  double-precision frame. It splits the point below the eye into
  whole kilometres and a remainder on each Earth axis. It also
  supplies the 2° tile number, offset in that tile and fractional
  coordinates of the two parcel projections. `groundStep` forms a
  small offset from that point. For a unit normal `n` in the local
  frame it evaluates `n.y - 1` as `-(n.x²+n.z²)/(1+n.y)`.
  The shader computes nearby angular differences before adding the
  tile number, including across 180°. Distant and near-polar hits use
  the global height mapping. The noise hash uses integer lattice
  addresses, with the fraction taken from the local offset. For
  slopes, each rotated lattice advances an integer number of cells
  per 32 km along each axis. Moving the origin across that boundary
  keeps the same lattice.
- **Drawing.** `materialAt` uses `landLevel` at the surface hit.
  Each colour level is read with `textureGrad` along the pixel's
  footprint on the ground (as the sea's, turned into degrees east and
  south), from the finest, each over what is left of the coarser: a level
  weighs by its tile's fade, by the footprint (a finer level hands over to
  the coarser from 2 to 4 of its texels across, 16 to 32 along: so it reads
  its mips 0 to 2, and along up to 16 texels and the filter's own past the
  pixel, more than the border's 16 only at the end of the hand-over, where
  it weighs nearly nothing), and by the
  distance from the eye (from 1 to 1.5 of its tiles: always inside its
  window, and smooth in time as the eye moves). A tile not there leaves
  its place to the level under it, level 0 to the sea, and its neighbours
  fade out towards it over their last 16 texels (`LAND_EDGE`): both sides
  of a tile's edge weigh the level by the product of the tiles that meet
  there (their fades in time, 0 for one not there), so that no line shows
  along the edge of the tiles published, beside a tile that failed, or
  while one loads (from 3 km over the edge of level 2's test tiles at
  22.5 E, a step of 4.3 levels along a straight line before).
  At close range a join can still show between two loaded tiles. WebP
  keeps the mask exactly but can give the same border texel slightly
  different colours. On level 2, `landRead` blends the copies over two
  texels on each side, in both directions at a corner. It samples the
  same ground in both images, including in the reads round a coast.
  A missing image contributes nothing. The extra reads fade out as the
  footprint grows from half a texel to two texels along its longer axis.
  Where the footprint is smaller than a texel, the mask through a cubic B-spline
  (four bilinear reads, after Sigg and Hadwiger, 2005), whose half is a
  smooth curve: read bilinearly it bent at every texel's edge, and from 11
  km a coast was a chain of straight pieces 7 km long. The latitude comes
  from the distance to the Earth's axis (`atan`), not from `asin` of the
  height along it, whose steps near a pole (6e-8 in a float) made rings
  some 2 km apart round it, and wedges of 72 S's coast round the south
  pole where it came to the pole itself (the tile's other edge). The coast
  is as sharp as the footprint where the texels are larger than it, and the
  mask's own mean where the footprint is as large as a texel
  (`smoothstep` round a half, as wide as the footprint over the texel,
  0.002 to 0.5). Along a coast the land's colour and the water's are
  taken apart: a texel's colour is the mean of the two by its share of
  land, and read as it is, the water took the land's colour over a texel
  or more (a pale rim along every coast, the land's colour as the water's
  body under the sky's mirror) and the land the water's. Four more reads
  round the pixel, a texel or more off along the footprint's axes, and the
  read at the pixel give the land's colour from those that are most land
  (each weighed by its share to the 8th power) and the water's from those
  that are most water, taken in smoothly as the share at the pixel leaves
  0 or 1. Those four reads take a footprint along of at most 8 texels
  (`LAND_REACH`), and offsets to match, so that they stay some 14 texels
  from the pixel, inside the border: uncut they reached 20 texels at a
  footprint of 16 along and 36 in the hand-over, where past the border the
  edge's texels repeat and the two sides of a tile's edge could read
  different colours. (No seam could be seen even so: such footprints lie
  on the far, grazing ground, from 11 km in the haze of the horizon, from
  100 km some 450 km off, where cutting the reads moved 19 pixels of two
  million by 4 levels at most.) (Least squares on the reads, as means of two colours, smeared a
  pale halo over the sea: the tiles' lossy coding gives the texels next to
  a coast the other side's tint.) The land's colour is decoded from sRGB, its luminance mapped to
  `0.5 Y^0.6` with its hue kept (the map's colours are a picture's: a
  forest 0.018 and the Sahara 0.42 of luminance, where they reflect some
  0.045 and 0.3; a guess for the probe), and turned into a spectrum by three
  smooth bands mixed so that each channel has its own colour in the sun
  (`landBasis`). The ground is matt: the light's own through the air and
  the clouds (`down.x`, as the sea's body) and the sky's (`down.y` times
  the light of the sky at the ground, as the sea's body). The sea's light
  is made apart and added by what is not land, and not computed where all
  is land: no waves, glitter, foam or mirror inland. (Made in the pixel's
  light and mixed back with a copy of the light from before, it was not
  weighed at all on ANGLE over Mesa's Direct3D 12, the GL of WSL: the copy
  read as the light after the sea, so every coast had all of the sea's
  light and the land's over it, a pale line 2 to 3 pixels wide from 11 km,
  brighter than either side.) The air and haze in front stop at the
  first surface. The ground receives the clouds' shadows.
- **The water's own colour.** The water's colour is read as the land's,
  level over level; a tile without an image and what no level covers count
  as the open sea's flat colour. Its distance from that colour, in levels
  of sRGB (the largest channel's), says how much of it is the water's own:
  none up to 4 levels (the tiles' lossy coding moves the flat colour by up
  to 3 near a coast), all from 12; and only where a read near is mostly
  water (`LAND_PURE`: from none of it where the purest read the coast's
  four and the pixel's give is 0.6 water, to all at 0.9). A channel
  narrower than two texels, and the band along a coast, give a water's
  colour that holds the land's and the coding's tint of it (the 4:2:0
  chroma of a texel next to land is the mean of the two): drawn, pale
  green rims along the Amazon's channels, and narrow channels the colour
  of the land round them; there the body is the sea's. The sea's body (`SEA` in `addSea`, the
  light scattered back out of the water) is then that colour as a
  reflectance, mixed with the sea's own by that share (`seaBody`). The
  water's colour is decoded by undoing the map's own stretch (Stöckli et
  al., 2005, table 1: a cubic from MODIS's reflectance to the level, through
  25 % at 179 and 75 % at 240, that gives the open sea's 0.2, 0.55 and 2 %
  its 2, 5, 20), not by the land's guess: that lifts dark colours some
  fivefold, and water a few levels off the flat sea drew a pale rim along
  every coast: a brown river sends back brown light, a reef
  turquoise, the Rio Negro next to nothing. The mirror of the sky and the
  clouds, the glitter, the foam and the air in front are the sea's. Over
  the open sea the share is 0, and the sea is the page's own. Nothing of
  it depends on the eye's, the sun's or the moon's height; it is
  continuous wherever the tiles' colour is (filtering, mips, levels,
  fades).
- **Not reworked.** The air's tables take the ground as `ALBEDO` = 0.07,
  the sea's: over a desert (some 0.35) the sky's light from below and the
  light on the clouds' bases are those of a sea. The exposure meter meters
  the bright ground as it meters anything else.
- **Samplers.** Including the map, the final pass has 14 samplers at
  Low, 15 at Mid and 16 at High and Max. The last two use all the
  sampler slots Direct3D 11 provides. Reading the surface in one
  texture keeps that count unchanged when the map is on.

### Land surface pass resources

- **Creation and pending work.** After the
  [first picture](#from-the-address-bar-to-the-first-frame), `landFetch`
  sets `land.state` to `loading` and requests the index. In parallel,
  `prepareLand` waits a frame, links `fs` with `LAND_PASS` (and `AERIAL`
  if enabled), waits for the compiler and checks the link. It copies the
  shared uniforms with `fixedFor`, then publishes `mapProgram`. The program
  and attached shaders stay in this `makeSky` call's `programs` list.
  Once the index and program are ready, `landFetch` allocates tile storage,
  draws once into the existing one-pixel `material.target`, and sets
  `land.state` to `ready`. The `land.warm` fence delays tile uploads and
  meter polling. Regular draws also require at least one successful upload.
- **Inputs and ownership.** The renderer's `land` holds the tile arrays,
  upload scratch (`land.one` and `land.frame`), and slot and fade state.
  `landPut` uploads tiles, `buildPatch` uploads refined heights, and
  `loadParcels` uploads field detail. `landTick` updates windows and fades
  and uses the retained CPU height tiles to update the shared `state.terrain`.
  The pass samples the uploaded inputs, including the optional atlas owned
  and uploaded by `aerialLayer`. See [the texture table](#textures-made-at-start).
- **Output and readers.** The renderer's `material` holds the `RGBA32UI`
  output and framebuffer. `materialSize` binds a one-pixel texture while
  the map is off or pending. On stage 1 with the map ready and a tile
  uploaded, `drawSteps` runs `LAND_PASS` before the clouds and scene.
  [`relief.glsl`](../glsl/scene/pass/relief.glsl) writes hit distance, packed
  material and slope light, plus Sun and Moon visibility in an extra row
  when relief is on and there is room. The scene reads the material and,
  with relief, the distance and any disc visibility.
  The low and middle cloud view passes use the relief distance to limit their
  marches. Unit 31 holds `uLand` as a 2D array and `uSurface` as a 2D texture.
  `colourPut` borrows that 2D binding for `land.one` and clears it.
  `materialSize` rebinds the output before the next stage 1 draw.
- **Normal lifetime and failure.** Uploads close their bitmaps and `settle`
  deletes a completed fence. `materialSize` deletes and replaces the output
  texture on resize and reuses the framebuffer. On a live context,
  `landStop` handles map setup failures at the current quality. It clears
  queued work, closes the aerial layer and deletes the tile textures and
  `land.one`. Only the colour allocation's out-of-memory path explicitly
  deletes `land.frame`. Stage 1 falls back to a one-pixel output. The program
  and output framebuffer have no explicit teardown. `makeSky` returns a
  draw function, and normal page exit relies on browser cleanup.
- **Context loss and quality retry.** Loss invalidates the GL objects and
  `webglcontextlost` sets `lost`. `alive` ends pending compile or fence waits,
  and tile work drops results at its loss checks. The index request and
  ordinary tile requests have no renderer-wide abort. The aerial layer
  closes on loss or when the renderer's signal is aborted. A failed
  startup aborts its attempt and tries a lower level if available.
  A [quality restart](#quality-levels) also aborts the previous attempt
  and drops its draw function. Aborting sets `lost` in that renderer,
  so a late tile cannot bind its texture on the reused context.
  `freshContext` waits for restoration if lost, or requests loss and
  restoration when `WEBGL_lose_context` is available.
  The next `makeSky` creates its own storage and defers the pass again,
  keeping the page's flight state and shader sources. With a live context
  and no loss extension, `freshContext` returns without resetting the
  context or explicitly freeing the old GL objects.

## Middle clouds

`midDensity`, `midClouds`. A second shell of cloud over the low clouds':
altocumulus and altostratus, from `midbase` = 5.2 km up, 0.4 km deep as
cells and 1.2 km as a sheet. The panel's slider "Middle clouds" (`mid`)
sets its amount, 0 at first. Its form, base and depth have no control of
their own: a weather of the list sets them (see [Weathers](#weathers)),
and `midform`, `midbase`, `middepth` and `midrolls` in the address win
over it (`state.midLayer`, `uMid` and `uMidRolls` in `fs`). `midrolls`
says how many of the map's regions stand in rolls: 0.5 at first, about
half; 0 none; 1 all.

- **Base height.** `midbase` sets the requested height from 1.5 to 9 km.
  The renderer sorts entire layers by their mean distance along each
  ray. Where two layers overlap, that order can be wrong. To keep the
  layers apart, `midUniform` in `js/state.js` raises the base to the
  estimated top of the low clouds (`lowTop`) when necessary. It keeps
  the requested height so the middle layer can sink again when the
  low clouds clear.

  With the usual low cloud settings, the estimate is about 2.4 km
  for a closed deck, 3.9 km for heaps and up to 5 km with towers.
  It varies with the depth of the deck and the allowed height of the
  towers (`low.towers`). A request of 5 km or higher always stands.
  The bounds come from the map of cloud tops (`uTops`) across the
  256 km weather map. Smooth transitions between bounds keep the
  middle layer steady as the slider moves. Below 0.05 cover the
  estimate falls to zero as the sky clears. Even at a cover of 0.02
  a few isolated heaps can still stand more than 3 km high.

  To leave room for the middle layer, `cloudShape` fits these heaps
  into the space between their local base and the base of the
  middle layer. `uLowLimit` gives the ceiling and the extra height
  in km. The field samples a taller column in the space available,
  so that each heap keeps its crown as the ceiling falls. Clipping
  the tops at the ceiling left flat white plates. The light maps
  sample the same field. The original map of tops still bounds it.
  With the middle layer off or at 5 km and above, the low clouds
  have the full shell to themselves.

  Raising the low base also raises the lowest allowed middle base
  (1.5 km). Without this allowance the ceiling can descend below
  the last heaps and erase them altogether. Keep the full lift
  even at the first step of low cover (0.01). Ease it back to zero
  over that last step. With the low layer off, its base is ignored.

  Both layers can be sparse. At the first step of the middle cloud
  slider (0.01), start that layer above the few remaining low heaps.
  Otherwise they could lose more than 2 km of height in one step.
  Ease the middle layer down to its usual bound by 0.1. Also release
  it as the low cover drops below 0.01 or below the middle cover
  if that is even less. With no low cloud the requested height holds.

- **Only where there are any.** A page that never shows middle clouds
  compiles and draws what it did before they existed, call for call. In
  the text of `fs`, their lines stand between a line `//[ middle clouds`
  and a line `//]`; lines after `//| without` in such a block are those of
  a program without them. `midLines` in the JS gives `link` the one text or
  the other, so the text without them is the old one, line for line (each
  line taken out leaves an empty line, so that the line numbers hold). Their
  programs are `fs` with their lines: the scene (which joins the layer
  in), `MID_PASS` (the layer along each ray), `MID_MAP` (its depth
  straight up) and, where the level has the air's table, `AIR_LUT`; and
  the five small programs of the shader `rolls`, which grow the map of
  the rolls (below) and are deleted once it is made.
  - A page that starts with `mid` over 0 compiles them with the others,
    and its scene and its air's table are theirs (`midFirst`); the map
    of the rolls is grown behind the loading screen, after the noise.
  - On any other page they are compiled when the slider is first raised
    (`midWanted`, called by each frame while the amount is over 0): linked
    at once, then asked a frame at a time whether they are done
    (`KHR_parallel_shader_compile`), while the frames go on without the
    layer; a picture that has settled stays, and the frames go on undrawn.
    The map of the rolls is grown meanwhile, from the frame the slider is
    raised in (`roll`, `rollLink`): its five small programs are linked at
    once, and from the frame they are done in, a batch of its draws a
    frame (`batcher`: 8 stages at first, up to 64 while the GPU is through
    a batch by the second frame after it, never a batch before the last
    one's fence has passed), so it is ready before the long programs are.
  - On ANGLE's Direct3D 11 in Chromium (Chrome and Edge on Windows), the
    same programs are compiled ahead in a WebGL context of a worker of the
    page's own (`ahead`): there the scene takes some 11 s, and the first
    draw of the air's table into its seven targets compiles it again while
    the GPU process waits 0.6 s. The GPU process keeps the programs it has
    compiled, and such variants, for every context of the page, so the
    page's own link when the slider is first raised takes some 0.1 s, and
    its first draw of the table no time. The worker links `MID_PASS`,
    `MID_MAP`, the five programs of the rolls and `AIR_LUT` while the page loads, and draws the table's
    program into a pixel of seven targets (the GPU process waits for it
    while the long programs of the page still compile); the scene once the
    first picture is shown (with the others it held the first picture back
    by 3 s). Then the worker loses its context and ends. A slider raised
    before it is done waits for it (`midWanted`; at most a minute), then
    links. The worker can reuse the context from `prepareDevice`.
    A worker failure, a timeout or context loss ends that attempt.
    The page can still build the same programs on demand. The other
    rendering paths skip this advance compilation.
    Then `midSetup` sets their uniforms, makes the light's map anew with a
    fifth layer, and the next frame draws the layer (a change of `look`).
    On Direct3D 11 the wait for a weather with middle clouds, chosen 5 s
    after the first picture, is what it was without the rolls (8.6 to 9.4
    s against 8.4 to 10.2 s, the scene's compile ahead, and the longest
    gap between frames 81 to 82 ms against 78 to 84; `d3d switch`, three
    runs each, 2026-11-27). The map is started before the worker is done:
    started with the long programs' links, after it, its frames came on
    top of the wait (9.0 to 9.5 s against 8.6 to 9.2 s).
    Without the extension the first frame after waits for the compilers,
    once, as for the cirrus. If a program fails, the page stays without
    middle clouds (the error goes to the console).
  - With the amount back at 0, the frame is drawn by the programs without
    them again; the passes' third layer and the map's fifth stay.
- **The density** (`midDensity`), from the noise of the low clouds
  (`uNoise`, `uHeads`) and the weather map read elsewhere on it:
  - *cells* (`midCells`, `midform` = 1): a map of cells in the layer's
    plane, the same at every height, and a profile over it. The map is the
    noise's Worley cells (1.1 km, 540 and 270 m) read on an oblique cut
    through the noise's tile (`MID_CUT_X`, `MID_CUT_Z`: whole numbers of
    tiles in the weather map's 256 km, so it repeats with the map and no
    sooner), at a depth in the noise that wanders with the weather map;
    the lumps and the fine noise are read aslant through their tiles
    likewise. On a level slice the same tile of cells stood everywhere
    (the map only slid it), and the lumps repeated every 1.27 km: from 20
    to 40 km up the field was a lattice, and ranks ran to the horizon from
    any height. (Until #135 the cut was read at the sample's height too:
    cells cut from noise in three dimensions, torn every way, an even
    popcorn of crumbs from above and white lumps from below.)
    - *A cell* (`MID_CELL`) is the part of a Worley cell over the field's
      threshold: an upright dome, as high as the noise stands over the
      threshold (less for the tallest, so that they do not all end at the
      layer's top), over a shallower bowl whose depth differs from cell to
      cell (all down to one floor, a packed field seen on edge had a ruled
      line for a base). The noise is taken so steeply that its lowest
      sixth stays under the threshold of the closest field: packed cells
      keep a net of seams between them, as a perlucidus has. The
      threshold is the field's (the amount, the map, the noise's cells of
      1.1 km and its swell): it says where cells stand, run together or
      shrink apart; the map's other channels move the place in the noise.
    - *Fields.* The layer is fields of cells with ragged edges, clear
      lanes and gaps between them, tens of km across (`MID_EDGE`): the
      map's systems (read over some 20 km) and four times its detail
      under that (clusters, lanes, its streets) are set against the
      amount. Half the map is field at an amount of 0.6. (Until #130 the
      threshold fell off over three times as wide a range of the map read
      over 4 km: most of the map was margin, an even sprinkle of shrunken
      cells from the nadir to the horizon, with no field in it.)
    - *A field's fringe* (`MID_FRINGE`): beyond the edge the threshold
      falls a third as fast, so the cells get smaller, lower, thinner and
      further apart over some kilometres; and over regions of the map a
      veil in fibres lies between them, up to 0.35 as dense as a cell:
      there a field fades out through it. (With the one steep edge, full
      cells stood up to a coastline.)
    - *The top of the slider* (`MID_SHUT`): over an amount of 0.7 the map
      counts less (a quarter at 1) and the cells stand closer: at 1 the
      layer is nearly closed, cells with seams. (With the map whole, clear
      lakes stayed at 1: 0.54 of the sky covered.)
    - *Regions of a field*, from the map read elsewhere or over more km,
      so that they do not follow the fields' edges: how closely the cells
      stand (`MID_PACK`: open cells with wide gaps, or cells packed with
      seams between them; `MID_SEAM` keeps the domes' unlike heights where
      they are packed), which size leads (270 or 540 m, changing over by
      degrees), and whether they stand in streets (`MID_STREET`): there
      the map is read over 1.1 km, so its streets of 5 km and their
      finer ones show, and its detail widens and narrows the cells
      inside a field too: bands and lanes.
    - *Rolls* (`uRolls`, `MID_ROLL` and the others; altocumulus
      undulatus, cloud streets): in regions of the map the cells stand in
      rolls side by side, a kilometre apart (0.75 to 1.4 km), that bend,
      fork and end. Their pattern is a map of its own, not the noise (see
      *The map of the rolls* below): it gives the height across a roll,
      rounded tops and narrow seams (`pow(0.5 + 0.5 u, 0.35)` where the
      cells of a region stand close, to the power of 0.6, wider valleys,
      where they stand wide), and the cells ride along it: a roll is a
      row of lumps run together (the noise's cells of 540 m lead, a lump
      about as long as the roll is wide), with a seam to the next. Cover
      stays with the weather map.
      - *Where* (`MID_ROLL_IN`): the map's regions (its R less its G
        elsewhere, over some 10 km) against `midrolls`, and only where the
        pattern is strong (its envelope, nought at a fork and where a roll
        ends): a region of rolls fades into cells over a few kilometres.
      - *Groups* (`MID_ROLL_SLIT`): a region's rolls stand in groups some
        5 km across (the map's gusts over 4 km), with the field's cells
        between the groups. From far above a region is groups of rolls
        among cells. (With rolls all over it, a region from 40 km read as
        a fingerprint: lines at one distance from end to end. And with the
        rolls run together into one deck between the groups, the deck
        seen from just over it was a white plain without relief.)
      - *Far off* (`MID_ROLL_FAR`): where the map no longer tells the
        rolls apart (a texel of it of 250 to 700 m at the sample's level
        of detail), the cells take over again. The rolls' mean height is
        not the cells', and far off the groups were bands of lighter and
        darker deck at the gusts' own distance (a peak of 39 to 55 in the
        spectrum of `mid-lattice-40km`'s view; 28 to 29 with this).
      - *Streets* (`MID_ROLL_OPEN`): where the cells of a region stand
        wide apart and the amount is under 0.55 to 0.75, the seams are
        lower and there is no floor under them: rows of cloud with clear
        air between them, blue gaps from below. Elsewhere the seams are
        thin low cloud: grey troughs from above, bright slits between
        grey rolls from below.
      - *Bends* (`MID_ROLL_BEND`): the place in the pattern moves with
        the map (up to 0.8 km over some 4 km: wider and narrower rolls)
        and with the noise (seams that waver).
      - The map is read a level of detail smoother than its texels ask:
        seen aslant from afar a pixel is several times as long as wide,
        and rolls across the view, a pixel or two apart, were ruled lines
        towards the horizon.
      - The lumps and the fine noise count whole on a roll's crest (a
        third on a floor): a roll has no outline in the noise as a cell
        has, and without them it was a smooth bar, a ripple in sand.
      At `midrolls` 0 the branch costs nothing, and the layer is cells
      alone, the picture of #135. (Tried before: waves on the threshold
      or on the height, ruled rows or a corduroy, a peak of 49 in the
      spectrum from 40 km; and until #135 the noise read 5.8 times as long
      one way as the other: long lumps that began and ended anywhere,
      smears with no distance of their own.)
    - *The floor of a field's body* (`MID_FLOOR`): where the field is whole
      (not in its fringe), no place is lower than a floor a little over
      the threshold, higher where the cells stand closest, lower among
      rolls (0.6 of it; none under streets), higher at the top of the slider. With it a field's body is
      whole, so the fields' edge takes the amount as 0.18 less up to 0.6,
      and the whole of it from 0.9 (`MID_LESS`): the same amount covers
      about what it did (0.37 of the view straight down from 40 km at
      the altocumulus weather's 0.55; 0.34 before the floor, 0.53 with it
      and without this). The seams between the cells
      and the troughs between the rolls are thin low cloud there, not
      clear air, and the lumps and the fine noise count a third on it. So
      a field's body is a deck with relief: from above, tops with shaded
      seams; from below, grey cells in a pale
      sheet that lets the blue through in places; cells apart, with clear
      air between them, stand in the fringes only. (Without it, and with
      half the regions open, a field from 11 km was equal white dots side
      by side on the sea, and from 40 km at the top of the slider an even
      grain.)
    The cells fill 0.65 of the layer's depth, at a
    level that varies over some 4 km. Over its widest level a cell is a
    crisp heap of lumps (the heaps' heads, in upright columns); under it a
    soft slab whose density falls off outwards, in fibres where it is
    thin. The slab is 0.6 as dense between the lumps (at a quarter, the
    lumps were what showed from below, not the cells), and its outline
    goes in and out with the lumps and the fine noise (`MID_RAG`);
  - *a sheet* (`midSheet`, `midform` = 0): slow swells drawn out along the
    wind, a parabola over the layer's depth less what the amount takes,
    with fine noise on its thin places, and thick and thin places in it:
    patches of some 4 to 8 km and a mottle of some 200 to 400 m
    (`midMottle`, which also stands for the cells' lumps where the pass
    reads the column). They shape its thin fringes, and they set the
    extinction of its body: 8 per km times a factor of 0.7 to 4, 2 on the
    mean (`MID_THICK`: 2 to the power of a sum of the noise's scales, from
    8 km down to the mottle, with a little drawn out along the wind), an
    optical depth straight up of some 7 to 35. From below it is a grey
    sheet with darker and lighter patches, as in photographs (0.6 to 2
    stops across the frame, 0.35 to 1.2 once a gradient is taken off; the
    render 0.7 to 1.1 and 0.4 to 0.9 from 0.3 and 4 km), and the sun shows
    through its thinnest places only, as a dim disc. With the fringes alone
    the body was as dense everywhere: a flat grey card from below (0.2 to
    0.4 stops). The thin places are still deep enough to hide the sea from
    above;
  - *between them* both are there, each with its share of its own
    extinction (`MID_SIGMA`: 8 per km for a sheet, times its thick and
    thin places, 45 for cells): a sheet
    that thins as cells grow in it, with no step at any form. A depth not
    given goes with the form too (1.2 - 0.8 `midform` km).
- **The map of the rolls** (`uRolls`; the shader `rolls`, `rollParts`):
  1024 texels square over 128 km (half the weather map; 125 m a texel,
  eight to a roll), two half floats a texel with mipmaps (5.6 MB). It is
  grown once, on the GPU, from white noise, by the Swift-Hohenberg
  equation, the standard model of convection rolls:
  `du/dt = eps u - (q^2 + lap)^2 u + a div(w w^T grad u) - u^3`.
  Its rolls are packed side by side at an even distance, bend, fork and
  end, and it has no period but the map's own: the spectrum is an arc,
  not a spike. (A sum of waves is a lattice; noise drawn out one way has
  no distance from roll to roll.)
  - *What steers it*, a texture of its own while it grows (`ROLL_FIELDS`):
    the rolls' direction `w` (it swings by some 45 degrees each way over
    the map, 20 more over some 30 km and 11 over some 15 km: rolls bend,
    and where they cannot follow they fork and end; with the slow swing
    alone the map was a fingerprint, with twice the faster ones whorls);
    `eps`, stronger and fainter rolls over some 15 km (0.25 times 0.7 to
    1.3, over 0 everywhere: fields of rolls in the pattern itself, with
    `eps` under 0 between them, were ringed by their rolls, since rolls
    lie along an edge of `eps`: from 40 km each field was a whorl; where
    there are rolls in the layer, `fs` says); and the wavenumber `q`, 0.7
    to 1.3 over some 4 km (all of one width, the map was as even as a
    fingerprint; rolls of unlike widths stay packed).
  - *The steps*: in real space, the nine-point Laplacian on texels that
    wrap, and RKL1 super-time-stepping (Meyer, Balsara and Aslam 2012):
    6 super-steps of 40 stages, a model time of 130 (at 50 the pattern
    is not yet packed; 80 to 150 are alike). A stage is two draws, the
    Laplacian and then the right-hand side with the stage's sum: 483
    draws in all with the fields, the noise and the map, into R16F
    targets that take turns (with half floats the pattern is that of
    full floats: a correlation of 0.99985). Some 15 ms of the GPU (RTX
    3090, on GL and on Direct3D 11, measured with the prototype of
    #144); in batches, as the other textures: behind the loading screen
    0.10 to 0.24 s on Direct3D 11, six batches each a frame or two, with
    the first picture of the altocumulus weather at 22.2 to 23.9 s against
    21.7 to 23.1 s without the rolls (`d3d page`, three runs each,
    2026-11-27, with other work on the machine: the runs of one page
    differ by more than the two pages do).
  - *The map* (`ROLL_MAP`): r, the pattern over the amplitude of a full
    field, about -1 in a trough to 1 on a crest; g, its envelope (how
    strong the rolls are at the place; nought where a roll ends). `fs`
    lays the height's profile over r, so the map's filter and mipmaps
    smooth the pattern, not the profile's narrow seams.
  - *Sizes*: the levels `low` and `mid` grow it 512 texels square (64
    km: a quarter of the draws' work), a renderer without a GPU 256 (32
    km); `fs` gets the size in km (`Q_ROLL_KM`). The steering is counted
    in turns across the map, so a smaller map's rolls turn sooner.
  - *Without half-float targets* (`canRoll`: R16F, RG16F and RGBA16F
    asked for once) there are no rolls: the map is one texel of nought,
    and the layer is cells alone.
- **The pass** (`MID_PASS`, `midClouds`): up to 128 steps along the ray
  through the shell, 20 m at the shortest (40 m from within), growing with
  the distance, but ten at least through the layer where the ray crosses
  it; strides of 2.5 steps through clear air only where the
  column has no cloud near (`midGap`), and back a stride when one lands in
  cloud. Outside the layer a shallow ray takes longer steps in the
  thinnest wisps, too. Inside it these stay short. A change of stride
  on a wisp near the eye showed as a fine line along its edge.
  (Without the ten, a step from 20 km over the layer and more was
  longer than the ray's whole way through it: a ray met a cell in some
  frames and none in others, and from 40 km the cells were a dim
  grey-blue grain with a checker of pixels in it, where from 11 km they
  were white and solid.) It writes the third layer of `uPasses`: the mean distance
  (`tMid`), the light per unit of the light's (`sSun`) and of the sky's
  (`sAmb`), how far about the mean the light comes from, and what gets
  through (`Tm`) as the depth. The sun's disc shows through a depth of up
  to 10.
- **The light**, from optical depths alone: three steps towards the light
  in a sheet and two among cells (each 3 to 5 times the one before, by
  the form), then the rest of the column aslant. At a cell's edge
  count the steps in by degrees with density, in both the depth and the
  distance before the column takes over. Otherwise that distance jumps
  from zero to the length of two steps and the layer seen from inside
  has hard outlines across it. The column is taken on the side the light comes from (over the place or under
  it, mixed over 3 degrees each way of the light's level: switched there, a
  straight seam crossed the layer while the sun stood at 0 degrees, and
  the cirrus's side, lit from above or through, had the same); scattered once, an aureole and two wider octaves through
  thin cloud; and two streams through the layer as a slab that keeps all
  it scatters (`midThrough`): what goes on to the far side (a base by day:
  white where thin, grey where deep) and what comes back (the tops). A
  cell's column for this is its own, from its map at the very place
  (`midCol`), not the light's map's, which is too coarse for cells some
  kilometres off (with it, a field from below was white lumps with grey
  blots that kept to no cell), and counted `MID_SHADE` = 6 times: a
  cell's sides let light out, and its middle is the greyer for it. It is
  deeper in a field's body than at its margins (by the map's detail), and
  the steps towards the light span the cell the place is in (planned to
  the layer's top, the last step stood over a cell of 150 m, the depth
  towards the light came out a third too small, and a cell from below was
  white to its middle). So a
  cell from below is grey in its thick middle and white at its thin rim,
  and from above its thin parts are dimmer than its thick ones.
  Only where the view is not level, or from some kilometres on: seen
  level from within the layer, a cell near the eye wore its thick middle
  as a grey disc on its side, a barrel; there the layer's column from the
  light's map stands in, as in a sheet.
  *Relief* (`MID_RELIEF`, `MID_SHADOW`, `MID_SHADE.z`): among cells the
  steps towards the light reach 80 m up at the least and read the noise
  half a level and more finer than in a sheet, so a cell shades its far
  side and its neighbour (a place on a cell's top has its column's top
  just over it: ending there, and read over three cells and more, the
  depth towards the light was the same everywhere, and the field from
  above at a low sun was white all over). What lies towards the light
  beyond the place's own column shades more than in a sheet, with 0.4 of
  the light left in the deepest shade (the deck's own, scattered many
  times: with the sky's light alone the shade was blue); and the sky's
  light and the light that comes back are a quarter in the seams and
  troughs, whole from 120 m over a cell's floor. The
  sky's light likewise, from above and from what lies below, in the unit
  that the low clouds' sky light was set in against photographs (`SKYV.x`:
  with the slab's alone, a fifth to a half of theirs, middle clouds at
  dusk, lit by the sky alone, were darker than the low cumulus under them
  and the sea between them).
  - *A sheet from below* is lit through itself alone, as a slab: the sun's
    light by the cosine of its height (0.35 at the least for cells, whose
    sides a low sun lights; for what goes through a sheet to its base none,
    since however it swells a sheet takes no more of a beam than a level
    plane over it; what comes back out of its top, seen from above, keeps
    `MID_SHEET_SUN` = 0.2: it leaves near where it went in, the swells'
    faces towards the sun), the sky's light
    on its top once (not `SKYV.x` times), and of both what the sea and the
    low clouds send back up and the sheet down again, each in its own
    colour. What comes through leaves the base brighter straight down
    than aslant (`limb`: 1 + 1.5 times the view's cosine to the vertical,
    over 2, Eddington's, as the two streams), for every view of the base
    from under the layer (`slab`). The camera's balance under the sheet
    (see [Exposure and the tone curve](#exposure-and-the-tone-curve)) follows the light that comes
    through it, and takes most of the blue of the sky's share out. So it
    is grey to blue-grey by day (a saturation of 0.04 to 0.15 looking up
    from 0.3 and 4 km, from noon down to a sun 8 degrees up; photographs
    0.05 to 0.14), slate blue-grey at sunset with
    a warm glow low towards the sun only (the air under it, lit from the
    sun's side), and darker and grey to blue-grey towards the horizon.
    - Until #146 the sun's cosine for a sheet's base was no less than 0.2:
      with the sun 0 to 3 degrees up the base took 4 to 8 times the light the
      beam brings a level plane, of its red light, and from below was an
      even salmon wall. Light from under the level (a sun just under it at
      the place) lit the base through no cloud at all; it went down
      through the layer further towards the sun on its way, and now it
      lights the base only as the column there lets it through
      (`midSlant`): at the far edge of a sheet, or through a gap. And the
      base was as bright aslant as overhead: the haze before the far base
      took the blue of its light away and gave back less than it took,
      and the sheet at noon from 0.3 km turned cream towards the horizon
      (blue over green 0.92, red over green 1.10 in linear light over the
      band above it; now 0.99 and 1.06).
    - Before #141 the sky's share was 2.5 times the slab's, and under a
      sun lower than 20 degrees an even sheet shaded itself (the depth
      towards the light, upright, by another cosine than the column
      aslant): with the sun at 19 degrees the sheet was blue (0.21 to
      0.24), and bluer below that. Cells keep the wider share: the sky
      lights their bases through the gaps between them. A thick place
      shades its neighbour a third as much as a cell shades a cell.

  In the scene
  the layer takes the colours of the light at its place as the low clouds
  do (`uLight`, the sun or the moon, through the air above; the sky's
  light of the sun and of the moon, and the night sky's), so it goes
  through dusk into a moonlit night with them, with no switch. The cirrus
  shades it (`ciMid`).
- **Its depth straight up** (`MID_MAP`, `midColumns`): layer 4 of the
  light's map (`uShadow`), on a level plane through the eye, warped as the
  others: as it is, smoothed over some 300 m and over a kilometre. Each
  sample lies on the sphere of its own height, as `midColumns` looks a
  place up by its place across (from orbit; up to 40 km on a parabola, as
  the views there were tuned: the sphere moved them by up to 5 levels in a
  few pixels; from 40 to 100 km it goes over, `orbitShare`, with no jump). On the parabola the map was marched too high
  far off, 2.3 km at 1500 km from under the eye, and from orbit it read no
  column at all from some 1000 km on. Drawn
  for a frame whose layer has changed, and again once the aircraft has
  flown `SHADOW_STALE` (when no other layer is drawn in that frame).
- **What lies under it.** The low clouds: the sun's light by the layer's
  depth towards it (read at two places within 150 m, anew each frame), the
  sky's as a slab lets it through, and a share of what the layer scatters
  downwards. For the sky and the light scattered down, take the mean
  over twelve directions (`SKY_DIRS`) to the middle of the layer,
  weighted by their cosines to the vertical. Spread them by the golden
  angle out to three times the height from the low cloud to that middle,
  with the column at each smoothed over a kilometre. The column straight
  up alone drew the gaps between cells as blue patches with sharp edges
  on the low cloud. The directions stay fixed, since changing them each
  frame showed as grain under a deck in flight. The depth towards the
  light is that along its slanting way
  through the layer (`midSlant`): the mean of the columns at four places
  along the way, drawn anew each frame by the golden ratio, over the
  light's cosine. The way is 4.6 km long through an altocumulus 0.4 km deep
  with the sun 5 degrees up. (Read where the line crosses the layer's middle
  alone, a tower under the cells with the sun low wore their shadows as
  hard horizontal bands, 11 to 34 times smaller in height.) Of what the
  layer scatters on, the share that still comes from the light's side
  (`midLight`) is what a slab lets through less what comes straight
  through, of a sheet times the light's cosine there: the flux a level
  plane over it takes of the beam (among cells the light comes forwards
  through the gaps and thin rims, more than the mean column lets through,
  and keeps the share whole). (Without the cosine, as until #146, the low cumulus
  under an altostratus with the sun 1.5 degrees up were lit pink, as if
  by the sun through a veil, where under a whole sheet at sunset they are
  dark grey.) The sea reads
  it the same way; the air under the layer reads the middle of the way
  alone, at each of its samples. The air under it: its shade on the light
  scattered once (`midLight`), and the sky's light there by its amount (`midUnder`, as
  `UNDER` for the low clouds; in the air's table too), and what it
  scatters down from the light, less the share that `midLight` counts as
  the light's own, as an even radiance from above and the sea's and low
  clouds' from below (`midDeck`, `airDeck` in `addLight`; by the amount, in
  the air's table too). Without it, the air far off under the layer gave
  back less than it took of what lay behind it: the horizon under an
  altostratus was a dark blue band, and the layer over it, reddened by the
  long way, brown-pink. The sea: its shadow
  (`midShadow`), and its base in the mirror (`midMirror`, see
  [The sea](#the-sea)). The same shadow dims the glare in the scene.
  The dazzle on the canvas reads rays to the disc itself (see below).
  From inside the layer the column fades by the fraction of its height
  still above the eye, with a smooth step from the base to the top.
  Cutting the shadow off at half height made the glare appear in one
  frame. In the view a heap thins out within 600 m of the eye. Leave
  that thinning out of the map. Otherwise it stays behind as the eye
  moves and the next draw of the map, about every 500 m, moves it back
  at once. The light in the picture jumped on every such draw.
- **In the scene** the layers are sorted by distance (`tOrd`, `iOrd`) and
  joined nearest first. Within 2 km of the layer the scene reads the mean
  of the pass over three by three pixels for cloud nearer than 2 km, and
  the pixel's distance for the mean over frames follows near cloud only by
  degrees (see the comments at `midAstray`).

How it compares with photographs, and what is still wrong, is in issue
#84.

## Cirrus

`highCloud`. The cirrus fills a shell from `CI_LO` = 12.2 to `CI_HI` =
12.8 km, with `CI_LAYERS` = 2 decks in it (`CI_DECK`: the lower from 12.2
to 12.6 km, the upper from 12.35 to 12.8 km), each reading the ice in a
frame of its own: the upper and the lower deck of cirrus. Where both have
ice, their trails cross at different angles, and in flight the decks
slide over each other.

**A deck is a volume.** Its ice lies at a height set by its age: ice is
made in a head near the top of the deck and falls as it ages, so its
heads are high and its trails slope down from them, as fall streaks do.
The ice program keeps the mean age of the ice (`uIceWay`, B and A, below);
`ciHeight` puts ice of age 0 at 0.15 of the deck's thickness under its
top and ice of 0.6 of a life and older at 0.85 (`ciAge` blends the age
towards 0.3 where there is little ice: cut off where the weight of the
age passed a threshold, the age jumped, and with it the ice's height,
which drew hard stepped edges across the decks from just under the
shell; round 13's k5; and it reads the age over `CI_AGEF` = 0.15 km at
least: the age changes sharply at the edge of each strand of a tail over
a sheet, and read finer, the place read jumped with it and drew hard
lines with strings of beads across a deck seen from just under it), and
`ciSpread` spreads it
round that height by a Gaussian of 0.08 to 0.22 of the thickness (wider
when older). The vertical depth of a column is what a flat read gives
(`ciDensity`); the spread only says where in the deck it lies, so the
cover seen from below is the same as with flat decks.

**Far off** (where the ray enters the shell beyond 3.5 km), each deck is
read once: where the ray crosses the deck's middle the age is read, and
the deck is read again where the ray crosses the height of that ice (one
step of parallax mapping), its depth counting as many times as the ray's
way through the deck is longer than the deck is thick. The age is read
over the stretch of map in which the ray crosses a head's spread, at
least: read finer, the height read jumped at the edge of a small dense
form, and the place read with it, a few km along a grazing ray, which
cut the form into hard pieces (issue #234).

**Near the eye** (where the ray enters the shell within `CI_NEAR` = 2 km,
fading to the far read by 3.5 km) the shell is marched over 3 km of the
ray in `CI_STEPS` = 12 steps; the flat reads cover only what lies beyond.
In each step a deck is read once (its footprint drawn out over the
step), and the share of its column that the step crosses comes from the
spread in closed form (`ciPhi`, the normal integral), so that no step
shows however few they are. The fibres (below) are not read in the steps:
each deck has `CI_SHEETS` = 3 sheets at fixed heights, and the fibres are
read once where the ray crosses each, with a pixel's footprint; a step
takes those of the sheet its middle lies in. The steps move from frame
to frame, the sheets do not, so the fibres stay crisp, and a ray through a
deck crosses them at several depths. (Read inside the steps, over a
step's footprint along the ray, some 190 m at 40 degrees up, nothing fine
was left: the cirrus seen from just under it was a smooth gradient, issue
#9. And the hairs drawn before the fibres cost ten times as much there:
neighbouring pixels came to a new sheet at different steps.) A sheet's
place in the deck's tile is taken from the deck's place read far off and
the tile's change over the map there (the wind's turn, `ciWarp`, changes
over tens of km). Where the march covers a whole deck, the read far off
leaves its fibres out: they are not seen. The light scattered once is summed step by
step: what reaches a step has crossed the part of its column between it
and the light (above it for a sun above the shell), so the heads shade
the ice under them and the base of a thick patch is greyer than its top.
Rays that run low through the shell (under some 10 degrees where they
enter it: `smoothstep(0.12, 0.3, ...)` of the sine) are read flat instead,
however near: through the march such a ray crossed several km of ice,
which averaged its bands into one smooth sheet (at dusk, from just under
the shell, a soft glow where photographs show thin lit bands; round 11's
s5). The blend goes by the ray's slope, which flight does not change.
A ray that crosses a deck over a long way (two to four times its
thickness) gets a second read of the depth, a quarter of the way on, in
the part the march leaves, over the stretch from the first read at least
(over a pixel alone, it drew a small form a second time under the first,
issue #234); where the march fades out, that part grows
with the fade to the whole deck, as a ray read flat reads it. (Taken from
the part left up to the end of the march, the second read jumped to the
whole deck there: a line across the sky some 20 degrees up from 11 km,
through the sun on a November afternoon, issue #54.)

Seen from near, the fibres then have depth: the trails hang lower than
their heads, nearer streaks pass farther ones in flight (parallax), and
from just under a deck nothing lines up into a flat textured ceiling.
Round 10 read each deck at two heights within 1.5 to 4 km and mixed its
depth towards a blurred body: a ceiling of straight streaks.

The crossings come from `eyeSphere`, which takes them from the heights,
not from `raySphere`: the slider stops on 12.2, 12.5 and 12.8 km, and
from an eye at a sphere's own height `raySphere` puts the near crossing
a hair ahead or behind, ray by ray (see
[development.md](development.md#glsl-rules)).

**The finest read.** The ice is never read over less than `CI_MINF` =
20 m: read over less, the texels of the ice, magnified some ten times
from just under the shell, stood as rows of beads along every thin
streak (round 10: a debug build that read the ice over three times the
footprint lost them). The detail finer than that comes from the fibres
(below), which are drawn from noise, not read from the ice.

![Cirrus seen from 11 km: ?date=319&pitch=28&cirrus=0.6&cloud=0.3](images/cirrus.jpg)

**The ice** (`uIce`, below) holds the forms. Photographs of cirrus show a
few large, connected systems with much blue between them: a dense head
with a long tail that curves away (mares' tails, the hook of cirrus
uncinus), heads in a row whose tails join into a feather or a broad band
of fibres, long streets of fibres across a third of the sky, broad
fibrous sheets; sizes from 1 km to over 100 km. The ice draws those forms
directly, each texel by itself in closed form, from four kinds, one to a
channel, which the scene mixes by the cirrus's map (below):

- **The flow** (`iceFlowFrame`). Everything is drawn in one warped frame:
  the tile's place plus a displacement of noise at 20 (by 40 km across),
  8 and 3.4 km (more across the wind than along, 5 km at most; whole
  numbers to the tile, so that it repeats). Its lines of constant y are
  the ways the wind draws the ice; they turn by up to some 0.45 rad over
  10 to 30 km (round 16's 7 km turned them by 0.6 rad, and long bands at
  dusk stood as wavy streaks), so that
  neighbouring forms run together and their way changes from region to
  region. The displacement across changes faster along the wind than
  across it, so the frame turns without folding.
- **Turbulence** (`iceTurb`). The flow's frame is then stirred: moved by
  the curl of noise at some 5.8, 2.5 and 1 km (by 0.4, 0.065 and 0.015
  km), each size read where the larger ones have moved it, so that
  the eddies stir the stirred ice again. The curl moves the ice without
  bunching it, and its strength changes from region to region (noise of
  some 13 and 6 km, 0.08 to 1.08: calm regions, many, with long smooth
  streaks, stirred ones where they kink and hook; round 16's 0.45, 0.1
  and 0.025, with fewer calm regions, drew wavy streaks everywhere,
  where photographs at dusk show long calm bands). Everything below is
  drawn in the stirred
  frame, so heads are ragged, tails kink and edges are irregular at every
  scale; drawn in the smooth flow alone (round 15), tails stood as
  airbrushed ribbons with a rounded bright tip, like comets.
- **How fibrous** (`iceFibrous`). Real cirrus is a soft, translucent,
  milky body with fibres in it, of very different strength from place to
  place. Noise of some 13 and 5 km says how fibrous the ice is (`iceFc`,
  0 to 1): in each form the strands (below) are a texture on a soft body,
  their strength 0.3 to 0.85 of their own (0.25 to 0.8 for the sheets),
  as the ice is fibrous there, and along a tail it changes again (noise
  over some 0.4 of its length), so that a form is smooth in parts and
  fibrous in others. Where it is more fibrous the strands are also
  sharper (`iceSharp`: thin bright threads in them; where it is less,
  soft strands of the noise alone). Fibrous all
  over at full strength (round 16), every form stood as crisp lines of
  even width with blue between, like combed hair; with strands at 0.1 of
  their strength, smooth regions stood as airbrushed smudges.
- **Tails** (R, `iceSystems`): one system to a cell of 13.5 by 10 km (3 by
  4 to the tile), 45 % of the cells empty, and groups of systems (noise of
  some 20 and 8 km at the head) strong, weak or missing, so that the forms
  come in clusters with blue between. A system has one to three heads
  along a spine, across the flow (their tails join into a band of fibres)
  or, in 30 % of them, along it (ribs off a spine, cirrus vertebratus).
  Each tail is 4 to 24 km long, even in the logarithm (many short, a few
  long), and is two arcs (`iceTailNear`, `iceArcNear`): the ice leaves the
  head turned by 0.4 to 1.2 rad at most (more for a larger system) and
  comes round to the flow over some 0.1 of the tail (a comma, the hook of
  cirrus uncinus), then turns by its own amount over the rest, as it
  falls into wind of another way: the turn comes from noise over the tile (a group's
  tails run and curve alike, as in photographs of mares' tails), less for
  a long tail. Where the two arcs are nearly as near, the tail's
  coordinates blend from the one to the other, and near the centre of a
  tight turn there is none (`iceIn`): there the nearest point of the tail
  jumped, and with it its strands. The tail widens from 0.4 of the head's
  radius to 0.045 to 0.12 of its length (a fan, which has lost its head,
  to twice that), swells and pinches along it (0.6 to 1.4 of that, over a
  quarter of its length), and thins as it widens. Across, it is a soft
  body: a Gaussian of its width and a faint one some 1.6 times as wide
  (0.2 of it), so that the thin edge fades into the blue instead of
  ending as lines. It is strands all along (`iceStrands`, below), from
  the head on, as strong as the ice is fibrous there (above), and in the
  core (under half a width) 0.4 as strong as at the edges, so that a dense
  tail is a soft bright body whose fibres show at its thin edges (as
  strong in the core, its strands stood as a braided rope seen from
  below); 2 to 9 to its half width (strands of very different widths from tail to tail).
  The head is the start of
  the tail, dense along its hook, made of ragged tufts (noise at a third,
  an eighth and a twentieth of its size, cut: knots with blue between),
  and ahead of it each strand sticks out by its own way, so that its front
  is frayed, not round. The tail fades to nothing before 4.5 of its widths
  (cut there, a strong tail drew a hard edge seen from near the deck).
  The hook turns the same way as the rest of the tail (a fall streak
  curves one way, as the shear below it turns; hooked the other way, as
  up to round 17, tails stood as S-shaped folds), by 0.4 to 1 of its
  most, and never tighter than 2.5 widths of the tail where the hook
  ends: tighter, the outer strands on its inside folded back over the
  head, a liquid curl in wide plumes (round 17's c5 and k3).
- **Feathers** (in 6 % of the tails' systems): wide plumes (up to 1.6
  times a tail's width) whose fine barbs leave the spine aslant and sweep
  back by some 40 to 60 degrees, curving with the distance out, on one
  side or both, each barb ending at a place of its own and wandering, so
  that barbs merge and part, and spaced some 0.6 to 4 times their mean
  along the spine (drawn evenly, they stood as a fish bone); the spine is
  a thin dense line. Their barbs are always at least half fibrous
  (smooth, a feather stood as a soft blob), and where it is less
  fibrous, their lengths differ less and their ends are soft (cut barb by
  barb, a smooth feather stood as a hand of fingers with hard outlines).
  Round 16 also gave 40 % of the large systems feathers: stirred, their
  barbs folded into marbling seen from near the deck.
- **Sheets and streets** (G, `iceSheets`): old ice, spread by the shear.
  A body of noise drawn out along the flow: sheets of some 20 by 7 km and
  streets some 15 to 40 km long and 1 to 2.5 km wide, a few km apart;
  regions of 40 by 20 km have the one or the other. Its strands (noise of
  some 3 km by 0.2 km, squared, with gaps between them, and threads of 1.2
  km by 75 m) run their own way in each cell of 8.1 by 5.8 km: the
  region's way (noise over some 15 to 30 km, up to some 0.5 rad off the
  flow) and up to 0.37 rad of the cell's own (less in a street; round
  16's 0.55 made the bands at dusk busy), and they curve; the sheets are
  stirred by 0.3 of the turbulence, so that they lie as long calm bands.
  The strands are a texture on the body, as strong as the ice is fibrous
  there. Between cells the two ways blend (over narrow zones: the weights
  cubed; blended evenly, two sets of strands crossed as a grid of beads
  seen from near the deck), so that strands of different headings overlap
  and tangle and no single vanishing point leads. Drawn
  along the flow alone (round 15), long straight strands stood as a radial
  fan, like a zoom blur, seen from below, and as straight spokes from near
  the deck. The body's edge breaks up along the strands. A faint trace of
  strands (a streaky veil) lies under it all: the scene takes it off
  except near the top of the slider.
- **Flocks** (B): the tails' code with small heads (some 0.1 km) and short
  tails (0.3 to 3 km), at most one to a cell of 3.4 km, gathered in a few
  flocks with wide gaps (cirrus floccus): spread more widely, their heads
  stood all over the sky as small white dabs. The scene cuts the thin edge of a flock off
  and makes its core denser (`q.b`), so that a tuft stands as a small,
  bright cell; only where the footprint is finer than the tufts (fading
  out from 0.05 to 0.3 km): over a wider one the cut fell on their mean,
  which it either erased or cut into a hard-edged lump (issue #234).
- **Large systems** (A): the tails' code with cells of 20 by 13.5 km (2 by
  3 to the tile), up to four heads of some 1.2 km, tails 10 to 36 km
  long and 0.07 to 0.2 of that wide, at 0.8 of the ice, without
  feathers: the broad fans and plumes. They are stirred at 0.3 of the
  turbulence: from just under the deck, their wide plumes stirred in
  full stood as folded, marbled curtains, and dense, as opaque white
  masses.
- **Strands** (`iceStrands`). A tail's ice falls in strands along it:
  value noise across it at two sizes (strands of very different widths
  side by side; squared where the ice is sharp, so that there are gaps
  between the strands), at 2 to 9 strands to the tail's half width (5 to
  13 for a fan), and thin bright threads within where it is sharp. The
  place across is measured in
  units of the tail's width there, so the strands fan out with it. Each
  strand has a life of its own (0.75 to 1.05 of the tail's), the outer
  ones shorter: the strands end one by one, so that a tail tapers and
  frays out instead of ending round. The strands wander from side to side
  (by about a strand's width, each group of two or three its own way), so
  that they cross and braid, and near the end of its life a strand curls
  off to one side or the other. Each strand breaks into pieces of its own
  (some 1 to 3 times the noise's step along, each group's starting at a
  place of its own: on one lattice, neighbouring strands broke at the
  same places and stood as a grid of beads from near the deck) with blue
  between, and
  downstream the strands part in groups of some four that drift apart,
  with lanes of blue opening between them: a tail splits and fans out
  instead of widening as one ribbon. The ice also falls in bursts: several
  strands at once thicken and thin along the tail (value noise slow
  across, squared), so that a tail has patches and bands across its
  streaks, with gaps. Strands and threads finer than the texels can hold
  (a period under some three texels for the strands, six for the threads,
  `iceFine`) are drawn as their mean: sampled once a texel, they aliased
  into moire. The scene's fibres (below) are the finer detail.
- **Erosion** (`iceErode`). Last, thin ice is eaten by noise of some 1.35
  by 0.27 km and 0.58 by 0.12 km, drawn out along the flow
  (`smoothstep(-0.75, 0.25, 0.7 e + 5 ice)`: the denser, the less; round
  16's `smoothstep(-0.45, 0.25, e + 5 ice)` ate thin ice into streaks
  with blue between), so that
  edges are ragged and blue shows through them at every scale.
- **The age.** The ice's age is 0 at a head and 1 at the end of its tail;
  a sheet's is 0.35 to 0.7. The ice falls as it ages, so heads are high
  and tails hang below them (`ciHeight`).
- **The search.** A tail reaches no further than 1.8 cells down the flow
  from its system's head, 0.8 up it and 0.85 across (it fades out there,
  measured from the system's first head, which lies in its cell), so the
  twelve cells searched (two up, one down, one to each side) hold every
  system whose ice can be at a texel: a cut at the edge of the cells
  searched draws straight seams. A tail is no longer than 1.6 cells less
  its hook (cut at the edge, a long tail ended blunt). Within that, a
  tail is left out only beyond 5 of its widths (7 for a feather) and its
  length.
- Each field is stored as `sqrt(x / ICE_STORE)`, `ICE_STORE` = 1, and read
  back squared: the scene's depth is linear in the ice.

Rounds 1 to 14 built the ice by following it back in time through eddies
(the method of characteristics, 20 steps over a life), from plumes of 4.5
km cells, rows of small heads and flocks. Each head made one short trail
of similar size: seen from below, the sky was sprinkled with short, alike,
lens-shaped smears, like brush dabs, and much cirrus was a radial smear of
overlapping lobes, where photographs show few, large, connected forms.

**The cirrus's map** (`uCiMap`, `ciMap`), 256 x 256 over the map (1 km a
texel), says where the cirrus is and of what kind, at the scale of 50 to
300 km: R and G, how much for the upper and the lower deck (patches of
some 85 and 35 km, and bands along the wind of 40 by 8 km and 27 by 5 km,
in the frame of the wind with whole numbers); B, the share of sheets and
streets; A, the share of flocks against large systems (both over some 100
km).

**The fibres** (`ciFibre`). Photographed cirrus is fibrous at every scale
down to what the eye resolves: strands, knots and thin places inside a
form, and an edge that frays into filaments with gaps between them and
melts into the sky. The ice holds nothing finer than some 100 m (its
threads are 75 m across, its erosion 116 m), and from just under a deck a
pixel is 2 to 3 m there: the cirrus was a satin gradient with a clean
outline (issue #9, the owner's report of 2026-11-16 and the audit of
2026-11-27). So the scene draws the finer detail itself, as detail that
only shapes what the ice gives, most where it is thin (after the detail
of Nubis, Schneider 2023: it erodes the base shape, wispy at thin rims):

- **The noise** is the clouds' (`uNoise`, see
  [Textures made at start](#textures-made-at-start): Worley cells at
  three sizes each in G, B and A), read in a plane and drawn out along
  the fibres: once with cells of 0.32, 0.16 and 0.08 km across (and their
  finer sizes), `CI_FIB_LONG.x` = 12 times as long as wide, and once more
  at an eighth of that, 32 times as long (cells of 40 m down to some 5 m,
  at 0.3 of the weight). The three channels are weighed 1, 0.7 and 0.45
  (most of the variance in the broad streaks, the fine strands a minor
  share: weighed 1, 0.8 and 0.6 with the fine read at 0.35, the thin
  strands led from just under a sheet),
  each less its mean and over its spread (measured from the texture, the
  constants `CI_FIB_MEAN` and `CI_FIB_STD`). A plane of the noise of its
  own for each deck and patch (below).
- **Faded by the pixel.** The level of the noise's mipmaps read is the
  pixel's footprint across the fibres, or along them where that is
  longer for the cells' length: each size fades into its mean as the
  footprint grows, so the fibres neither shimmer nor vanish with the
  distance. It is the pixel's footprint across the view, never the
  step's length along the ray or the way through the deck: those faded
  every fine term from just under a deck (the audit of issue #9: a
  prototype's detail showed from 11.5 km only once both were taken out).
  `ciFibKeep` says how much of each channel's spread a level keeps (fitted to the
  spread measured at each level), which gives the variance that is left.
- **The way** is the ice's (`uIceWay`, below, over some 1.3 km). Where
  the ice has no clear way (a veil, a round head), both decks' fibres run
  one way, 13 degrees from each deck's flow: along each deck's own flow,
  the fibres of two veils crossed as a weave seen from just under them.
  (Over some 0.45 km, the way wrapped round the lumps of a head, and the
  fibres with it: the edge of a plume stood as marbled swirls, and a
  dense plume seen from just under the deck had dark wavy threads, issue
  #234. Over 1.3 km the ways of the lumps cancel, and the plume's way, or
  the flow, leads. Taking the finer way only where it agrees with the
  coarser one kept most of the swirls. A hook tighter than some 1 km
  loses its fibres along the hook.)
- **Strands start and end one by one.** The ice is read moved along the
  fibres by their own noise (`CI_FIB_SHIFT` = 0.3 km at a spread of 1:
  the dense strands one way, the thin places the other), so that at a
  head and at the end of a tail the strands stick out one by one, and the
  edge of a plume frays into strands. The move is along the fibres' axis
  times its share of the deck's flow (the tile's x), which needs no sign
  and so jumps nowhere. Near the eye each sheet keeps its move with its
  fibres. (Shaped by the fibres alone, every strand stopped where the ice
  stopped: a short tail seen along its length stood as a brush mark, its
  strands ending on one curve, issue #234. Moved by noise of its own,
  the edge of a dense plume broke into teeth with hard sides, a comb; by
  0.5 km, into blades.)
- **Patches.** A direction that changes from place to place gives no
  frame to draw noise in. The tile is cut into patches (`CI_FIB_P` = 16 to
  a side, some 2.5 km), each with a frame of its own round its anchor: the
  frame is turned along the bisector of the way at the anchor (read at the
  level of `uIceWay` that holds one texel a patch) and the way at the
  place, so that the fibres of a patch are arcs along a turning flow, and
  a tail's hook keeps its fibres along the hook. (Turned by the way at
  the place alone, the fibres curve against the flow's turn, by as much
  as it turns; by the anchor's alone, they run straight through it.) The
  three patches round a place (the corners of its half of the patch's
  square) blend with smooth weights, and the sum is divided by the root
  of the sum of their squares, so that the blend has the variance of one
  patch and no patch's edge shows (the blending of Heitz and Neyret,
  2018, for tiles of noise). A patch whose way is far from the place's
  weighs little (`0.05 + max(cos, 0)` of twice the angle between them):
  blended evenly, two sets of fibres crossed as a weave where the flow
  turns sharply.
- **Variety.** Each patch's fibres curve (by up to 0.03 per km) and fan
  out (by up to 0.1 per km) their own way: bends over km, never at a
  scale near a fibre's width. How fibrous the cirrus is changes from
  place to place (`ciFibrous`: the noise's B over cells of 1.3 km, with
  0.6 and 0.3 km on them, 0.45 to 1.4 of the strength), so that some
  stretches are a nearly smooth veil and others stranded; it is read once
  a deck and pixel and serves the deck's sheets. Straight and alike
  everywhere, the fibres stood as combed hair. (Tried and left: a wave of
  10 m over 1 to 2 km in each patch, and the place read moved by the
  noise by some 30 m over cells of 0.3 to 1.3 km. The fibres then wiggled
  in step with their neighbours, strand after strand, with one visible
  wavelength: hair, kelp or smoke seen from just under a sheet. Moved by
  cells of 0.4 km: marbling. A strength of each patch's own, 0.25 to
  1.35, in place of the noise's.)
- **Strength** (in `ciDensity`, `ciFibShape`). The fibres' noise `n`
  (variance 1 when every size shows) shapes the depth after its floor is
  taken off, as a factor of `x = b n`: `exp(x)` below the mean (gaps and
  thin places, which never end at a hard rim) and `1 + x` above it (a
  dense strand is only so much denser), over the mean of that for a
  normal `x` of the spread that the pixel's footprint leaves (`1 + s^2
  (0.2 - 0.04 s)`, fitted within 1 % up to `s` = 1.4). So the mean is 1
  at any distance, and the cirrus keeps its depth and its cover on
  average as its fibres fade into their mean. `b` is `CI_FIB_B.x` = 1 in
  thin ice (a rim frays into filaments with gaps between them; thin ice
  is fibres all through) and falls to `CI_FIB_B.y` = 0.35 in dense cores
  (from 0.015 to 0.23 of ice: soft and milky, with strands and thin
  places). In the densest cores (from 0.05 to 0.33 of ice) the fibres
  are bright strands alone: `1 + x` above the mean and 1 below it, over
  its mean `1 + 0.399 s`. (With thin places there too, a dense plume seen
  from just under the deck showed the grey, shaded layer under it
  through them as dark threads, issue #234.) The veil, the bands' body and the thin veil take `CI_FIB_B.z`
  = 0.32 (0.21 at the top of the slider, where the veil evens out): a
  milky body with fine streaks. (The exponent on both sides, a log-normal
  depth, as at first: its long tail drew a few thin bright threads on a
  dark sky from just under a thin sheet, where a telephoto of cirrus
  fibratus shows broad soft streaks of low contrast with finer strands
  in them. `1 + x` on both sides, cut at 0: dark pits in the forms seen
  from the ground.)
- **Where it is read.** Far off, once per deck at the place read, with a
  pixel's footprint; near the eye, at the sheets (above). The second read
  of a long crossing and the depth the light feels have none.
- **`uIceWay`**: where the ice runs (its four kinds together), from its
  structure tensor (the mean of its gradient times itself over 3 x 3
  texels of 40 m, from the ice's mipmaps), stored as the gradient's
  direction at twice its angle, `(Jxx - Jyy, 2 Jxy)` over the trace. A
  gradient and its opposite then add up, so the mipmaps average the way
  over a footprint, and its length says how much the ice runs one way
  (near 1 along a trail, near 0 in a round head). The fibres run across
  it.
- **The cost**: see [development.md](development.md#gpu-time). With
  `Q_FIBRES` 0 (`low`) there are none.

Before the fibres the scene drew hairs (up to issue #9's audit): thin
bright stripes at whole turns of the phase of the ice's strands, which the
ice program stored in a texture of its own (`uIcePhase`, a phasor of the
place across the strands). Where strands of different trails crossed, the
phasors cancelled and the stripes bent from texel to texel, so three
gates faded them (the phasor's length, the angle to the ice's way, the
distance): gated, they changed the frame by 0.02 to 0.13 levels of 255,
and with the gates off they stood as straight, evenly spaced lines.
Round 11 had a texture of fibres (line integral convolution of grains)
and streaks drawn as the zeros of noise on 16 ways; round 12 drew
explicit hairs on 16 fixed ways (each a straight needle, all combed
parallel); round 13 tried a smooth warp of the whole tile with those
hairs and phasor noise along the ice's way (stripes broke into short
dashes where its kernels disagreed). All are gone.

From just under the shell (11.9 km), aslant, the fibres of the deck
overhead converge on the horizon, as the lines of any ceiling do: that is
perspective of the patch overhead.

`ciDensity` gives a deck's share of the vertical optical depth at a place
on the map.

- **The map.** The deck's channel of the map, against a level set by
  `uCirrus` (`0.72 - 0.85 c`), gives how much cirrus there is (`m`). The
  lower deck reads another place of the map and needs more of it (0.12),
  so that the decks come and go apart and two decks cross only in
  places. Over some 16 km (a coarse level of the map) it tells where
  there is none, and most of the sky costs little.
- **Where it gathers** (`ciEnv`, the envelope). Photographs of some cirrus
  show a few broad bands or sheets and a few groups of tails, with wide
  clear or thinly veiled sky between. The envelope says where in the sky
  the cirrus gathers, 0 to 1: broad bands along the wind (noise of some
  80 by 27 and 40 by 12 km, in the cirrus's frame) in groups of some 130
  and 50 km, cut at a level that falls with the slider (`0.1 - 0.5 c -
  0.1 smoothstep(0.5, 1, c)`), so that they cover some two fifths of the
  sky at 0.15, three quarters at 0.6 and all of it by 0.95. The tails,
  the sheets, the bands' body and the thin veil lie in it; the large
  systems and the flocks keep 0.1 and 0.3 of their weight outside it. Within it the tails come in
  groups of their own (`ciTailsAt`: noise of some 40 and 20 km,
  a third of the sky up to `c` = 0.4, nearly all of it by 1): fall streaks hang from
  generating cells, which come in groups. (Spread evenly over the sky, as
  up to round 18, mid amounts stood as a crowd of similar streaks and
  commas to one vanishing point.) Both are read once per deck and pixel,
  with the bands, and passed to the march; the place where the page
  starts lies in both, so that some cirrus is overhead there.
- **The kinds** are mixed by B and A and by the envelope: tails in the
  tails' groups (fewer where sheets are many, and from `c` = 0.3 to 0.6
  only in the bands); sheets and streets, which come in from `c` = 0.15
  to 0.65 (`smoothstep`), at 0.15 of their weight up to 0.6 and in full by
  0.95 (their short streaks were most of the crowd), so that little
  cirrus is a few tails, more is bands with a body and a few tails, and
  much is streets, sheets and a veil; flocks or large systems, these
  from 1 at little cirrus to twice at 0.85, 0.3 as much outside the
  tails' groups. Under `c` = 0.45 (a `smoothstep` from 0.1) the tails
  weigh down to 0.45 and the large systems 0.8: little cirrus is a few
  translucent sweeps (with the tails' full weight, only their dense cores
  passed the floor and stood as many small spindles with sharp ends;
  with the large systems at 1.8, as up to round 18, the sweeps were
  opaque white with no fibres). The
  faint trace under the sheets is taken off (0.035 of ice) up to `c` =
  0.6, and less up to 0.95, where the sheets become a streaky veil.
- **The ice** is read in each deck's frame (`ciTile`): the upper deck
  along (3, 1), two tiles to a unit of 81 km; the lower along (1, 1),
  four tiles to a unit of 181 km, so that its forms are a little larger
  and run 27 degrees from the upper's. Each tile is shifted
  (`CI_START`) so that the place where the page starts has some cirrus
  overhead: from near the shell a view sees only a few km of it, and the
  tile had a gap there. The places are chosen where the tile has
  structure (cover of 40 to 80 % over 5 km), not the densest: under a
  large fan the owner's view was a fan of streaks from one point.
  **The wind turns from region to region** (`ciWarp`): every place the
  cirrus is read at (its ice, its map, its bands) is first moved by a
  smooth displacement over the map, four shear waves (`CI_WAVES`, whole
  waves to the map, some 62 to 114 km long), each moving the place across
  its own way by `CI_SHEAR` = 0.3 of its wavelength over 2 pi, so that the
  forms turn with the region by some 0.3 rad (a standard deviation; up to
  some 0.7) over 30 to 60 km and stretch a little (some 0.75 to 1.5 along
  the wind). Shear keeps areas and does not fold. With one way for the
  whole sky (up to round 18), every streak ran to one vanishing point, a
  radial fan seen from below. It is 0 at the place where the page starts,
  and the footprints are carried through its derivative. (Gradient noise
  of some 128 and 51 km did as well at four times the cost of the frame
  under the shell.) It is read with `textureGrad` over the pixel's
  footprint (`f1`, `f2`: the footprint's axes on the map, drawn out along
  the ray's way and a little by the way through the deck), through the
  mipmaps and, where the GPU has it, its anisotropic filter.
- **The depth.** The optical depth follows the ice: `CI_TAU` = 4 times
  the ice (with its fibres), times `0.6 + 0.8 c` for the slider `c` and
  `0.3 + 0.7 m` for the map, and dense cores up to 1.5 times that (from
  0.04 to 0.3 of ice above the floor; the edges, and so the cover, as
  before): a tuft has a dense white body under its feathered edges (twice,
  as in round 16, large plumes stood as opaque white masses). Seen straight
  up most of a tail is at 0.05 to 0.5, its cores at 1 to 4, so the brightness varies with the
  thickness and blue shows through the thin parts. The slider takes a
  floor off the ice first, `0.04 (1 - c)^6 + 0.02 (1 - m)` (0.1 up to
  round 18, which the envelope now does much of): little cirrus
  shows only the densest tails, more shows weaker ones, and what is left
  fades in from nothing along its own strands and fibres, with no outline
  of its own. The floor is soft (`y^2 / (y + knee)` above it, the knee
  half the floor), so the depth grows smoothly from 0. (Round 7 cut a
  blurred body of the ice with a narrow ramp over a stored value near 1:
  flat white patches with smooth, cut-out outlines.) Little cirrus (up to
  `c` = 0.3) gathers in fields of some 40 to 60 km with wide gaps (noise
  over the map, `spread`): tufts with blue between. From 0.3 to 0.6 the
  tufts move into bands along the wind (`fields`: noise in the cirrus's
  frame, some 40 km long and a few km wide, with clear lanes between),
  which widen and join as the slider goes up (their threshold moves by
  0.7 of the slider up to 0.4, then by 0.4 of it up to 0.75: round 11's
  0.6 up to 0.65 put the cover at 0.6 eight points over round 9's);
  the bands are noise of some 80 by 20 km with weaker noise of some 40
  by 7 and 27 by 3.5 km on it (up to round 18 the 40 by 7 km led: many
  narrow bands evenly spaced, which stood as a crowd of streaks); in
  them the tails' share is 0.75 of the bands' strength, as the sheets
  and the bands' body take over;
  they bend (`ciBend`, by some 0.4 rad either way over 27, 10 and 4 km),
  so that they do not run straight to the vanishing point; a band also has a body of ice (below, the veil), so
  that seen from below, far off, the bands close up into long thin
  bands, as cirrus at dusk does. Spread evenly, the tufts stood far off
  in rows like the scales of a fish (round 10).
  Measured as the share of the view with a vertical depth over 0.03,
  looking up at 35 degrees from 0.3 km: 2, 5, 30, 72, 88, 100, 100 and 100 % at 0.1, 0.25, 0.4,
  0.6, 0.7, 0.8, 0.9 and 1; measured again with issue #9's veil, 4, 26,
  67, 85, 98, 100 and 100 from 0.25 on, against 4, 26, 70, 87, 100, 100
  and 100 just before it: the cover stays, the depth in it falls (see the
  veil) (round 18: 5, 8, 37, 71, 83, 95, 100, 100;
  the few forms of little cirrus now gather in groups, so that one view
  sees fewer of them; round 16 by the same measure: 3, 6, 22, 51,
  68, 91, 100, 100: blue between crisp strands, broken strands and
  eroded edges; round 15: 4, 8, 32, 68, 84, 96, 100, 100; round 14: 8, 21, 43,
  64, 77, 97, 100, 100; round 9: 6, 24, 45, 68, 82, 91, 100, 100). (The share of the
  picture that differs from `cirrus=0` no longer measures it: the metered
  exposure changes the whole picture when the cirrus brightens it.)
- **The veil.** From `c` = 0.35 a veil (cirrostratus) grows, `CI_VEIL` =
  0.4 of vertical depth at its median, times `smoothstep(0.35, 1, c)^1.6`
  and the map, mostly in the bands (`0.1 + 1.5 fields^2`); from `c` =
  0.7 to 1 it closes up into an even veil (`even`): it fills the lanes
  between the bands (`0.1 + 1.2 even + 1.5 fields^2`), its noise is
  a little weaker (`2.2 - 0.6 even` for 2.2) and it takes the fibres by
  less (0.65 of `CI_FIB_B.z`), so that it keeps faint streaks. It lies on the forms
  (see the body of a band, below): where there is no ice round about,
  only `CI_GAP` = 0.05 of it, so that much cirrus is more and longer
  strands with a milky body, and blue between them, as photographs of
  much cirrus fibratus show (some 20 to 60 % of the sky clearly blue
  between the strands in r03, r06 and a halo in thin cirrus, Commons).
  Evened out over the whole sky, as up to issue #9, 90 % of a view
  towards the sun from the ground at `cirrus` 0.85 was deeper than 0.78
  along the ray, a milky sheet with no blue; now 24 % of it is under 0.3
  (blue shows), and 4 % at 1. The thin veil (below) is the even sheet
  the moon's ring shows on. (With lanes, much cirrus at night stood as
  dark lanes across the moonlit veil, and the ring had no even sheet to
  show on. From 0.55, with its noise and the hairs of then weaker by more, the even
  veil wiped out the texture of the decks seen from near the shell:
  round 14's k5 and c2 were featureless grey.)
  Its depth is
  the exponent of noise (`ciVeilNoise`, times 2.2), so that it spreads as
  cloud depths do (log-normal: thick patches and clear lanes): bands along
  the wind at eight sizes, from 40 by 10 km down to 250 by 13 m, the
  smaller ones longer for their width (fibres), and waves across the wind
  of some 2 km, all bent (`ciBend`: the place across the wind shifted by
  noise at 20, 7.5 and 3 km, with its gradient, so the bands turn by some
  0.6 rad either way; round 11's ran straight and, from the ground, many
  thin clouds stood as straight radial bands like motion blur, g3). The
  three largest are 4 or less times as long as wide (round 16's 6, 4 and
  5 drew a fan of streaks to the vanishing point), and the fibres (the
  sizes under some 0.5 km across) are as strong as the veil is fibrous
  there (0.2 to 0.8, noise of some 13 by 10 km): a milky body, smooth in
  parts and finely fibrous in others. The
  two largest carry most of the swing; the middle sizes
  (round 10: 0.8 and 0.64 of the largest) are kept low, 0.35 and 0.3:
  with them, much cirrus seen from the ground was a field of short
  blotches of one size (g3). An octave fades out before its bands get
  narrower than a few footprints. A floor, `6 (1 - c)^1.5`, less in the
  bands and in the envelope (by 0.6), is taken off first, so that the
  veil comes in as patches that join as the slider goes up. It takes the
  fibres by `CI_FIB_B.z` (see the fibres). It lies in the envelope (0.15 of it outside, up to `c` =
  0.7, all over by 1), and is thicker and thinner over tens of km (noise
  of where the tails are, some 43 and 20 km: thicker round the generating
  cells; 0.55 to 1.45 of its depth): even all over, a deck
  seen from just under it was a featureless grey (round 18's k4, s3).
- **The thin veil** (`ciThin`). From `c` = 0.15 to 0.45 (a `smoothstep`)
  the envelope holds a thin veil, `CI_THIN` = 0.03 of vertical depth at
  its median (the veil's noise as its exponent, times 1.6), 0.25 of it
  outside the bands: the thinly veiled, milky sky between the bands of
  photographs. From 0.55 to 1 (`ciHaloGrow`, a `smoothstep`) it grows to
  `CI_HALO` = 0.05 and, with the even veil, spreads over the whole sky
  and evens out (its noise times 0.8 at the top). It does not follow the
  forms: it is the sheet of smooth crystals that draws the halo (below),
  a thin milky sky between the strands, through which the blue still
  shows. (Up to issue #9 it faded out as the even veil came in, and the
  ring was drawn on the even veil, some 1 to 3 deep at the top of the
  slider: thinned to 0.15 there, the moon's ring lost half its
  contrast.)
- **The body of a band.** From `c` = 0.2, `CI_BAND` = 0.8 of vertical
  depth at its median, times `smoothstep(0.2, 0.6, c)`, `fields^2`, the
  envelope and the map, with the same noise as the veil for its exponent:
  a band is a
  long, continuous body of ice with streaks along it, its tufts in it,
  not a row of separate dabs. Seen from below at dusk, these bodies are
  the long lit bands of photographs (up to round 18, at 0.5 of depth and
  under the sheets' streaks, the tails' commas led). It follows the ice's
  own texture (`gap + 1.25 tex - gap tex`), and so does the veil (`gap +
  1.2 tex - gap tex`): thinner in the lanes between strands, so that a
  deck seen from near it is streaky, not a fog of soft blobs (round 15's
  11 km views). Up to `c` = 0.45, `gap` is 0.5 and `tex` is
  `smoothstep(0, 0.08, ice)`: soft bodies round the few forms. From 0.45
  to 0.85 (`fk`, a `smoothstep`) the space between the forms opens:
  `gap` goes to `CI_GAP` = 0.05 and `tex` to `smoothstep(0.06, 0.4,
  ice)` (`CI_FORM`), so that the strands keep their body and the veil
  and the bodies leave the space between them. (`0.25 + tex` up to round
  18 drew the shapes of the tails and streaks into it; up to issue #9 the
  veil went even at the top, `mix(0.5 + 0.7 tex, 1, even)`, and filled
  the space between the strands.) Far off, `tex` reads the
  ice over some 0.4 km (the read of `ciBody`, below); read at the pixel
  (round 16), the veil and the bands took up every strand and stood as
  streaks; the march near the eye reads it at the place.
  Round 9's veil grew in proportion to the ice around and saturated: one
  even, pale sheet from edge to edge (depth 0.5 to 1 over 70 % of the
  view at `cirrus` 0.85 from 11 km).
- `ciBody` is the depth of the ice over some 0.4 km (or four footprints if
  that is wider): the light inside the sheet feels it. `ciVeil` is the
  depth of the thin veil: it draws the halo. `ciWide` is the depth over some
  10 km, from which the glow round the sun and the moon is drawn (the
  ice's, the veil's median and the thin veil's); it
  weighs the kinds by the bands and fields evened out by 0.8 (by the
  local ones, the moonlit veil, which followed it at night before PR #136, stood in
  lanes). It reads the ice over a footprint of some 10 km along the ray's
  way (`ciIceWide`): the mean of eight reads, four along the footprint
  and two across, each at the level of half their spacing. Read by the
  anisotropic filter, the mean jumped where the number of the filter's
  reads changed with the footprint's shape: the glow round the sun had
  arcs and straight edges across it, as if a sheet ended there (issue
  #54). Eight reads along the way alone drew the glow out into streaks
  towards the horizon; read finer, the ice's forms stood in the glow
  several times over. The glow is some 15 % fainter than with the
  filter, which read finer than the footprint.
- **The depth of a deck far off.** A ray crosses a deck aslant over
  hundreds of metres or more, and the ice it meets at different heights
  does not line up: the footprint grows along the ray by the stretch of
  map over which the ray crosses the whole deck (not across it: blurred
  across too, the strands of distant plumes averaged out to smooth
  patches); from the ground the blur is about a pixel. A form's ice spans
  more height than the march's spread (fall streaks hang over km), and a
  ray that grazes a form narrower than its crossing leaves it through its
  side: over the whole crossing, such a form has the depth of its share of
  it. (Over the height of the ice's spread alone, `ciSpread`'s full width
  at half the peak, 0.19 to 0.52 of the way, a tail some 8 to 30 km off
  and 3 to 10 degrees up from 11 km was a flat sheet seen edge on: an
  opaque white plate with pointed ends, issue #234. At 0.08 of the way,
  half a head's spread, a small dense tuft some 10 km off and 9 degrees
  up was a lens a few pixels high, its outline as hard as the pixel;
  beside a low sun, two white flecks.) Near the eye the march takes its
  place.
- Light: forward scattering by ice. A narrow diffraction peak within a
  degree or two of the sun, `CI_FWD` = 0.4 of the light scattered once,
  so that the glow round the sun stays small; it is a round aureole: it
  follows the sheet's depth over some 10 km (`ciWide`), and the ice just
  in front of the light only by 0.4, and it is drawn where there is ice
  around even if there is none in the pixel. (Drawn from the ice in
  front, a plume round the moon lit up as a bright patch of its own shape;
  from the depth over 2.5 km, as a smooth bright lens.) The rest goes by
  the phase of rough compact aggregates of columns (`ciGeo`), the ice that
  retrievals find in most cirrus (Cole et al. 2014; their mean cosine
  0.77 with the peak): a lobe forward and a broad
  part to the side, `0.733 hg(mu, 0.75) + 0.267 hg(mu, 0.15)`, mean cosine
  0.59, so 0.75 with the peak, little light back (some 0.15 of the mean
  beyond 120 degrees, against 0.6 up to round 19, whose lobe of 0.7 and
  part back of -0.3 had a mean cosine of 0.55), and no halo of its own
  (the halo below is drawn apart). Then the 22-degree halo
  with the dispersion of ice (soft, some 1.4 degrees inside), drawn by
  the crystals of the thin veil (`ciVeil`, its depth along the ray; see
  the thin veil): by day only 0.03 and only where there is a thin veil,
  from a depth of 0.02 to 0.1 along the ray (`CI_HALOT`), since
  photographs of much cirrus towards the sun mostly show none: 0.05 to
  0.17 drew a clear coloured ring in every veil; at night, by the moon,
  0.17 in thin cirrus, as photographs show halos in cirrus fibratus, up
  to 0.25 where there is a thin veil (from 0.01 to 0.08 along the ray),
  and 0.08 more as the thin veil grows into the halo's (`ciHaloGrow`:
  with the strands thicker and the space between them clear, the ring at
  `cirrus` 1 from the ground stood 6 % less above the sky inside it than
  on the even veil before), where there is a depth of 0.02 to 0.15 over
  some 10 km and here; it fades as the ice scatters the light again, as the
  rest of the light scattered once does: taken by that twice, and at 0.03
  to 0.07, the ring did not show at night through a veil, where
  photographs show it; and where it shows, that share of the crystals is
  smooth, and the light scattered once by the rough ice is less by it
  between some 8 and 21 degrees, where smooth prisms send none: with the
  rough ice's lobe there in full, the inside of the moon's ring filled
  up, and from 11 km the ring stood out half as much; now the ring is
  1.04 to 1.22 times the sky just inside it over the night views, against
  1.00 to 1.15 up to round 19 and 1.10 in a photograph of a lunar halo),
  light
  scattered once with the sheet's own shadow (a low sun enters the sheet
  within some seven times its thickness, between the clouds, so cirrus at
  sunset is lit gold), a share scattered many times (`1 - exp(-0.3
  tau)`; its sunlight fades with a quarter of the depth, as ice sends most
  of it on forward: with the full depth, thick ice towards a low sun went
  darker than the sky behind it). That light still goes forward, by
  `hg(mu, 0.5 / (1 + 0.25 ciBody))`, a lobe that widens as the sheet
  thickens round about (by the depth at the pixel, each dense strand next
  to the sun stood as a dark stroke on the bright veil), `CI_MANY` = 2.3
  times as much as its share and path give, so that the sheet sends out
  the sunlight it takes: integrated over the sphere, what it sends is 0.94
  to 1.02 of what it takes out of the sun's beam, at vertical depths from
  0.05 to 4 and the sun 38 degrees up, and of a sheet of depth 1, 0.25 of
  that goes back up. (Up to round 19 most of it went evenly, `0.15 tauV /
  (tauV + 0.3)` over the sphere and `0.3 hg(mu, 0.5)`: of a sheet of
  depth 1, 0.4 of the light went back up, of depth 2, half, and a thick
  sheet was as bright away from the sun as near it, a milky veil. A lobe
  of its own keeps dense ice next to the moon from standing dark against
  the thin ice round it.) At dusk it goes evenly (below). And the sheet
  sends skylight, from its own table (`ciSky`, less the share `CI_FWD`,
  below: by day the mean light, in the Earth's shadow the light through
  its faces; see [The air](#the-air)), plus the share `ciGlow` of the
  rest of the mean light, the glow on its own horizon: that light comes in
  level from the sun's side, as a low sun's does, and reaches the ice
  between the strands as the low sun's light scattered once does,
  `exp(-0.6 tauP / 0.15)` (`tauP`, the depth over the way towards the sun,
  `ciLowSun`, read whenever the sun is under the sheet's horizon); and
  light from the low clouds below, at the mean distance of the decks
  seen. Measured with the sun 6 and 9 degrees down from 0.3 km (a debug
  build that wrote the light of each part, in the densest fifth of the
  cirrus):
  - Looking up at -9 degrees, the air below the sheet gives twice the
    light of the air behind it (behind / in front 0.46; at -6, 1.14). So
    the sheet hides little, and what it shows is its own light: 3.0 times
    the clear sky with the mean light (lavender), 1.2 times with the
    light through the faces alone (faint, `texture` 0.011 where the
    owner's report asks 0.025), 0.038 with the glow between the strands
    (blue-grey streaks).
  - Towards the glow most of the light comes from behind the sheet (2 to
    4 times that in front), so the sheet hides much: 10 to 20 degrees
    over the glow at -7, the median of the cirrus is 1.09 times the clear
    sky with the mean light, 0.99 now; within 10 degrees of the horizon
    0.83 to 0.85.
  - Within some 10 degrees of the horizon much cirrus (`cirrus` 0.9, the
    weather Cirrus) covers 93 to 95 % of the view, seen edgewise: a band
    darker than the glow but even, with no glow between its streaks. At
    `cirrus` 0.35 the streaks there stand dark grey with the glow between
    them, as in photographs of a few streaks of cirrus uncinus.
- **Two lights** (`uCiLights`): the sheet is lit by the sun
  and by the moon at once, each with its own single and multiple
  scattering, its own march sums near the eye (the vectors `onceN`,
  `onceDN`, `tsS`) and its own two numbers in the pass (`lkL`): the sun
  wherever its rays reach the sheet past the planet (`raySphere`, and
  reddened through `depthToTop`), the moon with its ring and aureole as
  by night (`nightK`). The sun's rays that pass low over the planet are
  bent round it (`CI_REFR` = 0.02 rad where they graze the ground, twice
  the 34' of the horizon seen from the ground, less as the air they graze
  thins), which lifts the sun seen from the sheet by up to a degree: the
  bend is found in three steps from the lowest point of the bent ray
  (`cirrusLight`; 0.5 degrees with the sun 3 degrees under the sheet's
  horizon, 1.0 at 4.5). The bent rays also spread and stay low for
  longer: the light is less by the flattening of the sun's disc seen past
  the planet (`dim`, 1 over 1 plus the change of the bend with the height:
  0.6 where the ray grazes 2.6 km, 0.5 at 0.6 km, as the setting sun is
  flattened), and the depth along the ray grows by `1 / sqrt(1 - kappa)`,
  `kappa` the ray's bend over the planet's (`air`, 1.09 and 1.12 there).
  Without them, with the sun 4.5 degrees down, the whole deck below an eye
  at 40 km stood lit brick red by rays that had grazed the planet within a
  few km; now the light there is a fifth as much, deep red and dim, and
  fades into the sheet's own grey towards the eye (from 40 km at the
  sun's -4.4 degrees, the sun's light on the sheet is 18 times its sky's
  light some 280 km towards the sun, 1.6 times at 120 km, 0.1 to 0.5
  times from 80 km in). As the sun sets, the Earth's shadow sweeps across
  the sheet: from 0.3 km, looking towards the sun, the cirrus is red over
  the whole view until some 4.25 degrees down, its edge crosses the view
  from 4.5 to 5, and a red band stays low over the glow to some 6.5
  degrees; seen from 40 km with the sun some 4 degrees down, the far deck
  towards the sun is a red band. (Without refraction the edge passed
  overhead a degree earlier, at 3.25 to 3.5 degrees down, where
  photographs some 3.5 degrees down still show cirrus lit pink overhead.
  Up to this change the cirrus shared the low clouds' one
  light, `uLight`, which hands over from the sun to the moon between 3
  and 4.5 degrees down: the pink cirrus faded over the whole sky at once.)
  The pass keeps each light's two numbers as floats, or as halves when
  both lights are on. The two lights' numbers are found in one body of
  vectors (`hg2`, `ciGeo2`, `ciOnce2`): two copies, or a loop over them,
  took Microsoft's compiler as long. The two lights cost the start on
  Direct3D 11 in the scene's program more than in the pass: timed alone
  with Microsoft's compiler (CPU time, 2026-11-27), the pass took 7.4 to
  7.9 s before the two lights and 7.5 to 8.5 s after, the scene 6.0 to
  6.2 s before and 7.3 to 7.6 s after (`cirrusLight`: its loop over the
  two lights, the refraction, the reads of `ciSky`). Of that, the moon's
  light was some 0.3 to 0.5 s (the scene with the sun's light alone),
  which the halo's angle found once, before that loop, wins back.
- **A low sun** (`duskK`, a `smoothstep` of `li`, 1 over the sine of the
  sun's height where it is capped at 0.15, from 2 to 6: the sun from some
  30 degrees down; while the sun lights the cirrus) runs along the decks: its light
  reaches the ice through the ice on its way in, not through the column
  above it alone. The depth it meets, for the light scattered once and the
  light scattered many times, is read over the way towards the sun
  (`tauP`: both decks, `CI_PATH` = 0.45 km a unit of `li`, some 3 km at
  dusk, `CI_PATHW` = 0.3 km across, centred half of it on), and the share
  scattered many times is `1 - exp(-0.3 li tauP)`, as the light that has
  gone that way in, with an even phase (`CI_DIFF` = 0.08, isotropic):
  light spreads through the sheet over km, so a whole band glows at
  dusk, its thin parts with its dense ones. Read through the local
  column (as up to round 17), the light scattered many times grew as the
  cube of the depth: only the dense cores were lit, and dusk stood as a
  field of bright dashes and hooked heads on a grey sky. The march near
  the eye keeps its own light, step by step, through the same depth at a
  low sun (`ciLowSun`, read once before the march, at its middle; farther
  on, where the flat reads put the ice): each step's column blends to it
  by `duskK`, so that the cirrus near the eye at dusk is lit as the same
  cirrus farther on.
- **By the moon** (`nightK` = 0.9 for the moon's light, 0 for the sun's;
  the halo takes its night strength for the moon's light and its day
  strength for the sun's) the ring
  fades by the depth over some 10 km by that much, the aureole follows the
  ice in front of the moon by less (0.1 for 0.4), and a broader aureole
  (some 7 degrees) is added: photographs of a lunar halo show a bright
  aureole and a clear ring. The sheet's own light (scattered once and many
  times, and its share of the sky's light) keeps the depth at the pixel,
  by night as by day, so that moonlit cirrus shows the streaks and veils
  of the day, by its own light. Before PR #136 that light followed the
  depth over some 10 km by 0.9 too (since round 16, so that the lanes
  between bands would not stand dark across a grey veil): under the moon
  only the halo and faint streaks showed, and from some 4 degrees under
  the horizon on, where the light is the moon's (`uLightI` near 0) and the
  cirrus is lit by the twilight's sky, the cirrus was one flat veil with
  no streaks (the texture of the luma, `texture` in `look`, 0.003 looking
  up at the sun's -9 degrees, against 0.047 after PR #136: lavender
  streaks lit by the mean light; 0.038 since the cirrus in the Earth's
  shadow takes the light through its faces and the glow between its
  strands: blue-grey streaks).
- **What lies behind shows through.** Some `CI_FWD` = 0.4 of the ice's
  extinction is diffraction by its crystals: light turned by less than a
  degree, which goes on as if not scattered. The march through the air
  keeps a second transmittance for what is wide (`visX`: the air, the
  sea, the clouds): through the cirrus it is `Th + CI_FWD (1 - Th)`,
  while the sun, the moon and the stars get `Th` (their diffracted light
  is the aureole). So the blue of the sky behind thin ice, and the sea
  under it, show through, softened; at dusk away from the sun the ice
  keeps some of the blue of the upper sky behind it as well as the
  reddened sunlight on it. A fibre in a thick
  body of ice is lit through the body (`ciBody`), so dense patches are grey
  inside and their thin edges bright. A dense core is lit through the
  depth of its body, and its own depth there counts by only `CI_SHADE` =
  0.3: sunlight enters the sheet aslant and spreads through it over some
  0.5 km, so a dense core in front of the sun is darker than the bright
  veil round it, but softly and broadly (lit through its own column, as
  up to round 18, each dense head stood as a dark stroke on the grey veil
  towards the sun from just under the shell). Sunlight reaches the shell through
  the air above it (`depthToTop`, the table of depths; an eight-step march
  before): at a low sun it is reddened.
- **The glow of the night sky** (airglow and the Milky Way) is wide, so
  it passes the cirrus as the air behind it does (`visX`), and the ice adds
  the rest, `1 - CI_FWD` of it, as its own light: taken out by `Th` and
  half of it given back, dense ice stood as dark streaks across the
  moonlit sky.
- **Towards the sun** the sheet sends thirty to fifty times the light of
  the sky round it, more than the screen shows: its thick and thin parts
  would be one white glow, where a photograph through such a veil keeps
  them apart. The light scattered forward rolls off smoothly towards
  `CI_ROLL` = 1.8 times the screen's white (after the exposure,
  `x -> R (1 - exp(-x / R))`), so the texture of the ice stays outside a
  bright round zone round the sun, as in a photograph. The rest of the
  cirrus's light is untouched. The meter does not see that roll, which
  hangs on the exposure: it sees the light scattered forward rolled off
  the same way towards `CI_METER` = 12 times the light of the sky at the
  sheet (`msS` and `msM`, the light from round about), about where the
  screen rolls it off by day (11 to 28 times in the views measured). What
  the meter is to see differently, `HM`, joins the sun's disc in `G`
  (see [Exposure](#exposure-and-the-tone-curve)). The aureole follows the ice in front by
  0.4 (0.25 before).
- The cirrus's shadow dims the direct light on the low clouds and the sea
  (half the depth counts: ice scatters mostly forward). On the low clouds
  it is taken near where the ray crosses 1.1 km, not at the mean place it
  met them: with the sun at 3 degrees a place 50 m higher takes the shadow
  of cirrus 1 km farther off, and on a soft deck its edge stood in steps.
  The way along the ray is the height to go over the ray's slope `s`
  there, with `s^2 + 0.03^2` for `s^2` (less where the ray is nearly
  level), and at most 10 km. (Taken at that crossing itself, when within
  30 km of the mean place, with the eye near the clouds' height the place
  jumped across one row and raced along the ray where it grazes 1.1 km: a
  thin dark line and flat lit slabs across the clouds a degree under the
  eye's level.) From 1 to 1.4 km over that height the place moves less
  and less, and not at all higher up: a tower's side 2 km over it took the
  shadow from 10 km behind it just over the eye's level and from 10 km
  before it just under, a razor-straight dark line across the tower at
  dusk with a pale cap above; and a tower's edge is hard, so its mean
  place does not jump. Nor does it move on rays within some 3 to 9 degrees
  of level (`s` from 0.05 to 0.15, by degrees): there a jump along the ray
  moves the place little in height. The move ran from 8 km behind the
  cloud to 8 km before it over the few rows round the eye's level, and a
  heap seen level from 1.66 km wore a level band at the eye's height, with
  flat dark slabs among the far heaps. It reads the mean
  of the two decks over 0.5 km (`cirrusDepth`), or over what the sun's
  disc covers if that is more (0.0093 of the way to the cirrus: 1.5 km
  with the sun 3 degrees high, where 50 m of a tower's height are 1 km of
  cirrus, and read over 0.5 km each streak of the cirrus drew a dark level
  band across the tower); so does the glare, towards the sun and towards
  the moon, over 0.3 km: the scene reads them all in one loop (`ciCloud`,
  `ciSea`, `ciGlare`, and with the middle clouds `ciMid`), as each call is
  a copy for the compiler. These calls leave
  out the fibres and the veil's noise (`ciDensity` with `fibres` false),
  which average out over such a footprint. The cirrus's loops (the bends, the sheets) run
  to bounds the compiler cannot know (`CI_N`), so that it keeps them as
  loops: unrolled, they added some 0.6 s to the time the driver took to
  finish the scene's program, on every page. (The fibres' three patches
  are a loop the compiler unrolls: kept as a loop, the frame under a deck
  took 0.45 ms longer, and unrolled, Microsoft's compiler takes no longer
  over the pass than it did with the hairs: see
  [development.md](development.md#gpu-time).)

**Its own pass.** `highCloud` runs in a program of its own (`fs` with
`CIRRUS_PASS`), drawn before the scene into one target of the frame's
size (the first layer of `passes`, RGBA32UI, unit 16) and its depth
(unit 17; the low clouds' pass has the second layers): what the sheet
lets through (`Th`) as the depth, and as bits the distance its light comes
from (`tHigh`) and three numbers of that light (`lk`: the share of the
light from round about, `aL`; the light scattered forward, without its
halo and with it, by unit of the sunlight that reaches the sheet). The
scene reads them at its pixel and makes the light `H` (`cirrusLight`:
the sunlight through the air to `tHigh`, the skylight there, the halo's
shape by wavelength). Microsoft's compiler (ANGLE on Direct3D 11) took
165 s over the scene with the cirrus in it; apart, the two programs
compile at once, in 11 and 8.4 s (see the GLSL rules in
[development.md](development.md)). One target and the depth, not four
targets: ANGLE there compiles a program again at its first draw into
more than one target, and the GPU process waits for it. The light
scattered forward is the same sum as before in another order: a few
pixels in a picture differ by one level of 8 bits.
The march through the air treats the cirrus as its second layer.

**The ice's textures.** They are drawn by the `ice` program, which is
apart from `noise`: the driver here finishes a program at its first draw,
and the ice made `noise` take 1.7 s for it on every page. The cirrus's map
(`uZ` = -2) is drawn first, before the noise (see the loading). `uIce`
(4096 x 4096, RGBA8, a tile of 40.5 km, 10 m a texel; the four kinds) is
drawn with `uZ` = -3 in pieces of 512 x 512 (`ICE_PIECE`), so that no
single draw keeps the GPU long; then `uIceWay` (a quarter as wide, RGBA8;
`uZ` = -4, one draw): in R and G the way the ice runs, from the four
kinds together and the ice's mipmaps; in B and A the mean age of the ice
(its kinds weighed 1, 1, 0.5 and 1: `iceField` also sums the ice weighed
by its age, and `iceAge` writes it, RG8, as wide as the ice, deleted once
read), stored with its weight (A, how much ice; B, A times the age) so
that the mipmaps average it where there is ice. The age is drawn after
the ice, from the same field again (`uZ` = -5, in pieces too), not into
a second target of the ice's draw: ANGLE on Direct3D 11 compiles a
program again at its first draw into two targets while the GPU process
waits, and for the ice program that stopped the whole browser for 4.5 to
8 s during the loading (issue #147); a draw into one target does not
wait. The second pass draws the field once more, during the loading: the
time from the noise to the cirrus built stayed within its spread there
(0.3 to 0.5 s, against 0.3 to 0.8 s). Nothing reads the ice over less than 20 m
(`CI_MINF`), so its finest level is read only through the mipmaps; built
at 2048 (20 m) instead, it took a quarter of the time, but its texels,
point-sampled where 4096's mipmap averages four, stood as rows of soft
beads from just under the shell, and from the ground the ice was
softer. Both decks
read the same textures, each in its own frame. They are built during the
loading, in batches, if the page starts with cirrus; else when cirrus is
first shown (`buildIce`, called by `render`, all at once), so that a sky
without cirrus never pays for them. That one frame sends the GPU about
twice the ice's work of before #147, as the age has a pass of its own.
The browser stands still then: on Direct3D 11 15.3 to 17.9 s, against
20.5 to 22.8 s before #147 (3 runs each, a busy machine). Most of it is
the link of the ice program and the cirrus's pass, waited for. Its loops run to bounds the compiler
cannot know (`ICE_N`), and `iceSystems` and `iceStrands` are called once
each (the three kinds of systems in one loop): unrolled and copied (round
16), the program took the driver some 0.9 s longer to finish, which the
first picture waited for. The ice program itself is compiled at
start only if the page starts with cirrus; else `buildIce` compiles it and
waits for it, so the first move of the slider from 0 takes that long once. On an RTX 3090 they take some 0.25 s
of GPU time, and the first picture comes about 1 s later than without
cirrus (see [development.md](development.md#gpu-time)). A renderer without
a GPU (its name says SwiftShader, llvmpipe, softpipe, software or Basic
Render) builds them a quarter as wide (`ICE_SOFT` = 1024, 40 m a texel). The name decides, not a timing, so that a
renderer always draws the same. Every pattern in them repeats with the
tile, and the tile two or four times in a unit of each deck's frame,
which repeats ten or four times over the map.

## Sun, moon, stars

**The rule.** Every light beyond the air, the sun, the moon, the stars, the
airglow, the Milky Way and the zodiacal light, is drawn with its own
brightness at every hour. Besides the exposure and the tone curve, only
the air decides what shows: each light is dimmed on its way to the eye,
and the light the air scatters towards the eye (of the sun, and of the
moon) lies over it. A star by day is lost because the bright sky sets the
exposure and lies over it, not because anything switches it off; as the
twilight fades, the stars and the Milky Way come out by themselves, the
brightest first. No switch on the hour, the sun's height or the moon's,
and no threshold on one light's contrast, raises or hides a light. Where a
light needs help to look as the eye sees it, the help is a fixed function
of that light's own brightness (below) or the night's tone curve, which
applies to everything alike.

Rays that reach the top of the air (no sea, not behind a thick cloud) get,
all dimmed and reddened by the air:

- **The sun**: a disc of 0.267 degrees radius (`SUN_R`), of a fixed
  brightness (`SUN_L` = 2000 in these units).
- **The moon**: a sphere lit by the sun (`uSun`), so its phase comes out by
  itself, with darker seas from noise, by day as well (a pale day moon).
  The dark side holds the earthshine: the sunlit Earth seen from the moon,
  `EARTHSHINE` = 4e-6 of sunlight per steradian under a full Earth (at
  new moon), times the phase law of a sphere that scatters evenly
  (Lambert's: `(sin b + (pi - b) cos b) / pi`), the Earth's phase angle
  `b` being the moon's elongation: 0.72 of it under a crescent of 4 days,
  0.32 at a half moon, none at full moon. The light of a full Earth on the
  moon is some 1e-4 of sunlight's ("0.01 %", Wikipedia, Earthlight), so
  the dark side is about 1e-4 of the full moon's surface (`EARTHSHINE` over
  the full moon's mean, 0.039 per steradian). Before, it was 1e-6 at
  every phase.
- **A small moon** (`moonPixel` in `night.glsl`). The disc fades inside
  the limb over 1.5 frame pixels, up to 0.37 of its radius (about
  1.5 pixels at 1080 rows). The radius on Low at 365 × 206 is 0.78
  of a pixel. The full 1.5-pixel fade used to dim even the centre.
  Keep the centre sample while one pixel spans at most 0.4 of the
  radius. From there to 0.95 of the radius, blend to a 3 × 3 mean
  over the pixel. The spread of the rays is scaled by the cosine
  from the camera axis. Each ray has its own surface normal
  and illumination. Take the mean albedo for the seas in the small
  disc, and the noise of the surface in the resolved one.
  The mean includes the sky in front. A thin white crescent
  averaged in radiance can turn a whole pixel white. Approximate
  the screen response by `sqrt(y / (1 + y))`, with `y` the exposed
  luminance times 0.6. The factor sets the shoulder of this
  approximation. Average in that curve, invert it and subtract
  the background. The resulting disc light still goes through the
  same air and screen curve as the sky. Average the fraction of
  background hidden by the disc separately, in area.
- **A body's disc as the eye sees it** (`discSeen`). The eye that looks at
  the moon adapts to it: a thin crescent is dazzling, and the earthshine
  beside it, some thousand times fainter, is a grey disc; on a screen with
  one exposure, the night's exposure took the earthshine near white and a
  crescent showed as a whole pale disc with a brighter rim. So a body's
  disc, the sun's and the moon's alike, is shown at most at about
  `DISC_SEEN` = 16 times the screen's white in its mean over the disc:
  its own light is taken by `1 / sqrt(1 + (x / DISC_SEEN)^2)`, `x` its mean
  light at the eye over its disc as shown after the exposure (the body's
  light outside the air, `uMoonTop` for the moon, over the disc's solid
  angle, times the air's transmission along the ray). Within a disc the
  ratios stay as they are, so the crescent runs into white and the
  earthshine shows grey, and the less of the disc is lit, the brighter the
  earthshine shows beside it. The glare over the disc and round it follows
  in part (see Glare, below). A body far under `DISC_SEEN` is as
  before: the day moon (the factor is 1 within 1e-4), the dim red sun on
  the horizon. The sun's disc by day stays white, some 5000 times over it;
  the stills with the sun in view at 0.3, 3 and 11 km by day and at sunset
  move by at most 5 levels in a few pixels of its edge, and their
  exposures not at all. Under a crescent of 4 days from 11 km (the sun 24
  degrees down) the disc's centre is at 64 of 255 over a sky of 27, the
  crescent white, the disc's edge sharp (the earthshine alone: 54); before,
  249. In twilight (the sun 12 degrees down) the earthshine was grey
  already and stays so (73 over a sky of 11; before, 43, with the dimmer
  earthshine). Under a half moon the dark half is dark (31 over a sky of
  9); under a full moon the disc is white as before.
- **Airglow** (`uNight`), brighter towards the horizon (van Rhijn's factor),
  up to 40 km. From 40 to 100 km (`ORBIT_KM`) it goes over to the light of
  its layer itself (`airglowDepth`): a shell of the air some 85 to 100 km
  up (`AIRGLOW`, the mean of a wide and a narrow shell, a layer brightest
  in its middle), its depth along the ray over its depth straight up. Seen
  from below it is van Rhijn's factor of a thin layer (6 at the horizon,
  where the old factor's 3.2 takes in the air's loss). From above the
  layer no ray to space meets it but along the limb: there it lies
  edge-on, at most 68 times as bright as straight up, a thin line under a
  black sky; and it lies over the planet too (1 time at the nadir, up to
  5.9 times just inside the limb). The part of
  the layer before a ray's lowest point lies in front of the air and
  keeps all its light; the rest takes the air's loss as below. That near
  part (`glowNear`) is added after the rest, whatever lies behind it:
  added with the light from space, it was lost where a deck along the limb
  hid that, a darker line under the airglow's and a step at each cloud's
  edge. It is worked out only from 40 km up and off the ground. Before, the
  airglow was added to every ray to space at every height: from orbit the
  sky over the limb glowed grey and there was no line. Its colour is the
  page's airglow colour at every height (`uWL` to the power -3);
  photographs from orbit show the line green (the oxygen's 557.7 nm). (Drawn
  in the colour of its lines from orbit, the green line and a red layer
  above it, it came out grey and dimmer: the night is drawn as the
  dark-adapted eye sees it, and the rods see no colour.)
- **The Milky Way** (`milkyWay`): a noise pattern on the real galactic
  plane, brighter towards its centre, relative to the airglow.
- The air takes only half of the airglow's light away: it scatters much
  of what it takes back towards the eye, and the sky from cruise brightens
  towards the horizon (by about 1.5 times at 5 degrees up) instead of
  staying flat.
- **The glows as the eye sees them** (`glowSeen`). The Milky Way and the
  zodiacal cone (below) are large faint glows that the dark-adapted eye
  sees plainly, where a screen's dark end would hide them: a real sky is
  some 300 S10 (stars of the 10th magnitude per square degree; Masana et
  al., 2021: airglow 165, zodiacal light 95, starlight 75 nW/m2/sr at the
  zenith), the Milky Way's bright clouds 300 to 650 S10 over it, twice to
  three times the sky. So they are drawn more than their light, by a
  fixed function of their own brightness together (`b`, in S10, before
  the air), at every hour:
  - the lift, `1 + (EYE_GAIN - 1) / (1 + (b / GLOW_SEEN)^2)`: `EYE_GAIN`
    = 6 times its light for a faint glow, and less as its brightness
    passes `GLOW_SEEN` = 2000 S10, down to its own light. The Milky Way
    keeps 5.5 to 6 (its brightest clouds, 650 S10: 5.5), the cone 40
    degrees from the sun and beyond 5.3 to 6; the cone at 30 degrees
    (1700 S10) gets 3.9, at 25 degrees 2.8, at 22 degrees (3600 S10) 2.2,
    at 15 degrees 1.2. The brightness drawn rises with the real one
    throughout (by at least 0.375 of it). Before, one factor of 6 served
    both: it drew the cone's base, which is 10 times the sky, 5.6 times
    as far over the sky as the Milky Way's brightest clouds, as its light
    is. The eye does not see it so: its threshold for a large area falls
    as the fourth root of the background (Crumey, 2014, Eq. 35: a
    contrast of 0.11 on a dark sky with a field factor of 2, 0.054 at 3000
    S10), and counted in such steps the Milky Way's brightest clouds stand
    13 steps above the sky, the cone at 30 degrees 24, at 25 degrees 30 and
    at 22 degrees 36: 2 to 3 times as plain, not 5. With the lift by
    brightness the light drawn goes as those steps from 300 to 3600 S10,
    within a quarter. Observers on the ground, who see the cone from some
    30 degrees on through the air of the horizon, call it "of similar
    brightness to the Milky Way" (Cowley) and "bright enough to cast
    shadows" under the darkest skies, as the Milky Way in Sagittarius
    (Bortle, 2001). It remains a look: in light, both glows are drawn up
    to 6 times too strong against the sky.
  - the share of the air's loss it bears, `1 - 0.5 / (1 + b /
    GLOW_AIR)`, `GLOW_AIR` = 400 S10: half for a faint glow, as the
    airglow (it gets back from the rest of the sky about what it loses),
    0.7 to 0.8 for the Milky Way's bright clouds, 0.94 for the cone's base, which
    gets back next to nothing and is dimmed nearly as a star (for the
    zodiacal light from the ground, Noll et al., 2012, find 0.56 of a
    star's loss at 200 S10 and 0.71 at 400). Looking level from 11 km a
    star keeps 0.19 of its light at 555 nm (ozone and the air), and the
    cone's base now 0.22, where half the loss left it 0.44; 2 degrees up,
    0.39 (0.60); from 0.3 km at 10 degrees up, 0.35 (0.56).

  On a moonless night, towards Sagittarius from cruise
  (`date=200&time=22&moon=0&yaw=-0.6&pitch=33`), the Milky Way's plane
  stands at 22 to 39 of 255 over a sky of 7, as with the one factor
  (within 2); under a quarter moon it is faint, and under a full moon it
  is lost in the moonlit sky. Before, it was raised up to 6.5 times more
  as the night eye came in, by its contrast with the sky and the moon's
  glare in the eye (`MILKY_EYE`, `MILKY_SEEN`): as a moon set, that
  contrast crossed its threshold within a few minutes and the Milky Way
  came in at once.
- **The zodiacal light** (`zodiacal`): sunlight scattered by the dust
  between the planets, of the sun's colour, a cone along the ecliptic
  that is brightest near the sun, a faint band along the rest of it, and
  the gegenschein opposite the sun. It is a fit to the table of Leinert
  et al. (1998, "The 1997 reference of diffuse night sky brightness",
  A&AS 127, 1, Table 16: the brightness seen from the Earth at 500 nm, in
  S10, stars of the 10th magnitude per square degree, by the ecliptic
  latitude and the ecliptic longitude from the sun), within 4.5 % rms
  and 13 % at most over its 182 values and the pole's 60: a falloff as
  the power -2.46 of the angle from the sun, flattened towards the
  ecliptic as seen around the sun (to a quarter square to it), over a
  floor of 79, and two bumps at the point opposite the sun, one some 13
  degrees across (the gegenschein) and one wider. Along the ecliptic it
  is 9000 at 15 degrees from the sun, 1900 at 30, 400 at 60, 200 at 90,
  140 at 135 and 180 opposite the sun; 60 at the ecliptic's poles. The
  airglow (`NIGHT`) is about 130 overhead, and the Milky Way along its
  plane about 65 away from its centre and 300 towards it (to 650 in its
  brightest clouds). One S10 is
  `S10` = 6.61e-12 of the sun's light per steradian (the sun at V =
  -26.74). Inputs: the cosine of the angle from the sun (`uSun`) and the
  sine of the ecliptic latitude, from the ecliptic's pole (`uEcliptic`,
  set from `OBLIQUITY`); so it is the real ecliptic for the date, the
  time and the place. Nearer the sun than the table goes (15 degrees on
  the ecliptic), the power goes on, to 2 degrees. `zodiacal` returns the
  cone (the power term) and the rest (the floor and the bumps) apart, and
  for the cone as it is drawn its brightness along the ecliptic and its
  shape across it.

  It is drawn at every hour; by day and in civil twilight the sky is
  thousands of times brighter and lies over it. Its floor and the
  gegenschein are drawn as they are, at half the air's loss, as the
  airglow (the gegenschein, some 40 S10 over the band, is at the eye's
  threshold, and does not show on the page). Its cone is drawn as the eye
  sees it (`glowSeen`, above), of the fit's brightness along the ecliptic,
  and across it as the eye sees it: along the ecliptic the fit widens with the
  angle from the sun (it is flattened by the same ratio at every angle),
  and drawn so the cone spread into a fan and read as a soft glow on the
  horizon. The eye sees a cone instead, widest and brightest at its base,
  whose sides close in all the way to its tip (Trouvelot's drawing of
  1876, reports from dark sites). So it is drawn as a band of half width
  (to 1/e) 20 degrees at 15 degrees from the sun, narrowing fastest near
  the sun, towards 2 far from it (`ZODI_BAND`; 15 at 24 degrees, 9 at 50,
  4 at 80), with a skirt twice as wide (0.15 of it). A moon fades it only
  as the moonlit sky lies over it. Before (round 4) the cone was raised
  by its contrast with the sky behind it, from `ZODI_SEEN` = 0.25 up to
  `ZODI_MOST` = 6 times the sky, faded by a moon above the horizon
  (`ZODI_MOON`), and drawn only once the night eye came in.

  On a moonless spring evening (sun 22 degrees down, 35 degrees north;
  `date=80&time=19.81&yaw=98.6&pitch=9&moon=0`) the cone stands from the
  horizon to some 60 degrees up. From 11 km it is brightest 30 degrees
  from the sun, at 73 of 255 over a sky of 9 (25 degrees: 52; 40: 64; 50:
  46; 60: 33), some 3 times the level of the Milky Way in Sagittarius;
  from 0.3 km, through the air of the horizon, at 47 and 41 at 40 and 50
  degrees, about the Milky Way's brightest (39), as observers on the
  ground describe it; from 40 km, with no air before it, 96 at 25
  degrees. With one factor of 6 and half the air's loss it stood at 127
  at 25 degrees from 11 km (115 at 30), half of white, 74 from 0.3 km and
  160 from 40 km. As dusk ends near the ground the twilight now fades
  into the cone (its level 33 to 38 from the sun 14 degrees down on);
  before, the cone came up again after the twilight, from 50 to 88. From
  cruise it still comes up as the exposure opens (18 at 14 degrees down,
  74 at 20), as the stars do. Under a gibbous moon in the last of the
  twilight it is a trace. It costs a few operations per pixel of sky, at
  every hour.
- **Stars** from Wikidata (CC0), to magnitude 6.5 (`data/stars.bin`: six
  bytes per star, brightest first, 8,873 stars, laid out as
  `data/stars.md` says; built by
  `tools/make-stars.py`, the source is named in `THIRD_PARTY_NOTICES.md`). About a hundred
  stars that Wikidata gives no V magnitude have one estimated from their
  other bands.
  `buildStars` puts them into a `GRID` by `GRID` (128) octahedral map of the
  sphere with up to `SLOTS` = 8 stars per cell, and enters each star in
  every cell its disc can reach, so the shader reads one cell per pixel
  (`starCell`). A star is a point, with a colour from its
  B-V index (Ballesteros's temperature, then a tilt of the spectrum) and a
  compressed brightness (a "look": `STAR_LN_MAG` = 0.645 in ln per
  magnitude, 0.7 of the real ratio). The sun has diffraction spikes.
  A star has a smooth core. The brighter it is, the more of that core
  stands out against the sky. `STAR_GAIN` sets the reference peak for a
  star of magnitude 6.5 to 20 times the radiance of the airglow. The
  air dims it by its transmission. The sky, the exposure and the tone
  curve determine whether the star shows. On a moonless night from
  cruise the faintest stars of the catalogue just show. The brightest
  ones come out first at dusk.
- **A star's spot.** On High the picture sets the width and gain of the
  spot. The frame can change size during a turn. On the other levels
  the frame sets both. `uStarRows` gives the height of this grid. In
  either case the camera projects the star onto the actual frame, so
  the distance from the star to a sample includes the frame's jitter.

  A pixel in the centre of a frame with `STAR_ROWS` = 900 rows spans
  4.6 arcminutes. The Gaussian radius is 0.7 of this angle for a
  faint star, rising to about 0.9
  for the brightest. At 720 rows the core has 0.8 of its strength.
  The night's tone curve nearly squares a faint core, so reducing it by
  the ratio of pixel areas would lose too much light.
- **On a fine grid.** A circular spot on the celestial sphere projects
  to an ellipse near the edge of a wide view. Enlarging the picture
  for a high density display made the long axis conspicuous. From 720
  to 1035 rows a smoothstep blends into a round Gaussian in **frame
  pixels**. We project the centre of the star through the camera and
  measure from the jittered sample, as in the motion correction below.
  The radius is 0.82 of the reference radius at the centre of the
  picture. The gain depends on the star's apparent magnitude and stays
  the same as a turn carries the star across the frame.

  The old projection spread a star's light over about 1.7 times the
  central area on average across the 62° vertical field in a 16:9
  frame. The ratio of projected area to solid angle in units of the
  focal length is `xy / atan(xy / sqrt(1 + x² + y²))` for half widths
  `x` and `y` on the image plane. With the smaller radius this gives
  a peak factor of about `1.7 / 0.82²` or 2.5. For a faint star the
  night's steep power curve calls for less gain, about `2.5^(1/1.7)`
  or 1.7. The same brightness range as on a coarse grid blends the
  two. These are approximations for the picture as shown. Clipping
  still costs the brightest stars some light.
- **On a coarse grid.** Let `spot` be the reference angle divided by the
  angle of a pixel on this grid, at most 1. From 720 down to 450 rows we
  blend into a spot whose radius scales as `spot^0.4` in those pixels. Below
  450 rows the core of a star of apparent magnitude 3 or brighter has
  strength `0.6 + 0.4 × spot`. At magnitude 5 or fainter it has full
  strength, with a boost of up to 10% between 360 and 180 rows. The
  transition uses the magnitude after the adjustment for dusk or moonlight.
  This keeps the faint points visible while limiting the extra light
  from a bright spot enlarged to the final picture.

  Towards the sides, shorten the long axis of the projected spot. For
  a star at slope `s` on the image plane its transverse radius `r` is the
  angular radius divided by the angle of a pixel at the centre and by
  the cosine of the angle off axis. The long radius is `r √(1 + s·s)`.
  Let `c` go from 0 to 1 with the motion correction below. Multiplying
  the Gaussian by `exp(−c (x·s)² / ((1 + s·s) r²))`, for offset `x` in
  pixels, divides the long radius by `√A` with `A = 1 + c s·s`. At full
  strength the spot is round. Restore some of the lost light with a
  peak gain of `min(A, 4)^0.4`. The gain stays below the square root to
  allow for the night's tone curve.
- **In motion.** On a coarse grid the sum of a sampled Gaussian depends
  on where the star falls between rays. In one dimension the first
  harmonic of the sum, relative to its mean, is
  `2 exp(−π²r²) cos(2πx)`, for a profile `exp(−x²/r²)` with radius `r`
  and offset `x` in pixels. Use the star's offset from the jittered
  ray. For each axis multiply `r²` by `1 + (1 − c) sᵢ² / A` to include
  the remaining stretch in that direction. A power curve `p` narrows
  the displayed spot, dividing its squared radius by `p`. We approximate
  the curve by `p = 1.2` and divide the amplitude by `p` too, a first
  order correction to the light before the curve.
  The horizontal and vertical first harmonics give an approximate factor
  `(1 + hx)(1 + hy)`. We cap each amplitude at 0.9 and divide the core by
  a blend from 1 towards this factor, reaching 80% at 450 rows. On the
  smallest frames the correction costs too many faint peaks after tone
  mapping, so it drops smoothly from 80% at about 203 rows to zero at 153.
  (A window of 160 × 304 on `low` draws 152 rows. At dusk 54 of its stars
  stand 12 levels over the sky, against 56 at 900 rows. With the correction
  in full they were 36.)
  The check at 800 pixels across compares the moonless sky from 11 km
  with the same view at 1600 × 900 on `high`. The measured light at
  `mid` and `low` is still about 2.2 and 2.8 times that reference. The
  counts of points 12 levels over the sky are about 1.2 times as high.
- **Stars under a moon, and at dusk.** There the exposure alone is not enough. The
  eye sees the dim moonlit Earth and the stars at once; a screen has one
  exposure, and at the moonlit world's (the moon's limit, `moonEye`, and
  the night's key) the stars of the dark sky above 20 km were all but gone
  (from 40 km, stars to magnitude 4.75, where the eye sees to about 5.5),
  while at the exposure of the sky alone a moonless night's stars showed
  under a bright moonlit sky (main: to 6.75 from 40 km, past 5.5 from 11
  km). So under a moon each star is shown by what the eye sees of it
  against the light round it:
  - the background `cd` (cd/m2): the light of the sky behind it (the
    air's so far, the airglow, the Milky Way and the zodiacal light, as
    drawn) and the moon's glare in the eye, `uMoonLux` times the CIE's
    function (`glareShape`, the sun's glare too) at its angle from the
    moon, fading out from 25 to 45 degrees (`MOON_VEIL`: the function is
    for a light in a lit field, and the eye's limit far from the moon is
    the sky's);
  - the faintest star seen, `mLim`: Crumey's (2014) fit to the
    thresholds for a sky of that brightness (`sb`, mag/arcsec2): the
    largest of 0.27 sb + 0.8, 0.383 sb - 1.44 and 0.426 sb - 2.365, less
    2.5 log F with F = 2 (0.753), less `STAR_LOSS` = 0.4 for the eye
    adapted to the moonlit world, not to the dark sky;
  - the star then shows as a star of the moonless night's scale that much
    fainter (`shift` = 6.5 - `mLim`), at the exposure of a moonless night
    from cruise (`STAR_EXPO` = 17.4, `uStarGap` the stops it lies above
    the shown exposure, `starGapFor`), and fades out over the last `STAR_FADE` =
    0.25 magnitudes above the limit. The Milky Way and the zodiacal cone,
    extended and seen by the same contrast, are shown at that exposure
    too, dimmed by the same shift (in their true ratio, 0.921 per
    magnitude).
  How far this applies is `uStarMoon` (`starMoonFor`): from none where
  the moon's light at the eye is the moonless sky's (`NIGHT_LUX` = 0.002
  lux) to all of it `STAR_MOON` = 3 stops above, and only where its light
  in the air is more than the twilight's (`moonOverSun`, as `moonAirFor`
  reads it). So a moonless night is drawn as before, bit for bit, and a
  quarter moon or more in full. It hangs on the light at the eye and the
  sky behind each star, not on where the view points.
  Both exposure adjustments are in stops. `starGapFor` scales them
  by the same dark adaptation as the rods (`nightEyeFor`), from zero
  at an exposure of 5.5 or less to full at 9. The local light still
  sets the limiting magnitude of a star. The exposure of the whole
  view decides how far the eye can open. From 400 km, black space
  beside the sun meets the local test for deep twilight even while
  the Earth is sunlit. At an exposure near −0.3 the old rule gave
  those stars about 17 extra stops. The daylight view now gets none.
  At sunset in orbit the meter can open for the dark Earth while
  the sun still shines on the observer. For the stars alone, limit
  that adaptation to what the sunlight allows for a view of the sky
  (`dayEye` with `down` zero). The same twilight on the ground
  can have direct sunlight above it at one altitude and none at
  another. The exposure of the Earth itself stays as before.
  The stars at dusk follow the same law. In nautical twilight (the sun 10
  to 12 degrees down) the exposure shows the sky dark, as a camera does,
  and stars by their light alone came out 1.5 to 2.5 magnitudes short of
  Crumey's limit for the sky drawn (main after #268: from 11 km, the sun
  10 degrees down, looking up, 1 star 12 levels over the sky where the
  model sees 60). The eye, adapted to the dusk, sees them. So a star is
  also shown by the eye's limit at the night eye's exposure (`NIGHT_OPEN`,
  `uStarGap`'s second), wherever that shows it brighter than the exposure
  does, by a share of the air's light round it (the air's so far, the
  airglow and the zodiacal light's floor, not the Milky Way or the cone):
  all of it in the rods' range, none in the cones' (`MESOPIC`, a
  smoothstep in its log, as for the rods' share), so that by day and at
  civil dusk the stars are as the exposure shows them; and none as far as
  the moon's law applies (`uStarMoon`). As the night falls the exposure
  rises past the night eye's and takes over: a star only brightens. (A
  share faded out by the night's light, as the moon's is, dimmed the stars
  by up to a third for a while in that hand-over.) At night the exposure
  shows every star brighter than this law, and nothing changes. Measured
  before the change to the fine grid at 1600 x 900 (stars at least 10
  degrees up, each with the air's
  extinction, 0.25 magnitudes per air mass at sea level), the faintest
  stars standing 12 levels over the sky are within half a magnitude of
  the model at the sun 12 and 14.7 degrees down, and at 10 degrees down
  from 11 km (from 0.3 km, 0 to 1.5 short; at 6 levels within half a
  magnitude); before, 1 to over 2.5 short. The sun 8 degrees down shows
  the first stars to about magnitude 2 to 3, 7 degrees down the brightest
  (to about 0.5), 6 degrees down and higher no more than before. Nothing
  changed in those ground and cruise views at sunset or at night (the
  sun 18 degrees down and lower).
  Measured on stills (480x270, the faintest 0.25-magnitude bin in which at
  least half the stars stand 12 levels over the ring round them), the
  limits come near the estimates (Crumey's fit for the page's moonlit
  sky, Baker's naked-eye observations via Reeves et al., 2018, the glare
  from CIE 146:2002; each within about half a magnitude; no count by an
  eyewitness under a full moon from high altitude was found). Under a
  moon of 13 days, looking up and away from it, the faintest stars shown
  are about magnitude 4.25 from 0.3 km (the estimate about 4.5), 4.5 to
  4.75 from 11 km (about 5) and 5.25 to 5.5 from 40 km (about 5.5), and
  4.5 to 5 within 30 degrees of the moon (at best about 5.2). Before, held
  at the moon's limit: 3.75, 4.25 and 4.75; at the exposure of the view
  alone (before the limit): 4.0 to 4.25, 5.25 to 5.75 and 6.75. Under a
  half moon 5 to 5.5. At 40 km the Milky Way shows faintly away from the
  moon; from 0.3 km it does not. A moonless night is as before, bit for
  bit (30 stills at 0.3, 11 and 40 km). Their colour is their own; at night
  the rods' grey takes it from all but the brightest, by their luminance,
  and the night's blue cast is not theirs: what the rods see of a star is
  plain grey ([Exposure and the tone curve](#exposure-and-the-tone-curve)). Before,
  the stars at night were drawn after the exposure as the eye's threshold
  says (`starsSeen`, after Schaefer, 1990, with the moon's glare in the
  eye; `STAR_SEEN`, `STAR_HUE`), and in proportion to the airglow only by
  day and in twilight.

**Glare**: light of the sun or the moon strayed in the eye or a lens, dimmed and
reddened by the air on the light's way to the eye, and by the clouds (the
shadow map at the eye) and the cirrus towards the light. Its shape is the
eye's: the CIE general disability glare function (CIE 146:2002; J. J. Vos,
"On the cause of disability glare and its dependence on glare angle, age
and ocular pigmentation", Clin. Exp. Optom. 86, 2003), a veiling
luminance of `10 / t^3 + 5 / t^2` times the sun's illuminance at the eye
(`t` in degrees from the sun; a young eye, the pigment's terms left out),
with `t` softened by the disc's radius (`SUN_R`), over which the light
comes. Its strength is `GLARE` = 0.0027 of the eye's. At the eye's own,
the veil runs into white some 4 degrees round the sun on a screen exposed
for the sky, where the eye sees a small hard disc. Nor does the glare
grow on the screen as the exposure opens up past `GLARE_EXPO` = 1.3
(log2: a clear day's at 11 km with the sun high): above it, the glare is
taken down by as much as the exposure rises. The eye looking at the sun
adapts to the sun's surroundings, not to the dark sky of the
stratosphere: at 40 km the exposure stood 3.5 stops higher than at 11
km, and without the cap the glow ran into white 0.9 degrees round a high
sun. (By day the eye's own limit, `DAY_OPEN` in
[Exposure](#exposure-and-the-tone-curve), now holds the exposure of a
view from 40 km within about a stop of 11 km's.)
(The meter counts the glare at `METER_GLINT` as before, so there the
level depends a little on the exposure; the glow covers far fewer blocks
than the 3 % that set the highlights.) With the sun in the view the
exposure moved by at most 0.01 stops up to 11 km; at 40 km it rose by 0.1
to 0.4 stops, where the old glow had covered enough of the view to hold
it down. Where the sunlit Earth is in the view, the floor no longer lifts
the exposure past white (see [Exposure](#exposure-and-the-tone-curve)):
there it now stands 0.3 to 3.9 stops lower than on main.

The moon glares by the same law, from its own light outside the air
(`uMoonTop`, the phase law of `moonI`) and its disc's radius (`MOON_R`),
and the two glares add: each light glares while the planet does not hide
it from the eye (`glares`), whatever the other does; nothing chooses
between them by the sun's height. (Until the review of #267 one light
glared at a time, the sun while it was over the limb, else the moon: from
390 km at a night's exposure held fixed, the moon's glare went out while
the sun was 0.1 degree over the limb. In the dusk, at the auto exposure,
that step was under a level: the moon's glare is far under a step of the
screen in twilight.) The cap on the exposure is by the light's own
brightness outside the air,
`min(1, 2^GLARE_EXPO * SUN_L pi SUN_R^2 / top / uExposure)`: the glare is
shown at most as the sun's is at `GLARE_EXPO`, so the sun's is as before,
and a full moon's at the night's exposure (14 to 17) is under the cap. The
clouds of the shadow map dim a glare when the map is its light's (the
sun's by day, the moon's at night), and come in with that light's share
(`uLightShare`), as the clouds' shadows on the scene do; the cirrus dims
each towards its own light.

Near a body the eye is adapted in part to its disc (`discSeen`, above):
the glare is held softly under its level at the disc's centre times the
root of what is shown of the disc, `s`:
`glare / sqrt(1 + h^2)`, `h = shape(t) / shape(0) * (1 / sqrt(s) - 1)`,
`shape(0)` the glare's shape at the disc's centre and `s` from the body's
mean light at the eye through what dims the glare. Where the glare falls
far under that level, a few radii out, it is as it was; a body shown in
full (`s` = 1) keeps its glare. Over a crescent at night the earthshine
then stays a crisp grey disc (64 at its centre, the earthshine alone 54,
the sky 27; with the glare not held, 123: a soft grey blob that reached
past the limb), with a faint glow round it (29 at a degree, the sky 27).
A half moon's dark half is 31 over a sky of 9 (not held, 149: the glow
filled it). Under a full moon from 11 km the sky 0.6 to 1.2 degrees from
the moon stands at 25 of 255 (the sky's own 9), at 2 degrees 12, at 5
degrees the sky's: a small glow round the moon, flat at 37 from the limb
to half a degree (not held, it rose to 120 at the limb). From 0.3 km the
air's own aureole round the moon is far wider, and the glare adds 2 to 4
levels within a degree. The sun's glare moves by at most 5 levels, on its
disc and its edge alone. Held at the disc's own adaptation (`s`, not its
root), the glow round a crescent and a full moon was gone; held over the
disc alone, a white ring stood at the limb. Before #267, the moon had no
glare: only the stars' limit (below) took its glare in the eye into
account.

In the scene, before the last draw on the canvas, the sun reads as
a disc in clear air. From 4 to 40 km the picture
leaves white 0.25 to 0.3 degrees from its centre (the disc is 0.267),
with a glow that is down to a tenth of the way to white within 2 to 3
degrees with the default haze. Haze widens the glow through the air's own
forward scattering (the aureole, in `L`): with `haze=3`, to some 9 to 12
degrees. Near the sea, the aureole itself runs into white 0.3 to 3.5
degrees round the sun (a high sun in clear air to a low one in haze), as
in photographs of a low sun through haze; the glare plays no part there.
On the horizon the disc is a dim red disc, below white. It is drawn within 26 degrees of the sun
(`mu > 0.9`), where it is 2e-5 of its value at the disc, and added
to `L` and to `G` alone: `G` already holds the sun's disc or its glitter,
which `L` has.

**The sun on the canvas.** A second effect, the dazzle of a bright
sun, spreads well past the disc. It follows how much sunlight reaches
the eye through the air and all three layers of clouds. A red sun near
the horizon can still have a sharp rim. In clear daylight the centre
burns out to white, its rim breaks up into short rays, and a fainter
veil falls off with the square of the angle. The strength of the core
and veil goes with the square of the light at the eye (`reach`), the
rays with its cube. The opening of the exposure as the sun sets would
otherwise bring the rays back. The widths and levels were chosen by
eye against photographs.

Three pixels of the scene find this light even when looking elsewhere.
For the middle layer they read a row just past the picture in the
middle pass. The shadow map covers a whole column. It could hide the
sun even where a small gap in the picture showed the disc. The extra
row marches up to 64 rays to the disc, a golden angle apart, with
their first samples staggered. The rays turn with the sun. Reading
the pixels near the disc instead would lose the light as the disc
passed the edge of the frame. Average the transmission of the rays
before the correction for the brightness of the painted sun
(`SUN_DIM`). At the GPU's height limit the column stands in for the row.

The three pixels pass the light's three channels in the frame's alpha,
divided by `SUN_CODE`. The mean takes the metering levels
in that corner from two rows up. The dazzle itself never enters the
meter. It is drawn over the canvas after `show` or `enlarge`, so the
rays stay fixed to the eye as the view turns. Putting them in the mean
over frames made them trail behind the sun. The shader reads the
picture, undoes its display power, tone curve and look, adds light and
puts those back. It outputs the share of each channel's remaining room
to white to fill. Blending that with the canvas (`ONE`,
`ONE_MINUS_SRC_COLOR`) keeps the detail from the enlargement.

Before, the glare was `0.3 / (t^2 + 0.3)`: a flat top half a degree wide,
46 times the present glare at 1 degree, 78 times at 2 and 116 at 5. It ran into
white within 2 degrees of a high sun at 11 to 13 km and 1.4 to 2 degrees
at 4 km, in the clearest air as in haze, so that the disc's edge never
showed; and its edge at 21 to 26 degrees (`mu` from 0.9 to 0.93) drew a
faint ring round a high sun. At 40 km, under the higher exposure, it ran
into white 6 degrees round a high sun, inside a pale disc with a hard
edge 26 degrees from the sun.

## Aurora

`auroraFor` in `js/aurora.js` places the eye in a magnetic frame.
The axis is fixed at the [WMM2025 geomagnetic pole](https://www.ncei.noaa.gov/products/wandering-geomagnetic-poles)
(80.85° N, 72.76° W). We use that geographic latitude on Sky's sphere.
The projection of the Earth's rotation axis gives a fixed reference
meridian even when the eye crosses a pole. Magnetic noon faces the sun.
The flight advances the observer around the sphere, keeping track of
the distance travelled across each wrap of the weather map.

The three boundaries are Starkov's Fourier series in magnetic local
time, evaluated with the coefficients in [Sigernes et al. (2011),
Table 1](https://aurora.unis.no/doc/Sigernes_Oval.pdf#page=2).
The outer boundary of the diffuse oval gives a conservative first
test against the horizon. A second check samples that boundary around
the oval. Activity varies smoothly with the simulated date and time
unless `aurora` sets a Kp value. The two ends of the simulated year
meet in value and slope. A shorter cycle modulates the brightness
even at fixed Kp. These cycles give reproducible views without a
forecast service.

The renderer defers linking `aurora.glsl` until the oval is within
reach and the estimated peak at the current exposure can show. While
it links, the rest of the sky draws as usual. An active pass takes 64
steps per ray at half the frame's width and height. It walks only the
part of the ray between 88 and 500 km above the surface.

Following [Lawlor and Genetti](https://www.cs.uaf.edu/~olawlor/papers/2010/aurora/lawlor_aurora_2010.pdf),
we separate the light distribution along the oval from the emission
profile with height. Each sample follows the dipole field to its
footprint at 110 km. Five folded
sheets on that surface give both the rays converging overhead and the
long arcs seen from orbit. We integrate each sheet across a step to
keep narrow rays from blinking as the eye moves.

The [colours and forms of aurora](https://www.spaceweather.gov/content/aurora-tutorial)
guide the height profiles. Green comes mostly from oxygen at 557.7 nm.
A high red veil at 630.0 nm extends beyond the bright sheets in a storm.
Nitrogen bands give the lower edge its violet tint. `auroraAt` reads
two contributions per colour in kilorayleighs. The nearer part can
lie between the eye and Earth in orbit. Clouds and air attenuate the
farther part, and Earth hides it. The Moon lies beyond both.

The scene converts these intensities to its twelve wavelength bands.
Faint emission gets a larger gain than a bright core and the meter
counts a fifth of the direct light. This is a camera rendering. For
ambient light, 32 directions give the clouds and the surface an average
colour and a direction. The sea uses this estimate for the light on
the water. Individual curtains have no mirror image.

The pattern moves during flight and clock playback, at up to 60 times
real time. In motion, the temporal mean gives less weight to old sky
pixels where the new radiance disagrees. Holding the flight and clock
still lets the picture settle.

## Exposure and the tone curve

The exposure follows the picture, as the eye or a camera's automatic
exposure does: it is set from what the view shows, sky, clouds, sea,
glitter and the inside of a cloud alike.

**The level.** `fs` writes, in the alpha of each frame, the level of the
pixel: log2 of its luminance before exposure, coded from 0 to 1 over
`LOG_RANGE` (-34 to 18, `uLogRange`). `mean` carries it along with the
colour, so the picture's level is as clean as its colours. The sun's
disc and glare and its glitter on the sea (and the moon's glitter) count
in it at only `METER_GLINT` = 0.15 of their light (`G` in `main` and
`addSea`): a camera lets the sun and its mirror image run into white and
exposes for the rest. Photographs from cruise keep the sky as light
facing the sun as away from it (h11-vueling01 and 03); counted in full,
the glitter held the view towards the sun 1.5 to 2.4 stops below the
view away, and the sky there was navy (round 10). Every other light
counts in full, the moon, the stars, the Milky Way and the zodiacal
light among them, but for the light that cirrus scatters forward, which
the meter sees rolled off scene by scene rather than on the screen (`HM`,
see [Cirrus](#cirrus)): so the level does not hang on the exposure, but
for what the night eye sees. Before, the zodiacal light was left out (`zodiY`): it
was drawn then some four times its own light, and counted in, it darkened
a spring evening's view of its cone by 0.25 to 0.56 stops.

**The meter.** With the map enabled an extra row carries the regional
low cloud amount overhead for white balance and light on the wing. It
comes from the centre of `uFar` and travels with the meter reading.
The row is excluded from the exposure statistics.

After `mean`, the shader `meter` samples the picture in a grid of 64 by 36
texels (`METER`): each is a block of the picture and holds the mean level
of 4 by 4 points in it, in 16 bits over two 8-bit channels (the other
two hold the block's colour before the white balance, for the balance:
step 2 of the display chain below). The JS reads
it back `METER_LAG` = 3 frames later, when the GPU has long drawn it, so
that the read does not wait for the GPU's work. Counting frames, not
polling a fence, keeps the page's frames the same from run to run on a
stepped clock (the tools' fake clock). A read still costs a round trip to
the GPU process (about 2 ms on the test machine), so the meter is read at
most every `METER_MS` = 100 ms of the page's time. Each reading also
gives the white balance its estimate of the light the frame is lit by
(`litBy` over the blocks, see the end of `main`). The first frame of
the page is metered at once, not shown, and drawn again at its exposure:
the page starts adapted. The loading has drawn that frame before and read
its meter without waiting (`prime`, see
[From the address bar](#from-the-address-bar-to-the-first-frame)); only if
something changed since (a resize, say) does the first frame read it
itself, the one read that waits. The level is taken before the exposure,
so one reading is the exposure the picture asks for, whatever the
exposure it was drawn at; but what the night eye sees (`uNightEye` and
`uNightGrey`, from the exposure) changes the level. Where they differ
between the exposure drawn at and the one read, `prime` draws and meters
the picture again at the one read, until a reading lies within
`ADAPT_START` of the exposure it was drawn at (at most `PRIME_DRAWS` = 6
draws, a fixed point: the next reading moves by less still), and the
page does not fade at its start. Before, the light the cirrus scatters
forward was metered as the screen rolls it off (`CI_ROLL`, after the
exposure), and with cirrus every first picture was drawn up to six times:
in the default view at 0 (log2), -0.91, -1.19 and -1.24, four draws.

**The exposure the picture asks for** (`exposureFor`, log2) comes from the
2304 block levels, sorted. Each share below is read as a mean of the
sorted levels over the shares `BAND` = 0.1 on either side of it
(`HIGH_BAND` = 0.025 for `high`), weighed by a triangle (`bandOf`): a block
that crosses the band's edge counts for nothing there, so the level moves
smoothly as the view does. Read as single blocks (order statistics), one
block decided over clumpy clouds, and in flight the exposure moved by up
to 0.011 stops over 20 frames from place to place. The band of glow
(`PEAK_SHARE`, a few blocks) is still read as one.

- `low`, the level of the darker quarter (`LOW_SHARE`), but at least
  `NIGHT_LEVEL` = -25.5 (a moonless night sky);
- `high`, the level that only the brightest 3% of the blocks pass
  (`HIGH_SHARE`); and `lit`, the same with the blocks near the sun
  counting for less: from `SUN_SHARE` = 0.5 of their light within
  `SUN_NEAR` = 10 degrees of the sun to all of it from 45 degrees (a
  smoothstep, at each block's middle, `near`, from the view the picture
  was metered in). A camera lets the sun's surroundings run into white,
  the bright edges of the clouds before it among them, and exposes for
  the rest. Held below white, the edges of cumulus within 15 degrees of
  the sun set the exposure of a view up towards it with thin cirrus, and
  the sky round them came out dark, sRGB about (48, 64, 96), where
  photographs show a lighter blue (about 100 to 140 of luma: p4, a
  camera). (With 0.35 that sky came out at 96 to 104 of luma in `g1`,
  but the heaps before the sun a flat white, 211 at their median; with
  0.5, 86 to 94 and 198, their darker twentieth 142 instead of 157).
  Even at half weight a gap in a bank of cloud can take over the brightest
  3% and briefly darken the whole view. Before sorting the weighted levels
  for `lit`, the meter softens the highlights above a knee half a stop
  above sunlit cloud (`cloud` below), at least `DAY_HIGH`. Within 10 degrees
  of the sun it counts an excess of x stops as x / (1 + x). The first small
  increase counts in full. Even a very bright gap can add at most one stop.
  The meter blends this curve with the original level in proportion to
  the discount in stops (`-near`, one at 10 degrees and zero at 45).
  The share of the light seen from above keeps just the angular weight.
  The unweighted levels, including `high`, stay the same.
- `key` = `KEY` - `EYE` * `low` (`KEY` = -1.3): as the view darkens,
  the eye opens up `EYE` = 0.85 stops for each stop, not all the way. So
  a night is darker than a day and dusk is in between, and black sea at night is exposed as
  the night sky, not lifted into noise;
  but by day the key stops down no further than to show at `WHITE` a
  level `SUNLIT_TOPS` = 2 stops below a white surface facing the sun
  (`sunlitLevel`, the same light as the day's eye below), at the sun's
  height it is evaluated for. Sunlit cloud is that bright: the brightest
  3 % of a deck seen from above stand 1 to 1.7 stops below it, with the
  sun from 12 to 61 degrees up. A view filled with sunlit cloud has its
  darker quarter close to its highlights, and the key alone exposed it
  as a grey card, about a stop short: from 11 km looking down on an
  overcast deck the tops came out at sRGB 160 to 180, beige under a sun
  21 degrees up, where photographs show white tops (about 200 to 230 of
  luma) and a camera is given one or two stops more, as for snow. Now
  `white` decides there, as it did already where dark sea or sky shared
  the view, so the same cloud is as white alone as beside the sea: tops
  about 220, a stop brighter (11 to 40 km looking down by day, +0.9 to
  1.2 stops; towards the sun, with the sky in view, +0.2 to 0.3; inside
  a sunlit cloud +0.3 to 0.9). Views whose highlights are dimmer than
  that keep their key: the clear sky, haze, the dim deck from below, the
  sea, the night (where the sun is hidden, `sunlitLevel` is -Infinity
  and the limit does nothing). It fades out with the day's exposure in
  twilight (`DUSK`): from 11 km over a deck the exposure rises smoothly
  as the sun goes down, the change +0.4 stops at 9 degrees and none from
  1.3 degrees down.
  The limit is for cloud seen from above, in the sun's light. Cloud seen
  from below is lit through, and photographs show it grey: it lifts the
  key in full only for the share of the picture's light that comes from
  below the horizontal (`below`: each block from none at `TOPS_SPAN` = 5
  degrees above the horizontal to all of it at 5 below, a smoothstep,
  weighed by its light as `lit` counts it), and `TOPS_BELOW` = 0.2 of the
  way for the rest. Under altostratus at noon the sheet overhead is only
  0.4 to 0.6 stops below a white surface facing the sun, as bright as
  sunlit tops from above, and so flat that `white`, with its brightest
  3 % at `WHITE`, set the whole frame near white: luma p50 212 (p5 199)
  looking up from 4 km, where photographs of altostratus and overcast
  looking up, sky alone, show p50 150 to 192 (median about 175). Now
  184; with the sun 19 degrees up 156 (194 before), from 0.3 km 158
  (164); level under the sheet at 4 km, the sun 19 degrees up, 186 (197)
  towards it and 156 (166) away; the overcast deck from 0.3 km at noon
  167 (173). From 0.3 km at noon the sheet has more contrast, `white`
  decides, and it stays at 193. Photographs are exposed by their
  cameras, so their levels say what a photograph of such a sky looks
  like, not how bright the sky is; the share 0.2 puts these views among
  them (with none, before the sheet of #128, they came out 143 to 169,
  at the darker end). Views whose light comes
  mostly from below the horizontal (the deck from above, cumulus seen
  from 3 to 11 km), level views whose dark sea or sky lets `white`
  decide, and views up at a clear or fair sky are as before (within 0.01
  stops in 53 views at 0.3 to 11 km);
- `white` brings `lit` to `WHITE` (2^0.3 before the tone curve: at the
  start of its shoulder, about 218 of 255) in daylight (`lit` at
  `DAY_HIGH` = 0.5 or more), and `DIM` = 0.6 stops lower for each stop
  that it is below that: the brightest parts of a dim view are not white
  either (the moonlit clouds of a night). By day `lit` stands for `high`;
  as twilight's exposure takes over (`DUSK`, below), `high` again, so
  that twilight, its band of glow and the night are metered as before.
  Seen from above in the sun's light, what is white is sunlit cloud, and
  the highlights stand at `WHITE` only when they are as bright as that:
  `TOPS_LIT` = 1.3 stops below a white surface facing the sun in the
  sun's light at `TOPS_KM` = 2 km, where the low clouds are (`cloud`,
  from `sunlitLevel` with the sun as it is now: 1.14 with the sun 55
  degrees up, 0.99 at 30, 0.82 at 20, 0.33 at 10). Highlights dimmer
  than that stand `TOPS_DIM` = 0.5 stops lower for each stop, by the
  share of the light seen from above (`from`, the weight of the key's
  lift for sunlit tops, above) and by the share of the sun's beam that
  the clouds leave the sea (`beam`, from `beamOnSea`: the low clouds' by
  their mean, `LOW_BEAM` under a whole deck as `litBy` takes it, and
  none under a whole middle sheet), where that is more than the dim
  view's own lowering: `white = WHITE - lit - max(DIM * max(0, DAY_HIGH
  - lit - loss), from * beam * TOPS_DIM * max(0, cloud - lit))`. Under a deck
  the sea is dim for want of the sun, not for being haze: without
  `beam` the view under an overcast from 0.5 km came out 5.5 levels
  darker, a deck seen straight down from 11 km 0.13 stops lower and a
  thin stratus 0.17 (their brightest parts stand 1.55 stops and more
  under that surface); with it 0.02 to 0.03 stops. The brightest 3 % of a deck
  seen from 11 km to the side stand 1.35 stops under that surface with
  the sun 55 degrees up and 1.2 at 20, and keep their white. Over a sea
  with few clouds the brightest 3 % are the horizon's haze and blocks
  with a little cumulus in them, 1.9 to 2.7 stops under it. Brought to
  `WHITE`,
  the haze came out near white and the sea and the sky pale: from 11 km
  with the sun 55 degrees up the sky over the horizon stood at 201 of
  luma where photographs from cruise have it at 161 (135 to 181, seven
  of them), the sea at 115 to 127 (105; 80 to 128), the sky high in the
  frame at 78 (58), the lit cloud at 187 and, at its 95th percentile,
  227 (176 and 214): every class 0.4 to 0.7 stops over the photographs'
  middle, where the default view (half cover and cirrus, whose cloud is
  the highlight) stands 0.2 stops under it. An automatic camera exposes
  for the frame's middle, and haze is not white in its pictures. Now the
  exposure is 0.24 to 0.31 stops lower over few clouds from 11 km (0.25
  with none), 0.12 to 0.27 from 40 km, 0.09 to 0.15 over cumulus and
  0.18 over a clear sea from 4 km, 0.08 to 0.09 from 0.3 km level under
  cumulus, and the same within 0.03 where cloud or cirrus is the
  highlight (the default view on 15 November, decks, a thin stratus,
  altostratus) and from below (a clear sky, a deck, a sheet). Under
  June's sun the default view's highlights, small cumulus and cirrus
  seen from 11 km, stand 1.55 stops under the surface, and it comes out
  0.07 (15 h) to 0.10 stops (noon) lower; a view from 20 km 0.23. From 11 km over few clouds the lit cloud stands at 177 and
  219, the sea at 108, the sky high in the frame at 66 and over the
  horizon at 189. That last stays above the photographs': against the
  cumulus the horizon's haze is some 0.65 stops brighter than in them
  (the cloud over the horizon's sky, in linear light: 0.75 on the page,
  1.18 in six photographs decoded as sRGB), which no exposure moves. A
  dark sea seen from near keeps the dim view's level: its highlights
  stand three stops and more under the cloud's, where the two lowerings
  are equal (looking down at a clear sea from 0.3 km, 0.05 stops lower:
  its median 75 before and 73 now, where photographs of the sea alone
  from the air have 95 to 138; with `TOPS_DIM` = `DIM` it came out at
  63). The rule follows
  the sun's light on the clouds, not the eye's height nor the view: as
  that light fades through the afternoon the dim view's lowering is the
  stronger again (the exposure's largest step in a time-lapse from 55
  degrees to 8 at 3600 times real time is 0.003 to 0.008 stops a frame,
  no more than before), and the twilight and the night are as they were
  (18 stills with the sun from 0 to 4 degrees down at 0.3, 11 and 40 km,
  and the night's views of the checks: the same pictures);
- `mid`, the median level, but at least `NIGHT_LEVEL`;
- by day and by night, the exposure is the lesser of `key` and `white`, but not less than a
  floor: the exposure that takes `mid` only `DEEP` = 0.8 of the way from
  the key's level down to the night's (`MID_GAP` = 0.5: in a night sky the
  median stands about half a stop above the darker quarter), and never
  more than `key`. So dusk darkens steadily into the night, rather than
  reaching the night's level early and staying there. The floor is on the
  median, not on the darker quarter: after sunset the sea and the clouds
  below darken sooner than the sky, and a floor on them brightened the
  sky again for some ten minutes;
- the floor is for a dim view. Where the highlights (`lit`) are
  daylight's (`DAY_HIGH` or more), it does not lift them past white:
  the exposure is at most `white` there, and `FLOOR_OVER` = 1 stop more
  for each stop that they are dimmer. Above some 20 km the sky is so dark
  that it fills the median whenever it fills half the view; the floor
  then rose by 0.73 stops for each stop the median fell, and a sunlit
  Earth below a dark sky ran into white. At 40 km towards the sun 20
  degrees up (21 November, 15:00, a 2000x770 view raised 6 to 12 degrees
  above the horizontal), the exposure stood 2.2 to 3.1 stops above
  white's, and 46 to 99 % of the Earth was white (luma 250 or more);
  now it stands at white's (-0.4), and 3 to 4 % is (the glitter, the
  tops of clouds). Looking away from the sun at noon from 40 km, 2.3
  against 0.2. Below 20 km the darker quarter and the median are lit
  air or cloud, the floor stays under white, and nothing changes: 135
  views at 0.3, 4 and 11 km, by day, at dusk and at night, within 0.05
  stops;
- **Daylight under a wet deck.** A wet sheet keeps out most of the
  direct sunlight. The usual highlight rule and the cap from the Sun
  (`dayEye`) made even a white mist look dark. For those two limits
  allow for the light lost in the deck. Weight the deck by `low.wet`
  times the square of the mean cover (as in `mistFor`), the fraction
  in a sheet (`lowDeck`) and the fraction above the eye (`lowOver`).
  From a dry or clear sky to a closed wet deck the beam falls from 1
  to `LOW_BEAM`. The difference in stops (`loss`) fades out with
  daylight as the Sun drops from 8° to 1°.
  With mist filling the view, raise the median at most to halfway
  between `KEY` and `WHITE` in stops. Use the same deck weight. Ease
  in from 8° to 16° of solar elevation. Give the median full weight
  1.5 stops below `DAY_HIGH` or dimmer, none at `DAY_HIGH`. As the
  difference between `high` and `low` widens from 1 to 2.2 stops,
  ease this lift out so a sunlit opening keeps its detail.
- in twilight another exposure takes over, blended in as the sun goes
  from `DUSK` = 8 to 1 degrees (a smoothstep, times `sunOn`): one set
  by the sky, the level that the brighter third of the picture passes
  (`DUSK_SHARE` = 0.65), so that the view is shown as the eye sees it and
  not held down by its highlights. That level is shown at `DUSK_SHOWN` =
  -0.8 (log2 after exposure) when it stands at `DUSK_MID` = -3 (about
  sunset), and at the night's level (the key's, `KEY - EYE * NIGHT_LEVEL
  + NIGHT_LEVEL + MID_GAP`, -4.6) when it stands at the night's
  (`NIGHT_LEVEL + MID_GAP`); in between along the power `DUSK_POW` = 0.7
  of its distance from the night's, so that it darkens slowly at first:
  through civil and nautical twilight the eye still sees colours. The
  highlights may stand up to `ABOVE` = 3.5 stops above white, an
  allowance that grows over `ABOVE_SPAN` = 5 degrees after the blend. The
  sky, not the median nor the darker quarter: the clouds and the sea
  below darken sooner than the sky after sunset, and an exposure that
  followed them brightened the sky through sunset. But the band of glow,
  the brightest part of a view towards the sun (the level that only
  `PEAK_SHARE` = 0.2 % of the blocks pass, a few rows of them), stands at
  most `PEAK_ABOVE` = 1 stop above white, and `DIM_BAND` = 0.1 stops
  lower for each stop that it is dimmer than daylight's highlights
  (`DAY_HIGH`), at most `DROP` = 1.5 stops lower. As a camera's sensor
  does, the tone curve then takes each channel on its own (below): the
  band's strongest channel runs into white at its core, and it comes out
  white-yellow there, orange at its edges, pale above, under a deep
  blue-grey sky, as in photographs from the air; deep in the twilight it
  is a thin orange line under a near-black sky (an A330's at about -8
  degrees). In deep twilight the band gives way: it holds the sky at most
  `GLOW_HOLD` = 1 stop down for each stop that it stands more than
  `GLOW_FREE` = 3.5 stops above the sky. From cruise the band is a thin
  line some 7 stops over a dark sky, and the sky stays near black; near
  the sea, where it is a wide glow 4 stops over the sky, the sky and the
  sea keep a visible deep blue (they were near black at -10 degrees,
  where photographs show them deep blue). A view away from the glow holds
  no such peak and keeps the exposure of its sky;
- and as the sun goes down the picture never grows brighter. The
  exposure is at most what the same view would get with the sun higher,
  at every `MONO_STEP` = 0.25 degrees up to the start of the blend: the
  same view with all its levels raised by `MONO_RATE` times the
  stops that the air's mean light at the eye's height (`airLevel`, from
  `msData`) is brighter there, and its exposure lowered as much. The
  meter's statistics are sorted once, so this costs some 60 evaluations
  of a few lines. With a uniform darkening the shown picture is then
  monotone. `MONO_RATE` is 1 through civil twilight and 0.8 from the sun
  6 degrees down (`MONO_DEEP`, -3 to -6, a smoothstep): at 0.8 throughout
  (round 9) the sky away from the sun after sunset was held near the
  late afternoon's level, darker and deeper blue than photographs from
  cruise show it (r3, A3f: pale blue); 1 throughout lifted deep twilight
  near the sea by up to a stop. The picture as a whole still never
  brightens after sunset; the sky part of a view away from the sun does
  rise (80 to 138 of 255 at 11 km between 8 degrees up and 2.4 down), as
  the deck below darkens sooner than the sky. Not seen by the envelope:
  facing a sun that is still up from near the sea, the view brightens
  by 3 to 9 levels per 0.4 degrees from 5 to 1 degrees up, as the
  sun's aureole in the haze dims faster than the rest. An envelope that
  also lowered the highlights by the sun's own dimming held that, but
  jumped by 100 levels where the sun went below the eye's horizon. Before
  (round 8), the twilight's exposure was blended in from 2.5 to -0.5
  degrees and lifted the picture by up to `DUSK_LIFT` = 1.2 stops (gone
  now): in a time-lapse the sky away from the sun went from 75 to 148
  (of 255) between sunset and 2 degrees below it, and the view towards
  the sun from near the sea rose by 23 levels as the sun's disc set;
- and once the sun no longer lights the eye, the sky is the light of the
  picture, and through civil twilight its shown level is held, not let
  fall with its light. Photographs of dusk from the ground, away from the
  sun, have their sky at one level from sunset to 4.5 degrees down (eight
  photographs: 187, 204, 210 at 1.2 to 1.7 degrees down, 193, 195, 203
  at 2.6 to 4.5; their cameras opened by some four stops meanwhile, from
  EV 9.7 and 8.3 to 5.5 and under): an automatic camera sets each picture
  anew, and away from the sun nothing in the frame is brighter than the
  sky. The rules above let that sky fall from 3 degrees down, as the
  twilight's rule ties the shown level to the sky's fading light
  (`DUSK_POW`) and the envelope's rate goes over to deep twilight's
  (`MONO_DEEP`). How far the sky is the light (`own`, in `exposureOf`):
  not at all while the sun's light at the eye (a white surface in it, as
  the eye is adapted to it: `adaptedLevel`, as for the day's eye below)
  stands less than `SKY_LIGHT[0]` = 1.5 stops under the sky's level (the
  level that the brighter third passes), and in full from `SKY_LIGHT[1]`
  = 10 stops under it (a smoothstep). By that share, and while the sky's
  level stands in civil twilight's range (`DUSK_HOLD`: in full from -8,
  the sun some 3.5 degrees down near the sea, to none at -15, some 8
  degrees down, a smoothstep):
  - the twilight's rule shows the sky's level no lower than `DUSK_HELD` =
    -0.9, about where it leaves the sky at sunset near the sea (-0.82 to
    -0.95). It is a ceiling for the hold, seldom reached: the envelope
    below decides in the views measured;
  - the envelope keeps its first rate (`MONO_RATE[0]` = 1) where deep
    twilight's would come in.

  It is a hold, never a lift. In the envelope, the same view with the
  sun higher has its sky as the light only as far as it was then (`own`
  for that height of the sun), so the exposure is never more than the
  picture had before the sky took over, less the air's darkening since:
  the picture still never grows brighter as the sun goes down. (A first
  form showed the sky at a level of its own, -0.5, and opened the
  envelope by 1.3 stops a stop: the frame's mean near the sea rose from
  103 at sunset to 131 at 3 degrees down, and a turn from the view away
  from the sun to the view towards it spanned 1.72 stops with the sun 4
  degrees down, 0.95 before.) Near the sea, away from the sun, under a
  clear sky, the frame's mean with the sun 5 and 2 degrees up, at the
  horizon, and 1, 2, 3, 4, 5, 6, 7, 9 and 12 degrees down is 103, 102,
  103, 103, 101, 97, 92, 81, 61, 51, 38 and 15 (before: the same down to
  3, then 85, 66, 53, 49, 38, 15), and the sky's upper quarter 156, 140,
  115 and 84 with the sun 3, 4, 5 and 6 degrees down (before: 156, 131,
  95, 73): the exposure is 0.2 stops more at 4 degrees down and 0.35 to
  0.4 at 5 and 6. Over fourteen views (near the sea away from the sun, to
  the side, towards it and 40 degrees up, clear and under the default
  clouds; from 1.5, 4 and 11 km) the largest rise of the frame's mean
  from a still to a later one is the one of before in eight, and 0.4 to
  1.5 levels more in five; looking up at a clear sky it is 2.9 more (137
  at sunset, then 139, 140, 138: the envelope takes the air's mean
  darkening for the view's, and the sky overhead darkens more slowly).
  The hold goes no further for two reasons. The view towards the sun
  stands at its glow's white and cannot follow, so every tenth of a stop
  held away from the sun widens a turn between the two views by as much
  (0.95 stops before, 1.06 now, with the sun 4 degrees down; at most 0.49
  stops in 15 degrees of the turn, 0.41 before). And to hold, the
  exposure must follow all of the sky's darkening where it is fastest:
  in a sunset at 600 times real time its largest step from frame to
  frame is 0.049 and 0.050 stops near the sea, away from the sun (0.047
  and 0.045 before), and a hold that keeps the sky at 156, 142 and 127
  down to 5 degrees gives 0.052 to 0.055. So the level held stays under
  the photographs' (the sky at 165 to 172 from sunset to 2 degrees down,
  where they have 187 to 210; 140 at 4 down, where they have 195 and
  203). It follows the light, not the height of the eye or of the sun:
  near the sea the sun's light at the eye is 4 stops under the sky's at
  sunset and 9 at 2 degrees down (`own` 0.2 and 0.9); from 4 km the
  exposure is 0.03 stops more at 4 degrees down and 0.2 to 0.4 at 6;
  from 11 km the sun shines on the eye until it is 3.4 degrees down and
  the eye's adaptation holds its light for some degrees more, the sky is
  under `DUSK_HOLD` by then, and the dusk from cruise is the picture of
  before (0.02 stops at most; 0.1 towards the sun at 9 degrees down);
- and at night the eye opens up no further than it can: the exposure is
  at most `NIGHT_OPEN` = 16.75 when the sky's level (the level that the
  brighter third passes, as in twilight) is `NIGHT_SKY` = -22.5, about a
  quarter moon's, and `NIGHT_RATE` = 0.5 stops more for each stop that it
  is darker (less for each stop brighter). By day and in twilight it is
  far above the exposure and does nothing; it takes over in the last of
  the twilight, with the sun 11 to 18 degrees down (sooner near the
  sea). Before it, the floor held the median at about the same shown
  level from dusk down to a moonless night, as a long exposure does:
  under a quarter moon the clouds came out nearly as light as by day (150
  of 255 from cruise), yet the sky showed only the brightest few stars.
  Now they are at about 40 to 70 under a quarter moon and 110 under a
  full moon, and a moonless night is darker still: black sky, stars, the
  clouds below barely seen.
  The sky's level for this limit is that of the light the eye sees
  (`seenOf`, `st.seen`): the same share of the sorted block levels, read
  over the same band, but with each block weighed by how far it stands
  over the eye's dark limit: not at all at `DARK_CD` = 1e-5 cd/m2 or less,
  in full from `DARK_SPAN` = 2 stops over it (a smoothstep). A background
  under about 1e-5 cd/m2 is zero to the eye: Blackwell's thresholds no
  longer fall below it (Crumey 2014, MNRAS 442, 2600, section 2.1). So
  black does not open the eye further than the light in view asks. Read
  over every block, the night's sea, darker than that from 11 km, filled
  the darker two thirds of a view turned down, the level read fell to the
  meter's floor, and the limit let the exposure rise to the key's (20.4,
  log2) where the same sky seen 25 degrees up has 17.2: on a moonless
  night from 11 km at a pitch of -25 degrees the band of sky over the
  horizon came out a glowing white, the Milky Way and its stars with it
  (luma 57 a few degrees over the horizon, against 8 at +25). Each block
  holds the shares of its weight along the sorted levels and the band's
  triangle is taken over them, so the level moves smoothly as blocks grow
  dark. One block's weight at the dark limit keeps it defined when
  nothing in view is seen.
  That level is then never taken darker than `NIGHT_DARKEST` = -24, the
  darkest moonless sky's: the sky straight up (from 0.3 km -24.2, from
  11 km -24.0, from 40 km -23.9; 25 degrees up from 11 km it is -23.2),
  reached over a quadratic knee `NIGHT_KNEE` = 0.3 stops either side
  (`darkestOf`): the exposure at night is at most 17.5. The eye takes
  tens of minutes to adapt to the dark, and by night it is adapted to the
  sky round it; a glance at something darker does not open it further
  than the darkest night sky asks. Without it, a view of the black sea
  alone (from 11 km at a pitch of -34 and lower) had nothing seen and
  opened the eye to the dark limit (20.15), and turning back up, the sky
  over the horizon flashed some eight times as bright for half a second;
  the views between rose too: from 11 km at -31, with the sky a strip at
  the top of the frame and its blocks half sea, 1.1 stops over +25; from
  0.3 km at -25 and -28, where the near sea's dim reflections are seen,
  0.9 and 1.5 stops. Now, moonless, the exposure from 11 km is 17.1 from
  +25 down to -10, 17.4 at -25 and 17.5 from -28 down; from 0.3 km 17.4
  at +25 and 17.5 from -10 down (it was 17.5 and 20.4 before the seen
  level); from 40 km 16.9 from +25 to -25 and 17.5 looking straight down.
  Turning from the black sea back up to +25, the sky over the horizon
  shows at most 1.35 times its settled level from 11 km and 1.55 times
  from 40 km, for a fraction of a second. Under a moon and in twilight with one,
  the level is brighter, or the moon's limit (`moonEye`) lies lower, and
  nothing changes (looking down from 0.3 and 11 km with a half moon, and
  from 11 km with the sun 11.5 degrees down and a moon: the same
  exposures). In late twilight without a moon (the sun 15.4 degrees
  down), looking down from 11 km at -25 and -45 now opens the eye 0.9
  stops over the view 25 degrees up (it was 1 and 1.4), from 0.3 km at
  -10 to -45 0.6 stops (it was 0.9 to 2.1). The skies straight up are
  about the darkest the eye opens for: in the knee, a winter sky without
  the Milky Way, 55 degrees up from 11 km (-24.3), is shown 0.13 stops
  darker;
- and while the sun shines on the eye, the eye opens up no further than
  the sun's light lets it: the exposure, after all of the above, is at
  most `DAY_OPEN[0]` = 3.5 stops past the exposure that shows a white
  surface facing the sun, in the sun's light at the eye, at `WHITE`
  (`dayEye`; `sunlitLevel`: the bare sun's light through the air to the
  eye, `sunThrough`, with the ozone, times `ISUN` / pi). It hangs on the
  light where the eye is, not on what the view shows: by day turning the
  view does not move it, so a turn from the Earth to the sky has no step
  in it (in twilight from above the cruise heights it moves with how far
  the view looks down, smoothly: the world's light, below). And it
  hangs on the sun as the eye sees it, not on the sun's height over the
  ground's horizon, which sets the twilight's exposure (`DUSK`): from 40
  km the sun sets some 6.4 degrees below the horizontal, from 20 km 4.5,
  from 11 km 3.4, and until then it shines on the eye. In the model's
  air its light at 40 km is 0.97 of the bare sun's with the sun 0
  degrees up, 0.8 at 2 down, a fifth at 4 down, and gone by 6 down; at
  20 km 0.4 at 0 degrees, 0.18 at 2 down, gone by 4. So the limit lifts
  by itself as the sun's light at the eye fades into the limb, and
  twilight's exposure then comes in as before.
  It lifts no faster than the eye adapts to the dark: the light the limit
  is taken from (`adaptedLevel`) is the sun's light at the eye, or what it
  was with the sun higher less `EYE_FADE` = 3 stops for each degree the
  sun has gone down since, whichever is more (the sun higher at every
  `EYE_STEP` = 0.05 degrees, on a fixed grid, so the level is continuous).
  The eye's cones take some minutes to adapt by a few stops in the dark,
  and the sun goes down a degree in about five minutes at middle
  latitudes. In its last degree before it sets at the eye the sun's light
  there falls by some 11 stops (at 40 km from 5 to 6 degrees down), and
  the limit rose with it: from 40 km, looking down and away from the
  sun, the exposure jumped by 2.4 stops between stills a quarter of a
  degree of the sun apart (3.9, 4.7, 5.5, 7.9, 8.8 from 5 to 6 degrees
  down), and the Earth from near black (luma 16) to a bright blue (38,
  then 47). With the lag it rose 0.75 stops a quarter of a degree (3.9,
  4.6, 5.4, 6.1, 6.9 over the same steps), and met the view's own
  exposure at about 7 degrees down (9.9; luma 16, 18, 20, 23, 29, 36, 45
  from 5.5 to 7 down): no step, but still a picture that brightened while
  the sun went down. The world's light (below) has since taken those
  views out of this limit's reach, and from 20 km up the lag has little
  left to hold; it holds the light at the eye where that is the lesser
  (up to the cruise heights, and the moon's). The same holds the moon's limit (`moonEye`), which
  rises half a stop for each stop of the moon's light, as the moon sets
  at the eye: from 40 km under a moon of 10 days, looking down, it rose
  2.9 stops between stills 1.1 degrees of the moon apart (17.5 to 20.4),
  now 1.6 (17.5, 19.1, 20.4). Where the light at the eye falls slower than
  that, by day and through most of a sunset, the level is that light
  itself.
  And where the view holds the world below, the eye is adapted to no more
  light than that world gets (`worldLevel`): the limit is then taken from
  the lesser of the sun's light at the eye and the light of the world
  below, a white surface in which stands `WORLD` = 9.25 stops above the
  air's mean light at the ground (`airLevel` at 0 km, with the sun's height
  over the ground; the envelope of the sun higher, above, takes the same
  light for the sky's darkening). From the stratosphere the two part: the
  sun shines on the eye long after it has set on the ground below, until
  6.4 degrees down from 40 km, and the Earth is in twilight by then. The
  limit from the sun's light at the eye alone held a view of that Earth
  far below what it asked for: from 40 km looking down or away from the
  sun, 1.7 stops below with the sun at 0 degrees and 3 at 3 and at 5
  down. The Earth went near black while the ground under it was in civil
  twilight (looking down, a mean luma of 54 of 255 at 0 degrees, 21 at 3
  down, 14 at 5 down), and then grew brighter as the sun set at the eye
  (43 at 7 down): the picture brightened while the sun went down, by 31
  levels looking down and 18 looking away, and from 20 km by up to 17 and
  11 (the sun 2.5 to 3.75 degrees down). Now a view with the Earth in it
  is not held: looking down from 40 km it darkens steadily, 123 with the
  sun 6 degrees up, 104 at 0, 74 at 3 down, 44 at 5 down, and then as
  from the cruise heights (43 to 45 down to 8 degrees, 25 at 12), where
  the view down from 11 km gives 92, 70 and 53 at 0, 3 and 5 down (these
  at the adaptation; the twilight's key above the cruise heights, below,
  shows them dimmer). By day the
  world's light lies above the sun's at the eye (by 1.1 stops with the sun
  60 degrees up, 0.1 at 10) and nothing changes; from the sun about 9
  degrees up it lies below at 20 km and above: 2.5 stops below the bare
  sun's at 0 degrees, 9 at 6 down, 17 at 12 down. `WORLD` keeps the limit
  a little over where a view with the Earth in it stands, as `DAY_OPEN[1]`
  does by day (from 40 km: 0 to 0.4 stops over with the sun 8 to 3 degrees
  up, 0.9 at 0, 1.6 to 2.6 from 3 to 6 down). Up to 11 km the sun sets at
  the eye soon after it sets on the ground, its light at the eye stays the
  lesser, and nothing changes (the sun from 5 degrees up to 14 down at
  0.3, 4 and 11 km, four views, three weathers: the same exposures).
  The world's light counts by how far the view looks down: the mean over
  the meter's blocks of `below` (0 for a block that looks `TOPS_SPAN`
  degrees above the horizontal or more, 1 from as far below; the sunlit
  tops' share, above, weighs the same by the light). None of it where that
  mean is under `WORLD_SHARE[0]` = 0.1, all of it at `WORLD_SHARE[1]` = 1,
  along a smoothstep: from 40 km that is from a view raised 25 degrees or
  more, where the Earth is out of the frame and the limit is the sun's
  light at the eye as before, down to one lowered 30 degrees, where the
  Earth all but fills it. So this limit now hangs on where the view
  points, though still not on what it shows: a view of the sky alone from
  above the cruise heights stays near black while the sun shines on the
  eye (from 40 km with the sun 4 degrees down, a median luma under 15, as
  by day), and a turn from the Earth up to that sky closes the exposure
  over the whole of the turn in which the Earth leaves the frame. The
  exposure shown moves by at most 0.12 stops for each degree the view
  turns: from 40 km, 0.03 with the sun 2 degrees up, 0.05 at 0, 0.09 at 2
  down, 0.12 at 4 down (4.6 with the view lowered 10 degrees, 3.8 level,
  2.7 raised 10, 2.1 raised 20, 2.0 from 25), 0.08 at 6 down; from 20 km
  0.04 or less. With the world's light coming in over 15 degrees only
  (`WORLD_SHARE[1]` = 0.35, the first form), the exposure fell by 2.8
  stops between a view raised 15 degrees and one raised 25 with the sun 4
  degrees down, 0.31 stops a degree, and read as a switch. A view level or
  a little raised is now held between the two: looking level from 40 km
  with the sun 4 degrees down, 0.8 stops under a view lowered 10 degrees.
  A limit that does not hang on the view cannot keep both that sky black
  and that Earth seen: the high air is still in sunlight while the Earth
  is in twilight, and with the world's light for every view the sky alone
  opened up as the Earth darkened (from 40 km looking up, a mean luma of
  10 by day, 34 with the sun at 0 degrees, 57 from 2 down). Nor does an
  envelope that lifts the limit no faster than the air at the eye
  darkens: under it the sky stayed black and the Earth with it, to the
  night (luma 3 to 5 from 6 degrees down, the night 4 stops under its
  exposure). The sky alone still opens up as the sun sets at the eye
  (from 40 km looking up: 12 at 3 down, 30 at 6.5 down, 14 at 8 down;
  the twilight's key above the cruise heights, below, took a quarter off
  that rise).
  Up to the cruise heights no view comes near it, by day or at dusk: the
  darkest, the deep blue zenith from 11 km, stays 0.26 to 0.74 stops
  below by day (least with the sun 15 to 28 degrees up) and 0.3 at
  sunset; the sea below from 0.3 km at noon in summer, 0.45; under an
  overcast, 0.75 or more. Above `DAY_KM[0]` = 12 km it closes, along a
  smoothstep, to `DAY_OPEN[1]` = 2.8 at 20 km and above, a little over
  where a view with the sunlit Earth in it stands there by day (1.3 to
  2.5 at 20 and 40 km): above the cruise heights the sky over the eye is
  near space, and the eye, adapted to the sun and the sunlit Earth round
  it, sees it near black, as photographs from the stratosphere show it.
  Simons, from the balloon Manhigh II at 30 km, saw the sky black or a
  dark violet by day and through the hour before sunset, with no
  brightening overhead, while the ground below went slate-grey first.
  A view of the sky alone now shows it about as dark as a view with the
  Earth in it. Before, such a view opened up until the sky's faint blue
  filled the frame: from 40 km it stood 4.4 to 5 stops above what it gets
  now, a clear dark blue (about 22, 43, 89 in sRGB, now 3, 5, 11), where
  a view with the Earth in it showed the same sky black; from 20 km 1.2
  to 1.6 stops (26, 50, 103, now 14, 27, 57), from 15 km 0.7, from 13 km
  0.4. Through sunset from 40 km the sky alone stays near black (median
  luma 5 from 8 degrees up to 2 down, 8 at 4 down) and turns the dark
  blue of before only as the sun sets at the eye (40 at 6 down); a view
  with the Earth in it follows the world's light (above). From 20 km the
  sky alone stays dark navy down to 2 degrees below (luma 26 to 35) and
  takes twilight's exposure from 4 down, as before. Every view up to 11 km, by day, at dusk and at night,
  is as before (216 views at 0.3, 3 and 11 km, the sun from 78 degrees up
  to the night), and so is the night at every height.
  The limit bounds the exposure of the sun as it is, not the envelope of
  the sun higher (above): there, at 0.8 stops for each stop that the air
  darkens, it held deep twilight and the night down by up to 6 stops at
  40 km;
- and under a moon the eye opens up no further than the moon's light at
  the eye lets it (`moonEye`, beside `dayEye`): the exposure is at most
  `MOON_OPEN` = 14.8 when a white surface facing the moon, in its light
  at the eye (`moonI`, from its phase, times the same `sunThrough` along
  the moon's direction), stands at `MOON_LIT` = -16 (a full moon high,
  from cruise), and `NIGHT_RATE` = 0.5 stops more for each stop that it is
  dimmer. The eye under a moon is adapted to the moonlit world round it,
  wherever it looks. Without it a view turned up to the black sky opened
  up as the stars filled the frame: from 40 km under a moon of 13 days,
  1.7 stops between the level view and one raised 20 degrees, and the
  moonlit Earth along the foot of the frame came out a bright blue-white
  (its luma 2.9 times the level view's, and 4.3 times with the night's key
  below, which went out as the exposure rose); now 1.0. Looking down at
  the dark sea from 0.3 km it held the exposure 0.9 stops lower too. The
  level views it leaves within 0.1 stops: they meter about there. With
  the moon lower or dimmer the limit rises, by half a stop for each stop,
  as the night limit does; under a half moon it is some 1.8 stops higher
  and holds only the views up from 11 and 40 km and down to the sea from
  0.3 km, by up to a stop;
  under a crescent or no moon it lies far above the exposure, which opens
  for the stars as before. As the moon sets its light at the eye fades
  through the long path of air and then the planet hides it: the limit
  rises smoothly out of the way, long before the moon's own light on the
  clouds is gone (from 11 km under a moon of 13 days: 15.25 with the moon
  22 degrees up, 15.58 at 5, 16.18 at 0, and the meter's own 16.65 at 1
  degree down; at most 0.47 stops between stills 1.3 degrees of the moon
  apart, where the meter alone moved 0.27). The stars under a moon are not left to this limit alone (see [Sun, moon,
  stars](#sun-moon-stars)): held at it, the stars of the dark sky above 20
  km were all but gone.

`exposureFor` returns the exposure.

With `?land=1`, once the map is ready, `levelsOf` can lower this target
by up to half a stop. A bright desert in the middle of the frame otherwise
looks very pale. The colours in the map stay the same.

For each block looking down, compare red minus blue per unit of luminance
with what grey ground would give under the same light. The latter includes
the light of the air on the way to the eye. Divide the excess by the share
of light from the surface, using at least 0.42 for the divisor. `warmGround`
goes from zero to one over an excess of 0.18 to 0.50, and fades out as the
air's share goes from 0.5 to 0.8.

A cloud lit from behind can look warm even above a closed deck. Discount
blocks too bright for sand. Subtract the air's light and divide the rest
by what a white diffuse surface would return under the same sky (four
times the luminance of the level light from `litBy`, scaled by `ISUN`).
This apparent reflectance includes the loss on the way to the eye.
Keep full weight through 0.375 and fade to zero at 0.75. A dimmer cloud
in warm light can still count.

The reduction is proportional to the share of light from these warm areas
in the whole view. Each block counts by its luminance with the same discount
near the sun as for `lit`. Multiply its warm share by `below`. The reduction
comes in as the sun rises from 8 to 20 degrees. All four fades use a
smoothstep.

**The night's key.** The exposure above is the eye's adaptation: it sets
the rods' grey (`uNightEye`, `uNightGrey`), the night's steeper curve
(`uNightDark`, `DARK_EYE`), the moon's sparkles, and it is what
`window.__exposure` reads and `?expo=` pins. The screen shows a moonlit
night darker than that: the exposure drawn (`uExposure`, `shownFor`) is the
adaptation less `nightDimFor`, up to `NIGHT_DIM` = 1 stop at
`NIGHT_KEY[1]` = 14.5 (a full moon's clouds from cruise), along a
smoothstep in from 12 (the end of nautical twilight) and out again by 17.5
(a moonless night from cruise). By day and through most of twilight it is
0. (Above the cruise heights the twilight has a key of its own,
`highDimFor`: below.) It changes by at most 0.6 stops for each stop of the adaptation, which
itself opens half a stop for each stop the night darkens (`NIGHT_RATE`):
a darker night is still shown darker, and nothing switches.

Under a full moon the brightest clouds are some 0.02 to 0.06 cd/m2 (0.05
to 0.3 lux of moonlight on a white surface), at the foot of the mesopic
range: the eye sees them clearly but dim, far from the cones' white. At
the adaptation alone the owner's view from 8.9 km came out as deep dusk:
a frame median of 31 of 255, tops 49 to 57, the sea between them 27, the
sky 17. Tone mapping for low light maps such a scene into a reduced range
(Kirk and O'Brien, 2011: a quarter to a half of the display's; Ferwerda et
al., 1996: "a dim appearance on the display"), and film underexposes "day
for night" by about two stops. Now: median 19, tops 30 to 35, sea 16, sky
10; under a half moon 15 (19 before); the overcast deck from 11 km under a
full moon 28 (41). The rule did not change since the night was set up
(the exposure there was 14.43 on 18 November and 14.53 before this);
lower clouds (#104) had already dimmed the tops from 84 to 57 (p95).

It fades out on a moonless night because there the picture is the stars,
the Milky Way and the zodiacal light over a near-black sky (luma 6 to 8),
drawn at the eye's thresholds, and dimmed with the rest they fade: with
the dimming going out by 18 instead of 17.5 (0.1 stops left at a moonless
night's 17.6), the Milky Way in a view up from cruise went from 15 to 12
of luma at its median. For the eye the dimming would grow on into the
dark; the stars are why it does not. Under a full moon the stars are
thinned by the moon's limit above, not by the key.

**The twilight's key above the cruise heights.** From 20 km up the screen
also shows the twilight darker than the adaptation holds it: the exposure
drawn is the adaptation less `highDimFor`, `HIGH_DIM` = 0.75 stops from
`DAY_KM[1]` = 20 km up and none up to `DAY_KM[0]` = 12 km (the smoothstep
of the day's eye), coming in as the adaptation goes from `HIGH_KEY[0]` =
0.5 (where the day's views stand there) to `HIGH_KEY[1]` = 3.5 (a view
of the Earth with the sun about 2 degrees down), and going again as the
night's key comes in (`NIGHT_KEY[0]` to `NIGHT_KEY[1]`, 12 to 14.5). It
follows the light, not the hour, changes by at most 0.4 stops for each
stop of the adaptation, and by day, at night and up to the cruise heights
it is 0.

At the adaptation alone the meter shows the twilit Earth from the
stratosphere as it shows it from the cruise heights, nearly as light as
by day until the sun is 3 degrees down: from 40 km looking away from the
sun, a mean luma of 94 of 255 at 0 degrees, 90 at 2 down, 83 at 3 down;
looking down 103, 85, 74. But that Earth is seen by an eye that still has
the sun on it (until 6.4 degrees down from 40 km), or by a camera beside
the sunlit limb: a photograph of the terminator from orbit (NASA,
ISS027-E-012224) has its twilit side at about 40, grey-brown and plainly
seen, beside lit ground at 80 and more. The owner found the render too
bright against it. Now, from 40 km looking away from the sun: 77 at 0
degrees, 61 at 2 down, 56 at 3 down, 50 at 4 down, 33 at 5 down, 25 at 8
down; looking down 88, 62, 53, 40, 31, and 31 to 32 down to 8 degrees
(43 to 45 before), 25 at 12 down as before. From 20 km looking down: 88
at 0 degrees, 56 at 3 down, 37 at 5 down, 32 at 8 down.

Why a key, and not a lower limit of the day's eye: that limit, however it
is taken (the world's light set lower, or a mean of the world's light and
the sun's at the eye), has to let go before the night, and the meter
holds a view of the Earth at the same level from the sun 5 degrees down
to 9 (the darker quarter's key), so letting go there brightens the
picture. With the limit a mean of the two, a view down from 40 km dipped
to 31 at 5 degrees down and came back to 44 at 6.5; with the world's
light a stop lower for all the twilight, the view away from the sun
brightened again by 7 to 18 levels on the way (both worked out from the
stills' exposures, not drawn). The key leaves the adaptation where the
meter puts it and lowers the whole of the twilight, so the picture still
never brightens as the sun goes down: the largest rise of the mean luma
from 9 degrees up to 14 down is 1.4 levels looking down from 40 km and
2.2 looking away (the meter's own, at 5 to 5.5 down), 0 and 0.5 from 20
km, and the same at dawn (0.8 and 2.1) and in the weathers `clear` and
`fair` (2 or less). It lowers every view there: towards the sun from 40
km the band of glow is drawn 0.5 to 0.75 stops lower from 4 degrees down
(its brighter twentieth 161 at 4 down, 148 at 5, 119 at 8, where it was
186, 184, 156), and a view of the sky alone, which opens up as the sun
sets at the eye, rises to 30 instead of 40 from 40 km, and to 60 instead
of 80 from 20 km.

What stays unlike the photograph: the twilit Earth is a saturated blue
(the blue over the green of its light, linear, 2.7 to 2.9 from 40 km with
the sun 2 to 4 degrees down, 1.85 by day; the photograph's twilit ground
1.2 to 1.3, grey-brown). The blue is the scene's, not the exposure's: at
the limit of the sun's light at the eye, three stops lower, the same view
measured 2.2 to 2.5, and the rods' grey has not come in yet (the
adaptation there is 3.5 to 5.3, under `NIGHT_EYE[0]`). It is the light of
the twilight sky on the ground and the lit air in the line of sight
(looking down, 2.4 to 2.65; along the slant of the view away from the
sun, more); the white balance (step 2 of the end of `main`, below) takes
out part of it. The band of light over the limb in the
view away from the sun is the scene's too: the air above the planet's
shadow is in sunlight while the Earth under it is in twilight, and with
the sun 3 degrees down the sky two bands of 3.4 degrees over the limb is
as light as the Earth below it (0.8 to 1 of its luma, at the day's eye's
limit as at the meter's exposure), where by day it is a seventh.

The dimming follows the adaptation, not the moon: late twilight with the
same light is dimmed the same. From 11 km away from the sun on a moonless
evening, the median at 11.7 degrees down went from 40 to 24, and towards
the sun under a full moon the night no longer brightens after twilight
(the median rose from 23 to 40 as the moon took over; now by at most 5
levels, as at main near -3 degrees).

**Adaptation.** Each frame the exposure moves
towards its target by the page's clock (`now`, at most 0.1 s a frame): exponentially in stops, with
a time constant of `ADAPT_FAST` = 0.2 s towards less exposure (a brighter
view) and `ADAPT_SLOW` = 0.5 s towards more. It starts when the target is
`ADAPT_START` = 0.03 stops away and stops within `ADAPT_STOP` = 0.01, so
that the noise of the picture does not keep it moving. In flight, which
draws anyway, it keeps within `ADAPT_TRACK` = 0.002 of the meter.

**The flight check and the meter.** A flight of 61 frames from the
page's load (the tools' `flight` check) is compared with a still at the
place reached. Each page starts at the meter of its first, single frame;
the still keeps it (within `ADAPT_START` of the settled picture's) and
the flight follows the meter of its own, noisier picture, so they ended
0.01 to 0.02 stops apart, a uniform 1 to 1.5 %: 1.55 levels against
main's 1.13 at cruise, 1.48 against 1.09 at 3 km. That was an artefact of
the comparison, so the check now reads the flight's exposure at its last
frame (`window.__exposure`, log2) and draws the still at it (`?expo=`
pins the exposure): 1.21 and 1.12. Separately it asserts that the
exposure stays steady, moving under 0.01 stops over the last 20 frames
(measured 0.0022 and 0.0061, against main's 0.0025 and 0.0045 then: in
the low flight a smooth drift as the clouds go by, its largest step from
frame to frame 0.0006 stops). With the band means the exposure moves in
smaller steps than with single blocks: over 120 frames at 0.3 km its
largest step was 0.0015 stops (0.0027 before), towards the sun with
cumulus 0.0015 (0.0043), at 4.6 km 0.0003 (0.0008). `res` draws its still the same way. The
base has neither, and is compared as it comes.

At the end of `main`:

1. Spectrum to linear sRGB, times `ISUN`. At night the rods take over from
   the cones (after Krawczyk, Myszkowski and Seidel, 2005): the colour is
   mixed with the grey that the rods see (`uWS`: the shape of the CIE's
   scotopic curve, peak at 507 nm, fitted as a Gaussian in wavenumber;
   sunlight gives the rods the same luminance as the cones), a little
   blue (`ROD_TINT`, the "blue shift" of the night in Jensen et al.,
   2001, but less). The rods' share depends on Y, the pixel's luminance in
   cd/m2 (`CD` = 6650 per unit: white paper in the sun outside the air,
   133,000 lux, is 1 / pi here), times `uNightEye`. In twilight it is
   `ROD_HALF / (ROD_HALF + Y)`, `ROD_HALF` = 0.01 cd/m2 (the paper's 0.04
   greyed the sky of nautical twilight, which photographs and the eye see
   blue). As the eye adapts further (`uNightGrey`, `nightGreyFor`: the
   exposure from 12 to 15, in a view away from the sun the sun from about
   9 to 13 degrees down; before, the sun from 10 to 14 degrees down) it
   widens to the eye's mesopic range: from 1 to 0 as Y goes from `MESOPIC`
   = 0.003 to 3 cd/m2, along a smoothstep in log Y. The sky of nautical twilight is as dim as a full moon's clouds (both
   about 0.07 cd/m2), so a range in luminance alone would grey both; the
   eye still sees that sky blue. So the moonlit clouds under a quarter moon
   (about 0.003 cd/m2) are grey, those under a full moon (about 0.07)
   mostly grey, and the moon's glitter keeps a little colour only where it
   is bright. At the top of the rods' range, from `SKY_BLUE` = 0.001 to
   0.01 cd/m2, the rods' grey of light bluer than that grey turns bluer
   (`ROD_BLUE`): a full moon's sky (about 0.002 to 0.02 cd/m2, darkest
   overhead from cruise) and the sea that mirrors it are a dark blue,
   lighter towards the horizon, while a quarter moon's sky (under 0.001)
   stays grey, and so do the moonlit clouds and the glitter, which are
   not bluer than the grey. Before (round 2) the full moon's sky was a
   flat grey (R, G and B within a fifth of each other). A long exposure
   shows all of them in the colours of sunlight. Round 1 took the share
   as `0.01 / (0.01 + Y)`: it left the full moon's clouds tan and a brown
   rim along the far cloud tops. That rim is the far clouds' light
   reddened on its way to the eye through some 300 km of air, not the
   moonlight's colour (the full moon stands high): the same view by day
   shows it too, but there the tone curve runs it into white. Before,
   the light of a low moon, reddened on its long way through the air and
   on the way back from the far clouds, made tan clouds, a golden glitter
   and an orange-brown rim
   along the far cloud tops at the horizon.
   The cast (`ROD_TINT`, and `ROD_BLUE` by the level of blue light) is the
   field's: it is set by the level and the colour of the pixel's light
   less the stars'. A star is a point over that field, and what the rods
   see of it is plain grey; its own colour comes in by the cones' share,
   by the pixel's luminance as for everything else. Faint stars are white
   to the eye: the excess of a faint star over the sky (magnitude 4.5 to
   6.5) is now red over green 0.88 to 0.90 and blue over green 1.10 to
   1.13 in linear light (the night's white balance), where it was 0.74 to
   0.83 and 1.31 to 1.48; a blue-white star of magnitude 2 in late
   twilight 0.87 and 1.15 (0.60 and 1.75). Taken with the field, a star
   raised its pixel into the level of the moonlit sky (a faint star's core
   is 0.002 to 0.006 cd/m2, that sky 0.004 to 0.03), so a blue-white star,
   or one on a blue twilight sky, came out blue, and the rest kept the
   field's blue cast. No law of the pixel's level alone can tell them
   apart: the levels of faint stars' cores, of the moonlit clouds under a
   quarter moon (about 0.001 to 0.003) and of the full moon's sky
   overlap.
   The level for the meter is
   taken here; then times `uExposure` (the adaptation less the night's
   key, above).
   No shoulder keeps the hue: each channel meets the curve of steps 4 to
   6 on its own, as on a camera's sensor.
2. The white balance `uBalance` (`balanceFor`): a camera's for daylight,
   `DAY_BALANCE` = (0.932, 1.013, 1.074), moved towards the colour of the
   light that falls on what the frame shows, relative to daylight's, as an
   automatic white balance does and as the eye adapts. One rule by day, in
   twilight and at night, at every height, with no window on the sun's
   height or the eye's.
   - **The light.** At each reading of the meter, `litBy` follows the ray
     of each of its 64 by 36 blocks. The air along it, at
     `BALANCE_STEPS` = 6 points closer together near the eye, each by how
     much it sends towards the eye (its air and aerosol by their phase
     functions, less what the air before it takes), is lit by the sun's
     beam through the air to that point (none in the planet's shadow, its
     disc going under over its width) and by the mean light of the sky
     there (`msData`, as `fs` lights the air); the moon's the same way.
     Where the ray meets the planet, what the air before it does not give
     (the block's metered light less the air's, `ISUN` times) is the sea's
     and the clouds', lit from above at that place (`upData` and the
     beam). The night's own light (the airglow, the stars) lights nothing:
     it counts at daylight's colour, at the airglow's radiance; and so does
     the rods' share of each block (as `main` takes it, from the block's
     luminance and the night eye), which sees no colour. The estimate is
     the mean over the blocks, each by its metered light, as a camera's
     mean of the picture. It is made from the model's lights, not from the
     picture's colours: a mean of the picture ("grey world") takes the
     blue of a clear sky for the colour of its light, and greyed the day's
     sky from cruise. The clouds are known to it by their mean only. The
     air under the low clouds' tops (from `CB` to `CT`) has what their
     deck leaves it of the beam and of the sky's light, as the table of
     the air's light takes it in `fs` (0.15 and `UNDER` = 0.3 under a whole
     deck, by `smoothstep(0.4, 1, cloud)`). What is seen from under a layer,
     the middle sheet or the low deck, is lit through it (below). Else a
     cloud counts as the air about it. Before, the rays from under a low
     deck were followed into the air above it, lit by the reddened beam
     the deck hides: the deck with the sun 5 to 0 degrees up came out steel
     blue (blue over green 1.7 to 2.1 as shown, linear), where a photograph
     of a stratocumulus deck at sunset gives 1.3 and of altostratus 1.0 to
     1.1, while the middle sheet beside it stayed grey. The light is followed for one block
     of each two by two (and for each block where the horizon runs between
     them), and not again while the view, the lights and the eye's height
     stay as they were (at rest, in straight flight): some 4 ms of script
     a reading on the test machine when they change, 8 for every block.
   - **Under a layer.** What the camera sees from under a cloud layer is
     lit by the light through it: the sun's beam by 0.5 + 0.75 times its
     cosine and the sky's light whole, as a slab lets them through
     (`addLevel`'s `slab` with `SHEET_LIGHT`, on the level sea). The
     estimate goes that far towards it (in log) as the layers cover the
     eye: the middle sheet by its form, its amount (whole from 0.7) and
     from its top down to its base; the low deck by its mean cover
     (`lowCover`, `smoothstep(0.4, 1, cloud)`) and from its tops down to
     its base (`lowOver`: the base `LOW_LAYER[0]` = 0.75 km over the level
     and `low.base`, the deck `LOW_LAYER[1]` = 1.2 km deep at `low.depth`
     1).
   - **Under a low deck.** What the camera sees there is the deck's base,
     lit by the light that came down through the deck as `clouds` draws
     it (`throughDeck`): the sun's part by `DECK_LIGHT[0]` = 0.5 times 0.5
     + 0.75 times its cosine, the sky's by `DECK_LIGHT[1]` = 1.06, both at
     the deck's base (`lightThrough`); the shader is compiled with the
     same `DECK_LIGHT`. By the moon, the sky's part is the moon's as
     `clouds` lights a cloud by it, `SKY_UNIT` (0.35, defined in the
     script too) of `2 cloudSky` (`addLevel`'s `cloudSky`): the shader has
     the drawn sky's light on a cloud (`uSkyLight`) for the sun only. (Taken
     from the sun's tables, as the light above a deck is, the moon's sky
     light under a deck was a quarter brighter than `clouds` draws it and
     bluer (blue over red 2.7 against 1.8 with the moon 20 degrees up), and the balance under a closed deck by a full moon went
     from 1.15 blue over red to 0.96; now 1.15, as above a deck.) The
     balance for that light alone (`balanceOf`, the
     rule below, margin and all) is mixed in log with the balance above
     by the deck's share over the eye: the low layer's cover and
     `lowOver`, as above, times the share of the layer that is a deck
     (`lowDeck`, `smoothstep(0.5, 0.9, cloud)` with the record's form
     added: none among heaps at 0.5 and under with the form 0, the
     default, and none over the tops, where the balance is as it was; a
     form over 0 makes the layer a sheet at a smaller amount, in `fs` and
     here alike). The unit tests hold the balance to a table of the one
     before (`tools/test/balance-before.json`) wherever the deck has no
     share. So, as a camera or an adapted eye
     does, the balance takes most of the blue of the light under a deck
     out: under a closed deck from 0.3 km with the sun 8.6 degrees up its
     blue over red is 0.873 (daylight's 1.152), and the base 1.22 to 1.25
     as shown, 1.27 to 1.31 under a cover of 0.9: grey to faintly
     blue-grey, not neutral. It goes over with the cover (towards the sun
     there: 1.47 at 0.5, 1.31 at 0.6, 1.08 at 0.7, 0.97 at 0.8, 0.89 at
     0.9) and with the eye's height through the deck (0.87 up to 0.8 km,
     0.90 at 1, 1.06 at 1.5, and 1.196 at 2 km, over the tops, as before).
     The estimate is for the mean light through the slab. When #207
     set the balance, the base had nearly the same colour with the sun
     low (blue over red 1.257 and 1.259, linear). By day it was warmer
     (0.83 against 0.90) because of the forward lobe (`ms`) and the
     redder beam at the base. The local change to the light under a
     thick deck now brings blue over red as shown from 0.98 to 1.06 at
     noon from 0.3 km looking 30 degrees up. Until #205 the balance took the
     sun's light without the gain and on the level sea, mixed into the
     estimate with the rest: under the closed deck with the sun 8.6
     degrees up blue over red 0.93 against the base's 1.26, so the
     balance moved by some 4 % (its margin about daylight's) and the base
     stayed 1.78 to 1.89 as shown, steel blue. Mixed into the estimate
     instead of after the rule, the deck's light left the balance still up
     to a cover of 0.8 (within the margin) and then moved it by 0.1 in log
     between 0.80 and 0.85.
   - **The open sky.** Across the black body's line (green against
     magenta, below) the balance follows the light only where the picture
     shows the light's own colour: on the Earth (the rays that meet the
     planet: the sea, the clouds below, the air before them), through a
     layer over the eye, and in the haze's glow. A block of the open sky
     counts along the line whole, and across it by the haze's share of
     what the air along its ray sends towards the eye from the lights'
     side (`litHaze`, by the phase functions and the densities at
     `litBy`'s points; `alongLine`, of the same luminance). The haze
     scatters all colours nearly alike and most of it forwards: the glow
     about a low or a set sun is the light's colour, as a cloud's is (the
     share there 0.7 to 1 from 0.3 km, 0.2 to 0.5 at the side, 0.1 to 0.3
     away from the sun, under 0.1 from 11 km away and looking up). The
     air's own molecules scatter the blue: a sky of them under a purple
     light is to a camera a purple sky, and what its automatic balance
     follows there is blue against amber. Twilight's sky is purple: the sun's beam reaches the
     air beyond the Earth's shadow reddened by its long way and without
     the green and orange the ozone takes, and the air's own blue is added
     to that. Photographs keep it purple. Away from the sun with the sun 2
     degrees down, from 0.3 km, the air's own light is red over green
     0.98 and blue over green 1.48 in the sky 20 degrees up, and 1.31 and
     1.29 in the Belt of Venus 8 degrees up (the page's linear light; the
     Monte Carlo reference's 0.99 and 1.54, 1.29 and 1.37: the air is
     right there, within 3 to 9 %). The light of those blocks, against
     daylight's, is purple too (red and blue both 1.25 times the green,
     neither side of the line). Followed across the line (until #40's
     leftover of #56), the balance added green: the sky came out blue-grey
     (0.77 and 1.36 as shown, linear) and the band grey (1.02 and 1.24),
     where sixteen photographs from the ground with the sun 1.2 to 4.5
     degrees down show 1.00 (0.78 to 1.28) in the sky's upper quarter and
     1.23 in the band; with this rule 0.87 and 1.48, 1.17 and 1.39; with the picture read
     too (below) 0.95 and 1.37, 1.26 and 1.22 (with the sun 1 degree down
     0.86 and 1.34, 1.28 and 1.01, beside a photograph's 0.78 and 1.28,
     1.23 and 0.88 at 1.2 down). What cameras did
     there is read from the photographs: against the air's own colour
     drawn with daylight's balance, their sky is warmer along the line (by
     0.14 in log with the sun 2 degrees down, 0.28 to 0.42 at 4 down: the
     twilight's blue taken out) and not at all across it; and the white
     things in them are neutral (boat hulls, 1.00 to 1.03 and 0.97) or
     pink to purple (a roof, a shirt, sand: 1.2 to 1.4 and 1.0 to 1.5),
     never green. The Earth seen from above keeps the rule it had (the
     twilit Earth from 20 to 40 km, a deck from above: all their rays meet
     the planet), and so does what is seen from under a layer.
   - **The picture's own colour.** Along the line the balance also goes
     by what the picture shows, as the light falls: a camera's automatic
     balance reads the picture, and in twilight it takes out the blue the
     frame has. The lights cannot tell it: the reddened beam on the far
     air stands against twilight's blue in their estimate (away from the
     sun 2 degrees down its place on the line is +0.05, the picture's
     +0.38), and twilight's skies came out too blue for their red at every
     height (blue over green 1.48 from the ground with the sun 2 degrees
     down and 2.00 to 2.35 from 11 km at 3 to 4 down, as shown, where
     photographs have 1.14 to 1.29 and 0.9 to 1.6).
     - **The reading.** The meter's program gives each block's colour
       before the balance in its two free channels (red and blue as shares
       of the sum, 8 bits each; no further read and no further pass). At
       each of its 16 points it undoes the picture as shown, step by step:
       the display power, the tone curve, the look's power, the saturation
       and the balance the frame was drawn with (`shownWith`). So the
       reading does not hang on the balance shown, as the level does not,
       and there is no loop. Light is held at `PICTURE_CLIP` = 3 on the
       tone curve's way in (0.95 of white), channel by channel: the sun's
       disc and its glitter count as white and no more. Where the rods'
       look took over, the undoing is not exact.
     - **The picture's colour** is the mean of the blocks' colours, each by
       its light as far as the picture shows it (no more than
       `PICTURE_WHITE` = 2.2 times the exposure's) and less its rods'
       share: what the rods see has no colour to read. Its place on the
       line is taken as daylight's balance would show it, against grey.
     - **Its share.** The balance takes the lights' place and the
       picture's mixed: the picture's by `PICTURE_SHARE` = 0.8 from the
       exposure's level 6.5 on (the adaptation, log2: about the ground's
       sky away from the sun 3 degrees down), none up to level 3, smoothly
       between (`PICTURE_LEVEL`), and less the rods' share of the frame's
       light. It goes out again from level 9 to 12 (`PICTURE_NIGHT`: from
       where the night eye is whole to where its grey begins): the
       photographs that show what cameras do end with the sun 4.5 degrees
       down (level 8.7 from the ground), and deep twilight and the night
       keep the balance they had. Held on, thick cirrus with the sun 9
       degrees down turned from blue-grey to mauve. The margin, the warm side's 0.6 and the limit towards the
       blue then apply to the mix. The day's views stand at levels -1 to
       2 and sunset's at 2 to 3: there a camera holds its daylight
       balance (it knows from the light's level that it is outdoors by
       day), the share is none, and the balance is the lights' alone, the
       same number as before. No height of the sun or the eye and no
       direction enters: only the level the meter set. With 0.8 the mix
       warms the ground's view away from the sun by 0.13 (log) at 2
       degrees down and 0.32 at 4 down; the photographs are warmer than
       the air's own colour by 0.14 and 0.28 to 0.42 there.
     - Across the line nothing is read from the picture.
     - **What it does** (main, the open sky's rule alone, with the picture
       read; red over green and blue over green of the sky's upper
       quarter, as shown, linear). From 0.3 km away from the sun, clear,
       2 degrees down: 0.77 and 1.36, 0.87 and 1.48, 0.95 and 1.37
       (photographs 0.97 to 1.00, 1.14 to 1.18); 4 down: 0.69 and 1.59,
       0.79 and 1.73, 0.85 and 1.56 (1.00, 1.69); with the default clouds
       at 4 down 0.68 and 1.62, 0.75 and 1.74, 0.81 and 1.58 (0.99,
       1.32). From 11 km away, 3 down: 0.58 and 1.77, 0.71 and 2.00, 0.83
       and 1.65; 4 down: 0.56 and 2.09, 0.69 and 2.35, 0.82 and 1.83
       (three photographs from aircraft: 0.58 to 1.09, 0.92 to 1.61).
       Towards the sun from 0.3 km it cools a little at 4 down (0.82 and
       1.23, 0.86 and 1.29, 0.80 and 1.41; photographs 0.54 to 0.92, 1.10
       to 1.55). The twilit Earth from 30 km at 4 down: 0.65 and 1.90 to
       0.75 and 1.44 (photographs from orbit 0.86 to 1.02, 1.2 to 1.5).
       By day, at sunset, with the sun 9 degrees down and at night the
       share is none and nothing moves.
     - **In time.** As the view turns from away from the sun to towards
       it (180 degrees in 2 s and in 10 s, at 2 and 4 degrees down, from
       0.3 and 11 km) the balance goes from one to the other along one
       smooth curve, with the exposure: by 0.6 % a frame at most, no
       reversal and no overshoot after the turn, within 0.5 % of its end
       1.1 s after it at the latest. In 20 s of flight at dusk over
       broken cloud and sea it does not breathe (it comes back by 0.08 %
       at most within any 2 s; main 0.06 %).
     `window.__picture` reads the place and the share (null where the
     share is none).
   - **Daylight's light** (`dayLights`, made again with the table of
     multiple scattering): the clear sky's air seen all round from sea
     level with the sun at `DAY_SUN` = 40 degrees, and the level sea's
     light then. Each light is taken against daylight's of its kind: the
     air's is bluer than the sea's (blue over green 1.25 times), and taken
     against the sea's, the day's sky from 11 km came out greyer (4.4 to
     3.6 as shown, linear).
   - **How far.** In log, along the black body's line (`BALANCE_LINE`,
     4500 to 9000 K: blue against amber) and across it (green against
     magenta; for the open sky's blocks by the haze's share, above). Along it, but for `BALANCE_DAY` = 0.1 about daylight's,
     taken off smoothly (x - d tanh(x / d)): a light warmer than
     daylight's (a low sun's) 0.6 of the way, a bluer one (twilight's, the
     light under a sheet) the whole way (`BALANCE_ADAPT`), but no further
     than `BALANCE_BLUE` = 0.35 (about the light of a black body at 7500 K
     against daylight's; smoothly, d tanh(x / d)). Across it,
     `BALANCE_TINT` = 0.7 of the way. Of luminance 1: it leaves the
     exposure as the meter set it.
     - The margin: a clear day's light moves along the line by 0.05 to
       0.15 with the sun's height and the view; followed whole, the day's
       sky from 11 km came out greyer (4.4 to 4.0).
     - The low sun's 0.6: photographs of a low sun keep much of its warmth
       (the sky over the sea towards the sun 2 degrees up: red over green
       0.87, blue over green 1.15, linear); followed the whole way, the sky
       there came out 0.68 and 1.66; now 0.79 and 1.33 (0.3 km, 15 to 25
       degrees up; main 1.05 and 0.98).
     - The blue's whole way: under an altostratus with the sun 8 degrees
       up, less left the sheet blue (1.14 as shown, the look entry's
       limit 1.13). The end of the range: under the same sheet in deep
       twilight the light through it (the twilight sky's) asked for 0.86
       at 9 degrees down; followed, the sheet came out brown (red over
       green 1.5, blue over green 0.77), and with the range ending at 0.55
       grey (1.02, 1.11), where main kept it blue (0.79, 1.91); now 0.96
       and 1.25.
     - Across the line: twilight's light from high up is purple (the
       sun's light through the ozone). Followed only along the line, the
       twilit Earth from 40 km stayed navy (2.8 against the photographs'
       1.2 to 1.5); followed whole, the ground's sky in deep twilight turned
       teal and the sky away from the sun from cruise lost its blue.
   - **In time.** The estimate takes the meter's levels, which are taken
     before the balance: it does not hang on the balance shown, and the
     first frame does not hang on itself. The first metered frame takes
     it at once; then the balance follows it exponentially in log, with
     `BALANCE_TIME` = 0.5 s, and the frames go on while it is more than
     `BALANCE_STILL` = 0.002 from it. `window.__balance` reads it.
   - **What it does** (against the balance before, over 42 views from
     0.3, 3, 11 and 30 km in five weathers, the whole frame as shown,
     linear). By day (the sun at 55 degrees) red over green within 1.4 %
     and blue over green within 4 % (most -1 %). With the sun from 5 to 0
     degrees up the frame is cooled as the low sun reddens (red over green
     down by a median of 4 % at 5 degrees, 22 % at 0): the clear sky
     beside the sun 15 to 25 degrees up from 0.3 km is red over green 0.63
     at 0 degrees (0.89 before; photographs of a low sun's sky 0.34 to
     0.46). In twilight the ground's sky is blue-grey to blue (towards the
     sun at -2 degrees 0.74 and 1.47, before 1.10 and 1.05). Since the open
     sky counts across the line by the haze's share only, that sky is 0.84
     and 1.39 (the `look` entry's view; 0.79 and 1.33 before), the sky to
     the side at sunset 0.70 (0.62), and away from the sun the sky is
     lilac (above). From 11 km the sky away from a sun 2 to 4 degrees down
     is redder by a fifth too (red over green 0.43 to 0.52 at 2 down,
     where a photograph has 0.49 to 0.62; 0.56 to 0.69 at 4 down). From 30 km
     looking down, blue over green 1.5 to 2.7 from 2 to 9 degrees down and
     red over green 1.1 to 1.2 at 2 to 4 down (before 1.2 to 3.5, and 1.6 to
     1.7: mauve-brown, then navy); photographs from orbit 1.2 to 1.5 and 0.86 to
     1.02. Deeper in twilight it is greyer than before (blue over green of
     the frame down by about 30 % at 9 degrees down, where the old balance had
     let go), and under an altostratus at 9 down grey-blue (0.96, 1.25)
     where it was blue (0.79, 1.91). At night under a full moon, within 0.3 %. As the
     sun steps by half degrees from 10 up to 9 down, the balance moves by
     at most 0.12 in log a step (looking down from 30 km as the sunlit
     cirrus go into the shadow), most by 0.01 to 0.02; in a flight of 20 s
     at 11 km at dusk it moves by 0.4 % in all.
   - Before (until #159), the balance went half way to the light on the
     level sea, blended in as the sun went from 2.5 to -0.5 degrees
     (`BALANCE_IN`), out again from 4 to 9 degrees down (`BALANCE_OUT`),
     and out with height from 2 to 11 km (`BALANCE_HIGH`) but for the share
     of the metered light from rays that met the planet (`earthLight`).
     The ground's twilight sky came out grey-mauve (red over green 1.10, blue
     over green 1.05 at 2 degrees down, towards the sun, 15 to 25 degrees
     up), the clear sky with the sun from 5 to 0 degrees up lost its blue
     at the side (red over green 0.50 to 0.89), and from 30 km the twilit
     Earth went from mauve-brown (red over green 1.6 to 1.7 at 2 to 4
     degrees down) to navy (blue over green 2.9 at 6 down, 3.5 at 9) as
     `BALANCE_OUT` let go. Before that, without any balance in twilight,
     the sky away from the sun was lavender and the Belt of Venus magenta.
3. A camera's saturation by day, `uSaturation` (`saturationFor`):
   `DAY_SATURATION` = 1.3 about the luminance, in linear light, falling to
   none as the sun goes from 8 to 1 degrees (`DUSK`) and none at night.
   The light of the clear sky from cruise is almost pure Rayleigh, red a
   quarter of the blue in linear sRGB; photographs from the air show it a
   strong azure, red a tenth or less (the camera's colour). Twilight and
   night were set without it, and keep their colours.
4. Light far too strong for the screen (1 to 6 times white) turns towards
   white, as on film.
5. A "look": `pow(col, uLook)`, with `AIR_LOOK` = 1.4. For what the rods
   see (the rods' share of step 1) it takes the power on the luminance
   alone, so it adds no colour the eye does not see, and a steeper one,
   `NIGHT_LOOK` = 1.7, the same as by day at `LOOK_PIVOT` = 0.12 (about
   the moonlit clouds): the night has black in it, the dark sea and the
   sky away from the moon, where the gentler curve left a grey veil over
   the whole picture (sky 17 and sea 5 to 6 of 255 under clouds at 60;
   now about 9 and 4). As the eye adapts to a darker night it grows
   steeper still: from `NIGHT_LOOK` to `DARK_LOOK` = 2.0, and its pivot
   from `LOOK_PIVOT` down to `DARK_PIVOT` = 0.07, as the adaptation (log2,
   the exposure before the night's key) goes from 15.5 (about a full moon's) to 17.5 (a moonless night from
   cruise; `DARK_EYE`). That is the eye's contrast on a dark night, for
   everything alike: the Milky Way, the zodiacal light and the stars stand
   out of a moonless sky, and fade under a moon because the moonlit sky
   lies over them and the curve is gentler there.
6. Tone mapping, channel by channel: `1 - exp(-col)` up to the knee
   `SHOULDER.x` in `glsl/tone.glsl` = 0.75 (of the looked value: about 191 of 255 after the
   display power), and above it `1 - exp(-k) (1 + (col - k) / m)^-m`,
   `m` = `SHOULDER.y` = 1.5: a shoulder that falls off as a power, meeting
   the curve below with the same value and slope. Then the display power
   `1 / 2.2`. Before, the exponential ran on to the top: lit cloud one
   stop over the meter's highlights (`WHITE`) stood at 247 and 1.3 stops
   over at 253, so the tops of cumulus ran together into a flat white
   (on a control view of one cumulus, 41 % of it at 250 or more; luma
   p5/p50/p95 183/216/254, where a path-traced picture of the same cloud
   has 145/206/237). Now the meter's highlights stand at 219 (222
   before), half a stop over at 234 (241), one stop over at 243 (252),
   two at 252 (255), and white is reached some three stops over: lit
   cloud keeps its gradation, and only
   far brighter light (the sun's disc and glow, glints, a backlit edge
   near the sun) runs into white. Below the knee nothing changed, nor do
   twilight's and the night's pictures, which seldom reach it. Channel by
   channel as before: a bright sky or band of glow turns towards white in
   its strongest channel first, now more slowly. Steps 2, 4, 5 and 6 are
   those of `main`.
7. Rounding at random to the storage steps (next section).

The weak-colour law, on by default (`?greys=0` turns it off; `GREYS_ON`, `WEAK_LOOK` in `fs`; issue #226): by
day, steps 3 and 5 act by the pixel's own colourfulness, its spread in log
after step 3 (the length of its log-RGB less their mean). One weight goes
from 0 to 1 as that spread goes from 0.3 to 0.8 (`WEAK_CHROMA`). The
saturation goes from none to all by it. The power is per channel by the
share of the day's push the pixel keeps (1 less the saturation it was not
given, over `DAY_SATURATION` less 1), and else taken on the luminance. In
twilight and at night there is no saturation, so the power stays per
channel for every colour: the weak lavenders and pinks of twilight were set
with it, against photographs. A low deck under a low sun is weak in linear
light (red over blue 1.27 on its crests and 0.73 in its troughs after the
balance, with the light of PR #219): the camera made it cream and blue
(1.26 and 0.62 as shown), where photographs show grey-white with grey
shade (1.09 to 1.18 and 0.76 to 0.79); with the law, about 1.14 and 0.74.
The sky and the sea from high up, strong colours, do not move.

With the sun about 6° up, even a cream cloud top can reach the top
of that range and turn bright yellow. For warm, bright parts of the low
clouds the camera widens the range by up to 2.5 times. A spread of 0.75
then gets the same treatment as 0.3. The widening grows smoothly with
the log of red over blue (0 to 0.4 after saturation), the luminance
(0.25 to 0.8 before saturation) and the opacity of the cloud still
visible through any layers in front of it. Seen from below, the edges
of the cloud keep their warmth. The widening starts at eye level and
grows smoothly to its full weight 650 m below the horizontal through
the eye. Use the mean distance to the cloud along the ray for that drop.
Blue shadows keep the usual range. At sunset the saturation is gone
and with it the law's effect.

The meter estimates the weight from the finished colour as before.
It cannot recover how much of a pixel came from low cloud.

## The hero's mean over frames

One frame of the hero is noisy: each frame shifts the rays within the
pixel (`uJitter`, Halton (2, 3)) and the samples through the clouds
(`uPass`). The picture is the mean of many frames. `makeSky` keeps three
textures for it, each with a second texture beside it (`aux`):

- `light`: the first stage of the clouds' light (`lightMap`), drawn by
  the low clouds' pass (`CLOUD_PASS`) with `uStage` 0 at half the width
  and height into one of the four layers of a texture of RGBA32UI on
  unit 18 (seven half floats), before the frame (see Low clouds);
- `passes` (`passTarget`): the cirrus's pass and the low clouds' (`fs`
  with `CIRRUS_PASS` and `CLOUD_PASS`), the two layers of a texture of
  RGBA32UI on unit 16 and of their depths (32-bit floats) on unit 17, of
  the frame's size, drawn before it and read by the scene at its pixel
  (the third layer holds the middle clouds and a fourth holds the aurora
  while it is visible, even without middle clouds);
- `shot`: the new frame, drawn by `fs`: the colour with the level in alpha
  (the sunlight at the eye in the first three pixels, `outColor`), and the distance of what each pixel shows as its depth
  (`gl_FragDepth`, a 32-bit float texture: one target, see the loading);
- two `pictures` that take turns: the one so far is read while the next is
  drawn by `mean`; then `show` copies the new one to the canvas, or
  `enlarge` enlarges it there where the canvas has more pixels (see
  [The drawing size](#the-drawing-size)).

At full scale each frame covers the picture pixel for pixel on High and
Max. Low and Mid draw half the rows and columns. In motion Low, Mid
and High can reduce the frame further (see [The drawing size](#the-drawing-size)).
Their passes and lighting shrink with the frame. The picture keeps its
grid. `mean`, compiled with `UPSCALE` on these three levels, combines
the rays where they fell.

**Storage.** Half floats (RGBA16F) where the GPU can draw to them
(`EXT_color_buffer_half_float` or `EXT_color_buffer_float`, and the
framebuffer is complete), else RGBA8. Values are kept in steps of
`1 / uSteps` (2048 or 255), rounded up or down at random each frame, so
that the mean neither bands nor sinks. `show` dithers by one 8-bit step
when the picture is in half floats.

**The distance code** (`distanceCode`, read back by `decode` and
`nearness`): `0.5 + log2(t) / 20`, in 16 bits: the frame's depth holds
them over 65536, the pictures' `aux` over two 8-bit channels; the
sky is infinitely far (code 1, nearness 0). The pixel's distance is that
of the clouds if they hide a tenth of what is behind or give a twentieth
of its light (`C` against `L`, in one band of wavelengths: a wisp in
front of the dark sea), else of the sea, else
infinity; a cirrus sheet counts when it hides the rest, and against the
sky by degrees: by its share of the light (or of what it hides, if more),
from 0.05 to 0.3 (`smoothstep`), the pixel's nearness is that share of the
sheet's, so that it moves with the sheet by that share. Next to the sun,
where the glare is most of the light, it stays nearly put. (Up to issue
#54 it moved with the sheet from a share of 0.1 on: there, the pixels took
their past from where the sheet had been, with the glare of another angle
from the sun, and in flight a dark or bright band with an edge hugged the
glow round the sun.) The rest of such a pixel's light (the sky, the
glare and the sun behind the sheet) stays put but moves with the pixel;
its share, `astray` (1 minus the sheet's share of the light), goes with
the distance, in the fraction of the frame's depth below the next code
(`0.75 / 65536` times the share, kept to 1/256 of a step).

A wisp of middle cloud by the eye can cross many pixels in one frame.
Against the sky, within 300 m, a pixel starts to follow it in earnest
when it hides 15 percent of the sky and moves with it at 50 percent.
Holding the sky still up to that first point drew a sharp arc on a
soft edge in flight. Let the fainter part move a little too. Its share
of the motion grows from zero to 0.08 times the distance in kilometres,
as the fraction hidden goes from zero to 0.15. This leaves the pixel
at least 12.5 km away while the wisp is faint, even when the wisp
itself is only metres away. Following all its motion left dots beside
the cirrus. Take less of the motion where cirrus gives more of the
light. By 1 km the usual rule by light and opacity applies.

Near the sun or moon, a close cloud can hide the disc and give a
bright patch of its own. The peak of the light scattered forwards
follows the direction of the light. Moving it with the cloud drew the
peak out along the flight. Reduce the cloud's share of the motion in
that patch. The effect is strongest within 800 m of the eye and 3.6
degrees of the light, where the cloud hides at least 55 percent of
the sky. It fades to zero by 3.5 km, 16 degrees or 15 percent hidden.

At the centre retain one percent of the motion and let the mean check
the old samples against the new frame (`midAstray`). With no motion
at all, the old light stayed too long as a wisp crossed the disc.
The check falls off as the cube of the strength of the effect.
Applying it across the whole patch brought back grain in the cloud.

A star stays put, and so does a pixel that its light fills: by the
stars' share of the pixel's light (`starL` against `L`), from 0.05 to
0.25, the pixel's nearness falls to none. The cloud in front, which
gives the rest, is soft. (Moved with a thin moonlit sheet by what the
sheet hides, each frame a star took its past from where the sheet had
been: in flight it lost half its light and was drawn out along the
sheet's way.)

**Reprojection** (`whence` in `mean`): each pixel finds where what it shows
now was a frame ago. Clouds and sea have come nearer by the eye's way since
(`uWay`, from the change of `state.drift` and altitude), at the same height
over the curved ground; the sky stays (the air moves with the eye). The
old camera (`uCamPast`) gives the old pixel. If something nearer was there
a frame ago (the ragged edge of a cloud), the pixel reads the past instead
where a thing at that nearer distance, on this pixel's ray now, was a
frame ago. Where that nearer thing is not found there (sea the cloud has
just uncovered, sky beside it), what is read is a stand-in: it is in
doubt (below) as far as a thing at the nearer distance would be. (Taken
whole, a star beside a cloud under the moon was copied a cloud's step
further each frame, and drew a dotted streak in flight.)

**The read** of the past is a Catmull-Rom filter in nine bilinear reads
(Jimenez, 2016), clamped to the four texels around, which also give the
number of frames in the mean (B of `aux`, over 64) and the past distance.
At the levels with `keys` (`high`, `max`; `KEYS` in `mean`) it is Keys'
six-point cubic instead (Keys, 1981), over 6 by 6 texels in 25 bilinear
reads (the two middle texels of each row and column in one), clamped the
same way. In flight every pixel's past is read again each frame, at
another fraction of a pixel, and what one read loses the next loses
again: the mean holds about ten frames, so the finest detail goes through
the filter many times. Measured at 2560 x 1440 over the overcast deck at
6.4 km (61 frames of 33 ms flown, against a still at the place reached,
the part of the still's detail the flight keeps): Catmull-Rom 0.35 for
detail 2.5 to 3.5 pixels across, 0.62 for 3.5 to 5, 0.87 for 5 to 8;
Keys' cubic 0.45, 0.75, 0.92. Both kernels let no wave through stronger
than it came, at any fraction of a pixel. Sharper ones do at some
fractions (Lanczos's of three lobes, by up to 3 %, and Keys' four-point
cubic with -0.75): read frame after frame, those waves grew, and a fine
diagonal hatch covered the clouds in flight.

What is left between a flight and a still at the place reached is noise:
the march's jitter (interleaved gradient noise, shifted each frame) gives
each frame a fine grain, which the mean over many frames at rest
removes, and the mean over about ten in flight only partly. A sharper read
shows more of it; a longer mean in flight (`IN_MOTION`) blurs the detail
more (Catmull-Rom with 25 frames: 0.38 for 3.5 to 5 pixels).

**The draws of a pixel over the frames.** The scene's draws for the mean
(the march's start, the depth of the low clouds' light, the light's and
the sky's directions, the middle clouds' start) are interleaved gradient
noise (`ign`), shifted along the diagonal by 5.588238 pixels a frame
(`uPass`), with an offset of their own for each draw. IGN is a function
of one linear phase across the picture (`dot(p, k)`), and so were all the
draws of a pixel over the frames, and what their mean missed: the mean
kept a regular lattice of dots 2 to 3 pixels apart (spectral peaks at
IGN's harmonics). It showed on the grey bases of low clouds seen from
below, where the depth of the light's point changes the light most: faint
at rest, plain in flight. So `ign` adds a phase of its own to each pixel
(a hash of the pixel): a pixel steps through the same values over the
frames as before, and its draws stay tied to each other, but what the mean
misses is a different number in each pixel, an irregular grain. Measured
on the overcast deck at 0.3 km looking up 50 degrees at civil twilight
(1280 x 720, 46 frames of 50 ms; the sharpest peak of the luma's spectrum
over periods of 2 to 5 pixels, the `base-lattice-*` entries of
`tools/look.json`): at rest 1092 before, 16 after; flown at 900 km/h 6013
and 21; natural cloud about 15 to 40. The error against the mean of 16
settled stills with independent draws stayed the same (1.41 % of the
luma). Draws that are not tied (a hash for each, or the golden ratio's
and the plastic number's steps for the start and the light's depth, from
a hash of the pixel) left an irregular grain twice as strong (3 %).
The two numbers of a direction (the sky's direction over the hemisphere,
`u1` and `u2`, and the turn of the light's later steps against the
others) must not be tied: the second is drawn by `ign2`, the same noise
from a phase of its own. They were drawn as `ign` of the pixel's
coordinates and of the same swapped (`gl_FragCoord.yx`), whose phases
differ by 0.0613 (x - y): IGN's factor 52.98 turns that into a quarter
of a turn a pixel, and the mean kept diagonal stripes 4 pixels apart on
the low clouds where the scene works their light out itself (strongest
under a middle layer: `weather=altostratus` at 0.3 km looking up, the
sharpest peak over periods of 2 to 5 pixels 188 before, 14 after; 553
and 20 with the first stage's light map left out).

**The neighbourhood check.** If the past was nearer or further by enough to
slip a fraction of a pixel (`doubt`, from the parallax), it counts only as
far as it fits the 3 by 3 neighbourhood of the new frame (clamped to its
minimum and maximum). A past that had to change much was something else:
its count drops to 1. The same check holds the light that stays put in a
pixel that moves: the past is in doubt as far as `astray` times the
pixel's own parallax slips, from 0.02 pixels a frame on (fully from
0.06): the mean in flight holds some ten frames, so a slip of 0.1 a frame
smears that light over a pixel. (From 0.1 on, as for things at other
distances, a star behind a moonlit sheet, which gives most of the light
round the star, was drawn out along the sheet's way.) Under a thin sheet near the eye (just below
its base at 12.2 km), the pixels round the sun move with the sheet by
their share, pixels a frame, while the glare and the sun's disc stay.
Without the check they took their past from where the sheet had been: in
flight the disc drew a streak and the glow banded copies of its edge,
longer as frames grew slower.

**The picture's distance** (R, G of the picture's `aux`): the nearer of
the new frame's distance and a mean of the past one and the new one, with
the new one weighed as the new frame's colour is (without a past, the
new frame's distance). So after a miss a
cloud's distance fades only as fast as its light does. While the picture
holds a near cloud's light, the pixel moves with that cloud; once the
cloud has gone, the neighbourhood check lets its light go. If the
distance went back to the sea sooner, the light would stay on the sea
and trail behind a near cloud in flight, in streaks.

**Newly visible strips.** In a close cloud many pixels move by much the
same amount. A sharp change from no history at the edge to a full sample
just inside left a band on every strip that came into view. For a pixel
whose previous position is inside the picture, follow the same step back
towards the edge. The count from the past rises smoothly from zero at
that edge to its usual value 1.5 steps in. Use the first edge reached on
either axis. The correction fades in over 2 to 8 pixels of parallax and
from 300 to 120 m in inverse distance. It leaves a still view alone.

**A frame smaller than the picture.** The camera measures both axes
in units of the height. `frameSize` rounds the number of rows and
takes just enough columns to cover the picture at that scale.
`mean` lines up the centres of the frame and the picture. It maps
the distance from the centre along either axis by the ratio of their
heights. Stretching the frame to fit the width would move stars near
the sides whenever rounding changed the aspect ratio, for instance
as a turn came to a stop.

At full size on High each pixel gets one ray with weight 1. `mean`
gets a zero offset. For a smaller frame the renderer passes the shift
of the rays within their pixels as `uJitter`, in frame pixels.

At rest (`uTrust` 63) each picture pixel takes the nearest ray with
weight `exp(-2 d²)`, where `d` is the distance to the centre in picture
pixels. This gives weight 1 at the centre and 0.13 one pixel away.
The blue channel of `aux` stores the sum of the weights. Random
rounding to 8 bits lets even small weights count. With half the
rows and columns, about four times as many frames give the same
coverage as at full size.

In flight (`uTrust` below 63) moving clouds showed a fine grid. Pixels
at the same offset from a ray picked up the same noise together.
For rays that meet ground or cloud, sample the new frame with the
GPU's bilinear filter, accounting for `uJitter`. Give the result
weight 0.5 on Low and Mid, 1 on High. The past can count for
`(IN_MOTION - 1) * frame`, or 4.5 on Low and Mid and 9 on High.

In open sky (distance code 65535) the view turns without parallax.
Filtering the frame spread each star over more pixels and lost
faint ones. Once `uTrust` exceeds 1, keep the nearest ray with its
own weight. The level in the alpha channel still uses the bilinear
filter. A pixel with no past also starts with a filtered colour.

On **High** the past already gets the sharper Keys filter. A ray
can land on the shoulder of a star even when the picture pixel spans
its centre. To estimate the difference, project both places into the
previous picture. Read its light with the same bilinear filter at the
pixel centre (`B`, from the four neighbours already in hand) and at
the ray (`S`). Before taking the mean, adjust the new sample by

    4 max(f.x (1 − f.x), f.y (1 − f.y)) (B − S)

Here `f` is the fractional pixel offset of the projected centre. A
bilinear read mixes two neighbours with variance `f (1 − f)` per axis.
This gives a weight from zero when the grids line up to one when
either axis is half a pixel out. This estimate uses the old gradient
once, without feeding the Keys filter's extra contrast back into it.
Clamp the result to the range of the four neighbours and the sample
itself. Skip the adjustment on a doubtful match, a ray led by a
nearer object or a sample outside the past view. It takes more than
one frame of history to apply it.

A smaller frame also brings fewer rays close to each picture pixel.
In the moving open sky cap the weight of the past at `uTrust` times
the ratio of frame to picture heights. This lets the peaks follow a
turn. At the lowest scales the small number of samples still makes
the peaks fluctuate.

On **Low and Mid**, the four texels for the clamp give the bilinear
value `B`. Add `a (C - B)` to the Catmull-Rom value `C`, then clamp
as before. With `a` fixed at 1/3 some waves could grow when the new
ray had little weight. Use
`a = min(1/3, 2 w)`, where `w` is that ray's weight.

For a uniform shift and weight, before the clamp, a wave of angular
frequency `k` at a fraction `f` of a pixel has `C = B (1 + u)` in one
dimension, where `u = f (1 - f) (1 - cos k)` and `|B| = sqrt(1 - 2 u)`.
For a given sum of the two axes' `u`, the gain is largest when they are
equal, say `t`. It is then `1 + 2 a t - (1 + a) (3 t² + 2 t³)`, at most
`1 + a² / (3 (1 + a))`. Since `a ≤ 2 w` and `a ≤ 1/3`, the extra gain is
at most `w / 6`. The mean multiplies the old picture by at most
`4.5 / (4.5 + w)`, so the combined gain stays below one. This checks a uniform shift.
The jitter, the turning view and cloud edges still need a flight test.

The `doubt` check reads the frame's 3 by 3
round the nearest ray.

A frame of a third or two fifths of the picture per side left a grid on
clouds at rest as well (its pixels fall on the picture's in a pattern that
repeats every few pixels); half, a whole number of the picture's pixels to
each of the frame's, does not.

**The weights.** A ray of weight `w` takes `w / (n + w)` of the mean.
The past counts for `n`, at most `uTrust`. The table gives the weights
for a full-size frame (`w = 1`).

| Situation | `uTrust` | New frame weighs |
|---|---|---|
| First frame, canvas resized, or a jump of more than 1 km | 0 | 1 |
| The light changed (`look`: time, date, moon, haze, wind, cirrus, altitude, cloud, the middle clouds), for `RELIGHT` + 1 = 7 frames. A climb in flight is motion, not a change: the past is moved along (`uWay.y`); a jump of the altitude in flight (the slider, the field) of more than `CLIMB_STEP` = 50 m beside the flight's own climb (`state.climbed`, which `fly` adds to) is a change; a smaller one (a slider step of 20 m below 13 km, under 50 m up to some 18 km) is moved along as a climb. (Before, any change of more than 50 m a frame was one: a climb of 15 degrees passes that from 6955 km/h on in frames of 0.1 s, and every frame of it was drawn anew) | 1 | 1/2 |
| The view moves, the aircraft flies, or the exposure moves | `IN_MOTION - 1` = 9 | 1/10 |
| A frame of flight goes further than `wayHeld` (`WAY_HELD`, 83 m: 3000 km/h for the longest frame, 0.1 s, so never up to 3000 km/h; times the square of the eye's height over 13 km, the highest tops, over `WAY_NEAR` = 27 km, from 40 km up: the depths within a pixel part by the way over their distance squared, 17 km from 400 km) | 9 times `wayHeld` over the way of the frame (5.4 at 30 000 km/h in frames of 16 ms, 2.7 in frames of 33 ms) | more |
| At rest | 63 | 1/(n + 1): the plain mean |

The frames are tone-mapped before they join the mean, so a frame drawn
at another exposure would linger in it. While the exposure moves, the
mean therefore weighs the frames as in motion: the picture lags the
exposure by a few frames, and once the exposure stops, the plain mean
takes over.

**When drawing stops.** At rest (speed 0, no drag), the renderer counts
the frames since the last change or the last move of the exposure
(`calm`) and stops once it reaches `SETTLE + RELIGHT` = 38: 39 frames in
all after the last change, if the exposure does not move. On Low and
Mid, `SETTLE` is divided by the ratio of frame to picture pixels at rest
(`settleFrames`: 128 at half size, 135 frames in all). While the
aircraft flies, it never stops. Playing at real time, each step of 10 s
starts the count again (see [Playing](#from-the-address-bar-to-the-first-frame)).
A still picture for testing therefore needs `speed=0`, and from page load
about 48 frames: the first frame is only metered, and the next ones may
start the mean again (a restart if the drawing size grows).

## The drawing size

`fit()` sizes the picture (`drawnSize`): the canvas's CSS size times the device
pixel ratio (at most the quality level's `dpr`, 2 at `max`), but no more
pixels than the resolution choice (`#pixels`, `HERO_PIXELS`) allows: Full HD
(1920 x 1080 pixels' worth), WQHD (2560 x 1440, the default) or 4K
(3840 x 2160), at `max`; at the other levels, the level's share of it:
the level's `pixels` are its limit at WQHD, and the other choices scale
them (at `high`, Full HD's worth at WQHD; 0.56 of it at Full HD; 2.25
times at 4K). (Until issue #269 the level's `pixels` stood alone and the
smaller of the two won: at `low`, `mid` and `high` they were under every
choice, and the choice changed nothing.) It comes from `?pixels=`, else from
`localStorage` (`sky.pixels`, written when the choice changes), else WQHD.

**The canvas's own size** (`shownSize`). At `low` and `mid` the canvas is
as large as the picture, and where the screen has more pixels the browser
stretches it, with its plain (bilinear) filter. At `high` and `max`
(`enlarge`) the canvas takes the device pixels it covers (as the browser
counts them, `devicePixelContentBoxSize` of a `ResizeObserver`, else its
CSS size times the ratio; at most `SHOWN_MAX`, 5120 x 2880), and the page
enlarges the picture to them itself, in two passes of the shader
`enlarge` at the canvas's size, after AMD's FidelityFX Super Resolution 1
(MIT, see `THIRD_PARTY_NOTICES.md`):

- the edge-adaptive enlargement (EASU): twelve texels round each point, a
  kernel of Lanczos 2 stretched along the edge they show and narrowed
  across it, and the result held within the four nearest texels (no
  ringing), into a texture of the canvas's size (`E.big`, half floats
  where the picture is, else 8 bits);
- the contrast-adaptive sharpening (RCAS) at `SHARP`, less where a pixel
  stands alone against its four neighbours (noise, a star), then the
  dither, at the canvas's pixels.

The picture already has its exposure and tone curve. The same passes
enlarge it to the canvas when the frame shrinks in motion. Where the
canvas and the picture have the same size, `show` simply copies it.
At a device pixel ratio of 1, within the drawing limit, the captures
match those with `enlarge` turned off.

The sharpening is for a still picture: while the view moves it is off,
and once it stops it comes in as the picture settles (`still`, over
`settleFrames`). Sharpened in flight, the noise of the moving picture
crossed it in fine hatching that changed from frame to frame. The
enlargement alone stays on in flight.

Measured in November 2026 (issue #80) in a window of 2560 x 1318 CSS
pixels at a ratio of 1.5 (3840 x 1977 device pixels) with the WQHD limit
(a picture of 2676 x 1378, enlarged 1.43 times), against the picture
drawn at 3840 x 1977 (`pixels=4k`), in six still views (the overcast deck
at 6.4 km, the low sun over the sea, thick cirrus, a moonless night, a
full moon, clouds near at 3 km):

| Way to the screen | Error, RMS (8-bit levels) | High frequencies (of the drawn picture's) |
|---|---|---|
| the browser's stretch | 0.84 to 4.51 | 0.20 to 0.41 |
| the enlargement alone | 0.59 to 4.56 | 0.34 to 0.87 |
| the enlargement and the sharpening | 0.62 to 4.81 | 0.55 to 1.14 |

(High frequencies: the mean square of the Laplacian of the luma.) Most of
the error is detail that the larger picture draws and the smaller one
does not (the deck's fine texture), which no enlargement brings back.
Catmull-Rom (and Lanczos 2, tried on the deck) came between the stretch
and the enlargement.
Stars stay round, without dark rings; the horizon, the moon and the sun's
glare get no halo. At `low` on a phone's screen the same passes made the
grid of the half-size frames plainer, so `low` and `mid` keep the
browser's stretch.

**Dynamic resolution.** The renderer adjusts the number of samples
while the view moves or the light changes, and for 150 ms afterwards.
It draws a frame at `scale` times the level's usual size (`frame`
times the drawn size). Low, Mid and High keep the accumulated picture
at the drawn size throughout. A turn keeps the same grid for the past
even when successive frames sample at different scales.

Allocate the frame, passes and lighting at full scale, draw into the
lower left and give `mean` the active area (`uFrameRes`). Reallocating
on each change of scale cost up to 100 ms in framebuffer checks on a
phone. A fixed grid also avoids stretching a changing picture to the
canvas. On High that stretch softened points such as stars a second
time after filtering in flight.

The wall clock measures frames that follow one another: two measures in a
row slower than `SCALE_SLOW` (40 ms) shrink `scale` (by
`sqrt(SCALE_AIM / ms)`, with `SCALE_AIM` = 30, down to the level's
`minScale`, else `MIN_SCALE` = 0.35). A measure grows it while frames that
much larger would take at most `SCALE_ROOM` (36 ms): their time times the
growth's square (the pixels' share of a frame's time is at most all of
it), so by `sqrt(SCALE_ROOM / ms)`, at most `SCALE_GROW` (1.12) and up to
1, and only by 1 % or more. Within `SCALE_GROW` of full size it grows to
full size if frames there would take under `SCALE_FULL` (37 ms). Frames
of 37 to 40 ms at full size may therefore keep the frame at 0.95 to 0.99
of its usual width (simulated with 2 ms of noise in each
frame: up to 38.5 ms the noise lets it reach full size, at 39 ms it stays
at 0.98).
A larger `SCALE_FULL` took the frame to full size there too, but frames
then near 40 ms crossed it now and then by their noise, and it shrank to
0.86 (5 times in 10 minutes at 39 ms, simulated).

If the second of two slow measures comes within `SCALE_SOON` (3)
measures of a growth (the growth's own measure not counted), that size
was too large (`tooLarge`). The frame goes straight back to
`SCALE_BELOW` (0.92) of it, or to its size before the growth if that was
smaller, and grows no further than that (`ceiling`) for `hold` ms. The
hold starts at `SCALE_HOLD` (30 s) and doubles at each such failure, up
to `SCALE_HOLD_MAX` (4 minutes); it is `SCALE_HOLD` again once a growth
to the size that was too large holds for `SCALE_SOON` measures, or once
a measure under the ceiling says frames at the ceiling would take at most
`SCALE_ROOM` (the load has fallen: the ceiling is lifted then). Slow
frames at a size held for longer (a slider moved, the depth maps drawn
again) set no ceiling, and shrink the frame as above.

Until issue #80 it grew only under 24 ms a frame, and frames of 24 to 40
ms (30 frames a second) kept a picture that a few slow frames had shrunk
small for good. A rule that grew it whenever the larger frames were
expected under 40 ms still did not grow it at 33 ms (33 times 1.12
squared is 41), and where frames took about 40 ms it went up and down
every few seconds. The next one, with the room and a ceiling, shrank
a size too large by `sqrt(SCALE_AIM / ms)` like any slow one: from 0.98
of the width with frames of 50 ms to 0.765 (the `res` check below), far
below the ceiling, and grew back over some 2 s at each try; and a failure at full size set no ceiling at all (its
ceiling of 1 read as none). The
`res` check drives frame times that follow the pixels drawn (`a`, their
share of the canvas's) at `high`, 1280 x 720, after 16 frames of 60 ms.
At `41 a` ms (with 2 ms of noise, 900 frames) the frame grows three
times to 0.95 of the width and stays (the first rule: back to full size,
then 11 changes of size after frame 300, four shrinks to as little as
0.85). On a screen of 60 Hz with a GPU time of `35 a` ms (110 s), it
grows to full size, where frames take 50 ms, goes back to 0.92, and tries
again after 30 s and after 60 more: shrinks at 36.5 and 98.0 s, never
under 0.92 of the width. Over 10 minutes (simulated, the same rule): with
a GPU time of 35 ms at full size, 13 changes of size after the first
10 s, four of them tries at full size that fail (at about 40, 105, 227
and 468 s), never under 0.90; at 25 ms, full size from 3.4 s on and no
change after. When High returns to full rows at rest, cloud detail
and sea reflections sharpen quickly if the smaller past counts as one
frame. The renderer detects this from successive frame heights.
`?res=` fixes `scale` in motion for tests.

On Max (`minScale` 1), automatic scaling leaves the frame and picture
at full size. A test that sets a smaller scale reduces both. Until
issue #80 the picture could shrink on Max too. In flight it
could stay small: frames between 24 and 40 ms neither shrink nor grow
it, so a second of slow frames (a slider moved, the depth maps drawn
again) took it down, and at 30 frames a second it never grew back. On
Direct3D 11 at 2560 x 1440 a frame of the overcast deck takes about 28 ms
by the wall clock (headless), in that band. Measured on the fake clock:
16 frames of 60 ms in flight, then 61 of 33 ms, left the picture at 1547 x
870 of 2560 x 1440, stretched to the canvas: of the still's detail 3.5 to
5 pixels across it kept 0.03, of 5 to 8 pixels 0.21 (at full size, 0.75
and 0.92). The levels below still shrink, and grow back as above.

## Quality levels

The page draws at one of four levels: `low`, `mid`, `high` and `max`.
`max` is the picture as it was before there were levels (but for the air,
read from a table: see [The air](#the-air)); each lower one
draws fewer pixels, bakes smaller textures and takes fewer samples. One
table in the JS, `QUALITY`, sets everything a level changes; nothing else
asks which level it is.

| | `low` | `mid` | `high` | `max` |
|---|---|---|---|---|
| `pixels` | 300,000 | 900,000 | 1920 x 1080 | no limit |
| `dpr` | 1 | 1.5 | 2 | 2 |
| `frame` | 0.5 | 0.5 | 1 | 1 |
| `minScale` | 0.35 | 0.35 | 0.35 | 1 |
| `keys` | no | no | yes | yes |
| `airLut` | 64 x 48, 16 | none (march) | 128 x 128, 64 | 128 x 128, 64 |
| `Q_LUT_SHADE` | 4 | | 16 | 16 |
| `meterMs`, `stale` | 200, 1 | 100, 0.5 | 100, 0.5 | 100, 0.5 |
| `pass`, `ciPass` | 1, 2 | 1, 1 | 1, 1 | 1, 1 |
| `body` | 128 | 128 | 256 | 256 |
| `ice` | 1024 | 2048 | 4096 | 4096 |
| `rolls` | 512 | 512 | 1024 | 1024 |
| `shadow`, `column` | 256, 128 | 512, 256 | 1024, 512 | 1024, 512 |
| `warped` | 1024 | 1024 | 2048 | 2048 |
| `Q_NV`, `Q_NSHADE`, `Q_NFAR` | 6, 3, 6 | 12, 5, 10 | 20, 8, 16 | 20, 8, 16 |
| `Q_MARCH` | 4 | 3 | 1.2 | 1 |
| `Q_SHAFTS` | 1 | 6 | 12 | 16 |
| `Q_SHADOW_TAPS` | 2 | 4 | 6 | 8 |
| `Q_CI_STEPS` | 0 | 6 | 10 | 12 |
| `Q_SKY_NS` | 3 | 5 | 8 | 8 |
| `Q_LITE` | 1 | 0 | 0 | 0 |
| `Q_MICRO`, `Q_FIBRES`, `Q_SPARKLE`, `Q_CI_SHADE` | 0 | 1 | 1 | 1 |
| `Q_GOLD` | 1 | 1 | 0 | 0 |
| `Q_GAP` | 1 | 0 | 1 | 1 |
| `Q_WARP_MIP` | 2 | 2 | 1 | 1 |
| `cost` | 1 | 1.4 | 7 | 7.3 |
| GPU memory, a phone of 411 x 781 CSS pixels at DPR 2.63 (`?stats`, measured) | 83 MB | 137 MB | 455 MB (as `max`'s) | 455 MB |

- `pixels` and `dpr` cap the canvas (`fit`, see [The drawing size](#the-drawing-size)):
  at most that many pixels at the panel's resolution WQHD (`#pixels`, which
  scales them, and caps `max`), and at most that many per CSS pixel. The
  browser stretches a smaller canvas to the screen.
- `frame` gives the fraction of the picture's width and height to draw
  at full scale. `mean` joins each ray where it fell (see
  [the mean over frames](#the-heros-mean-over-frames)). On Low and Mid
  a quarter of the pixels per frame gives a sharp picture at rest. In flight the picture is
  softer, about as sharp as the frame. The shaders read the detail of the
  clouds, the sea and the cirrus for the picture's pixels, not the
  frame's (`Q_FRAME` in `fs`, the size of a pixel times it): read for the
  frame's larger pixels, through coarser levels of the textures, the
  clouds stayed as soft at rest as a picture of the frame's size.
- `minScale`: the smallest drawing scale while the view moves (see
  [The drawing size](#the-drawing-size)); `MIN_SCALE` where not given. At
  `max` the value is 1, so the frame stays at full size in flight.
- `keys`: `mean` reads the past through Keys' six-point cubic (`KEYS`)
  instead of Catmull-Rom: sharper in flight, for 25 bilinear reads a pixel
  instead of nine (see [the mean over frames](#the-heros-mean-over-frames)).
- (At every level, the exposure meter's read in flight (see
  [Exposure](#exposure-and-the-tone-curve)) goes into a buffer of the GPU's
  (`PIXEL_PACK_BUFFER`), taken once a fence says it has arrived. A plain
  `readPixels` makes the browser wait until the GPU has done all that it
  was given, and a phone's GPU, busy for tens of ms a frame, then stands
  idle while the next frame is made, every 100 ms. Taking the buffer
  still waits for the GPU process: Chrome 156 keeps no copy of it ahead
  of the read (it warns that it dropped one), and on the test machine
  each read held the script 4 to 5 ms, up to 110 ms, with the fence
  passed and even with a new buffer each time. On a phone those reads
  were most of the script's time (8 ms a frame), and a frame that waited
  missed its turn. So the meter waits between reads 20 times as long as
  the last read took (`METER_SHARE`, 5 %), at least `meterMs` and at most
  `METER_SLOW` (1 s). `high` and `max` kept the plain read until issue
  #80: on Direct3D 11 (Windows Chrome, headless, RTX 3090) with the
  overcast deck at 2654 x 1280, flying, three runs each, it held the
  script 12 to 20 ms a frame on average (`read` in `?stats`), and the
  page drew 36.3 to 39.1 frames a second, with a tenth of the gaps
  between frames 50 to 67 ms long; read through the buffer, 1 to 2 ms,
  39.3 to 40.2 frames a second, and 33 to 50 ms. Each read still waits
  there while the GPU is busy (23 to 29 ms), so the meter is read about
  every 0.4 s at that size; the exposure in flight stays as steady (the
  `flight` check: 0.0002 stops over the last 20 frames at cruise). At
  1898 x 982, under 16.7 ms a frame, the frame rate did not change.)
- `meterMs`, `stale` (`low`: 200 ms and 1 km; else `METER_MS`, 100 ms,
  and `SHADOW_STALE`, 0.5 km): how often the meter is read, and how far
  the aircraft flies before a layer of a depth map is drawn again (see
  [The clouds' shadow](#the-clouds-shadow)): work a frame does now and
  then, which a slow GPU feels as a long frame.
- `ice`, `shadow` and `column` are the sides of the cirrus's ice (`uIce`,
  and with it `uIceWay`) and of the clouds' depth maps
  (`uShadow`, `uColumn`) (see [Textures made at start](#textures-made-at-start)).
  A renderer without a GPU still takes the smaller ice whatever
  the level, and no texture is larger than `MAX_TEXTURE_SIZE`.
- `rolls`: the side of the map of the middle clouds' rolls (see
  [Middle clouds](#middle-clouds)); 256 on a renderer without a GPU.
- `pass`: the passes before the scene (the low clouds' and the cirrus's)
  draw one pixel for `pass` by `pass` of the frame's, and the scene reads
  the nearest (`Q_PASS` in `fs`, set from it). The first stage of the
  clouds' light is a quarter of the passes' pixels, as always. `ciPass`
  (`Q_CI_PASS`, if larger than `pass`): the cirrus's pass alone, coarser
  still. Its rays cross their pixels at a jitter of their own
  (`uPassJitter`, Halton (5, 7); `Q_CI_JITTER`), and the scene reads the ray
  that fell nearest its own: with the frame's jitter, a ray stayed in the
  same square of the frame's pixels, and the cirrus came out in stairs.
  (The low clouds' pass drawn so, at half the frame per side, took a
  third of the GPU's time off `low` but came out blurred at rest and in
  blotches in flight: it stays at the frame's size.)
- `fs` holds defines put before `fs` (all six of its programs). At the top
  of `fs`, each `Q_` define has `max`'s value unless it is given: `Q_NV`,
  `Q_NSHADE`, `Q_NFAR` (the air's samples along a view ray), `Q_MARCH`
  (the low clouds' steps, times their length: `DS_MIN`, `DS_NEAR`,
  `DS_REL`, and `CLOUD_STEPS` divided by it), `Q_SHAFTS` (the clouds'
  shadow in the air), `Q_SHADOW_TAPS` (the soft edge of the shadow on the
  sea; half as many reads, `LIGHT_TAPS`, for the light that comes down
  around it), `Q_CI_STEPS` (the cirrus's march near the eye; 0: no march, every
  ray reads each deck flat, as rays farther off do), `Q_WARP_MIP`
  (the level of the moved map's texels, 2 for 1024), `Q_SKY_NS` (the
  air's samples of the sky that the sea mirrors, `skyAt`), `Q_LITE` (the first stage of the clouds' light reads the sky one
  way and the column once, as the second does), and three that leave out
  what a small picture does not show: `Q_MICRO` (the billows finer than
  the fine noise, near the eye), `Q_FIBRES` (the cirrus's fibres: `ciFibre`
  gives none) and `Q_SPARKLE` (the sea's glitter at night is its mean, not
  separate sparkles), and `Q_CI_SHADE` (0: the cirrus casts no shadow on
  the low clouds and the sea and does not dim the glare: the scene then
  holds no copy of the cirrus's code), and `Q_AIR_LUT` (1: the scene
  reads the air from a table, see [The air](#the-air); set from the
  level's `airLut`, with the table's sizes `Q_LUT_AZ`, `Q_LUT_EL` and
  `Q_LUT_S`, where the GPU can draw half floats: else every level marches),
  `Q_LUT_SHADE` (the pieces of the air below the tops that take the
  clouds' shadow, with the table), and `Q_GOLD` (1:
  the jitters of the low clouds' march, of the point where their light is
  worked out and of the shafts step by the golden ratio and the plastic
  number each frame; IGN shifted along the diagonal, as at `max`, runs
  through its values unevenly at each pixel, and with `low`'s long steps
  the light's point stayed in the mean at rest as a fine diagonal hatch
  over the bases of clouds overhead), and `Q_GAP` (1: the second stage of
  the low clouds ends a ray past the clouds that the first stage's rays
  round it met, where one of them met none; see [Low clouds](#low-clouds)). The programs of `low` are smaller
  for them: 299 kB of translated GLSL for the six of `fs` against 360 kB
  at `max` (the scene 112 against 152 kB, the cirrus's pass 48 against 64).
  Cuts tried with `?stats=bench3` on a phone and left out, as they saved
  nothing within its noise: the air's light leaning no way, fewer swells,
  fewer heights in the sea's mirror, no fine noise in the clouds' light,
  the clouds' fine noise only within 3 or 6 km, and the march ending at 5 %
  let through instead of 1 %.
- `cost` is the GPU time of a frame for a canvas of as many pixels,
  relative to `low`'s, from measures on one GPU (see [development.md](development.md#gpu-time)):
  the automatic choice takes the ratio of two levels from it.

A level is made by `makeSky` as a whole: its programs, its textures, its
targets. With `WEBGL_lose_context`, the page loses a live context on purpose
to free the old level's resources, then waits up to 10 s for it to be
restored. Without the extension, a live context is reused. The page runs
`makeSky` again. Meanwhile the loading state shows, as at the start (the
`.shown` class goes, `data-sky` is `loading`), and the sound is silent
(see [Sound](#sound)). A context lost for real
(`webglcontextlost`) can be restored because the event handler calls
`preventDefault()`. If it is already lost, `freshContext` waits for that
restoration directly. The timeout ends the attempt and offers a reload.

**Which level.** The address (`?quality=`) wins, then the panel's last
choice (`sky.quality` in `localStorage`), else the level is chosen for
the device (`auto`). The panel's select then reads "Auto (Low)" and so
on. Once a context exists, `makeSky` asks for the level (its option
`level`), so that the first guess can read the GPU's name:

- The level this device reached on its last visit (`sky.qualityAuto`),
  if there is one.
- Else a guess (`guess`): `low` on a renderer without a GPU (SwiftShader,
  llvmpipe, Microsoft's Basic Render Driver), on a phone or tablet (the
  user agent says mobile, or the pointer is coarse and the screen under
  900 CSS pixels on its short side), without half floats to draw into
  (`EXT_color_buffer_float` or `EXT_color_buffer_half_float`), or with
  `MAX_TEXTURE_SIZE` under 8192. Else by the GPU's name
  (`WEBGL_debug_renderer_info`): `max` for the strongest desktop GPUs
  (GeForce RTX x080 and x090 of the 30, 40 and 50 series, x070 of the
  40 and 50, Radeon RX 6800 and up, Apple M Max and Ultra), `high` for other
  dedicated GPUs, `mid` for the rest (integrated GPUs, and browsers that
  do not give the name). With `deviceMemory` or `hardwareConcurrency` at
  4 or less, at most `mid`.
- Never above the ceiling (`sky.qualityAuto`): a level it once stepped
  down from. On a phone or tablet the ceiling is `mid`: a phone starts at
  `low` (or at the level it reached last time, `mid` at most) and never
  goes higher than `mid`.

Then it measures. `render` passes the wall-clock time of each frame that
follows another and its drawing scale to `timed`, and, where the GPU can
tell it (`EXT_disjoint_timer_query_webgl2`), the GPU's time of each frame
drawn to `gpuTimed` (one query round the whole frame, read a few frames
later, when the GPU has it: the read does not wait). After the first
picture, `AUTO_WAIT` (2 s) is let go by; then windows of at least
`AUTO_SPAN` (3 s) and 20 frames:

- A window drawn at under `AUTO_SMALL` (0.6) of the size per side, on the
  mean, steps down: the dynamic resolution had to draw under a third of
  the pixels to keep 25 frames a second. Where the GPU tells its times (20
  of them or more in the window), only if the GPU is busy: its time a
  frame, divided by the square of the scale, at least `AUTO_FAST` (30 ms).
  Frames slowed by something else (a busy CPU, a throttled window) are no
  reason to draw less, and a level stepped down from is not tried again. The level stepped down from
  becomes the ceiling, and no step up follows in this visit.
  At `max`, which keeps its size, the size its frames would have shrunk
  it to counts instead (`sqrt(SCALE_AIM / ms)`): under `AUTO_SMALL`,
  frames over 83 ms on the mean.
- A window drawn at full size throughout steps up if the level above
  would have time to spare, by its `work` (its `cost` times its canvas's
  pixels) over this level's: with the GPU's times (20 of them or more in
  the window), if its frames would take under `AUTO_GPU` (12 ms) of the
  GPU's; else by the wall clock, under `AUTO_FAST` (30 ms). The wall
  clock cannot tell how much of a frame is left: on a 60 Hz screen a
  frame is never shorter than 16.7 ms, so without the GPU's times the
  step up needs a faster screen, and the guess decides the level.
- At most `AUTO_STEPS` (3) steps a visit. The level reached and the
  ceiling are kept (`sky.qualityAuto`) for the next visit. Choosing Auto
  in the panel forgets both.

**When a level fails.** A program that does not compile or link (the
message names it: `fs (CLOUD_PASS) did not link: …`), a context lost
during the loading (the message says what the loading was doing), a
target the GPU cannot draw into (`complete`: the framebuffer's status),
or an error while drawing: the page makes the level below, and the
automatic choice takes it as its ceiling. When `low` fails too, or the
browser has no WebGL2, the loading state stays with the failure's text
(`TEXT.failed`, or `TEXT.noWebGL`) and under it, in small type, what
failed at each level tried and the GPU's name (`.why`): a phone has no
console to read.

A context lost once the page draws (the GPU process gave up, or reset
the GPU: on a phone, as the targets are made again for full screen) is
not left as a white canvas: the loading state comes back, its text
saying so (`TEXT.lost`), and the level below is made once the browser
gives the context back (after 10 s without it, the failure's text). At
`low`, the first such loss of a visit makes `low` again (`TEXT.lostAgain`):
a phone's GPU process may be reset by something else, and `low` drew
before; the second shows the failure's text.
A level that fails steps the choice down for good: the automatic one
takes the level below as its ceiling; a level chosen in the panel (not
in the address) becomes the level below. And a level that started but
did not last: as a level starts, `sky.qualityTrying` holds it, and
`QUALITY_OK_MS` (10 s) after its first picture it is removed, and so it
is when the visit ends in the usual way (`pagehide`: a reload, another
page, the tab closed, also during the loading). Found at the next visit
(the tab died, or the browser gave up on the page), the page starts a
level lower: the automatic choice takes the level below as its ceiling,
and a level chosen in the panel becomes the level below for that visit.
A level named in the address ignores it.

**What a level costs on a device** (`?stats`, or `?stats=1`). A small
overlay over the top left of the page (`showStats`, every half second),
for a screenshot from a phone, which has no console: the frames a second
over the last `STATS_SPAN` (3 s) and the longest gap between two of them
(or "not drawing" at rest), the GPU's time a frame where the GPU tells it
(the same queries as the automatic choice), the time the page's own
script takes in the renderer a frame, its mean and its longest (a long one
there is the CPU waiting for the GPU, as the meter's read does) and by
part of the frame (`lap` in the renderer: `start` the canvas's size and
the view, `read` the meter's read, `targets` up to the textures, `maps`
the tops, the sky's light and the depth maps, `frame` the passes and the
scene, `mean`, `meter`, `show`; a mean over the last few dozen frames), the draws of the last frame and the pixels they shaded
(`countDraws`, which wraps `drawArrays`, `viewport` and `scissor`), the level
(and "(auto)"), the
canvas's size, the CSS size it fills and the device pixel ratio, how
the picture reaches the screen (`shown`: enlarged by the page, and
stretched by the browser past the canvas, with their ratios), the sizes
of the picture, the frame, the low clouds' pass, the first stage of their
light and the cirrus's pass, the drawing scale, the time from opening the
page to the first picture and when each part of the start ended
(`START_PARTS`, from `mark`: the context, the tables, the last program
compiled, the noise and the weather map, the cirrus, the waves, the first
frame), the GPU memory of the level (its textures,
counted as `makeSky` makes them, by wrapping the calls that allocate and
free them on its context, `countMemory`; and the canvas's own buffers as 12
bytes a pixel), the contexts lost and the levels that failed, and the GPU's
name. With `?stats=bench`, from 3 s after the first picture the drawing
scale is held at 1, 0.71, 0.5 and 0.35 for 4 s each (`BENCH_SCALES`,
`render.pin`), and the frames a second and the script's time of the last
2 s of each are shown: what falls with the scale's square is the cost of
the pixels, what stays is the frame's fixed cost.

With `?stats=bench3`, what each part of the frame costs and what each
candidate cut saves, measured as the first bench does, by the time between
pictures: a phone's GPU gives no timer queries, and it draws a target only
when something needs it, so reads of a pixel round a draw time nothing (a
first try, `bench2`, read 0.9 ms for a frame that took some 56). After the
variants of the programs that it needs are compiled (`render.variants`), the
scale is held at 1 and each configuration of `BENCH3` is drawn in turn:
`BENCH3_SKIP` (0.5 s) let go, then the mean time between pictures over
`BENCH3_MS` (2.5 s). The screen's 60 Hz caps that at 16.7 ms: where "as is" (after a settling
run of it) reads under twice `BENCH3_CAP` (20 ms), the passes and the
scene are drawn K times a frame (2, 4 or 8: `render.bench`,
`benchRepeat`), and every configuration at that K. Each row is measured
right after an "as is" of its own and given against it: a phone grows warm
over the run, and its frames grew 28 % slower between the first row and
the last. The rows: without the low clouds, without the cirrus, without
the first stage of the clouds' light (the last one kept: `benchSkip.light`)
or with it drawn every second frame (`lightOdd`); a variant of the low
clouds' pass reading their detail for the frame's pixels, not the
picture's (`Q_BENCH_CLOUD_LOD`); and of the cirrus's pass reading each deck
once (`Q_BENCH_CI_ONCE`). These variants are compiled only with
`?stats=bench3`. Afterwards the drawing scale is
put back as it was and the overlay's frame rate starts afresh. It prints
its progress ("bench3 4/6: …") and at the end the ms of each row, two to
a line. The steps wait for pictures, not timers (while frames are slow the
timers wait behind them). Without `?stats`, none of this runs (the GPU's times are then asked
only for the automatic choice, not for a level named in the address or
the panel).

## Textures made at start

All are made during the loading, in `makeSky` (the cirrus's four
later if the page starts without cirrus: when cirrus is first shown):

| Texture | Unit | Size and format | Made by | Holds |
|---|---|---|---|---|
| `uMS` | 0 | 512 x 344, RGBA32F, or RGBA16F without float filtering | JS: `buildMultiScatter` (y 0 to 215: 40 wide, and the aerosol's views from x 40 to 279, y 0 to 107), `buildDepths` (y 216 to 343) | The air's tables in one texture (Direct3D 11 gives a program 16): multiple scattering, the sky's light on the clouds and the cirrus, its lean and shape, what the aerosol scatters of it by the view; then the depth to the top of the air (`depthToTop`) |
| `uStars` | 1 | 1024 x 128, RGBA32F, nearest | JS, `buildStars` | Star catalogue |
| `uNoise` | 2 | 128^3, RGBA8, mipmapped, repeating | `noise` shader | R: Perlin-Worley; G, B, A: Worley at 4, 8 and 16 cells per tile (G and B rounded at their points), each with half and a quarter of that size on it. The cirrus's fibres read G, B and A in a plane (see [Cirrus](#cirrus)) |
| `uHeads` | 22 | 128^3, RGBA8, mipmapped, repeating (9.6 MB with its mipmaps) | `noise` shader, each slice with the noise's | The heads of heaps, and (R, G, B) the domes of a sheet's top (see [Low clouds](#low-clouds)): R, G, B, A: heads on jittered lattices of 4, 8, 16 and 32 cells per tile, sheared together (each point kept 0.15 of a cell off the cell's sides; a ball of a radius of 0.4 to 0.64 of a cell, a little flatter than wide; the eight cells round the nearest corner hold every ball that reaches a place). The height of the ball's surface, 0.5 at its rim; where two meet the higher wins |
| `uTower` | 30 | 576 x 96 x 96, R8, three levels, clamped (6 MB) | `noise` shader, a slice of each model with the noise's first 96 slices (128 lobes to a draw, the draws after the first blended by `MAX`) | The towers' models (see [Low clouds](#low-clouds)), six side by side along x, a slice a height: how far inside the model's surface a place is. |
| `uWeather` | 3 | 1024^2 over 256 km, RGBA8, mipmapped, repeating | `noise` shader | The layer of low cloud (see `cloudLayer`). R: its amount; G: its depth; B: gusts on the sea (and the level of the bases); A: where the air rises (towers) |
| `uMonths` | 6 | 192 × 97 × 12, R8, linear, repeats east and in time | `climate.js` | [Monthly total cloud cover](#local-climate), only in the regional pass |
| `uGround` | 22 | 720 × 360, RG8, linear, repeats east | `climate.js` | Land fraction and height, only in the regional pass |
| `uFar` | 12 | `FAR_MAP` = 128^2 over 256 km (with land, level 2 of a 512^2 texture whose level 0 holds the regional amounts), RGBA32F (RGBA16F where the GPU cannot draw or filter full floats, RGBA8 where it draws no half floats), linear, repeating (256 kB) | `far` shader, one draw after the weather map's mipmaps | `far` (see `cloudLayer`): the weather map's levels 5 and 6 in equal parts, texel (i, j) at the place (i, j) / `FAR_MAP`, where both levels have their kinks, so that the filter between texels gives the field the levels give. Its texels are 2 km: the filter steps every 7.8 m (1 / 256 of a texel) and moves the noise by 4 m at most, where a read of the weather map's level 5.5 moved it by up to 25 m every 31 m. A finer map falls out of the GPU's cache and costs frame time (1024^2: 1.04 to 1.08x on Direct3D 11). Half floats come out of the filter rounded to 1 / 2048, which moves the noise by up to 10 m. A: the weather at large (see `bigCloud`), over `BIG_KM` |
| `uWaves` | 4 | 512^2, RGBA8, mipmapped, anisotropic where available | `waves` shader | R, G: wave slopes; B: slope squared; A: streaks |
| `uAirLut` | 29 | `LUT_AZ` x `LUT_EL` x (13 `LUT_N` + 2), RGBA16F, linear: 128 x 128 x 912 (`high`, `max`; 119.5 MB), 64 x 48 x 288 (`low`; 7.1 MB); none at `mid` | `fs` with `AIR_LUT`, straight into its layers, two draws a slice (four where the GPU draws into fewer than seven targets) | The air's light and depth along view rays (see [The air](#the-air)), made again when the light, the air, the height or the clouds change |
| `uIce` | 10 | the level's `ice`: 4096 x 4096 (`low` 1024, `mid` 2048; 1024 x 1024 without a GPU), RGBA8, mipmapped, repeating, anisotropic where available | `ice` shader, in pieces | The ice of the cirrus, four kinds (see [Cirrus](#cirrus)) |
| `uIceWay` | 11 | a quarter of the ice's size, RGBA8, mipmapped, repeating | `ice` shader, from the ice and its age | R, G: the way the ice runs; B, A: the mean age of the ice, with its weight |
| `uCiMap` | 13 | 256^2 over 256 km, RGBA8, mipmapped, repeating | `ice` shader | The cirrus's map: how much for each deck, and of what kinds |
| `uRolls` | 25 | the level's `rolls`: 1024^2 over 128 km (`low`, `mid` 512^2 over 64 km; 256^2 without a GPU), RG16F, mipmapped, repeating; one texel of RG8 where the GPU draws into no half floats | `rolls` shader, 483 draws in batches, only on a page with middle clouds (at start, or when they are first shown) | The middle clouds' rolls (see [Middle clouds](#middle-clouds)). R: the pattern, -1 in a trough to 1 on a crest; G: its envelope |
| `uAerial` | 29 | 2048 × 2048, SRGB8_ALPHA8, 6 mip levels, trilinear, repeating | JS on the first photo upload, only with `aerial=gsi` | Near-ground colour detail in `LAND_PASS` |
| `uParcels` | 2 | 1536 x 1536, RGBA8, mipmapped, repeating | JS, on the first successful land cover upload | Small-scale colour variations for fields and towns |
| `uCover` | 22 | 1024 x 1024 x 4, R8, nearest | JS, from the land cover tiles on the data site | Four water bits and a land use code per texel |
| `uHeight` | 30 | 1112 x 1112 x 16, R16F, bilinear | JS after the first picture, only with elevation | Height in km for the surface pass |
| `uSurface` | 31 | Scene size plus a row when available, RGBA32UI, nearest | `LAND_PASS` before clouds and ground | Depth and material for the scene, depth for the clouds, disc visibility in the extra row |
| `uLand` | 31 | 1112 x 1112 x 40, SRGB8_ALPHA8, mipmapped, trilinear and anisotropic where available, clamped (264 MB with its mipmaps) | JS, from the tiles (`land/`, and the data site for level 2) after the first picture, a tile at a time, only with `?land=1` | The ground's colour and the share of land, three levels of tiles (see [Land](#land-a-probe)) |

Made with the clouds' amount (at the first frame, and again when `cloud`
changes), by `fs` itself compiled with `TOPS_MAP` (`topsProg`):

| Texture | Unit | Size and format | Holds |
|---|---|---|---|
| `uTops` | 23 | 1024^2, RGBA8, nearest | How high the march may meet cloud within 1, 2, 4 and 8 texels (250 m to 2 km), rounded up (see the march) |

The moved maps take a draw each (`uTopsPass` -2 and -1: one target a
draw, as ANGLE on Direct3D 11 compiles a program again for a draw into
two). `uTops` takes two draws: the tops over each texel (into a first texture,
on unit 24 only while the second draw reads it), then the highest round
each. Each texture a draw writes is off its unit while the draw runs:
WebGL refuses a draw whose program could read its own target. The four
draws take under 1 ms of the GPU (0.07 ms for the moved maps, about 0.4
ms each for the tops; measured drawing them every frame), which a moving
slider pays on each frame, as it pays the shadow map.

Units 6 to 9 hold the frame and the picture so far for `mean`; `show`,
`enlarge` and `meter` read unit 6. For `dazzle`, unit 6 holds the picture
and unit 7 the frame. Unit 15 holds the ice's age while the cirrus's
textures are built. Units 19, 21 and 26 hold the stages of the rolls' map
while it is grown (R16F), unit 28 their Laplacian and unit 5 what steers
it (RGBA16F): 17 MB at 1024 texels square, freed when the map is made. Units 16 and 17 hold the passes before the scene
(the cirrus, low clouds and middle layer, with their depths), unit 18 the first
stage of the clouds' light (see Low clouds). Units 14 and 20 hold the clouds' depth
maps (`uShadow`, `SHADOW` texels square, and `uColumn`, `COLUMN`; arrays
of four layers, RGBA16F or RGBA8, linear: 33.6 and 8.4 MB in half
floats), drawn while the page runs (see [The clouds' shadow](#the-clouds-shadow)). Unit
27 holds the sky's light on the clouds (`uSkyLight`, 16 x 3, RGBA16F or
RGBA8 at a quarter, linear), drawn by `fs` (`SKY_LIGHT`) before a frame
whose sun or haze has changed (see Low clouds); it too is off its unit
while the draw writes it.

The weather map draws, on 256 km, the layer of low cloud: its amount (R:
systems of some 80 km, open cells of 30 km with cloud along their walls,
streets 5 km apart, clumps from 6 km down to 1 km), its depth (G: deeper
and shallower over some 40 km), the gusts on the sea (B), and where the
air rises (A: patches of some 10 km in regions of 50 km).
The cirrus's map is drawn by the `ice` shader (see [Cirrus](#cirrus)). The wave map is a sum of plane waves, each
a whole number of times across the map.

The Worley noise of the noise texture's G and B is rounded at each
feature point over a quarter of a cell (`1 + r0 / 4 - sqrt(d^2 + r0^2)`,
nearly the same mean): its cones made pointed billows. A keeps its cones,
as the cirrus reads it.

Their random numbers come from one integer hash, `ihash`: Wellons'
lowbias32 (two rounds of xor-shift and multiply, from hash-prospector, in
the public domain), in [`ihash.glsl`](../glsl/ihash.glsl). The `noise` and `ice` shaders hash a lattice cell's
coordinates, packed into one word, plus the seed; the `rolls` shader a texel's number (its noise); the `waves` shader the
number of the wave; `fs` the lattices of its noise and the patches of the cirrus's fibres. The word, and its low 21 and 10 bits moved up, are
three random numbers, with 11, 11 and 10 bits of their own. The cirrus's
ice uses the same hash (`iceWord`: a lattice point's coordinates and the
seed, each times an odd constant, summed into one word). Its noise wraps
the lattice by hand, not with `mod()`: on the GPU here, `mod()` of a whole
number by itself gave the number back in places, and a seam ran along the
lattice line there (seen as a difference from SwiftShader).

## Sound

`SkySound`, in its own script block, makes the background sound with the
Web Audio API. Nothing is loaded: every part is noise or a tone, filtered
to stand for one source of the real sound. `engine(ctx)` builds the graph
on any `BaseAudioContext`, so that a test can render it in an
`OfflineAudioContext`. `attach({...})` runs it in the page: the controls,
the address, `localStorage`, and the `AudioContext`.

**The noise bed.** One source of noise feeds every branch: Gaussian noise
in a stereo buffer of 11 s (the right channel 0.6 correlated with the
left, for some width that stays safe in mono), multiplied by random signs
from a mono buffer of 10.3 s. The product is Gaussian noise again, and it
repeats only when both loops line up, which is never in practice. A branch
that overlaps others in frequency takes the same noise 0.1 s later
(`late`), so that it neither adds to them nor cancels them.

**The output.** The voices are mixed (cruise near -27 dBFS), high-passed
at 25 Hz, compressed (threshold -24 dB, ratio 4, a look-ahead of a few
ms), trimmed, and held below -1.4 dBFS by a tanh curve; then the volume
(its square) and a fader for the hidden page. At volume 1 the cruise is
near -21 dBFS and the loudest state peaks near -6 dBFS.

**The variations.**

| Variation | Branch | Stands for |
|---|---|---|
| airliner | noise, low-passed twice (450 and 1500 Hz, times `bright`), low shelf | the boundary layer's rush, through the fuselage wall |
| | noise under 85 Hz | the airframe shaking in light turbulence |
| | two tones of 56 Hz with 9 harmonics, panned ±0.35 | the engines' fan shafts; the second 8 to 22 cents faster, so they beat |
| | noise, band-pass at 1340 Hz | the fans' whirr (24 blades) |
| | noise, 1.8 to 7 kHz | the air conditioning |
| airliner-whine | all of the above, and per engine: | |
| | a tone of 1340 Hz with its 2nd and 3rd harmonics | the fan's blade-passing tone |
| | orders 8 to 40 of the shaft, irregular, around 1.1 kHz | buzz-saw: shocks at the fan's tips |
| | a tone of 3.46 kHz | the high-pressure compressor's whine |
| | narrow noise at the fan tone and at the whine; all low-passed at 3.5 kHz | their broadband part; the cabin wall |
| wind | noise, high-pass at 45 to 170 Hz (higher in thinner air), low-pass at 800 Hz times `bright` | the rush past the ears and the frame |
| | noise under 110 Hz | buffeting |
| | two narrow bands (Q 22) at 700 and 1130 Hz times `bright` | whistles on edges |

**What follows the sliders.** Only the air. `flight(alt, speed)` gives the
density (`sigma`, scale height 8 km), the rush's level from the dynamic
pressure (density times speed squared, with a light breeze at speed 0;
0.7 of its change in dB, held softly under +9 dB), `bright` (the square
root of the speed: the rush's low-pass cutoffs and the whistles' pitch
rise with it) and `body` (a low shelf from the density: thin air has less
low end). The engines do not follow the speed: the slider is how fast the
view goes by, not a throttle, and in cruise an airliner's engines hold a
steady speed. They stay at N1 0.9 (`N1`, `SHAFT`), at the level of cruise,
whatever the speed and the altitude. The wind variation has no engine and
follows both sliders. Changes glide (`setTargetAtTime`, 0.4 to 0.6 s).

**Slow movement.** Gusts, swells of turbulence and the wander and beat of
the engines are knots of random values, each voice's `tracks`.
`tick(until)` schedules them on the audio clock; in the page a timer calls
it every second for the next 4 s. It does not depend on the drawing loop,
which stops at rest, and it never asks for a frame.

**In the page.** No `AudioContext` exists before the first click or key
press: a sound chosen in the address or on an earlier visit waits for it,
and the panel says so. Switching variations crossfades (0.15 s time
constant). Off fades out and suspends the context; so does hiding the
page, and showing it again resumes. Without `window.AudioContext` the two
controls are hidden.

The sound plays only while its picture is seen: also while the loading
state covers the picture, it is silent. The page tells it through
`cover(on)`, from `showPicture`, which sets the hero's `.shown` and is the
only place that does: at the first picture (`shown()`), when another
level is made (`restart`: a change of Quality, a step of the automatic
choice, a level that fails or loses its context while it draws) and when
every level failed (`fail`). Covered, the sound fades out through its last
gain (`hush`, a time constant of 0.1 s: under -50 dB in 0.6 s), then the
context is suspended; a gesture does not bring it back. (A resume still
on its way when that suspend comes is suspended again as it ends.) Shown
again, the context resumes and the gain fades in, in a task of its own
just after the frame that takes the loading state away, and after the
tasks that frame asked for (the scene's compile ahead). The first
picture's time is taken before it, and an error of the sound is caught
there: it never reaches the drawing. (The sound's first start builds its
noise, tens of ms.) The suspended context keeps its state: the noise goes
on where it stopped, and the air glides to the altitude and the speed of
the moment. A choice made meanwhile (another variation, off, the volume)
holds when the picture is back. At the first loading a click starts
nothing: the sound starts with the first picture, if the browser lets it
start after an earlier gesture (Chrome does); else at the next click.
Where the browser does not say whether there was a gesture
(`navigator.userActivation`), a click or key the page has seen counts;
without one, the first picture starts nothing.

