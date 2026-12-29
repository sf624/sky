#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#include "tone.glsl"

// Aircraft paint and metal. The sky has already been exposed. Read the
// sky and distances from the temporal mean, the sunlight from this
// frame. Neither the wing nor the window ever enters the sky's meter.
in vec3 vPoint, vNormal;
in vec2 vPanel;
uniform sampler2D uPicture, uFrame, uRanges;
uniform mat3 uBody;
uniform vec2 uLens;
uniform vec3 uLight, uUp, uSun;
uniform float uFlap, uTime, uSide, uStops, uRain;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Like mean.glsl, decode inverse kilometres. A scattering event
// beyond about 140 m has little bearing on the path to the wing.
float nearby(vec2 uv) {
  vec2 bytes = floor(textureLod(uRanges, uv, 0.0).rg * 255.0 + 0.5);
  float code = dot(bytes, vec2(256.0, 1.0)) / 65535.0;
  return clamp(exp2(20.0 * (0.5 - code)) - 7.0, 0.0, 115.0);
}

float mist(vec2 uv) {
  float local = 0.0;
  for (int j = 0; j < 4; ++j) {
    for (int i = 0; i < 4; ++i) {
      local += nearby(uv + (vec2(i, j) - 1.5) * vec2(0.017, 0.031));
    }
  }
  local *= 1.0 / 16.0;
  const float haze = 0.8;  // inverse kilometres
  if (local <= haze) return 0.001 * local;

  // A short path along a cloud edge can hide the tip for one frame.
  // Fog close enough to do that should also fill nearby directions.
  // Limit the local estimate by a harmonic mean over a wider angle.
  // Add a light haze so a clear ray has finite weight. In uniform
  // fog the limit stays above the local estimate.
  vec2 stepUV = min(0.13 * uLens, vec2(0.20, 0.27));
  float paths = 0.0;
  // Include a row at the height of this point on the wing.
  for (int j = 0; j < 3; ++j) {
    for (int i = 0; i < 4; ++i) {
      vec2 p = uv + (vec2(i, j) - vec2(1.5, 1.0)) * stepUV;
      paths += 1.0 / (haze + nearby(p));
    }
  }
  return 0.001 * min(local, 12.0 / paths);  // per metre
}

float gap(float d, float radius) {
  float footprint = max(fwidth(d), 0.00001);
  float halfWidth = max(radius, 0.45 * footprint);
  float coverage = 1.0 - smoothstep(halfWidth - 0.5 * footprint, halfWidth + 0.5 * footprint, abs(d));
  return coverage * radius / halfWidth;
}

// The moving panels follow the aft spar. Their widths decrease outboard.
// Measure the joints in the material coordinates of the undeformed wing.
float bays(float s) {
  float x = (s - 6.85) / 12.45;
  return 6.0 * x + 0.88 * x * (x - 1.0);
}

