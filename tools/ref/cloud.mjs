// A Monte Carlo reference for the light a low cloud sends back: what the
// page's clouds should look like from outside, in absolute terms (see "The
// light" under Low clouds in docs/design.md, and issue #164). Written for
// this check from textbook transport theory: photons from the sun, free
// paths in a homogeneous cloud, the camera's light taken at every collision
// (next-event estimation). The cloud is the page's: extinction per km,
// Henyey-Greenstein with g = 0.85 at every order, no absorption, nothing
// below it (a black sea). The sun's light only: no sky.
//
// Units: RF = pi L / F, the radiance over that of a white matt surface
// facing the sun at the cloud; BRF = RF / mu0, over that of a level white
// surface under the same sun.
//
//   node tools/ref/cloud.mjs slab TAU SUN_EL [N]             the top of a slab, a table of views
//   node tools/ref/cloud.mjs dome WIDTH HEIGHT SIGMA SUN_EL VIEW_ZENITH VIEW_AZ [N] [PIXEL_KM]
//   node tools/ref/cloud.mjs billows SUN_EL WIDTH_KM AMP_KM [N]   a slab with a billowed top: the relief of its light
import { rng } from './mc.mjs';
import { fileURLToPath } from 'node:url';

const D = Math.PI / 180;
export const G = 0.85;
export const hg = (c, g = G) => (1 - g * g) / (4 * Math.PI * Math.pow(1 + g * g - 2 * g * c, 1.5));
// A direction at an angle zen to the up (y), az round it from the sun's side (x).
export const dirOf = (zen, az) => [Math.sin(zen * D) * Math.cos(az * D), Math.cos(zen * D), Math.sin(zen * D) * Math.sin(az * D)];

// A new direction after one scattering (Henyey-Greenstein), of length 1.
function scatter(d, rand) {
  const s = (1 - G * G) / (1 - G + 2 * G * rand()), c = (1 + G * G - s * s) / (2 * G), sn = Math.sqrt(Math.max(0, 1 - c * c)), ph = 2 * Math.PI * rand();
  const [x, y, z] = d;
  let ux = 1, uy = 0, uz = 0;
  if (Math.abs(y) < 0.999) { const k = 1 / Math.sqrt(1 - y * y); ux = -z * k; uz = x * k; }
  const vx = y * uz - z * uy, vy = z * ux - x * uz, vz = x * uy - y * ux, cp = Math.cos(ph) * sn, sp = Math.sin(ph) * sn;
  const o = [c * x + cp * ux + sp * vx, c * y + cp * uy + sp * vy, c * z + cp * uz + sp * vz], n = 1 / Math.hypot(o[0], o[1], o[2]);
  return [o[0] * n, o[1] * n, o[2] * n];
}

// The top of a level slab of optical depth tau, the sun at sunEl degrees.
// views: [[zenith, azimuth], ...] in degrees, where the eye stands as seen
// from the cloud: azimuth 0 on the sun's side (the sun behind the eye, which
// looks away from it), 180 opposite (the eye looks towards the sun).
// Returns { albedo, through, views: [{ zen, az, brf, brf1 }] }: brf1 is the
// part scattered once.
export function slab({ tau, sunEl, views = [[45, 90]], n = 50000, seed = 1 }) {
  const rand = rng(seed), toSun = dirOf(90 - sunEl, 0), cams = views.map(([z, a]) => dirOf(z, a));
  const sum = cams.map(() => 0), sum1 = cams.map(() => 0);
  let refl = 0, thru = 0;
  for (let i = 0; i < n; i++) {
    let y = tau, d = [-toSun[0], -toSun[1], -toSun[2]];   // y: the optical depth over the base
    for (let k = 0; ; k++) {
      y += d[1] * -Math.log(1 - rand());
      if (y >= tau) { refl++; break; }
      if (y <= 0) { thru++; break; }
      for (let c = 0; c < cams.length; c++) {
        const v = hg(d[0] * cams[c][0] + d[1] * cams[c][1] + d[2] * cams[c][2]) * Math.exp(-(tau - y) / cams[c][1]);
        sum[c] += v;
        if (k === 0) sum1[c] += v;
      }
      d = scatter(d, rand);
    }
  }
  return { albedo: refl / n, through: thru / n, mu0: toSun[1],
    views: views.map(([zen, az], c) => ({ zen, az, brf: Math.PI * sum[c] / (n * cams[c][1]), brf1: Math.PI * sum1[c] / (n * cams[c][1]) })) };
}

