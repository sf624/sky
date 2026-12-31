#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// The picture of the aircraft's view is a mean over frames: one frame is
// noisy (its rays cross the pixels and step through the clouds at random).
// This shader joins a new frame to the picture so far. While the view
// moves, each pixel finds what it shows now in that picture, where it was a
// frame ago.
uniform sampler2D uFrame;     // the new frame, as shown, and its level before exposure (a)
uniform sampler2D uFrameAux;  // the distance of what each pixel shows, coded (the depth, r)
uniform sampler2D uPast;      // the picture so far
uniform sampler2D uPastAux;   // its distances (r, g), and the number of frames in the mean / 64 (b)
uniform vec2 uRes;
uniform mat3 uCam;      // columns: right, up, forward
uniform float uTan;     // tan(vertical fov / 2)
uniform float uAlt;     // altitude of the eye, km
uniform mat3 uCamPast;  // the camera a frame ago
uniform float uTanPast; // and the lens of that frame
uniform vec2 uResPast;  // the size of the picture so far
uniform vec3 uWay;      // how far the eye has moved since, km
uniform float uTrust;   // the most frames a pixel's past may count for
uniform float uSteps;   // the picture is kept in steps of 1 / uSteps
uniform float uPass;    // the number of the frame
uniform float uMoving;  // 1 while the sky's own light moves (the aurora): `astray` of a pixel of the sky then counts as slipped
#ifdef UPSCALE
// The frame may be smaller than the picture (see the renderer). Each
// of its rays crosses its pixel at uJitter (in its pixels, -0.5 to 0.5),
// and the picture takes each ray where it fell, by how near it fell to
// the picture's pixel. Over the frames the rays fall all over the pixels,
// and a still picture comes out as sharp as the picture's own size.
uniform vec2 uJitter;
uniform vec2 uFrameRes;   // the part of uFrame drawn (its texture is as large as at full scale)
#ifdef KEYS
const float frameWeight = 1.0;   // High
#else
const float frameWeight = 0.5;   // Low and Mid
#endif
#endif
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outAux;

const float RG = 6360.0;        // ground radius, km

// hash12 of "Hash without Sine" by David Hoskins (MIT): see THIRD_PARTY_NOTICES.md.
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// The code of a distance (see distanceCode in the other shader) as one
// number from 0 to 1, and one over the distance (km; 0: infinitely far).
float decode(vec2 c) {
  return (floor(c.x * 255.0 + 0.5) * 256.0 + floor(c.y * 255.0 + 0.5)) / 65535.0;
}
float nearness(float code) {
  return code > 0.995 ? 0.0 : exp2((0.5 - code) * 20.0);
}

#ifdef KEYS
// Keys' six-point cubic convolution kernel (R. G. Keys, "Cubic convolution
// interpolation for digital image processing", 1981): it passes a cubic
// through unchanged, and at any offset it lets no wave through stronger than
// it came, so read frame after frame it neither rings nor grows.
float keys6(float x) {
  x = abs(x);
  return x < 1.0 ? (4.0 / 3.0 * x - 7.0 / 3.0) * x * x + 1.0
       : x < 2.0 ? ((-7.0 / 12.0 * x + 3.0) * x - 59.0 / 12.0) * x + 2.5
       : x < 3.0 ? ((x / 12.0 - 2.0 / 3.0) * x + 1.75) * x - 1.5 : 0.0;
}
#endif

// Where in the picture so far (0 to 1; outside: nowhere) was what this pixel
// shows, if that is at one over inv km from the eye (0: infinitely far)?
// Clouds and sea have come nearer by the eye's way since, at the same height
// above the ground; the sky stays (the air rides with the eye). The camera
// of that frame says which pixel it was.
vec2 whence(vec2 pixel, float inv) {
  vec3 q = normalize(uCam * vec3((pixel * 2.0 - uRes) * uTan / uRes.y, 1.0));
  if (inv > 0.0) {
    q /= inv;
    q += vec3(uWay.x, uWay.y - dot(2.0 * q.xz + uWay.xz, uWay.xz) / (2.0 * (RG + uAlt + q.y)), uWay.z);
  }
  q = q * uCamPast;
  return q.z > 0.0 ? 0.5 + 0.5 * q.xy / (q.z * uTanPast) * vec2(uResPast.y / uResPast.x, 1.0) : vec2(-1.0);
}

