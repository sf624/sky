// The tone curve and the display's power, and back: the scene ends with
// them, the meter undoes them, the sun's dazzle does both.
const vec2 SHOULDER = vec2(0.75, 1.5);   // the tone curve's knee (on the looked value) and the power of its shoulder
// Tone mapping: 1 - exp(-x) up to the knee (SHOULDER.x); above it the
// shoulder falls off as a power (SHOULDER.y) instead of exponentially, so
// that lit cloud keeps its gradation some two stops further up, and only
// far brighter light (the sun's glow, glints) runs into white. The two
// meet with the same value and slope. Then the display encoding.
vec3 toned(vec3 looked) {
  vec3 x = 1.0 - exp(-min(looked, SHOULDER.x)) * pow(1.0 + max(looked - SHOULDER.x, 0.0) / SHOULDER.y, vec3(-SHOULDER.y));
  return pow(x, vec3(1.0 / 2.2));
}
vec3 untoned(vec3 shown) {
  vec3 left = max(1.0 - pow(max(shown, 0.0), vec3(2.2)), 1e-6);
  float k = SHOULDER.x, m = SHOULDER.y;
  vec3 lo = -log(left), hi = k + m * (pow(left * exp(k), vec3(-1.0 / m)) - 1.0);
  return mix(lo, hi, step(1.0 - exp(-k), 1.0 - left));
}
// The sunlight at the eye, balanced (1: about outside the air), is kept over
// this in the alpha of the frame's first three pixels, for the dazzle.
const float SUN_CODE = 2.0;
