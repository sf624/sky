// Backward paths through a static grid. Lengths in cells. x is forward along
// the horizontal, y up, z to the left. Storage order is y, z, x (x fastest).
import { rng } from './mc.mjs';

export const RATE = 24, HEIGHT = 128, RANGE = 180; // cells/km, cells, extinction/km at byte 255
const G = 0.85;
const phase = mu => (1 - G * G) / (4 * Math.PI * (1 + G * G - 2 * G * mu) ** 1.5);

export function solver({ grid, size, eye, light, pitch, tan }) {
  if (!Number.isInteger(size) || size <= 0 || grid.length !== size * size * HEIGHT) throw new Error('wrong cloud grid size');
  if (eye.length !== 3 || light.length !== 3 || ![...eye, ...light, pitch, tan].every(Number.isFinite)
    || Math.abs(Math.hypot(...light) - 1) > 1e-6) throw new Error('invalid camera or light');
  const [sx, sy, sz] = light, c = Math.cos(pitch), s = Math.sin(pitch);
  // Walk to the next collision, consuming an exponential optical depth
  // across the piecewise-constant cells. Leave the point alone on escape.
  let px, py, pz;
  function hit(dx, dy, dz, random) {
    let x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz);
    const i = dx > 0 ? 1 : -1, j = dy > 0 ? 1 : -1, k = dz > 0 ? 1 : -1;
    const u = 1 / Math.abs(dx), v = 1 / Math.abs(dy), w = 1 / Math.abs(dz);
    let a = dx ? (i > 0 ? x + 1 - px : px - x) * u : Infinity;
    let b = dy ? (j > 0 ? y + 1 - py : py - y) * v : Infinity;
    let d = dz ? (k > 0 ? z + 1 - pz : pz - z) * w : Infinity;
    let left = -Math.log(1 - random()) * (255 * RATE / RANGE), enter = 0;
    while (x >= 0 && x < size && y >= 0 && y < HEIGHT && z >= 0 && z < size) {
      const end = Math.min(a, b, d), density = grid[(y * size + z) * size + x];
      left -= density * (end - enter);
      if (left < 0) {
        const t = end + left / density;
        px += t * dx; py += t * dy; pz += t * dz;
        return true;
      }
      enter = end;
      if (end === a) { x += i; a += u; }
      else if (end === b) { y += j; b += v; }
      else { z += k; d += w; }
    }
    return false;
  }

  // A jittered pixel. Accumulate the first and later orders of sunlight
  // separately. Keep escape weights by hemisphere so that one set of paths
  // can also test other sky and ground radiances. A miss contributes zero.
  // With breakdown, append sunlight at cloud collision 2 and at 3+ (n starts
  // at zero). Like one and many, both are radiance per unit solar irradiance
  // (sr^-1), averaged over all paths. No air scattering or boundary light.
  // An optional seed (1..4294967295) replaces the default pixel seed,
  // 1 + y * width + x. A shared seed need not keep paths aligned after divergence.
  return (x, y, width, height, paths, breakdown = false, seed) => {
    if (seed !== undefined && !(Number.isInteger(seed) && seed >= 1 && seed <= 0xffffffff))
      throw new Error('invalid seed');
    const random = rng(seed ?? 1 + y * width + x);
    const orders = breakdown === true ? [0, 0] : null;
    let one = 0, many = 0, up = 0, down = 0, hits = 0;
    for (let sample = 0; sample < paths; sample++) {
      const u = (2 * (x + random()) - width) * tan / height;
      const v = (height - 2 * (y + random())) * tan / height;
      const inv = 1 / Math.sqrt(1 + u * u + v * v);
      let dx = (c - s * v) * inv, dy = (s + c * v) * inv, dz = -u * inv;
      [px, py, pz] = eye;
      let weight = 1;
      for (let n = 0; ; n++) {
        if (!hit(dx, dy, dz, random)) {
          if (n && dy > 0) up += weight;
          else if (n) down += weight;
          break;
        }
        if (!n) hits++;
        // A ray to the sun at every collision. The shadow test samples
        // transmittance with the same free-flight law as the path.
        const ox = px, oy = py, oz = pz;
        if (!hit(sx, sy, sz, random)) {
          const value = weight * phase(dx * sx + dy * sy + dz * sz);
          if (n) many += value;
          else one += value;
          if (orders && n) orders[n === 1 ? 0 : 1] += value;
        }
        px = ox; py = oy; pz = oz;
        if (n >= 40) { // Russian roulette for long paths.
          if (random() < 0.001) break;
          weight /= 0.999;
        }
        // Sample Henyey–Greenstein, then rotate around the incoming ray.
        const r = (1 - G * G) / (1 - G + 2 * G * random());
        const mu = (1 + G * G - r * r) / (2 * G);
        const st = Math.sqrt(Math.max(0, 1 - mu * mu)), phi = 2 * Math.PI * random();
        const side = st * Math.cos(phi), rise = st * Math.sin(phi);
        const h = Math.sqrt(dx * dx + dz * dz), a = h ? dx / h : 1, b = h ? dz / h : 0;
        dx = dx * mu - b * side - dy * a * rise;
        dz = dz * mu + a * side - dy * b * rise;
        dy = dy * mu + h * rise;
      }
    }
    const result = [one, many, up, down, hits];
    if (orders) result.push(...orders);
    return result.map(v => v / paths);
  };
}
