import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ORBIT_KM, QUALITY, ROLLS, ROLLS_SOFT, ROLL_TEXEL, ROLL_DRAWS } from '../../js/constants.js';
import { sceneSource } from '../../js/gl.js';
import { assemble, nameLog, withDefines } from '../../js/glsl.js';
import { SHADERS, SHADER_PARTS } from '../../js/shaders.js';
import { findings, validationTexts } from '../lib/glsl.mjs';

const sceneFile = SHADERS.fs;
const rollsFile = SHADERS.rolls;
const files = new Map([sceneFile, ...SHADER_PARTS[sceneFile], rollsFile].map(file => [
  file, readFileSync(new URL(`../../glsl/${file}`, import.meta.url), 'utf8'),
]));
const scene = assemble(sceneFile, files);
const rolls = assemble(rollsFile, files);
const joined = new Map([['fs', scene], ['rolls', rolls]]);
const sceneBodies = [false, true].map(mid => sceneSource(scene.text.trim() + '\n', mid));
const reset = '#line 2 0\n';
const vertex = '#version 300 es\nlayout(location = 0) in vec2 p;\nvoid main() { gl_Position = vec4(p, 0.0, 1.0); }';

// Build the renderer's source for the selected device and pass from the joined scene.
function fragment(level, { mid = false, pass = [], fine = true, mrt = 7, software = true,
  state = mid ? 'all' : 'cruise' } = {}) {
  const q = QUALITY[level];
  const rollSize = software ? ROLLS_SOFT : q.rolls;
  const defs = { ...q.fs, ORBIT_KM: `vec2(${ORBIT_KM.map(k => k.toFixed(1))})`, DECK_LIGHT: 'vec2(0.5,1.06)', SKY_UNIT: '0.35' };
  if (q.pass > 1) defs.Q_PASS = q.pass.toFixed(1);
  if (q.ciPass > q.pass) defs.Q_CI_PASS = q.ciPass.toFixed(1);
  if (q.ciPass > 1) defs.Q_CI_JITTER = 1;
  if (q.frame < 1) defs.Q_FRAME = q.frame.toFixed(2);
  if (fine && q.airLut) {
    const [az, el, s] = q.airLut;
    Object.assign(defs, { Q_AIR_LUT: 1, Q_LUT_AZ: az, Q_LUT_EL: el, Q_LUT_S: s, Q_LUT_MRT: mrt });
  }
  if (mid && rollSize !== ROLLS) defs.Q_ROLL_KM = (rollSize * ROLL_TEXEL).toFixed(1);
  defs.WEAK_LOOK = 'vec3(0.3, 0.8, 0.30000000000000004)';
  const directives = [...Object.entries(defs).map(([k, v]) => `${k} ${v}`), ...pass].map(d => `#define ${d}`).join('\n');
  const name = 'fs' + (pass.length ? ` (${pass.join(', ')})` : '') + (mid ? ' with middle clouds' : '');
  return Object.freeze({ id: 'fs', name, level, state, text: withDefines(sceneBodies[Number(mid)], directives) });
}

function assertTextOrder(texts, expected) {
  assert.equal(texts.size, expected.length);
  [...texts.keys()].forEach((text, i) => assert.ok(text === expected[i], `validation input ${i} differs`));
}

