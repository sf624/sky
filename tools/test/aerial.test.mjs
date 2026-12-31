// No traffic to GSI. Verify the slot and request lifetimes with a
// delayed decode and exercise both sides of the Web Mercator window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as drain } from 'node:timers/promises';
import { aerialView, aerialLayer } from '../../js/aerial.js';
import { FOV, RAD } from '../../js/constants.js';

const down = [1, 0, 0, 0, 0, 1, 0, -1, 0];
function axes(lat, lon) {
  const a = lat * RAD, b = lon * RAD;
  return [Math.sin(b), -Math.cos(b), 0, Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a),
    Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)];
}
const view = (a = 35.3, b = 136.5, km = 3.32, cam = down) => aerialView(axes(a, b), cam, FOV, 16 / 9, km);

test('only an explicit choice on a map with relief can request photographs', async () => {
  globalThis.location = { search: '' };
  for (const q of ['', 'land=1', 'aerial=gsi', 'land=1&aerial=other', 'land=1&aerial=gsi&relief=0', 'land=1&aerial=gsi']) {
    globalThis.location.search = '?' + q;
    const { AERIAL_ON } = await import('../../js/flags.js?' + q);
    assert.equal(AERIAL_ON, q === 'land=1&aerial=gsi');
  }
  globalThis.location.search = '';
});

test('exclude GRUS, other continents, space and a banked view above the horizon', () => {
  assert.equal(view(20.43, 136.09), null);
  assert.equal(view(35, -119), null);
  assert.equal(view(35, 138, 14), null);
  assert.equal(view(35, 138, 400), null);
  assert.equal(view(35, 138, .3, [0, 0, -1, -1, 0, 0, 0, 1, 0]), null);
  assert.equal(view(35, 138, 11).weight, .5);
});

test('the XYZ centre and the ring agree across a wrap and across Japan', () => {
  for (const a of [24.5, 35.3, 40.1, 45.8]) {
    for (let b = 136.41; b < 136.61; b += .003) {
      const { x, y, tiles } = view(a, b);
      assert.ok(Math.abs(x - (b + 180) / 360 * 16384 % 8) < 1e-10);
      assert.ok(Math.abs(y - (Math.PI - Math.log(Math.tan((90 + a) * RAD / 2))) / (2 * Math.PI) * 16384 % 8) < 1e-10);
      assert.equal(new Set(tiles.map(t => t.slot)).size, tiles.length);
      assert.ok(tiles.some(t => t.visible && t.slot === Math.floor(x) + Math.floor(y) * 8));
    }
  }
  const visible = cam => view(35.3, 136.5, 3.32, cam).tiles.filter(t => t.visible).map(t => t.i);
  const east = visible([0, 0, 1, 0, 1, 0, -1, 0, 0]);
  const west = visible([0, 0, -1, 0, 1, 0, 1, 0, 0]);
  assert.ok(east.length && west.length && Math.min(...east) > Math.min(...west));
});

// Limit a request to a single tile, then fly eight tiles east into
// the same slot. A response or GPU failure must never reveal the other one.
const here = view();
here.tiles = [here.tiles.find(t => t.visible)];
const first = here.tiles[0];
const away = { ...here, tiles: [{ ...first, i: first.i + 8, key: (first.i + 8) + '/' + first.j }] };

function browser(t, get) {
  const credit = { hidden: true, ownerDocument: { hidden: false } };
  const changed = [], requests = [], uploaded = [], uniforms = {}, timers = new Set();
  const noop = () => {};
  const gl = {
    activeTexture: noop, createTexture: () => ({}), bindTexture: noop, deleteTexture: noop,
    texStorage2D: noop, texParameteri: noop, generateMipmap: noop, texSubImage2D: (...args) => uploaded.push(args),
    getError: () => gl.error, NO_ERROR: 0, error: 0,
    uniform1i: noop, uniform3f: (name, ...v) => { uniforms[name] = v; },
    uniform4fv: (name, v) => { uniforms[name] = [...v]; }
  };
  t.mock.method(globalThis, 'fetch', (url, options) => {
    requests.push({ url, ...options });
    return get();
  });
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    if (ms === 100) timers.add(fn);
    return fn;
  });
  t.mock.method(globalThis, 'clearTimeout', fn => timers.delete(fn));
  t.mock.method(console, 'warn', noop);
  const old = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async blob => ({ width: 256, height: 256, blob, close: noop });
  t.after(() => {
    if (old) globalThis.createImageBitmap = old;
    else delete globalThis.createImageBitmap;
  });
  const layer = aerialLayer(gl, credit, update => changed.push(update));
  const resume = () => {
    const due = [...timers];
    timers.clear();
    for (const f of due) f();
  };
  const draw = () => layer.draw({}, (_, name) => name);
  t.after(layer.close);
  return { layer, gl, credit, changed, requests, uploaded, resume, draw, uniforms };
}

