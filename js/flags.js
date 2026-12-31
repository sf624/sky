
  // ?res=0.5 fixes the frame at half its usual width and height in motion
  // (for tests). Without it, the frame time sets the scale.
  const fixedScale = Math.min(1, Math.max(0, +new URLSearchParams(location.search).get('res') || 0));
  // ?enlarge=0: the canvas stays as large as the picture at every level, and
  // the browser stretches it to the screen, as before the shader "enlarge"
  // (to compare).
  const NO_ENLARGE = new URLSearchParams(location.search).get('enlarge') === '0';
  // ?land=1 loads the colour and coastline tiles after the first picture.
  // Both views compile the same scene. With the map off, uLandOn stays
  // zero and the page skips the tile requests and the texture allocation.
  const LAND_ON = new URLSearchParams(location.search).get('land') === '1';
  // The camera's weak-colour law, on by default (?greys=0 gives the page as it was; see WEAK_LOOK in fs): by day the
  // saturation and the look's per-channel power act by the pixel's own
  // colourfulness, none for colours near grey, in full for strong ones, by
  // degrees between: a low deck under a low sun stays grey-white, as in
  // photographs, instead of cream on its crests and blue in its troughs.
  // Twilight and night, with no saturation, are left as they were.
  // WEAK_CHROMA: the colour's spread in log (the length of its log-RGB less
  // their mean, after the saturation) over which the weight goes from 0 to
  // 1. With ?greys=0 the page compiles and draws what it did before.
  const GREYS_ON = new URLSearchParams(location.search).get('greys') !== '0';
  // A view can be given in the address: ?time=17.5&cloud=0.7&yaw=120&pitch=-10
  const params = new URLSearchParams(location.search);
  const RELIEF_ON = LAND_ON && params.get('relief') !== '0';
  const AERIAL_ON = RELIEF_ON && params.get('aerial') === 'gsi';
  // The address can set the activity, including zero. Preserve that choice when sharing a view.
  const auroraParam = params.get('aurora')?.trim();
  const auroraKp = auroraParam && Number.isFinite(+auroraParam) ? Math.min(9, Math.max(0, +auroraParam)) : null;
  const stats = params.has('stats') && params.get('stats') !== '0'
    ? { frames: [], shown: 0, shownAt: 0, gpu: [], js: [], memory: { bytes: 0 }, first: null, lost: 0, element: null, bench: params.get('stats') === 'bench' ? [] : null, bench3: params.get('stats') === 'bench3' ? { lines: ['bench3: waiting'] } : null,
        // The parts of a frame: the script's time in each (a mean over the
        // last few dozen frames), and the draws and pixels of the last frame.
        parts: { mean: new Map(), lap(name, ms) { this.mean.set(name, (this.mean.get(name) ?? ms) * 0.95 + ms * 0.05); }, draws: 0, pixels: 0 } } : null;
export { fixedScale, NO_ENLARGE, LAND_ON, RELIEF_ON, AERIAL_ON, GREYS_ON, params, auroraKp, stats };
