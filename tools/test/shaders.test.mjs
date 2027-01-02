// Unit tests of the shaders' files (glsl/, step 4 of #4), the data files (data/, step 7) and their loader
// (js/shaders.js): every file of glsl/ and data/ is fetched, every shader the renderer links is there, and the loader's
// addresses and failures. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shaderFilesOnDisk, dataFilesOnDisk, versioned, stampPage, pageModules } from '../stamp.mjs';
import { pageShaders, pageStars } from '../ref/air.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const S = await import('../../js/shaders.js');
const { SHADERS, SHADER_PARTS, SHADER_FILES, STARS, DATA_FILES, shaderUrl, dataUrl, joinShaders, loadShaders, shadersLoaded, shaderText, shaderFiles, starBytes } = S;
// Every file the loader fetches, as the page names it, in the order it asks for them.
const FETCHED = [...SHADER_FILES.map((f) => `glsl/${f}`), ...DATA_FILES.map((f) => `data/${f}`)];

test('every file of glsl/ and of data/ is in the loader\'s lists, and every file they list is there', () => {
  assert.deepEqual([...SHADER_FILES].sort(), shaderFilesOnDisk(ROOT));
  assert.equal(new Set(SHADER_FILES).size, SHADER_FILES.length);
  for (const f of Object.values(SHADERS)) assert.ok(SHADER_FILES.includes(f), f);
  assert.deepEqual([...DATA_FILES].sort(), dataFilesOnDisk(ROOT));
  assert.deepEqual(DATA_FILES, [STARS]);
  assert.equal(STARS, 'stars.bin');
});

test('every shader the renderer links or hands to the worker has a file, and every shader listed is linked', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'renderer.js'), 'utf8');
  const used = new Set([...src.matchAll(/\b(?:link|fragment)\('(\w+)'/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), Object.keys(SHADERS).sort());
  // The renderer reads them through shaderText only: no shader is read from the page any more.
  assert.ok(!/getElementById\(id\)/.test(src));
  assert.equal(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/x-shader/g), null);
});

test('the stars are built from the bytes the loader fetched: no star block in the page, none read from it', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(html.match(/id="stars"|octet-stream/g), null);
  const stars = fs.readFileSync(path.join(ROOT, 'js', 'stars.js'), 'utf8'), renderer = fs.readFileSync(path.join(ROOT, 'js', 'renderer.js'), 'utf8');
  assert.equal(stars.match(/document|atob|charCodeAt/g), null);
  assert.deepEqual(renderer.match(/buildStars\(.*?\)\)/g), ['buildStars(starBytes())']);
});

