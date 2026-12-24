// Offline shape experiment for a single cumulus tower. No part of the page imports this file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOWER, TOWERS } from '../../js/constants.js';

const N = 80, H = 64, LAYER = N * N, COUNT = LAYER * H;   // x, z, then height
const DX = 50, DT = 3;   // metres, seconds
const plane = () => new Float32Array(COUNT);
const field = () => Array.from({ length: 5 }, plane);   // local x, up, local z, temperature, water

// The air carries the temperature it would have with all droplets evaporated,
// relative to the surroundings, and total water in g/kg. At saturation, forming
// 1 g/kg of cloud warms the parcel by about 2.45 K. Linearise the change in
// saturation with this warming. Mixing in dry air can evaporate the cloud again.
export function liquid(temp, total, saturation) {
  const limit = saturation * Math.exp(0.065 * temp);
  return Math.max(0, (total - limit) / (1 + 0.065 * 2.45 * limit));
}

// Offset, radius, time of maximum strength, half duration and mixing fraction.
// Stagger the sources so the shoulders grow after the first head.
const SOURCES = [
  [40, 40, 12, 24, 65, 0.45], [30, 30, 10, 49, 65, 0.45], [54, 44, 11, 53, 72, 0.40],
  [31, 51, 13, 62, 54, 0.36], [47, 32, 10, 67, 44, 0.36],
];

function feed(a, noise, step) {
  for (let y = 0; y < 7; y++) for (let z = 16; z < 65; z++) for (let x = 16; x < 66; x++) {
    let f = 0;
    for (const [cx, cz, radius, peak, half, strength] of SOURCES) {
      const r2 = ((x - cx) ** 2 + (z - cz) ** 2) / (radius * radius) + 0.022 * y * y;
      f += strength * Math.max(0, 1 - r2) ** 2 * Math.max(0, 1 - ((step - peak) / half) ** 2);
    }
    if (f === 0) continue;
    const i = y * LAYER + z * N + x, e = noise[i];
    a[0][i] *= 1 - f;
    a[1][i] += f * (5 + 1.5 * e - a[1][i]);
    a[2][i] *= 1 - f;
    a[3][i] += f * (1.6 + 0.6 * e - a[3][i]);
    a[4][i] += f * (13.95 + e - a[4][i]);
  }
}

function bilinear(a, i, x, z) {
  const lo = a[i] + x * (a[i + 1] - a[i]);
  const hi = a[i + N] + x * (a[i + N + 1] - a[i + N]);
  return lo + z * (hi - lo);
}

function read(a, x, y, z) {
  x = Math.max(0, Math.min(N - 1.001, x));
  y = Math.max(0, Math.min(H - 1.001, y));
  z = Math.max(0, Math.min(N - 1.001, z));
  const i = Math.floor(x) + N * Math.floor(z) + LAYER * Math.floor(y);
  x -= Math.floor(x); z -= Math.floor(z);
  const lo = bilinear(a, i, x, z), hi = bilinear(a, i + LAYER, x, z);
  return lo + (y - Math.floor(y)) * (hi - lo);
}

// A small Cartesian test volume. Semi-Lagrangian transport mixes neighbouring
// parcels. The lapse rate changes above the inversion. The outer cells retain
// ambient air except for the warm moist source at the bottom.
export function plume(steps, seed = 282) {
  if (!Number.isInteger(steps) || steps < 1 || steps > 100) throw new Error('Choose 1 to 100 steps');
  const a = field(), b = field(), noise = plane(), rhs = plane(), pressure = plane(), tmp = plane();
  const sat = new Float64Array(H), ambient = new Float64Array(H);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Choose an unsigned 32-bit seed');
  let state = seed;
  for (let y = 0; y < H; y++) {
    sat[y] = 13 * Math.exp(-y * DX / 2330);
    ambient[y] = sat[y] * (0.78 - 0.17 * Math.min(1, y / 45));
    for (let i = y * LAYER; i < (y + 1) * LAYER; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      noise[i] = state / 2147483648 - 1;
      a[4][i] = b[4][i] = ambient[y];
    }
  }
  for (let step = 0; step < steps; step++) {
    feed(a, noise, step);
    for (let y = 1; y < H - 1; y++) for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) {
      const i = y * LAYER + z * N + x;
      const u = x - DT / DX * a[0][i], v = y - DT / DX * a[1][i], w = z - DT / DX * a[2][i];
      for (let k = 0; k < 5; k++) b[k][i] = read(a[k], u, v, w);
      b[3][i] -= (y < 43 ? 0.003 : 0.011) * DT * a[1][i];
      const q = liquid(b[3][i], b[4][i], sat[y]);
      const buoyancy = (b[3][i] + 2.45 * q) / 290 + 0.00061 * (b[4][i] - q - ambient[y]) - 0.001 * q;
      b[1][i] = 0.997 * (b[1][i] + DT * 9.81 * buoyancy);
      b[0][i] += DT * 0.003 * (0.025 * y - b[0][i]);
      b[2][i] *= 0.997;
    }
    // Approximate a pressure projection. Reuse the pressure from the last step.
    const [u, v, w] = b;
    for (let i = LAYER; i < COUNT - LAYER; i++) {
      rhs[i] = -0.5 * (u[i + 1] - u[i - 1] + v[i + LAYER] - v[i - LAYER] + w[i + N] - w[i - N]);
    }
    for (let it = 0; it < 16; it++) {
      const src = it % 2 ? tmp : pressure, dst = it % 2 ? pressure : tmp;
      for (let y = 1; y < H - 1; y++) for (let z = 1; z < N - 1; z++) {
        const row = y * LAYER + z * N;
        for (let i = row + 1; i < row + N - 1; i++) {
          dst[i] = (src[i + 1] + src[i - 1] + src[i + N] + src[i - N] + src[i + LAYER] + src[i - LAYER] + rhs[i]) / 6;
        }
      }
    }
    for (let y = 1; y < H - 1; y++) for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) {
      const i = y * LAYER + z * N + x;
      a[0][i] = u[i] - 0.5 * (pressure[i + 1] - pressure[i - 1]);
      a[1][i] = v[i] - 0.5 * (pressure[i + LAYER] - pressure[i - LAYER]);
      a[2][i] = w[i] - 0.5 * (pressure[i + N] - pressure[i - N]);
      a[3][i] = b[3][i]; a[4][i] = b[4][i];
    }
  }
  const water = plane();
  for (let i = 0; i < COUNT; i++) water[i] = liquid(a[3][i], a[4][i], sat[Math.floor(i / LAYER)]);
  return water;
}

