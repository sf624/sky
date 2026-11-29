// Unit tests of the page's sound in the page (SkySound.attach), read out of index.html, on a fake Web Audio,
// a fake document and fake timers: when it plays, when it is hushed and suspended. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';

// The script block that defines SkySound.
const text = fs.readFileSync(PAGE, 'utf8');
const a = text.indexOf('const SkySound = (() => {'), b = text.indexOf('})();\n</script>', a);
assert.ok(a >= 0 && b > a, 'SkySound not found in ' + PAGE);
const SOURCE = text.slice(a, b + 5);

// An AudioParam that keeps what is scheduled on it.
function param(value = 0) {
  const p = { value, events: [] };
  for (const m of ['setValueAtTime', 'setTargetAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'cancelScheduledValues']) {
    p[m] = (...args) => { p.events.push([m, ...args]); return p; };
  }
  return p;
}
// Any audio node: its params come into being as they are read; connect() keeps the links.
function node(ctx) {
  const own = { connect(to) { ctx.links.push([proxy, to]); return to; }, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {} };
  const proxy = new Proxy(own, {
    get(t, k) {
      if (!(k in t) && typeof k === 'string') t[k] = param(k === 'gain' ? 1 : 0);
      return t[k];
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return proxy;
}
// The fake page: a document that may be hidden, window listeners, timers on a clock of our own, and AudioContexts.
function fakePage({ sound = 'airliner', active = true } = {}) {
  let now = 0;
  const timers = new Map();
  let next = 1;
  const contexts = [], listeners = {}, docListeners = {};
  class AudioContext {
    constructor() {
      Object.assign(this, { currentTime: 0, sampleRate: 8000, state: 'running', links: [], resumes: 0, suspends: 0 });
      this.destination = node(this);
      contexts.push(this);
    }
    resume() { this.resumes++; return Promise.resolve().then(() => { this.state = 'running'; if (this.onstatechange) this.onstatechange(); }); }
    suspend() { this.suspends++; this.state = 'suspended'; if (this.onstatechange) this.onstatechange(); return Promise.resolve(); }
    createBuffer(channels, length) { return { length, getChannelData: () => new Float32Array(length) }; }
    createPeriodicWave() { return {}; }
  }
  for (const m of ['Gain', 'BufferSource', 'BiquadFilter', 'Oscillator', 'StereoPanner', 'DynamicsCompressor', 'WaveShaper', 'Delay', 'ConstantSource', 'ChannelMerger', 'ChannelSplitter']) {
    AudioContext.prototype['create' + m] = function () { return node(this); };
  }
  const window = { AudioContext, addEventListener: (type, fn) => (listeners[type] ||= []).push(fn) };
  const document = { hidden: false, addEventListener: (type, fn) => (docListeners[type] ||= []).push(fn) };
  const navigator = { userActivation: { hasBeenActive: active } };
  const store = new Map();
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
  const setTimeout = (fn, ms) => { timers.set(next, { at: now + ms, fn }); return next++; };
  const setInterval = (fn, ms) => { timers.set(next, { at: now + ms, fn, every: ms }); return next++; };
  const clear = id => timers.delete(id);
  const SkySound = new Function('window', 'document', 'navigator', 'localStorage', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
    SOURCE + '\nreturn SkySound;')(window, document, navigator, localStorage, setTimeout, clear, setInterval, clear);
  const el = (value = '') => {
    const ls = {};
    return { value, textContent: '', parentElement: {}, addEventListener: (type, fn) => (ls[type] ||= []).push(fn), fire: type => (ls[type] || []).forEach(f => f()) };
  };
  const select = el(), volume = el();
  const flies = { alt: 11, speed: 900 };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const page = {
    contexts, select, volume, flies, document,
    attach: (covered) => SkySound.attach({ select, volume, note: el(), volumeOut: el(), waiting: () => 'click', params: new URLSearchParams('sound=' + sound),
      aircraft: () => flies, covered }),
    // A click: the window's listeners, in capture as in the page.
    async click() { for (const fn of listeners.pointerdown || []) fn(); await settle(); },
    // Real time goes by (ms): the timers run, the audio clock moves while the context runs.
    async wait(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
        const to = due ? due[1].at : end;
        for (const c of contexts) if (c.state === 'running') c.currentTime += (to - now) / 1000;
        now = to;
        if (!due) break;
        const [id, t] = due;
        if (t.every) t.at += t.every; else timers.delete(id);
        t.fn();
        await settle();
      }
      await settle();
    },
    seen(on) { document.hidden = !on; for (const fn of docListeners.visibilitychange || []) fn(); },
    async visible(on) { page.seen(on); await settle(); },
    async choose(kind) { select.value = kind; select.fire('change'); await settle(); },
  };
  return page;
}
// The node that feeds the destination: the last gain, which hushes the sound; and where its gain goes last.
function hush(ctx) {
  const link = ctx.links.find(([, to]) => to === ctx.destination);
  assert.ok(link, 'nothing is connected to the destination');
  return link[0].gain;
}
const last = p => p.events.length ? p.events[p.events.length - 1] : null;
// Whether the sound is heard: a context that runs, and a hush whose last target is 1.
function playing(page) {
  const ctx = page.contexts[0];
  if (!ctx || ctx.state !== 'running') return false;
  const e = last(hush(ctx));
  return !e || e[1] === 1;
}

test('sound: a click during the first loading does not start it; the first picture does', async () => {
  const page = fakePage();
  const s = page.attach(true);
  await page.click();
  await page.wait(1000);
  assert.equal(playing(page), false, 'the sound plays behind the first loading screen');
  s.cover(false);
  await page.wait(100);
  assert.equal(playing(page), true, 'the sound does not start with the first picture');
});

test('sound: a new loading fades it out and suspends it; the picture brings it back, without a gesture', async () => {
  const page = fakePage();
  const s = page.attach(false);
  await page.click();
  await page.wait(2000);
  assert.equal(playing(page), true, 'the sound does not start at a click');
  const ctx = page.contexts[0], gain = hush(ctx);
  const t = ctx.currentTime;
  s.cover(true);
  // A fade over some tenths of a second, through the sound's own gain: no cut.
  const e = last(gain);
  assert.deepEqual(e.slice(0, 2), ['setTargetAtTime', 0], 'no fade out');
  assert.ok(Math.abs(e[2] - t) < 1e-9 && e[3] >= 0.05 && e[3] <= 0.2, `the fade: ${e}`);
  assert.equal(gain.events.filter(x => x[0] === 'setValueAtTime').length, 0, 'a step of the gain');
  await page.wait(1000);
  assert.equal(ctx.state, 'suspended', 'the context goes on running under the loading screen');
  // Clicks and a change of the variation meanwhile do not bring it back.
  await page.click();
  await page.choose('wind');
  await page.wait(1000);
  assert.equal(ctx.state, 'suspended', 'a click or the select brings the sound back under the loading screen');
  const resumes = ctx.resumes;
  s.cover(false);
  await page.wait(50);
  assert.ok(ctx.resumes > resumes && playing(page), 'the sound does not come back with the picture');
  const back = last(gain);
  assert.deepEqual(back.slice(0, 2), ['setTargetAtTime', 1], 'no fade in');
  assert.equal(page.contexts.length, 1, 'a new context: the noise starts again');
});

test('sound: off during the loading stays off; a hidden page stays silent when the picture is back', async () => {
  const page = fakePage();
  const s = page.attach(false);
  await page.click();
  await page.wait(500);
  s.cover(true);
  await page.choose('off');
  s.cover(false);
  await page.wait(2000);
  assert.equal(playing(page), false, 'a sound turned off during the loading plays');
  await page.choose('airliner');
  await page.wait(100);
  assert.equal(playing(page), true);
  s.cover(true);
  await page.visible(false);
  s.cover(false);
  await page.wait(1000);
  assert.equal(playing(page), false, 'the sound plays in a hidden page');
  await page.visible(true);
  await page.wait(100);
  assert.equal(playing(page), true);
});

test('sound: covered while a resume is on its way, it stays silent', async () => {
  const page = fakePage();
  const s = page.attach(false);
  await page.click();
  await page.wait(500);
  await page.visible(false);
  await page.wait(1000);
  const ctx = page.contexts[0];
  assert.equal(ctx.state, 'suspended');
  // Shown again (a resume starts), and at once covered, before the resume ends.
  page.seen(true);
  s.cover(true);
  await page.wait(1000);
  assert.equal(playing(page), false, 'the sound plays under the loading screen');
});
