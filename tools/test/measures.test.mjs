// Unit tests of the look measures on synthetic pictures: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/measures.mjs';
import { judge, pick } from '../lib/look.mjs';
import { sheet } from '../lib/sheet.mjs';

// A picture of w x h from f(x, y) -> [r, g, b] (or a grey level).
function pic(w, h, f) {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = f(x, y), c = Array.isArray(v) ? v : [v, v, v];
    for (let k = 0; k < 3; k++) rgb[(y * w + x) * 3 + k] = Math.max(0, Math.min(255, Math.round(c[k])));
  }
  return { w, h, rgb };
}
test('waterChannels counts separate top-to-bottom rivers, excluding breaks and diagonal touches', () => {
  const blue = [50, 85, 120];
  const rivers = gap => pic(32, 18, (x, y) =>
    x === 6 || (x >= 13 && x < 19 && y !== gap) || x === y + 10 ? blue : 150);
  assert.equal(M.waterChannels(rivers(-1)), 2);
  assert.equal(M.waterChannels(rivers(12)), 1);
  assert.equal(M.waterChannels(rivers(12), { region: [0.38, 0, 0.41, 0.5] }), 1);
});

test('edgeBow measures a coloured silhouette independently of slope', () => {
  for (const w of [100, 101]) {
    const edge = (slope, dip) => pic(w, 120, (x, y) =>
      y < 9 + slope * x + (Math.abs(x - w / 2) < 7 ? dip : 0) ? [92, 110, 170] : [112, 110, 140]);
    assert.equal(M.edgeBow(edge(1, 0)), 0);
    assert.equal(M.edgeBow(edge(1, 3)), 3);
    assert.equal(M.edgeBow(edge(0, -5)), -5);
    assert.equal(M.edgeBow(edge(1, 3), { region: [0, 0, 1, 0.8] }), 0);
  }
});

