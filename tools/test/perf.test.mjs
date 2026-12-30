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
