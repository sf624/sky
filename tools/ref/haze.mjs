// haze.mjs [N] [HEIGHTS] [SUNS] [INDEX] : the page's table of what the aerosol scatters of the mean light towards a
// view (hazeData, over the mean light) against the reference's: the mean of its radiance over directions drawn from
// the aerosol's phase function about the view (the boundary layer's below 2 km, the higher aerosol's above), over
// its mean radiance; at the table's four wavelengths. Views: azimuth from the sun's side and elevation, degrees.
import { loadPage, makeAir, hazeShare } from './air.mjs';
import { makeSolver, rng, NORD } from './mc.mjs';
const P = loadPage(process.argv[5]), N = +(process.argv[2] ?? 100000);
for (const _ of P.buildDepths()); for (const _ of P.buildMultiScatter(1));
const air = makeAir(P), S = makeSolver(air, { ground: 'lambert', albedo: P.ALBEDO });
const VIEWS = [[0, 0], [0, -10], [0, 15], [45, 0], [90, 0], [135, 0], [180, 0], [180, -10], [180, 15]];
// A cosine drawn from Cornette and Shanks' phase function of parameter g.
const draw = (g, rand) => { let mu; do { const q = (1 - g * g) / (1 - g + 2 * g * rand()); mu = (1 + g * g - q * q) / (2 * g); } while (rand() * 2 > 1 + mu * mu); return mu; };
const f = v => v.map(x => x.toFixed(2).padStart(5)).join(' ');
console.log('    h  sun  view (az el) | reference (405 505 580 680 nm)  noise | table | table / reference');
for (const h of (process.argv[3] ?? '0.05,1,11').split(',').map(Number)) for (const sun of (process.argv[4] ?? '30,0,-2,-4').split(',').map(Number)) {
  const e = sun * Math.PI / 180, s = [Math.cos(e), Math.sin(e), 0], o = [0, P.RG + h, 0], acc = new Float64Array(NORD);
  // The mean light.
  const mean = P.SHAPE_W.map(w => {
    const rand = rng(77 + w * 31 + Math.round(h * 100) + sun * 13);
    let m = 0;
    for (let i = 0; i < N; i++) {
      const z = 2 * rand() - 1, ph = 2 * Math.PI * rand(), q = Math.sqrt(1 - z * z);
      acc.fill(0);
      S.path(w, rand, ...o, q * Math.cos(ph), z, q * Math.sin(ph), ...s, acc, true);
      for (let k = 0; k < NORD; k++) m += acc[k] / N;
    }
    return m;
  });
  for (const [az, el] of VIEWS) {
    const ee = el * Math.PI / 180, aa = az * Math.PI / 180, v = [Math.cos(ee) * Math.cos(aa), Math.sin(ee), Math.cos(ee) * Math.sin(aa)];
    // Two directions square to the view.
    let t = Math.abs(v[0]) < 0.9 ? [0, -v[2], v[1]] : [v[2], 0, -v[0]];
    const tl = Math.hypot(...t); t = t.map(x => x / tl);
    const u = [v[1] * t[2] - v[2] * t[1], v[2] * t[0] - v[0] * t[2], v[0] * t[1] - v[1] * t[0]];
    const ref = [], se = [];
    P.SHAPE_W.forEach((w, c) => {
      const rand = rng(991 + w * 37 + Math.round(h * 100) + sun * 13 + az * 3 + el * 7);
      let s1 = 0, s2 = 0;
      for (let i = 0; i < N; i++) {
        const mu = h < 2 ? draw(rand() < P.MIE_PHASE[0] ? P.MIE_PHASE[1] : P.MIE_PHASE[2], rand) : draw(P.MIE_G_UP, rand);
        const st = Math.sqrt(Math.max(0, 1 - mu * mu)), ph = 2 * Math.PI * rand(), a = st * Math.cos(ph), b = st * Math.sin(ph);
        acc.fill(0);
        S.path(w, rand, ...o, a * t[0] + b * u[0] + mu * v[0], a * t[1] + b * u[1] + mu * v[1], a * t[2] + b * u[2] + mu * v[2], ...s, acc, true);
        let x = 0; for (let k = 0; k < NORD; k++) x += acc[k];
        s1 += x; s2 += x * x;
      }
      ref[c] = s1 / N / mean[c]; se[c] = Math.sqrt(Math.max(0, s2 / N - (s1 / N) ** 2) / N) / mean[c];
    });
    const tb = hazeShare(P, h, Math.sin(e), v[0], v[1]);
    console.log(`${String(h).padStart(5)} ${String(sun).padStart(4)}  ${String(az).padStart(3)} ${String(el).padStart(3)} | ${f(ref)}  ${Math.max(...se).toFixed(2)} | ${f(tb)} | ${f(tb.map((x, c) => x / ref[c]))}`);
  }
}
