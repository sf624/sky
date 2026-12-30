// ETOPO heights in km. Same transfer as make-relief.py and the same
// padded, cell-centred grid as reliefAt in scene/pass/relief.glsl.
// Decode before interpolation so the eye and the ground follow a slope
// together. The GPU rounds the decoded samples to a half float.
const COLOUR_LAYERS = 40, GLOBAL = 8, LOCAL = 4;
const RELIEF_LAYERS = GLOBAL + LOCAL + LOCAL;
const heights = Float32Array.from({length: 256}, (_, i) => {
  const c = i / 255;
  return 9 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
});

// Split the position of the eye on the ground before conversion to
// single precision. Whole km identify the noise cells. For the 2° map
// and the repeating parcel texture, keep the phase within one tile.
function groundOrigin(frame, radius) {
  const [x, y, z] = frame.subarray(3, 6);
  const whole = [x, y, z].map(v => Math.floor(v * radius));
  const part = [x, y, z].map((v, i) => v * radius - whole[i]);
  const lon = Math.atan2(y, x), lat = Math.atan2(z, Math.hypot(x, y));
  const u = (lon / Math.PI + 1) * 90, v = 45 - lat / Math.PI * 90;
  const frac = q => q - Math.floor(q);
  const phase = pole => {
    // Each pole projects its hemisphere, plus a strip across the equator.
    if (pole * z < -0.1) return [0, 0];
    const k = 1.57 * radius / ((1 + pole*z) * 3.456);
    return [frac(x*k), frac(y*k)];
  };
  return {
    whole, part,
    cover: [Math.floor(u) % 180, Math.floor(v), frac(u), frac(v)],
    parcel: [...phase(1), ...phase(-1)],
  };
}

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

// A 9° height tile contains five by five patches. Build just the two
// by two under the eye. At five times the resolution each has the same
// size and padding as its parent. Work in km, including the detail layer.
const PATCH = { deg: 1.8, cols: 200, rows: 100 };
const FIRST_PATCH = COLOUR_LAYERS + GLOBAL + LOCAL;
const patchSlot = (ix, iy) => FIRST_PATCH + ix % 2 + 2 * (iy % 2);
const parentSlot = (ix, iy) => COLOUR_LAYERS + GLOBAL + ix % 2 + 2 * (iy % 2);

// One repeatable set of grooves per source sample. The phases are
// attached to the globe, so both sides of a tile edge get the same
// terrain, including in the buffer past the date line.
function phaseAt(x, y) {
  let r = Math.imul(x, 0x521f45a3) ^ Math.imul(y, 0x57c166b3);
  r = Math.imul(r ^ (r >>> 16), 0x7feb352d);
  r = Math.imul(r ^ (r >>> 15), 0x846ca68b);
  return (r ^ (r >>> 16)) / 2147483648;
}
const unit = x => Math.min(1, Math.max(0, x));
// Catmull–Rom with a zero tangent at either end of a plateau.
const cubic = (a, b, c, d, t) => {
  if (b === c) return b;
  const s = a === b ? 0 : 0.5 * (c - a), e = c === d ? 0 : 0.5 * (d - b);
  return b + t * (s + t * (3*(c - b) - 2*s - e + t * (2*(b - c) + s + e)));
};
const wave = (field, i, x, y) => Math.cos(field[i] + field[i + 1] * x + field[i + 2] * y);

const N = 1112, STRIDE = 216, PAD = 6, SIZE = STRIDE + 2 * PAD;

// A flat block or a block entirely below the lowland threshold
// already has its final shape. Include the source filter's halo.
function patchNeeded(codes, ix, iy) {
  const x = 16 + (ix % 5) * STRIDE - PAD - 1, y = 16 + (iy % 5) * STRIDE - PAD - 1;
  let hi = 0, lo = 255;
  for (let j = 0; j < SIZE + 2; j++) {
    const start = (y + j)*N + x;
    for (let i = start; i < start + SIZE + 2; i++) {
      hi = Math.max(hi, codes[i]);
      lo = Math.min(lo, codes[i]);
    }
    if (lo < hi && heights[hi] > 0.06) return true;
  }
  return false;
}

// Refresh all four destinations, even while a previous job is running.
// Each patch falls within one source tile except for its border.
function nextPatch(land, tiles, x, y, busy) {
  let nearest = Infinity, todo;
  for (const [ix, iy] of tiles) {
    const layer = patchSlot(ix, iy), key = ix + iy*PATCH.cols;
    if (land.want[layer] !== key) {
      land.want[layer] = key;
      land.slots.set([ix, iy, 0, -1], 4*layer);
      land.heights[layer] = null;
      land.since[layer] = -1;
    }
    if (busy || land.slots[4*layer+3] >= 0) continue;
    // The shader reaches 0.40 patch widths. Allow the 32-sample join
    // and a little lead time for flight, then skip work outside it.
    const dx = Math.abs(ix + 0.5 - x), east = Math.min(dx, PATCH.cols - dx), south = iy + 0.5 - y;
    if (Math.max(east, Math.abs(south)) > 0.5 + 0.44) continue;
    const tx = Math.floor(ix/5), ty = Math.floor(iy/5), parent = parentSlot(tx, ty);
    const codes = land.heights[parent];
    if (!codes || land.slots[4*parent] !== tx || land.slots[4*parent+1] !== ty) continue;
    if (!patchNeeded(codes, ix, iy)) {
      land.slots[4*layer+3] = 0;
      continue;
    }
    const d = east*east + south*south;
    if (d < nearest) {
      nearest = d;
      todo = { ix, iy, layer, codes, key };
    }
  }
  return todo;
}