test('one paced request, with credit on the first blended frame and no stale slot', async t => {
  const { layer, credit, requests, uploaded, draw, uniforms, resume } = browser(t, () => new Response('jpg'));
  credit.ownerDocument.hidden = true;
  layer.tick(0, here);
  assert.equal(requests.length, 0);
  credit.ownerDocument.hidden = false;
  layer.tick(1, here);
  layer.tick(2, here);
  assert.equal(layer.waiting(), 1);
  await drain();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/14/' + first.key + '.jpg');
  assert.equal(requests[0].credentials, 'omit');
  assert.equal(requests[0].referrerPolicy, 'no-referrer');
  assert.equal(layer.waiting(), 0);
  assert.equal(uploaded.length, 1);
  assert.deepEqual(uploaded[0].slice(2, 4), [first.i % 8 * 256, first.j % 8 * 256]);
  assert.equal(layer.tick(10, here), 1);
  draw();
  assert.ok(credit.hidden);
  assert.equal(layer.tick(310, here), .5);
  draw();
  assert.equal(uniforms.uAerialFade[first.slot], .5);
  assert.equal(credit.hidden, false);
  assert.equal(layer.tick(610, here), 0);
  assert.equal(layer.info().ready, 1);
  layer.tick(620, away);
  draw();
  assert.equal(uniforms.uAerialEye[2], 0);
  assert.equal(requests.length, 1);
  resume();
  await drain();
  assert.equal(requests.length, 2);
  layer.close();
  assert.ok(credit.hidden);
});

test('a reply overtaken by flight or a closed context cannot upload or start another request', async t => {
  let reply;
  const { layer, requests, uploaded, resume } = browser(t, () => new Promise(r => { reply = r; }));
  layer.tick(0, here);
  layer.tick(1, away);
  assert.ok(requests[0].signal.aborted);
  reply(new Response('late'));
  await drain();
  resume();
  assert.equal(requests.length, 2);
  layer.close();
  assert.ok(requests[1].signal.aborted);
  reply(new Response('later'));
  await drain();
  resume();
  assert.equal(requests.length, 2);
  assert.equal(uploaded.length, 0);
});

test('a missing tile leaves the map in place and a busy host receives no further requests', async t => {
  let status = 404;
  const { layer, requests, uploaded, changed, resume } = browser(t, () => new Response('', { status }));
  layer.tick(0, here);
  await drain();
  layer.tick(1, here);
  resume();
  assert.equal(requests.length, 1);
  assert.equal(layer.info().missing, 1);
  status = 429;
  layer.tick(2, away);
  await drain();
  assert.equal(layer.info().error, true);
  layer.tick(3, view());
  resume();
  assert.equal(requests.length, 2);
  assert.equal(uploaded.length, 0);
  assert.deepEqual(changed, [false, false]);
  assert.equal(layer.waiting(), 0);
});

test('an upload failure while reusing a slot drops the damaged atlas', async t => {
  const { layer, gl, resume, uniforms, draw } = browser(t, () => new Response('jpg'));
  layer.tick(0, here);
  await drain();
  layer.tick(1, here);
  layer.tick(601, here);
  assert.equal(layer.info().ready, 1);
  gl.error = 1285;
  layer.tick(650, away);
  resume();
  await drain();
  layer.tick(700, here);
  assert.equal(layer.info().ready, 0);
  assert.equal(layer.info().error, true);
  draw();
  assert.equal(uniforms.uAerialEye[2], 0);
});
