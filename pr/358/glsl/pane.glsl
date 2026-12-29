#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#include "tone.glsl"
#include "window.glsl"

uniform sampler2D uPicture, uWing, uFrame;
uniform mat3 uBody;
uniform vec2 uSize;
uniform float uTan, uPane, uSide, uRain;
uniform vec3 uSun;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 outside(vec2 uv) {
  vec4 wing = textureLod(uWing, uv, 0.0);
  return wing.rgb + (1.0 - wing.a) * textureLod(uPicture, uv, 0.0).rgb;
}

vec3 noiseAt(vec2 at) {
  uvec2 u = uvec2(ivec2(at));
  uint n = (u.x * 112573u) ^ (u.y * 872407u);
  uvec3 h = (uvec3(n) ^ uvec3(71093u, 70667u, 69859u)) * 1597334677u;
  h ^= h >> 13;
  h *= 2246822519u;
  return vec3((h ^ (h >> 16)) >> 8) / 16777216.0;
}

// Defocused flecks on the pane, fixed to it in metres. The smaller ones
// interrupt the view a little. The long traces only catch direct light.
vec2 flecks(vec2 pos, float size, float fraction, float stretch) {
  vec2 q = pos * size;
  vec3 rnd = noiseAt(floor(q));
  vec2 r = fract(q) - 0.15 - 0.7 * rnd.xy;
  r.y /= stretch;
  float radius = mix(0.019, 0.053, rnd.x);
  float d = length(r) / radius;
  float amount = smoothstep(1.0 - fraction, 1.0, rnd.z);
  float spot = exp(-d * d);
  float glint = exp(-1.9 * dot(r + 0.72 * radius, r + 0.72 * radius) / (radius * radius));
  return vec2(spot, glint) * amount;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 colour = outside(uv);
  if (uPane < 0.5) {
    outColor = vec4(colour, 1.0);
    return;
  }
  vec2 film = (2.0 * gl_FragCoord.xy - uSize) * uTan / uSize.y;
  vec3 d = normalize(vec3(film, 1.0)), body = d * uBody;
  float facing = body.x * uSide;
  vec2 pos = body.zy * 0.18 / max(0.2, facing);
  float pane = glazing(facing);
  vec3 light = SUN_CODE * vec3(texelFetch(uFrame, ivec2(0), 0).a, texelFetch(uFrame, ivec2(1, 0), 0).a, texelFetch(uFrame, ivec2(2, 0), 0).a);
  float shade = screened(uWing, uSun, uSize, uTan);
  float reach = dot(light, LUMA) * (1.0 - shade);
  reach *= smoothstep(-0.08, 0.34, dot(uBody[0], uSun) * uSide);
  float mu = dot(d, uSun);
  float wide = 1.0 / (1.0 + 21.0 * (1.0 - mu));
  float halo = reach * reach * wide * smoothstep(0.56, 0.98, mu);
  vec2 dust = flecks(pos, 65.0, 0.35, 1.13);
  vec2 drops = flecks(pos + 0.45, 25.0, 0.16, 1.68);
  vec2 trails = flecks(pos + 0.92, 10.0, 0.14, 3.25);
  // A faint double image at oblique incidence. The reflected colour
  // depends on the sky in the current view, including the wing.
  vec2 shift = (0.004 * film + vec2(0.001, 0.0027)) * vec2(uSize.y / uSize.x, 1.0);
  vec3 ghost = outside(clamp(uv + shift, 0.0, 1.0));
  vec3 tint = vec3(0.992, 0.998, 1.0) - 0.016 * dot(film, film);
  vec3 seen = mix(colour * tint, ghost, 0.022 + 0.054 * (1.0 - facing));
  seen *= 1.0 - 0.08 * dust.x - 0.027 * drops.x;
  // Desaturate the veil under the full direct beam. A faint
  // green tint remains when the light comes through more air.
  vec3 scatter = mix(vec3(0.23, 0.48, 0.216), vec3(0.19, 0.264, 0.188), smoothstep(0.42, 0.9, reach));
  vec3 haze = scatter * halo;
  // Tiny caustics come in pairs on the two pane surfaces. These
  // stretch down the window in the marks left by drops.
  vec2 back = flecks(pos + 0.45 + vec2(0.0022, -0.0007), 25.0, 0.16, 1.56);
  vec2 scratch = flecks(pos * vec2(1.97, 0.61) + 0.983, 10.0, 0.19, 4.5);
  float glint = 0.58 * dust.y + 1.14 * drops.y + 0.66 * back.y + 0.21 * trails.y + 0.38 * scratch.y;
  haze += reach * glint * (0.21 + 0.62 * max(0.0, mu)) * (0.74 + 0.26 * wide);
  // A very broad reflection of the pale reveal inside the window.
  // As the eye pans this reflection stays on the acrylic.
  vec2 frame = (pos - vec2(0.03, 0.017)) / vec2(0.144, 0.195);
  float edge = exp(-16.0 * pow(abs(dot(frame, frame) - 0.87), 2.0));
  float indirect = smoothstep(0.14, 0.76, dot(colour, LUMA) + 0.53 * reach);
  seen += (vec3(0.89, 0.83, 0.77) - seen) * edge * (0.038 + 0.052 * reach) * indirect;
  vec3 local = colour - seen;
  float streak = exp(-abs(d.y - uSun.y) * 690.0) * exp(-abs(d.x - uSun.x) * 11.0);
  haze += vec3(0.24, 0.29, 0.185) * reach * streak;
  if (uRain > 0.0) {
    // Broad forward scatter through a damp window. The sun can be
    // hidden by the wing. The glint moves with the eye, the drops stay
    // in the plane of the acrylic.
    float lobe = reach * reach / (1.0 + 9.0 * (1.0 - mu));
    vec2 r = pos * vec2(43.0, 14.0) + 2.7;
    vec3 pattern = noiseAt(floor(r));
    vec2 centre = fract(r) - 0.24 - 0.52 * pattern.xy;
    float track = exp(-abs(centre.y) * 18.0 - 1550.0 * centre.x * centre.x);
    float beads = smoothstep(0.85, 0.99, pattern.z) * track;
    haze += vec3(0.099, 0.223, 0.108) * uRain * lobe * (1.0 + 6.0 * beads);

    // Keep some blue in the light coming through a thick layer. A
    // pale reflection from the cabin trims the contrast near the edge.
    float grey = 1.0 - smoothstep(0.04, 0.22, abs(seen.b - seen.r));
    float light = dot(seen, LUMA);
    vec3 veil = vec3(0.761, 0.844, 0.964);
    seen = mix(seen, veil, uRain * grey * smoothstep(0.11, 0.56, light) * (0.12 + 0.09 * (1.0 - reach)));
    float slope = exp(-dot(pos - vec2(0.178, -0.03), pos - vec2(0.178, -0.03)) * 126.0);
    seen = mix(seen, vec3(0.88, 0.80, 0.74), 0.25 * slope * smoothstep(0.21, 0.92, light) * uRain);
  }
  seen += (1.0 - seen) * haze + 0.05 * local;
  seen *= 1.0 - 0.022 * reach * dot(film, film);
  // A little light from either side of an abrupt edge spreads
  // across the pane. Keep the unglazed view at full sharpness.
  vec2 px = 1.12 / uSize;
  vec3 spread = outside(uv + px) + outside(uv - px)
              + outside(uv + vec2(px.x, -px.y)) + outside(uv + vec2(-px.x, px.y));
  seen += (0.25 * spread - colour) * 0.155;
  // Off-axis rays cross more acrylic on the way to the eye.
  vec2 radius = (uv - 0.5) * vec2(1.34, 1.0);
  seen *= 1.0 - 0.165 * uRain * dot(radius, radius) * (1.0 - 0.7 * reach);
  outColor = vec4(mix(colour, seen, pane), 1.0);
}
