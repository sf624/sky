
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
export { nextFrame, soon, slices };
