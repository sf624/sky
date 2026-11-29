// haze.mjs [N] [HEIGHTS] [SUNS] [INDEX] : the page's table of what the aerosol scatters of the mean light towards a
// view (hazeData, over the mean light) against the reference's: the mean of its radiance over directions drawn from
// the aerosol's phase function about the view (the boundary layer's below 2 km, the higher aerosol's above), over
// its mean radiance; at the table's four wavelengths. Views: azimuth from the sun's side and elevation, degrees.
import { loadPage, makeAir } from './air.mjs';
import { makeSolver, rng, NORD } from './mc.mjs';
const P = loadPage(process.argv[5]), N = +(process.argv[2] ?? 100000);
for (const _ of P.buildDepths()); for (const _ of P.buildMultiScatter(1));
const air = makeAir(P), S = makeSolver(air, { ground: 'lambert', albedo: P.ALBEDO });
const VIEWS = [[0, 0], [0, -10], [0, 15], [45, 0], [90, 0], [135, 0], [180, 0], [180, -10], [180, 15]];
// The table read as the shader reads it (msHaze): between its columns and rows, and between its views.
const table = (h, mus, ch, cv) => {
  const x = Math.min(1, Math.max(0, (mus - P.MS_MU_MIN) / (1 - P.MS_MU_MIN))) * (P.NMU - 1), y = Math.sqrt(h / (P.RT - P.RG)) * (P.NH - 1);
  const i0 = Math.min(Math.floor(x), P.NMU - 2), j0 = Math.min(Math.floor(y), P.NH - 2), fx = x - i0, fy = y - j0;
  const fa = Math.sqrt(Math.min(1, Math.max(0, 0.5 - 0.5 * ch / Math.sqrt(Math.max(1 - cv * cv, 1e-6))))) * (P.HZ_NA - 1);
  const fe = (Math.sign(cv) * Math.sqrt(Math.abs(cv)) + 1) * 0.5 * (P.HZ_NE - 1);
  const a0 = Math.min(Math.floor(fa), P.HZ_NA - 2), e0 = Math.min(Math.floor(fe), P.HZ_NE - 2), wa = fa - a0, we = fe - e0;
  return [0, 1, 2, 3].map(c => {
    let v = 0;
    for (const [a, e, wv] of [[a0, e0, (1 - wa) * (1 - we)], [a0 + 1, e0, wa * (1 - we)], [a0, e0 + 1, (1 - wa) * we], [a0 + 1, e0 + 1, wa * we]])
      v += wv * ((P.hazeData[P.hazeIndex(a, e, j0, i0, c)] * (1 - fx) + P.hazeData[P.hazeIndex(a, e, j0, i0 + 1, c)] * fx) * (1 - fy)
        + (P.hazeData[P.hazeIndex(a, e, j0 + 1, i0, c)] * (1 - fx) + P.hazeData[P.hazeIndex(a, e, j0 + 1, i0 + 1, c)] * fx) * fy);
    return v;
  });
};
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
    const tb = table(h, Math.sin(e), v[0], v[1]);
    console.log(`${String(h).padStart(5)} ${String(sun).padStart(4)}  ${String(az).padStart(3)} ${String(el).padStart(3)} | ${f(ref)}  ${Math.max(...se).toFixed(2)} | ${f(tb)} | ${f(tb.map((x, c) => x / ref[c]))}`);
  }
}
