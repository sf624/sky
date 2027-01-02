#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// Draws the textures of the clouds once, at start: slice uZ (0 to 1) of the
// 3D noise, or the weather map (uZ -1). Everything repeats.
uniform float uZ;
uniform float uSize;
// A tower's model (uZ from 3): its lobes, balls in the model's box (xyz: the middle, y up; w: the radius; in units of the
// box's side), how many of them, and where its part of the slice starts, in texels.
uniform vec4 uLobes[128];
uniform vec2 uTower;
out vec4 outColor;

// An integer hash: xor-shifts and multiplies, Wellons' lowbias32
// (hash-prospector, public domain). Inputs one apart give unrelated words.
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

// Three random numbers (0 to 1) for a lattice point; the lattice repeats
// every `period` points (at most 1024). One hash of the cell, its
// coordinates packed into a word, plus the seed spaced by the golden ratio.
// The numbers are the word, and its low 21 and 10 bits moved up: their
// first 11, 11 and 10 bits are their own, finer than the 8 bits the
// textures keep.
vec3 rnd(vec3 cell, vec3 period, float seed) {
  uvec3 c = uvec3(mod(cell, period));
  uint h = ihash(c.x + (c.y + c.z * 1024u) * 1024u + uint(seed) * 0x9e3779b9u + 0x632be5abu);
  return vec3(h, h << 11u, h << 22u) * (1.0 / 4294967296.0);
}

// Worley noise, upside down: 1 at a feature point, 0 far from all of them.
// r0 rounds the peak at each point over that share of a cell (a cone made
// pointed billows: cones, and towers like mountains); the rest stays as it
// was, raised a little, so that the mean of the field is nearly the same.
float worley(vec3 p, vec3 freq, float seed, float r0) {
  p *= freq;
  vec3 id = floor(p), f = p - id;
  float m = 1.0;
  // Keep the compiler from unrolling all 27 neighbours in each octave.
  // uSize is the positive width of a slice.
  for (int x = -1; x <= 1 + int(min(uSize, 0.0)); x++) {
    for (int y = -1; y <= 1; y++) {
      for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(x, y, z);
        vec3 r = g + rnd(id + g, freq, seed) - f;
        m = min(m, dot(r, r));
      }
    }
  }
  return r0 == 0.0 ? 1.0 - sqrt(m) : min(1.0 + 0.25 * r0 - sqrt(m + r0 * r0), 1.0);
}

float worley(vec3 p, vec3 freq, float seed) {
  return worley(p, freq, seed, 0.0);
}

float worleyFbm(vec3 p, vec3 freq, float seed, float r0) {
  return 0.625 * worley(p, freq, seed, r0) + 0.25 * worley(p, 2.0 * freq, seed + 1.0, r0)
       + 0.125 * worley(p, 4.0 * freq, seed + 2.0, r0);
}

// Perlin (gradient) noise, about -1 to 1.
float perlin(vec3 p, vec3 freq, float seed) {
  p *= freq;
  vec3 i = floor(p), f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
#define G(c) dot(rnd(i + c, freq, seed) * 2.0 - 1.0, f - c)
  return mix(mix(mix(G(vec3(0, 0, 0)), G(vec3(1, 0, 0)), u.x), mix(G(vec3(0, 1, 0)), G(vec3(1, 1, 0)), u.x), u.y),
             mix(mix(G(vec3(0, 0, 1)), G(vec3(1, 0, 1)), u.x), mix(G(vec3(0, 1, 1)), G(vec3(1, 1, 1)), u.x), u.y), u.z);
}

float perlinFbm(vec3 p, vec3 freq, int octaves, float seed) {
  float sum = 0.0, amp = 1.0;
  for (int i = 0; i < octaves + int(min(uSize, 0.0)); i++) {
    sum += amp * perlin(p, freq, seed + float(i));
    freq *= 2.0;
    amp *= 0.555;
  }
  return sum;
}

// The same with a chosen gain: nearer 1, more of the small sizes.
float fbm(vec3 p, vec3 freq, int octaves, float gain, float seed) {
  float sum = 0.0, amp = 1.0;
  for (int i = 0; i < octaves + int(min(uSize, 0.0)); i++) {
    sum += amp * perlin(p, freq, seed + float(i));
    freq.xy *= 2.0;
    amp *= gain;
  }
  return sum;
}

