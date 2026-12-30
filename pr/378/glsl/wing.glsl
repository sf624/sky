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
in float vStation;
uniform sampler2D uPicture, uFrame, uRanges;
uniform mat3 uBody;
uniform vec4 uPlan; // exposed span, chord fraction at the hinge, flap limits
uniform vec4 uPath[13];
uniform vec2 uLens;
uniform vec3 uLight, uUp, uSun;
uniform vec3 uSheet; // cover, exposed diffuse light, contrast power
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

// Four spoilers above the outboard flap. The joints slant across
// the chord, and stop before the aileron at either end.
float bays(float s, float u) {
  float slant = mix(1.50, 1.12, smoothstep(7.7, 13.4, s));
  return (s - 7.44) / 1.42 + slant * (u - uPlan.y);
}

vec3 enamel(float s, float u, int kind, vec3 n) {
  float f = bays(s, u);
  float side = fract(f + 0.5) - 0.5;
  float h = u - uPlan.y, along = clamp(h / (1.0 - uPlan.y), 0.0, 1.0);
  float inner = s - uPlan.z + 0.34 * along, outer = s - uPlan.w + 0.15 * along;
  float flight = smoothstep(-0.03, 0.03, inner) * (1.0 - smoothstep(-0.03, 0.03, outer));
  float box = smoothstep(-0.02, 0.02, f) * (1.0 - smoothstep(3.98, 4.02, f));
  float front = 0.750 - 0.046 * smoothstep(7.7, 13.4, s);
  float spoiler = smoothstep(front, front + 0.004, u) * (1.0 - smoothstep(-0.003, 0.002, h));
  float joints = gap(side, 0.0065);
  float breaks = max(gap(inner, 0.019), gap(outer, 0.017));
  float hinge = gap(h, 0.0038);
  float seam = gap(u - front, 0.0023);
  float trim = gap(h + 0.009, 0.003);
  float aileron = smoothstep(0.0, 0.03, outer) * (1.0 - smoothstep(uPlan.x - 0.37, uPlan.x - 0.34, s));
  float root = smoothstep(-0.004, 0.004, h);
  float grey = 0.48 + (0.40 + 0.096 * box) * spoiler + 0.63 * root;
  grey += 0.067 * sin(floor(f) * 2.11 + 0.85) * spoiler * box;
  grey += 0.014 * sin(26.0 * u + 0.4) + 0.01 * sin(12.4 * s + 0.8 * u);
  grey *= 1.0 - 0.62 * joints * spoiler * box;
  grey *= 1.0 - 0.28 * seam * flight - 0.72 * hinge * (flight + aileron);
  grey *= 1.0 - 0.74 * breaks * smoothstep(0.63, 0.80, u);
  grey *= 1.0 - 0.54 * gap(s - 4.86, 0.016) * root;
  grey += 0.37 * trim * (flight + aileron) + 0.26 * gap(u - front - 0.006, 0.002);
  // A thin seal on the flap and the outboard aileron.
  float strip = smoothstep(0.938, 0.941, u) * (1.0 - smoothstep(0.955, 0.958, u));
  grey *= 1.0 - (0.09 * strip + 0.28 * gap(u - 0.938, 0.0016)) * flight;
  grey += 0.12 * gap(u - 0.955, 0.0025) * flight;
  grey *= 1.0 - 0.41 * gap(h - 0.025, 0.0022) * aileron;
  // Walkway border, access covers and paired screw heads along each hinge.
  float border = gap(u - front + 0.029, 0.0031) + gap(u - 0.218, 0.0031);
  float holes = gap(fract(6.1 * s) - 0.5, 0.067) * (gap(h + 0.022, 0.0034) + gap(u - front - 0.013, 0.0026));
  float disc = length(vec2(fract(f + 0.77) - 0.5, (u - 0.462) * 2.9));
  float access = gap(disc - 0.072, 0.0038);
  float marking = 0.68 * border + 0.46 * access + 0.55 * holes;
  grey *= 1.0 - marking * (1.0 - smoothstep(16.2, 16.3, s));
  // The rear skin is paler than the box. Dirt behind a hinge follows
  // the flow, strongest at the ends where the flap runs in a recess.
  float stain = box * exp(-89.0 * abs(side + 0.019)) * exp(-14.0 * abs(h - 0.012));
  grey *= 1.0 - 0.26 * stain - 0.34 * smoothstep(0.981, 1.0, u);
  float wipe = sin(73.1 * s + 1.3 * u) + sin(124.8 * s + 0.3 * sin(u * 17.0));
  grey += 0.01 * wipe * (1.0 - smoothstep(0.008, 0.047, fwidth(s)));
  grey *= 1.0 - 0.12 * exp(-48.0 * abs(side - 0.02)) * spoiler * box;
  grey *= 1.0 - 0.27 * uFlap * exp(-10.0 * abs(inner)) * root;
  grey *= 1.0 - 0.15 * uFlap * exp(-12.0 * abs(outer)) * root;
  float leading = 1.0 - smoothstep(0.092, 0.134, u);
  float slat = 0.126 + 0.077 * smoothstep(7.0, 20.5, s);
  float slatJoint = gap(fract((s + 0.6 * u) / 3.16) - 0.5, 0.0026);
  grey *= 1.0 - 0.42 * gap(u - slat, 0.0019) - 0.21 * slatJoint * leading;
  grey += 0.16 * gap(u - slat - 0.012, 0.002);
  // The box coating ends before the painted cap.
  float tip = uPlan.x - s;
  grey += (1.0 - smoothstep(0.30, 0.34, tip)) * 0.29 * (1.0 - root);
  grey *= 1.0 - 0.31 * gap(tip - 0.35, 0.009);
  // The aft portion of each fairing turns with the flap. Its service
  // joint crosses the crown and continues under the belly.
  float collar = gap(u - 0.72, 0.0045) + gap(u - 0.19, 0.004);
  float rim = gap(u - 0.737, 0.004);
  if (kind == 17) {
    float rib = gap(side, 0.026) + 0.4 * gap(abs(side) - 0.11, 0.014);
    float label = (1.0 - smoothstep(0.21, 0.24, 0.5 - abs(side))) * gap(h + 0.036, 0.017);
    float marks = gap(fract(u * 178.0) - 0.5, 0.21);
    vec3 back = vec3(0.64, 0.61, 0.58) * (1.0 - 0.52 * rib - 0.32 * gap(h, 0.007));
    // Light falls away into the hinge pocket. On the underside
    // each actuator meets a pair of lugs either side of its pin.
    float reach = smoothstep(front - 0.003, front + 0.091, u);
    float pin = (1.0 - smoothstep(0.003, 0.079, 0.5 - abs(side))) * gap(h + 0.068, 0.025);
    back *= (0.45 + 0.55 * reach) * (1.0 - 0.50 * pin);
    return back + (vec3(0.30, 0.21, 0.12) - vec3(0.07, 0.18, 0.16) * marks) * label;
  }
  if (kind == 15) return vec3(0.17, 0.34, 0.29) * (0.82 + 0.28 * n.y);
  if (kind == 18) {
    float rod = smoothstep(0.52, 0.55, u) * (1.0 - smoothstep(0.89, 0.91, u));
    return vec3((0.16 + 0.25 * rod) * (0.8 + 0.62 * n.y) + 0.28 * gap(u - 0.49, 0.026));
  }
  if (kind == 19) return vec3(0.68);
  if (kind == 6) return vec3(1.06 + 0.19 * n.y - 0.48 * collar + 0.19 * rim);
  if (kind == 10) return vec3(u < 0.24 ? 0.56 : 0.13);
  if (kind == 11) return vec3(0.79 - 0.4 * gap(u - 0.87, 0.015));
  if (kind == 4 || kind == 9) {
    // Recessed end rib and a narrow flange by the skins.
    return vec3(0.10 + 0.057 * n.y + 0.19 * smoothstep(0.97, 0.993, u));
  }
  if (kind == 3 || kind == 7) return vec3(0.18 + 0.09 * n.y);
  if (kind == 1 || kind == 5 || kind == 8 || kind == 13) {
    // The leading part comes out from under the spoiler. Keep the
    // dark line of the seal on the flap as the panel slides aft.
    float band = 1.05 - 0.17 * smoothstep(0.98, 1.0, u);
    band -= 0.27 * gap(h - 0.058, 0.0018) + 0.14 * gap(h + 0.014, 0.0016);
    band -= 0.36 * gap(h - 0.002, 0.0015);
    band += 0.04 * sin(39.0 * u) + 0.01 * sin(16.0 * s);
    float row = fract((s - 7.13) * (24.0 / 8.23) + 0.5) - 0.5;
    float stain = kind == 1 ? gap(row, 0.042) * gap(u - 0.805, 0.014) : 0.0;
    float hollow = 1.0 - smoothstep(0.773, 0.805, u);
    float lip = gap(u - 0.806, 0.021);
    float span = s + 1.95 * h;
    float join = gap(span - 10.95, 0.007);
    float cuff = gap(span - 9.01, 0.057) + gap(span - 13.24, 0.057);
    float streak = gap(row + 0.022 - 0.41 * (u - 0.80), 0.040) * gap(u - 0.818, 0.024);
    float tint = 0.11 * lip - 0.39 * hollow - 0.42 * stain - 0.13 * streak;
    tint -= 0.19 * join + 0.11 * cuff * lip + 0.038 * smoothstep(0.94, 0.96, u);
    if (kind == 1) band *= 1.0 + tint * uFlap;
    return vec3(band * (1.0 - 0.07 * uFlap));
  }
  if (kind == 12) {
    float wash = 0.94 - 0.29 * gap(h - 0.013, 0.002) + 0.027 * sin(h * 73.0);
    wash -= 0.12 * smoothstep(0.98, 1.0, u) + 0.13 * exp(-16.0 * abs(inner));
    return vec3(wash * (0.22 + 0.78 * smoothstep(0.25, 0.85, n.y)));
  }
  vec3 enamelTint = mix(vec3(0.841, 0.896, 1.0), vec3(1.0, 0.998, 0.982), clamp(root + spoiler, 0.0, 1.0));
  return grey * mix(enamelTint, vec3(0.68, 0.72, 0.77), leading);
}