// The two-stream (Eddington) albedo of a slab without absorption under a
// beam at cosine mu0: what the page's throughDeck lets through, taken from 1.
export const twoStream = (tau, mu0, g = G) => {
  const g1 = 0.75 * (1 - g), t = ((2 / 3 + mu0) + (2 / 3 - mu0) * Math.exp(-tau / mu0)) / (4 / 3 + g1 * tau * 4 / 3);
  return 1 - t;
};

// The page's law for the top of a slab (slabTop in index.html, with its
// constants read from there): the light scattered more than once, as a BRF.
// p: { deep: [A, B, C], lobes: [a1, g1, a2, g2], column }.
export function pageSlab(text) {
  const nums = (name, n) => { const m = text.match(new RegExp('const vec' + n + ' ' + name + ' = vec' + n + '\\(([^)]*)\\);')); if (!m) throw new Error(name + ' not found'); return m[1].split(',').map(Number); };
  const column = +text.match(/const float COLUMN = ([0-9.]+);/)[1];
  const deep = nums('SLAB_DEEP', 3), lobes = nums('SLAB_LOBES', 4);
  const through = (mu0, tau) => Math.min((0.5 + 0.75 * mu0) / (1 + column * tau), 1), escape = cv => 3 * (1 + 2 * cv) / 7;
  // mu: the cosine between the view's direction (from the eye to the cloud) and the direction to the sun
  const top = (mu0, mv, mu, tau) => Math.max((deep[0] + deep[1] * (mu0 + mv) + deep[2] * mu0 * mv
    + 4 * Math.PI * (lobes[0] * hg(mu, lobes[1]) + lobes[2] * hg(mu, lobes[3]))) / (4 * (mu0 + mv)) - through(mu0, tau) * escape(mv), 0);
  return { deep, lobes, column, through, escape, top };
}

