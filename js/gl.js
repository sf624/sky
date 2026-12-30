import { LINE_DIRECTIVE } from './glsl.js';

  // Counts the bytes of the textures that gl makes, into memory.bytes (for
  // ?stats, which shows them): it wraps the calls that allocate and free
  // them on this context alone. The canvas's own buffers count 12 bytes a
  // pixel (colour, depth, and the one shown).
  function countMemory(gl, memory) {
    const per = { [gl.RGBA8]: 4, [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.RGBA32UI]: 16, [gl.RG8]: 2, [gl.R8]: 1,
      [gl.RG16F]: 4, [gl.R16F]: 2, [gl.R32F]: 4, [gl.DEPTH_COMPONENT32F]: 4, [gl.RGB10_A2]: 4, [gl.R11F_G11F_B10F]: 4 };
    const held = new Map();
    const binding = { [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D, [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D, [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY };
    // (Each texture's bytes by level; `fixed`: made with its levels, by texStorage.)
    const add = (target, bytes, level, fixed = false) => {
      const t = gl.getParameter(binding[target]);
      if (!t) return;
      const was = held.get(t) || [];
      was[level] = bytes;
      was.fixed = was.fixed || fixed;
      held.set(t, was);
    };
    const sum = () => {
      let b = 0;
      for (const levels of held.values()) for (const x of levels) b += x || 0;
      memory.bytes = b + 12 * gl.drawingBufferWidth * gl.drawingBufferHeight;
    };
    const { texStorage2D, texStorage3D, texImage2D, texImage3D, deleteTexture, generateMipmap } = gl;
    gl.generateMipmap = function (target) {
      const was = held.get(gl.getParameter(binding[target]));
      if (was && !was.fixed && was[0]) was[1] = was[0] / (target === gl.TEXTURE_3D ? 7 : 3);
      sum();
      return generateMipmap.apply(gl, arguments);
    };
    gl.texStorage2D = function (target, levels, format, w, h) {
      let b = 0;
      for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (per[format] || 4);
      add(target, b, 0, true);
      sum();
      return texStorage2D.apply(gl, arguments);
    };
    gl.texStorage3D = function (target, levels, format, w, h, d) {
      let b = 0;
      for (let l = 0; l < levels; l++) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === gl.TEXTURE_3D ? Math.max(1, d >> l) : d) * (per[format] || 4);
      add(target, b, 0, true);
      sum();
      return texStorage3D.apply(gl, arguments);
    };
    gl.texImage2D = function (target, level, format, w, h) {
      if (arguments.length >= 8) add(target, w * h * (per[format] || 4), level);
      sum();
      return texImage2D.apply(gl, arguments);
    };
    gl.texImage3D = function (target, level, format, w, h, d) {
      add(target, w * h * d * (per[format] || 4), level);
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
