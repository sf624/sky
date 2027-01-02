// As the view turns away from the window so does its light.
float glazing(float facing) {
  return smoothstep(0.15, 0.48, facing);
}

// A wing crossing the sun screens the sun's dazzle as well as the
// light it throws on the pane. Average across the small solar disc to
// avoid switching the whole reflection when its centre crosses a seam.
float screened(highp sampler2D wing, vec3 sun, vec2 size, float lens) {
  if (sun.z <= 0.0) return 0.0;
  vec2 uv = 0.5 + 0.5 * sun.xy / (sun.z * lens) * vec2(size.y / size.x, 1.0);
  if (any(greaterThanEqual(abs(uv - 0.5), vec2(0.5)))) return 0.0;
  float scale = 0.00466 * 0.5 * size.y / (sun.z * lens);
  vec2 r = 0.68 * scale / size;
  // Foreshortening stretches the image of the disc at oblique angles.
  float stretch = 1.0 / (sun.z * (1.0 + sun.z));
  float cover = 0.12 * textureLod(wing, uv, 0.0).a;
  for (int i = 0; i < 8; ++i) {
    float a = 0.78539816 * (float(i) + 0.5);
    vec2 p = vec2(cos(a), sin(a));
    p += stretch * dot(sun.xy, p) * sun.xy;
    cover += 0.11 * textureLod(wing, uv + r * p, 0.0).a;
  }
  return clamp(cover, 0.0, 1.0);
}
