import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as shaders from '../../js/shaders.js';
import { PAGE, joinModules, shaderLoader } from '../lib/shader-loader.mjs';
import * as legacy from '../ref/air.mjs';
import { listedData, listedShaders } from '../stamp.mjs';

const local = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const moduleBody = (file) => readFileSync(file, 'utf8').split('\n')
  .filter((line) => !line.startsWith('import ') && !line.startsWith('export ')).join('\n');

test('the reference re-exports the shared reader and its dependency-first join', () => {
  assert.equal(PAGE, local('../../index.html'));
  assert.equal(legacy.PAGE, PAGE);
  assert.equal(legacy.joinModules, joinModules);
  assert.equal(legacy.shaderLoader, shaderLoader);

  const loader = local('../../js/shaders.js');
  const dependency = local('../../js/glsl.js');
  const visited = new Set();
  assert.equal(joinModules(loader, visited), moduleBody(dependency) + moduleBody(loader));
  assert.equal(joinModules(dependency, visited), '');
});

test('the shared reader gives the page exports and the stamp reads the same ordered lists', () => {
  const reader = shaderLoader();
  assert.deepEqual(Object.keys(reader).sort(), Object.keys(shaders).sort());
  assert.deepEqual(Object.entries(reader.SHADERS), Object.entries(shaders.SHADERS));
  assert.deepEqual(reader.SHADER_PARTS, shaders.SHADER_PARTS);
  assert.equal(reader.STARS, shaders.STARS);
  assert.deepEqual(reader.SHADER_FILES, shaders.SHADER_FILES);
  assert.deepEqual(reader.DATA_FILES, shaders.DATA_FILES);
  assert.deepEqual(listedShaders(PAGE), reader.SHADER_FILES);
  assert.deepEqual(listedData(PAGE), reader.DATA_FILES);
  assert.equal(reader.shaderUrl('scene.glsl', 'abcdef1'), shaders.shaderUrl('scene.glsl', 'abcdef1'));
  assert.equal(reader.dataUrl(reader.STARS), shaders.dataUrl(shaders.STARS));
});

test('the shared reader preserves joined scene text, source numbers and missing-include errors', () => {
  const reader = shaderLoader(PAGE);
  const files = new Map(shaders.SHADER_FILES.map((file) => [file, '#version 300 es\n']));
  files.set('scene.glsl', '#version 300 es\n\n#include "scene/head.glsl"\nvoid main() {}\n');
  files.set('scene/head.glsl', 'precision highp float;\n');

  const joined = reader.joinShaders(files);
  assert.deepEqual([...joined.keys()], Object.keys(shaders.SHADERS));
  const scene = joined.get('fs');
  assert.deepEqual(scene, shaders.joinShaders(files).get('fs'));
  assert.deepEqual(scene.files, ['scene.glsl', 'scene/head.glsl']);
  const lineMap = [...scene.text.matchAll(/^#line (\d+) (\d+)$/gm)]
    .map(([, line, source]) => [Number(line), Number(source)]);
  assert.deepEqual(lineMap, [[1, 1], [4, 0]]);

  files.delete('scene/head.glsl');
  assert.throws(() => reader.joinShaders(files), {
    message: 'The shader fs (glsl/scene.glsl) does not join: shader file scene/head.glsl is missing (included by scene.glsl:3)',
  });
});

test('a page path without a sibling shader loader gives the stamp empty lists', () => {
  const page = local('./index.html');
  assert.equal(shaderLoader(page), null);
  assert.deepEqual(listedShaders(page), []);
  assert.deepEqual(listedData(page), []);
});
