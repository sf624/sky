// Offline flight. Advance the page once per output frame, even on a
// machine that cannot draw in real time. Only the sky canvas is filmed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { sleep, which } from './browser.mjs';
import { waitLand } from './page.mjs';

const FPS = 60, W = 1280, H = 720;
const DAY = 'date=80&lat=35&time=13.5&moon=0&alt=4&cloud=0.48&cirrus=0.03&wind=12&mid=0.25&midform=1&midbase=5.1&middepth=0.7&wing=left&heading=44&pitch=-3&quality=high';

// Copy URL gives the full address. Only its query belongs to the
// recording. Session.open serves the local page and never visits it.
export function recording({ q, seconds = '10', out }) {
  if (!/^[1-9]\d*$/.test(seconds) || !Number.isSafeInteger(+seconds * FPS)) throw new Error('record: --seconds needs a positive whole number');
  if (!out || !/\.webm$/i.test(out)) throw new Error('record: choose a new .webm file for --out');
  if (fs.lstatSync(out, { throwIfNoEntry: false })) throw new Error('record: output already exists: ' + out);
  const text = q ?? DAY;
  const view = new URLSearchParams(text.slice(text.indexOf('?') + 1).split('#')[0]);
  if (!text.includes('=') || !view.size || [...view.keys()].some(key => !/^[\w.-]+$/.test(key))) throw new Error('record: --q needs a sky query or Copy URL');
  if (view.has('wing') && !['left', 'right', '1', 'off'].includes(view.get('wing'))) throw new Error('record: wing must be left, right or off');
  if (view.has('row') && !['aft', 'wing'].includes(view.get('row'))) throw new Error('record: row must be aft or wing');
  if (view.has('flaps') && !['auto', 'up', 'takeoff', 'landing', 'ground'].includes(view.get('flaps'))) throw new Error('record: unknown flaps setting');
  if (view.has('pane') && !['0', '1'].includes(view.get('pane'))) throw new Error('record: pane must be 0 or 1');
  if (!view.has('speed')) view.set('speed', '500');
  if (!Number.isFinite(+view.get('speed')) || +view.get('speed') <= 0) throw new Error('record: set a positive speed in km/h');
  view.set('hud', '0');
  view.set('res', '1');
  if (!view.has('quality') || view.get('quality') === 'auto') view.set('quality', 'max');
  return { q: view.toString(), file: path.resolve(out), frames: +seconds * FPS, land: view.get('land') === '1' };
}

// Use the encoder installed on the machine. Playwright also installs
// a build with MJPEG input and VP9 output alongside its browser.
export function findEncoder() {
  if (process.env.SKY_FFMPEG) {
    const given = process.env.SKY_FFMPEG;
    const file = path.basename(given) === given ? which(given) : path.resolve(given);
    if (file && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      try { fs.accessSync(file, fs.constants.X_OK); return file; } catch {}
    }
    throw new Error('record: SKY_FFMPEG must name an executable');
  }
  const command = which('ffmpeg');
  if (command) return command;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cache)) {
    const dirs = fs.readdirSync(cache).filter(d => /^ffmpeg-\d+$/.test(d));
    for (const d of dirs.sort((a, b) => +b.slice(7) - +a.slice(7))) {
      const file = path.join(cache, d, 'ffmpeg-linux');
      try { fs.accessSync(file, fs.constants.X_OK); return file; } catch {}
    }
  }
  throw new Error('record: set SKY_FFMPEG to an FFmpeg executable with libvpx-vp9');
}