// Seeded value noise of a few octaves: a stand-in for natural cloud (no period).
function noise(seed = 1) {
  const hash = (x, y) => { let n = (x * 374761393 + y * 668265263 + seed * 2654435761) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const sm = (t) => t * t * (3 - 2 * t);
  const v = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return (x, y) => { let s = 0, amp = 0.5, f = 1 / 40; for (let o = 0; o < 5; o++) { s += amp * v(x * f + o * 17.3, y * f + o * 5.1); amp /= 2; f *= 2; } return s; };
}
const W = 384, H = 256;
const natural = pic(W, H, ((n) => (x, y) => 120 + 110 * (n(x, y) - 0.5) * 2)(noise(3)));
const lattice = pic(W, H, (x, y) => 150 + 60 * Math.sin(x / 4) * Math.sin(y / 4));
const rows = pic(W, H, (x, y) => 150 + 60 * Math.sin(y / 3 + x / 40));

test('regularity: a lattice and rows score high, value noise low', () => {
  const n = M.regularity(natural), l = M.regularity(lattice), r = M.regularity(rows);
  assert.ok(l > 1.5, `lattice ${l}`);
  assert.ok(r > 1.5, `rows ${r}`);
  assert.ok(n < 0.7, `noise ${n}`);
});

test('spectrumPeak: a tile of noise shown again and again scores high, the noise itself low', () => {
  const n = noise(5), tiled = pic(W, H, (x, y) => 120 + 220 * (n(x % 24, y % 32) - 0.5));
  const t = M.spectrumPeak(tiled), f = M.spectrumPeak(natural);
  assert.ok(t > 60, `tiled ${t}`);
  assert.ok(f < 30, `noise ${f}`);
});

test('rollEven and rollLong: rolls side by side score high on both, noise drawn out one way on length alone, a lattice on evenness alone', () => {
  // Rolls 12 px apart that bend, their distances spread a little; long lumps of noise, six times as long as wide;
  // round dots on a lattice; and the noise itself.
  const n = noise(9);
  const bent = pic(W, H, (x, y) => 150 + 70 * Math.sin((y + 6 * Math.sin(x / 50) + 14 * (n(x / 3, y / 3) - 0.5)) * 2 * Math.PI / 12 + x / 60));
  const smears = pic(W, H, (x, y) => 120 + 500 * (n(x * 2, y * 12) - 0.5));
  const e = [bent, smears, lattice, natural].map((p) => M.rollEven(p)), l = [bent, smears, lattice, natural].map((p) => M.rollLong(p));
  assert.ok(e[0] > 0.6 && l[0] > 5, `rolls ${e[0]} ${l[0]}`);
  assert.ok(e[1] < 0.25 && l[1] > 2.8, `smears ${e[1]} ${l[1]}`);
  assert.ok(e[2] > 0.6 && l[2] < 1.5, `lattice ${e[2]} ${l[2]}`);
  assert.ok(e[3] < 0.3 && l[3] < 3, `noise ${e[3]} ${l[3]}`);
});

test('specksCv: equal dots give a small spread of sizes, dots of every size a large one', () => {
  const equal = pic(W, H, (x, y) => (Math.hypot((x % 16) - 8, (y % 16) - 8) < 3 ? 60 : 200));
  let s = 7;
  const rnd = () => ((s = Math.imul(s, 48271) % 2147483647) / 2147483647);
  const dots = Array.from({ length: 60 }, () => [rnd() * W, rnd() * H, 1.5 + 12 * rnd() ** 3]);
  const varied = pic(W, H, (x, y) => (dots.some(([a, b, r]) => Math.hypot(x - a, y - b) < r) ? 60 : 200));
  const e = M.specksCv(equal), v = M.specksCv(varied);
  assert.ok(e < 0.2, `equal ${e}`);
  assert.ok(v > 0.8, `varied ${v}`);
  assert.ok(M.speckDensity(equal) > 2 * M.speckDensity(varied));
});

test('pixelPairs finds steps every other pixel in either direction', () => {
  const pair = x => 8 * Math.floor(x / 2);
  assert.equal(M.pixelPairs(pic(12, 7, (x, y) => 3 * x + y)), 0);
  assert.equal(M.pixelPairs(pic(8, 9, x => pair(x))), 2);
  assert.equal(M.pixelPairs(pic(7, 8, (x, y) => pair(y + 1))), 2);
  const both = pic(9, 10, (x, y) => pair(x) + pair(y));
  assert.equal(M.pixelPairs(both), 4);
  assert.equal(M.pixelPairs(both, { region: [0, 0, 0.22, 1] }), 2);
  assert.equal(M.pixelPairs(pic(5, 6, () => 90)), 0);
  // Alternate steps of 1 and 3 levels have a mean of 2 and a difference of 2.
  assert.equal(M.pixelPairs(pic(5, 2, x => x + 2 * Math.floor(x / 2))), 1);
});

test('verticalWalls and edgeRatio: tall bright bars score high, wide blobs low', () => {
  const bars = pic(W, H, (x, y) => ((x % 48) < 8 && y > 60 && y < 220 ? 230 : 60));
  const wide = pic(W, H, (x, y) => (Math.hypot(((x % 96) - 48) / 2, (y % 64) - 32) < 20 ? 230 : 60));
  const b = M.verticalWalls(bars), r = M.verticalWalls(wide);
  assert.ok(b > 0.6, `bars ${b}`);
  assert.ok(r < 0.25, `wide ${r}`);
  assert.ok(M.edgeRatio(bars) > 2 && M.edgeRatio(wide) < 1, `${M.edgeRatio(bars)} ${M.edgeRatio(wide)}`);
});

test('relief: textured cloud scores higher than flat cloud; cover counts the cloud', () => {
  const flat = pic(W, H, (x) => (x < W / 2 ? 220 : [30, 60, 140]));
  const n = noise(5);
  const textured = pic(W, H, (x, y) => (x < W / 2 ? 170 + 70 * (n(x, y) - 0.5) * 2 : [30, 60, 140]));
  assert.ok(M.relief(textured) > 3 * M.relief(flat));
  assert.ok(Math.abs(M.cover(flat) - 0.5) < 0.01);
});

test('lumaPct and brightColour: levels and the colour of the brightest pixels', () => {
  const grad = pic(256, 4, (x) => x);
  assert.equal(M.lumaPct(grad, { p: 50 }), 128);
  const beige = pic(64, 64, () => [235, 222, 200]), white = pic(64, 64, () => [240, 242, 245]);
  assert.ok(M.brightColour(beige, { of: 'rg' }) > 1.05);
  assert.ok(M.brightColour(beige, { of: 'bg' }) < 0.92);
  assert.ok(M.brightColour(white, { of: 'sat' }) < 0.03);
  assert.ok(M.brightColour(beige, { of: 'sat' }) > 0.1);
});

test('meanColour: the colour of a region in linear light, undone with the power 2.2 of the page', () => {
  // (Levels 40, 50, 80: dim navy. In linear light, b/g = (80 / 50)^2.2 = 2.81; undone with the sRGB curve, 2.66.)
  const navy = pic(64, 64, () => [40, 50, 80]);
  assert.ok(Math.abs(M.meanColour(navy) - (80 / 50) ** 2.2) < 1e-6);
  assert.ok(Math.abs(M.meanColour(navy, { of: 'rg' }) - (40 / 50) ** 2.2) < 1e-6);
  const grey = pic(64, 64, () => 90);
  assert.ok(Math.abs(M.meanColour(grey) - 1) < 1e-9);
  // The mean is of the light, not of the levels: half black, half (0, 100, 200).
  const half = pic(64, 64, (x) => (x < 32 ? 0 : [0, 100, 200]));
  assert.ok(Math.abs(M.meanColour(half) - 2 ** 2.2) < 1e-6);
});

test('patchStops: patches of light and dark in stops; a gradient alone does not count when flat', () => {
  const even = pic(W, H, () => 170);
  // (Two halves, 188 and 137 in sRGB levels: a stop apart in linear light.)
  const halves = pic(W, H, (x) => (x < W / 2 ? 188 : 137));
  const ramp = pic(W, H, (x) => 120 + 80 * x / W);
  const n = noise(11);
  const patchy = pic(W, H, (x, y) => 160 + 90 * (n(x, y) - 0.5));
  assert.ok(M.patchStops(even) < 0.01);
  assert.ok(Math.abs(M.patchStops(halves) - 1) < 0.05, `halves ${M.patchStops(halves)}`);
  assert.ok(M.patchStops(ramp) > 0.8, `ramp ${M.patchStops(ramp)}`);
  assert.ok(M.patchStops(ramp, { flat: true }) < 0.12, `ramp, flat ${M.patchStops(ramp, { flat: true })}`);
  assert.ok(M.patchStops(patchy, { flat: true }) > 0.2, `patchy ${M.patchStops(patchy, { flat: true })}`);
  // (A sun's disc: its blocks are left out.)
  const sun = pic(W, H, (x, y) => ((x - 100) ** 2 + (y - 100) ** 2 < 100 ? 255 : 170));
  assert.ok(M.patchStops(sun) < 0.01);
});

test('lineDip: a dark line across the width, not the edge of one blob', () => {
  const n = noise(9);
  const base = (x, y) => 150 + 40 * (n(x, y) - 0.5);
  const line = pic(W, H, (x, y) => base(x, y) - (y === 128 ? 30 : 0));
  const edge = pic(W, H, (x, y) => base(x, y) - (y === 128 && x < 60 ? 30 : 0));
  const step = pic(W, H, (x, y) => base(x, y) - (y >= 128 ? 30 : 0));
  assert.ok(M.lineDip(line) > 0.12, `line ${M.lineDip(line)}`);
  assert.ok(M.lineDip(edge) < 0.04, `edge ${M.lineDip(edge)}`);
  assert.ok(M.lineDip(step) < 0.04, `step ${M.lineDip(step)}`);
});
test('lineDip: tilt follows a sloping line', () => {
  const n = noise(9);
  const slope = pic(W, H, (x, y) => 150 + 40 * (n(x, y) - 0.5) - (y === 100 + Math.round(0.2 * x) ? 30 : 0));
  assert.ok(M.lineDip(slope) < 0.04, `level ${M.lineDip(slope)}`);
  assert.ok(M.lineDip(slope, { tilt: 0.2 }) > 0.12, `tilted ${M.lineDip(slope, { tilt: 0.2 })}`);
});

test('lineDip bright, wander: a pale rim along a wandering coast, not the coast itself', () => {
  const n = noise(9);
  // Water (dark) above a coast that wanders some 20 rows, land (lighter) below; the rim two rows on the coast.
  const coast = (x) => 120 + Math.round(10 * Math.sin(x / 15));
  const ground = (x, y) => (y < coast(x) ? 90 : 140) + 10 * (n(x, y) - 0.5);
  const rim = pic(W, H, (x, y) => ground(x, y) + (y === coast(x) || y === coast(x) + 1 ? 40 : 0));
  const plain = pic(W, H, ground);
  assert.ok(M.lineDip(rim, { bright: true, wander: true }) > 0.15, `rim ${M.lineDip(rim, { bright: true, wander: true })}`);
  assert.ok(M.lineDip(plain, { bright: true, wander: true }) < 0.05, `coast ${M.lineDip(plain, { bright: true, wander: true })}`);
  assert.ok(M.lineDip(rim, { bright: true }) < 0.1, `rows across ${M.lineDip(rim, { bright: true })}`);
});

test('detailScale: larger blobs, larger scale', () => {
  const fine = pic(W, H, ((m) => (x, y) => 128 + 100 * (m(x * 3, y * 3) - 0.5))(noise(2)));
  assert.ok(M.detailScale(natural) > 1.5 * M.detailScale(fine));
});

test('judge: PASS, FAIL, KNOWN, and PASS? for a known flaw that passes', () => {
  const img = pic(16, 16, () => 100);
  const e = (min, expected) => ({ name: 'x', measures: [{ measure: 'lumaPct', min }], expected });
  assert.equal(judge(e(50), img).status, 'PASS');
  assert.equal(judge(e(150), img).status, 'FAIL');
  assert.equal(judge(e(150, 'fail'), img).status, 'KNOWN');
  assert.equal(judge(e(50, 'fail'), img).status, 'UNEXPECTED');
  assert.throws(() => pick({ entries: [{ name: 'a' }] }, { only: 'b' }));
});

test('the registry: every entry has a query, a date, what was wrong, and known measures with limits', async () => {
  const { loadRegistry } = await import('../lib/look.mjs');
  const names = new Set();
  for (const e of loadRegistry().entries) {
    assert.ok(!names.has(e.name), `${e.name} twice`);
    names.add(e.name);
    assert.ok(e.q && e.reported && e.wrong, `${e.name}: q, reported, wrong`);
    if (e.sweep) assert.ok(e.sweep.param && e.sweep.values.length >= 2, `${e.name}: a sweep of a parameter, two values at least`);
    for (const m of e.measures) {
      assert.ok(M.MEASURES[m.measure], `${e.name}: ${m.measure}`);
      assert.ok(m.min !== undefined || m.max !== undefined, `${e.name}: ${m.measure} has no limit`);
    }
  }
});

test('coverRise and coverFall: the largest rise and fall of the cover between neighbouring pictures', () => {
  const grey = (v) => pic(40, 20, (x) => (x < v * 40 ? 230 : 40));
  const imgs = [0.2, 0.3, 0.7, 0.65].map(grey);
  assert.ok(Math.abs(M.coverRise(imgs) - 0.4) < 1e-9);
  assert.ok(Math.abs(M.coverFall(imgs) - 0.05) < 0.03);
  assert.equal(M.coverFall([0.1, 0.2].map(grey)), 0);
});

test('balanceStep: the largest change of the balance between neighbouring pictures, in log', () => {
  const at = (balance) => ({ ...pic(4, 4, () => 0), balance });
  const b = [[0.9, 1, 1.1], [0.99, 1, 1.1], [0.99, 1, 0.9]].map(at);
  assert.ok(Math.abs(M.balanceStep(b) - Math.log(1.1)) < 1e-9);
  assert.ok(Math.abs(M.balanceStep(b, { of: 'bg' }) - Math.log(1.1 / 0.9)) < 1e-9);
  assert.throws(() => M.balanceStep([at([1, 1, 1]), pic(4, 4, () => 0)]), /without its balance/);
});

test('exposureStep: the largest change of the exposure between neighbouring pictures', () => {
  const at = (exposure) => ({ ...pic(4, 4, () => 0), exposure });
  assert.ok(Math.abs(M.exposureStep([3.9, 4.7, 5.5, 7.9, 8.8].map(at)) - 2.4) < 1e-9);
  assert.ok(Math.abs(M.exposureStep([9, 8.5, 8.6].map(at)) - 0.5) < 1e-9);
  assert.throws(() => M.exposureStep([at(1), pic(4, 4, () => 0)]), /without its exposure/);
});

test('lumaRise: the largest rise of the mean luma from a picture to a later one', () => {
  const grey = (v) => pic(8, 8, () => v);
  assert.equal(M.lumaRise([60, 40, 20, 10].map(grey)), 0);
  assert.ok(Math.abs(M.lumaRise([60, 15, 20, 18, 45, 30].map(grey)) - 30) < 1e-9);
  assert.ok(Math.abs(M.lumaRise([grey(10), pic(8, 8, (x) => (x < 4 ? 10 : 50))], { region: [0.5, 0, 0.5, 1] }) - 40) < 1e-9);
  // from: the stills before it are left out (a rise into the first counted still is not one).
  assert.equal(M.lumaRise([40, 60, 50, 30].map(grey), { from: 1 }), 0);
  assert.ok(Math.abs(M.lumaRise([40, 60, 50, 55].map(grey), { from: 1 }) - 5) < 1e-9);
  assert.ok(Math.abs(M.lumaRise([40, 60, 50, 55].map(grey)) - 20) < 1e-9);
});

test('flatPlate: a large smooth bright part, not knobbly cloud', () => {
  // (Grain at every pixel: knobs, as cloud tops are at this scale.)
  const grain = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const knobbly = pic(120, 80, (x, y) => 160 + 80 * grain(x, y));
  const plate = pic(120, 80, (x, y) => (x > 20 && x < 100 && y > 20 && y < 60 ? 200 : 160 + 80 * grain(x, y)));
  assert.ok(M.flatPlate(knobbly) < 0.05);
  assert.ok(M.flatPlate(plate) > 0.2);
});
test('flatPlate: over, a pale patch on a dim base by its contrast; cloud, not clear sky', () => {
  const grain = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const patch = (x, y) => x > 40 && x < 80 && y > 25 && y < 55;
  // (A dim base, 60 to 100, with a smooth patch of 120: under the luma of 150, yet 30 levels over the base round it.)
  const dim = pic(120, 80, (x, y) => (patch(x, y) ? 120 : 60 + 40 * grain(x, y)));
  assert.ok(M.flatPlate(dim) < 0.01);
  assert.ok(M.flatPlate(dim, { over: 10 }) > 0.05);
  // (Smooth blue sky beside knobbly cloud: smooth and bright, but not cloud.)
  const sky = pic(120, 80, (x, y) => (x < 60 ? [150, 190, 250] : 160 + 80 * grain(x, y)));
  assert.ok(M.flatPlate(sky) > 0.2);
  assert.ok(M.flatPlate(sky, { cloud: true }) < 0.05);
});

test('sheet: rows of scaled pictures with labels', () => {
  const s = sheet([{ label: 'a-1', images: [pic(64, 32, () => 10), pic(64, 32, () => 200)] }], { cell: 32, gap: 2, head: 18 });
  assert.equal(s.w, 2 * 32 + 3 * 2);
  assert.equal(s.h, 2 + 18 + 16 + 2);
});

test('grain: a pepper of dark pixels on a smooth base scores high, the smooth base and value noise low', () => {
  const smooth = pic(W, H, (x, y) => 100 + 20 * Math.sin(x / 60) * Math.sin(y / 50));
  const pepper = pic(W, H, (x, y) => 100 + 20 * Math.sin(x / 60) * Math.sin(y / 50) - ((x * 7 + y * 13) % 29 === 0 ? 30 : 0));
  const s = M.grain(smooth), p = M.grain(pepper), n = M.grain(natural);
  assert.ok(s < 0.4, `smooth ${s}`);             // the rounding to 8 bits alone
  assert.ok(p > 2, `pepper ${p}`);
  assert.ok(n < 1, `noise ${n}`);
});

test('stars: points 12 levels or more over their surroundings, per 10 000 px', () => {
  const pts = [[10, 10, 60], [40, 20, 30], [70, 30, 8], [100, 40, 40]];   // x, y, levels over a sky of 5
  const img = pic(200, 50, (x, y) => 5 + (pts.find((p) => p[0] === x && p[1] === y) || [0, 0, 0])[2]);
  assert.ok(Math.abs(M.stars(img) - 3 / (200 * 50) * 1e4) < 1e-9);          // the one 8 levels over is not seen
  assert.ok(Math.abs(M.stars(img, { t: 5 }) - 4 / (200 * 50) * 1e4) < 1e-9);
});

test('binned: a uniform sky stays uniform when enlarged to count stars', () => {
  const sky = pic(80, 45, () => [40, 45, 50]);
  assert.equal(M.stars(sky, { scale: 128 }), 0);
  assert.deepEqual(M.binned(sky, 128), pic(128, 72, () => [40, 45, 50]));
});

test('binned: the shared pixel of a red and a blue point mixes their linear light', () => {
  const sky = pic(2, 1, (x) => x ? [0, 0, 255] : [255, 0, 0]);
  const half = Math.round(255 * 0.5 ** (1 / 2.2));
  assert.deepEqual(M.binned(sky, 3), pic(3, 2, (x) => [[255, 0, 0], [half, 0, half], [0, 0, 255]][x]));
});

test('binned: moving a point across a bin edge preserves its light at fractional scales', () => {
  for (const scale of [8, 13]) for (let k = 0; k < 10; k++) {
    const sky = pic(10, 5, (x, y) => x === k && y === k % 5 ? [255, 0, 0] : 0);
    const { w, h, rgb } = M.binned(sky, scale);
    const light = rgb.reduce((sum, v) => sum + (v / 255) ** 2.2, 0);
    assert.ok(Math.abs(light * 50 / (w * h) - 1) < 0.02, `${scale} at ${k}: ${light}`);
  }
});

test('binned, stars with scale, starLight: a point keeps its light and its count at every drawing size', () => {
  // The same stars drawn at 200 x 50 (one px each) and at 400 x 100 (2 x 2 px each, as bright as the one: the
  // same light over the same angle), over a sky of 5 levels.
  const pts = [[20, 10, 120], [60, 20, 80], [120, 30, 60], [170, 40, 140]];
  const small = pic(200, 50, (x, y) => (pts.find((p) => p[0] === x && p[1] === y) || [0, 0, 5])[2]);
  const big = pic(400, 100, (x, y) => {
    const p = pts.find((q) => q[0] === x >> 1 && q[1] === y >> 1);
    return p ? p[2] : 5;
  });
  const b = M.binned(big, 200);
  assert.equal(b.w, 200); assert.equal(b.h, 50);
  assert.ok(Math.abs(b.rgb[(10 * 200 + 20) * 3] - 120) <= 1);
  assert.equal(M.stars(big, { scale: 200 }), M.stars(small, { scale: 200 }));
  const a = M.starLight(small, { scale: 200 }), c = M.starLight(big, { scale: 200 });
  assert.ok(a > 0 && Math.abs(c / a - 1) < 0.02, `${a} ${c}`);
  // Drawn at the larger size as one px with the same core (as before the fix of #49), a quarter of the light.
  const same = pic(400, 100, (x, y) => (pts.find((q) => q[0] === x >> 1 && q[1] === y >> 1) ? (x % 2 || y % 2 ? 5 : (pts.find((q) => q[0] === x >> 1 && q[1] === y >> 1))[2]) : 5));
  assert.ok(M.starLight(same, { scale: 200 }) < 0.4 * a);
});

test('starColour: the colour of the faint points\' light over their surroundings, in linear light', () => {
  const sky = [4, 5, 7];
  const grey = pic(200, 50, (x, y) => (x % 40 === 20 && y === 25 ? [30, 30, 30] : sky));
  const blue = pic(200, 50, (x, y) => (x % 40 === 20 && y === 25 ? [24, 30, 38] : sky));
  assert.ok(Math.abs(M.starColour(grey, { scale: 200 }) - 1) < 0.05);
  assert.ok(M.starColour(blue, { scale: 200 }) > 1.4);
  assert.ok(M.starColour(blue, { scale: 200, of: 'rg' }) < 0.7);
  // Bright points (over tMax) do not count.
  assert.equal(M.starColour(pic(200, 50, (x, y) => (x === 20 && y === 25 ? [120, 160, 220] : sky)), { scale: 200 }), 0);
});

test('starDrift measures peak motion even when the stars change brightness', () => {
  const sky = (dx, dy, bright) => pic(80, 40, (x, y) =>
    [12, 36, 64].includes(x - dx) && y === 16 + dy ? (x < 30 ? bright : 130) : 8);
  const a = sky(0, 0, 230), b = sky(3, -4, 90);
  assert.equal(M.starDrift([a, sky(0, 0, 90)], { n: 3 }), 0);
  for (const pair of [[a, b], [b, a]]) assert.equal(M.starDrift(pair, { n: 3 }), 5);
  assert.equal(M.starDrift([a, b], { n: 4 }), Infinity);
  assert.throws(() => M.starDrift([a]), /two pictures/);
  assert.throws(() => M.starDrift([a, pic(80, 39, () => 0)]), /same size/);
});

test('starShape: points near 1, dotted streaks well over 2', () => {
  // Gaussian points of a pixel and a half across, and the same points copied four times, 4 px apart along a slope.
  const at = (list) => (x, y) => 8 + list.reduce((s, [px, py, v]) => s + v * Math.exp(-((x - px) ** 2 + (y - py) ** 2) / 0.6), 0);
  const centres = [[20, 20], [60, 30], [100, 20], [140, 35], [180, 25]];
  const points = pic(200, 60, at(centres.map(([x, y]) => [x, y, 150])));
  const streaks = pic(200, 60, at(centres.flatMap(([x, y]) => [0, 1, 2, 3].map((i) => [x - 6 + 4 * i, y + 2 - i, 150]))));
  assert.ok(M.starShape(points) < 1.3, `points ${M.starShape(points)}`);
  assert.ok(M.starShape(streaks) > 2.5, `streaks ${M.starShape(streaks)}`);
});

test('starShape radius measures a round blur in pixels about its centroid', () => {
  const radius = (img) => M.starShape(img, { of: 'radius' });
  const spot = (width, sky) => pic(40, 40, (x, y) => sky + (x >= 15 && x < 15 + width && y >= 15 && y < 15 + width ? 120 : 0));
  assert.equal(radius(spot(1, 30)), 0);
  // Four equally bright pixels straddle the centre. Each lies half a pixel from it along both axes.
  assert.ok(Math.abs(radius(spot(2, 10)) - Math.SQRT1_2) < 1e-6);
  assert.equal(M.starShape(spot(2, 10)), M.starShape(spot(4, 60)));
  assert.ok(radius(spot(4, 60)) > 2 * radius(spot(2, 10)));
  assert.equal(radius(spot(4, 60)), radius(spot(4, 5)));
  assert.equal(radius(spot(0, 30)), 0);
});

test('judge: a measure against another entry\'s still is their ratio', () => {
  const a = pic(20, 20, () => 40), b = pic(20, 20, () => 20);
  const e = { name: 'up', measures: [{ measure: 'lumaPct', against: 'level', max: 1.5 }] };
  const r = judge(e, a, (n) => (assert.equal(n, 'level'), b));
  assert.equal(r.status, 'FAIL');
  assert.ok(Math.abs(r.values[0].value - 2) < 1e-9);
  const reg = { entries: [e, { name: 'level', measures: [] }, { name: 'other', measures: [] }] };
  assert.deepEqual(pick(reg, { only: 'up' }).map((x) => x.name), ['up', 'level']);
});

test('fringe: white blobs alone score low, blobs with streaks of foam beside them high', () => {
  // White ellipses on dark water; then the same with thin, dimmer streaks trailing to the right of each.
  const blobsAt = [[40, 40], [120, 70], [200, 40], [280, 80]];
  const blob = (x, y) => blobsAt.some(([bx, by]) => ((x - bx) / 6) ** 2 + ((y - by) / 10) ** 2 < 1);
  const streak = (x, y) => blobsAt.some(([bx, by]) => x > bx + 4 && x < bx + 40 && (y - by + 9) % 4 === 0 && Math.abs(y - by) < 9);
  const plain = pic(320, 120, (x, y) => (blob(x, y) ? 250 : 40));
  const trails = pic(320, 120, (x, y) => (blob(x, y) ? 250 : streak(x, y) ? 160 : 40));
  assert.ok(M.fringe(plain) < 0.05, `plain ${M.fringe(plain)}`);
  assert.ok(M.fringe(trails) > 0.15, `trails ${M.fringe(trails)}`);
});

test('fray: a patch with a smooth outline scores about 1, one frayed into filaments 2 and more', () => {
  // A bright disc on a darker sky, its edge soft over 8 px; and the same with its rim cut into filaments 5 px apart.
  const disc = (frayed) => pic(W, H, (x, y) => {
    const r = Math.hypot(x - W / 2, y - H / 2), a = Math.atan2(y - H / 2, x - W / 2);
    const edge = 80 + (frayed ? 22 * Math.sign(Math.sin(a * 80)) : 0);
    return 90 + 130 / (1 + Math.exp((r - edge) / 3));
  });
  const smooth = M.fray(disc(false)), frayed = M.fray(disc(true));
  assert.ok(smooth > 0.9 && smooth < 1.2, `smooth ${smooth}`);
  assert.ok(frayed > 2, `frayed ${frayed}`);
  // No bright form at all: no outline, 0.
  assert.equal(M.fray(pic(W, H, () => 100)), 0);
});

test('darkPieces counts whole silhouettes and skips the edge and small specks', () => {
  // Two 5 by 5 squares meet at a corner. Four more touch the crop.
  const squares = [[8, 8], [13, 13], [1, 8], [22, 8], [8, 1], [8, 22]];
  const clouds = pic(28, 28, (x, y) => {
    if (x === 20 && y === 18) return 20;
    return squares.some(([a, b]) => x >= a && x < a + 5 && y >= b && y < b + 5) ? 110 : 220;
  });
  const region = [1 / 28, 1 / 28, 26 / 28, 26 / 28];
  assert.equal(M.darkPieces(clouds), 6);
  assert.equal(M.darkPieces(clouds, { region }), 2);
  assert.equal(M.darkPieces(clouds, { region, area: 1 }), 3);
  assert.equal(M.darkPieces(clouds, { region, t: 109 }), 0);
  assert.equal(M.darkPieces(pic(16, 16, () => 90)), 0);
});

test('outlineWidth: a disc with a hard edge scores under 1, one with a ramp of 12 px half of that, a faint one 0', () => {
  const W = 160, H = 120, disc = (wide, top = 200) => pic(W, H, (x, y) => {
    const d = 35 - Math.hypot(x - W / 2, y - H / 2);
    return 60 + (top - 60) * Math.min(1, Math.max(0, d / wide + 0.5));
  });
  const hard = M.outlineWidth(disc(1)), soft = M.outlineWidth(disc(12));
  assert.ok(hard < 1, `hard: ${hard}`);
  // (Counted in steps along the pixels' sides the half-way line of a disc is 4 / pi times its own length.)
  assert.ok(Math.abs(soft - 6 * Math.PI / 4) < 0.7, `soft: ${soft}`);
  assert.equal(M.outlineWidth(disc(12, 90)), 0);
});

// A sea for the foam measures: dark blue water (lighter towards the top, as with distance) and ellipses of foam.
// Each piece: [x, y, half-length, half-width, angle in degrees, level or [r, g, b]].
function sea(pieces, w = 320, h = 200) {
  return pic(w, h, (x, y) => {
    for (const [px, py, a, b, deg, v] of pieces) {
      const t = deg * Math.PI / 180, u = (x - px) * Math.cos(t) + (y - py) * Math.sin(t), q = -(x - px) * Math.sin(t) + (y - py) * Math.cos(t);
      if ((u / a) ** 2 + (q / b) ** 2 < 1) return v;
    }
    return [20, 40 + (h - y) / 10, 110];
  });
}
const grid = (f) => { const out = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) out.push(f(30 + 52 * i, 25 + 48 * j, j * 6 + i)); return out; };

