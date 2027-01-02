// The draw timer in the real-time browser probe, with timer results arriving out of order.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { PERF } from '../lib/run.mjs';

function probe() {
  let poll;
  const queries = [];
  class GL {
    canvas = { id: 'sky' };
    QUERY_RESULT_AVAILABLE = 1;
    QUERY_RESULT = 2;
    getExtension() { return {}; }
    bindFramebuffer() {}
    useProgram() {}
    drawArrays() {}
    drawElements(...args) { this.indices = args; }
    createQuery() {
      const query = { ready: false };
      queries.push(query);
      return query;
    }
    beginQuery() {}
    endQuery() {}
    getParameter() { return false; }
    getQueryParameter(q, key) { return key === this.QUERY_RESULT_AVAILABLE ? q.ready : 1e6; }
    deleteQuery() {}
  }
  const window = {}, timeline = { currentTime: 0 };
  vm.runInNewContext(PERF, {
    window, performance, document: { timeline, querySelector: () => null },
    WebGL2RenderingContext: GL, setInterval: (fn) => { poll = fn; },
  });
  return { gl: new GL(), g: window.__perf, timeline, queries, poll };
}

test('perf counts the sky and its dazzle as one picture, even when the queries finish apart', () => {
  const { gl, g, timeline, queries, poll } = probe();
  g.on = true;
  gl.bindFramebuffer(1, {});
  gl.drawArrays();
  queries[0].ready = true;
  poll();
  assert.equal(g.frames, 0);
  gl.bindFramebuffer(1, null);
  gl.useProgram({});
  gl.drawArrays();
  gl.useProgram({});
  gl.drawArrays();
  queries[2].ready = true;
  poll();
  assert.equal(g.frames, 1);
  timeline.currentTime += 16;
  gl.drawArrays();
  queries[1].ready = queries[3].ready = true;
  poll();
  assert.equal(g.frames, 2);
  assert.equal(Object.values(g.kinds).flat().reduce((a, b) => a + b, 0), 4);
});

test('perf includes the indexed wing in GPU time without counting an extra picture', () => {
  const { gl, g, queries, poll } = probe();
  const args = [4, 306, 5123, 0];
  gl.bindFramebuffer(1, {});
  gl.useProgram({});
  gl.drawElements(...args);
  assert.deepEqual(gl.indices, args);
  assert.equal(queries.length, 0);

  g.on = true;
  gl.drawElements(...args);
  assert.equal(queries.length, 1);
  gl.bindFramebuffer(1, null);
  gl.useProgram({});
  gl.drawArrays();
  queries[1].ready = true;
  poll();
  assert.equal(g.frames, 1);
  queries[0].ready = true;
  poll();
  assert.equal(g.frames, 1);
  assert.equal(g.kinds['sky offscreen ? prog1'][0], 1);
  assert.equal(Object.values(g.kinds).flat().reduce((a, b) => a + b, 0), 2);
});

import { buildPerfSample, gpuSummary } from '../lib/run.mjs';

function timingProbe({ supported = true } = {}) {
  let poll;
  const queries = [];
  const extension = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  class GL {
    canvas = { id: 'sky' };
    QUERY_RESULT_AVAILABLE = 1;
    QUERY_RESULT = 2;
    disjoint = false;
    disjointReads = 0;
    draws = 0;
    getExtension() { return supported ? extension : null; }
    bindFramebuffer() {}
    useProgram() {}
    drawArrays() { this.draws++; }
    createQuery() {
      if (this.failAllocation) return null;
      const q = { ready: false, ns: 1e6 };
      queries.push(q);
      return q;
    }
    beginQuery(target, q) {
      assert.equal(target, extension.TIME_ELAPSED_EXT);
      assert.ok(q);
      assert.equal(this.active, undefined);
      this.active = q;
    }
    endQuery() {
      assert.ok(this.active);
      this.active = undefined;
    }
    getParameter(name) {
      assert.equal(name, extension.GPU_DISJOINT_EXT);
      this.disjointReads++;
      const value = this.disjoint;
      this.disjoint = false;
      return value;
    }
    getQueryParameter(q, key) {
      assert.ok(!q.deleted);
      if (key === this.QUERY_RESULT_AVAILABLE) return q.ready;
      assert.ok(q.ready);
      return q.ns;
    }
    deleteQuery(q) { q.deleted = true; }
  }
  const window = {}, timeline = { currentTime: 0 };
  vm.runInNewContext(PERF, {
    window, performance, document: { timeline, querySelector: () => null },
    WebGL2RenderingContext: GL, setInterval: fn => { poll = fn; },
  });
  const g = window.__perf;
  g.on = true;
  return { gl: new GL(), g, timeline, queries, poll, extension };
}

test('perf requires every draw result and drains late queries without measuring new draws', () => {
  const { gl, g, timeline, queries, poll } = timingProbe();
  gl.bindFramebuffer(1, {});
  gl.drawArrays();
  gl.bindFramebuffer(1, null);
  gl.drawArrays();
  gl.drawArrays();
  timeline.currentTime += 16;
  gl.drawArrays();
  assert.equal(gl.disjointReads, 0);

  queries[2].ready = queries[3].ready = true;
  poll();
  assert.equal(gl.disjointReads, 1);
  assert.equal(g.frames, 2);
  assert.equal(gpuSummary(g).frameMs, null);

  g.on = false;
  timeline.currentTime += 16;
  gl.drawArrays();
  assert.equal(queries.length, 4);
  queries[0].ready = queries[1].ready = true;
  assert.deepEqual(gpuSummary(g.finish()), {
    frameMs: 2,
    passes: {
      'sky canvas ? progundefined': { draws: 3, medianMs: 1, p90Ms: 1 },
      'sky offscreen ? progundefined': { draws: 1, medianMs: 1, p90Ms: 1 },
    },
  });
  assert.equal(g.shownFrames, 2);
});

test('perf finalizes with an incomplete timing when a query never arrives', () => {
  const { gl, g, queries, poll } = timingProbe();
  gl.drawArrays();
  gl.drawArrays();
  queries[0].ready = true;
  assert.equal(gpuSummary(g.finish()).frameMs, null);
  assert.ok(queries.every(q => q.deleted));
  queries[1].ready = true;
  poll();
  assert.equal(gpuSummary(g).frameMs, null);
});

test('perf discards both ready and unfinished queries when a context goes disjoint', () => {
  const { gl, g, timeline, queries, poll } = timingProbe();
  gl.drawArrays();
  gl.drawArrays();
  queries[0].ready = true;
  gl.disjoint = true;
  poll();
  assert.equal(gl.disjointReads, 1);
  assert.equal(g.disjoint, true);
  assert.deepEqual(gpuSummary(g), { frameMs: null, passes: {} });
  assert.ok(queries.every(q => q.deleted));

  queries[1].ready = true;
  timeline.currentTime += 16;
  gl.drawArrays();
  queries[2].ready = true;
  poll();
  assert.equal(g.frames, 1);
  assert.equal(Object.values(gpuSummary(g).passes)[0].draws, 1);
  assert.equal(gpuSummary(g).frameMs, null);
});

test('perf notices a page disjoint read while none of its own queries are ready', () => {
  const { gl, g, queries, poll, extension } = timingProbe();
  gl.drawArrays();
  gl.disjoint = true;
  assert.equal(gl.getParameter(extension.GPU_DISJOINT_EXT), true);
  queries[0].ready = true;
  poll();
  assert.equal(g.disjoint, true);
  assert.equal(queries[0].deleted, true);
  assert.deepEqual(gpuSummary(g), { frameMs: null, passes: {} });
});

