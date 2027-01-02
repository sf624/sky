// Unit tests of the wait for the land's tiles: the page's mark (landSay, read out of index.html) and the tools'
// wait on it (waitLand); the index's only (landWant) and the tools serving a level's tiles from a folder: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, pageText } from '../ref/air.mjs';
import { waitLand } from '../lib/page.mjs';
import { landIndex, landMissing, startServer } from '../lib/browser.mjs';
import { loadRegistry } from '../lib/look.mjs';
import os from 'node:os';
import path from 'node:path';

// landSay of the page, on a land object and a hero of our own.
function landSay(land, hero) {
  const text = pageText(PAGE), head = '    const landSay = eased => {';
  const a = text.indexOf(head);
  assert.ok(a >= 0, 'landSay not found');
  const b = text.indexOf('\n    };\n', a);
  const notice = (status, unavailable) => {
    assert.equal(status, hero.dataset.land);
    hero.unavailable = unavailable;
  };
  return new Function('land', 'landHero', 'notice', text.slice(a, b + 7) + 'return landSay;')(land, hero, notice);
}

const done = () => ({ state: 'ready', queue: [], fetching: 0, putting: 0, fading: 0, failed: new Set(), tries: new Map() });

test('a retry overtaken by the moving window releases its host and the wait for the map', () => {
  const src = pageText(PAGE), a = src.indexOf('    const landDiscard =');
  assert.ok(a >= 0);
  const b = src.indexOf('\n    };\n', a);
  const host = {}, t = { k: 4, layer: 50, key: '4/15_5' };
  const land = { ...done(), want: [], levels: [], hosts: new Map([['here', host]]) };
  let wake = false;
  const discard = new Function('land', 'lost', 'wake', src.slice(a, b + 7) + 'return landDiscard;')(land, false, () => { wake = true; });
  land.levels[t.k] = { url: 'here' };
  land.want[t.layer] = host.probe = t.key;
  land.tries.set(t.key, 1);
  assert.equal(discard(t), false);
  assert.equal(land.tries.size, 1);
  assert.equal(wake, false);
  land.want[t.layer] = '4/17_5';
  assert.equal(discard(t), true);
  assert.equal(host.probe, null);
  assert.equal(wake, true, 'refresh the mark even if a retry ends while the plane is parked');
  const hero = { dataset: {} };
  landSay(land, hero)(false);
  assert.equal(hero.dataset.land, 'ready');
});

test('the page says ready only when no tile is asked for, fetched, put on or fading, and the frame is not easing', () => {
  const hero = { dataset: {} };
  const land = done(), say = landSay(land, hero);
  for (const n of [1, 0]) {
    land.photoPending = n;
    say(false);
    assert.equal(hero.dataset.land, n ? 'loading' : 'ready', 'waiting for photography');
  }
  say(false);
  assert.equal(hero.dataset.land, 'ready');
  say(true);
  assert.equal(hero.dataset.land, 'loading', 'a frame still easing to the tiles');
  for (const [k, v] of [['state', 'loading'], ['queue', [{}]], ['fetching', 1], ['putting', 1], ['fading', 0.3], ['tries', new Map([['2/1_1', 1]])]]) {
    const l = { ...done(), [k]: v };
    landSay(l, hero)(false);
    assert.equal(hero.dataset.land, 'loading', k);
  }
  const f = done();
  f.failed.add('2/1_1');
  landSay(f, hero)(false);
  assert.equal(hero.dataset.land, 'failed', 'a tile failed');
  assert.equal(hero.unavailable, false);
  landSay({ ...done(), state: 'failed' }, hero)(false);
  assert.equal(hero.dataset.land, 'failed', 'no tiles.json');
  assert.equal(hero.unavailable, true);
});

// A page that says `marks` one after another, a frame each.
function fakePage(marks) {
  const p = { steps: 0, url: 'fake', errors: [] };
  p.eval = async (x) => x.includes('__land') ? '{"state":"ready"}' : marks[Math.min(p.steps, marks.length - 1)];
  p.step = async (n) => { p.steps += n; };
  return p;
}

test('the tools wait for the land: none without the mark, frames until ready, a clear failure', async () => {
  const rest = async () => {};
  assert.equal(await waitLand(fakePage(['']), { rest }), 0, 'no data-land: no wait');
  assert.equal(await waitLand(fakePage(['ready']), { rest }), 0);
  const p = fakePage(['loading', 'loading', 'loading', 'ready']);
  assert.equal(await waitLand(p, { rest }), 3);
  assert.equal(p.steps, 3);
  await assert.rejects(waitLand(fakePage(['loading', 'failed']), { rest }), /failed.*fake/s);
  let t = 0;
  await assert.rejects(waitLand(fakePage(['loading']), { rest, limit: 1000, clock: () => (t += 300) }), /not drawn after 1000 ms/);
});