test('foamCover: the share of the picture over 2.2 times the water, in %', () => {
  const img = sea(grid((x, y) => [x, y, 6, 6, 0, 250]));
  const want = 100 * 24 * Math.PI * 36 / (320 * 200);
  assert.ok(Math.abs(M.foamCover(img) - want) < 0.3, `${M.foamCover(img)} against ${want}`);
  assert.equal(M.foamCover(sea([])), 0);
});

test('foamBig, foamLight: the size of the pieces that hold half the foam, and the foam\'s light over the water\'s', () => {
  const equal = sea(grid((x, y) => [x, y, 6, 6, 0, 250]));
  const mixed = sea(grid((x, y, i) => [x, y, i % 8 === 0 ? 16 : 2, i % 8 === 0 ? 12 : 2, 0, 250]));
  assert.ok(Math.abs(M.foamBig(equal) - Math.PI * 36) < 8, `equal ${M.foamBig(equal)}`);
  assert.ok(Math.abs(M.foamBig(mixed) - Math.PI * 16 * 12) < 30, `mixed ${M.foamBig(mixed)}`);   // the three large ones hold most of it
  assert.equal(M.foamBig(sea([])), 0);
  // The same foam spread over four times the pixels at a quarter of its light over the water: the same light, more cover.
  const lin = (v) => (v / 255) ** 2.2, water = 0.2126 * lin(20) + 0.7152 * lin(50) + 0.0722 * lin(110);
  const thin = sea(grid((x, y) => [x, y, 12, 12, 0, [20, 50, 110].map((v) => 255 * (lin(v) + 0.25 * (lin(250) - water)) ** (1 / 2.2))]));
  assert.ok(Math.abs(M.foamLight(thin) / M.foamLight(equal) - 1) < 0.15, `${M.foamLight(thin)} against ${M.foamLight(equal)}`);
  assert.ok(M.foamCover(thin) > 3 * M.foamCover(equal));
});

