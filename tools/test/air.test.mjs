// Unit tests of the page's tables of the air, read out of index.html, and of the reference solver: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, loadPage, makeAir, hazeShare } from '../ref/air.mjs';
import { makeSolver, rng, dirOf, NORD } from '../ref/mc.mjs';

// The table of multiple scattering with `columns` columns of the sun's cosine (the page's own build).
function table(columns) {
  const text = fs.readFileSync(PAGE, 'utf8');
  const a = text.indexOf('// ---------- The atmosphere (the same model as the shader) ----------'), b = text.indexOf('// Axes: x west, y up, z south.');
  assert.ok(a >= 0 && b > a && text.slice(a, b).includes('const NMU = 40,'), 'the table\'s columns (const NMU = 40) not found');
  const src = text.slice(a, b).replace('const NMU = 40,', `const NMU = ${columns},`);
  const P = new Function(src + 'return { buildDepths, buildMultiScatter, msData, msIndex, msFall, msColumn, WY };')();
  for (const _ of P.buildDepths()); for (const _ of P.buildMultiScatter(1));
  // The luminance of the mean light in row j with the sun's cosine mus, read as the shader reads it.
  P.read = (j, mus) => {
    const x = P.msColumn(mus), i = Math.min(Math.floor(x), columns - 2), f = x - i;
    let y = 0;
    for (let w = 0; w < 12; w++) y += P.WY[w] * (P.msData[P.msIndex(j, i, w)] * (1 - f) + P.msData[P.msIndex(j, i + 1, w)] * f);
    return y * P.msFall(mus);
  };
  return P;
}

test('what the aerosol scatters of the mean light by the view: an even light\'s share over all views, less away from the glow in twilight', () => {
  // Until issue #40 the aerosol took the mean light for every view away from the glow (and 6 times the lean on top
  // towards it): its share over all views came to 1.3 to 2, and the air in the Earth's shadow was 1.2 to 1.6 times
  // too red. The reference has 0.50 (red) away from the glow at sea level with the sun 4 degrees down, and 4.1 towards it.
  const P = loadPage(PAGE);
  for (const _ of P.buildDepths()); for (const _ of P.buildMultiScatter(1));
  for (const h of [0.05, 3, 11, 30]) for (const sun of [60, 30, 5, 0, -4, -8]) {
    const mus = Math.sin(sun * Math.PI / 180), mean = [0, 0, 0, 0], NA = 200, NB = 100;
    for (let a = 0; a < NA; a++) for (let b = 0; b < NB; b++) {
      const cv = -1 + 2 * (a + 0.5) / NA, sv = Math.sqrt(1 - cv * cv);
      hazeShare(P, h, mus, sv * Math.cos(Math.PI * (b + 0.5) / NB), cv).forEach((q, c) => { assert.ok(q > 0 && q < 12, `share ${q} at ${h} km, sun ${sun}`); mean[c] += q / (NA * NB); });
    }
    for (const m of mean) assert.ok(m > 0.95 && m < 1.06, `the share over all views ${m.toFixed(3)} at ${h} km, sun ${sun}`);
  }
  const mus = Math.sin(-4 * Math.PI / 180), away = hazeShare(P, 0.05, mus, -1, 0), towards = hazeShare(P, 0.05, mus, 1, 0), side = hazeShare(P, 0.05, mus, 0, 0);
  assert.ok(away[3] > 0.4 && away[3] < 0.6 && away[0] > 0.55 && away[0] < 0.8, `away from the glow ${away.map(q => q.toFixed(2))}`);
  assert.ok(towards[3] > 3.4 && towards[3] < 4.8, `towards the glow ${towards.map(q => q.toFixed(2))}`);
  assert.ok(side[3] > 0.8 && side[3] < 1.1, `to the side ${side.map(q => q.toFixed(2))}`);
});

test('the table of multiple scattering, read between its columns, is that of a table eight times as fine', () => {
  // Read straight between columns 2 degrees apart, the light of twilight (e-fold a degree) came out up to 1.4
  // times too bright with the sun 1 to 5 degrees down and 1.74 times at 7.5 (main at 393b81c; issue #40): now 1.13 at most.
  const page = table(40), fine = table(313);
  let worst = 1, at = 0;
  for (let e = -12; e <= 12; e += 0.25) {
    const mus = Math.sin(e * Math.PI / 180);
    for (const j of [0, 2, 4]) {
      const r = page.read(j, mus) / fine.read(j, mus);
      if (Math.abs(Math.log(r)) > Math.abs(Math.log(worst))) { worst = r; at = e; }
    }
  }
  assert.ok(worst > 1 / 1.2 && worst < 1.2, `page / fine ${worst.toFixed(3)} with the sun at ${at} degrees`);
});