test("every loading of the renderer waits for the shaders' files first, outside the levels it tries", () => {
  // (The smoke test answers the files a second late, so a start without the wait fails there too; a wait inside the
  // loop of levels would try every level again after a failed fetch, each with the same error.)
  const src = fs.readFileSync(path.join(ROOT, 'js', 'quality.js'), 'utf8');
  assert.match(src, /\n  async function load\(device\) \{\n    current\?\.abort\(\);\n    await shadersLoaded\(\);\n    progress.update\('loadGraphics', 0\);\n    if \(device\) await device.ready;\n    for \(;;\) \{\n/);
  assert.equal(src.match(/shadersLoaded\(\)/g).length, 1);
});

// A fetch that answers from glsl/ and data/ on disk, or as told; it keeps the addresses asked for.
const fakeFetch = (asked, answer = () => null) => async (url) => {
  asked.push(url);
  const told = answer(url);
  if (told instanceof Error) throw told;
  if (told) return { ok: told >= 200 && told < 300, status: told, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) };
  const file = fileURLToPath(url.replace(/\?.*$/, ''));
  return { ok: true, status: 200, text: async () => fs.readFileSync(file, 'utf8'), arrayBuffer: async () => new Uint8Array(fs.readFileSync(file)).buffer };
};
// console.error, quiet and counted, while f runs.
const quiet = async (f) => {
  const was = console.error, said = [];
  console.error = (e) => said.push(String(e && e.message || e));
  try { return [await f(), said]; } finally { console.error = was; }
};

test('the loader fetches each file once, all at once, beside js/ and at the commit asked; each shader is then its file, the stars its bytes', async () => {
  assert.throws(() => shaderText('fs'), /not loaded/);
  assert.throws(() => shaderFiles('fs'), /not loaded/);
  assert.throws(() => starBytes(), /data\/stars\.bin is not loaded/);
  const asked = [], reports = [];
  let pending = 0, most = 0;
  const get = fakeFetch(asked);
  await loadShaders(async (url) => { pending++; most = Math.max(most, pending); await null; const r = await get(url); pending--; return r; },
    'abcdef1', (n, total) => reports.push([n, total]));
  assert.deepEqual(reports, Array.from({ length: FETCHED.length + 1 }, (_, n) => [n, FETCHED.length]));
  assert.equal(asked.length, FETCHED.length);
  assert.equal(most, FETCHED.length); // all asked for before any answer: one round
  const page = pathToFileURL(path.join(ROOT, 'index.html'));
  // The addresses: relative to the module, so the page works under pr/N/; the same as a link of the page to the file
  // stamped at that commit (tools/stamp.mjs). The shaders' files first, then the data files.
  assert.deepEqual(asked, FETCHED.map((f) => new URL(versioned(f, 'abcdef1'), page).href));
  assert.equal(shaderUrl('scene.glsl', ''), new URL('glsl/scene.glsl', page).href);
  assert.equal(dataUrl('stars.bin', ''), new URL('data/stars.bin', page).href);
  const onDisk = pageShaders(path.join(ROOT, 'index.html'));
  for (const id of Object.keys(SHADERS)) assert.equal(shaderText(id), onDisk.get(id), id);
  // The stars: the file's bytes as they are, a fresh view at each call.
  assert.ok(starBytes() instanceof Uint8Array);
  assert.deepEqual(starBytes(), pageStars(path.join(ROOT, 'index.html')));
  assert.deepEqual(starBytes(), new Uint8Array(fs.readFileSync(path.join(ROOT, 'data', 'stars.bin'))));
  // Each shader's files by their source numbers (for nameLog): its own file, then the files it includes.
  for (const [id, file] of Object.entries(SHADERS)) assert.deepEqual(shaderFiles(id), [file, ...(SHADER_PARTS[file] || [])], id);
  // Without a version (the repository's own copy), no query.
  asked.length = 0;
  await loadShaders(fakeFetch(asked), '');
  assert.ok(asked.every((u) => !u.includes('?')));
});

test('a file that does not load fails the loading, with its name: a 404, a 500, no network', async () => {
  for (const [file, kind] of [['glsl/meter.glsl', 'shader file'], ['data/stars.bin', 'data file']]) {
    for (const [answer, why] of [[404, /HTTP 404/], [500, /HTTP 500/], [new TypeError('Failed to fetch'), /Failed to fetch/]]) {
      const asked = [];
      const [err, said] = await quiet(() => loadShaders(fakeFetch(asked, (u) => (u.includes(`/${file}`) ? answer : null)), '').then(() => null, (e) => e));
      assert.ok(err instanceof Error);
      assert.equal(err.message.replace(why, 'WHY'), `The ${kind} ${file} did not load: WHY`);
      assert.equal(said.length, 1); // logged once
      assert.match(said[0], new RegExp(file.replace(/[./]/g, '\\$&')));
      assert.equal(asked.length, FETCHED.length); // no retry
    }
  }
});

test("the page's loading is asked for once: a failed one stays failed, with its reason, and is not asked for again", async () => {
  const asked = [];
  const [{ first }] = await quiet(async () => {
    const p = loadShaders(fakeFetch(asked, (u) => (u.includes('/glsl/rolls.glsl') ? 404 : null)), '');
    await p.catch(() => {});
    return { first: p };
  });
  // Every loading of the renderer (load() in quality.js) waits for this same promise.
  assert.equal(shadersLoaded(), first);
  assert.equal(shadersLoaded(), first);
  await assert.rejects(shadersLoaded(), /glsl\/rolls\.glsl did not load: HTTP 404/);
  assert.equal(asked.length, FETCHED.length); // no fetch again
});

test('a failed loading is never an unhandled rejection, though the start waits for it only after the first paint', async () => {
  const unhandled = [], on = (e) => unhandled.push(e);
  process.on('unhandledRejection', on);
  try {
    await quiet(async () => {
      loadShaders(fakeFetch([], (u) => (u.includes('/glsl/meter.glsl') ? 500 : null)), '');
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    });
  } finally {
    process.off('unhandledRejection', on);
  }
  assert.deepEqual(unhandled, []);
});

test("joinShaders: the texts of the files as the shaders, by name, once, with their files; a missing file throws", () => {
  const files = new Map(SHADER_FILES.map((f) => [f, `text of ${f}`]));
  const joined = joinShaders(files);
  assert.deepEqual([...joined.keys()], Object.keys(SHADERS));
  assert.deepEqual(joined.get('fs'), { text: 'text of scene.glsl\n', files: ['scene.glsl'] }); // joined: one newline at its end
  files.set('scene.glsl', '#version 300 es\n#include "scene/head.glsl"\nx\n');
  assert.deepEqual(joinShaders(files).get('fs'), { text: '#version 300 es\n#line 1 1\ntext of scene/head.glsl\n#line 3 0\nx\n', files: ['scene.glsl', 'scene/head.glsl'] });
  files.delete('meter.glsl');
  assert.throws(() => joinShaders(files), /glsl\/meter\.glsl is not loaded/);
});

test("a join that fails fails the loading, logged once, as a failed fetch does; the texts and bytes stay those of before", async () => {
  await loadShaders(fakeFetch([]), '');
  const before = shaderText('fs'), bytes = starBytes();
  // A file the fetch answers, but which the join does not find: the join fails.
  const [err, said] = await quiet(() => loadShaders(async (url) => {
    const r = await fakeFetch([])(url);
    return url.includes('/glsl/rolls.glsl') ? { ...r, text: async () => undefined } : r;
  }, '').then(() => null, (e) => e));
  assert.match(err && err.message, /glsl\/rolls\.glsl is not loaded/);
  assert.equal(said.length, 1);
  assert.equal(shaderText('fs'), before);
  assert.deepEqual(starBytes(), bytes);
  await assert.rejects(shadersLoaded(), /rolls/);
});

test("an include that names no file the loader fetched fails the loading, with the file's name and where; no level is tried", async () => {
  await loadShaders(fakeFetch([]), '');
  const before = shaderText('fs');
  const asked = [];
  const [err, said] = await quiet(() => loadShaders(async (url) => {
    const r = await fakeFetch(asked)(url);
    return url.includes('/glsl/scene.glsl') ? { ...r, text: async () => (await r.text()).replace('\n', '\n#include "scene/none.glsl"\n') } : r;
  }, '').then(() => null, (e) => e));
  assert.match(err && err.message, /The shader fs \(glsl\/scene\.glsl\) does not join: shader file scene\/none\.glsl is missing \(included by scene\.glsl:2\)/);
  assert.equal(said.length, 1);
  assert.equal(asked.length, FETCHED.length); // no retry
  assert.equal(shaderText('fs'), before);
  await assert.rejects(shadersLoaded(), /scene\/none\.glsl is missing/);
});

test("a preload link for each file the loader fetches, at the loader's address and in its mode, on the sources and stamped", () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), page = pathToFileURL(path.join(ROOT, 'index.html'));
  const LINK = /<link rel="preload" as="fetch" href="([^"]+)" crossorigin>/g;
  const links = (h) => [...h.matchAll(LINK)].map((m) => m[1]);
  // Every preload of the page is one of these (a link without crossorigin would be fetched a second time).
  assert.equal(html.split('rel="preload"').length - 1, links(html).length);
  assert.deepEqual(links(html), FETCHED);
  const url = (f, sha) => (f.startsWith('glsl/') ? shaderUrl(f.slice(5), sha) : dataUrl(f.slice(5), sha));
  for (const [f, href] of FETCHED.map((f, i) => [f, links(html)[i]])) assert.equal(new URL(href, page).href, url(f, ''));
  const sha = 'abcdef1', out = stampPage(html, sha, pageModules(ROOT), shaderFilesOnDisk(ROOT), dataFilesOnDisk(ROOT));
  assert.deepEqual(links(out).map((href) => new URL(href, page).href), FETCHED.map((f) => url(f, sha)));
});