void main() {
#ifdef UPSCALE
  // The ray of the frame that fell nearest this pixel's middle, and its
  // weight: 1 on the middle, 0.13 a pixel of the picture off.
  // The camera sets both axes from the height. When rounding the
  // frame to whole pixels changes its aspect ratio, use the same
  // scale on both axes and line up the centres of the two views.
  vec2 fsize = uFrameRes, tsize = vec2(textureSize(uFrame, 0));
  float ratio = fsize.y / uRes.y;
  vec2 fp = (gl_FragCoord.xy - 0.5 * uRes) * ratio + 0.5 * fsize;
  ivec2 here = clamp(ivec2(floor(fp - uJitter)), ivec2(0), ivec2(fsize) - 1);
  vec2 off = (vec2(here) + 0.5 + uJitter - fp) / ratio;
  float weight = exp(-2.0 * dot(off, off)), count = -1.0;
#else
  ivec2 here = ivec2(gl_FragCoord.xy);
#endif
  // The code, and the share of the pixel's light that is not as far as it
  // says (astray: the sky behind a thin sheet, see the other shader).
  float raw = texelFetch(uFrameAux, here, 0).r * 65536.0;
  vec4 col = texelFetch(uFrame, here, 0);
#ifdef UPSCALE
  // At full size here is the pixel itself and weight is one.
  // Ground and clouds move past one another. A weight that followed
  // the jitter there made a fine grid in flight, so use the GPU's filter.
  // Open sky (the last distance code) moves with the camera alone. Keep
  // the nearest ray and its weight as at rest, once there is a past.
  // Filtering a star here and again in the past blurred it twice.
  bool smaller = ratio < 1.0 || frameWeight < 1.0;
  vec4 filtered = smaller ? textureLod(uFrame, clamp(fp - uJitter, vec2(0.5), fsize - 0.5) / tsize, 0.0) : col;
  bool skyMoves = smaller && uTrust > 1.0 && uTrust < 62.5 && raw >= 65535.0;
  if (smaller && uTrust < 62.5) {
    col.a = filtered.a;
    if (!skyMoves) {
      col.rgb = filtered.rgb;
      weight = frameWeight;
    }
  }
#endif
  // (The level of the frame's first three pixels is the sunlight at the eye,
  // for the shader "dazzle": here the level two rows up stands for it.)
  if (here.y < 2 && here.x < 5) {
    float level = texelFetch(uFrame, ivec2(here.x, 2), 0).a;
    col.a = level;
#ifdef UPSCALE
    filtered.a = level;
#endif
  }
  float code = floor(raw) / 65535.0, astray = fract(raw) / 0.75;
  float inv = nearness(code);
  // Things at different distances pass each other as the eye moves: by
  // `parallax` pixels a frame for a difference of 1 in one over the distance.
  float parallax = length(uWay) * uRes.y / (2.0 * uTan);
  vec2 st = whence(gl_FragCoord.xy, inv);
  // If something nearer was there, this pixel may show its ragged edge,
  // where one frame hits the cloud and the next misses it. Then look where
  // that nearer thing was: for a miss, it leads to the same edge; for sea
  // that the cloud has just uncovered, to the sea next to the cloud; for
  // sky, to the sky next to it. Where the nearer thing is not found there,
  // that is a stand-in, not this pixel's past: it is in doubt as far as a
  // thing at the nearer distance (`invLed`) would be (below). Taken whole,
  // in flight a star beside a cloud was copied a cloud's step further each
  // frame, into a dotted streak.
  float invLed = 0.0;
  if (uTrust > 0.0 && parallax > 0.0 && st == clamp(st, 0.0, 1.0)) {
    float invWas = nearness(decode(textureLod(uPastAux, st, 0.0).rg));
    if (parallax * (0.8 * invWas - inv) > 0.1) {
      st = whence(gl_FragCoord.xy, invWas);
      invLed = invWas;
    }
  }

  // The mean of n frames takes this one as the next. Without a past (the
  // first frame, a pixel that comes into view), this frame is the picture.
  float n = 0.0, codeNow = code;
  if (uTrust > 0.0 && st == clamp(st, 0.0, 1.0)) {
    // A bilinear read, frame after frame, would blur the picture.
    // Low and Mid use Catmull-Rom in nine bilinear reads (Jimenez, 2016).
    // The weights and reads follow MJP's Tex2DCatmullRom.hlsl gist (MIT): see THIRD_PARTY_NOTICES.md.
    vec2 size = vec2(textureSize(uPast, 0));
    vec2 pos = st * size - 0.5;
    vec2 i = floor(pos), f = pos - i;
#ifdef KEYS
    // (High and Max use Keys' six-point cubic over 6 by 6 texels in 25
    // bilinear reads, the two middle texels of each row and column
    // in one. In flight each pixel's
    // past is read again every frame, and what one read loses, the next
    // loses again: through Catmull-Rom, a picture of 2560 by 1440 kept 62 %
    // of the detail 3.5 to 5 pixels across that a still at the place reached
    // has, and through this, 75 %. Sharper kernels, Lanczos's of three lobes
    // among them, let some waves grow at some offsets, and in flight they
    // grew into a fine hatch.)
    float wx[5], wy[5], px[5], py[5];
    for (int k = 0; k < 2; k++) {
      float g = k == 0 ? f.x : f.y, c = k == 0 ? i.x : i.y, s = k == 0 ? size.x : size.y;
      float wc = keys6(g), wd = keys6(1.0 - g);
      float w[5] = float[5](keys6(g + 2.0), keys6(g + 1.0), wc + wd, keys6(2.0 - g), keys6(3.0 - g));
      float p[5] = float[5](c - 1.5, c - 0.5, c + 0.5 + wd / (wc + wd), c + 2.5, c + 3.5);
      for (int j = 0; j < 5; j++) {
        if (k == 0) { wx[j] = w[j]; px[j] = p[j] / s; } else { wy[j] = w[j]; py[j] = p[j] / s; }
      }
    }
    vec4 was = vec4(0.0);
    for (int b = 0; b < 5; b++) {
      vec4 row = vec4(0.0);
      for (int a = 0; a < 5; a++) row += textureLod(uPast, vec2(px[a], py[b]), 0.0) * wx[a];
      was += row * wy[b];
    }
#else
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 c0 = (i - 0.5) / size, c12 = (i + 0.5 + w2 / w12) / size, c3 = (i + 2.5) / size;
    vec4 was = (textureLod(uPast, vec2(c0.x, c0.y), 0.0) * w0.x
              + textureLod(uPast, vec2(c12.x, c0.y), 0.0) * w12.x
              + textureLod(uPast, vec2(c3.x, c0.y), 0.0) * w3.x) * w0.y
             + (textureLod(uPast, vec2(c0.x, c12.y), 0.0) * w0.x
              + textureLod(uPast, vec2(c12.x, c12.y), 0.0) * w12.x
              + textureLod(uPast, vec2(c3.x, c12.y), 0.0) * w3.x) * w12.y
             + (textureLod(uPast, vec2(c0.x, c3.y), 0.0) * w0.x
              + textureLod(uPast, vec2(c12.x, c3.y), 0.0) * w12.x
              + textureLod(uPast, vec2(c3.x, c3.y), 0.0) * w3.x) * w3.y;
#endif
    // The filter overshoots at edges: stay within the four texels around.
    // They also tell how many frames the mean has, and how far away the
    // pixel's past was.
    ivec2 last = ivec2(size) - 1;
    vec4 lo = vec4(1e9), hi = vec4(-1e9);
#ifdef UPSCALE
    vec3 linearPast = vec3(0.0);
#endif
    float codeWas = 0.0;
    for (int k = 0; k < 4; k++) {
      ivec2 t = clamp(ivec2(i) + ivec2(k & 1, k >> 1), ivec2(0), last);
      vec4 c = texelFetch(uPast, t, 0);
      lo = min(lo, c);
      hi = max(hi, c);
      vec4 aux = texelFetch(uPastAux, t, 0);
      vec2 g = mix(1.0 - f, f, vec2(k & 1, k >> 1));
      n += g.x * g.y * 64.0 * aux.b;
#ifdef UPSCALE
      linearPast += g.x * g.y * c.rgb;
#endif
      codeWas += g.x * g.y * decode(aux.rg);
    }
#if defined(UPSCALE) && !defined(KEYS)
    // In a turn the same point goes through this filter frame after
    // frame. Put back a third of what the cubic kept over a bilinear
    // read, before the clamp. With little weight for the new ray, ease
    // off to limit the gain on the past (see design.md).
    if (skyMoves) was.rgb += min(1.0 / 3.0, 2.0 * weight) * (was.rgb - linearPast);
#endif
    was = clamp(was, lo, hi);
    // Is the past what the pixel shows now? Not if it was nearer or further
    // by enough to slip a fraction of a pixel since. Then the past only
    // counts as far as it looks like this frame around the pixel. At the
    // ragged edge of a cloud both cloud and sea are around, and the mean
    // goes on. Nor is it, for the light that stays put (astray) in a pixel
    // that moves: that light slips by the pixel's own way. Next to the sun,
    // under a thin sheet near the eye, the glare and the sun's disc slipped
    // so by pixels a frame, and in flight the disc drew a streak and the
    // glow banded copies of its edge. The mean in flight holds some ten
    // frames, so light that slips 0.1 pixels a frame is smeared over a
    // pixel: that light is in doubt from a slip of 0.02 pixels a frame
    // (fully from 0.06). From 0.1, a star behind a moonlit sheet, which
    // gives most of the light round the star, was drawn out along the
    // sheet's way.
    float invWas = max(nearness(codeWas), invLed);
    float doubt = max(smoothstep(0.1, 0.3, parallax * max(abs(inv - invWas) - 0.2 * max(inv, invWas), 0.0)),
                      smoothstep(0.02, 0.06, parallax * astray * inv));
    if (inv <= 0.0) doubt = max(doubt, uMoving * astray);
    if (doubt > 0.0) {
#ifdef UPSCALE
      ivec2 edge = ivec2(uFrameRes) - 1;
#else
      ivec2 edge = textureSize(uFrame, 0) - 1;
#endif
      lo = col;
      hi = col;
      for (int k = 0; k < 9; k++) {
        vec4 c = texelFetch(uFrame, clamp(here + ivec2(k % 3 - 1, k / 3 - 1), ivec2(0), edge), 0);
        lo = min(lo, c);
        hi = max(hi, c);
      }
      vec4 fit = clamp(was, lo, hi);
      vec3 off = abs(fit.rgb - was.rgb);
      // A past that had to change much was something else: begin again.
      float other = doubt * smoothstep(0.02, 0.1, max(off.r, max(off.g, off.b)));
      was = mix(was, fit, doubt);
      n = mix(n, min(n, 1.0), other);
      codeWas = mix(codeWas, code, other);
    }
    n = any(isnan(was)) ? 0.0 : min(n, uTrust);
    // In dense cloud the picture can cross the window in a few frames.
    // When the lookup first comes inside an edge, going straight from no
    // history to a full sample leaves that edge in the mean as a band.
    // Ease in the past over a frame and a half of travel from that edge.
    if (inv > 1.0 / 0.30 && parallax * inv > 2.0) {
      vec2 move = st - gl_FragCoord.xy / uRes;
      vec2 room = mix(st, 1.0 - st, step(vec2(0.0), move));
      vec2 left = room / max(abs(move), vec2(1e-6));
      float steps = min(left.x, left.y);
      float nearby = smoothstep(1.0 / 0.30, 1.0 / 0.12, inv) * smoothstep(2.0, 8.0, parallax * inv);
      n *= mix(1.0, smoothstep(0.0, 1.5, steps), nearby);
    }
#ifdef UPSCALE
#ifdef KEYS
    if (skyMoves) {
      // The sparser rays add less weight per frame. Shorten the
      // history with them so a turn still follows a point of light.
      n = min(n, uTrust * ratio);
      // The nearest ray is off centre. Use the old picture to estimate
      // the difference in light from there to the centre. Compare two
      // bilinear reads so the sharper cubic never feeds back into this
      // correction. A bilinear read half a pixel off the grid mixes
      // neighbours most (variance f * (1 - f)). On the grid no detail
      // is lost on the way here, so leave the sample alone.
      if (invLed == 0.0 && doubt == 0.0 && n > 1.0) {
        vec2 sampleAt = whence(gl_FragCoord.xy + off, 0.0);
        if (sampleAt == clamp(sampleAt, 0.0, 1.0)) {
          vec3 there = textureLod(uPast, sampleAt, 0.0).rgb;
          vec2 variance = f * (1.0 - f);
          vec3 change = 4.0 * max(variance.x, variance.y) * (linearPast - there);
          // Bound the change by the old neighbours. Always admit the
          // new light, even if it is brighter than all four of them.
          col.rgb = clamp(col.rgb + change, min(col.rgb, lo.rgb), max(col.rgb, hi.rgb));
        }
      }
    }
#endif
    if (n > 0.0) {
      col = mix(was, col, weight / (n + weight));
      codeNow = min(code, mix(codeWas, code, weight / (n + weight)));
      count = n + weight;
    }
#else
    if (n > 0.0) {
      col = mix(was, col, 1.0 / (n + 1.0));
      // A cloud's distance stays after a miss, and fades only as fast as
      // its light does in the mean. While the picture still holds a near
      // cloud's light, the pixel moves with that cloud; once the cloud has
      // gone, the past is in doubt (above) and its light is let go. Faded
      // sooner, the light would stay behind on the sea, in streaks.
      codeNow = min(code, mix(codeWas, code, 1.0 / (n + 1.0)));
    }
#endif
  }
#ifdef UPSCALE
  // Start with a filtered value even in the open sky. On High
  // an off-centre ray gives way quickly to a better placed sample.
  if (count < 0.0) {
    col = filtered;
    count = frameWeight < 1.0 ? frameWeight : weight;
  }
#endif
  // Round up or down at random, as the other shader does, so that the mean
  // neither stops moving nor sinks.
  outColor = floor(clamp(col, 0.0, 1.0) * uSteps + hash(gl_FragCoord.xy + 31.7 * uPass + 5.3)) / uSteps;
  float c = floor(codeNow * 65535.0 + 0.5), high = floor(c / 256.0);
#ifdef UPSCALE
  // (The count grows by weights: rounded up or down at random to the 8
  // bits' steps, so that small weights still count.)
  float share = count / 64.0;
  if (smaller) share = floor(share * 255.0 + hash(gl_FragCoord.yx + 17.3 * uPass + 2.9)) / 255.0;
  outAux = vec4(high / 255.0, (c - 256.0 * high) / 255.0, share, 1.0);
#else
  outAux = vec4(high / 255.0, (c - 256.0 * high) / 255.0, (n + 1.0) / 64.0, 1.0);
#endif
}