test('the table of the depths to the top of the air, read between its nodes, is a fine sum along the ray', () => {
  // Until issue #176 the table was 16 even steps: from the ground the aerosol's depth was 0.25 of the true one
  // straight up and 0.58 towards a sun 5 degrees up, and what the sun's beam keeps (455 nm) 1.76 times too much there
  // (0.65 times at 2 degrees; at haze 4, 9 times and 0.17). The JS read a second table (48 heights, 96 cosines):
  // 0.78 to 0.96 with the sun 0 to 2 degrees up. Now both read this one: within 1.1 % (2.4 % at haze 4) where a
  // hundredth of the beam is left.
  const P = loadPage();
  for (const _ of P.buildDepths());
  const dens = h => [Math.exp(-h / P.HR), P.mieDensity(h), Math.max(0, 1 - Math.abs(h - 25) / 15)];
  const fine = (r, mu, n = 20000) => {
    const b = r * mu, dt = (-b + Math.sqrt(Math.max(0, b * b - r * r + P.RT * P.RT))) / n, sum = [0, 0, 0];
    for (let s = 0; s < n; s++) {
      const u = (s + 0.5) * dt;
      dens(Math.max(0, Math.sqrt(r * r + u * u + 2 * r * mu * u) - P.RG)).forEach((v, k) => { sum[k] += v * dt; });
    }
    return sum;
  };
  const kept = (d, haze, w) => Math.exp(-(P.BR[w] * d[0] + P.BETA_M * P.MIE_EXT * haze * P.MA[w] * d[1] + P.BO[w] * d[2]));
  const read = [0, 0, 0], sum = [0, 0, 0];
  let worst = 1, at = '', n = 0;
  for (const h of [0, 0.02, 0.05, 0.3, 0.7, 1, 1.5, 1.9, 2.4, 3, 5, 11, 30, 60]) {
    const r = P.RG + h, horizon = -Math.asin(Math.sqrt(1 - (P.RG / r) ** 2)) * 180 / Math.PI;
    for (const e of [0.02, 0.3, 0.7, 1.2, 2, 3.3, 5, 7, 10, 20, 30, 60, 90]) for (const sun of e < 10 && horizon < -0.1 ? [e, horizon + e] : [e]) {
      const mu = Math.sin(sun * Math.PI / 180), f = fine(r, mu);
      assert.ok(P.sunDepth(r, mu, read), `the sun ${sun} degrees up at ${h} km is hidden`);
      P.depthsToTop(r, mu, sum);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(sum[k] - f[k]) < 2e-3 * f[k] + 1e-4, `the sum ${sum[k]} against ${f[k]} (species ${k}) at ${h} km, sun ${sun.toFixed(2)}`);
      for (const haze of [1, 4]) for (const w of [2, 5, 9]) {
        const t = kept(f, haze, w), q = kept(read, haze, w) / t;
        if (t < 0.01) continue;
        n++;
        if (Math.abs(Math.log(q)) > Math.abs(Math.log(worst))) { worst = q; at = `${h} km, sun ${sun.toFixed(2)}, haze ${haze}, ${P.WL[w]} nm`; }
      }
    }
  }
  assert.ok(n > 1000, `${n} beams compared`);
  assert.ok(worst > 0.97 && worst < 1.03, `the beam from the table over the fine sum's ${worst.toFixed(3)} at ${at}`);
  // The planet hides the sun under the horizon.
  assert.equal(P.sunDepth(P.RG + 1, Math.sin(-2 * Math.PI / 180), read), false);
});

test('the reference closes: in air that absorbs nothing, under an even sky, every ray sees that sky', () => {
  // The sun's light over all its directions (4 pi times its mean) plus the unscattered way out is 1.
  const P = loadPage(), air = makeAir(P, { ozone: 0, mieExt: 1 }), S = makeSolver(air, { ground: 'lambert', albedo: 1 });
  const o = [0, P.RG + 11, 0], d = dirOf(-3.2, 0), rand = rng(3), acc = new Float64Array(NORD), N = 20000, w = 6;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const z = 2 * rand() - 1, ph = 2 * Math.PI * rand(), q = Math.sqrt(1 - z * z);
    acc.fill(0);
    S.path(w, rand, ...o, ...d, q * Math.cos(ph), z, q * Math.sin(ph), acc, true);
    sum += 4 * Math.PI * acc.reduce((a, b) => a + b, 0);
  }
  const one = S.once(o, d, [0, 1, 0]), total = sum / N + (one.hitG ? 0 : one.T[w]);
  assert.ok(Math.abs(total - 1) < 0.05, `closure ${total.toFixed(3)}`);
});
