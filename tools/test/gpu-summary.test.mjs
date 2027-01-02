import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuSummary } from '../lib/run.mjs';

test('GPU summary totals all passes per shown frame and uses the existing percentile ranks', () => {
  const kinds = {
    'sky offscreen 320x180 prog1': [4, 10, 1, 6, 2, 9, 5, 3, 8, 7],
    'sky canvas 640x360 prog2': [2, 1],
    'sky canvas 640x360 prog3': [],
  };
  assert.deepEqual(gpuSummary({ frames: 4, kinds }), {
    frameMs: 14.5,
    passes: {
      'sky offscreen 320x180 prog1': { draws: 10, medianMs: 6, p90Ms: 10 },
      'sky canvas 640x360 prog2': { draws: 2, medianMs: 2, p90Ms: 2 },
    },
  });
});

test('GPU summary has no frame time without shown frames or samples', () => {
  const kinds = { sky: [2] };
  const withoutFrames = { frameMs: null, passes: { sky: { draws: 1, medianMs: 2, p90Ms: 2 } } };
  assert.deepEqual(gpuSummary({ kinds }), withoutFrames);
  assert.deepEqual(gpuSummary({ frames: 0, kinds }), withoutFrames);
  assert.deepEqual(gpuSummary({ frames: 2 }), { frameMs: null, passes: {} });
  assert.deepEqual(gpuSummary({ frames: 2, kinds: { sky: [] } }), { frameMs: null, passes: {} });
});

test('GPU summary preserves the input and sample order', () => {
  const kinds = Object.freeze({ sky: Object.freeze([3, 1, 2]) });
  const counters = Object.freeze({ frames: 2, kinds });
  assert.equal(gpuSummary(counters).passes.sky.medianMs, 2);
  assert.deepEqual(counters, { frames: 2, kinds: { sky: [3, 1, 2] } });
});

test('GPU summary counts zero timings as samples', () => {
  assert.deepEqual(gpuSummary({ frames: 2, kinds: { sky: [0, 0] } }), {
    frameMs: 0,
    passes: { sky: { draws: 2, medianMs: 0, p90Ms: 0 } },
  });
});

import { buildPerfSample } from '../lib/run.mjs';

test('perf sample records requested and measured values and keeps the scene pass size separate', () => {
  const sample = buildPerfSample({
    q: '?quality=auto', rendererMode: 'gpu-wsl', requestedDpr: 2,
    snapshot: {
      quality: 'mid', css: [800, 450], canvas: [1200, 675], scenePass: [480, 270], picture: [960, 540], dpr: 1.5,
      sceneQuery: 'alt=11.5&time=0&wing=left&at=10,-20',
    },
    counters: { first: { sky: 0 }, picture: { sky: 450.25 }, skyTimerAvailable: true },
    noGpu: true,
  });
  assert.deepEqual(sample, {
    rendererMode: 'gpu-wsl',
    quality: { requested: 'auto', measured: 'mid' },
    size: { css: [800, 450], canvas: [1200, 675], scenePass: [480, 270], picture: [960, 540] },
    scene: { alt: 11.5, time: 0, wing: 'left', at: [10, -20] },
    dpr: { requested: 2, measured: 1.5 },
    startupMs: { firstSkyDraw: 0, firstSkyPicture: 450.25 },
    gpuTimer: { enabled: false, available: true },
  });
});

test('perf sample reports missing measurements and distinguishes unsupported timers', () => {
  const sample = buildPerfSample({
    snapshot: { quality: 'auto', css: [800, 450], canvas: [800, 450], scenePass: [0, 450] },
    counters: { first: { hud: 12 }, picture: { hud: 24 } },
  });
  assert.deepEqual(sample, {
    rendererMode: null,
    quality: { requested: 'max', measured: null },
    size: { css: [800, 450], canvas: [800, 450], scenePass: null, picture: null },
    scene: null,
    dpr: { requested: null, measured: null },
    startupMs: { firstSkyDraw: null, firstSkyPicture: null },
    gpuTimer: { enabled: true, available: null },
  });
  assert.deepEqual(buildPerfSample({ counters: { skyTimerAvailable: false } }).gpuTimer, { enabled: true, available: false });
});

test('perf sample only retains recognized scene values and renderer modes', () => {
  const sample = buildPerfSample({
    q: 'quality=sample-token&token=sample-token', rendererMode: '/example/local',
    snapshot: {
      quality: '/example/local', sceneQuery: 'alt=5&res=https://example.test/&at=1,&wing=/example/local&token=sample-token',
    },
  });
  assert.deepEqual(sample.quality, { requested: null, measured: null });
  assert.deepEqual(sample.scene, { alt: 5 });
  assert.equal(sample.rendererMode, null);
  assert.doesNotMatch(JSON.stringify(sample), /sample-token|example/);
});

