// Passenger wing based on a 767-300 without winglets.
// Metres from the window, positive z forward. The eye is aft of
// the spar. Mirror the port model for a seat across the aisle.
const SPAN = 21.35, HINGE = 0.88, INNER = 6.88, OUTER = 15.66;
const ROOT_TRACK = 3.8, ROOT_OFFSET = 0.071;
const TRACKS = [9.10, 13.3];
const DIHEDRAL = Math.tan(6 * Math.PI / 180);
const STRIDE = 12;
const ramp = x => Math.max(0, Math.min(1, x));
const ease = x => ramp(x) ** 2 * (3 - 2 * ramp(x));
const rows = (n, start, end) => Array.from({ length: n + 1 }, (_, i) => i === n ? end : start + (end - start) * i / n);

// The quarter chord sweeps back about 31 degrees. The trailing edge
// changes direction at the inboard aileron and again at the outboard
// flap. Round the front of the short tip in plan view only.
function section(s, u, face = 1) {
  const r = s / SPAN, corner = ramp((s - (SPAN - 0.38)) / 0.38);
  const leading = 18.32 - 0.678 * s - 0.46 * corner ** 2;
  const trailing = 8.14 - 0.11 * s - 0.124 * Math.max(0, s - 4.86)
    - 0.124 * Math.max(0, s - 6.54) - 0.055 * Math.max(0, s - 15.5);
  const chord = leading - trailing;
  // The inclined reference plane is straight. Only the vertex shader
  // adds elastic displacement. The section loses incidence outboard.
  const line = -1.99 + DIHEDRAL * s;
  const camber = 0.015 * 4 * u * (1 - u) + (0.25 - u) * (0.085 - 0.055 * r);
  const thickness = (0.65 - 0.16 * r) * (0.297 * Math.sqrt(u) - 0.126 * u - 0.352 * u * u + 0.285 * u ** 3 - 0.104 * u ** 4);
  return [-s, line + chord * (camber + face * thickness), leading - u * chord];
}

// The seam moves from 86.7% to 89.5% of the chord. Give it one
// texture coordinate across the span, from the paint to the moving
// panel. Leave the forward half of the section and the cap alone.
function skin(s, u, face = 1) {
  const t = ramp((s - INNER) / (OUTER - INNER));
  const shift = (-0.013 + 0.028 * t) * ease((SPAN - s) / (SPAN - OUTER));
  const weight = u < HINGE ? ramp((u - 0.55) / (HINGE - 0.55)) : (1 - u) / (1 - HINGE);
  return section(s, u + shift * weight, face);
}

// HINGE marks the rear edge of the spoiler. The nose of the
// single-slotted Fowler flap sits well ahead of it in a recess.
const NOSE = 0.771, COVE = 0.755, AILERON = 4.86;
const SWEEP = 25 * Math.PI / 180;

// A joint names a track in the vertex shader. The two ends of a
// hydraulic strut can follow different tracks. Its barrel stays on
// the wing and the polished rod reaches the moving surface.
const FIXED = 0, EXTERNAL = 1, INTERNAL = 2, SECOND = 3, DROOP = 4;
const BRAKE = 5, ROOT_BRAKE = 6, SLAT = 7, ROOT_SLAT = 8;
const BEAM = 9, ROOT_BEAM = 10;
const ARM = 11, ROOT_ARM = 12, CENTRE = 13;
const TIE = 14, ROOT_TIE = 15, SHORT = 16, ROOT_SHORT = 17, COVER_ROD = 18;
const TRACK_COVER = 19, TRACK_ROD = 20;
const PATH_COUNT = TRACK_ROD + 1;
const SWEPT = [EXTERNAL, BRAKE, BEAM, ARM, TIE, SHORT, TRACK_COVER, TRACK_ROD];
const SLAT_SWEEP = 34.15 * Math.PI / 180;

function station(s, u) {
  // Ends of the outer flap incline towards the fuselage at the
  // trailing edge. The spoiler edges follow the same track.
  const r = ramp((s - INNER) / (OUTER - INNER));
  const inset = 0.34 - 0.19 * r;
  const d = Math.min(1, (HINGE - u) / (HINGE - front(s)));
  const rib = 0.278 + 0.069 * ramp((7.432 - s) / 0.552) - 0.046 * ramp((s - 13.096) / 2.564);
  const outer = u >= HINGE ? -inset * (u - HINGE) / (1 - HINGE) : rib * d;
  const inner = -ROOT_OFFSET * Math.max(0, d);
  const shift = s > OUTER ? outer * (SPAN - s) / (SPAN - OUTER)
    : inner + ramp((s - AILERON) / (INNER - AILERON)) * (outer - inner);
  return s + shift * ease((u - 0.55) / 0.12) * ramp(s / 1.41);
}

function front(s) {
  // The four outboard spoilers are roughly 0.74 m deep, measured
  // across the hinge line. Express that distance in chord fractions.
  const inner = s < INNER;
  const a = s + (inner ? -ROOT_OFFSET : 0.278);
  const z = skin(a, HINGE)[2], chord = (skin(a, 0.55)[2] - z) / (HINGE - 0.55);
  return Math.min(COVE, HINGE - (skin(s, HINGE)[2] + (inner ? 0.95 : 0.682) - z) / chord);
}

function rear(s, u, face) {
  return skin(station(s, u), u, face);
}

function noseAt(s) {
  const lip = skin(s, HINGE), nose = skin(s, NOSE);
  const reach = nose[2] - lip[2];
  return [lip[1] - 0.105 * reach, nose[2], reach];
}

function flapSkin(s, u, face) {
  const at = station(s, u);
  const p = skin(at, u, face);
  const [y, , reach] = noseAt(at);
  // Round the nose into the two skins. Leave room for the thin
  // trailing lip of the spoiler and run out to the original edge.
  const t = ramp((u - NOSE) / (HINGE - NOSE));
  const seal = face > 0 ? 0.016 * reach * (1 - ease((u - HINGE) / 0.022)) : 0;
  p[1] += (y - skin(at, NOSE, face)[1] + seal) * (1 - Math.sqrt(t)) ** 2 - seal;
  return p;
}

// A path holds sin(angle), 1 - cos(angle) and the translation
// aft and down in units of the hidden chord. The second element
// of the inner flap turns relative to the first, only on approach.
function path(degrees, aft = 0, drop = 0) {
  const a = degrees * Math.PI / 180;
  return [Math.sin(a), 1 - Math.cos(a), aft, drop];
}

