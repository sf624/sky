import { RAD, LIGHT_SWAP } from './constants.js';
import { state } from './state.js';
import { onSky, fromEcliptic, sunAndSidereal, moonOnSky, horizonDip } from './astronomy.js';
import { LAND_ON } from './flags.js';
import { landSkyDue, landSky, PLACED, farElev } from './world.js';
  // Where the sun, the moon and the stars are on state.day (and dayShift) at
  // state.time, seen from state.lat. On the solar clock (at first) the time
  // is local solar time, the sun due north or south at 12:00, and the sun
  // runs evenly along the ecliptic, at longitude 0 on day 80: the longitude
  // does not matter. On the UTC clock the date and the time are UTC (of
  // YEAR, the date slider's): the sun and the sidereal time come from the
  // moment (sunAndSidereal), and state.lon places the observer; the moon is
  // the moon of the moment, and state.moonAge is set from it.
  // (With ?land=1 the sky is placed for the tables (state.placed) when what
  // makes it but the way flown has changed, or the axes have turned by
  // LAND_SKY_STEP since (flown: the flight's placing, see LUT_SPREAD).)
  let landBase = null;
  function celestial() {
    const lat = state.lat * RAD;
    // (With ?land=1, as seen from the place the way flown has reached: landSky.)
    const turn = v => LAND_ON ? landSky(v) : v;
    let lon, H, siderealTime, sunRA, sunDec;
    if (state.clock === 'utc') {
      [lon, siderealTime] = sunAndSidereal(YEAR, state.day, state.time, state.lon);
      [sunRA, sunDec] = fromEcliptic(lon);
      H = siderealTime - sunRA;
    } else {
      lon = (state.day + state.dayShift - 80) / 365.25 * 2 * Math.PI;   // the sun on the ecliptic; 0 in March
      [sunRA, sunDec] = fromEcliptic(lon);
      H = (state.time - 12) * 15 * RAD;                // hour angle of the sun
      siderealTime = H + sunRA;
    }
    state.sun = turn(onSky(sunDec, H, lat));
    state.elev = Math.asin(state.sun[1]) / RAD;
    // A light below the horizon still lights air in view: seen from the
    // ground, until it is some 18 degrees down. From a height, all in view
    // (the ground and the air up to its top) lies up to horizonDip(alt)
    // further round the planet towards the light, and there the light
    // stands that much higher: air at height z beyond the limb, at
    // horizonDip(alt) + horizonDip(z) from under the eye, is lit while
    // e + horizonDip(alt) > -2 horizonDip(z), the ground's rule for e at
    // every z. So the light's height is counted from the eye's horizon,
    // e + horizonDip(alt): on the ground the light's own height, from
    // 400 km 19.8 degrees more (with the sun 21 degrees down there, the
    // limb towards it is in daylight). It fades out between 18 and 21
    // degrees under that horizon, where nothing in view is lit by more
    // than the airglow, rather than stopping at once: no step shows. The
    // fade only saves work (the shader skips the light's march where
    // uSunI is 0), where its light cannot be seen. The same for the sun
    // and the moon. (state.alt moves in a climb: each fresh frame comes
    // here, a frame after the altitude moved.)
    const lit = e => { const f = Math.min(1, Math.max(0, (e + horizonDip(state.alt) + 21) / 3)); return f * f * (3 - 2 * f); };
    state.sunOn = lit(state.elev);
    // On the solar clock the moon runs ahead of the sun along the ecliptic
    // by its age (the slider's). On the UTC clock it is the moon of the
    // moment (moonOnSky), and its age is what the panel shows.
    let alpha;
    if (state.clock === 'utc') {
      const m = moonOnSky(YEAR, state.day, state.time, lat, siderealTime, lon);
      state.moon = turn(m.dir);
      state.moonAge = m.age;
      alpha = 180 - m.elong;
    } else {
      const elong = state.moonAge / 29.53 * 360;
      const [moonRA, moonDec] = fromEcliptic(lon + elong * RAD);
      state.moon = turn(onSky(moonDec, siderealTime - moonRA, lat));
      alpha = Math.abs(180 - elong);
    }
    // Moonlight: 2.5e-6 of sunlight at full moon, falling off steeply with the phase
    // angle alpha, 180 degrees less the moon's elongation (the phase law in
    // Krisciunas and Schaefer, 1991).
    const moonI = 2.5e-6 * 10 ** (-0.4 * (0.026 * alpha + 4e-9 * alpha ** 4));
    // It is there at every hour, by day too: the day's sky hides it.
    state.moonI = moonI * lit(Math.asin(state.moon[1]) / RAD);
    // One light for the clouds and the sea (one shadow map, one march
    // towards it): the sun, then the moon. Neither steps: the sun's share
    // fades out as it goes from LIGHT_SWAP[0] to LIGHT_SWAP[1] degrees, the
    // light turns to the moon there, and the moon's share comes in by
    // LIGHT_SWAP[2], and so do the shadows the clouds cast (uLightShare).
    // In between both are faint beside the light of the twilight's sky: the
    // sun lights only the farthest clouds towards it, and the moon's light
    // is weak beside the sky's (a full moon's 0.25 lux against some 10 to
    // 30 lux at -4.5 degrees).
    // (By the sun's height over the farthest place in view, farElev: from
    // orbit the clouds towards the sun are in its light long after it has
    // set under the eye, and the light turned to the moon with the sun 4.5
    // degrees down at the eye took the sun off the clouds along the limb.)
    const far = farElev(state.elev, state.alt), swap = far > LIGHT_SWAP[1];
    const share = swap ? (far - LIGHT_SWAP[1]) / (LIGHT_SWAP[0] - LIGHT_SWAP[1])
                       : (LIGHT_SWAP[1] - far) / (LIGHT_SWAP[1] - LIGHT_SWAP[2]);
    const f = Math.min(1, Math.max(0, share));
    state.light = swap ? state.sun : state.moon;
    state.lightShare = f * f * (3 - 2 * f);
    state.lightI = state.lightShare * (swap ? 1 : state.moonI);
    // Equatorial (J2000) to local axes, column-major: where the three
    // equatorial axes point now.
    state.sky.set(turn(onSky(0, siderealTime, lat)), 0);
    state.sky.set(turn(onSky(0, siderealTime - Math.PI / 2, lat)), 3);
    state.sky.set(turn([0, Math.sin(lat), -Math.cos(lat)]), 6);
    const base = LAND_ON && [state.clock, YEAR, state.day, state.time, state.dayShift, state.moonAge, state.lat, state.lon, state.alt].join();
    if (LAND_ON && (base !== landBase || landSkyDue())) {
      state.placed = Object.fromEntries(PLACED.map(k => [k, state[k]]));
      state.placed.flown = base === landBase;
      state.landSkyTurn.set(state.landTurn);
      landBase = base;
    }
  }
  // The date slider covers a year: ?year= (a whole number from YEAR_MIN to
  // YEAR_MAX), else this one. On the UTC clock it is the year of the moment.
  // The moon's age follows the date (mean lunation, counted from the new
  // moon of 6 January 2000), until it is moved.
  const YEAR_MIN = 1900, YEAR_MAX = 2100;
  const yearAsked = +(new URLSearchParams(location.search).get('year') || NaN);
  const yearGiven = Number.isInteger(yearAsked) && yearAsked >= YEAR_MIN && yearAsked <= YEAR_MAX;
  let YEAR = yearGiven ? yearAsked : new Date().getFullYear();
  const setYEAR = v => { YEAR = v; };
export { celestial, YEAR_MIN, YEAR_MAX, yearGiven, YEAR, setYEAR };
