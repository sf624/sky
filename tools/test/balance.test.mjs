// Unit tests of the white balance under a low deck (balanceFor), read out of index.html with the tables of the air
// it reads: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE } from '../ref/air.mjs';

const TEXT = fs.readFileSync(PAGE, 'utf8');
const cut = (from, to) => {
  const a = TEXT.indexOf(from), b = TEXT.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `${from.trim()} not found`);
  return TEXT.slice(a, b);
};
// One line of the page's script that starts with `start` (a constant or a helper it defines).
const line = start => {
  const a = TEXT.indexOf('\n' + start);
  assert.ok(a >= 0, `${start} not found`);
  return TEXT.slice(a + 1, TEXT.indexOf('\n', a + 1)) + '\n';
};

// The page's balance on a page state of its own (the eye, the sun, the clouds): the block of the atmosphere (its
// tables, built once) and the block of the balance, with the page's own helpers. edit changes the balance's text.
const AIR = cut('// ---------- The atmosphere (the same model as the shader) ----------', '// Axes: x west, y up, z south.');
const BALANCE = cut('  // The white balance (uBalance)', "  // A camera's saturation (uSaturation)");
const HELPERS = ['  const RAD =', '  const NIGHT =', '  const smooth01 =', '  const midUniform ='].map(line).join('');
function load(edit = s => s) {
  const state = { cloud: 1, alt: 0.3, sun: [0, 1, 0], sunOn: 1, moon: [0, -1, 0], moonI: 0, haze: 1, mid: 0,
    midLayer: { form: 1, base: 5.2, depth: null }, low: { base: 0, depth: 1, form: 0, smooth: 0, towers: 1 } };
  const src = 'const moonAirFor = () => 1;\n' + HELPERS + AIR + edit(BALANCE) +
    'return { balanceFor, dayLights, buildDepths, buildMultiScatter, msData, upData, DAY_BALANCE, DECK_LIGHT };';
  const P = new Function('state', src)(state);
  for (const _ of P.buildDepths());
  for (const _ of P.buildMultiScatter(1));
  P.state = state;
  P.day = P.dayLights();
  // The balance with the sun at el degrees, for the meter's light est.
  P.at = (el, est = [1, 1, 1]) => {
    state.sun = [0, Math.sin(el * Math.PI / 180), Math.cos(el * Math.PI / 180)];
    return P.balanceFor(est, P.day);
  };
  return P;
}
// The balance as main had it, before the deck's own light (#205): none of the deck's share.
const asBefore = () => load(s => s.replace('const lowDeck = () =>', 'const lowDeck = () => 0 &&'));

test('the light under a deck: the shader draws the base with the gains the balance takes, stated once', () => {
  // Until #205 the shader's base had the sun's part times BELOW = 0.5 and the balance's estimate of the light under
  // the deck did not: the drawn base was bluer than the balance took it (blue over red 1.26 against 1.16 at a sun
  // 8.6 degrees up), and the balance moved by some 4 % where a camera would take most of the blue out.
  const fsText = cut('<script id="fs"', '</script>');
  assert.ok(!/\bBELOW\b/.test(fsText.replace(/SCALE_BELOW|TOPS_BELOW/g, '')), 'fs still has a gain BELOW of its own');
  assert.ok(!/const\s+\w+\s+DECK_LIGHT/.test(fsText), 'fs defines DECK_LIGHT itself');
  const through = fsText.slice(fsText.indexOf('vec2 throughDeck('), fsText.indexOf('}', fsText.indexOf('vec2 throughDeck(')));
  assert.match(through, /return vec2\(DECK_LIGHT\.x \* mu0 .*, DECK_LIGHT\.y \* tDown \* esc\);/, 'throughDeck takes DECK_LIGHT');
  assert.match(TEXT, /DECK_LIGHT: `vec2\(\$\{DECK_LIGHT\.map\(/, 'fs is compiled with the script\'s DECK_LIGHT');
  assert.match(BALANCE, /lightThrough\(LOW_LAYER\[0\] \+ state\.low\.base, DECK_LIGHT, day\)/, 'the balance takes DECK_LIGHT at the base');
  // Under a closed deck over the eye the balance follows the deck's light alone, whatever the meter saw.
  const P = load();
  P.state.cloud = 1;
  P.state.alt = 0.3;
  for (const el of [60, 8.6, 1]) {
    const a = P.at(el, [1, 1, 1]), b = P.at(el, [0.6, 1, 1.8]);
    a.forEach((g, c) => assert.ok(Math.abs(g - b[c]) < 1e-12, `the meter's light counts under a closed deck, sun ${el}`));
  }
  assert.deepEqual(P.DECK_LIGHT, [0.5, 1.06]);
});

test('the deck changes nothing at a cover of 0.5 and under, nor over its tops', () => {
  const P = load(), Q = asBefore();
  for (const el of [60, 20, 8.6, 2, -2, -8]) {
    for (const [cloud, alt] of [[0, 0.3], [0.3, 0.3], [0.45, 0.8], [0.5, 0.3], [0.5, 1.5], [0.7, 2.0], [1, 2.0], [1, 3], [1, 11]]) {
      for (const R of [P, Q]) Object.assign(R.state, { cloud, alt });
      for (const est of [[1, 1, 1], [1.3, 1, 0.7]]) assert.deepEqual(P.at(el, est), Q.at(el, est), `cloud ${cloud}, ${alt} km, sun ${el}`);
    }
  }
});

