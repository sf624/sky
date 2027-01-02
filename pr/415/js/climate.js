// One small, independent map of seasonal cloud cover and mean surface.
// It stays put when finer tiles arrive, disappear or fail to load.
const MONTHS = 192 * 97 * 12;
const WEATHER_BYTES = MONTHS + 720 * 360 * 2;
const climate = { data: null, pending: null, failed: false };

function loadClimate(get = fetch) {
  if (!climate.pending) {
    climate.failed = false;
    climate.pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      try {
        const response = await get(new URL('../land/weather-v1.bin', import.meta.url), { signal: controller.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = new Uint8Array(await response.arrayBuffer());
        if (data.length !== WEATHER_BYTES) throw new Error('Unexpected weather map size');
        climate.data = data;
      } finally {
        clearTimeout(timer);
      }
    })().catch(err => {
      climate.failed = true;
      climate.pending = null;
      console.warn('Sky: could not read the monthly cloud map', err);
    });
  }
  return climate.pending;
}

// Interpolate from the middle of one calendar month to the next.
// Z repeats, so values just below zero point into December.
function monthAt(year, day, hour) {
  const time = Date.UTC(year, 0, day) + hour * 36e5;
  const date = new Date(time), y = date.getUTCFullYear(), m = date.getUTCMonth();
  const centre = i => (Date.UTC(y, i, 1) + Date.UTC(y, i + 1, 1)) / 2;
  const a = time < centre(m) ? m - 1 : m;
  return (a + 0.5 + (time - centre(a)) / (centre(a + 1) - centre(a))) / 12;
}

// Start the small repeating field at a different place over each part of
// Earth. Project the unit sphere so both poles and the date line join.
// After that the usual flight integrator carries the field along.
function weatherOrigin(lat, lon) {
  const r = Math.PI / 180, x = Math.cos(lat * r) * Math.cos(lon * r);
  return [1200 * Math.cos(lat * r) * Math.sin(lon * r) + 700 * x, 1200 * Math.sin(lat * r) - 500 * x];
}

// Draw the three layer amounts into the large level of the far map.
// The scene has no spare sampler. Units 6 and 22 have free 3D and
// 2D targets respectively in this pass.
function climateMap(gl, program, far, size) {
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, far, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const frameLoc = gl.getUniformLocation(program, 'uFrame'), monthLoc = gl.getUniformLocation(program, 'uMonth');
  let uploaded = false, last = '';
  const texture = (unit, type) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(type, gl.createTexture());
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(type, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(type, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  return (frame, month) => {
    const key = [month, ...frame].join();
    if (key === last) return false;
    gl.useProgram(program);
    if (!uploaded) {
      texture(6, gl.TEXTURE_3D);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 192, 97, 12, 0, gl.RED, gl.UNSIGNED_BYTE, climate.data.subarray(0, MONTHS));
      texture(22, gl.TEXTURE_2D);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 720, 360, 0, gl.RG, gl.UNSIGNED_BYTE, climate.data.subarray(MONTHS));
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(gl.getUniformLocation(program, 'uMonths'), 6);
      gl.uniform1i(gl.getUniformLocation(program, 'uGround'), 22);
      gl.uniform1i(gl.getUniformLocation(program, 'uLocal'), 1);
      gl.uniform1f(gl.getUniformLocation(program, 'uSize'), size);
      uploaded = true;
    }
    gl.uniformMatrix3fv(frameLoc, false, frame);
    gl.uniform1f(monthLoc, month);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, size, size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    last = key;
    return true;
  };
}

export { WEATHER_BYTES, climate, loadClimate, monthAt, weatherOrigin, climateMap };