function resourceTimers(t) {
  const timers = new Map();
  t.mock.method(globalThis, 'setTimeout', (expire, delay) => {
    timers.set(expire, delay);
    return expire;
  });
  t.mock.method(globalThis, 'clearTimeout', expire => timers.delete(expire));
  return timers;
}

const resourceResponse = {
  ok: true,
  text: async () => 'shader source',
  arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
};

for (const [file, stalledRead] of [
  ['glsl/noise.glsl', null],
  ['glsl/noise.glsl', 'text'],
  ['data/stars.bin', 'arrayBuffer'],
]) {
  test(`the resource deadline aborts a stalled ${stalledRead ?? 'fetch'} for ${file} and an explicit load recovers`, async t => {
    const timers = resourceTimers(t), asked = [], reports = [], aborted = [];
    const stalled = new Promise(() => {});
    let signal, deadline, readStarted = false, othersFinished;
    const others = new Promise(resolve => { othersFinished = resolve; });
    const get = async (url, options) => {
      asked.push(url);
      if (!url.endsWith(`/${file}`)) return resourceResponse;
      signal = options.signal;
      deadline = [...timers.keys()].at(-1);
      signal.addEventListener('abort', () => aborted.push(signal.reason), { once: true });
      if (!stalledRead) return stalled;
      return { ...resourceResponse, [stalledRead]: () => {
        readStarted = true;
        return stalled;
      } };
    };

    const [{ first, error }, said] = await quiet(async () => {
      const first = loadShaders(get, '', (n, total) => {
        reports.push([n, total]);
        if (n === FETCHED.length - 1) othersFinished();
      });
      assert.equal(shadersLoaded(), first);
      await others;
      assert.equal(asked.length, FETCHED.length);
      assert.equal(readStarted, Boolean(stalledRead));
      assert.equal(signal.aborted, false);
      assert.equal(timers.size, 1);
      const [[expire, delay]] = timers;
      assert.equal(expire, deadline);
      assert.ok(Number.isFinite(delay) && delay > 0);
      expire();
      const error = await first.catch(err => err);
      return { first, error };
    });

    const kind = file.startsWith('glsl/') ? 'shader' : 'data';
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'TimeoutError');
    assert.ok(error.message.startsWith(`The ${kind} file ${file} did not load: timed out`));
    assert.equal(signal.aborted, true);
    assert.deepEqual(aborted, [error]);
    assert.deepEqual(said, [error.message]);
    assert.equal(timers.size, 0);
    assert.deepEqual(reports, Array.from({ length: FETCHED.length }, (_, n) => [n, FETCHED.length]));
    assert.equal(shadersLoaded(), first);
    await assert.rejects(shadersLoaded(), err => err === error);

    const retry = loadShaders(async () => resourceResponse, '');
    assert.equal(shadersLoaded(), retry);
    await retry;
    assert.equal(shaderText('noise'), 'shader source\n');
    assert.deepEqual(starBytes(), new Uint8Array([1, 2, 3]));
    assert.equal(timers.size, 0);
  });
}

