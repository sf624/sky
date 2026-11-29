// Unit tests of the page's sun and moon on the UTC clock, read out of index.html: node --test tools/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSky } from '../ref/sky.mjs';

const S = loadSky();
const { RAD } = S;
const DEG = 1 / RAD;
const wrap180 = (x) => ((x % 360) + 540) % 360 - 180;
// The angle between two places given by longitude and latitude (degrees).
const apart = (l1, b1, l2, b2) => DEG * Math.acos(Math.min(1, Math.sin(b1 * RAD) * Math.sin(b2 * RAD)
  + Math.cos(b1 * RAD) * Math.cos(b2 * RAD) * Math.cos((l1 - l2) * RAD)));
const angle = (u, v) => DEG * Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
// A moment in UTC as the page takes it: the year, the day of the year (from 1) and the hours.
function moment(iso) {
  const t = new Date(iso), y = t.getUTCFullYear();
  const day = Math.floor((t - Date.UTC(y, 0, 1)) / 864e5) + 1;
  return [y, day, (t - Date.UTC(y, 0, day)) / 36e5];
}
// The moon (and the sun) as the page places them on the UTC clock, at latitude and longitude in degrees.
function sky(iso, lat = 35, lon = 135) {
  const [y, day, h] = moment(iso);
  const [sunLon, sidereal] = S.sunAndSidereal(y, day, h, lon);
  const [ra, dec] = S.fromEcliptic(sunLon);
  const moon = S.moonOnSky(y, day, h, lat * RAD, sidereal, sunLon);
  return { sunLon, sidereal, sun: S.onSky(dec, sidereal - ra, lat * RAD), moon };
}

test('moonPlace: the worked example of Meeus, chapter 47 (1992 April 12, 0h TD)', () => {
  // Meeus, "Astronomical Algorithms" (2nd ed., 1998), example 47.a: lambda 133.162655 (before nutation),
  // beta -3.229126 degrees, distance 368409.7 km, from the whole series; the page keeps its largest terms.
  const [l, b, km] = S.moonPlace((2448724.5 - 2451545) / 36525);
  assert.ok(Math.abs(wrap180(l * DEG - 133.162655)) < 0.005, `longitude ${l * DEG}`);
  assert.ok(Math.abs(b * DEG + 3.229126) < 0.005, `latitude ${b * DEG}`);
  assert.ok(Math.abs(km - 368409.7) < 50, `distance ${km}`);
});

// JPL Horizons (DE441), the geocentric moon: observer ecliptic longitude and latitude of date (apparent: with
// nutation, light-time and aberration) and range, at moments in UTC (quantities 31 and 20). Fetched 2026-11-29.
const HORIZONS = [
  ['2000-01-01T12:00:00Z', 223.3237860, 5.1707422, 0.00268998925442],
  ['2003-01-29T08:52:48Z', 270.7905110, -2.0606671, 0.00251805219537],
  ['2006-02-26T05:31:12Z', 312.0211093, -4.1533609, 0.00240268708381],
  ['2009-03-26T02:24:00Z', 358.5414109, 3.9406159, 0.00257146929952],
  ['2012-04-23T00:14:24Z', 51.7284435, 1.2219541, 0.00271638442264],
  ['2015-05-21T21:07:12Z', 107.0190407, -5.0661297, 0.00260427752137],
  ['2018-06-17T18:00:00Z', 141.2097789, 1.3216425, 0.00244322557794],
  ['2021-07-15T19:40:48Z', 182.9209239, 4.7465327, 0.00252584980342],
  ['2024-08-12T16:48:00Z', 231.1584503, -3.5561768, 0.00265887764733],
  ['2027-09-10T01:12:00Z', 282.4553063, -2.5006410, 0.00269701620767],
  ['2030-10-08T10:19:12Z', 339.1755451, 5.1017879, 0.00256936621113],
  ['2033-11-04T07:40:48Z', 6.5038077, 0.5062640, 0.00241101618734],
  ['2036-12-02T16:04:48Z', 59.2383670, -4.7882123, 0.00252384523277],
  ['2039-12-30T23:31:12Z', 104.0273483, 2.7100929, 0.00271277282741],
];

