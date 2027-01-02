import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// This repository's page.
export const PAGE = fileURLToPath(new URL('../../index.html', import.meta.url));

// Read imported modules depth first, once each, before the module that imports them. Strip import lines and
// export lists. The result can be read as one script even when two modules declare the same name.
const IMPORT = /^import (?:\{[^}]*\} from )?'(\.\/[^']+)';\n/gm, EXPORT = /^export \{[^}]*\};\n/gm;
export function joinModules(file, done = new Set()) {
  if (done.has(file)) return '';
  done.add(file);
  if (!fs.existsSync(file)) throw new Error(`module ${file} is not there`);
  const text = fs.readFileSync(file, 'utf8');
  let out = '';
  for (const m of text.matchAll(IMPORT)) out += joinModules(path.join(path.dirname(file), m[1]), done);
  return out + text.replace(IMPORT, '').replace(EXPORT, '');
}

// The exports of the page's js/shaders.js, or null before step 4 of #4. Run the joined module as a function body
// with import.meta.url set to the loader file's URL. This reads the exports synchronously on all of Node 22.
export function shaderLoader(indexPath = PAGE) {
  const file = path.resolve(path.dirname(indexPath), 'js', 'shaders.js');
  if (!fs.existsSync(file)) return null;
  const names = /^export \{([^}]*)\};$/m.exec(fs.readFileSync(file, 'utf8'));
  if (!names) throw new Error(`${file}: no export { … }; line`);
  const body = joinModules(file).replace(/\bimport\.meta\.url\b/g, JSON.stringify(pathToFileURL(file).href));
  return new Function(`'use strict';\n${body}\nreturn { ${names[1]} };`)();
}
