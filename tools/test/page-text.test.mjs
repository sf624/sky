// Unit tests of pageText (tools/ref/air.mjs): the page's text as one string, its modules joined and put back in the
// module tag's place, as the tools read the JS and the shaders out of it: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PAGE, pageText, joinModules, pageShaders, shaderLoader, shaderBlocks } from '../ref/air.mjs';

const JS = path.join(path.dirname(PAGE), 'js');
const IMPORT = /^import (?:\{[^}]*\} from )?'\.\/[^']+';$/, EXPORT = /^export \{[^}]*\};$/;

test("this repository's page: every module of js/ put back once, in place of the module tag, without import and export lines; the shaders' files before it", () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  const tag = '<script type="module" src="js/main.js"></script>';
  const text = pageText(PAGE);
  assert.ok(html.includes(tag));
  assert.ok(!text.includes('<script type="module"'));
  const at = html.indexOf(tag);
  assert.equal(text.slice(0, at), html.slice(0, at));
  assert.equal(text.slice(text.length - (html.length - at - tag.length)), html.slice(at + tag.length));
  // The shaders' files (step 4 of #4) as the blocks they were, before the modules' script.
  const blocks = shaderLoader(PAGE) ? shaderBlocks(pageShaders(PAGE)) : '';
  assert.equal(text.slice(at, at + blocks.length), blocks);
  const joined = text.slice(at + blocks.length, text.length - (html.length - at - tag.length));
  assert.ok(joined.startsWith('<script>\n') && joined.endsWith('</script>'));
  // Its lines are those of the files of js/, each file once, less the import and export lines.
  const lines = joined.slice('<script>\n'.length, -'</script>'.length).split('\n');
  const own = fs.readdirSync(JS).filter((f) => f.endsWith('.js')).flatMap((f) => fs.readFileSync(path.join(JS, f), 'utf8').split('\n').slice(0, -1));
  assert.deepEqual([...lines.slice(0, -1)].sort(), own.filter((l) => !IMPORT.test(l) && !EXPORT.test(l)).sort());
  assert.ok(!lines.some((l) => IMPORT.test(l) || EXPORT.test(l)));
  // js/main.js comes last: every module it imports runs before it.
  const main = fs.readFileSync(path.join(JS, 'main.js'), 'utf8').split('\n').filter((l) => !IMPORT.test(l));
  assert.equal(joined.slice(-'</script>'.length - main.join('\n').length, -'</script>'.length), main.join('\n'));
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

test('a split page: the modules joined depth first in the order of their imports, each once; a missing import fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-text-'));
  const file = path.join(dir, 'index.html'), js = (f, t) => fs.writeFileSync(path.join(dir, 'js', f), t);
  try {
    fs.mkdirSync(path.join(dir, 'js'));
    js('a.js', '  const A = 1;\nexport { A };\n');
    js('b.js', "import { A } from './a.js';\n  const B = A + 1;\nexport { B };\n");
    js('c.js', "import { A } from './a.js';\nimport { B } from './b.js';\n  const C = A + B;\nexport { C };\n");
    js('d.js', '  // d has no exports\n');
    js('main.js', "import { A } from './a.js';\nimport { C } from './c.js';\nimport './d.js';\n  console.log(A, C);\n");
    const page = '<body>\n<script>const T = 1;</script>\n<script type="module" src="js/main.js?v=abcdef1"></script>\n</body>\n';
    fs.writeFileSync(file, page);
    const body = '  const A = 1;\n  const B = A + 1;\n  const C = A + B;\n  // d has no exports\n  console.log(A, C);\n';
    assert.equal(pageText(file), page.replace(/<script type="module"[^>]*><\/script>/, `<script>\n${body}</script>`));
    assert.equal(joinModules(path.join(dir, 'js', 'main.js')), body);
    // a module imported twice (a.js by main, b and c) is joined once, where it runs first
    assert.equal(pageText(file).split('const A = 1;').length, 2);
    js('c.js', "import { A } from './a.js';\nimport { E } from './e.js';\n  const C = A + E;\nexport { C };\n");
    assert.throws(() => pageText(file), /e\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("this repository's page: its fifteen fragment shaders, in the page's order, each from its #version line", () => {
  const shaders = pageShaders(PAGE);
  assert.deepEqual([...shaders.keys()], ['noise', 'rolls', 'ice', 'waves', 'far', 'aurora', 'fs', 'mean', 'show', 'enlarge', 'dazzle', 'meter', 'wing', 'pane', 'cupola']);
  for (const [id, text] of shaders) {
    assert.ok(text.startsWith('#version 300 es\n'), id);
    assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), id);
  }
  // pageText holds each once, as a block
  const text = pageText(PAGE);
  for (const [id, t] of shaders) assert.equal(text.split(`<script id="${id}" type="x-shader/x-fragment">\n${t}</script>`).length, 2, id);
});

