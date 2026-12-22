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
  // bin: the catalogue's bytes (data/stars.bin, a Uint8Array; data/stars.md
  // gives the record's layout).
  function* buildStars(bin) {
    const fill = new Uint8Array(GRID * GRID);
    const u16 = i => bin[i] | bin[i + 1] << 8;
    for (let i = 0; i + 6 <= bin.length; i += 6) {
      const ra = u16(i) / 65536 * 2 * Math.PI, dec = (u16(i + 2) / 65535 * 180 - 90) * RAD;
      const mag = bin[i + 4] / 255 * 8 - 1.5, bv = bin[i + 5] / 255 * 2.5 - 0.5;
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
      // The disc's reach, wide enough for the coarsest frame drawn (152 rows,
      // where the shader's rad is 0.0027 for a faint star, 0.0036 for the
      // brightest): the light cut off there is under a fifth of the core of
      // the faintest star, and next to nothing from 205 rows.
      const reach = 5.25e-3 + 1.8e-4 * ln * ln;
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