test('moonOnSky: within 0.02 degree and 100 km of JPL Horizons at 14 moments from 2000 to 2040', () => {
  let worst = [0, 0, 0, 0];
  for (const [iso, L, B, au] of HORIZONS) {
    const { moon } = sky(iso);
    const dl = Math.abs(wrap180(moon.lon * DEG - L)), db = Math.abs(moon.lat * DEG - B);
    const dsky = apart(moon.lon * DEG, moon.lat * DEG, L, B), dkm = Math.abs(moon.km - au * 149597870.7);
    worst = worst.map((w, i) => Math.max(w, [dl, db, dsky, dkm][i]));
    assert.ok(dsky < 0.02 && dkm < 100, `${iso}: longitude ${dl}, latitude ${db}, distance ${dkm} km`);
  }
  console.log(`# worst against Horizons: longitude ${worst[0].toFixed(4)}, latitude ${worst[1].toFixed(4)}, `
    + `on the sky ${worst[2].toFixed(4)} degrees, distance ${worst[3].toFixed(0)} km`);
});

test('moonOnSky: the parallax lowers the moon by up to a degree, the age follows the phase', () => {
  // At the horizon the moon seen from the surface is lower than from the centre by its horizontal parallax,
  // asin(R / distance): 0.9 to 1.0 degree. Overhead, by nothing.
  for (const iso of ['2024-03-01T00:00:00Z', '2024-03-08T06:00:00Z', '2024-03-15T12:00:00Z', '2024-03-22T18:00:00Z']) {
    const [y, day, h] = moment(iso);
    const [sunLon, sidereal] = S.sunAndSidereal(y, day, h, 135);
    // Every place on the earth at once: the latitude and the sidereal time put the moon at each height.
    for (let k = 0; k < 360; k += 3) {
      const m = S.moonOnSky(y, day, h, 35 * RAD, sidereal + k * RAD, sunLon);
      const [ra, dec] = S.fromEcliptic(m.lon, m.lat), g = S.onSky(dec, sidereal + k * RAD - ra, 35 * RAD);
      const drop = DEG * (Math.asin(g[1]) - Math.asin(m.dir[1]));
      const p = DEG * Math.asin(6378.14 / m.km) * Math.cos(Math.asin(g[1]));
      assert.ok(Math.abs(drop - p) < 0.01, `${iso} at ${k}: drop ${drop}, expected ${p}`);
    }
  }
  // Full moon 2024 March 25 07:00 UTC, new moon 2024 April 8 18:21 UTC (USNO phases of the moon).
  assert.ok(Math.abs(sky('2024-03-25T07:00:00Z').moon.age - 29.530588 / 2) < 0.1);
  const n = sky('2024-04-08T18:21:00Z').moon.age;
  assert.ok(Math.min(n, 29.530588 - n) < 0.05, `new moon age ${n}`);
});

test('the eclipses: the moon at the anti-solar point at lunar ones, on the sun at solar ones', () => {
  // Greatest eclipse in UT from NASA's eclipse pages (Espenak). Geocentric: within 1.5 degrees of the anti-solar
  // point at a lunar eclipse, within half a degree of the sun at a solar one (before parallax).
  for (const iso of ['2018-01-31T13:29:50Z', '2022-11-08T10:59:11Z', '2025-03-14T06:58:43Z', '2025-09-07T18:11:48Z']) {
    const { sunLon, moon } = sky(iso);
    const d = apart(moon.lon * DEG, moon.lat * DEG, sunLon * DEG + 180, 0);
    assert.ok(d < 1.5, `lunar eclipse ${iso}: ${d}`);
  }
  // Solar: geocentric within half a degree; seen from the point of greatest eclipse (with the parallax), the moon's
  // centre is on the sun's within 0.03 degree (there the centres all but meet; the margin holds the errors of the
  // sun and the moon).
  for (const [iso, lat, lon] of [['2017-08-21T18:25:32Z', 36.97, -87.67], ['2024-04-08T18:17:16Z', 25.29, -104.14],
    ['2023-10-14T17:59:26Z', 11.37, -83.10]]) {
    const { sunLon, sun, moon } = sky(iso, lat, lon);
    const d = apart(moon.lon * DEG, moon.lat * DEG, sunLon * DEG, 0), here = angle(sun, moon.dir);
    assert.ok(d < 0.5, `solar eclipse ${iso}: geocentric ${d}`);
    assert.ok(here < 0.03, `solar eclipse ${iso}: from the path ${here}`);
  }
});