// View along a hinge. Points are [aft, down] from the stowed nose in
// units of the chord hidden under the spoiler. Approximate the side
// profiles in Rudolph, figs. 1.29 and 2.12. The extra digits retain
// the 15 degree setting, 85% overlap travel and landing angles while
// both loops close. The bearing widths are estimated separately.
const outerGear = {
  pivot: [-0.087276734, 0.066381638], pin: [-0.391125183, 0.468379], drive: [-0.195011, 0.230346],
  spar: [-0.387493, 0.4034], elbow: [0.608422, 0.272239], rod: [0.025495, 0.352463],
  lug: [0.189195, 0.020204], stroke: [82.454177106, 20.702156518, -3.84861, 16.85813],
};

const innerGear = {
  pivot: [-0.141622971, -0.199938264], pin: [-0.466698, 0.384422], drive: [-0.20998, 0.139752],
  spar: [-0.40858, 0.396127], elbow: [0.486141, 0.355894], rod: [0.059823, 0.206344],
  lug: [0.066742, 0.042266], stroke: [70.386035494, 8.814248397, 2.655241, 7.199019],
};

// The long inboard cover is tied to the main flap. The two shorter
// ones follow the drive arm. They tip down early and return towards
// the fixed nose as the arm comes back up. The pivots are estimates.
const centreGear = { pivot: [-0.55, 0.756], foot: [1.001, 0.855], head: [0.636, 0.134] };
const trackGear = { pivot: [-0.795, 0.523], foot: [0.136, 0.63], head: outerGear.drive };

const offset = ([x, y], [u, v]) => [x - u, y - v];
function rotate(point, centre, [sin, turn]) {
  const [x, y] = offset(point, centre);
  return [point[0] - turn * x - sin * y, point[1] + sin * x - turn * y];
}

// A pin follows a circle about its pivot and another about the driven
// pin. Intersect the circles on the same side throughout the stroke.
// Return the rotation from the stowed radius to the new one.
function follow([a, b], [x, y], [u, v], side) {
  const r2 = a * a + b * b, d2 = x * x + y * y;
  const along = (r2 + d2 - u * u - v * v) / (2 * d2);
  const cross = side * Math.sqrt(r2 / d2 - along * along);
  const dx = x * along - y * cross, dy = y * along + x * cross;
  return [(a * dy - b * dx) / r2, 1 - (a * dx + b * dy) / r2, 0, 0];
}

// The entire connecting rod follows one rigid path. The two driven
// bearings set its angle and translation in the plane of the links.
function linkPath(a, b, first, last) {
  const [x, y] = offset(b, a), [u, v] = offset(last, first);
  const r2 = x * x + y * y;
  const turn = [(x * v - y * u) / r2, 1 - (x * u + y * v) / r2];
  return [...turn, ...offset(first, rotate(a, [0, 0], turn))];
}

function carried(point, panel) {
  const [x, y] = rotate(point, [0, 0], panel);
  return [x + panel[2], y + panel[3]];
}

function flapPath(flap, landing, inner = false) {
  if (!flap && !landing) return { panel: path(0), beam: path(0), arm: path(0), tie: path(0), short: path(0) };
  const { pivot, pin, drive, spar, elbow, rod, lug, stroke } = inner ? innerGear : outerGear;
  // One input turns the front arm. Its tie rod rocks the beam on
  // the spar. A second, short link sets the angle of the flap.
  const [first, last, fast, slow] = stroke;
  const arm = path(-flap * (first + fast * (1 - flap)) - landing * (last + slow * (1 - landing)));
  const front = rotate(pin, pivot, arm);
  const tie = rotate(drive, pivot, arm);
  const beam = follow(offset(rod, spar), offset(tie, spar), offset(rod, drive), 1);
  const aft = rotate(elbow, spar, beam);
  const panel = follow(offset(lug, pin), offset(aft, front), offset(lug, elbow), -1);
  const [travel, drop] = offset(front, rotate(pin, [0, 0], panel));
  const deployed = [panel[0], panel[1], travel, drop];
  return {
    panel: deployed, beam, arm,
    tie: linkPath(drive, rod, tie, rotate(rod, spar, beam)),
    short: linkPath(elbow, lug, aft, carried(lug, deployed)),
  };
}

function coverPath({ pivot, foot, head }, top) {
  const rock = follow(offset(foot, pivot), offset(top, pivot), offset(foot, head), 1);
  return { rock, rod: linkPath(foot, head, rotate(foot, pivot, rock), top) };
}

function wingPaths({ flap, landing, brake }) {
  // The rear lip descends farther at the thicker root. Scale the
  // final drop by the local dip to the takeoff seal.
  const slat = max => path(-13 * flap - (max - 13) * landing,
    -0.28 * flap - 0.31 * landing, landing * (1 + 0.8 * landing));
  const spoiler = path(-60 * brake);
  const outer = flapPath(flap, landing), inner = flapPath(flap, landing, true);
  const stowed = { rock: path(0), rod: path(0) };
  const middle = flap || landing ? coverPath(centreGear, carried(centreGear.head, inner.panel)) : stowed;
  const track = flap || landing ? coverPath(trackGear, rotate(trackGear.head, outerGear.pivot, outer.arm)) : stowed;
  // The cam holds the aft flap against the main flap until the last
  // part of the landing stroke (lever 25 to 30 on a 767).
  const slot = ease((landing - 0.70) / 0.30);
  return [
    path(0), outer.panel, inner.panel, path(24.5 * slot),
    path(6 * flap + 4 * landing), spoiler, spoiler, slat(38), slat(30),
    outer.beam, inner.beam, outer.arm, inner.arm, middle.rock,
    outer.tie, inner.tie, outer.short, inner.short,
    middle.rod, track.rock, track.rod,
  ].flat();
}

