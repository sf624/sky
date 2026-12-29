// A swept transport wing, seen from a seat aft of the spar. Metres in
// airframe axes, with the eye at the origin. The span here starts at
// the window. Mirror the port model for a seat across the aisle.
const SPAN = 26.5, HINGE = 0.715, INNER = 6.85, OUTER = 19.3;
const STRIDE = 12;
const ramp = x => Math.max(0, Math.min(1, x));
const ease = x => ramp(x) ** 2 * (3 - 2 * ramp(x));
const rows = (n, start, end) => Array.from({ length: n + 1 }, (_, i) => i === n ? end : start + (end - start) * i / n);

// Planform with a crank, a swept tip, dihedral, twist and a rounded nose.
// Station s increases outboard, u runs from leading to trailing edge.
function section(s, u, face = 1) {
  const r = s / SPAN, tip = ramp((s - 22.4) / (SPAN - 22.4));
  const leading = 17.68 - 0.566 * s - 0.87 * tip ** 2;
  const trailing = 7.72 - 0.151 * s - 0.176 * Math.max(0, s - 8.3) - 0.22 * tip ** 2;
  const chord = leading - trailing;
  // Most of the curvature is outboard of the thicker wing box.
  const line = -1.51 + 0.068 * s + 0.92 * r ** 2.8 + 0.26 * tip ** 2;
  const camber = 0.0165 * 4 * u * (1 - u) + (0.29 - u) * (0.054 - 0.033 * r);
  const thickness = (0.69 - 0.19 * r) * (0.297 * Math.sqrt(u) - 0.126 * u - 0.352 * u * u + 0.285 * u ** 3 - 0.104 * u ** 4);
  return [-s, line + chord * (camber + face * thickness), leading - u * chord];
}

// The flap and its tracks move together. The wing bends with the load
// and the two gentle modes are measured on the flight clock. Pausing
// a flight, rendering offline or changing frame rate cannot alter them.
function wingPose({ alt, bank, speed, flown, lastSpeed = 500 }) {
  // Setting the speed control to zero freezes motion. Hold the load
  // and flaps from the last flight frame, including in a bank.
  const airspeed = speed || lastSpeed;
  const load = ease(airspeed / 315);
  const t = flown;
  const bending = (1.15 + 0.25 * ease((alt - 1.7) / 8) + 0.53 * (1 / Math.max(0.5, Math.cos(bank)) - 1)) * load;
  const flutter = (0.065 * Math.sin(3.24 * t + 0.9 * Math.sin(t)) +
    0.034 * Math.sin(4.3 * t) + 0.011 * Math.sin(12.85 * t)) * load;
  return { flap: (1 - ease((alt - 1.42) / 0.51)) * (1 - ease((airspeed - 570) / 170)),
    bend: bending - 0.84 + flutter };
}