// A heap: half an ellipsoid, width km wide and height km high, on a level
// base, of extinction sigma per km. The picture of an eye far off at
// (viewZen, viewAz), in pixels of px km: the RF of every pixel that shows
// the dome, sorted, and percentiles of it.
export function dome({ width, height, sigma, sunEl, viewZen, viewAz, n = 300000, px = 0.08, seed = 1 }) {
  const rand = rng(seed), R = width / 2, h = height, s = dirOf(90 - sunEl, 0), cam = dirOf(viewZen, viewAz);
  const inside = p => p[1] >= 0 && (p[0] * p[0] + p[2] * p[2]) / (R * R) + p[1] * p[1] / (h * h) <= 1;
  // The way from p (inside) along d to the surface: the ellipsoid, or the base.
  const exit = (p, d) => {
    const A = (d[0] * d[0] + d[2] * d[2]) / (R * R) + d[1] * d[1] / (h * h), B = (p[0] * d[0] + p[2] * d[2]) / (R * R) + p[1] * d[1] / (h * h);
    const C = (p[0] * p[0] + p[2] * p[2]) / (R * R) + p[1] * p[1] / (h * h) - 1;
    let t = (-B + Math.sqrt(Math.max(0, B * B - A * C))) / A;
    if (d[1] < 0) t = Math.min(t, -p[1] / d[1]);
    return t;
  };
  const frame = v => {   // two axes square to v
    const k = Math.hypot(v[0], v[2]), a = k > 1e-6 ? [-v[2] / k, 0, v[0] / k] : [1, 0, 0];
    return [a, [v[1] * a[2] - v[2] * a[1], v[2] * a[0] - v[0] * a[2], v[0] * a[1] - v[1] * a[0]]];
  };
  const [e1, e2] = frame(cam), [b1, b2] = frame(s);
  const NP = Math.ceil(2.5 * Math.max(width, height) / px), img = new Float64Array(NP * NP), mask = new Uint8Array(NP * NP);
  const pixel = p => {
    const x = Math.floor((p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2]) / px + NP / 2), y = Math.floor((p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2]) / px + NP / 2);
    return x >= 0 && x < NP && y >= 0 && y < NP ? y * NP + x : -1;
  };
  // Photons over a square, square to the beam, that covers the dome: each carries F times its share of the square.
  const half = Math.hypot(R, h) * 1.05, power = (2 * half) ** 2 / n;
  for (let i = 0; i < n; i++) {
    const u = (2 * rand() - 1) * half, v = (2 * rand() - 1) * half;
    let p = [u * b1[0] + v * b2[0] + s[0] * 3 * half, h / 2 + u * b1[1] + v * b2[1] + s[1] * 3 * half, u * b1[2] + v * b2[2] + s[2] * 3 * half];
    let d = [-s[0], -s[1], -s[2]], t0 = -1;
    for (let t = 0; t < 6 * half; t += 0.005) if (inside([p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t])) { t0 = t; break; }
    if (t0 < 0) continue;
    p = [p[0] + d[0] * (t0 + 1e-6), p[1] + d[1] * (t0 + 1e-6), p[2] + d[2] * (t0 + 1e-6)];
    for (;;) {
      const l = -Math.log(1 - rand()) / sigma;
      if (l >= exit(p, d)) break;
      p = [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];
      const at = pixel(p);
      if (at >= 0) img[at] += power * hg(d[0] * cam[0] + d[1] * cam[1] + d[2] * cam[2]) * Math.exp(-sigma * exit(p, cam)) / (px * px);
      d = scatter(d, rand);
    }
  }
  // The pixels that show the dome: where a point of it falls.
  for (let i = 0; i < 400 * NP * NP; i++) {
    const p = [(2 * rand() - 1) * R, rand() * h, (2 * rand() - 1) * R];
    if (inside(p)) { const at = pixel(p); if (at >= 0) mask[at] = 1; }
  }
  const rf = [];
  for (let i = 0; i < NP * NP; i++) if (mask[i]) rf.push(Math.PI * img[i]);
  rf.sort((a, b) => a - b);
  return { rf, pct: q => rf[Math.min(rf.length - 1, Math.floor(q * rf.length))] };
}

