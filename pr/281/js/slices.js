
  // ---------- Loading ----------
  // The page shows at once, in its loading state (.loading in the style).
  // The renderer is made after that has been painted, a step at a time
  // (makeSky): nothing holds the main thread for long, and nothing waits
  // for the GPU. Then the first frame is asked for and the time starts;
  // the loading state fades once the first picture is on the canvas.
  // data-sky on the hero tells the test tools when the loading has ended.
  // The next frame of the browser; in a hidden tab, which has no animation
  // frames, a while later.
  function nextFrame() {
    return new Promise(resolve => {
      if (document.hidden) setTimeout(resolve, 100);
      else requestAnimationFrame(() => resolve());
    });
  }
  // Runs jobs (generators: see buildDepths) to their ends in slices of
  // about SLICE_MS, a slice a wait; report(share) after each job.
  const SLICE_MS = 8;
  // The next task (a frame in a hidden tab, where timers are slowed anyway).
  const soon = () => document.hidden ? nextFrame() : new Promise(resolve => setTimeout(resolve, 0));
  // wait: how a slice yields (the next frame, or the next task).
  async function slices(jobs, report, wait = nextFrame) {
    let start = performance.now();
    for (let k = 0; k < jobs.length; k++) {
      while (!jobs[k].next().done) {
        if (performance.now() - start > SLICE_MS) {
          await wait();
          start = performance.now();
        }
      }
      report((k + 1) / jobs.length);
    }
  }
// The light's four shadow layers. The lowest, which casts the shadow
// on the sea, follows every change. While a low light moves in small
// steps, alternate the next layer with the two cheaper ones above it.
// Finish what is left on the first frame with the light at rest.
function shadowLayers() {
  let last = null, due = null;
  const middle = [1], top = [2, 3], all = [0, 1, 2, 3];
  return (light, changed, continuous) => {
    const before = last;
    last = light;
    // While disabled the map stays cached. Keep its unfinished layers
    // in case the very same light returns.
    if (!light) return [];
    const left = due;
    due = null;
    if (!changed) return left || [];
    // Below 30 degrees the lines through the clouds grow long. Keep
    // jumps over about 0.75 degrees (one time slider step) synchronous.
    if (continuous && before && Math.abs(light[1]) < 0.5 && Math.abs(before[1]) < 0.5 &&
        Math.hypot(light[0] - before[0], light[1] - before[1], light[2] - before[2]) < 0.0131) {
      due = left === top ? middle : top;
      return [0, ...(left || middle)];
    }
    return all;
  };
}
export { nextFrame, soon, slices, shadowLayers };
