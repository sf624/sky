// The views of the refactor proof exist in views.json, repeat none, and reach the main paths of the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROOF_VIEWS, viewNames, view } from '../lib/run.mjs';

test('every view of the proof is in views.json, once', () => {
  const names = PROOF_VIEWS.split(',');
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.ok(viewNames().includes(n), n);
});

test('the proof covers day, dusk, night, thin clouds, cruising height, stratosphere and orbit', () => {
  const q = (n) => new URLSearchParams(view(n).q);
  const names = PROOF_VIEWS.split(',');
  const alts = names.map((n) => +(q(n).get('alt') || 0));
  assert.ok(names.includes('dusk') && names.includes('night-dark') && names.includes('cirrus1'));
  assert.ok(alts.some((a) => a >= 11) && alts.some((a) => a >= 20) && alts.some((a) => a >= 40));
});
