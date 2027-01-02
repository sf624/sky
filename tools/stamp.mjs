#!/usr/bin/env node
// Stamps the published copy of index.html with the commit it was built from, so that a
// browser never mixes a new index.html with an old cached sky.css or module (GitHub Pages
// lets browsers cache files for about ten minutes):
//   - <meta name="sky-version" content="SHA"> at the end of the head;
//   - ?v=SHA on the address of every file of the page's own that a <link> or <script> tag
//     names (the sky.css link, the modulepreload links, the module script js/main.js, a
//     link to a shader's file in glsl/ or to a data file in data/);
//   - an import map, <script type="importmap">, that maps every file of js/ to itself with
//     ?v=SHA ("./js/state.js": "./js/state.js?v=SHA"), for the modules that a module imports
//     (no tag names them). It stands before the first modulepreload link and the module tag:
//     older engines take one map only, before any module load, and newer ones drop a later
//     map's rules for addresses already resolved. A module's "./state.js" is resolved against
//     the module's own address first, then matched as a URL against the keys (resolved against
//     the page), so the keys hold at the site's root and under pr/N/ alike. Each preload's
//     address is the one the map gives, so no module is fetched twice. (A browser without
//     import maps takes the element for data and fetches the imported modules without ?v=.)
// The shaders' files (glsl/) and the data files (data/, the star catalogue), fetched by
// js/shaders.js, need nothing more: the loader appends the meta's commit to their addresses.
// The stamp checks instead that the loader's lists (SHADER_FILES, DATA_FILES) and the files
// of glsl/ and data/ are the same, so that no file is left out of the fetch and none is
// fetched that is not published.
// Only the published copy is stamped (the pages workflow runs this); the sources carry no
// stamp. Running it twice gives the same file. It exits non-zero when the page has no
// sky.css link, or when the result does not hold (a file of js/ missing from the map, the map
// after a module link, an address of the page's own without the stamp or not in js/, glsl/ or
// data/, a file of glsl/ or data/ the loader does not list, or the other way round), so that a
// page stamped wrong cannot be published unnoticed.
//
// Usage: node tools/stamp.mjs <index.html> <sha>   (it reads the js/, glsl/ and data/ folders beside index.html)
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shaderLoader } from './lib/shader-loader.mjs';

const META = /<meta name="sky-version" content="[^"]*">\n?/;
// The address of a file of the page's own (relative: no scheme, no "//", no query but an
// old ?v=) in an href or src of a <link> or <script> tag: CSS, JS, a shader's GLSL or a data file's bytes.
export const OWN = /(<(?:link|script)\b[^>]*?\s(?:href|src)=")(?![a-z][\w+.-]*:|\/\/)([^"?#]+\.(?:css|js|glsl|bin))(?:\?v=[0-9a-f]+)?(")/g;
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

// The data files beside a page (data/, its subfolders' too), as the loader names them (relative to data/: stars.bin),
// sorted; not the notices (*.md) that say what a file holds, which the page does not fetch.
export function dataFilesOnDisk(dir) {
  const data = join(dir, 'data');
  return existsSync(data) ? readdirSync(data, { recursive: true }).filter((f) => !f.endsWith('.md') && statSync(join(data, f)).isFile())
    .map((f) => f.split(sep).join('/')).sort() : [];
}

// A list of the loader's (the files of `folder` it fetches: SHADER_FILES for glsl/, DATA_FILES for data/; none before
// steps 4 and 7 of #4) against the files of that folder on disk. Returns the problems found ([] when none).
export function listProblems(listed, onDisk, folder = 'glsl') {
  const problems = [];
  if (new Set(listed).size !== listed.length) problems.push(`the loader lists a file of ${folder}/ twice`);
  for (const f of onDisk) if (!listed.includes(f)) problems.push(`${folder}/${f} is not in the loader's list (js/shaders.js)`);
  for (const f of listed) if (!onDisk.includes(f)) problems.push(`the loader lists ${folder}/${f}, not a file of ${folder}/`);
  return problems;
}

// The loader's lists of a page (the path of its index.html): SHADER_FILES and DATA_FILES of its js/shaders.js, or []
// for a page without one or without that list.
export const listedShaders = (file) => shaderLoader(file)?.SHADER_FILES || [];
export const listedData = (file) => shaderLoader(file)?.DATA_FILES || [];

// The import map for these files of js/ (js/a.js, ...) at this commit, on one line.
export const importMap = (files, sha) =>
  `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(files.map((f) => [`./${f}`, versioned(`./${f}`, sha)])) })}</script>`;

// What a page stamped at this commit must hold, for these files of js/: the commit's meta; one
// import map, before the first module link or tag, that maps every file and nothing else to itself
// at this commit; every address of the page's own stamped, each JS one a file of js/, each GLSL one a file of
// glsl/ (shaders: the files of glsl/, as shaderFilesOnDisk gives them), and each .bin one a file of data/ (data: as
// dataFilesOnDisk gives them). Returns the problems found ([] when none).
export function stampProblems(html, sha, files, shaders = [], data = []) {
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
    if (m[2].endsWith('.bin') && !(m[2].startsWith('data/') && data.includes(m[2].slice(5)))) problems.push(`a tag names ${m[2]}, not a file of data/`);
  }
  return problems;
}

// files: the page's files of js/ (pageModules of its folder); none for a page without modules. shaders: its files
// of glsl/ (shaderFilesOnDisk). data: its files of data/ (dataFilesOnDisk).
export function stampPage(html, sha, files = [], shaders = [], data = []) {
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
  const problems = stampProblems(out, sha, files, shaders, data);
  if (problems.length) throw new Error(problems.join('; '));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, sha] = process.argv.slice(2);
  if (!file || !sha) { console.error('usage: node tools/stamp.mjs <index.html> <sha>'); process.exit(2); }
  try {
    const dir = dirname(file), shaders = shaderFilesOnDisk(dir), data = dataFilesOnDisk(dir);
    const problems = [...listProblems(listedShaders(file), shaders, 'glsl'), ...listProblems(listedData(file), data, 'data')];
    if (problems.length) throw new Error(problems.join('; '));
    writeFileSync(file, stampPage(readFileSync(file, 'utf8'), sha, pageModules(dir), shaders, data));
  } catch (err) { console.error(`stamp: ${err.message}`); process.exit(1); }
}