// Six input cells cover the 16-pixel border plus the cubic kernel.
// Read from the parent's padding beyond that for the slope filters.
function* refineRelief(codes, ix, iy, out, cancelled) {
  const n = N, size = SIZE;
  const h = new Float32Array(size * size), low = new Float32Array(h.length);
  const amp = new Float32Array(h.length), field = new Float32Array(3 * h.length);
  const x0 = 16 + (ix % 5) * STRIDE - PAD, y0 = 16 + (iy % 5) * STRIDE - PAD;
  for (let y = 1; y < size - 1; y++) {
    if (cancelled()) return;
    const v = iy * STRIDE + y - PAD;
    // One eastward sample spans fewer metres towards the poles.
    const east = Math.max(0.12, Math.sin((v + 0.5) * Math.PI / 21600));
    for (let x = 1; x < size - 1; x++) {
      const i = y*size + x, o = (y0 + y)*n + x0 + x;
      const g = heights[codes[o]], l = heights[codes[o-1]], r = heights[codes[o+1]];
      const t = heights[codes[o-n]], b = heights[codes[o+n]];
      // A flat lake beside a cliff must not turn into a pit. Use a
      // continuous lower envelope of the unsharpened neighbourhood.
      low[i] = Math.min(g, l, r, t, b, heights[codes[o-n-1]], heights[codes[o-n+1]],
        heights[codes[o+n-1]], heights[codes[o+n+1]]);
      // Recover some of the relief lost to area averaging. Compensate
      // for the cubic's spread at one and two cells. Coefficients chosen
      // by comparing the mean over each 5 x 5 block with the input.
      const dx = g - 0.5*(l+r), dy = g - 0.5*(t+b);
      const dx2 = g - 0.5*(heights[codes[o-2]] + heights[codes[o+2]]);
      const dy2 = g - 0.5*(heights[codes[o-2*n]] + heights[codes[o+2*n]]);
      const weight = unit((g - 0.06) / 0.23);
      // A cliff two samples away must not raise a flat lake.
      const flat = l === g && r === g && t === g && b === g;
      const recover = flat ? 0 : 0.26*(dx + dy) - 0.036*(dx2 + dy2);
      h[i] = g + weight * Math.min(0.28, Math.max(-0.28, recover));

      // Keep the extra displacement on broken slopes, off level ground
      // and small on crests. Fade it out on very narrow polar cells.
      const sx = (r-l)/east, sy = b-t, slope = Math.sqrt(sx*sx + sy*sy);
      const bend = Math.sqrt(dx*dx + dy*dy);
      const rough = unit(14*bend), flank = unit(0.41*slope/(0.04 + bend));
      amp[i] = Math.min(0.25, 0.40*bend + 0.14*slope) * weight * unit(4*slope)
             * unit(2.5*east - 0.35) * flank * (0.55 + 0.45*rough);
      // A groove runs roughly downhill. Vary its direction and spacing
      // to keep successive hillsides from looking like corrugated sheet.
      const u = (ix*STRIDE + x-PAD + 43200) % 43200;
      const turn = phaseAt(u+12, v+51)*0.6;
      const k = 5.1*(1 + 0.47*phaseAt(u-23, v+125)) / (slope + 0.003);
      field[3*i] = phaseAt(u, v) * Math.PI;
      field[3*i+1] = k*east*(sy + turn*sx);
      field[3*i+2] = k*(turn*sy - sx);
    }
    if (y % 16 === 0) yield;
  }
  // Separable Catmull–Rom. Source centres fall on the third of each
  // five output pixels. Blend the grooves of four surrounding cells.
  const row = new Float32Array(size), floor = new Float32Array(size), rough = new Float32Array(size);
  for (let y = 0; y < n; y++) {
    if (cancelled()) return;
    const j = y - 18 + 5*PAD, k = Math.floor(j / 5), f = (j % 5) / 5;
    for (let i = 0; i < size; i++) {
      const o = k*size + i;
      row[i] = cubic(h[o-size], h[o], h[o+size], h[o+2*size], f);
      floor[i] = (1-f)*low[o] + f*low[o+size];
      rough[i] = (1-f)*amp[o] + f*amp[o+size];
    }
    const ty = f*f*(3-2*f);
    for (let x = 0; x < n; x++) {
      const a = x - 18 + 5*PAD, i = Math.floor(a / 5), s = (a % 5) / 5;
      let z = cubic(row[i-1], row[i], row[i+1], row[i+2], s);
      const strength = (1-s)*rough[i] + s*rough[i+1];
      if (strength > 0 && z > 0.06) {
        const o = 3*(k*size + i), next = o + size*3, tx = s*s*(3-2*s);
        const u = (1-tx)*wave(field,o,s,f) + tx*wave(field,o+3,s-1,f);
        const v = (1-tx)*wave(field,next,s,f-1) + tx*wave(field,next+3,s-1,f-1);
        const ridge = (u*(1-ty) + v*ty) / Math.sqrt((1-2*tx*(1-tx)) * (1-2*ty*(1-ty)));
        const grain = phaseAt((ix*1080 + x-16 + 216000) % 216000, iy*1080 + y-16);
        z += 0.48*strength*(ridge*0.48 + 0.12*(0.5-ridge*ridge) + 0.16*grain);
      }
      out[y*n+x] = Math.max((1-s)*floor[i] + s*floor[i+1], Math.min(9, z));
    }
    if (y % 8 === 7) yield;
  }
}