test('perf keeps drawing when allocation fails or the page owns the elapsed query', () => {
  const { gl, g, queries, extension } = timingProbe();
  const pageQuery = gl.createQuery();
  gl.beginQuery(extension.TIME_ELAPSED_EXT, pageQuery);
  gl.drawArrays();
  assert.equal(gl.active, pageQuery);
  gl.endQuery(extension.TIME_ELAPSED_EXT);
  gl.failAllocation = true;
  gl.drawArrays();
  gl.failAllocation = false;
  gl.drawArrays();
  assert.equal(gl.draws, 3);
  assert.equal(queries.length, 2);
  queries[1].ready = true;
  assert.equal(gpuSummary(g.finish()).frameMs, null);
  assert.equal(g.frames, 1);
  assert.equal(buildPerfSample({ counters: g }).gpuTimer.available, true);
});

test('perf distinguishes unsupported timers from an offscreen-only sample', () => {
  const unsupported = timingProbe({ supported: false });
  unsupported.gl.drawArrays();
  assert.equal(unsupported.g.shownFrames, 1);
  assert.equal(unsupported.queries.length, 0);
  assert.equal(buildPerfSample({ counters: unsupported.g }).gpuTimer.available, false);
  assert.deepEqual(gpuSummary(unsupported.g.finish()), { frameMs: null, passes: {} });

  const { gl, g, queries } = timingProbe();
  gl.bindFramebuffer(1, {});
  gl.drawArrays();
  queries[0].ready = true;
  const { frameMs, passes } = gpuSummary(g.finish());
  assert.equal(g.shownFrames, 0);
  assert.equal(buildPerfSample({ counters: g }).gpuTimer.available, true);
  assert.equal(frameMs, null);
  assert.equal(Object.values(passes)[0].draws, 1);
});

test('perf rejects invalid query results and preserves a zero timing', () => {
  const { gl, g, queries } = timingProbe();
  const values = [null, NaN, Infinity, -1, '0', 0];
  for (const ns of values) {
    gl.drawArrays();
    Object.assign(queries.at(-1), { ns, ready: true });
  }
  const passes = { 'sky canvas ? progundefined': { draws: 1, medianMs: 0, p90Ms: 0 } };
  assert.deepEqual(gpuSummary(g.finish()), { frameMs: null, passes });
  assert.deepEqual(gpuSummary({ frames: 1, kinds: { 'sky canvas ? progundefined': values } }), { frameMs: null, passes });
});

test('perf polls for a disjoint even with only unfinished queries', () => {
  const { gl, g, queries, poll } = timingProbe();
  gl.drawArrays();
  gl.disjoint = true;
  poll();
  assert.equal(gl.disjointReads, 1);
  assert.equal(g.disjoint, true);
  assert.equal(queries[0].deleted, true);
  queries[0].ready = true;
  assert.deepEqual(gpuSummary(g.finish()), { frameMs: null, passes: {} });
});

