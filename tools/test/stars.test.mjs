// Unit tests of the star catalogue (data/stars.bin, step 7 of #4; data/stars.md gives its layout) and of the texture
// that buildStars (js/stars.js) makes from it. In a file of its own: buildStars fills the module's texture, which
// pure-modules.test.mjs checks is empty before. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageStars } from '../ref/air.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const bin = new Uint8Array(fs.readFileSync(path.join(ROOT, 'data', 'stars.bin')));
const N = bin.length / 6;
// A record as the page reads it: right ascension and declination in degrees, V, B-V.
const u16 = (i) => bin[i] | bin[i + 1] << 8;
const star = (k) => ({ ra: u16(6 * k) / 65536 * 360, dec: u16(6 * k + 2) / 65535 * 180 - 90, v: bin[6 * k + 4] / 255 * 8 - 1.5, bv: bin[6 * k + 5] / 255 * 2.5 - 0.5 });

test('data/stars.bin: records of 6 bytes, 8873 stars, brightest first, to magnitude 6.5', () => {
  assert.equal(bin.length % 6, 0);
  assert.equal(N, 8873);
  for (let k = 1; k < N; k++) assert.ok(bin[6 * k + 4] >= bin[6 * k - 2], `star ${k} is brighter than star ${k - 1}`);
  assert.equal(star(N - 1).v, 6.5);
});

test('Sirius first, Canopus second, each in its place', () => {
  // Sirius: RA 6h 45m 08.9s (101.287 degrees), Dec -16 deg 42' 58" (-16.716), V -1.46, B-V 0.00. Canopus: RA 6h 23m 57.1s
  // (95.988), Dec -52 deg 41' 45" (-52.696), V -0.74, B-V 0.15. Within a step of each field.
  for (const [k, want] of [[0, { ra: 101.287, dec: -16.716, v: -1.46, bv: 0 }], [1, { ra: 95.988, dec: -52.696, v: -0.74, bv: 0.15 }]]) {
    const got = star(k);
    assert.ok(Math.abs(got.ra - want.ra) < 360 / 65536 + 1e-3, `ra ${got.ra}`);
    assert.ok(Math.abs(got.dec - want.dec) < 180 / 65535 + 1e-3, `dec ${got.dec}`);
    assert.ok(Math.abs(got.v - want.v) < 8 / 255, `V ${got.v}`);
    assert.ok(Math.abs(got.bv - want.bv) < 2.5 / 255, `B-V ${got.bv}`);
  }
});

test('the texture: no cell over SLOTS stars, each cell filled from its first slot, brightest first; the stars a full cell drops are faint', async () => {
  const S = await import('../../js/stars.js');
  const { GRID, SLOTS, starData } = S;
  let steps = 0;
  for (const _ of S.buildStars(bin)) steps++;
  assert.equal(steps, Math.floor(N / 100)); // a slice every 100 stars
  const RAD = Math.PI / 180, held = new Set();
  let used = 0, full = 0;
  for (let cell = 0; cell < GRID * GRID; cell++) {
    let n = 0, last = Infinity;
    for (let s = 0; s < SLOTS; s++) {
      const o = (cell * SLOTS + s) * 4, w = starData[o + 3];
      if (w === -1) { assert.ok(starData.subarray(o, (cell + 1) * SLOTS * 4).every((x) => x === -1), `cell ${cell}: a gap`); break; }
      const lf = w - Math.floor(w); // the brightness as drawn; the colour is the whole part
      assert.ok(lf <= last + 1e-5, `cell ${cell}: slot ${s} brighter than the one before`);
      last = lf;
      n++;
      held.add(`${cell} ${starData[o]} ${starData[o + 1]} ${starData[o + 2]}`);
    }
    used += n;
    if (n === SLOTS) full++;
  }
  assert.equal(used, 16792);
  assert.equal(full, 33);
  // Sirius, the brightest, first in the cell of its direction: the direction, its colour (B-V 0.00: the whole part
  // of the fourth float, (tilt + 4) / 8 * 63 rounded) and its brightness as drawn (V -1.47: the fraction).
  const sirius = [Math.cos(-16.7173 * RAD) * Math.cos(101.2885 * RAD), Math.cos(-16.7173 * RAD) * Math.sin(101.2885 * RAD), Math.sin(-16.7173 * RAD)];
  const home = [...Array(GRID * GRID).keys()].find((c) => sirius.every((q, j) => Math.abs(starData[c * SLOTS * 4 + j] - q) < 1e-4));
  assert.ok(home !== undefined, 'Sirius is in no cell');
  const w = starData[home * SLOTS * 4 + 3];
  assert.equal(Math.floor(w), 18);
  assert.ok(Math.abs(w - 18 - 0.4 * 0.7 * (6.5 + 1.4686) * Math.LN10 / Math.log(400)) < 1e-3, `Sirius ${w}`);
  // Every star in the cell of its own direction, but for some faint ones in full cells.
  const cellOf = (v) => {
    const n = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]), px = v[0] / n, py = v[1] / n;
    const ux = v[2] >= 0 ? px : (1 - Math.abs(py)) * (px >= 0 ? 1 : -1), uy = v[2] >= 0 ? py : (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
    const q = (u) => Math.min(GRID - 1, Math.max(0, Math.floor((u * 0.5 + 0.5) * GRID)));
    return q(uy) * GRID + q(ux);
  };
  const dropped = [];
  for (let k = 0; k < N; k++) {
    // (The direction as buildStars works it out, to the last bit.)
    const ra = u16(6 * k) / 65536 * 2 * Math.PI, dec = (u16(6 * k + 2) / 65535 * 180 - 90) * RAD, { v } = star(k);
    const d = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    if (!held.has(`${cellOf(d)} ${d.map(Math.fround).join(' ')}`)) dropped.push(v);
  }
  assert.equal(dropped.length, 31);
  assert.ok(Math.min(...dropped) > 5.4, `a star of magnitude ${Math.min(...dropped)} dropped`);
});

test("pageStars: this page's star file; a page from before step 7 gives the same bytes from its block", () => {
  assert.deepEqual(pageStars(path.join(ROOT, 'index.html')), bin);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stars-'));
  try {
    const old = path.join(dir, 'index.html');
    fs.writeFileSync(old, `<p>x</p>\n<script id="stars" type="application/octet-stream">${Buffer.from(bin).toString('base64')}</script>\n`);
    assert.deepEqual(pageStars(old), bin);
    // A loader that names the star file: read from data/, and a block beside it is an error.
    fs.mkdirSync(path.join(dir, 'js'));
    fs.writeFileSync(path.join(dir, 'js', 'shaders.js'), "  const STARS = 'stars.bin';\nexport { STARS };\n");
    assert.throws(() => pageStars(old), /a stars block beside data\/stars\.bin/);
    fs.writeFileSync(old, '<p>x</p>\n');
    assert.throws(() => pageStars(old), /its star file data\/stars\.bin is not there/);
    fs.mkdirSync(path.join(dir, 'data'));
    fs.writeFileSync(path.join(dir, 'data', 'stars.bin'), Buffer.from(bin.subarray(0, 12)));
    assert.deepEqual(pageStars(old), bin.subarray(0, 12));
    // Neither.
    fs.rmSync(path.join(dir, 'js'), { recursive: true });
    assert.throws(() => pageStars(old), /no star catalogue/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
