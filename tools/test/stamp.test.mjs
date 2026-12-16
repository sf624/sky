import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampPage, stampProblems, pageModules, importMap, versioned, OWN, shaderFilesOnDisk, dataFilesOnDisk, listProblems, listedShaders, listedData } from '../stamp.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const page = readFileSync(join(ROOT, 'index.html'), 'utf8');
const files = pageModules(ROOT);
const shaders = shaderFilesOnDisk(ROOT);
const data = dataFilesOnDisk(ROOT);
const sha = '0123456789abcdef0123456789abcdef01234567';
const META = `<meta name="sky-version" content="${sha}">\n`;
const MAP = `${importMap(files, sha)}\n`;
// A module other than main.js when there is one (step 3b of #4 on), for the cases of a file left out.
const one = files.find((f) => f !== 'js/main.js') || files[0];
const oneRe = one.replace(/[./]/g, (c) => `\\${c}`);

test('the sources carry no stamp', () => {
  assert.ok(!page.includes('sky-version'));
  assert.ok(!page.includes('?v='));
  assert.ok(!page.includes('importmap'));
  assert.ok(page.includes('<link rel="stylesheet" href="sky.css">'));
});

// The page's own files that its tags name: sky.css, a modulepreload link for every file of js/, a preload link for
// every file of glsl/ and of data/, and js/main.js once more (the module tag).
const OWNED = ['href="sky.css"', ...files.map((f) => `href="${f}"`), ...shaders.map((f) => `href="glsl/${f}"`), ...data.map((f) => `href="data/${f}"`),
  'src="js/main.js"'];

test('the files of js/ are the modules of the page, main.js among them', () => {
  assert.ok(files.includes('js/main.js'));
  assert.ok(files.every((f) => /^js\/[\w-]+\.js$/.test(f)));
});