// Squared Euclidean distance to the closest texel in the specified set.
// On each axis the minimum over a line adds its distance on that axis
// to the best squared distance in the dimensions already visited.
function distances(mask, side, value) {
  const d = Float32Array.from(mask, m => m === value ? 0 : Infinity);
  const row = new Float32Array(side);
  for (const stride of [1, side, side * side]) {
    for (let base = 0; base < d.length; base += stride * side) for (let j = base; j < base + stride; j++) {
      for (let x = 0; x < side; x++) row[x] = d[j + x * stride];
      for (let x = 0; x < side; x++) {
        let best = row[x];
        for (let k = 1; k < side && k * k < best; k++) {
          if (x >= k) best = Math.min(best, row[x - k] + k * k);
          if (x + k < side) best = Math.min(best, row[x + k] + k * k);
        }
        d[j + x * stride] = best;
      }
    }
  }
  return d;
}

// Match the R8 encoding in glsl/noise.glsl. The interface lies half a
// texel from a centre with a neighbour on the other side.
export function encode(mask, side) {
  const inside = distances(mask, side, 1), outside = distances(mask, side, 0);
  return Uint8Array.from(mask, (m, i) => {
    const s = m ? Math.sqrt(outside[i]) - 0.5 : 0.5 - Math.sqrt(inside[i]);
    return Math.round(255 * Math.max(0, Math.min(1, (s / side + 0.25) / 0.32)));
  });
}

// As for towerLobes, use a single scale for all axes, fitting the head
// below 0.45 and the reach within 0.4 of the box's central axis.
export function tower(water) {
  const threshold = 0.22;   // g/kg
  const centre = (N - 1) / 2;
  let lo = H, hi = -1, radius = 0;
  for (let i = 0; i < COUNT; i++) if (water[i] > threshold) {
    const y = Math.floor(i / LAYER);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
    radius = Math.max(radius, Math.hypot(i % N - centre, Math.floor(i / N) % N - centre));
  }
  if (hi < lo) throw new Error('No cloud yet. Try more steps.');
  if (hi >= H - 2) throw new Error('Cloud reached the lid. Try fewer steps.');
  const scale = Math.max((hi - lo + 1) / 0.45, (radius + 1) / 0.39) / TOWER;
  const at = x => centre + (x + 0.5 - TOWER / 2) * scale;
  const mask = new Uint8Array(TOWER ** 3);
  let i = 0;
  for (let y = 0; y < TOWER; y++) for (let z = 0; z < TOWER; z++) for (let x = 0; x < TOWER; x++) {
    mask[i++] = read(water, at(x), lo - 0.5 + (y + 0.5) * scale, at(z)) > threshold;
  }
  if (!mask.includes(1)) throw new Error('Cloud unresolved. Try more steps.');
  return encode(mask, TOWER);
}

// In a disposable copy, replace the last model before the mipmaps are made.
// This model is shared by every cell that selects slot five, including (2,3).
export function preview(out, bytes) {
  if (TOWERS !== 6 || bytes.length !== TOWER ** 3) throw new Error('Unexpected tower layout');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const renderer = 'js/renderer.js', src = fs.readFileSync(path.join(root, renderer), 'utf8').replaceAll('\r\n', '\n');
  const anchor = '      gl.activeTexture(gl.TEXTURE30);\n      smooth(gl.TEXTURE_3D);';
  if (src.split(anchor).length !== 2) throw new Error('Expected one tower mipmap pass');
  const code = `      const res = await fetch('plume.bin');
      if (!res.ok) throw Error('Loading plume.bin failed');
      const plume = new Uint8Array(await res.arrayBuffer());
      if (plume.length !== TOWER ** 3) throw Error('Wrong plume size');
      gl.activeTexture(gl.TEXTURE30);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 5 * TOWER, 0, 0, TOWER, TOWER, TOWER, gl.RED, gl.UNSIGNED_BYTE, plume);
      smooth(gl.TEXTURE_3D);`;
  fs.mkdirSync(out);
  for (const f of ['index.html', 'sky.css', 'js', 'glsl', 'data']) {
    fs.cpSync(path.join(root, f), path.join(out, f), { recursive: true });
  }
  fs.writeFileSync(path.join(out, 'plume.bin'), bytes);
  fs.writeFileSync(path.join(out, renderer), src.replace(anchor, code));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out, steps = '100', seed = '282', extra] = process.argv.slice(2);
  if (!out || extra !== undefined) throw new Error('Usage: node tools/ref/plume.mjs DIR [steps] [seed]');
  if (fs.existsSync(out)) throw new Error('Choose a new directory for the preview');
  preview(out, tower(plume(Number(steps), Number(seed))));
  console.log('Preview in ' + out);
}