// landWant of the page, on a land object of our own.
function landWant(land) {
  const text = pageText(PAGE), head = '    const landWant = (k, ix, iy, layer, needed = true) => {';
  const a = text.indexOf(head);
  assert.ok(a >= 0, 'landWant not found');
  const b = text.indexOf('\n    };\n', a);
  return new Function('land', text.slice(a, b + 7) + 'return landWant;')(land);
}

test('the index\'s only: a tile of land left out is not known (no fetch, the coarser level), one of sea still is', () => {
  const run = (only) => {
    const land = { want: new Array(3).fill(''), slots: new Float32Array(12).fill(-1), since: new Array(3).fill(-1), queue: [],
      failed: new Set(), tries: new Map(), gone: new Set(), hosts: new Map(),
      levels: [null, null, { land: new Set(['1_1', '2_1']), only: only && new Set(only), url: 'https://x/v1/' }] };
    const want = landWant(land);
    want(2, 1, 1, 0);
    want(2, 2, 1, 1);
    want(2, 3, 1, 2);
    return { queued: land.queue.map((t) => t.key), kinds: [...land.slots].filter((_, i) => i % 4 === 3) };
  };
  assert.deepEqual(run(null), { queued: ['2/1_1', '2/2_1'], kinds: [-1, -1, 0] });
  assert.deepEqual(run(['1_1']), { queued: ['2/1_1'], kinds: [-1, -1, 0] });
});

