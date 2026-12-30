import { RAD } from './constants.js';

// The Cupola faces Earth. Use metres in the frame of the station:
// x across the track, y along it, z down. The six walls meet the
// front plate at a hexagon. Looking out of a side window brings the
// eye closer to the plate and narrows the field of view.
const slope = Math.sqrt(0.75);
const plate = 0.504, depth = 0.076;
const round = 0.39, sill = 0.055, rail = 0.519;
const side = 0.197, taper = 0.271, corner = 0.042;
const step = Math.PI / 3;
const lean = pitch => Math.cos(pitch) ** 2;
const eye = pitch => 0.653 - 0.223 * lean(pitch);
const cupolaFov = (pitch, aspect) => {
  const half = (49 - 16 * lean(pitch)) * RAD;
  const narrow = Math.max(0.46, Math.min(1, aspect));
  return 2 * Math.atan(Math.tan(half) / narrow ** 0.78);
};
const pitchLimit = pitch => Math.max(-90 * RAD, Math.min(0, pitch));

// World axes (west, up, south) to the station's. Transform the light
// as well as the three columns of the camera.
function station(v, heading) {
  const s = Math.sin(heading), c = Math.cos(heading);
  const m = new Float32Array(v.length);
  for (let i = 0; i < v.length; i += 3) {
    m[i] = c * v[i] - s * v[i + 2];
    m[i + 1] = s * v[i] + c * v[i + 2];
    m[i + 2] = -v[i + 1];
  }
  return m;
}

// Trace the sun through the two ends of the recess before adding
// its dazzle. The shader does the same for the rest of the view.
// Positive distances are inside. Allow for a solar radius of 16'.
function admitted([x, y, z], distance) {
  const a = Math.round(Math.atan2(x, y) / step) * step;
  const r = Math.sin(a) * x + Math.cos(a) * y;
  const across = Math.cos(a) * x - Math.sin(a) * y;
  let gap;
  if (r * distance < plate * z) {
    // The far rim always limits the view through the round window.
    gap = round * z / (distance + depth) - Math.hypot(x, y);
  } else {
    const dot = slope * r + 0.5 * z;
    if (dot <= 0) return 0;
    gap = Infinity;
    for (const t of [0, depth]) {
      const range = (slope * plate + 0.5 * distance + t) / dot;
      const along = (0.5 * r - slope * z) * range - 0.5 * plate + slope * distance;
      const u = (Math.abs(across) * range - side - taper * (along - sill)) / Math.hypot(1, taper);
      const w = Math.max(sill - along, along - rail);
      const d = Math.min(Math.max(u, w) + corner, 0) + Math.hypot(Math.max(0, u + corner), Math.max(0, w + corner)) - corner;
      gap = Math.min(gap, -d * dot / range);
    }
  }
  const f = Math.min(1, Math.max(-1, gap / (0.267 * RAD)));
  return 0.5 + (Math.asin(f) + f * Math.sqrt(1 - f * f)) / Math.PI;
}

function cupolaPass(gl, program) {
  gl.useProgram(program);
  const location = name => gl.getUniformLocation(program, 'u' + name);
  gl.uniform4f(location('Dome'), plate, depth, round, corner);
  gl.uniform4f(location('Pane'), sill, rail, side, taper);
  const camera = location('Camera'), light = location('Light'), view = location('View');
  return (v, cam, sun) => {
    gl.useProgram(program);
    gl.uniformMatrix3fv(camera, false, station(cam, v.heading));
    gl.uniform3fv(light, sun);
    gl.uniform4f(view, gl.drawingBufferWidth, gl.drawingBufferHeight, Math.tan(v.fov / 2), eye(v.pitch));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  };
}

export { eye, cupolaFov, pitchLimit, station, admitted, cupolaPass };
