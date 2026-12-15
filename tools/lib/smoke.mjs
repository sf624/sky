// The smoke test: the page starts in headless Chrome (on SwiftShader in CI) and draws a first picture.
// It fails on: a page that does not become ready (a shader that did not compile or link makes the page say
// data-sky="failed"), a console error or an uncaught exception, a request for a file that fails (404), a first
// picture later than a bound, and a blank picture (one colour) after a few frames at a small size.
import { readPng } from './png.mjs';

export const SMOKE = { size: '320x180', frames: 4, ms: 50, firstMs: +(process.env.SKY_SMOKE_FIRST_MS || 360000) };

// The share of pixels that differ from the first pixel by more than `tol` levels in some channel, and the
// range of each channel. A picture is blank when no pixel differs. rgb: Uint8Array of w*h*3.
export function blankness(rgb, tol = 2) {
  let off = 0;
  const lo = [255, 255, 255], hi = [0, 0, 0];
  for (let i = 0; i < rgb.length; i += 3) {
    let d = false;
    for (let c = 0; c < 3; c++) {
      const v = rgb[i + c];
      if (v < lo[c]) lo[c] = v;
      if (v > hi[c]) hi[c] = v;
      if (Math.abs(v - rgb[c]) > tol) d = true;
    }
    if (d) off++;
  }
  const n = rgb.length / 3;
  return { blank: off === 0, differing: n ? off / n : 0, range: hi.map((h, c) => h - lo[c]) };
}

// The lines of the page's console and exceptions, as problems (a missing favicon is already left out by the driver).
export const problemsOf = (errors) => errors.map((e) => `console error or exception: ${String(e).split('\n')[0]}`);

// Opens the page, steps the frames, looks at the picture. Returns { problems, readyMs, differing }.
export async function smoke(session, root, { size, frames = SMOKE.frames, ms = SMOKE.ms, firstMs = SMOKE.firstMs, query = '' }) {
  const problems = [];
  let p;
  try {
    p = await session.open(root, query, { w: size.w, h: size.h, hide: false });
  } catch (err) {
    return { problems: [`the page did not start: ${String(err.message).split('\n').slice(0, 6).join(' | ')}`], readyMs: null };
  }
  try {
    if (p.readyMs > firstMs) problems.push(`the first picture came after ${p.readyMs} ms, bound ${firstMs} ms (SKY_SMOKE_FIRST_MS)`);
    await p.step(frames, ms);
    const img = readPng(await p.shot());
    const b = blankness(img.rgb);
    if (b.blank) problems.push(`the picture is blank (one colour) after ${frames} frames at ${img.w}x${img.h}`);
    problems.push(...problemsOf(p.errors));
    return { problems, readyMs: p.readyMs, differing: b.differing, range: b.range, warnings: p.warnings };
  } finally {
    await p.close();
  }
}
