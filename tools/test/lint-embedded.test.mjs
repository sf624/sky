// ESLint's view of the browser scripts in tools/lib/d3d.mjs (tools/lib/embedded.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { embeddedScripts } from '../lib/embedded.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const file = path.join(root, 'tools/lib/d3d.mjs');
const source = fs.readFileSync(file, 'utf8');
let installed = true;
try {
  import.meta.resolve('eslint');
} catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  installed = false;
}

test('both templates are extracted, and drift is an error', () => {
  assert.equal(embeddedScripts(source).length, 2);
  for (const changed of [
    '',
    source.replace('<script>', '<script>` + EXTRA + `'),
    source.replace('const INJECT =', 'const HOOK ='),
    source + '\nconst EXTRA = `<script></script>`;\n',
    source.replace('${captureCanvas}', '${other}'),
  ]) assert.throws(() => embeddedScripts(changed), /embedded scripts/);
});

test('ESLint checks the module and its scripts at their lines', { skip: !installed && 'ESLint is not installed' }, async () => {
  const { ESLint } = await import('eslint');
  const lint = new ESLint({ cwd: root });
  const check = async (text) => (await lint.lintText(text, { filePath: file }))[0].messages.map((m) => [m.ruleId, m.line]);
  assert.deepEqual(await check(source), []);
  for (const anchor of ['<script>(() => {\n', '<script>(async () => {\n']) {
    assert.ok(source.includes(anchor));
    const line = source.slice(0, source.indexOf(anchor)).split('\n').length + 1;
    // process is a Node global: not one of the browser's.
    assert.deepEqual(await check(source.replace(anchor, anchor + 'process.exit();\n')), [['no-undef', line]]);
  }
  const end = source.split('\n').length;
  assert.deepEqual(await check(source + 'noSuchName();\n'), [['no-undef', end]]);
});