test('the standstills: the moon reaches 28.5 degrees north in 2025 and rises 6 degrees farther north than on the ecliptic', () => {
  // The major lunar standstill of 2024-2025: the moon's declination reaches 23.44 + 5.14 degrees; at the minor one
  // of 2015, 23.44 - 5.14 (within the wobble of the orbit's tilt and the moon's own, some 0.4 degree). On the ecliptic alone
  // (the moon of the solar clock) never more than 23.44.
  const reach = (y) => {
    let top = 0, at = 0, flat = 0;
    for (let d = 1; d <= 365; d++) for (let h = 0; h < 24; h += 1) {
      const [sunLon, sidereal] = S.sunAndSidereal(y, d, h, 0);
      const m = S.moonOnSky(y, d, h, 0, sidereal, sunLon);
      const dec = DEG * S.fromEcliptic(m.lon, m.lat)[1], flatDec = DEG * S.fromEcliptic(m.lon)[1];
      if (dec > top) [top, at] = [dec, [d, h]];
      flat = Math.max(flat, flatDec);
    }
    return { top, at, flat };
  };
  const major = reach(2025), minor = reach(2015);
  assert.ok(major.top > 28.3 && major.top < 28.9, `2025: ${major.top}`);
  assert.ok(minor.top > 18.0 && minor.top < 18.9, `2015: ${minor.top}`);
  assert.ok(major.flat <= 23.44 + 1e-9 && minor.flat <= 23.44 + 1e-9);
  // Moonrise at 35 degrees north on the day of the northernmost moon of 2025: the azimuth (from north, towards
  // east) where the moon seen from the surface crosses the horizon; and that of the same moon put on the ecliptic.
  const rise = (onEcliptic) => {
    const [d] = major.at;
    let last = null;
    for (let h = -12; h < 24; h += 1 / 120) {
      const [sunLon, sidereal] = S.sunAndSidereal(2025, d, h, 0);
      const m = S.moonOnSky(2025, d, h, 35 * RAD, sidereal, sunLon);
      let v = m.dir;
      if (onEcliptic) {
        const [ra, dec] = S.fromEcliptic(m.lon);
        v = S.onSky(dec, sidereal - ra, 35 * RAD);
      }
      if (last && last[1] < 0 && v[1] >= 0) return DEG * Math.atan2(-v[0], -v[2]);   // x west, z south
      last = v;
    }
    throw new Error('no moonrise');
  };
  const real = rise(false), flat = rise(true);
  // asin of sin(dec) / cos(35) from north: 28.6 degrees, 54.3; 23.4 (at most), 61.0.
  assert.ok(Math.abs(real - 54.3) < 1.5, `rise ${real}`);
  assert.ok(flat - real > 5.5, `on the ecliptic ${flat}, real ${real}`);
  console.log(`# 2025: northernmost moon ${major.top.toFixed(2)} degrees (day ${major.at[0]}); at 35 N it rises at `
    + `${real.toFixed(1)} degrees from north, on the ecliptic at ${flat.toFixed(1)}; 2015: ${minor.top.toFixed(2)}`);
});

