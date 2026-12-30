import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { SPAN, INNER, OUTER, HINGE, TRACKS, STRIDE, NOSE, SWEEP, SLAT_SWEEP, SWEPT, PATH_COUNT, flapPath, wingPaths, section, skin, wingGeometry, wingPose, selectFlaps } from '../../js/wing.js';
import { bodyCamera, wingVertex } from '../../js/seat.js';
import { cameraOf, fieldOfView } from '../../js/camera.js';
import { state } from '../../js/state.js';

const geometry = wingGeometry();
const close = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, a + ' against ' + b);

test('both shader stages have one slot for every rigid path', () => {
  const fragment = readFileSync(new URL('../../glsl/wing.glsl', import.meta.url), 'utf8');
  const paths = wingPaths({ flap: 1, landing: 1, brake: 1 });
  assert.equal(paths.length, 4 * PATH_COUNT);
  for (const shader of [wingVertex, fragment]) assert.ok(shader.includes(`uniform vec4 uPath[${PATH_COUNT}];`));
  const { vertices: v } = geometry;
  for (let i = 11; i < v.length; i += STRIDE) assert.ok(v[i] >= 0 && v[i] < PATH_COUNT);
});

test('the tapered wing has thickness, sweep and a continuous flap in the clean configuration', () => {
  let aft = Infinity, chord = Infinity;
  for (let i = 0; i <= 100; i++) {
    const s = SPAN * i / 100, front = section(s, 0), rear = section(s, 1);
    assert.ok(rear[2] < aft);
    aft = rear[2];
    assert.ok(front[2] > rear[2] && front[2] - rear[2] < chord);
    chord = front[2] - rear[2];
    assert.ok(section(s, HINGE)[1] > section(s, HINGE, -1)[1]);
  }
  assert.ok(section(0, 0)[1] < 0 && section(SPAN, 0)[1] > 0);
  const { vertices, indices } = geometry;
  const count = vertices.length / STRIDE;
  assert.ok(Number.isInteger(count) && count < 65536);
  assert.equal(indices.length % 3, 0);
  assert.ok(indices.every(i => i < count));
  assert.ok(vertices.every(Number.isFinite));
  const joint = [], edge = [];
  for (let i = 0; i < vertices.length; i += STRIDE) {
    close(Math.hypot(...vertices.subarray(i + 3, i + 6)), 1);
    if (vertices[i + 7] !== 1) continue;
    assert.equal(vertices[i + 11], 1);
    if (Math.abs(vertices[i + 6] - HINGE) < 1e-6) joint.push(-vertices[i]);
    if (vertices[i + 6] === 1) edge.push(-vertices[i]);
  }
  close(Math.min(...joint), INNER, 0.003);
  close(Math.max(...joint), OUTER, 0.003);
  close(Math.min(...edge), 6.54, 0.003);
  close(Math.max(...edge), 15.51, 0.003);
});

test('the rear seat sees the tip at the same angle on both sides even in a climbing turn', () => {
  assert.equal(state.seat, 0);
  const target = 85 * Math.PI / 180;
  for (const heading of [-2.88, -1, 0, 3.0]) {
    for (const side of [-1, 1]) {
      const v = { climb: 0.11, bank: -0.42, heading, yaw: heading + side * target, pitch: 0 };
      const { body, light, up } = bodyCamera(v, cameraOf(v), [0, 1, 0]);
      assert.deepEqual(light, up);
      close(body[0], Math.cos(target));
      close(body[1], 0);
      close(body[2], Math.sin(target) * side);
      close(body[4], 1);
      assert.ok(body[2] * side > 0.98);
    }
  }
});

test('retraction is smooth in either direction and the shape does not depend on past draws', () => {
  const v = { bank: 0, speed: 490, flown: 32 };
  let last = 1;
  for (let alt = 0.3; alt < 2.5; alt += 0.01) {
    const { flap } = wingPose({ ...v, alt });
    assert.ok(flap >= 0 && flap <= 1 && flap <= last && last - flap < 0.035);
    last = flap;
  }
  assert.equal(last, 0);
  assert.equal(wingPose({ ...v, alt: 0.7 }).flap, 1);
  assert.equal(wingPose({ ...v, alt: 0.7, speed: 900 }).flap, 0);
  const at = wingPose({ ...v, alt: 1.6 });
  assert.ok(wingPose({ ...v, alt: 1.6, bank: 0.9 }).bend > at.bend);
  assert.deepEqual(wingPose({ ...v, alt: 1.6 }), at);
});

test('both skins meet at the edges and every triangle belongs to a single material', () => {
  for (const station of [0, INNER, OUTER, SPAN]) {
    for (const chord of [0, 1]) close(section(station, chord)[1], section(station, chord, -1)[1]);
  }
  const { vertices, indices } = geometry;
  const id = i => vertices[STRIDE * indices[i] + 7];
  const parts = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    assert.equal(id(i), id(i + 1));
    assert.equal(id(i), id(i + 2));
    parts.add(id(i));
  }
  assert.deepEqual([...parts].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));
});