function startupProbe() {
  let nextId = 0, now, drawEnd;
  const frames = new Map(), timers = new Map();
  const hero = { dataset: { sky: 'loading' } };
  const sky = { id: 'sky', closest: () => hero };
  const document = {
    canvas: sky, readyState: 'loading',
    getElementById: (id) => id === 'sky' ? document.canvas : null,
    querySelector: () => hero,
  };
  class GL {
    constructor(canvas) { this.canvas = canvas; }
    getExtension() { return null; }
    bindFramebuffer() {}
    drawArrays() { now = drawEnd; }
    drawElements() { now = drawEnd; }
  }
  const window = {};
  vm.runInNewContext(PERF, {
    window, document, performance: { now: () => now }, WebGL2RenderingContext: GL,
    requestAnimationFrame: (fn) => { frames.set(++nextId, fn); return nextId; },
    cancelAnimationFrame: (id) => frames.delete(id),
    setTimeout: (fn) => { timers.set(++nextId, fn); return nextId; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => {},
  });
  const gl = new GL(sky), other = new GL({ ...sky, id: 'other' });
  const frame = (t) => {
    assert.equal(frames.size, 1);
    const [[id, fn]] = frames;
    frames.delete(id);
    fn(t);
  };
  const draw = (start, end = start, context = gl) => {
    now = start;
    drawEnd = end;
    context.drawArrays();
  };
  return { g: window.__perf, document, hero, gl, other, frames, timers, frame, draw };
}

test('startup measures through the first ready sky canvas draw and then cancels sampling', () => {
  const { g, hero, gl, other, frames, timers, frame, draw } = startupProbe();
  frame(13);
  draw(20); // A draw while loading cannot end startup.
  frame(29);
  hero.dataset.sky = 'failed';
  draw(32); // The legacy picture counter can see this draw, but startup cannot end here.
  hero.dataset.sky = 'ready';
  draw(35, 36, other);
  gl.bindFramebuffer(1, {});
  draw(41);
  frame(105);
  frame(121);
  assert.equal(g.startup.firstPictureMs, null);
  assert.equal(frames.size, 1);
  assert.equal(timers.size, 1);

  const queued = frames.values().next().value;
  gl.bindFramebuffer(1, null);
  draw(125, 135);
  assert.deepEqual({ ...g.startup }, {
    firstPictureMs: 135, frames: 4, firstPartialMs: 13, lastPartialMs: 14, longestGapMs: 76,
  });
  queued(140);
  draw(160);
  assert.equal(g.startup.firstPictureMs, 135);
  assert.equal(g.startup.frames, 4);
  assert.equal(frames.size, 0);
  assert.equal(timers.size, 0);
});

test('startup includes partial intervals at navigation and at the picture', () => {
  for (const [timestamps, picture, firstPartialMs, lastPartialMs, longestGapMs] of [
    [[80, 90], 95, 80, 5, 80],
    [[8, 20], 91, 8, 71, 71],
    [[6], 16, 6, 10, 10],
  ]) {
    const { hero, frame, draw, g } = startupProbe();
    for (const t of timestamps) frame(t);
    hero.dataset.sky = 'ready';
    draw(picture);
    assert.deepEqual({ ...g.startup }, {
      firstPictureMs: picture, frames: timestamps.length, firstPartialMs, lastPartialMs, longestGapMs,
    });
  }
});

test('startup ignores invalid and non-increasing frame timestamps', () => {
  const { g, hero, frame, draw } = startupProbe();
  for (const t of [undefined, NaN, Infinity, -1, '4', 8, 8, 7, 25]) frame(t);
  hero.dataset.sky = 'ready';
  draw(30);
  assert.deepEqual({ ...g.startup }, {
    firstPictureMs: 30, frames: 2, firstPartialMs: 8, lastPartialMs: 5, longestGapMs: 17,
  });
});

test('startup reports an unknown gap without a frame or a valid picture timestamp', () => {
  const unobserved = startupProbe();
  unobserved.hero.dataset.sky = 'ready';
  unobserved.draw(20);
  assert.deepEqual({ ...unobserved.g.startup }, {
    firstPictureMs: 20, frames: 0, firstPartialMs: null, lastPartialMs: null, longestGapMs: null,
  });

  for (const invalid of [undefined, NaN, Infinity, -1, 7, '20']) {
    const { g, hero, frame, draw } = startupProbe();
    frame(8);
    hero.dataset.sky = 'ready';
    draw(invalid);
    draw(30); // A later picture cannot stand in for the first one.
    assert.deepEqual({ ...g.startup }, {
      firstPictureMs: null, frames: 1, firstPartialMs: 8, lastPartialMs: null, longestGapMs: null,
    });
  }
});

test('startup stops on a missing canvas after parsing or on timeout', () => {
  const missing = startupProbe();
  missing.document.canvas = null;
  missing.frame(10); // The page is still parsing and may yet create the canvas.
  missing.document.readyState = 'complete';
  missing.frame(20);
  assert.equal(missing.g.startup.frames, 1);
  assert.equal(missing.g.startup.longestGapMs, null);
  assert.equal(missing.frames.size, 0);
  assert.equal(missing.timers.size, 0);

  const timed = startupProbe();
  timed.frame(10);
  timed.timers.values().next().value();
  timed.hero.dataset.sky = 'ready';
  timed.draw(60_001);
  assert.equal(timed.g.startup.firstPictureMs, null);
  assert.equal(timed.g.startup.longestGapMs, null);
  assert.equal(timed.frames.size, 0);
  assert.equal(timed.timers.size, 0);
});

import { countMemory } from '../../js/gl.js';

function memoryProbe() {
  const bound = new Map();
  const gl = {
    TEXTURE_2D: 0x0de1,
    TEXTURE_3D: 0x806f,
    TEXTURE_2D_ARRAY: 0x8c1a,
    TEXTURE_BINDING_2D: 0x8069,
    TEXTURE_BINDING_3D: 0x806a,
    TEXTURE_BINDING_2D_ARRAY: 0x8c1d,
    R8: 0x8229,
    RGBA8: 0x8058,
    SRGB8_ALPHA8: 0x8c43,
    RED: 0x1903,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    drawingBufferWidth: 0,
    drawingBufferHeight: 0,
    bindTexture(target, texture) { bound.set(target, texture); },
    getParameter(pname) { return bound.get(targetByBinding.get(pname)) ?? null; },
    texImage2D() {},
    texImage3D() {},
    texStorage2D() {},
    texStorage3D() {},
    deleteTexture() {},
    mipmaps: [],
    generateMipmap(target) { this.mipmaps.push(target); },
  };
  const targetByBinding = new Map([
    [gl.TEXTURE_BINDING_2D, gl.TEXTURE_2D],
    [gl.TEXTURE_BINDING_3D, gl.TEXTURE_3D],
    [gl.TEXTURE_BINDING_2D_ARRAY, gl.TEXTURE_2D_ARRAY],
  ]);
  const memory = {};
  countMemory(gl, memory);
  return { gl, memory };
}

test('texture memory counts the finite mip chain of an odd non-square image once', () => {
  const { gl, memory } = memoryProbe();
  const target = gl.TEXTURE_2D;
  gl.bindTexture(target, {});
  gl.texImage2D(target, 0, gl.RGBA8, 7, 5, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  assert.equal(memory.bytes, 4 * 35);
  gl.texImage2D(target, 1, gl.RGBA8, 3, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  assert.equal(memory.bytes, 4 * (35 + 6));
  gl.generateMipmap(target);
  assert.equal(memory.bytes, 4 * (35 + 6 + 1));
  gl.generateMipmap(target);
  assert.equal(memory.bytes, 4 * (35 + 6 + 1));
  assert.deepEqual(gl.mipmaps, [target, target]);
});

test('texture memory halves volume depth and preserves every array layer', () => {
  const { gl, memory } = memoryProbe();
  const volume = gl.TEXTURE_3D, array = gl.TEXTURE_2D_ARRAY;
  gl.bindTexture(volume, {});
  gl.texImage3D(volume, 0, gl.R8, 1, 3, 9, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  gl.generateMipmap(volume);
  const volumeBytes = 27 + 4 + 2 + 1;
  assert.equal(memory.bytes, volumeBytes);

  gl.bindTexture(array, {});
  gl.texImage3D(array, 0, gl.R8, 7, 1, 9, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  gl.generateMipmap(array);
  assert.equal(memory.bytes, volumeBytes + 9 * (7 + 3 + 1));
});

test('texture memory clears the generated chain on replacement and keeps canvas bytes on deletion', () => {
  const { gl, memory } = memoryProbe();
  gl.drawingBufferWidth = 3;
  gl.drawingBufferHeight = 2;
  const canvasBytes = 12 * 3 * 2;
  memory.update();
  assert.equal(memory.bytes, canvasBytes);

  const target = gl.TEXTURE_2D;
  const texture = {};
  gl.bindTexture(target, texture);
  gl.texImage2D(target, 0, gl.RGBA8, 1, 9, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.generateMipmap(target);
  assert.equal(memory.bytes, canvasBytes + 4 * (9 + 4 + 2 + 1));
  gl.texImage2D(target, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  assert.equal(memory.bytes, canvasBytes + 1);
  gl.generateMipmap(target);
  assert.equal(memory.bytes, canvasBytes + 1);

  gl.bindTexture(target, {});
  gl.texImage2D(target, 0, gl.RGBA8, 2, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.deleteTexture(texture);
  assert.equal(memory.bytes, canvasBytes + 8);
  gl.drawingBufferWidth = 5;
  memory.update();
  assert.equal(memory.bytes, 12 * 5 * 2 + 8);
});

test('texture memory uses only the allocated levels of immutable storage', () => {
  const { gl, memory } = memoryProbe();
  const array = gl.TEXTURE_2D_ARRAY;
  gl.bindTexture(array, {});
  gl.texImage3D(array, 2, gl.R8, 278, 278, 40, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  assert.equal(memory.bytes, 278 * 278 * 40);
  gl.texStorage3D(array, 11, gl.SRGB8_ALPHA8, 1112, 1112, 40);
  const arrayBytes = 263_772_160;
  assert.equal(memory.bytes, arrayBytes);
  gl.generateMipmap(array);
  assert.equal(memory.bytes, arrayBytes);

  const target = gl.TEXTURE_2D;
  gl.bindTexture(target, {});
  gl.texStorage2D(target, 2, gl.R8, 9, 3);
  gl.generateMipmap(target);
  assert.equal(memory.bytes, arrayBytes + 27 + 4);
});

import { perf } from '../lib/run.mjs';

const perfOptions = {
  q: 'timing&alt=11&stats', size: { w: 480, h: 270 }, seconds: 0.5, dpr: 2, mobile: true, cpu: 3, noGpu: true,
};

function fakePerf(respond = () => undefined) {
  const calls = [], output = [], delays = [], roots = [];
  const otherListener = () => {};
  const listeners = new Set([otherListener]), targets = new Set(['other-target']);
  let nextTarget = 0;
  const session = {
    server: { url(root) { roots.push(root); return 'http://127.0.0.1/0/index.html'; } },
    chrome: {
      renderer: 'swiftshader',
      on(listener) { listeners.add(listener); },
      off(listener) { assert.notEqual(listener, otherListener); assert.ok(listeners.delete(listener)); },
      async send(method, params, sessionId) {
        calls.push([method, params, sessionId]);
        const reply = respond(method, params, sessionId);
        if (reply !== undefined) return reply;
        switch (method) {
          case 'Target.createTarget': {
            assert.deepEqual([...listeners], [otherListener]);
            assert.deepEqual([...targets], ['other-target']);
            assert.deepEqual(params, { url: 'about:blank' });
            const targetId = `visit-${++nextTarget}`;
            targets.add(targetId);
            return { targetId };
          }
          case 'Target.attachToTarget':
            assert.ok(targets.has(params.targetId));
            assert.equal(params.flatten, true);
            return { sessionId: params.targetId };
          case 'Target.closeTarget':
            assert.deepEqual([...listeners], [otherListener]);
            assert.notEqual(params.targetId, 'other-target');
            assert.ok(targets.delete(params.targetId));
            return { success: true };
          case 'Page.navigate':
            for (const listener of listeners) for (const id of ['other-target', sessionId]) {
              listener({ sessionId: id, method: 'Runtime.consoleAPICalled', params: { type: 'info', args: [{ value: id }] } });
            }
            return {};
          case 'Runtime.evaluate': {
            const { expression } = params;
            let value;
            if (expression.includes('document.readyState')) value = 'ready';
            else if (expression.includes("querySelector('#quality')")) value = 'max 960 540';
            else if (expression.includes('requestAnimationFrame(f)')) value = { fps: 20, worstMs: 60 };
            else if (expression === 'window.__perf?.stopStartup(), 0') value = 0;
            else if (expression === 'JSON.stringify(window.__perf.finish())') {
              value = JSON.stringify({ first: { sky: nextTarget }, picture: { sky: nextTarget + 1 }, long: [], frames: 0, kinds: {}, startup: null });
            } else if (expression.includes("getElementById('sky')")) value = { dpr: 2 };
            else if (expression.includes("querySelector('.stats')")) value = 'overlay';
            else assert.fail(`unexpected expression: ${expression}`);
            return { result: { value } };
          }
          case 'Page.enable':
          case 'Runtime.enable':
          case 'Page.addScriptToEvaluateOnNewDocument':
          case 'Emulation.setDeviceMetricsOverride':
          case 'Emulation.setTouchEmulationEnabled':
          case 'Emulation.setCPUThrottlingRate':
            return {};
          default: assert.fail(`unexpected CDP command: ${method}`);
        }
      },
    },
  };
  const io = { pause: async (ms) => { delays.push(ms); }, log: (line) => output.push(line) };
  return { calls, output, delays, roots, listeners, targets, otherListener, session, io };
}

const pairEvents = ({ output }) => output.filter(line => line.startsWith('perf-pair '))
  .map(line => JSON.parse(line.slice('perf-pair '.length)));

test('perf defaults to one visit and keeps the existing output', async () => {
  const f = fakePerf();
  assert.equal(await perf(f.session, '/sky', perfOptions, f.io), 0);
  assert.deepEqual(f.output, [
    'first draw (ms after navigation start): sky 1', 'first picture on a canvas (ms after navigation start): sky 2',
    'main thread until then: 0 tasks over 50 ms', 'quality and canvas: max 960 540', 'frame rate: 20 per second, longest gap 60 ms',
    'GPU frame timing unavailable (disabled by --no-gpu)', 'gpu-summary {"frames":0,"frameMs":null,"passes":{}}',
    'perf-sample {"rendererMode":"swiftshader","quality":{"requested":"max","measured":null},"size":{"css":null,"canvas":null,"scenePass":null,"picture":null},"scene":null,"dpr":{"requested":2,"measured":2},"startupMs":{"firstSkyDraw":1,"firstSkyPicture":2},"gpuTimer":{"enabled":false,"available":null}}',
    'perf-context {"browser":{"engine":"unknown","major":null},"backend":"unknown","gpuVendor":null,"emulation":{"deviceMetrics":true,"mobileViewport":true,"touch":true,"cpuThrottled":true}}',
    'perf-memory {"textureCanvasEstimateMB":null}', 'startup-summary null', 'console: visit-1',
  ]);
  assert.deepEqual([...f.targets], ['other-target']);
});

test('perf brackets two sequential visits with the same URL and emulation and fresh probes', async () => {
  const f = fakePerf();
  assert.equal(await perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), 0);
  assert.deepEqual(f.roots, ['/sky']);
  assert.deepEqual(f.delays, [1500, 300, 1500, 300]);
  assert.deepEqual(pairEvents(f), [
    { event: 'start', cachePolicy: 'unchanged', coldCacheGuaranteed: false },
    { event: 'visit-start', visit: 'first' }, { event: 'visit-end', visit: 'first' },
    { event: 'visit-start', visit: 'revisit' }, { event: 'visit-end', visit: 'revisit' },
    { event: 'end', status: 'complete', completedVisits: 2 },
  ]);
  for (const id of ['visit-1', 'visit-2']) {
    assert.deepEqual(f.calls.filter(([, , sessionId]) => sessionId === id).slice(0, 7), [
      ['Page.enable', undefined, id], ['Runtime.enable', undefined, id],
      ['Emulation.setDeviceMetricsOverride', { width: 480, height: 270, deviceScaleFactor: 2, mobile: true }, id],
      ['Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, id],
      ['Emulation.setCPUThrottlingRate', { rate: 3 }, id], ['Page.addScriptToEvaluateOnNewDocument', { source: PERF }, id],
      ['Page.navigate', { url: 'http://127.0.0.1/0/index.html?timing&alt=11&stats&quality=max' }, id],
    ]);
  }
  assert.deepEqual(f.output.map(line => line.split(' ')[0]).filter(prefix => ['perf-pair', 'gpu-summary', 'perf-sample', 'console:'].includes(prefix)), [
    'perf-pair', 'perf-pair', 'gpu-summary', 'perf-sample', 'console:', 'perf-pair',
    'perf-pair', 'gpu-summary', 'perf-sample', 'console:', 'perf-pair', 'perf-pair',
  ]);
  assert.deepEqual(f.output.filter(line => line.startsWith('console:')), ['console: visit-1', 'console: visit-2']);
  assert.deepEqual([...f.listeners], [f.otherListener]);
  assert.deepEqual([...f.targets], ['other-target']);
});

test('perf closes its target when the first visit cannot attach and skips the revisit', async () => {
  const failure = new Error('attach failed');
  const f = fakePerf(method => { if (method === 'Target.attachToTarget') throw failure; });
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), err => err === failure);
  assert.deepEqual(f.calls.map(([method]) => method), ['Target.createTarget', 'Target.attachToTarget', 'Target.closeTarget']);
  assert.deepEqual(pairEvents(f).at(-1), { event: 'end', status: 'incomplete', completedVisits: 0, failedVisit: 'first' });
  assert.deepEqual([...f.targets], ['other-target']);
});

test('perf removes the revisit listener and preserves the visit error when closing also fails', async () => {
  const failure = new Error('revisit failed');
  const f = fakePerf((method, params, sessionId) => {
    if (method === 'Page.navigate' && sessionId === 'visit-2') throw failure;
    if (method === 'Target.closeTarget' && params.targetId === 'visit-2') throw new Error('close failed');
  });
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), err => err === failure);
  assert.deepEqual([...f.listeners], [f.otherListener]);
  assert.deepEqual(f.calls.filter(([method]) => method === 'Target.closeTarget').map(([, params]) => params.targetId), ['visit-1', 'visit-2']);
  assert.deepEqual(pairEvents(f).slice(-2), [
    { event: 'visit-start', visit: 'revisit' },
    { event: 'end', status: 'incomplete', completedVisits: 1, failedVisit: 'revisit' },
  ]);
});

test('perf marks a page that reports failed loading incomplete before measuring frames', async () => {
  const f = fakePerf((method, params) => {
    if (method === 'Runtime.evaluate' && params.expression.includes('document.readyState')) return { result: { value: 'failed' } };
  });
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), /data-sky="failed"/);
  assert.deepEqual(pairEvents(f).at(-1), { event: 'end', status: 'incomplete', completedVisits: 0, failedVisit: 'first' });
  assert.deepEqual(f.delays, []);
  assert.deepEqual([...f.listeners], [f.otherListener]);
  assert.deepEqual([...f.targets], ['other-target']);
});

test('perf does not start a revisit if the first target refuses to close', async () => {
  const f = fakePerf(method => { if (method === 'Target.closeTarget') return { success: false }; });
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), /failed to close the visit target/);
  assert.deepEqual(pairEvents(f).slice(-2), [
    { event: 'visit-start', visit: 'first' },
    { event: 'end', status: 'incomplete', completedVisits: 0, failedVisit: 'first' },
  ]);
  assert.deepEqual([...f.listeners], [f.otherListener]);
});

test('perf uses the same random weather seed in both visits and honors a supplied seed', async () => {
  for (const [query, revisit, seeds] of [
    ['weather=random', true, ['1', '1']],
    ['weather=random&seed=42', true, ['42', '42']],
    ['weather=random', false, [null]],
  ]) {
    const f = fakePerf();
    await perf(f.session, '/sky', { ...perfOptions, q: query, revisit }, f.io);
    const navigations = f.calls.filter(([method]) => method === 'Page.navigate');
    assert.deepEqual(navigations.map(([, { url }]) => new URL(url).searchParams.get('seed')), seeds);
  }
});

function perfDeadlineClock(t) {
  let now = 0;
  const pending = new Map();
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    const id = Symbol();
    pending.set(id, { at: now + delay, callback });
    return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => pending.delete(id));
  return {
    pending,
    advance(ms) {
      now += ms;
      for (const [id, { at, callback }] of pending) {
        if (at > now) continue;
        pending.delete(id);
        callback();
      }
    },
  };
}

