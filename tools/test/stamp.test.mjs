import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stampPage } from '../stamp.mjs';

const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const sha = '0123456789abcdef0123456789abcdef01234567';
const META = `<meta name="sky-version" content="${sha}">\n`;

test('the sources carry no stamp', () => {
  assert.ok(!page.includes('sky-version'));
  assert.ok(page.includes('<link rel="stylesheet" href="sky.css">'));
});

test('stamps the real page in two places and nothing else', () => {
  const out = stampPage(page, sha);
  const back = out.replace(META, '').replace(`sky.css?v=${sha}"`, 'sky.css"');
  assert.equal(back, page); // byte for byte outside the two places
  assert.ok(out.includes(`href="sky.css?v=${sha}"`));
  assert.ok(out.indexOf(META) < out.indexOf('</head>'));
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