test('pausing at any stage of retraction keeps the deflection and the tip load', () => {
  for (const speed of [50, 250, 500, 620, 690, 900]) {
    for (const alt of [0.3, 1.7, 3, 11]) {
      const moving = { speed, alt, bank: -0.76, flown: 31.05 };
      const stopped = { ...moving, speed: 0, lastSpeed: speed };
      assert.deepEqual(wingPose(moving), wingPose(stopped));
    }
  }
});

test('the sun moves in camera axes with the same rotation as the wing', () => {
  const sun = [-0.36, 0.8, 0.48];
  for (const bank of [-Math.PI / 3, 0, 0.025, Math.PI / 3]) {
    for (const pitch of [-Math.PI / 2, -0.24, 0, Math.PI / 2]) {
      const v = { bank, pitch, heading: -1.92, yaw: 1.34, climb: -0.31 };
      const cam = cameraOf(v), { body, light } = bodyCamera(v, cam, sun);
      for (let i = 0; i < 3; i++) {
        close(light.reduce((s, c, j) => s + c * body[3 * j + i], 0),
          sun.reduce((s, c, j) => s + c * cam[3 * i + j], 0));
      }
    }
  }
});

test('the reference plane has a six degree dihedral before the wing takes the load', () => {
  const chord = s => section(s, 0)[2] - section(s, 1)[2];
  const quarter = s => section(s, 0.25, 0);
  const datum = s => quarter(s)[1] - 0.01125 * chord(s); // remove the camber
  close(SPAN, 21.35);
  // Chords in the plan view, including the changes of sweep at
  // each side of the inboard aileron.
  for (const [s, metres] of [[0, 10.18], [5, 7.36], [9, 5.89], [15, 3.96], [20, 2.6], [SPAN, 1.80]]) {
    close(chord(s), metres, 0.05);
  }
  for (const [s, metres] of [[INNER, 0.87], [OUTER, 0.39]]) {
    close(skin(s, HINGE)[2] - section(s, 1)[2], metres, 0.02);
  }
  for (const s of [INNER, ...TRACKS, OUTER, SPAN - 0.38, SPAN]) {
    close(datum(s) - datum(0), s * Math.tan(6 * Math.PI / 180));
  }
  const sweep = Math.atan((quarter(INNER)[2] - quarter(OUTER)[2]) / (OUTER - INNER));
  close(sweep * 180 / Math.PI, 31.3, 0.6);
});

test('cruise flex is modest and added only once across the span', () => {
  const v = { alt: 11, speed: 850, bank: 0, flown: 0 };
  const { bend } = wingPose(v);
  close(bend, 1.20);
  close(wingPose({ ...v, alt: 3 }).bend, bend);
  close(wingPose({ ...v, speed: 0, lastSpeed: 0 }).bend, 0);
  for (let i = 0; i < 600; i++) {
    assert.ok(Math.abs(wingPose({ ...v, flown: i / 30 }).bend - bend) < 0.038);
  }
  for (const [u, min, max] of [[0, 0.29, 0.38], [0.25, 0.33, 0.42], [1, 0.14, 0.23]]) {
    const y = r => section(SPAN * r, u)[1] + bend * r * r;
    const rise = 0.5 * (y(0) + y(1)) - y(0.5);
    assert.ok(rise > min && rise < max, 'departure from a straight line in metres: ' + rise);
  }
});

test('the leading half of the outer flap stays under the spoiler until approach', () => {
  const { vertices } = geometry;
  const starts = [];
  for (let i = 0; i < vertices.length; i += STRIDE) {
    if (vertices[i + 7] !== 1 || Math.abs(vertices[i + 6] - NOSE) > 1e-6) continue;
    const s = -vertices[i], overlap = vertices[i + 10];
    close(vertices[i + 2], vertices[i + 9]);
    close(vertices[i + 1], vertices[i + 8]);
    assert.ok(overlap > 0.41 && overlap < 0.70);
    starts.push(s);
    for (let f = 0; f <= 20; f++) {
      const travel = flapPath(f / 20, 0).panel[2] * overlap / Math.cos(SWEEP);
      assert.ok(overlap - travel > 0.06, 'the nose is still ahead of the rear lip');
    }
  }
  assert.ok(starts.length > 25);
  close(flapPath(1, 0).panel[2] / Math.cos(SWEEP), 0.85);
  assert.ok(flapPath(1, 1).panel[2] / Math.cos(SWEEP) > 1);
});

