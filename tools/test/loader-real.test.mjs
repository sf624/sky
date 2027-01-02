import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { assemble } from '../../js/glsl.js';
import * as page from '../../js/shaders.js';
import { shaderLoader } from '../lib/shader-loader.mjs';
import { shaderLoader as referenceShaderLoader } from '../ref/air.mjs';

// Each filename's index is its source number in the joined text.
const shaderSources = [
  ['noise', ['noise.glsl', 'ihash.glsl']],
  ['rolls', ['rolls.glsl', 'ihash.glsl']],
  ['ice', ['ice.glsl', 'ihash.glsl']],
  ['waves', ['waves.glsl', 'ihash.glsl']],
  ['far', ['far.glsl', 'ihash.glsl']],
  ['aurora', ['aurora.glsl']],
  ['fs', [
    'scene.glsl',
    'scene/head.glsl',
    'scene/air.glsl',
    'tone.glsl',
    'scene/night.glsl',
    'scene/light.glsl',
    'scene/air-table.glsl',
    'scene/helpers.glsl',
    'hash.glsl',
    'ihash.glsl',
    'scene/clouds/weather.glsl',
    'scene/clouds/shape.glsl',
    'scene/clouds/maps.glsl',
    'scene/middle.glsl',
    'scene/clouds/shadows.glsl',
    'scene/clouds/march.glsl',
    'scene/clouds/mist.glsl',
    'scene/sea.glsl',
    'scene/cirrus/sheets.glsl',
    'scene/cirrus/ice.glsl',
    'scene/cirrus/march.glsl',
    'scene/distance.glsl',
    'scene/pass/cirrus.glsl',
    'scene/pass/shadow-map.glsl',
    'scene/pass/tops-map.glsl',
    'scene/pass/air-table.glsl',
    'scene/pass/sky-light.glsl',
    'scene/pass/view-ray.glsl',
    'scene/pass/clouds.glsl',
    'scene/pass/mid-map.glsl',
    'scene/pass/middle.glsl',
    'scene/land.glsl',
    'scene/pass/relief.glsl',
    'scene/main.glsl',
  ]],
  ['mean', ['mean.glsl', 'hash.glsl']],
  ['show', ['show.glsl', 'hash.glsl']],
  ['enlarge', ['enlarge.glsl', 'hash.glsl']],
  ['dazzle', ['dazzle.glsl', 'tone.glsl', 'window.glsl']],
  ['meter', ['meter.glsl', 'tone.glsl']],
  ['wing', ['wing.glsl', 'tone.glsl']],
  ['pane', ['pane.glsl', 'tone.glsl', 'window.glsl']],
  ['cupola', ['cupola.glsl']],
];

const expectedShaderFiles = [...new Set(shaderSources.flatMap(([, files]) => files))];
const expectedDataFiles = ['stars.bin'];

function assertTuples(label, actual, expected) {
  assert.deepEqual(actual.map(([id]) => id), expected.map(([id]) => id), `${label} shader IDs differ`);
  for (const [index, [id, text, files]] of actual.entries()) {
    const [, expectedText, expectedFiles] = expected[index];
    assert.ok(text === expectedText, `${label} ${id} joined text differs`);
    assert.deepEqual(files, expectedFiles, `${label} ${id} source filenames differ`);
  }
}

function checkLoader(label, loader, sources, expected) {
  assert.deepEqual(loader.SHADER_FILES, expectedShaderFiles, `${label} SHADER_FILES differs`);
  assert.deepEqual(loader.DATA_FILES, expectedDataFiles, `${label} DATA_FILES differs`);
  const tuples = [...loader.joinShaders(sources)].map(([id, { text, files }]) => [id, text, files]);
  assertTuples(label, tuples, expected);
  return tuples;
}

test('both tool entry points and the page module join the real shaders in source order', () => {
  const indexPath = fileURLToPath(new URL('../../index.html', import.meta.url));
  const glsl = new URL('../../glsl/', import.meta.url);
  const sources = new Map(expectedShaderFiles.map(file => [file, readFileSync(new URL(file, glsl), 'utf8')]));
  const expected = shaderSources.map(([id, files]) => [id, assemble(files[0], sources).text, files]);

  const shared = shaderLoader(indexPath);
  const tuples = checkLoader('shared loader', shared, sources, expected);
  checkLoader('reference re-export', referenceShaderLoader(indexPath), sources, expected);
  checkLoader('page module', page, sources, expected);

  const [, , dazzleFiles] = tuples.find(([id]) => id === 'dazzle');
  const [root, tone, window] = dazzleFiles;
  const swapped = tuples.map(tuple => tuple[0] === 'dazzle'
    ? [tuple[0], tuple[1], [root, window, tone]]
    : tuple);
  assert.throws(() => assertTuples('swapped', swapped, expected), {
    code: 'ERR_ASSERTION',
    message: /^swapped dazzle source filenames differ(?:\r?\n|$)/,
    operator: 'deepStrictEqual',
    actual: [root, window, tone],
    expected: [root, tone, window],
  });

  console.log('LOADER ' + JSON.stringify({
    ids: tuples.map(([id]) => id),
    shaderCount: tuples.length,
    shaderFileCount: shared.SHADER_FILES.length,
    dataFileCount: shared.DATA_FILES.length,
    sourceFileCounts: tuples.map(([, , files]) => files.length),
    dazzleFiles,
  }));
});
