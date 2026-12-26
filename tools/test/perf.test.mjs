// The draw timer in the real-time browser probe, with timer results arriving out of order.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { PERF } from '../lib/run.mjs';

test('perf counts the sky and its dazzle as one picture, even when the queries finish apart', () => {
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
  const gl = new GL(), g = window.__perf;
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