test('the slat lips stay sealed through takeoff and clear the thinner nose on approach', () => {
  const { vertices: v } = geometry;
  const lip = [], fixed = [];
  for (let i = 0; i < v.length; i += STRIDE) {
    if (v[i + 7] === 14 && v[i + 1] === v[i + 8] && v[i + 2] === v[i + 9]) lip.push(i);
    if (v[i + 7] === 2 && v[i + 4] > 0 && v[i + 6] < 0.5) fixed.push(i);
  }
  // Interpolate along the track on the fixed leading edge. At its
  // pivot the lip translates without any rotation about itself.
  const c = Math.cos(SLAT_SWEEP), s = Math.sin(SLAT_SWEEP);
  for (const station of [2, 6.5, 9, 13, 16, 20.5]) {
    const i = lip.find(j => Math.abs(v[j] + station) < 0.16);
    assert.ok(i !== undefined);
    const track = fixed.filter(j => Math.abs(c * (v[j] - v[i]) + s * (v[j + 2] - v[i + 2])) < 0.0003)
      .map(j => [s * (v[i] - v[j]) + c * (v[j + 2] - v[i + 2]), v[j + 1]])
      .sort(([a], [b]) => a - b);
    const part = v[i + 11], width = part === 7 ? 0.735 : 0.613;
    for (const landing of [0, 0.25, 0.5, 0.75]) {
      const path = wingPaths({ flap: 1, landing, brake: 0 });
      const d = -width * path[part * 4 + 2];
      const k = track.findIndex(([z]) => z >= d);
      assert.ok(k > 0);
      const [x0, y0] = track[k - 1], [x1, y1] = track[k];
      const roof = y0 + (y1 - y0) * (d - x0) / (x1 - x0);
      const gap = v[i + 1] - v[i + 10] * (1 + path[part * 4 + 3]) - roof;
      if (landing === 0) close(gap, 0, 0.001);
      else assert.ok(gap > 0.004, 'slot at ' + station + ' m: ' + gap);
    }
  }
});

test('a second slot opens only on the inner flap and only for landing', () => {
  const v = { alt: 0.3, bank: 0, speed: 300, flown: 12 };
  const angles = pose => {
    const paths = wingPaths(pose);
    return Array.from({ length: paths.length / 4 }, (_, i) => Math.asin(paths[4 * i]) * 180 / Math.PI);
  };
  const takeoff = wingPose({ ...v, climb: 0.1 });
  const approach = wingPose({ ...v, climb: -0.06 });
  assert.deepEqual(takeoff, wingPose({ ...v, flaps: 'takeoff' }));
  assert.deepEqual(approach, wingPose({ ...v, flaps: 'landing' }));
  const lift = angles(takeoff);
  close(lift[1], 15);
  close(lift[2], 15);
  close(lift[3], 0);
  for (const landing of [0.25, 0.5, 0.7]) close(angles({ ...approach, landing })[3], 0);
  close(angles({ ...approach, landing: 0.85 })[3], 12.25);
  const down = angles(approach);
  close(down[1], 43);
  close(down[2], 36);
  close(down[2] + down[3], 60.5);
  close(down[7], -38);
  close(down[8], -30);
  assert.ok(down[4] > 0 && down[4] < down[2]);
  close(down[5], 0);
  close(down[6], 0);
  assert.ok(angles(wingPose({ ...v, flaps: 'up' })).every(x => x === 0));
  const ground = wingPose({ ...v, flaps: 'ground' });
  close(ground.bend, 0);
  for (const [part, a] of angles(ground).entries()) close(a, part === 5 || part === 6 ? -60 : down[part]);
});

test('the spoilers lift last on touchdown and fold away first on retraction', () => {
  const v = { alt: 0.65, bank: 0, speed: 300, flown: 50, flaps: 'up' };
  function check(t, extension, slot, lift) {
    v.flown = 50 + t;
    const { flap, landing, brake } = wingPose(v);
    close(flap, extension);
    close(landing, slot);
    close(brake, lift);
  }
  selectFlaps(v, 'ground');
  check(0, 0, 0, 0);
  check(9.5, 0.5, 0, 0);
  check(19, 1, 0, 0);
  check(24, 1, 0.5, 0);
  check(29, 1, 1, 0);
  check(29.55, 1, 1, 0.5);
  check(31, 1, 1, 1);
  selectFlaps(v, 'up');
  check(31.55, 1, 1, 0.5);
  check(37.1, 1, 0.5, 0);
  check(51.6, 0.5, 0, 0);
  check(62, 0, 0, 0);
});

test('a new command starts at the current position, even after a pause', () => {
  const v = { alt: 0.65, bank: 0, speed: 300, lastSpeed: 300, flown: 5, flaps: 'landing' };
  selectFlaps(v, 'ground');
  v.flown += 0.4;
  const part = wingPose(v);
  assert.ok(part.brake > 0 && part.brake < 1);
  v.speed = 0;
  assert.deepEqual(wingPose(v), part);
  v.speed = 300;
  selectFlaps(v, 'takeoff');
  assert.deepEqual(wingPose(v), part);
  v.flown += 1;
  const next = wingPose(v);
  assert.equal(next.brake, 0);
  assert.ok(next.landing > 0 && next.landing < 1 && next.flap === 1);
  v.speed = 0;
  selectFlaps(v, 'up');
  close(wingPose(v).flap, 0);
  selectFlaps(v, 'ground');
  close(wingPose(v).brake, 1);
  selectFlaps(v, 'auto');
  close(wingPose(v).brake, 0);
  close(wingPose(v).landing, 0);
});