function fakePerfFrames(evaluate) {
  return fakePerf((method, params, sessionId) => {
    if (method === 'Runtime.evaluate' && params.expression.includes('requestAnimationFrame(f)')) {
      return evaluate(params.expression, sessionId);
    }
  });
}

const frameRates = ({ output }) => output.filter(line => line.startsWith('frame rate: '));

function assertInterruptedPerf(f, completedVisits) {
  const failedVisit = completedVisits ? 'revisit' : 'first';
  assert.deepEqual(pairEvents(f), [
    { event: 'start', cachePolicy: 'unchanged', coldCacheGuaranteed: false },
    { event: 'visit-start', visit: 'first' },
    ...(completedVisits ? [{ event: 'visit-end', visit: 'first' }, { event: 'visit-start', visit: 'revisit' }] : []),
    { event: 'end', status: 'incomplete', completedVisits, failedVisit },
  ]);
  assert.equal(frameRates(f).length, completedVisits);
  assert.equal(f.output.filter(line => line.startsWith('perf-sample ')).length, completedVisits);
  assert.deepEqual(f.delays, completedVisits ? [1500, 300, 1500] : [1500]);
  assert.deepEqual(f.calls.filter(([method]) => method === 'Target.closeTarget').map(([, { targetId }]) => targetId),
    completedVisits ? ['visit-1', 'visit-2'] : ['visit-1']);
  assert.deepEqual([...f.targets], ['other-target']);
  assert.deepEqual([...f.listeners], [f.otherListener]);
}

