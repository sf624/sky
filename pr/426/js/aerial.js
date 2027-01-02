import { RG } from './atmosphere.js';
import { RAD } from './constants.js';

// GSI Tiles, live from the publisher. See THIRD_PARTY_NOTICES.md.
// A small moving window on GSI's seamless photography. Only z14, the
// first level of the high-resolution series. Its XYZ tiles run south
// from 85° N, unlike the map's equally spaced rows in latitude.
const WORLD = 2 ** 14, SIZE = 256, SIDE = 8, RANGE = 3.4;
const STEP = 2 * Math.PI / WORLD;
const source = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/14/';

// The same centre and radius as in aerialColour. A diameter below seven
// tiles lets any horizontal or vertical span fit on the eight-slot ring.
// Restrict requests to aircraft views around Japan. In particular, stay well
// north of the GRUS imagery off Okinotorishima.
function aerialView(axis, camera, fov, aspect, height) {
  if (height >= 14) return null;
  const x = axis[3], y = axis[4], z = axis[5];
  const r = Math.hypot(x, y), lat = Math.atan2(z, r), lon = Math.atan2(y, x);
  if (lat < 24 * RAD || lat > 46 * RAD || lon < 122 * RAD || lon > 146 * RAD) return null;
  const cx = WORLD / 2 + lon / STEP;
  const cy = WORLD / 2 - Math.asinh(z / r) / STEP;
  const down = height / (RG * STEP * r);
  const v = Math.tan(fov / 2), h = v * aspect;
  // No ray in the view points down, including with the aircraft banked.
  if (camera[7] >= h * Math.abs(camera[1]) + v * Math.abs(camera[4])) return null;
  // A tile and some margin for the relief and for turns of the head.
  // The page's horizontal axes rotate away from west and south in flight.
  const east = (x * axis[1] - y * axis[0]) / r, south = -axis[2] / r;
  const tiles = [];
  for (let j = Math.floor(cy - RANGE); j <= cy + RANGE; j++) {
    for (let i = Math.floor(cx - RANGE); i <= cx + RANGE; i++) {
      const dx = i + .5 - cx, dy = j + .5 - cy;
      if (Math.hypot(Math.max(0, Math.abs(dx) - .5), Math.max(0, Math.abs(dy) - .5)) > RANGE) continue;
      const a = east * dx + south * dy, b = south * dx - east * dy;
      const dot = k => a * camera[k] - down * camera[k + 1] + b * camera[k + 2];
      const depth = dot(6), u = dot(0), w = dot(3);
      const visible = depth > -1 && Math.abs(u) < h * depth + Math.hypot(1, h)
        && Math.abs(w) < v * depth + Math.hypot(1, v);
      tiles.push({ i, j, key: i + '/' + j, slot: i % SIDE + SIDE * (j % SIDE), visible,
        distance: u * u + w * w + .06 * (dx * dx + dy * dy) });
    }
  }
  const t = Math.min(1, (14 - height) / 6);
  return { x: cx % SIDE, y: cy % SIDE, weight: t * t * (3 - 2 * t), tiles };
}

