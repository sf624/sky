// compile() of js/compiler.js is sent to its worker as text: no module binding and no window goes with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(import.meta.dirname, '../../js/compiler.js'), 'utf8');
let installed = true;
try {
  import.meta.resolve('eslint');
} catch (e) {
  if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
  installed = false;
}
const skip = !installed && 'ESLint is not installed';

async function scopeCheck() {
  const { Linter } = await import('eslint');
  const { default: globals } = await import('globals');
  // Inline comments must not disable the check or declare globals.
  const lint = (text, config) => new Linter()
    .verify(text, { ...config, linterOptions: { noInlineConfig: true } })
    .filter((m) => m.severity === 2);

  const inspect = (text) => {
    let found;
    const probe = {
      create(context) {
        const code = context.sourceCode, blobs = [];
        return {
          NewExpression(node) { if (node.callee.name === 'Blob') blobs.push(node); },
          'Program:exit'(program) {
            const all = program.body.filter((n) => n.type === 'FunctionDeclaration' && n.id.name === 'compile');
            if (all.length !== 1) return;
            const [fn] = all;
            const own = code.getDeclaredVariables(fn).find((v) => v.name === 'compile');
            const parts = blobs[0]?.arguments[0]?.elements;
            const call = parts?.[1];
            found = {
              text: code.getText(fn),
              range: fn.range,
              id: fn.id.range,
              body: fn.body.range[0] + 1,
              sent: blobs.length === 1 && parts?.length === 3
                && parts[0]?.value === '(' && parts[2]?.value === ')();'
                && call?.type === 'CallExpression' && call.arguments.length === 0
                && call.callee.property?.name === 'toString'
                && own.references.some((r) => r.identifier === call.callee.object),
              captured: code.getScope(fn).through
                .filter((r) => r.resolved?.defs.length && r.resolved !== own)
                .map((r) => r.identifier.name),
            };
          },
        };
      },
    };
    const errors = lint(text, {
      languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
      plugins: { local: { rules: { probe } } },
      rules: { 'local/probe': 'error' },
    });
    assert.deepEqual(errors, [], 'compiler.js drift: it does not parse');
    assert.ok(found, 'compiler.js drift: expected one top-level function compile()');
    assert.ok(found.sent, 'compiler.js drift: expected one Blob made of (, compile.toString(), )();');
    return found;
  };

  const check = (text) => {
    const { text: fn, captured } = inspect(text);
    const missing = lint(`(${fn})();`, {
      languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: globals.worker },
      rules: { 'no-undef': ['error', { typeof: true }] },
    }).map((m) => (!m.fatal && /'(.+?)'/.exec(m.message)?.[1]) || m.message);
    return { captured: [...new Set(captured)].sort(), missing: [...new Set(missing)].sort() };
  };
  return { inspect, check };
}

test('compile() uses only its own names and worker globals', { skip }, async () => {
  const { check } = await scopeCheck();
  assert.deepEqual(check(source), { captured: [], missing: [] });
});

test('the check rejects captured and window names, and allows worker names', { skip }, async () => {
  const { inspect, check } = await scopeCheck();
  const { body } = inspect(source);
  const mutate = (inside, outside) => check(`${source.slice(0, body)}\n${inside}\n${source.slice(body)}\n${outside}\n`);
  // [inside compile(), added to the module, captured, missing in the worker]
  for (const [inside, outside, captured, missing] of [
    ['MODULE_ONLY;', 'const MODULE_ONLY = 1;', ['MODULE_ONLY'], ['MODULE_ONLY']],
    ['(() => () => MODULE_LATE);', 'let MODULE_LATE;', ['MODULE_LATE'], ['MODULE_LATE']],
    ['importedProbe();', `import { importedProbe } from './probe.js';`, ['importedProbe'], ['importedProbe']],
    ['fetch;', 'const fetch = 0;', ['fetch'], []],
    ['window.innerWidth; document.title; localStorage.length;', '', [], ['document', 'localStorage', 'window']],
    ['typeof window;', '', [], ['window']],
    ['assignedNowhere = 1;', '', [], ['assignedNowhere']],
    ['/* global document */ /* eslint-disable */ document;', '', [], ['document']],
    ['self.postMessage(0); postMessage(0); setTimeout(() => {}, 0); importScripts(); new OffscreenCanvas(1, 1);', '', [], []],
    ['navigator.hardwareConcurrency; performance.now(); new Float32Array(1); globalThis; fetch; compile;', '', [], []],
    ['{ const window = 0; window; }', 'const unrelated = 0;', [], []],
  ]) assert.deepEqual(mutate(inside, outside), { captured, missing }, inside);
});

test('a changed way of making the worker is an error', { skip }, async () => {
  const { inspect } = await scopeCheck();
  const { id, range } = inspect(source);
  const replace = ([from, to], text) => source.slice(0, from) + text + source.slice(to);
  const sent = 'compile.toString()';
  assert.ok(source.includes(sent));
  for (const changed of [
    '',
    replace(id, 'renamed'),
    replace(range, 'const compile = () => {};'),
    source.replace(sent, 'other.toString()'),
    source.replace(sent, `setup, ${sent}`),
    `${source}\nnew Blob([]);\n`,
    `${source}\n{`,
  ]) assert.throws(() => inspect(changed), /compiler.js drift/);
});