function wingGeometry() {
  const vertices = [], indices = [];
  // Each patch has its own boundary normals. The visible panels stay
  // smooth across rows, the narrow ends stay sharp. Last four floats
  // give the hinge in y,z and the arm in the same plane.
  const patch = (stations, samples, material, point, reverse = false) => {
    const first = vertices.length / STRIDE, width = samples.length;
    const grid = stations.map(s => samples.map(u => point(s, u)));
    const delta = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (const [i, row] of grid.entries()) {
      for (const [j, p] of row.entries()) {
        const u = material === 6 || material === 10 ? stations[i] : samples[j];
        const [x, y, z] = delta(row[j + 1] || p, row[j - 1] || p);
        const [a, b, c] = delta((grid[i + 1] || row)[j], (grid[i - 1] || row)[j]);
        const n = [y * c - z * b, z * a - x * c, x * b - y * a];
        // The two sides meet at the leading and trailing edges.
        if (n.every(v => v === 0)) n[0] = 1;
        const inv = (reverse ? -1 : 1) / Math.hypot(...n);
        const hinge = section(-p[0], HINGE, 0);
        vertices.push(...p, ...n.map(k => k * inv), u, material, hinge[1], hinge[2], p[1] - hinge[1], p[2] - hinge[2]);
        if (i && j) {
          const k = first + i * width + j;
          indices.push(k - width - 1, k - width, k, k - width - 1, k, k - 1);
        }
      }
    }
  };
  // Material numbers are shared with the two wing shaders. 0 and 2
  // are the skins, 1 and 5 their moving panels, 3 and 4 the walls,
  // 6 the fairing, 7 a link, 8 and 9 the inner panel and its end.
  // 10 is the static discharge wick on the outboard trailing edge.
  const stations = [...rows(13, 0, INNER), ...rows(5, INNER, 8.3).slice(1), ...rows(35, 8.3, OUTER).slice(1),
    ...rows(12, OUTER, 22.4).slice(1), ...rows(16, 22.4, 26.25).slice(1), ...rows(5, 26.25, SPAN).slice(1)];
  // Main plane, the wall inside the slot and three trailing panels.
  const nose = [...rows(23, 0, 1).map(x => 0.55 * x * x), ...rows(7, 0.55, HINGE).slice(1)];
  const rear = [...rows(4, HINGE, 0.746), ...rows(8, 0.746, 1).slice(1)];
  const end = (s, chord, moving, outward) => patch([0, 1], chord, moving ? 4 : s === INNER ? 9 : 3,
    (t, u) => section(s, u, 2 * t - 1), outward);
  for (const face of [1, -1]) {
    patch(stations, nose, face === 1 ? 0 : 2, (s, u) => section(s, u, face), face < 0);
    for (const [a, b, moving] of [[0, INNER, false], [INNER, OUTER, true], [OUTER, SPAN, false]]) {
      const part = stations.filter(x => x >= a && x <= b);
      const kind = moving ? (face === 1 ? 1 : 5) : a === 0 ? 8 : (face === 1 ? 0 : 2);
      patch(part, rear, kind, (s, u) => section(s, u, face), face < 0);
    }
  }
  patch(stations, [-1, 1], 3, (s, f) => section(s, HINGE, f), true);
  patch(stations.filter(s => s >= INNER && s <= OUTER), [-1, 1], 4, (s, f) => section(s, HINGE, f));
  end(0, nose, false, false);
  end(SPAN, nose, false, true);
  end(0, rear, false, false);
  end(SPAN, rear, false, true);
  for (const s of [INNER, OUTER]) {
    end(s, rear, false, s === INNER);
    end(s, rear, true, s === OUTER);
  }
  // Rounded track fairings. The back section narrows independently
  // of the height and turns up to meet the flap as it extends.
  const ring = rows(24, 0, 2 * Math.PI);
  for (const [s, scale, tail] of [[8.8, 1, 0.78], [13.25, 0.88, 0.66], [18.6, 0.63, 0.47]]) {
    const arc = [...rows(16, 0, 0.74), ...rows(15, 0.74, 0.985).slice(1), 0.997, 1];
    patch(arc, ring, 6, (q, a) => {
      const belly = 0.005 + Math.sin(Math.PI * q) ** 0.58;
      const radius = (1.08 - 0.55 * ease((q - 0.57) / 0.47)) * belly;
      const centre = -0.213 + 0.041 * q + 0.092 * ease((q - 0.69) / 0.31);
      const px = -s + 0.168 * scale * radius * Math.cos(a);
      const edge = section(-px, 1, 0);
      return [px, edge[1] + scale * (centre + 0.181 * belly * Math.sin(a)),
        edge[2] + 2.12 * scale * (1 - q) - tail * q];
    }, true);
  }
  // Slim conductive rods run aft of small lugs along the fixed end.
  for (const s of [20.08, 23.6, 24.79, 25.93]) {
    const [x, y, z] = section(s, 1, 0);
    patch([0, 0.17, 0.27, 0.92, 1], ring, 10, (q, a) => {
      const radius = q < 0.2 ? 0.022 : 0.0095;
      return [x + radius * Math.cos(a), y + radius * Math.sin(a) - q * 0.012, z + 0.031 - q * 0.31];
    }, true);
  }
  for (const s of [7, 8.8, 10.98, 13.25, 16.05, 18.6, 19.2]) {
    patch([s - 0.065, s + 0.065], [0, 1], 7, (v, q) => {
      const [x, y, z] = section(v, HINGE, 0);
      return [x, y - q * 0.17, z + 0.1 - q * 0.67];
    });
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

export { SPAN, HINGE, INNER, OUTER, STRIDE, wingGeometry, wingPose, section };
