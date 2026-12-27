// Unit tests of the white balance under a low deck (balanceFor), read out of index.html with the tables of the air
// it reads: node --test tools/test/*.test.mjs
// balance-before.json holds the balance of main before #205 on a spread of cases (BEFORE_CASES), made once from
// that page: BALANCE_BEFORE=path/to/its/index.html node --test tools/test/balance.test.mjs writes it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, pageText } from '../ref/air.mjs';

const TEXT = pageText(PAGE);
const TABLE = new URL('./balance-before.json', import.meta.url);
const slice = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a >= 0, `${from.trim()} not found`);
  assert.ok(b > a, `${to.trim()} not found after ${from.trim()}`);
  return text.slice(a, b);
};
const cut = (from, to) => slice(TEXT, from, to);
// One line of a page's script that starts with `start` (a constant or a helper it defines).
const lineOf = (text, start) => {
  const a = text.indexOf('\n' + start);
  assert.ok(a >= 0, `${start} not found`);
  return text.slice(a + 1, text.indexOf('\n', a + 1)) + '\n';
};
const RAD = Math.PI / 180, dir = el => [0, Math.sin(el * RAD), Math.cos(el * RAD)];
const smooth = x => { const f = Math.min(1, Math.max(0, x)); return f * f * (3 - 2 * f); };

// A page's balance on a page state of its own (the eye, the sun, the moon, the clouds): the block of the atmosphere
// (its tables, built once) and the block of the balance, with the page's own helpers.
function load(text = TEXT) {
  const AIR = slice(text, '// ---------- The atmosphere (the same model as the shader) ----------', '// Axes: x west, y up, z south.');
  const BALANCE = slice(text, '  // The white balance (uBalance)', "  // A camera's saturation (uSaturation)");
  const HELPERS = ['  const RAD =', '  const NIGHT =', '  const smooth01 =', '  const midUniform ='].map(s => lineOf(text, s)).join('')
    // Older pages have a fixed minimum base and need none of the height helpers.
    + (text.includes('  const lowTop =') ? slice(text, '  const ramp =', '  const setMid =') : '');
  const state = { cloud: 1, alt: 0.3, sun: [0, 1, 0], sunOn: 1, moon: [0, -1, 0], moonI: 0, haze: 1, mid: 0,
    midLayer: { form: 1, base: 5.2, depth: null }, low: { base: 0, depth: 1, form: 0, smooth: 0, towers: 1 } };
  const src = 'const moonAirFor = () => 1;\n' + HELPERS + AIR + BALANCE +
    'return { balanceFor, dayLights, buildDepths, buildMultiScatter, DAY_BALANCE,' +
    ' deck: typeof lowDeck === "function" ? () => lowCover() * lowOver(state.alt) * lowDeck() : () => 0,' +
    ' DECK_LIGHT: typeof DECK_LIGHT === "undefined" ? null : DECK_LIGHT };';
  const P = new Function('state', src)(state);
  for (const _ of P.buildDepths());
  for (const _ of P.buildMultiScatter(1));
  P.state = state;
  P.day = P.dayLights();
  // The balance in a case: the sun at sun degrees (its light fading out under -18 as the page's: state.sunOn), the
  // full moon at moon degrees (none under the horizon), the low layer's amount and form, the eye's height, the
  // middle layer's amount, the meter's light est.
  P.at = ({ sun, moon = -10, cloud = 1, form = 0, alt = 0.3, mid = 0, est = [1, 1, 1] }) => {
    Object.assign(state, { sun: dir(sun), sunOn: smooth((sun + 21.5) / 3), moon: dir(moon), moonI: moon > 0 ? 2e-6 : 0,
      cloud, alt, haze: 1, mid, midLayer: { form: 1, base: 5.2, depth: null },
      low: { base: 0, depth: 1, form, smooth: 0, towers: 1 } });
    return P.balanceFor(est, P.day);
  };
  return P;
}

