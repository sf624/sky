import { RAD, OBLIQUITY } from './constants.js';
import { RG } from './atmosphere.js';

  // Local direction of a point at declination dec and hour angle H, seen
  // from latitude lat (radians).
  const onSky = (dec, H, lat) => [
    Math.cos(dec) * Math.sin(H),
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H),
    Math.sin(lat) * Math.cos(dec) * Math.cos(H) - Math.cos(lat) * Math.sin(dec)];
  // Right ascension and declination of a point at ecliptic longitude lon
  // and latitude lat (0 at first: on the ecliptic).
  const fromEcliptic = (lon, lat = 0) => [
    Math.atan2(Math.cos(OBLIQUITY) * Math.sin(lon) - Math.tan(lat) * Math.sin(OBLIQUITY), Math.cos(lon)),
    Math.asin(Math.sin(lat) * Math.cos(OBLIQUITY) + Math.cos(lat) * Math.sin(OBLIQUITY) * Math.sin(lon))];
  // The sun's ecliptic longitude and the local sidereal time (radians) at a
  // moment in UTC: day (of the year, from 1) and hours, at longitude lonDeg.
  // The low-precision formulas of the Astronomical Almanac (section C, "Sun":
  // good to 0.01 degree; the sidereal time from Greenwich mean sidereal time),
  // n days from J2000.0. 69 s between TT and UTC are left out.
  const j2000Days = (year, day, hours) => (Date.UTC(year, 0, day) - Date.UTC(2000, 0, 1, 12)) / 864e5 + hours / 24;
  function sunAndSidereal(year, day, hours, lonDeg) {
    const n = j2000Days(year, day, hours);
    const g = (357.528 + 0.9856003 * n) * RAD;            // mean anomaly
    const L = 280.460 + 0.9856474 * n;                    // mean longitude, degrees
    const sunLon = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    const sidereal = (280.46061837 + 360.98564736629 * n + lonDeg) * RAD;
    return [sunLon, sidereal];
  }
  // The local apparent solar time (hours, 0 to 24) at that moment and place.
  function solarHours(year, day, hours, lonDeg) {
    const [sunLon, sidereal] = sunAndSidereal(year, day, hours, lonDeg);
    const H = sidereal - fromEcliptic(sunLon)[0];
    return ((H / (15 * RAD) + 12) % 24 + 24) % 24;
  }
  // The same moment on the other clock: the year, the day of the year and
  // the hours on clock to ('utc' or 'solar') of the moment that is day and
  // hours of year on the other one, at longitude lonDeg. To UTC: the mean
  // time, then the equation of time, twice over; to solar time: the
  // apparent solar time of that moment. Hours past the day's ends move the
  // day, and past the year's ends the year (with its own count of days).
  const wrap12 = h => h - 24 * Math.round(h / 24);
  function onClock(to, year, day, hours, lonDeg) {
    let h;
    if (to === 'utc') {
      h = hours - lonDeg / 15;
      for (let i = 0; i < 2; i++) h += wrap12(hours - solarHours(year, day, h, lonDeg));
    } else {
      const mean = hours + lonDeg / 15;
      h = mean + wrap12(solarHours(year, day, hours, lonDeg) - mean);
    }
    // (A hair before midnight is midnight: the round trip lands there.)
    const k = Math.floor(h / 24 + 1e-9), at = new Date(Date.UTC(year, 0, day + k)), y = at.getUTCFullYear();
    return [y, Math.round((at - Date.UTC(y, 0, 1)) / 864e5) + 1, Math.max(0, h - 24 * k)];
  }
  // The moon's geocentric place at T Julian centuries (of TT) from J2000.0:
  // ecliptic longitude and latitude (radians, of the mean equinox of the
  // date) and distance (km). The largest terms of the series in Meeus,
  // "Astronomical Algorithms" (2nd ed., 1998), chapter 47, abridged there
  // from the ELP-2000/82 lunar theory (Chapront-Touze and Chapront, 1983;
  // see THIRD_PARTY_NOTICES.md): the first 32 of the 60 rows of its table of
  // longitude and distance, 29 of the 60 of latitude, and its additive
  // terms, typed in; within 0.01 degree of JPL Horizons
  // (tools/test/moon.test.mjs). Each row: the
  // multiples of D (the moon's elongation), M (the sun's anomaly), M' (the
  // moon's anomaly) and F (its argument of latitude), then longitude (1e-6
  // degree) and distance (m).
  const MOON_LR = [
    [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
    [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
    [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
    [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
    [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
    [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
    [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
    [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
    [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
    [0, 1, -2, 0, -2689, -7003], [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056],
    [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
  ];
  // Latitude: the multiples, then 1e-6 degree.
  const MOON_B = [
    [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
    [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
    [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
    [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211],
    [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870], [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794],
    [0, 0, 0, 3, -1749], [0, 1, -1, 1, -1565], [1, 0, 0, 1, -1491], [0, 1, 1, 1, -1475],
    [0, 1, 1, -1, -1410], [0, 1, 0, -1, -1344], [1, 0, 0, -1, -1335], [0, 0, 3, 1, 1107],
    [4, 0, 0, -1, 1021],
  ];
  function moonPlace(T) {
    const deg = (a, b, c = 0, d = 0, e = 0) => (a + b * T + c * T * T + d * T ** 3 + e * T ** 4) * RAD;
    const Lp = deg(218.3164477, 481267.88123421, -0.0015786, 1 / 538841, -1 / 65194000);
    const D = deg(297.8501921, 445267.1114034, -0.0018819, 1 / 545868, -1 / 113065000);
    const M = deg(357.5291092, 35999.0502909, -0.0001536, 1 / 24490000);
    const Mp = deg(134.9633964, 477198.8675055, 0.0087414, 1 / 69699, -1 / 14712000);
    const F = deg(93.2720950, 483202.0175233, -0.0036539, -1 / 3526000, 1 / 863310000);
    const A1 = deg(119.75, 131.849), A2 = deg(53.09, 479264.290), A3 = deg(313.45, 481266.484);
    // The terms with the sun's anomaly shrink as the earth's orbit grows rounder.
    const E = 1 - 0.002516 * T - 0.0000074 * T * T;
    let l = 0, r = 0, b = 0;
    for (const [d, m, mp, f, sl, sr] of MOON_LR) {
      const x = d * D + m * M + mp * Mp + f * F, e = E ** Math.abs(m);
      l += sl * e * Math.sin(x);
      r += sr * e * Math.cos(x);
    }
    for (const [d, m, mp, f, sb] of MOON_B) b += sb * E ** Math.abs(m) * Math.sin(d * D + m * M + mp * Mp + f * F);
    // Venus, Jupiter and the earth's flattening.
    l += 3958 * Math.sin(A1) + 1962 * Math.sin(Lp - F) + 318 * Math.sin(A2);
    b += -2235 * Math.sin(Lp) + 382 * Math.sin(A3) + 175 * Math.sin(A1 - F) + 175 * Math.sin(A1 + F)
      + 127 * Math.sin(Lp - Mp) - 115 * Math.sin(Lp + Mp);
    return [Lp + l * 1e-6 * RAD, b * 1e-6 * RAD, 385000.56 + r / 1000];
  }
  // The moon on the UTC clock, at a moment in UTC (as sunAndSidereal) seen
  // from latitude lat (radians) at the local sidereal time: its geocentric
  // place (moonPlace; TT is UTC plus some 69 s, DELTA_T), its direction in
  // the local sky from the earth's surface, and its age, the days its
  // longitude has run ahead of the sun's (sunLon) at the mean month's pace
  // (LUNATION, days).
  // The parallax takes the earth as a sphere (EARTH_KM) and the eye at the
  // surface: from the eye's 13 km the moon moves 0.002 degree more.
  const DELTA_T = 69, EARTH_KM = 6378.14, LUNATION = 29.530588;
  function moonOnSky(year, day, hours, lat, sidereal, sunLon) {
    const T = (j2000Days(year, day, hours) + DELTA_T / 86400) / 36525;
    const [lon, eclLat, km] = moonPlace(T);
    const [ra, dec] = fromEcliptic(lon, eclLat);
    const g = onSky(dec, sidereal - ra, lat), d = km / EARTH_KM;
    const v = [g[0] * d, g[1] * d - 1, g[2] * d], len = Math.hypot(...v);
    const ahead = ((lon - sunLon) / (2 * Math.PI) % 1 + 1) % 1;
    // The angle between the sun and the moon seen from the earth's centre.
    const elong = Math.acos(Math.cos(eclLat) * Math.cos(lon - sunLon)) / RAD;
    return { dir: v.map(x => x / len), lon, lat: eclLat, km, age: ahead * LUNATION, elong };
  }
  const moonAgeOn = (year, day) => {
    const jd = Date.UTC(year, 0, day, 3) / 864e5 + 2440587.5;       // noon in Japan
    return ((jd - 2451550.26) % LUNATION + LUNATION) % LUNATION;
  };
  // How far the horizon of an eye at height alt (km) lies under the level,
  // in degrees: 0 on the ground, 3.4 at 11 km, 10.1 at 100, 19.8 at 400.
  const horizonDip = alt => Math.acos(RG / (RG + Math.max(alt, 0))) / RAD;
export { onSky, fromEcliptic, sunAndSidereal, onClock, LUNATION, moonOnSky, moonAgeOn, horizonDip };
