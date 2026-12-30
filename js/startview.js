import { RAD } from './constants.js';
import { state } from './state.js';
import { selectFlaps } from './wing.js';
import { params } from './flags.js';
import { bigWrap } from './world.js';
import { celestial } from './celestial.js';
import { wrap, update } from './loop.js';
import { sliders, readInputs, showWeather, weatherAt, rate, playing, setPlaying, toNow } from './controls.js';
import { BANK_MAX, CLIMB_MAX, clampTo } from './steering.js';

  new ResizeObserver(update).observe(document.body);
  window.addEventListener('resize', update);
  readInputs();
  // The time and the moon's age run unrounded while playing: ?debug=1 gives them so, and they are taken as given
  // (a slider would round them to its step), when in range.
  for (const id of ['time', 'moon']) {
    const x = params.has(id) && params.get(id) !== '' ? +params.get(id) : NaN, el = document.getElementById(id);
    if (x >= +el.min && x <= +el.max) { state[sliders[id]] = x; update(); }
  }
  // ?now=1 is the button; ?rate= (one of the select's) and ?play=1 are the
  // select and the play button.
  if (params.get('now') === '1') toNow();
  if ([...rate.options].some(o => o.value === params.get('rate'))) {
    rate.value = params.get('rate');
    rate.dispatchEvent(new Event('change'));
  }
  if (params.get('play') === '1' && !playing) setPlaying(true);
  // Start with the sun off to one side, where it models the clouds best.
  celestial();
  state.yaw = params.has('yaw') ? params.get('yaw') * RAD : Math.atan2(state.sun[0], state.sun[2]) + 65 * RAD;
  // The view starts out of a window ahead and to the right of the nose.
  state.heading = params.has('heading') ? (+params.get('heading') || 0) * RAD : state.yaw - 60 * RAD;
  // Choose a seat without steering the aircraft. With an explicit yaw
  // in a link, leave the photographer's framing alone.
  const seatControl = document.getElementById('seat'), paneControl = document.getElementById('pane');
  const seatRow = document.getElementById('row'), flapControl = document.getElementById('flaps');
  const sit = aim => {
    state.seat = seatControl.value === 'left' ? -1 : seatControl.value === 'right' ? 1 : 0;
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
  const wing = params.get('wing');
  seatControl.value = wing === 'right' ? 'right' : wing === 'left' || wing === '1' ? 'left' : 'off';
  paneControl.checked = params.get('pane') !== '0';
  seatRow.value = params.get('row') === 'wing' ? 'wing' : 'aft';
  flapControl.value = [...flapControl.options].some(o => o.value === params.get('flaps')) ? params.get('flaps') : 'auto';
  state.flaps = flapControl.value;
  sit(!params.has('yaw'));
  if (params.has('pitch')) state.pitch = params.get('pitch') * RAD;
  seatRow.addEventListener('change', () => { sit(true); update(); });
  flapControl.addEventListener('change', () => { selectFlaps(state, flapControl.value); update(); });
  seatControl.addEventListener('change', () => { sit(true); update(); });
  paneControl.addEventListener('change', () => { sit(false); update(); });
  // The attitude, degrees: ?bank=20 (the right wing down), ?climb=5 (the nose up).
  state.bank = clampTo((+params.get('bank') || 0) * RAD, BANK_MAX);
  state.climb = clampTo((+params.get('climb') || 0) * RAD, CLIMB_MAX);
  // A place to start from, in km: ?at=120,40
  if (params.has('at')) {
    const [x, z] = params.get('at').split(',');
    state.drift = [wrap(+x || 0), wrap(+z || 0)];
    state.place = [bigWrap(+x || 0), bigWrap(+z || 0)];
  } else if (weatherAt) {
    state.drift = [wrap(weatherAt[0]), wrap(weatherAt[1])];
    state.place = [bigWrap(weatherAt[0]), bigWrap(weatherAt[1])];
  }
  showWeather();
