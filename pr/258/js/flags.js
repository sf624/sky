
  // ?res=0.5 in the address fixes the size of the aircraft's picture while it
  // moves, relative to the canvas (for tests). Without it, the frame time sets it.
  const fixedScale = Math.min(1, Math.max(0, +new URLSearchParams(location.search).get('res') || 0));
  // ?enlarge=0: the canvas stays as large as the picture at every level, and
  // the browser stretches it to the screen, as before the shader "enlarge"
  // (to compare).
  const NO_ENLARGE = new URLSearchParams(location.search).get('enlarge') === '0';
  // ?land=1: a probe of land (see LAND in fs): the ground's colour and the
  // coasts from tiles beside the page (land/), fetched and put on the GPU
  // after the first picture. Without it the page
  // compiles, draws and loads what it did before.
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
export { fixedScale, NO_ENLARGE, LAND_ON, GREYS_ON };
