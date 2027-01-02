import { LINE_DIRECTIVE } from './glsl.js';

  // Counts logical texture allocations for ?stats, independently of driver
  // residency. Assumes successful calls, default base and max mip levels,
  // and 4 bytes per texel for unlisted formats. Tracks 2D, 3D and 2D array
  // bindings with explicit image dimensions. The canvas counts 12 bytes a
  // pixel (colour, depth, and the one shown).
  function countMemory(gl, memory) {
    const per = { [gl.RGBA8]: 4, [gl.SRGB8_ALPHA8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGBA32UI]: 16,
      [gl.RG8]: 2, [gl.R8]: 1,
      [gl.RG16F]: 4, [gl.R16F]: 2, [gl.R32F]: 4, [gl.DEPTH_COMPONENT32F]: 4, [gl.RGB10_A2]: 4, [gl.R11F_G11F_B10F]: 4 };
    const held = new Map();
    const binding = { [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D, [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D, [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY };
    const boundTexture = target => {
      const pname = binding[target];
      return pname === undefined ? null : gl.getParameter(pname);
    };
    const half = size => Math.max(1, Math.floor(size / 2));
    const addImage = (target, level, format, w, h, d) => {
      const t = boundTexture(target);
      if (!t) return;
      const allocation = held.get(t) ?? { levels: new Map() };
      if (allocation.fixed) return;
      const { levels } = allocation;
      // A new base image starts a new generated chain. Keep explicit levels.
      if (level === 0) {
        for (const [l, image] of levels) if (image.generated) levels.delete(l);
      }
      levels.set(level, { w, h, d, bpp: per[format] || 4 });
      held.set(t, allocation);
    };
    const addStorage = (target, levels, format, w, h, d) => {
      const t = boundTexture(target);
      if (!t || held.get(t)?.fixed) return;
      const bpp = per[format] || 4;
      let bytes = 0;
      for (let l = 0; l < levels; l++) {
        bytes += w * h * d * bpp;
        w = half(w);
        h = half(h);
        if (target === gl.TEXTURE_3D) d = half(d);
      }
      held.set(t, { fixed: true, bytes });
    };
    const sum = () => {
      let b = 0;
      for (const allocation of held.values()) {
        if (allocation.fixed) b += allocation.bytes;
        else for (const { w, h, d, bpp } of allocation.levels.values()) b += w * h * d * bpp;
      }
      memory.bytes = b + 12 * gl.drawingBufferWidth * gl.drawingBufferHeight;
    };
    const { texStorage2D, texStorage3D, texImage2D, texImage3D, deleteTexture, generateMipmap } = gl;
    gl.generateMipmap = function (target) {
      const levels = held.get(boundTexture(target))?.levels;
      const base = levels?.get(0);
      if (base && base.w > 0 && base.h > 0 && base.d > 0 && Number.isFinite(base.w * base.h * base.d)) {
        let { w, h, d, bpp } = base;
        const volume = target === gl.TEXTURE_3D;
        for (let l = 1; w > 1 || h > 1 || (volume && d > 1); l++) {
          w = half(w);
          h = half(h);
          if (volume) d = half(d);
          levels.set(l, { w, h, d, bpp, generated: true });
        }
      }
      sum();
      return generateMipmap.apply(gl, arguments);
    };
    gl.texStorage2D = function (target, levels, format, w, h) {
      addStorage(target, levels, format, w, h, 1);
      sum();
      return texStorage2D.apply(gl, arguments);
    };
    gl.texStorage3D = function (target, levels, format, w, h, d) {
      addStorage(target, levels, format, w, h, d);
      sum();
      return texStorage3D.apply(gl, arguments);
    };
    gl.texImage2D = function (target, level, format, w, h) {
      if (arguments.length >= 8) addImage(target, level, format, w, h, 1);
      sum();
      return texImage2D.apply(gl, arguments);
    };
    gl.texImage3D = function (target, level, format, w, h, d) {
      addImage(target, level, format, w, h, d);
      sum();
      return texImage3D.apply(gl, arguments);
    };
    gl.deleteTexture = function (t) {
      held.delete(t);
      sum();
      return deleteTexture.apply(gl, arguments);
    };
    memory.update = sum;
  }

  // Counts the draws a frame and the pixels they shade (the viewport's,
  // or the scissor's where it is on), into parts.draws and parts.pixels,
  // for ?stats: it wraps drawArrays, viewport and scissor on this context.
  function countDraws(gl, parts) {
    const { drawArrays, viewport, scissor, enable, disable } = gl;
    let vw = 0, vh = 0, sw = 0, sh = 0, cut = false;
    parts.draws = 0;
    parts.pixels = 0;
    gl.viewport = function (x, y, w, h) { vw = w; vh = h; return viewport.apply(gl, arguments); };
    gl.scissor = function (x, y, w, h) { sw = w; sh = h; return scissor.apply(gl, arguments); };
    gl.enable = function (cap) { if (cap === gl.SCISSOR_TEST) cut = true; return enable.apply(gl, arguments); };
    gl.disable = function (cap) { if (cap === gl.SCISSOR_TEST) cut = false; return disable.apply(gl, arguments); };
    gl.drawArrays = function () {
      parts.draws++;
      parts.pixels += cut ? Math.min(sw, vw) * Math.min(sh, vh) : vw * vh;
      return drawArrays.apply(gl, arguments);
    };
  }
  // fs with the lines of the middle clouds (on) or without them: between a
  // line "//[ middle clouds" and a line "//]", the lines before a line
  // "//| without" (or all of them) are theirs, and those after it stand in
  // their place in a program that has none. Without them the text is what
  // it was before there were middle clouds, so a page that never shows any
  // compiles the same programs as then (see `mid` in makeSky).
  // Each line taken out, the markers too, leaves an empty line in its place,
  // and the joiner's #line directives stay (see assemble in glsl.js): so
  // every line keeps its file's line number in the compiler's messages.
  const empty = text => text.replace(/^.*$/gm, line => (LINE_DIRECTIVE.test(line) ? line : ''));
  const midLines = (src, on) => src.replace(/^\/\/\[ middle clouds\n([^]*?)(?:^\/\/\| without\n([^]*?))?^\/\/\]\n/gm,
    (all, mid, plain) => '\n' + (on ? mid : empty(mid)) + (plain === undefined ? '' : '\n' + (on ? empty(plain) : plain)) + '\n');

  // The scene is sent to the compiler for every pass. Drop line comments
  // and indentation after selecting the middle clouds, keeping every
  // newline and #line for errors. Leave more complex sources untouched.
  const sceneSource = (src, mid) => {
    const text = midLines(src, mid);
    if (text.includes('/*') || text.includes('\\')) return text;
    return text.replace(/\/\/[^\n]*|^[\t ]+|[\t ]+$/gm, '');
  };
export { countMemory, countDraws, midLines, sceneSource };
