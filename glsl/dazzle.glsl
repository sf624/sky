#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#include "tone.glsl"
#include "window.glsl"

// The sun's dazzle: its light strayed in a lens or an eye, over the picture
// on the canvas. A burnt-out core with a steep shoulder, a faint veil, and
// many short soft rays. That such light is a sharp core, a veil falling
// about as the angle squared, and fine radial needles fixed to the eye (or
// the lens), is after Spencer, Shirley, Zimmerman and Greenberg,
// "Physically-based glare effects for digital images" (SIGGRAPH 1995), and
// Ritschel et al., "Temporal glare" (Eurographics 2009); the sizes and
// levels here are by eye, against photographs of a high sun. (A soft
// shoulder reads as haze, a smooth rim as a lamp.)
//
// Drawn over the finished picture, not in the scene's frame: the rays are
// fixed to the picture, not to the sky, and the mean over the frames, which
// follows the sky, smeared them while the view turned. So neither the mean
// nor the meter sees any of it.
//
// Its level goes by the sunlight that reaches the eye alone (reach, its
// luminance: 1 outside the air), through the air and every cloud, not by the
// exposure: that opens at dusk, and would strengthen the dazzle as the sun
// dims. The core and the veil go by its square, the rays by its cube: they
// fade by degrees through haze and cloud edges and as the sun sinks, to
// nothing on a dim red sun. (Under REACH_MIN, a thousandth of white at most
// over the disc, it is not worked out.)
uniform sampler2D uPicture;   // the picture, as shown
uniform sampler2D uFrame;     // the last frame: its first three pixels hold the sunlight at the eye (see SUN_CODE)
uniform vec2 uSize;           // of the canvas
uniform vec3 uSun;            // the sun's direction in the camera's axes: right, up, forward
uniform float uTan;           // tan(vertical fov / 2)
uniform int uCabin;           // 0 exterior, 1 wing, 2 wing and glazing
uniform sampler2D uWing;      // the wing's coverage in alpha
uniform vec3 uWindow;         // the outward normal of the pane in camera axes
uniform float uCovered;       // fraction of the solar disc behind an opaque frame
uniform float uLook;          // the power of the picture's look
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float REACH_MIN = 0.001;
const float CORE = 2.15;                   // the size of all of it but the veil's end; the core is white to about as many degrees
const vec2 BURNT = vec2(3.5, 3.6);        // the core's level at CORE degrees, and the power of its fall
const vec2 VEIL = vec2(1.1, 12.0);        // the veil's there, falling as 1 / t^2, and faster past .y degrees
const float DARK = 0.01;                  // over light darker than this (as shown) the veil and the rays fade: a black sky has
                                          // nothing for them to lift, and there the veil read as a blurred ball (#95)

float rand(uint i, uint k) {
  // (Whole numbers, so that every GPU draws the same rays.)
  uint h = i * 1597334677u ^ k * 3812015801u;
  h = (h ^ h >> 15) * 2246822519u;
  h = (h ^ h >> 13) * 3266489917u;
  return float((h ^ h >> 16) >> 8) / 16777216.0;
}

// Uneven rays: at the angle a (radians) round the sun and t from it, of n
// places round, each with its own bearing, width (wide, of the place's
// half), strength (none under on) and length past the core (len; the long
// ones few), by seed. A ray thinner than a pixel (pix) is as wide as one,
// and as much fainter.
float rays(float a, float t, float n, float on, vec2 wide, vec2 len, float pix, float seed) {
  float x = (a / 6.28318531 + 0.5) * n, sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    float c = floor(x) + float(j);
    uint i = uint(mod(c + n, n) + n + seed + 0.5);
    float off = (x - c - 0.2 - 0.6 * rand(i, 1u)) * 6.28318531 / n;
    float w = mix(wide.x, wide.y, rand(i, 2u)) * 2.0 / n, wp = length(vec2(w, 0.6 * pix / t));
    float l = mix(len.x, len.y, pow(rand(i, 4u), 2.1));
    sum += smoothstep(on, 1.0, rand(i, 3u)) * w / wp * exp(-off * off / (wp * wp) - max(t - 0.8, 0.0) / l);
  }
  return sum;
}

