import { assemble } from './glsl.js';
  // ---------- The shaders' files ----------
  // The fragment shaders are files of glsl/ (step 4 of #4), fetched once,
  // all at once, before the renderer is made (load() in quality.js waits
  // for them). The vertex shader is a string in the renderer.
  // Each shader by the name the renderer links it by, and its file,
  // relative to glsl/.
  const SHADERS = {
    noise: 'noise.glsl', rolls: 'rolls.glsl', ice: 'ice.glsl', waves: 'waves.glsl', far: 'far.glsl',
    fs: 'scene.glsl', mean: 'mean.glsl', show: 'show.glsl', enlarge: 'enlarge.glsl', meter: 'meter.glsl',
  };
  // The files that a shader's file includes (#include lines, joined by
  // assemble in glsl.js), by that file, relative to glsl/. They are listed
  // here, not read from the root, so that all are fetched in one round trip
  // with the shaders' own files. (A unit test keeps each list equal to the
  // root's includes and to the files on disk.)
  const SHADER_PARTS = {
    'scene.glsl': [
      'scene/head.glsl',
      'scene/air.glsl',
      'scene/night.glsl',
      'scene/light.glsl',
      'scene/air-table.glsl',
      'scene/helpers.glsl',
      'scene/clouds/weather.glsl',
      'scene/clouds/shape.glsl',
      'scene/clouds/maps.glsl',
      'scene/middle.glsl',
      'scene/clouds/shadows.glsl',
      'scene/clouds/march.glsl',
      'scene/sea.glsl',
      'scene/land.glsl',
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
      'scene/main.glsl',
    ],
  };
  // Every file the page fetches, relative to glsl/ (a file of a subfolder
  // as 'scene/sea.glsl'): each shader's own, then the files it includes.
  const SHADER_FILES = [...new Set(Object.values(SHADERS).flatMap(file => [file, ...(SHADER_PARTS[file] || [])]))];
  // The address of a file, relative to this module, so that the page works
  // under any path (the site's root, pr/N/). On the published copy, the
  // commit it was built from (<meta name="sky-version">, written by
  // tools/stamp.mjs) as ?v=, so that a browser never mixes files of two
  // versions; nothing in the repository's own copy.
  const shaderUrl = (file, version) => new URL(`../glsl/${file}`, import.meta.url).href + (version ? `?v=${version}` : '');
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
  // The shaders, by name, once they are in; and the loading.
  let shaders = new Map(), loading = null;
  // Fetches every file at once, then joins them. The promise fails, with the
  // file's name, if one does not load (a status other than 200 to 299, or no
  // network); the start then fails as any failed start does. (A handler is
  // put on it at once: the start reads it only after the first paint.)
  function loadShaders(get = fetch, version = pageVersion()) {
    const files = new Map();
    loading = Promise.all(SHADER_FILES.map(file => get(shaderUrl(file, version))
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then(text => { files.set(file, text); }, err => {
        const said = new Error(`The shader file glsl/${file} did not load: ${err && err.message || err}`);
        console.error(said);
        throw said;
      })))
      .then(() => {
        try {
          shaders = joinShaders(files);
        } catch (err) {
          console.error(err);
          throw err;
        }
      });
    loading.catch(() => {});
    return loading;
  }
  // The page's loading of its shaders: asked for once (main.js asks as soon
  // as the modules have run, so that the files come while the page paints)
  // and waited for by every loading of the renderer (load() in quality.js).
  // One that failed stays failed for this visit: nothing asks again.
  const shadersLoaded = () => loading || loadShaders();
  // A shader, by its name: its text, and its files by their source numbers
  // (for nameLog in glsl.js).
  function shader(id) {
    const joined = shaders.get(id);
    if (joined === undefined) throw new Error(`The shader ${id} is not loaded.`);
    return joined;
  }
  const shaderText = id => shader(id).text;
  const shaderFiles = id => shader(id).files;
export { SHADERS, SHADER_PARTS, SHADER_FILES, shaderUrl, joinShaders, loadShaders, shadersLoaded, shaderText, shaderFiles };