test('validation adds the exact renderer fallback sources in collection order with provenance', () => {
  const highPass = { mid: true, pass: ['MID_PASS'] };
  const maxMap = { mid: true, pass: ['MID_MAP', 'CELLS'] };
  const lowLand = { pass: ['LAND_PASS', 'AERIAL'], state: 'aerial' };
  const highAir = { mid: true, pass: ['AIR_LUT'], mrt: 4 };
  const nativeScene = { mid: true, software: false };
  const high = fragment('high', highPass);
  const max = fragment('max', maxMap);
  const low = fragment('low', lowLand);
  const air = fragment('high', highAir);
  const native = fragment('high', nativeScene);
  const programs = Object.freeze([high, fragment('high', { ...highPass, state: 'land-all' }), max,
    low, fragment('low', { ...lowLand, mrt: 4 }), air, native]);
  const collected = [vertex, ...new Set(programs.map(p => p.text))];
  const texts = validationTexts(Object.freeze({ programs, vertex: Object.freeze([vertex]) }), joined);

  const highDefault = fragment('high', { ...highPass, software: false }).text;
  const highNoFine = fragment('high', { ...highPass, fine: false }).text;
  const maxDefault = fragment('max', { ...maxMap, software: false }).text;
  const maxNoFine = fragment('max', { ...maxMap, fine: false }).text;
  const lowNoFine = fragment('low', { ...lowLand, fine: false }).text;
  const airDefault = fragment('high', { ...highAir, software: false }).text;
  const nativeNoFine = fragment('high', { ...nativeScene, fine: false }).text;
  const highCombined = fragment('high', { ...highPass, fine: false, software: false }).text;
  const maxCombined = fragment('max', { ...maxMap, fine: false, software: false }).text;
  // The old validation inputs missed midLink's high MID_PASS on hardware even though they had the software pass.
  assert.ok(!collected.includes(highDefault));
  assertTextOrder(texts, [...collected, highDefault, highNoFine, maxDefault, maxNoFine, lowNoFine, airDefault,
    nativeNoFine, highCombined, maxCombined]);
  assert.deepEqual(texts.get(high.text).programs, [
    'fs (MID_PASS) with middle clouds at high (all)', 'fs (MID_PASS) with middle clouds at high (land-all)',
  ]);
  assert.deepEqual(texts.get(highDefault), { kind: 'frag', files: scene.files, programs: [
    'validation-only default Q_ROLL_KM from fs (MID_PASS) with middle clouds at high (all)',
    'validation-only default Q_ROLL_KM from fs (MID_PASS) with middle clouds at high (land-all)',
  ] });
  assert.equal(texts.get(lowNoFine).programs.length, 2);

  const body = text => text.slice(text.indexOf(reset));
  for (const [variant, original] of [[highDefault, high], [highNoFine, high], [maxDefault, max], [maxNoFine, max],
    [lowNoFine, low], [airDefault, air], [nativeNoFine, native], [highCombined, high], [maxCombined, max]]) {
    assert.ok(body(variant) === body(original.text), 'the line reset and joined body are preserved');
    assert.equal(texts.get(variant).files, scene.files);
  }
  assert.ok(body(highDefault).includes('#ifndef Q_ROLL_KM\n#define Q_ROLL_KM 128.0\n#endif'));
  assert.ok(/#ifndef Q_AIR_LUT\n#define Q_AIR_LUT 0\b/.test(body(highNoFine)));
  const middle = 'scene/middle.glsl';
  const number = scene.files.indexOf(middle);
  const line = files.get(middle).split('\n').indexOf('#define Q_ROLL_KM 128.0') + 1;
  assert.ok(number > 0 && line > 0 && body(highDefault).includes(`#line 1 ${number}\n`));
  assert.deepEqual(findings(`ERROR: ${number}:${line}: marker`, texts.get(highDefault).files, nameLog),
    [`ERROR: ${middle}:${line}: marker`]);

  const added = [...texts.values()].slice(collected.length);
  console.log('VARIANTS '+JSON.stringify({
    defaultRoll: added.filter(t => t.programs[0].startsWith('validation-only default Q_ROLL_KM ')).length,
    noFine: added.filter(t => t.programs[0].startsWith('validation-only no-fine ')).length,
    total: added.length,
  }));
});

test('validation reuses collected fallbacks and leaves lower-quality rolls and roll draws alone', () => {
  const midMap = { mid: true, pass: ['MID_MAP'] };
  const programs = [
    fragment('high', midMap), fragment('high', { ...midMap, software: false }),
    fragment('high', { ...midMap, fine: false }), fragment('high', { ...midMap, fine: false, software: false }),
    fragment('mid', midMap), fragment('mid', { ...midMap, software: false }),
    fragment('low', { ...midMap, fine: false }), fragment('low', { ...midMap, fine: false, software: false }),
  ];
  const draw = `ROLL_${ROLL_DRAWS[0]}`;
  programs.push({ id: 'rolls', name: `rolls (${draw})`, level: 'high', state: 'all',
    text: withDefines(rolls.text, `#define ${draw}`) });
  const texts = validationTexts({ programs, vertex: [] }, joined);
  assertTextOrder(texts, programs.map(p => p.text));
  for (const p of programs) assert.deepEqual(texts.get(p.text).programs, [`${p.name} at ${p.level} (${p.state})`]);
});

test('validation leaves absent, malformed and body-only renderer directives alone', () => {
  const options = { mid: true, pass: ['MID_PASS'] };
  const software = fragment('high', options);
  const hardware = fragment('high', { ...options, software: false });
  const noFine = fragment('high', { ...options, software: false, fine: false });
  const programs = [
    sceneBodies[1],
    software.text.replace(reset, ''),
    software.text.replace(reset, '#line 3 0\n'),
    software.text.replace(reset, '#define Q_ROLL_KM 32.0\n' + reset),
    software.text.replace('#define Q_ROLL_KM 32.0\n', '// #define Q_ROLL_KM 32.0\n'),
    hardware.text.replace('#define Q_LUT_S 64\n', ''),
    noFine.text.replace(reset, reset + '#if 0\n#define Q_ROLL_KM 32.0\n#define Q_AIR_LUT 1\n'
      + '#define Q_LUT_AZ 128\n#define Q_LUT_EL 128\n#define Q_LUT_S 64\n#define Q_LUT_MRT 7\n#endif\n'),
  ].map(text => ({ ...software, text }));
  assertTextOrder(validationTexts({ programs, vertex: [] }, joined), programs.map(p => p.text));
});

test('validation derives exact hardware no-fine sources from software fragments alone', () => {
  const passes = [[], ['MID_PASS'], ['MID_MAP'], ['CELLS'], ['MID_PASS', 'CELLS'], ['MID_MAP', 'CELLS']];
  const middle = 'scene/middle.glsl';
  const source = scene.files.indexOf(middle);
  const line = files.get(middle).split('\n').indexOf('#define Q_ROLL_KM 128.0') + 1;
  assert.ok(source > 0 && line > 0);

  for (const [level, mrt] of [['high', 4], ['high', 7], ['max', 4], ['max', 7]]) {
    for (const pass of passes) {
      const options = { mid: true, pass, mrt };
      const software = fragment(level, options);
      const hardware = fragment(level, { ...options, software: false });
      const noFine = fragment(level, { ...options, fine: false });
      const combined = fragment(level, { ...options, software: false, fine: false });
      const texts = validationTexts({ programs: [software], vertex: [] }, joined);
      assertTextOrder(texts, [software.text, hardware.text, noFine.text, combined.text]);

      const entry = texts.get(combined.text);
      assert.deepEqual(entry, { kind: 'frag', files: scene.files, programs: [
        `validation-only no-fine (Q_AIR_LUT off) with default Q_ROLL_KM from ${software.name} at ${level} (all)`,
      ] });
      const resetAt = combined.text.indexOf(reset);
      assert.ok(resetAt > 0);
      assert.doesNotMatch(combined.text.slice(0, resetAt), /^#define (?:Q_AIR_LUT|Q_LUT_(?:AZ|EL|S|MRT)|Q_ROLL_KM)\b/m);
      assert.ok(combined.text.slice(resetAt) === software.text.slice(software.text.indexOf(reset)));
      assert.deepEqual(findings(`ERROR: ${source}:${line}: marker`, entry.files, nameLog),
        [`ERROR: ${middle}:${line}: marker`]);
    }
  }
});

test('validation keeps an incomplete software table and deduplicates the hardware no-fine source', () => {
  const options = { mid: true, pass: ['MID_PASS'] };
  const software = fragment('high', options);
  const malformed = { ...software, text: software.text.replace('#define Q_LUT_S 64\n', '') };
  assert.ok(malformed.text !== software.text);
  const repeat = { ...software, state: 'land-all' };
  const hardware = fragment('high', { ...options, software: false }).text;
  const noFine = fragment('high', { ...options, fine: false }).text;
  const combined = fragment('high', { ...options, software: false, fine: false });

  const texts = validationTexts({ programs: [software, malformed, repeat], vertex: [] }, joined);
  assertTextOrder(texts, [software.text, malformed.text, hardware, noFine, combined.text]);
  assert.deepEqual(texts.get(combined.text).programs, ['all', 'land-all'].map(state =>
    `validation-only no-fine (Q_AIR_LUT off) with default Q_ROLL_KM from ${software.name} at high (${state})`));

  const collected = validationTexts({ programs: [software, malformed, combined, repeat], vertex: [] }, joined);
  assertTextOrder(collected, [software.text, malformed.text, combined.text, hardware, noFine]);
  assert.deepEqual(collected.get(combined.text).programs, [`${combined.name} at high (all)`]);
});

test('validation adds the 64 km hardware roll to low and mid middle-cloud passes', () => {
  for (const [level, pass] of [['low', ['MID_PASS']], ['mid', ['MID_MAP', 'CELLS']]]) {
    for (const mrt of [7, 4]) {
      const options = { mid: true, pass, mrt };
      const software = fragment(level, options);
      const hardware = fragment(level, { ...options, software: false });
      const noFine = fragment(level, { ...options, fine: false });
      const combined = fragment(level, { ...options, software: false, fine: false });
      const repeat = { ...software, state: 'land-all' };
      const texts = validationTexts({ programs: [software, repeat], vertex: [] }, joined);
      const expected = level === 'low' ? [software, noFine, hardware, combined] : [software, hardware];
      assertTextOrder(texts, expected.map(p => p.text));
      const label = level === 'low' ? 'no-fine (Q_AIR_LUT off) with Q_ROLL_KM 64.0' : 'Q_ROLL_KM 64.0';
      assert.deepEqual(texts.get(combined.text), {
        kind: 'frag', files: scene.files, programs: ['all', 'land-all'].map(state =>
          `validation-only ${label} from ${software.name} at ${level} (${state})`),
      });
      assert.deepEqual(texts.get(software.text).programs, ['all', 'land-all'].map(state =>
        `${software.name} at ${level} (${state})`));
    }
  }
});

test('validation combines four-target air tables with hardware rolls and retains provenance across duplicates', () => {
  for (const level of ['low', 'high', 'max']) {
    const options = { mid: true, pass: ['AIR_LUT'] };
    const software = fragment(level, options);
    const softwareFour = fragment(level, { ...options, mrt: 4 });
    const hardware = fragment(level, { ...options, software: false });
    const hardwareFour = fragment(level, { ...options, mrt: 4, software: false });
    const control = fragment(level, { pass: ['AIR_LUT'], mrt: 4 });
    const rollLabel = level === 'low' ? 'Q_ROLL_KM 64.0' : 'default Q_ROLL_KM';
    const label = (variant, p) => `validation-only ${variant} from ${p.name} at ${level} (${p.state})`;

    const single = validationTexts({ programs: [software, control], vertex: [] }, joined);
    assertTextOrder(single, [software, control, softwareFour, hardware, hardwareFour].map(p => p.text));
    assert.deepEqual(single.get(hardwareFour.text), { kind: 'frag', files: scene.files,
      programs: [label(`Q_LUT_MRT 4 with ${rollLabel}`, software)] });
    const fourSeed = validationTexts({ programs: [softwareFour], vertex: [] }, joined);
    assertTextOrder(fourSeed, [softwareFour.text, hardwareFour.text]);

    const programs = [software, hardware, softwareFour, control];
    const merged = validationTexts({ programs, vertex: [] }, joined);
    assertTextOrder(merged, [...programs, hardwareFour].map(p => p.text));
    assert.deepEqual([...merged.get(hardwareFour.text).programs].sort(), [
      label('Q_LUT_MRT 4', hardware), label(rollLabel, softwareFour), label(`Q_LUT_MRT 4 with ${rollLabel}`, software),
    ].sort());

    const collectedPrograms = [...programs, hardwareFour];
    const collected = validationTexts({ programs: collectedPrograms, vertex: [] }, joined);
    assertTextOrder(collected, collectedPrograms.map(p => p.text));
    for (const p of collectedPrograms) {
      assert.deepEqual(collected.get(p.text).programs, [`${p.name} at ${level} (${p.state})`]);
    }
  }
});
