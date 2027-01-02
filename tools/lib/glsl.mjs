// The shaders through glslang (the Khronos reference compiler, glslangValidator, run as a separate program): every
// text the page hands to WebGL's compiler, validated as GLSL ES 3.00 outside the browser. The texts come from the
// page itself: it starts in headless Chrome at each quality level and in a few states (GLSL_STATES), and a script
// that runs before the page's own records each shaderSource call, then answers getShaderSource with the text it was
// given (so window.__programs() names each program and gives its text). The browser's compiler gets a small stand-in
// for each fragment shader instead, so that a start takes seconds on SwiftShader, not minutes: only the texts matter
// here. Each distinct text is written to a file and validated alone (-S frag, or -S vert for the vertex shader).
// The four-target AIR_LUT variant is also validated when only the matching seven-target text was collected.
// glslang's places (`ERROR: S:L:`) are named as the page names them (nameLog in js/glsl.js): `scene/sea.glsl:45`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { which } from './browser.mjs';

// The states the page starts in, at every level of QUALITY (js/constants.js). Together they make it link each
// program it can link at its start: the scene without and with the middle clouds; the cirrus's pass and ice; the
// middle clouds' pass, map, air table and the rolls' draws; the programs over CELLS_KM (orbit, 30 km) with and
// without the middle clouds, the map on and off, the camera's weak-colour law off
// (greys=0: no WEAK_LOOK) and the window view (wing=left) under a polar aurora.
// coverage() checks that each name a root asks for is on in some program and off in another.
const mapControls = [
  { name: 'cruise', q: 'cloud=0.5&mid=0&cirrus=0.4&alt=11' },
  { name: 'all', q: 'cloud=0.5&mid=0.5&cirrus=0.5&alt=40&wing=left&date=355&time=23&lat=69.6&lon=19&moon=0&aurora=5' },
];
export const GLSL_STATES = [
  ...mapControls.flatMap(s => [s, { name: 'land-' + s.name, q: s.q + '&land=1' }]),
  // Compile the photography path over a location outside its coverage.
  { name: 'aerial', q: 'land=1&aerial=gsi&lat=0&lon=0&alt=11' },
  { name: 'cupola', q: 'cloud=0.5&mid=0&cirrus=0&alt=400&greys=0&cupola=1' },
];

// The size the page is opened at: the picture does not matter here.
export const GLSL_SIZE = '160x90';

// glslang's findings that are known and kept, each exactly as the check prints it (file:line named), with the reason.
// The check passes over these lines only; a new message fails it, and so does an entry that no longer comes.
export const GLSL_KNOWN = [];

// The stand-in a fragment shader gets in the browser (the texts are recorded first).
const STAND_IN = '#version 300 es\nprecision highp float;\nout vec4 o;\nvoid main() { o = vec4(0.0); }\n';
// Runs before the page's own scripts (Page.addScriptToEvaluateOnNewDocument): records the texts, hands the stand-in
// on, and answers getShaderSource with the text recorded.
export const RECORD = `(() => {
  const P = WebGL2RenderingContext.prototype, create = P.createShader, put = P.shaderSource, get = P.getShaderSource;
  const kinds = new WeakMap(), texts = new WeakMap(), vertex = new Set();
  P.createShader = function (type) { const s = create.call(this, type); if (s) kinds.set(s, type); return s; };
  P.shaderSource = function (s, src) {
    texts.set(s, src);
    if (kinds.get(s) === this.VERTEX_SHADER) { vertex.add(src); return put.call(this, s, src); }
    return put.call(this, s, ${JSON.stringify(STAND_IN)});
  };
  P.getShaderSource = function (s) { return texts.has(s) ? texts.get(s) : get.call(this, s); };
  window.__vertexTexts = () => [...vertex];
})();`;