test('four outer and two inner spoilers pivot separately above the flap tracks', () => {
  const { vertices, indices } = geometry;
  // Connected patches, counting only the painted top faces. A
  // painted line on a single unbroken sheet would count once.
  const patches = kind => {
    const start = new Set(), next = new Set();
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i];
      if (vertices[STRIDE * a + 7] !== kind) continue;
      if (!next.has(a)) start.add(a);
      for (let j = i; j < i + 3; j++) next.add(indices[j]);
    }
    return [...start].map(i => vertices[i * STRIDE + 11]);
  };
  assert.deepEqual(patches(16), [6, 6, 5, 5, 5, 5]);
  assert.deepEqual(patches(14), [8, 8, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7]);
  assert.deepEqual(patches(6), [0, 13, 3, 0, 19, 1, 0, 19, 1]);
  const links = new Set();
  for (let i = 0; i < indices.length; i += 3) {
    const a = STRIDE * indices[i], b = STRIDE * indices[i + 2];
    if (![7, 18].includes(vertices[a + 7])) continue;
    links.add([vertices[a + 11], vertices[b + 11]].sort().join('-'));
  }
  // Slat and spoiler struts have a moving end. Flap links have
  // their own rigid paths. Check their common pins below.
  for (const pair of ['0-5', '0-6', '0-7', '0-8']) assert.ok(links.has(pair), pair);
});

test('the jacks and hinges stay below the stowed spoiler skins', () => {
  const { vertices: v } = geometry;
  const parts = new Set();
  for (let i = 0; i < v.length; i += STRIDE) {
    const kind = v[i + 7], part = v[i + 11];
    if (![7, 18].includes(kind) || ![5, 6].includes(part)) continue;
    const s = -v[i], front = section(s, 0)[2];
    const u = (front - v[i + 2]) / (front - section(s, 1)[2]);
    assert.ok(v[i + 1] < section(s, u)[1], 'fitting above the panel at ' + s);
    parts.add(part);
  }
  assert.deepEqual([...parts].sort(), [5, 6]);
});

test('the forward links raise the flap noses towards the lip before opening the slot', () => {
  for (const inner of [true, false]) {
    const drop = (flap, landing) => flapPath(flap, landing, inner).panel[3];
    close(drop(0, 0), 0);
    // More than 7% of the hidden chord exposes a line of sky
    // from the over-wing seat while the plan still shows overlap.
    assert.ok(drop(1, 0) > 0 && drop(1, 0) < 0.07);
    assert.ok(drop(0.75, 0) > drop(1, 0));
    assert.ok(drop(1, 1) > drop(0.75, 0));
  }
});
test('changing rows changes the lens only while there is a seat', () => {
  const initial = { seat: state.seat, overWing: state.overWing };
  try {
    const wide = fieldOfView();
    state.overWing = true;
    close(fieldOfView(), wide);
    for (const side of [-1, 1]) {
      state.seat = side;
      close(fieldOfView() * 180 / Math.PI, 34);
    }
    state.overWing = false;
    close(fieldOfView(), wide);
  } finally {
    Object.assign(state, initial);
  }
});

test('each track fairing follows the lower skin without breaking through the upper skin', () => {
  const { vertices } = geometry;
  let attached = false;
  const ends = [];
  for (let i = 0; i < vertices.length; i += STRIDE) {
    if (vertices[i + 7] !== 6) continue;
    const s = -vertices[i], y = vertices[i + 1], z = vertices[i + 2], t = vertices[i + 6];
    const front = section(s, 0)[2], u = (front - z) / (front - section(s, 1)[2]);
    if (u <= 1) {
      assert.ok(y < section(s, u)[1]);
      if (Math.abs(y - section(s, u, -1)[1]) < 0.008) attached = true;
    }
    if (t === 1 && vertices[i - STRIDE + 6] < 1) {
      assert.ok(attached && u > 1);
      attached = false;
      ends.push(s);
    }
  }
  assert.equal(ends.length, 3);
  assert.ok(ends[0] < INNER);
  assert.equal(TRACKS.length, 2);
  for (const [i, s] of TRACKS.entries()) {
    assert.ok(s > INNER && s < OUTER);
    close(ends[i + 1], s, 0.01);
  }
});

test('each track tapers to a rounded box section behind the trailing edge', () => {
  const { vertices: v } = geometry;
  for (const station of [3.8, ...TRACKS]) {
    const rim = [];
    let nearest = Infinity;
    for (let i = 0; i < v.length; i += STRIDE) {
      if (v[i + 7] !== 6 || Math.abs(v[i] + station) > 0.23) continue;
      const distance = Math.abs(v[i + 6] - 0.87);
      if (distance > nearest) continue;
      if (distance < nearest) rim.length = 0;
      nearest = distance;
      rim.push([v[i] + station, v[i + 1] - section(-v[i], 1, 0)[1]]);
    }
    const width = Math.max(...rim.map(([x]) => x));
    assert.ok(nearest < 0.03 && width > 0.03 && width < 0.14);
    const ys = rim.map(([, y]) => y);
    const centre = (Math.min(...ys) + Math.max(...ys)) / 2;
    const height = (Math.max(...ys) - Math.min(...ys)) / 2;
    // An ellipse stays inside the unit circle after rescaling.
    // Look for a fillet between a flat side and the top or bottom
    // in all four quadrants, short of a sharp rectangular corner.
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const radius = Math.max(...rim.map(([x, y]) =>
        Math.hypot(Math.max(0, a * x / width), Math.max(0, b * (y - centre) / height))));
      assert.ok(radius > 1.1 && radius < 1.38, 'corner at ' + station + ' m, radius ' + radius);
    }
  }
});