test('the balance under a deck goes over smoothly with the cover, the eye\'s height and the sun', () => {
  // No step: from 0.5 to 1 by 0.01 and from 0.3 to 2.2 km by 0.02, each step of the gains (in log) is within a
  // bound, and so is each step of the sun from 60 degrees to 8 down by 0.25.
  const P = load(), log = b => [Math.log(b[0] / b[1]), Math.log(b[2] / b[1])];
  const worst = { cloud: 0, alt: 0, sun: 0 };
  const step = (a, b, k) => { worst[k] = Math.max(worst[k], ...log(a).map((x, c) => Math.abs(x - log(b)[c]))); };
  for (const el of [60, 30, 8.6, 2, -2]) {
    for (let a = 0.3; a <= 2.2; a += 0.1) {
      let prev = null;
      for (let c = 0.5; c <= 1.0001; c += 0.01) {
        Object.assign(P.state, { cloud: c, alt: a });
        const b = P.at(el);
        if (prev) step(prev, b, 'cloud');
        prev = b;
      }
    }
    for (const c of [0.6, 0.8, 1]) {
      let prev = null;
      for (let a = 0.3; a <= 2.2; a += 0.02) {
        Object.assign(P.state, { cloud: c, alt: a });
        const b = P.at(el);
        if (prev) step(prev, b, 'alt');
        prev = b;
      }
    }
  }
  for (const c of [0.6, 0.8, 1]) {
    let prev = null;
    Object.assign(P.state, { cloud: c, alt: 0.3 });
    for (let el = 60; el >= -8; el -= 0.25) {
      const b = P.at(el);
      if (prev) step(prev, b, 'sun');
      prev = b;
    }
  }
  // (Main at #204: 0.0116, 0.0116 and 0.0112, by the low layer's cover and the sun going under; now 0.0119, 0.0119
  // and 0.0108.)
  assert.ok(worst.cloud < 0.015, `a step of ${worst.cloud.toFixed(4)} over 0.01 of cover`);
  assert.ok(worst.alt < 0.015, `a step of ${worst.alt.toFixed(4)} over 20 m of height`);
  assert.ok(worst.sun < 0.015, `a step of ${worst.sun.toFixed(4)} over 0.25 degrees of the sun`);
});

test('under a closed deck at a low sun the balance takes most of the blue out; by day little changes', () => {
  // The base under a closed deck with the sun 8.6 degrees up is blue over red 1.26 to 1.29 in linear light. The
  // owner's choice (#205): balanced as a camera would, grey to faintly blue-grey (1.2 to 1.35 as shown, after the
  // saturation and the look), not neutral: a blue over red gain of about 0.86 to 0.94 (now 0.873: 1.22 to 1.25 as
  // shown). Main at #204 gave 1.105 (1.78 to 1.89 as shown). By day (the sun 78 degrees up) the gain stays near
  // daylight's (1.152; now 1.127).
  const P = load(), Q = asBefore();
  for (const R of [P, Q]) Object.assign(R.state, { cloud: 1, alt: 0.3 });
  const br = b => b[2] / b[0], low = br(P.at(8.6)), before = br(Q.at(8.6)), day = br(P.at(78)), dayBefore = br(Q.at(78));
  assert.ok(before > 1.09 && before < 1.12, `main's gain at a low sun ${before.toFixed(3)}`);
  assert.ok(low > 0.86 && low < 0.94, `the gain at a low sun ${low.toFixed(3)}`);
  assert.ok(Math.abs(day / dayBefore - 1) < 0.04, `the gain by day ${day.toFixed(3)} against ${dayBefore.toFixed(3)}`);
});

test('the deck\'s gains reach the shader as the script has them: float literals without loss', () => {
  // fs is compiled with DECK_LIGHT written by the script (glslFloat): a decimal point always (GLSL ES 3.00 reads 1
  // as an int), and no rounding (toFixed(2) would have made a later 0.125 into 0.13, the shader and the balance
  // apart without a word).
  const a = TEXT.indexOf('    const glslFloat = x => {'), b = TEXT.indexOf('\n    };', a);
  assert.ok(a >= 0 && b > a, 'glslFloat not found');
  const glslFloat = new Function(TEXT.slice(a, b) + '\n    };\nreturn glslFloat;')();
  const LITERAL = /^-?(\d+\.\d*|\.\d+)([eE][+-]?\d+)?$/;
  for (const x of [0.5, 1.06, 0.125, 1, 0, -2, 6371, 2 / 3, 0.1 + 0.2, 1e-7, 2.5e-6, 1.5e21]) {
    const s = glslFloat(x);
    assert.match(s, LITERAL, `${x} as ${s}`);
    assert.equal(Number(s), x, `${x} read back from ${s}`);
  }
  assert.equal(glslFloat(0.125), '0.125');
  assert.equal(glslFloat(1), '1.0');
  assert.equal(glslFloat(1e-7), '1.0e-7');
  assert.throws(() => glslFloat(NaN));
  assert.throws(() => glslFloat(Infinity));
  assert.match(TEXT, /DECK_LIGHT: `vec2\(\$\{DECK_LIGHT\.map\(glslFloat\)\}\)`/, 'fs takes DECK_LIGHT through glslFloat');
});
