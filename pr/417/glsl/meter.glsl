#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#include "tone.glsl"

// The exposure meter: each pixel of this small target is a block of the
// picture, and holds the mean of its level (log2 of the luminance before
// exposure, coded from 0 to 1) at 4 x 4 points, in 16 bits over two 8-bit
// channels. The JS reads the blocks back and sets the exposure.
// The other two channels hold the block's colour before the white balance,
// as a camera's sensor has it (its red and its blue as shares of the sum of
// the three, 8 bits each): the white balance reads the picture's colour in
// twilight (balanceFor in the JS). At each point the picture's colour as
// shown is undone step by step, as fs's main made it: the display power,
// the tone curve (untoned), the look's power, the saturation and
// the balance the frame was drawn with. So the colour read does not hang on
// the balance shown, as the level does not. Light is held at PICTURE_CLIP
// on the tone curve's way in (0.95 of white), channel by channel: the sun's
// disc and its glitter count as white and no more than white, as on a
// sensor that clips. (Where the rods' look took over the undoing is not
// exact; the JS leaves the rods' share of a block out.)
uniform sampler2D uPicture;
uniform sampler2D uFar;
uniform bool uRegional;
uniform vec2 uBlocks;   // the number of blocks across and up
uniform vec3 uBalance;        // the white balance the picture was drawn with
uniform float uLook;          // the power of its look
uniform float uSaturation;    // its saturation
out vec4 outColor;

const float PICTURE_CLIP = 3.0;

vec3 sensed(vec3 shown) {
  vec3 x = min(untoned(shown), PICTURE_CLIP);
  vec3 c = pow(x, vec3(1.0 / uLook));
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
#ifdef WEAK_LOOK
  // The camera's weak-colour law (see fs): the power on the luminance and
  // the per-channel power undone, mixed, and the saturation undone, by the
  // weight fs gave as far as it can be told from the looked value (its
  // spread in log is the power's times the saturated colour's where the
  // power is per channel; less where it is not, so the weight is low
  // there, by up to the power).
  vec3 spread = log(max(x, 1e-9));
  spread -= (spread.r + spread.g + spread.b) / 3.0;
  float strong = smoothstep(WEAK_LOOK.x, WEAK_LOOK.y, length(spread) / uLook);
  c = mix(x * pow(max(dot(x, vec3(0.2126, 0.7152, 0.0722)), 1e-30), (1.0 - uLook) / uLook), c, clamp(1.0 - (1.0 - strong) * (uSaturation - 1.0) / WEAK_LOOK.z, 0.0, 1.0));
  y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return max(y + (c - y) / mix(1.0, uSaturation, strong), 0.0) / uBalance;
#else
  return max(y + (c - y) / uSaturation, 0.0) / uBalance;
#endif
}

void main() {
  // The spare row travels with the existing meter read. The other
  // rows still cover the same 64 × 36 blocks of the picture.
  if (gl_FragCoord.y > uBlocks.y) {
    outColor = uRegional ? vec4(textureLod(uFar, vec2(0.5), 0.0).rgb, 1.0) : vec4(0.0);
    return;
  }
  vec2 size = vec2(textureSize(uPicture, 0));
  float sum = 0.0;
  vec3 colour = vec3(0.0);
  for (int k = 0; k < 16; k++) {
    vec2 at = (floor(gl_FragCoord.xy) + (vec2(k & 3, k >> 2) + 0.5) / 4.0) / uBlocks * size;
    vec4 t = texelFetch(uPicture, ivec2(at), 0);
    sum += t.a;
    colour += sensed(t.rgb);
  }
  float c = floor(sum / 16.0 * 65535.0 + 0.5), high = floor(c / 256.0);
  float all = colour.r + colour.g + colour.b;
  vec2 share = all > 0.0 ? colour.rb / all : vec2(1.0 / 3.0);
  outColor = vec4(high / 255.0, (c - 256.0 * high) / 255.0, floor(share * 255.0 + 0.5) / 255.0);
}
