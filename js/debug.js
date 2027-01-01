import { RAD } from './constants.js';
import { MID_RANGE, state } from './state.js';
import { params, auroraKp, LAND_ON, RELIEF_ON, AERIAL_ON } from './flags.js';
import { flightTurn } from './world.js';
import { yearGiven, YEAR } from './celestial.js';
import { heroCanvas, render, debug } from './loop.js';
import { LOW_FIRST, MID_FIRST, pixels } from './controls.js';
import { hero } from './labels.js';
import { hudOn } from './hud.js';
import { named, choice, level } from './quality.js';
  // ---------- Debug ----------
  // ?debug=1 (or the I key, remembered like the HUD): the build, the address
  // that draws this view again, the renderer, the size drawn, the canvas and the frame time,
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
      lat: rounded(state.lat, 2), lon: rounded(state.lon, 2), alt: rounded(state.selectedAlt, 4),
      at: rounded(state.place[0], 3) + ',' + rounded(state.place[1], 3),
      yaw: deg(state.yaw), pitch: rounded(state.pitch / RAD, 2),
      heading: deg(state.heading), bank: rounded(state.bank / RAD, 2), climb: rounded(state.climb / RAD, 2),
      speed: rounded(state.speed, 1),
      ...(state.localWeather ? { weather: 'local' } : { cloud: rounded(state.cloud, 3), mid: rounded(state.mid, 3), cirrus: rounded(state.cirrus, 3) }),
      haze: rounded(state.haze, 2), wind: rounded(state.wind, 1), moon: rounded(state.moonAge, 3),
      quality: level || (named(choice) ? choice : 'auto'), pixels: pixels.value,
      hud: hudOn ? 1 : 0, lang: LANG,
    };
    if (LAND_ON) {
      q.land = 1;
      const turn = flightTurn();
      if (turn) q.turn = turn;
      if (!RELIEF_ON) q.relief = 0;
      if (AERIAL_ON) q.aerial = 'gsi';
    }
    if (state.seat) {
      q.wing = state.seat < 0 ? 'left' : 'right';
      if (!state.pane) q.pane = 0;
      if (state.overWing) q.row = 'wing';
      if (state.wingEye) q.wingEye = state.wingEye.join(',');
      if (state.flaps !== 'auto') q.flaps = state.flaps;
    }
    // Keep the low layer as setLow left it. Rounding its base can change
    // the depth limit or put the layer on the other side of the tower limit.
    for (const k in state.low) if (state.low[k] !== LOW_FIRST[k]) q['low.' + k] = state.low[k];
    // (The middle layer's record, where it is not as at first: a weather sets it.)
    for (const k in MID_RANGE) if (state.midLayer[k] !== MID_FIRST[k] && state.midLayer[k] !== null) q['mid' + k] = rounded(state.midLayer[k], 3);
    if (state.cupola) q.cupola = 1;
    if (auroraKp !== null) q.aurora = auroraKp;
    if (params.has('res')) q.res = params.get('res');
    // (On the UTC clock the year makes the moment; and a year given is kept.)
    if (state.clock === 'utc' || yearGiven || state.localWeather) q.year = YEAR;
    return Object.entries(q).map(([k, v]) => k + '=' + v);
  }
  function debugData() {
    const gl = render ? heroCanvas.getContext('webgl2') : null;
    const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const query = debugQuery().join('&'), E = window.__exposure;
    const meta = document.querySelector('meta[name="build"]');
    // The same sizes as in ?stats, available after the first frame.
    const sizes = render && render.sizes && render.sizes();
    return {
      build: meta ? meta.content : 'dev', query, url: location.origin + location.pathname + '?' + query,
      renderer: gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null,
      picture: sizes ? sizes.picture : null, frame: sizes ? sizes.frame : null,
      canvas: [heroCanvas.width, heroCanvas.height], css: [heroCanvas.clientWidth, heroCanvas.clientHeight],
      dpr: window.devicePixelRatio || 1, quality: level, choice,
      frameMs: debug.at && performance.now() - debug.at < 1000 ? rounded(debug.ms, 1) : null,
      exposure: typeof E === 'number' ? rounded(E, 3) : null,
      map: LAND_ON ? hero.dataset.land || 'waiting' : null,
    };
  }
  window.__debug = debugData;
  let debugBox = null, debugTimer = 0;
  function showDebug() {
    const d = debugData(), box = debugBox;
    const frame = d.frame && d.frame.some((n, i) => n !== d.picture[i]) ? `frame ${d.frame.join('x')}, ` : '';
    box.head.textContent = `build ${d.build}\n${d.renderer || 'no renderer yet'}\n` +
      `${frame}picture ${d.picture ? d.picture.join('x') : '-'}, canvas ${d.canvas.join('x')}, CSS ${d.css.join('x')}, DPR ${rounded(d.dpr, 2)}\n` +
      `quality ${d.quality || '-'}${d.choice === 'auto' ? ' (auto)' : ''}, ${d.frameMs === null ? 'at rest' : d.frameMs + ' ms a frame'}, ` +
      `exposure ${d.exposure === null ? '-' : d.exposure + ' (log2)'}` +
      (d.map ? `\nmap ${d.map}` : '');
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
      hero.append(t);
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
      // The hero goes full screen. Its siblings stay behind it.
      hero.append(el);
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
export { setDebug };
