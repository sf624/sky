// The page's places of the sun, the moon and the stars, taken from index.html
// itself (from onSky to moonOnSky, up to horizonDip: the clocks too), for the unit tests.
// (Up to horizonDip's comment: since step 3b of #4, celestial's comment stands in another module,
// js/celestial.js, and horizonDip follows moonOnSky in js/astronomy.js.)
import { PAGE, pageText } from './air.mjs';

export function loadSky(indexPath = PAGE) {
  const text = pageText(indexPath);
  const a = text.indexOf('  // Local direction of a point at declination dec');
  const b = text.indexOf('  // How far the horizon of an eye at height alt', a);
  const rad = /^ {2}const RAD = .*$/m.exec(text), obl = /^ {2}const OBLIQUITY = .*$/m.exec(text);
  if (a < 0 || b < a || !rad || !obl) throw new Error('sky block not found in ' + indexPath);
  const src = rad[0] + '\n' + obl[0] + '\n' + text.slice(a, b) + `
  return { RAD, OBLIQUITY, onSky, fromEcliptic, j2000Days, sunAndSidereal, solarHours, onClock, moonPlace, moonOnSky };`;
  return new Function(src)();
}
