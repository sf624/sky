import { airframe } from './camera.js';
import { wingSky } from './exposure.js';
import { SPAN, HINGE, INNER, OUTER, SWEEP, SLAT_SWEEP, STRIDE, wingPaths, wingGeometry, wingPose } from './wing.js';

// Positive z is forward. The lens, orientation and aspect are the very
// ones that drew the sky. Project the aircraft independently of the
// temporal mean, whose rays follow the clouds as they pass the window.
const wingVertex = `#version 300 es
precision highp float;
layout(location = 0) in vec3 at;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 panel;
layout(location = 3) in vec4 joint;
uniform mat3 uBody;
uniform vec2 uLens;
uniform float uSide, uBend;
uniform vec4 uPath[19];
uniform vec3 uEye;
uniform float uFlap;
out float vStation;
out vec3 vPoint, vNormal;
out vec2 vPanel;
// Turn about a swept hinge and slide along its perpendicular.
// d and y are measured from the local pivot, before the wing bends.
void movePart(inout vec3 p, inout vec3 n, vec3 track, vec3 axis, vec4 path) {
  float y = p.y - axis.x, d = (p.z - axis.y) * track.z;
  p += track * (-path.y * d - path.x * y - path.z * axis.z);
  p.y += path.x * d - path.y * y - path.w * axis.z;
  float along = dot(n, track), vertical = n.y;
  n += track * (-path.y * along - path.x * vertical);
  n.y += path.x * along - path.y * vertical;
}
void main() {
  vec3 p = at, n = normal;
  vStation = -at.x;
  int part = int(joint.w);
  if (part > 0) {
    vec3 track = vec3(0.0, 0.0, 1.0);
    if (part == 1 || part == 5 || part == 9 || part == 11 || part == 14 || part == 16) track = vec3(-${Math.sin(SWEEP)}, 0.0, ${Math.cos(SWEEP)});
    if (part == 7 || part == 8) track = vec3(-${Math.sin(SLAT_SWEEP)}, 0.0, ${Math.cos(SLAT_SWEEP)});
    if (part == 3) {
      // A low hinge carries the short aft flap on the main panel.
      vec3 pivot = joint.xyz - vec3(0.87, 1.232, 0.0) * joint.z;
      movePart(p, n, track, pivot, uPath[3]);
      part = 2;
    }
    vec3 axis = joint.xyz;
    if (part == 7 || part == 8) {
      // Seal at takeoff. The extra stroke on approach opens a slot.
      float width = part == 7 ? 0.735 : 0.613;
      float curve = 0.13 * joint.z + 0.02 * width;
      vec4 slat = uPath[part];
      axis.z = width;
      movePart(p, n, track, axis, vec4(slat.xyz, 0.0));
      p.y -= uFlap * (joint.z - curve * (1.0 - uFlap)) + slat.w * joint.z;
    } else {
      movePart(p, n, track, axis, uPath[part]);
    }
  }
  float span = -p.x / ${SPAN.toFixed(2)};

  n.x += n.y * 2.0 * span * uBend / ${SPAN.toFixed(2)};
  p.y += span * span * uBend;
  p.x *= -uSide;
  n.x *= -uSide;
  p -= uEye;
  vPoint = p;
  vNormal = normalize(n);
  vPanel = panel;
  vec3 eye = uBody * p;
  const float a = 0.08, b = 80.0;
  gl_Position = vec4(eye.xy * uLens, ((b + a) * eye.z - 2.0 * a * b) / (b - a), eye.z);
}`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function bodyCamera(v, cam, sun) {
  const axes = airframe(v);
  const body = axes.flatMap(axis => [0, 3, 6].map(i => dot(axis, cam.subarray(i, i + 3))));
  return { body, light: axes.map(axis => dot(axis, sun)), up: axes.map(axis => axis[1]) };
}

