// The page's model of the air, taken from the page itself (pageText: its constants,
// density profiles and phase functions, and its own tables to compare), for
// the reference solver (mc.mjs). The reference uses none of the page's
// approximations: only the constants and the profiles.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// This repository's page.
export const PAGE = fileURLToPath(new URL('../../index.html', import.meta.url));

// The text of a page (the path of its index.html) as one string, as the page was when it was one file: each module
// script it loads from beside it (<script type="module" src="js/main.js">, steps 3a and 3b of #4) put back in its place
// as an inline <script>, with the modules it imports joined in before it: depth first through each module's `import`
// lines, each module once, in the order the browser runs them; the `import` lines and the `export { … };` lists left
// out. So the text of a module stands as it stood in the one script (the setter lines of the split aside), and the
// tools read the JS and the shaders out of this, on a page of any kind: one file, one module, or many. The joined text
// is for reading, not for running as one script: the hooks of the split declare a name in two modules (`fly`, `fall`,
// `drawHud`, `setDebug`, `showQuality`: a `let` in the module that calls it, and the function).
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
// The shaders' files (step 4 of #4) go back in too, as the blocks they were (<script id="fs"
// type="x-shader/x-fragment">, …), before the module's script, in the order of the page's list.
export function pageText(indexPath = PAGE) {
  const html = fs.readFileSync(indexPath, 'utf8'), blocks = shaderLoader(indexPath) ? shaderBlocks(pageShaders(indexPath)) : '';
  return html.replace(/<script type="module" src="([^"?#]+)(?:\?[^"]*)?"><\/script>/g, (tag, src) => {
    const file = path.join(path.dirname(indexPath), src);
    if (!fs.existsSync(file)) throw new Error(`${indexPath}: its module ${src} is not there`);
    return `${blocks}<script>\n${joinModules(file)}</script>`;
  });
}

// The fragment shaders of a page (the path of its index.html), by the names the renderer links them by (noise, fs,
// …), in the page's order: on a page from before step 4 of #4, the text of each <script id="…"
// type="x-shader/x-fragment"> block, less the newline after its opening tag; from step 4 on, the text of its file in
// glsl/, as the page's js/shaders.js lists and joins them (SHADER_FILES, joinShaders). Either way the text as
// the page reads it: fragment() takes text.trim() + '\n' of it.
const BLOCK = /<script id="(\w+)" type="x-shader\/x-fragment">\n?([\s\S]*?)<\/script>/g;
// The page's loader of its shaders (what its js/shaders.js exports: SHADERS, SHADER_FILES, joinShaders), or null
// before step 4. The stamp reads the list of files from it too. The module, with the modules it imports joined in
// (joinModules), runs as the body of a function, its import.meta.url the file's address: so it is read at once, on
// any Node 22 (an import() is asynchronous, and require() of an ES module needs Node 22.12).
export function shaderLoader(indexPath = PAGE) {
  const file = path.resolve(path.dirname(indexPath), 'js', 'shaders.js');
  if (!fs.existsSync(file)) return null;
  const names = /^export \{([^}]*)\};$/m.exec(fs.readFileSync(file, 'utf8'));
  if (!names) throw new Error(`${file}: no export { … }; line`);
  const body = joinModules(file).replace(/\bimport\.meta\.url\b/g, JSON.stringify(pathToFileURL(file).href));
  return new Function(`'use strict';\n${body}\nreturn { ${names[1]} };`)();
}
export function pageShaders(indexPath = PAGE) {
  const out = new Map();
  for (const m of fs.readFileSync(indexPath, 'utf8').matchAll(BLOCK)) out.set(m[1], m[2]);
  const S = shaderLoader(indexPath);
  if (!S) return out;
  if (out.size) throw new Error(`${indexPath}: shader blocks (${[...out.keys()]}) beside js/shaders.js`);
  const texts = new Map(S.SHADER_FILES.map((f) => {
    const file = path.join(path.dirname(indexPath), 'glsl', f);
    if (!fs.existsSync(file)) throw new Error(`${indexPath}: its shader file glsl/${f} is not there`);
    return [f, fs.readFileSync(file, 'utf8')];
  }));
  // (From step 6 on, joinShaders gives each shader as { text, files }.)
  return new Map([...S.joinShaders(texts)].map(([id, j]) => [id, typeof j === 'string' ? j : j.text]));
}
// The star catalogue of a page (the path of its index.html), as its bytes (a Uint8Array; data/stars.md gives the
// record's layout): on a page from before step 7 of #4, the base64 of its <script id="stars"> block; from step 7 on,
// its file of data/ that the page's js/shaders.js names (STARS).
const STAR_BLOCK = /<script id="stars" type="application\/octet-stream">([^<]*)<\/script>/;
export function pageStars(indexPath = PAGE) {
  const block = STAR_BLOCK.exec(fs.readFileSync(indexPath, 'utf8')), stars = shaderLoader(indexPath)?.STARS;
  if (stars) {
    if (block) throw new Error(`${indexPath}: a stars block beside data/${stars}`);
    const file = path.join(path.dirname(indexPath), 'data', stars);
    if (!fs.existsSync(file)) throw new Error(`${indexPath}: its star file data/${stars} is not there`);
    return new Uint8Array(fs.readFileSync(file));
  }
  if (!block) throw new Error(`${indexPath}: no star catalogue (no stars block, no star file)`);
  return new Uint8Array(Buffer.from(block[1].trim(), 'base64'));
}