test('foamWays, foamLong: pieces drawn out one way score 1, every way near 0', () => {
  const one = sea(grid((x, y) => [x, y, 15, 5, 20, 250]));
  const every = sea(grid((x, y, i) => [x, y, 15, 5, i * 37, 250]));
  const round = sea(grid((x, y) => [x, y, 7, 7, 0, 250]));
  assert.ok(M.foamWays(one) > 0.95, `one ${M.foamWays(one)}`);
  assert.ok(M.foamWays(every) < 0.3, `every ${M.foamWays(every)}`);
  assert.equal(M.foamWays(round), 0);                // none drawn out: nothing to agree
  assert.ok(Math.abs(M.foamLong(one) - 3) < 0.3, `long ${M.foamLong(one)}`);
  assert.ok(M.foamLong(round) < 1.15, `round ${M.foamLong(round)}`);
});

test('foamWind separates faint streaks along the wind from bright crests across it', () => {
  const mixed = sea(grid((x, y, i) => i % 2 ? [x, y, 15, 5, 20, 100] : [x, y, 15, 5, 110, 250]));
  assert.ok(Math.abs(M.foamWind(mixed, { wind: 20 })) < 0.05);
  assert.ok(M.foamWind(mixed, { wind: 20, ceiling: 8 }) > 0.95);
  assert.ok(M.foamWind(mixed, { wind: 200, ceiling: 8 }) > 0.95);
  assert.ok(M.foamWind(mixed, { wind: 20, k: 16 }) < -0.95);
  assert.equal(M.foamWind(mixed, { wind: 20, area: 300 }), 0);
  assert.equal(M.foamWind(sea([]), { wind: 20 }), 0);
});

