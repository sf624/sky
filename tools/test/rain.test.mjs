// Weather choices with the page's own URL reader and layer settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WEATHER_KM } from '../../js/constants.js';
import { state, setLow, setMid, MID_RANGE, midUniform } from '../../js/state.js';
import { weatherOrigin } from '../../js/climate.js';
import { exposureFor } from '../../js/exposure.js';
import { PAGE, pageText } from '../ref/air.mjs';

const source = pageText(PAGE);
const part = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return source.slice(a, b);
};
const table = part('const WEATHERS = [', '\n];') + '\n];\n';
const controls = part('const WEATHER_SLIDERS =', '  // The drawing limit of the hero:');
const first = structuredClone(state);

function open(search) {
  Object.assign(state, structuredClone(first));
  const inputs = ['cloud', 'mid', 'cirrus', 'haze', 'wind'];
  const read = id => { state[id] = +elements[id].value; };
  const elements = {};
  for (const id of [...inputs, 'weather', 'weatherOut', 'roll', 'weatherGuide']) {
    elements[id] = { value: state[id], defaultValue: state[id], lastChild: {}, parentElement: {}, dataset: {},
      addEventListener(name, f) { this[name] = f; } };
  }
  const location = { search, hash: '#sky' };
  const env = {
    WEATHER_KM, MID_RANGE, setLow, setMid, state, location, params: new URLSearchParams(search),
    LAND_ON: new URLSearchParams(search).get('land') === '1', weatherOrigin,
    climate: { data: true, pending: Promise.resolve() },
    sliders: Object.fromEntries(inputs.map(id => [id, {}])), read, haze: elements.haze, wind: elements.wind,
    document: { getElementById: id => elements[id] }, TEXT: { en: { weatherRandom: 'random' } }, LANG: 'en',
    history: { replaceState(_, title, url) { location.search = url; } },
    wrap: x => x, bigWrap: x => x, showLabels() {}, update() {},
  };
  const run = new Function(...Object.keys(env), table + controls + 'showWeather(); return { drawWeather, weatherAt };');
  const weather = run(...Object.values(env));
  inputs.forEach(read);
  return { ...elements, ...weather, location, select(value) { elements.weather.value = value; elements.weather.change(); } };
}

test('Rain clouds works from the list, its address and the layer values alone', () => {
  const a = open('?weather=overcast');
  a.select('rain');
  assert.equal(a.location.search, '?weather=rain#sky');
  const expected = { ...first.low, wet: 1, form: 1, depth: 0.77, smooth: 0.85 };
  assert.deepEqual(state.low, expected);
  assert.deepEqual(midUniform(), [0.7, 1, 2.095, 1.25]);
  assert.equal(state.midLayer.rolls, 0);
  assert.equal(open('?weather=rain').weather.value, 'rain');
  assert.deepEqual(state.low, expected);
  const copy = '?cloud=1&mid=0.7&cirrus=0&haze=0.75&wind=6&low.wet=1&low.form=1&low.depth=0.77&low.smooth=0.85&midbase=2.095&middepth=1.25&midform=1&midrolls=0';
  assert.equal(open(copy).weather.value, 'rain');
  assert.equal(open(copy.replace('low.wet=1', 'low.wet=0')).weather.value, 'custom');
});

test('explicit layers win at load and the next choice clears them from both the page and its address', () => {
  const ui = open('?weather=rain&low.wet=0.2&low.base=1&middepth=0.5&mid=0.4&at=5,2&time=6');
  assert.equal(ui.weather.value, 'custom');
  assert.equal(state.low.wet, 0.2);
  assert.equal(state.low.towers, 0);
  assert.equal(state.midLayer.depth, 0.5);
  ui.select('overcast');
  assert.deepEqual(state.low, first.low);
  assert.deepEqual(state.midLayer, first.midLayer);
  assert.equal(state.mid, 0);
  assert.equal(ui.location.search, '?weather=overcast&time=6#sky');
  ui.select('rain');
  ui.cloud.value = '0.8';
  ui.cloud.input();
  assert.equal(ui.weather.value, 'custom');
  ui.cloud.value = '1';
  ui.cloud.input();
  assert.equal(ui.weather.value, 'rain');
});

test('an existing seed still draws the same sky and never inherits a wet layer', () => {
  const ui = open('?weather=random&seed=1234');
  assert.equal(ui.weatherOut.textContent, 'random');
  assert.deepEqual([ui.weather.value, ui.weatherAt], ['fair', [18, 32]]);
  ui.select('rain');
  ui.roll.click();
  assert.notEqual(ui.weather.value, 'rain');
  assert.deepEqual(state.low, first.low);
});

test('land chooses seasonal clouds unless a link already sets the weather', () => {
  const ui = open('?land=1');
  assert.equal(ui.weather.value, 'local');
  assert.equal(ui.weatherGuide.dataset.t, 'weatherGuide');
  assert.equal(ui.mid.parentElement.hidden, true);
  state.localLow = 0.1;
  ui.select('rain');
  assert.equal(state.localLow, null);
  assert.equal(ui.weatherGuide.hidden, true);
  assert.equal(ui.mid.parentElement.hidden, false);
  assert.equal(state.low.wet, 1);
  ui.select('local');
  assert.equal(state.low.wet, 0);
  assert.match(ui.location.search, /weather=local/);
  assert.deepEqual(state.place, weatherOrigin(state.lat, state.lon));
  assert.equal(open('?land=1&weather=local&at=0,2&haze=0.5&wind=3').weather.value, 'local');
  for (const q of ['cloud=0', 'cirrus=0', 'mid=0', 'midbase=3', 'low.wet=1']) {
    for (const prefix of ['?land=1&', '?land=1&weather=local&']) assert.notEqual(open(prefix + q).weather.value, 'local', q);
  }
  for (const q of ['at=1,2', 'seed=9', 'weather=clear', 'wind=6', 'haze=0.5']) {
    assert.notEqual(open('?land=1&' + q).weather.value, 'local', q);
  }
  assert.notEqual(open('?weather=local').weather.value, 'local');
  assert.deepEqual(open('?land=1&weather=random&seed=1234').weatherAt, [18, 32]);
});

test('daylight through a wet sheet lifts mist but leaves bright gaps, high views and night alone', () => {
  Object.assign(state, structuredClone(first), { cloud: 1, mid: 0.7, haze: 0.75, sunOn: 1 });
  setLow({ form: 1, smooth: 0.85, depth: 0.77 });
  const dark = new Float64Array(256).fill(-3.3), zero = new Float64Array(256);
  const gap = dark.slice().fill(2, 180);
  function target(wet, alt = 0.3, elev = 22, levels = dark) {
    setLow({ wet });
    state.alt = alt;
    state.elev = elev;
    return exposureFor(levels, zero, zero);
  }
  assert.ok(target(1) - target(0) > 1);
  assert.ok(target(0) < target(0.5) && target(0.5) < target(1));
  assert.ok(target(1, 1.4) > target(0, 1.4) && target(1, 1.4) < target(1));
  for (const args of [[3], [400], [0.3, 1], [0.3, -12], [0.3, 22, gap]]) {
    assert.equal(target(1, ...args), target(0, ...args));
  }
  state.cloud = 0.4;
  assert.equal(target(1), target(0));
});