vec3 enamel(float s, float u, int kind, vec3 n) {
  float f = bays(s);
  float side = fract(f + 0.5) - 0.5;
  float inboard = 1.0 - smoothstep(19.27, 19.34, s);
  float flight = smoothstep(6.81, 6.89, s) * inboard;
  float front = 0.556 + 0.014 * smoothstep(7.0, 18.0, s);
  float spoiler = smoothstep(front, front + 0.004, u) * (1.0 - smoothstep(0.712, 0.717, u));
  float joints = gap(side + 0.17 * (u - 0.715), 0.0057);
  float breaks = max(gap(s - 6.85, 0.022), gap(s - 19.3, 0.018));
  float hinge = gap(u - 0.715, 0.0047);
  float seam = gap(u - front, 0.0023);
  float trim = gap(u - 0.704, 0.0039);
  float lip = gap(u - 0.731, 0.0057);
  float aileron = smoothstep(19.29, 19.32, s) * (1.0 - smoothstep(23.42, 23.5, s));
  float root = smoothstep(0.71, 0.73, u);
  float panel = floor(f + 0.17 * (u - 0.715));
  float grey = 0.51 + 0.45 * spoiler + 0.65 * root;
  grey += 0.072 * sin(panel * 2.11 + 0.85) * spoiler;
  grey += 0.014 * sin(26.0 * u + 0.4) + 0.01 * sin(12.4 * s + 0.8 * u);
  grey *= 1.0 - 0.65 * joints * spoiler * inboard;
  grey *= 1.0 - 0.36 * seam * inboard - 0.72 * hinge * (inboard + aileron);
  grey *= 1.0 - 0.73 * breaks * smoothstep(0.56, 0.74, u);
  grey *= 1.0 - 0.48 * gap(s - 23.46, 0.013) * root;
  grey += 0.42 * trim * (inboard + aileron) + 0.26 * gap(u - front - 0.006, 0.002);
  // The aileron has a narrow seal. A band of exposed aluminium
  // runs back to the painted trailing edge of the flap.
  float spanwise = smoothstep(6.85, 7.0, s) * (1.0 - smoothstep(23.4, 23.5, s));
  float strip = smoothstep(0.924, 0.926, u) * (1.0 - smoothstep(0.955, 0.958, u));
  grey *= 1.0 - (0.10 * strip + 0.32 * gap(u - 0.925, 0.0016)) * spanwise;
  grey += 0.14 * gap(u - 0.955, 0.0025) * spanwise;
  grey *= 1.0 - 0.48 * gap(u - 0.743, 0.0024) * aileron;
  // Walkway border, access covers and paired screw heads along each hinge.
  float border = gap(u - front + 0.029, 0.0031) + gap(u - 0.218, 0.0031);
  float holes = gap(fract(6.1 * s) - 0.5, 0.067) * (gap(u - 0.692, 0.0034) + gap(u - 0.577, 0.0026));
  float disc = length(vec2(fract(f + 0.77) - 0.5, (u - 0.462) * 2.9));
  float access = gap(disc - 0.072, 0.0038);
  float marking = 0.68 * border + 0.46 * access + 0.55 * holes;
  grey *= 1.0 - marking * (1.0 - smoothstep(16.2, 16.3, s));
  // The rear skin is paler than the box. Dirt behind a hinge follows
  // the flow, strongest at the ends where the flap runs in a recess.
  float stain = exp(-108.0 * abs(side + 0.019)) * exp(-11.0 * abs(u - 0.727));
  grey *= 1.0 - 0.26 * stain - 0.34 * smoothstep(0.981, 1.0, u);
  float wipe = sin(73.1 * s + 1.3 * u) + sin(124.8 * s + 0.3 * sin(u * 17.0));
  grey += 0.01 * wipe * (1.0 - smoothstep(0.008, 0.047, fwidth(s)));
  float split = smoothstep(0.535, 0.58, u) * (1.0 - smoothstep(0.718, 0.73, u));
  grey *= 1.0 - 0.10 * exp(-48.0 * abs(side - 0.02)) * split;
  grey *= 1.0 - 0.27 * uFlap * exp(-10.0 * abs(s - 6.85)) * root;
  grey *= 1.0 - 0.15 * uFlap * exp(-12.0 * abs(s - 19.3)) * root;
  float leading = 1.0 - smoothstep(0.092, 0.134, u);
  float slat = (0.18 - 0.036 * smoothstep(9.0, 21.0, s));
  grey *= 1.0 - 0.42 * gap(u - slat, 0.0019) - 0.21 * joints * leading;
  grey += 0.16 * gap(u - slat - 0.012, 0.002);
  grey *= 1.0 - 0.22 * gap(s - 24.72, 0.012);
  grey += 0.078 * smoothstep(24.74, 24.82, s);
  // The aft portion of each fairing turns with the flap. Its service
  // joint crosses the crown and continues under the belly.
  float collar = gap(u - 0.798, 0.0045);
  float rim = gap(u - 0.81, 0.004);
  if (kind == 6) return vec3(1.06 + 0.19 * n.y - 0.48 * collar + 0.19 * rim);
  if (kind == 10) return vec3(u < 0.24 ? 0.56 : 0.13);
  if (kind == 3 || kind == 4 || kind == 7 || kind == 9) return vec3(kind == 4 ? 0.46 : 0.20);
  if (kind == 1 || kind == 5 || kind == 8) {
    grey *= 1.0 - uFlap * (0.094 + 0.29 * exp(-27.0 * max(u - 0.715, 0.0)));
    grey += 0.36 * lip * flight;
  }
  vec3 enamelTint = mix(vec3(0.841, 0.896, 1.0), vec3(1.0, 0.998, 0.982), clamp(root + spoiler, 0.0, 1.0));
  return grey * mix(enamelTint, vec3(0.68, 0.72, 0.77), leading);
}

// Small changes in slope at the ribs and at the edges of the spoilers
// shift the reflected sky. Keep the wavelength fixed to the surface.
vec3 coatNormal(vec3 n, float s, float u, int kind) {
  float panel = bays(s) + 0.17 * (u - 0.715);
  float spoiler = smoothstep(0.55, 0.58, u) * (1.0 - smoothstep(0.69, 0.72, u));
  float taper = 1.0 - smoothstep(0.08, 0.32, fwidth(s));
  float rib = sin(10.68 * s + 0.7 * sin(2.21 * s) + 0.93 * u);
  float tilt = 0.022 * sin(floor(panel) * 2.37 + 1.65) * spoiler;
  float curve = 0.0027 * rib * taper + 0.0047 * sin(2.5 * s + 0.48 * sin(s));
  if (kind == 6 || kind == 10 || n.y < 0.55) return n;
  return normalize(n + vec3(uSide * curve, 0.0, tilt + 0.004 * sin(35.0 * u + 0.31 * s)));
}

