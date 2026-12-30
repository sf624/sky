import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { climate, loadClimate, monthAt, weatherOrigin, WEATHER_BYTES } from '../../js/climate.js';

const file = new URL('../../land/weather-v1.bin', import.meta.url);
const data = readFileSync(file);
const grid = 192 * 97;
const delta = (a, b) => Math.abs(a - b - Math.round(a - b));

test('the monthly map and the terrain agree on the poles and the order of latitudes and longitudes', () => {
  assert.equal(data.length, WEATHER_BYTES);
  const mean = (m, lat, lon) => data[m * grid + Math.round((90 - lat) / 1.875) * 192 + Math.round((lon + 360) % 360 / 1.875) % 192];
  const ground = (lat, lon) => {
    const i = 12 * grid + 2 * (720 * Math.floor((90 - lat) * 2) + Math.floor((lon + 180) * 2));
    return [data[i] / 255, 9 * (data[i + 1] / 255) ** 2];
  };
  for (const y of [0, 96]) {
    for (let m = 0; m < 12; m++) {
      const start = m * grid + y * 192;
      assert.equal(new Set(data.subarray(start, start + 192)).size, 1);
    }
    const lat = y ? -89.9 : 89.9;
    for (let j = 1; j < 720; j++) assert.deepEqual(ground(lat, -180 + j / 2), ground(lat, -180));
  }
  // July and January differ strongly on the plateau. The Sahara is dry in July.
  assert.ok(mean(6, 31, 87) > mean(0, 31, 87) + 55);
  assert.ok(mean(6, 24, 12) < 50);
  assert.ok(mean(6, 26, -145) > 95);
  assert.ok(ground(31, 87)[1] > 4);
  assert.ok(ground(24, 12)[0] > 0.95);
  assert.deepEqual(ground(26, -145), [0, 0]);
});

test('cloud maps interpolate between calendar month centres, including leap years and the December wrap', () => {
  for (const year of [2024, 2025]) {
    for (let m = 0; m < 12; m++) {
      const day = (Date.UTC(year, m, 1) + Date.UTC(year, m + 1, 1) - 2 * Date.UTC(year, 0, 1)) / (2 * 864e5);
      const z = monthAt(year, Math.floor(day) + 1, 24 * (day % 1));
      assert.ok(delta(z, (m + 0.5) / 12) < 1e-10);
    }
    const end = year === 2024 ? 366 : 365;
    assert.ok(delta(monthAt(year, end, 23.99), monthAt(year + 1, 1, 0)) < 2e-6);
    assert.ok(delta(monthAt(year, 16, 12), monthAt(year, 17, 12)) > 0.002);
  }
});

test('the small field joins at both poles and at the date line', () => {
  const km = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const lat of [-90, -55, 0, 55, 90]) {
    assert.ok(km(weatherOrigin(lat, 180), weatherOrigin(lat, -180)) < 1e-8);
    assert.ok(km(weatherOrigin(lat, 179.9999), weatherOrigin(lat, -179.9999)) < 0.005);
  }
  for (const lat of [-90, 90]) assert.ok(km(weatherOrigin(lat, -78), weatherOrigin(lat, 37)) < 1e-8);
  assert.ok(km(weatherOrigin(24, 12), weatherOrigin(35, 137)) > 100);
});

test('a missing or partial map leaves the fallback in place and a later choice can retry', async t => {
  t.mock.method(console, 'warn', () => {});
  for (const get of [() => new Response('', { status: 503 }), () => new Response(data.subarray(0, -1)),
    () => { throw new TypeError('offline'); }]) {
    await loadClimate(get);
    assert.equal(climate.data, null);
    assert.equal(climate.failed, true);
    assert.equal(climate.pending, null);
  }
  let reads = 0;
  const get = url => {
    assert.equal(url.href, file.href);
    reads++;
    return new Response(data);
  };
  await Promise.all([loadClimate(get), loadClimate(get)]);
  assert.equal(reads, 1);
  assert.equal(climate.failed, false);
  assert.deepEqual(Buffer.from(climate.data), data);
});