// The cases of the table of main's balance: the sun from 60 degrees to 15 down (and the full moon up at dusk and
// at night), the low layer's amount 0 to 1 (and its form other than 0), the eye from 0.3 to 400 km, without and
// with a middle sheet, with a meter's light that is not grey.
const EST = [1.25, 1, 0.8];
const BEFORE_CASES = (() => {
  const out = [];
  const lights = [[60], [20], [8.6], [3], [-1], [-5], [-10], [-15], [-12, 20], [-15, 22], [-18, 26], [-50, 58]];
  for (const [sun, moon] of lights) for (const cloud of [0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) {
    for (const alt of [0.3, 1, 3, 11, 400]) for (const mid of [0, 0.8]) out.push({ sun, moon, cloud, alt, mid });
  }
  for (const form of [-0.3, 0.3]) for (const sun of [30, 3, -10]) for (const cloud of [0.2, 0.3, 0.5, 0.7, 0.9]) {
    for (const alt of [0.3, 1, 3]) out.push({ sun, cloud, form, alt });
  }
  return out.map(c => ({ ...c, est: EST }));
})();
const key = c => JSON.stringify([c.sun, c.moon ?? null, c.cloud, c.form ?? 0, c.alt, c.mid ?? 0]);
if (process.env.BALANCE_BEFORE) {
  const B = load(pageText(process.env.BALANCE_BEFORE));
  fs.writeFileSync(TABLE, JSON.stringify({ about: 'balanceFor of main before #205 on BEFORE_CASES of balance.test.mjs (gains RGB)',
    gains: BEFORE_CASES.map(c => B.at(c)) }) + '\n');
}
const BEFORE = JSON.parse(fs.readFileSync(TABLE, 'utf8')).gains;
const before = c => {
  const i = BEFORE_CASES.findIndex(b => key(b) === key(c));
  assert.ok(i >= 0, `no case ${key(c)} in the table`);
  return BEFORE[i];
};

test('the light under a deck: the shader draws the base with the gains the balance takes, stated once', () => {
  // Until #205 the shader's base had the sun's part times BELOW = 0.5 and the balance's estimate of the light under
  // the deck did not: the drawn base was bluer than the balance took it (blue over red 1.26 against 1.16 at a sun
  // 8.6 degrees up), and the balance moved by some 4 % where a camera would take most of the blue out.
  const fsText = cut('<script id="fs"', '</script>');
  assert.ok(!/\bBELOW\b/.test(fsText.replace(/SCALE_BELOW|TOPS_BELOW/g, '')), 'fs still has a gain BELOW of its own');
  for (const name of ['DECK_LIGHT', 'SKY_UNIT']) assert.ok(!new RegExp(`const\\s+\\w+\\s+${name}\\b`).test(fsText), `fs defines ${name} itself`);
  const through = fsText.slice(fsText.indexOf('vec2 throughDeck('), fsText.indexOf('}', fsText.indexOf('vec2 throughDeck(')));
  assert.match(through, /return vec2\(DECK_LIGHT\.x \* mu0 .*, DECK_LIGHT\.y \* tDown \* esc\);/, 'throughDeck takes DECK_LIGHT');
  assert.match(TEXT, /DECK_LIGHT: `vec2\(\$\{DECK_LIGHT\.map\(glslFloat\)\}\)`, SKY_UNIT: glslFloat\(SKY_UNIT\)/, 'fs is compiled with the script\'s DECK_LIGHT and SKY_UNIT');
  // By the moon fs lights a low cloud by SKY_UNIT of 2 cloudSky (it has the drawn sky's light for the sun only):
  // the balance under a deck takes the moon's sky light so (lightThrough's moonSky, addLevel's cloudSky).
  assert.match(fsText, /SKY_UNIT \* sAmb \* \(2\.0 \* uMoonI \* msM\[k\]/, 'fs lights the low clouds by the moon with SKY_UNIT of 2 cloudSky');
  const BALANCE = cut('  // The white balance (uBalance)', "  // A camera's saturation (uSaturation)");
  assert.match(BALANCE, /lightThrough\(LOW_LAYER\[0\] \+ state\.low\.base, DECK_LIGHT, day, true\)/, 'the balance takes DECK_LIGHT at the base, the moon as fs');
  assert.match(BALANCE, /if \(cloudSky\) addTable\(msData, cloudIndex, alt, mu, scale \* \(slab \? slab\[1\] : 1\) \* 2 \* SKY_UNIT \/ 4, out, true\);/,
    'the moon\'s sky light under a deck as fs draws it');
  // Under a closed deck over the eye the balance follows the deck's light alone, whatever the meter saw.
  const P = load();
  for (const sun of [60, 8.6, 1, -15]) {
    const a = P.at({ sun, moon: -sun, est: [1, 1, 1] }), b = P.at({ sun, moon: -sun, est: [0.6, 1, 1.8] });
    a.forEach((g, c) => assert.ok(Math.abs(g - b[c]) < 1e-12, `the meter's light counts under a closed deck, sun ${sun}`));
  }
  assert.deepEqual(P.DECK_LIGHT, [0.5, 1.06]);
});

test('where the deck has no share the balance is main\'s, case by case', () => {
  // The table holds main's balance before #205 (balance-before.json). Where the deck has no share (an amount of 0.5
  // and under with the layer's form 0, the eye over the tops, or a form under 0 keeping the layer heaps), the
  // balance is the same to the last bit. A form over 0 gives the layer a deck's share at 0.5 and under too, as it
  // makes the layer a sheet in fs.
  const P = load();
  let same = 0, formDeck = 0;
  BEFORE_CASES.forEach((c, i) => {
    const now = P.at(c), deck = P.deck();
    if (deck > 0) {
      if (c.form > 0 && c.cloud <= 0.5) formDeck++;
      return;
    }
    assert.ok(!(c.cloud > 0.5 && !c.form && c.alt < 1), `no deck's share in ${key(c)}`);
    assert.deepEqual(now, BEFORE[i], `the balance in ${key(c)}`);
    same++;
  });
  assert.ok(same > 750, `${same} cases without a deck's share`);
  assert.ok(formDeck > 0, 'a form over 0 gives a deck\'s share at 0.5 and under');
});

test('under a deck by the moon, the sun well down, the balance is main\'s', () => {
  // fs lights the deck's base by the moon's beam through it (DECK_LIGHT.x: the clouds' light is the moon's then)
  // and by SKY_UNIT of 2 cloudSky through it (DECK_LIGHT.y). Taken with the sky's light of the sun's tables instead,
  // the estimate was brighter and bluer than fs draws that light, and the balance under a closed deck by a full
  // moon went from 1.15 (blue over red) to 0.96: the night under a deck turned warm.
  const P = load();
  for (const [sun, moon] of [[-15, 22], [-18, 26], [-50, 58]]) for (const cloud of [0.7, 0.9, 1]) for (const alt of [0.3, 1]) {
    const c = { sun, moon, cloud, alt, mid: 0, est: EST }, now = P.at(c), was = before(c);
    now.forEach((g, k) => assert.ok(Math.abs(Math.log(g / was[k])) < 0.01, `${key(c)}: ${now.map(v => v.toFixed(3))} against ${was.map(v => v.toFixed(3))}`));
  }
});

test('the balance under a deck goes over smoothly with the cover, the eye\'s height, the sun and the moon', () => {
  // No step: from 0.5 to 1 by 0.01 and from 0.3 to 2.2 km by 0.02, each step of the gains (in log) is within a
  // bound, and so is each step of the sun from 60 degrees to 8 down by 0.25, and through dusk from 10 degrees up
  // to 24 down by 0.25 with a full moon rising.
  const P = load(), log = b => [Math.log(b[0] / b[1]), Math.log(b[2] / b[1])];
  const worst = { cloud: 0, alt: 0, sun: 0, dusk: 0 };
  const step = (a, b, k) => { worst[k] = Math.max(worst[k], ...log(a).map((x, c) => Math.abs(x - log(b)[c]))); };
  for (const sun of [60, 30, 8.6, 2, -2]) {
    for (let alt = 0.3; alt <= 2.2; alt += 0.1) {
      let prev = null;
      for (let cloud = 0.5; cloud <= 1.0001; cloud += 0.01) {
        const b = P.at({ sun, cloud, alt });
        if (prev) step(prev, b, 'cloud');
        prev = b;
      }
    }
    for (const cloud of [0.6, 0.8, 1]) {
      let prev = null;
      for (let alt = 0.3; alt <= 2.2; alt += 0.02) {
        const b = P.at({ sun, cloud, alt });
        if (prev) step(prev, b, 'alt');
        prev = b;
      }
    }
  }
  for (const cloud of [0.6, 0.8, 1]) {
    let prev = null;
    for (let sun = 60; sun >= -8; sun -= 0.25) {
      const b = P.at({ sun, cloud });
      if (prev) step(prev, b, 'sun');
      prev = b;
    }
  }
  for (const cloud of [0.8, 1]) {
    let prev = null;
    for (let sun = 10; sun >= -24; sun -= 0.25) {
      const b = P.at({ sun, moon: 8 - sun, cloud });
      if (prev) step(prev, b, 'dusk');
      prev = b;
    }
  }
  // (Main at #204: 0.0116, 0.0116 and 0.0112, by the low layer's cover and the sun going under; now 0.0146, 0.0134
  // and 0.0108. Through dusk the largest step is where the moon's light takes over from the twilight's, the sun 12
  // to 14 degrees down: main 0.0335, now 0.0338.)
  assert.ok(worst.cloud < 0.015, `a step of ${worst.cloud.toFixed(4)} over 0.01 of cover`);
  assert.ok(worst.alt < 0.015, `a step of ${worst.alt.toFixed(4)} over 20 m of height`);
  assert.ok(worst.sun < 0.015, `a step of ${worst.sun.toFixed(4)} over 0.25 degrees of the sun`);
  assert.ok(worst.dusk < 0.035, `a step of ${worst.dusk.toFixed(4)} over 0.25 degrees of the sun by the moon`);
});

test('under a closed deck at a low sun the balance takes most of the blue out; by day little changes', () => {
  // The base under a closed deck with the sun 8.6 degrees up is blue over red 1.26 to 1.29 in linear light. The
  // owner's choice (#205): balanced as a camera would, grey to faintly blue-grey (1.2 to 1.35 as shown, after the
  // saturation and the look), not neutral: a blue over red gain of about 0.86 to 0.94 (now 0.873: 1.22 to 1.25 as
  // shown). Main at #204 gave 1.105 (1.78 to 1.89 as shown). By day (the sun 60 degrees up) the gain stays near
  // daylight's.
  const P = load(), br = b => b[2] / b[0];
  const c = sun => ({ sun, cloud: 1, alt: 0.3, mid: 0, est: EST });
  const low = br(P.at(c(8.6))), was = br(before(c(8.6))), day = br(P.at(c(60))), dayWas = br(before(c(60)));
  assert.ok(was > 1.09 && was < 1.12, `main's gain at a low sun ${was.toFixed(3)}`);
  assert.ok(low > 0.86 && low < 0.94, `the gain at a low sun ${low.toFixed(3)}`);
  assert.ok(Math.abs(day / dayWas - 1) < 0.04, `the gain by day ${day.toFixed(3)} against ${dayWas.toFixed(3)}`);
});

test('the deck\'s gains reach the shader as the script has them: float literals without loss', () => {
  // fs is compiled with DECK_LIGHT and SKY_UNIT written by the script (glslFloat): a decimal point always (GLSL ES
  // 3.00 reads 1 as an int), and no rounding (toFixed(2) would have made a later 0.125 into 0.13, the shader and the
  // balance apart without a word).
  const a = TEXT.indexOf('    const glslFloat = x => {'), b = TEXT.indexOf('\n    };', a);
  assert.ok(a >= 0 && b > a, 'glslFloat not found');
  const glslFloat = new Function(TEXT.slice(a, b) + '\n    };\nreturn glslFloat;')();
  const LITERAL = /^-?(\d+\.\d*|\.\d+)([eE][+-]?\d+)?$/;
  for (const x of [0.5, 1.06, 0.35, 0.125, 1, 0, -2, 6371, 2 / 3, 0.1 + 0.2, 1e-7, 2.5e-6, 1.5e21]) {
    const s = glslFloat(x);
    assert.match(s, LITERAL, `${x} as ${s}`);
    assert.equal(Number(s), x, `${x} read back from ${s}`);
  }
  assert.equal(glslFloat(0.125), '0.125');
  assert.equal(glslFloat(1), '1.0');
  assert.equal(glslFloat(1e-7), '1.0e-7');
  assert.throws(() => glslFloat(NaN));
  assert.throws(() => glslFloat(Infinity));
});