test('a resource failure cancels a pending sibling and clears all deadlines', async t => {
  const timers = resourceTimers(t), cause = new TypeError('Failed to fetch');
  let pendingSignal;
  const [error, said] = await quiet(() => loadShaders((url, { signal }) => {
    if (url.endsWith('/glsl/noise.glsl')) throw cause;
    if (url.endsWith('/data/stars.bin')) {
      pendingSignal = signal;
      return new Promise(() => {});
    }
    return Promise.resolve(resourceResponse);
  }, '').catch(err => err));
  assert.equal(error.message, 'The shader file glsl/noise.glsl did not load: Failed to fetch');
  assert.equal(error.cause, cause);
  assert.equal(pendingSignal.aborted, true);
  assert.equal(pendingSignal.reason, error);
  assert.deepEqual(said, [error.message]);
  assert.equal(timers.size, 0);
});

function runPageSource(source, bindings) {
  return new Function(...Object.keys(bindings), source)(...Object.values(bindings));
}

function startPage(t, shadersLoaded) {
  const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
  const main = read('js/main.js');
  const preload = main.match(/^shadersLoaded\(progress\.files\);$/m)[0];
  const handover = main.match(/^    \.then\(\(\) => load\(device\)\)[\s\S]*$/m)[0];
  const qualitySource = read('js/quality.js');
  // load and fail share the page's latest attempt: run its real declaration with them.
  const declaration = qualitySource.match(/^  let current = null;$/m)[0];
  const quality = declaration + '\n' + qualitySource.match(/^  async function load\(device\) \{[\s\S]*?^  function fail\(err\) \{[\s\S]*?^  \}/m)[0];
  const retry = read('index.html').match(/^  const screen = document\.querySelector\('\.hero'\);\n  screen\.querySelector\('\.reload'\)\.addEventListener.*$/m)[0];
  let why, click;
  const status = { dataset: {}, after: el => { why = el; } };
  const button = { addEventListener: (event, handler) => { assert.equal(event, 'click'); click = handler; } };
  const hero = {
    dataset: { sky: 'loading' }, classList: { add: t.mock.fn() },
    querySelector: selector => ({ '.loading p': status, '.loading .why': why, '.reload': button })[selector],
  };
  const progress = { files: t.mock.fn(), update: t.mock.fn(), start: t.mock.fn(), stop: t.mock.fn() };
  const reload = t.mock.fn(), makeSky = t.mock.fn(async () => ({})), freshContext = t.mock.fn();
  const tried = [], noop = () => {};
  const document = { querySelector: () => hero, createElement: () => ({}) };
  const bindings = { hero, progress, shadersLoaded, setRender: noop, kick: noop, choice: 'high' };
  const { load, fail } = runPageSource(quality + '\nreturn { load, fail };', {
    ...bindings, tried, makeSky, freshContext, view: {}, timed: false, stats: null,
    // Stub the failure handler's diagnostic context probe for the CPU test.
    heroCanvas: { getContext: () => null }, showPicture: noop, document,
    LANG: 'en', TEXT: { en: { failed: 'The sky could not be drawn' } },
  });
  runPageSource(retry, { document, location: { reload } });
  // Start the real hand-over at the first-paint boundary with no device worker.
  const waitForFiles = t.mock.fn(load);
  const done = runPageSource(`${preload}\nreturn Promise.resolve()${handover}`, {
    ...bindings, load: waitForFiles, fail, device: null, setLoaded: noop,
    resumeClock: noop, showIntro: noop, wake: noop,
  });
  return { done, hero, status, reason: () => why.textContent, click, reload, progress, waitForFiles, makeSky, freshContext, tried };
}

for (const [file, stage] of [['glsl/noise.glsl', 'response'], ['data/stars.bin', 'body']]) {
  test(`a stalled file ${stage} fails the page and Try again requests a reload`, async t => {
    const first = await import(`../../js/shaders.js?page-timeout=${stage}`);
    const savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelector: () => null } });
    t.after(() => {
      if (savedDocument) Object.defineProperty(globalThis, 'document', savedDocument);
      else delete globalThis.document;
    });
    const asked = [], timers = resourceTimers(t), stalled = new Promise(() => {});
    const readBody = t.mock.fn(() => stalled);
    let deadline, hang = true;
    t.mock.method(globalThis, 'fetch', async url => {
      asked.push(url);
      if (!hang || !url.endsWith(`/${file}`)) return resourceResponse;
      deadline = [...timers.keys()].at(-1);
      return stage === 'body' ? { ...resourceResponse, arrayBuffer: readBody } : stalled;
    });
    const expected = FETCHED.map(f => new URL(`../../${f}`, import.meta.url).href);

    const [failed] = await quiet(async () => {
      const page = startPage(t, first.shadersLoaded);
      assert.deepEqual(page.progress.files.mock.calls[0].arguments, [0, FETCHED.length]);
      assert.deepEqual(asked, expected);
      assert.deepEqual([...timers.values()], FETCHED.map(() => 30000));
      const pending = first.shadersLoaded();
      await Promise.resolve();
      assert.equal(page.waitForFiles.mock.callCount(), 1);
      assert.equal(page.hero.dataset.sky, 'loading');
      assert.equal(readBody.mock.callCount(), stage === 'body' ? 1 : 0);
      assert.deepEqual(asked, expected);
      assert.equal(timers.get(deadline), 30000);
      deadline();
      await page.done;

      const error = await pending.catch(err => err);
      assert.equal(error.name, 'TimeoutError');
      const kind = file.startsWith('glsl/') ? 'shader' : 'data';
      assert.equal(error.message, `The ${kind} file ${file} did not load: timed out after 30000 ms`);
      assert.equal(page.hero.dataset.sky, 'failed');
      assert.deepEqual(page.hero.classList.add.mock.calls[0].arguments, ['failed']);
      assert.equal(page.status.textContent, 'The sky could not be drawn');
      assert.ok(page.reason().includes(error.message));
      assert.equal(page.progress.update.mock.callCount(), 0);
      assert.equal(page.freshContext.mock.callCount(), 0);
      assert.equal(page.makeSky.mock.callCount(), 0);
      assert.equal(page.progress.start.mock.callCount(), 0);
      assert.deepEqual(page.tried, []);
      assert.equal(timers.size, 0);
      assert.equal(first.shadersLoaded(), pending);
      await assert.rejects(first.shadersLoaded(), err => err === error);
      assert.deepEqual(asked, expected);
      return page;
    });

    failed.click();
    assert.equal(failed.reload.mock.callCount(), 1);
    assert.deepEqual(asked, expected);
    hang = false;
    const fresh = await import(`../../js/shaders.js?page-reload=${stage}`);
    const reloaded = startPage(t, fresh.shadersLoaded);
    await reloaded.done;
    assert.equal(reloaded.hero.dataset.sky, 'ready');
    assert.equal(reloaded.makeSky.mock.callCount(), 1);
    assert.deepEqual(asked, [...expected, ...expected]);
    assert.equal(timers.size, 0);
  });
}

