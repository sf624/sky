// Passenger wing based on a 767-300 without winglets.
// Metres from the window, positive z forward. The eye is aft of
// the spar. Mirror the port model for a seat across the aisle.
const SPAN = 21.35, HINGE = 0.88, INNER = 6.88, OUTER = 15.66;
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
const SLAT_SWEEP = 34.15 * Math.PI / 180;

function station(s, u) {
  // Ends of the outer flap incline towards the fuselage at the
  // trailing edge. The spoiler edges follow the same track.
  const r = ramp((s - INNER) / (OUTER - INNER));
  const inset = 0.34 - 0.19 * r;
  const d = Math.min(1, (HINGE - u) / (HINGE - front(s)));
  const rib = 0.278 + 0.069 * ramp((7.432 - s) / 0.552) - 0.046 * ramp((s - 13.096) / 2.564);
  const outer = u >= HINGE ? -inset * (u - HINGE) / (1 - HINGE) : rib * d;
  const inner = -0.071 * Math.max(0, d);
  const shift = s > OUTER ? outer * (SPAN - s) / (SPAN - OUTER)
    : inner + ramp((s - AILERON) / (INNER - AILERON)) * (outer - inner);
  return s + shift * ease((u - 0.55) / 0.12) * ramp(s / 1.41);
}