function trackPoint(paths, { at: [x, y, z], axis: [h, w, scale, part] }) {
  const sweep = SWEPT.includes(part) ? SWEEP : 0;
  const c = Math.cos(sweep);
  const move = (index, height, forward) => {
    const [sin, turn, aft, drop] = paths.slice(index * 4, index * 4 + 4);
    const d = c * (z - forward), up = y - height;
    const pull = -turn * d - sin * up - aft * scale;
    x -= Math.sin(sweep) * pull;
    y += sin * d - turn * up - drop * scale;
    z += c * pull;
  };
  if (part === 3) move(3, h - 0.87 * scale, w - 1.232 * scale);
  move(part === 3 ? 2 : part, h, w);
  return [x, y, z];
}

// Intersect a vertical ray with the triangulated mesh after the same
// hinge transforms as in the shader. Only visit this quarter-metre bin.
function surface(paths, include, top = false, fromSide = false) {
  const { vertices: v, indices } = geometry;
  const bins = new Map(), points = new Map();
  const point = i => {
    if (!points.has(i)) {
      const p = trackPoint(paths, { at: v.subarray(i, i + 3), axis: v.subarray(i + 8, i + 12) });
      points.set(i, fromSide ? [p[1], p[0], p[2]] : p);
    }
    return points.get(i);
  };
  for (let j = 0; j < indices.length; j += 3) {
    const i = indices[j] * STRIDE, kind = v[i + 7];
    if (!include(kind, v[i + 10], i)) continue;
    const a = point(i), b = point(indices[j + 1] * STRIDE), c = point(indices[j + 2] * STRIDE);
    const dx = b[0] - a[0], dz = b[2] - a[2], ex = c[0] - a[0], ez = c[2] - a[2];
    const area = dx * ez - dz * ex;
    if (Math.abs(area) < 1e-10) continue;
    const face = { a, dx, dz, ex, ez, area, dy: b[1] - a[1], ey: c[1] - a[1] };
    const lo = Math.floor(4 * Math.min(a[0], b[0], c[0]));
    const hi = Math.floor(4 * Math.max(a[0], b[0], c[0]));
    for (let k = lo; k <= hi; k++) {
      if (!bins.has(k)) bins.set(k, []);
      bins.get(k).push(face);
    }
  }
  return (x, z) => {
    let height = top ? -Infinity : Infinity;
    for (const { a, dx, dz, ex, ez, area, dy, ey } of bins.get(Math.floor(4 * x)) || []) {
      const u = ((x - a[0]) * ez - (z - a[2]) * ex) / area;
      const w = ((z - a[2]) * dx - (x - a[0]) * dz) / area;
      if (u >= 0 && w >= 0 && u + w <= 1) {
        const y = a[1] + u * dy + w * ey;
        height = top ? Math.max(height, y) : Math.min(height, y);
      }
    }
    return height;
  };
}

test('the fairing paint wraps over each tail but leaves the linkage channel open', () => {
  const clean = wingPaths({ flap: 0, landing: 0, brake: 0 });
  const skin = kind => kind === 6;
  const floor = surface(clean, skin), roof = surface(clean, skin, true);
  for (const s of [3.8, ...TRACKS]) {
    const edge = section(s, 1, 0)[2];
    // The top and the keel must be distinct surfaces across the
    // trailing edge, including the strip still under the flap.
    for (const dx of [-0.025, 0, 0.025]) {
      for (const dz of [0.12, 0, -0.12, -0.2]) {
        const x = -s + dx, z = edge + dz;
        assert.ok(roof(x, z) - floor(x, z) > 0.06, `open tail at ${s} m, ${dx}, ${dz}`);
      }
      // A ray from above the linkage must still reach the keel.
      const x = -s + dx, z = edge + 0.43;
      close(roof(x, z), floor(x, z));
    }
  }
});

// Only the fixed lower skin uses paint 2 without a pivot.
const underside = paths => surface(paths, (kind, scale) =>
  (kind === 2 && !scale) || [5, 8, 13].includes(kind));

test('the flap noses and fins stay under the spoiler lips through the takeoff stroke', () => {
  const { vertices: v } = geometry;
  const spoiler = kind => kind === 17;
  const flap = kind => [1, 8, 19].includes(kind);
  const samples = [];
  for (let i = 0; i < v.length; i += STRIDE) {
    const kind = v[i + 7];
    if (spoiler(kind) || flap(kind)) samples.push({
      at: v.subarray(i, i + 3), axis: v.subarray(i + 8, i + 12), kind,
    });
  }
  // The closest pair changes as the flap rolls out. Check vertices
  // against opposing faces in both directions, including the last
  // part of the stroke where the nose used to come through the top.
  const roof = surface(wingPaths({ flap: 0, landing: 0, brake: 0 }), spoiler);
  const checked = new Set();
  for (let i = 0; i <= 22; i++) {
    const paths = wingPaths({ flap: Math.min(i / 20, 1), landing: Math.max(0, i / 20 - 1), brake: 0 });
    const upper = surface(paths, flap, true);
    for (const p of samples) {
      const [x, y, z] = trackPoint(paths, p);
      const gap = spoiler(p.kind) ? y - upper(x, z) : roof(x, z) - y;
      if (!Number.isFinite(gap)) continue;
      assert.ok(gap > 0.002, 'gap ' + gap + ' m at span ' + -x + ', step ' + i);
      checked.add(p.kind);
    }
  }
  assert.deepEqual(checked, new Set([1, 8, 17, 19]));
});

