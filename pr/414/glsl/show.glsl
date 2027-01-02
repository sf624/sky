#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Copies the picture of the aircraft's view to the canvas, which may be larger.
uniform sampler2D uPicture;
uniform vec2 uSize;     // of the canvas
uniform float uDither;  // 0 when the picture is rounded to 8 bits already
out vec4 outColor;

// hash12 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 col = textureLod(uPicture, gl_FragCoord.xy / uSize, 0.0).rgb;
  // Triangular dither of one 8-bit step removes the banding.
  float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.31) - 1.0;
  outColor = vec4(col + uDither * n / 255.0, 1.0);
}
