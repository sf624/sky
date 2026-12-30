// The height read below the eye must match the GPU's grid during flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { state } from '../../js/state.js';
import { RG } from '../../js/atmosphere.js';
import { ALT_MIN } from '../../js/constants.js';
import { COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS, PATCH, nextPatch, refineRelief, groundHeight, sampleRelief, groundOrigin } from '../../js/relief.js';

const index = JSON.parse(fs.readFileSync(new URL('../../land/tiles.json', import.meta.url)));
const levels = [...index.levels, ...index.relief];
const size = index.size;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test('the whole km and phases survive a float upload at high longitude, at the seam and at both poles', () => {
  const error = (a, b, period) => Math.abs(a-b-period*Math.round((a-b)/period));
  for (const lat of [90, 77.5, 35.105772, 0.00001, 0, -59.71, -90]) {
    for (const lon of [180, 179.999999, -179.999999, -180, 136.2360882, -122.4]) {
      const a = lat * Math.PI/180, b = lon * Math.PI/180;
      const up = [Math.cos(a)*Math.cos(b), Math.cos(a)*Math.sin(b), Math.sin(a)];
      const { whole, part, cover, parcel } = groundOrigin(new Float64Array([0, 0, 0, ...up]), RG);
      assert.ok([...part, ...cover, ...parcel].every(Number.isFinite));
      for (let j = 0; j < 3; j++) {
        assert.ok(Number.isInteger(whole[j]));
        assert.ok(Math.abs(whole[j]+Math.fround(part[j])-up[j]*RG) < 1e-7);
      }
      assert.ok(Number.isInteger(cover[0]) && cover[0] >= 0 && cover[0] < 180);
      assert.ok(error(cover[0]+Math.fround(cover[2]), (lon+180)/2, 180) < 1e-7);
      assert.ok(Math.abs(cover[1]+Math.fround(cover[3])-(90-lat)/2) < 1e-7);
      for (const pole of [1, -1]) if (lat*pole >= -1) {
        const k = 1.57*RG / (3.456*(1+pole*up[2]));
        for (let j = 0; j < 2; j++) assert.ok(error(Math.fround(parcel[1-pole+j]), k*up[j], 1) < 1e-7);
      }
    }
  }
});

const emptyMap = () => ({
  slots: new Float32Array(4 * (COLOUR_LAYERS + RELIEF_LAYERS)).fill(-1),
  heights: [], since: [], want: [], levels, size
});

test('the surface has two source grids registered to the colour map and local fixtures for Mount Fuji', () => {
  assert.deepEqual([index.size, index.border], [1112, 16]);
  assert.deepEqual(index.relief.map(l => [l.deg, l.per, l.cols, l.rows]), [[90, 12, 4, 2], [9, 120, 40, 20]]);
  assert.equal(levels[1].deg, 2 * levels[4].deg);
  assert.deepEqual([COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS], [40, 8, 16]);
  for (const k of [3, 4]) {
    const keys = levels[k].land;
    assert.equal(new Set(keys).size, keys.length);
    if (k === 3) assert.deepEqual(fs.readdirSync(new URL('../../land/3/', import.meta.url)).sort(), keys.map(s => s + '.webp').sort());
    else {
      assert.equal(levels[k].base, 'https://sf624.github.io/sky-land/relief-v1/');
      assert.equal(keys.length, 570);
      for (const file of fs.readdirSync(new URL('../land/4/', import.meta.url))) assert.ok(keys.includes(file.replace(/\.webp$/, '')));
    }
  }
});

test('decode the four heights before interpolating across a pixel or a tile edge', () => {
  const data = new Uint8Array([0, 1, 128, 255]);
  near(sampleRelief(data, 2, 0, 0), 0);
  // A linear average of the codes instead would give about 1 km.
  near(sampleRelief(data, 2, 0.5, 0.5), (9 / (255 * 12.92) + 9 * ((128 / 255 + 0.055) / 1.055) ** 2.4 + 9) / 4);
  near(sampleRelief(data, 2, 0.25, 0), 9 / (255 * 12.92) * 0.25);
});

test('a stale, fading, missing or known-empty tile at the eye', () => {
  const land = emptyMap();
  const z = () => groundHeight(land, 183.5, 93.5);
  const tile = (layer, x, y, weight, kind, code) => {
    land.slots.set([x, y, weight, kind], layer * 4);
    land.heights[layer] = code === undefined ? null : new Uint8Array(size * size).fill(code);
  };
  near(z(), 0);
  tile(46, 2, 1, 0.5, 1, 255);
  near(z(), 4.5);
  tile(48, 18, 10, 1, 1, 255);
  near(z(), 4.5);
  tile(48, 20, 10, 0, -1);
  near(z(), 4.5);
  tile(48, 20, 10, 0.25, 1, 255);
  near(z(), 5.625);
  tile(48, 20, 10, 0.25, 0);
  near(z(), 3.375);
  tile(48, 20, 10, 1, 0);
  near(z(), 0);
});

test('at a corner the sample straddles the border and the first cell, also on the last row', () => {
  const land = emptyMap();
  for (const [layer, y, py, j] of [[48, 0, 0, 16], [50, 19, 180, 1095]]) {
    const a = land.heights[layer] = new Uint8Array(size * size);
    land.slots.set([0, y, 1, 1], layer * 4);
    land.slots.set([39, y, 1, 1], (layer + 1) * 4);
    a[16 + size * j] = 255;
    near(groundHeight(land, 0, py), 9 / 4);
  }
});