// Shaders (a map from name to text, as pageShaders gives) as the blocks of a page from before step 4.
export const shaderBlocks = (shaders) =>
  [...shaders].map(([id, text]) => `<script id="${id}" type="x-shader/x-fragment">\n${text}</script>\n\n`).join('');

export function loadPage(indexPath = PAGE) {
  const text = pageText(indexPath);
  const a = text.indexOf('// ---------- The atmosphere (the same model as the shader) ----------');
  const b = text.indexOf('// Axes: x west, y up, z south.');
  if (a < 0 || b < 0) throw new Error('atmosphere block not found in ' + indexPath);
  const src = text.slice(a, b) + `
  return { RG, RT, HR, BETA_M, MIE_EXT, ALBEDO, BL, MIE_PHASE, MIE_G_UP, ANGSTROM, phaseR, cornetteShanks, phaseM, phaseUp,
    AERO_UP, boundaryLayer, mieUp, mieDensity, NW, WL, SOLAR, OZONE, CMF, BR, MA, BO, W, WY, buildDepths, sunDepth,
    buildMultiScatter, msData, upData, msIndex, leanIndex, NMU, NH, MS_MU_MIN,
    msFall: typeof msFall === 'undefined' ? null : msFall, shapeIndex: typeof shapeIndex === 'undefined' ? null : shapeIndex,
    SHAPE_W: typeof SHAPE_W === 'undefined' ? null : SHAPE_W,
    hazeData: typeof hazeData === 'undefined' ? null : hazeData, hazeIndex: typeof hazeIndex === 'undefined' ? null : hazeIndex,
    HZ_NA: typeof HZ_NA === 'undefined' ? 0 : HZ_NA, HZ_NE: typeof HZ_NE === 'undefined' ? 0 : HZ_NE,
    depths: typeof depths === 'undefined' ? null : depths,
    depthsToTop: typeof depthsToTop === 'undefined' ? null : depthsToTop };`;
  return new Function(src)();
}

// The page's table of what the aerosol scatters of the mean light towards a view (hazeData), over the mean light,
// read as the shader reads it (msHaze): between its columns and rows, and between its views. h: height in km;
// mus: the sun's cosine there; ch, cv: the view's cosines along the sun's side and from the vertical. At the
// table's four wavelengths (SHAPE_W).
export function hazeShare(P, h, mus, ch, cv) {
  const x = Math.min(1, Math.max(0, (mus - P.MS_MU_MIN) / (1 - P.MS_MU_MIN))) * (P.NMU - 1), y = Math.sqrt(Math.min(1, Math.max(0, h / (P.RT - P.RG)))) * (P.NH - 1);
  const i0 = Math.min(Math.floor(x), P.NMU - 2), j0 = Math.min(Math.floor(y), P.NH - 2), fx = x - i0, fy = y - j0;
  const fa = Math.sqrt(Math.min(1, Math.max(0, 0.5 - 0.5 * ch / Math.sqrt(Math.max(1 - cv * cv, 1e-6))))) * (P.HZ_NA - 1);
  const fe = (Math.sign(cv) * Math.sqrt(Math.abs(cv)) + 1) * 0.5 * (P.HZ_NE - 1);
  const a0 = Math.min(Math.floor(fa), P.HZ_NA - 2), e0 = Math.min(Math.floor(fe), P.HZ_NE - 2), wa = fa - a0, we = fe - e0;
  return [0, 1, 2, 3].map(c => {
    let v = 0;
    for (const [a, e, wv] of [[a0, e0, (1 - wa) * (1 - we)], [a0 + 1, e0, wa * (1 - we)], [a0, e0 + 1, (1 - wa) * we], [a0 + 1, e0 + 1, wa * we]])
      v += wv * ((P.hazeData[P.hazeIndex(a, e, j0, i0, c)] * (1 - fx) + P.hazeData[P.hazeIndex(a, e, j0, i0 + 1, c)] * fx) * (1 - fy)
        + (P.hazeData[P.hazeIndex(a, e, j0 + 1, i0, c)] * (1 - fx) + P.hazeData[P.hazeIndex(a, e, j0 + 1, i0 + 1, c)] * fx) * fy);
    return v;
  });
}

