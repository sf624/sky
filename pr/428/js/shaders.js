import { assemble } from './glsl.js';
  // ---------- The shaders' files, and the star catalogue's ----------
  // The fragment shaders are files of glsl/ (step 4 of #4), and the star
  // catalogue is a file of data/ (step 7): fetched once, all at once, before
  // the renderer is made (load() in quality.js waits for them). The vertex
  // shaders are strings in renderer.js and seat.js.
  // Each shader by the name the renderer links it by, and its file,
  // relative to glsl/.
  const SHADERS = {
    noise: 'noise.glsl', rolls: 'rolls.glsl', ice: 'ice.glsl', waves: 'waves.glsl', far: 'far.glsl', aurora: 'aurora.glsl',
    fs: 'scene.glsl', mean: 'mean.glsl', show: 'show.glsl', enlarge: 'enlarge.glsl', dazzle: 'dazzle.glsl', meter: 'meter.glsl',
    wing: 'wing.glsl', pane: 'pane.glsl', cupola: 'cupola.glsl',
  };
  // The files that a shader's file includes (#include lines, joined by
  // assemble in glsl.js), by that file, relative to glsl/. They are listed
  // here, not read from the root, so that all are fetched in one round trip
  // with the shaders' own files. (A unit test keeps each list equal to the
  // root's includes, nested ones too, and to the files on disk.)
  const SHADER_PARTS = {
    'scene.glsl': [
      'scene/head.glsl',
      'scene/air.glsl',
      'tone.glsl',
      'scene/night.glsl',
      'scene/light.glsl',
      'scene/air-table.glsl',
      'scene/helpers.glsl',
      'hash.glsl',
      'ihash.glsl',
      'scene/clouds/weather.glsl',
      'scene/clouds/shape.glsl',
      'scene/clouds/maps.glsl',
      'scene/middle.glsl',
      'scene/clouds/shadows.glsl',
      'scene/clouds/march.glsl',
      'scene/clouds/mist.glsl',
      'scene/sea.glsl',
      'scene/cirrus/sheets.glsl',
      'scene/cirrus/ice.glsl',
      'scene/cirrus/march.glsl',
      'scene/distance.glsl',
      'scene/pass/cirrus.glsl',
      'scene/pass/shadow-map.glsl',
      'scene/pass/tops-map.glsl',
      'scene/pass/air-table.glsl',
      'scene/pass/sky-light.glsl',
      'scene/pass/view-ray.glsl',
      'scene/pass/clouds.glsl',
      'scene/pass/mid-map.glsl',
      'scene/pass/middle.glsl',
      'scene/land.glsl',
      'scene/pass/relief.glsl',
      'scene/main.glsl',
    ],
    'noise.glsl': ['ihash.glsl'],
    'rolls.glsl': ['ihash.glsl'],
    'ice.glsl': ['ihash.glsl'],
    'waves.glsl': ['ihash.glsl'],
    'far.glsl': ['ihash.glsl'],
    'dazzle.glsl': ['tone.glsl', 'window.glsl'],
    'meter.glsl': ['tone.glsl'],
    'wing.glsl': ['tone.glsl'],
    'pane.glsl': ['tone.glsl', 'window.glsl'],
    'mean.glsl': ['hash.glsl'],
    'show.glsl': ['hash.glsl'],
    'enlarge.glsl': ['hash.glsl'],
  };
  // Every shader file the page fetches, relative to glsl/ (a file of a
  // subfolder as 'scene/sea.glsl'): each shader's own, then the files it
  // includes.
  const SHADER_FILES = [...new Set(Object.values(SHADERS).flatMap(file => [file, ...(SHADER_PARTS[file] || [])]))];
  // The data files the page fetches with them, relative to data/, read as
  // bytes: the star catalogue (data/stars.md says what it holds).
  const STARS = 'stars.bin';
  const DATA_FILES = [STARS];
  // One deadline per resource, including both the response and its body.
  const RESOURCE_WAIT_MS = 30000;
  // The address of a file, relative to this module, so that the page works
  // under any path (the site's root, pr/N/). On the published copy, the
  // commit it was built from (<meta name="sky-version">, written by
  // tools/stamp.mjs) as ?v=, so that a browser never mixes files of two
  // versions; nothing in the repository's own copy.
  const fileUrl = (file, version) => new URL(`../${file}`, import.meta.url).href + (version ? `?v=${version}` : '');
  const shaderUrl = (file, version) => fileUrl(`glsl/${file}`, version);
  const dataUrl = (file, version) => fileUrl(`data/${file}`, version);
  const pageVersion = () => {
    const meta = document.querySelector('meta[name="sky-version"]');
    return meta ? meta.content : '';
  };
  // The texts of the files (a Map from file to text) as the shaders, by
  // name: once, right after the fetch. Each shader is what assemble gives
  // for its file: { text, files }, its file's text with the files it
  // includes joined in, with #line directives (one without includes is its
  // file's text, ending in one newline), and the files by their source
  // numbers. A failed join fails the loading as a failed fetch does. (The
  // tools read a page's shaders from its files on disk through this too.)
  function joinShaders(files) {
    const joined = new Map();
    for (const [id, file] of Object.entries(SHADERS)) {
      if (files.get(file) === undefined) throw new Error(`The shader file glsl/${file} is not loaded.`);
      try {
        joined.set(id, assemble(file, files));
      } catch (err) {
        throw new Error(`The shader ${id} (glsl/${file}) does not join: ${err.message}`);
      }
    }
    return joined;
  }
  // The shaders, by name, and the data files' bytes, by file, once they are
  // in; and the loading.
  let shaders = new Map(), data = new Map(), loading = null;
  // Fetches every file at once (the shaders' as text, the data files' as
  // bytes), then joins the shaders. The promise fails, with the file's name,
  // if one does not load or exceeds its deadline. A handler is put on it
  // at once: the start reads it only after the first paint.
  function loadShaders(get = fetch, version = pageVersion(), progress) {
    const files = new Map(), bytes = new Map();
    const pending = new Set();
    const total = SHADER_FILES.length + DATA_FILES.length;
    if (progress) progress(0, total);
    const one = async (what, file, read, keep) => {
      const stop = new AbortController();
      const failed = `The ${what} ${file} did not load`;
      let timer, cancel, abortError;
      // The race also settles if a fetch or body reader ignores the signal.
      const cancelled = new Promise((_, reject) => {
        cancel = error => {
          abortError = error;
          clearTimeout(timer);
          reject(error);
          stop.abort(error);
        };
        timer = setTimeout(() => {
          const error = new Error(`${failed}: timed out after ${RESOURCE_WAIT_MS} ms`);
          error.name = 'TimeoutError';
          cancel(error);
        }, RESOURCE_WAIT_MS);
      });
      pending.add(cancel);
      const fetchAndRead = async () => {
        const res = await get(fileUrl(file, version), { signal: stop.signal });
        if (stop.signal.aborted) throw abortError;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return read(res);
      };
      let value;
      try {
        value = await Promise.race([cancelled, fetchAndRead()]);
      } catch (err) {
        progress = null;
        if (stop.signal.aborted) throw abortError;
        throw new Error(`${failed}: ${err && err.message || err}`, { cause: err });
      } finally {
        pending.delete(cancel);
        clearTimeout(timer);
      }
      keep(value);
      if (progress) progress(files.size + bytes.size, total);
    };
    loading = Promise.all([
      ...SHADER_FILES.map(file => one('shader file', `glsl/${file}`, res => res.text(), text => { files.set(file, text); })),
      ...DATA_FILES.map(file => one('data file', `data/${file}`, res => res.arrayBuffer(), buffer => { bytes.set(file, buffer); })),
    ])
      .then(() => {
        shaders = joinShaders(files);
        data = bytes;
      })
      .catch(err => {
        progress = null;
        for (const cancel of pending) cancel(err);
        console.error(err);
        throw err;
      });
    loading.catch(() => {});
    return loading;
  }
  // The page's loading of its shaders and data files: asked for once
  // (main.js asks as soon as the modules have run, so that the files come
  // while the page paints) and waited for by every loading of the renderer
  // (load() in quality.js). One that failed stays failed for this visit:
  // nothing asks again.
  const shadersLoaded = progress => loading || loadShaders(fetch, pageVersion(), progress);
  // A shader, by its name: its text, and its files by their source numbers
  // (for nameLog in glsl.js).
  function shader(id) {
    const joined = shaders.get(id);
    if (joined === undefined) throw new Error(`The shader ${id} is not loaded.`);
    return joined;
  }
  const shaderText = id => shader(id).text;
  const shaderFiles = id => shader(id).files;
  // The star catalogue's bytes, once they are in (buildStars in stars.js).
  function starBytes() {
    const buffer = data.get(STARS);
    if (buffer === undefined) throw new Error(`The data file data/${STARS} is not loaded.`);
    return new Uint8Array(buffer);
  }
export { SHADERS, SHADER_PARTS, SHADER_FILES, STARS, DATA_FILES, shaderUrl, dataUrl, joinShaders, loadShaders, shadersLoaded, shaderText, shaderFiles, starBytes };
