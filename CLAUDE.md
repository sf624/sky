# Notes for AI agents

Read these before you touch this repository.

## The goal

- The page should draw a sky that looks real: a picture that could be a
  photograph from an aircraft window. Any means is fine. Physical
  simulation is a means, not a requirement: where it does not help the
  picture, it may be replaced or removed.
- Judge a change by looking at it, against real photographs.
- The picture comes before the processing load. Keep the page usable on a
  desktop GPU, but do not trade detail for milliseconds.

## Changes of the picture

A pull request that changes what is drawn (sky, light, clouds, thin
clouds, sea, exposure) is checked against real photographs before it is
shown to the owner. Before and after pictures alone are not enough.

- Cover the representative scenes: low, middle and high altitude (about
  0.3 km, 3 to 5 km, 11 km) and above the cruise (20 and 40 km), by day, at dusk and at night, with low clouds
  and with thin clouds (few and many), looking towards the sun, away from
  it, up and down. A change of one part still gets the whole matrix once:
  exposure and light reach every scene.
- For each scene, put a photograph of the same kind (same height, sun
  height and framing, as near as can be found) beside the render, and
  write down what still looks wrong: shape, outline, scale of detail,
  colour, saturation, brightness, gradients. Then judge whether the pair
  feels alike. Say plainly when it does not; do not report "better than
  before" as "real".
- Look in flight too, not only at stills, and at each altitude.
- Measure the start on Direct3D 11 (`node tools/sky.mjs d3d`, see
  `tools/README.md`) before the change is shown: a shader that starts in
  seconds here can take minutes in Chrome on Windows, or never start.
- Photographs are for comparison only (for example from Wikimedia Commons,
  with their source noted). They never go into the repository.
- Put the photo-against-render sheets and the list of differences in the
  pull request's description, and show them to the owner.
- The owner decides from the description alone. Embed pictures before |
  after of the scenes that change and of the scenes he must check, each
  with a line that says what to look at; preview links alone are not
  enough. The pictures are renders of the page only and live on the
  branch `pr-shots` (see "Pictures in a pull request's description" in
  `docs/development.md`).
- Run `node tools/sky.mjs look` before pushing any change of the page
  (`index.html`, `sky.css`, `js/`, `glsl/`; `check` runs it first), and put its
  lines in the pull request's description. Add the contact sheet of its views, before | after
  (`look --sheet --base origin/main`), described in words. A flaw the owner
  reports gets an entry in `tools/look.json` in the pull request that
  fixes it, with a measure shown to fail before the fix and pass after
  (see "Judging a change" in `docs/development.md`).

See "Realism" in `docs/development.md`.

## Rules

- Read large files in parts, with offset and limit: the shaders are in
  `glsl/`, the scene's a root, `glsl/scene.glsl`, and 28 parts in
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
- `docs/` describes the code as it is. Update it in the same pull request
  when a change alters what it says.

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
- `docs/design.md`: how a frame is made.
- `docs/development.md`: running, URL parameters, judging a change, GLSL
  rules, GPU time, publishing, licences.
- `docs/roadmap.md`: where the planned work and its order are kept.
