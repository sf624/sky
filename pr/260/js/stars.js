import { RAD } from './constants.js';

  // The star catalogue as a texture: a GRID x GRID map of the sphere, with
  // up to SLOTS stars per cell. A star is also entered in the neighbouring
  // cells its disc can reach, so the shader reads one cell per pixel.
  const GRID = 128, SLOTS = 8, LN_FLUX_MAX = Math.log(400);
  const starData = new Float32Array(GRID * SLOTS * GRID * 4).fill(-1);
  const starCell = v => {
    const n = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]), px = v[0] / n, py = v[1] / n;
    const ux = v[2] >= 0 ? px : (1 - Math.abs(py)) * (px >= 0 ? 1 : -1);
    const uy = v[2] >= 0 ? py : (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
    const q = u => Math.min(GRID - 1, Math.max(0, Math.floor((u * 0.5 + 0.5) * GRID)));
    return q(uy) * GRID + q(ux);
  };
  function* buildStars() {
    const bin = atob(document.getElementById('stars').textContent.trim());
    const fill = new Uint8Array(GRID * GRID);
    const u16 = i => bin.charCodeAt(i) | bin.charCodeAt(i + 1) << 8;
    for (let i = 0; i + 6 <= bin.length; i += 6) {
      const ra = u16(i) / 65536 * 2 * Math.PI, dec = (u16(i + 2) / 65535 * 180 - 90) * RAD;
      const mag = bin.charCodeAt(i + 4) / 255 * 8 - 1.5, bv = bin.charCodeAt(i + 5) / 255 * 2.5 - 0.5;
      const v = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
      // Brightness as drawn: a compressed scale (a "look"), 1 at magnitude 6.5.
      const lf = Math.min(0.999, Math.max(0, 0.4 * 0.7 * (6.5 - mag) * Math.LN10 / LN_FLUX_MAX));
      // Colour: temperature from B-V (Ballesteros), then the slope of the
      // spectrum relative to the sun's.
      const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), x = 26160 / T;
      const tilt = Math.min(4, Math.max(-4, x / (1 - Math.exp(-x)) - 4.56));
      const texel = [v[0], v[1], v[2], Math.round((tilt + 4) / 8 * 63) + lf];
      // Two tangents, and the cells within reach of the star's disc.
      const a = Math.abs(v[2]) < 0.9 ? [-v[1], v[0], 0] : [0, -v[2], v[1]], al = Math.hypot(...a);
      const t1 = a.map(c => c / al);
      const t2 = [v[1] * t1[2] - v[2] * t1[1], v[2] * t1[0] - v[0] * t1[2], v[0] * t1[1] - v[1] * t1[0]];
      const ln = lf * LN_FLUX_MAX;
      // The disc reaches 3 radii; the spikes of a bright star reach further
      // (the shader's falloff, down to the level of the sky), up to 16 pixels.
      const reach = ln > 2.5 ? Math.min(16, 3 * Math.log(0.5 * Math.exp(ln)) + 2) * 3.5e-3
        : 3 * (0.7 + 0.04 * ln) * 2.5e-3;
      const cells = new Set([starCell(v)]);
      for (let ring = 1; ring * 0.012 < reach + 0.012; ring++) {
        const r = Math.min(ring * 0.012, reach);          // rings closer than a cell is wide
        for (let k = 0; k < 12; k++) {
          const c = Math.cos(k * Math.PI / 6) * r, sn = Math.sin(k * Math.PI / 6) * r;
          cells.add(starCell(v.map((q, j) => q + c * t1[j] + sn * t2[j])));
        }
      }
      for (const cell of cells) {
        if (fill[cell] < SLOTS) {                 // brightest first; a full cell drops the faintest
          starData.set(texel, ((cell - cell % GRID) * SLOTS + (cell % GRID) * SLOTS + fill[cell]++) * 4);
        }
      }
      if (i % 600 === 594) yield;               // every 100 stars
    }
  }
export { GRID, SLOTS, starData, buildStars };