async function prepare(page, land) {
  if (land) {
    // Let the tiles fade in at rest. Preserve the actual speed. Above
    // 1000 km/h the slider's logarithmic stops can round the value.
    const speed = value => page.eval(`(async () => {
      const { state } = await import(new URL('js/state.js', document.baseURI));
      const old = state.speed;
      state.speed = ${value}; return old;
    })()`);
    const saved = await speed(0);
    await waitLand(page);
    await speed(saved);
  }
  await page.eval(`(async () => {
    const { state } = await import(new URL('js/state.js', document.baseURI));
    if (!(state.speed > 0)) throw Error('record: speed rounds to a stop on the page');
    const sky = document.getElementById('sky'), gl = sky.getContext('webgl2');
    // Low and medium quality may cap the canvas below 720p. Scale
    // it as the browser does on screen, keeping the user's quality.
    const frame = document.createElement('canvas');
    frame.width = ${W}; frame.height = ${H};
    window.__take = () => {
      window.__step(1, 1000 / ${FPS});
      const code = gl.getError();
      if (gl.isContextLost() || code) throw Error('record: WebGL frame failed, error ' + code);
      if (${land} && document.querySelector('[data-land]')?.dataset.land !== 'ready') throw Error('record: land is not ready');
      const direct = sky.width === frame.width && sky.height === frame.height;
      if (!direct) frame.getContext('2d').drawImage(sky, 0, 0, frame.width, frame.height);
      return { time: state.flown, size: [sky.width, sky.height], data: (direct ? sky : frame).toDataURL('image/jpeg', 1) };
    };
  })()`);
  // Two seconds for the meter and the moving average to settle.
  for (let i = 0; i < 2 * FPS; i += 10) {
    await page.step(10, 1000 / FPS);
    await sleep(20);
  }
}

export async function* pictures(page, count) {
  let start;
  for (let i = 0; i < count; i++) {
    const { time, size, data } = await page.eval('window.__take()');
    if (page.errors.length) throw new Error('record: ' + page.errors[0]);
    if (i === 0) {
      start = time;
      if (size[0] !== W || size[1] !== H) console.log(`record: scaling the ${size.join('x')} canvas to ${W}x${H}`);
    }
    if (!Number.isFinite(time) || Math.abs(time - start - i / FPS) > 1e-5) throw new Error('record: flight clock stalled at frame ' + i);
    if (!data.startsWith('data:image/jpeg;base64,')) throw new Error('record: cannot read the sky at frame ' + i);
    if (i && i % (5 * FPS) === 0) console.log(`record: ${i}/${count} frames`);
    yield Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
  }
}

// Canvas JPEG uses full-range BT.601. Make the conversion explicit
// before labelling the WebM limited-range BT.709. The pipe applies
// back pressure, so a long flight need not fit in memory.
export async function encode(encoder, file, images) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const work = fs.mkdtempSync(path.join(dir, '.sky-')), temp = path.join(work, 'flight.webm');
  // sky.mjs exits synchronously on a signal or timeout.
  const discard = () => fs.rmSync(work, { force: true, recursive: true });
  process.once('exit', discard);
  try {
    const child = spawn(encoder, ['-hide_banner', '-loglevel', 'error', '-n',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
      '-vf', 'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+bicubic,format=yuv420p',
      '-an', '-c:v', 'libvpx-vp9', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-b:v', '19M', '-crf', '3', '-maxrate', '24M', '-bufsize', '80M', '-g', String(2 * FPS),
      '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-tile-columns', '2', '-threads', '8', temp],
    { stdio: ['pipe', 'ignore', 'inherit'] });
    const exit = once(child, 'close');
    try {
      const [[status]] = await Promise.all([exit, pipeline(images, child.stdin)]);
      if (status !== 0) throw new Error('record: FFmpeg exited with status ' + status);
    } finally {
      if (child.exitCode === null) child.kill();
      await exit.catch(() => {});
    }
    fs.copyFileSync(temp, file, fs.constants.COPYFILE_EXCL);
  } finally {
    process.off('exit', discard);
    discard();
  }
}

export async function record(session, root, plan, encoder) {
  const page = await session.open(root, plan.q, { w: W, h: H, dpr: 1, hide: true });
  try {
    await prepare(page, plan.land);
    await encode(encoder, plan.file, pictures(page, plan.frames));
    console.log(`${plan.file}: ${plan.frames} frames, ${W}x${H} at ${FPS} fps`);
  } finally {
    await page.close();
  }
}
