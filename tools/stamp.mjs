#!/usr/bin/env node
// Stamps the published copy of index.html with the commit it was built from, so that a
// browser never mixes a new index.html with an old cached sky.css or module (GitHub Pages
// lets browsers cache files for about ten minutes):
//   - <meta name="sky-version" content="SHA"> at the end of the head;
//   - ?v=SHA on the address of every file of the page's own that a <link> or <script> tag
//     names (the sky.css link, the modulepreload link, the module script js/main.js).
// Only the published copy is stamped (the pages workflow runs this); the sources carry no
// stamp. Running it twice gives the same file. It exits non-zero when the page has no
// sky.css link, so that an unstamped page cannot be published unnoticed.
// Modules that a module imports are not named by a tag: when there are more (step 3b of #4),
// an import map written here maps each js/*.js to versioned(its address, SHA).
//
// Usage: node tools/stamp.mjs <index.html> <sha>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const META = /<meta name="sky-version" content="[^"]*">\n?/;
// The address of a file of the page's own (relative: no scheme, no "//", no query but an
// old ?v=) in an href or src of a <link> or <script> tag: CSS or JS.
export const OWN = /(<(?:link|script)\b[^>]*?\s(?:href|src)=")(?![a-z][\w+.-]*:|\/\/)([^"?#]+\.(?:css|js))(?:\?v=[0-9a-f]+)?(")/g;
const CSS = /<link rel="stylesheet" href="sky\.css[?"]/;

// An address with the commit in its query (the form an import map will give too).
export const versioned = (url, sha) => `${url}?v=${sha}`;

export function stampPage(html, sha) {
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error(`not a commit: ${sha}`);
  if (!CSS.test(html)) throw new Error('no <link rel="stylesheet" href="sky.css"> in the page');
  if (html.indexOf('</head>') < 0) throw new Error('no </head> in the page');
  // The text is handled as a whole and only these places change.
  // (A replacement function, so that "$" in it means nothing.)
  let out = html.replace(OWN, (_, a, url, c) => `${a}${versioned(url, sha)}${c}`);
  const e = out.indexOf('</head>');
  const head = out.slice(0, e).replace(META, '');
  out = `${head}<meta name="sky-version" content="${sha}">\n${out.slice(e)}`;
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [file, sha] = process.argv.slice(2);
  if (!file || !sha) { console.error('usage: node tools/stamp.mjs <index.html> <sha>'); process.exit(2); }
  try {
    writeFileSync(file, stampPage(readFileSync(file, 'utf8'), sha));
  } catch (err) { console.error(`stamp: ${err.message}`); process.exit(1); }
}
