import { RAD, OBLIQUITY, ORBIT_KM, CELLS_KM, CELLS_EASE, AIR_LOOK, QUALITY, NOISE, WEATHER, FAR_MAP, TOWER, TOWERS, towerLobes, ICE, ICE_SOFT, ICE_PIECE, ROLLS, ROLLS_SOFT, ROLL_TEXEL, ROLL, ROLL_STAGES, ROLL_STEPS, ROLL_DRAWS, CI_MAP, WEATHER_KM, SETTLE, IN_MOTION, RELIGHT, wayHeld, MIN_SCALE, SCALE_AIM, SCALE_SLOW, SCALE_ROOM, SCALE_FULL, SCALE_GROW, SCALE_SOON, SCALE_BELOW, SCALE_HOLD, SCALE_HOLD_MAX, METER, LOG_RANGE, METER_MS, METER_LAG, TOPS_SPAN, SUN_NEAR, SUN_SHARE, ADAPT_FAST, ADAPT_SLOW, ADAPT_STOP, ADAPT_START, ADAPT_TRACK } from './constants.js';
import { makeSeat, wingVertex } from './seat.js';
import { drawnSize, frameSize, devicePixels, shownSize } from './sizes.js';
import { RG, WL, BR, MA, BO, W, WS, DEPTH_MU, DEPTH_R, depths, buildDepths, NMU, NH, MS_GROUPS, msData, HZ_NA, HZ_NE, hazeData, buildMultiScatter } from './atmosphere.js';
import { lowUniform, lowKey, lowLimit, lowLightKey, midUniform, midKey, state, setBuiltHaze, builtHaze } from './state.js';
import { GRID, SLOTS, starData, buildStars } from './stars.js';
import { NIGHT, smooth01, ciLightsFor, DAY_BALANCE, alongLine, PICTURE_WHITE, pictureShare, dayCloud, warmGround, landLimit, placeOn, BALANCE_TIME, BALANCE_STILL, lumOf, DECK_LIGHT, SKY_UNIT, meets, litHaze, litBy, dayLights, balanceFor, DAY_SATURATION, saturationFor, nightEyeFor, nightGreyFor, nightDarkFor, shownFor, ISUN, CD, ROD_HALF, MESOPIC, moonLux, starMoonFor, starGapFor, airLevel, moonAirFor, exposureFor } from './exposure.js';
import { fixedScale, NO_ENLARGE, LAND_ON, RELIEF_ON, AERIAL_ON, GREYS_ON } from './flags.js';
import { orbitShare, placed, landPlace, landBearing, landWindow, landAxes, landFrame, bigOn } from './world.js';
import { aerialLayer, aerialView } from './aerial.js';
import { cameraOf } from './camera.js';
import { eye, station, admitted, cupolaPass } from './cupola.js';
import { nextFrame, soon, slices, shadowLayers } from './slices.js';
import { countMemory, countDraws, sceneSource } from './gl.js';
import { prepareMiddle } from './compiler.js';
import { shaderText, shaderFiles, starBytes } from './shaders.js';
import { withDefines, nameLog } from './glsl.js';
import { COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS, PATCH, nextPatch, refineRelief, reliefDecoder, groundHeight, groundOrigin } from './relief.js';
import { celestial, YEAR } from './celestial.js';
import { climate, climateMap, monthAt } from './climate.js';
import { landSayPlace } from './labels.js';
import { mapNotice } from './loading.js';
import { auroraFor, auroraClock, LINES } from './aurora.js';
import { playing, pace } from './controls.js';
  const WEAK_CHROMA = [0.3, 0.8];
  // Three smooth reflectance spectra (blue, green and red bands that sum to
  // 1), mixed so that each, in the sun, has the linear sRGB of one channel
  // of a white surface: a colour c of the map is the spectrum
  // c.r R + c.g G + c.b B, white is flat, and the colour seen in the sun is
  // c (uLandRGB in fs, three vec4 a spectrum, red's first).
  const landBasis = () => {
    const blue = [1, 1, 1, 0.9, 0.5, 0.15, 0, 0, 0, 0, 0, 0], red = [0, 0, 0, 0, 0, 0, 0.1, 0.4, 0.8, 1, 1, 1];
    const bands = [red, blue.map((b, i) => 1 - b - red[i]), blue];
    const white = W.map(w => w.reduce((a, x) => a + x, 0));
    const P = W.map((w, i) => bands.map(b => b.reduce((a, x, l) => a + x * w[l], 0) / white[i]));
    // (N = P^-1: the three bands' weights for a colour.)
    const det = P[0][0] * (P[1][1] * P[2][2] - P[1][2] * P[2][1]) - P[0][1] * (P[1][0] * P[2][2] - P[1][2] * P[2][0]) + P[0][2] * (P[1][0] * P[2][1] - P[1][1] * P[2][0]);
    const cof = (r, c) => {
      const m = P.filter((_, i) => i !== r).map(row => row.filter((_, j) => j !== c));
      return ((r + c) % 2 ? -1 : 1) * (m[0][0] * m[1][1] - m[0][1] * m[1][0]);
    };
    const N = [0, 1, 2].map(j => [0, 1, 2].map(i => cof(i, j) / det));
    return new Float32Array([0, 1, 2].flatMap(i => WL.map((_, l) => bands.reduce((a, b, j) => a + N[j][i] * b[l], 0))));
  };

  // Makes the renderer, a step at a time (see Loading below). Resolves to a
  // function that draws, render(fresh, now), or to null without WebGL2.
  // fresh: something has changed; now: the time of the frame, ms.
  // done(group, fraction, count) reports completed work within each group.
  // shown() is called once, when the first picture has gone to the canvas.
  // level(gl): the quality level to draw at (a name of QUALITY), asked once
  // there is a context. timed(ms, scale): each frame that followed another,
  // its wall-clock time and its drawing scale (see the automatic choice).
  // pictured(now): each picture that has gone to the canvas.
  // parts: for ?stats, an object this renderer fills each frame: the
  // script's time in each part of a frame (lap), and the draws and the
  // pixels they shade (see countDraws).
  // gpuTimed(ms): the GPU's time for each frame drawn, where the GPU can
  // tell it (EXT_disjoint_timer_query_webgl2); asked only if given.
  // memory: an object whose `bytes` this renderer keeps up to date (its
  // textures, and the canvas's own buffers as 12 bytes a pixel), for ?stats.
  async function makeSky(canvas, view, { done, shown, level, timed, gpuTimed, memory, pictured, parts, marks, wake, signal, device: prepared }) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    if (memory) countMemory(gl, memory);
    if (parts) countDraws(gl, parts);
    const levelName = level(gl), Q = QUALITY[levelName];
    // Low and Mid always reconstruct a larger picture. High does so
    // when the frame shrinks in motion. Max has no automatic scaling.
    const upscale = Q.frame < 1 || Q.minScale !== 1;
    // A context lost while the page loads (the GPU process restarted, or a
    // driver gave up on a program) ends the loading with an error: a fence
    // or a program would otherwise be waited for for ever.
    let lost = false;
    canvas.addEventListener('webglcontextlost', () => { lost = true; }, { once: true });
    // A retired renderer (see load in quality.js) stops as a lost one does: its context may live on.
    signal?.addEventListener('abort', () => { lost = true; }, { once: true });
    // (What the loading was doing, for the message.)
    let doing = 'starting';
    const alive = () => {
      if (lost || gl.isContextLost()) throw new Error(`The WebGL context was lost (while ${doing}).`);
    };
    // ?timing in the address prints the parts of the loading to the
    // console as each ends (seconds since the page was opened), and every
    // 5 s what it still waits for: where the time goes on a stack that
    // compiles slowly (ANGLE on Direct3D 11, the usual one on Windows).
    const timing = new URLSearchParams(location.search).has('timing');
    // (With ?stats, the parts are kept for its overlay too: marks.)
    const mark = what => {
      if (timing) console.info(`Sky: ${what}, ${(performance.now() / 1000).toFixed(2)} s`);
      if (marks) marks.push([what, performance.now() / 1000]);
    };
    mark('WebGL2 context made');
    // The extensions first: asking for one waits for the GPU process, which
    // is soon busy compiling.
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    // Seen aslant, a pixel covers a long strip of sea: where the GPU can,
    // it averages along the strip instead of blurring across it.
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const anisotropy = aniso && Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
    // ?land=1 starts the index and prepares the map after the first
    // picture. The colour array on unit 31 has COLOUR_LAYERS layers
    // with mips. Elevation and land cover use separate arrays. Their
    // moving windows share the slot table with the colour tiles.
    // Each tile is decoded off the main thread, uploaded in its own
    // task and faded in over LAND_FADE ms of the page's time.
    // The nearest wanted tile goes first, LAND_FETCHES at a time. Until level
    // 0 is there, and if it fails, the sea is drawn. (One global image,
    // fetched and decoded while the programs compiled, held the first picture
    // back by some 1.5 s on Direct3D 11; put on in one go, it took 57 to 88 ms
    // of the main thread.)
    // (state: off, waiting, loading, ready or failed; ms: the uploads' time on
    // the main thread, all tiles; strip: the longest tile's; tiles: how many
    // are on; version: counts them, seen: the version the last frame drew; slots: per layer,
    // the tile's ix and iy, its fade and its kind, uLandSlot in fs; since:
    // per layer, the page's time it came, null until a frame sees it; want:
    // per layer, the tile its window wants there.)
    // (LAND_WAIT: the time limit of a tile's fetch, ms; LAND_RETRY, LAND_TRIES: see landMiss.)
    const FIRST_COVER = COLOUR_LAYERS + RELIEF_LAYERS, COVER_SIZE = 1024;
    const LAND_LAYERS = FIRST_COVER + 4, LAND_FADE = 500, LAND_FETCHES = 2, LAND_DIR = 'land/', LAND_WAIT = 20000, LAND_RETRY = 2000, LAND_TRIES = 4;
    // A quality change keeps state but replaces all tile storage.
    // Tile arrivals can lift a parked eye without going through the
    // controls or the flight loop. Refresh the light at the new horizon.
    const setGround = height => {
      const alt = state.alt;
      state.terrain = height;
      if (state.alt !== alt) celestial();
    };
    setGround(0);
    const land = { state: LAND_ON ? 'waiting' : 'off', ms: 0, strip: 0, bytes: 0, tiles: 0, version: 0, seen: 0, fading: 0,
      slots: new Float32Array(4 * LAND_LAYERS).fill(-1), since: new Array(LAND_LAYERS).fill(-1), want: new Array(LAND_LAYERS).fill(''),
      queue: [], fetching: 0, putting: 0, failed: new Set(), tries: new Map(), gone: new Set(), hosts: new Map(), at: [],
      eye: new Float32Array(4), levels: null, heights: [], relief: false };
    const aerial = AERIAL_ON && aerialLayer(gl, document.querySelector('.aerial-credit'), updated => {
      if (updated && !state.speed) land.version++;
      if (!lost && wake) wake();
    });
    if (aerial) {
      canvas.addEventListener('webglcontextlost', aerial.close, { once: true });
      signal?.addEventListener('abort', aerial.close, { once: true });
    }
    window.__land = () => ({ state: land.state, aerial: aerial && aerial.info(), relief: land.relief, terrain: state.terrain, altitude: state.alt,
      ms: land.ms, strip: land.strip, bytes: land.bytes, tiles: land.tiles, cover: land.covers || 0, detail: land.detail || 0, patches: land.patches || 0,
      waiting: land.queue.length + land.fetching, fading: land.fading, place: landPlace().map(x => x / RAD), sun: state.sun,
      placed: state.placed && state.placed.sun, heading: landBearing(state.heading), failed: [...land.failed], tries: [...land.tries] });
    // A tile of level k, (ix, iy), for a layer: wanted there (want), and its
    // kind until it comes (-1: to be fetched, or not known; 0: neither land
    // nor water of its own colour).
    const landWant = (k, ix, iy, layer, needed = true) => {
      const key = `${k}/${ix}_${iy}`;
      if (land.want[layer] === key) return;
      // Keep the same tile on hand as the horizon retreats. Release
      // a displaced tile even if its replacement is still out of sight.
      if (!needed) {
        if (!land.want[layer]) return;
        land.want[layer] = '';
        land.since[layer] = -1;
        land.slots[4 * layer + 3] = -1;
        return;
      }
      const L = land.levels[k], host = land.hosts.get(L.url), xy = `${ix}_${iy}`, has = L.land.has(xy);
      // (A tile of land that the index's only leaves out is not known: see landFetch.)
      const known = !(host && host.down) && !land.gone.has(key) && !(has && L.only && !L.only.has(xy));
      land.want[layer] = key;
      if (k === 3 || k === 4) land.heights[layer] = null;
      land.slots.set([ix, iy, 0, known && !has ? 0 : -1], 4 * layer);
      land.since[layer] = land.slots[4 * layer + 3] === 0 ? null : -1;
      if (known && has && !land.failed.has(key) && !land.tries.has(key)) land.queue.push({ k, ix, iy, layer, key });
    };
    // The eye may have left a tile since a retry was queued or decoded.
    // Release its retry and host lock too, or the map will wait forever.
    const landDiscard = t => {
      if (land.state === 'failed') return true;
      const host = land.hosts.get(land.levels[t.k].url);
      if (!lost && land.want[t.layer] === t.key && !host?.down) return false;
      land.tries.delete(t.key);
      if (host?.probe === t.key) host.probe = null;
      // This may be the last outstanding retry on an otherwise still page.
      if (!lost && wake) wake();
      return true;
    };
    // A tile that did not come (t; net: no answer, the host not reached, or
    // not allowed by CORS): tried again after LAND_RETRY ms, four times as
    // long each time, up to LAND_TRIES tries in all, if a layer still wants
    // it; then given up: a tile beside the page as a failure (land.failed:
    // data-land says so), one of a level fetched from elsewhere (its base,
    // L.url) as a tile not there (land.gone), its place left to the level
    // under it without a word. A host not reached is asked through one tile
    // alone (its probe) until it answers; if it never does, it is down, and
    // its level stays the coarser one's for the session.
    const landMiss = (t, err, net) => {
      if (landDiscard(t)) return;
      const host = land.hosts.get(land.levels[t.k].url);
      if (host && net) {
        if (host.probe && host.probe !== t.key) { land.queue.push(t); return; }
        host.probe = t.key;
      }
      const n = (land.tries.get(t.key) || 0) + 1;
      if (timing) console.info(`Sky: land tile ${t.key} did not come (try ${n}): ${err}`);
      if (n >= LAND_TRIES) {
        land.tries.delete(t.key);
        if (host) {
          land.gone.add(t.key);
          if (host.probe === t.key) {
            host.probe = null;
            host.down = true;
            land.queue = land.queue.filter(q => !landDiscard(q));
          }
        } else {
          land.failed.add(t.key);
          console.warn(`Sky: land tile ${t.key} given up after ${n} tries: ${err}`);
        }
        if (wake) wake();
        return;
      }
      land.tries.set(t.key, n);
      setTimeout(() => {
        if (!landDiscard(t)) land.queue.push(t);
        landPump();
      }, LAND_RETRY * 4 ** (n - 1));
    };
    // (With ?timing, the GPU's time of each tile's upload and mips too, where the GPU tells it.)
    const landTimer = timing && LAND_ON ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const landGpu = (q, key) => {
      if (lost) return;
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { setTimeout(() => landGpu(q, key), 50); return; }
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      gl.deleteQuery(q);
      if (!gl.getParameter(landTimer.GPU_DISJOINT_EXT)) console.info(`Sky: land tile ${key}, GPU ${(ns / 1e6).toFixed(2)} ms`);
    };
    // Heights use no colour channels or mipmaps. Unit 30 holds a 3-D
    // texture in the cloud programs and this array in the land pass.
    const reliefStart = () => {
      gl.activeTexture(gl.TEXTURE30);
      try {
        land.decode = reliefDecoder(land.size);
        land.elevation = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.elevation);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16F, land.size, land.size, RELIEF_LAYERS);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (gl.getError() !== gl.NO_ERROR) throw new Error('cannot allocate the height array');
      } catch (err) {
        if (land.elevation) gl.deleteTexture(land.elevation);
        land.decode = null;
        land.relief = false;
        console.warn('Sky: using the flat map:', err);
      }
      gl.activeTexture(gl.TEXTURE0);
    };
    // Four 2° tiles at the original water mask's sampling. Each byte
    // describes four cells. Unit 22 has a separate 3D cloud texture.
    const coverStart = () => {
      gl.activeTexture(gl.TEXTURE22);
      land.cover = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.cover);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, COVER_SIZE, COVER_SIZE, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      if (gl.getError() !== gl.NO_ERROR) {
        gl.deleteTexture(land.cover);
        land.cover = null;
      } else {
        gl.activeTexture(gl.TEXTURE2);
        land.parcels = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, land.parcels);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
      }
      gl.activeTexture(gl.TEXTURE0);
    };
    // The parcel texture is shared by all cover tiles. Fetch it on
    // the first successful upload. Until then the small marks are off.
    const loadParcels = async (retry = true) => {
      const stop = new AbortController(), limit = setTimeout(() => stop.abort(), LAND_WAIT);
      let bitmap;
      land.putting++;
      try {
        const r = await fetch(LAND_DIR + 'parcels.webp', { signal: stop.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const blob = await r.blob();
        bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        if (lost || land.state !== 'ready') return;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, land.parcels);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.generateMipmap(gl.TEXTURE_2D);
        if (gl.getError() !== gl.NO_ERROR) throw new Error('parcel upload failed');
        land.bytes += blob.size;
        land.parcelSince = null;
        land.version++;
      } catch (err) {
        if (!lost && land.state === 'ready') {
          if (retry && (stop.signal.aborted || err instanceof TypeError)) {
            // Keep the map busy until the retry starts or the view goes away.
            await new Promise(resolve => setTimeout(resolve, LAND_RETRY));
            if (!lost && land.state === 'ready') loadParcels(false);
          } else console.warn('Sky: keeping the coarse ground colour:', err);
        }
      } finally {
        clearTimeout(limit);
        bitmap?.close();
        land.putting--;
        if (!lost) gl.activeTexture(gl.TEXTURE0);
        if (!lost && wake) wake();
      }
    };
    const coverPut = (layer, bitmap) => {
      gl.activeTexture(gl.TEXTURE22);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.cover);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer - FIRST_COVER, COVER_SIZE, COVER_SIZE, 1, gl.RED, gl.UNSIGNED_BYTE, bitmap);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('cover upload failed');
      land.covers = (land.covers || 0) + 1;
      if (land.covers === 1) loadParcels();
    };
    const heightPut = (layer, km) => {
      gl.activeTexture(gl.TEXTURE30);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.elevation);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer - COLOUR_LAYERS, land.size, land.size, 1, gl.RED, gl.FLOAT, km);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('height upload failed');
    };
    const reliefPut = (layer, bitmap) => {
      const { codes, km } = land.decode(bitmap);
      heightPut(layer, km);
      land.heights[layer] = codes;
    };
    // The nearest patch first, one job at a time. Never upload a
    // finished patch into a slot the flight has since reused.
    let building = false;
    const buildPatch = async ({ ix, iy, layer, codes, key }) => {
      const cancelled = () => lost || land.state !== 'ready' || land.want[layer] !== key || state.selectedAlt >= 200;
      building = true;
      land.putting++;
      try {
        await soon();
        if (cancelled()) return;
        const km = new Float32Array(land.size * land.size);
        await slices([refineRelief(codes, ix, iy, km, cancelled)], () => {}, soon);
        if (cancelled()) return;
        heightPut(layer, km);
        land.heights[layer] = km;
        land.slots[4*layer+3] = 1;
        land.since[layer] = null;
        land.version++;
        land.patches = 1 + (land.patches || 0);
      } catch (err) {
        // A patch is optional. Leave the original grid visible here.
        if (!cancelled()) {
          land.slots[4*layer+3] = 0;
          console.warn('Sky: could not refine the height grid:', err);
        }
      } finally {
        if (!lost) gl.activeTexture(gl.TEXTURE0);
        land.putting--;
        building = false;
        if (!lost && wake) wake();
      }
    };
    const patchTick = (px, py) => {
      const x = px/PATCH.deg, y = py/PATCH.deg;
      const patch = landWindow(x, y, PATCH.cols, PATCH.rows, land.at[5], 2);
      land.at[5] = patch.at;
      const todo = nextPatch(land, patch, x, y, building);
      if (todo) buildPatch(todo);
    };
    const colourPut = (layer, bitmap) => {
      // The tile and its mips are made in a texture of one layer (land.one),
      // and copied into its layer of the array, level by level: the array's
      // own generateMipmap made the mips of all 40 layers for each tile
      // (264 MB, up to 40 times at the start and at each move of a window).
      gl.activeTexture(gl.TEXTURE31);
      gl.bindTexture(gl.TEXTURE_2D, land.one);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      const read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, land.frame);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.texture);
      for (let i = 0, n = land.size; i < land.mips; i++, n = Math.max(1, n >> 1)) {
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, land.one, i);
        gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, layer, 0, 0, n, n);
      }
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };
    const landPut = (t, bitmap) => {
      if (landDiscard(t)) { bitmap.close(); return; }
      const t0 = performance.now();
      const q = landTimer && gl.createQuery();
      if (q) gl.beginQuery(landTimer.TIME_ELAPSED_EXT, q);
      try {
        if (t.k === 5) coverPut(t.layer, bitmap);
        else if (t.k >= 3) reliefPut(t.layer, bitmap);
        else colourPut(t.layer, bitmap);
      } catch (err) {
        landMiss(t, err, false);
        return;
      } finally {
        gl.activeTexture(gl.TEXTURE0);
        if (q) { gl.endQuery(landTimer.TIME_ELAPSED_EXT); landGpu(q, t.key); }
        bitmap.close();
      }
      land.tries.delete(t.key);
      const ms = performance.now() - t0;
      land.ms += ms;
      land.strip = Math.max(land.strip, ms);
      land.slots[4 * t.layer + 3] = 1;
      land.since[t.layer] = null;
      land.tiles++;
      land.version++;
      // (With ?timing, each tile's time too.)
      if (timing) console.info(`Sky: land tile ${t.key} on, ${ms.toFixed(1)} ms`);
      if (land.tiles === 8 && t.k === 0) mark(`land level 0 on the GPU (${land.ms.toFixed(0)} ms of the main thread, the longest tile ${land.strip.toFixed(0)} ms)`);
      if (wake) wake();
    };
    // The next tiles, the nearest to the eye first (in its level's tiles; level 0 before all).
    const landPump = () => {
      while (land.fetching < LAND_FETCHES && land.queue.length) {
        land.queue = land.queue.filter(t => !landDiscard(t));
        // (Not to a host being asked through its probe: they wait.)
        const free = t => { const h = land.hosts.get(land.levels[t.k].url); return !h || !h.probe || h.probe === t.key; };
        if (!land.queue.some(free)) break;
        const far = t => {
          if (t.k === 0) return -2;
          if (t.k === 3) return -1;
          const e = t.k === 2 ? land.eye.subarray(2, 4) : land.eye, cols = land.levels[t.k].cols;
          const factor = t.k === 5 ? 9 : t.k === 4 ? 2 : 1;
          const dx = Math.abs(t.ix + 0.5 - factor * e[0]);
          return Math.max(Math.min(dx, cols - dx), Math.abs(t.iy + 0.5 - factor * e[1])) + (t.k === 2 ? 1.0 : 0.5);
        };
        let best = -1;
        for (let i = 0; i < land.queue.length; i++) if (free(land.queue[i]) && (best < 0 || far(land.queue[i]) < far(land.queue[best]))) best = i;
        const t = land.queue.splice(best, 1)[0];
        land.fetching++;
        const stop = new AbortController(), limit = setTimeout(() => stop.abort(), LAND_WAIT);
        fetch(`${land.levels[t.k].url}${t.key}.webp`, { signal: stop.signal }).then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.blob();
        }).then(b => {
          land.bytes += b.size;
          return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        }).then(bitmap => {
          const size = t.k === 5 ? COVER_SIZE : land.size;
          if (bitmap.width !== size || bitmap.height !== size) {
            bitmap.close();
            throw new Error('wrong tile size');
          }
          const host = land.hosts.get(land.levels[t.k].url);
          if (host && host.probe === t.key) host.probe = null;
          land.putting++;
          const put = () => setTimeout(() => { land.putting--; landPut(t, bitmap); }, 0);
          if (land.warm) land.warm.then(put);
          else put();
        }).catch(err => landMiss(t, stop.signal.aborted ? `no answer in ${LAND_WAIT} ms` : err, stop.signal.aborted || err instanceof TypeError)).finally(() => {
          clearTimeout(limit);
          land.fetching--;
          landPump();
        });
      }
    };
    // Each frame: the eye's place in the levels' tiles, the windows of
    // levels 1 and 2 (the 4 x 4 tiles nearest the eye: it has 1.5 tiles of
    // its window round it, where its level fades out; a tile leaving it is
    // further than that, and its layer is taken at once), and the fades.
    const landTick = now => {
      if (land.state !== 'ready') return;
      const [lat, lon] = landPlace();
      const px = ((lon / RAD + 180) % 360 + 360) % 360, py = 90 - lat / RAD;
      for (const k of [1, 2]) {
        const L = land.levels[k], x = px / L.deg, y = py / L.deg;
        land.eye[2 * k - 2] = x;
        land.eye[2 * k - 1] = y;
        const w = landWindow(x, y, L.cols, L.rows, land.at[k], 4, k === 1 ? state.selectedAlt : undefined);
        land.at[k] = w.at;
        for (const [ix, iy, slot, needed] of w) landWant(k, ix, iy, 8 + 16 * (k - 1) + slot, needed);
      }
      if (land.relief) {
        const L = land.levels[4];
        const w = landWindow(px / L.deg, py / L.deg, L.cols, L.rows, land.at[4], 2);
        land.at[4] = w.at;
        for (const [ix, iy, slot] of w) landWant(4, ix, iy, COLOUR_LAYERS + GLOBAL + slot);
        if (state.selectedAlt < 200) patchTick(px, py);
        if (land.cover && state.selectedAlt < 68) {
          const c = land.levels[5];
          const tiles = landWindow(px / c.deg, py / c.deg, c.cols, c.rows, land.at[6], 2);
          land.at[6] = tiles.at;
          for (const [ix, iy, slot] of tiles) landWant(5, ix, iy, FIRST_COVER + slot);
        }
      }
      land.fading = 0;
      for (let l = 0; l < LAND_LAYERS; l++) {
        if (land.since[l] === null) land.since[l] = now;
        if (land.since[l] < 0) continue;
        const f = Math.min(1, Math.max(0, (now - land.since[l]) / LAND_FADE));
        land.slots[4 * l + 2] = f;
        if (f < 1) land.fading += 1 - f;
      }
      if (land.parcelSince === null) land.parcelSince = now;
      if (land.parcelSince !== undefined) {
        land.detail = Math.min(1, Math.max(0, (now - land.parcelSince) / LAND_FADE));
        land.fading += 1 - land.detail;
      }
      setGround(land.relief ? groundHeight(land, px, py, state.selectedAlt) : 0);
      landPump();
    };
    // data-land on the hero tells the test tools when the tiles the view
    // wants are on and drawn at their full fade ("ready"), or that one
    // failed ("failed"); "loading" meanwhile, and again when the view wants
    // others, or while a tile waits to be tried again. (Not there without ?land=1.) eased: whether this frame is
    // still easing to the tiles (landEasing).
    const landHero = document.querySelector('.hero');
    const notice = LAND_ON && mapNotice(landHero.querySelector('.map-status'));
    if (LAND_ON) {
      landHero.dataset.land = 'loading';
      notice('loading', false);
    }
    const landSay = eased => {
      const busy = land.state !== 'ready' || land.queue.length || land.fetching || land.putting || land.tries.size || land.fading > 0 || eased || land.photoPending;
      const v = land.state === 'failed' || land.failed.size ? 'failed' : busy ? 'loading' : 'ready';
      if (landHero.dataset.land !== v) landHero.dataset.land = v;
      notice(v, land.state === 'failed');
    };
    const landStop = err => {
      if (lost) return;
      land.state = 'failed';
      if (aerial) aerial.close();
      land.queue.length = 0;
      land.tries.clear();
      land.fading = 0;
      setGround(0);
      for (const t of [land.elevation, land.cover, land.parcels, land.texture, land.one]) if (t) gl.deleteTexture(t);
      land.heights.length = 0;
      land.decode = null;
      console.error('Sky: no land:', err);
      if (wake) wake();
    };
    const landFetch = () => {
      land.state = 'loading';
      const index = fetch(`${LAND_DIR}tiles.json`).then(r => {
        if (!r.ok) throw new Error(`${LAND_DIR}tiles.json: HTTP ${r.status}`);
        return r.json();
      });
      Promise.all([index, prepareLand()]).then(async ([m]) => {
        if (lost) return;
        if (m.size !== 1112 || m.border !== 16 || m.levels.length !== 3) throw new Error('land/tiles.json: not the tiles fs reads');
        // (A level's base: where its tiles are, beside the page if empty; on another host, fetched with CORS. only, if
        // there: the tiles of land that are there, the others left to the coarser level; the test tools' index has
        // it, the page's never.)
        land.relief = RELIEF_ON && m.relief?.length === 2;
        const levels = land.relief ? m.levels.concat(m.relief, m.cover || []) : m.levels;
        land.levels = levels.map(L => ({
          ...L, land: new Set(L.land), only: L.only && new Set(L.only),
          url: new URL(L.base || LAND_DIR, location.href).href,
        }));
        for (const L of land.levels) if (L.base) land.hosts.set(L.url, { probe: null, down: false });
        gl.activeTexture(gl.TEXTURE31);
        land.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.texture);
        land.size = m.size;
        land.mips = Math.floor(Math.log2(m.size)) + 1;
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, land.mips, gl.SRGB8_ALPHA8, m.size, m.size, COLOUR_LAYERS);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (anisotropy) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
        // (A tile's mips are made in land.one and read from land.frame: see landPut.)
        land.one = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, land.one);
        gl.texStorage2D(gl.TEXTURE_2D, land.mips, gl.SRGB8_ALPHA8, m.size, m.size);
        gl.bindTexture(gl.TEXTURE_2D, null);
        land.frame = gl.createFramebuffer();
        gl.activeTexture(gl.TEXTURE0);
        // getError can block on the whole allocation. Let the driver
        // finish first, before any tile upload can consume the error.
        await settle();
        // (Out of memory for the array, some 280 MB: the land stays off, the page goes on.)
        if (gl.getError() === gl.OUT_OF_MEMORY) {
          gl.deleteTexture(land.texture);
          gl.deleteTexture(land.one);
          gl.deleteFramebuffer(land.frame);
          throw new Error('out of memory for the tiles');
        }
        // Request the coarse tile under the aircraft before distant
        // continents. The texture layer still belongs to the same tile.
        const [lat, lon] = landPlace();
        const first = Math.floor((lon / RAD + 180) / 90) % 4 + (lat > 0 ? 0 : 4);
        for (let i = 0; i < 8; i++) {
          const slot = (first + i) % 8;
          landWant(0, slot % 4, Math.floor(slot / 4), slot);
        }
        if (land.relief) reliefStart();
        if (land.relief && land.levels[5]) coverStart();
        if (land.relief) for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 4; ix++) landWant(3, ix, iy, COLOUR_LAYERS + ix + 4 * iy);
        // Some drivers finish compiling on the first draw. Let that
        // happen on the existing one-pixel target before a bitmap
        // upload could block the main thread behind the draw.
        gl.bindFramebuffer(gl.FRAMEBUFFER, material.target);
        gl.useProgram(mapProgram);
        gl.uniform1i(place(mapProgram, 'uHeight'), land.relief ? 30 : 31);
        gl.uniform1i(place(mapProgram, 'uCover'), land.cover ? 22 : 31);
        gl.uniform1i(place(mapProgram, 'uParcels'), 2);
        if (aerial) gl.uniform1i(place(mapProgram, 'uAerial'), 2);
        gl.uniform2f(place(mapProgram, 'uRes'), 1, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(prog);
        land.warm = settle().catch(err => {
          if (!lost) console.warn('Sky: could not wait for the map program:', err);
        }).finally(() => { land.warm = null; });
        land.state = 'ready';
        mark('land tiles.json');
        landPump();
        if (wake) wake();
      }).catch(landStop);
    };
    // A renderer without a GPU (SwiftShader, llvmpipe, Microsoft's Basic
    // Render Driver) would build the cirrus's ice for minutes: it builds it
    // a quarter as wide (40 m a texel), and the fibres drawn in the
    // scene make up for most of it. The name, not a timing, decides, so
    // that one renderer always draws the same.
    const info = gl.getExtension('WEBGL_debug_renderer_info'), renderer = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
    const iceSize = Math.min(Q.ice, software ? ICE_SOFT : ICE, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    // The aircraft's view reads its tables through the GPU's filter: full
    // floats where it can filter them, else half floats (rounded to within 5e-4).
    const fullFloat = !!gl.getExtension('OES_texture_float_linear');
    // The frames and the pictures: half floats where the GPU can draw to those (see picture).
    let fine = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
    // The targets one draw of the air's table writes (see Q_LUT_MRT in fs):
    // all seven parts where the GPU draws into seven at once, else four and three.
    const LUT_MRT = Math.min(gl.getParameter(gl.MAX_DRAW_BUFFERS), gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) >= 7 ? 7 : 4;
    // The map of the middle clouds' rolls (uRolls in fs, see midCells there; the shader "rolls" draws it): rollSize
    // texels square, eight to a roll, 125 m each. Without a GPU a quarter as wide, as the cirrus's ice. (Every
    // WebGL2 has textures of 2048 texels: the GPU's limit is not asked, and a page without middle clouds asks the
    // GPU nothing for them.)
    const rollSize = software ? ROLLS_SOFT : Q.rolls;
    // Whether the GPU draws into the half floats the map is grown in and kept as (asked once, when middle clouds
    // are first wanted: see midLink). Where it does not, there are no rolls: the layer is cells alone.
    let rollable = null;
    const canRoll = () => {
      if (rollable !== null) return rollable;
      rollable = fine;
      if (!rollable) return false;
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.activeTexture(gl.TEXTURE25);
      for (const format of [gl.R16F, gl.RG16F, gl.RGBA16F]) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, 1, 1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        rollable = rollable && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.deleteTexture(t);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(frame);
      return rollable;
    };
    // (Asked before the programs are given to the compilers: later the GPU process is busy with them.)
    if (state.mid > 0) canRoll();

    // A fence can fail before the context-loss event is delivered.
    // Return to the browser between polls so it can handle input.
    const fence = () => {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        alive();
        throw new Error('The GPU could not create a fence.');
      }
      gl.flush();
      return sync;
    };
    const passed = sync => {
      const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === null) {
        alive();
        throw new Error('The GPU could not read a fence.');
      }
      return status === gl.SIGNALED;
    };
    const settle = async () => {
      alive();
      const sync = fence();
      while (!passed(sync)) {
        await nextFrame();
        alive();
      }
      gl.deleteSync(sync);
    };

    // Some drivers keep the browser from presenting a frame while they
    // build a program, even with KHR_parallel_shader_compile. Let the GPU
    // process drain between the large jobs. On Direct3D 11 the compiler
    // works in parallel and these jobs can each take several seconds.
    const parallelD3D = parallel && /Direct3D ?11|D3D11/i.test(renderer);
    const programs = [];
    const names = new Map();
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    // The vertex shader of every program, and the text of a fragment
    // shader: `defs`, lines put after the #version line (withDefines); `mid`,
    // fs with the middle clouds' lines (see sceneSource).
    // A number as a GLSL ES 3.00 float literal that holds the script's value
    // exactly (as near as a float can): the shortest decimal that reads back
    // as the same number, with a decimal point always (1 is 1.0, 1e-7 is
    // 1.0e-7). (toFixed(2) would round 0.125 to 0.13 without a word.)
    const glslFloat = x => {
      if (!Number.isFinite(x)) throw new Error(`no float literal for ${x}`);
      const [m, e] = String(x).split('e');
      return (m.includes('.') ? m : m + '.0') + (e ? 'e' + e : '');
    };
    const weakLook = `vec3(${[...WEAK_CHROMA, DAY_SATURATION - 1].map(glslFloat).join(', ')})`;
    const VS = '#version 300 es\nlayout(location = 0) in vec2 p;\nvoid main() { gl_Position = vec4(p, 0.0, 1.0); }';
    const scenes = new Map();
    const fragment = (id, defs, mid) => {
      // (A last newline: the last line, an #endif, is a directive.)
      const source = shaderText(id).trim() + '\n';
      if (id === 'fs' && !scenes.has(mid)) scenes.set(mid, sceneSource(source, mid));
      const fsrc = id === 'fs' ? scenes.get(mid) : source;
      if (id === 'fs') defs = Object.entries({ ...Q.fs, ORBIT_KM: `vec2(${ORBIT_KM.map(k => k.toFixed(1))})`, DECK_LIGHT: `vec2(${DECK_LIGHT.map(glslFloat)})`, SKY_UNIT: glslFloat(SKY_UNIT), ...(Q.pass > 1 ? { Q_PASS: Q.pass.toFixed(1) } : {}), ...(Q.ciPass > Q.pass ? { Q_CI_PASS: Q.ciPass.toFixed(1) } : {}), ...(Q.ciPass > 1 ? { Q_CI_JITTER: 1 } : {}), ...(Q.frame < 1 ? { Q_FRAME: Q.frame.toFixed(2) } : {}), ...(Q.airLut && fine ? { Q_AIR_LUT: 1, Q_LUT_AZ: Q.airLut[0], Q_LUT_EL: Q.airLut[1], Q_LUT_S: Q.airLut[2], Q_LUT_MRT: LUT_MRT } : {}), ...(mid && rollSize !== ROLLS ? { Q_ROLL_KM: (rollSize * ROLL_TEXEL).toFixed(1) } : {}), ...(GREYS_ON ? { WEAK_LOOK: weakLook } : {}) }).map(([k, v]) => `#define ${k} ${v}\n`).join('') + (defs || '');
      return withDefines(fsrc, defs);
    };
    // (sourceFiles: the files of each program's fragment shader, by source number, for its messages; see nameLog.)
    const sourceFiles = new Map();
    const link = (id, defs, mid = false, vertex = VS) => {
      const prog = gl.createProgram(), shaders = [];
      names.set(prog, id + (defs ? ' (' + defs.replace(/#define /g, '').replace(/\n/g, ', ') + ')' : '') + (mid ? ' with middle clouds' : ''));
      sourceFiles.set(prog, shaderFiles(id));
      for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment(id, defs, mid)]]) {
        shaders.push(compile(type, src));
        gl.attachShader(prog, shaders[shaders.length - 1]);
      }
      gl.linkProgram(prog);
      programs.push([prog, shaders]);
      return prog;
    };
    // For the tools: each program linked so far, by its name, with the
    // text of its fragment shader as compiled (`node tools/sky.mjs d3d
    // programs` compiles them alone).
    // (sources: also the text of the four-layer shadow program where this GPU does not link it, for the glsl check; nothing more is compiled.)
    const FOUR_DEFS = '#define SHADOW_MAP\n#define SHADOW_FOUR';
    const fourLevel = (Q.fs?.Q_SHADOW_TAPS ?? 8) >= 6;
    window.__programs = (sources = false) => [
      ...programs.map(([prog, shaders]) => ({ name: names.get(prog), source: gl.getShaderSource(shaders[1]) })),
      ...(sources && fourLevel && !programs.some(([p]) => names.get(p) === 'fs (SHADOW_MAP, SHADOW_FOUR)') ? [{ name: 'fs (SHADOW_MAP, SHADOW_FOUR)', source: fragment('fs', FOUR_DEFS, false) }] : []),
    ];
    // Throws the compiler's message, or the linker's, if a program failed.
    const check = ([prog, shaders]) => {
      alive();
      const linked = gl.getProgramParameter(prog, gl.LINK_STATUS);
      if (linked) return;
      // (null: the context was lost before its event came.)
      if (linked === null) throw new Error(`The WebGL context was lost (while compiling ${names.get(prog)}).`);
      // (The message names the program, and says what the driver said, or that it said nothing; a
      // compiler's places as file:line, see nameLog.)
      const said = what => new Error(`${names.get(prog)} did not ${what}: ${(what === 'link' ? gl.getProgramInfoLog(prog) : nameLog(gl.getShaderInfoLog(shaders[1]), sourceFiles.get(prog))) || '(no log)'}`);
      if (!gl.getShaderParameter(shaders[0], gl.COMPILE_STATUS)) throw new Error(`${names.get(prog)}: the vertex shader did not compile: ${gl.getShaderInfoLog(shaders[0])}`);
      if (!gl.getShaderParameter(shaders[1], gl.COMPILE_STATUS)) throw said('compile');
      throw said('link');
    };
    // The programs that take longest to compile first (on Direct3D 11, in
    // s: the cirrus's pass 8.6, the scene 8.2, the low clouds' pass 4.7, ice
    // 3.5; the GPU process compiles several at once). The cirrus's pass (see CIRRUS_PASS in fs)
    // and the ice program only if the page starts with cirrus (see
    // buildIce): a sky without cirrus does not wait for their compiler.
    let ciProg = state.cirrus > 0 ? link('fs', '#define CIRRUS_PASS') : null;
    if (!parallelD3D && ciProg) await settle();
    // (With the middle clouds' lines if the page starts with middle clouds: see `mid`.)
    const midFirst = state.mid > 0;
    // Land has its own pass so its textures don't exceed the scene's
    // sampler budget. Compile only after the first picture, alongside
    // the map request. Every startup program stays identical at sea.
    let mapProgram = null;
    const prepareLand = async () => {
      // Give the browser a chance to present the sky before starting
      // the extra compile. Drain it as for the startup programs.
      await nextFrame();
      alive();
      const p = link('fs', '#define LAND_PASS' + (aerial ? '\n#define AERIAL' : ''));
      if (!parallelD3D) await settle();
      const list = [p];
      do {
        await nextFrame();
        alive();
      } while (!through(list));
      checked(list);
      fixedFor(p);
      gl.useProgram(prog);
      mapProgram = p;
    };
    const prog = link('fs', '', midFirst);
    if (!parallelD3D) await settle();
    // Let the compiler discard the other stage of the cloud pass in each
    // draw. The frame program is the key to its light program.
    // From orbit the one program with CELLS still draws both stages.
    const cloudLights = new Map();
    const linkClouds = (defs, mid = false) => {
      const frame = link('fs', defs + '\n#define CLOUD_STAGE 1.0', mid);
      cloudLights.set(frame, link('fs', defs + '\n#define CLOUD_STAGE 0.0', mid));
      return frame;
    };
    const cloudProg = linkClouds('#define CLOUD_PASS');
    if (!parallelD3D) await settle();
    // The middle clouds' programs, all of fs with their lines: the scene
    // that joins them in, their pass (see MID_PASS) and the map of their
    // depth straight up (see MID_MAP). On a page that starts with middle
    // clouds they are compiled with the others, and the scene is theirs. On
    // any other page nothing of them is made until the slider is first
    // raised (see midWanted): such a page compiles and draws what it did
    // before there were middle clouds, call for call.
    // (ready: compiled and set up, see midSetup; for, at: what the map was drawn for, and where.)
    let mid = null;
    // (air: the table of the air's light under them, in place of airProg while there are any; see midUnder in fs.)
    const midLink = () => ({ scene: midFirst ? prog : link('fs', '', true), pass: link('fs', '#define MID_PASS', true), map: link('fs', '#define MID_MAP', true),
      air: !airProg ? null : midFirst ? airProg : link('fs', '#define AIR_LUT', true), ready: false, U: {}, for: '', at: [0, 0] });
    // The map of their rolls is made with them, by programs of its own (see rollParts). progs: those programs (null
    // where the GPU cannot draw the map: no rolls); more: the batches of its draws still to run (see midWanted),
    // null until they start.
    // (midFailed: a program of theirs or of the rolls did not compile, see midWanted.)
    let roll = null, midFailed = false;
    const rollLink = () => ({ progs: canRoll() ? Object.fromEntries(ROLL_DRAWS.map(k => [k, link('rolls', '#define ROLL_' + k)])) : null, more: null });
    const iceProgram = state.cirrus > 0 ? link('ice') : null;
    const noiseProgram = link('noise'), wavesProgram = link('waves'), farProgram = link('far');
    const mean = link('mean', [upscale ? '#define UPSCALE' : '', Q.keys ? '#define KEYS' : ''].filter(Boolean).join('\n')), show = link('show'), meter = link('meter', GREYS_ON ? `#define WEAK_LOOK ${weakLook}` : '');
    // Without parallel compilation, give the browser a paint between
    // the texture builders, shared light maps and optional scene variants.
    if (!parallel) await settle();
    // fs again, as the map of the clouds' shadow (see cloudShadow).
    const shadowProg = link('fs', '#define SHADOW_MAP');
    // And as the map of the tops (see uTops), and as the sky's light on the
    // clouds (see uSkyLight).
    const topsProg = link('fs', '#define TOPS_MAP'), skyProg = link('fs', '#define SKY_LIGHT');
    // And as the table of the air's light (see Q_AIR_LUT), where the level
    // reads it (`airLut`) and the GPU can draw half floats.
    const airProg = Q.airLut && fine ? link('fs', '#define AIR_LUT', midFirst) : null;
    if (midFirst) {
      if (!parallel) await settle();
      mid = midLink();
      roll = rollLink();
    }
    // The programs that read the weather map turned and shifted by cell
    // from orbit (CELLS in fs, see mapCells there): fs again as the scene,
    // the low clouds' pass and the light's maps, and as the middle clouds'
    // scene, pass and map while the page has those (mid). Below ORBIT_KM[0]
    // the page draws with the others, which have none of their code: on
    // Direct3D 11 that code alone, never run, made every frame up to a
    // seventh longer. They are linked once the eye is over CELLS_KM (see
    // cellsWanted), never before: a page that stays below compiles and draws
    // what it did without them, call for call. On a page that starts over
    // CELLS_KM they are linked with the others, and the start waits for them;
    // if one of them fails, the page starts without them (cells.failed).
    // (ready: compiled and set up; since: when, ms, for their share's ease; of: the program of each of the others;
    // S, U: the uniforms of the light's map and of the middle clouds' map, as S and mid.U; failed: one did not
    // compile, and the page stays without them.)
    let cells = null;
    // (Their programs, those of the middle clouds with them.)
    const cellsMidList = () => [cells.mid.scene, cells.mid.pass, cells.mid.map];
    const cellsList = () => [cells.scene, cells.cloud, cells.shadow, ...(cells.mid ? cellsMidList() : [])];
    // (The middle clouds draw, and their programs with CELLS are not yet set up.)
    const cellsMidWait = () => !!(cells.mid && !cells.mid.ready && mid && mid.ready);
    // (One of them that did not compile leaves the page without them; a lost context is thrown on.)
    const cellsFailed = err => {
      if (gl.isContextLost()) throw err;
      cells.failed = true;
      console.error(err);
    };
    const cellsMidLink = () => ({ scene: midFirst ? cells.scene : link('fs', '#define CELLS', true), pass: link('fs', '#define MID_PASS\n#define CELLS', true),
      map: link('fs', '#define MID_MAP\n#define CELLS', true), ready: false });
    const cellsLink = () => {
      cells = { scene: link('fs', '#define CELLS', midFirst), cloud: link('fs', '#define CLOUD_PASS\n#define CELLS'), shadow: link('fs', '#define SHADOW_MAP\n#define CELLS'),
        mid: null, ready: false, since: 0, ease: 0, of: new Map(), S: {}, U: {}, failed: false };
      if (mid) cells.mid = cellsMidLink();
    };
    if (state.alt > CELLS_KM) {
      if (!parallel) await settle();
      cellsLink();
    }
    // The two passes of the enlargement, where the level has it (see the
    // shader "enlarge" and shownSize).
    const cabinPrograms = () => [link('wing', '', false, wingVertex), link('pane')];
    const firstSeat = state.seat ? cabinPrograms() : null;
    // Compile the window only when the viewer enters the Cupola.
    let dome = state.cupola ? link('cupola') : null, drawDome = null;
    const dazzle = link('dazzle');   // the sun's, over the canvas (see the shader)
    const enlarge = Q.enlarge && !NO_ENLARGE ? [link('enlarge'), link('enlarge', '#define SHARPEN')] : null;
    gl.flush();

    // On ANGLE's Direct3D 11 (Chrome and Edge on Windows) the middle
    // clouds' scene takes some 11 s to compile, and the first draw of their
    // air's table into its seven targets compiles it again, while the GPU
    // process (which draws the whole browser) waits 0.6 s. Both are done
    // ahead, on a page that does not start with middle clouds, in a WebGL
    // context of a worker of its own: Chromium's GPU process keeps the
    // programs it has compiled, and their variants, for every context of
    // the page, so that when the slider is first raised, this context's
    // own programs (see midWanted) come from that store in some 0.1 s.
    // This context makes the same calls as without it, call for call. The
    // three small programs, and the table's draw, while the page loads
    // (the GPU process waits for the draw while the long programs still
    // compile); the scene once the first picture is shown (compiled while
    // the page loads, it held the first picture back by 3 s). Elsewhere a
    // program compiles in a second or two (or not into a store that the
    // contexts share), and nothing is done ahead.
    // (ahead: the worker, and whether it is done; see midWanted.)
    const precompile = !midFirst && !software && parallelD3D && navigator.userAgentData;
    const ahead = precompile && prepareMiddle(prepared, canvas, signal, mark, VS,
      () => [[fragment('fs', '#define MID_PASS', true), 1], [fragment('fs', '#define MID_MAP', true), 1],
        ...(fine ? ROLL_DRAWS.map(k => [fragment('rolls', '#define ROLL_' + k), 1]) : []),
        ...(airProg ? [[fragment('fs', '#define AIR_LUT', true), LUT_MRT]] : [])],
      () => fragment('fs', '', true));

    // Runs parts of the GPU's work, [weight, fn], in batches, and waits for
    // the GPU after each: a batch doubles while the GPU gets through it in
    // under 100 ms, and halves when it takes over 250 ms. So a slow GPU is
    // never given seconds of work at once (the GPU process, which draws the
    // whole browser, would stand still that long).
    // (batcher: a call a frame. Each runs the next batch once the GPU is through the last, and says whether any is
    // left, or still with the GPU.)
    // (drawing: between frames that draw the picture (see midWanted), where the time from a batch to its fence is
    // the frames' own. There a batch is 8 to 64: it doubles while its fence has passed by the second frame after it
    // (it is seen a frame late), and halves when it takes more than six.)
    const batcher = (parts, report, drawing = false) => {
      let i = 0, batch = drawing ? 8 : software ? 1 : 4, sync = null, start = 0, calls = 0;
      return () => {
        alive();
        if (sync) {
          calls++;
          if (!passed(sync)) return true;
          gl.deleteSync(sync);
          sync = null;
          const ms = performance.now() - start;
          if (drawing) batch = calls <= 2 ? Math.min(batch * 2, 64) : calls > 6 ? Math.max(8, batch / 2) : batch;
          else batch = ms < 100 ? Math.min(batch * 2, 1024) : ms > 250 ? Math.max(1, batch / 2) : batch;
          report(i / parts.length);
        }
        if (i >= parts.length) return false;
        start = performance.now();
        calls = 0;
        for (let w = 0; i < parts.length && w < batch; i++) {
          w += parts[i][0];
          parts[i][1]();
        }
        sync = fence();
        return true;
      };
    };
    const batches = async (parts, report) => {
      for (const more = batcher(parts, report); more();) await nextFrame();
    };

    // Meanwhile the tables of the CPU, in slices. The table of the depths
    // (`depths`) goes into the air's tables on unit 0 below too.
    // Two table builds, then one completion per program. Some of the
    // programs will already be ready by the time we first poll them.
    const work = programs.length + 2;
    const compiled = n => done('loadGraphics', (2 + n) / work, n + ' / ' + programs.length);
    const forHaze = state.haze;
    // The slices are paced by timers (`soon`), not by frames: a frame comes
    // only every 50 ms or so while the page starts and the GPU is busy, and
    // a slice a frame made the tables take 1.8 s.
    await slices([buildDepths()], share => done('loadGraphics', share / work), soon);
    // The table of multiple scattering, the longest (some 1.1 to 1.5 s in node),
    // reads the first table (`sunDepth`). It goes on beside the others, and
    // while the GPU compiles the programs and draws the textures below; the
    // first frame waits for it. Run after the others, in slices a frame, it
    // held the first picture back by 0.4 s.
    const scattered = slices([buildMultiScatter(forHaze)], () => {}, soon);
    await slices([buildStars(starBytes())], share => done('loadGraphics', (1 + share) / work), soon);
    mark('tables built');

    // The triangle that covers the view, for every program.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // ANGLE on Direct3D 11 compiles a program again at its first draw into
    // more than one target, and the GPU process waits for it (the whole
    // browser stands still): the air's table's program (airProg) took 0.3 to
    // 0.7 s there when first measured, 1.2 s alone on a busy machine (d3d
    // programs, 2026-11-30; see docs/development.md). (The ice program, which took 4.5 to 8 s, draws into one
    // target a draw.) Drawn into a pixel of as many targets (n) as soon as it
    // is done, it is compiled again while the scene's program still
    // compiles, instead of after it.
    const warm = (p, n) => {
      const frame = gl.createFramebuffer(), pixels = [];
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      for (let i = 0; i < n; i++) {
        pixels.push(gl.createTexture());
        gl.bindTexture(gl.TEXTURE_2D, pixels[i]);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, pixels[i], 0);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.drawBuffers(pixels.map((t, i) => gl.COLOR_ATTACHMENT0 + i));
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(p);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(frame);
      for (const t of pixels) gl.deleteTexture(t);
      gl.flush();
    };

    // Without the extension, asking for link status can block the main
    // thread behind the entire queue. Let the driver process the queued
    // commands first. The fence cannot establish link success. Check one
    // program per frame as some drivers may still wait here.
    doing = 'compiling the programs';
    compiled(0);
    if (!parallel) await settle();
    for (let left = programs, told = performance.now(); parallel && left.length;) {
      alive();
      left = left.filter(([p]) => {
        if (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) return true;
        mark(`program ${names.get(p)} compiled`);
        if (p === airProg && gl.getProgramParameter(p, gl.LINK_STATUS)) warm(p, LUT_MRT);
        return false;
      });
      compiled(programs.length - left.length);
      if (timing && left.length && performance.now() - told > 5000) {
        told = performance.now();
        mark(`still compiling ${left.map(([p]) => names.get(p)).join(', ')}`);
      }
      if (left.length) await nextFrame();
    }
    const startCells = cells ? cellsList() : [];
    for (const [i, p] of programs.entries()) {
      if (!startCells.includes(p[0])) check(p);
      else if (!cells.failed) {
        try {
          check(p);
        } catch (err) {
          cellsFailed(err);
        }
      }
      if (!parallel) {
        mark(`program ${names.get(p[0])} compiled`);
        compiled(i + 1);
        await nextFrame();
      }
    }

    // The first uniform lookup can otherwise block on the draw in warm().
    await settle();
    done('loadWeather', 0);
    // Builds a texture's mipmaps, and reads it through them.
    const smooth = target => {
      gl.generateMipmap(target);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    };

    // The cirrus's textures, drawn by the ice program (see Cirrus in
    // docs/design.md): its map on unit 13; its ice on unit 10, seen from
    // afar through the mipmaps and aslant through the GPU's anisotropic
    // filter; the way of the ice's fibres and its age on unit 11. The ice
    // is drawn in pieces (ICE_PIECE square), so
    // that no single draw keeps the GPU long: during the loading, in
    // batches after the noise, if the page starts with cirrus; else when
    // cirrus is first shown, all at once, so that a sky without cirrus never
    // pays for them.
    let buildIce, iceParts;
    {
      let draw, uZ, uSize;
      const locate = program => {
        draw = program;
        uZ = gl.getUniformLocation(draw, 'uZ');
        uSize = gl.getUniformLocation(draw, 'uSize');
      };
      const parts = (piece = ICE_PIECE) => {
        let frame, age;
        // A texture to draw into, bound to its unit.
        const target = (unit, format, size) => {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
          gl.texStorage2D(gl.TEXTURE_2D, Math.log2(size) + 1, format, size, size);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
          gl.viewport(0, 0, size, size);
          gl.uniform2f(uSize, size, size);
        };
        const sharp = () => {
          smooth(gl.TEXTURE_2D);
          if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        };
        const pieces = (z, size) => {
          const parts = [[0, () => {
            gl.uniform1f(uZ, z);
            gl.enable(gl.SCISSOR_TEST);
          }]];
          for (let y = 0; y < size; y += piece) {
            for (let x = 0; x < size; x += piece) {
              parts.push([piece * piece / (NOISE * NOISE), () => {      // weighed as slices of the noise of as many texels
                gl.scissor(x, y, piece, piece);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
              }]);
            }
          }
          parts.push([0, () => gl.disable(gl.SCISSOR_TEST)]);
          return parts;
        };
        return [
          [0, () => {
            gl.useProgram(draw);
            frame = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
            target(13, gl.RGBA8, CI_MAP);
            gl.uniform1f(uZ, -2);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            smooth(gl.TEXTURE_2D);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          }],
          [0, () => {
            gl.useProgram(draw);
            gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
            target(10, gl.RGBA8, iceSize);
          }],
          ...pieces(-3, iceSize),
          [0, () => {
            sharp();
            // The ice's age, from the same field in a draw of its own (unit
            // 15, for a while): it folds into uIceWay.
            target(15, gl.RG8, iceSize);
            age = gl.getParameter(gl.TEXTURE_BINDING_2D);
          }],
          ...pieces(-5, iceSize),
          [0, () => {
            gl.activeTexture(gl.TEXTURE15);
            smooth(gl.TEXTURE_2D);
            target(11, gl.RGBA8, iceSize / 4);
            gl.uniform1i(gl.getUniformLocation(draw, 'uIceIn'), 10);
            gl.uniform1i(gl.getUniformLocation(draw, 'uAgeIn'), 15);
            gl.uniform1f(uZ, -4);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            gl.deleteTexture(age);
            smooth(gl.TEXTURE_2D);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.deleteFramebuffer(frame);
            gl.deleteProgram(draw);
            gl.activeTexture(gl.TEXTURE0);
            gl.useProgram(prog);
          }],
        ];
      };
      if (state.cirrus > 0) {
        // The map at once: some drivers finish a program only at its first
        // draw (see prime), and the ice program is large. Its driver works
        // on it while the noise is built; the rest follows the noise.
        locate(iceProgram);
        iceParts = parts(software ? NOISE : ICE_PIECE);
        iceParts.shift()[1]();
        buildIce = () => {};
      } else {
        buildIce = () => {
          buildIce = () => {};
          // Compiled now, and waited for: the first move of the slider
          // takes that long once.
          locate(link('ice'));
          check(programs[programs.length - 1]);
          for (const [, part] of parts()) part();
          ciProg = link('fs', '#define CIRRUS_PASS');
          check(programs[programs.length - 1]);
          fixedFor(ciProg);
        };
      }
    }

    let updateClimate, localWeather = false;
    const weatherScale = alt => localWeather ? 2 : bigOn(alt);

    // Cloud textures: the 3D noise on unit 2, the weather map on unit 3. The
    // noise program draws them, slice by slice, and the weather map in
    // strips of 64 rows (the scissor), in batches.
    {
      const n = NOISE, m = WEATHER, STRIP = 64;
      gl.activeTexture(gl.TEXTURE2);
      const noise = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, noise);
      gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
      gl.activeTexture(gl.TEXTURE22);
      const heads = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, heads);
      gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
      // The towers' models on unit 30: TOWERS boxes of TOWER texels a side, side by side along x; a slice is a height.
      gl.activeTexture(gl.TEXTURE30);
      const tower = gl.createTexture(), lobes = towerLobes();
      gl.bindTexture(gl.TEXTURE_3D, tower);
      gl.texStorage3D(gl.TEXTURE_3D, 3, gl.R8, TOWER * TOWERS, TOWER, TOWER);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE3);
      const weather = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, weather);
      gl.texStorage2D(gl.TEXTURE_2D, Math.log2(m) + 1, gl.RGBA8, m, m);
      {
        const draw = noiseProgram;
        gl.useProgram(draw);
        const uZ = gl.getUniformLocation(draw, 'uZ'), uSize = gl.getUniformLocation(draw, 'uSize');
        const uLobes = gl.getUniformLocation(draw, 'uLobes'), uTower = gl.getUniformLocation(draw, 'uTower');
        const target = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, n, n);
        gl.uniform1f(uSize, n);
        const parts = [];
        for (let z = 0; z < n; z++) {
          parts.push([1, () => {
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise, 0, z);
            gl.uniform1f(uZ, (z + 0.5) / n);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // (The heads' slice with it: a part of its own made the batches as many again, and each waits a frame.)
            gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, heads, 0, z);
            gl.uniform1f(uZ, 2 + (z + 0.5) / n);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            // (And a slice of each tower.)
            if (z < TOWER) {
              gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tower, 0, z);
              gl.uniform1f(uZ, 3 + (z + 0.5) / TOWER);
              gl.uniform1f(uSize, TOWER);
              // (128 lobes to a draw, the length of uLobes; the draws after the first keep the larger value: the union.)
              lobes.forEach((l, v) => {
                gl.viewport(v * TOWER, 0, TOWER, TOWER);
                for (let i = 0; i < l.length; i += 512) {
                  if (i) { gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); }
                  gl.uniform4fv(uLobes, l.subarray(i, i + 512));
                  gl.uniform2f(uTower, Math.min(l.length - i, 512) / 4, v * TOWER);
                  gl.drawArrays(gl.TRIANGLES, 0, 3);
                }
                gl.disable(gl.BLEND);
                gl.blendEquation(gl.FUNC_ADD);
              });
              gl.viewport(0, 0, n, n);
              gl.uniform1f(uSize, n);
            }
          }]);
        }
        parts.push([0, () => {
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, weather, 0);
          gl.viewport(0, 0, m, m);
          gl.uniform1f(uSize, m);
          gl.uniform1f(uZ, -1);
          gl.enable(gl.SCISSOR_TEST);
        }]);
        for (let y = 0; y < m; y += STRIP) {
          parts.push([STRIP * m / (n * n), () => {      // weighed as slices of as many texels
            gl.scissor(0, y, m, STRIP);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }]);
        }
        parts.push([0, () => {
          gl.disable(gl.SCISSOR_TEST);
        }]);
        doing = 'building the noise and the weather map';
        await batches(parts, share => done('loadWeather', share / 3));
        mark('noise and weather built');
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(target);
        gl.deleteProgram(draw);
      }
      smooth(gl.TEXTURE_2D);
      // far's map on unit 12 (uFar in fs, see there; the shader "far" draws it from the weather map's levels 5 and
      // 6): full floats where the GPU can draw and filter them, else half floats, else 8 bits. (Half floats come
      // out of the GPU's filter as half floats, in steps of 1 / 2048: the noise moves by up to 10 m at each.)
      {
        const draw = farProgram, target = gl.createFramebuffer();
        // Keep the original 128² map in its own level. With land enabled,
        // level 0 can hold a 512² map centred on the aircraft. Some scene
        // variants already use all sixteen fragment samplers.
        const level = LAND_ON ? 2 : 0, size = FAR_MAP << level;
        let far;
        gl.activeTexture(gl.TEXTURE12);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        const floats = fullFloat && gl.getExtension('EXT_color_buffer_float');
        for (const format of [...(floats ? [gl.RGBA32F] : []), ...(fine ? [gl.RGBA16F] : []), gl.RGBA8]) {
          far = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, far);
          gl.texStorage2D(gl.TEXTURE_2D, level + 1, format, size, size);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, level ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, far, level);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
          gl.deleteTexture(far);
        }
        gl.useProgram(draw);
        gl.uniform1i(gl.getUniformLocation(draw, 'uWeather'), 3);
        // Even unused samplers of different types need separate units.
        gl.uniform1i(gl.getUniformLocation(draw, 'uMonths'), 2);
        gl.uniform1i(gl.getUniformLocation(draw, 'uGround'), 3);
        gl.uniform1f(gl.getUniformLocation(draw, 'uSize'), FAR_MAP);
        gl.viewport(0, 0, FAR_MAP, FAR_MAP);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteFramebuffer(target);
        if (LAND_ON) updateClimate = climateMap(gl, draw, far, size);
        else gl.deleteProgram(draw);
      }
      gl.activeTexture(gl.TEXTURE2);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE22);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE30);
      smooth(gl.TEXTURE_3D);
      gl.activeTexture(gl.TEXTURE0);
    }

    // The map of the rolls, on unit 25 (RG16F with its mipmaps, repeating; see the shader "rolls" for what it holds
    // and how it is grown): the fields and the noise, then ROLL_STEPS * ROLL_STAGES stages of two draws each, then
    // the map itself. Three textures take turns as the last stage, the one before and the next (R16F: with half
    // floats the pattern is the one of full floats, their correlation 0.99985), each on a unit of its own (19, 21,
    // 26), the Laplacian on 28 and the fields on 5 (RGBA16F), while the map is grown: a stage only says which unit is
    // which. All of it takes the GPU some 15 ms at 1024 texels square (482 draws; measured on an RTX 3090, on GL and
    // on Direct3D 11, with the prototype of #144).
    // P: its programs (roll.progs). The parts are for batches or a batcher: a part leaves unit 0 active, and sets
    // the viewport and the program it needs itself, so the frames may draw between two of them (see midWanted).
    const rollParts = P => {
      const n = rollSize, h2 = (Math.PI / 4) ** 2, s = ROLL_STAGES;
      // The longest explicit step: 2 over the largest factor of the right-hand side's linear part, that of the
      // wave of two texels along both axes where rolls are narrowest and eps lowest (9-point Laplacian -16 / 3 h^2,
      // the direction's term 4 / h^2); 0.9 of it for safety. A super-step is (s^2 + s) / 2 of those.
      const top = (16 / (3 * h2) - (1 - ROLL[3]) ** 2) ** 2 - ROLL[1] * (1 - ROLL[2]) + ROLL[0] * 4 / h2;
      const dt = 0.9 * 2 / top * (s * s + s) / 2, w1 = 2 / (s * s + s);
      const U = {}, made = [];
      let cur = 0, prev = 0;
      // (A texture on its unit, and the framebuffer that draws into it.)
      const target = (unit, format, levels = 1) => {
        const t = { unit, texture: gl.createTexture(), target: gl.createFramebuffer() };
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t.texture);
        gl.texStorage2D(gl.TEXTURE_2D, levels, format, n, n);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
        made.push(t);
        return t;
      };
      const draw = (name, into, uniforms) => {
        gl.useProgram(P[name]);
        for (const [u, ...v] of uniforms) gl['uniform' + (v.length === 1 ? '1i' : v.length + 'f')](U[name][u], ...v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, into.target);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      let fields, lap, par, map;
      const parts = [[0, () => {
        for (const name in P) {
          U[name] = Object.fromEntries(['uMask', 'uRoll', 'uY', 'uY2', 'uL', 'uP', 'uStage'].map(u => [u, gl.getUniformLocation(P[name], u)]));
          gl.useProgram(P[name]);
          gl.uniform1i(U[name].uMask, n - 1);
          gl.uniform4fv(U[name].uRoll, ROLL);
        }
        fields = [19, 21, 26].map(unit => target(unit, gl.R16F));
        lap = target(28, gl.R16F);
        par = target(5, gl.RGBA16F);
        map = target(25, gl.RG16F, Math.log2(n) + 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.viewport(0, 0, n, n);
        draw('FIELDS', par, []);
        draw('SEED', fields[0], []);
      }]];
      for (let k = 0; k < ROLL_STEPS; k++) {
        for (let st = 1; st <= s; st++) {
          // (The first stage of a step reads the step's start alone; a later one the last two.)
          const mu = st === 1 ? 1 : (2 * st - 1) / st, nu = st === 1 ? 0 : -(st - 1) / st;
          parts.push([1, () => {
            const before = st === 1 ? cur : prev, next = [0, 1, 2].find(i => i !== cur && i !== before);
            gl.viewport(0, 0, n, n);
            draw('LAP', lap, [['uY', fields[cur].unit]]);
            draw('STAGE', fields[next], [['uY', fields[cur].unit], ['uY2', fields[before].unit], ['uL', lap.unit], ['uP', par.unit], ['uStage', mu, nu, mu * w1 * dt]]);
            prev = cur;
            cur = next;
          }]);
        }
      }
      parts.push([0, () => {
        gl.viewport(0, 0, n, n);
        draw('MAP', map, [['uY', fields[cur].unit], ['uP', par.unit]]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(null);
        for (const t of made) {
          gl.deleteFramebuffer(t.target);
          if (t !== map) gl.deleteTexture(t.texture);
        }
        for (const name in P) gl.deleteProgram(P[name]);
        gl.activeTexture(gl.TEXTURE25);
        smooth(gl.TEXTURE_2D);
        gl.activeTexture(gl.TEXTURE0);
      }]);
      return parts;
    };
    // (Without them: a texel of nought, which fs reads as no rolls.)
    const noRolls = () => {
      gl.activeTexture(gl.TEXTURE25);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, 1, 1);
      gl.activeTexture(gl.TEXTURE0);
    };
    if (roll) {
      if (roll.progs) {
        doing = 'growing the rolls';
        await batches(rollParts(roll.progs), () => {});
        mark('rolls grown');
      } else noRolls();
      roll.more = () => false;
    }

    if (iceParts) {
      doing = 'building the cirrus';
      await batches(iceParts, share => done('loadWeather', (1 + share) / 3));
      mark('cirrus built');
    }

    done('loadWeather', 2 / 3);
    // The maps of the waves on the sea, on unit 4, drawn by their own
    // program: layer 0 the waves, layer 1 the fields of roughness and foam.
    {
      const n = 512, T = gl.TEXTURE_2D_ARRAY;
      gl.activeTexture(gl.TEXTURE4);
      const waves = gl.createTexture();
      gl.bindTexture(T, waves);
      gl.texStorage3D(T, Math.log2(n) + 1, gl.RGBA8, n, n, 2);
      const draw = wavesProgram;
      gl.useProgram(draw);
      gl.uniform1f(gl.getUniformLocation(draw, 'uSize'), n);
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, n, n);
      for (let layer = 0; layer < 2; layer++) {
        gl.uniform1i(gl.getUniformLocation(draw, 'uLayer'), layer);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, waves, 0, layer);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteProgram(draw);
      gl.generateMipmap(T);
      gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (aniso) gl.texParameterf(T, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
      gl.activeTexture(gl.TEXTURE0);
    }
    await settle();
    await scattered;
    setBuiltHaze(forHaze);
    mark('waves built');
    done('loadFrame', 0);

    gl.useProgram(prog);
    const U = n => gl.getUniformLocation(prog, n);
    // The uniforms that stay, set on the scene's program and kept to set
    // on the cirrus's pass (fixedFor), which is built from the same shader.
    const fixed = [];
    const C = (method, name, ...args) => {
      fixed.push([method, name, args]);
      gl[method](U(name), ...args);
    };
    const fixedFor = p => {
      gl.useProgram(p);
      for (const [method, name, args] of fixed) gl[method](gl.getUniformLocation(p, name), ...args);
      gl.useProgram(prog);
    };
    C('uniform1i', 'uNoise', 2);
    C('uniform1i', 'uHeads', 22);
    C('uniform1i', 'uTower', 30);
    C('uniform1i', 'uWeather', 3);
    C('uniform1i', 'uFar', 12);
    C('uniform1i', 'uWaves', 4);
    C('uniform1i', 'uIce', 10);
    C('uniform1i', 'uIceWay', 11);
    C('uniform1i', 'uCiMap', 13);
    // Two programs, one unit: the tile array in the land pass, its
    // integer output in the scene. No extra sampler in the scene.
    C('uniform1i', 'uLand', 31);
    C('uniform1i', 'uSurface', 31);
    if (LAND_ON) C('uniform4fv', 'uLandRGB', landBasis());
    C('uniform4fv', 'uBR', new Float32Array(BR));
    C('uniform4fv', 'uBO', new Float32Array(BO));
    C('uniform4fv', 'uWL', new Float32Array(WL.map(l => l / 550)));
    C('uniform4fv', 'uMA', new Float32Array(MA));
    C('uniform1f', 'uNight', NIGHT);
    C('uniform4fv', 'uAurLines', new Float32Array(LINES.flatMap(l => [...l])));
    C('uniform3f', 'uEcliptic', 0, -Math.sin(OBLIQUITY), Math.cos(OBLIQUITY));
    C('uniform4fv', 'uWR', new Float32Array(W[0]));
    C('uniform4fv', 'uWG', new Float32Array(W[1]));
    C('uniform4fv', 'uWB', new Float32Array(W[2]));
    C('uniform4fv', 'uWS', new Float32Array(WS));
    // The air's tables (uMS), on unit 0: the multiple scattering from y = 0,
    // drawn in at each haze (see draw), and the depths of depthToTop from
    // y = MS_GROUPS NH, DEPTH_MU x DEPTH_R.
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, fullFloat ? gl.RGBA32F : gl.RGBA16F, DEPTH_MU, MS_GROUPS * NH + DEPTH_R, 0, gl.RGBA, gl.FLOAT, null);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, MS_GROUPS * NH, DEPTH_MU, DEPTH_R, gl.RGBA, gl.FLOAT, depths);
    C('uniform1i', 'uMS', 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRID * SLOTS, GRID, 0, gl.RGBA, gl.FLOAT, starData);
    C('uniform1i', 'uStars', 1);
    gl.activeTexture(gl.TEXTURE0);
    // Unit 18: what the first stage of the clouds' light keeps.
    C('uniform1i', 'uLightMap', 18);
    C('uniform2fv', 'uLogRange', LOG_RANGE);
    let tableHaze = null;
    // The exposure, log2 (null until the first picture has been metered),
    // and what the first picture is drawn at to meter it (see prime).
    let logE = null, firstE = 0;
    // The white balance (see balanceFor): the one the meter last asked for,
    // and the one shown, which follows it (null until the first picture
    // has been metered). window.__balance reads the one of the last frame.
    let balTarget = DAY_BALANCE, bal = null;
    // What the last picture was drawn with (the meter's program undoes it to
    // read the picture's colour before the balance): the exposure shown
    // (log2), the look's power, the balance, the saturation.
    const shownWith = { shown: 0, look: AIR_LOOK, balance: DAY_BALANCE, saturation: 1 };
    Object.defineProperty(window, '__balance', { configurable: true, get: () => bal });
    // ?expo=L in the address pins it at L (log2, for tests: the tools compare
    // a flight with a still at the exposure the flight ended with). Without
    // it, expo is null and the meter sets the exposure. window.__exposure
    // reads the exposure of the last frame (log2), pinned or not.
    const pinned = new URLSearchParams(location.search).get('expo');
    const pin = pinned !== null && pinned !== '' && isFinite(pinned) ? +pinned : null;
    Object.defineProperty(window, '__exposure', { configurable: true, get: () => logE });
    // The uniforms of fs's programs (the scene's, the cirrus's pass), by name.
    const places = new Map();
    const place = (p, name) => {
      let m = places.get(p);
      if (!m) places.set(p, m = new Map());
      if (!m.has(name)) m.set(name, gl.getUniformLocation(p, name));
      return m.get(name);
    };
    const set = (p, list) => {
      for (const [method, name, ...args] of list) gl[method](place(p, name), ...args);
    };
    // Draws the view at the stage `stage` (see uStage in fs), w by h pixels,
    // into vw by vh of the bound framebuffer (the first stage draws a quarter
    // of the pixels), with the uniforms of the frame `each` (its jitter and
    // number, the depth maps' shifts) besides the view's. For the frame
    // (stage 1), the passes first, the cirrus's and the low clouds' (see
    // passTarget), then the frame into shot (see render).
    // The aurora of this frame (auroraFor), or null; its pass's program, linked the first time one can show (the
    // frames go on without it until it is compiled). A pixel of the pass for AURORA_PASS by AURORA_PASS of the frame's.
    const AURORA_PASS = 2;
    let aurora = null, auroraProg = null, auroraReady = false;
    const auroraWanted = () => {
      if (auroraReady) return false;
      if (!auroraProg) {
        auroraProg = link('aurora', `#define STEPS 64\n#define AURORA_PASS ${AURORA_PASS.toFixed(1)}`);
        gl.flush();
      }
      if (!through([auroraProg])) return true;
      checked([auroraProg]);
      auroraReady = true;
      return false;
    };
    // A complete one-pixel texture keeps the integer sampler valid before
    // the map is visible. Uploads into land.one also use this binding.
    const material = { tex: null, target: null, w: 0, h: 0 };
    const materialSize = (w, h) => {
      gl.activeTexture(gl.TEXTURE31);
      if (w === material.w && h === material.h) gl.bindTexture(gl.TEXTURE_2D, material.tex);
      else {
        if (material.tex) gl.deleteTexture(material.tex);
        material.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, material.tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        material.target ||= gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, material.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, material.tex, 0);
        if (w > 1 && gl.getError() !== gl.NO_ERROR) throw new Error('cannot allocate the land pass');
        complete('the land pass');
        material.w = w; material.h = h;
      }
      gl.activeTexture(gl.TEXTURE0);
    };
    const hasPasses = (v, midOn) => (state.cirrus > 0 && ciProg) || v.cloud > 0 || midOn || aurora;
    const draw = (...args) => drawSteps(...args).next();
    function* drawSteps(v, cam, w, h, each, stage, vw = w, vh = h, probe = false) {
      const turned = cellsShare(v.alt);
      if (tableHaze !== builtHaze) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NMU, MS_GROUPS * NH, gl.RGBA, gl.FLOAT, msData);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, NMU, 0, HZ_NA * NMU, HZ_NE * NH, gl.RGBA, gl.FLOAT, hazeData);
        tableHaze = builtHaze;
      }
      gl.viewport(0, 0, vw, vh);
      let mapped = mapProgram && land.state === 'ready' && land.tiles > 0;
      // When there is room, two texels above the picture hold the
      // fractions of the sun and moon not hidden behind a ridge.
      const rows = land.relief && h < rowLimit ? h + 1 : h;
      if (stage === 1) {
        if (mapped) {
          try {
            materialSize(w, rows);
          } catch (err) {
            landStop(err);
            material.w = material.h = 0;
            mapped = false;
          }
        }
        if (!mapped) materialSize(1, 1);
      }
      const axes = LAND_ON && landAxes();
      const here = mapped && land.relief && groundOrigin(axes, RG);
      const view = [
        ['uniform2f', 'uRes', w, h],
        ['uniformMatrix3fv', 'uCam', false, cam],
        ['uniform1f', 'uTan', Math.tan(v.fov / 2)],
        ['uniform3fv', 'uSun', state.sun],
        ['uniform1f', 'uSunI', state.sunOn],
        ['uniform3fv', 'uMoon', state.moon],
        ['uniform1f', 'uMoonI', state.moonI * moonAirFor()],
        ['uniformMatrix3fv', 'uSky', false, state.sky],
        ['uniform1f', 'uHaze', state.haze],
        ['uniform1f', 'uExposure', 2 ** (shownWith.shown = shownFor(logE ?? firstE))],
        ['uniform1f', 'uLook', shownWith.look = v.look],
        ['uniform3fv', 'uBalance', shownWith.balance = bal ?? DAY_BALANCE],
        ['uniform1f', 'uSaturation', shownWith.saturation = saturationFor()],
        ['uniform1f', 'uNightEye', nightEyeFor(logE ?? firstE)],
        ['uniform1f', 'uNightGrey', nightGreyFor(logE ?? firstE)],
        ['uniform1f', 'uNightDark', nightDarkFor(logE ?? firstE)],
        ['uniform1f', 'uStarMoon', starMoonFor()],
        ['uniform2fv', 'uStarGap', starGapFor(logE ?? firstE)],
        ['uniform1f', 'uStarRows', upscale && Q.frame === 1 ? drawSize[1] : h],
        ['uniform1f', 'uMoonLux', state.moonI > 0 ? moonLux() : 0],
        ['uniform1f', 'uMoonTop', state.moonI],
        ['uniform1f', 'uAurora', aurora ? AURORA_PASS : 0],
        ...(aurora ? [['uniform4fv', 'uAurLight', aurora.light], ['uniform3f', 'uAurTo', ...aurora.from]] : []),
        ['uniform1f', 'uAlt', v.alt],
        ['uniform1f', 'uCloud', v.cloud],
        ['uniform2fv', 'uLowLimit', lowLimit()],
        ['uniform4fv', 'uLow', lowUniform()],
        ['uniform1f', 'uLowTowers', state.low.towers],
        ['uniform1f', 'uWet', state.low.wet],
        ['uniform1f', 'uWind', state.wind],
        ['uniform2fv', 'uDrift', state.drift],
        ['uniform2fv', 'uPlace', state.place],
        ['uniform2f', 'uBigOn', weatherScale(v.alt), turned],
        ['uniform1f', 'uCirrus', state.cirrus],
        ['uniform3fv', 'uLight', state.light],
        ['uniform1f', 'uLightI', state.lightI],
        ['uniform1f', 'uLightShare', state.lightShare],
        ['uniform2fv', 'uCiLights', ciLightsFor(v.alt)],
        ['uniform1f', 'uStage', stage],
        ...(LAND_ON ? [
          ['uniformMatrix3fv', 'uLandFrame', false, new Float32Array(axes)],
          ['uniform1f', 'uLandOn', mapped ? land.relief ? 2 : 1 : 0],
          ['uniform4fv', 'uLandSlot', land.slots], ['uniform4fv', 'uLandEye', land.eye],
        ] : []),
        ...(here ? [
          ['uniform3iv', 'uWholeKm', here.whole], ['uniform3fv', 'uPartKm', here.part],
          ['uniform4fv', 'uCoverOrigin', here.cover], ['uniform4fv', 'uParcelOrigin', here.parcel],
          ['uniform1f', 'uDetail', land.detail || 0],
        ] : []),
        ...each,
      ];
      // The depth test lets the shaders' depth be written (Th, Tc, the distance).
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.ALWAYS);
      const pass = (p, layer) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, passes.targets[layer]);
        gl.useProgram(p);
        set(p, view);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const midOn = !!mid && mid.ready && state.mid > 0;
      if (stage === 1) {
        if (mapped) {
          gl.viewport(0, 0, w, rows);
          gl.bindFramebuffer(gl.FRAMEBUFFER, material.target);
          gl.useProgram(mapProgram);
          set(mapProgram, view);
          if (aerial) aerial.draw(mapProgram, place);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.viewport(0, 0, vw, vh);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
      }
      if (stage === 1 && hasPasses(v, midOn)) {
        // (The cirrus's may be coarser still: ciPass, Q_CI_PASS in fs.)
        const ciPass = Q.ciPass || Q.pass;
        if (ciPass > 1) gl.viewport(0, 0, Math.ceil(w / ciPass), Math.ceil(h / ciPass));
        if (state.cirrus > 0 && ciProg) {
          pass(ciUse || ciProg, 0);
          if (probe) yield;
        }
        if (ciPass !== Q.pass) gl.viewport(0, 0, Math.ceil(w / Q.pass), Math.ceil(h / Q.pass));
        if (v.cloud > 0) {
          pass(variant(cloudUse, turned), 1);
          if (probe) yield;
        }
        if (midOn) {
          gl.viewport(0, 0, Math.ceil(w / Q.pass), Math.min(passes.h, Math.ceil(h / Q.pass) + 1));
          pass(variant(mid.pass, turned), 2);
          if (probe) yield;
        }
        if (aurora) {
          gl.viewport(0, 0, Math.ceil(w / AURORA_PASS), Math.ceil(h / AURORA_PASS));
          gl.bindFramebuffer(gl.FRAMEBUFFER, passes.targets[3]);
          gl.useProgram(auroraProg);
          set(auroraProg, [...view.filter(u => ['uRes', 'uCam', 'uTan', 'uAlt'].includes(u[1])), ...each.filter(u => ['uJitter', 'uPass'].includes(u[1])), ...aurora.uniforms]);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        if (ciPass > 1 || midOn || aurora) gl.viewport(0, 0, vw, vh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
      }
      // The first stage of the clouds' light is the clouds' pass's, the
      // sky's light on the clouds skyProg's (into the bound framebuffer).
      // (The scene with the middle clouds only while there are any.)
      let p = variant(stage === 0 ? cloudUse : stage === 2 ? skyProg : stage === 3 ? (midOn ? mid.air : airProg) : sceneUse !== prog ? sceneUse : midOn ? mid.scene : prog, turned);
      if (stage === 0) p = cloudLights.get(p) || p;
      gl.useProgram(p);
      set(p, view);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog);
      gl.disable(gl.DEPTH_TEST);
    };
    // The passes before the scene for a frame of w by h pixels (see
    // uPasses in fs): `old` if it has that size, else a new one in its
    // place. Two layers, the cirrus's and the low clouds' (and a third, the
    // middle clouds', once the page has those): their numbers on unit 16,
    // their depths (Th, Tc, Tm) on unit 17, where the scene reads them; a
    // framebuffer for each layer.
    // Throws if the bound framebuffer cannot be drawn into: else every draw
    // into it would fail, and the page would show nothing, or black.
    const complete = what => {
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`The GPU cannot draw into ${what}: framebuffer status 0x${status.toString(16)}.`);
    };
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    alive();
    const rowLimit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), viewport[1]);
    let passes = null;
    const passTarget = (old, w, h, layers) => {
      if (old && old.w === w && old.h === h && old.targets.length === layers) return old;
      if (old) {
        old.targets.forEach(t => gl.deleteFramebuffer(t));
        gl.deleteTexture(old.bits);
        gl.deleteTexture(old.depth);
      }
      const c = { w, h, targets: Array.from({ length: layers }, () => gl.createFramebuffer()), bits: gl.createTexture(), depth: gl.createTexture() };
      for (const [unit, texture, format] of [[16, c.bits, gl.RGBA32UI], [17, c.depth, gl.DEPTH_COMPONENT32F]]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, w, h, layers);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      }
      gl.activeTexture(gl.TEXTURE0);
      c.targets.forEach((t, layer) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, c.bits, 0, layer);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, c.depth, 0, layer);
        complete('the passes before the scene (RGBA32UI and DEPTH_COMPONENT32F layers)');
      });
      return c;
    };
    // Fits the canvas and the picture (drawSize) to their place on the
    // page. Returns 0 when it has no place, 2 when a size has changed, else 1.
    let drawSize = [0, 0];
    const device = Q.enlarge && !NO_ENLARGE ? devicePixels(canvas) : null;
    const fit = () => {
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return 0;
      const d = drawnSize(cw, ch, Q), [w, h] = NO_ENLARGE ? d : shownSize(cw, ch, Q, d, device && device.size);
      if (canvas.width === w && canvas.height === h && drawSize[0] === d[0] && drawSize[1] === d[1]) return 1;
      drawSize = d;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return 2;
    };

    // The aircraft's view. Each frame is drawn into a texture, joins the
    // picture so far in a second one (the shader "mean"), and that picture
    // is copied to the canvas (the shader "show"). The textures hold half
    // floats where the GPU can draw to those (eight times finer steps than
    // 8 bits, so the mean of many frames stays smooth); else 8 bits. Each
    // has a second texture of 8 bits for the distances and the counts.
    const uSteps = U('uSteps');
    const M = {};
    gl.useProgram(mean);
    for (const n of ['uRes', 'uCam', 'uTan', 'uAlt', 'uCamPast', 'uTanPast', 'uResPast', 'uWay', 'uTrust', 'uSteps', 'uPass', 'uMoving', ...(upscale ? ['uJitter', 'uFrameRes'] : [])]) {
      M[n] = gl.getUniformLocation(mean, n);
    }
    // Texture units 6 to 9: the new frame and the picture so far.
    ['uFrame', 'uFrameAux', 'uPast', 'uPastAux'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(mean, n), 6 + i));
    gl.useProgram(show);
    gl.uniform1i(gl.getUniformLocation(show, 'uPicture'), 6);
    const uSize = gl.getUniformLocation(show, 'uSize'), uDither = gl.getUniformLocation(show, 'uDither');
    // The sun's dazzle (the shader "dazzle"): the picture and the last frame.
    const D = Object.fromEntries(['uSize', 'uSun', 'uTan', 'uLook', 'uCabin', 'uWindow', 'uCovered'].map(n => [n, gl.getUniformLocation(dazzle, n)]));
    gl.useProgram(dazzle);
    ['uPicture', 'uFrame', 'uWing'].forEach((n, i) => gl.uniform1i(gl.getUniformLocation(dazzle, n), 6 + i));
    // The enlargement's: its programs' uniforms, and the texture of the
    // canvas's size its first pass draws into (made when first needed).
    const E = enlarge && { size: enlarge.map(p => gl.getUniformLocation(p, 'uSize')), sharp: gl.getUniformLocation(enlarge[1], 'uSharp'),
      dither: gl.getUniformLocation(enlarge[1], 'uDither'), big: null };
    if (E) for (const p of enlarge) {
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uPicture'), 6);
    }
    // How much it sharpens a still picture: half a stop less than the most
    // (uSharp). While the view moves it does not, and after it stops it
    // comes in as the picture settles, over settleFrames (still: frames
    // since the view moved): the noise of a picture in flight, sharpened,
    // crossed it in fine hatching that moved from frame to frame. (A change
    // of the light alone keeps it: the picture stays as sharp.)
    const SHARP = 2 ** -0.5;
    const enlarged = (w, h) => {
      if (E.big && E.big.w === w && E.big.h === h) return E.big;
      if (E.big) {
        gl.deleteFramebuffer(E.big.target);
        gl.deleteTexture(E.big.texture);
      }
      const b = E.big = { w, h, target: gl.createFramebuffer(), texture: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, b.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fine ? gl.RGBA16F : gl.RGBA8, w, h);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.texture, 0);
      complete('the enlarged picture');
      return b;
    };
    gl.useProgram(prog);
    // The meter: METER blocks of the picture, drawn into a small target, and
    // read back METER_LAG frames later, by which time the GPU has long drawn
    // them: the read does not wait for the GPU's work, only for a round trip
    // to the GPU process (about 2 ms here), so the meter is read at most every
    // METER_MS of the page's time. Counting frames rather than polling a fence
    // keeps the page's frames the same from run to run under a stepped clock.
    gl.useProgram(meter);
    gl.uniform1i(gl.getUniformLocation(meter, 'uPicture'), 6);
    gl.uniform2fv(gl.getUniformLocation(meter, 'uBlocks'), METER);
    gl.uniform1i(gl.getUniformLocation(meter, 'uFar'), 12);
    const meterRegional = gl.getUniformLocation(meter, 'uRegional');
    // Only the map needs an extra row. This avoids a second GPU read
    // for the local layer used by white balance and the wing.
    const meterRows = METER[1] + (LAND_ON ? 1 : 0);
    const meterDrawn = ['uBalance', 'uLook', 'uSaturation'].map(name => gl.getUniformLocation(meter, name));
    gl.useProgram(prog);
    const blocks = { target: gl.createFramebuffer(), texture: gl.createTexture() };
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, blocks.texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, METER[0], meterRows);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, blocks.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const meterBytes = new Uint8Array(METER[0] * meterRows * 4);
    const levels = new Float64Array(METER[0] * METER[1]);
    // The exposure the meter last asked for (log2); the frames since the
    // blocks were drawn (null: none waiting).
    let target = null, waiting = null;
    // An asynchronous reading can outlive a change of location or mode.
    // Use the flight origin here so the meter keeps up during a flight.
    let climateSite = '', meterSite;
    // The exposure the metered picture was drawn at (log2: see shownWith).
    let metered = 0;
    const readMeter = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.readPixels(0, 0, METER[0], meterRows, gl.RGBA, gl.UNSIGNED_BYTE, meterBytes);
      levelsOf();
    };
    const levelsOf = () => {
      const extra = 4 * levels.length;
      if (localWeather && meterBytes[extra + 3]) state.localLow = meterBytes[extra] / 255;
      for (let i = 0; i < levels.length; i++) {
        levels[i] = LOG_RANGE[0] + (LOG_RANGE[1] - LOG_RANGE[0]) * (meterBytes[4 * i] * 256 + meterBytes[4 * i + 1]) / 65535;
      }
      target = exposureFor(levels, near, below);
      // The colour of the light the frame is lit by, relative to
      // daylight's: the mean of each block's (litBy's), weighed by the
      // block's light, as a camera's mean of the picture.
      // Where the ray meets the planet, what the air before it does not
      // give is the sea's and the clouds', lit from above. What the rods
      // see has no colour: their share of a block (as main in fs takes it,
      // from its luminance and the night eye) counts as daylight's colour.
      // The picture's own colour (see PICTURE_SHARE): the mean of the
      // blocks' colours before the balance, as the meter's program read
      // them, each by its light as far as the picture shows it and less
      // its rods' share.
      const est = [0, 0, 0], eye = nightEyeFor(logE ?? firstE), grey = nightGreyFor(logE ?? firstE);
      const seen = [0, 0, 0], white = PICTURE_WHITE / 2 ** metered;
      let light = 0, dim = 0;
      const limit = LAND_ON && land.state === 'ready' && state.sunOn ? landLimit(state.elev) : 0;
      let daylight = 0, warm = 0;
      for (let i = 0; i < levels.length; i++) {
        const l = 2 ** levels[i], y = lumOf(litAir.subarray(3 * i, 3 * i + 3)), cd = CD * l;
        const rods = eye * (ROD_HALF / (ROD_HALF + cd) * (1 - grey) + grey * (1 - smooth01(Math.log(cd / MESOPIC[0]) / Math.log(MESOPIC[1] / MESOPIC[0]))));
        const air = litHit[i] ? Math.min(1, ISUN * y / l) : 1, yl = litHit[i] ? lumOf(litLevel.subarray(3 * i, 3 * i + 3)) : 0;
        const red = meterBytes[4 * i + 2] / 255, blue = meterBytes[4 * i + 3] / 255, green = Math.max(0, 1 - red - blue);
        const ys = 0.2126 * red + 0.7152 * green + 0.0722 * blue, shown = Math.min(l, white);
        if (limit > 0) {
          // Use the highlight weights from exposureFor. Only blocks
          // looking down can contribute to the warm share.
          const w = l * 2 ** near[i];
          daylight += w;
          if (air < 1 && yl > 0 && ys > 0) {
            const k = 3 * i;
            const neutral = ISUN / l * (litAir[k] - litAir[k + 2]) + (1 - air) * (litLevel[k] - litLevel[k + 2]) / yl;
            // litBy gives the irradiance over 4 pi. A white diffuse
            // surface returns the irradiance over pi.
            const reflectance = (1 - air) * l / (4 * ISUN * yl);
            warm += w * below[i] * warmGround((red - blue) / ys, neutral, air, reflectance);
          }
        }
        light += shown;
        dim += shown * rods;
        if (ys > 0) {
          const k = shown * (1 - rods) / ys;
          seen[0] += k * red;
          seen[1] += k * green;
          seen[2] += k * blue;
        }
        for (let c = 0; c < 3; c++) {
          const lit = litHit[i] ? air * litAir[3 * i + c] / (y * litDay.air[c]) + (yl > 0 ? (1 - air) * litLevel[3 * i + c] / (yl * litDay.level[c]) : 0) : litSky[3 * i + c];
          est[c] += l * ((1 - rods) * lit + rods);
        }
      }
      if (daylight > 0) target -= limit * warm / daylight;
      const share = light > 0 ? pictureShare(logE ?? target) * (1 - dim / light) : 0;
      const { cover } = dayCloud();
      const picture = (share > 0 || cover > 0) && Math.min(...seen) > 0 ? { along: placeOn(seen.map((v, c) => v * DAY_BALANCE[c])), share, cover } : null;
      balTarget = lumOf(est) > 0 ? balanceFor(est, litDay, picture) : DAY_BALANCE;
      window.__picture = picture;
    };
    // How much less each block counts for being near the sun (log2, for
    // the highlights by day: see exposureFor), from the view it was metered
    // in: SUN_SHARE of its light within SUN_NEAR[0] degrees of the sun, all
    // of it from SUN_NEAR[1] degrees, at the block's middle. A camera lets
    // the sun's surroundings run into white, the bright edges of the clouds
    // before it among them, and exposes for the rest; held below white, they
    // kept the sky round them dark, sRGB about (48, 64, 96) beside thin
    // cirrus, where photographs show a lighter blue.
    const near = new Float64Array(METER[0] * METER[1]);
    // How far each block looks down: 0 from TOPS_SPAN degrees above the
    // horizontal, 1 from TOPS_SPAN below (sunlit tops: see exposureFor).
    const below = new Float64Array(METER[0] * METER[1]);
    // For the white balance: the light that falls on what each block
    // shows (litBy: the air's, and where its ray meets the planet the light
    // on the sea there), and daylight's lights (dayLights, made again with
    // the table of multiple scattering). litSky: for a block of the open
    // sky, its air's light against daylight's, along the line and, by the
    // haze's share, across it (alongLine).
    const litAir = new Float64Array(METER[0] * METER[1] * 3), litOut = [0, 0, 0];
    const litLevel = new Float64Array(METER[0] * METER[1] * 3), levelOut = [0, 0, 0];
    const litHit = new Uint8Array(METER[0] * METER[1]);
    const litSky = new Float64Array(METER[0] * METER[1] * 3), skyOut = [0, 0, 0];
    let litDay = null, litDayHaze = null, weighed = null;
    const weigh = p => {
      const v = view(), c = cameraOf(v), t = Math.tan(v.fov / 2), a = p.w / p.h, s = state.sun;
      if (litDayHaze !== builtHaze) {
        litDay = dayLights();
        litDayHaze = builtHaze;
      }
      // All of it hangs on the view, the lights and the eye's height only:
      // the same in straight flight and at rest, where it is not done again.
      const key = [...c, t, a, ...s, state.sunOn, ...state.moon, state.moonI, state.alt, state.localLow ?? state.cloud, state.haze, builtHaze].join();
      if (key === weighed) return;
      weighed = key;
      const r0 = RG + state.alt;
      for (let j = 0, i = 0; j < METER[1]; j++) {
        for (let k = 0; k < METER[0]; k++, i++) {
          const x = ((k + 0.5) / METER[0] * 2 - 1) * a * t, y = ((j + 0.5) / METER[1] * 2 - 1) * t;
          const dx = c[0] * x + c[3] * y + c[6], dy = c[1] * x + c[4] * y + c[7], dz = c[2] * x + c[5] * y + c[8];
          const deg = Math.acos(Math.min(1, (dx * s[0] + dy * s[1] + dz * s[2]) / Math.hypot(dx, dy, dz))) / RAD;
          near[i] = Math.log2(SUN_SHARE + (1 - SUN_SHARE) * smooth01((deg - SUN_NEAR[0]) / (SUN_NEAR[1] - SUN_NEAR[0])));
          below[i] = smooth01((TOPS_SPAN - Math.asin(dy / Math.hypot(dx, dy, dz)) / RAD) / (2 * TOPS_SPAN));
          // The light is followed for one block of each two by two, and
          // taken for the other three from it, but where the horizon runs
          // between them: some 4 ms a reading on the test machine, where
          // every block took 8.
          const n = Math.hypot(dx, dy, dz), up = dy / n, from = (j & ~1) * METER[0] + (k & ~1);
          const hit = meets(r0, up) ? 1 : 0;
          if (from !== i && litHit[from] === hit) {
            litHit[i] = hit;
            litAir.copyWithin(3 * i, 3 * from, 3 * from + 3);
            litLevel.copyWithin(3 * i, 3 * from, 3 * from + 3);
            litSky.copyWithin(3 * i, 3 * from, 3 * from + 3);
            continue;
          }
          litHit[i] = litBy(state.alt, dx / n, up, dz / n, litDay, litOut, levelOut) ? 1 : 0;
          litAir.set(litOut, 3 * i);
          if (litHit[i]) litLevel.set(levelOut, 3 * i);
          else {
            const y = lumOf(litOut);
            for (let c = 0; c < 3; c++) skyOut[c] = litOut[c] / (y * litDay.air[c]);
            litSky.set(alongLine(skyOut, litHaze, skyOut), 3 * i);
          }
        }
      }
    };
    // Meters the picture p. The meter is read at once (when: 'now'),
    // METER_LAG frames later ('later': poll), or by prime.
    const meterPicture = (p, when) => {
      // (With ?land=1, weighed for the sky as last placed: for the sky of each frame in flight, weighed again at each
      // reading, some 4 ms.)
      placed(() => weigh(p));
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.viewport(0, 0, METER[0], meterRows);
      gl.useProgram(meter);
      meterSite = climateSite;
      gl.uniform1i(meterRegional, localWeather ? 1 : 0);
      gl.uniform3fv(meterDrawn[0], shownWith.balance);
      gl.uniform1f(meterDrawn[1], shownWith.look);
      gl.uniform1f(meterDrawn[2], shownWith.saturation);
      metered = shownWith.shown;
      bind(6, p.colour);
      gl.activeTexture(gl.TEXTURE0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog);
      if (when === 'now') readMeter();
      else if (when === 'later') waiting = 0;
    };
    // The read in flight goes into a buffer of the GPU's (PIXEL_PACK_BUFFER)
    // and is taken once a fence says it is there: a plain read makes the
    // browser wait until the GPU has done everything asked of it so far,
    // and the GPU then stands idle while the next frame is made (a phone's,
    // busy for tens of ms a frame; and at max on Direct3D 11, where the plain
    // read cost some 6 % of the frames: see "The quality levels" in
    // docs/design.md).
    // Taking it still waits for the GPU process: Chrome 156 keeps no copy
    // ahead of the read (it warns that it dropped one), and the read held
    // the script 4 to 5 ms here, up to 110 ms, even with the fence passed
    // and with a new buffer for each read (measured November 2026). On a
    // phone those waits were most of the script's time ("start" in ?stats,
    // 8 ms a frame with a read every 200 ms), and a frame that waited
    // missed its turn. So the meter is read less often where its reads are
    // slow: they may hold the script for METER_SHARE of the time at most,
    // up to a read every METER_SLOW ms (readMs: how long the last one took).
    const pack = { buffer: gl.createBuffer(), fence: null, frames: 0 }, METER_WAIT = 12;
    const METER_SHARE = 0.05, METER_SLOW = 1000;
    let readMs = 0;
    const meterEvery = () => {
      const ms = Q.meterMs || METER_MS;
      return Math.min(Math.max(ms, readMs / METER_SHARE), Math.max(ms, METER_SLOW));
    };
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, meterBytes.length, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const poll = () => {
      // Even a signalled meter buffer can queue behind the first map
      // draw on getBufferSubData. Keep the reading for the next frame.
      if (land.warm) return;
      if (pack.fence) {
        // (After METER_WAIT frames it is taken anyway: some browsers tell
        // a fence has passed only on a later task, which a page stepped
        // frame by frame, as the tools step it, may not give.)
        if (gl.getSyncParameter(pack.fence, gl.SYNC_STATUS) !== gl.SIGNALED && ++pack.frames < METER_WAIT) return;
        gl.deleteSync(pack.fence);
        pack.fence = null;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
        const t0 = performance.now();
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, meterBytes);
        readMs = performance.now() - t0;
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        if (meterSite === climateSite) levelsOf();
        waiting = null;
        return;
      }
      if (waiting === null || ++waiting < METER_LAG) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack.buffer);
      gl.readPixels(0, 0, METER[0], meterRows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      pack.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      pack.frames = 0;
      gl.flush();
    };

    // The clouds' depth maps (see cloudShadow and columnDepth in fs): along
    // the light, on unit 14, SHADOW texels square, and straight up, on unit
    // 20, COLUMN texels square; each four layers of four heights. fs itself
    // draws them (shadowProg), a layer a draw: all of a map before a frame
    // whose light (except small steps of a low light, see shadowLayers),
    // altitude or clouds have changed (the column: whose
    // clouds have), and one layer a frame once the aircraft has flown
    // SHADOW_STALE km since it was drawn; until then the frames read each
    // layer where things were (uShadowShift, uColumnShift). Half floats
    // where the GPU can draw to them, else 8 bits.
    const SHADOW = Q.shadow, COLUMN = Q.column, SHADOW_STALE = Q.stale || 0.5;
    const S = {};
    // (Of the map's program p, into L: its uniforms, and its textures' units. Also for its program with CELLS.)
    const shadowUniforms = (p, L) => {
      L.uLowLimit = gl.getUniformLocation(p, 'uLowLimit');
      gl.useProgram(p);
      for (const n of ['uRes', 'uAlt', 'uDir', 'uColumnMap', 'uLayer', 'uDrift', 'uPlace', 'uBigOn', 'uCloud', 'uLow', 'uLowTowers', 'uWet']) L[n] = gl.getUniformLocation(p, n);
      gl.uniform1i(gl.getUniformLocation(p, 'uNoise'), 2);
      gl.uniform1i(gl.getUniformLocation(p, 'uHeads'), 22);
      gl.uniform1i(gl.getUniformLocation(p, 'uTower'), 30);
      gl.uniform1i(gl.getUniformLocation(p, 'uWeather'), 3);
      gl.uniform1i(gl.getUniformLocation(p, 'uFar'), 12);
    };
    shadowUniforms(shadowProg, S);
    // (layered: a map's texture, of n layers, on its unit.)
    const layered = (m, n) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.target);
      gl.activeTexture(gl.TEXTURE0 + m.unit);
      for (const format of fine ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8]) {
        m.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, m.size, m.size, n);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
          gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
        }
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, 0);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
        gl.deleteTexture(m.texture);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
    };
    const depthMap = (unit, size, column) => {
      const m = { size, column, unit, target: gl.createFramebuffer(), texture: null, for: '', at: [[0, 0], [0, 0], [0, 0], [0, 0]] };
      layered(m, 4);
      gl.useProgram(prog);
      C('uniform1i', column ? 'uColumn' : 'uShadow', unit);
      gl.useProgram(shadowProg);
      return m;
    };
    const lightLayers = shadowLayers();
    // The light's four layers in one draw (SHADOW_FOUR in fs), on High and
    // Max, while the flight climbs or descends: each frame then draws them
    // all. Linked and first drawn while the page loads, never in flight (see
    // below, after midSetup); if that fails, a layer a draw. (Not on Direct3D
    // 11, nor elsewhere on Windows, as the GPU's name may be masked: ANGLE
    // compiles a program again, while the GPU process waits, at its first
    // draw into several targets.)
    const four = { can: !!parallel && !parallelD3D && !/Windows/.test(navigator.userAgent) && !software && fourLevel, prog: null, ready: false, target: null, L: {} };
    // (May leave another framebuffer bound: drawLayer, which follows, binds its own.)
    const fourReady = () => {
      try {
        if (!four.prog) return false;
        if (!four.ready) {
          if (!through([four.prog])) return false;
          checked([four.prog]);
          shadowUniforms(four.prog, four.L);
          gl.useProgram(prog);
          four.ready = true;
        }
        if (!four.target) {
          four.target = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, four.target);
          const to = [0, 1, 2, 3].map(l => gl.COLOR_ATTACHMENT0 + l);
          to.forEach((a, l) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, a, shadowMap.texture, 0, l));
          gl.drawBuffers(to);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('no framebuffer of four shadow layers');
        }
        return true;
      } catch (err) {
        four.can = false;
        gl.deleteFramebuffer(four.target);
        four.target = null;
        if (!gl.isContextLost()) console.error(err);
        return false;
      }
    };
    const shadowMap = depthMap(14, SHADOW, false), columnMap = depthMap(20, COLUMN, true);
    gl.useProgram(prog);
    // The sky's light on the clouds (see uSkyLight in fs), on unit 27, 16 by
    // 3 texels: fs draws it (skyProg, stage 2) before a frame whose sun or haze has
    // changed. Half floats where the GPU can draw to them, else 8 bits (a
    // quarter of it).
    const skyLightTarget = gl.createFramebuffer();
    let skyLightFor = '', skyLightMap = null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, skyLightTarget);
    gl.activeTexture(gl.TEXTURE27);
    for (const format of fine ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8]) {
      const map = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, 16, 3);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        C('uniform1f', 'uSkyEnc', format === gl.RGBA8 ? 4 : 1);
        skyLightMap = map;
        break;
      }
      gl.deleteTexture(map);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    C('uniform1i', 'uSkyLight', 27);
    // The table of the air's light (see Q_AIR_LUT in fs), on unit 29: one 3D
    // texture of RGBA16F, LUT_AZ by LUT_EL by 13 LUT_N + 2 (LUT_N = LUT_S +
    // 6 slices in each of thirteen parts of its depth, and two spare layers:
    // the light in three, the depth in the fourth, the light
    // scattered once in the next three, the light of the sharp lobe from the
    // sun and from the moon in three each), filtered. airProg draws each
    // slice straight into its layers, seven parts and six in two draws
    // (LUT_MRT 7), or 4, 3, 4 and 2 in four (uLutPart 0 to 3), when the sun,
    // the moon, the haze, the height or the clouds have changed.
    const [LUT_AZ, LUT_EL, LUT_S] = Q.airLut || [0, 0, 0];
    // (Each draw into LUT_MRT targets: a part, or -1 and -2, the two spare
    // layers at the end of the texture, which nothing reads. ANGLE on Direct3D 11 compiles
    // the program again for each count of targets it draws into, 0.3 to 0.7
    // s each before the first picture.)
    const LUT_N = LUT_S + 6, LUT_PARTS = 13, LUT_DRAWS = LUT_MRT === 7 ? [[0, 1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12, -1]] : [[0, 1, 2, 3], [4, 5, 6, -1], [7, 8, 9, 10], [11, 12, -1, -2]];
    // (With ?land=1, the frames over which a placing of the sky in flight
    // makes the table again, a part a frame (lut.job, from lut.next on): see
    // render.)
    const LUT_SPREAD = 16;
    let lut = null;
    if (airProg) {
      // (A framebuffer for each slice and draw, made once: its targets the
      // layers of that slice in the parts the draw writes.)
      lut = { targets: [], texture: gl.createTexture(), for: '', rest: '', job: null, next: 0 };
      gl.activeTexture(gl.TEXTURE29);
      gl.bindTexture(gl.TEXTURE_3D, lut.texture);
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, LUT_AZ, LUT_EL, LUT_PARTS * LUT_N + 2);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
      for (let sl = 0; sl < LUT_N; sl++) {
        for (const parts of LUT_DRAWS) {
          const t = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, t);
          parts.forEach((k, i) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, lut.texture, 0, k < 0 ? LUT_PARTS * LUT_N - 1 - k : k * LUT_N + sl));
          gl.drawBuffers(parts.map((k, i) => gl.COLOR_ATTACHMENT0 + i));
          if (sl === 0) complete(`the table of the air (${parts.length} layers of an RGBA16F 3D texture)`);
          lut.targets.push(t);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      C('uniform1i', 'uAirLut', 29);
    }
    // The light of the air that the sun and the moon make at a height of alt
    // km: the light's strength times the air's mean light there with it at
    // its elevation (airLevel). The table is kept in units of the stronger
    // (see uLutScale), and its azimuth is the stronger's. (In units of the
    // sun's strength alone, at the end of twilight, the sun 18 degrees down
    // and still counted at 0.97, the air's light was some 1e-8 of it, below
    // what half floats hold: it came out brighter and in steps, a bright
    // block at the horizon under a crescent moon.)
    const lutLights = alt => [state.sunOn * 2 ** airLevel(alt, state.elev),
      state.moonI * moonAirFor() * 2 ** airLevel(alt, Math.asin(state.moon[1]) / RAD)];
    const lutScale = alt => Math.max(...lutLights(alt), 1e-30);
    const lutLight = alt => { const [sun, moon] = lutLights(alt); return moon > sun ? state.moon : state.sun; };
    // The map of the tops (see uTops in fs), on unit 23, one texel for each
    // of the weather map's: fs draws it (topsProg) in two draws, the tops
    // over each texel into a first texture (on unit 24), then the highest of
    // them round each, for each amount of cloud. 8 bits, rounded up.
    const TOPS = 1024;
    gl.useProgram(topsProg);
    const uCloudTops = gl.getUniformLocation(topsProg, 'uCloud'), uTopsPass = gl.getUniformLocation(topsProg, 'uTopsPass');
    const uLowTops = gl.getUniformLocation(topsProg, 'uLow'), uLowTowersTops = gl.getUniformLocation(topsProg, 'uLowTowers');
    // (Its textures' units, the weather map's and the noise's, are the fixed
    // uniforms, set below as on the other programs of fs. Set here by hand,
    // the noise's was left out from #113 on: the map read the heaps' discs
    // from unit 0, which holds no 3D texture, and stood at the smallest
    // domes' height. The march strode through every heap above it, and a
    // heap or a tower beyond the eye's height was cut off flat, see-through
    // above the cut, with blocks along it.)
    gl.uniform1i(gl.getUniformLocation(topsProg, 'uTopsIn'), 24);
    const tops = [24, 23].map(unit => {
      const t = { texture: gl.createTexture(), target: gl.createFramebuffer() };
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TOPS, TOPS);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
      return t;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(prog);
    C('uniform1i', 'uTops', 23);
    let topsFor = null;
    const uResTops = gl.getUniformLocation(topsProg, 'uRes');
    const drawTops = (cloud, key) => {
      gl.useProgram(topsProg);
      gl.uniform1f(uCloudTops, cloud);
      gl.uniform4fv(uLowTops, lowUniform());
      gl.uniform1f(uLowTowersTops, state.low.towers);
      gl.viewport(0, 0, TOPS, TOPS);
      gl.uniform2f(uResTops, TOPS, TOPS);
      // (The first texture is on its unit only while the second draw reads it.)
      tops.forEach((t, pass) => {
        gl.activeTexture(gl.TEXTURE24);
        gl.bindTexture(gl.TEXTURE_2D, pass ? tops[0].texture : null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.target);
        gl.uniform1f(uTopsPass, pass);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(prog);
      topsFor = key;
    };
    C('uniform1i', 'uPasses', 16);
    C('uniform1i', 'uPassDepth', 17);
    for (const p of [ciProg, cloudProg, ...cloudLights.values(), skyProg, airProg, topsProg]) if (p) fixedFor(p);
    // The middle clouds, once their programs are compiled: the fixed
    // uniforms, the map's own, and a fifth layer in the light's map for
    // their depth straight up (the map is made anew, and drawn again).
    const midSetup = () => {
      // (The table's program drawn once into as many targets as the table has: see warm. On a unit that holds
      // nothing: warm binds its pixels there, and leaves none bound.)
      if (mid.air && mid.air !== airProg) {
        gl.activeTexture(gl.TEXTURE31);
        warm(mid.air, LUT_MRT);
        gl.activeTexture(gl.TEXTURE0);
      }
      for (const p of [mid.scene, mid.pass, mid.air]) if (p && p !== prog && p !== airProg) fixedFor(p);
      midUniforms(mid.map, mid.pass, mid.U);
      gl.deleteTexture(shadowMap.texture);
      // (Attached to the new texture when next needed: see fourReady.)
      gl.deleteFramebuffer(four.target);
      four.target = null;
      layered(shadowMap, 5);
      shadowMap.for = '';
      if (cells && cells.ready) cellsSetup();
      mid.ready = true;
    };
    // (Of their map's program and their pass's: the map's uniforms into U, and the textures' units. Also for their
    // programs with CELLS.)
    const midUniforms = (map, pass, U) => {
      gl.useProgram(map);
      for (const n of ['uRes', 'uAlt', 'uDrift', 'uPlace', 'uBigOn', 'uMid', 'uMidRolls']) U[n] = gl.getUniformLocation(map, n);
      for (const [n, unit] of [['uNoise', 2], ['uHeads', 22], ['uWeather', 3], ['uFar', 12], ['uRolls', 25]]) gl.uniform1i(gl.getUniformLocation(map, n), unit);
      // (The pass reads the rolls too; the scene and the air's table do not.)
      gl.useProgram(pass);
      gl.uniform1i(gl.getUniformLocation(pass, 'uRolls'), 25);
      gl.useProgram(prog);
    };
    // Whether all of the programs in `list` are compiled (asked without waiting), and the compiler's message, thrown,
    // if one of them failed.
    const through = list => !parallel || list.every(p => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
    const checked = list => {
      for (const entry of programs) if (list.includes(entry[0])) check(entry);
    };
    // The programs with CELLS, once compiled (see cells): set up as the others, the middle clouds' once those are.
    const cellsSetup = () => {
      if (!cells.ready) {
        fixedFor(cells.scene);
        fixedFor(cells.cloud);
        shadowUniforms(cells.shadow, cells.S);
        gl.useProgram(prog);
        cells.of.set(prog, cells.scene).set(cloudProg, cells.cloud).set(shadowProg, cells.shadow);
        cells.ready = true;
      }
      if (cells.mid && !cells.mid.ready && mid && through(cellsMidList())) {
        try {
          checked(cellsMidList());
        } catch (err) {
          cellsFailed(err);
          return;
        }
        if (cells.mid.scene !== cells.scene) fixedFor(cells.mid.scene);
        fixedFor(cells.mid.pass);
        midUniforms(cells.mid.map, cells.mid.pass, cells.U);
        cells.of.set(mid.scene, cells.mid.scene).set(mid.pass, cells.mid.pass).set(mid.map, cells.mid.map);
        cells.mid.ready = true;
      }
    };
    // (On a page that starts over CELLS_KM: ready from the first picture, with no ease.)
    if (cells && !cells.failed) {
      cellsSetup();
      cells.since = -Infinity;
      cells.ease = 1;
    }
    if (mid) midSetup();
    // The four-layer shadow program (see four), linked and drawn once, a
    // texel of each layer, before the first picture: on Mesa's D3D12 its link
    // and its first draw each took some 0.15 s of a frame in flight. (The
    // first frame with a shadow draws the whole map again. Not done after
    // 120 frames, or failed: a layer a draw, for good.)
    if (four.can) {
      try {
        four.prog = link('fs', FOUR_DEFS);
        gl.flush();
      } catch (err) {
        alive();
        console.error(err);
      }
      for (let n = 0; four.prog && n < 120 && !through([four.prog]); n++) {
        await nextFrame();
        alive();
      }
      if (fourReady()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, four.target);
        gl.viewport(0, 0, 1, 1);
        gl.useProgram(four.prog);
        gl.uniform2f(four.L.uRes, SHADOW, SHADOW);
        gl.uniform1f(four.L.uAlt, state.alt);
        gl.uniform3f(four.L.uDir, 0, 1, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // (The layers as they were made, all 0: the texel drawn is no shadow.)
        for (let l = 0; l < 4; l++) gl.clearBufferfv(gl.COLOR, l, [0, 0, 0, 0]);
        gl.useProgram(prog);
      } else four.can = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      await settle();
    }
    // The share of the weather map read turned by cell at the height alt (uBigOn.y in fs, see mapCells there):
    // orbitShare, once the programs with CELLS are done, from 0 over CELLS_EASE ms after (ease, set a frame at a
    // time); 0 while they are not, or failed.
    // (Held at 0 too while the middle clouds draw and their programs with CELLS are still compiling, and while
    // ?stats=bench3 draws its variants of the scene and the low clouds' pass, which have none with CELLS.)
    const cellsShare = alt => (cells && cells.ready && !cells.failed && !cellsMidWait() && sceneUse === prog && cloudUse === cloudProg ? orbitShare(alt) * cells.ease * cells.ease * (3 - 2 * cells.ease) : 0);
    // The program with CELLS in place of p where the share t is over 0 (p itself where there is none).
    const variant = (p, t) => (t > 0 && cells.of.get(p)) || p;
    // The eye over CELLS_KM: the programs with CELLS are linked, and asked a frame at a time whether they are done
    // (as the middle clouds', see midWanted), and the frames go on with the others meanwhile. If one fails, the page
    // stays without them. Returns true while they are waited for.
    // (Also those of the middle clouds, linked once their slider is raised, where the middle clouds draw before
    // these are done: see midWanted. Their share comes in again once they are.)
    const cellsWanted = now => {
      if (cells && (cells.failed || (cells.ready && !cellsMidWait()))) return false;
      try {
        if (!cells) {
          cellsLink();
          gl.flush();
        }
        const list = cellsList();
        if (!through(list)) return true;
        checked(list);
        cellsSetup();
        if (cells.failed) return false;
        cells.since = now;
        mark('programs with cells built');
      } catch (err) {
        cellsFailed(err);
      }
      return false;
    };
    // The slider raised from 0 on a page that began without middle clouds:
    // their programs are compiled now, and the frames go on without the
    // layer until all of them are done (asked a frame at a time, as while the
    // page loads: with KHR_parallel_shader_compile nothing waits for the
    // compiler; without it the first frame after waits, once, as for the
    // cirrus). If one fails, the page stays without middle clouds.
    // Returns true while they are waited for.
    const midWanted = () => {
      if (midFailed || (mid && mid.ready)) return false;
      try {
        // The map of the rolls first, from the frame the slider is raised in: its small programs (on Direct3D 11
        // from the store, see `ahead`), then a batch of its draws a frame (see rollParts), while the worker and
        // the compilers are at the layer's long programs. (Started with those programs' links, once the worker was
        // done, its frames came after the wait: the layer some half a second later on Direct3D 11.)
        // (canRoll, in rollLink: asked in this frame, not with the links below. Its answer waits for the GPU to be
        // through the last frame, and that made the links' frame, the longest of the wait, a fifth longer.)
        if (!roll) {
          roll = rollLink();
          gl.flush();
        }
        if (!roll.more && (!roll.progs || through(Object.values(roll.progs)))) {
          if (roll.progs) checked(Object.values(roll.progs));
          else noRolls();
          roll.more = roll.progs ? batcher(rollParts(roll.progs), () => {}, true) : () => false;
        }
        const growing = !roll.more || roll.more();
        gl.useProgram(prog);
        if (!mid) {
          // (While the worker compiles them, this context waits for it; for a
          // minute at most.)
          if (ahead && !ahead.done) return true;
          mid = midLink();
          // (With theirs with CELLS, where the page has those: see cells.)
          if (cells && !cells.failed) cells.mid = cellsMidLink();
          gl.flush();
        }
        const progs = [mid.scene, mid.pass, mid.map, mid.air].filter(Boolean);
        // (Waits for theirs with CELLS only where the share of those is drawn: under ORBIT_KM[0] the layer comes in
        // with the plain programs, and those with CELLS are set up once done, see cellsWanted.)
        const withCells = cells && cells.mid && !cells.failed && cells.ready && orbitShare(state.alt) > 0 ? cellsMidList() : [];
        if (growing || !through(progs) || !through(withCells)) return true;
        checked(progs);
        try {
          checked(withCells);
        } catch (err) {
          cellsFailed(err);
        }
        midSetup();
        mark('middle clouds built');
      } catch (err) {
        midFailed = true;
        console.error(err);
      }
      return false;
    };
    // (The scene's and the low clouds' programs that draw uses: other
    // variants only for ?stats=bench3.)
    let sceneUse = prog, cloudUse = cloudProg, ciUse = null, benchRepeat = 1, benchSkip = {};
    // A picture of w by h pixels: `old` if it has that size, else a new one
    // in its place. The frame (`depth`) keeps its distances as its depth
    // (see distanceCode), the pictures as a second target.
    const picture = (old, w, h, depth = false) => {
      if (old && old.w === w && old.h === h) return old;
      if (old) {
        gl.deleteFramebuffer(old.target);
        gl.deleteTexture(old.colour);
        gl.deleteTexture(old.aux);
      }
      const p = { w, h, target: gl.createFramebuffer(), colour: gl.createTexture(), aux: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE6);
      for (const [texture, format, filter] of [[p.colour, fine ? gl.RGBA16F : gl.RGBA8, gl.LINEAR], [p.aux, depth ? gl.DEPTH_COMPONENT32F : gl.RGBA8, gl.NEAREST]]) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, p.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.colour, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, p.aux, 0);
      gl.drawBuffers(depth ? [gl.COLOR_ATTACHMENT0] : [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      if (fine && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        fine = false;                                  // the extension did not keep its word
        p.w = 0;
        return picture(p, w, h, depth);
      }
      complete(depth ? 'the frame (and its depth, DEPTH_COMPONENT32F)' : 'a picture');
      return p;
    };
    // The first stage of the clouds' light, for a frame of w by h pixels:
    // its last four maps (see uLightMap in fs), the layers of a texture half
    // as wide and high, of four 32-bit integers a texel, each two half
    // floats, on unit 18; and for each layer, how it was drawn (`drawn`,
    // null where it may not be read) and the layer drawn last (`newest`).
    const lightMap = (old, w, h) => {
      const hw = Math.ceil(w / (2 * Q.pass)), hh = Math.ceil(h / (2 * Q.pass));
      if (old && old.w === hw && old.h === hh) return old;
      if (old) {
        old.targets.forEach(t => gl.deleteFramebuffer(t));
        gl.deleteTexture(old.texture);
      }
      const m = { w: hw, h: hh, targets: [], texture: gl.createTexture(), drawn: [null, null, null, null], newest: 0 };
      gl.activeTexture(gl.TEXTURE18);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, m.texture);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32UI, hw, hh, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      gl.activeTexture(gl.TEXTURE0);
      for (let l = 0; l < 4; l++) {
        m.targets.push(gl.createFramebuffer());
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.targets[l]);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, l);
      }
      complete('the first stage of the clouds\' light (RGBA32UI)');
      return m;
    };
    // The uniforms of the four maps (see uMapCam in fs), for the view v.
    const lightMapUniforms = (m, v, jitter, align) => {
      const cams = new Float32Array(36), ways = new Float32Array(16), views = new Float32Array(12);
      // (The pixel of each 2 by 2 whose ray each layer draws: all four in turn: see `layer` in drawFrame.)
      const shift = l => [(l ^ l >> 1) & 1, l >> 1 & 1];
      const shifts = [0, 1, 2, 3].flatMap(shift);
      m.drawn.forEach((d, l) => {
        // (A layer not drawn since the view or the light changed (its w 0):
        // a camera and a frame that the shader can work with all the same.
        // With zeros there it divided 0 by 0, and only Direct3D's
        // max(NaN, 0) is sure to give 0.)
        if (!d) {
          cams.set([1, 0, 0, 0, 1, 0, 0, 0, 1], 9 * l);
          views.set([1, 1, 1], 3 * l);
          return;
        }
        // Stage 1 subtracts this frame's jitter from the projection.
        // Put each layer's ray at the place it sampled in its own pixel.
        shifts[2 * l] += align * (d.mapJitter[0] - jitter[0]);
        shifts[2 * l + 1] += align * (d.mapJitter[1] - jitter[1]);
        cams.set(d.cam, 9 * l);
        ways.set([wrapped(state.drift[0] - d.drift[0]), v.alt - d.alt, wrapped(state.drift[1] - d.drift[1]), 1], 4 * l);
        views.set([d.w, d.h, d.tan], 3 * l);
      });
      return [['uniform1i', 'uMapNew', m.newest], ['uniform2fv', 'uMapNewShift', shift(m.newest)], ['uniformMatrix3fv', 'uMapCam', false, cams],
        ['uniform4fv', 'uMapWay', ways], ['uniform3fv', 'uMapView', views], ['uniform2fv', 'uMapShift', shifts]];
    };
    let light = null;
    // The new frame, and two pictures that take turns: the one so far is
    // read while the next is drawn.
    let shot = null, turn = 0, drawn = 0;
    const pictures = [null, null];
    // What the first frame was drawn from when prime drew it (see there).
    let primed = null;
    const bind = (unit, texture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    };
    // No cabin programs or extra framebuffers for the ordinary view.
    let seat = null, seatPast = 0, flapsPast;
    function cabinTarget(width, height) {
      if (!state.seat) {
        if (seat) seat.clear();
        return null;
      }
      if (!seat) {
        const first = programs.length;
        const [wing, pane] = firstSeat || cabinPrograms();
        for (const entry of programs.slice(first)) check(entry);
        seat = makeSeat(gl, bind, wing, pane);
      }
      return seat.target(width, height);
    }
    // What the last frame showed, to tell what has changed since.
    let camPast = null, fovPast = 0, driftPast = [0, 0], altPast = 0, lookPast = '';
    // The altitude the picture is of: in flight a climb moves the eye
    // (way[1]), and the past is moved along with it as over the sea; a jump
    // of the altitude in flight of more than CLIMB_STEP besides the flight's
    // own climb (state.climbed), any change at rest, and a new start of the
    // picture (reset) are a new scene, as a change of the light. A step of
    // the altitude slider is 20 m up to 13 km (ALT_STEP) and 37 to 112 m
    // above: in flight a step under 50 m is moved along as a climb of that
    // much, which the past follows (a climb of 15 degrees at 900 km/h makes
    // 20 m in 0.3 s), and only the larger ones relight. (Before, any change
    // over CLIMB_STEP was a jump: a climb of 15 degrees passes 50 m a frame
    // from 6955 km/h on in frames of 0.1 s, and each frame of it was drawn
    // anew.)
    const CLIMB_STEP = 0.05;
    let altSeen = 0, climbedPast = 0;
    // Frames drawn since anything moved or changed, and since the light changed.
    let calm = 0, relit = RELIGHT + 1, lastStir = -1e9, still = 0, mapSoft = 0;
    // The exposure moves towards the meter's target (adapting) in the page's
    // time (then, ms), and the white balance (tinting); restart: the next
    // frame begins the picture again.
    let adapting = false, tinting = false, then = null, restart = false, meteredAt = -1e9;
    // Slow frames make the next ones smaller in motion (down to the
    // level's minScale). At rest they return to full scale.
    // The wall clock tells how long frames take, while one follows another.
    // (At max it shrank, as at the other levels: a few slow frames, while a
    // slider moved, took it down, and in flight at 30 frames a second, too
    // slow to grow back, it stayed down, stretched to the screen and soft.)
    let scale = fixedScale || 1, clock = 0, span = 0, count = 0, slow = 0, chained = false, pinnedScale = 0;
    // The size a growth made too slow (ceiling, until ceilingUntil; 0: none;
    // tooLarge: the last such size), how long the next one holds, the
    // measures since the last growth and the size before it.
    let ceiling = 0, ceilingUntil = 0, tooLarge = Infinity, hold = SCALE_HOLD, sinceGrow = Infinity, grownFrom = 1;
    // A frame smaller than the picture gives each of its pixels less (see
    // UPSCALE in "mean"): a still takes more frames to settle, by the ratio
    // of their pixels, and in motion the past counts for as many frames'
    // worth of time as at full size.
    const settleFrames = Math.round(SETTLE / (Q.frame * Q.frame)), motionTrust = (IN_MOTION - 1) * Q.frame;
    // Low-discrepancy offsets within the pixel.
    const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
    const wrapped = x => ((x + 1.5 * WEATHER_KM) % WEATHER_KM) - 0.5 * WEATHER_KM;

    // Draws a frame, if the picture can still gain from one. Returns true
    // while more frames are needed. probe: see prime.
    // (What the last frame drew, for ?stats; drew: a frame was drawn.)
    let sizes = null, drew = false, full = [1, 1];
    // (For ?stats: the script's time since the last lap, by part.)
    let lapAt = 0;
    const lap = name => {
      if (!parts) return;
      const t = performance.now();
      if (name) parts.lap(name, t - lapAt);
      lapAt = t;
    };
    // Presenting a settled sky again must not advance its mean.
    function present(cur, v, cam) {
      const [dw, dh] = drawSize;
      // To the canvas: enlarged where it has more pixels than the drawn
      // size (see the shader "enlarge"), else copied (and a picture drawn
      // smaller while the view moves stretched).
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      seatPast = state.seat * (state.pane ? 2 : 1);
      flapsPast = state.flaps;
      const outside = cabinTarget(W, H);
      if (E && (W > dw || H > dh)) {
        const b = enlarged(W, H);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.target);
        gl.viewport(0, 0, W, H);
        gl.useProgram(enlarge[0]);
        bind(6, cur.colour);
        gl.uniform2f(E.size[0], W, H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, outside);
        gl.useProgram(enlarge[1]);
        bind(6, b.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(E.size[1], W, H);
        gl.uniform1f(E.sharp, SHARP * Math.min(1, still / settleFrames));
        gl.uniform1f(E.dither, fine ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else {
        if (E && E.big) {     // (a canvas no larger than the picture any more)
          gl.deleteFramebuffer(E.big.target);
          gl.deleteTexture(E.big.texture);
          E.big = null;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, outside);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(show);
        bind(6, cur.colour);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(uSize, canvas.width, canvas.height);
        gl.uniform1f(uDither, fine ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      // Over it the sun's dazzle, while the sun may be within 26 degrees of
      // the view (0.9 in the shader).
      const lightInStation = state.cupola ? station(state.sun, v.heading) : null;
      const sunSeen = [0, 1, 2].map(i => cam[3 * i] * state.sun[0] + cam[3 * i + 1] * state.sun[1] + cam[3 * i + 2] * state.sun[2]);
      const normal = outside && seat.draw(v, cam, state, sunSeen, logE ?? firstE, cur, shot, dayCloud().cover);
      const corner = Math.atan(Math.tan(v.fov / 2) * Math.hypot(1, gl.drawingBufferWidth / gl.drawingBufferHeight));
      if (state.sunOn > 0 && Math.acos(Math.min(sunSeen[2], 1)) < corner + Math.acos(0.9)) {
        gl.useProgram(dazzle);
        bind(6, cur.colour);
        bind(7, shot.colour);
        // A disabled seat may just have released the texture on unit 8.
        if (!outside) bind(8, cur.colour);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(D.uSize, W, H);
        gl.uniform3fv(D.uSun, sunSeen);
        gl.uniform1f(D.uCovered, lightInStation ? 1 - admitted(lightInStation, eye(v.pitch)) : 0);
        gl.uniform1f(D.uTan, Math.tan(v.fov / 2));
        gl.uniform1f(D.uLook, shownWith.look);
        gl.uniform1i(D.uCabin, outside ? (state.pane ? 2 : 1) : 0);
        if (normal) gl.uniform3fv(D.uWindow, normal);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.BLEND);
      }
      if (lightInStation) {
        if (!dome) {
          dome = link('cupola');
          check(programs[programs.length - 1]);
        }
        if (!drawDome) drawDome = cupolaPass(gl, dome);
        drawDome(v, cam, lightInStation);
      }
      gl.useProgram(prog);
    }
    // The same passes run at startup and in flight. Only the initial
    // probe pauses between groups of draws so the browser can present
    // the loading screen while the driver finishes the work.
    function* frameSteps(fresh, now, probe) {
      lap('');
      const fitted = fit();
      if (!fitted) return false;
      if (LAND_ON) landTick(now);
      localWeather = !!(LAND_ON && state.localWeather && climate.data);
      const site = localWeather ? [state.lat, state.lon].join() : '';
      if (!localWeather || site !== climateSite) state.localLow = null;
      climateSite = site;
      const season = localWeather ? monthAt(YEAR, state.day, state.time) : 0;
      // The scene owns uSteps below, including on a frame that only
      // refreshes the weather after a delayed download.
      if (localWeather && updateClimate(landFrame(), season)) gl.useProgram(prog);
      // Flight already shifts the light and layer maps. Invalidate them on
      // a new origin, a change of mode or an hour of seasonal drift.
      const region = localWeather ? [site, Math.round(season * 8760)].join() : '';
      const v = view(), cam = cameraOf(v);
      if (aerial && land.relief && land.state === 'ready' && land.tiles) {
        const aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
        const fading = aerial.tick(now, aerialView(landAxes(), cam, v.fov, aspect, v.alt - state.terrain));
        // A still (including the wait before a recording) waits for the
        // visible photos. In flight they can stream over a ready map.
        land.photoPending = !state.speed && aerial.waiting();
        if (!state.speed) land.fading += fading;
      }
      lap('start');
      poll();
      lap('read');
      const dt = then === null ? 0 : Math.min(Math.max(now - then, 0), 100) / 1000;
      then = now;
      if (target !== null && logE !== null && pin === null) {
        // Fast towards less light (a brighter view), slower towards more. It
        // stops within ADAPT_STOP stops and starts again beyond ADAPT_START,
        // so that the noise of the picture does not keep the drawing going
        // at rest. In flight, which draws anyway, it keeps within
        // ADAPT_TRACK: it then neither lags the place by up to ADAPT_START
        // nor stops ADAPT_STOP short of the meter, which left the flown
        // picture 0.01 to 0.02 stops darker than a still at the place
        // reached (the flight check).
        const d = target - logE;
        adapting = Math.abs(d) > (state.speed > 0 ? ADAPT_TRACK : adapting ? ADAPT_STOP : ADAPT_START);
        if (adapting) logE += d * (1 - Math.exp(-dt / (d < 0 ? ADAPT_FAST : ADAPT_SLOW)));
      }
      // The white balance follows the meter's in the same way (in log),
      // and keeps the frames drawing while it moves.
      if (bal !== null) {
        const f = 1 - Math.exp(-dt / BALANCE_TIME);
        const step = bal.map((b, c) => Math.log(balTarget[c] / b));
        tinting = step.some(v => Math.abs(v) > BALANCE_STILL);
        if (tinting) bal = bal.map((b, c) => b * Math.exp(f * step[c]));
      }
      const way = [wrapped(state.drift[0] - driftPast[0]), v.alt - altPast, wrapped(state.drift[1] - driftPast[1])];
      // Start again without a past: at first, when the canvas has changed,
      // and when the place jumps (a weather chosen in the panel moves it;
      // a frame of flight goes at most 0.83 km: 30 000 km/h for 0.1 s).
      // Changing rows also changes the lens, even with the view fixed.
      const reset = restart || !camPast || fitted === 2 || (!state.cupola && v.fov !== fovPast) || Math.hypot(way[0], way[2]) > 1;
      restart = false;
      const flying = state.speed > 0;
      if (reset || !flying || Math.abs(way[1] - (state.climbed - climbedPast)) > CLIMB_STEP) altSeen = v.alt;
      // (The middle clouds: none until they are built, see midWanted.)
      const midWait = state.mid > 0 && midWanted(), midOn = !!mid && mid.ready && state.mid > 0;
      auroraClock(dt, playing, pace);
      aurora = auroraFor(v.alt, logE ?? firstE);
      const auroraWait = !!aurora && auroraWanted();
      if (auroraWait) aurora = null;
      const auroraMoves = !!aurora && (flying || playing);
      // (The programs with CELLS: from CELLS_KM up, see cellsWanted; their share's ease goes on a frame at a time.)
      const cellsWait = v.alt > CELLS_KM && cellsWanted(now);
      if (cells && cells.ready) cells.ease = Math.min(1, (now - cells.since) / CELLS_EASE);
      const turned = cellsShare(v.alt), easing = turned > 0 && cells.ease < 1;
      // (The land's tiles as they come and fade in: like the exposure moving, the picture follows them within a few
      // frames, without starting its mean again: counted in the look, every tile restarted it, and a flight showed
      // the clouds' grain for half a second.)
      // The index alone adds no colour. Keep it out of the look too.
      const landEasing = LAND_ON && (land.fading > 0 || land.version !== land.seen);
      if (LAND_ON) land.seen = land.version;
      if (LAND_ON) landSay(landEasing);
      if (LAND_ON) landSayPlace(now);
      // On a still sky, entering or leaving a seat can change the meter
      // under a wet deck. Changing the glass alone only needs a new display.
      const wetSeat = state.low.wet > 0 && state.seat !== 0;
      const look = [!!aurora, wetSeat, region, state.time, state.day, state.moonAge, state.lat, state.lon, state.clock, state.haze, builtHaze, state.wind, state.cirrus, altSeen, v.cloud, lowKey(), midOn ? midKey() : '', turned].join();
      // At rest the viewer can still enter or leave the Cupola without
      // changing the direction of the camera.
      const moved = flying || (!reset && (v.fov !== fovPast || cam.some((c, i) => c !== camPast[i])));
      const lit = !reset && look !== lookPast;
      // A benchmark needs new pictures even after the camera has come to rest.
      // The flaps, the glass and the choice of seat can change after
      // the sky has settled. Redraw the cabin over the same sky.
      const seatNow = state.seat * (state.pane ? 2 : 1);
      if (!pinnedScale && !reset && !moved && !lit && !adapting && !tinting && !landEasing && calm >= settleFrames + RELIGHT) {
        if (seatNow !== seatPast || (state.seat && state.flaps !== flapsPast)) {
          present(pictures[1 - turn], v, cam);
          if (pictured) pictured(now);
        }
        return midWait || cellsWait || auroraWait || easing;
      }
      if (moved || lit) lastStir = now;
      const small = pinnedScale || (now - lastStir < 150 ? scale : 1);
      // Keep the picture on one grid as the frame shrinks or grows
      // (UPSCALE in "mean"). On Max only a test can set a smaller scale.
      const [dw, dh] = drawSize;
      const pw = upscale ? dw : Math.max(1, Math.round(dw * small)), ph = upscale ? dh : Math.max(1, Math.round(dh * small));
      const [w, h] = upscale ? frameSize(drawSize, small * Q.frame) : [pw, ph];
      // Draw into the lower left of targets large enough for full scale.
      // Reallocating them at each step cost up to 100 ms on a phone.
      full = upscale ? frameSize(drawSize, Q.frame) : [w, h];
      shot = picture(shot, full[0], full[1], true);
      drew = true;
      const cur = pictures[turn] = picture(pictures[turn], pw, ph);
      const past = pictures[1 - turn] || (pictures[1 - turn] = picture(null, pw, ph));
      // At rest, count a smaller past frame only once when full detail
      // returns. The picture itself stays the same size on High.
      const grown = !reset && !moved && Q.frame === 1 && sizes && h > sizes.frame[1];
      still = reset || moved ? 0 : still + 1;
      // (The first stage's soft read in motion: see uMapSoft in fs.)
      mapSoft = reset ? 0 : moved ? Math.min(1, mapSoft + 0.5) : Math.max(0, mapSoft - 0.125);
      if (reset) {
        calm = 0;
        relit = RELIGHT + 1;
      } else if (lit) {
        calm = relit = 0;
      } else if (grown) {
        calm = 0;
        relit = Math.min(relit + 1, RELIGHT);
      } else {
        relit++;
        calm = moved || adapting || tinting || landEasing ? 0 : calm + 1;
      }
      // How many frames the past may count for (the shader keeps count, up to
      // 64). While the exposure moves, as while the view does: the picture
      // then follows it within a few frames.
      const trust = reset ? 0 : relit <= RELIGHT ? 1 : moved || adapting || tinting || landEasing ? motionTrust * Math.min(1, wayHeld(v.alt) / Math.hypot(...way)) : 63;
      const steps = fine ? 2048 : 255;                 // every half float up to 1 is a multiple of 1/2048
      const pass = drawn % 64;

      if (state.cirrus > 0) buildIce();
      // Checking a framebuffer can wait for every earlier draw. Make
      // and check these targets before submitting the air table and
      // shadow maps, especially when drawing the very first frame.
      if (v.cloud > 0 && !benchSkip.light) light = lightMap(light, full[0], full[1]);
      if (hasPasses(v, midOn)) {
        // (A pixel of the passes for Q.pass by Q.pass of the frame's: see Q_PASS in fs.)
        // The middle cloud pass has one more row for rays to the sun.
        // Allow for it once the layer is ready, even while it is off.
        const layers = aurora ? 4 : mid && mid.ready ? 3 : 2, rows = Math.ceil(full[1] / Q.pass);
        passes = passTarget(passes, Math.ceil(full[0] / Q.pass), rows + (layers >= 3 && rows < rowLimit ? 1 : 0), layers);
      }
      lap('targets');
      // The frame. New noise for each: where the ray crosses the pixel, and
      // where its samples lie.
      const k = drawn++ % 1024 + 1;
      const jitter = [halton(k, 2) - 0.5, halton(k, 3) - 0.5];
      // The layer that the first stage of the clouds' light draws (see
      // uLightMap in fs): its rays go through one pixel of each 2 by 2, all
      // four in turn, one a frame. They cross their pixels at a jitter of
      // the layer's own, by its own count (k >> 2), so that over its frames
      // they cover them evenly: halton(k, 2)'s first two digits are k's two
      // lowest bits, and with the frame's jitter each layer's rays fell in
      // one quarter of their pixels across.
      const layer = k % 4, own = (k >> 2) + 1;
      const mapJitter = [halton(own, 2) - 0.5, halton(own, 3) - 0.5];
      // In a half-size frame the four layer grids can show up as
      // paired pixels along cloud edges. Let each layer fill twice
      // after motion or a light change, then ease in the correction.
      const align = Q.frame < 1 ? Math.min(1, Math.max(0, (Math.min(still, relit) - 8) / SETTLE)) : 0;
      const each = [['uniform2f', 'uJitter', ...jitter], ['uniform1f', 'uPass', pass],
        ['uniform2f', 'uMapJitter', ...mapJitter], ['uniform1f', 'uMapSoft', mapSoft],
        ...(Q.ciPass > 1 ? [['uniform2f', 'uPassJitter', halton(k, 5) - 0.5, halton(k, 7) - 0.5]] : []),
        // (The middle clouds' record, once they are built, an amount of 0 too: the scene of a page that began with
        // them reads it. uSteps: the scene's own program has it set below.)
        ...(mid && mid.ready ? [['uniform4fv', 'uMid', midUniform()], ['uniform1f', 'uMidRolls', state.midLayer.rolls], ['uniform1f', 'uSteps', steps]] : []),
        // (The scene with CELLS has no uSteps of its own set either.)
        ...(turned > 0 ? [['uniform1f', 'uSteps', steps]] : [])];
      gl.uniform1f(uSteps, steps);
      // The map of the tops, for this frame's clouds.
      const topsKey = [v.cloud, lowKey()].join();
      if (v.cloud > 0 && topsKey !== topsFor) {
        drawTops(v.cloud, topsKey);
        if (probe) yield;
      }
      // The table of the air's light, for this frame's light, air and height.
      // (And where the weather at large thins a place in view, the place to 20 km: the table's mean shade of the
      // clouds follows it, see shadeMean in fs.)
      // (With ?land=1, for the sky as last placed: see placed. A placing in flight, where nothing else has changed,
      // has the table made again a part a frame, LUT_SPREAD frames for the whole, each part for the lights of its
      // frame: the table is the same for the lights turned round the vertical, as the scene reads it from the
      // stronger light's azimuth (uLutLight, this frame's), and the parts made a frame apart differ by what the
      // lights' heights change in a frame. Made at once, the frame that made it took 5.4 ms more on Direct3D 11.)
      const lutSky = lut ? placed(() => [...state.sun, state.sunOn, ...state.moon, state.moonI * moonAirFor(), ...state.light, state.lightShare]).join() : '';
      const lutRest = lut ? [region, state.haze, builtHaze, v.alt, v.cloud, midOn ? midKey() : '', ...(weatherScale(v.alt) ? state.place.map(c => Math.round(c / 20)) : [])].join() : '';
      const lutKey = `${lutSky}|${lutRest}`;
      // (Draws count of the table's lut.targets from the from-th, round.)
      const drawLut = (from, count) => {
        // (Not read while drawn into.)
        gl.activeTexture(gl.TEXTURE29);
        gl.bindTexture(gl.TEXTURE_3D, null);
        gl.activeTexture(gl.TEXTURE0);
        // (The view's uniforms once, with the first draw; then only the slice.)
        const air = midOn ? mid.air : airProg, draws = LUT_DRAWS.length, uSlice = place(air, 'uLutSlice'), uPart = place(air, 'uLutPart');
        for (let j = 0; j < count; j++) {
          const i = (from + j) % lut.targets.length, sl = Math.floor(i / draws), part = i % draws;
          gl.bindFramebuffer(gl.FRAMEBUFFER, lut.targets[i]);
          if (!j) draw(v, cam, LUT_AZ, LUT_EL, [...each, ['uniform1f', 'uLutScale', lutScale(v.alt)], ['uniform3fv', 'uLutLight', lutLight(v.alt)], ['uniform1f', 'uLutSlice', sl], ['uniform1f', 'uLutPart', part]], 3);
          else {
            gl.useProgram(air);
            gl.uniform1f(uSlice, sl);
            gl.uniform1f(uPart, part);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
        }
        gl.useProgram(prog);
        gl.activeTexture(gl.TEXTURE29);
        gl.bindTexture(gl.TEXTURE_3D, lut.texture);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
      };
      if (lut && lutKey !== lut.for) {
        if (LAND_ON && state.placed.flown && lut.for && lutRest === lut.rest) {
          if (!lut.job || lut.job.key !== lutKey) lut.job = { key: lutKey, left: lut.targets.length };
        } else {
          const total = lut.targets.length, batch = probe ? (software ? 2 : Math.ceil(total / 4)) : total;
          for (let i = 0; i < total; i += batch) {
            const n = Math.min(batch, total - i);
            drawLut(i, n);
            if (probe) yield (i + n) / total / 5;
          }
          lut.for = lutKey;
          lut.job = null;
        }
        lut.rest = lutRest;
      }
      if (lut && lut.job) {
        const n = Math.min(lut.job.left, Math.ceil(lut.targets.length / LUT_SPREAD));
        drawLut(lut.next, n);
        lut.next = (lut.next + n) % lut.targets.length;
        if (!(lut.job.left -= n)) {
          lut.for = lut.job.key;
          lut.job = null;
        }
      }
      // The sky's light on the clouds, for this frame's sun and haze (with ?land=1, as last placed).
      const skyKey = v.cloud > 0 || midOn ? placed(() => [...state.sun, state.sunOn, state.haze, builtHaze]).join() : '';
      if (skyKey && skyKey !== skyLightFor) {
        // (Its unit is free while the draw writes it; draw expects unit 0.)
        bind(27, null);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, skyLightTarget);
        draw(v, cam, 16, 3, each, 2);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        bind(27, skyLightMap);
        gl.activeTexture(gl.TEXTURE0);
        skyLightFor = skyKey;
      }
      // The depth maps, for this frame's light and clouds, and a place near
      // enough: redraw changed maps (small steps of a low light can
      // leave upper layers to the next frame, see shadowLayers), then the
      // first layer that is stale (flown too far), one a frame. (With
      // ?land=1, for the light as last placed; a placing in flight, where
      // only the light's way has changed (rest: the rest), leaves the light's
      // layers stale (m.old), each drawn again in its turn, a layer a frame,
      // for this frame's light: drawn at once, the frame took some 2 ms more.)
      const lowLight = [lowLightKey(), region].join();
      const [shade, shadeRest] = placed(() => v.cloud > 0 && state.lightI > 0
        ? [[v.alt, v.cloud, lowLight, ...state.light, turned].join(), [v.alt, v.cloud, lowLight, turned, state.light === state.sun].join()] : ['', '']);
      const columnKey = v.cloud > 0 ? [v.cloud, lowLight, turned].join() : '';
      const maps = [[shadowMap, shade, state.light, shadeRest], [columnMap, columnKey, [0, 1, 0], columnKey]];
      const shiftOf = at => [wrapped(state.drift[0] - at[0]), wrapped(state.drift[1] - at[1])];
      let eyeDrawn = false;
      // (eye: only the corner texel, the depth from the eye itself; see eyeShadow in fs.)
      // (all: the light's four layers at once, with layer 0; see four.)
      const drawLayer = (m, dir, layer, eye = false, all = false) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, all ? four.target : m.target);
        if (!all) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, m.texture, 0, layer);
        gl.viewport(0, 0, m.size, m.size);
        const sp = all ? four.prog : variant(shadowProg, turned), L = all ? four.L : sp === shadowProg ? S : cells.S;
        gl.useProgram(sp);
        gl.uniform2f(L.uRes, m.size, m.size);
        gl.uniform1f(L.uAlt, v.alt);
        gl.uniform3fv(L.uDir, dir);
        gl.uniform1f(L.uColumnMap, m.column ? 1 : 0);
        gl.uniform1f(L.uLayer, layer);
        gl.uniform2fv(L.uDrift, state.drift);
        gl.uniform2fv(L.uPlace, state.place);
        gl.uniform2f(L.uBigOn, weatherScale(v.alt), turned);
        gl.uniform1f(L.uWet, state.low.wet);
        gl.uniform1f(L.uCloud, v.cloud);
        gl.uniform2fv(L.uLowLimit, lowLimit());
        gl.uniform4fv(L.uLow, lowUniform());
        gl.uniform1f(L.uLowTowers, state.low.towers);
        if (eye) {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(0, 0, 1, 1);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (eye) gl.disable(gl.SCISSOR_TEST);
        gl.useProgram(prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        if (eye) return;
        if (!m.column && layer === 0) eyeDrawn = true;
        for (const l of all ? [0, 1, 2, 3] : [layer]) {
          m.at[l] = [state.drift[0], state.drift[1]];
          if (m.old) m.old[l] = false;
        }
      };
      // The middle clouds' depth straight up, layer 4 of the light's map
      // (see MID_MAP in fs): for this frame's layer, and when flown too far,
      // as any layer.
      const drawMid = () => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowMap.target);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, shadowMap.texture, 0, 4);
        gl.viewport(0, 0, shadowMap.size, shadowMap.size);
        const mp = variant(mid.map, turned), L = mp === mid.map ? mid.U : cells.U;
        gl.useProgram(mp);
        gl.uniform2f(L.uRes, shadowMap.size, shadowMap.size);
        gl.uniform1f(L.uAlt, v.alt);
        gl.uniform2fv(L.uDrift, state.drift);
        gl.uniform2fv(L.uPlace, state.place);
        gl.uniform2f(L.uBigOn, weatherScale(v.alt), turned);
        gl.uniform4fv(L.uMid, midUniform());
        gl.uniform1f(L.uMidRolls, state.midLayer.rolls);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(prog);
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        mid.at = [state.drift[0], state.drift[1]];
      };
      const midFor = midOn ? [midKey(), region, altSeen, turned].join() : '';
      if (midOn && midFor !== mid.for) {
        drawMid();
        mid.for = midFor;
      }
      // A layer more than three times SHADOW_STALE out of date (late) goes
      // first, the most out of date. The first stale one alone starves the
      // last in the order when a frame flies far: the light's layers grow
      // stale again before the column's and the middle clouds' map get
      // their turn, and those were never drawn again (at 30 000 km/h in
      // frames of 16 ms; at 3000 km/h in frames over 76 ms, 13 a second,
      // with the middle clouds, over 86 ms without). Where the first stale
      // one keeps every layer within 1.5 km (900 km/h at any frame time,
      // 3000 km/h at 13 frames a second or more), the order is as before.
      let stale = null, late = null, lateBy = 3 * SHADOW_STALE;
      const layers = lightLayers(shade ? state.light : null, shade !== shadowMap.for,
        !LAND_ON && !reset && shadeRest === shadowMap.rest);
      const climbing = four.can && !probe && !reset && flying && !turned && layers.length === 4 && state.climbed !== climbedPast;
      for (const [m, key, dir, rest] of maps) {
        if (!key) continue;
        if (key !== m.for || (m === shadowMap && layers.length)) {
          if (LAND_ON && state.placed.flown && m.for && rest === m.rest) m.old = [true, true, true, true];
          else if (m === shadowMap && climbing && fourReady()) {
            drawLayer(m, dir, 0, false, true);
            drawLayer(m, dir, 0, true);   // (the corner, from the eye)
          } else for (const layer of m.column ? [0, 1, 2, 3] : layers) {
            drawLayer(m, dir, layer);
            if (probe && software) yield;
          }
          m.for = key;
          m.rest = rest;
        }
        for (let layer = 0; layer < 4; layer++) {
          // (A layer of an old light counts as stale, not late.)
          const by = Math.max(Math.hypot(...shiftOf(m.at[layer])), m.old && m.old[layer] ? 2 * SHADOW_STALE : 0);
          if (!stale && by > SHADOW_STALE) stale = [m, dir, layer];
          if (by > lateBy) [late, lateBy] = [[m, dir, layer], by];
        }
      }
      const midBy = midOn ? Math.hypot(...shiftOf(mid.at)) : 0;
      if (midBy > lateBy) late = 'mid';
      if (!benchSkip.maps) {
        if (late === 'mid') drawMid();
        else if (late) drawLayer(...late);
        else if (stale) drawLayer(...stale);
        else if (midBy > SHADOW_STALE) drawMid();
      }
      if (shade && !eyeDrawn && !benchSkip.maps) drawLayer(shadowMap, state.light, 0, true);
      // (Where things were when each layer was drawn, for every program
      // that reads the maps.)
      const frame = [...each, ...(lut ? [['uniform1f', 'uLutScale', lutScale(v.alt)], ['uniform3fv', 'uLutLight', lutLight(v.alt)]] : []), ...maps.map(([m]) => ['uniform2fv', m.column ? 'uColumnShift' : 'uShadowShift', m.at.flatMap(shiftOf)]),
        ...(mid && mid.ready ? [['uniform2fv', 'uMidShift', shiftOf(mid.at)]] : [])];
      lap('maps');
      if (probe) yield 2 / 5;
      // The first stage of the clouds' light, then the frame, which reads it.
      // (benchRepeat, benchSkip: ?stats=bench3 only.)
      for (let r = 0; r < benchRepeat; r++) {
        const update = v.cloud > 0 && !benchSkip.light && !(benchSkip.lightOdd && drawn % 2);
        if (update) {
          // (The maps drawn before the view jumped or the light changed are
          // not read.)
          if (reset || lit) light.drawn.fill(null);
          light.newest = layer;
          light.drawn[layer] = { cam, mapJitter, drift: [state.drift[0], state.drift[1]], alt: v.alt, w, h, tan: Math.tan(v.fov / 2) };
        }
        const uniforms = light ? [...frame, ...lightMapUniforms(light, v, jitter, align)] : frame;
        if (update) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, light.targets[layer]);
          gl.activeTexture(gl.TEXTURE18);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
          gl.activeTexture(gl.TEXTURE0);
          draw(v, cam, w, h, uniforms, 0, Math.ceil(w / (2 * Q.pass)), Math.ceil(h / (2 * Q.pass)));
          gl.activeTexture(gl.TEXTURE18);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, light.texture);
          gl.activeTexture(gl.TEXTURE0);
          if (probe) yield;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, shot.target);
        yield* drawSteps(v, cam, w, h, uniforms, 1, w, h, probe);
      }

      lap('frame');
      // The picture: the mean so far, and this frame.
      gl.bindFramebuffer(gl.FRAMEBUFFER, cur.target);
      if (pw !== w || ph !== h) gl.viewport(0, 0, pw, ph);
      gl.useProgram(mean);
      bind(6, shot.colour);
      bind(7, shot.aux);
      bind(8, past.colour);
      bind(9, past.aux);
      gl.uniform2f(M.uRes, pw, ph);
      if (M.uJitter) {
        // At full size each pixel has its own sample, of unit weight.
        if (Q.frame === 1 && h === ph) gl.uniform2f(M.uJitter, 0, 0);
        else gl.uniform2f(M.uJitter, ...jitter);
        gl.uniform2f(M.uFrameRes, w, h);
      }
      gl.uniformMatrix3fv(M.uCam, false, cam);
      gl.uniform1f(M.uTan, Math.tan(v.fov / 2));
      gl.uniform1f(M.uAlt, v.alt);
      gl.uniformMatrix3fv(M.uCamPast, false, camPast || cam);
      // Turning from the round window to the limb changes the lens.
      gl.uniform1f(M.uTanPast, Math.tan((reset ? v.fov : fovPast) / 2));
      gl.uniform2f(M.uResPast, past.w, past.h);
      gl.uniform3fv(M.uWay, reset ? [0, 0, 0] : way);
      gl.uniform1f(M.uTrust, trust);
      gl.uniform1f(M.uSteps, steps);
      gl.uniform1f(M.uPass, pass);
      gl.uniform1f(M.uMoving, auroraMoves ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      camPast = cam;
      fovPast = v.fov;
      driftPast = [state.drift[0], state.drift[1]];
      altPast = v.alt;
      climbedPast = state.climbed;
      lookPast = look;

      // The first picture is metered, and begun again at that exposure: it is
      // not shown. Prime has drawn it before and read its meter; if what it
      // is drawn from has not changed since, that reading stands. Else the
      // meter is read at once: the only frame that waits for the GPU.
      if (logE === null) {
        const from = [pw, ph, w, h, cam, v.fov, v.alt, v.cloud, v.look, region, state.sun, state.sunOn, state.moon, state.moonI,
          state.sky, state.haze, state.wind, state.drift, state.place, state.cirrus, state.light, state.lightI, state.lightShare, builtHaze, fine, midOn ? midKey() : ''].join();
        if (!probe) meterPicture(cur, from === primed ? null : 'now');
        if (probe) {
          primed = from;
          return true;
        }
        primed = null;
        logE = pin ?? target;
        bal = balTarget;
        restart = true;
        turn = 1 - turn;
        return true;
      }
      lap('mean');
      if (waiting === null && now - meteredAt >= meterEvery()) {
        meterPicture(cur, 'later');
        meteredAt = now;
      }

      lap('meter');
      present(cur, v, cam);
      turn = 1 - turn;
      if (pictured) pictured(now);
      if (shown) {
        mark('first picture shown');
        shown();
        shown = null;
        if (LAND_ON) landFetch();
        if (ahead && !ahead.done) setTimeout(ahead.scene, 0);
      }

      lap('show');
      // Too slow for 25 frames a second, twice in a row (the first frames
      // of a page are slow on any GPU): draw fewer pixels. Fast again: try
      // more. Gaps longer than a quarter of a second are not frames (the
      // page was hidden).
      const wall = Date.now();
      if (chained && !pinnedScale && small === scale && wall - clock < 250) {
        span += wall - clock;
        count++;
        timed(wall - clock, small);
      }
      clock = wall;
      if (!fixedScale && !pinnedScale && count >= 4 && span >= 400) {
        const ms = span / count;
        slow = ms > SCALE_SLOW ? slow + 1 : 0;
        if (wall > ceilingUntil) ceiling = 0;
        // (Until issue #80 it grew only under 24 ms a frame, and frames of
        // 24 to 40 ms, as at 30 frames a second, kept a picture shrunk by a
        // few slow ones small for good. Grown whenever the larger frames
        // were expected under SCALE_SLOW, with no room and no ceiling, it
        // went up and down every few seconds where frames took about that
        // long, and where frames wait for the screen's refresh, which hides
        // the room left, at each try. Shrunk from a size too large as from
        // any slow one, by sqrt(SCALE_AIM / ms), the picture fell further
        // than the ceiling asked, to 0.76 of the canvas's width from 0.98
        // with frames of 50 ms, and grew back over 2 s at each try.)
        if (slow >= 2) {
          if (sinceGrow < SCALE_SOON) {
            ceiling = tooLarge = scale;
            ceilingUntil = wall + hold;
            hold = Math.min(2 * hold, SCALE_HOLD_MAX);
            scale = Math.max(Q.minScale || MIN_SCALE, Math.min(SCALE_BELOW * ceiling, grownFrom));
          } else scale = Math.max(Q.minScale || MIN_SCALE, scale * Math.sqrt(SCALE_AIM / ms));
          sinceGrow = Infinity;
        } else {
          sinceGrow++;
          if (sinceGrow === SCALE_SOON && scale >= tooLarge) hold = SCALE_HOLD;
          if (ceiling && ms * (ceiling / scale) ** 2 <= SCALE_ROOM) {
            ceiling = 0;
            hold = SCALE_HOLD;
          }
          let next = Math.min(ceiling ? SCALE_BELOW * ceiling : 1, scale * Math.min(SCALE_GROW, Math.sqrt(SCALE_ROOM / ms)));
          if (!ceiling && SCALE_GROW * scale >= 1 && ms / (scale * scale) < SCALE_FULL) next = 1;
          if (next > scale && next >= Math.min(1, 1.01 * scale)) {
            grownFrom = scale;
            scale = next;
            sinceGrow = 0;
          }
        }
        span = count = 0;
      }
      chained = !!pinnedScale || flying || adapting || tinting || calm < settleFrames + RELIGHT || midWait || auroraWait;
      sizes = { shown: [gl.drawingBufferWidth, gl.drawingBufferHeight], picture: [pw, ph], frame: [w, h], passes: [Math.ceil(w / Q.pass), Math.ceil(h / Q.pass)], light: [Math.ceil(w / (2 * Q.pass)), Math.ceil(h / (2 * Q.pass))],
        scale: small, level: levelName };
      return chained;
    }
    // The GPU's time for each frame (gpuTimed), read a few frames later,
    // when the GPU has it: the read does not wait.
    const timer = gpuTimed ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const queries = [];
    const drawFrame = (fresh, now) => frameSteps(fresh, now, false).next().value;
    const render = (fresh, now) => {
      if (!timer) return drawFrame(fresh, now);
      while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = queries.shift(), ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
        gl.deleteQuery(q);
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpuTimed(ns / 1e6);
      }
      const q = queries.length < 4 ? gl.createQuery() : null;
      if (q) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      drew = false;
      const more = drawFrame(fresh, now);
      if (q) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        if (drew) queries.push(q);
        else gl.deleteQuery(q);
      }
      return more;
    };
    render.sizes = () => sizes;
    // (?stats=bench3: variants of the scene's and of the low clouds'
    // programs, compiled on demand, defs by name; a variant that does not
    // compile is left out. use() swaps them in; bench() sets how many times
    // a frame draws its passes and its scene, and which it skips.)
    render.variants = async list => {
      const made = {};
      const first = programs.length;
      for (const [name, pass, defs] of list) {
        const text = (pass ? `#define ${pass}\n` : '') + defs;
        made[name] = pass === 'CLOUD_PASS' ? linkClouds(text, midFirst) : link('fs', text, midFirst);
      }
      const progs = programs.slice(first);
      for (let i = 0; i < 900 && parallel && progs.some(([p]) => !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)); i++) await new Promise(r => setTimeout(r, 100));
      for (const [name] of list) {
        try {
          for (const p of [made[name], cloudLights.get(made[name])]) if (p) {
            check(progs.find(([q]) => q === p));
            fixedFor(p);
          }
        } catch (err) {
          delete made[name];
        }
      }
      return made;
    };
    render.bench = (repeat, skip) => {
      benchRepeat = repeat || 1;
      benchSkip = skip || {};
    };
    render.use = (scene, cloud, cirrus) => {
      sceneUse = scene || prog;
      cloudUse = cloud || cloudProg;
      ciUse = cirrus || null;
    };
    // ?stats=bench and bench3: wake a settled page and keep drawing at s.
    // Leave the automatic scale alone. On release discard the test pictures
    // (a smaller frame or a different shader) and let the view settle again.
    render.pin = s => {
      if (pinnedScale && !s) restart = true;
      pinnedScale = s;
      chained = false;
      if (wake) wake();
    };

    // The first frame, drawn before it is asked for, as it will be drawn
    // (render as a probe, which then leaves its state as it was), and its
    // meter read once the GPU has drawn it: so the first frame need not
    // wait for the GPU. On drivers that finish a program at its first draw,
    // this also gets that out of the way before the first frame.
    // The meter reads the light before the exposure, so one reading gives
    // the exposure the picture asks for, whatever exposure it was drawn at;
    // but for what the night eye sees (the rods, uNightEye and uNightGrey),
    // which hangs on the exposure. Where that differs between the exposure
    // drawn at and the one read, the picture is drawn and metered again at
    // the one read, until a reading lies within ADAPT_START of the exposure
    // it was drawn at (a fixed point: the next reading moves by less still),
    // so that the page does not fade at its start. (Before, the light the
    // cirrus scatters forward was metered as it rolls off on the screen,
    // after the exposure, and with cirrus every first picture was drawn up
    // to six times: four in the default view.)
    const probe = async () => {
      const kept = [then, restart, lastStir, calm, relit, drawn, camPast, fovPast, driftPast, altPast, climbedPast, altSeen, lookPast, turn];
      const steps = frameSteps(true, performance.now(), true);
      let result = steps.next();
      while (!result.done) {
        await settle();
        if (result.value !== undefined) done('loadFrame', result.value);
        result = steps.next();
      }
      const more = result.value;
      [then, restart, lastStir, calm, relit, drawn, camPast, fovPast, driftPast, altPast, climbedPast, altSeen, lookPast, turn] = kept;
      return more;
    };
    const PRIME_DRAWS = 6;                   // at most
    const prime = async () => {
      if (!await probe()) return;                  // the canvas has no place on the page yet
      // Its meter, once the GPU has drawn it: metered at once after its
      // draws (the first of each program), the meter sometimes read the
      // picture before it was drawn (WSL's Direct3D 12 driver under ANGLE,
      // about one load in fifteen with the 256^3 body): it read black, the
      // first frame began some 17 stops too bright, and the still after 46
      // frames was another picture.
      await settle();
      done('loadFrame', 3 / 5);
      meterPicture(pictures[turn], null);
      // And show, which only the second frame draws: into the meter's
      // blocks (8 bits, as the canvas), without a pixel (the scissor).
      // (And the enlargement's two passes, where the level has them, and
      // the sun's dazzle.)
      gl.bindFramebuffer(gl.FRAMEBUFFER, blocks.target);
      gl.useProgram(show);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const p of [...(enlarge || []), dazzle]) {
        gl.useProgram(p);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.SCISSOR_TEST);
      gl.useProgram(prog);
      await settle();
      readMeter();
      const eyed = (a, b) => nightEyeFor(a) !== nightEyeFor(b) || nightGreyFor(a) !== nightGreyFor(b);
      if (pin !== null) return;
      for (let n = 1; n < PRIME_DRAWS && target !== null && Math.abs(target - firstE) > ADAPT_START && eyed(target, firstE); n++) {
        firstE = target;
        await probe();
        await settle();
        meterPicture(pictures[turn], null);
        await settle();
        readMeter();
      }
    };
    // The last segment follows the air table, shadows, exposure sample,
    // completed meter and the first picture actually presented.
    // Some drivers finish compiling the scene on its first draw.
    doing = 'drawing the first frame';
    await prime();
    mark('first frame drawn');
    done('loadFrame', 4 / 5);
    return render;
  }
export { makeSky };
