// ETOPO heights in km. Same transfer as make-relief.py and the same
// padded, cell-centred grid as reliefAt in scene/pass/relief.glsl.
// Decode before interpolation so the eye and the ground follow a slope
// together. The GPU rounds the decoded samples to a half float.
const COLOUR_LAYERS = 40, GLOBAL = 8, LOCAL = 4;
const RELIEF_LAYERS = GLOBAL + LOCAL;
const heights = Float32Array.from({length: 256}, (_, i) => {
  const c = i / 255;
  return 9 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
});

// Only the one tile being put on needs the larger buffer for a GL upload.
// Keep the codes for reading the height below the eye during flight.
function reliefDecoder(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D context for the relief tiles');
  const km = new Float32Array(size * size);
  return bitmap => {
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, size, size);
    const codes = new Uint8Array(km.length);
    for (let i = 0; i < km.length; i++) {
      const code = data[4 * i];
      codes[i] = code;
      km[i] = heights[code];
    }
    return { codes, km };
  };
}

function sampleRelief(codes, size, x, y) {
  const i = Math.floor(x), j = Math.floor(y), dx = x - i, dy = y - j;
  const row = p => heights[codes[p]] * (1 - dx) + heights[codes[p + 1]] * dx;
  return (1 - dy) * row(i + j * size) + dy * row(i + (j + 1) * size);
}

// The two sides of a seam must hand over to the coarser map at the
// same rate, including diagonal neighbours at corners. See joinHeight.
function heightFade(land, k, ix, iy, u, v, fade) {
  const { cols, rows } = land.levels[k], e = land.slots;
  const ramp = t => {
    const a = Math.min(1, Math.min(t, 1 - t) * (1080 / 32));
    return a * a * (3 - 2 * a);
  };
  const sx = ramp(u), sy = ramp(v);
  const edge = (dx, dy, t) => {
    const x = (ix + dx + cols) % cols, y = iy + dy;
    if (y < 0 || y >= rows) return;
    const p = 4 * (COLOUR_LAYERS + (k === 3 ? x + y * cols : GLOBAL + x % 2 + 2 * (y % 2)));
    const other = e[p] === x && e[p + 1] === y && e[p + 3] >= 0 ? e[p + 2] : 0;
    fade = Math.min(fade, other + (1 - other) * t);
  };
  const dx = u < 0.5 ? -1 : 1, dy = v < 0.5 ? -1 : 1;
  if (sx < 1) edge(dx, 0, sx);
  if (sy < 1) edge(0, dy, sy);
  if (sx < 1 && sy < 1) edge(dx, dy, Math.max(sx, sy));
  return fade;
}

// px, py in degrees from (-180, 90), going east and south. At the eye
// the fine level has full weight once it has arrived. An empty (ocean)
// tile fades to zero, an absent one leaves the coarser height in place.
function groundHeight(land, px, py) {
  let h = 0;
  for (const k of [3, 4]) {
    const L = land.levels[k], x = px / L.deg, y = py / L.deg;
    const ix = Math.floor(x), iy = Math.min(L.rows - 1, Math.floor(y));
    const layer = COLOUR_LAYERS + (k === 3 ? ix + iy * L.cols : GLOBAL + ix % 2 + 2 * (iy % 2));
    const slot = 4 * layer, e = land.slots, codes = land.heights[layer];
    if (e[slot] !== ix || e[slot + 1] !== iy || e[slot + 3] < 0 || e[slot + 2] <= 0) continue;
    const z = codes ? sampleRelief(codes, land.size, (x - ix) * 1080 + 15.5, (y - iy) * 1080 + 15.5) : 0;
    h += heightFade(land, k, ix, iy, x - ix, y - iy, e[slot + 2]) * (z - h);
  }
  return h;
}

export { COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS, reliefDecoder, groundHeight, sampleRelief };