function makeSeat(gl, bind, wing, pane) {
  const locations = (prog, names) => Object.fromEntries(names.map(n => [n, gl.getUniformLocation(prog, 'u' + n)]));
  const w = locations(wing, ['Body', 'Lens', 'Side', 'Flap', 'Bend', 'Light', 'Up', 'Sun', 'Time', 'Stops', 'Rain', 'Sheet', 'Plan', 'Path[0]', 'Eye', 'Picture', 'Ranges', 'Frame']);
  const p = locations(pane, ['Size', 'Tan', 'Sun', 'Side', 'Pane', 'Body', 'Rain', 'Picture', 'Wing', 'Frame']);
  gl.useProgram(wing);
  gl.uniform4f(w.Plan, SPAN, HINGE, INNER, OUTER);
  gl.uniform1i(w.Picture, 6);
  gl.uniform1i(w.Frame, 7);
  gl.uniform1i(w.Ranges, 8);
  gl.useProgram(pane);
  gl.uniform1i(p.Picture, 6);
  gl.uniform1i(p.Frame, 7);
  gl.uniform1i(p.Wing, 8);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const { vertices, indices } = wingGeometry();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  let offset = 0;
  for (const [i, size] of [3, 3, 2, 4].entries()) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
    offset += size;
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const [maxWidth, maxHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const buffer = (x, y, z) => {
    const target = gl.createFramebuffer(), textures = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    function attach(depth) {
      const tex = gl.createTexture();
      textures.push(tex);
      bind(8, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, depth ? gl.DEPTH_COMPONENT32F : gl.RGBA8, x, y);
      const filter = depth ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return tex;
    }
    const colour = attach(false);
    if (z) attach(true);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete cabin framebuffer');
    return { x, y, colour, target, release() {
      gl.deleteFramebuffer(target);
      for (const tex of textures) gl.deleteTexture(tex);
    } };
  };
  let plane, scene;
  const clear = () => {
    if (!scene) return;
    scene.release();
    plane.release();
    scene = plane = null;
  };
  // Four samples per pixel up to 1080p. Above that use the native grid.
  // No canvas readback. Reuse both targets until resized or switched off.
  function target(x, y) {
    if (!scene || scene.x !== x || scene.y !== y) {
      clear();
      const fits = 2 * x <= Math.min(limit, maxWidth) && 2 * y <= Math.min(limit, maxHeight);
      const scale = fits && x * y <= 2073600 ? 2 : 1;
      plane = buffer(x * scale, y * scale, true);
      scene = buffer(x, y, false);
      gl.activeTexture(gl.TEXTURE0);
    }
    return scene.target;
  }
  function draw(v, cam, state, sunSeen, stops, picture, frame, rain) {
    const { x, y } = scene, lens = Math.tan(v.fov / 2);
    const { body, light, up } = bodyCamera(v, cam, state.sun);
    const pose = wingPose(state);
    gl.bindFramebuffer(gl.FRAMEBUFFER, plane.target);
    gl.viewport(0, 0, plane.x, plane.y);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(wing);
    bind(6, picture.colour);
    bind(7, frame.colour);
    bind(8, picture.aux);
    gl.uniformMatrix3fv(w.Body, false, body);
    gl.uniform2f(w.Lens, y / (x * lens), 1 / lens);
    gl.uniform1f(w.Side, state.seat);
    gl.uniform1f(w.Flap, pose.flap);
    gl.uniform4fv(w['Path[0]'], wingPaths(pose));
    if (state.wingEye) gl.uniform3fv(w.Eye, state.wingEye);
    else if (state.overWing) gl.uniform3f(w.Eye, -0.12 * state.seat, -0.36, 5.35);
    else gl.uniform3f(w.Eye, 0, 0, 0);
    gl.uniform1f(w.Bend, pose.bend);
    gl.uniform3fv(w.Light, light);
    gl.uniform3fv(w.Up, up);
    gl.uniform3fv(w.Sun, state.sun);
    gl.uniform1f(w.Time, state.flown);
    gl.uniform1f(w.Stops, stops);
    gl.uniform1f(w.Rain, rain);
    gl.uniform3f(w.Sheet, ...wingSky(stops), v.look);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
    gl.depthFunc(gl.ALWAYS);
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, x, y);
    gl.useProgram(pane);
    bind(6, scene.colour);
    bind(8, plane.colour);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(p.Size, x, y);
    gl.uniform1f(p.Tan, lens);
    gl.uniform3fv(p.Sun, sunSeen);
    gl.uniform1f(p.Side, state.seat);
    gl.uniform1f(p.Rain, rain);
    gl.uniform1f(p.Pane, state.pane ? 1 : 0);
    gl.uniformMatrix3fv(p.Body, false, body);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Leave the wing on unit 8 for the dazzle. The outward normal
    // of the selected window is the first column, signed by side.
    return body.slice(0, 3).map(x => x * state.seat);
  }
  return { target, draw, clear };
}

export { wingVertex, bodyCamera, makeSeat };
