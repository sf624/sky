import { RAD, ALT_MIN, ALT_MAX } from './constants.js';
import { state } from './state.js';
import { pitchLimit } from './cupola.js';
import { LAND_ON, params } from './flags.js';
import { bigWrap, landStep } from './world.js';
import { hero } from './labels.js';
import { wrap, debug, kick } from './loop.js';
import { setAltitude } from './controls.js';
import { hudOn, setHud } from './hud.js';
import { sound } from './sound.js';
  let setDebug;
  const connectSteering = f => { ({ setDebug } = f); };
  // ---------- Steering ----------
  // The aircraft turns, climbs and banks; the eye looks out of it (state.yaw
  // and state.pitch, turned with the aircraft) and the camera follows its
  // attitude (cameraOf). A simple model, not a simulator: a banked aircraft
  // turns as in a coordinated turn, at g tan(bank) / v; the climb is the
  // angle of the flight path, the altitude changes at v sin(climb) and the
  // way over the sea at v cos(climb); the rudder turns the heading at
  // YAW_RATE. The controls give rates (keys, the stick: -1 to 1); let go,
  // the attitude stays, and a steady turn needs nothing held. Level brings
  // the bank and the climb back to 0 at the same rates. At speed 0 the
  // aircraft stands: bank and climb only tilt the view, the rudder turns it
  // where it is. The HUD (below) shows the flight.
  const G = 9.81e-3;                                           // km/s²
  const ROLL_RATE = 30 * RAD, PITCH_RATE = 5 * RAD, YAW_RATE = 3 * RAD, TURN_MAX = 30 * RAD;   // a second
  const BANK_MAX = 60 * RAD, CLIMB_MAX = 15 * RAD;                 // the limits of the attitude
  const levelButton = document.getElementById('level');
  const clampTo = (x, m) => Math.min(m, Math.max(-m, x));
  const toward = (x, to, by) => x > to ? Math.max(to, x - by) : Math.min(to, x + by);
  // The keys held (by code: the same keys on every layout), the stick's
  // deflection, and whether the aircraft is levelling.
  const STEER_KEYS = { ArrowLeft: [0, -1], KeyA: [0, -1], ArrowRight: [0, 1], KeyD: [0, 1],
    ArrowUp: [1, -1], KeyW: [1, -1], ArrowDown: [1, 1], KeyS: [1, 1], KeyQ: [2, -1], KeyE: [2, 1] };
  const keysHeld = new Set(), stickAt = [0, 0];
  let levelling = false;
  // The sound follows a climb at a step of 10 m (the altitude itself is set
  // by setAltitude, above: state, slider, field and the limits).
  let soundAlt = null;
  function climbTo(km) {
    setAltitude(km);
    const heard = Math.round(state.alt * 100);
    if (heard !== soundAlt) {
      soundAlt = heard;
      sound.follow();
    }
  }
  // Turns the aircraft by d radians, and the eye with it.
  function turnBy(d) {
    state.heading += d;
    state.yaw += d;
  }
  // One frame of flight, dt seconds: the controls, the turn, the climb and
  // the way. Returns true while a control acts (the frames must go on).
  function fly(dt) {
    let roll = stickAt[0], pitch = stickAt[1], rudder = 0;
    for (const code of keysHeld) {
      const [axis, sign] = STEER_KEYS[code];
      if (axis === 0) roll += sign;
      else if (axis === 1) pitch += sign;
      else rudder += sign;
    }
    roll = clampTo(roll, 1);
    pitch = clampTo(pitch, 1);
    rudder = clampTo(rudder, 1);
    const looking = state.cupola && (roll || pitch || rudder);
    if (state.cupola) {
      // The station keeps its heading. The keys and the stick turn
      // the eye between windows while the ground moves below.
      state.yaw += clampTo(roll + rudder, 1) * ROLL_RATE * dt;
      state.pitch = pitchLimit(state.pitch + pitch * ROLL_RATE * dt);
      roll = pitch = rudder = 0;
    }
    if (roll || pitch || rudder) levelling = false;
    let bank = state.bank, climb = state.climb;
    if (levelling) {
      bank = toward(bank, 0, ROLL_RATE * dt);
      climb = toward(climb, 0, PITCH_RATE * dt);
      if (!bank && !climb) levelling = false;
    }
    if (roll) bank = clampTo(bank + roll * ROLL_RATE * dt, BANK_MAX);
    if (pitch) climb = clampTo(climb + pitch * PITCH_RATE * dt, CLIMB_MAX);
    const v = state.speed / 3600;                       // km/s
    // At the top and the bottom of the altitude's range the aircraft levels off.
    const limited = v > 0 && (climb > 0 && state.alt >= ALT_MAX || climb < 0 && state.alt <= state.terrain + ALT_MIN);
    if (limited && !pitch) climb = toward(climb, 0, PITCH_RATE * dt);
    state.bank = bank;
    state.climb = climb;
    const rate = clampTo((v > 0 && bank ? G * Math.tan(bank) / v : 0) + rudder * YAW_RATE, TURN_MAX);
    const was = state.heading;
    if (rate && dt) turnBy(rate * dt);
    // The way: along the heading of the middle of the frame (the chord of
    // the arc flown).
    if (state.speed > 0) {
      state.flown += dt;
      state.lastSpeed = state.speed;
    }
    const step = state.speed / 3600 * dt, h = state.heading === was ? was : (was + state.heading) / 2;
    const ahead = climb ? step * Math.cos(climb) : step;
    state.drift[0] = wrap(state.drift[0] + ahead * Math.sin(h));
    state.drift[1] = wrap(state.drift[1] + ahead * Math.cos(h));
    state.place[0] = bigWrap(state.place[0] + ahead * Math.sin(h));
    state.place[1] = bigWrap(state.place[1] + ahead * Math.cos(h));
    if (LAND_ON) landStep(ahead * Math.sin(h), ahead * Math.cos(h));
    // A descent against the terrain floor must leave the chosen altitude
    // alone. It will be reachable again on the other side of the ridge.
    if (climb && step && !limited) {
      const was = state.alt;
      climbTo(state.alt + step * Math.sin(climb));
      state.climbed += state.alt - was;
    }
    return !!(looking || roll || pitch || rudder || levelling || limited);
  }
  // Keys steer, but not where the focus takes them: no key in a select or a
  // text field, no arrow on a slider (a letter there steers). They do not
  // bring the panel back (see wake below): it would cover the view.
  const steers = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !(STEER_KEYS[e.code] || e.code === 'KeyL' || e.code === 'KeyH' || e.code === 'KeyI')) return false;
    const el = e.target instanceof Element ? e.target : null;
    if (!el) return true;
    if (el.closest('select, textarea, [contenteditable]') || el.tagName === 'INPUT' && el.type !== 'range' && el.type !== 'checkbox') return false;
    return !(el.tagName === 'INPUT' && e.code.startsWith('Arrow'));
  };
  window.addEventListener('keydown', e => {
    if (!steers(e)) return;
    e.preventDefault();
    if (e.code === 'KeyH') {
      if (!e.repeat) setHud(!hudOn, true);
      return;
    }
    if (e.code === 'KeyI') {
      if (!e.repeat) setDebug(!debug.on, true);
      return;
    }
    if (e.code === 'KeyL') levelling = true;
    else keysHeld.add(e.code);
    kick();
  });
  window.addEventListener('keyup', e => { keysHeld.delete(e.code); });
  window.addEventListener('blur', () => keysHeld.clear());
  function levelOff() {
    levelling = true;
    kick();
  }
  levelButton.addEventListener('click', levelOff);
  // The stick: on a touch screen, or with ?stick=1. Held, it hides the panel
  // (as when nothing moves); its deflection, to its rim, is the rate: to the
  // side it rolls, down it pulls the nose up, as a stick in an aircraft.
  const stickPad = document.querySelector('.stick'), stickKnob = stickPad.querySelector('.knob');
  let stickId = null;
  const moveStick = e => {
    const r = stickPad.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
    const n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    stickAt[0] = x;
    stickAt[1] = y;
    stickKnob.style.setProperty('--x', (x * R * 0.6).toFixed(1) + 'px');
    stickKnob.style.setProperty('--y', (y * R * 0.6).toFixed(1) + 'px');
    kick();
  };
  stickPad.addEventListener('pointerdown', e => {
    if (e.target.closest('.stick-level')) return;
    stickId = e.pointerId;
    stickPad.setPointerCapture(e.pointerId);
    stickPad.classList.add('held');
    hero.classList.add('still');
    moveStick(e);
  });
  stickPad.addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
  const letStickGo = e => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    stickPad.classList.remove('held');
    stickAt[0] = stickAt[1] = 0;
    stickKnob.style.removeProperty('--x');
    stickKnob.style.removeProperty('--y');
  };
  stickPad.addEventListener('pointerup', letStickGo);
  stickPad.addEventListener('pointercancel', letStickGo);
  stickPad.querySelector('.stick-level').addEventListener('click', levelOff);
  stickPad.hidden = !(params.get('stick') === '1' || matchMedia('(pointer: coarse)').matches);
export { BANK_MAX, CLIMB_MAX, clampTo, steers, fly, connectSteering };
