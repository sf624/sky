// Freeze a still and the extinction used by its low clouds in the same tab.
// Keep references to the page's programs. Only after the still, link a new
// output to the very same field and copy the active uniforms by name.
import fs from 'node:fs';
import path from 'node:path';
import { RATE, HEIGHT, RANGE } from './cloud-mc.mjs';

// Exposure held at the metered value after 56 frames on 0942453.
const views = {
  wall: 'alt=3&at=36.3,58.9&yaw=90&pitch=4&expo=-1.363',
  north: 'alt=2.2&at=40.3,56.0&yaw=0&pitch=-5&expo=-1.096',
  south: 'alt=2.2&at=40.3,61.7&yaw=180&pitch=-5&expo=-1.062',
};

// The light pass (stage 0) has its own program. Take the uniforms
// from the frame (stage 1), or the single program on older pages.
// This function also runs in the tab, so it must be self-contained.
export function isCloudFrame(src) {
  const stage = /^#define CLOUD_STAGE (\S+)/m.exec(src);
  return /^#define CLOUD_PASS\b/m.test(src) && !/^#define CELLS\b/m.test(src) && (!stage || stage[1] === '1.0');
}

const record = `(() => {
  const isCloudFrame = ${isCloudFrame.toString()};
  const programs = [], proto = WebGL2RenderingContext.prototype, link = proto.linkProgram;
  proto.linkProgram = function(p) { programs.push([this, p]); return link.call(this, p); };
  window.cloudProgram = () => {
    const matches = [];
    for (const [gl, p] of programs) {
      if (!gl.isProgram(p)) continue;
      const shaders = gl.getAttachedShaders(p);
      const of = type => shaders.find(s => gl.getShaderParameter(s, gl.SHADER_TYPE) === type);
      const src = gl.getShaderSource(of(gl.FRAGMENT_SHADER));
      if (isCloudFrame(src)) {
        matches.push([gl, p, of(gl.VERTEX_SHADER), src]);
      }
    }
    if (matches.length !== 1) throw Error('Expected one low cloud frame program, found ' + matches.length);
    return matches[0];
  };
})();`;

function sample(size, pad) {
  return `(() => {
    const [gl, cloud, vertex, src] = window.cloudProgram();
    const marker = '#elif defined(TOPS_MAP)';
    if (src.split(marker).length !== 2) throw Error('Expected one TOPS_MAP branch');
    const shader = gl.createShader(gl.FRAGMENT_SHADER), program = gl.createProgram();
    gl.shaderSource(shader, src.replace('#define CLOUD_PASS', '#define CLOUD_GRID').replace(marker, \`
#elif defined(CLOUD_GRID)
uniform float uSlice;
void main() {
  vec2 d = (gl_FragCoord.xy - vec2(${pad}., ${size / 2}.)) / ${RATE}.;
  vec2 p = d.x * normalize(uCam[2].xz) - d.y * normalize(uCam[0].xz);
  float y = (uSlice + 0.5) / ${RATE}. - uAlt;
  outColor = vec4(cloudDensity(vec3(p.x, y, p.y), -1., true) / ${RANGE}.);
}
#elif defined(TOPS_MAP)\`));
    gl.compileShader(shader);
    gl.attachShader(program, vertex);
    gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getShaderInfoLog(shader) || gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const read = name => {
      const loc = gl.getUniformLocation(cloud, name);
      if (!loc) throw Error('Missing cloud uniform ' + name);
      return gl.getUniform(cloud, loc);
    };
    const loc = name => gl.getUniformLocation(program, name);
    const setters = new Map([[gl.FLOAT, 'uniform1f'], [gl.FLOAT_VEC2, 'uniform2fv'], [gl.FLOAT_VEC4, 'uniform4fv'],
      [gl.SAMPLER_2D, 'uniform1i'], [gl.SAMPLER_3D, 'uniform1i']]);
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const {name, type, size} = gl.getActiveUniform(program, i);
      if (name === 'uSlice') continue;
      if (name === 'uCam') gl.uniformMatrix3fv(loc(name), false, read(name));
      else if (setters.has(type) && size === 1) gl[setters.get(type)](loc(name), read(name));
      else throw Error('Unsupported grid uniform ' + name);
    }
    const n = ${size}, T = gl.TEXTURE_2D, tex = gl.createTexture(), was = gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.bindTexture(T, tex);
    gl.texStorage2D(T, 1, gl.RGBA8, n, n);
    gl.bindTexture(T, was);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T, tex, 0);
    gl.viewport(0, 0, n, n);
    gl.disable(gl.DITHER);
    const pixels = new Uint8Array(n * n * 4), rows = [];
    for (let y = 0; y < ${HEIGHT}; y++) {
      gl.uniform1f(loc('uSlice'), y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const bytes = pixels.filter((_, i) => !(i % 4));
      let row = '';
      for (let i = 0; i < bytes.length; i += 16384) row += String.fromCharCode(...bytes.subarray(i, i + 16384));
      rows.push(btoa(row));
    }
    const camera = {cam: [...read('uCam')], sun: [...read('uLight')], tan: read('uTan'), alt: read('uAlt')};
    if (gl.getError() || gl.isContextLost()) throw Error('Reading cloud extinction failed');
    return { ...camera, rows };
  })()`;
}

// Camera columns are right, up, forward. The grid is level (these views
// have no bank), so the path tracer only needs the camera's pitch.
export function frame({ cam, sun, tan, alt }, pad) {
  const len = Math.hypot(cam[6], cam[8]);
  if (cam[1] !== 0 || !len || !(tan > 0)) throw Error('Expected a level horizon');
  const light = [(sun[0] * cam[6] + sun[2] * cam[8]) / len, sun[1], -sun[0] * cam[0] - sun[2] * cam[2]];
  const size = 8 * RATE + 2 * pad;
  return { size, eye: [pad, alt * RATE, size / 2], light, pitch: Math.asin(cam[7]), tan };
}

export async function capture(session, page, out, view, padding) {
  if (!Object.hasOwn(views, view)) throw Error('Expected --view wall, north or south');
  if (![0, 1, 2].includes(padding)) throw Error('Expected --pad 0, 1 or 2 (km)');
  // A failed second capture must never pair a new still with an older grid.
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out);
  const q = `date=172&time=15&${views[view]}&cloud=0.5&speed=0&quality=max`;
  const tab = await session.open(page, q, { w: 1280, h: 720, script: record });
  try {
    await tab.step(56, 33);
    const pad = padding * RATE;
    await tab.shot(path.join(out, 'page.png'));
    const { rows, ...camera } = await tab.eval(sample(8 * RATE + 2 * pad, pad));
    if (tab.errors.length) throw Error(tab.errors.join('\n'));
    const geometry = frame(camera, pad);
    const grid = Buffer.concat(rows.map(row => Buffer.from(row, 'base64')));
    if (!grid.some(Boolean) || grid.length !== HEIGHT * geometry.size ** 2) throw Error('Missing grid data');
    fs.writeFileSync(path.join(out, 'grid.bin'), grid);
    fs.writeFileSync(path.join(out, 'camera.json'), JSON.stringify({ q, ...geometry }, null, 2) + '\n');
    console.log(`${view}: ${out}`);
  } finally {
    await tab.close();
  }
}