test('the lower panels hide the transverse pipes with flaps stowed', () => {
  const floor = underside(wingPaths({ flap: 0, landing: 0, brake: 0 }));
  const { vertices: v, indices } = geometry;
  let inner = 0, outer = 0;
  // The tubes have rings at their ends only. Check the intervening
  // span as well, leaving room for the slots inside each fairing.
  for (let j = 0; j < indices.length; j += 3) {
    const a = indices[j] * STRIDE, b = indices[j + 2] * STRIDE;
    if (v[a + 7] !== 15) continue;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const at = i => v[a + i] + t * (v[b + i] - v[a + i]);
      const s = -at(0);
      if ([3.8, ...TRACKS].some(x => Math.abs(x - s) < 0.25)) continue;
      assert.ok(floor(-s, at(2)) < at(1), 'exposed pipe at ' + s);
      if (s < INNER) inner++;
      else outer++;
    }
  }
  assert.ok(inner && outer);
});

// Lateral inspection of the two facing ends at a joint, in metres.
function rim(station, part, end) {
  const { vertices: v } = geometry;
  const skin = [];
  for (let i = 0; i < v.length; i += STRIDE) {
    if (v[i + 7] === 6 && v[i + 11] === part && Math.abs(-v[i] - station) < 0.25)
      skin.push({ at: v.subarray(i, i + 3), axis: v.subarray(i + 8, i + 12) });
  }
  assert.ok(skin.length, 'missing cover at ' + station + ' m');
  const z = end(...skin.map(p => p.at[2]));
  const edge = skin.filter(p => Math.abs(p.at[2] - z) < 0.002);
  return {
    top: edge.reduce((a, b) => a.at[1] > b.at[1] ? a : b),
    bottom: edge.reduce((a, b) => a.at[1] < b.at[1] ? a : b),
  };
}

test('the inboard middle cover keeps a square shoulder up to the tail joint', () => {
  const middle = rim(3.8, 13, Math.min), tail = rim(3.8, 3, Math.max);
  close(middle.top.at[2], middle.bottom.at[2], 0.001);
  close(middle.top.at[1], tail.top.at[1], 0.015);
});

test('each outboard front seam has a backing and opens at the top during travel', () => {
  const clean = wingPaths({ flap: 0, landing: 0, brake: 0 });
  for (const station of TRACKS) {
    const nose = rim(station, 0, Math.min), cover = rim(station, 19, Math.max);
    // Look through the stowed seam from both sides and from below.
    const z = (nose.top.at[2] + cover.top.at[2]) / 2;
    const lining = (kind, scale, i) => kind === 3 && scale > 0 &&
      geometry.vertices[i + 11] === 0 && Math.abs(geometry.vertices[i] + station) < 0.25;
    const y = section(station, 1, 0)[1] - 0.075;
    const near = surface(clean, lining, false, true)(y, z);
    const far = surface(clean, lining, true, true)(y, z);
    assert.ok(near < -station - 0.06 && far > -station + 0.06);
    assert.ok(surface(clean, lining)(-station, z) < y);

    // In side projection, compare the opening at the wing and at the keel.
    const opening = paths => {
      const gap = side => nose[side].at[2] - trackPoint(paths, cover[side])[2];
      return gap('top') - gap('bottom');
    };
    assert.ok(Math.abs(opening(clean)) < 0.01);
    assert.ok(opening(wingPaths({ flap: 0.6, landing: 0, brake: 0 })) > 0.03);
    assert.ok(Math.abs(opening(wingPaths({ flap: 1, landing: 1, brake: 0 }))) < 0.01);
  }
});