test('stamps the real page in the head, on each of its own files, and with the import map, and nothing else', () => {
  const out = stampPage(page, sha, files, shaders, data);
  assert.equal(out.replace(MAP, '').split(`?v=${sha}"`).length - 1, OWNED.length);
  for (const at of OWNED) assert.ok(out.includes(at.replace(/"$/, `?v=${sha}"`)), at);
  const back = out.replace(META, '').replace(MAP, '').replaceAll(`?v=${sha}"`, '"');
  assert.equal(back, page); // byte for byte outside those places
  assert.ok(out.indexOf(META) < out.indexOf('</head>'));
  assert.deepEqual(stampProblems(out, sha, files, shaders, data), []);
});

test('the import map: every file of js/ mapped to itself at the commit, before the first module link and tag', () => {
  const out = stampPage(page, sha, files, shaders, data);
  const at = out.indexOf('<script type="importmap">');
  assert.equal(out.indexOf('<script type="importmap">', at + 1), -1); // one map
  assert.ok(at >= 0 && at < out.indexOf('<link rel="modulepreload"') && at < out.indexOf('<script type="module"'));
  assert.ok(at < out.indexOf('</head>'));
  const map = JSON.parse(out.slice(at).match(/^<script type="importmap">([^<]*)<\/script>/)[1]);
  assert.deepEqual(Object.keys(map), ['imports']);
  assert.deepEqual(Object.keys(map.imports), files.map((f) => `./${f}`));
  for (const f of files) assert.equal(map.imports[`./${f}`], `./${f}?v=${sha}`);
  // Each preload's address is the one the map gives a module's import (no module fetched twice).
  for (const m of out.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)) assert.ok(Object.values(map.imports).includes(`./${m[1]}`), m[1]);
});

test("the map's keys resolve at the root and under pr/N/: a module's ./a.js imported from js/main.js?v= is the key's URL", () => {
  const out = stampPage(page, sha, files, shaders, data);
  const map = JSON.parse(out.match(/<script type="importmap">([^<]*)<\/script>/)[1]).imports;
  for (const base of ['https://sf624.github.io/sky/', 'https://sf624.github.io/sky/pr/256/']) {
    const main = new URL(versioned('js/main.js', sha), base);
    for (const f of files) {
      const asked = new URL(`./${f.slice(3)}`, main).href; // as js/main.js imports it
      const key = Object.keys(map).find((k) => new URL(k, base).href === asked);
      assert.ok(key, `${f} at ${base}`);
      assert.equal(new URL(map[key], base).href, new URL(versioned(f, sha), base).href);
    }
  }
});

test('every file the stamp names is there beside the page, and every file of js/, glsl/ and data/ has a preload link', () => {
  const named = [...page.matchAll(OWN)].map((m) => m[2]);
  assert.equal(named[0], 'sky.css');
  assert.equal(named.at(-1), 'js/main.js'); // the module tag
  assert.deepEqual(named.slice(1, -1).filter((f) => f.endsWith('.js')).sort(), files); // one preload link each
  assert.deepEqual(named.slice(1, -1).filter((f) => f.endsWith('.glsl')).sort(), shaders.map((f) => `glsl/${f}`));
  assert.deepEqual(named.slice(1, -1).filter((f) => f.endsWith('.bin')).sort(), data.map((f) => `data/${f}`));
  for (const f of named) assert.ok(existsSync(join(ROOT, f)), f);
});

test('stamps only relative addresses of CSS and JS in link and script tags', () => {
  const head = '<link rel="stylesheet" href="sky.css"></head>';
  const keep = [
    '<script src="https://example.org/a.js"></script>', '<script src="//example.org/a.js"></script>',
    '<link rel="icon" href="data:,">', '<a href="js/main.js">', '<img src="a.css">', '<script>const u = "js/x.js";</script>',
    '<link rel="preload" href="land/tiles.json">', '<script id="stars" type="application/octet-stream">AAAA</script>',
  ].join('\n');
  const out = stampPage(head + keep, 'abcdef1');
  assert.ok(out.endsWith('</head>' + keep));
  const take = '<link rel="modulepreload" href="js/a.js"><script type="module" src="js/b.js"></script><link href="x/y.css" rel="stylesheet">';
  assert.ok(stampPage(head + take, 'abcdef1', ['js/a.js', 'js/b.js']).endsWith('</head>'
    + `${importMap(['js/a.js', 'js/b.js'], 'abcdef1')}\n`
    + '<link rel="modulepreload" href="js/a.js?v=abcdef1"><script type="module" src="js/b.js?v=abcdef1"></script><link href="x/y.css?v=abcdef1" rel="stylesheet">'));
  assert.equal(versioned('./js/state.js', 'abcdef1'), './js/state.js?v=abcdef1');
});

test('stamping twice, or over another stamp, gives one stamp and one map', () => {
  const once = stampPage(page, sha, files, shaders, data);
  assert.equal(stampPage(once, sha, files, shaders, data), once);
  const other = stampPage(once, 'abcdef1', files, shaders, data);
  assert.equal(other, stampPage(page, 'abcdef1', files, shaders, data));
  assert.equal(other.split('sky-version').length, 2);
  assert.equal(other.split('<script type="importmap">').length, 2);
  assert.ok(!other.includes(sha));
});

test('fails on a page without the link, without </head>, or with a bad commit', () => {
  assert.throws(() => stampPage('<html><head></head></html>', sha), /sky\.css/);
  assert.throws(() => stampPage('<link rel="stylesheet" href="sky.css">', sha), /<\/head>/);
  assert.throws(() => stampPage(page, 'main', files), /not a commit/);
});

test('fails when a file of js/ is missing from the map, or a tag names a module not in js/', () => {
  // A tag names a module that the folder lacks (or the folder is not given).
  assert.throws(() => stampPage(page, sha, files.filter((f) => f !== one)), new RegExp(`${oneRe}, not a file of js/`));
  assert.throws(() => stampPage(page, sha, []), /js\/main\.js, not a file of js\//);
  // Stamped pages made wrong by hand: a file left out of the map, the map after the module links, a second map.
  const out = stampPage(page, sha, files, shaders, data);
  const less = out.replace(importMap(files, sha), importMap(files.filter((f) => f !== one), sha));
  assert.match(stampProblems(less, sha, files, shaders, data).join('\n'), new RegExp(`${oneRe} is not in the import map`));
  const late = out.replace(MAP, '').replace('</head>', `${MAP}</head>`);
  assert.match(stampProblems(late, sha, files, shaders, data).join('\n'), /after a module link/);
  assert.match(stampProblems(out.replace(MAP, MAP + MAP), sha, files, shaders, data).join('\n'), /2 import maps/);
  assert.match(stampProblems(out.replace(`"${one}?v=${sha}"`, `"${one}"`), sha, files, shaders, data).join('\n'), new RegExp(`${oneRe} is not stamped`));
});

test('the command line stamps a file with the modules beside it, and exits non-zero on a page without the link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  const file = join(dir, 'index.html');
  const script = fileURLToPath(new URL('../stamp.mjs', import.meta.url));
  try {
    writeFileSync(file, page);
    // Without js/ beside it, the page's module tag names a file that is not there.
    assert.notEqual(spawnSync('node', [script, file, sha]).status, 0);
    assert.equal(readFileSync(file, 'utf8'), page);
    mkdirSync(join(dir, 'js'));
    for (const f of files) copyFileSync(join(ROOT, f), join(dir, f));
    // (The shaders' files too, which the loader lists, from step 4 of #4; and the data files, from step 7.)
    for (const f of [...shaders.map((f) => join('glsl', f)), ...data.map((f) => join('data', f))]) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      copyFileSync(join(ROOT, f), join(dir, f));
    }
    execFileSync('node', [script, file, sha]);
    assert.equal(readFileSync(file, 'utf8'), stampPage(page, sha, files, shaders, data));
    execFileSync('node', [script, file, sha]);
    assert.equal(readFileSync(file, 'utf8'), stampPage(page, sha, files, shaders, data)); // twice: the same
    writeFileSync(file, '<html><head></head></html>');
    const r = spawnSync('node', [script, file, sha]);
    assert.notEqual(r.status, 0);
    assert.equal(readFileSync(file, 'utf8'), '<html><head></head></html>');
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("the shaders' files: the loader's list (js/shaders.js) and the files of glsl/ are the same", () => {
  assert.deepEqual(listProblems(listedShaders(join(ROOT, 'index.html')), shaderFilesOnDisk(ROOT)), []);
  assert.deepEqual(listProblems(['a.glsl', 'scene/b.glsl'], ['a.glsl', 'scene/b.glsl']), []);
  assert.deepEqual(listProblems(['a.glsl'], ['a.glsl', 'scene/b.glsl']), ["glsl/scene/b.glsl is not in the loader's list (js/shaders.js)"]);
  assert.deepEqual(listProblems(['a.glsl', 'c.glsl'], ['a.glsl']), ['the loader lists glsl/c.glsl, not a file of glsl/']);
  assert.match(listProblems(['a.glsl', 'a.glsl'], ['a.glsl']).join('\n'), /twice/);
});

test("the data files: the loader's list (DATA_FILES of js/shaders.js) and the files of data/ are the same", () => {
  assert.deepEqual(listedData(join(ROOT, 'index.html')), ['stars.bin']);
  assert.deepEqual(data, ['stars.bin']);
  assert.deepEqual(listProblems(listedData(join(ROOT, 'index.html')), data, 'data'), []);
  assert.deepEqual(listProblems(['stars.bin'], ['moon.bin', 'stars.bin'], 'data'), ["data/moon.bin is not in the loader's list (js/shaders.js)"]);
  assert.deepEqual(listProblems(['stars.bin'], [], 'data'), ['the loader lists data/stars.bin, not a file of data/']);
});

test("the files of data/: its subfolders' too, relative to data/, sorted, its notices (*.md) left out", () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  try {
    assert.deepEqual(dataFilesOnDisk(dir), []);
    mkdirSync(join(dir, 'data', 'sky'), { recursive: true });
    for (const f of ['stars.bin', 'stars.md', 'sky/a.json']) writeFileSync(join(dir, 'data', f), '');
    assert.deepEqual(dataFilesOnDisk(dir), ['sky/a.json', 'stars.bin']);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("the files of glsl/: its subfolders' too, relative to glsl/, sorted, .glsl only", () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  try {
    assert.deepEqual(shaderFilesOnDisk(dir), []);
    mkdirSync(join(dir, 'glsl', 'scene', 'clouds'), { recursive: true });
    for (const f of ['scene.glsl', 'noise.glsl', 'scene/sea.glsl', 'scene/clouds/march.glsl', 'notes.txt']) writeFileSync(join(dir, 'glsl', f), '');
    assert.deepEqual(shaderFilesOnDisk(dir), ['noise.glsl', 'scene.glsl', 'scene/clouds/march.glsl', 'scene/sea.glsl']);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a link to a shader's file is stamped like a module's, and must name a file of glsl/", () => {
  const head = '<link rel="stylesheet" href="sky.css"></head>', link = '<link rel="preload" as="fetch" href="glsl/scene/sea.glsl" crossorigin>';
  assert.ok(stampPage(head + link, 'abcdef1', [], ['scene/sea.glsl']).endsWith('<link rel="preload" as="fetch" href="glsl/scene/sea.glsl?v=abcdef1" crossorigin>'));
  assert.throws(() => stampPage(head + link, 'abcdef1', [], ['scene.glsl']), /glsl\/scene\/sea\.glsl, not a file of glsl\//);
});

test("a link to a data file is stamped like a module's, and must name a file of data/", () => {
  const head = '<link rel="stylesheet" href="sky.css"></head>', link = '<link rel="preload" as="fetch" href="data/stars.bin" crossorigin>';
  assert.ok(stampPage(head + link, 'abcdef1', [], [], ['stars.bin']).endsWith('<link rel="preload" as="fetch" href="data/stars.bin?v=abcdef1" crossorigin>'));
  assert.throws(() => stampPage(head + link, 'abcdef1', [], [], []), /data\/stars\.bin, not a file of data\//);
  assert.throws(() => stampPage(head + link.replace('data/', 'land/'), 'abcdef1', [], [], ['stars.bin']), /land\/stars\.bin, not a file of data\//);
});

test("the command line fails when the loader's list and the files of glsl/ differ", () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  const file = join(dir, 'index.html'), script = fileURLToPath(new URL('../stamp.mjs', import.meta.url));
  const html = '<html><head><link rel="stylesheet" href="sky.css"></head><body><script type="module" src="js/shaders.js"></script></body></html>';
  try {
    mkdirSync(join(dir, 'js'));
    mkdirSync(join(dir, 'glsl'));
    writeFileSync(join(dir, 'js', 'shaders.js'), "  const SHADER_FILES = ['a.glsl', 'b.glsl'];\nexport { SHADER_FILES };\n");
    writeFileSync(join(dir, 'glsl', 'a.glsl'), '');
    writeFileSync(join(dir, 'glsl', 'c.glsl'), '');
    writeFileSync(file, html);
    const r = spawnSync('node', [script, file, sha], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /glsl\/c\.glsl is not in the loader's list/);
    assert.match(r.stderr, /the loader lists glsl\/b\.glsl/);
    assert.equal(readFileSync(file, 'utf8'), html);
    rmSync(join(dir, 'glsl', 'c.glsl'));
    writeFileSync(join(dir, 'glsl', 'b.glsl'), '');
    // (The page's path relative to the working directory, as the pages workflow gives it.)
    execFileSync('node', [script, join(basename(dir), 'index.html'), sha], { cwd: dirname(dir) });
    assert.ok(readFileSync(file, 'utf8').includes(`<meta name="sky-version" content="${sha}">`));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("the command line fails when the loader's list of data files and the files of data/ differ", () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  const file = join(dir, 'index.html'), script = fileURLToPath(new URL('../stamp.mjs', import.meta.url));
  const html = '<html><head><link rel="stylesheet" href="sky.css"><link rel="preload" as="fetch" href="data/stars.bin" crossorigin></head>'
    + '<body><script type="module" src="js/shaders.js"></script></body></html>';
  try {
    for (const d of ['js', 'glsl', 'data']) mkdirSync(join(dir, d));
    writeFileSync(join(dir, 'js', 'shaders.js'), "  const SHADER_FILES = ['a.glsl'];\n  const DATA_FILES = ['stars.bin'];\nexport { SHADER_FILES, DATA_FILES };\n");
    writeFileSync(join(dir, 'glsl', 'a.glsl'), '');
    writeFileSync(join(dir, 'data', 'other.bin'), '');
    writeFileSync(join(dir, 'data', 'stars.md'), ''); // a notice: not a file the page fetches
    writeFileSync(file, html);
    const r = spawnSync('node', [script, file, sha], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /data\/other\.bin is not in the loader's list/);
    assert.match(r.stderr, /the loader lists data\/stars\.bin, not a file of data\//);
    assert.equal(readFileSync(file, 'utf8'), html);
    rmSync(join(dir, 'data', 'other.bin'));
    writeFileSync(join(dir, 'data', 'stars.bin'), '');
    execFileSync('node', [script, file, sha]);
    assert.ok(readFileSync(file, 'utf8').includes(`href="data/stars.bin?v=${sha}"`));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