import { buildPerfContext } from '../lib/run.mjs';

const wslAngle = 'ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3090), OpenGL 4.2 (Core Profile) Mesa 24.2.8-1ubuntu1~24.04.1)';
const windowsAngle = 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)';

test('perf context combines the WSL launch mode with the ANGLE Mesa renderer and records emulation', () => {
  const context = buildPerfContext({
    browserProduct: 'HeadlessChrome/146.0.1234.56', platform: 'linux', rendererMode: 'gpu-wsl', renderer: wslAngle,
    emulation: { deviceMetrics: true, mobileViewport: true, touch: true, cpuThrottled: true },
  });
  assert.deepEqual(context, {
    browser: { engine: 'blink', major: 146 },
    backend: 'wsl-angle-d3d12', gpuVendor: 'nvidia',
    emulation: { deviceMetrics: true, mobileViewport: true, touch: true, cpuThrottled: true },
  });
});

test('perf context recognizes native Windows D3D11 with a matching adapter vendor', () => {
  const context = buildPerfContext({
    browserProduct: 'Chrome/145.0.1234.89', platform: 'win32', rendererMode: 'gpu', renderer: windowsAngle,
    emulation: { deviceMetrics: true, mobileViewport: false, touch: false, cpuThrottled: false },
  });
  assert.deepEqual(context, {
    browser: { engine: 'blink', major: 145 },
    backend: 'native-d3d11', gpuVendor: 'intel',
    emulation: { deviceMetrics: true, mobileViewport: false, touch: false, cpuThrottled: false },
  });
});

test('perf context recognizes observed software, including fallback from a GPU launch', () => {
  const fixtures = [
    ['swiftshader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'],
    ['gpu-wsl', 'ANGLE (Mesa/X.org, llvmpipe (LLVM 19.1.7, 256 bits), OpenGL 4.5 (Core Profile) Mesa 24.3.4)'],
    ['gpu', 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)'],
  ];
  for (const [rendererMode, renderer] of fixtures) {
    const { backend, gpuVendor } = buildPerfContext({ rendererMode, renderer });
    assert.equal(backend, 'software');
    assert.equal(gpuVendor, null);
  }
});

test('perf context leaves hardware unknown for missing, conflicting or ambiguous evidence', () => {
  const fixtures = [
    { rendererMode: 'swiftshader' },
    { renderer: wslAngle, platform: 'linux', rendererMode: 'gpu' },
    { renderer: wslAngle, platform: 'win32', rendererMode: 'gpu-wsl' },
    { renderer: 'D3D12 (NVIDIA GeForce RTX 3090)', platform: 'linux', rendererMode: 'gpu-wsl' },
    { renderer: wslAngle.replace('GeForce RTX 3090', 'SwiftShader'), platform: 'linux', rendererMode: 'gpu-wsl' },
    { renderer: windowsAngle, rendererMode: 'gpu' },
    { renderer: windowsAngle, platform: 'linux', rendererMode: 'gpu' },
    { renderer: windowsAngle, platform: 'win32', rendererMode: 'swiftshader' },
    { renderer: windowsAngle.replace('(Intel,', '(NVIDIA,'), platform: 'win32', rendererMode: 'gpu' },
    { renderer: 'WebKit WebGL', platform: 'win32', rendererMode: 'gpu' },
  ];
  for (const fixture of fixtures) {
    const { backend, gpuVendor } = buildPerfContext(fixture);
    assert.equal(backend, 'unknown');
    assert.equal(gpuVendor, null);
  }
});

test('perf context rejects private strings, oversized inputs and coerced values', () => {
  const context = buildPerfContext({
    browserProduct: 'Chrome/146.0.1234.56 /home/sample-token',
    platform: 'win32', rendererMode: 'gpu',
    renderer: windowsAngle.replace('Iris(R)', 'https://example.test/?id=sample-token'),
    emulation: { deviceMetrics: 'true', mobileViewport: 'sample-token', touch: 1, cpuThrottled: {} },
    q: 'id=sample-token', id: 'sample-token',
  });
  assert.deepEqual(context, {
    browser: { engine: 'unknown', major: null }, backend: 'unknown', gpuVendor: null,
    emulation: { deviceMetrics: null, mobileViewport: null, touch: null, cpuThrottled: null },
  });
  assert.doesNotMatch(JSON.stringify(context), /sample-token|example|1234|9A49/);
  const launch = { platform: 'linux', rendererMode: 'gpu-wsl' };
  assert.equal(buildPerfContext({ ...launch, renderer: wslAngle + ' '.repeat(256) }).backend, 'unknown');
  assert.equal(buildPerfContext({ ...launch, renderer: { toString: () => wslAngle } }).backend, 'unknown');
  assert.equal(buildPerfContext({ ...launch, renderer: `${wslAngle}\n` }).backend, 'unknown');
});