function front(s) {
  // The four outboard spoilers are roughly 0.74 m deep, measured
  // across the hinge line. Express that distance in chord fractions.
  const inner = s < INNER;
  const a = s + (inner ? -0.071 : 0.278);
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

function flapPath(flap, landing, inner = false) {
  // At 15 degrees the flap has used about 85% of the overlap.
  const turn = flap ** 3.5;
  const tilt = 15 * turn + (inner ? 21 : 28) * landing;
  const aft = (0.85 * flap + 0.23 * landing) * (inner ? 1 : Math.cos(SWEEP));
  // As the flap turns, its forward link brings the nose back up
  // close to the spoiler. The slot admits air but the lip still
  // hides the view through it from the seat above the wing.
  const dip = (0.22 - (inner ? 0.11 : 0.084) * flap - 0.032 * flap ** 3) * flap;
  const drop = dip - (inner ? 0.050 : 0.042) * turn * turn;
  return path(tilt, aft, drop + (0.22 - drop) * landing);
}

function wingPaths({ flap, landing, brake }) {
  // The rear lip descends farther at the thicker root. Scale the
  // final drop by the local dip to the takeoff seal.
  const slat = max => path(-13 * flap - (max - 13) * landing,
    -0.28 * flap - 0.31 * landing, landing * (1 + 0.8 * landing));
  const spoiler = path(-60 * brake);
  return [
    path(0), flapPath(flap, landing), flapPath(flap, landing, true),
    path(24.5 * landing, 0.32 * landing, 0.062 * landing),
    path(6 * flap + 4 * landing), spoiler, spoiler, slat(38), slat(30),
  ].flat();
}

// One sequence in both directions. From clean to touchdown the
// flap travels first, the second slot opens and the spoilers rise.
// Fold the spoilers away before retracting either flap.
const STROKE = [6, 6, 1.1];  // seconds of flight for the three stages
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
    if (t < seconds && seconds > 0) target[i] = from[i] + d * ease(t / seconds);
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
  const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
  const unit = n => {
    const len = Math.hypot(...n);
    return len ? n.map(v => v / len) : [1, 0, 0];
  };
  // Split normals at the rim of a panel, smooth within each face.
  const patch = (stations, samples, kind, point, reverse = false) => {
    const first = vertices.length / STRIDE, width = samples.length;
    const grid = stations.map(s => samples.map(u => point(s, u)));
    for (const [i, row] of grid.entries()) {
      for (const [j, p] of row.entries()) {
        const du = delta(row[j + 1] || p, row[j - 1] || p);
        const ds = delta((grid[i + 1] || row)[j], (grid[i - 1] || row)[j]);
        const n = unit(reverse ? cross(ds, du) : cross(du, ds));
        const [x, y, z, u, a, b, c, mode] = p;
        vertices.push(x, y, z, ...n, u, kind, a, b, c, mode);
        if (i && j) {
          const k = first + i * width + j;
          indices.push(k - width - 1, k - width, k, k - width - 1, k, k - 1);
        }
      }
    }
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
  for (const f of [1, -1]) patch(stations, box, f > 0 ? 0 : 2, (s, t) => middle(s, t, f), f < 0);
  for (const s of [0, SPAN]) cap(s, box, 3, middle, s === SPAN);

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
      patch(part, along, lift ? 17 : 2, (s, t) => board(s, t, -1), true);
      for (const end of [a, b]) cap(end, along, 3, board, end === b);
      for (const t of [0, 1]) patch(part, [-1, 1], 3, (s, f) => board(s, t, f), !t);
      patch(part, [0, 1], 3, (s, f) => skinAt(s, front(s), 2 * f - 1), true);
      if (lift) {
        // Brace the back of the spar. The cross tube stays on the
        // wing as the jack extends and the panel swings up.
        const bearing = (s, face, depth) => {
          const p = skinAt(s, front(s), face);
          p[2] -= depth;
          return p;
        };
        const spar = s => bearing(s, -0.44, 0.046);
        tube(spar(a), spar(b), 0.029, 15);
        tube(bearing(a, 0.55, 0.025), bearing(b, 0.55, 0.025), 0.017);
        const s = (a + b) / 2;
        for (const d of [-1, 1]) {
          tube(spar(s + d * 0.23), bearing(s + d * 0.48, 0.54, 0.043), 0.018);
          tube(spar(s + d * 0.49), bearing(s + d * 0.48, 0.54, 0.043), 0.020);
          tube(spar(s + d * 0.48), bearing(s + d * 0.55, -0.55, 0.046), 0.040);
        }
        tube(bearing(s - 0.109, -0.26, 0.048), bearing(s + 0.109, -0.26, 0.048), 0.075);
        // Give the jack a cross pin under the panel. Centring a
        // cylinder on the underside would push its rim through
        // the top skin, visible as dark dots even in cruise.
        const under = (s, t, drop) => {
          const p = board(s, t, -1);
          p[1] -= drop;
          return p;
        };
        const pin = h => under(h, 0.64, 0.033);
        tube(spar(s), pin(s), 0.044, 18);
        tube(pin(s - 0.082), pin(s + 0.082), 0.037);
        for (const d of [-1, 1]) {
          tube(spar(s + d * 0.14), under(s + d * 0.045, 0.23, 0.016), 0.022);
        }
        for (const r of [0.06, 0.94]) {
          const h = a + (b - a) * r;
          tube(spar(h), under(h, 0.20, 0.021), 0.027);
          tube(under(h, 0.08, 0.012), under(h, 0.89, 0.010), 0.013);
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

  // The fairings enclose the links. Only the aft shells swing
  // down and, outboard, in towards the root with the moving flap.
  const ring = rows(22, 0, 2 * Math.PI);
  for (const [s, scale, tail, cut] of [[3.8, 1.12, 0.86, 0.30], [TRACKS[0], 1, 0.72, 0.34], [TRACKS[1], 0.86, 0.61, 0.36]]) {
    const joint = noseAt(s);
    const shell = (q, a, moving, radius = 1) => {
      const belly = radius * Math.sin(Math.PI * q) ** (0.58 + 0.32 * ease((q - 0.48) / 0.45));
      const width = (1.08 - 0.55 * ease((q - 0.57) / 0.47)) * belly;
      const centre = -0.193 + 0.026 * q + 0.033 * ease((q - 0.61) / 0.39)
        + 0.126 * (1 - ease(q / 0.39)) + 0.021 * ease(q / 0.4) * (1 - ease((q - 0.57) / 0.17));
      const px = -s + 0.204 * scale * width * Math.cos(a);
      const edge = section(-px, 1, 0);
      const p = [px, edge[1] + scale * (centre + 0.193 * belly * Math.sin(a)),
        edge[2] + 2.18 * scale * (1 - q) - tail * q];
      return vertex(p, q, moving, noseAt(-px));
    };
    const split = cut + 0.005;
    const pieces = [[0, cut, FIXED], [split, 1, flap(s)]];
    if (s < INNER) {
      pieces[1][1] = 0.47;
      pieces.push([0.475, 1, SECOND]);
    }
    for (const [a, b, mode] of pieces) {
      const arc = rows(Math.ceil(36 * (b - a)), a, b);
      patch(arc, ring, 6, (q, t) => shell(q, t, mode), true);
      for (const q of [a, b]) {
        if (q && q < 1) patch([0, 1], ring, 3, (r, t) => shell(q, t, mode, r), q === a);
      }
    }
    const foot = skin(s, front(s) - 0.012, -0.96);
    const base = vertex(foot, 0);
    const rearEnd = vertex(skin(s, 0.87, -0.8), 1, flap(s), joint);
    tube(base, rearEnd, 0.054);
    for (const d of [-0.079, 0.079]) {
      const spar = vertex([foot[0] + d, foot[1] + 0.08, foot[2]], 0);
      const collar = vertex([foot[0] + d, joint[0] - 0.22, joint[1] - 0.097], 1, flap(s), joint);
      tube(spar, collar, 0.036, 18);
      tube(collar, rearEnd, 0.027);
      const lug = vertex([foot[0] + d * 0.82, foot[1] + 0.15, foot[2] - 0.045], 0);
      tube(lug, collar, 0.033);
      tube(lug, base, 0.044);
    }
    if (s < INNER) tube(main(s, 0.86, -1), second(s, 0.939, -1), 0.047);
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

export { SPAN, HINGE, INNER, OUTER, TRACKS, STRIDE, NOSE, AILERON, SWEEP, SLAT_SWEEP, wingPaths, flapPath, wingGeometry, wingPose, selectFlaps, section, skin };