test('fromEcliptic: a point on the ecliptic is placed as before (latitude 0)', () => {
  // The solar clock's sun and moon go through it with no latitude: the same numbers as the formula without one.
  for (let l = -7; l < 7; l += 0.37) {
    const [ra, dec] = S.fromEcliptic(l);
    assert.equal(ra, Math.atan2(Math.cos(S.OBLIQUITY) * Math.sin(l), Math.cos(l)));
    assert.equal(dec, Math.asin(Math.sin(S.OBLIQUITY) * Math.sin(l)));
  }
});

// The clock switch (onClock, what setClock does): the moment, as [year, day, hours] on the other clock.
test('onClock: a switch across New Year moves the year, both ways', () => {
  // Solar time 03:00 on 1 January 2027 at 135 E is 18:03 UTC on 31 December 2026 (the day before, the year before).
  const [y1, d1, h1] = S.onClock('utc', 2027, 1, 3, 135);
  assert.deepEqual([y1, d1], [2026, 365]);
  assert.ok(Math.abs(h1 - 18.05) < 0.02, `hours ${h1}`);
  // 20:00 on 31 December 2026 at 120 W is 04:03 UTC on 1 January 2027; there the moon is 23.5 days old.
  const [y2, d2, h2] = S.onClock('utc', 2026, 365, 20, -120);
  assert.deepEqual([y2, d2], [2027, 1]);
  assert.ok(Math.abs(h2 - 4.05) < 0.02, `hours ${h2}`);
  const [sunLon, sidereal] = S.sunAndSidereal(y2, d2, h2, -120);
  const real = sky(new Date(Date.UTC(2027, 0, 1) + h2 * 36e5).toISOString(), 35, -120).moon.age;
  const age = S.moonOnSky(y2, d2, h2, 35 * RAD, sidereal, sunLon).age;
  assert.ok(Math.abs(age - real) < 1e-6 && Math.abs(age - 23.5) < 0.1, `age ${age}, at that moment ${real}`);
  // And back: the UTC moments on the year's ends to solar time.
  assert.deepEqual(S.onClock('solar', 2026, 365, 18.05163, 135).slice(0, 2), [2027, 1]);
  assert.deepEqual(S.onClock('solar', 2027, 1, 4.05493, -120).slice(0, 2), [2026, 365]);
});

test('onClock: leap years take their own count of days', () => {
  // 1 January 2025, 03:00 solar at 135 E: 31 December 2024, day 366. And day 366 of 2024, 23:00 UTC: 1 January 2025.
  assert.deepEqual(S.onClock('utc', 2025, 1, 3, 135).slice(0, 2), [2024, 366]);
  assert.deepEqual(S.onClock('solar', 2024, 366, 23, 135).slice(0, 2), [2025, 1]);
  // 1 March of a leap year is day 61 on both clocks at noon on the prime meridian.
  assert.deepEqual(S.onClock('utc', 2024, 61, 12, 0).slice(0, 2), [2024, 61]);
  // 1 January 2100, 03:00 solar at 135 E: 31 December 2099, day 365 (2100 is not a leap year).
  assert.deepEqual(S.onClock('utc', 2100, 1, 3, 135).slice(0, 2), [2099, 365]);
});

test('onClock: solar -> UTC -> solar comes back to the same year, day and time', () => {
  let worst = 0;
  for (const year of [2023, 2024, 2026, 2100]) {
    const n = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 864e5;
    for (const day of [1, 2, 59, 60, 61, 180, n - 1, n]) for (const hours of [0, 0.5, 3, 11.99, 12, 20, 23.9]) {
      for (const lon of [-180, -120, -0.1, 0, 135, 179.9]) {
        const back = S.onClock('solar', ...S.onClock('utc', year, day, hours, lon), lon);
        assert.deepEqual(back.slice(0, 2), [year, day], `${year} ${day} ${hours} at ${lon}: ${back}`);
        worst = Math.max(worst, Math.abs(back[2] - hours));
      }
    }
  }
  assert.ok(worst < 1e-5, `time off by ${worst} hours`);
});