import { readPerfMemory } from '../lib/run.mjs';

const statsOverlay = [
  'not drawing',
  'quality low',
  'canvas 640x360, CSS 640x360, DPR 1.00',
  'shown 640x360: as drawn, 1:1 on the screen',
  'picture 640x360, frame 640x360, scale 1.00',
  'clouds -, light -, cirrus -',
  'first picture 1.2 s',
  'start context 0.1, frame 1.2 s',
  'GPU memory 123 MB',
  'context lost 0, failed 0',
  'renderer /example/local?token=sample-token',
].join('\n');

function memoryDocument(texts = [statsOverlay], { sky = 'ready', tagName = 'PRE', inBody = true, childElementCount = 0 } = {}) {
  const body = {};
  return {
    body,
    getElementById: id => id === 'sky' && sky !== null ? { closest: () => ({ dataset: { sky } }) } : null,
    querySelectorAll: selector => selector === '.stats' ? texts.map(textContent => ({
      tagName, parentElement: inBody ? body : {}, childElementCount, textContent,
    })) : [],
  };
}

test('perf memory preserves the rounded decimal MB estimate, including an explicit zero', () => {
  assert.equal(readPerfMemory(memoryDocument(), '?stats'), 123);
  const withoutStart = statsOverlay.replace('start context 0.1, frame 1.2 s\n', '');
  assert.equal(readPerfMemory(memoryDocument([withoutStart]), '?stats=bench3'), 123);
  assert.equal(readPerfMemory(memoryDocument([statsOverlay.replace('123 MB', '0 MB')]), '?stats=1'), 0);
  assert.deepEqual(buildPerfSample({ snapshot: { textureCanvasEstimateMB: 123 } }), buildPerfSample({}));
});

test('perf memory is unavailable without an opted-in, ready sky and its complete stats overlay', () => {
  assert.equal(readPerfMemory(memoryDocument(), ''), null);
  assert.equal(readPerfMemory(memoryDocument(), '?stats=0'), null);
  assert.equal(readPerfMemory(memoryDocument([]), '?stats'), null);
  assert.equal(readPerfMemory(memoryDocument(['']), '?stats'), null);
  assert.equal(readPerfMemory(memoryDocument([null]), '?stats'), null);
  for (const sky of [null, 'loading', 'failed']) {
    assert.equal(readPerfMemory(memoryDocument([statsOverlay], { sky }), '?stats'), null);
  }
  const startup = statsOverlay.replace('first picture 1.2 s', 'first picture -').replace('123 MB', '0 MB');
  assert.equal(readPerfMemory(memoryDocument([startup]), '?stats'), null);
  const withoutPicture = statsOverlay.replace('picture 640x360, frame 640x360, scale 1.00', 'picture -');
  assert.equal(readPerfMemory(memoryDocument([withoutPicture]), '?stats'), null);
});

test('perf memory rejects unrelated elements and ambiguous overlay rows', () => {
  for (const options of [{ tagName: 'DIV' }, { inBody: false }, { childElementCount: 1 }]) {
    assert.equal(readPerfMemory(memoryDocument([statsOverlay], options), '?stats'), null);
  }
  assert.equal(readPerfMemory(memoryDocument([statsOverlay, statsOverlay]), '?stats'), null);
  assert.equal(readPerfMemory(memoryDocument(['GPU memory 123 MB']), '?stats'), null);
  for (const line of ['GPU memory 123 MB', 'GPU memory 42 MB', 'GPU memory 7 MiB', ' GPU\tmemory 42 MB']) {
    assert.equal(readPerfMemory(memoryDocument([`${statsOverlay}\n${line}`]), '?stats'), null);
  }
  const rendererOnly = statsOverlay.replace('GPU memory 123 MB\n', '') + '\nGPU memory 123 MB';
  assert.equal(readPerfMemory(memoryDocument([rendererOnly]), '?stats'), null);
});

test('perf memory rejects malformed, unsafe or annotated values', () => {
  for (const value of ['', 'NaN MB', 'Infinity MB', '9007199254740992 MB', '-1 MB', '1e3 MB', '1.5 MB',
    '001 MB', '123 MiB', '123000000 bytes', '123 MB /example/local?token=sample-token']) {
    const overlay = statsOverlay.replace('123 MB', value);
    assert.equal(readPerfMemory(memoryDocument([overlay]), '?stats'), null);
  }
});
