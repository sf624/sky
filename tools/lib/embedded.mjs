// The browser scripts written as templates in tools/lib/d3d.mjs, for ESLint (eslint.config.js): each one's text as the
// browser gets it, at its line of the module. Nothing is run. What cannot be mapped is an error, never skipped.
const TEMPLATE = /^const (\w+) = `[^`\n]*?<script>([^]*?)<\/script>`;$/gm;

export function embeddedScripts(source) {
  const found = [...source.matchAll(TEMPLATE)];
  if (found.map((m) => m[1]).join() !== 'INJECT,PROGRAMS' || (source.match(/<script\b/gi) || []).length !== 2) {
    throw new Error('embedded scripts: expected only the templates INJECT and PROGRAMS (see tools/lib/embedded.mjs)');
  }
  return found.map((m) => {
    const start = m.index + m[0].indexOf('<script>') + '<script>'.length;
    const before = source.slice(0, start).split('\n');
    const body = m[2].replace(/\\([^])|\$\{([^}]*)\}|`/g, (all, escaped, expression) => {
      if (escaped === '\\' || escaped === '`') return escaped;
      // A function put in as its text (frame.mjs, linted there): a stand-in of the same width.
      if (expression === 'captureCanvas') return '(c => c)'.padEnd(all.length);
      throw new Error(`embedded scripts: cannot map ${all} in ${m[1]}`);
    });
    return '\n'.repeat(before.length - 1) + ' '.repeat(before.at(-1).length) + body;
  });
}
