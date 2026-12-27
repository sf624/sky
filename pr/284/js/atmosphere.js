
  // ---------- The atmosphere (the same model as the shader) ----------
  // The parameters of the air follow Bruneton's demo (2017, BSD): see THIRD_PARTY_NOTICES.md.
  const RG = 6360, RT = 6460, HR = 8;
  const BETA_M = 0.044, MIE_EXT = 1.05, ALBEDO = 0.07;
  const BL = [1.5, 0.3];  // the boundary layer's top and edge, km (BL in the shader)
  // The aerosol's phase functions: the boundary layer's, two lobes, and the
  // higher aerosol's (MIE_PHASE, MIE_G_UP in the shader).
  const MIE_PHASE = [0.149, 0.932, 0.609], MIE_G_UP = 0.6;
  const ANGSTROM = 1.3;   // the aerosol scatters by the wavelength to the power -ANGSTROM (uMA in the shader)
  // Phase functions of the air and of the aerosol (phases in the shader).
  const phaseR = mu => 3 / (16 * Math.PI) * (1 + mu * mu);
  const cornetteShanks = (g, mu) => 3 / (8 * Math.PI) * (1 - g * g) * (1 + mu * mu) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5);
  const phaseM = mu => MIE_PHASE[0] * cornetteShanks(MIE_PHASE[1], mu) + (1 - MIE_PHASE[0]) * cornetteShanks(MIE_PHASE[2], mu);
  const phaseUp = mu => cornetteShanks(MIE_G_UP, mu);
  // The aerosol's density, relative to sea level's: the haze of the lowest
  // kilometres, and thin layers above it (density, height and half-width in
  // km), as in the shader (AERO_FREE, AERO_STRAT).
  const AERO_UP = [[0.048, 6.0, 5.0], [0.004, 20.0, 8.0]];
  const boundaryLayer = h => (1 + Math.exp(-BL[0] / BL[1])) / (1 + Math.exp(Math.min((h - BL[0]) / BL[1], 60)));
  const mieUp = h => AERO_UP.reduce((m, [k, c, w]) => m + k * Math.exp(-(((h - c) / w) ** 2)), 0);
  const mieDensity = h => boundaryLayer(h) + mieUp(h);
  const NW = 12;
  // Wavelengths in nm.
  const WL = [405, 430, 455, 480, 505, 530, 555, 580, 605, 630, 655, 680];
  // Solar irradiance outside the atmosphere, W/m2/nm: Bruneton's table (from
  // ASTM G-173), resampled; see THIRD_PARTY_NOTICES.md.
  const SOLAR = [1.729, 1.650, 2.028, 1.934, 1.873, 1.893, 1.842, 1.815, 1.725, 1.647, 1.539, 1.474];
  // Ozone absorption cross-section (Chappuis band), m2 per molecule: Bruneton's
  // table (from the measurements of the University of Bremen), resampled.
  const OZONE = [2.1e-27, 8.45e-27, 2.99e-26, 7.75e-26, 1.54e-25, 2.755e-25,
    3.88e-25, 4.40e-25, 4.66e-25, 3.215e-25, 2.05e-25, 1.21e-25];
  // CIE 1931 colour matching functions (the CIE's data set: see THIRD_PARTY_NOTICES.md).
  const CMF = [
    [0.0232, 0.0006, 0.1102], [0.2839, 0.0116, 1.3856], [0.3187, 0.0480, 1.7441],
    [0.0956, 0.1390, 0.8130], [0.0024, 0.4073, 0.2123], [0.1655, 0.8620, 0.0422],
    [0.5121, 1.0000, 0.0057], [0.9163, 0.8700, 0.0017], [1.0456, 0.5668, 0.0006],
    [0.6424, 0.2650, 0.0000], [0.2187, 0.0816, 0.0000], [0.0468, 0.0170, 0.0000]];
  const XYZ_TO_SRGB = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]];

  // Rayleigh scattering falls with the fourth power of the wavelength.
  const BR = WL.map(l => 13.558e-3 * (550 / l) ** 4);
  // The aerosol by wavelength, relative to 550 nm.
  const MA = WL.map(l => (550 / l) ** ANGSTROM);
  // 300 Dobson units of ozone in a layer centred at 25 km.
  const BO = OZONE.map(s => s * 5.374e21);
  // Weights from a spectrum (relative to the sun's) to linear sRGB and to
  // luminance. The bare sun has luminance 1.
  const yNorm = CMF.reduce((a, c, i) => a + c[1] * SOLAR[i], 0);
  const W = XYZ_TO_SRGB.map(m => CMF.map((c, i) => SOLAR[i] * (m[0] * c[0] + m[1] * c[1] + m[2] * c[2]) / yNorm));
  const WY = CMF.map((c, i) => SOLAR[i] * c[1] / yNorm);
  // What the rods see, the same way, scaled so that sunlight gives them its
  // luminance: the shape of the CIE's scotopic curve (peak at 507 nm), fitted
  // here as a Gaussian in wavenumber, steeper on the red side.
  const ROD = WL.map(l => Math.exp(-(l < 507 ? 12.6 : 36.7) * (1000 / l - 1000 / 507) ** 2));
  const rodNorm = ROD.reduce((a, r, i) => a + r * SOLAR[i], 0);
  const WS = ROD.map((r, i) => r * SOLAR[i] / rodNorm);

  // Optical depths (of the air, the aerosol and the ozone) from a point to
  // the top of the atmosphere: one table, for the JS (`sunDepth`: the sun's
  // light in the table of multiple scattering and in the exposure) and for
  // the shader (depthToTop there, which says why these axes).
  // An even sum along the ray is no good here: the aerosol of the lowest
  // kilometres ends within 0.3 km, and from the ground towards a sun 5
  // degrees up 16 even steps are 44 km long, the first one's middle already
  // above that haze (the aerosol's depth came out a quarter to a half of the
  // true one, issue #176). So the sum is split where the ray crosses the
  // heights SHELLS (km: closer where the haze ends, and at the corners of
  // the ozone's layer), and each piece, between two crossings, is summed
  // with three Gauss-Legendre points along the ray, where the densities are
  // smooth. They are read from a list by height (`densityRows`, DENS_KM to a
  // km, straight between): three million points, where an exp each for
  // every layer took a third of a second.
  const DENS_KM = 64, densityRows = new Float64Array(((RT - RG) * DENS_KM + 2) * 3);
  for (let k = 0; k * 3 < densityRows.length; k++) {
    const h = k / DENS_KM;
    densityRows.set([Math.exp(-h / HR), mieDensity(h), Math.max(0, 1 - Math.abs(h - 25) / 15)], k * 3);
  }
  const SHELLS = [0, 0.5, 0.9, 1.2, 1.5, 1.8, 2.1, 2.5, 3.2, 4.5, 6.5, 10, 14, 19, 25, 32, 40, 55, 75, RT - RG].map(h => (RG + h) ** 2);
  const GAUSS = [[0.5 - Math.sqrt(0.15), 5 / 18], [0.5, 4 / 9], [0.5 + Math.sqrt(0.15), 5 / 18]];
  // Adds to out `times` the depths between the radii r0 and r1 (r0 < r1)
  // along a line that passes the Earth's centre at the distance sqrt(b2).
  function addDepths(b2, r0, r1, times, out) {
    const q0 = r0 * r0, q1 = r1 * r1;
    let t0 = Math.sqrt(Math.max(0, q0 - b2)), a = 0, m = 0, o = 0;
    for (let k = 1; k < SHELLS.length; k++) {
      if (SHELLS[k] <= q0) continue;
      const t1 = Math.sqrt(Math.max(0, Math.min(SHELLS[k], q1) - b2));
      for (const [x, w] of GAUSS) {
        const t = t0 + (t1 - t0) * x, h = Math.min(Math.max(Math.sqrt(b2 + t * t) - RG, 0), RT - RG) * DENS_KM;
        const i = Math.floor(h), f = h - i, c = i * 3, dt = w * (t1 - t0);
        a += (densityRows[c] + (densityRows[c + 3] - densityRows[c]) * f) * dt;
        m += (densityRows[c + 1] + (densityRows[c + 4] - densityRows[c + 1]) * f) * dt;
        o += (densityRows[c + 2] + (densityRows[c + 5] - densityRows[c + 2]) * f) * dt;
      }
      if (SHELLS[k] >= q1) break;
      t0 = t1;
    }
    out[0] += times * a;
    out[1] += times * m;
    out[2] += times * o;
  }
  // The depths (air, aerosol, ozone) from the radius r to the top of the air,
  // along the cosine mu to the vertical (not into the ground): a ray that
  // looks down passes its lowest point first.
  function depthsToTop(r, mu, out) {
    const b2 = r * r * Math.max(0, 1 - mu * mu);
    out[0] = out[1] = out[2] = 0;
    addDepths(b2, r, RT, 1, out);
    if (mu < 0 && b2 < r * r) addDepths(b2, Math.max(Math.sqrt(b2), RG), r, 2, out);
    return out;
  }
  const DEPTH_MU = 512, DEPTH_R = 128, H_TOP = Math.sqrt(RT * RT - RG * RG);   // as in the shader
  const depths = new Float32Array(DEPTH_MU * DEPTH_R * 4);
  // The tables made at start are jobs: generators that yield every little
  // while, so that the loading (see Loading) can spread them over frames
  // (`slices`); so is the table of multiple scattering made again later
  // (see hazeJob).
  function* buildDepths() {
    const d = [0, 0, 0];
    for (let j = 0; j < DEPTH_R; j++) {
      const rho = H_TOP * j / (DEPTH_R - 1), r = Math.sqrt(rho * rho + RG * RG);
      for (let i = 0; i < DEPTH_MU; i++) {
        const t = (RT - r) + (rho + H_TOP - (RT - r)) * i / (DEPTH_MU - 1);
        depthsToTop(r, t > 0 ? Math.max(-1, Math.min(1, (H_TOP * H_TOP - rho * rho - t * t) / (2 * r * t))) : 1, d);
        depths.set(d, (j * DEPTH_MU + i) * 4);
      }
      yield;
    }
  }
  // Writes the depths into out, read as the shader reads them; returns false
  // when the planet hides the sun.
  function sunDepth(r, mu, out) {
    if (mu < 0 && r * r * (1 - mu * mu) < RG * RG) return false;
    // From above the air (the eye in orbit), the depth from where the ray
    // enters it (tIn: 0 inside, the same formula), none if it misses.
    const b0 = r * mu, top = b0 * b0 - r * r + RT * RT;
    if (top <= 0 || Math.sqrt(top) <= b0) { out[0] = out[1] = out[2] = 0; return true; }
    const tIn = Math.max(0, -b0 - Math.sqrt(top));
    if (tIn > 0) {
      const r1 = Math.sqrt(r * r + tIn * (2 * b0 + tIn));
      mu = (b0 + tIn) / r1;
      r = r1;
    }
    const rho = Math.sqrt(Math.max(0, r * r - RG * RG)), lo = RT - r, b = r * mu;
    const t = Math.sqrt(Math.max(0, b * b + H_TOP * H_TOP - rho * rho)) - b;
    const x = Math.min(1, Math.max(0, (t - lo) / (rho + H_TOP - lo))) * (DEPTH_MU - 1);
    const y = Math.min(1, rho / H_TOP) * (DEPTH_R - 1);
    const x0 = Math.min(Math.floor(x), DEPTH_MU - 2), y0 = Math.min(Math.floor(y), DEPTH_R - 2);
    const fx = x - x0, fy = y - y0, p = (y0 * DEPTH_MU + x0) * 4, q = p + DEPTH_MU * 4;
    for (let c = 0; c < 3; c++) {
      out[c] = (depths[p + c] * (1 - fx) + depths[p + 4 + c] * fx) * (1 - fy)
             + (depths[q + c] * (1 - fx) + depths[q + 4 + c] * fx) * fy;
    }
    return true;
  }

  // Multiple scattering, by orders (buildMultiScatter): the light scattered
  // once, twice and three times is gathered over the sphere, each order
  // scattered on by each phase function from its own spread (readShape),
  // and the ground giving back each order's light from above; the orders
  // after the third follow as a geometric series (see buildMultiScatter
  // and docs/design.md). One value per wavelength: the mean light that
  // reaches a point, to be times the scattering coefficient there; over
  // altitude and sun angle. Depends on the haze.
  // A second table, for the low clouds (cloudSky in the shader): the light
  // of the sky on them. As bright as the mean light, but coloured as the
  // sky above, the light falling on a level surface: the mean light holds
  // the glow on the horizon and the dark sea below, and in twilight the
  // clouds came out mauve and brown under a blue sky. By day, where the two
  // colours stand in a fixed ratio, it is the mean light itself.
  const NMU = 40, NH = 16, MS_MU_MIN = -0.35;
  // The sun's cosine of the table's column i, and the column (not whole) of a cosine.
  const msMu = i => MS_MU_MIN + (1 - MS_MU_MIN) * i / (NMU - 1);
  const msColumn = mus => Math.min(1, Math.max(0, (mus - MS_MU_MIN) / (1 - MS_MU_MIN))) * (NMU - 1);
  // In twilight the table's light falls e-fold with each degree of the sun's
  // (57 per unit of its cosine), and the columns stand 2 degrees apart. Read
  // straight between two of them, it came out 1.1 to 1.4 times too bright
  // with the sun 1 to 5 degrees down and up to 1.8 times further down,
  // most half way between columns: the light of the air in twilight rose
  // and fell by that much with every 2 degrees of the sun's. So the table
  // holds its light over msFall, a curve that falls as twilight does (MS_FALL[0]
  // per unit of the cosine well under the horizon, level well above it,
  // going over within MS_FALL[1] on either side), and every reader takes
  // what it reads between columns times the curve at the sun's own height
  // (msFall in the shader).
  const MS_FALL = [57, 0.04];
  const msFall = mus => (1 + Math.exp(-mus / MS_FALL[1])) ** (-MS_FALL[0] * MS_FALL[1]);
  const msFallAt = Float64Array.from({ length: NMU }, (_, i) => msFall(msMu(i)));
  // The sun's cosine at the cirrus where its sky's light starts to go over
  // from the mean light to the light through its faces, and where it has
  // (1.5 and 4.5 degrees under its horizon; see ciSky).
  const CI_SKY = [-0.026, -0.078];
  const MS_GROUPS = 18;   // groups of NH rows (MS_GROUPS in the shader)
  const msData = new Float32Array(NMU * NH * MS_GROUPS * 4);  // RGBA texels, NMU x (MS_GROUPS * NH): the air, the clouds, the lean, the cirrus, the shape
  // The light of the sky from above on a level surface (all orders, over 4
  // pi, as the table's), by height, sun angle and wavelength: for the white
  // balance (addLevel, litBy).
  const upData = new Float64Array(NMU * NH * NW);
  const msIndex = (j, i, w) => (((w >> 2) * NH + j) * NMU + i) * 4 + (w & 3);
  const cloudIndex = (j, i, w) => msIndex(j, i, w) + 3 * NH * NMU * 4;
  // The mean light's lean (msLean in the shader): the light times the
  // direction it comes from, towards the sun's side (side 0) and up (side 1).
  const leanIndex = (side, j, i, w) => msIndex(j, i, w) + (6 + 3 * side) * NH * NMU * 4;
  // The sky's light on the cirrus (ciSky in the shader).
  const ciSkyIndex = (j, i, w) => msIndex(j, i, w) + 12 * NH * NMU * 4;
  // The mean light's shape (msShape in the shader): how its second moments
  // differ from an even light's, over the mean light; along the sun's side
  // (part 0), up (1) and between the two (2). One texel each: the four
  // wavelengths SHAPE_W of the twelve (405, 505, 580, 680 nm).
  const SHAPE_W = [0, 4, 7, 11];
  const shapeIndex = (part, j, i, c) => (((15 + part) * NH + j) * NMU + i) * 4 + c;
  // What the aerosol scatters of that light towards a view (msHaze in the
  // shader), over the mean light: the light gathered times the aerosol's
  // phase function about the view, for HZ_NA x HZ_NE views (hazeView), at
  // the wavelengths SHAPE_W. The views: the azimuth from the sun's side,
  // even in the sine of its half (closer towards the sun's side, where the
  // glow is), and the height, even in the signed root of the cosine from
  // the vertical (closer near the horizon).
  const HZ_NA = 6, HZ_NE = 9, HZ_N = HZ_NA * HZ_NE;
  const hazeView = (a, e) => { const sh = a / (HZ_NA - 1), x = -1 + 2 * e / (HZ_NE - 1); return [1 - 2 * sh * sh, x * Math.abs(x)]; };   // the cosines of the azimuth and from the vertical
  // RGBA texels beside the table of multiple scattering: (HZ_NA * NMU) x (HZ_NE * NH), view (a, e) at (a * NMU, e * NH).
  const hazeData = new Float32Array(HZ_NA * NMU * HZ_NE * NH * 4).fill(1);
  const hazeIndex = (a, e, j, i, c) => (((e * NH + j) * HZ_NA + a) * NMU + i) * 4 + c;
  // The gathering's directions: NT bands of the sphere's height, narrower
  // near the horizon (x |x|), times NP azimuths over half the sphere.
  const NT = 16, NP = 8;
  // The most the series after the third order may take as its ratio (the fourth over the third).
  const MS_RATIO_MAX = 0.9;
  const band = k => { const x = -1 + 2 * k / NT; return x * Math.abs(x); };
  // For each view and each of the gathering's directions, the weight of that
  // direction's light in what the aerosol scatters towards the view, for the
  // boundary layer's phase function (hazeLow) and the higher aerosol's
  // (hazeUp): a sum over the sphere, band by band and azimuth by azimuth as
  // the gathering has them (narrow where the light of twilight is, low on
  // the horizon), each cut into HZ_CUT x HZ_CUT parts (HZ_NEAR where the
  // cell's middle is within 50 degrees of the view, where the phase functions peak), the light of a
  // part read between the gathering's directions. (Directions drawn from
  // the phase function about the view, 12 round each ring, passed over the
  // band of glow on the horizon: from 13 km with the sun 4 degrees down,
  // the aerosol's light came out 0.5 to 0.6 of the reference's.) Made once,
  // by the first table's job (it does not depend on the haze).
  const HZ_CUT = 4, HZ_NEAR = 16;
  let hazeLow = null, hazeUp = null;
  function* hazeWeights() {
    const low = new Float32Array(HZ_N * NT * NP), up = new Float32Array(HZ_N * NT * NP);
    // The two phase functions over the cosine, read between FINE steps of the
    // angle (the sharp lobe is a few degrees wide).
    const FINE = 2048, pLow = new Float64Array(FINE + 2), pUp = new Float64Array(FINE + 2);
    for (let k = 0; k <= FINE + 1; k++) { const mu = Math.cos(Math.PI * Math.min(k, FINE) / FINE); pLow[k] = phaseM(mu); pUp[k] = phaseUp(mu); }
    for (let e = 0; e < HZ_NE; e++) for (let az = 0; az < HZ_NA; az++) {
      const [ca, cv] = hazeView(az, e);
      const sv = Math.sqrt(1 - cv * cv), v = [sv * ca, cv, sv * Math.sqrt(1 - ca * ca)], n = (e * HZ_NA + az) * NT * NP;
      let sumLow = 0, sumUp = 0;
      for (let a = 0; a < NT; a++) for (let b = -NP; b < NP; b++) {     // both halves of the sphere
        const yc = band(a + 0.5), sc = Math.sqrt(1 - yc * yc), pc = Math.PI * (b + 0.5) / NP;
        const near = sc * Math.cos(pc) * v[0] + yc * v[1] + sc * Math.sin(pc) * v[2] > 0.766 - 2 / NT;
        const cut = near ? HZ_NEAR : HZ_CUT;
        for (let i = 0; i < cut; i++) {
          const x = -1 + 2 * (a + (i + 0.5) / cut) / NT, dy = x * Math.abs(x), st = Math.sqrt(1 - dy * dy);
          const share = 2 * Math.abs(x) / (cut * cut);     // the part's share of the sphere, but for a constant
          // Between the bands (their middles) and the azimuths (mirrored).
          const fa = Math.min(NT - 1, Math.max(0, (x + 1) * NT / 2 - 0.5)), a0 = Math.min(Math.floor(fa), NT - 2), wa = fa - a0;
          for (let k = 0; k < cut; k++) {
            const phi = Math.PI * (b + (k + 0.5) / cut) / NP;
            const at = Math.acos(Math.min(1, Math.max(-1, st * Math.cos(phi) * v[0] + dy * v[1] + st * Math.sin(phi) * v[2]))) * FINE / Math.PI;
            const k0 = Math.floor(at), f = at - k0;
            const wLow = share * (pLow[k0] + (pLow[k0 + 1] - pLow[k0]) * f), wUp = share * (pUp[k0] + (pUp[k0 + 1] - pUp[k0]) * f);
            sumLow += wLow; sumUp += wUp;
            const fb = Math.min(NP - 1, Math.max(0, Math.abs(phi) * NP / Math.PI - 0.5)), b0 = Math.min(Math.floor(fb), NP - 2), wb = fb - b0;
            const d = n + a0 * NP + b0, w00 = (1 - wa) * (1 - wb), w01 = (1 - wa) * wb, w10 = wa * (1 - wb), w11 = wa * wb;
            low[d] += wLow * w00; low[d + 1] += wLow * w01; low[d + NP] += wLow * w10; low[d + NP + 1] += wLow * w11;
            up[d] += wUp * w00; up[d + 1] += wUp * w01; up[d + NP] += wUp * w10; up[d + NP + 1] += wUp * w11;
          }
        }
      }
      for (let d = 0; d < NT * NP; d++) { low[n + d] /= sumLow; up[n + d] /= sumUp; }
      yield;
    }
    hazeLow = low; hazeUp = up;
  }
  // The phase functions of the air, the boundary layer's aerosol and the
  // higher aerosol (x, y, z) towards the sun, each the mean over a cell of
  // the gathering (band a, azimuth b of half the sphere) for the sun's cosine
  // of column i: (((i * NT + a) * NP + b) * 3). Taken at the cell's middle,
  // the aerosol's sharp lobe, a few degrees wide, fell between the
  // gathering's directions or on one: the light scattered once at a point
  // near the sea came out 1.06 to 1.08 times the reference's with the sun on
  // the horizon, 1.16 to 1.25 at haze 4, and 0.93 to 0.96 by day. Sampled
  // PH_NEAR x PH_NEAR where the cell's middle is within 59 degrees of the
  // sun, PH_CUT x PH_CUT elsewhere. Made once, with the aerosol's weights.
  const PH_CUT = 4, PH_NEAR = 48;
  let cellPhase = null;
  function* cellPhases() {
    const out = new Float32Array(NMU * NT * NP * 3);
    // The aerosol's two phase functions over the angle, read between PH_FINE steps (a hundredth of a degree;
    // the sharp lobe is a few degrees wide).
    const PH_FINE = 16384, tM = new Float64Array(PH_FINE + 2), tU = new Float64Array(PH_FINE + 2);
    for (let k = 0; k <= PH_FINE + 1; k++) { const mu = Math.cos(Math.PI * Math.min(k, PH_FINE) / PH_FINE); tM[k] = phaseM(mu); tU[k] = phaseUp(mu); }
    // Each band and sun angle uses the same two sets of azimuths.
    const azimuths = cut => Float64Array.from({ length: NP * cut }, (_, i) =>
      Math.cos(Math.PI * (Math.floor(i / cut) + (i % cut + 0.5) / cut) / NP));
    const near = azimuths(PH_NEAR), far = azimuths(PH_CUT);
    for (let i = 0; i < NMU; i++) {
      const mus = msMu(i), sx = Math.sqrt(1 - mus * mus);
      for (let a = 0; a < NT; a++) for (let b = 0; b < NP; b++) {
        const yc = band(a + 0.5), sc = Math.sqrt(1 - yc * yc), pc = Math.PI * (b + 0.5) / NP;
        const cut = sc * Math.cos(pc) * sx + yc * mus > 0.64 - 2 / NT ? PH_NEAR : PH_CUT;
        const cos = cut === PH_NEAR ? near : far;
        let r = 0, m = 0, u = 0;
        for (let p = 0; p < cut; p++) {
          const dy = band(a) + (band(a + 1) - band(a)) * (p + 0.5) / cut, st = Math.sqrt(1 - dy * dy);
          for (let q = 0; q < cut; q++) {
            const cg = st * cos[b * cut + q] * sx + dy * mus;
            const at = Math.acos(Math.min(1, Math.max(-1, cg))) * PH_FINE / Math.PI, k0 = Math.floor(at), f = at - k0;
            r += phaseR(cg); m += tM[k0] + (tM[k0 + 1] - tM[k0]) * f; u += tU[k0] + (tU[k0 + 1] - tU[k0]) * f;
          }
        }
        const k = ((i * NT + a) * NP + b) * 3, nn = cut * cut;
        out[k] = r / nn; out[k + 1] = m / nn; out[k + 2] = u / nn;
      }
      yield;
    }
    cellPhase = out;
  }
  function* buildMultiScatter(haze) {
    if (!hazeLow) yield* hazeWeights();
    if (!cellPhase) yield* cellPhases();
    const bMw = MA.map(m => BETA_M * haze * m), bMew = bMw.map(b => b * MIE_EXT);
    // NT bands of the sphere's height, narrower near the horizon (x |x|):
    // in twilight the light comes from the lit air low on the horizon, and
    // 8 even bands, the nearest 3.6 degrees off, missed most of it (the sky
    // of nautical twilight came out 3 to 5 times too dark). Each band counts
    // by its share of the sphere (wa).
    // Three gatherings, each an order of scattering: the sun's light scattered
    // once (pass 0), that light scattered on (pass 1: the second order), and
    // that again (pass 2: the third). Each order is scattered on by each
    // phase function, from its own spread (its shape and its aerosol's views),
    // and the ground gives back each order's light from above. The orders
    // after the third follow as a geometric series whose ratio is, at each
    // height and wavelength, the third's over the second's under a high sun
    // (ratio, below). (A series from the first order alone, Hillaire's,
    // takes the light around a point as even: near the ground half of it,
    // from below, is dark, and the orders above it fed by brighter air; the
    // table's mean light at sea level was 0.85 to 0.92 of the reference's by
    // day, 0.74 to 0.83 at haze 4.)
    const NS = 14, n = NT * NP, NC = NMU * NH;
    const Ld = new Float64Array(n * NW);           // the light along each of the gathering's directions
    // Each order's light: the mean (L), from above times the cosine (U), the lean (XH, XV), the second moments
    // less an even light's (SH, SV, SC), and what the aerosol scatters towards each view at SHAPE_W (HZ).
    const ord = [0, 1, 2].map(() => ({ L: new Float64Array(NC * NW), U: new Float64Array(NC * NW), XH: new Float64Array(NC * NW),
      XV: new Float64Array(NC * NW), SH: new Float64Array(NC * NW), SV: new Float64Array(NC * NW), SC: new Float64Array(NC * NW),
      HZ: new Float64Array(NC * HZ_N * 4) }));
    // Of the order being scattered on, at SHAPE_W: what the aerosol scatters towards each view over its mean
    // light, and its shape (as hazeData and the shape's parts of msData are of all the light).
    const hazeSrc = new Float32Array(NC * HZ_N * 4), shapeSrc = new Float32Array(NC * 3 * 4);
    const hz = new Float64Array(NW), sh = new Float64Array(NW), q4 = new Float64Array(8);
    // Between the four wavelengths SHAPE_W, as the shader reads them (twelve from four).
    const SHAPE_AT = [[0, 0], [0, 0.25], [0, 0.5], [0, 0.75], [1, 0], [1, 1 / 3], [1, 2 / 3], [1, 1], [2, 0.25], [2, 0.5], [2, 0.75], [2, 1]];
    const SHAPE_C = SHAPE_AT.map(([c]) => c), SHAPE_F = SHAPE_AT.map(([, f]) => f);
    // What the aerosol (into hz) and the air (into sh: its phase function's part over an even light's) at
    // height h, the sun's cosine mus there, scatter towards a view (its cosines along the sun's side, ch,
    // and from the vertical, cv) of the order being scattered on, over its mean.
    const readShape = (h, mus, ch, cv) => {
      const x = msColumn(mus), y = Math.sqrt(Math.min(1, Math.max(0, h / (RT - RG)))) * (NH - 1);
      const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
      const sv = Math.sqrt(Math.max(1 - cv * cv, 1e-12)), cz2 = Math.max(1 - ch * ch - cv * cv, 0);
      const fa = Math.sqrt(Math.min(1, Math.max(0, 0.5 - 0.5 * ch / sv))) * (HZ_NA - 1), fe = (Math.sign(cv) * Math.sqrt(Math.abs(cv)) + 1) * 0.5 * (HZ_NE - 1);
      const a0 = Math.min(Math.floor(fa), HZ_NA - 2), e0 = Math.min(Math.floor(fe), HZ_NE - 2), wa = fa - a0, we = fe - e0;
      const n00 = (e0 * HZ_NA + a0) * 4, n01 = n00 + 4, n10 = n00 + HZ_NA * 4, n11 = n10 + 4;
      const w00 = (1 - we) * (1 - wa), w01 = (1 - we) * wa, w10 = we * (1 - wa), w11 = we * wa;
      const qh = ch * ch - cz2, qv = cv * cv - cz2, qc = 2 * ch * cv;
      q4.fill(0);
      for (let k = 0; k < 4; k++) {
        const cell = (j0 + (k >> 1)) * NMU + i0 + (k & 1), wc = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy);
        const kh = cell * HZ_N * 4, ks = cell * 12;
        for (let c = 0; c < 4; c++) {
          q4[c] += wc * (hazeSrc[kh + n00 + c] * w00 + hazeSrc[kh + n01 + c] * w01 + hazeSrc[kh + n10 + c] * w10 + hazeSrc[kh + n11 + c] * w11);
          q4[4 + c] += wc * 0.75 * (shapeSrc[ks + c] * qh + shapeSrc[ks + 4 + c] * qv + shapeSrc[ks + 8 + c] * qc);
        }
      }
      for (let w = 0; w < NW; w++) {
        const c = SHAPE_C[w], f = SHAPE_F[w], c1 = Math.min(c + 1, 3);
        hz[w] = q4[c] + (q4[c1] - q4[c]) * f; sh[w] = q4[4 + c] + (q4[4 + c1] - q4[4 + c]) * f;
      }
    };
    // The points of the paths from one height (NT x NP x NS): where they are, their densities and depths, and
    // for the later orders the light's loss to them; and each path's end (pathHit, pathEnd, end*).
    const NQ = NT * NP * NS, ptX = new Float64Array(NQ), ptY = new Float64Array(NQ), ptR = new Float64Array(NQ),
      ptH = new Float64Array(NQ), ptB = new Float64Array(NQ), ptRay = new Float64Array(NQ), ptM = new Float64Array(NQ),
      ptO0 = new Float64Array(NQ), ptO1 = new Float64Array(NQ), ptO2 = new Float64Array(NQ), ptV = new Float64Array(NQ),
      ptT = new Float64Array(NQ * NW), pathHit = new Uint8Array(n), pathEnd = new Float64Array(n), endO0 = new Float64Array(n),
      endO1 = new Float64Array(n), endO2 = new Float64Array(n), endT = new Float64Array(n * NW), hazeHere = new Float64Array(HZ_N * n), LdS = new Float64Array(n * 4);
    const L2 = new Float64Array(NW), ds = [0, 0, 0];
    const U = new Float64Array(NW);                // the same, from above only, times the cosine
    const XH = new Float64Array(NW), XV = new Float64Array(NW);   // the same, times the direction (the lean)
    // The same, times the direction twice (the second moments: the sun's side, up, and the two together).
    const QH = new Float64Array(NW), QV = new Float64Array(NW), QC = new Float64Array(NW);
    // The order being scattered on at height h and sun cosine mus, read as the
    // shader reads the table: bilinear, clamped, between columns over msFall. Into here, by wavelength.
    const here = new Float64Array(NW);
    let src = null;
    const readPrev = (h, mus) => {
      const x = msColumn(mus);
      const y = Math.sqrt(Math.min(1, Math.max(0, h / (RT - RG)))) * (NH - 1);
      const i0 = Math.min(Math.floor(x), NMU - 2), j0 = Math.min(Math.floor(y), NH - 2), fx = x - i0, fy = y - j0;
      const k00 = (j0 * NMU + i0) * NW, k01 = k00 + NW, k10 = k00 + NMU * NW, k11 = k10 + NW;
      const fall = msFall(msMu(x)), f0 = (1 - fx) * fall / msFallAt[i0], f1 = fx * fall / msFallAt[i0 + 1];
      const w00 = f0 * (1 - fy), w01 = f1 * (1 - fy), w10 = f0 * fy, w11 = f1 * fy;
      for (let w = 0; w < NW; w++) here[w] = src[k00 + w] * w00 + src[k01 + w] * w01 + src[k10 + w] * w10 + src[k11 + w] * w11;
    };
    for (let pass = 0; pass < 3; pass++) {
      const O = ord[pass];
      if (pass > 0) {
        // The order before, to be scattered on: its light, and its own spread over its mean.
        const P = ord[pass - 1];
        src = P.L;
        for (let cell = 0; cell < NC; cell++) SHAPE_W.forEach((w, c) => {
          const k = cell * NW + w, l = P.L[k];
          shapeSrc[cell * 12 + c] = l > 0 ? P.SH[k] / l : 0; shapeSrc[cell * 12 + 4 + c] = l > 0 ? P.SV[k] / l : 0;
          shapeSrc[cell * 12 + 8 + c] = l > 0 ? P.SC[k] / l : 0;
          for (let v = 0; v < HZ_N; v++) hazeSrc[(cell * HZ_N + v) * 4 + c] = l > 0 ? P.HZ[(cell * HZ_N + v) * 4 + c] / l : 1;
        });
      }
      for (let j = 0; j < NH; j++) {
        const r = RG + Math.min(Math.max((RT - RG) * (j / (NH - 1)) ** 2, 0.01), RT - RG - 0.01);
        // The paths from this height do not depend on the sun: their points, the densities and the depths to
        // them, and for the later orders the light's loss to them, are made once a height for all the columns.
        const nb = pass > 0 ? 2 : 1;
        // The weights of the gathering's directions in what the aerosol at this height scatters towards each view.
        const lowShare = boundaryLayer(r - RG) / mieDensity(r - RG);
        for (let k = 0; k < HZ_N * n; k++) hazeHere[k] = lowShare * hazeLow[k] + (1 - lowShare) * hazeUp[k];
        for (let a = 0, q = 0; a < NT; a++) {
          const dy = band(a + 0.5), st = Math.sqrt(1 - dy * dy);
          for (let b = 0; b < NP; b += nb, q++) {
            const phi = Math.PI * (b + 0.5 * nb) / NP, dx = st * Math.cos(phi), dz = st * Math.sin(phi);
            const bq = r * dy, dg = bq * bq - (r * r - RG * RG);
            const hit = dy < 0 && dg >= 0;
            const tmax = hit ? -bq - Math.sqrt(dg) : -bq + Math.sqrt(bq * bq - (r * r - RT * RT));
            pathHit[q] = hit ? 1 : 0; pathEnd[q] = tmax;
            let o0 = 0, o1 = 0, o2 = 0, last = 0;
            for (let s = 0; s < NS; s++) {
              const f = (s + 1) / NS, t1 = tmax * f * f, dt = t1 - last, t = last + 0.5 * dt;
              last = t1;
              const px = dx * t, py = r + dy * t, pz = dz * t, rr = Math.hypot(px, py, pz);
              const h = Math.max(0, rr - RG);
              const dB = boundaryLayer(h) * dt, dR = Math.exp(-h / HR) * dt, dM = dB + mieUp(h) * dt;
              const dO = Math.max(0, 1 - Math.abs(h - 25) / 15) * dt;
              o0 += 0.5 * dR; o1 += 0.5 * dM; o2 += 0.5 * dO;
              const k = q * NS + s;
              ptX[k] = px; ptY[k] = py; ptR[k] = rr; ptH[k] = h; ptB[k] = dB; ptRay[k] = dR; ptM[k] = dM;
              ptO0[k] = o0; ptO1[k] = o1; ptO2[k] = o2; ptV[k] = (px * dx + py * dy + pz * dz) / rr;
              if (pass > 0) for (let w = 0; w < NW; w++) ptT[k * NW + w] = Math.exp(-(BR[w] * o0 + bMew[w] * o1 + BO[w] * o2));
              o0 += 0.5 * dR; o1 += 0.5 * dM; o2 += 0.5 * dO;
            }
            endO0[q] = o0; endO1[q] = o1; endO2[q] = o2;
            if (pass > 0) for (let w = 0; w < NW; w++) endT[q * NW + w] = Math.exp(-(BR[w] * o0 + bMew[w] * o1 + BO[w] * o2));
          }
        }
        for (let i = 0; i < NMU; i++) {
          const mus = msMu(i), sx = Math.sqrt(1 - mus * mus);
          L2.fill(0); U.fill(0); XH.fill(0); XV.fill(0); QH.fill(0); QV.fill(0); QC.fill(0); Ld.fill(0);
          for (let a = 0, q = 0; a < NT; a++) {
            // The later gatherings take every other azimuth, each for two: their light is spread wider.
            const dy = band(a + 0.5), st = Math.sqrt(1 - dy * dy), wa = (band(a + 1) - band(a)) * NT / 2 * nb;
            const up = Math.max(dy, 0);
            for (let b = 0; b < NP; b += nb, q++) {       // half the sphere; the rest mirrors it
              const phi = Math.PI * (b + 0.5 * nb) / NP, dx = st * Math.cos(phi);
              // The sun's light scattered once towards the point, with the
              // phase functions of the air and the aerosol: in twilight it
              // comes from the lit air towards the sun, scattered forwards.
              const cg = dx * sx + dy * mus, kp = ((i * NT + a) * NP + b) * 3;
              const pR = cellPhase[kp], pM = cellPhase[kp + 1], pU = cellPhase[kp + 2];
              const offset = (a * NP + b) * NW;
              const hit = pathHit[q] === 1, tmax = pathEnd[q];
              for (let s = 0; s < NS; s++) {
                const k = q * NS + s, rr = ptR[k], h = ptH[k], cs = (ptX[k] * sx + ptY[k] * mus) / rr;
                const dB = ptB[k], dR = ptRay[k], dM = ptM[k];
                if (pass === 0 && !sunDepth(rr, cs, ds)) continue;
                if (pass > 0) {
                  // The order before is scattered on towards the point by each phase function, not evenly.
                  const cv = ptV[k], ss = Math.sqrt(Math.max(1 - cs * cs, 1e-12));
                  readPrev(h, cs);
                  readShape(h, cs, (cg - cs * cv) / ss, cv);
                }
                for (let w = 0; w < NW; w++) {
                  let v;
                  if (pass === 0) {
                    v = wa * Math.exp(-(BR[w] * (ptO0[k] + ds[0]) + bMew[w] * (ptO1[k] + ds[1]) + BO[w] * (ptO2[k] + ds[2])))
                      * (BR[w] * dR * pR + bMw[w] * (dB * pM + (dM - dB) * pU));
                  } else {
                    v = wa * ptT[k * NW + w] * here[w] * (BR[w] * dR * (1 + sh[w]) + bMw[w] * dM * hz[w]);
                  }
                  if (v > 0) {
                    L2[w] += v;
                    Ld[offset + w] += v;
                    U[w] += v * up;
                  }
                }
              }
              if (hit) {
                // The ground's light: the sun's (pass 0), or the order before's light from above on it (over 4
                // pi), read between its columns over msFall; Lambert, ALBEDO.
                const c = (dx * tmax * sx + (r + dy * tmax) * mus) / RG;
                let ok = pass > 0 || (c > 0 && sunDepth(RG, c, ds));
                const x = msColumn(c), i0 = Math.min(Math.floor(x), NMU - 2), fx = x - i0;
                const fall = msFall(msMu(x)), f0 = (1 - fx) * fall / msFallAt[i0], f1 = fx * fall / msFallAt[i0 + 1];
                if (ok) for (let w = 0; w < NW; w++) {
                  const v = pass === 0
                    ? wa * Math.exp(-(BR[w] * (endO0[q] + ds[0]) + bMew[w] * (endO1[q] + ds[1]) + BO[w] * (endO2[q] + ds[2]))) * c * ALBEDO / Math.PI
                    : wa * endT[q * NW + w] * 4 * ALBEDO * (ord[pass - 1].U[i0 * NW + w] * f0 + ord[pass - 1].U[(i0 + 1) * NW + w] * f1);
                  L2[w] += v;
                  Ld[offset + w] += v;
                }
              }
              // The direction is the same for every point and the ground on this ray.
              // Take its moments once, then remove its weight for the aerosol below.
              // L2 and U keep their sample order for the camera's white balance.
              for (let w = 0; w < NW; w++) {
                const v = Ld[offset + w];
                XH[w] += v * dx;
                XV[w] += v * dy;
                QH[w] += v * dx * dx;
                QV[w] += v * dy * dy;
                QC[w] += v * dx * dy;
                Ld[offset + w] = v / wa;
                if (pass > 0) Ld[offset + NW + w] = Ld[offset + w];
              }
            }
          }
          const cell = j * NMU + i;
          {
            // What the aerosol at this height scatters of it towards each view.
            for (let d = 0; d < n; d++) for (let c = 0; c < 4; c++) LdS[d * 4 + c] = Ld[d * NW + SHAPE_W[c]];
            for (let v = 0; v < HZ_N; v++) {
              let h0 = 0, h1 = 0, h2 = 0, h3 = 0;
              for (let d = 0, kw = v * n; d < n; d++, kw++) {
                const wgt = hazeHere[kw];
                if (wgt > 0) { const kd = d * 4; h0 += wgt * LdS[kd]; h1 += wgt * LdS[kd + 1]; h2 += wgt * LdS[kd + 2]; h3 += wgt * LdS[kd + 3]; }
              }
              const kv = (cell * HZ_N + v) * 4;
              O.HZ[kv] += h0; O.HZ[kv + 1] += h1; O.HZ[kv + 2] += h2; O.HZ[kv + 3] += h3;
            }
          }
          for (let w = 0; w < NW; w++) {
            const k = cell * NW + w;
            O.L[k] = L2[w] / n; O.U[k] = U[w] / n; O.XH[k] = XH[w] / n; O.XV[k] = XV[w] / n;
            O.SH[k] = (QH[w] - L2[w] / 3) / n; O.SV[k] = (QV[w] - L2[w] / 3) / n; O.SC[k] = QC[w] / n;
          }
          yield;
        }
      }
    }
    // The three orders, and the rest as a series of the third's ratio over the second's.
    const all = new Float64Array(NC * NW), upAll = new Float64Array(NC * NW), leanH = new Float64Array(NC * NW), leanV = new Float64Array(NC * NW);
    const shapeH = new Float64Array(NC * NW), shapeV = new Float64Array(NC * NW), shapeC = new Float64Array(NC * NW);
    const tail = new Float64Array(NC * NW), hazeAll = new Float64Array(NC * HZ_N * 4);
    const [o1, o2, o3] = ord;
    // The series' ratio at each height and wavelength: the third order's over the second's under a high sun (the
    // sun's cosine 0.5 to 1). Far along the orders the ratio depends less on the source (it tends to the largest
    // eigenvalue of scattering in this air): in the reference the fourth order over the third near the sea with
    // the sun on the horizon is 0.42 in the blue, as under a high sun, where the third over the second is 0.47.
    // Deeper in twilight the later orders grow (the page's fourth over third near the sea 0.45 to 0.47 in the blue
    // at 8 to 12 degrees down) and the tail falls 3 to 6 % short there; the views at 8 and 10 down are at or above
    // the reference all the same (docs/design.md).
    // The third over the second at the point itself took the tail 1.2 to 1.6 times too bright there.
    const ratio = new Float64Array(NH * NW);
    for (let j = 0; j < NH; j++) for (let w = 0; w < NW; w++) {
      let a = 0, b = 0;
      for (let i = 0; i < NMU; i++) if (msMu(i) >= 0.5) { a += o3.L[(j * NMU + i) * NW + w]; b += o2.L[(j * NMU + i) * NW + w]; }
      ratio[j * NW + w] = b > 0 ? Math.min(a / b, MS_RATIO_MAX) : 0;
    }
    for (let k = 0; k < NC * NW; k++) {
      const t = tail[k] = 1 / (1 - ratio[Math.floor(k / (NMU * NW)) * NW + k % NW]);
      all[k] = o1.L[k] + o2.L[k] + o3.L[k] * t;
      upAll[k] = o1.U[k] + o2.U[k] + o3.U[k] * t;
      leanH[k] = o1.XH[k] + o2.XH[k] + o3.XH[k] * t;
      leanV[k] = o1.XV[k] + o2.XV[k] + o3.XV[k] * t;
      shapeH[k] = o1.SH[k] + o2.SH[k] + o3.SH[k] * t;
      shapeV[k] = o1.SV[k] + o2.SV[k] + o3.SV[k] * t;
      shapeC[k] = o1.SC[k] + o2.SC[k] + o3.SC[k] * t;
    }
    for (let cell = 0; cell < NC; cell++) for (let v = 0; v < HZ_N; v++) SHAPE_W.forEach((w, c) => {
      const kv = (cell * HZ_N + v) * 4 + c;
      hazeAll[kv] = o1.HZ[kv] + o2.HZ[kv] + o3.HZ[kv] * tail[cell * NW + w];
    });
    upData.set(upAll);
    // The clouds' table: by day the mean light; from 6 degrees down to -3
    // the light from above, in its own colour, as bright as the mean light.
    // By day the mean light stands for what lights a cloud besides the sun:
    // the sky, and the sunlit cloud and sea around it. Once the sun is down
    // only the sky is left. The colour was taken relative to the mean light
    // at a high sun, which kept that day's share of warm light into the
    // twilight: a deck under the blue sky after sunset came out grey-brown,
    // where photographs show it blue-grey.
    // The cirrus's table (ciSky): by day the mean light; as the sun goes
    // under the sheet's horizon (CI_SKY, the cosine of its height there),
    // the light that enters the sheet through its two faces, as bright as
    // the same light from all round would be: the light from above and from
    // below on a level surface (upAll, and upAll less the lean up), over
    // 2 pi. In twilight most of the mean light at the cirrus's height comes
    // from the glow on its own horizon, which reaches a sheet edgewise, over
    // tens of km of its ice, and is spent on the way. Lit by the mean light,
    // the cirrus in the Earth's shadow stood pale against the glow behind it
    // and lavender overhead (the glow's red with the sky's blue), where
    // photographs show it dark against the glow and blue-grey overhead.
    const lum = (a, k) => { let y = 0; for (let w = 0; w < NW; w++) y += WY[w] * a[k + w]; return y; };
    const c = new Float64Array(NW);
    for (let j = 0; j < NH; j++) {
      for (let i = 0; i < NMU; i++) {
        const mus = msMu(i), k = (j * NMU + i) * NW, fall = msFallAt[i];
        const cw = Math.min(1, Math.max(0, (0.1 - mus) / 0.15));
        const ci = Math.min(1, Math.max(0, (CI_SKY[0] - mus) / (CI_SKY[0] - CI_SKY[1])));
        for (let w = 0; w < NW; w++) c[w] = upAll[k + w];
        const y = lum(c, 0), scale = y > 0 ? lum(all, k) / y : 0;
        for (let w = 0; w < NW; w++) {
          msData[msIndex(j, i, w)] = all[k + w] / fall;
          msData[cloudIndex(j, i, w)] = (all[k + w] + cw * (c[w] * scale - all[k + w])) / fall;
          msData[leanIndex(0, j, i, w)] = leanH[k + w] / fall;
          msData[leanIndex(1, j, i, w)] = leanV[k + w] / fall;
          msData[ciSkyIndex(j, i, w)] = (all[k + w] + ci * (4 * upAll[k + w] - 2 * leanV[k + w] - all[k + w])) / fall;
        }
        for (let v = 0; v < HZ_N; v++) SHAPE_W.forEach((w, c) => {
          const kv = ((j * NMU + i) * HZ_N + v) * 4 + c;
          hazeData[hazeIndex(v % HZ_NA, Math.floor(v / HZ_NA), j, i, c)] = all[k + w] > 0 ? hazeAll[kv] / all[k + w] : 1;
        });
        SHAPE_W.forEach((w, c) => {
          const a = all[k + w];
          msData[shapeIndex(0, j, i, c)] = a > 0 ? shapeH[k + w] / a : 0;
          msData[shapeIndex(1, j, i, c)] = a > 0 ? shapeV[k + w] / a : 0;
          msData[shapeIndex(2, j, i, c)] = a > 0 ? shapeC[k + w] / a : 0;
        });
      }
    }
  }
export { RG, RT, HR, BETA_M, MIE_EXT, phaseR, phaseM, phaseUp, boundaryLayer, mieUp, NW, WL, BR, MA, BO, W, WY, WS, DEPTH_MU, DEPTH_R, depths, buildDepths, sunDepth, NMU, NH, msMu, msColumn, msFall, msFallAt, MS_GROUPS, msData, upData, msIndex, cloudIndex, HZ_NA, HZ_NE, hazeData, buildMultiScatter };