// The two sides of a seam must hand over to the coarser map at the
// same rate, including diagonal neighbours at corners. See joinHeight.
function heightFade(land, k, ix, iy, u, v, fade) {
  const { cols, rows } = k === 5 ? PATCH : land.levels[k], e = land.slots;
  const ramp = t => {
    const a = Math.min(1, Math.min(t, 1 - t) * (1080 / 32));
    return a * a * (3 - 2 * a);
  };
  const sx = ramp(u), sy = ramp(v);
  const edge = (dx, dy, t) => {
    const x = (ix + dx + cols) % cols, y = iy + dy;
    if (y < 0 || y >= rows) return;
    const p = 4 * (k === 3 ? COLOUR_LAYERS + x + y * cols : k === 4 ? parentSlot(x, y) : patchSlot(x, y));
    const other = e[p] === x && e[p + 1] === y && e[p + 3] >= 0 ? e[p + 2] : 0;
    fade = Math.min(fade, other + (1 - other) * t);
  };
  const dx = u < 0.5 ? -1 : 1, dy = v < 0.5 ? -1 : 1;
  if (sx < 1) edge(dx, 0, sx);
  if (sy < 1) edge(0, dy, sy);
  if (sx < 1 && sy < 1) edge(dx, dy, Math.max(sx, sy));
  return fade;
}

// Leave water, beaches and low floodplains at their original heights.
function patchHeight(land, px, py, base, altitude) {
  if (base <= 0.06 || altitude >= 200) return base;
  const x = px / PATCH.deg, y = py / PATCH.deg;
  const ix = Math.floor(x), iy = Math.min(PATCH.rows-1, Math.floor(y));
  const layer = patchSlot(ix, iy), p = 4*layer, slots = land.slots, data = land.heights[layer];
  if (!data || slots[p] !== ix || slots[p+1] !== iy || slots[p+3] < 0) return base;
  const a = (x-ix)*1080+15.5, b = (y-iy)*1080+15.5;
  const i = Math.floor(a), j = Math.floor(b), u = a-i, v = b-j;
  const row = k => data[k]*(1-u) + data[k+1]*u;
  const h = (1-v)*row(i+j*land.size) + v*row(i+(j+1)*land.size);
  const w = heightFade(land, 5, ix, iy, x-ix, y-iy, slots[p+2]);
  const f = unit((200 - altitude) / 80);
  return base + f*f*(3-2*f) * unit((base-0.06)/0.18) * w * (h-base);
}

// px, py in degrees from (-180, 90), going east and south. An empty
// (ocean) tile fades to zero, an absent one leaves the coarser height.
function groundHeight(land, px, py, altitude = 0) {
  let h = 0;
  for (const k of [3, 4]) {
    const L = land.levels[k], x = px / L.deg, y = py / L.deg;
    const ix = Math.floor(x), iy = Math.min(L.rows - 1, Math.floor(y));
    const layer = k === 3 ? COLOUR_LAYERS + ix + iy * L.cols : parentSlot(ix, iy);
    const slot = 4 * layer, e = land.slots, codes = land.heights[layer];
    if (e[slot] !== ix || e[slot + 1] !== iy || e[slot + 3] < 0 || e[slot + 2] <= 0) continue;
    let z = codes ? sampleRelief(codes, land.size, (x - ix) * 1080 + 15.5, (y - iy) * 1080 + 15.5) : 0;
    if (k === 4) z = patchHeight(land, px, py, z, altitude);
    h += heightFade(land, k, ix, iy, x - ix, y - iy, e[slot + 2]) * (z - h);
  }
  return h;
}

export { COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS, PATCH, nextPatch, refineRelief, reliefDecoder, groundHeight, sampleRelief, groundOrigin };
