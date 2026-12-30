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
  assert.match(src, /\n  async function load\(device\) \{\n    await shadersLoaded\(\);\n    progress.update\('loadGraphics', 0\);\n    if \(device\) await device.ready;\n    for \(;;\) \{\n/);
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
