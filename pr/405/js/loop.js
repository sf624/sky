import { WEATHER_KM } from './constants.js';
import { buildMultiScatter } from './atmosphere.js';
import { state, setBuiltHaze, builtHaze } from './state.js';
import { LAND_ON, stats } from './flags.js';
import { celestial } from './celestial.js';
import { soon, slices } from './slices.js';
import { showLabels } from './labels.js';
  let fly, fall, drawHud;
  const connectLoop = f => { ({ fly, fall, drawHud } = f); };

  // ---------- Wiring ----------
  // The way made stays within the weather map (the shader computes in single precision).
  const wrap = x => ((x % WEATHER_KM) + WEATHER_KM) % WEATHER_KM;
  const heroCanvas = document.getElementById('sky');
  // The view from the aircraft, once it is made (see Loading). Without
  // WebGL2 the canvas keeps its CSS gradient.
  let render = null, loaded = false;
  const setRender = v => { render = v; };
  const setLoaded = v => { loaded = v; };

  // A change draws everything afresh. Frames follow one another while the
  // view needs them: the aircraft flies, or its picture is not yet clean.
  // Then the drawing stops; and nothing is drawn in a hidden tab, nor
  // before the loading has ended.
  let queued = false, changed = false, running = false, lastFrame = 0;
  // ?debug=1: the smoothed time between frames (ms) while they run, and when it was last updated.
  const debug = { on: false, ms: 0, at: 0 };
  // The table of multiple scattering takes some 1.05 to 1.25 s of script to build again (node).
  // While the haze slider moves it waits; HAZE_WAIT ms after the last move
  // (on the first frame, at once) it is built as a job, run by `slices`
  // between the frames (hazeJob), and the frames draw the old table until
  // it is done: built in one go, in a frame, it held the picture for 0.32
  // to 0.47 s on Direct3D 11 at each change of the weather. The job writes
  // the tables (msData, upData) only in its last slice; then builtHaze
  // takes its haze, which draws the picture, the air's table and the sky's
  // light on the clouds again (see `look` in render). A change of the haze
  // while it runs ends it (return), and the wait begins again.
  const HAZE_WAIT = 250;
  let seenHaze = null, hazeAt = -Infinity, hazeJob = null;
  const buildHaze = haze => {
    const job = hazeJob = buildMultiScatter(haze);
    job.haze = haze;
    slices([job], () => {}, soon).then(() => {
      if (hazeJob !== job) return;
      hazeJob = null;
      setBuiltHaze(haze);
      update();
    });
  };
  const dropHaze = () => {
    if (hazeJob) hazeJob.return();
    hazeJob = null;
  };
  function frame(now) {
    queued = false;
    if (document.hidden || !loaded) {
      running = false;
      return;
    }
    const fresh = changed;
    changed = false;
    if (fresh) {
      if (state.haze !== seenHaze) {
        if (seenHaze !== null) hazeAt = now;
        seenHaze = state.haze;
      }
      if (render && builtHaze !== state.haze) {
        if (now - hazeAt >= HAZE_WAIT) {
          if (!hazeJob || hazeJob.haze !== state.haze) {
            dropHaze();
            buildHaze(state.haze);
          }
        } else {
          dropHaze();
          setTimeout(update, HAZE_WAIT - (now - hazeAt));
        }
      } else dropHaze();
      celestial();
      showLabels();
    }
    // The aircraft flies on, in real time: the clouds and the sea come
    // towards it. After a pause it does not jump.
    const dt = running ? Math.min(Math.max(now - lastFrame, 0) / 1000, 0.1) : 0;
    if (debug.on && running && now > lastFrame) {
      debug.ms = debug.at && now - debug.at < 1000 ? debug.ms + (now - lastFrame - debug.ms) * 0.1 : now - lastFrame;
      debug.at = now;
    }
    lastFrame = now;
    const steering = fly(dt);
    // (With ?land=1, the sun, the moon and the stars over the place reached: see landStep and landSky.)
    if (LAND_ON && dt && state.speed) celestial();
    let more = false;
    const began = stats ? performance.now() : 0;
    if (stats) stats.parts.draws = stats.parts.pixels = 0;
    try {
      more = !!render && render(fresh, now);
      if (stats && render && stats.parts.draws) {
        stats.js.push([began, performance.now() - began]);
        stats.drawn = [stats.parts.draws, stats.parts.pixels];
      }
    } catch (err) {
      // (A level that fails while it draws: see fall.)
      fall(err);
    }
    // (While a control is held the frames go on, even at rest, where the
    // picture may have settled before the view begins to turn.)
    running = more || steering && !!render;
    drawHud();
    if (running) kick();
  }
  function kick() {
    if (queued || !loaded) return;
    queued = true;
    requestAnimationFrame(frame);
  }
  function update() {
    changed = true;
    kick();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
export { wrap, heroCanvas, render, setRender, loaded, setLoaded, debug, kick, update, connectLoop };
