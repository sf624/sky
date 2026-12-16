import { RAD } from './constants.js';
import './sizes.js';
import './atmosphere.js';
import { MID_RANGE, state } from './state.js';
import './astronomy.js';
import './stars.js';
import './exposure.js';
import { params } from './flags.js';
import './world.js';
import { yearGiven, YEAR } from './celestial.js';
import './camera.js';
import { nextFrame } from './slices.js';
import './gl.js';
import { hero } from './labels.js';
import './renderer.js';
import { heroCanvas, render, setRender, setLoaded, debug, kick, connectLoop } from './loop.js';
import { MID_FIRST, pixels, playing, pace, setLast, schedule } from './controls.js';
import { hudOn, drawHud } from './hud.js';
import './sound.js';
import { fly, connectSteering } from './steering.js';
import { showIntro, wake, connectPanel } from './panel.js';
import './startview.js';
import { named, choice, level, remember, load, fail, fall, showQuality } from './quality.js';
connectLoop({ fly, fall, drawHud });
connectSteering({ setDebug });
connectPanel({ showQuality });
  // ---------- Debug ----------
  // ?debug=1 (or the I key, remembered like the HUD): the build, the address
  // that draws this view again, the renderer, the canvas and the frame time,
  // in a corner, so that a screenshot says how to see the same. Off, nothing
  // of it exists in the page but window.__debug and the key. window.__debug()
  // gives it all for the tools, on or off.
  const rounded = (x, n) => +(+x).toFixed(n);
  // The address of the view now, as the page reads it: every parameter that
  // shapes the picture. (Not ?expo: the page meters its own; it is shown.)
  function debugQuery() {
    const deg = x => rounded(((x / RAD) % 360 + 540) % 360 - 180, 2);
    const q = {
      date: rounded(state.day, 0), time: rounded(state.time, 3), clock: state.clock,
      lat: rounded(state.lat, 2), lon: rounded(state.lon, 2), alt: rounded(state.alt, 4),
      at: rounded(state.place[0], 3) + ',' + rounded(state.place[1], 3),
      yaw: deg(state.yaw), pitch: rounded(state.pitch / RAD, 2),
      heading: deg(state.heading), bank: rounded(state.bank / RAD, 2), climb: rounded(state.climb / RAD, 2),
      speed: rounded(state.speed, 1), cloud: rounded(state.cloud, 3), mid: rounded(state.mid, 3), cirrus: rounded(state.cirrus, 3),
      haze: rounded(state.haze, 2), wind: rounded(state.wind, 1), moon: rounded(state.moonAge, 3),
      quality: level || (named(choice) ? choice : 'auto'), pixels: pixels.value,
      hud: hudOn ? 1 : 0, lang: LANG,
    };
    // (The middle layer's record, where it is not as at first: a weather sets it.)
    for (const k in MID_RANGE) if (state.midLayer[k] !== MID_FIRST[k] && state.midLayer[k] !== null) q['mid' + k] = rounded(state.midLayer[k], 3);
    if (params.has('res')) q.res = params.get('res');
    // (On the UTC clock the year makes the moment; and a year given is kept.)
    if (state.clock === 'utc' || yearGiven) q.year = YEAR;
    return Object.entries(q).map(([k, v]) => k + '=' + v);
  }
  function debugData() {
    const gl = render ? heroCanvas.getContext('webgl2') : null;
    const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const query = debugQuery().join('&'), E = window.__exposure;
    const meta = document.querySelector('meta[name="build"]');
    return {
      build: meta ? meta.content : 'dev', query, url: location.origin + location.pathname + '?' + query,
      renderer: gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null,
      canvas: [heroCanvas.width, heroCanvas.height], css: [heroCanvas.clientWidth, heroCanvas.clientHeight],
      dpr: window.devicePixelRatio || 1, quality: level, choice,
      frameMs: debug.at && performance.now() - debug.at < 1000 ? rounded(debug.ms, 1) : null,
      exposure: typeof E === 'number' ? rounded(E, 3) : null,
    };
  }
  window.__debug = debugData;
  let debugBox = null, debugTimer = 0;
  function showDebug() {
    const d = debugData(), box = debugBox;
    box.head.textContent = `build ${d.build}\n${d.renderer || 'no renderer yet'}\n` +
      `canvas ${d.canvas.join('x')}, CSS ${d.css.join('x')}, DPR ${rounded(d.dpr, 2)}\n` +
      `quality ${d.quality || '-'}${d.choice === 'auto' ? ' (auto)' : ''}, ${d.frameMs === null ? 'at rest' : d.frameMs + ' ms a frame'}, ` +
      `exposure ${d.exposure === null ? '-' : d.exposure + ' (log2)'}`;
    // The line breaks after each &, not inside a number.
    box.line.replaceChildren(...d.query.split('&').flatMap((p, i) => [document.createTextNode((i ? '&' : '?') + p), document.createElement('wbr')]));
    box.url = d.url;
  }
  function copyDebugUrl() {
    const text = debugData().url, done = () => { debugBox.button.textContent = 'Copied'; setTimeout(() => { if (debugBox) debugBox.button.textContent = 'Copy URL'; }, 1500); };
    const old = () => {
      const t = document.createElement('textarea');
      t.value = text;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t);
      t.select();
      try { if (document.execCommand('copy')) done(); } catch (err) {}
      t.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, old);
    else old();
  }
  function setDebug(on, keep) {
    debug.on = on;
    document.body.classList.toggle('debugging', on);
    if (on && !debugBox) {
      const el = document.createElement('div');
      el.className = 'debug';
      const head = document.createElement('div'), line = document.createElement('span'), button = document.createElement('button');
      line.className = 'q';
      button.type = 'button';
      button.textContent = 'Copy URL';
      button.addEventListener('click', copyDebugUrl);
      el.append(head, line, button);
      document.body.append(el);
      debugBox = { el, head, line, button, url: '' };
    }
    if (debugBox) debugBox.el.hidden = !on;
    clearInterval(debugTimer);
    debug.at = 0;
    if (on) {
      showDebug();
      debugTimer = setInterval(showDebug, 300);
    }
    if (keep) try { localStorage.setItem('sky.debug', on ? '1' : '0'); } catch (err) {}
  }
  {
    const asked = params.get('debug');
    let stored = null;
    try { stored = localStorage.getItem('sky.debug'); } catch (err) {}
    if (asked === '1' || asked === '0' ? asked === '1' : stored === '1') setDebug(true, false);
  }

  // After the first paint: an animation frame runs before it, a message after.
  nextFrame()
    .then(nextFrame)
    .then(() => new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = resolve;
      channel.port2.postMessage(0);
    }))
    .then(load)
    .catch(err => {
      fail(err);
      return null;
    })
    .then(made => {
      setRender(made);
      setLoaded(true);
      hero.dataset.sky = made ? 'ready' : 'failed';
      if (choice === 'auto' && made) remember();
      kick();
      // A time-lapse asked for in the address starts now, not during the loading.
      if (playing) {
        if (pace !== 1) setLast(performance.now());
        schedule();
      }
      showIntro();
      wake();
    });
