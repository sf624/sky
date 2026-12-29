import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { waitForDevTools } from '../lib/browser.mjs';

const running = { exitCode: null, signalCode: null };
const endpoint = '/devtools/browser/826a64b5-2329-47e2-8462-d7cc056a9214';
const url = 'ws://127.0.0.1:42001' + endpoint;

function portFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devtools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'DevToolsActivePort');
}

test('read the browser address with either line ending', async t => {
  const file = portFile(t);
  fs.writeFileSync(file, '42001\n/devtools/browser');
  assert.equal(await waitForDevTools(file, running), 'ws://127.0.0.1:42001/devtools/browser');
  for (const newline of ['\n', '\r\n']) {
    fs.writeFileSync(file, '42001' + newline + endpoint);
    assert.equal(await waitForDevTools(file, running), url);
  }
});

test('wait when the port file is missing, empty or still being written', async t => {
  const file = portFile(t);
  for (const partial of [null, '', '42001\n', '42001\n/devtools/browser/', '42001\n' + endpoint.slice(0, -1)]) {
    if (partial !== null) fs.writeFileSync(file, partial);
    // The first read takes place before the first await in waitForDevTools.
    const address = waitForDevTools(file, running);
    fs.writeFileSync(file, '42001\n' + endpoint);
    assert.equal(await address, url);
  }
});

test('stop waiting if Chrome exits or dies by a signal', async t => {
  const file = portFile(t);
  fs.writeFileSync(file, '65536\n' + endpoint);
  for (const reason of [{ exitCode: 1 }, { signalCode: 'SIGTERM' }]) {
    const child = { ...running };
    const address = waitForDevTools(file, child);
    Object.assign(child, reason);
    assert.equal(await address, null);
  }
});
