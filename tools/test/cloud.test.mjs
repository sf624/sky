// Unit tests of the clouds' reference (tools/ref/cloud.mjs) and of the page's law for the top of a slab against it: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';
import { slab, dome, twoStream, dirOf, hg, pageSlab, billows, billowShare } from '../ref/cloud.mjs';

// The page's light scattered once on a level top, as a BRF: its two lobes (p0 in clouds), over the two cosines.
const once = (mu, mu0, mv) => Math.PI * (0.8 * hg(mu, 0.8) + 0.2 * hg(mu, -0.25)) / (mu0 + mv);

test('a slab without absorption sends back or lets through all the light, as the two streams say', () => {
  for (const [tau, sunEl] of [[10, 55], [40, 55], [40, 20]]) {
    const r = slab({ tau, sunEl, n: 20000 });
    assert.equal(r.albedo + r.through, 1);
    assert.ok(Math.abs(r.albedo - twoStream(tau, r.mu0)) < 0.02, `tau ${tau}, sun ${sunEl}: albedo ${r.albedo.toFixed(3)}, two streams ${twoStream(tau, r.mu0).toFixed(3)}`);
  }
});

test('the light of a slab over all views is its albedo', () => {
  // The views of a Gauss-like grid over the upper half: the sum of BRF cos(zenith) over the solid angle, over pi.
  const views = [], NZ = 12, NA = 16;
  for (let i = 0; i < NZ; i++) for (let j = 0; j < NA; j++) views.push([Math.acos((i + 0.5) / NZ) * 180 / Math.PI, (j + 0.5) * 360 / NA]);
  const r = slab({ tau: 20, sunEl: 40, views, n: 15000 });
  const sum = r.views.reduce((a, v) => a + v.brf * Math.cos(v.zen * Math.PI / 180), 0) * (1 / NZ) * (2 * Math.PI / NA) / Math.PI;
  assert.ok(Math.abs(sum - r.albedo) < 0.03, `the views' sum ${sum.toFixed(3)}, albedo ${r.albedo.toFixed(3)}`);
});

test('a dome far wider than deep is a slab in its middle, and a small dome is dimmer than a wide one', () => {
  const flat = dome({ width: 12, height: 0.5, sigma: 72, sunEl: 55, viewZen: 45, viewAz: 90, n: 150000, px: 0.5 });
  const ref = slab({ tau: 36, sunEl: 55, views: [[45, 90]], n: 20000 }), rf = ref.views[0].brf * ref.mu0;
  assert.ok(Math.abs(flat.pct(0.75) / rf - 1) < 0.15, `the dome's upper quarter ${flat.pct(0.75).toFixed(3)}, the slab ${rf.toFixed(3)}`);
  const small = dome({ width: 0.5, height: 0.4, sigma: 72, sunEl: 55, viewZen: 45, viewAz: 90, n: 60000, px: 0.06 });
  const wide = dome({ width: 2, height: 0.8, sigma: 72, sunEl: 55, viewZen: 45, viewAz: 90, n: 60000, px: 0.16 });
  assert.ok(small.pct(0.95) < 0.75 * wide.pct(0.95), `brightest parts: ${small.pct(0.95).toFixed(3)} (0.5 km), ${wide.pct(0.95).toFixed(3)} (2 km)`);
});