void main() {
  vec3 light = SUN_CODE * vec3(texelFetch(uFrame, ivec2(0), 0).a, texelFetch(uFrame, ivec2(1, 0), 0).a, texelFetch(uFrame, ivec2(2, 0), 0).a);
  light *= 1.0 - uCovered;
  float reach = dot(light, LUMA);
  if (uCabin != 0) {
    light *= 1.0 - screened(uWing, uSun, uSize, uTan);
    reach = dot(light, LUMA);
  }
  vec3 d = normalize(vec3((gl_FragCoord.xy * 2.0 - uSize) * uTan / uSize.y, 1.0)), off = d - uSun;
  float mu = dot(d, uSun);
  if (reach < REACH_MIN || mu < 0.9) discard;

  // The light behind, before the tone curve and the look. (Held under
  // white: on the sun's disc there is no telling.)
  vec3 shown = min(textureLod(uPicture, gl_FragCoord.xy / uSize, 0.0).rgb, 0.998);
  vec3 behind = pow(untoned(shown), vec3(1.0 / uLook));
  float level = max(dot(behind, LUMA), 1e-6), lifts = level / (level + DARK);

  // (t: in CORE degrees, softened by the disc's radius.)
  float deg = degrees(2.0 * asin(0.5 * length(off)));
  float t = length(vec2(deg, 0.267)) / CORE, pix = degrees(2.0 * uTan / uSize.y) / CORE, a = dot(off.xy, off.xy) > 0.0 ? atan(off.y, off.x) : 0.0;
  // A fringe roughens the core's rim; the rays stand out of it.
  float fringe = rays(a, t, 37.0, 0.0, vec2(0.25, 0.7), vec2(0.5, 2.2), pix, 300.0) + rays(a, t, 83.0, 0.1, vec2(0.25, 0.7), vec2(0.3, 1.2), pix, 300.0);
  float ray = 2.2 * rays(a, t, 29.0, 0.15, vec2(0.4, 1.0), vec2(0.4, 1.85), pix, 5500.0)
            + 1.9 * rays(a, t, 61.0, 0.1, vec2(0.4, 0.9), vec2(0.3, 1.35), pix, 5700.0)
            + 1.3 * rays(a, t, 97.0, 0.0, vec2(0.4, 0.9), vec2(0.2, 1.0), pix, 5900.0);
  // Scatter in the two panes softens the starburst of a bare lens.
  float glass = uCabin == 2 ? glazing(dot(d, uWindow)) : 0.0;
  if (glass > 0.0) {
    ray *= 1.0 - 0.72 * glass;
    fringe = mix(fringe, 0.45, 0.48 * glass);
  }
  float strayed = BURNT.x * pow(t, -BURNT.y) * max(1.0 + 1.6 * reach * (fringe - 0.45), 0.0)
                + VEIL.x / (t * t) / (1.0 + pow(t * CORE / VEIL.y, 2.0)) * lifts
                + ray * reach * mix(0.1, 1.0, lifts) * pow(t, -1.1);
  strayed *= reach * reach * smoothstep(0.9, 0.96, mu);
  // Its skirts take on the hue of the light behind: white over a deep blue,
  // channel by channel, came out grey-brown, where photographs show a paler
  // blue.
  vec3 col = behind + strayed * mix(light / reach, behind / level, 0.7 * lifts / (1.0 + strayed));
  // (Light far too strong for the screen turns white, as in fs.)
  if (glass > 0.0) {
    float halo = mix(0.48, 0.18, smoothstep(0.42, 0.9, reach));
    float aureole = halo * glass * reach * smoothstep(0.9, 0.975, mu) / (1.0 + deg * deg / 172.0);
    col += aureole * light * vec3(1.11, 1.21, 0.73);
  }
  float lum = dot(col, LUMA);
  // Leave the colour of a bright cloud alone where the dazzle fades to nothing.
  float white = 0.85 * smoothstep(1.0, 6.0, lum) * smoothstep(0.0, 1.0, strayed);
  col = toned(pow(mix(col, vec3(lum), white), vec3(uLook)));
  // What to add over the canvas's own pixel, which blending takes times
  // 1 - this (the canvas may hold the picture enlarged and sharpened).
  outColor = vec4(clamp((col - shown) / (1.0 - shown), 0.0, 1.0), 1.0);
}