// Small changes in slope at the ribs and at the edges of the spoilers
// shift the reflected sky. Keep the wavelength fixed to the surface.
vec3 coatNormal(vec3 n, float s, float u, int kind) {
  float panel = bays(s, u);
  float spoiler = smoothstep(0.70, 0.75, u) * (1.0 - smoothstep(-0.017, 0.0, u - uPlan.y));
  spoiler *= smoothstep(0.0, 0.02, panel) * (1.0 - smoothstep(3.98, 4.0, panel));
  float taper = 1.0 - smoothstep(0.08, 0.32, fwidth(s));
  float rib = sin(10.68 * s + 0.7 * sin(2.21 * s) + 0.93 * u);
  float tilt = 0.022 * sin(floor(panel) * 2.37 + 1.65) * spoiler;
  float curve = 0.0027 * rib * taper + 0.0047 * sin(2.5 * s + 0.48 * sin(s));
  if ((kind != 0 && kind != 16) || n.y < 0.55) return n;
  return normalize(n + vec3(uSide * curve, 0.0, tilt + 0.004 * sin(35.0 * u + 0.31 * s)));
}

void main() {
  float s = vStation, u = vPanel.x;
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
  if (kind == 6 || (kind >= 10 && kind != 14)) metal = 0.0;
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
  // A grey sky lights the upper skin even when we look down at the
  // sea. Use this light where the sheet cuts off the direct beam.
  // A lowered flap presents less area to the bright zenith.
  float shade = uSheet.x * smoothstep(0.02, 0.24, uSun.y) * (1.0 - smoothstep(0.02, 0.60, dot(beam, LUMA)));
  if (shade > 0.0 && mu > 0.0) {
    vec3 lamp = toned(vec3(pow(mu * uSheet.y, uSheet.z)));
    diffuse = mix(diffuse, max(diffuse, lamp), shade * smoothstep(0.0, 0.7, mu));
  }
  // The spar shelters the linkages. The cylinder sees the sky above
  // the opening, but the bearings deep inside mostly see one another.
  if (kind == 3 || kind == 4 || kind == 7 || kind == 9 || kind == 15 || kind == 18) {
    float open = kind == 18 ? smoothstep(0.06, 0.81, u) : 0.0;
    direct *= 0.17 + 0.7 * open;
    diffuse *= 0.67 + 0.28 * open;
  }
  float nl = max(dot(n, uLight), 0.0);
  float sunlit = smoothstep(0.07, 0.61, dot(direct, LUMA));
  vec3 skyLight = untoned(clamp(diffuse, 0.0, 0.89));
  vec3 incident = skyLight + (0.74 * nl + 0.046 * day) * direct;
  if (kind == 17 || kind == 15 || kind == 18) {
    incident += day * vec3(0.070, 0.065, 0.058);
  }
  if (kind == 6) incident += vec3(0.052, 0.061, 0.077) * day * (1.0 - cover) * (0.3 + 0.7 * room);
  float across = smoothstep(2.0, uPlan.x, s);
  float spec = clamp(dot(bounce, uLight), 0.0, 1.0);
  float gleam = pow(spec, 126.0) * (0.24 + 0.33 * grazing) + pow(spec, 720.0) * (1.42 + 1.86 * metal);
  // The film lies above the paint. A dark crevice receives little sky
  // but the neighbouring lip catches a fine glint at grazing angles.
  float polished = smoothstep(0.23, 0.71, material.g);
  if (kind == 10 || kind == 17 || kind == 18) polished = 0.0;
  float groove = 1.0 - smoothstep(0.001, 0.017, abs(u - uPlan.y));
  float joint = u - uPlan.y;
  float edge = smoothstep(-0.025, -0.005, joint) * (1.0 - smoothstep(-0.005, 0.004, joint));
  if (kind != 0 && kind != 16) groove = edge = 0.0;
  vec3 radiance = material * incident * (1.0 - 0.72 * sheen) * (1.0 - 0.26 * groove);
  radiance += edge * 0.16 * (nl * direct + reflection);
  radiance += polished * (sheen * reflection + gleam * direct * smoothstep(-0.02, 0.08, nl));
  if (kind == 1 && uFlap > 0.0) {
    // The rounded nose reflects more sky than the trailing edge.
    float crown = 1.0 - smoothstep(0.795, 0.925, u);
    radiance += (vec3(0.117, 0.133, 0.147) + reflection * 0.074) * uFlap * crown * day * smoothstep(0.773, 0.796, u);
  }
  if (kind == 1 || kind == 8 || kind == 19) {
    // The lip shades the flap and its little vanes until the
    // slot opens. Undo the sweep of the outer track to measure
    // travel as a fraction of the original overlap.
    float travel = kind == 8 ? uPath[2].z : uPath[1].z / cos(radians(25.0));
    float edgeGap = u - uPlan.y + 0.109 * travel;
    float close = 1.0 - smoothstep(0.91, 1.065, travel);
    float shadow = 1.0 - smoothstep(0.003, 0.031, edgeGap);
    radiance *= 1.0 - (0.45 + 0.32 * uFlap) * shadow * close;
  }
  vec3 col = toned(max(radiance, 0.0));
  col += (0.024 * day + 0.012 * cover) * (1.0 - across) * exp(-s * 0.083);
  col += 0.026 * sunlit * vec3(1.0, 0.71, 0.47) * (1.0 - across);
  if (kind == 6) col *= 0.84 + 0.14 * room + 0.07 * n.y;
  // In the dark the upper skin takes light from the night sky
  // and a little warm light at the root of the wing.
  float dark = 1.0 - day;
  if (dark > 0.0) {
    vec3 ambient = vec3(0.043, 0.055, 0.068) * smoothstep(0.03, 0.21, lit);
    vec3 cabin = vec3(0.095, 0.081, 0.065) * exp(-0.094 * s);
    col += (ambient + cabin) * material * smoothstep(-0.12, 0.83, mu) * dark;
  }
  // Looking out from behind the wing, the forward position lamp is
  // screened by its housing. Only a little tint shows in the cover.
  // The aft white light and the strobe occupy a separate small spot.
  if (s > uPlan.x - 1.3 && kind < 6) {
    vec3 nav = uSide < 0.0 ? vec3(1.0, 0.06, 0.025) : vec3(0.08, 1.0, 0.41);
    // A still opens between flashes. Pausing retains the flight phase.
    float flash = 1.0 - smoothstep(0.014, 0.044, abs(fract(uTime / 1.16) - 0.5));
    float tip = uPlan.x - s;
    // About two metres of chord at the cut. Fade from the small
    // luminous core to clear glass and keep the paint outside it.
    float fore = length(vec2(tip - 0.054, 2.0 * (u - 0.052)));
    float aft = length(vec2(tip - 0.036, 2.0 * (u - 0.958)));
    float lens = 1.0 - smoothstep(0.114, 0.158, fore);
    float white = 1.0 - smoothstep(0.028, 0.086, aft);
    col = mix(col, col * 0.46 + vec3(0.058, 0.071, 0.079) * day, 0.83 * lens);
    col += nav * (0.12 * lens + (0.08 + 0.34 * dark) * exp(-31.0 * fore));
    // The far side of the lens sits below the leading edge seen from
    // this seat. A trace of its reflection reaches the top of the cap.
    float rim = exp(-9.0 * tip) * (1.0 - smoothstep(0.29, 0.51, u));
    col += white * (0.25 + 0.55 * dark + 0.91 * flash);
    col += dark * (nav * 0.136 * rim + (0.046 + 0.21 * flash) * exp(-7.0 * aft));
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
