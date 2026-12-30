// The height read below the eye must match the GPU's grid during flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { state } from '../../js/state.js';
import { ALT_MIN } from '../../js/constants.js';
import { COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS, groundHeight, sampleRelief } from '../../js/relief.js';

const index = JSON.parse(fs.readFileSync(new URL('../../land/tiles.json', import.meta.url)));
const levels = [...index.levels, ...index.relief];
const size = index.size;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

test('the surface has two grids registered to the colour map and local fixtures for Mount Fuji', () => {
  assert.deepEqual([index.size, index.border], [1112, 16]);
  assert.deepEqual(index.relief.map(l => [l.deg, l.per, l.cols, l.rows]), [[90, 12, 4, 2], [9, 120, 40, 20]]);
  assert.equal(levels[1].deg, 2 * levels[4].deg);
  assert.deepEqual([COLOUR_LAYERS, GLOBAL, RELIEF_LAYERS], [40, 8, 12]);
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
  const land = { slots: new Float32Array(4 * 52).fill(-1), heights: [], levels, size };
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
  const land = { slots: new Float32Array(4 * 52).fill(-1), heights: [], levels, size };
  for (const [layer, y, py, j] of [[48, 0, 0, 16], [50, 19, 180, 1095]]) {
    const a = land.heights[layer] = new Uint8Array(size * size);
    land.slots.set([0, y, 1, 1], layer * 4);
    land.slots.set([39, y, 1, 1], (layer + 1) * 4);
    a[16 + size * j] = 255;
    near(groundHeight(land, 0, py), 9 / 4);
  }
});

test('the two sides of a loading edge agree, also when the diagonal has not arrived', () => {
  const land = { slots: new Float32Array(4 * 52).fill(-1), heights: [], levels, size };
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
