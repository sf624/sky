#!/usr/bin/env node
// Stamps the published copy of index.html with the commit it was built from, so that a
// browser never mixes a new index.html with an old cached sky.css or module (GitHub Pages
// lets browsers cache files for about ten minutes):
//   - <meta name="sky-version" content="SHA"> at the end of the head;
//   - ?v=SHA on the address of every file of the page's own that a <link> or <script> tag
//     names (the sky.css link, the modulepreload links, the module script js/main.js, a
//     link to a shader's file in glsl/);
//   - an import map, <script type="importmap">, that maps every file of js/ to itself with
//     ?v=SHA ("./js/state.js": "./js/state.js?v=SHA"), for the modules that a module imports
//     (no tag names them). It stands before the first modulepreload link and the module tag:
//     older engines take one map only, before any module load, and newer ones drop a later
//     map's rules for addresses already resolved. A module's "./state.js" is resolved against
//     the module's own address first, then matched as a URL against the keys (resolved against
//     the page), so the keys hold at the site's root and under pr/N/ alike. Each preload's
//     address is the one the map gives, so no module is fetched twice. (A browser without
//     import maps takes the element for data and fetches the imported modules without ?v=.)
// The shaders' files (glsl/, fetched by js/shaders.js) need nothing more: the loader appends
// the meta's commit to their addresses. The stamp checks instead that the loader's list
// (SHADER_FILES) and the files of glsl/ are the same, so that no file is left out of the
// fetch and none is fetched that is not published.
// Only the published copy is stamped (the pages workflow runs this); the sources carry no
// stamp. Running it twice gives the same file. It exits non-zero when the page has no
// sky.css link, or when the result does not hold (a file of js/ missing from the map, the map
// after a module link, an address of the page's own without the stamp or not in js/ or glsl/,
// a file of glsl/ the loader does not list, or the other way round), so that a page stamped
// wrong cannot be published unnoticed.
//
// Usage: node tools/stamp.mjs <index.html> <sha>   (it reads the js/ and glsl/ folders beside index.html)
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shaderLoader } from './ref/air.mjs';

const META = /<meta name="sky-version" content="[^"]*">\n?/;
// The address of a file of the page's own (relative: no scheme, no "//", no query but an
// old ?v=) in an href or src of a <link> or <script> tag: CSS, JS or a shader's GLSL.
export const OWN = /(<(?:link|script)\b[^>]*?\s(?:href|src)=")(?![a-z][\w+.-]*:|\/\/)([^"?#]+\.(?:css|js|glsl))(?:\?v=[0-9a-f]+)?(")/g;
const CSS = /<link rel="stylesheet" href="sky\.css[?"]/;
// The import map as the stamp writes it (one line, and its newline), and the first module link
// or module tag, before which it goes.
const MAP = /<script type="importmap">[^<]*<\/script>\n?/g;
const MODULE = /<link rel="modulepreload"|<script type="module"/;

// An address with the commit in its query (the form the import map gives too).
export const versioned = (url, sha) => `${url}?v=${sha}`;

// The files of js/ beside a page (the folder of its index.html), as the page names them: js/a.js, sorted.
export function pageModules(dir) {
  const js = join(dir, 'js');
  return existsSync(js) ? readdirSync(js).filter((f) => f.endsWith('.js')).sort().map((f) => `js/${f}`) : [];
}

// The files of glsl/ beside a page, its subfolders' too, as the loader names them (relative to glsl/: a.glsl,
// scene/b.glsl), sorted.
export function shaderFilesOnDisk(dir) {
  const glsl = join(dir, 'glsl');
  return existsSync(glsl) ? readdirSync(glsl, { recursive: true }).filter((f) => f.endsWith('.glsl')).map((f) => f.split(sep).join('/')).sort() : [];
}

// The loader's list of shader files (SHADER_FILES of the page's js/shaders.js; none before step 4 of #4) against the
// files of glsl/ on disk. Returns the problems found ([] when none).
export function shaderListProblems(listed, onDisk) {
  const problems = [];
  if (new Set(listed).size !== listed.length) problems.push('the loader lists a shader file twice');
  for (const f of onDisk) if (!listed.includes(f)) problems.push(`glsl/${f} is not in the loader's list (js/shaders.js)`);
  for (const f of listed) if (!onDisk.includes(f)) problems.push(`the loader lists glsl/${f}, not a file of glsl/`);
  return problems;
}