for (const completedVisits of [0, 1]) {
  const visit = completedVisits ? 'revisit' : 'first visit';
  test(`perf times out a suspended ${visit} and ignores its late CDP settlement`, async t => {
    const clock = perfDeadlineClock(t);
    const stalled = Promise.withResolvers();
    const later = Promise.withResolvers();
    const lateReply = Promise.withResolvers();
    const laterReply = Promise.withResolvers();
    const target = `visit-${completedVisits + 1}`;
    const f = fakePerfFrames((expression, sessionId) => {
      if (sessionId === target) {
        stalled.resolve();
        return lateReply.promise;
      }
      if (sessionId === `visit-${completedVisits + 2}`) {
        later.resolve();
        return laterReply.promise;
      }
    });
    if (completedVisits) {
      const send = f.session.chrome.send;
      f.session.chrome.send = async (method, params, sessionId) => {
        const response = await send(method, params, sessionId);
        if (method === 'Target.closeTarget' && params.targetId === target) throw new Error('close reply failed');
        return response;
      };
    }
    const run = perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io);
    const rejection = assert.rejects(run, /frame measurement timed out after 5500 ms waiting for animation frames/);
    await Promise.race([stalled.promise, run]);
    assert.deepEqual([...clock.pending.values()].map(({ at }) => at), [5500]);
    clock.advance(5499);
    assert.equal(clock.pending.size, 1);
    assert.ok(f.targets.has(target));
    clock.advance(1);
    await rejection;
    assertInterruptedPerf(f, completedVisits);

    const next = perf(f.session, '/sky', perfOptions, f.io);
    await Promise.race([later.promise, next]);
    if (completedVisits) lateReply.reject(new Error('late CDP error'));
    else lateReply.resolve({ result: { value: { fps: 999, worstMs: 999 } } });
    laterReply.resolve({ result: { value: { fps: 30, worstMs: 40 } } });
    assert.equal(await next, 0);
    const expected = ['frame rate: 30 per second, longest gap 40 ms'];
    if (completedVisits) expected.unshift('frame rate: 20 per second, longest gap 60 ms');
    assert.deepEqual(frameRates(f), expected);
    assert.equal(f.calls.filter(([method, params]) => method === 'Runtime.evaluate'
      && params.expression === 'JSON.stringify(window.__perf.finish())').length, completedVisits + 1);
    assert.deepEqual([...f.targets], ['other-target']);
    assert.deepEqual([...f.listeners], [f.otherListener]);
    assert.equal(clock.pending.size, 0);
  });
}

function perfFramePage(visibilityState) {
  const frames = new Map(), listeners = new Set();
  const probe = { on: true };
  let nextFrame = 0;
  const document = {
    visibilityState,
    addEventListener(type, fn) { assert.equal(type, 'visibilitychange'); listeners.add(fn); },
    removeEventListener(type, fn) { assert.equal(type, 'visibilitychange'); listeners.delete(fn); },
  };
  return {
    frames, listeners, probe,
    async evaluate(expression) {
      try {
        const value = await vm.runInNewContext(expression, {
          document, window: { __perf: probe }, performance: { now: () => 100 },
          requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
          cancelAnimationFrame(id) { frames.delete(id); },
        });
        return { result: { value } };
      } catch (err) {
        return { exceptionDetails: { exception: { description: err.message } } };
      }
    },
    frame(time) {
      assert.equal(frames.size, 1);
      const [id, fn] = frames.entries().next().value;
      frames.delete(id);
      fn(time);
    },
    visibility(state) {
      document.visibilityState = state;
      for (const fn of listeners) fn();
    },
  };
}

for (const completedVisits of [0, 1]) {
  const visit = completedVisits ? 'revisit' : 'first visit';
  test(`perf rejects a visibility loss between frames on the ${visit}, even after visibility returns`, async t => {
    const clock = perfDeadlineClock(t);
    const page = perfFramePage('visible');
    const f = fakePerfFrames((expression, sessionId) => {
      if (sessionId !== `visit-${completedVisits + 1}`) return;
      const reply = page.evaluate(expression);
      page.frame(200);
      page.visibility('hidden');
      page.visibility('visible');
      return reply;
    });
    await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), /page hidden during frame measurement/);
    assertInterruptedPerf(f, completedVisits);
    assert.equal(page.frames.size, 0);
    assert.equal(page.listeners.size, 0);
    assert.equal(page.probe.on, false);
    assert.equal(clock.pending.size, 0);
  });
}

test('perf rejects a page already hidden at the first frame measurement', async t => {
  const clock = perfDeadlineClock(t);
  const page = perfFramePage('hidden');
  const f = fakePerfFrames(expression => page.evaluate(expression));
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), /page hidden during frame measurement/);
  assertInterruptedPerf(f, 0);
  assert.equal(page.frames.size, 0);
  assert.equal(page.listeners.size, 0);
  assert.equal(page.probe.on, false);
  assert.equal(clock.pending.size, 0);
});

test('perf uses actual frame timestamps and accepts unknown visibility', async t => {
  const clock = perfDeadlineClock(t);
  const page = perfFramePage();
  const f = fakePerfFrames(expression => {
    const reply = page.evaluate(expression);
    page.frame(240);
    page.frame(400);
    page.frame(720);
    return reply;
  });
  assert.equal(await perf(f.session, '/sky', perfOptions, f.io), 0);
  assert.deepEqual(frameRates(f), ['frame rate: 4.8 per second, longest gap 320 ms']);
  assert.equal(page.frames.size, 0);
  assert.equal(page.listeners.size, 0);
  assert.equal(page.probe.on, false);
  assert.equal(clock.pending.size, 0);
});

test('perf preserves a CDP frame evaluation error and clears its deadline', async t => {
  const clock = perfDeadlineClock(t);
  const failure = new Error('frame evaluation failed');
  const f = fakePerfFrames(() => { throw failure; });
  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), err => err === failure);
  assertInterruptedPerf(f, 0);
  assert.equal(clock.pending.size, 0);
});

const fullPerfStamp = '0123456789abcdef0123456789abcdef01234567';
const perfPictureRow = 'picture 480x270, frame 180x101, scale 0.75';
const perfStatsOverlay = [
  '20.0 fps, worst 60 ms',
  'quality low (auto)',
  'canvas 480x270, CSS 480x270, DPR 2.00',
  'shown 480x270: as drawn, stretched 2.00x by the browser',
  perfPictureRow,
  'clouds -, light -, cirrus -',
  'first picture 1.2 s',
  'start context 0.1, frame 1.2 s',
  'GPU memory 123 MB',
  'context lost 0, failed 0',
  'fixture-renderer-1234',
].join('\n');