test('the two sides of a loading edge agree, also when the diagonal has not arrived', () => {
  const land = emptyMap();
  const high = new Uint8Array(size * size).fill(255);
  const at = (x, y, w) => {
    const layer = 48 + x % 2 + 2 * (y % 2);
    land.slots.set([x, y, w, 1], layer * 4);
    land.heights[layer] = high;
  };
  const z = (x, y) => groundHeight(land, x, y);
  at(29, 6, 1);
  near(z(270 - 1e-7, 62.5), 0);
  near(z(270, 62.5), 0);
  near(z(269.5, 62.5), 9);
  at(30, 6, 0.5);
  near(z(270 - 1e-7, 62.5), 4.5);
  near(z(270, 62.5), 4.5);
  at(29, 7, 1);
  const corner = expected => {
    for (const dx of [-1e-7, 1e-7]) for (const dy of [-1e-7, 1e-7]) near(z(270 + dx, 63 + dy), expected);
  };
  corner(0);
  at(30, 7, 1);
  corner(4.5);
  at(30, 6, 1);
  corner(9);
});

test('the altitude returns to the selection when the mountain drops away', () => {
  const old = state.selectedAlt;
  try {
    state.alt = 0.8;
    for (const h of [0, 0.5, 4.1, 8.5, 0.6, 0]) {
      state.terrain = h;
      near(state.alt, Math.max(0.8, h + ALT_MIN));
      near(state.selectedAlt, 0.8);
    }
  } finally {
    state.terrain = 0;
    state.alt = old;
  }
});

function reconstruct(codes, ix, iy) {
  const result = new Float32Array(size * size).fill(NaN);
  const job = refineRelief(codes, ix, iy, result, () => false);
  while (!job.next().done) { /* drain the slices */ }
  return result;
}

test('the nearest patch waits for its own source, skips level ground and cancels on a move', () => {
  const land = emptyMap();
  assert.deepEqual([PATCH.cols, PATCH.rows, PATCH.deg], [200, 100, 1.8]);
  const around = [[199, 49], [0, 49], [199, 50], [0, 50]];
  const pick = () => nextPatch(land, around, 199.95, 50.2, false);
  const codes = new Uint8Array(size * size).fill(180);
  // A parent in the right slot but from a previous view.
  land.slots.set([37, 10, 1, 1], 4 * 49);
  land.heights[49] = codes;
  assert.equal(pick(), undefined);
  land.slots[4 * 49] = 39;
  codes[100 * size + 1000] = 170;
  land.slots.set([0, 10, 1, 1], 4 * 48);
  land.heights[48] = new Uint8Array(size * size).fill(115);
  assert.equal(nextPatch(land, around, 0.48, 50.2, false), undefined);
  const { ix, iy, layer, key } = pick();
  assert.deepEqual([ix, iy, layer], [199, 50, 53]);
  assert.equal(land.slots[4 * 52 + 3], 0);
  const out = new Float32Array(size * size).fill(-1);
  const job = refineRelief(codes, ix, iy, out, () => land.want[layer] !== key);
  assert.equal(job.next().done, false);
  assert.equal(nextPatch(land, [[1, 50]], 1.2, 50.2, true), undefined);
  assert.equal(job.next().done, true);
  assert.equal(out.at(-1), -1);
  assert.equal(land.heights[layer], null);
});

test('the same landscape in both 32-pixel borders at the date line', () => {
  const tile = x0 => {
    const a = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      a[y * size + x] = 105 + ((x + x0) % 24) + (y % 15);
    return a;
  };
  const left = reconstruct(tile(39 * 1080), 199, 45);
  const right = reconstruct(tile(0), 0, 45);
  for (let y = 0; y < size; y++) {
    const p = y * size;
    assert.deepEqual(left.subarray(p + 1080, p + size), right.subarray(p, p + 32));
  }
  assert.ok(right.every(h => h > 0 && h < 9));
});

test('the foot of a cliff stays at the level of an elevated lake', () => {
  const a = new Uint8Array(size * size).fill(62);
  const lake = sampleRelief(a, size, 30, 30);
  for (let y = 0; y < size; y++) a.fill(135, y * size + 120, (y + 1) * size);
  const patch = reconstruct(a, 0, 40);
  assert.ok(patch.every(z => z >= lake && z <= 9));
  // A level area stays level. There is no extra roughness on the water.
  // x=528 is the last centre with a full cell of level water beyond it.
  for (let x = 0; x <= 528; x++) near(patch[85 * size + x], lake);
});

test('a reconstructed patch follows the tile and orbital fades without lifting the shore', () => {
  const land = emptyMap();
  const a = land.heights[48] = new Uint8Array(size * size).fill(255);
  land.slots.set([20, 10, 1, 1], 4 * 48);
  land.heights[52] = new Float32Array(size * size).fill(7);
  land.slots.set([100, 50, 0.5, 1], 4 * 52);
  const z = alt => groundHeight(land, 181, 91, alt);
  near(z(1), 8);
  near(z(160), 8.5);
  near(z(200), 9);
  land.slots[4 * 48 + 2] = 0.5;
  near(z(1), 4);
  land.slots[4 * 48 + 2] = 1;
  near(groundHeight(land, 181.8 - 8*1.8/1080, 91), 8.6875);
  near(groundHeight(land, 181.8, 91), 9);
  land.slots[4 * 52] = 102;
  near(z(1), 9);
  land.slots[4 * 52] = 100;
  a.fill(0);
  near(z(1), 0);
});
