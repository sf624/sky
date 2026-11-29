// The page's places of the sun, the moon and the stars, taken from index.html
// itself (from onSky to moonOnSky, before celestial: the clocks too), for the unit tests.
import fs from 'node:fs';
import { PAGE } from './air.mjs';

export function loadSky(indexPath = PAGE) {
  const text = fs.readFileSync(indexPath, 'utf8');
  const a = text.indexOf('  // Local direction of a point at declination dec');
  const b = text.indexOf('  // Where the sun, the moon and the stars are on state.day');
  const rad = /^ {2}const RAD = .*$/m.exec(text), obl = /^ {2}const OBLIQUITY = .*$/m.exec(text);
  if (a < 0 || b < a || !rad || !obl) throw new Error('sky block not found in ' + indexPath);
  const src = rad[0] + '\n' + obl[0] + '\n' + text.slice(a, b) + `
  return { RAD, OBLIQUITY, onSky, fromEcliptic, j2000Days, sunAndSidereal, solarHours, onClock, moonPlace, moonOnSky };`;
  return new Function(src)();
}
