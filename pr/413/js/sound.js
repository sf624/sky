import { state } from './state.js';
import { params } from './flags.js';
import { alt, speed, hero } from './labels.js';

  // Background sound: its air follows the altitude and the speed, and it
  // never asks for a frame.
  const sound = SkySound.attach({
    select: document.getElementById('sound'), volume: document.getElementById('volume'),
    note: document.getElementById('soundOut'), volumeOut: document.getElementById('volumeOut'),
    waiting: () => TEXT[LANG].soundWait, params, aircraft: () => state,
    covered: !hero.classList.contains('shown'),
  });
  // The picture shown (true), or covered by the loading state: the hero's
  // class, and the sound, which is silent while the picture is not seen.
  // Covered, the sound fades out at once. Shown, it comes back in a task of
  // its own, after the frame and the tasks that frame asked for (the scene's
  // compile ahead): its first start builds the noise (tens of ms), which
  // must not count in the first picture's time, and an error of the sound
  // must never reach the drawing (a level lower for it).
  const toSound = on => {
    try { sound.cover(on); } catch (err) { console.error(err); }
  };
  const showPicture = on => {
    hero.classList.toggle('shown', on);
    if (!on) toSound(true);
    else setTimeout(() => setTimeout(() => { if (hero.classList.contains('shown')) toSound(false); }, 0), 0);
  };
  alt.addEventListener('input', sound.follow);
  speed.addEventListener('input', sound.follow);
export { sound, showPicture };
