import { pitchLimit } from './cupola.js';
import { RAD, HERO_PIXELS, CRUISE, ALT_MIN, ALT_LINEAR, ALT_MAX, ALT_STEP, ALT_LOG_STEPS, WEATHER_KM } from './constants.js';
import { setHeroPixels } from './sizes.js';
import { setLow, MID_RANGE, setMid, state } from './state.js';
import { onClock, LUNATION } from './astronomy.js';
import { params, LAND_ON } from './flags.js';
import { climate, loadClimate, weatherOrigin } from './climate.js';
import { bigWrap } from './world.js';
import { celestial, YEAR_MIN, YEAR_MAX, YEAR, setYEAR } from './celestial.js';
import { time, moon, date, haze, play, alt, altOut, wind, speed, lat, lon, clockSelect, showLabels, altText } from './labels.js';
import { wrap, loaded, update } from './loop.js';
  const moonAgeOn = day => {
    const jd = Date.UTC(YEAR, 0, day, 3) / 864e5 + 2440587.5;       // noon in Japan
    return ((jd - 2451550.26) % LUNATION + LUNATION) % LUNATION;
  };
  // A leap year has 366 days. The sun's declination takes the day number as it is.
  const setYear = y => {
    setYEAR(Math.min(YEAR_MAX, Math.max(YEAR_MIN, y)));
    date.max = Math.round((new Date(YEAR + 1, 0, 1) - new Date(YEAR, 0, 1)) / 864e5);
  };
  setYear(YEAR);
  // The day of the year of a moment, in local time, whatever the hour. Local
  // midnights are a whole number of days apart only up to a clock change: round.
  const dayOf = d => Math.min(+date.max,
    Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 0)) / 864e5));
  if (!date.hasAttribute('value')) date.value = dayOf(new Date());
  if (!moon.hasAttribute('value')) moon.value = moonAgeOn(+date.value);
  date.addEventListener('input', () => { moon.value = moonAgeOn(+date.value); });
  // Each slider sets its own part of the state: moving one does not round
  // the others (while playing, the time and the moon's age run unrounded).
  const sliders = { time: 'time', date: 'day', moon: 'moonAge', haze: 'haze',
    cloud: 'cloud', wind: 'wind', cirrus: 'cirrus', mid: 'mid', lat: 'lat', lon: 'lon' };
  const read = id => {
    state[sliders[id]] = +document.getElementById(id).value;
    if (id === 'time' || id === 'date') state.dayShift = 0;
  };
  function readInputs() {
    for (const id in sliders) read(id);
    update();
  }
  for (const id in sliders) {
    document.getElementById(id).addEventListener('input', () => {
      read(id);
      if ((id === 'lat' || id === 'lon') && state.localWeather) placeWeather(weatherOrigin(state.lat, state.lon));
      if (id === 'date') read('moon');      // set from the date, above
      update();
    });
  }
  // ---------- Weather ----------
  // A weather of WEATHERS sets the sliders of WEATHER_SLIDERS, the low
  // and middle layers and the place: chosen from the list, its usual values;
  // drawn by the die, a weather by weight and values within its ranges, from
  // a seed. The list shows the preset while the sliders and both layers hold
  // what it set, and "custom" once one is moved. Local climate instead
  // follows the calendar and the Earth frame. In the address, ?weather=NAME or
  // ?weather=random&seed=N; the sliders, low.*, midform and the
  // other middle layer fields, and at= win over it.
  const WEATHER_SLIDERS = ['cloud', 'mid', 'cirrus', 'haze', 'wind'];
  // (Not named in a weather: no cloud of that layer, the haze and the wind as at first, the record as at first.)
  const WEATHER_FIRST = { cloud: 0, mid: 0, cirrus: 0, haze: +haze.defaultValue, wind: +wind.defaultValue }, MID_FIRST = { ...state.midLayer };
  const LOW_FIRST = { ...state.low };
  // Local cover is read per place. These are the base settings for
  // the layers, separate from the named presets and the seeded draw.
  const local = { id: 'local', cloud: 0.5, mid: 0.46, cirrus: 0.58 };
  const layers = ['cloud', 'mid', 'cirrus'];
  const climateNote = document.getElementById('weatherGuide');
  function placeWeather(at) {
    state.drift = at.map(x => wrap(x));
    state.place = at.map(x => bigWrap(x));
  }
  const lowMatches = w => Object.keys(LOW_FIRST).every(k => state.low[k] === (w.low?.[k] ?? LOW_FIRST[k]));
  const weatherList = document.getElementById('weather'), weatherOut = document.getElementById('weatherOut');
  // chosen: { w, values: the sliders after their rounding, mid: the record, random } or null.
  let chosen = null;
  // A seed's numbers, 0 to 1: lowbias32 (Wellons' hash, as in the noise
  // shader) spreads the seed, xorshift32 (Marsaglia) goes on from it.
  const numbers = seed => {
    let s = (seed ^ 0x9e3779b9) >>> 0;
    s = Math.imul(s ^ (s >>> 16), 0x7feb352d);
    s = Math.imul(s ^ (s >>> 15), 0x846ca68b);
    s = ((s ^ (s >>> 16)) >>> 0) || 1;
    return () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  };
  // A weather's values, each its usual one, or (with next, a seed's numbers)
  // one drawn between its low and its high. The record's fields are those of
  // MID_RANGE, named mid + field as in the address.
  const weatherValues = (w, next) => {
    const pick = (x, first) => x === undefined ? first : !Array.isArray(x) ? x : next ? x[0] + next() * (x[2] - x[0]) : x[1];
    const values = {}, mid = {};
    for (const id of WEATHER_SLIDERS) values[id] = pick(w[id], WEATHER_FIRST[id]);
    for (const k in MID_RANGE) mid[k] = pick(w['mid' + k], MID_FIRST[k]);
    return { values, mid };
  };
  // A weather drawn from a seed: which one, its values and its place.
  function drawWeather(seed) {
    const next = numbers(seed);
    let k = next() * WEATHERS.reduce((sum, w) => sum + w.weight, 0), w = WEATHERS[0];
    for (w of WEATHERS) if ((k -= w.weight) < 0) break;
    return { w, ...weatherValues(w, next), at: [Math.floor(next() * WEATHER_KM), Math.floor(next() * WEATHER_KM)] };
  }
  const sliderValues = () => Object.fromEntries(WEATHER_SLIDERS.map(id => [id, +document.getElementById(id).value]));
  // Sets the sliders and both layers. Each weather starts with fresh defaults.
  // (A depth not given goes with the form: null, as at first.)
  function setWeather(w, values, mid, random) {
    state.localWeather = w === local;
    if (!state.localWeather) state.localLow = null;
    if (state.localWeather && !climate.pending) loadClimate().then(() => { showWeather(); update(); });
    for (const id of WEATHER_SLIDERS) document.getElementById(id).value = values[id];
    setLow({ ...LOW_FIRST, ...w.low });
    Object.assign(state.midLayer, MID_FIRST);
    setMid(Object.fromEntries(Object.entries(mid).filter(([, x]) => x !== null)));
    chosen = { w, values: sliderValues(), mid: { ...state.midLayer }, random };
  }
  function showWeather() {
    climateNote.hidden = !state.localWeather;
    for (const id of layers) document.getElementById(id).parentElement.hidden = state.localWeather;
    if (state.localWeather) {
      weatherList.value = local.id;
      weatherList.lastChild.hidden = true;
      weatherOut.textContent = '';
      const key = climate.failed ? 'weatherMissing' : climate.data ? 'weatherGuide' : 'weatherPending';
      climateNote.dataset.t = key;
      climateNote.textContent = TEXT[LANG][key];
      return;
    }
    const now = sliderValues();
    const same = chosen && lowMatches(chosen.w) && WEATHER_SLIDERS.every(id => now[id] === chosen.values[id])
      && Object.keys(MID_RANGE).every(k => state.midLayer[k] === chosen.mid[k]);
    weatherList.value = same ? chosen.w.id : 'custom';
    weatherList.lastChild.hidden = same;
    weatherOut.textContent = same && chosen.random ? TEXT[LANG].weatherRandom : '';
  }
  // The address follows a choice in the panel, so that it can be shared:
  // the weather (and the seed of a draw) replace the values it sets. At
  // load, a draw without a seed only adds its seed.
  function weatherAddress(name, seed, atLoad) {
    const q = new URLSearchParams(location.search);
    if (!atLoad) {
      for (const id of [...WEATHER_SLIDERS, 'at', 'seed']) q.delete(id);
      for (const k in LOW_FIRST) q.delete('low.' + k);
      for (const k in MID_RANGE) q.delete('mid' + k);
    }
    q.set('weather', name);
    if (seed !== undefined) q.set('seed', seed);
    try { history.replaceState(history.state, '', '?' + q.toString().replace(/%2C/g, ',') + location.hash); } catch (err) {}
  }
  const newSeed = () => 1 + Math.floor(Math.random() * 99999);
  // From the address, before the sliders' own parameters.
  let weatherAt = null;
  {
    const name = params.get('weather'), w = WEATHERS.find(w => w.id === name);
    const fixedLayers = layers.some(id => params.has(id)) || Object.keys(LOW_FIRST).some(k => params.has('low.' + k))
      || Object.keys(MID_RANGE).some(k => params.has('mid' + k));
    const automatic = name === 'local' || (name === null && !['seed', 'at', 'wind', 'haze'].some(id => params.has(id)));
    if (LAND_ON && automatic && !fixedLayers) {
      const v = weatherValues(local);
      setWeather(local, v.values, v.mid, false);
    } else if (name === 'random') {
      const asked = params.get('seed'), seed = asked !== null && asked !== '' && isFinite(asked) ? Math.floor(+asked) >>> 0 : newSeed();
      const d = drawWeather(seed);
      setWeather(d.w, d.values, d.mid, true);
      weatherAt = d.at;
      if (asked !== String(seed)) weatherAddress('random', seed, true);
    } else if (w) {
      const v = weatherValues(w);
      setWeather(w, v.values, v.mid, false);
      weatherAt = w.at || [0, 0];
    }
  }
  for (const id in sliders) if (params.has(id)) document.getElementById(id).value = params.get(id);
  // A query can override each field of the low layer (low.base, low.wet and so on).
  {
    const low = {};
    for (const k in state.low) if (params.has('low.' + k) && isFinite(parseFloat(params.get('low.' + k)))) low[k] = parseFloat(params.get('low.' + k));
    setLow(low);
  }
  // And the middle layer's (midform, midbase, middepth, midrolls): its amount has a slider, the rest does not yet.
  {
    const mid = {};
    for (const k in MID_RANGE) if (params.has('mid' + k) && isFinite(parseFloat(params.get('mid' + k)))) mid[k] = parseFloat(params.get('mid' + k));
    setMid(mid);
  }
  // Without a weather in the address, the list shows one whose usual values
  // the sliders and both layers hold (the page's first values are one), else
  // "custom".
  if (!chosen) {
    const now = sliderValues(), w = WEATHERS.find(w => {
      const v = weatherValues(w);
      return lowMatches(w) && WEATHER_SLIDERS.every(id => v.values[id] === now[id]) && Object.keys(MID_RANGE).every(k => v.mid[k] === state.midLayer[k]);
    });
    if (w) chosen = { w, values: now, mid: { ...state.midLayer }, random: false };
  }
  // A weather chosen in the panel: the sliders, the layers, and the place (a
  // jump: the picture starts again without its past). Middle clouds raised
  // from 0 are built as when their slider is raised (midWanted).
  function toWeather(w, values, mid, at, random, seed) {
    setWeather(w, values, mid, random);
    for (const id of WEATHER_SLIDERS) read(id);
    placeWeather(at);
    weatherAddress(random ? 'random' : w.id, random ? seed : undefined);
    showWeather();
    showLabels();
    update();
  }
  weatherList.addEventListener('change', () => {
    const w = LAND_ON && weatherList.value === local.id ? local : WEATHERS.find(w => w.id === weatherList.value);
    if (!w) return;
    const v = weatherValues(w);
    toWeather(w, v.values, v.mid, w === local ? weatherOrigin(state.lat, state.lon) : w.at || [0, 0], false);
  });
  document.getElementById('roll').addEventListener('click', () => {
    const seed = newSeed(), d = drawWeather(seed);
    toWeather(d.w, d.values, d.mid, d.at, true, seed);
  });
  for (const id of WEATHER_SLIDERS) document.getElementById(id).addEventListener('input', showWeather);
  // The drawing limit of the hero: the address, else the last choice, else WQHD.
  const pixels = document.getElementById('pixels');
  let storedPixels = null;
  try { storedPixels = localStorage.getItem('sky.pixels'); } catch (err) {}
  const pixelsKey = [params.get('pixels'), storedPixels].find(k => typeof HERO_PIXELS[k] === 'number') || 'wqhd';
  pixels.value = pixelsKey;
  setHeroPixels(HERO_PIXELS[pixelsKey]);
  // The next frame fits the canvas again, as after a resize.
  pixels.addEventListener('change', () => {
    setHeroPixels(HERO_PIXELS[pixels.value]);
    try { localStorage.setItem('sky.pixels', pixels.value); } catch (err) {}
    update();
  });
  if (params.has('date') && !params.has('moon')) moon.value = moonAgeOn(+date.value);

  // The altitude: a slider on a row of its own, as long as the panel. Up to
  // ALT_LINEAR it is even in km, a step (of the arrow keys too) ALT_STEP, 20 m:
  // a pixel of it is some 32 m on the desktop's panel and 75 m on a phone
  // 411 px wide (27 and 63 m while the range ended at 40 km; before that,
  // even from 0.3 to 13 km over a quarter of the panel: 77 m and 86 m).
  // Above, even in log(h) up to ALT_MAX, the station's height: 0.57 % of the
  // height a step, 74 m at 13 km, 2.3 km at 400 km. The heights of
  // ALT_TICKS are written under it. altPlace and altAt turn a height (km)
  // into the slider's place and back; the state holds the height itself, so
  // that ?alt=11 (km, as before) draws at 11 km exactly. Beside it, the value
  // is a field: a number typed there is read in km below 300 and in metres
  // from 300 on (the heights in km below 300, those in metres from there, as
  // before the range reached 300 km: "400" is still 400 m); "m" or "km"
  // after it says so, and 300 to 400 km are typed with it ("400 km"). From
  // 100 km the field shows whole km.
  const ALT_TICKS = [1, 5, 11, 20, 40, 100, 400];
  const ALT_PLACES = Math.round((ALT_LINEAR - ALT_MIN) / ALT_STEP), altLog = Math.log(ALT_MAX / ALT_LINEAR);
  const altPlace = h => Math.round(h <= ALT_LINEAR ? (h - ALT_MIN) / ALT_STEP
    : ALT_PLACES + ALT_LOG_STEPS * Math.log(h / ALT_LINEAR) / altLog);
  const altAt = u => Math.round(100 * (u <= ALT_PLACES ? ALT_MIN + u * ALT_STEP
    : ALT_LINEAR * Math.exp((u - ALT_PLACES) / ALT_LOG_STEPS * altLog))) / 100;
  alt.max = ALT_PLACES + ALT_LOG_STEPS;
  for (const h of ALT_TICKS) {
    const tick = document.createElement('span');
    tick.style.left = 100 * altPlace(h) / alt.max + '%';
    tick.textContent = h === ALT_MAX ? h + ' km' : h;
    alt.parentNode.querySelector('.ticks').append(tick);
  }
  function setAltitude(h) {
    state.alt = Math.min(ALT_MAX, Math.max(ALT_MIN, h));
    if (state.cupola && state.alt < ALT_MAX) leaveCupola();
    alt.value = altPlace(state.selectedAlt);
    altOut.value = altText(state.selectedAlt);
    update();
  }
  alt.addEventListener('input', () => {
    setAltitude(altAt(+alt.value));
  });
  // A number typed in the field, in km (see above).
  const altTyped = text => {
    const m = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(k?m)?\s*$/i.exec(text);
    if (!m) return NaN;
    const x = +m[1].replace(',', '.'), unit = (m[2] || '').toLowerCase();
    return unit === 'km' ? x : unit === 'm' || x >= 300 ? x / 1000 : x;
  };
  altOut.addEventListener('focus', () => altOut.select());
  altOut.addEventListener('change', () => {
    const h = altTyped(altOut.value);
    if (Number.isFinite(h) && h > 0) setAltitude(h);
    else altOut.value = altText(state.selectedAlt);
  });
  altOut.addEventListener('keydown', e => {
    if (e.key === 'Enter') altOut.blur();
    if (e.key === 'Escape') { altOut.value = altText(state.selectedAlt); altOut.blur(); }
  });
  {
    const a = +params.get('alt');
    state.alt = params.has('alt') && Number.isFinite(a) ? Math.min(ALT_MAX, Math.max(ALT_MIN, a)) : CRUISE;
    alt.value = altPlace(state.selectedAlt);
  }

  // The speed: a slider like the altitude's, fine at an aircraft's speeds and
  // coarse above. Up to SPEED_LINEAR it is even, a step SPEED_STEP (50 km/h,
  // as when it ended at SPEED_OLD); above, even in log(v) in SPEED_LOG_STEPS
  // steps up to SPEED_MAX (a step of 9 %), each rounded to two digits (1100,
  // 1200, ... 2800, 3000, 3300, ... 25000, 28000, 30000 km/h; the space
  // station flies at 27 600). speedPlace and speedAt turn a speed (km/h) into
  // the slider's place and back; the state holds the speed itself.
  // ?speed= up to SPEED_OLD is read by a range input like the old slider (0
  // to SPEED_OLD, step SPEED_STEP: the nearest step, and the browser's own
  // reading of the number), so that every address of before flies as it
  // did; a number above is taken as it is, up to SPEED_MAX.
  // The readout (the panel's and the HUD's, whose box holds four digits):
  // km/h up to 9999, km/s from 10 000 km/h on (speedText). (Both units at
  // once took two lines in the panel.)
  const SPEED_LINEAR = 1000, SPEED_STEP = 50, SPEED_OLD = 3000, SPEED_MAX = 30000, SPEED_LOG_STEPS = 40;
  const SPEED_PLACES = SPEED_LINEAR / SPEED_STEP, speedLog = Math.log(SPEED_MAX / SPEED_LINEAR);
  const speedAt = u => u <= SPEED_PLACES ? u * SPEED_STEP
    : +(SPEED_LINEAR * Math.exp((u - SPEED_PLACES) / SPEED_LOG_STEPS * speedLog)).toPrecision(2);
  const speedPlace = v => Math.round(v <= SPEED_LINEAR ? v / SPEED_STEP
    : SPEED_PLACES + SPEED_LOG_STEPS * Math.log(v / SPEED_LINEAR) / speedLog);
  speed.max = SPEED_PLACES + SPEED_LOG_STEPS;
  speed.addEventListener('input', () => {
    state.speed = speedAt(+speed.value);
    update();
  });
  if (params.has('speed')) {
    const asked = params.get('speed'), old = Object.assign(document.createElement('input'), { type: 'range', max: SPEED_OLD, step: SPEED_STEP });
    const typed = Object.assign(document.createElement('input'), { type: 'number' });
    old.value = typed.value = asked;
    state.speed = typed.value !== '' && +typed.value > SPEED_OLD ? Math.min(SPEED_MAX, +typed.value) : +old.value;
  }
  speed.value = speedPlace(state.speed);

  // Choose a seat without steering the aircraft. With an explicit yaw
  // in a link, leave the photographer's framing alone.
  const seatControl = document.getElementById('seat'), paneControl = document.getElementById('pane');
  const seatRow = document.getElementById('row'), flapControl = document.getElementById('flaps');
  const sit = aim => {
    state.seat = seatControl.value === 'left' ? -1 : seatControl.value === 'right' ? 1 : 0;
    if (aim || !state.seat) state.wingEye = null;
    if (state.seat && state.cupola) leaveCupola();
    state.pane = paneControl.checked;
    state.overWing = seatRow.value === 'wing';
    seatRow.parentElement.hidden = flapControl.parentElement.hidden = !state.seat;
    paneControl.disabled = !state.seat;
    if (aim && state.seat) {
      state.yaw = state.heading + state.seat * (state.overWing ? 77.5 : 85) * RAD;
      if (state.overWing) state.pitch = -7 * RAD;
      else if (Math.abs(state.pitch) > 18 * RAD) state.pitch = -4 * RAD;
    }
  };
  // A separate viewpoint. Changing altitude leaves the station.
  const cupolaButton = document.getElementById('cupola');
  const nadirButton = document.getElementById('nadir'), limbButton = document.getElementById('limb');
  const cruiseInOrbit = 27600;
  let priorSpeed;
  function cabinControls(on) {
    state.cupola = on;
    cupolaButton.setAttribute('aria-pressed', String(on));
    limbButton.hidden = nadirButton.hidden = !on;
  }
  function leaveCupola() {
    cabinControls(false);
    if (state.speed === cruiseInOrbit && priorSpeed !== undefined) {
      state.speed = priorSpeed;
      speed.value = speedPlace(priorSpeed);
    }
  }
  function aimCupola(pitch) {
    state.yaw = state.heading;
    state.pitch = pitch * RAD;
    update();
  }
  function enterCupola(fromLink) {
    if (state.seat) {
      seatControl.value = 'off';
      sit(false);
    }
    cabinControls(true);
    state.bank = state.climb = 0;
    if (fromLink && !params.has('heading')) state.heading = 0;
    if (!fromLink || !params.has('yaw')) state.yaw = state.heading;
    state.pitch = fromLink && params.has('pitch') ? pitchLimit(state.pitch) : -90 * RAD;
    // A deliberate stop (including a still at ?speed=0) stays stopped.
    priorSpeed = undefined;
    if (state.speed > 0 && !(fromLink && params.has('speed'))) {
      priorSpeed = state.speed;
      state.speed = cruiseInOrbit;
      speed.value = speedPlace(state.speed);
    }
    setAltitude(ALT_MAX);
  }
  cupolaButton.addEventListener('click', () => {
    if (!state.cupola) enterCupola(false);
    else { leaveCupola(); update(); }
  });
  nadirButton.addEventListener('click', () => aimCupola(-90));
  limbButton.addEventListener('click', () => aimCupola(-20));

  // Play: the time runs at a rate, a factor of real time (960, the first
  // choice: a day in a minute and a half). It moves by the time elapsed
  // since the last tick. Past midnight the date moves on (after the last day
  // of the year, to the first). The moon's age runs with the time (a day of
  // age a day), and so does the sun on the ecliptic (state.dayShift, which
  // takes back the day the date adds): the moon and the stars do not jump
  // at midnight.
  const rate = document.getElementById('rate'), nowButton = document.getElementById('now');
  // At real time the sky changes too slowly to see from frame to frame. The
  // sky is drawn again every REAL_STEP seconds (at the default limit, WQHD,
  // 1440 rows over 62 degrees, the sun moves less than a pixel in 10 s);
  // in between, the picture settles and the drawing stops. The ticks then
  // come from a timer, once a second, not with every frame.
  const REAL_STEP = 10;
  const atStep = t => Math.floor(t * 3600 / REAL_STEP + 1e-6) * REAL_STEP / 3600;
  let playing = false, pace = +rate.value, last = 0, clock = 0, moonClock = 0, shiftClock = 0, shown = null, ticks = 0;
  function resumeClock() {
    if (!playing) return;
    if (pace !== 1) last = performance.now();
    schedule();
  }
  // The time, the date, the moon's age and the day's shift, in the state and on the sliders.
  function setTime(t, day, age, shift) {
    state.time = t;
    state.day = day;
    state.moonAge = age;
    state.dayShift = shift;
    time.value = t;
    date.value = day;
    moon.value = age;
    shown = [t, age, shift];
    update();
  }
  function tick() {
    const now = performance.now();
    // A longer gap than a quarter of a second is not a frame (the tab was
    // hidden): real time catches up, a time-lapse does not leap.
    const dt = Math.max(0, pace === 1 ? now - last : Math.min(now - last, 250)) / 1000;
    last = now;
    // A slider moved since the last tick (or before the first) sets the clock.
    if (!shown || state.time !== shown[0]) clock = state.time;
    if (!shown || state.moonAge !== shown[1]) moonClock = state.moonAge;
    if (!shown || state.dayShift !== shown[2]) shiftClock = state.dayShift;
    clock += dt * pace / 3600;
    moonClock = (moonClock + dt * pace / 86400) % LUNATION;
    shiftClock += dt * pace / 86400;
    let day = state.day;
    for (; clock >= 24; clock -= 24) {
      // (On the UTC clock the year moves on with it: the moment runs on, and
      // stops at the end of YEAR_MAX.)
      if (state.clock === 'utc' && day === +date.max) {
        if (YEAR >= YEAR_MAX) {
          clock = 24 - 1 / 3600;
          setPlaying(false);
          break;
        }
        setYear(YEAR + 1);
        day = 1;
      } else day = day % +date.max + 1;
      shiftClock -= 1;
    }
    const t = pace === 1 ? atStep(clock) : clock;
    if (t !== state.time || day !== state.day) setTime(t, day, moonClock, shiftClock);
    else shown = [state.time, state.moonAge, state.dayShift];
  }
  // Only the latest schedule goes on ticking; and none before the loading
  // has ended (see Loading): the time starts with the picture.
  function schedule() {
    if (!loaded) return;
    const id = ++ticks;
    const next = () => { if (loaded && playing && id === ticks) { tick(); schedule(); } };
    if (pace === 1) setTimeout(next, 1000);
    else requestAnimationFrame(next);
  }
  function setPlaying(on) {
    playing = on;
    play.textContent = on ? '⏸' : '▶';
    if (on) {
      last = performance.now();
      schedule();
    }
  }
  play.addEventListener('click', () => setPlaying(!playing));
  // A new rate takes over from now: the time so far runs at the old one.
  rate.addEventListener('change', () => {
    if (playing) tick();
    pace = +rate.value;
    if (playing) schedule();
  });
  // Back in the tab, real time is the present again at once.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded && playing && pace === 1) tick(); });
  // Now: today's date, the time of the clock, the moon's age of the date (as
  // moving the date sets it), and real time, playing.
  // On the UTC clock: the date and the time in UTC.
  function toNow() {
    const d = new Date(), utc = state.clock === 'utc';
    setYear(utc ? d.getUTCFullYear() : d.getFullYear());
    const day = utc ? Math.min(+date.max, Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
      - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5)) : dayOf(d);
    clock = utc ? d.getUTCHours() + d.getUTCMinutes() / 60 + (d.getUTCSeconds() + d.getUTCMilliseconds() / 1000) / 3600
      : d.getHours() + d.getMinutes() / 60 + (d.getSeconds() + d.getMilliseconds() / 1000) / 3600;
    moonClock = moonAgeOn(day);
    shiftClock = 0;
    setTime(atStep(clock), day, moonClock, 0);
    rate.value = pace = 1;
    last = performance.now();
    if (playing) schedule();
    else setPlaying(true);
  }
  nowButton.addEventListener('click', toNow);

  // The clock: ?clock=utc, else local solar time. A new clock keeps the
  // moment: the time, the date and the year are read again on it (onClock),
  // and the sun stays where it is (but for the solar clock's even sun, a
  // degree or two).
  function setClock(to) {
    if (to === state.clock) return;
    const [year, day, t] = onClock(to, YEAR, state.day, state.time, state.lon);
    // The moon's age is kept: from the UTC clock, the age of the real moon
    // (celestial sets it), which then goes back onto the ecliptic.
    if (state.clock === 'utc') celestial();
    setYear(year);
    state.clock = clockSelect.value = to;
    setTime(t, day, state.moonAge, 0);
  }
  clockSelect.addEventListener('change', () => setClock(clockSelect.value));
  if (params.get('clock') === 'utc') { clockSelect.value = 'utc'; state.clock = 'utc'; }
  else clockSelect.value = 'solar';

  // The sky here and now: the place from the browser, asked for only by
  // this button (the browser asks the reader first) and kept in the page
  // alone, to a tenth of a degree; then the UTC clock and now.
  const hereButton = document.getElementById('here');
  hereButton.hidden = !navigator.geolocation;
  hereButton.addEventListener('click', () => {
    navigator.geolocation.getCurrentPosition(p => {
      const round = x => Math.round(x * 10) / 10;
      lat.value = state.lat = round(p.coords.latitude);
      lon.value = state.lon = round(p.coords.longitude);
      if (state.localWeather) placeWeather(weatherOrigin(state.lat, state.lon));
      clockSelect.value = state.clock = 'utc';
      hereButton.title = TEXT[LANG].here;
      toNow();
    }, () => { hereButton.title = TEXT[LANG].hereFailed; }, { timeout: 20000, maximumAge: 600000 });
  });
export { sit, seatControl, seatRow, paneControl, flapControl, enterCupola, sliders, readInputs, LOW_FIRST, MID_FIRST, showWeather, placeWeather, weatherAt, pixels, setAltitude, rate, playing, pace, resumeClock, setPlaying, toNow };