function perfObservationPage({
  stamps = [], stampInHead = true, overlays = [perfStatsOverlay], search = '?stats',
  sky = 'ready', alt = 12.5, frame = [180, 101],
} = {}) {
  const head = {}, body = {};
  const canvas = { clientWidth: 480, clientHeight: 270, width: 480, height: 270,
    closest: () => ({ dataset: { sky } }) };
  return {
    document: {
      head, body,
      getElementById: id => id === 'sky' ? canvas : null,
      querySelectorAll(selector) {
        if (selector === 'meta[name="sky-version"]') {
          return stamps.map(content => ({ content, parentElement: stampInHead ? head : body }));
        }
        assert.equal(selector, '.stats');
        return overlays.map(textContent => ({ tagName: 'PRE', parentElement: body, childElementCount: 0, textContent }));
      },
    },
    window: {
      devicePixelRatio: 2,
      __debug: () => ({
        build: 'f'.repeat(40), quality: 'low', frame, picture: [480, 270],
        query: `alt=${alt}&res=0.25&fixture=private-fixture`,
        url: 'https://example.test/private-fixture', renderer: 'fixture-renderer-1234',
      }),
    },
    location: { search },
    URLSearchParams,
  };
}

function observedPerf(...pages) {
  return fakePerf((method, params, sessionId) => {
    if (method === 'Runtime.evaluate' && params.expression.includes("const canvas = document.getElementById('sky')")) {
      const page = pages[Number(sessionId.split('-').at(-1)) - 1];
      return { result: { value: vm.runInNewContext(params.expression, page) } };
    }
  });
}

const perfRows = ({ output }, label) => output.filter(line => line.startsWith(label + ' '))
  .map(line => JSON.parse(line.slice(label.length + 1)));

test('perf reads the page stamp and reported scale alongside the final scene of each visit', async () => {
  const secondOverlay = perfStatsOverlay.replace(perfPictureRow, 'picture 480x270, frame 121x68, scale 0.50');
  const f = observedPerf(
    perfObservationPage({ stamps: [fullPerfStamp] }),
    perfObservationPage({ alt: 4, frame: [121, 68], overlays: [secondOverlay] }),
  );
  await perf(f.session, '/sky', { ...perfOptions, q: 'alt=11&res=0.25&stats', revisit: true }, f.io);
  assert.deepEqual(perfRows(f, 'perf-observation'), [
    { revision: fullPerfStamp, drawScale: 0.75 },
    { revision: null, drawScale: 0.5 },
  ]);
  assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.scene), [
    { alt: 12.5, res: 0.25 },
    { alt: 4, res: 0.25 },
  ]);
  assert.doesNotMatch(f.output.join('\n'), /private-fixture|fixture-renderer-1234|https:\/\//);
});

test('perf leaves revision unknown for unstamped, malformed, misplaced and duplicate stamps', async () => {
  for (const options of [
    {},
    { stamps: ['dev'] },
    { stamps: [fullPerfStamp.slice(0, 7)] },
    { stamps: [fullPerfStamp.toUpperCase()] },
    { stamps: [fullPerfStamp + '\n'] },
    { stamps: ['https://example.test/private-fixture'] },
    { stamps: [fullPerfStamp], stampInHead: false },
    { stamps: [fullPerfStamp, fullPerfStamp] },
    { stamps: ['dev', fullPerfStamp] },
  ]) {
    const f = observedPerf(perfObservationPage(options));
    await perf(f.session, '/sky', perfOptions, f.io);
    assert.deepEqual(perfRows(f, 'perf-observation'), [{ revision: null, drawScale: 0.75 }], JSON.stringify(options));
  }
});

test('perf leaves drawing scale unknown for disabled, ambiguous or stale stats', async () => {
  const changedFrame = perfStatsOverlay.replace('frame 180x101', 'frame 181x102');
  const duplicateRow = perfStatsOverlay + '\n' + perfPictureRow;
  const rendererRow = perfStatsOverlay.replace(perfPictureRow + '\n', '') + '\n' + perfPictureRow;
  for (const options of [
    { search: '' },
    { search: '?stats=0' },
    { sky: 'loading' },
    { overlays: [] },
    { overlays: [perfStatsOverlay, perfStatsOverlay] },
    { overlays: [changedFrame] },
    { overlays: [duplicateRow] },
    { overlays: [rendererRow] },
    { overlays: [perfStatsOverlay + '\n picture -'] },
    { overlays: [perfStatsOverlay.replace('0.75', '1.01')] },
    { overlays: [perfStatsOverlay.replace('0.75', '0.00')] },
    { overlays: [perfStatsOverlay.replace('0.75', '0.75x')] },
  ]) {
    const f = observedPerf(perfObservationPage({ ...options, stamps: [fullPerfStamp] }));
    await perf(f.session, '/sky', perfOptions, f.io);
    assert.deepEqual(perfRows(f, 'perf-observation'), [{ revision: fullPerfStamp, drawScale: null }], JSON.stringify(options));
  }
});

test('perf omits the observation when an unstamped page has no observed scale', async () => {
  const f = observedPerf(perfObservationPage({ overlays: [] }));
  await perf(f.session, '/sky', perfOptions, f.io);
  assert.deepEqual(perfRows(f, 'perf-observation'), []);
  const [sample] = perfRows(f, 'perf-sample');
  assert.deepEqual(sample.size, { css: [480, 270], canvas: [480, 270], scenePass: [180, 101], picture: [480, 270] });
  assert.equal(sample.scene.res, 0.25);
  assert.equal(sample.quality.measured, 'low');
});

test('perf keeps the measured records when navigation interrupts a revisit', async () => {
  const startup = {
    firstPictureMs: 148.25, frames: 4, firstPartialMs: 12.5, lastPartialMs: 10.5, longestGapMs: 92,
  };
  const counters = {
    first: { sky: 52.125 }, picture: { sky: 147.5 }, startup, long: [],
    frames: 3, shownFrames: 3, unframedDraws: 0, draws: 6, disjoint: false,
    timerAvailable: true, skyTimerAvailable: true,
    kinds: {
      'sky offscreen 960x540 prog1': [1.625, 1.125, 1.375],
      'sky canvas 960x540 prog2': [0.625, 0.5, 0.375],
    },
  };
  const body = {};
  const canvas = {
    width: 960, height: 540, clientWidth: 480, clientHeight: 270,
    closest: () => ({ dataset: { sky: 'ready' } }),
  };
  const overlay = {
    tagName: 'PRE', parentElement: body, childElementCount: 0,
    textContent: [
      'picture 960x540, frame 960x540, scale 1.00',
      'first picture 0.1 s', 'GPU memory 123 MB', 'context lost 0, failed 0',
    ].join('\n'),
  };
  let search;
  const f = fakePerf((method, params, sessionId) => {
    if (method === 'Page.navigate') {
      if (sessionId === 'visit-2') return { errorText: 'net::ERR_ABORTED' };
      search = new URL(params.url).search;
    }
    if (method !== 'Runtime.evaluate') return;
    const { expression } = params;
    let value;
    if (expression === 'window.__perf.on = true, 0') value = 0;
    else if (expression === 'JSON.stringify(window.__perf.finish())') value = JSON.stringify(counters);
    else if (expression.includes('sceneQuery:')) {
      value = vm.runInNewContext(expression, {
        URLSearchParams, location: { search },
        document: {
          body,
          getElementById: id => id === 'sky' ? canvas : null,
          querySelectorAll: selector => selector === '.stats' ? [overlay] : [],
        },
        window: {
          devicePixelRatio: 2,
          __debug: () => ({
            quality: 'max', frame: [960, 540], picture: [960, 540],
            query: 'alt=3&cloud=0.5&speed=900',
          }),
        },
      });
    } else return;
    return { result: { value } };
  });
  f.session.chrome.renderer = 'gpu';
  f.session.chrome.version = 'HeadlessChrome/146.0.1234.56';
  const options = {
    ...perfOptions, q: 'date=172&time=15&alt=3&cloud=0.5&stats',
    noGpu: false, mobile: false, cpu: 1, revisit: true,
  };
  await assert.rejects(perf(f.session, '/sky', options, f.io), /navigation failed: net::ERR_ABORTED/);

  const records = f.output.flatMap(line => {
    const match = /^(perf-pair|gpu-summary|perf-sample|perf-context|perf-memory|startup-summary) (.+)$/.exec(line);
    return match ? [[match[1], JSON.parse(match[2])]] : [];
  });
  assert.deepEqual(records, [
    ['perf-pair', { event: 'start', cachePolicy: 'unchanged', coldCacheGuaranteed: false }],
    ['perf-pair', { event: 'visit-start', visit: 'first' }],
    ['gpu-summary', {
      frames: 3, frameMs: 1.875,
      passes: {
        'sky offscreen 960x540 prog1': { draws: 3, medianMs: 1.375, p90Ms: 1.625 },
        'sky canvas 960x540 prog2': { draws: 3, medianMs: 0.5, p90Ms: 0.625 },
      },
    }],
    ['perf-sample', {
      rendererMode: 'gpu', quality: { requested: 'max', measured: 'max' },
      size: { css: [480, 270], canvas: [960, 540], scenePass: [960, 540], picture: [960, 540] },
      scene: { alt: 3, speed: 900, cloud: 0.5 }, dpr: { requested: 2, measured: 2 },
      startupMs: { firstSkyDraw: 52.125, firstSkyPicture: 147.5 },
      gpuTimer: { enabled: true, available: true },
    }],
    ['perf-context', {
      browser: { engine: 'blink', major: 146 }, backend: 'unknown', gpuVendor: null,
      emulation: { deviceMetrics: true, mobileViewport: false, touch: false, cpuThrottled: false },
    }],
    ['perf-memory', { textureCanvasEstimateMB: 123 }],
    ['startup-summary', {
      firstPictureMs: 148.25, frames: 4, firstPartialMs: 12.5, lastPartialMs: 10.5, longestGapMs: 92,
    }],
    ['perf-pair', { event: 'visit-end', visit: 'first' }],
    ['perf-pair', { event: 'visit-start', visit: 'revisit' }],
    ['perf-pair', { event: 'end', status: 'incomplete', completedVisits: 1, failedVisit: 'revisit' }],
  ]);
});