function useLegacyPageGlobals(t) {
  class LegacyAbortController {
    signal = Object.assign(new EventTarget(), { aborted: false });

    abort() {
      if (this.signal.aborted) return;
      this.signal.aborted = true;
      this.signal.dispatchEvent(new Event('abort'));
    }
  }

  for (const [name, value] of Object.entries({
    AbortController: LegacyAbortController,
    document: { querySelector: () => null },
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved);
      else delete globalThis[name];
    });
  }
}

test('a visit loads with legacy abort signals', async t => {
  const visit = await import('../../js/shaders.js?legacy=success');
  useLegacyPageGlobals(t);
  const timers = resourceTimers(t);
  t.mock.method(globalThis, 'fetch', async () => resourceResponse);

  const page = startPage(t, visit.shadersLoaded);
  await quiet(() => page.done);

  assert.equal(page.hero.dataset.sky, 'ready');
  assert.equal(page.makeSky.mock.callCount(), 1);
  assert.equal(visit.shaderText('noise'), 'shader source\n');
  assert.deepEqual(visit.starBytes(), new Uint8Array([1, 2, 3]));
  assert.equal(timers.size, 0);
});

test('a legacy abort signal preserves the timeout shown by the page', async t => {
  const visit = await import('../../js/shaders.js?legacy=timeout');
  useLegacyPageGlobals(t);
  const timers = resourceTimers(t), file = 'glsl/noise.glsl';
  // Keep the fetches in flight so the selected deadline fires first.
  const stalled = new Promise(() => {});
  let expire;
  t.mock.method(globalThis, 'fetch', url => {
    if (url.endsWith(`/${file}`)) expire = [...timers.keys()].at(-1);
    return stalled;
  });

  await quiet(async () => {
    const page = startPage(t, visit.shadersLoaded);
    const pending = visit.shadersLoaded();
    assert.equal(timers.get(expire), 30000);
    expire();
    await page.done;

    const error = await pending.catch(err => err);
    assert.ok(error instanceof Error);
    assert.equal(error.name, 'TimeoutError');
    assert.equal(error.message, `The shader file ${file} did not load: timed out after 30000 ms`);
    assert.equal(page.hero.dataset.sky, 'failed');
    assert.equal(page.status.textContent, 'The sky could not be drawn');
    assert.ok(page.reason().includes(error.message));
    assert.equal(page.makeSky.mock.callCount(), 0);
    assert.equal(visit.shadersLoaded(), pending);
    assert.equal(timers.size, 0);
  });
});
