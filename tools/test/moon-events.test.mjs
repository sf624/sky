import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction, createContext, runInContext } from 'node:vm';
import { IMPORT, EXPORT, classicScripts } from '../lib/modules.mjs';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const markup = html.slice(0, html.indexOf('<script>'));
const scripts = classicScripts(html);
const js = new URL('../../js/', import.meta.url);

class Control extends EventTarget {
  #value = '';
  #attributes;
  options = [];
  style = {};
  dataset = {};
  classList = { contains: () => false };
  parentElement = { querySelector: () => new Control() };

  constructor(attributes = {}) {
    super();
    this.#attributes = attributes;
    this.type = attributes.type;
    this.min = attributes.min;
    this.max = attributes.max;
    this.step = attributes.step;
    this.defaultValue = attributes.value ?? '';
    if (attributes.value !== undefined) this.value = attributes.value;
  }

  hasAttribute(name) { return Object.hasOwn(this.#attributes, name); }
  setAttribute(name, value) { this.#attributes[name] = String(value); }
  get parentNode() { return this.parentElement; }
  get lastChild() { return this.options.at(-1); }
  append(node) { this.options.push(node); }
  querySelector() { return new Control(); }

  get value() { return this.#value; }
  set value(value) {
    this.assignedValue = String(value);
    this.#value = this.assignedValue;
    if (this.type === 'range') {
      // Range inputs sanitize programmatic assignments as well as user input.
      const min = Number(this.min), max = Number(this.max), step = Number(this.step);
      const steps = Math.round((Number(value) - min) / step);
      const clamped = Math.max(0, Math.min(steps, Math.floor((max - min) / step + 1e-9)));
      this.#value = String(Number((min + clamped * step).toPrecision(15)));
    }
  }
}

function pageControls() {
  const controls = new Map();
  for (const [, id] of markup.matchAll(/\sid="([^"]+)"/g)) controls.set(id, new Control());
  for (const [, attributes] of markup.matchAll(/<input\b([^>]*)>/g)) {
    const input = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)]
      .map(([, name, value]) => [name, value]));
    if (input.id) controls.set(input.id, new Control(input));
  }
  for (const [, id, body] of markup.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const select = controls.get(id);
    let selected;
    for (const [, value, attributes] of body.matchAll(/<option\b[^>]*\bvalue="([^"]+)"([^>]*)>/g)) {
      select.append({ value });
      if (/\bselected\b/.test(attributes)) selected = value;
    }
    select.value = selected ?? select.options[0]?.value ?? '';
  }
  return controls;
}

function loadModules(context) {
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file);
    const url = new URL(file, js);
    const bindings = {};
    // Keep each module in its own scope. Getters preserve live imports such as YEAR.
    const source = readFileSync(url, 'utf8').replace(IMPORT, (_, names, dependency) => {
      const imported = load(dependency);
      for (const name of names.split(',').map(name => name.trim())) {
        Object.defineProperty(bindings, name, { get: () => imported[name] });
      }
      return '';
    }).replace(EXPORT, (_, names) => {
      const getters = names.split(',').map(name => name.trim()).map(name => `get ${name}() { return ${name}; }`);
      return `return { ${getters.join(', ')} };`;
    }).replace(/\bimport\.meta\.url\b/g, JSON.stringify(url.href));
    const run = compileFunction(`'use strict'; ${source}`, [], {
      filename: `js/${file}`, parsingContext: context, contextExtensions: [bindings],
    });
    const exports = run();
    modules.set(file, exports);
    return exports;
  }
  return load;
}