test("the page's law for a slab's top (slabTop) follows the Monte Carlo", () => {
  const P = pageSlab(fs.readFileSync(PAGE, 'utf8'));
  // With the page's light scattered once on a level top (its two lobes, over the two cosines): views from above and aslant, to the side of
  // the sun and away, by the sun's height.
  const views = [[0, 0], [45, 0], [45, 90], [70, 90], [84, 90], [84, 0]];
  let worst = 1;
  for (const [tau, sunEl] of [[40, 55], [40, 20], [40, 10], [15, 55], [15, 10], [100, 35]]) {   // (0.6 to 1.55 at the grid's worst: the most grazing views under the lowest suns)
    const r = slab({ tau, sunEl, views, n: 30000, seed: 3 }), s = dirOf(90 - sunEl, 0);
    for (const v of r.views) {
      const cam = dirOf(v.zen, v.az), mu = -(s[0] * cam[0] + s[1] * cam[1] + s[2] * cam[2]);
      const ratio = (P.top(r.mu0, cam[1], mu, tau) + once(mu, r.mu0, cam[1])) / v.brf;
      worst = Math.max(worst, ratio, 1 / ratio);
      assert.ok(ratio > 0.7 && ratio < 1.4, `tau ${tau}, sun ${sunEl}, view ${v.zen} ${v.az}: the law over the reference ${ratio.toFixed(2)}`);
    }
  }
  assert.ok(worst > 1);   // (the law is a fit: it is not exact anywhere)
});

test('the top and the base share the light: what the law sends back and lets through is no more than falls on the slab', () => {
  const P = pageSlab(fs.readFileSync(PAGE, 'utf8'));
  for (const tau of [5, 20, 80]) for (const sunEl of [60, 20, 5]) {
    const s = dirOf(90 - sunEl, 0), mu0 = s[1], NZ = 24, NA = 48;
    let up = 0, down = 0;
    for (let i = 0; i < NZ; i++) for (let j = 0; j < NA; j++) {
      const mv = (i + 0.5) / NZ, cam = dirOf(Math.acos(mv) * 180 / Math.PI, (j + 0.5) * 360 / NA), mu = -(s[0] * cam[0] + s[1] * cam[1] + s[2] * cam[2]);
      up += (P.top(mu0, mv, mu, tau) + once(mu, mu0, mv)) * mv; down += P.through(mu0, tau) * P.escape(mv) * mv;
    }
    const k = (1 / NZ) * (2 * Math.PI / NA) / Math.PI;
    assert.ok((up + down) * k < 1.2 && (up + down) * k > 0.75, `tau ${tau}, sun ${sunEl}: back ${(up * k).toFixed(2)}, through ${(down * k).toFixed(2)}`);
  }
});

test('a slab with a billowed top: level, it is the slab; billowed under a low sun, each face takes the light by its depths', () => {
  const flat = billows({ sunEl: 55, lambda: 0.4, amp: 0, n: 30000 }), f = billowShare(flat.views[0], flat.mu0);
  assert.ok(Math.abs(f.mean - 1) < 0.05 && Math.abs(f.rho - 1) < 0.02, `level: the light over the slab's ${f.mean.toFixed(3)}, rho ${f.rho.toFixed(3)}`);
  // Billows 0.4 km wide and 0.1 km high, the sun 5 degrees up, seen 45 degrees down to the side of the sun: half
  // of the light comes out where it fell (1 / (1 + 5 mu0 / 0.4) = 0.48), and rho's mean stays near 1.
  const low = billows({ sunEl: 5, lambda: 0.4, amp: 0.05, n: 80000 }), g = billowShare(low.views[0], low.mu0);
  assert.ok(g.share > 0.38 && g.share < 0.66, `the local share ${g.share.toFixed(2)}`);
  assert.ok(g.rho > 1.0 && g.rho < 1.5 && g.mean > 1.1 && g.mean < 1.6, `rho's mean ${g.rho.toFixed(2)}, the light over the level slab's ${g.mean.toFixed(2)}`);
});

test('the page takes a billow width within the Monte Carlo\'s (RELIEF.x = 5 / width)', () => {
  const m = fs.readFileSync(PAGE, 'utf8').match(/const vec3 RELIEF = vec3\(([0-9.]+),/);
  assert.ok(m, 'RELIEF not found');
  assert.ok(5 / +m[1] >= 0.4 && 5 / +m[1] <= 1.0, `a width of ${(5 / +m[1]).toFixed(2)} km`);
});
