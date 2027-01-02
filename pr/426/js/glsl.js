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
  //   renderer.js applies midLines and the defines (withDefines) to it.
  // It returns { text, files }: the names joined, in the order they were
  // first included, the root first. A file's place in `files` is its source
  // number in the compiler's messages (the root is 0).
  // - #line directives keep each file's own line numbers in the joined text
  //   (`#line L S`: the next line is line L of source S). Before a part's
  //   text: `#line 1 k`, k its source number. After it: the including file's
  //   next line. After each #elif, #else and #endif of a file that includes
  //   others: its next line again. (The compiler ignores a #line in a branch
  //   that it skips, but counts the skipped lines: without that, a skipped
  //   part's lines would count as lines of the file around it.) A directive
  //   right before another is left out, and none comes after a file's last
  //   line. So a compiler's message names the file and its line (nameLog),
  //   except on an #elif, #else or #endif of a file with includes that ends
  //   a skipped branch holding a part or a #line directive: no directive
  //   can reach that line, and its
  //   number is too large.
  //   The #version line must come first: a root's line 1 is its #version
  //   line, and withDefines puts `#line 2 0` after the defines.
  const INCLUDE_LINE = /^#include "([a-z0-9_\-/]+\.glsl)"$/;
  // An #elif, #else or #endif line, after which a file that includes others
  // gives its line number again.
  const FRAME_LINE = /^\s*#\s*(elif|else|endif)\b/;
  // A #line directive of the joiner (and of withDefines): midLines keeps
  // these lines where it empties the others.
  const LINE_DIRECTIVE = /^#line \d+ \d+$/;
  function assemble(root, files) {
    const textOf = name => (files instanceof Map ? files.get(name) : Object.prototype.hasOwnProperty.call(files, name) ? files[name] : undefined);
    const order = [], done = new Set(), out = [];
    // (A directive right after another one: the second alone counts.)
    const line = (n, source) => {
      if (out.length && LINE_DIRECTIVE.test(out[out.length - 1])) out.pop();
      out.push(`#line ${n} ${source}`);
    };
    const join = (name, chain, from) => {
      if (chain.includes(name)) throw new Error(`shader include cycle: ${[...chain, name].join(' -> ')}`);
      if (done.has(name)) throw new Error(`shader file ${name} included twice (again by ${from})`);
      const text = textOf(name);
      if (typeof text !== 'string') throw new Error(`shader file ${name} is missing${from ? ` (included by ${from})` : ''}`);
      done.add(name);
      const source = order.push(name) - 1;
      const lines = text.replace(/\n+$/, '').split('\n');
      const includes = lines.some(l => INCLUDE_LINE.test(l));
      lines.forEach((l, i) => {
        const last = i === lines.length - 1;
        if (/^\s*#\s*include\b/.test(l)) {
          const m = INCLUDE_LINE.exec(l);
          if (!m) throw new Error(`${name}:${i + 1}: not an include line of the form #include "name.glsl": ${l.slice(0, 80)}`);
          line(1, order.length);
          join(m[1], [...chain, name], `${name}:${i + 1}`);
          if (!last) line(i + 2, source);
        } else {
          out.push(l);
          if (includes && !last && FRAME_LINE.test(l)) line(i + 2, source);
        }
      });
    };
    join(root, [], '');
    return { text: out.join('\n') + '\n', files: order };
  }
  // The text of a fragment shader with the lines `defs` (#define lines, or
  // '') put after its #version line, and `#line 2 0` after them, so that
  // the lines of the shader's own file keep their numbers.
  function withDefines(text, defs) {
    if (!defs) return text;
    return text.replace('#version 300 es\n', `#version 300 es\n${defs.replace(/\n?$/, '\n')}#line 2 0\n`);
  }
  // A compiler's info log with each place `ERROR: S:L:` (or `WARNING:`) as
  // `ERROR: file:L:`, the file being files[S] (the list assemble returns,
  // relative to glsl/). A line of another form, and a source number that is
  // not in the list, stay as they are (and a log that is not a string, as
  // null after a lost context).
  const nameLog = (log, files) => typeof log !== 'string' ? log : log.replace(/^(ERROR|WARNING): (\d+):(\d+):/gm,
    (all, kind, source, n) => (+source < files.length ? `${kind}: ${files[+source]}:${n}:` : all));
export { assemble, withDefines, nameLog, LINE_DIRECTIVE };
