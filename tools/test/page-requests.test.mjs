// A long flight can read thousands of pictures from one open tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setImmediate } from 'node:timers/promises';
import { Session } from '../lib/page.mjs';

async function tab() {
  const session = new Session();
  const listeners = new Set();
  const chrome = session.chrome = {
    on: f => listeners.add(f),
    off: f => listeners.delete(f),
    send: async () => ({ targetId: 'tab', sessionId: 's' }),
  };
  session.load = async () => {};
  const page = await session.open('.');
  return { page, chrome, emit: m => listeners.forEach(f => f(m)) };
}

// Force collection in a separate process so the rest of the suite can run without --expose-gc.
if (process.argv[2] === '--collect') {
  const { page, chrome } = await tab();
  const refs = [];
  chrome.send = async () => {
    const frame = { result: { value: refs.length } };
    refs.push(new WeakRef(frame));
    return frame;
  };
  for (let i = 0; i < 32; i++) assert.equal(await page.eval('read()'), i);
  // WeakRef keeps its target alive until the end of the current job.
  await setImmediate();
  global.gc();
  assert.equal(refs.filter(r => r.deref()).length, 0);
  await page.close();
} else {
  test('completed calls drop their results while the page stays open', () => {
    execFileSync(process.execPath, ['--expose-gc', import.meta.filename, '--collect']);
  });

  for (const event of ['Inspector.targetCrashed', 'Target.targetCrashed', 'sky.chromeDied']) {
    test(event + ' rejects every pending call on this page and any future call', { timeout: 3000 }, async () => {
      const { page, chrome, emit } = await tab();
      const error = new Error('lost Chrome');
      chrome.dead = () => error;
      const calls = [];
      chrome.send = () => {
        const call = Promise.withResolvers();
        calls.push(call);
        return call.promise;
      };
      const first = page.send('first');
      emit({ method: 'Target.targetCrashed', params: { targetId: 'another' } });
      emit({ method: 'Inspector.targetCrashed', sessionId: 'another' });
      calls[0].resolve('ok');
      assert.equal(await first, 'ok');
      const others = [page.send('second'), page.send('third')];
      emit({ method: event, sessionId: 's', params: { targetId: 'tab' } });
      const reason = event === 'sky.chromeDied' ? error : /the page crashed/;
      await Promise.all([...others, page.send('fourth')].map(p => assert.rejects(p, reason)));
      assert.equal(calls.length, 3);
      calls[1].resolve('late');
      calls[2].reject(error);
    });
  }
}