test('the aft seams turn at the inboard lower corners of both outboard fairings', () => {
  const { vertices: v } = geometry;
  const clean = wingPaths({ flap: 0, landing: 0, brake: 0 });
  const backing = surface(clean, (kind, scale, i) => kind === 3 && scale > 0 && v[i + 11] === 1);
  for (const s of TRACKS) {
    const height = section(s, 1, 0)[1];
    // Positive x faces the fuselage. Measure both lips of the joint
    // on the wall and across the bottom of the stowed mesh.
    const edge = (part, end) => {
      const skin = [];
      for (let i = 0; i < v.length; i += STRIDE) {
        const x = v[i] + s;
        if (v[i + 7] === 6 && v[i + 11] === part && Math.abs(x) < 0.25)
          skin.push([x, height - v[i + 1], v[i + 2]]);
      }
      const z = where => end(...skin.filter(where).map(p => p[2]));
      return {
        top: z(([x, d]) => x > 0.12 && d < 0.08),
        corner: z(([x, d]) => x > 0.12 && d > 0.25),
        centre: z(([x]) => Math.abs(x) < 0.001),
        far: z(([x, d]) => x < -0.12 && d > 0.25),
      };
    };
    const mid = edge(19, Math.min), tail = edge(1, Math.max);
    for (const lip of [mid, tail]) {
      assert.ok(lip.top - lip.corner > 0.03 && lip.top - lip.corner < 0.14);
      assert.ok(lip.centre - lip.corner > 0.06 && lip.far - lip.centre > 0.05);
    }
    // Compare stations on the centreline of the belly. A change in
    // the overall length must leave a long middle shell on both tracks.
    const nose = rim(s, 0, Math.max).bottom.at[2], tip = rim(s, 1, Math.min).bottom.at[2];
    const fraction = z => (nose - z) / (nose - tip);
    const front = fraction(edge(19, Math.max).centre);
    assert.ok(front > 0.22 && front < 0.29);
    assert.ok(fraction(mid.centre) > 0.50 && fraction(mid.centre) < 0.57);
    const gap = mid.centre - tail.centre;
    assert.ok(gap > 0 && gap < 0.025);
    assert.ok(backing(-s, (mid.centre + tail.centre) / 2) < height - 0.2);
  }
});

test('the fairing shoulders stay below both flap elements throughout extension', () => {
  const { vertices: v } = geometry;
  for (const step of [0, 0.2, 0.4, 0.6, 0.85, 0.9, 1, 1.2, 1.34, 1.8, 2]) {
    const paths = wingPaths({ flap: Math.min(step, 1), landing: Math.max(step - 1, 0), brake: 0 });
    const floor = underside(paths);
    const seen = new Set();
    for (let i = 0; i < v.length; i += STRIDE) {
      if (v[i + 7] !== 6) continue;
      const [x, y, z] = trackPoint(paths, { at: v.subarray(i, i + 3), axis: v.subarray(i + 8, i + 12) });
      const gap = floor(x, z) - y;
      assert.ok(gap > 0, 'skin penetration of ' + -gap + ' m at ' + -x + ', step ' + step);
      if (Number.isFinite(gap)) seen.add(v[i + 11]);
    }
    assert.deepEqual(seen, new Set([0, 1, 3, 13, 19]));
  }
});

test('no lid crosses a linkage pocket or closes the facing ends of two fairings', () => {
  const { vertices: v, indices } = geometry;
  // The only surface reaching the centre plane of a pocket is its
  // floor. Check faces spanning that plane as well as vertices on it.
  let track = -1;
  const spans = [3.8, ...TRACKS], checked = [0, 0, 0];
  for (let j = 0; j < indices.length; j += 3) {
    const i = indices[j] * STRIDE;
    if (v[i + 7] === 6 && v[i + 6] === 0) track = spans.findIndex(x => Math.abs(x + v[i]) < 0.04);
    if (track < 0) continue;
    if (![2, 3, 6].includes(v[i + 7])) {
      track = -1;
      continue;
    }
    if (v[i + 6] < 0.12 || v[i + 6] > 0.70) continue;
    const s = spans[track];
    const face = [i, STRIDE * indices[j + 1], STRIDE * indices[j + 2]];
    const offsets = face.map(k => v[k] + s);
    if (Math.max(...offsets) < -0.001 || Math.min(...offsets) > 0.001) continue;
    const high = Math.max(...face.map(k => v[k + 1]));
    assert.ok(section(s, 1, 0)[1] - high > 0.13, 'closed pocket at ' + s + ' m, station ' + v[i + 6]);
    checked[track]++;
  }
  for (const n of checked) assert.ok(n > 40);
});

test('at full extension the middle cover stays with the nose and exposes the aft hinge', () => {
  const { vertices: v } = geometry;
  const pairs = [0, 13, 3].map(part => {
    const edge = [];
    for (let i = 0; i < v.length; i += STRIDE) {
      if (v[i + 7] !== 6 || v[i + 11] !== part || Math.abs(v[i] + 3.8) > 1e-4) continue;
      edge.push({ at: v.slice(i, i + 3), axis: v.slice(i + 8, i + 12) });
    }
    return [edge[0], edge.at(-1)];
  });
  const distance = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2]);
  const slope = (a, b) => Math.atan2(a[1] - b[1], a[2] - b[2]) * 180 / Math.PI;
  for (const step of [0, 1, 2]) {
    const paths = wingPaths({ flap: Math.min(step, 1), landing: Math.max(0, step - 1), brake: 0 });
    const [[, nose], [a, b], [c, d]] = pairs.map(row => row.map(p => trackPoint(paths, p)));
    assert.ok(distance(nose, a) < 0.04);
    if (!step) assert.ok(distance(b, c) < 0.03);
    if (step === 2) {
      assert.ok(distance(b, c) > 0.24);
      assert.ok(distance(a, b) > distance(c, d));
      assert.ok(slope(a, b) > 10 && slope(a, b) < 22);
      assert.ok(slope(c, d) > 37 && slope(c, d) < 49);
    }
  }
});

