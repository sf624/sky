// Unit test of tools/look.json: its notes name pull requests (#N), never commits. node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const LOOK = new URL('../look.json', import.meta.url);
// Hex words that are not commits (none so far).
const ALLOWED = new Set([]);

test('look.json names no commit by its SHA: every pull request is merged by rebase, which rewrites the SHAs', () => {
  const found = [];
  const walk = (x, path) => {
    if (typeof x === 'string') {
      for (const m of x.match(/\b[0-9a-f]{7,12}\b/g) || []) if (/\d/.test(m) && /[a-f]/.test(m) && !ALLOWED.has(m)) found.push(`${path}: ${m}`);
    } else if (x && typeof x === 'object') for (const k of Object.keys(x)) { walk(k, `${path}.${k} (key)`); walk(x[k], `${path}.${k}`); }
  };
  walk(JSON.parse(fs.readFileSync(LOOK, 'utf8')), '');
  assert.deepEqual(found, [], 'name the pull request (#N) instead of the commit');
});
