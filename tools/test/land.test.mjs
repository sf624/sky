// Unit tests of the land probe's JS (?land=1), read out of index.html: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, loadPage } from '../ref/air.mjs';

// A function of the page's script, by its first line, to the first line that closes it at the same indent.
function piece(text, head) {
  const a = text.indexOf(head);
  assert.ok(a >= 0, `${head} not found`);
  const b = text.indexOf('\n  };\n', a);
  return text.slice(a, b + 5);
}

test('the land\'s three spectra: each has its channel\'s colour in the sun, and white is flat', () => {
  const P = loadPage(PAGE), text = fs.readFileSync(PAGE, 'utf8');
  const landBasis = new Function('W', 'WL', piece(text, 'const landBasis = () => {') + 'return landBasis;')(P.W, P.WL);
  const B = landBasis();
  assert.equal(B.length, 36);
  const white = P.W.map((w) => w.reduce((a, x) => a + x, 0));
  for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) {
    const seen = P.W[c].reduce((a, w, l) => a + w * B[12 * i + l], 0) / white[c];
    assert.ok(Math.abs(seen - (i === c ? 1 : 0)) < 1e-6, `spectrum ${i} in channel ${c}: ${seen}`);
  }
  for (let l = 0; l < 12; l++) assert.ok(Math.abs(B[l] + B[12 + l] + B[24 + l] - 1) < 1e-6, `white at ${P.WL[l]} nm`);
});

test('the land\'s frame: the eye\'s up at lat and lon, west and south level, and the way flown moves it', () => {
  const text = fs.readFileSync(PAGE, 'utf8'), RAD = Math.PI / 180, RG = 6360;
  const make = new Function('state', 'RG', 'RAD', piece(text, 'const landFrame = () => {') + 'return landFrame;');
  const at = (lat, lon, way) => make({ lat, lon, landWay: way }, RG, RAD)();
  const geo = (v) => [Math.asin(v[2]) / RAD, Math.atan2(v[1], v[0]) / RAD];
  for (const [lat, lon] of [[35, 135], [-33.9, 18.4], [0, -179.9], [64, -21]]) {
    const F = at(lat, lon, [0, 0]);
    const [la, lo] = geo(F.slice(3, 6));
    assert.ok(Math.abs(la - lat) < 1e-4 && Math.abs(lo - lon) < 1e-4, `up at ${la}, ${lo} for ${lat}, ${lon}`);
    // West has no z and lies towards smaller longitudes; south points down the axis.
    assert.ok(Math.abs(F[2]) < 1e-7);
    const w = geo([F[3] + 0.01 * F[0], F[4] + 0.01 * F[1], F[5] + 0.01 * F[2]].map((x, _, v) => x / Math.hypot(...v)));
    assert.ok(w[1] < lon || lon < -179, `west of ${lon}: ${w[1]}`);
    assert.ok(F[8] < 0, 'south is towards the south pole');
  }
  // 111.0 km south (z) is a degree of latitude less; 100 km west at 60 N two of longitude less, about.
  const s = geo(at(35, 135, [0, RG * RAD]).slice(3, 6));
  assert.ok(Math.abs(s[0] - 34) < 1e-4 && Math.abs(s[1] - 135) < 1e-4, `south: ${s}`);
  const w = geo(at(60, 10, [2 * RG * RAD * 0.5, 0]).slice(3, 6));
  assert.ok(Math.abs(w[0] - 60) < 1e-4 && Math.abs(w[1] - 8) < 1e-3, `west: ${w}`);
});