test('the front pin and fork clear the nose and moving walls of both outer fairings', () => {
  const { vertices: v, indices } = geometry;
  for (const s of TRACKS) {
    // The wall curves around the lower lip and narrows towards the
    // nose. Interpolate the actual inner face at the depth of the pin.
    const faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * STRIDE;
      if (v[a + 7] !== 3 || ![0, 19].includes(v[a + 11]) || !v[a + 10] || Math.abs(v[a] + s) > 0.35) continue;
      faces.push([a, indices[i + 1] * STRIDE, indices[i + 2] * STRIDE]);
    }
    let hits = 0;
    const front = [];
    for (let i = 0; i < v.length; i += STRIDE) {
      const x = Math.abs(v[i] + s), kind = v[i + 7], part = v[i + 11];
      if (x > 0.35) continue;
      // The front bearing is forward of the flap's local origin.
      // The rear lug is free to leave the pocket through the opening.
      if (kind === 7 && (part === 1 || part === 11) && v[i + 2] > v[i + 9]) {
        front.push({ at: v.slice(i, i + 3), axis: v.slice(i + 8, i + 12) });
      }
    }
    assert.ok(front.length && faces.length);
    for (let i = 0; i <= 40; i++) {
      const paths = wingPaths({ flap: Math.min(i / 20, 1), landing: Math.max(i / 20 - 1, 0), brake: 0 });
      const pins = front.map(p => trackPoint(paths, p));
      for (const face of faces) {
        const [a, b, c] = face.map(k => trackPoint(paths, {
          at: v.subarray(k, k + 3), axis: v.subarray(k + 8, k + 12),
        }));
        const dy = b[1] - a[1], dz = b[2] - a[2], ey = c[1] - a[1], ez = c[2] - a[2];
        const area = dy * ez - dz * ey;
        if (Math.abs(area) < 1e-8) continue;
        for (const [x, y, z] of pins) {
          const h = y - a[1], t = z - a[2];
          const u = (h * ez - t * ey) / area, w = (t * dy - h * dz) / area;
          if (u < 0 || w < 0 || u + w > 1) continue;
          const side = s + a[0] + u * (b[0] - a[0]) + w * (c[0] - a[0]);
          assert.ok((x + s) * Math.sign(side) < Math.abs(side), 'side wall at ' + s + ' m, step ' + i);
          hits++;
        }
      }
    }
    assert.ok(hits > 100);
  }
});

test('the flap moves mostly aft at first and links pivot on common bearings throughout the stroke', () => {
  // Each cap has a fan of triangles with a repeated centre. Look along
  // the axis of each pin to find the members it joins in the mesh.
  const { vertices: v } = geometry;
  const pins = [];
  for (let i = 0; i < v.length; i += STRIDE) {
    if (v[i + 7] !== 7) continue;
    const at = v.slice(i, i + 3), axis = v.slice(i + 8, i + 12);
    const same = j => at.every((x, k) => x === v[j + k]);
    if (same(i - STRIDE) || !same(i + STRIDE) || !same(i + 2 * STRIDE)) continue;
    const sweep = -at[0] < INNER ? 0 : SWEEP;
    const point = ([x, y, z]) => [z * Math.cos(sweep) - x * Math.sin(sweep), y];
    const [z, y] = point(at);
    let pin = pins.find(p => Math.hypot(z - p.z, y - p.y) < 0.00001);
    if (!pin) {
      pin = { z, y, point, paths: new Map(), shaft: [], eyes: [] };
      pins.push(pin);
    }
    pin.paths.set(axis[3], { at, axis });
    // Twelve sectors on a pin cap and eight on a link's round end.
    const d = at[0] * Math.cos(sweep) + at[2] * Math.sin(sweep);
    (same(i + 12 * STRIDE) ? pin.shaft : pin.eyes).push(d);
  }
  const joints = pins.filter(p => p.paths.size > 1);
  // Seven bearings per drive, four on the inner covers and two per outer rocker.
  assert.equal(joints.length, 29);
  for (const { shaft, eyes } of joints) {
    // End faces of both inboard forks must fit on their own pins.
    for (const d of eyes) assert.ok(shaft.some((a, i) => i % 2 === 0 && a < d && d < shaft[i + 1]));
    if (shaft.length === 2) {
      close(Math.min(...eyes) - shaft[0], 0.002, 0.0004);
      close(shaft[1] - Math.max(...eyes), 0.002, 0.0004);
    }
  }
  for (let n = 0; n <= 290; n++) {
    const paths = wingPaths({ flap: Math.min(1, n / 190), landing: Math.max(0, (n - 190) / 100), brake: 0 });
    if (n === 120) {
      assert.ok(paths[6] > 0.43 && paths[6] < 0.53);
      assert.ok(Math.abs(paths[4]) < Math.sin(4 * Math.PI / 180));
    }
    for (const pin of joints) {
      const [[x, y], ...others] = [...pin.paths.values()].map(p => pin.point(trackPoint(paths, p)));
      for (const [u, v] of others) close(Math.hypot(u - x, v - y), 0, 0.00001);
    }
  }
});
