// Unit tests of pageText (tools/ref/air.mjs): the page's text as one string, its module put back in its place, as
// the tools read the JS and the shaders out of it: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PAGE, pageText } from '../ref/air.mjs';

test("this repository's page: js/main.js put back as the inline script it was", () => {
  const html = fs.readFileSync(PAGE, 'utf8'), main = fs.readFileSync(path.join(path.dirname(PAGE), 'js/main.js'), 'utf8');
  const text = pageText(PAGE);
  assert.ok(html.includes('<script type="module" src="js/main.js"></script>'));
  assert.ok(!text.includes('<script type="module"'));
  assert.ok(text.includes(`<script>\n${main}</script>`));
  assert.equal(text.length, html.length - '<script type="module" src="js/main.js"></script>'.length + `<script>\n${main}</script>`.length);
});

test('a page of one file is read as it is; a module stamped, or missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-text-'));
  const file = path.join(dir, 'index.html');
  try {
    const one = '<body>\n<script>\n(() => {})();\n</script>\n</body>\n';
    fs.writeFileSync(file, one);
    assert.equal(pageText(file), one);
    fs.mkdirSync(path.join(dir, 'js'));
    fs.writeFileSync(path.join(dir, 'js', 'main.js'), '(() => {})();\n');
    fs.writeFileSync(file, '<body>\n<script type="module" src="js/main.js?v=abcdef1"></script>\n</body>\n');
    assert.equal(pageText(file), one);
    fs.writeFileSync(file, '<body>\n<script type="module" src="js/gone.js"></script>\n</body>\n');
    assert.throws(() => pageText(file), /js\/gone\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