// One sequence in both directions. From clean to touchdown the
// flap travels first, the second slot opens and the spoilers rise.
// Fold the spoilers away before retracting either flap.
const STROKE = [19, 10, 1.1];  // seconds of flight for the three stages
function position({ alt, speed, flown, climb = 0, lastSpeed = 500, flaps = 'auto', stroke }) {
  const airspeed = speed || lastSpeed;
  // The scene has no runway or weight-on-wheels indication. Never
  // infer ground spoiler deployment from a slow or low flight.
  const brake = flaps === 'ground' ? 1 : 0;
  const automatic = flaps === 'auto';
  const flap = automatic ? (1 - ease((alt - 1.42) / 0.51)) * (1 - ease((airspeed - 570) / 170))
    : flaps === 'up' ? 0 : 1;
  const landing = automatic ? flap * ease(-climb / 0.04) * ease((425 - airspeed) / 105) * ease((1.12 - alt) / 0.59)
    : flaps === 'landing' || brake ? 1 : 0;
  const target = [flap, landing, brake];
  if (!stroke) return target;
  let t = flown - stroke.start;
  const { from } = stroke;
  const retract = target.some((v, i) => v < from[i]);
  for (const i of retract ? [2, 1, 0] : [0, 1, 2]) {
    const d = target[i] - from[i];
    const seconds = Math.abs(d) * STROKE[i];
    if (t < seconds && seconds > 0) {
      // The mechanism runs past the takeoff setting without a
      // stop. Most of the turn comes in the last ten seconds.
      const step = ramp(t / seconds);
      target[i] = from[i] + d * (i === 2 ? ease(step) : step);
    }
    t -= seconds;
  }
  return target;
}

// A link opens directly at the requested position. During flight
// pick up a new command where the previous one left the surfaces.
function selectFlaps(state, setting) {
  if (state.flaps === setting) return;
  state.stroke = state.speed ? { from: position(state), start: state.flown } : null;
  state.flaps = setting;
}

// The flap and its tracks move together. The wing bends with the load
// and its small oscillations use the flight clock. Pausing
// a flight, rendering offline or changing frame rate cannot alter them.
function wingPose(state) {
  const { bank, speed, flown, lastSpeed = 500 } = state;
  // Setting the speed control to zero freezes motion. Hold the load
  // and flaps from the last flight frame, including in a bank.
  const airspeed = speed || lastSpeed;
  const load = ease(airspeed / 315);
  const t = flown;
  // Match the silhouette in flight. The model has no aircraft mass,
  // fuel distribution or stiffness profile.
  const bending = 1.20 + 0.52 * (1 / Math.max(0.5, Math.cos(bank)) - 1);
  const motion = 0.023 * Math.sin(3.24 * t + 0.9 * Math.sin(t)) +
    0.011 * Math.sin(4.3 * t) + 0.003 * Math.sin(12.85 * t);
  const [flap, landing, brake] = position(state);
  return { flap, landing, brake, bend: (1 - brake) * load * (bending + motion) };
}

// A vertex carries its texture coordinate and a pivot in the local
// section. The wing only changes pose on the GPU.
function vertex(p, u, mode = FIXED, pivot = [0, 0, 0]) {
  return [p[0], p[1], p[2], u, ...pivot, mode];
}