function injectedPerfPage(source, { timerAvailable, fault }) {
  let now = 0, nextFrame = 0, steadyCallbacks = 0;
  const frames = new Map(), visibilityListeners = new Set();
  const hero = { dataset: { sky: 'loading' } };
  const canvas = { id: 'sky', width: 480, height: 270, clientWidth: 480, clientHeight: 270, closest: () => hero };
  const document = {
    readyState: 'loading', visibilityState: 'visible',
    timeline: { get currentTime() { return now; } },
    getElementById: id => id === 'sky' ? canvas : null,
    querySelector(selector) {
      if (selector === '[data-sky]') return hero;
      if (selector === 'canvas') return canvas;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener(type, fn) { if (type === 'visibilitychange') visibilityListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'visibilitychange') visibilityListeners.delete(fn); },
  };
  class GL {
    constructor(canvas) { this.canvas = canvas; }
    getExtension() { return timerAvailable ? {} : null; }
    createQuery() { assert.fail('GPU queries should be disabled or unsupported'); }
    drawArrays() {}
  }
  const location = {}, window = { devicePixelRatio: 2 };
  const sky = new GL(canvas), other = new GL({ id: 'other', closest: () => hero });
  const context = vm.createContext({
    window, document, location, URLSearchParams, WebGL2RenderingContext: GL,
    performance: { now: () => now },
    requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout: () => Symbol(), clearTimeout() {}, setInterval() {},
  });
  const next = (elapsed) => {
    now += elapsed;
    const queued = [...frames.values()];
    frames.clear();
    for (const fn of queued) fn(now);
    return queued.length;
  };
  const draw = gl => gl.drawArrays(4, 0, 3);
  return {
    get steadyCallbacks() { return steadyCallbacks; },
    navigate(url) {
      location.search = new URL(url).search;
      vm.runInContext(source, context);
      next(16);
      now += 4;
      hero.dataset.sky = 'ready';
      document.readyState = 'complete';
      draw(sky);
      if (fault === 'hidden') {
        for (const state of ['hidden', 'visible']) {
          document.visibilityState = state;
          for (const listener of visibilityListeners) listener();
        }
      }
    },
    pause(ms) {
      now += ms;
      if (ms === 300 && fault === 'failed') hero.dataset.sky = 'failed';
      draw(sky);
    },
    async evaluate(expression) {
      try {
        const value = vm.runInContext(expression, context);
        if (value?.then) {
          for (let i = 0; i < 2; i++) {
            draw(fault === 'other canvas' ? other : sky);
            steadyCallbacks += next(250);
          }
        }
        return { result: { value: await value } };
      } catch (err) {
        return { exceptionDetails: { exception: { description: err.message } } };
      }
    },
  };
}

function injectedPerf({ timerAvailable, revisitFault } = {}) {
  const pages = new Map();
  let page;
  const f = fakePerf((method, params, sessionId) => {
    if (method === 'Page.addScriptToEvaluateOnNewDocument') {
      const fault = sessionId === 'visit-2' ? revisitFault : undefined;
      page = injectedPerfPage(params.source, { timerAvailable, fault });
      pages.set(sessionId, page);
    } else if (method === 'Page.navigate') {
      page.navigate(params.url);
    } else if (method === 'Runtime.evaluate') {
      return page.evaluate(params.expression);
    }
  });
  f.io.pause = async (ms) => { f.delays.push(ms); page.pause(ms); };
  return { ...f, pages };
}

test('the injected perf probe completes a no-GPU pair when Sky draws in both steady windows', async () => {
  const f = injectedPerf({ timerAvailable: true });
  assert.equal(await perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), 0);
  assert.deepEqual(pairEvents(f).at(-1), { event: 'end', status: 'complete', completedVisits: 2 });
  assert.deepEqual(perfRows(f, 'gpu-summary'), Array(2).fill({ frames: 0, frameMs: null, passes: {} }));
  assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.gpuTimer),
    Array(2).fill({ enabled: false, available: true }));
  assert.deepEqual([...f.targets], ['other-target']);
});

test('the injected perf probe leaves timing unknown when the timer is unsupported', async () => {
  const f = injectedPerf({ timerAvailable: false });
  assert.equal(await perf(f.session, '/sky', { ...perfOptions, noGpu: false }, f.io), 0);
  assert.deepEqual(perfRows(f, 'gpu-summary'), [{ frames: 0, frameMs: null, passes: {} }]);
  assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.gpuTimer), [{ enabled: true, available: false }]);
});

for (const [revisitFault, error, callbacks] of [
  ['hidden', /page hidden since navigation/, 0],
  ['failed', /data-sky="failed"/, 2],
  ['other canvas', /no sky canvas picture during frame measurement/, 2],
]) {
  test(`the injected perf probe rejects a revisit with ${revisitFault} and keeps the first visit`, async () => {
    const f = injectedPerf({ revisitFault });
    await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), error);
    assert.deepEqual(pairEvents(f).slice(-3), [
      { event: 'visit-end', visit: 'first' },
      { event: 'visit-start', visit: 'revisit' },
      { event: 'end', status: 'incomplete', completedVisits: 1, failedVisit: 'revisit' },
    ]);
    assert.deepEqual(frameRates(f), ['frame rate: 4 per second, longest gap 250 ms']);
    assert.equal(perfRows(f, 'perf-sample').length, 1);
    assert.deepEqual(perfRows(f, 'gpu-summary'), [{ frames: 0, frameMs: null, passes: {} }]);
    assert.equal(f.pages.get('visit-2').steadyCallbacks, callbacks);
    assert.deepEqual(f.calls.filter(([method]) => method === 'Target.closeTarget').map(([, { targetId }]) => targetId),
      ['visit-1', 'visit-2']);
    assert.deepEqual([...f.targets], ['other-target']);
    assert.deepEqual([...f.listeners], [f.otherListener]);
  });
}