test('the tools serve the land of a level fetched from elsewhere from a folder: the index names it, and lists what it holds', async () => {
  const m = { size: 1112, border: 16, levels: [{ base: '', land: ['0_0'] }, { base: '', land: ['1_1'] },
    { base: 'https://sf624.github.io/sky-land/v1/', land: ['28_19', '28_20', '0_0'] }],
    relief: [{ land: ['0_0'] }, { base: 'https://sf624.github.io/sky-land/relief-v1/', land: ['35_6', '30_6'] }],
    cover: { base: 'https://sf624.github.io/sky-land/cover-v1/', land: ['158_27', '159_27'] } };
  const has = (t) => ['2/28_19', '2/28_20', '4/35_6', '5/158_27'].includes(t);
  const got = landIndex(m, has);
  assert.deepEqual(got.levels.slice(0, 2), m.levels.slice(0, 2));
  assert.deepEqual(got.relief[0], m.relief[0]);
  assert.deepEqual(got.relief[1], { base: '/land-tiles/', land: ['35_6', '30_6'], only: ['35_6'] });
  assert.deepEqual(got.cover, { base: '/land-tiles/', land: ['158_27', '159_27'], only: ['158_27'] });
  const { levels } = m;
  assert.ok(!('cover' in landIndex({ levels, relief: m.relief }, has)));
  assert.ok(!('relief' in landIndex({ levels }, has)), 'older colour-only index');
  assert.deepEqual(got.levels[2], { base: '/land-tiles/', land: ['28_19', '28_20', '0_0'], only: ['28_19', '28_20'] });
  assert.equal('only' in landIndex(m, () => true).levels[2], false);
  assert.equal(m.levels[2].base, 'https://sf624.github.io/sky-land/v1/', 'the index read is not changed');
  // The look entries' tiles are in the folder (tools/land unless SKY_LAND_TILES); a tile it lacks is named.
  const need = loadRegistry().entries.flatMap((e) => e.land || []);
  assert.ok(need.length > 0);
  assert.deepEqual(landMissing(need), []);
  if (!process.env.SKY_LAND_TILES) assert.deepEqual(landMissing(['2/29_20', '2/0_0']), ['2/0_0']);
  // Served: the index with a page, the tiles from the folder.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-land-'));
  try {
    fs.mkdirSync(path.join(dir, 'land'));
    fs.writeFileSync(path.join(dir, 'land', 'tiles.json'), JSON.stringify(m));
    fs.writeFileSync(path.join(dir, 'index.html'), '');
    const server = await startServer();
    try {
      const page = server.url(dir);
      const index = await (await fetch(new URL('land/tiles.json', page))).json();
      if (process.env.SKY_LAND_TILES !== 'net') {
        assert.equal(index.levels[2].base, '/land-tiles/');
        assert.equal(index.relief[1].base, '/land-tiles/');
        const h = await fetch(new URL(`${index.relief[1].base}4/35_6.webp`, page));
        assert.equal(h.status, landMissing(['4/35_6']).length ? 404 : 200);
        await h.arrayBuffer();
        const r = await fetch(new URL(`${index.levels[2].base}2/29_20.webp`, page));
        assert.equal(r.status, landMissing(['2/29_20']).length ? 404 : 200);
        assert.equal((await fetch(new URL('/land-tiles/2/0_0.webp', page))).status, 404);
      }
    } finally { server.close(); }
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('a tile beyond the horizon can wait without evicting itself or keeping a displaced request', () => {
  const land = { want: [''], slots: new Float32Array(4).fill(-1), since: [-1], queue: [],
    failed: new Set(), tries: new Map(), gone: new Set(), hosts: new Map(),
    levels: [null, { land: new Set(['1_1', '5_1']) }] };
  const want = landWant(land);
  want(1, 1, 1, 0, false);
  assert.equal(land.queue.length, 0);
  want(1, 1, 1, 0, true);
  const first = land.queue.shift();
  assert.equal(first.key, '1/1_1');
  land.slots[3] = 1;
  land.since[0] = 123;
  want(1, 1, 1, 0, false);
  want(1, 1, 1, 0, true);
  assert.equal(land.queue.length, 0);
  assert.equal(land.want[0], first.key);
  assert.equal(land.slots[3], 1);
  assert.equal(land.since[0], 123);
  want(1, 5, 1, 0, false);
  assert.equal(land.want[0], '');
  assert.equal(land.slots[3], -1);
  assert.equal(land.since[0], -1);
  assert.equal(land.queue.length, 0);
  want(1, 5, 1, 0, true);
  assert.equal(land.queue.shift().key, '1/5_1');
});

test('a tile of the renderer before a quality retry leaves the reused context alone', async () => {
  const src = pageText(PAGE);
  const cut = (head, tail) => {
    const a = src.indexOf(head);
    assert.ok(a >= 0, `${head} not found`);
    return src.slice(a, src.indexOf(tail, a) + tail.length);
  };
  // The page's quality code, from the context's state to the end of load.
  const from = src.indexOf('  let used = false, retiring = null;');
  const head = src.indexOf('  async function load(device) {', from);
  assert.ok(from >= 0 && head > from, 'load not found');
  const source = src.slice(from, src.indexOf('\n  }\n', head) + 5);

  // A live context without WEBGL_lose_context.
  let unit = 0;
  const bound = new Map(), asked = [], signals = [];
  const gl = { TEXTURE0: 0, TEXTURE31: 31, TEXTURE_2D: '2d', TEXTURE_2D_ARRAY: 'array',
    isContextLost: () => false, getExtension: name => { asked.push(name); return null; }, getParameter: () => null,
    activeTexture: u => { unit = u; },
    bindTexture: (target, texture) => bound.set(`${unit} ${target}`, texture),
    texSubImage2D() {}, generateMipmap() {}, bindFramebuffer() {}, framebufferTexture2D() {}, copyTexSubImage3D() {} };
  const canvas = { getContext: () => gl, addEventListener() {} };
  const makeSky = async (c, view, { signal }) => { signals.push(signal); return () => {}; };
  const load = new Function('shadersLoaded', 'progress', 'makeSky', 'heroCanvas', 'view', 'timed', 'kick', 'choice', 'stats', 'gpuTimed',
    source + 'return load;')(async () => {}, { update() {} }, makeSky, canvas, {}, () => {}, () => {}, 'high', null, null);

  // The first renderer, with a tile still on its way.
  await load();
  const t = { k: 0, ix: 0, iy: 0, layer: 0, key: '0/0_0' };
  const land = { ...done(), want: [t.key], levels: [{ url: 'here' }], hosts: new Map(), slots: new Float32Array(4), since: [-1],
    size: 1, mips: 1, one: 'old one', texture: 'old colour array', tiles: 0, version: 0, ms: 0, strip: 0 };
  const put = new Function('land', 'canvas', 'signal', 'gl', 'wake', 'landTimer', 'timing', 'landMiss',
    cut('    let lost = false;', "    let doing = 'starting';") +
    cut('    const landDiscard =', '\n    };\n') + cut('    const colourPut =', '\n    };\n') +
    cut('    const landPut =', '\n    };\n') + 'return landPut;')(land, canvas, signals[0], gl, () => {}, null, false, (tile, err) => { throw err; });

  put(t, { close() {} });
  assert.equal(bound.get('31 array'), 'old colour array', 'a live renderer still puts its tile');
  const tiles = land.tiles;

  await load(); // the quality retry
  assert.deepEqual(asked, ['WEBGL_lose_context']);
  // The new renderer's colour array, on unit 31.
  gl.activeTexture(gl.TEXTURE31);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, 'new colour array');
  gl.activeTexture(gl.TEXTURE0);
  let closed = false;
  put(t, { close: () => { closed = true; } });
  assert.equal(bound.get('31 array'), 'new colour array', 'the old tile rebound unit 31');
  assert.equal(land.tiles, tiles);
  assert.ok(closed);
});