// The loader's list of a page (the path of its index.html): SHADER_FILES of its js/shaders.js, or [] for a page
// without one.
export const listedShaders = (file) => shaderLoader(file)?.SHADER_FILES || [];

// The import map for these files of js/ (js/a.js, ...) at this commit, on one line.
export const importMap = (files, sha) =>
  `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(files.map((f) => [`./${f}`, versioned(`./${f}`, sha)])) })}</script>`;

// What a page stamped at this commit must hold, for these files of js/: the commit's meta; one
// import map, before the first module link or tag, that maps every file and nothing else to itself
// at this commit; every address of the page's own stamped, each JS one a file of js/, and each GLSL one a file of
// glsl/ (shaders: the files of glsl/, as shaderFilesOnDisk gives them). Returns the problems found ([] when none).
export function stampProblems(html, sha, files, shaders = []) {
  const problems = [];
  if (!html.includes(`<meta name="sky-version" content="${sha}">`)) problems.push('no sky-version meta of this commit');
  const maps = [...html.matchAll(MAP)], first = html.search(MODULE);
  if (files.length || first >= 0) {
    if (maps.length !== 1) problems.push(`${maps.length} import maps, not one`);
    else {
      if (first >= 0 && maps[0].index > first) problems.push('the import map stands after a module link or tag');
      const map = JSON.parse(maps[0][0].replace(/^<script type="importmap">|<\/script>\n?$/g, '')).imports || {};
      for (const f of files) if (map[`./${f}`] !== versioned(`./${f}`, sha)) problems.push(`${f} is not in the import map at ${sha}`);
      for (const k of Object.keys(map)) if (!files.includes(k.replace(/^\.\//, ''))) problems.push(`the import map names ${k}, not a file of js/`);
    }
  }
  for (const m of html.matchAll(OWN)) {
    if (!m[0].endsWith(`?v=${sha}"`)) problems.push(`${m[2]} is not stamped`);
    if (m[2].endsWith('.js') && !files.includes(m[2])) problems.push(`a tag names ${m[2]}, not a file of js/`);
    if (m[2].endsWith('.glsl') && !shaders.includes(m[2].replace(/^glsl\//, ''))) problems.push(`a tag names ${m[2]}, not a file of glsl/`);
  }
  return problems;
}

// files: the page's files of js/ (pageModules of its folder); none for a page without modules. shaders: its files
// of glsl/ (shaderFilesOnDisk).
export function stampPage(html, sha, files = [], shaders = []) {
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error(`not a commit: ${sha}`);
  if (!CSS.test(html)) throw new Error('no <link rel="stylesheet" href="sky.css"> in the page');
  if (html.indexOf('</head>') < 0) throw new Error('no </head> in the page');
  // The text is handled as a whole and only these places change.
  // (Replacement functions, so that "$" in them means nothing.)
  let out = html.replace(MAP, '').replace(OWN, (_, a, url, c) => `${a}${versioned(url, sha)}${c}`);
  const e = out.indexOf('</head>');
  const head = out.slice(0, e).replace(META, '');
  out = `${head}<meta name="sky-version" content="${sha}">\n${out.slice(e)}`;
  const at = out.search(MODULE);
  if (files.length && at < 0) throw new Error('files in js/ but no module link or tag in the page');
  if (at >= 0) out = out.slice(0, at) + importMap(files, sha) + '\n' + out.slice(at);
  const problems = stampProblems(out, sha, files, shaders);
  if (problems.length) throw new Error(problems.join('; '));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, sha] = process.argv.slice(2);
  if (!file || !sha) { console.error('usage: node tools/stamp.mjs <index.html> <sha>'); process.exit(2); }
  try {
    const dir = dirname(file), shaders = shaderFilesOnDisk(dir);
    const problems = shaderListProblems(listedShaders(file), shaders);
    if (problems.length) throw new Error(problems.join('; '));
    writeFileSync(file, stampPage(readFileSync(file, 'utf8'), sha, pageModules(dir), shaders));
  } catch (err) { console.error(`stamp: ${err.message}`); process.exit(1); }
}