// Heads: round heads on a jittered lattice of `cells` cells a side (each point kept 0.15 of a cell off the cell's sides), each
// a ball of a radius of 0.4 to 0.64 of a cell, a little flatter than wide. The height of the ball's surface (sqrt(1 - d^2);
// outside it 1 - d^2, below nought); where two meet the higher wins: a sharp crease. (As cones, the Worley cells, heads
// melt into soft lobes.) -1 to 1.
float heads(vec3 p, float cells, float seed) {
  p *= cells;
  // (The eight cells round the nearest corner hold every ball that can reach the place: a ball's radius is under 0.65.)
  vec3 id = floor(p - 0.5), f = p - id;
  float m = -1.0;
  for (int x = 0; x <= 1; x++) {
    for (int y = 0; y <= 1; y++) {
      for (int z = 0; z <= 1; z++) {
        vec3 g = vec3(x, y, z), h = rnd(id + g, vec3(cells), seed);
        vec3 r = g + 0.15 + 0.7 * h - f;
        r.y /= 0.85;
        float rad = mix(0.4, 0.64, fract(61.0 * h.x + 17.0 * h.y));
        float d2 = dot(r, r) / (rad * rad);
        m = max(m, d2 < 1.0 ? sqrt(1.0 - d2) : 1.0 - d2);
      }
    }
  }
  return m;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uZ >= 3.0) {
    // A tower (uTower in fs): how far inside the nearest of its lobes the place is, of the box's side (-0.25 to 0.07 as
    // 0 to 1); where two lobes meet, a sharp cleft.
    vec3 p = vec3((gl_FragCoord.x - uTower.y) / uSize, uZ - 3.0, uv.y);
    float d = -1.0;
    // (A lobe whose middle is in the lowest seventh of the tower goes straight down from its middle: the tower's foot
    // is as wide at the base as just over it. As balls, the lowest lobes drew in under their middles, and the tower
    // stood on a torn, narrower edge.)
    for (int i = 0; i < int(uTower.x); i++) {
      vec3 r = p - uLobes[i].xyz;
      if (uLobes[i].y < 0.065) r.y = max(r.y, 0.0);
      d = max(d, uLobes[i].w - length(r));
    }
    outColor = vec4((d + 0.25) / 0.32);
    return;
  }
  if (uZ >= 2.0) {
    // The heads of the heaps (uHeads): of 4, 8, 16 and 32 cells per tile (a head is 4 texels wide at least).
    vec3 p = vec3(uv, uZ - 2.0);
    // Shear the tile horizontally. A shift independent of its
    // own axis preserves volume. Integer frequencies keep the seam periodic.
    // Keep height fixed. A vertical shift brought out horizontal bands
    // in the shaded towers at sunset (tower-stripes-ac-sun0-4km).
    for (int i = 0; i < 2 + int(min(uSize, 0.0)); i++) {
      float f = i == 0 ? 6.0 : 19.0;
      float a = 0.10 / f;
      p.x += a * perlin(vec3(0.0, p.yz), vec3(f), 87.0 + f);
      p.z += a * perlin(vec3(p.xy, 0.0), vec3(f), 88.0 + f);
    }
    // (In a loop to a bound the compiler cannot know: one copy of heads, not four.)
    vec4 h = vec4(0.0);
    for (int k = 0; k < 4 + int(min(uSize, 0.0)); k++) {
      float m = heads(p, float(4 << k), 70.0 + float(k));
      h = vec4(k == 0 ? m : h.x, k == 1 ? m : h.y, k == 2 ? m : h.z, k == 3 ? m : h.w);
    }
    outColor = 0.5 + 0.5 * h;
    return;
  }
  if (uZ >= 0.0) {
    // Perlin-Worley (after Schneider, 2015): Worley cells, swollen by billowy Perlin noise.
    vec3 p = vec3(uv, uZ);
    float billow = min(abs(perlinFbm(p, vec3(4.0), 7, 0.0)), 1.0);
    // (A keeps its cones: the cirrus reads it too.)
    float g = worleyFbm(p, vec3(4.0), 10.0, 0.25);
    float b = worleyFbm(p, vec3(8.0), 20.0, 0.25);
    float a = worleyFbm(p, vec3(16.0), 30.0, 0.0);
    outColor = vec4(g + billow * (1.0 - g), g, b, a);
  } else {
    // Weather, on a map 256 km wide, for the layer of low cloud (see
    // cloudLayer in fs).
    // R, its amount: systems of some 80 km; open cells of 30 km, with the
    // cloud along their walls; streets, rows of cloud 5 km apart; clumps of
    // 6 km.
    vec3 p = vec3(uv, 0.37);
    float systems = perlinFbm(p, vec3(3.0, 3.0, 1.0), 3, 40.0);
    float walls = smoothstep(0.3, 0.75, 1.0 - worley(p, vec3(9.0, 9.0, 1.0), 50.0));
    // Whole numbers turn the streets and keep them repeating.
    vec3 s = vec3(4.0 * uv.x + uv.y, 4.0 * uv.y - uv.x, 0.37);
    float streets = fbm(s, vec3(12.0, 3.0, 1.0), 3, 0.7, 90.0);
    float clumps = fbm(p, vec3(40.0, 40.0, 1.0), 4, 0.75, 60.0);
    float amount = clamp(0.5 + 0.45 * systems + 0.2 * (walls - 0.5) + 0.35 * streets + 0.25 * clumps, 0.0, 1.0);
    // G, its depth: deeper and shallower over some 40 km.
    float depth = clamp(0.5 + 0.9 * perlinFbm(p, vec3(6.0, 6.0, 1.0), 4, 72.0), 0.0, 1.0);
    // B: wind on the sea, which blows towards (2, 1): gusts and calms some
    // 7 km across and twice as long down the wind, with finer ones inside
    // them. (Smoothed over tens of km, it also moves the level of the
    // bases.)
    vec3 pw = vec3(2.0 * uv.x + uv.y, 2.0 * uv.y - uv.x, 0.37);
    float gusts = 0.5 + 0.55 * perlinFbm(pw, vec3(8.0, 16.0, 1.0), 5, 80.0);
    // A: where the air rises, and heaps grow into towers: patches of some
    // 10 km in regions of 50 km.
    float rise = smoothstep(0.4, 0.55, 0.45 + 0.7 * perlinFbm(p, vec3(5.0, 5.0, 1.0), 4, 70.0))
               * smoothstep(0.15, 0.4, fbm(p, vec3(20.0, 20.0, 1.0), 3, 0.6, 65.0))
               * (0.7 + 0.6 * perlin(p, vec3(11.0, 11.0, 1.0), 75.0));
    outColor = vec4(amount, depth, gusts, rise);
  }
}