// The reference's own atmosphere: densities by height, from the page's
// constants. opts: { haze, ozone (factor), mieExt, bl: fn or null }.
export function makeAir(P, opts = {}) {
  const haze = opts.haze ?? 1, ozone = opts.ozone ?? 1, mieExt = opts.mieExt ?? P.MIE_EXT;
  const RG = P.RG, RT = P.RT, HTOP = RT - RG;
  const blF = opts.boundaryLayer ?? P.boundaryLayer;
  const up = P.AERO_UP;
  const air = {
    P, RG, RT, HTOP, haze, mieExt,
    bR: P.BR.slice(), bM: P.MA.map(m => P.BETA_M * haze * m), bO: P.BO.map(o => o * ozone),
    rhoR: h => Math.exp(-h / P.HR),
    rhoB: h => blF(h),
    rhoU: h => up[0][0] * Math.exp(-(((h - up[0][1]) / up[0][2]) ** 2)) + up[1][0] * Math.exp(-(((h - up[1][1]) / up[1][2]) ** 2)),
    rhoO: h => Math.max(0, 1 - Math.abs(h - 25) / 15),
  };
  air.bMe = air.bM.map(b => b * mieExt);
  return air;
}

// Optical depth per species (Rayleigh, aerosol, ozone) from height h along a
// ray of zenith cosine mu to the top of the air: a table for mu >= 0, the
// rest by symmetry about the ray's lowest point. A ray that meets the
// planet has none (null).
export function makeDepth(air, NHT = 700, NMT = 768, STEPS = 320) {
  const { RG, RT, HTOP } = air;
  const tab = new Float64Array(NHT * NMT * 3);
  const P = 2.5;
  for (let j = 0; j < NHT; j++) {
    const h = HTOP * (j / (NHT - 1)) ** P, r = RG + h;
    for (let i = 0; i < NMT; i++) {
      const x = i / (NMT - 1), mu = x * x, s2 = 1 - mu * mu;
      const b = r * mu, tmax = -b + Math.sqrt(Math.max(0, b * b - r * r + RT * RT));
      let a = 0, m = 0, o = 0, last = 0;
      for (let s = 0; s < STEPS; s++) {
        const f = (s + 1) / STEPS, t1 = tmax * f * f, dt = t1 - last, t = last + 0.5 * dt;
        last = t1;
        const hh = Math.max(0, Math.sqrt(r * r * s2 + (b + t) * (b + t)) - RG);
        a += air.rhoR(hh) * dt; m += (air.rhoB(hh) + air.rhoU(hh)) * dt; o += air.rhoO(hh) * dt;
      }
      tab.set([a, m, o], (j * NMT + i) * 3);
    }
  }
  const up = (h, mu, out) => {
    const y = Math.min(1, Math.max(0, h / HTOP)) ** (1 / P) * (NHT - 1), x = Math.sqrt(Math.min(1, Math.max(0, mu))) * (NMT - 1);
    const j0 = Math.min(Math.floor(y), NHT - 2), i0 = Math.min(Math.floor(x), NMT - 2), fy = y - j0, fx = x - i0;
    const k = (j0 * NMT + i0) * 3, k2 = k + NMT * 3;
    for (let c = 0; c < 3; c++) {
      out[c] = (tab[k + c] * (1 - fx) + tab[k + 3 + c] * fx) * (1 - fy) + (tab[k2 + c] * (1 - fx) + tab[k2 + 3 + c] * fx) * fy;
    }
  };
  const t0 = [0, 0, 0], t1 = [0, 0, 0];
  // out: the three depths; returns false when the planet is in the way.
  const depth = (r, mu, out) => {
    if (mu >= 0) { up(r - RG, mu, out); return true; }
    const rt = r * Math.sqrt(Math.max(0, 1 - mu * mu));
    if (rt < RG) return false;
    up(rt - RG, 0, t0); up(r - RG, -mu, t1);
    for (let c = 0; c < 3; c++) out[c] = 2 * t0[c] - t1[c];
    return true;
  };
  // The same by a direct fine sum, for checking the table.
  const direct = (r, mu, out, N = 20000) => {
    const b = r * mu, s2 = 1 - mu * mu;
    if (mu < 0 && r * r * s2 < RG * RG) return false;
    const tmax = -b + Math.sqrt(Math.max(0, b * b - r * r + RT * RT)), dt = tmax / N;
    let a = 0, m = 0, o = 0;
    for (let s = 0; s < N; s++) {
      const t = (s + 0.5) * dt, hh = Math.max(0, Math.sqrt(r * r * s2 + (b + t) * (b + t)) - RG);
      a += air.rhoR(hh) * dt; m += (air.rhoB(hh) + air.rhoU(hh)) * dt; o += air.rhoO(hh) * dt;
    }
    out[0] = a; out[1] = m; out[2] = o;
    return true;
  };
  return { depth, direct };
}

// Spectrum (12 values, per unit of the sun's irradiance) to the page's linear
// sRGB before exposure (col in fs: ISUN * W . L).
export const ISUN = 20;
export function toRGB(P, L) {
  return P.W.map(row => ISUN * row.reduce((a, w, i) => a + w * L[i], 0));
}
