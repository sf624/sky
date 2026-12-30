import { RAD, ALT_MIN } from './constants.js';
import { state } from './state.js';
import { LAND_ON } from './flags.js';
import { landAxes, landPlace } from './world.js';
import { YEAR } from './celestial.js';

  const time = document.getElementById('time'), moon = document.getElementById('moon');
  const date = document.getElementById('date'), dateOut = document.getElementById('dateOut');
  const haze = document.getElementById('haze'), play = document.getElementById('play');
  const timeOut = document.getElementById('timeOut'), moonOut = document.getElementById('moonOut');
  const hazeOut = document.getElementById('hazeOut');
  const alt = document.getElementById('alt'), altOut = document.getElementById('altOut');
  const actualHeight = document.getElementById('altActual');
  const cloudOut = document.getElementById('cloudOut');
  const wind = document.getElementById('wind'), windOut = document.getElementById('windOut');
  const speed = document.getElementById('speed'), speedOut = document.getElementById('speedOut');
  const cirrusOut = document.getElementById('cirrusOut');
  const midOut = document.getElementById('midOut');
  const lat = document.getElementById('lat'), latOut = document.getElementById('latOut');
  const lon = document.getElementById('lon'), lonOut = document.getElementById('lonOut');
  const clockSelect = document.getElementById('clock');
  // ?land=1: one read-only line under the longitude says where the eye is and the local solar time there: the
  // place the land code holds (landPlace), and the hour angle of the sun that the picture draws (state.sun, in the
  // eye's axes, to the Earth's by landAxes) at that place. The sliders stay the start's. Written when it changes.
  let landLine = null, landLineText = '', landLineAt = -1e9;
  if (LAND_ON) {
    landLine = document.createElement('div');
    landLine.id = 'landOut';
    landLine.className = 'land-line';
    lon.closest('label').after(landLine);
  }
  const landSayPlace = (now, force) => {
    if (!landLine) return;
    const lifted = state.alt > state.selectedAlt;
    const visible = !actualHeight.hidden;
    if (visible !== lifted) {
      actualHeight.hidden = !lifted;
      for (const field of [alt, altOut]) {
        if (lifted) field.setAttribute('aria-describedby', 'altActual');
        else field.removeAttribute('aria-describedby');
      }
    }
    if (!force && visible === lifted && now - landLineAt < 250) return;
    if (lifted) {
      const value = TEXT[LANG].lifted(altText(state.alt), altText(ALT_MIN));
      if (actualHeight.textContent !== value) actualHeight.textContent = value;
    }
    landLineAt = now;
    const F = landAxes(), s = state.sun, [la, lo] = landPlace();
    const sx = F[0] * s[0] + F[3] * s[1] + F[6] * s[2], sy = F[1] * s[0] + F[4] * s[1] + F[7] * s[2];
    const hours = 12 + (lo - Math.atan2(sy, sx)) / (15 * RAD);
    const m = ((Math.floor(((hours % 24 + 24) % 24) * 60 + 1e-6) % 1440) + 1440) % 1440;
    const r = x => Math.round(x * 10) / 10;
    let lon180 = (lo / RAD + 180) % 360;
    lon180 = (lon180 < 0 ? lon180 + 360 : lon180) - 180;
    if (lon180 === -180) lon180 = 180;
    const text = TEXT[LANG].landLine(r(la / RAD), r(lon180), String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
    if (text !== landLineText) landLine.textContent = landLineText = text;
  };
  function showLabels() {
    const T = TEXT[LANG];
    landSayPlace(0, true);
    // Hours and minutes, as a clock shows them (the minute that has begun).
    const e = state.elev, t = state.time % 24, m = Math.floor(t * 60 + 1e-6);
    const clock = String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    // (Morning: the sun in the east, before it is highest.)
    timeOut.textContent = clock + (state.clock === 'utc' ? ' UTC ' : ' ') + (e < -18 ? T.night : e < -12 ? T.astronomical
      : e < -6 ? T.nautical : e < -0.4 ? T.civil : e < 6 ? (state.sun[0] < 0 ? T.morning : T.evening) : T.day);
    latOut.textContent = T.latText(state.lat);
    lonOut.textContent = T.lonText(state.lon);
    // Longitude places us relative to the magnetic poles on either clock.
    lon.parentNode.title = state.clock === 'solar' ? T.lonSolar : '';
    // On the UTC clock the moon is the moon of the moment: its age is shown, not set.
    moon.disabled = state.clock === 'utc';
    moon.parentNode.title = moon.disabled ? T.moonUTC : '';
    if (moon.disabled) moon.value = state.moonAge;
    const cal = new Date(YEAR, 0, state.day);
    dateOut.textContent = T.dateText(cal.getMonth() + 1, cal.getDate());
    const a = state.moonAge;
    moonOut.textContent = a < 1.5 || a > 28 ? T.newMoon : Math.abs(a - 7.4) < 1 ? T.firstQuarter
      : Math.abs(a - 14.8) < 1 ? T.fullMoon : Math.abs(a - 22.1) < 1 ? T.lastQuarter : T.moonAge(a.toFixed(0));
    hazeOut.textContent = T.hazes[state.haze < 0.5 ? 0 : state.haze < 1.5 ? 1 : state.haze < 3 ? 2 : 3];
    if (document.activeElement !== altOut) altOut.value = altText(state.selectedAlt);
    alt.setAttribute('aria-valuetext', altText(state.selectedAlt));      // (a screen reader reads the height, not the slider's place)
    cloudOut.textContent = T.clouds[state.cloud < 0.02 ? 0 : state.cloud < 0.35 ? 1 : state.cloud < 0.65 ? 2 : state.cloud < 0.9 ? 3 : 4];
    windOut.textContent = state.wind.toFixed(0) + ' m/s';
    speedOut.textContent = speedText(state.speed).join(' ');
    speed.setAttribute('aria-valuetext', speedOut.textContent);
    cirrusOut.textContent = T.cirri[state.cirrus < 0.02 ? 0 : state.cirrus < 0.35 ? 1 : state.cirrus < 0.7 ? 2 : 3];
    midOut.textContent = T.cirri[state.mid < 0.02 ? 0 : state.mid < 0.35 ? 1 : state.mid < 0.7 ? 2 : 3];
  }
  const altText = h => h < 20 ? Math.round(h * 100) * 10 + ' m' : h < 100 ? h.toFixed(1) + ' km' : Math.round(h) + ' km';
  const speedText = v => Math.round(v) < 10000 ? [v.toFixed(0), 'km/h'] : [(v / 3600).toFixed(2), 'km/s'];
  const hero = document.querySelector('.hero'), panel = document.querySelector('.panel');
  const fsButton = document.querySelector('.fs'), langSelect = document.getElementById('lang');
export { time, moon, date, haze, play, alt, altOut, wind, speed, lat, lon, clockSelect, landSayPlace, showLabels, altText, speedText, hero, panel, fsButton, langSelect };
