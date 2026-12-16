  // ---------- The shaders' joiner ----------
  // A shader may be one file of glsl/ or a root file that includes others
  // (the scene: glsl/scene.glsl and its parts in glsl/scene/). The loader
  // (shaders.js) joins each shader once, right after the fetch. A pure
  // function, text in and text out: the tools and the tests run it in Node.
  //
  // assemble(root, files) returns the text of the shader whose root file is
  // `root` (a name such as 'scene.glsl'), each include line replaced by the
  // text of the file it names. `files` maps names, relative to glsl/, to
  // their texts (a Map or a plain object).
  // - An include line is a whole line `#include "scene/sea.glsl"`: no space
  //   before the #, one space after `include`, the name in double quotes,
  //   nothing after. Names are relative to glsl/, not to the file that
  //   includes them: lower case letters, digits, '-', '_' and '/', ending in
  //   .glsl.
  // - Any other line whose directive is #include (indented, `# include`,
  //   angle brackets, a comment after it) throws, with the file and line, so
  //   that a typo never reaches the compiler. A commented-out include
  //   (`// #include …`) is plain text.
  // - A file is joined once in a shader: a second include of it throws
  //   ("included twice", with where), and so does a cycle (with its chain).
  // - A file not in `files` throws, with its name and the line that includes
  //   it.
  // - A file's text ends with exactly one newline when it is joined: one
  //   without a last newline gets one, and blank lines at its end are
  //   dropped. Nothing else is touched. (So a part never relies on a blank
  //   line at its end: the blank lines between parts stand in the root.)
  // - Include lines are joined wherever they stand, inside #if frames and
  //   inside the middle clouds' markers too: the joiner does not run the
  //   preprocessor. Every program gets the same joined text; fragment() in
  //   renderer.js applies midLines and the defines to it.
  // It returns { text, files }: the names joined, in the order they were
  // first included, the root first.
  const INCLUDE_LINE = /^#include "([a-z0-9_\-/]+\.glsl)"$/;
  function assemble(root, files) {
    const textOf = name => (files instanceof Map ? files.get(name) : Object.prototype.hasOwnProperty.call(files, name) ? files[name] : undefined);
    const order = [], done = new Set();
    const join = (name, chain, from) => {
      if (chain.includes(name)) throw new Error(`shader include cycle: ${[...chain, name].join(' -> ')}`);
      if (done.has(name)) throw new Error(`shader file ${name} included twice (again by ${from})`);
      const text = textOf(name);
      if (typeof text !== 'string') throw new Error(`shader file ${name} is missing${from ? ` (included by ${from})` : ''}`);
      done.add(name);
      order.push(name);
      let out = '';
      text.replace(/\n+$/, '').split('\n').forEach((line, i) => {
        if (/^\s*#\s*include\b/.test(line)) {
          const m = INCLUDE_LINE.exec(line);
          if (!m) throw new Error(`${name}:${i + 1}: not an include line of the form #include "name.glsl": ${line.slice(0, 80)}`);
          out += join(m[1], [...chain, name], `${name}:${i + 1}`);
        } else out += line + '\n';
      });
      return out;
    };
    const text = join(root, [], '');
    return { text, files: order };
  }
export { assemble };
