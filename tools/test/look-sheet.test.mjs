// The memory used for a comparison used to grow with the widest sweep times every row.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import { sheetViews } from '../lib/look.mjs';
import { sheet, scale } from '../lib/sheet.mjs';

const size = { w: 1280, h: 720 };
const picture = (w, h, v) => ({ w, h, rgb: new Uint8Array(w * h * 3).fill(v) });
const pixel = (s, x, y) => s.rgb[3 * (s.w * y + x)];

test('look sheet: compare the same value, share a still only at the same size, keep every label', () => {
  const a = { name: 'first', q: 'alt=3', sweep: { param: 'time', values: [12, 13] } };
  const b = { name: 'next', q: 'alt=3', sweep: { param: 'time', values: [13, 14] } };
  const c = { name: 'wide', q: 'alt=3&time=13', size: '1600x900' };
  const d = { name: 'also', q: 'alt=3&time=13&speed=0' };
  const rows = sheetViews([a, b, c, d], size, 'after', 'before');
  assert.deepEqual(rows.map(r => r.images), ['first@12', 'first@13', 'next@14', 'wide'].map(n => ['before', 'after'].map(dir => path.join(dir, n + '.png'))));
  assert.match(rows[1].label, /first.*time 13.*next.*time 13.*also/);
  assert.match(rows[3].label, /1600x900/);
  assert.deepEqual(sheetViews([c], size, 'one')[0].images, [path.join('one', 'wide.png')]);
});

test('look sheet: lay out a whole registry without padding every view to the widest sweep', () => {
  const list = Array.from({ length: 220 }, (_, i) => ({ name: 'low-clouds-' + i, q: 'yaw=' + i }));
  for (let i = 0; i < 10; i++) list[i].sweep = { param: 'time', values: Array.from({ length: 17 }, (_, k) => 16 + k / 10) };
  const rows = sheetViews(list, size, 'page', 'base');
  assert.equal(rows.length, 380);
  const reads = [], dark = picture(16, 9, 12), bright = picture(16, 9, 211);
  const image = sheet(rows, { sides: ['base main', 'page change'], read(file) {
    reads.push(file);
    return path.dirname(file) === 'base' ? dark : bright;
  } });
  assert.deepEqual(reads, rows.flatMap(r => r.images));
  assert.ok(image.rgb.byteLength <= 192 * 1024 * 1024, String(image.rgb.byteLength));
  assert.ok(Math.max(image.w, image.h) < 16000);
  // Both halves of the last comparison are present.
  const last = image.rgb.subarray(-image.w * 3 * 20);
  assert.ok(last.includes(12) && last.includes(211));
});

test('look sheet: centre a portrait beside a landscape, keeping the shape of both', () => {
  const a = picture(20, 40, 12), b = picture(40, 20, 211);
  const s = sheet([{ label: 'pair', images: [a, b], w: 20, h: 40 }], { cell: 40, gap: 2, head: 18 });
  assert.equal(s.w, 86);
  assert.equal(s.h, 62);
  assert.deepEqual([pixel(s, 11, 21), pixel(s, 12, 21), pixel(s, 31, 59), pixel(s, 32, 59)], [34, 12, 12, 34]);
  assert.deepEqual([pixel(s, 45, 29), pixel(s, 45, 30), pixel(s, 83, 49), pixel(s, 45, 50)], [34, 211, 211, 34]);
});

test('look sheet: wrap both view names and side labels before the picture', () => {
  const image = picture(4, 4, 55);
  const s = sheet([{ label: 'abcdefg', images: [image] }], { sides: ['main'], cell: 36, gap: 2 });
  assert.equal(s.h, 2 + 18 * (3 + 2) + 36 + 2);
  for (let i = 0; i < 5; i++) {
    const line = s.rgb.subarray((2 + 18 * i) * s.w * 3, (2 + 18 * (i + 1)) * s.w * 3);
    assert.ok(line.includes(235) && !line.includes(55));
  }
  assert.equal(pixel(s, 2, 92), 55);
});

test('look sheet: a narrow column stays in its box and includes its last pixel', () => {
  const image = picture(1, 125, 0);
  image.rgb.fill(250, -3);
  const small = scale(image, 25, 25);
  assert.deepEqual([small.w, small.h, pixel(small, 0, 24)], [1, 25, 50]);
});
