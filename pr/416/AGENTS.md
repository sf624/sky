# Notes for AI agents

Read these before you touch this repository.

## The goal

- Aim for photorealistic skies in a browser. Compare both stills and
  continuous flight with real views from an aircraft window. Preserve
  the continuous altitude range from 300 m to 400 km.
- Put cloud shape, lighting, motion and atmospheric realism first.
  Wings and terrain give the sky scale and context. See
  [the project vision](docs/vision.md) for how to weigh trade-offs.
- Prefer physical models when they improve realism, generality or
  maintainability. Explain where an empirical fix works and why. Look
  for a shared cause before adding another correction. Compare alternatives
  on the same inputs before replacing an algorithm.
- The picture comes before the processing load. Keep the page usable on a
  desktop GPU, but do not trade detail for milliseconds.

## Choosing checks

- Start with the exact case that changed. While iterating, repeat that
  case alone. Choose the scope before pushing (see "Judging a change"
  in `docs/development.md`).
- Documentation and tool changes need their own checks. For controls,
  layout or loading with the same picture, run smoke, check the affected
  interactions on desktop and phone, and look at the first frame. Skip
  the sky matrix in both cases.
- For a picture change, start with `node tools/sky.mjs look --quick` and
  the affected cases, e.g. `--only 'window-*'`. Use `--plan` to list the
  views without drawing them. Include a control with the feature off.
- For shared light, exposure or output, add representative cases across
  the affected conditions. Follow unexpected differences with focused
  checks. The full registry and the full photo matrix are optional.
  Neither is a condition for opening, pushing or merging a pull request.
- If the change affects motion, watch the transition in flight. When
  judging generality, include a case kept out of tuning.
- After a rebase, reuse the evidence for unchanged behaviour. Identify
  its base and check the conflict resolutions and new interactions.
- Keep logs local. Report what ran, counts, key differences and gaps.
  Show the relevant comparisons. Skip long logs and unrelated pictures.

## Changes of the picture

A pull request that changes what is drawn (sky, light, clouds, thin
clouds, sea, exposure) is checked against real photographs before it is
shown to the owner. Before and after pictures alone are not enough.

- Pick relevant stills and flight segments from low altitude (0.3 km),
  3 to 5 km, cruise (11 km), 20 km and 40 km. Include daylight, dusk,
  night, cloud type, cover and angle to the Sun as the change warrants.
- For each scene, put a photograph of the same kind (same height, sun
  height and framing, as near as can be found) beside the render, and
  write down what still looks wrong: shape, outline, scale of detail,
  colour, saturation, brightness, gradients. Then judge whether the pair
  feels alike. Say plainly when it does not; do not report "better than
  before" as "real".
- For startup or shader changes measure the start on Direct3D 11
  (`node tools/sky.mjs d3d`, see `tools/README.md`) where available.
  Say when it could not be tested. For a change to the map, time the
  first picture and the wait for the visible tiles separately. Check
  the same view without the map, with `?land=1&relief=0` and with
  `?land=1` so startup and the height data can be judged independently.
- Photographs are for comparison only (for example from Wikimedia Commons,
  with their source noted). They never go into the repository.
- Show the photo comparisons to the owner privately. In the pull request
  describe the differences and cite the sources.
- The owner decides from the description alone. Embed pictures before |
  after of the scenes that change and of the scenes he must check, each
  with a line that says what to look at; preview links alone are not
  enough. The pictures are renders of the page only and live on the
  branch `pr-shots` (see "Pictures in a pull request's description" in
  `docs/development.md`).
- A picture flaw the owner reports gets an entry in `tools/look.json`
  with a measure shown to fail before the fix and pass after it. Use
  interaction tests for interface failures.

## Rules

- Read large files in parts, with offset and limit: the shaders are in
  `glsl/`, the scene's a root, `glsl/scene.glsl`, and parts in
  `glsl/scene/` of up to some 1,000 lines each. The star catalogue,
  `data/stars.bin`, is bytes: never print it (`wc -c`, `sha256sum`,
  `xxd | head`); `data/stars.md` gives its layout.
- Use only MIT-compatible material. Never copy code from Shadertoy, GPL
  projects or sources without a licence; write it from published ideas.
  Code and data by others (the star data from Wikidata, CC0, among them)
  are listed in `THIRD_PARTY_NOTICES.md`; see "Licences" in
  `docs/development.md` for adding one.
- Every change goes through a pull request. Each pull request from a
  branch of this repository gets a preview at
  `https://sf624.github.io/sky/pr/N/`.
- Plans, follow-ups and known flaws go to the issues
  (https://github.com/sf624/sky/issues), not into the repository. Their
  order is on the project board; read `docs/roadmap.md` before starting
  work, and keep the board current.
- Update the technical docs in the same pull request as the code they
  describe.

## Where things are

- The page: `index.html` (the markup and small scripts),
  `sky.css`, the main script in `js/`, ES modules: `js/main.js` and the
  modules it imports (`constants`, `atmosphere`, `astronomy`, `exposure`,
  `renderer` and others; the table is in `docs/design.md`), and the
  fragment shaders in `glsl/`, one file each (`scene.glsl` is the scene,
  `fs` in the code: a root that includes its parts in `glsl/scene/`, which
  the loader joins with `js/glsl.js`; the tables of names, files and parts
  are in `docs/design.md`, the rules for the parts in
  `docs/development.md`), and the star catalogue in `data/stars.bin`
  (`data/stars.md`), fetched with the shaders.
  It runs only over HTTP, not from a file: serve the folder
  (`python3 -m http.server`); the tools serve it themselves.
- `README.md`: for users, in English. `README.ja.md`: its Japanese
  version. Keep both in step.
- `docs/manual.md`: each control in full, for users. `docs/manual.ja.md`:
  its Japanese version. Keep both in step, and with the READMEs.
- `docs/vision.md`: what to aim for and how to compare alternatives.
- `docs/design.md`: how a frame is made.
- `docs/development.md`: running, URL parameters, judging a change, GLSL
  rules, GPU time, publishing, licences.
- `docs/roadmap.md`: where the planned work and its order are kept.
