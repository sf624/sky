import { RAD } from './constants.js';
import { RG, W } from './atmosphere.js';
import { onSky, horizonDip } from './astronomy.js';
import { state } from './state.js';
import { YEAR } from './celestial.js';
import { LAND_ON, auroraKp } from './flags.js';
import { landSky, bigWrap } from './world.js';
import { CD, ISUN } from './exposure.js';
  // ---------- The aurora ----------
  // Where the auroral oval is and how strong it is, for the pass that draws
  // it (glsl/aurora.glsl). See "Aurora" in docs/design.md.
  // The Earth's dipole in 2025 (NOAA NCEI, from WMM2025).
  const POLE = [80.85 * RAD, -72.76 * RAD];
  const FOOT = RG + 110, TOP = 500;
  // The oval's borders by Starkov (1994), as printed in Sigernes et al.
  // (2011), table 1: colatitude = A0 + sum of Ai cos(15 (i t + ai)), t the
  // magnetic local time in hours; rows: the powers 0 to 3 of log10 |AL|,
  // columns: A0 to A3, a1 to a3.
  const OVAL = {
    pole: [[-0.07, -10.06, -4.44, -3.77, -6.61, 6.37, -4.48], [24.54, 19.83, 7.47, 7.90, 10.17, -1.10, 10.16],
      [-12.53, -9.33, -3.01, -4.73, -5.80, 0.34, -5.87], [2.15, 1.24, 0.25, 0.91, 1.19, -0.38, 0.98]],
    eq: [[1.61, -9.59, -12.07, -6.56, -2.22, -23.98, -20.07], [23.21, 17.78, 17.49, 11.44, 1.50, 42.79, 36.67],
      [-10.97, -7.20, -7.96, -6.73, -0.58, -26.96, -24.20], [2.03, 0.96, 1.15, 1.31, 0.08, 5.56, 5.11]],
    dim: [[3.44, -2.41, -0.74, -2.12, -1.68, 8.69, 8.61], [29.77, 7.89, 3.94, 3.24, -2.48, -20.73, -5.34],
      [-16.38, -4.32, -3.09, -1.67, 1.58, 13.03, -1.36], [3.35, 0.87, 0.72, 0.31, -0.28, -2.14, 0.76]],
  };
  const electrojet = kp => Math.abs(18 - 12.3 * kp + 27.2 * kp ** 2 - 2 * kp ** 3);
  // The local time changes with longitude, but the coefficients do not.
  function ovalTerms(which, kp) {
    const l = Math.log10(electrojet(kp));
    return [0, 1, 2, 3, 4, 5, 6].map(j => OVAL[which].reduce((a, row, i) => a + row[j] * l ** i, 0));
  }
  function atHour(c, mlt) {
    return c[0] + [1, 2, 3].reduce((a, i) => a + c[i] * Math.cos(15 * RAD * (i * mlt + c[3 + i])), 0);
  }
  // The colatitude (degrees) of a border at the activity kp and the magnetic local time mlt.
  const ovalBorder = (which, kp, mlt) => atHour(ovalTerms(which, kp), mlt);
  // Smooth noise by time, 0 to 1.
  const chance = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const slow = (x, k) => { const i = Math.floor(x), f = x - i; return chance(i, k) + (chance(i + 1, k) - chance(i, k)) * f * f * (3 - 2 * f); };
  // The day number starts over at midnight on 1 January, even when
  // the simulation runs on UTC. Meet the next year's curve over the
  // last two intervals of each noise source. Each source keeps both
  // its value and its slope at the join, in leap years too.
  const yearHours = () => (Date.UTC(YEAR + 1, 0) - Date.UTC(YEAR, 0)) / 3600000;
  function annual(h, span, k, cycle) {
    const v = slow(h / span, k);
    const left = 24 + cycle - h;
    if (left >= 2 * span) return v;
    return v + smooth(2 * span, 0, left) * (slow((h - cycle) / span, k) - v);
  }
  // The activity (as a Kp) by nature, of the day and the hour: 0.5 to 7.7,
  // 1.5 in the middle, over 4 a tenth of the time or so; and how far a
  // substorm has gone, 0 (quiet arcs) to 1 (breaking up).
  const hoursNow = () => state.day * 24 + state.time;
  const activity = (h, cycle = yearHours()) => { const u = 0.6 * annual(h, 31, 1, cycle) + 0.4 * annual(h, 7, 2, cycle); return 0.5 + 1.2 * u + 6 * u ** 4; };
  const substorm = (u, kp) => Math.min(1, (0.15 + 0.85 * u ** 1.5) * (0.55 + 0.12 * kp));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  // The way flown: state.place without its wrap (bigWrap), which would move the oval.
  let way = null, wayAt = null;
  const follow = () => {
    const p = state.place;
    way = way ? way.map((w, i) => w + bigWrap(p[i] - wayAt[i])) : [...p];
    wayAt = [...p];
  };
  // A direction in the start's axes in those of the place flown to.
  const moved = v => {
    if (LAND_ON) return landSky(v);
    const [x, z] = way, d = Math.hypot(x, z);
    if (!d) return v;
    const c = Math.cos(d / RG), s = Math.sin(d / RG), h = [x / d, 0, z / d], a = dot(v, h), side = [-h[2], 0, h[0]], n = dot(v, side);
    const across = a * c - v[1] * s, up = v[1] * c + a * s;
    return [h[0] * across + side[0] * n, up, h[2] * across + side[2] * n];
  };
  // The radiance (as the scene counts it, before ISUN) of 1 kR in the band l of wavelengths, of a line of `nm`
  // with the photopic efficiency v: 1 R is 1e10 / 4 pi photons / m2 / s / sr.
  const lum = l => 0.2126 * W[0][l] + 0.7152 * W[1][l] + 0.0722 * W[2][l];
  const band = (l, nm, v) => 1e13 / (4 * Math.PI) * 1.98645e-16 / nm * 683 * v / (CD * ISUN * lum(l));
  // The lines, each as the light of 1 kR of it in the scene's twelve
  // wavelengths. Green: the oxygen's 557.7 nm, with the nitrogen ions' blue
  // bands that go with it (as a camera sees them: more than the eye does).
  // Red: 630.0 nm. Violet: the nitrogen's red and blue bands at the foot.
  const LINES = (() => {
    const g = new Float32Array(12), r = new Float32Array(12), v = new Float32Array(12);
    g[6] = band(6, 557.7, 0.998);
    g[2] = 0.18 * g[6];
    g[1] = 0.08 * g[6];
    r[9] = band(9, 630, 0.265) * 1.6;
    r[1] = 0.10 * r[9];
    v[10] = 0.9 * g[6];
    v[1] = 1.1 * g[6];
    return [g, r, v];
  })();
  const GREEN = LINES[0].reduce((a, x, l) => a + x * lum(l), 0);
  // How bright the light on clouds and sea is drawn, against a sheet's (a look).
  const AUR_ON = 1.5;
  const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  // What the pass and the scene need for a frame at the height alt and the
  // exposure expo (log2), or null where no aurora can show: the oval below
  // the horizon, or its light too weak to move the picture.
  function auroraFor(alt, expo) {
    const hours = hoursNow(), cycle = yearHours(), kp = auroraKp ?? activity(hours, cycle);
    if (kp <= 0) return null;
    follow();
    const lat = state.lat * RAD, lon = state.lon * RAD;
    let north = moved(onSky(POLE[0], lon - POLE[1], lat));
    const south = north[1] < 0 ? -1 : 1;
    north = north.map(x => x * south);
    const colat = Math.acos(Math.min(1, north[1])), sun = state.sun;
    const u = annual(hours, 1.1, 3, cycle);
    const sub = auroraKp === null ? substorm(u, kp) : Math.min(1, 0.25 + 0.1 * kp + 0.35 * (u - 0.5));
    // Maximum over the oval. The time of night varies along a sheet.
    const body = 4.5 * 1.38 ** kp * (0.5 + 1.3 * sub), cores = 2 + 5 * sub;
    // (The most a pixel is likely to have, in the picture's light.)
    const peak = 4 * body * (1 + cores) * ISUN * GREEN * 2 ** expo;
    if (peak < 2e-5) return null;
    // Over the horizon? (The oval's nearest place, by the light's top.)
    const reach = Math.acos(RG / (RG + TOP)) + horizonDip(alt) * RAD;
    // The sum of the amplitudes bounds the outer edge at every hour.
    // In low latitudes this rules out the whole ring without sampling it.
    const edgeTerms = ovalTerms('dim', kp);
    const bound = edgeTerms[0] + Math.abs(edgeTerms[1]) + Math.abs(edgeTerms[2]) + Math.abs(edgeTerms[3]);
    if (colat > reach + bound * RAD) return null;
    // Use the same meridian from every viewpoint. The one through the
    // eye is undefined at the magnetic pole and turns by half a circle
    // as the eye flies over it. The Earth's spin axis always has a
    // component perpendicular to the dipole.
    const geo = moved([0, Math.sin(lat), -Math.cos(lat)]);
    const meridian = unit(cross(north, cross(geo, north)));
    const east = cross(meridian, north).map(x => x * south);
    const hour = 15 * RAD, zero = 12 - Math.atan2(dot(sun, east), dot(sun, meridian)) / hour;
    const mlt = zero + Math.atan2(east[1], meridian[1]) / hour;
    let near = Infinity;
    for (let h = 0; h < 24; h++) {
      const a = atHour(edgeTerms, mlt + h) * RAD, c = Math.cos(a) * Math.cos(colat) + Math.sin(a) * Math.sin(colat) * Math.cos(15 * RAD * h);
      near = Math.min(near, h === 0 && colat < a ? 0 : Math.acos(Math.min(1, c)));
    }
    if (near > reach) return null;
    // Each border is a constant and three harmonics. Put the time in
    // their coefficients once per frame. Even on the far side of the
    // pole, the two ends of a circle then meet at the same height.
    const border = which => {
      const terms = ovalTerms(which, kp), cos = [terms[0] * RAD * FOOT], sin = [];
      for (let i = 1; i <= 3; i++) {
        const phase = hour * (i * zero + terms[3 + i]), amp = terms[i] * RAD * FOOT;
        cos.push(amp * Math.cos(phase));
        sin.push(-amp * Math.sin(phase));
      }
      return { cos, sin };
    };
    const at = (b, p) => b.cos[0] + b.sin.reduce((sum, s, i) =>
      sum + b.cos[i + 1] * Math.cos((i + 1) * p) + s * Math.sin((i + 1) * p), 0);
    const phase = (zero - 23.5) * hour;
    const night = p => {
      const u = (p + phase) / (2 * Math.PI);
      return 0.25 + 0.75 * Math.exp(-16 * (u - Math.floor(u + 0.5)) ** 2);
    };
    // The light it sends down, as its mean over the sky and its lean to a
    // side: the oval as an even sheet, seen in some directions of the sky.
    const edge = { pole: border('pole'), eq: border('eq'), dim: border('dim') }, lean = [0, 0, 0];
    let whole = 0;
    for (let e = 0; e < 4; e++) for (let a = 0; a < 8; a++) {
      const el = [8, 22, 42, 70][e] * RAD, az = a * 45 * RAD, dir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
      const b = RG * dir[1], t = Math.sqrt(b * b + FOOT * FOOT - RG * RG) - b, p = [dir[0] * t, RG + dir[1] * t, dir[2] * t];
      const c = Math.acos(Math.min(1, dot(p, north) / FOOT)) * FOOT, phi = Math.atan2(dot(p, east), dot(p, meridian));
      const eq = at(edge.eq, phi), pole = at(edge.pole, phi);
      const lit = night(phi) * smooth(eq + 40, eq - 0.4 * (eq - pole), c) * smooth(pole - 200, pole + 60, c) / Math.max(dir[1], 0.2) * [0.24, 0.31, 0.27, 0.18][e] / 8;
      whole += lit;
      for (let i = 0; i < 3; i++) lean[i] += 3 * lit * dir[i];
    }
    const mean = AUR_ON * body * (1 + 0.15 * cores) * whole, from = lean.map(x => whole > 0 ? x / whole : 0);
    return {
      kp, sub, mlt, body, mean, magnetic: 90 - colat / RAD,
      uniforms: [['uniformMatrix3fv', 'uField', false, new Float32Array([...north, ...meridian, ...east])], ['uniform1f', 'uPhase', phase],
        ['uniform4f', 'uPoleCos', ...edge.pole.cos], ['uniform3f', 'uPoleSin', ...edge.pole.sin],
        ['uniform4f', 'uEqCos', ...edge.eq.cos], ['uniform3f', 'uEqSin', ...edge.eq.sin],
        ['uniform4f', 'uDimCos', ...edge.dim.cos], ['uniform3f', 'uDimSin', ...edge.dim.sin],
        ['uniform4f', 'uStorm', body, cores, 0.15 + 0.85 * sub, 0.35 + 0.65 * sub], ['uniform1f', 'uRed', 1 + 6 * Math.min(1, Math.max(0, (kp - 3.5) / 4.5)) ** 1.5], ['uniform1f', 'uTime', clock]],
      from,
      light: LINES[0].map((x, l) => mean * (x * (l < 4 ? 1.3 : 1) + 0.12 * LINES[1][l] + 0.10 * LINES[2][l])),
    };
  }
  // The aurora's own clock, s: it runs with the page's (in flight, and
  // faster while the time plays faster, up to PACE_MOST times), from a
  // start by the date and the time. Where both are set, it begins there.
  const PACE_MOST = 60;
  let clock = null, clockFor = '';
  function auroraClock(dt, playing, pace) {
    const at = [state.day, state.time].join();
    if (clock === null || !playing && at !== clockFor) clock = hoursNow() * 3600 % 7919;
    clockFor = at;
    if (state.speed > 0 || playing) clock += dt * (playing ? Math.min(pace, PACE_MOST) : 1);
  }
export { ovalBorder, activity, auroraFor, auroraClock, LINES };