// Install browser stand-ins before the real PERF source runs on the fake page.
function controlPerfReadiness({ fault, timerAvailable }) {
  const hero = globalThis.document.querySelector('[data-sky]');
  const observers = globalThis.skyObservers = new Set();
  globalThis.MutationObserver = class {
    records = [];
    constructor(deliver) { this.deliver = deliver; }
    observe(target, options) {
      this.target = target;
      this.options = options;
      observers.add(this);
    }
    takeRecords() { return this.records.splice(0); }
    disconnect() {
      observers.delete(this);
      this.records.length = 0;
    }
  };
  const changeSky = (state) => {
    const oldValue = hero.dataset.sky;
    hero.dataset.sky = state;
    for (const observer of observers) {
      const { attributes, attributeFilter, attributeOldValue } = observer.options;
      if (observer.target !== hero || (attributeFilter && !attributeFilter.includes('data-sky'))) continue;
      if (attributes ?? (attributeFilter || attributeOldValue)) {
        observer.records.push({ target: hero, attributeName: 'data-sky', oldValue: attributeOldValue ? oldValue : null });
      }
    }
  };

  if (timerAvailable) {
    const extension = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
    Object.assign(globalThis.WebGL2RenderingContext.prototype, {
      QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
      getExtension: () => extension,
      createQuery: () => ({}),
      beginQuery() {}, endQuery() {}, deleteQuery() {},
      getParameter: () => false,
      getQueryParameter: (_, name) => name === 1 ? true : 1e6,
    });
  }

  const requestFrame = globalThis.requestAnimationFrame;
  let interrupted = false;
  globalThis.requestAnimationFrame = (fn) => requestFrame((time) => {
    fn(time);
    if (!fault || interrupted || globalThis.window.__perf.samplingFrames !== true) return;
    interrupted = true;
    if (fault === 'loading at start') {
      changeSky('ready');
    } else {
      // The fixture has drawn Sky and sampled its first steady frame. Deliver
      // both mutations together so a current-state check alone sees ready.
      changeSky('loading');
      if (fault === 'recovered between frames') changeSky('ready');
      for (const observer of observers) observer.deliver(observer.takeRecords());
    }
  });
}

function perfWithSkyTransitions({ revisitFault, timerAvailable }) {
  const f = injectedPerf({ timerAvailable });
  const { chrome } = f.session;
  const send = chrome.send.bind(chrome);
  chrome.send = async (method, params, sessionId) => {
    const fault = sessionId === 'visit-2' ? revisitFault : undefined;
    const page = () => f.pages.get(sessionId);
    if (method === 'Runtime.evaluate' && fault === 'loading at start' && params.expression.includes('requestAnimationFrame(f)')) {
      assert.deepEqual(await page().evaluate("document.querySelector('[data-sky]').dataset.sky = 'loading', 0"), { result: { value: 0 } });
    }
    const reply = await send(method, params, sessionId);
    if (method === 'Page.addScriptToEvaluateOnNewDocument') {
      const setup = `(${controlPerfReadiness})(${JSON.stringify({ fault, timerAvailable })})`;
      assert.deepEqual(await page().evaluate(setup), { result: { value: undefined } });
    }
    return reply;
  };
  return f;
}

for (const [revisitFault, noGpu, error, callbacks] of [
  ['loading at finish', true, /page lost data-sky="ready"/, 2],
  ['recovered between frames', false, /page lost data-sky="ready"/, 2],
  ['loading at start', true, /page is not ready at the start of frame measurement/, 0],
]) {
  test(`the injected perf probe rejects a revisit with Sky ${revisitFault}`, async () => {
    const f = perfWithSkyTransitions({ revisitFault, timerAvailable: true });
    await assert.rejects(perf(f.session, '/sky', { ...perfOptions, noGpu, revisit: true }, f.io), error);
    assert.deepEqual(pairEvents(f).slice(-3), [
      { event: 'visit-end', visit: 'first' },
      { event: 'visit-start', visit: 'revisit' },
      { event: 'end', status: 'incomplete', completedVisits: 1, failedVisit: 'revisit' },
    ]);
    assert.deepEqual(frameRates(f), ['frame rate: 4 per second, longest gap 250 ms']);
    assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.startupMs),
      [{ firstSkyDraw: 20, firstSkyPicture: 20 }]);
    assert.deepEqual(perfRows(f, 'gpu-summary').map(row => row.frameMs), [noGpu ? null : 1]);
    assert.equal(f.pages.get('visit-2').steadyCallbacks, callbacks);
    for (const page of f.pages.values()) assert.deepEqual(await page.evaluate('skyObservers.size'), { result: { value: 0 } });
    assert.deepEqual([...f.targets], ['other-target']);
    assert.deepEqual([...f.listeners], [f.otherListener]);
  });
}

for (const noGpu of [false, true]) {
  test(`the injected perf probe accepts initial loading with GPU timing ${noGpu ? 'disabled' : 'enabled'}`, async () => {
    const f = perfWithSkyTransitions({ timerAvailable: true });
    assert.equal(await perf(f.session, '/sky', { ...perfOptions, noGpu, revisit: true }, f.io), 0);
    assert.deepEqual(pairEvents(f).at(-1), { event: 'end', status: 'complete', completedVisits: 2 });
    assert.deepEqual(frameRates(f), Array(2).fill('frame rate: 4 per second, longest gap 250 ms'));
    assert.deepEqual(perfRows(f, 'gpu-summary').map(({ frames, frameMs }) => [frames, frameMs]),
      Array(2).fill(noGpu ? [0, null] : [2, 1]));
    assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.gpuTimer),
      Array(2).fill({ enabled: !noGpu, available: true }));
    for (const page of f.pages.values()) assert.deepEqual(await page.evaluate('skyObservers.size'), { result: { value: 0 } });
  });
}

test('the injected perf probe rejects a revisit that loses Sky readiness before READY', async () => {
  const f = perfWithSkyTransitions({ timerAvailable: true });
  const { chrome } = f.session;
  const send = chrome.send.bind(chrome);
  chrome.send = async (method, params, sessionId) => {
    const reply = await send(method, params, sessionId);
    if (method === 'Page.navigate' && sessionId === 'visit-2') {
      // Navigation has drawn the ready Sky picture. Finish the transition before perf can poll.
      const result = await f.pages.get(sessionId).evaluate(`(() => {
        const hero = document.querySelector('[data-sky]');
        const initial = hero.dataset.sky;
        const records = ['loading', 'ready'].map(state => {
          const oldValue = hero.dataset.sky;
          hero.dataset.sky = state;
          return { target: hero, attributeName: 'data-sky', oldValue };
        });
        for (const observer of skyObservers) {
          const { attributes, attributeFilter, attributeOldValue } = observer.options;
          if (observer.target !== hero || (attributeFilter && !attributeFilter.includes('data-sky'))) continue;
          if (attributes ?? (attributeFilter || attributeOldValue)) {
            observer.deliver(records.map(record => ({ ...record, oldValue: attributeOldValue ? record.oldValue : null })));
          }
        }
        return initial;
      })()`);
      assert.deepEqual(result, { result: { value: 'ready' } });
    }
    return reply;
  };

  await assert.rejects(perf(f.session, '/sky', { ...perfOptions, revisit: true }, f.io), /page lost data-sky="ready"/);
  assert.deepEqual(perfRows(f, 'perf-sample').map(sample => sample.startupMs),
    [{ firstSkyDraw: 20, firstSkyPicture: 20 }]);
  assert.deepEqual(pairEvents(f).slice(-3), [
    { event: 'visit-end', visit: 'first' },
    { event: 'visit-start', visit: 'revisit' },
    { event: 'end', status: 'incomplete', completedVisits: 1, failedVisit: 'revisit' },
  ]);
});