// One request at a time with a short gap. Keep only the tiles on the
// GPU and the current window's requests. A missing tile is a normal
// edge of coverage. On a service or network error stop asking this host.
function aerialLayer(gl, credit, changed) {
  const target = gl.TEXTURE_2D, slots = [], fade = new Float32Array(SIDE * SIDE);
  let atlas, view, current, timer, pending = [], stopped = false, error = false;
  let bytes = 0, tiles = 0, missing = 0;
  credit.hidden = true;

  function upload(t, bitmap) {
    if (bitmap.width !== SIZE || bitmap.height !== SIZE) throw new Error('unexpected tile size');
    gl.activeTexture(gl.TEXTURE29);
    try {
      if (!atlas) {
        atlas = gl.createTexture();
        gl.bindTexture(target, atlas);
        gl.texStorage2D(target, 6, gl.SRGB8_ALPHA8, SIZE * SIDE, SIZE * SIDE);
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      gl.texSubImage2D(target, 0, (t.i % SIDE) * SIZE, (t.j % SIDE) * SIZE, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(target);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('tile upload failed');
    } catch (e) {
      // A failed upload may already have overwritten an old slot.
      // Drop its mips too. None of the atlas can be trusted now.
      if (atlas) gl.deleteTexture(atlas);
      atlas = null;
      slots.length = 0;
      throw e;
    } finally {
      gl.activeTexture(gl.TEXTURE0);
    }
    slots[t.slot] = { key: t.key, since: null };
    tiles++;
  }

  async function pump() {
    if (stopped || error || current || timer || !pending.length || credit.ownerDocument.hidden) return;
    const t = pending.shift(), stop = new AbortController();
    current = { key: t.key, stop };
    let updated = false;
    const timeout = setTimeout(() => stop.abort(), 10000);
    try {
      const response = await fetch(source + t.key + '.jpg', {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop.signal
      });
      if (stopped || current?.key !== t.key) return;
      if (response.status === 404) {
        slots[t.slot] = { key: t.key, missing: true };
        missing++;
        return;
      }
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      try {
        if (!stopped && current?.key === t.key) {
          updated = true;
          upload(t, bitmap);
          bytes += blob.size;
        }
      } finally {
        bitmap.close();
      }
    } catch (e) {
      if (!stopped && current?.key === t.key) {
        error = true;
        pending = [];
        console.warn('Sky: stopped loading aerial photographs:', e);
      }
    } finally {
      clearTimeout(timeout);
      current = null;
      if (!stopped) {
        timer = setTimeout(() => { timer = null; pump(); }, 100);
        changed(updated);
      }
    }
  }

  function tick(now, next) {
    if (stopped) return 0;
    view = next;
    const wanted = next?.tiles ?? [];
    if (current && !wanted.some(t => t.key === current.key)) {
      current.key = null;
      current.stop.abort();
    }
    // Rebuild the short queue before fetching. Turning round changes
    // its order without discarding the already resident photographs.
    pending = error ? [] : wanted.filter(t => t.visible && t.key !== current?.key && slots[t.slot]?.key !== t.key)
      .sort((a, b) => a.distance - b.distance);
    pump();
    fade.fill(0);
    let fading = 0;
    for (const t of wanted) {
      const slot = slots[t.slot];
      if (!slot || slot.key !== t.key || slot.missing) continue;
      slot.since ??= now;
      const f = Math.max(0, Math.min(1, (now - slot.since) / 600));
      fade[t.slot] = f;
      fading += 1 - f;
    }
    return fading;
  }

  function draw(program, place) {
    if (!atlas || !view || !fade.some(x => x > 0)) {
      gl.uniform1i(place(program, 'uAerial'), 2);
      gl.uniform3f(place(program, 'uAerialEye'), 0, 0, 0);
      return;
    }
    // Unit 29's other target is a 3D texture in a different program.
    gl.uniform1i(place(program, 'uAerial'), 29);
    gl.uniform3f(place(program, 'uAerialEye'), view.x, view.y, view.weight);
    gl.uniform4fv(place(program, 'uAerialFade'), fade);
    // Keep the credit through the frame history and in full screen.
    if (credit.hidden) credit.hidden = false;
  }

  function close() {
    stopped = true;
    current?.stop.abort();
    clearTimeout(timer);
    pending = [];
    if (atlas) gl.deleteTexture(atlas);
    atlas = null;
    credit.hidden = true;
  }
  const waiting = () => pending.length + (current ? 1 : 0);
  const info = () => ({ tiles, bytes, missing, error, waiting: waiting(), ready: fade.filter(x => x === 1).length });
  return { tick, draw, close, waiting, info };
}

export { aerialView, aerialLayer };
