// A worker for the cold start of the graphics driver and, on Direct3D 11,
// for the programs of the middle clouds. Send 'open' to prepare the
// context, or send the first group of programs straight away.
function compile() {
  let gl = null, par = null, busy = false;
  const queue = [];
  // Draws a program into a pixel of n targets, on a unit that holds nothing (see warm in the page).
  const draw = (p, n) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    for (let i = 0; i < n; i++) {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.drawBuffers([...Array(n).keys()].map(i => gl.COLOR_ATTACHMENT0 + i));
    gl.viewport(0, 0, 1, 1);
    gl.useProgram(p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const next = () => {
    const job = queue.shift();
    if (!job) return void (busy = false);
    busy = true;
    if (!par) {
      gl ||= context();
      par = gl && gl.getExtension('KHR_parallel_shader_compile');
      if (!gl || !par) return self.postMessage('done');
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    const made = job.list.map(([fs, n]) => {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, job.vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return [p, n];
    });
    gl.flush();
    const poll = () => {
      if (gl.isContextLost()) return self.postMessage('done');
      if (made.some(([p]) => !gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR))) return setTimeout(poll, 100);
      for (const [p, n] of made) if (n > 1 && gl.getProgramParameter(p, gl.LINK_STATUS)) draw(p, n);
      // (Asked, so that the draws are done before the page is told.)
      gl.getError();
      if (job.last) {
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return self.postMessage('done');
      }
      self.postMessage(job.list.length);
      next();
    };
    poll();
  };
  function context() {
    return new OffscreenCanvas(1, 1).getContext('webgl2', { antialias: false, alpha: false });
  }
  self.onmessage = e => {
    if (e.data === 'open') {
      gl = context();
      self.postMessage(!!gl);
      return;
    }
    queue.push(e.data);
    if (!busy) next();
  };
}

function compiler() {
  if (!self.OffscreenCanvas || !self.Worker) return null;
  let url;
  try {
    url = URL.createObjectURL(new Blob(['(', compile.toString(), ')();'], { type: 'text/javascript' }));
    return new Worker(url);
  } catch {
    return null;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

// A cold getContext may block input for half a second on desktop Chromium.
// Let the driver start in parallel with the downloads. Keep the small
// context alive through the first draw. Tearing it down during compilation
// can itself stall the browser. Bound the wait if the worker cannot start.
function prepareDevice() {
  if (!navigator.userAgentData || navigator.userAgentData.mobile) return null;
  const worker = compiler();
  if (!worker) return null;
  const device = { worker };
  device.ready = new Promise(resolve => {
    const finish = ok => {
      clearTimeout(timer);
      worker.onmessage = worker.onerror = null;
      if (!ok) {
        worker.terminate();
        device.worker = null;
      }
      resolve();
    };
    const timer = setTimeout(() => finish(false), 1250);
    worker.onmessage = e => finish(e.data);
    worker.onerror = e => { e.preventDefault(); finish(false); };
    try { worker.postMessage('open'); } catch { finish(false); }
  });
  return device;
}

// The small programs can run now. Send the expensive scene only after
// the first picture. Compilation is optional, so every failure releases
// the worker and lets the page build those programs on demand.
function prepareMiddle(device, canvas, signal, mark, vs, programs, scene) {
  const worker = device ? device.worker : compiler();
  if (!worker) return null;
  if (device) device.worker = null;
  const ahead = { done: false, scene: () => { if (!ahead.done) send([[scene(), 1]], true); } };
  let timer;
  const stop = () => {
    if (ahead.done) return;
    ahead.done = true;
    ahead.scene = () => {};
    worker.onmessage = worker.onerror = null;
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    canvas.removeEventListener('webglcontextlost', stop);
    worker.terminate();
  };
  const send = (list, last) => {
    if (ahead.done) return;
    clearTimeout(timer);
    timer = setTimeout(stop, 60000);
    try { worker.postMessage({ vs, list, last }); } catch { stop(); }
  };
  worker.onmessage = e => {
    if (e.data === 'done') {
      stop();
      mark('middle cloud worker finished');
    } else mark(e.data + ' programs of the middle clouds compiled ahead');
  };
  worker.onerror = e => { e.preventDefault(); stop(); };
  canvas.addEventListener('webglcontextlost', stop);
  signal.addEventListener('abort', stop);
  send(programs(), false);
  return ahead;
}

export { prepareMiddle, prepareDevice };
