import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareMiddle } from '../../js/compiler.js';
import { loadingPanel, mapNotice } from '../../js/loading.js';

function element() {
  const classes = new Set(), style = new Map(), attrs = new Map();
  return {
    attrs, classes, dataset: {}, textContent: '', hidden: false,
    classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) },
    style: { setProperty: (k, v) => style.set(k, v), removeProperty: k => style.delete(k) },
    setAttribute: (name, value) => attrs.set(name, value),
  };
}

test('the map notice survives retries, goes quiet in flight and reports failures', t => {
  globalThis.TEXT = { en: { landLoading: 'Loading map', landUnavailable: 'Map unavailable', landPartial: 'Map incomplete' } };
  globalThis.LANG = 'en';
  t.after(() => { delete globalThis.TEXT; delete globalThis.LANG; });
  const el = element(), say = mapNotice(el);
  el.hidden = true;
  say('loading', false);
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, 'Loading map');
  assert.equal(el.dataset.t, 'landLoading');
  say('loading', false);
  assert.equal(el.hidden, false);
  say('ready', false);
  assert.equal(el.hidden, true);
  say('loading', false);
  assert.equal(el.hidden, true);
  say('failed', false);
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, 'Map incomplete');
  say('failed', true);
  assert.equal(el.textContent, 'Map unavailable');
  // The same element is reused when a graphics context is restored.
  const again = mapNotice(el);
  again('loading', false);
  assert.equal(el.textContent, 'Loading map');
  again('failed', true);
  assert.equal(el.textContent, 'Map unavailable');
});

test('completed work advances the four steps, a repeated exposure does not rewind the bar and a retry starts with the files in hand', t => {
  const keys = ['loadFiles', 'loadGraphics', 'loadWeather', 'loadFrame', 'lost'];
  globalThis.TEXT = { en: Object.fromEntries(keys.map(k => [k, k])) };
  globalThis.LANG = 'en';
  t.after(() => { delete globalThis.TEXT; delete globalThis.LANG; });
  const line = element(), p = element(), count = element(), note = element();
  const fields = { '.line': line, p, '.count': count, '.wait': element(), '.elapsed': element(), '.start-note': note };
  line.children = Array.from({ length: 4 }, element);
  const panel = loadingPanel({ querySelector: () => ({ querySelector: k => fields[k] }) });
  t.after(panel.stop);
  const value = () => Number(line.attrs.get('aria-valuenow'));
  panel.files(7, 10);
  assert.equal(value(), 0.7);
  assert.equal(count.textContent, '7 / 10');
  panel.update('loadGraphics', 0.5, '4 / 10');
  assert.ok(line.children[0].classes.has('complete'));
  assert.ok(line.children[1].classes.has('current'));
  assert.match(line.attrs.get('aria-valuetext'), /4 \/ 10/);
  panel.update('loadWeather', 0);
  assert.equal(value(), 2);
  assert.equal(count.textContent, '');
  panel.update('loadFrame', 0.8);
  panel.update('loadFrame', 0.2);
  assert.equal(value(), 3.8);
  panel.stop();
  panel.files(10, 10);
  assert.equal(value(), 3.8);
  panel.start('lost');
  assert.equal(value(), 1);
  assert.equal(note.textContent, 'lost');
  assert.equal(p.dataset.t, 'loadGraphics');
  panel.update('loadFrame', 1);
  assert.equal(value(), 4);
  panel.stop();
  panel.start();
  assert.equal(note.hidden, true);
});

test('a worker that failed to open is skipped, including its shader preparation', () => {
  const unexpected = () => assert.fail('no worker');
  assert.equal(prepareMiddle({ worker: null }, null, null, unexpected, '', unexpected, unexpected), null);
});

test('the optional worker stops on failure, loss, timeout or completion, even if a scene was queued', t => {
  let expire;
  t.mock.method(globalThis, 'setTimeout', f => { expire = f; });
  for (const reason of ['abort', 'loss', 'timeout', 'done', 'send', 'error']) {
    const sent = [], canvas = new EventTarget(), attempt = new AbortController();
    let stopped = 0;
    const worker = {
      terminate() { stopped++; },
      postMessage(job) {
        if (reason === 'send') throw new Error('worker stopped');
        sent.push(job);
      },
    };
    const device = { worker };
    const run = prepareMiddle(device, canvas, attempt.signal, () => {}, 'vs', () => [['cloud', 1]], () => 'scene');
    assert.equal(device.worker, null);
    if (reason === 'loss') canvas.dispatchEvent(new Event('webglcontextlost'));
    if (reason === 'abort') attempt.abort();
    if (reason === 'timeout') expire();
    if (reason === 'error') worker.onerror(new Event('error'));
    if (reason === 'done') {
      worker.onmessage({ data: 1 });
      assert.equal(run.done, false);
      run.scene();
      assert.deepEqual(sent[1], { vs: 'vs', list: [['scene', 1]], last: true });
      worker.onmessage({ data: 'done' });
    }
    assert.equal(run.done, true, reason);
    attempt.abort();
    run.scene();
    assert.equal(stopped, 1);
    assert.equal(sent.length, reason === 'done' ? 2 : reason === 'send' ? 0 : 1);
  }
});

test('context loss skips scene preparation already queued by the first frame', t => {
  const sent = [], canvas = new EventTarget(), attempt = new AbortController();
  t.after(() => attempt.abort());
  const worker = {
    postMessage(job) { sent.push(job); },
    terminate() {},
  };
  const run = prepareMiddle({ worker }, canvas, attempt.signal, () => {}, 'vs',
    () => [['cloud', 1]], () => assert.fail('a lost renderer must not prepare the deferred scene'));

  // The first frame queues this function by reference, before cleanup can replace it.
  const queuedScene = run.scene;
  canvas.dispatchEvent(new Event('webglcontextlost'));
  queuedScene();

  assert.deepEqual(sent, [{ vs: 'vs', list: [['cloud', 1]], last: false }]);
});