// A slab with a billowed top: what the relief of a deck's top does to the
// light it sends back (issue #164: the relief of a wide cloud's top in
// index.html, `rise` and RELIEF). The cloud: 0 <= y <= H + amp b(x, z), with
// b from -1 to 1 and of period lambda both ways (domes with creases between
// them, of two sizes), sigma per km inside, H = tau / sigma. Free paths by
// delta tracking against sigma. For each view an np x np picture of one
// period, placed by where the eye's ray crosses the mean top: the RF of
// the light scattered once (rf1) and more than once (rfM), beside the level
// slab's (flat). And at each pixel what the page's light reads a view depth
// of 1 into the cloud: the depth towards the sun (tauS) and straight up
// (above), means of 8 rays; rho = above / (mu0 tauS) is the light on the
// face per unit of level ground over a level top's.
export function billows({ sunEl, lambda, amp = 0, tau = 25, sigma = 60, views = [[45, 90]], n = 300000, np = 32, seed = 7, top: given, probe = true }) {
  const rand = rng(seed);
  let H = tau / sigma, GR = 256, yMax = H + amp, yMin = H - amp, grid;
  if (given) {
    // (A top of the caller's: its heights over the base, km, GR x GR over one period, see cellTop. The level slab beside it has its mean depth.)
    GR = Math.round(Math.sqrt(given.length));
    grid = given;
    H = 0; yMax = 0; yMin = 1e9;
    for (const v of grid) { H += v / grid.length; yMax = Math.max(yMax, v); yMin = Math.min(yMin, v); }
    yMin = Math.max(yMin, 0);
    tau = sigma * H;
  } else {
    grid = new Float32Array(GR * GR);
    for (let j = 0; j < GR; j++) for (let i = 0; i < GR; i++) {
      const u = i / GR, v = j / GR;
      const d1 = Math.sqrt(Math.abs(Math.sin(Math.PI * u) * Math.sin(Math.PI * v))), d2 = Math.sqrt(Math.abs(Math.sin(Math.PI * (2 * u + 0.3)) * Math.sin(Math.PI * (2 * v + 0.7))));
      grid[j * GR + i] = H + amp * (2 * (0.7 * d1 + 0.3 * d2) - 1);
    }
  }
  const wrap = v => v - Math.floor(v);
  const top = (x, z) => {
    const u = wrap(x / lambda) * GR, v = wrap(z / lambda) * GR, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, i1 = (i + 1) % GR, j1 = (j + 1) % GR;
    return (grid[j * GR + i] * (1 - fu) + grid[j * GR + i1] * fu) * (1 - fv) + (grid[j1 * GR + i] * (1 - fu) + grid[j1 * GR + i1] * fu) * fv;
  };
  // The optical depth from a place along c (upwards) out of the cloud, in steps from a start drawn anew; it stops past cap.
  const ds = Math.min(lambda / 48, 0.006);
  const depth = (px, py, pz, c, cap) => {
    let t = ds * rand(), d = 0;
    const end = (yMax - py) / c[1];
    if (py < yMin) { const t0 = (yMin - py) / c[1]; d = sigma * t0; if (d > cap) return d; t += t0; }
    for (; t < end; t += ds) if (py + c[1] * t <= top(px + c[0] * t, pz + c[2] * t)) { d += sigma * ds; if (d > cap) return d; }
    return d;
  };
  // (The sun a little off the lattice's axes, so that no row of heads shades the next exactly.)
  const turn = v => [v[0] * 0.891 - v[2] * 0.454, v[1], v[0] * 0.454 + v[2] * 0.891];
  const toSun = turn(dirOf(90 - sunEl, 0)), cams = views.map(([z, a]) => turn(dirOf(Math.min(z, 89.9), a))), mu0 = toSun[1];
  const img1 = cams.map(() => new Float64Array(np * np)), imgM = cams.map(() => new Float64Array(np * np));
  const pixel = (px, py, pz, c) => {
    const t = (H - py) / c[1];
    return Math.min(np - 1, Math.floor(wrap((pz + c[2] * t) / lambda) * np)) * np + Math.min(np - 1, Math.floor(wrap((px + c[0] * t) / lambda) * np));
  };
  let refl = 0;
  for (let i = 0; i < n; i++) {
    let px = rand() * lambda, py = yMax, pz = rand() * lambda, d = [-toSun[0], -toSun[1], -toSun[2]], k = 0;
    for (;;) {
      const l = -Math.log(1 - rand()) / sigma;
      px += d[0] * l; py += d[1] * l; pz += d[2] * l;
      if (py >= yMax) { if (d[1] > 0) { refl++; break; } continue; }
      if (py <= 0) break;
      if (py > yMin && py > top(px, pz)) continue;   // clear air between the heads
      if (py > yMin - 14 / sigma) for (let c = 0; c < cams.length; c++) {
        const cam = cams[c], t = depth(px, py, pz, cam, 14);
        if (t <= 14) (k === 0 ? img1 : imgM)[c][pixel(px, py, pz, cam)] += hg(d[0] * cam[0] + d[1] * cam[1] + d[2] * cam[2]) * Math.exp(-t);
      }
      d = scatter(d, rand);
      k++;
    }
  }
  const level = slab({ tau, sunEl, views: views.map(([z, a]) => [Math.min(z, 89.9), a]), n: Math.min(n, 200000), seed });
  const out = { albedo: refl / n, mu0, tau, views: [] };
  for (let c = 0; c < cams.length; c++) {
    const cam = cams[c], k = Math.PI * mu0 * np * np / (n * cam[1]), tauS = [], above = [];
    for (let j = 0; probe && j < np; j++) for (let i = 0; i < np; i++) {
      let s = 0, a = 0, m = 0;
      for (let q = 0; q < 8; q++) {
        // the eye's ray through a place of the pixel on the mean top, down to a view depth of 1
        const t0 = (yMax - H) / cam[1], x0 = (i + rand()) / np * lambda + cam[0] * t0, z0 = (j + rand()) / np * lambda + cam[2] * t0;
        let t = 0;
        for (let w = 0.5 * ds * rand(); w < 40; w += 0.5 * ds) {
          const X = x0 - cam[0] * w, Y = yMax - cam[1] * w, Z = z0 - cam[2] * w;
          if (Y <= 0) break;
          if (Y <= top(X, Z) && (t += sigma * 0.5 * ds) >= 1) { s += depth(X, Y, Z, toSun, 80); a += sigma * Math.max(top(X, Z) - Y, 0); m++; break; }
        }
      }
      tauS.push(m ? s / m : -1); above.push(m ? a / m : -1);
    }
    out.views.push({ zen: views[c][0], az: views[c][1], mv: cam[1], flat: { rf: level.views[c].brf * mu0, rf1: level.views[c].brf1 * mu0 },
      rf1: Array.from(img1[c], v => v * k), rfM: Array.from(imgM[c], v => v * k), tauS, above });
  }
  return out;
}
// A deck's top for billows: heights over the base, km, GR x GR over one period (period km both ways, wrapped).
// Cells of several sizes: for each of sizes (km; the period over each is a whole number), points on a jittered
// lattice; a dome over each point (1 at the point, 0 where its cell meets the next: 1 - F1 / (F1 + F2) twice
// over, eased), and a seam where two cells meet (1 on the line, 0 from seamKm away from it on: half the
// difference of the two nearest points' distances). The top is mean + amp (sum of weights x domes, less its
// mean) - seam (the deepest of the sizes' seams, each times its seamOf), never under floor. mix (0 to 1): how far a
// slow field (the largest size's domes, eased) moves the weight from the first size to the last across the
// deck, so that large and small cells stand in fields of their own.
export function cellTop({ GR = 512, period = 4, sizes = [1], weights, amp = 0.05, seam = 0, seamKm = 0.08, seamOf, mean = 25 / 60, floor = 0.02, mix = 0, seed = 5 }) {
  const rand = rng(seed), N = GR * GR, w = weights || sizes.map(() => 1 / sizes.length), so = seamOf || sizes.map(() => 1);
  const domes = [], seams = [];
  for (const size of sizes) {
    const nc = Math.max(1, Math.round(period / size)), cell = period / nc, pts = [];
    for (let j = 0; j < nc; j++) for (let i = 0; i < nc; i++) pts.push([(i + 0.15 + 0.7 * rand()) * cell, (j + 0.15 + 0.7 * rand()) * cell]);
    const dome = new Float32Array(N), sm = new Float32Array(N);
    for (let y = 0; y < GR; y++) for (let x = 0; x < GR; x++) {
      const px = (x + 0.5) / GR * period, py = (y + 0.5) / GR * period, ci = Math.floor(px / cell), cj = Math.floor(py / cell);
      let f1 = 1e9, f2 = 1e9;
      // (Each point once: with fewer than five cells to the period, the cells two to the left and two to the right are one.)
      const r = Math.min(2, (nc - 1) >> 1), r1 = nc - 1 - 2 * r > 0 && nc < 5 ? r + 1 : r;
      for (let b = -r; b <= r1; b++) for (let a = -r; a <= r1; a++) {
        const p = pts[((cj + b + 2 * nc) % nc) * nc + (ci + a + 2 * nc) % nc];
        let dx = Math.abs(p[0] - px), dy = Math.abs(p[1] - py);
        dx = Math.min(dx, period - dx); dy = Math.min(dy, period - dy);
        const d = Math.hypot(dx, dy);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      const e = 1 - 2 * f1 / (f1 + f2);   // 1 at the point, 0 on the line between two cells
      dome[y * GR + x] = Math.sqrt(e * (2 - e));
      const s = nc > 1 ? Math.max(0, 1 - 0.5 * (f2 - f1) / seamKm) : 0;
      sm[y * GR + x] = s * s * (3 - 2 * s);
    }
    domes.push(dome); seams.push(sm);
  }
  const top = new Float32Array(N);
  let m = 0;
  for (let i = 0; i < N; i++) {
    const big = domes[0][i], t = big * big * (3 - 2 * big);   // (towards the first size over its domes, towards the last in between)
    let h = 0, ws = 0, s = 0;
    for (let k = 0; k < sizes.length; k++) {
      const f = sizes.length > 1 ? k / (sizes.length - 1) : 0, wk = w[k] * (1 - mix + 2 * mix * (t * (1 - f) + (1 - t) * f));
      h += wk * domes[k][i]; ws += wk;
      s = Math.max(s, so[k] * seams[k][i]);
    }
    top[i] = amp * h / ws - seam * s;
    m += top[i] / N;
  }
  for (let i = 0; i < N; i++) top[i] = Math.max(top[i] - m + mean, floor);
  return top;
}

// The light scattered more than once against rho, pixel by pixel: the least
// squares fit c0 + c1 min(rho, cap) of the light over the level slab's, and
// the local share c1 / (c0 + c1).
export function billowShare(view, mu0, cap = 4) {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  const more = view.flat.rf - view.flat.rf1;
  view.rfM.forEach((v, i) => {
    if (view.tauS[i] <= 0) return;
    const x = Math.min(view.above[i] / (mu0 * view.tauS[i]), cap), y = v / more;
    n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
  });
  const c1 = (n * sxy - sx * sy) / (n * sxx - sx * sx), c0 = (sy - c1 * sx) / n;
  return { c0, c1, share: c1 / (c0 + c1), mean: sy / n, rho: sx / n };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [kind, ...a] = process.argv.slice(2), v = a.map(Number);
  if (kind === 'slab') {
    const views = [];
    for (const z of [0, 30, 45, 60, 75, 85]) for (const az of z ? [0, 90, 180] : [0]) views.push([z, az]);
    const r = slab({ tau: v[0], sunEl: v[1], views, n: v[2] || 50000 });
    console.log(`slab tau ${v[0]}, sun ${v[1]}: albedo ${r.albedo.toFixed(3)} (two streams ${twoStream(v[0], r.mu0).toFixed(3)})`);
    console.log('  view zenith, azimuth (0: the sun behind the eye): BRF, scattered once, RF');
    for (const w of r.views) console.log(`  ${String(w.zen).padStart(3)} ${String(w.az).padStart(4)}  ${w.brf.toFixed(3)}  ${w.brf1.toFixed(3)}  ${(w.brf * r.mu0).toFixed(3)}`);
  } else if (kind === 'dome') {
    const r = dome({ width: v[0], height: v[1], sigma: v[2], sunEl: v[3], viewZen: v[4], viewAz: v[5], n: v[6] || 300000, px: v[7] || 0.08 });
    console.log(`dome ${v[0]} x ${v[1]} km, ${v[2]} per km, sun ${v[3]}, view ${v[4]} ${v[5]}: RF median ${r.pct(0.5).toFixed(3)}, brightest quarter ${r.pct(0.75).toFixed(3)}, 5 % ${r.pct(0.95).toFixed(3)}, 1 % ${r.pct(0.99).toFixed(3)} (${r.rf.length} pixels)`);
  } else if (kind === 'billows') {
    const r = billows({ sunEl: v[0], lambda: v[1], amp: v[2], n: v[3] || 300000, views: [[45, 90], [0, 0], [82, 90], [82, 0], [82, 180]] });
    console.log(`billows ${v[1]} km wide, ${2 * v[2]} km high, on a slab of 25, sun ${v[0]}: albedo ${r.albedo.toFixed(3)}`);
    console.log('  view zenith, azimuth: the light scattered more than once over the level slab\'s, the mean of rho, the local share');
    for (const w of r.views) { const f = billowShare(w, r.mu0); console.log(`  ${String(w.zen).padStart(3)} ${String(w.az).padStart(4)}  ${f.mean.toFixed(2)}  ${f.rho.toFixed(2)}  ${f.share.toFixed(2)}`); }
  } else console.log('node tools/ref/cloud.mjs slab TAU SUN_EL [N] | dome WIDTH HEIGHT SIGMA SUN_EL VIEW_ZENITH VIEW_AZ [N] [PIXEL_KM] | billows SUN_EL WIDTH_KM AMP_KM [N]');
}