function wingGeometry() {
  const vertices = [], indices = [];
  const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);
  const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
  const unit = n => {
    const len = Math.hypot(...n);
    return len ? n.map(v => v / len) : [1, 0, 0];
  };
  // Split normals at the rim of a panel, smooth within each face.
  const patch = (stations, samples, kind, point, reverse = false, face) => {
    const first = vertices.length / STRIDE, width = samples.length;
    const grid = stations.map(s => samples.map(u => point(s, u)));
    for (const [i, row] of grid.entries()) {
      for (const [j, p] of row.entries()) {
        const du = delta(row[j + 1] || p, row[j - 1] || p);
        const ds = delta((grid[i + 1] || row)[j], (grid[i - 1] || row)[j]);
        const n = face || unit(reverse ? cross(ds, du) : cross(du, ds));
        const [x, y, z, u, a, b, c, mode] = p;
        vertices.push(x, y, z, ...n, u, kind, a, b, c, mode);
        if (i && j) {
          const k = first + i * width + j;
          quad(k - width - 1, k - width, k, k - 1);
        }
      }
    }
    return first;
  };

  const cap = (s, us, kind, shape, reverse) =>
    patch([-1, 1], us, kind, (f, u) => shape(s, u, f), reverse);
  const tube = (a, b, radius, kind = 7) => {
    const axis = unit(delta(b, a));
    const one = unit(cross(axis, Math.abs(axis[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]));
    const two = cross(axis, one);
    patch([a, b], rows(10, 0, 2 * Math.PI), kind, (p, angle) => {
      const r = radius * (p === b ? 0.82 : 1);
      const out = p.slice();
      if (kind === 18) out[3] = p === b ? 1 : 0;
      for (let i = 0; i < 3; i++) out[i] += r * (one[i] * Math.cos(angle) + two[i] * Math.sin(angle));
      return out;
    });
  };
  // Build the box between the curved cut of the slats and the
  // front hinges of the spoilers. Both neighbours share its rows.
  const stations = [...rows(5, 0, 1.412), ...rows(6, 1.412, 3.177).slice(1),
    ...rows(6, 3.177, AILERON).slice(1), ...rows(6, AILERON, 6.54).slice(1),
    ...rows(2, 6.54, INNER).slice(1), ...rows(4, INNER, 7.432).slice(1),
    ...rows(24, 7.432, 13.096).slice(1), ...rows(12, 13.096, OUTER).slice(1),
    ...rows(23, OUTER, SPAN - 0.38).slice(1), ...rows(14, SPAN - 0.38, SPAN).slice(1)];
  const range = (a, b) => stations.filter(s => s >= a && s <= b);
  const along = rows(8, 0, 1);
  const roof = (s, t) => front(s) + (HINGE - front(s)) * t;
  const angle = s => s < INNER ? ROOT_BRAKE : BRAKE;
  const flap = s => s < INNER ? INTERNAL : EXTERNAL;
  const skinAt = (s, u, face) => vertex(rear(s, u, face), u);
  const aft = rows(12, HINGE, 1);

  // One slat inside the engine pylon and five outside. Measure s at
  // the rear seam. The end ribs incline forward towards the tip.
  const cuts = [0, 0.316, 4.509, 5.386, 8.361, 11.522, 14.684, 17.846, 20.847, SPAN];
  const slatWidth = s => 0.613 + 0.122 * ramp((s - 4.509) / (5.386 - 4.509));
  const slatRib = (s, t) => {
    // Follow the track across the swept nose. Keep the fixed ends
    // flush with the fuselage and the rounded tip.
    const rake = slatWidth(s) * Math.sin(SLAT_SWEEP) * Math.cos(SLAT_SWEEP);
    return s + rake * (1 - t) * Math.min(1, s / 0.316, (SPAN - s) / (SPAN - 20.847));
  };
  const nosePoint = (s, t, face) => {
    const a = slatRib(s, t);
    const chord = section(a, 0)[2] - section(a, 1)[2];
    const u = slatWidth(s) * t / chord;
    return vertex(section(a, u, face), u);
  };
  const slatVertex = (s, t, face) => {
    const p = nosePoint(s, t, face);
    const lip = nosePoint(s, 1, 1);
    const u = p[3];
    // Curl the bottom skin up to the back of the slat.
    if (face < 0 && t > 0.32) {
      const f = (t - 0.32) / 0.68;
      p[1] += (nosePoint(s, t, 1)[1] - p[1]) * (1 - (1 - Math.sqrt(f)) ** 2);
    }
    // Measure the dip of the programmed track where the lip has
    // to seal against the fixed nose at takeoff.
    const seal = fixedNose(s, 1 - 0.28 / Math.cos(SLAT_SWEEP), 1);
    return vertex(p, u, s < 5 ? ROOT_SLAT : SLAT, [lip[1], lip[2], lip[1] - seal[1]]);
  };
  const round = rows(13, 0, 1).map(t => 0.32 * t * t);
  const cove = rows(14, 0, 1).map(t => 0.32 + 0.68 * t * t);
  const slatUs = [...round, ...cove.slice(1)];
  const lower = (s, t) => nosePoint(s, t, -1);
  const fixedNose = (s, t, face) => {
    const p = nosePoint(s, t, face);
    if (face > 0) {
      const f = (t - 0.32) / 0.68;
      p[1] -= (p[1] - lower(s, t)[1]) * ((1 - Math.sqrt(f)) ** 2 + 0.054 * Math.sin(Math.PI * f));
    }
    return p;
  };

  stations.push(...cuts.slice(1, -1));
  stations.sort((a, b) => a - b);
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1], b = cuts[i], spans = range(a, b);
    if (i === 1 || i === 3 || i === cuts.length - 1) {
      for (const f of [1, -1]) patch(spans, slatUs, f > 0 ? 0 : 2, (s, t) => nosePoint(s, t, f), f < 0);
      for (const end of [a, b]) cap(end, slatUs, 3, nosePoint, end === b);
      continue;
    }
    for (const face of [1, -1]) {
      patch(spans, slatUs, 14, (s, t) => slatVertex(s, t, face), face < 0);
      patch(spans, cove, face > 0 ? 2 : 3, (s, t) => fixedNose(s, t, face), face < 0);
    }
    for (const end of [a, b]) {
      cap(end, slatUs, 3, slatVertex, end === b);
      cap(end, cove, 3, fixedNose, end === b);
    }
    for (const r of [0.23, 0.77]) {
      const s = a + (b - a) * r;
      const rail = slatVertex(s, 0.48, -1);
      rail[1] += 0.022;
      tube(nosePoint(s, 1.17, 0), rail, 0.035);
    }
  }
  const middle = (s, t, face) => {
    const start = nosePoint(s, 1, face)[3];
    const u = t < 1 ? start + (0.55 - start) * t : 0.55 + (front(s) - 0.55) * (t - 1);
    return skinAt(s, u, face);
  };
  const box = [...rows(16, 0, 1), ...rows(8, 1, 2).slice(1)];
  // At the root the double fork swings through the bottom of the
  // box. Carry its slot forward inside the fairing. At this chord
  // the ribs have their full offset from the trailing edge.
  const slotWidth = 0.166;
  const left = ROOT_TRACK + ROOT_OFFSET - slotWidth, right = left + 2 * slotWidth;
  const solid = span => span[0] < left && span.at(-1) > right
    ? [[...span.filter(s => s < left), left], [right, ...span.filter(s => s > right)]]
    : [span];
  patch(stations, box, 0, (s, t) => middle(s, t, 1));
  const floor = (s, t) => middle(s, t, -1);
  const halves = solid(stations);
  patch(halves.flat(), box.slice(0, -2), 2, floor, true);
  for (const half of halves) patch(half, box.slice(-3), 2, floor, true);
  for (const end of [left, right]) cap(end, box.slice(-3), 3, middle, end === left);
  patch([left, right], [-1, 1], 3, (s, f) => middle(s, box.at(-3), f), true);
  for (const s of [0, SPAN]) cap(s, box, 3, middle, s === SPAN);

  // Lower trailing-edge panels overlap the rolled flap noses when
  // stowed. Leave a narrow seam along the seal. As the flap moves
  // aft, the recess opens between the two, below the spoiler.
  const seam = s => s < INNER ? 0.790 : 0.779;
  const rise = (s, u) => {
    const start = front(s), end = seam(s), at = Math.max(end, u);
    const space = flapSkin(s, at, -1)[1] - rear(s, at, -1)[1];
    return Math.min(0.028, Math.max(0, space - 0.019)) * ramp((u - start) / (end - start)) ** 2;
  };
  const lowerPanel = (s, t, face) => {
    const start = front(s), u = start + t * (seam(s) - start);
    const p = rear(s, u, -1);
    p[1] += rise(s, u) + (face > 0 ? 0.007 - 0.005 * t : 0);
    return vertex(p, u);
  };
  const seal = 0.94, chordRows = rows(5, 0, seal);
  // Cut the three narrow slots for the linkages in aircraft
  // coordinates. The ribs of the wing run obliquely past them.
  for (const [a, b, slots] of [[0, AILERON, [[ROOT_TRACK, slotWidth]]],
    [INNER, OUTER, [[TRACKS[0], 0.108], [TRACKS[1], 0.086]]]]) {
    const lines = range(a, b).map(s => (t, f) => lowerPanel(s, t, f));
    const slot = at => (t, f) => {
      const i = lines.findIndex(line => -line(t, f)[0] >= at);
      const p = lines[i - 1](t, f), q = lines[i](t, f);
      const r = (-at - p[0]) / (q[0] - p[0]);
      return p.map((x, j) => x + r * (q[j] - x));
    };
    const ends = slots.flatMap(([at, width]) => [at - width, at + width]);
    for (let i = 0; i <= ends.length; i += 2) {
      const lo = ends[i - 1] ?? -1, hi = ends[i] ?? SPAN;
      const span = lines.filter(line => [0, 1].every(t => {
        const x = -line(t, -1)[0];
        return lo < x && x < hi;
      }));
      if (i) span.unshift(slot(lo));
      if (i < ends.length) span.push(slot(hi));
      for (const f of [-1, 1]) {
        patch(span, chordRows, 2, (line, t) => line(t, f), f < 0);
        patch(span, [seal, 1], 3, (line, t) => line(t, f), f < 0);
      }
      for (const end of [span[0], span.at(-1)]) {
        cap(end, [...chordRows, 1], 3, (line, t, f) => line(t, f), end === span.at(-1));
      }
      patch(span, [-1, 1], 3, (line, f) => line(1, f), true);
    }
  }

  // Each spoiler is the roof of a real recess. When it comes up,
  // the viewer can see the back of the spar, the jacks and the gap
  // ahead of the flap. The ends beyond the last hinge stay down.
  const panel = (s, t, face, lift) => {
    const u = roof(s, t);
    const p = rear(s, u, 1);
    if (face < 0) p[1] -= (0.005 + 0.035 * (1 - t)) * noseAt(-p[0])[2];
    if (!lift) return vertex(p, u);
    const hinge = rear(s, front(s), 1);
    const dx = p[0] - hinge[0];
    return vertex(p, u, angle(s), [hinge[1] - 0.11 * dx, hinge[2] + (s < INNER ? 0.066 : 0.412) * dx, 0]);
  };
  const bays = [[0, 1.412, 3.177, AILERON], [INNER, ...rows(4, 7.432, 13.096), OUTER]];
  for (const edges of bays) {
    for (let i = 1; i < edges.length; i++) {
      const a = edges[i - 1], b = edges[i], part = range(a, b);
      const lift = i > 1 && (a < INNER || b < OUTER);
      const board = (s, t, f) => {
        const inset = lift ? (s === a ? 0.006 : s === b ? -0.006 : 0) : 0;
        return panel(s + inset, t, f, lift);
      };
      patch(part, along, lift ? 16 : 0, (s, t) => board(s, t, 1));
      patch(part, along, lift ? 17 : 3, (s, t) => board(s, t, -1), true);
      for (const end of [a, b]) cap(end, along, 3, board, end === b);
      for (const t of [0, 1]) patch(part, [-1, 1], 3, (s, f) => board(s, t, f), !t);
      const webs = solid(part);
      for (const web of webs) patch(web, [-1, 1], 3, (s, f) => skinAt(s, front(s), f), true);
      if (b === OUTER) {
        // Three ribs become visible under the outer end panel.
        // Taper them to clear the curved nose as it slides back.
        const run = rows(4, 0.25, 0.75);
        for (const s of [13.6, 14.3, 15.0]) {
          const rib = (side, t, f) => {
            const at = s + side * 0.014;
            const p = board(at, t, -1);
            if (f < 0) p[1] -= 0.003 + 0.20 * (0.75 - t) ** 2;
            return p;
          };
          for (const d of [-1, 1]) cap(d, run, 2, rib, d > 0);
          patch([-1, 1], run, 2, (d, t) => rib(d, t, -1), true);
          for (const t of [0.25, 0.75]) patch([-1, 1], [-1, 1], 2, (d, f) => rib(d, t, f), t === 0.75);
        }
      }
      if (lift) {
        // Brace the back of the spar. The cross tube stays on the
        // wing as the jack extends and the panel swings up.
        const bearing = (s, face, depth) => {
          const p = skinAt(s, front(s), face);
          p[2] -= depth;
          return p;
        };
        const spar = s => bearing(s, -0.44, 0.046);
        for (const web of webs) {
          const first = web[0], last = web.at(-1);
          tube(spar(first), spar(last), 0.029, 15);
          tube(bearing(first, 0.55, 0.025), bearing(last, 0.55, 0.025), 0.017);
        }
        const centre = (a + b) / 2;
        for (const d of [-1, 1]) {
          tube(spar(centre + d * (webs.length > 1 ? 0.36 : 0.23)), bearing(centre + d * 0.48, 0.54, 0.043), 0.018);
          tube(spar(centre + d * 0.49), bearing(centre + d * 0.48, 0.54, 0.043), 0.020);
          tube(spar(centre + d * 0.48), bearing(centre + d * 0.55, -0.55, 0.046), 0.040);
        }
        // Keep the jack and both of its supports on solid web.
        const s = Math.max(centre, webs.at(-1)[0] + 0.18);
        tube(bearing(s - 0.109, -0.26, 0.025), bearing(s + 0.109, -0.26, 0.025), 0.052);
        // Give the jack a cross pin under the panel. Centring a
        // cylinder on the underside would push its rim through
        // the top skin, visible as dark dots even in cruise.
        const under = (s, t, drop) => {
          const p = board(s, t, -1);
          p[1] -= drop;
          return p;
        };
        // The jack and end braces stay in the bay ahead of the flap
        // nose. The root panels have a shallower bay along the chord.
        const bay = h => (NOSE - front(h)) / (HINGE - front(h));
        const pin = h => under(h, 0.74 * bay(h), 0.031);
        tube(spar(s), pin(s), 0.031, 18);
        tube(pin(s - 0.082), pin(s + 0.082), 0.027);
        for (const d of [-1, 1]) {
          tube(spar(s + d * 0.14), under(s + d * 0.045, 0.63 * bay(s), 0.016), 0.022);
        }
        for (const r of [0.06, 0.94]) {
          const h = a + (b - a) * r;
          tube(spar(h), under(h, 0.72 * bay(h), 0.021), 0.027);
          tube(under(h, 0.06, 0.012), under(h, 0.56, 0.006), 0.008);
        }
      }
    }
  }

  const rounded = rows(17, 0, 1).map(t => NOSE + (HINGE - NOSE) * t * t);
  const main = (s, u, face) => {
    const trim = s === AILERON || s === OUTER ? -0.002 : s === INNER ? 0.002 : 0;
    const p = flapSkin(s + trim, u, face);
    return vertex(p, u, flap(s), noseAt(-p[0]));
  };
  const moving = (a, b, us, kind, end, shape) => {
    for (const face of [1, -1]) {
      patch(range(a, b), us, kind === 1 && face < 0 ? 5 : kind, (s, u) => shape(s, u, face), face < 0);
    }
    cap(a, us, end, shape, false);
    cap(b, us, end, shape, true);
  };
  moving(INNER, OUTER, [...rounded, ...aft.slice(1)], 1, 4, main);

  // The small aft element nests under the main inboard flap. It
  // travels with it at takeoff. On approach the second slot opens.
  const start = 0.90, lip = 0.932;
  const inner = (s, u, face) => {
    const p = main(s, u, face);
    if (face < 0 && u >= start - 0.006) {
      p[1] = main(s, u, 1)[1] - 0.008 * p[6];
    }
    return p;
  };
  const second = (s, u, face) => {
    const p = main(s, u, face);
    const t = ramp((u - start) / (lip - start));
    const y = p[4] - 0.10 * p[6];
    const seal = face > 0 ? 0.012 * p[6] * (1 - ease((u - lip) / 0.014)) : 0;
    p[1] += (y - main(s, start, face)[1] + seal) * (1 - Math.sqrt(t)) ** 2 - seal;
    p[7] = SECOND;
    return p;
  };
  moving(0, AILERON, [...rounded, 0.89, 0.894, 0.908, 0.92, lip], 8, 9, inner);
  patch(range(0, AILERON), [-1, 1], 9, (s, f) => inner(s, lip, f));
  const curl = rows(8, 0, 1).map(t => start + (lip - start) * t * t);
  moving(0, AILERON, [...curl, ...rows(9, lip, 1).slice(1)], 13, 9, second);

  // Short vortex generators along the outer flap appear as the
  // rounded nose emerges from under the spoilers.
  for (const s of rows(24, INNER + 0.25, OUTER - 0.3)) {
    patch([0, 1], [0, 1], 19, (i, j) => {
      const p = main(s + j * 0.018, 0.795 + j * 0.018, 1);
      p[1] += (i * (0.30 + 0.70 * j) - 0.13) * 0.013;
      return p;
    });
  }

  // The high-speed aileron between the flaps droops at low speed
  // but stays on its hinge. Leave the outermost aileron level.
  for (const [a, b] of [[AILERON, INNER], [OUTER, SPAN]]) {
    const part = range(a, b);
    const roll = a === AILERON;
    const fixed = (s, t, f) => skinAt(s, roof(s, t), f);
    const edge = (s, u, f) => {
      const p = skinAt(s, u, f);
      const h = skin(-p[0], HINGE);
      return roll ? vertex(p, u, DROOP, [h[1], h[2], 0]) : p;
    };
    for (const f of [1, -1]) {
      patch(part, along, f > 0 ? 0 : 2, (s, t) => fixed(s, t, f), f < 0);
      patch(part, aft, roll ? 12 : f > 0 ? 0 : 2, (s, u) => edge(s, u, f), f < 0);
    }
    for (const s of [a, b]) {
      cap(s, along, 3, fixed, s === b);
      cap(s, aft, roll ? 12 : 3, edge, s === b);
    }
    if (roll) {
      patch(part, [-1, 1], 3, (s, f) => skinAt(s, HINGE, f), true);
      patch(part, [-1, 1], 12, (s, f) => edge(s, HINGE, f));
    }
  }

  // A rounded box section leaves a broad belly and flatter sides.
  // The rear shell narrows behind the flap to a small, blunt end.
  // Each station gives distance along the cover, half width, depth
  // of the upper edge and depth of the keel relative to the trailing edge.
  const tailStart = 0.78;
  const mould = [
    [0, 0.012, 0.003, 0.038], [0.024, 0.058, 0.002, 0.096],
    [0.069, 0.113, 0.001, 0.177], [0.12, 0.158, 0.001, 0.239],
    [0.19, 0.191, 0.002, 0.296], [0.26, 0.203, 0.002, 0.326],
    [0.36, 0.210, 0.003, 0.352], [0.52, 0.207, 0.003, 0.368],
    [0.65, 0.201, 0.004, 0.360], [0.73, 0.183, 0.006, 0.332],
    [tailStart, 0.160, 0.009, 0.302], [0.87, 0.102, 0.033, 0.219],
    [0.97, 0.039, 0.067, 0.135], [0.994, 0.023, 0.076, 0.113],
    [1, 0.014, 0.081, 0.107],
  ];
  const corners = [];
  for (const k of [1, 2, 3, 0]) {
    const face = k === 1 ? 1 : k === 3 ? -1 : 0;
    const side = k === 0 ? 1 : k === 2 ? -1 : 0;
    if (side) {
      for (const f of rows(6, -1, 1).slice(1, -1)) corners.push([side, side * f, side, 0]);
    } else if (face < 0) corners.push([0, face, 0, face]);
    for (const a of rows(5, k * Math.PI / 2, (k + 1) * Math.PI / 2)) {
      corners.push([k === 0 || k === 3 ? 1 : -1, k < 2 ? 1 : -1, Math.cos(a), Math.sin(a)]);
    }
  }
  // Leave the straight run across the top open.
  const ring = rows(22, 0, 2 * Math.PI);
  // Set the forward lengths separately. The nose and the trailing
  // edge move closer together faster than the fairing tapers.
  for (const [s, scale, length, tail, joint, cut] of [
    [ROOT_TRACK, 1.12, 3.18, 0.48, 0.218, 0.652],
    [TRACKS[0], 1, 2.47, 0.4, 0.245, 0.515],
    [TRACKS[1], 0.86, 2.01, 0.34, 0.25, 0.505],
  ]) {
    const inner = s < INNER;
    const edge = section(s, 1, 0);
    const [y, z, reach] = noseAt(s);
    const sin = inner ? 0 : Math.sin(SWEEP), cos = inner ? 1 : Math.cos(SWEEP);
    const rail = inner ? 0.065 : 0.045;
    const beam = inner ? ROOT_BEAM : BEAM;
    const arm = inner ? ROOT_ARM : ARM;
    const moving = flap(s);
    const { pivot, pin, spar, drive, rod, elbow, lug } = inner ? innerGear : outerGear;
    const middle = inner ? CENTRE : TRACK_COVER;
    const cover = inner ? centreGear : trackGear;
    const axis = (x, mode) => {
      const [a, b] = mode === beam ? spar : mode === arm ? pivot : mode === middle ? cover.pivot : [0, 0];
      return [y - b * reach, z + (x * sin - a * reach) / cos, reach];
    };

    const profile = (t, [side, face, ca, sa], size, inset) => {
      const i = Math.max(1, mould.findIndex(row => row[0] >= t));
      const a = mould[i - 1], b = mould[i];
      const at = j => a[j] + (b[j] - a[j]) * (t - a[0]) / (b[0] - a[0]);
      const width = at(1), top = at(2), height = (at(3) - top) / 2;
      const round = (0.36 + 0.28 * ease((t - 0.89) / 0.11)) * Math.min(width, height);
      const r = face > 0 && t < 0.73 ? Math.min(0.014, round) : round;
      const inside = r - inset * Math.min(0.005, 0.65 * r);
      const x = size * scale * (side * (width - r) + ca * inside);
      const down = -size * (face * (height - r) + sa * inside);
      return [x, top + height + down, scale * down];
    };

    // Seen from below, the aft joint turns at the inboard lower
    // corner of each outboard cover. Cut both rims on the same
    // slant. The line runs aft down the wall, then forward across
    // the belly towards the wingtip. Keep the front joint square.
    let keel;
    const shell = (q, corner, mode, size = 1, inset = 0) => {
      let t = q;
      if (!inner && q > joint && q < 0.7) {
        const [across, , down] = profile(cut, corner, size, inset);
        const skew = (0.62 * across + 0.31 * down) / (length + tail);
        t += skew * ease(1 - Math.abs(q - cut) / (q < cut ? cut - joint : 0.7 - cut));
      }
      const [x, depth] = profile(t, corner, size, inset);
      const [, face, , sa] = corner;
      const low = 0.5 - size * (0.34 * face + 0.16 * sa);
      const z = edge[2] + length * (1 - t) - tail * t;
      // Follow the lower skin on each side. Using the dihedral
      // alone misses both the incidence and the sweep of the flap.
      const leading = section(s - x, 0)[2];
      const chord = leading - section(s - x, 1)[2];
      const floor = section(s - x, Math.min(1, (leading - z) / chord), -1)[1];
      const line = edge[1] - x * DIHEDRAL;
      const allowance = mode === SECOND || mode === EXTERNAL ? 0.012 : 0.001;
      const shoulder = Math.max(0, line - floor + allowance);
      // From the main box to the hinge, skin() varies linearly
      // in chord. Use the same curve as the lower panel above.
      const hinge = skin(s - x, HINGE)[2], start = leading - 0.55 * chord;
      const u = 0.55 + (HINGE - 0.55) * (start - z) / (start - hinge);
      const seat = z > hinge && low < 1 / 3 ? rise(s - x, u) * (1 - ease(low * 3)) : 0;
      const h = line + seat - scale * depth * (inner ? 1.55 : 1)
        - shoulder * (1 - ease(low * 2) * ease(t / 0.14));
      const p = [-s + x, h, z];
      return vertex(p, t, mode, axis(x, mode));
    };
    const pieces = inner
      ? [[0, joint, FIXED], [joint + 0.009, cut, CENTRE], [cut + 0.006, 1, SECOND]]
      : [[0, joint, FIXED], [joint + 0.006, cut, TRACK_COVER], [cut + 0.006, 1, EXTERNAL]];
    for (const [a, b, mode] of pieces) {
      const arc = [...new Set([a + 0.008, b - 0.008, ...rows(Math.ceil(33 * (b - a)), a, b),
        ...mould.map(row => row[0]).filter(q => a < q && q < b)])].sort((x, y) => x - y);
      const rim = q => {
        const d = Math.min(a === 0 ? 1 : q - a, b === 1 ? 1 : b - q);
        return 1 - 0.025 * (1 - ease(d / 0.02));
      };
      // The links pass through the open top and through the ends
      // facing one another. Join the two skins only along these edges.
      const face = (q, c, inset) => shell(q, c, mode, rim(q), inset);
      if (mode === middle) keel = arc.map(q => face(q, [0, -1, 0, -1], 1));
      const first = patch(arc, corners, 6, (q, c) => face(q, c, 0), true);
      // Join the upper lips with the same painted skin behind the
      // last link. Start where the tail tapers, under the flap, so
      // an oblique view from the window cannot see into the shell.
      for (let j = 1; j < arc.length; j++) {
        if (arc[j - 1] < tailStart) continue;
        const left = first + j * corners.length, right = left + corners.length - 1;
        quad(left - corners.length, left, right, right - corners.length);
      }
      patch(arc, corners, 3, (q, c) => face(q, c, 1));
      for (const c of [corners[0], corners.at(-1)]) {
        patch(arc, [0, 1], 2, (q, inset) => face(q, c, inset), c === corners.at(-1));
      }
      for (const q of [a, b]) {
        if (q === 0 || q === 1) {
          patch([0, 0.85, 1], [...corners, corners[0]], 2, (r, c) => shell(q, c, mode, r * rim(q)), q === a);
        } else {
          patch([0, 1], corners, 2, (inset, c) => face(q, c, inset), q === b);
        }
      }
      // A short return backs each seam in cruise. The outer flap
      // carries the return clear of the forward shell as it opens.
      if (mode === FIXED || mode === CENTRE || mode === EXTERNAL) {
        const forward = mode !== EXTERNAL;
        const join = forward ? b : a;
        const depth = forward ? 0.89 : 0.86;
        patch([0, 0.16, 1], corners, 3, (t, c) => {
          const p = face(join, c, 1);
          if (!t) return p;
          const inset = shell(join, c, mode, depth, 1);
          const overlap = forward ? 0.011 : -0.013;
          inset[2] -= (length + tail) * overlap * t;
          return inset;
        }, forward);
      }
      const nose = arc.filter(q => q < 0.10);
      if (nose.length > 1) {
        patch(nose, [corners[0], corners.at(-1)], 2, (q, c) => face(q, c, 0));
      }
      // Circular inspection seams on the flat sides of the inner
      // fairing, kept clear of the rounded shoulders and the joints.
      if (inner && mode !== CENTRE) {
        const fixed = mode === FIXED;
        const at = fixed ? 0.15 : 0.705;
        const ring = rows(32, 0, 2 * Math.PI);
        for (const side of [-1, 1]) {
          const flat = [side, 0, side, 0];
          const y = shell(at, flat, mode)[1];
          patch(ring, [-1, 1], 3, (angle, edge) => {
            const r = (fixed ? 0.061 : 0.084) + edge * 0.002;
            const p = shell(at + r * Math.cos(angle) / (length + tail), flat, mode);
            p[0] += side * 0.001;
            p[1] = y + r * Math.sin(angle);
            return p;
          }, side < 0);
        }
      }
    }

    // A link stays in its own plane normal to the hinge. The swept
    // tracks need both terms of the rotation into wing coordinates.
    const bearing = ([aft, down], d, mode) => {
      const x = d * cos + aft * reach * sin;
      return vertex([-s + x, y - down * reach, z + d * sin - aft * reach * cos], 0, mode, axis(x, mode));
    };
    // The centre of a cap has no tangent. Use the hinge for its normal.
    const faceNormal = side => [side * cos, 0, side * sin];
    // Keep a pin as long as the stack at that joint. A full-width
    // axle would cut across a link passing on the other side.
    const hubs = new Map();
    const eye = (at, d, mode, width) => {
      const pin = hubs.get(at) || { a: d, b: d, mode };
      pin.a = Math.min(pin.a, d - width);
      pin.b = Math.max(pin.b, d + width);
      hubs.set(at, pin);
    };
    const radius = scale * (inner ? 0.020 : 0.014);
    const axle = (at, { a, b, mode }) => {
      const rim = rows(12, 0, 2 * Math.PI);
      const end = (d, theta, r = 1) => {
        const h = radius * r / reach;
        return bearing([at[0] + h * Math.cos(theta), at[1] + h * Math.sin(theta)], d, mode);
      };
      const ends = [a - 0.002 * scale, b + 0.002 * scale];
      patch(ends, rim, 7, (d, a) => end(d, a), true);
      for (const d of ends) patch([0, 1], rim, 7, (r, a) => end(d, a, r), false, faceNormal(d === ends[0] ? -1 : 1));
    };
    const plate = (a, b, d, mode, r = 1.55) => {
      const width = scale * (inner ? 0.008 : 0.007);
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const rim = [a, b].flatMap((p, i) => {
        const start = angle + (0.5 - i) * Math.PI;
        return rows(8, start, start + Math.PI).map(theta => [p, Math.cos(theta), Math.sin(theta)]);
      });
      rim.push(rim[0]);
      const point = ([p, x, y], j, t = 1) => {
        const h = radius * r * t / reach;
        return bearing([p[0] + h * x, p[1] + h * y], d + width * j, mode);
      };
      patch([-1, 1], rim, 7, (j, c) => point(c, j), true);
      for (const j of [-1, 1]) patch([0, 1], rim, 7, (t, c) => point(c, j, t), false, faceNormal(j));
      eye(a, d, mode, width);
      eye(b, d, mode, width);
    };

    const hinge = [1.232, 0.87];
    // The low hinge hangs on a pair of webs under the main flap.
    // A round lightening hole leaves a continuous rim about each pin.
    const cheek = side => {
      const points = [[0.58, 0.17], [1.04, 0.17], [1.275, 0.853],
        [1.267, 0.905], [1.201, 0.912]];
      const centre = [0.963, 0.425];
      const contour = points.flatMap(([a, b], i) => {
        const [c, d] = points[(i + 1) % points.length];
        return rows(8, 0, 1).slice(0, -1).map(t => [a + (c - a) * t, b + (d - b) * t]);
      });
      contour.push(points[0]);
      const point = (p, hole, face) => {
        const [x, y] = offset(p, centre), r = 0.087 / Math.hypot(x, y);
        const at = hole ? [centre[0] + x * r, centre[1] + y * r] : p;
        return bearing(at, (0.091 * side + 0.014 * face) * scale, INTERNAL);
      };
      for (const f of [-1, 1]) patch(contour, [0, 1], 7, (p, h) => point(p, h, f), f < 0);
      for (const h of [0, 1]) patch(contour, [-1, 1], 7, (p, f) => point(p, h, f), h === 1);
    };
    // Place the six members in bearing order. The pin at the front
    // of the flap passes behind the short link, for example. Mirror
    // the wider inboard fork about the middle of the track.
    for (const side of inner ? [-1, 1] : [1]) {
      const stack = inner ? [0.127, 0.105, 0.083, 0.061, 0.039, 0.017] :
        [0.065, 0.005, -0.014, -0.033, -0.052, -0.071];
      const [mount, rocker, tie, front, short, base] = stack.map(d => d * side * scale);
      plate(pivot, spar, mount, FIXED);
      plate(spar, rod, rocker, beam);
      plate(rod, elbow, rocker, beam);
      plate(drive, rod, tie, inner ? ROOT_TIE : TIE);
      plate(pivot, drive, front, arm);
      plate(drive, pin, front, arm);
      plate(elbow, lug, short, inner ? ROOT_SHORT : SHORT);
      plate(pin, lug, base, moving);
      const { pivot: centre, foot, head } = cover;
      plate(spar, centre, mount, FIXED);
      plate(centre, foot, side * rail * scale, middle);
      if (inner) {
        cheek(side);
        eye(head, side * 0.091 * scale, INTERNAL, 0.014 * scale);
        plate(foot, head, side * 0.042 * scale, COVER_ROD);
        eye(hinge, side * 0.091 * scale, INTERNAL, 0.014 * scale);
        plate(hinge, [1.76, 0.192], side * 0.05 * scale, SECOND, 1.65);
      } else {
        plate(foot, head, 0.025 * scale, TRACK_ROD);
      }
      for (const [at, pin] of hubs) axle(at, pin);
      hubs.clear();
    }
    // Two feet on each rail seat the rocker on its liner. Sample
    // the actual keel between the rows of the mesh. The feet of a
    // swept rail lie on different sides of the fairing centreline.
    const [x0, h0] = cover.pivot, [x1, h1] = cover.foot;
    for (const side of inner ? [-1, 1] : [1]) for (const at of inner ? [0.23, 0.90] : [0.42, 0.80]) {
      const rim = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]];
      patch([0, 1], rim, 7, (base, [i, j]) => {
        const t = at + j * (inner ? 0.024 : 0.041);
        const d = scale * (side * rail + 0.007 * i);
        const p = bearing([x0 + (x1 - x0) * t, h0 + (h1 - h0) * t], d, middle);
        if (base) {
          const end = keel.findIndex(k => k[2] < p[2]);
          const a = keel[end - 1], b = keel[end];
          p[1] = a[1] + (b[1] - a[1]) * (p[2] - a[2]) / (b[2] - a[2]) - (p[0] + s) * DIHEDRAL;
        }
        return p;
      }, true);
    }
  }

  // A short fuel dump tube beside the outer edge of the flap.
  const nozzle = OUTER + 0.11;
  const [nx, ny, nz] = section(nozzle, 1, 0);
  patch([0, 0.33, 0.65, 0.93, 1], ring, 11, (q, a) => {
    const radius = 0.046 + 0.026 * (1 - ease(q * 1.6));
    return vertex([nx + radius * Math.cos(a), ny - 0.047 + radius * Math.sin(a), nz + 0.28 - q * 0.73], q);
  }, true);
  // Thin static discharge wicks, set back from the trailing corners.
  for (const s of [18.57, 19.12, 19.68, 20.24, 20.8, 21.18]) {
    const [x, y, z] = section(s, 1, 0);
    patch([0, 0.17, 0.27, 0.92, 1], ring, 10, (q, a) => {
      const radius = q < 0.2 ? 0.012 : 0.004;
      return vertex([x + radius * Math.cos(a), y + radius * Math.sin(a) - q * 0.004, z + 0.026 - q * 0.195], q);
    }, true);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

export { SPAN, HINGE, INNER, OUTER, TRACKS, STRIDE, NOSE, AILERON, SWEEP, SLAT_SWEEP, SWEPT, PATH_COUNT, wingPaths, flapPath, wingGeometry, wingPose, selectFlaps, section, skin };
