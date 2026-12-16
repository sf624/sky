import './constants.js';
import './sizes.js';
import './atmosphere.js';
import './state.js';
import './astronomy.js';
import './stars.js';
import './exposure.js';
import './flags.js';
import './world.js';
import './celestial.js';
import './camera.js';
import { nextFrame } from './slices.js';
import './gl.js';
import { loadShaders } from './shaders.js';
import { hero } from './labels.js';
import './renderer.js';
import { setRender, setLoaded, kick, connectLoop } from './loop.js';
import { playing, pace, setLast, schedule } from './controls.js';
import { drawHud } from './hud.js';
import './sound.js';
import { fly, connectSteering } from './steering.js';
import { showIntro, wake, connectPanel } from './panel.js';
import './startview.js';
import { choice, remember, load, fail, fall, showQuality } from './quality.js';
import { setDebug } from './debug.js';
connectLoop({ fly, fall, drawHud });
connectSteering({ setDebug });
connectPanel({ showQuality });
// The shaders' files, fetched now, while the page paints; load() waits for them.
const shaders = loadShaders();

  // After the first paint: an animation frame runs before it, a message after.
  nextFrame()
    .then(nextFrame)
    .then(() => new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = resolve;
      channel.port2.postMessage(0);
    }))
    .then(() => shaders)
    .then(load)
    .catch(err => {
      fail(err);
      return null;
    })
    .then(made => {
      setRender(made);
      setLoaded(true);
      hero.dataset.sky = made ? 'ready' : 'failed';
      if (choice === 'auto' && made) remember();
      kick();
      // A time-lapse asked for in the address starts now, not during the loading.
      if (playing) {
        if (pace !== 1) setLast(performance.now());
        schedule();
      }
      showIntro();
      wake();
    });
