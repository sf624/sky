import { FOV, RAD, AIR_LOOK } from './constants.js';
import { state } from './state.js';
import { cupolaFov } from './cupola.js';

  // ---------- Drawing ----------
  // Camera basis as a column-major mat3: right, up, forward.
  const basis = (yaw, pitch) => {
    const f = [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    return [...r, ...u, ...f];
  };
  const camera = (yaw, pitch) => new Float32Array(basis(yaw, pitch));
  // The camera of a view from the aircraft (see view() below): the eye's
  // direction within the aircraft (yaw - heading, pitch), turned by the
  // aircraft's attitude: its heading, its climb (the nose up) and then its
  // bank (the right wing down, about the nose). Level, it is
  // camera(yaw, pitch) itself, to the last bit.
  // The aircraft's own axes: right (the right wing), up and forward (the
  // nose), for its heading, climb and bank.
  const airframe = v => {
    const a = basis(v.heading, v.climb);
    const cb = Math.cos(v.bank), sb = Math.sin(v.bank);
    const R = [0, 1, 2].map(i => a[i] * cb - a[3 + i] * sb), U = [0, 1, 2].map(i => a[3 + i] * cb + a[i] * sb);
    return [R, U, a.slice(6, 9)];
  };
  const cameraOf = v => {
    if (!v.bank && !v.climb) return camera(v.yaw, v.pitch);
    const [R, U, N] = airframe(v), e = basis(v.yaw - v.heading, v.pitch);
    const m = new Float32Array(9);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < 3; i++) m[3 * c + i] = R[i] * e[3 * c] + U[i] * e[3 * c + 1] + N[i] * e[3 * c + 2];
    }
    return m;
  };
  // The closer row frames the control surfaces with a narrower
  // lens. Dragging, the HUD, the wing and the sky must all agree.
  const fieldOfView = () => state.cupola ? cupolaFov(state.pitch, window.innerWidth / window.innerHeight)
    : state.seat && state.overWing ? 34 * RAD : FOV;
  const view = () => ({ yaw: state.yaw, pitch: state.pitch, heading: state.heading, climb: state.climb, bank: state.bank,
    fov: fieldOfView(), alt: state.alt, cloud: state.cloud, look: AIR_LOOK });
export { airframe, cameraOf, view, fieldOfView };