test('foamRepeat: foam that stands again one tile on scores high at that shift, scattered foam near 0', () => {
  // Pieces at places drawn by lot in a tile of 80 px, the tile laid four times along the rows; and the same count of pieces all over.
  const rnd = (i) => { let n = Math.imul(i + 1, 374761393); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const tile = Array.from({ length: 6 }, (_, i) => [8 + 64 * rnd(2 * i), 10 + 180 * rnd(2 * i + 1)]);
  const tiled = sea([0, 1, 2, 3].flatMap((t) => tile.map(([x, y]) => [x + 80 * t, y, 4, 3, 0, 250])));
  const scattered = sea(Array.from({ length: 24 }, (_, i) => [8 + 304 * rnd(100 + 2 * i), 10 + 180 * rnd(101 + 2 * i), 4, 3, 0, 250]));
  assert.ok(M.foamRepeat(tiled, { shift: 80 }) > 0.9, `tiled ${M.foamRepeat(tiled, { shift: 80 })}`);
  assert.ok(Math.abs(M.foamRepeat(tiled, { shift: 37 })) < 0.2, `tiled, another shift ${M.foamRepeat(tiled, { shift: 37 })}`);
  assert.ok(Math.abs(M.foamRepeat(scattered, { shift: 80 })) < 0.2, `scattered ${M.foamRepeat(scattered, { shift: 80 })}`);
  assert.equal(M.foamRepeat(sea([]), { shift: 80 }), 0);
});

test('straightRun: two fields of noise cut along a straight line make a long run; one field, short runs', () => {
  const W2 = 640, H2 = 360, a = noise(3), b = noise(7);
  const deck = (n) => (x, y) => (n(x, y) > 0.5 ? 230 : 70);
  const one = pic(W2, H2, deck(a));
  const cut = pic(W2, H2, (x, y) => (x * 0.6 - y * 0.8 > 100 ? deck(a) : deck(b))(x, y));
  const r1 = M.straightRun(one), r2 = M.straightRun(cut);
  assert.ok(r1 < 120, `one field ${r1}`);
  assert.ok(r2 > 1.5 * r1, `cut ${r2} against ${r1}`);
});
