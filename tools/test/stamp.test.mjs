import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stampPage, versioned, OWN } from '../stamp.mjs';

const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const sha = '0123456789abcdef0123456789abcdef01234567';
const META = `<meta name="sky-version" content="${sha}">\n`;

test('the sources carry no stamp', () => {
  assert.ok(!page.includes('sky-version'));
  assert.ok(!page.includes('?v='));
  assert.ok(page.includes('<link rel="stylesheet" href="sky.css">'));
});

// The page's own files that its tags name: sky.css, and js/main.js twice (the modulepreload link and the module).
const OWNED = ['href="sky.css"', 'href="js/main.js"', 'src="js/main.js"'];

test('stamps the real page in the head and on each of its own files, and nothing else', () => {
  const out = stampPage(page, sha);
  assert.equal(out.split(`?v=${sha}"`).length - 1, OWNED.length);
  for (const at of OWNED) assert.ok(out.includes(at.replace(/"$/, `?v=${sha}"`)), at);
  const back = out.replace(META, '').replaceAll(`?v=${sha}"`, '"');
  assert.equal(back, page); // byte for byte outside those places
  assert.ok(out.indexOf(META) < out.indexOf('</head>'));
});

test('every file the stamp names is there beside the page', () => {
  const named = [...page.matchAll(OWN)].map((m) => m[2]);
  assert.deepEqual(named, ['sky.css', 'js/main.js', 'js/main.js']);
  for (const f of named) assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), f);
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
  assert.ok(stampPage(head + take, 'abcdef1').endsWith('</head>'
    + '<link rel="modulepreload" href="js/a.js?v=abcdef1"><script type="module" src="js/b.js?v=abcdef1"></script><link href="x/y.css?v=abcdef1" rel="stylesheet">'));
  assert.equal(versioned('./js/state.js', 'abcdef1'), './js/state.js?v=abcdef1');
});

test('stamping twice, or over another stamp, gives one stamp', () => {
  const once = stampPage(page, sha);
  assert.equal(stampPage(once, sha), once);
  const other = stampPage(once, 'abcdef1');
  assert.equal(other, stampPage(page, 'abcdef1'));
  assert.equal(other.split('sky-version').length, 2);
});

test('fails on a page without the link, without </head>, or with a bad commit', () => {
  assert.throws(() => stampPage('<html><head></head></html>', sha), /sky\.css/);
  assert.throws(() => stampPage('<link rel="stylesheet" href="sky.css">', sha), /<\/head>/);
  assert.throws(() => stampPage(page, 'main'), /not a commit/);
});

test('the command line stamps a file, and exits non-zero on a page without the link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  const file = join(dir, 'index.html');
  const script = new URL('../stamp.mjs', import.meta.url).pathname;
  try {
    writeFileSync(file, page);
    execFileSync('node', [script, file, sha]);
    assert.equal(readFileSync(file, 'utf8'), stampPage(page, sha));
    writeFileSync(file, '<html><head></head></html>');
    const r = spawnSync('node', [script, file, sha]);
    assert.notEqual(r.status, 0);
    assert.equal(readFileSync(file, 'utf8'), '<html><head></head></html>');
  } finally {
    rmSync(file, { force: true });
    rmSync(dir, { recursive: true });
  }
});