// The page's own modules, from its folder: the levels, the shaders' files and their joins (for the files of each
// program, by source number).
async function pageCode(root) {
  const mod = (f) => import(pathToFileURL(path.join(root, 'js', f)).href);
  const [{ LEVELS }, shaders] = await Promise.all([mod('constants.js'), mod('shaders.js')]);
  const files = new Map(shaders.SHADER_FILES.map((f) => [f, fs.readFileSync(path.join(root, 'glsl', f), 'utf8')]));
  return { LEVELS, SHADERS: shaders.SHADERS, joined: shaders.joinShaders(files), files };
}

// Startup programs and the later four-layer shadow variant: { id, name, level, state, text } for the
// fragment shaders, and the vertex shaders' texts.
export async function collect(session, root, { size, levels, states = GLSL_STATES, log = () => {} }) {
  const programs = [], vertex = new Set();
  for (const level of levels) for (const st of states) {
    const t0 = Date.now();
    const p = await session.open(root, `${st.q}&quality=${level}&speed=0`, { w: size.w, h: size.h, script: RECORD });
    try {
      // The driver stops just before frame one, which sets the exposure.
      // Frame two presents the sky. The map links on a later animation
      // frame. Wait for its source, independently of tile downloads.
      await p.step(2);
      if (st.name.startsWith('land-') || st.name === 'aerial') {
        const pass = st.name === 'aerial' ? 'fs (LAND_PASS, AERIAL)' : 'fs (LAND_PASS)';
        for (let frame = 2; ; frame++) {
          if (await p.eval(`window.__programs?.().some(p => p.name === '${pass}')`)) break;
          if (frame >= 10) throw new Error(`${level} ${st.name}: no LAND_PASS after ${frame} frames`);
          await p.step(1);
        }
      }
      const got = await p.eval('({ programs: window.__programs ? window.__programs(true) : null, vertex: window.__vertexTexts() })');
      if (!got.programs) throw new Error('the page has no window.__programs');
      // (A level that does not start falls back to the one below, and says so: its programs would not be its own.)
      if (p.errors.length) throw new Error(`${level} ${st.name}: the page logged errors:\n  ${p.errors.slice(0, 5).join('\n  ')}`);
      for (const v of got.vertex) vertex.add(v);
      for (const { name, source } of got.programs) programs.push({ id: name.split(' ')[0], name, level, state: st.name, text: source });
      log(`${level} ${st.name}: ${got.programs.length} programs, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    } finally {
      await p.close();
    }
  }
  return { programs, vertex: [...vertex] };
}

// The names each root file asks about (#ifdef X, #ifndef X, defined(X) in an #if or #elif), by shader id.
export function asked(SHADERS, files) {
  const out = {};
  for (const [id, file] of Object.entries(SHADERS)) {
    const text = files.get(file);
    const names = new Set();
    for (const m of text.matchAll(/^\s*#\s*(?:ifn?def\s+(\w+)|(?:el)?if\b(.*))$/gm)) {
      if (m[1]) names.add(m[1]);
      else for (const d of m[2].matchAll(/defined\s*\(\s*(\w+)\s*\)/g)) names.add(d[1]);
    }
    out[id] = [...names].sort();
  }
  return out;
}

// What the programs collected leave out: a shader never linked, a level never seen, the scene never with or never
// without the middle clouds, a name its root asks for never defined, or always defined, in that shader's programs.
export function coverage(programs, { SHADERS, LEVELS, asks }) {
  const missing = [];
  for (const id of Object.keys(SHADERS)) if (!programs.some((p) => p.id === id)) missing.push(`shader ${id}: never linked`);
  for (const l of LEVELS) if (!programs.some((p) => p.level === l)) missing.push(`level ${l}: no program`);
  const fs_ = programs.filter((p) => p.id === 'fs');
  for (const mid of [true, false]) if (!fs_.some((p) => p.name.endsWith(' with middle clouds') === mid)) missing.push(`fs: never ${mid ? 'with' : 'without'} the middle clouds`);
  for (const [id, names] of Object.entries(asks)) {
    const mine = programs.filter((p) => p.id === id);
    if (!mine.length) continue;
    for (const n of names) {
      const on = mine.filter((p) => new RegExp(`^#define ${n}\\b`, 'm').test(p.text)).length;
      if (!on) missing.push(`${id}: ${n} never defined`);
      else if (on === mine.length) missing.push(`${id}: ${n} always defined`);
    }
  }
  // CLOUD_STAGE is in an included file, out of sight of asked(). From
  // orbit a single program takes the stage number as a uniform.
  if (asks.fs?.includes('CLOUD_PASS')) {
    const clouds = fs_.filter((p) => /^#define CLOUD_PASS\b/m.test(p.text) && !/^#define CELLS\b/m.test(p.text));
    for (const level of LEVELS) {
      const stages = clouds.filter((p) => p.level === level).map((p) => /^#define CLOUD_STAGE (\S+)/m.exec(p.text)?.[1]);
      for (const stage of ['0.0', '1.0']) if (!stages.includes(stage)) missing.push(`${level}: cloud stage ${stage} never linked`);
    }
  }
  // The four-layer shadow program runs on supported GPUs at High and Max.
  // The driver collects its source even on software renderers (see __programs).
  if (asks.fs?.includes('SHADOW_MAP')) {
    for (const level of LEVELS) {
      const has = fs_.some((p) => p.level === level && /^#define SHADOW_FOUR$/m.test(p.text));
      const want = level === 'high' || level === 'max';
      if (has !== want) missing.push(`${level}: SHADOW_FOUR ${want ? 'never' : 'unexpectedly'} collected`);
    }
  }
  // The new surface pass starts after the first frame, on land only.
  // Compare all the shared programs byte for byte as before, including
  // the scene and both cloud stages.
  for (const level of LEVELS) for (const control of mapControls) {
    const byState = state => new Map(programs.filter(p => p.level === level && p.state === state).map(p => [p.name, p.text]));
    const sea = byState(control.name), land = byState('land-' + control.name);
    if (asks.fs?.includes('LAND_PASS')) {
      const name = 'fs (LAND_PASS)';
      if (sea.has(name) || !/^#define LAND_PASS$/m.test(land.get(name) || '')) {
        missing.push(`${level} ${control.name}: expected the surface pass on land alone`);
      }
      land.delete(name);
    }
    for (const name of new Set([...sea.keys(), ...land.keys()])) {
      if (sea.get(name) !== land.get(name)) missing.push(`${level} ${control.name}: land=1 changes ${name}`);
    }
  }
  return missing;
}

// glslangValidator: SKY_GLSLANG, else on PATH; null if neither.
export const glslangPath = () => process.env.SKY_GLSLANG || which('glslangValidator') || null;

// The findings in glslang's output for one text: its ERROR and WARNING lines, places named with `files`
// (nameLog). The other lines (the file's name, "No code generated" is an ERROR line too) are dropped.
export function findings(output, files, nameLog) {
  return nameLog(output, files).split('\n').map((l) => l.trimEnd()).filter((l) => /^(ERROR|WARNING):/.test(l));
}

// The findings that are not known, and the known lines that did not come.
export function judge(found, known = GLSL_KNOWN) {
  const lines = new Set(known.map((k) => k.message));
  return { fresh: [...new Set(found)].filter((l) => !lines.has(l)), stale: [...lines].filter((l) => !found.includes(l)) };
}

// The object-like defines from renderer.fragment(), ending at the reset inserted by withDefines().
const FS_PREAMBLE = /^(#version 300 es\n)((?:#define [A-Za-z_]\w*(?: [^\r\n/\\]+)?\n)+)(?=#line 2 0\n)/;
const FS_AIR_TABLE = /^#define Q_AIR_LUT 1\n#define Q_LUT_AZ [1-9]\d*\n#define Q_LUT_EL [1-9]\d*\n#define Q_LUT_S [1-9]\d*\n#define Q_LUT_MRT [47]\n/m;
const FS_AIR_TABLE_DEFINE = /^(?:Q_AIR_LUT|Q_LUT_(?:AZ|EL|S|MRT))$/;
const FS_SOFT_ROLL = /^#define Q_ROLL_KM 32\.0\n/m;
const FS_SEVEN_TARGETS = /^#define Q_LUT_MRT 7\n/m;

// Distinct glslang inputs with their source files and diagnostic labels.
export function validationTexts({ programs, vertex }, joined) {
  const texts = new Map();
  for (const v of vertex) texts.set(v, { kind: 'vert', files: ['VS of js/renderer.js'], programs: ['the vertex shader'] });
  for (const p of programs) {
    if (!texts.has(p.text)) texts.set(p.text, { kind: 'frag', files: joined.get(p.id).files, programs: [] });
    texts.get(p.text).programs.push(`${p.name} at ${p.level} (${p.state})`);
  }

  const targetFallbacks = [];
  const fallbacks = [];
  const combined = [];
  const additional = [];
  for (const p of programs) {
    if (p.id !== 'fs') continue;
    const preamble = FS_PREAMBLE.exec(p.text);
    if (!preamble) continue;
    const [head, version, defs] = preamble;
    const names = defs.slice(0, -1).split('\n').map(line => line.split(' ', 3)[1]);
    if (new Set(names).size !== names.length) continue;
    const body = p.text.slice(head.length); // Starts with #line 2 0.
    const add = (variants, variantDefs, label) => variants.push([p, version + variantDefs + body, label]);

    // Only AIR_LUT uses Q_LUT_MRT. Keep the other defines and their order.
    const airPass = names.includes('AIR_LUT');
    const useFourTargets = airPass && FS_SEVEN_TARGETS.test(defs);
    const fourTargetDefine = '#define Q_LUT_MRT 4\n';
    if (useFourTargets) add(targetFallbacks, defs.replace(FS_SEVEN_TARGETS, fourTargetDefine), 'Q_LUT_MRT 4');

    const airTable = FS_AIR_TABLE.test(defs);
    // The renderer emits the whole air-table group or leaves it absent.
    if (!airTable && names.some(name => FS_AIR_TABLE_DEFINE.test(name))) continue;

    // Hardware uses 512 texels at low and mid and leaves the 1024-texel default at high and max.
    const rollOverride = p.level === 'low' || p.level === 'mid' ? '64.0' : '';
    const rollLabel = rollOverride ? `Q_ROLL_KM ${rollOverride}` : 'default Q_ROLL_KM';
    const hardware = p.name.endsWith(' with middle clouds') && FS_SOFT_ROLL.test(defs)
      ? defs.replace(FS_SOFT_ROLL, rollOverride ? `#define Q_ROLL_KM ${rollOverride}\n` : '')
      : null;
    if (hardware) {
      add(rollOverride ? additional : fallbacks, hardware, rollLabel);
      if (useFourTargets) {
        add(additional, hardware.replace(FS_SEVEN_TARGETS, fourTargetDefine), `Q_LUT_MRT 4 with ${rollLabel}`);
      }
    }
    // Without half- or full-float color targets, fragment() omits the entire table define group.
    // The AIR_LUT pass itself is never linked there.
    if (!airPass && airTable) {
      const noFine = 'no-fine (Q_AIR_LUT off)';
      add(fallbacks, defs.replace(FS_AIR_TABLE, ''), noFine);
      if (hardware) {
        add(rollOverride ? additional : combined, hardware.replace(FS_AIR_TABLE, ''), `${noFine} with ${rollLabel}`);
      }
    }
  }

  // Keep collected inputs first and preserve the existing supplement order when adding device combinations.
  const supplements = new Map();
  for (const variants of [targetFallbacks, fallbacks, combined, additional]) {
    for (const [p, text, label] of variants) {
      if (texts.has(text)) continue;
      if (!supplements.has(text)) supplements.set(text, { ...texts.get(p.text), programs: [] });
      supplements.get(text).programs.push(`validation-only ${label} from ${p.name} at ${p.level} (${p.state})`);
    }
  }
  for (const [text, entry] of supplements) texts.set(text, entry);
  return texts;
}

// Validates every distinct text: writes each to dir (NNN.frag / NNN.vert, and index.txt: the inputs of each),
// runs glslang on each alone. Returns { texts, found: [{ file, line, programs }] }.
export function validate(glslang, dir, collected, { joined, nameLog }) {
  fs.mkdirSync(dir, { recursive: true });
  const texts = validationTexts(collected, joined);
  const index = [], found = [];
  let n = 0;
  for (const [text, t] of texts) {
    const file = path.join(dir, `${String(n++).padStart(3, '0')}.${t.kind}`);
    fs.writeFileSync(file, text);
    index.push(`${path.basename(file)}: ${t.programs.join('; ')}`);
    const r = spawnSync(glslang, ['-S', t.kind, file], { encoding: 'utf8' });
    if (r.error) throw r.error;
    const lines = findings(r.stdout + r.stderr, t.files, nameLog);
    // (A text that fails with no line of its own: the status alone.)
    if (r.status !== 0 && !lines.some((l) => l.startsWith('ERROR:'))) lines.push(`ERROR: glslang exited with status ${r.status} on ${path.basename(file)}`);
    for (const l of lines) found.push({ line: l, file: path.basename(file), programs: t.programs });
  }
  fs.writeFileSync(path.join(dir, 'index.txt'), index.join('\n') + '\n');
  return { texts: texts.size, found };
}

// `node tools/sky.mjs glsl`: collects, checks the coverage, validates, judges. Returns the exit status.
export async function glslCheck(session, root, { size, dir, levels }) {
  const glslang = glslangPath();
  if (!glslang) {
    console.log('FAIL glsl: no glslangValidator on PATH (set SKY_GLSLANG to its path; on Debian or Ubuntu, apt-get install glslang-tools)');
    return 1;
  }
  const version = spawnSync(glslang, ['--version'], { encoding: 'utf8' }).stdout.split('\n')[0];
  console.log(`glslang: ${version}`);
  const code = await pageCode(root);
  const { nameLog } = await import(pathToFileURL(path.join(root, 'js', 'glsl.js')).href);
  const got = await collect(session, root, { size, levels: levels || code.LEVELS, log: (l) => console.log(`  ${l}`) });
  const missing = levels ? [] : coverage(got.programs, { SHADERS: code.SHADERS, LEVELS: code.LEVELS, asks: asked(code.SHADERS, code.files) });
  const r = validate(glslang, dir, got, { joined: code.joined, nameLog });
  const { fresh, stale } = judge(r.found.map((f) => f.line));
  for (const m of missing) console.log(`FAIL glsl coverage: ${m}`);
  for (const l of fresh) {
    const where = r.found.filter((f) => f.line === l);
    console.log(`FAIL ${l}\n  in ${where.length} text(s), first ${where[0].file}: ${where[0].programs.slice(0, 3).join('; ')}${where[0].programs.length > 3 ? '; …' : ''}`);
  }
  // (With some levels only, a known finding of another level does not come: not counted.)
  const gone = levels ? [] : stale;
  for (const l of gone) console.log(`FAIL glsl: a known finding no longer comes (remove it from GLSL_KNOWN): ${l}`);
  const passed = GLSL_KNOWN.length - stale.length;
  const summary = `${got.programs.length} programs at ${(levels || code.LEVELS).join(', ')} in ${GLSL_STATES.length} states, ${r.texts} distinct texts (${dir})`
    + (passed ? `, ${passed} known finding(s) passed over` : '');
  const ok = !missing.length && !fresh.length && !gone.length;
  console.log(`${ok ? 'PASS' : 'FAIL'} glsl: ${summary}`);
  return ok ? 0 : 1;
}