function openView(search) {
  const controls = pageControls();
  const getElementById = id => controls.get(id);
  const frames = [];
  let now = 0;
  const context = createContext({
    location: { protocol: 'https:', search }, navigator: {}, localStorage: { getItem: () => null },
    document: Object.assign(new EventTarget(), {
      getElementById, createElement: () => new Control(), querySelector: () => new Control(),
      querySelectorAll: () => [], body: {}, documentElement: {},
    }),
    window: new EventTarget(), Event, URL, URLSearchParams,
    matchMedia: () => ({ matches: false }),
    ResizeObserver: class { observe() {} },
    requestAnimationFrame: callback => frames.push(callback),
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [2001, 0, 1, 12])); }
    },
  });
  for (const { text, line } of scripts) runInContext(text, context, { filename: 'index.html', lineOffset: line - 1 });

  // Start the view and enable the CPU frame callback without creating a renderer.
  const load = loadModules(context);
  load('startview.js');
  const { state } = load('state.js');
  const calendar = load('celestial.js');
  const loop = load('loop.js');
  loop.connectLoop({ fly: load('steering.js').fly, drawHud: load('hud.js').drawHud });
  loop.setLoaded(true);
  loop.kick();

  return {
    astronomy: load('astronomy.js'),
    frame() {
      assert.equal(frames.length, 1, 'expected one queued sky frame');
      frames.shift()(now += 16);
    },
    change(id, value, type) {
      const control = getElementById(id);
      control.value = value;
      control.dispatchEvent(new Event(type));
    },
    snapshot() {
      const { clock, day, time, moonAge } = state;
      const moon = getElementById('moon');
      assert.equal(getElementById('clock').value, clock);
      assert.equal(+getElementById('date').value, day);
      return { year: calendar.YEAR, day, clock, time, moonAge, maxDay: +getElementById('date').max,
        sliderAge: +moon.value, assignedAge: +moon.assignedValue };
    },
    moonDirection: () => Array.from(state.moon),
  };
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: expected ${expected}, got ${actual}`);
}

function assertClock(view, year, day, clock, time, maxDay) {
  assert.deepEqual([view.year, view.day, view.clock, view.maxDay], [year, day, clock, maxDay]);
  near(view.time, time, 'clock hours');
}

function expectedMoon(astronomy, hours) {
  // Fix the reference to 31 December 2024 at 135 E, independently of the event state.
  const [sun, sidereal] = astronomy.sunAndSidereal(2024, 366, hours, 135);
  return astronomy.moonOnSky(2024, 366, hours, 35 * (Math.PI / 180), sidereal, sun);
}

test('date and clock events keep and replace the moon age at the right times', () => {
  const dateOnly = openView('?year=2000&date=60').snapshot();
  assertClock(dateOnly, 2000, 60, 'solar', 15, 366);
  near(dateOnly.assignedAge, 23.834412, 'date-derived age on 29 February');
  assert.equal(dateOnly.moonAge, 24);

  const explicit = openView('?year=2000&date=60&moon=12.25');
  const dateAndMoon = explicit.snapshot();
  assertClock(dateAndMoon, 2000, 60, 'solar', 15, 366);
  assert.equal(dateAndMoon.sliderAge, 12.5);
  assert.equal(dateAndMoon.moonAge, 12.25);
  explicit.change('date', 61, 'input');
  const march = explicit.snapshot();
  assertClock(march, 2000, 61, 'solar', 15, 366);
  near(march.assignedAge, 24.834412, 'date listener sets the slider before read');
  assert.equal(march.moonAge, 25);

  const solar = openView('?year=2025&date=1&time=3&lon=135&moon=12.25');
  solar.frame();
  const solarStart = solar.snapshot();
  assertClock(solarStart, 2025, 1, 'solar', 3, 365);
  assert.equal(solarStart.moonAge, 12.25);

  const utcHours = solar.astronomy.onClock('utc', 2025, 1, 3, 135)[2];
  assert.ok(Math.abs(utcHours - 18) < 0.1, `UTC hours: ${utcHours}`);
  solar.change('clock', 'utc', 'change');
  const toUtc = solar.snapshot();
  assertClock(toUtc, 2024, 366, 'utc', utcHours, 366);
  assert.equal(toUtc.moonAge, 12.25);
  assert.equal(toUtc.assignedAge, 12.25);

  solar.frame();
  const utcFrame = solar.snapshot();
  const utcMoonDirection = solar.moonDirection();
  const utcMoon = expectedMoon(solar.astronomy, utcHours);
  assertClock(utcFrame, 2024, 366, 'utc', utcHours, 366);
  near(utcFrame.moonAge, utcMoon.age, 'UTC age at the converted instant');
  assert.ok(Math.abs(utcFrame.moonAge - 0.413308) > 0.2, 'UTC age must differ from the date age at 03:00 UTC');
  utcMoon.dir.forEach((axis, i) => near(utcMoonDirection[i], axis, `UTC moon direction ${i}`));

  const utc = openView('?year=2024&date=366&time=23&lon=135&clock=utc');
  utc.frame();
  const utcStart = utc.snapshot();
  const lateMoon = expectedMoon(utc.astronomy, 23);
  assertClock(utcStart, 2024, 366, 'utc', 23, 366);
  near(utcStart.moonAge, lateMoon.age, 'UTC age at startup');

  // Move the date away and back between frames so setClock has to refresh the UTC age itself.
  utc.change('date', 365, 'input');
  utc.change('date', 366, 'input');
  const pending = utc.snapshot();
  assertClock(pending, 2024, 366, 'utc', 23, 366);
  near(pending.assignedAge, 0.413308, 'UTC date listener before the next frame');
  assert.equal(pending.moonAge, 0.5);

  const solarHours = utc.astronomy.onClock('solar', 2024, 366, 23, 135)[2];
  assert.ok(Math.abs(solarHours - 8) < 0.1, `solar hours: ${solarHours}`);
  utc.change('clock', 'solar', 'change');
  const toSolar = utc.snapshot();
  assertClock(toSolar, 2025, 1, 'solar', solarHours, 365);
  near(toSolar.moonAge, lateMoon.age, 'UTC age carried to the solar clock');
  near(toSolar.assignedAge, lateMoon.age, 'UTC age sent to the solar slider');
  utc.frame();
  const solarFrame = utc.snapshot();
  near(solarFrame.moonAge, lateMoon.age, 'solar frame keeps the carried age');

  utc.change('date', 2, 'input');
  const january = utc.snapshot();
  assertClock(january, 2025, 2, 'solar', solarHours, 365);
  near(january.assignedAge, 2.413308, '2 January 2025 uses the new year');
  assert.equal(january.moonAge, 2.5);
  utc.frame();
  assert.equal(utc.snapshot().moonAge, 2.5);

  const evidence = { dateOnly, dateAndMoon, march, solarStart, toUtc, utcFrame, utcMoonDirection,
    utcStart, pending, toSolar, solarFrame, january };
  const line = `MOON ${JSON.stringify(evidence)}`;
  assert.ok(line.length < 2500, 'moon evidence must fit on one compact line');
  console.log(line);
});
