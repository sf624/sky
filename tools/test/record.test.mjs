import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureCanvas } from '../lib/frame.mjs';
import { encode, findEncoder, pictures, recording } from '../lib/record.mjs';

test('capture the source credit on direct and scaled frames only when shown', () => {
  let credit = null;
  const labels = [];
  const ctx = { drawImage() {}, fillRect() {}, measureText: () => ({ width: 310 }), fillText: s => labels.push(s) };
  const frame = { width: 1280, height: 720, getContext: () => ctx };
  const document = { querySelector: () => credit, createElement: () => frame };
  const sky = { width: frame.width, height: frame.height, ownerDocument: document };
  assert.equal(captureCanvas(sky, frame), sky);
  assert.equal(captureCanvas(sky), sky);
  assert.equal(captureCanvas({ ...sky, width: 640 }, frame), frame);
  assert.equal(labels.length, 0);
  credit = { href: 'https://maps.gsi.go.jp/development/ichiran.html' };
  assert.equal(captureCanvas(sky), frame);
  assert.equal(captureCanvas({ ...sky, width: 640 }, frame), frame);
  assert.deepEqual(labels, Array(2).fill('Adapted from GSI Tiles · ' + credit.href));
});

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-record-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the default flight looks out to port, and a requested view keeps its own settings', t => {
  const out = path.join(folder(t), 'seat.webm');
  const plan = recording({ out });
  assert.equal(plan.frames, 600);
  assert.equal(plan.file, out);
  assert.equal(plan.land, false);
  const q = new URLSearchParams(plan.q);
  assert.equal(q.get('wing'), 'left');
  assert.equal(q.get('speed'), '500');
  const query = '?yaw=19&wing=right&row=wing&flaps=landing&pane=0&climb=6&land=1&speed=680&quality=high&res=0.5&hud=1';
  const custom = recording({ out, q: 'https://example.invalid/view/' + query + '#fragment', seconds: '3' });
  assert.deepEqual(custom, recording({ out, q: query.slice(1), seconds: '3' }));
  assert.equal(custom.frames, 180);
  assert.equal(custom.land, true);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(custom.q)), {
    yaw: '19', wing: 'right', row: 'wing', flaps: 'landing', pane: '0', climb: '6', land: '1', speed: '680', quality: 'high', res: '1', hud: '0',
  });
  assert.equal(new URLSearchParams(recording({ out, q: 'speed=440' }).q).has('wing'), false);
});

test('an invalid flight or an occupied destination fails before recording', t => {
  const out = path.join(folder(t), 'taken.webm');
  for (const seconds of ['1.5', '-1', 'zero', '0', '2e6', '1000000000000000000000']) {
    assert.throws(() => recording({ seconds, out }), /seconds/);
  }
  for (const q of ['plain', 'pane=no', 'wing=rear', 'row=pilot', 'flaps=no', 'speed=0', 'speed=Infinity', 'speed=fast', 'https://example.invalid/', '?']) {
    assert.throws(() => recording({ out, q }), /record:/);
  }
  assert.throws(() => recording({ out: out + '.txt' }), /webm/);
  fs.writeFileSync(out, 'previous');
  assert.throws(() => recording({ out }), /already exists/);
  assert.equal(fs.readFileSync(out, 'utf8'), 'previous');
});

test('check an explicit encoder before starting the browser', t => {
  const old = process.env.SKY_FFMPEG;
  t.after(() => {
    if (old === undefined) delete process.env.SKY_FFMPEG;
    else process.env.SKY_FFMPEG = old;
  });
  process.env.SKY_FFMPEG = process.execPath;
  assert.equal(findEncoder(), process.execPath);
  const dir = folder(t);
  for (const bad of [dir, path.join(dir, 'missing')]) {
    process.env.SKY_FFMPEG = bad;
    assert.throws(findEncoder, /SKY_FFMPEG/);
  }
});

test('record takes one frame at a time and catches a stopped flight or failed draw', async () => {
  let k = 0;
  const data = 'data:image/jpeg;base64,' + Buffer.from('jpg').toString('base64');
  const page = { errors: [], eval: async () => ({ time: 2 + k++ / 60, size: [1280, 720], data }) };
  const iter = pictures(page, 3);
  assert.equal(k, 0);
  assert.equal((await iter.next()).value.toString(), 'jpg');
  assert.equal(k, 1);
  for await (const jpeg of iter) assert.equal(jpeg.toString(), 'jpg');
  assert.equal(k, 3);
  page.eval = async () => ({ time: 3, size: [1280, 720], data });
  await assert.rejects(Array.fromAsync(pictures(page, 2)), /clock/);
  page.errors.push('lost');
  await assert.rejects(Array.fromAsync(pictures(page, 1)), /lost/);
});

test('the encoder cannot overwrite a new file that appeared during the flight', { skip: process.platform === 'win32' }, async t => {
  const dir = folder(t), encoder = path.join(dir, 'write'), file = path.join(dir, 'my seat.webm');
  // The last argument to the encoder is its private temporary file.
  fs.writeFileSync(encoder, '#!/bin/sh\nfor name do :; done\ncat > "$name"\n', { mode: 0o700 });
  const exits = process.listenerCount('exit');
  await encode(encoder, file, [Buffer.from('one'), Buffer.from('two')]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'onetwo');
  await assert.rejects(encode(encoder, file, [Buffer.from('other')]), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'onetwo');
  const partial = path.join(dir, 'unfinished.webm');
  fs.appendFileSync(encoder, 'exit 42\n');
  await assert.rejects(encode(encoder, partial, [Buffer.from('bad')]), /status 42/);
  await assert.rejects(encode(encoder, partial, (async function* () {
    yield Buffer.from('start');
    throw Error('no frame');
  })()), /no frame/);
  await assert.rejects(encode(path.join(dir, 'missing'), partial, []), { code: 'ENOENT' });
  assert.equal(process.listenerCount('exit'), exits);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['my seat.webm', 'write']);
});