void main() {
  float s = abs(vPoint.x), u = vPanel.x;
  int kind = int(vPanel.y + 0.5);
  vec3 n = coatNormal(normalize(vNormal), s, u, kind), view = -normalize(vPoint);
  vec3 eye = uBody * -view;
  vec2 uv = 0.5 + 0.5 * eye.xy * uLens / max(0.001, eye.z);
  vec3 sky = textureLod(uPicture, uv, 0.0).rgb;
  vec3 upper = (textureLod(uPicture, vec2(0.23, 0.8), 0.0).rgb +
                textureLod(uPicture, vec2(0.5, 0.89), 0.0).rgb +
                textureLod(uPicture, vec2(0.78, 0.81), 0.0).rgb) / 3.0;
  vec3 beam = SUN_CODE * vec3(texelFetch(uFrame, ivec2(0), 0).a, texelFetch(uFrame, ivec2(1, 0), 0).a, texelFetch(uFrame, ivec2(2, 0), 0).a);
  float day = smoothstep(-0.16, 0.08, uSun.y);
  float lit = clamp(dot(upper, LUMA), 0.04, 0.97);
  float cover = smoothstep(1.15, 3.21, uStops) * day;
  float mu = dot(n, uUp);
  float paint = (0.23 + 0.132 * day + 0.344 * cover + 0.22 * (lit - 0.54)) * mix(0.19, 1.0, day);
  paint *= 0.86 + 0.14 * mu;
  float diffuseSky = smoothstep(0.48, 0.69, lit);
  paint += 0.037 * diffuseSky * day * (1.0 - cover) * (1.0 - min(1.0, dot(beam, LUMA)));
  vec3 tint = (upper - lit) * vec3(1.22, 1.0, 1.01);
  vec3 diffuse = paint * (vec3(1.0) + tint + vec3(0.036, 0.0, -0.02) * cover);
  // Recover a rough environment in linear light from the sky already
  // drawn. Several nearby samples blur the clouds across the clear coat.
  vec3 bounce = reflect(-view, n);
  vec3 refl = uBody * bounce;
  vec2 at = 0.5 + 0.5 * refl.xy * uLens / max(0.05, refl.z);
  vec2 reflected = clamp(at, 0.022, 0.978);
  vec2 blur = uLens * 0.015;
  vec3 environment = 0.36 * textureLod(uPicture, reflected, 0.0).rgb;
  environment += 0.16 * (textureLod(uPicture, reflected + blur, 0.0).rgb +
                         textureLod(uPicture, reflected - blur, 0.0).rgb +
                         textureLod(uPicture, reflected + vec2(blur.x, -blur.y), 0.0).rgb +
                         textureLod(uPicture, reflected + vec2(-blur.x, blur.y), 0.0).rgb);
  float inside = (1.0 - smoothstep(0.42, 0.55, max(abs(at.x - 0.5), abs(at.y - 0.5)))) * smoothstep(0.0, 0.35, refl.z);
  environment = mix(upper, environment, inside);
  vec3 reflection = untoned(min(environment, vec3(0.927)));
  float grazing = pow(1.0 - clamp(abs(dot(n, view)), 0.0, 1.0), 5.0);
  float above = smoothstep(-0.16, 0.23, dot(bounce, uUp));
  float metal = 1.0 - smoothstep(0.107, 0.147, u);
  if (kind == 6 || kind == 10) metal = 0.0;
  float gloss = smoothstep(0.533, 0.58, u);
  float sheen = (0.054 + 0.54 * grazing + 0.22 * metal) * (0.20 + 0.80 * above);
  sheen *= 0.43 + 0.57 * max(gloss, metal);
  // The cabin shades the root when lit from the opposite side. A
  // fairing also sits in the shadow of the trailing edge ahead of it.
  float reach = -uSide * uLight.x;
  float shadow = smoothstep(0.0, 0.16, reach) *
                 (1.0 - smoothstep(1.75, 2.35, vPoint.y + s * uLight.y / max(0.04, reach)));
  vec3 direct = (1.0 - shadow) * beam;
  float room = smoothstep(0.74, 1.0, u);
  if (kind == 6) {
    direct *= mix(0.2, 1.0, room) * (1.0 - 0.67 * smoothstep(-0.26, 0.76, uLight.z));
    diffuse = mix(diffuse, vec3(paint) * vec3(0.92, 0.97, 1.07), 0.44);
  }
  vec3 material = enamel(s, u, kind, n);
  float nl = max(dot(n, uLight), 0.0);
  float sunlit = smoothstep(0.07, 0.61, dot(direct, LUMA));
  vec3 skyLight = untoned(clamp(diffuse, 0.0, 0.89));
  vec3 incident = skyLight + (0.74 * nl + 0.046 * day) * direct;
  if (kind == 6) incident += vec3(0.052, 0.061, 0.077) * day * (1.0 - cover) * (0.3 + 0.7 * room);
  float across = smoothstep(2.0, 22.0, s);
  float spec = clamp(dot(bounce, uLight), 0.0, 1.0);
  float gleam = pow(spec, 126.0) * (0.24 + 0.33 * grazing) + pow(spec, 720.0) * (1.42 + 1.86 * metal);
  // The film lies above the paint. A dark crevice receives little sky
  // but the neighbouring lip catches a fine glint at grazing angles.
  float polished = smoothstep(0.23, 0.71, material.g);
  if (kind == 10) polished = 0.0;
  float groove = 1.0 - smoothstep(0.001, 0.017, abs(u - 0.715));
  float edge = smoothstep(0.69, 0.71, u) * (1.0 - smoothstep(0.71, 0.719, u));
  if (kind == 6 || kind == 10) groove = edge = 0.0;
  vec3 radiance = material * incident * (1.0 - 0.72 * sheen) * (1.0 - 0.26 * groove);
  radiance += edge * 0.16 * (nl * direct + reflection);
  radiance += polished * (sheen * reflection + gleam * direct * smoothstep(-0.02, 0.08, nl));
  vec3 col = toned(max(radiance, 0.0));
  col += (0.024 * day + 0.012 * cover) * (1.0 - across) * exp(-s * 0.083);
  col += 0.026 * sunlit * vec3(1.0, 0.71, 0.47) * (1.0 - across);
  if (kind == 6) col *= 0.84 + 0.14 * room + 0.07 * n.y;
  if (kind == 3 && s < 18.6 && s > 7.1) {
    float light = smoothstep(0.46, 0.74, u) * (1.0 - smoothstep(0.84, 0.98, u));
    float track = smoothstep(0.06, 0.12, abs(s - 8.8)) * smoothstep(0.06, 0.12, abs(s - 13.25));
    track *= smoothstep(0.06, 0.12, abs(s - 10.98)) * smoothstep(0.06, 0.12, abs(s - 16.05));
    // The gap reflects the light behind it, broken up by the tracks.
    col = mix(col, 0.52 * sky + 0.48 * upper, day * track * light);
  }
  // In the dark the upper skin takes light from the night sky
  // and a little warm light at the root of the wing.
  float dark = 1.0 - day;
  if (dark > 0.0) {
    vec3 ambient = vec3(0.043, 0.055, 0.068) * smoothstep(0.03, 0.21, lit);
    vec3 cabin = vec3(0.095, 0.081, 0.065) * exp(-0.094 * s);
    col += (ambient + cabin) * material * smoothstep(-0.12, 0.83, mu) * dark;
  }
  // A coloured lens facing forward and a smaller white light facing
  // aft. At night, light off the cap also falls on the last panels.
  if (s > 21.0 && kind != 6 && kind != 10) {
    vec3 nav = uSide < 0.0 ? vec3(1.0, 0.07, 0.03) : vec3(0.09, 1.0, 0.47);
    float flash = 1.0 - smoothstep(0.014, 0.044, abs(fract(uTime / 1.16 + 0.5) - 0.5));
    float hot = smoothstep(26.19, 26.33, s) * (1.0 - smoothstep(0.26, 0.48, u));
    col += hot * (nav * (1.1 - 0.78 * day) + 0.75 * flash);
    float aft = smoothstep(26.14, 26.39, s) * smoothstep(0.81, 0.99, u);
    float spill = exp(1.19 * (s - 26.5));
    col += dark * (aft * (0.82 + 0.5 * flash) + spill * (0.305 * nav + 0.21 * flash));
  }
  // The far tip fades first. The glass and the lamp see the same fog.
  float water = mist(uv);
  if (uRain > 0.0) {
    // The wet enamel reflects diffuse light from the overcast. Fog in
    // the far field fills more of the pixel than on the way to the wing.
    float lift = smoothstep(2.62, 3.40, uStops);
    col *= 1.0 - uRain * cover * (0.38 - 0.36 * lift);
    col += (1.0 - col) * vec3(0.17, 0.16, 0.16) * uRain * lift;
    water = mix(water, min(water, 0.074 + 0.14 * water), uRain);
  }
  float distanceToEye = length(vPoint);
  float through = exp(-distanceToEye * water * (1.32 + 1.24 * across));
  outColor = vec4(mix(sky, col, through), 1.0);
}
