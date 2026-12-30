import { RAD } from './constants.js';
import { pitchLimit } from './cupola.js';
import { fieldOfView } from './camera.js';
import { state } from './state.js';
import { showLabels, hero, panel, fsButton, langSelect } from './labels.js';
import { heroCanvas, update } from './loop.js';
import { showWeather } from './controls.js';
import { sound } from './sound.js';
import { steers } from './steering.js';
  let showQuality;
  const connectPanel = f => { ({ showQuality } = f); };

  // Drag to look around, up to straight up and straight down (from orbit,
  // at the Earth under the eye).
  let drag = null;
  heroCanvas.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch, fov: fieldOfView() };
    heroCanvas.setPointerCapture(e.pointerId);
  });
  heroCanvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = drag.fov / heroCanvas.clientHeight;
    state.yaw = drag.yaw - (e.clientX - drag.x) * k;
    const aim = drag.pitch + (e.clientY - drag.y) * k;
    state.pitch = state.cupola ? pitchLimit(aim) : Math.min(90 * RAD, Math.max(-90 * RAD, aim));
    update();
  });
  const endDrag = () => { drag = null; };
  heroCanvas.addEventListener('pointerup', endDrag);
  heroCanvas.addEventListener('pointercancel', endDrag);

  // The four buttons stay in the same place as the controls above
  // them change. In tab order a button leads into the group it opens.
  const groups = panel.querySelectorAll('.reveal');
  function expand(button) {
    for (const b of groups) {
      b.setAttribute('aria-expanded', String(b === button));
      const section = document.getElementById(b.getAttribute('aria-controls'));
      section.hidden = b !== button;
      if (!section.hidden) section.scrollTop = 0;
    }
  }
  for (const b of groups) b.addEventListener('click', () => {
    expand(b.getAttribute('aria-expanded') === 'true' ? null : b);
  });
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const button = panel.querySelector('.reveal[aria-expanded=true]');
    if (!button) return;
    expand(null);
    button.focus();
    e.preventDefault();
  });

  // The overlays get out of the way of the sky (see .told and .still in the
  // style). None of this draws: it only sets classes on the hero.
  const INTRO_MS = 6000, IDLE_MS = 4000;
  let introTimer = 0;
  function showIntro() {
    hero.classList.remove('told');
    clearTimeout(introTimer);
    introTimer = setTimeout(() => hero.classList.add('told'), INTRO_MS);
  }
  // The panel and the button stay while the pointer is over them, while a
  // slider is held, while a select's list may be open (from the press that
  // opens it to a choice, a blur or the next move elsewhere: the page gets
  // no events while the list is open), and while the keyboard is in them
  // (a key was pressed since the last pointer press: Chrome counts a select
  // focused by the mouse as :focus-visible, so that cannot tell).
  const controls = [panel, fsButton];
  let over = 0, pressed = false, opened = null, keyed = false, idleTimer = 0;
  const held = () => over > 0 || pressed || !!opened
    || keyed && controls.some(c => c.contains(document.activeElement));
  function rest() {
    if (held()) idleTimer = setTimeout(rest, IDLE_MS);
    else hero.classList.add('still');
  }
  function wake() {
    hero.classList.remove('still');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(rest, IDLE_MS);
  }
  for (const c of controls) {
    c.addEventListener('pointerenter', () => { over++; });
    c.addEventListener('pointerleave', () => { over = Math.max(0, over - 1); });
    c.addEventListener('pointerdown', e => {
      pressed = true;
      if (e.target.tagName === 'SELECT') opened = e.target;
    });
    c.addEventListener('focusin', wake);
  }
  const letGo = () => { pressed = false; };
  window.addEventListener('pointerup', letGo);
  window.addEventListener('pointercancel', letGo);
  const closed = () => { opened = null; };
  for (const sel of panel.querySelectorAll('select')) {
    sel.addEventListener('change', closed);
    sel.addEventListener('blur', closed);
  }
  // (The stick steers: it leaves the panel as it is.)
  const onStick = e => e.target instanceof Element && !!e.target.closest('.stick');
  window.addEventListener('pointermove', e => {
    if (onStick(e)) return;
    if (opened && e.target !== opened) opened = null;
    // The release can be lost (in a select's list, outside the window).
    if (!e.buttons) pressed = false;
    wake();
  }, { passive: true });
  window.addEventListener('pointerdown', e => { if (!onStick(e)) { keyed = false; wake(); } }, { passive: true });
  window.addEventListener('keydown', e => { if (!steers(e)) { keyed = true; wake(); } });

  // The language: at once, and kept for the next visit. The title and the
  // hint come back for a while, in the new language.
  langSelect.addEventListener('change', () => {
    applyLanguage(langSelect.value);
    try { localStorage.setItem('sky.lang', LANG); } catch (err) {}
    showLabels();
    showFullScreen();
    sound.show();
    showQuality();
    showWeather();
    showIntro();
  });

  // Full screen: the hero with its overlays. Esc and the browser's own exits
  // come through fullscreenchange too. Where the browser has no full screen
  // for pages (an iPhone), the button stays hidden.
  function showFullScreen() {
    const label = TEXT[LANG][document.fullscreenElement ? 'exitFullScreen' : 'fullScreen'];
    fsButton.setAttribute('aria-label', label);
    fsButton.title = label;
  }
  if (document.fullscreenEnabled) {
    fsButton.hidden = false;
    fsButton.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else hero.requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => {
      showFullScreen();
      update();
    });
  }
  showFullScreen();
export { showIntro, wake, connectPanel };
