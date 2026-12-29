import { HERO_PIXELS } from './constants.js';
  let heroPixels = HERO_PIXELS.wqhd;
  const setHeroPixels = v => { heroPixels = v; };
  // The size in pixels the picture is drawn at, for a place of cw by ch CSS
  // pixels at the level Q: its device pixels, but at most Q.dpr per CSS
  // pixel, and no more than the drawing limit (heroPixels) allows, or the
  // level's share of it: Q.pixels is the level's limit at the default
  // choice (WQHD), and the other choices scale it. (Until issue #269 the
  // level's limit stood alone and the smaller of the two won: at high, mid
  // and low it was under every choice, and the choice changed nothing.)
  const drawnSize = (cw, ch, Q) => {
    let scale = Math.min(window.devicePixelRatio || 1, Q.dpr);
    scale = Math.min(scale, Math.sqrt(heroPixels * Math.min(1, Q.pixels / HERO_PIXELS.wqhd) / (cw * ch)));
    return [Math.max(1, Math.round(cw * scale)), Math.max(1, Math.round(ch * scale))];
  };
  // When the frame is smaller than the picture, both axes of the
  // camera use the rounded height. Cover the full width of that view.
  const frameSize = ([w, h], scale) => {
    const rows = Math.max(1, Math.round(h * scale));
    return [Math.ceil(w * rows / h), rows];
  };
  // The canvas's own size for that place, where the level enlarges the
  // picture itself (`enlarge`, see the shader "enlarge"): the device pixels
  // it covers (device: as the browser counts them, else its CSS size times
  // the ratio), at most SHOWN_MAX of them, and never fewer than the
  // picture's (drawn). Elsewhere the picture's: the browser stretches the
  // canvas to the screen, with its plain filter.
  const SHOWN_MAX = 5120 * 2880;
  // The device pixels a canvas covers, as the browser last counted them
  // (size; null until it has, or where it does not count them): one
  // observer for each canvas, however many renderers it has.
  const observed = new WeakMap();
  const devicePixels = canvas => {
    if (observed.has(canvas)) return observed.get(canvas);
    const d = { size: null };
    observed.set(canvas, d);
    try {
      new ResizeObserver(es => {
        const s = es[es.length - 1].devicePixelContentBoxSize;
        if (s && s[0]) d.size = [s[0].inlineSize, s[0].blockSize];
      }).observe(canvas, { box: 'device-pixel-content-box' });
    } catch (err) {}   // (a browser without that box: the ratio serves)
    return d;
  };
  const shownSize = (cw, ch, Q, drawn, device) => {
    const r = window.devicePixelRatio || 1;
    let [w, h] = device && Math.abs(device[0] - cw * r) <= 2 && Math.abs(device[1] - ch * r) <= 2 ? device : [Math.round(cw * r), Math.round(ch * r)];
    if (!Q.enlarge || w * h <= drawn[0] * drawn[1]) return drawn;
    if (w * h > SHOWN_MAX) {
      const s = Math.sqrt(SHOWN_MAX / (w * h));
      [w, h] = [Math.round(w * s), Math.round(h * s)];
    }
    return [Math.max(w, drawn[0]), Math.max(h, drawn[1])];
  };
export { setHeroPixels, drawnSize, frameSize, devicePixels, shownSize };