test("the shaders of a page: its blocks before step 4 of #4, its files of glsl/ after; pageText the same for both", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-text-'));
  const file = path.join(dir, 'index.html');
  try {
    fs.mkdirSync(path.join(dir, 'js'));
    fs.writeFileSync(path.join(dir, 'js', 'main.js'), '  const M = 1;\n');
    const a = '#version 300 es\nvoid main() {}\n', b = '#version 300 es\n// b\n';
    const blocks = `<script id="a" type="x-shader/x-fragment">\n${a}</script>\n\n<script id="b" type="x-shader/x-fragment">\n${b}</script>\n\n`;
    const tag = '<script type="module" src="js/main.js"></script>\n</body>\n';
    fs.writeFileSync(file, `<body>\n${blocks}${tag}`);
    const before = pageText(file);
    assert.deepEqual([...pageShaders(file)], [['a', a], ['b', b]]);
    assert.equal(shaderLoader(file), null);
    // The same shaders as files, listed and joined by js/shaders.js as the page's are (SHADER_FILES, joinShaders).
    fs.mkdirSync(path.join(dir, 'glsl', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'glsl', 'a.glsl'), a);
    fs.writeFileSync(path.join(dir, 'glsl', 'sub', 'b.glsl'), b);
    fs.writeFileSync(path.join(dir, 'js', 'shaders.js'), "  const SHADERS = { a: 'a.glsl', b: 'sub/b.glsl' };\n"
      + '  const SHADER_FILES = Object.values(SHADERS);\n'
      + '  const joinShaders = (files) => new Map(Object.entries(SHADERS).map(([id, f]) => [id, files.get(f)]));\n'
      + 'export { SHADERS, SHADER_FILES, joinShaders };\n');
    fs.writeFileSync(file, `<body>\n${tag}`);
    assert.deepEqual([...pageShaders(file)], [['a', a], ['b', b]]);
    assert.equal(pageText(file), before);
    // A file the list names that is not there; blocks beside the list.
    fs.rmSync(path.join(dir, 'glsl', 'sub', 'b.glsl'));
    assert.throws(() => pageShaders(file), /glsl\/sub\/b\.glsl/);
    fs.writeFileSync(path.join(dir, 'glsl', 'sub', 'b.glsl'), b);
    fs.writeFileSync(file, `<body>\n${blocks}${tag}`);
    assert.throws(() => pageShaders(file), /beside js\/shaders\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("the page's shader loader is read at once, as the page's own module would give it, on a Node without require() of an ES module", async () => {
  const S = shaderLoader(PAGE), M = await import('../../js/shaders.js');
  assert.deepEqual(S.SHADERS, M.SHADERS);
  assert.deepEqual(S.SHADER_FILES, M.SHADER_FILES);
  assert.equal(S.shaderUrl('scene.glsl', 'abc'), M.shaderUrl('scene.glsl', 'abc'));
  // Node 22.0 to 22.11 load no ES module with require(), nor a .js file of ES syntax without "type": "module".
  const air = new URL('../ref/air.mjs', import.meta.url).href, stamp = new URL('../stamp.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--no-experimental-require-module', '--no-experimental-detect-module', '--input-type=module', '-e',
    `import { pageShaders } from '${air}'; import { listedShaders } from '${stamp}';\n`
      + `const p = ${JSON.stringify(PAGE)}; console.log(pageShaders(p).size, listedShaders(p).length);`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `${Object.keys(S.SHADERS).length} ${S.SHADER_FILES.length}`);
});
