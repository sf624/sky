// Surface hit and reflected colours at a pixel of the scene.
// Slots 40..47 cover the globe at 5 arc minutes, 48..51 follow the
// eye at 30 arc seconds. Slots 52..55 hold reconstructed patches
// with one fifth the grid spacing. All 16 layers use uHeight.
uniform highp sampler2DArray uHeight;
vec2 mapDegrees(vec3 pg) {
  vec3 g = uLandFrame * pg;
  float r = length(g.xy);
  return vec2(r > 0.0 ? atan(g.y, g.x) * (180.0/PI) + 180.0 : 180.0, 90.0 - atan(g.z, r) * (180.0/PI));
}

// The last 32 samples ease to the smaller of the two tiles' fades.
// Include the fourth tile near a corner. Keep in step with heightFade.
float adjoiningHeight(ivec2 tile, int first) {
  int cols = first == 40 ? 4 : first == 48 ? 40 : 200;
  if (tile.y < 0 || tile.y >= cols / 2) return 1.0;
  tile.x = (tile.x + cols) % cols;
  int id = first == 40 ? 40 + tile.x + 4 * tile.y : first + tile.x % 2 + 2 * (tile.y % 2);
  vec4 e = uLandSlot[id];
  return e.w >= 0.0 && all(equal(vec2(tile), e.xy)) ? e.z : 0.0;
}

float joinHeight(vec2 t, int first, float w) {
  vec2 f = fract(t);
  vec2 a = smoothstep(0.0, 32.0, min(f, 1.0 - f) * LAND_C);
  ivec2 tile = ivec2(t), n = ivec2(sign(f - 0.5));
  if (a.x < 1.0) w = min(w, mix(adjoiningHeight(tile + ivec2(n.x,0), first), 1.0, a.x));
  if (a.y < 1.0) w = min(w, mix(adjoiningHeight(tile + ivec2(0,n.y), first), 1.0, a.y));
  if (max(a.x, a.y) < 1.0) w = min(w, mix(adjoiningHeight(tile + n, first), 1.0, max(a.x,a.y)));
  return w;
}

float patchHeight(vec2 t, float r, float h) {
  if (r >= 0.40 || h <= 0.06 || uAlt >= 200.0) return h;
  ivec2 tile = ivec2(t);
  int id = 52 + tile.x % 2 + 2*(tile.y % 2);
  vec4 e = uLandSlot[id];
  if (e.w <= 0.0 || !all(equal(vec2(tile),e.xy))) return h;
  float w = joinHeight(t, 52, e.z) * (1.0 - smoothstep(0.26, 0.40, r));
  w *= (1.0 - smoothstep(120.0, 200.0, uAlt)) * min(1.0, (h-0.06)/0.18);
  vec2 uv = (fract(t)*LAND_C + LAND_B) / 1112.0;
  return mix(h, textureLod(uHeight, vec3(uv, float(id-40)), 0.0).r, w);
}

float reliefAt(vec3 pg) {
  vec2 p = mapDegrees(pg);
  // Wrap after division. On D3D12 mod can return 40 at the date line,
  // which would also put a global sample into the fine tile slots.
  float x = p.x / 9.0;
  if (x < 0.0) x += 40.0;
  vec2 t = vec2(x >= 40.0 ? 0.0 : x, clamp(p.y/9.0, 0.0, 19.999998));
  vec2 dt = abs(t - uLandEye.xy * 2.0);
  float r = max(min(dt.x, 40.0 - dt.x), dt.y);
  float z = 0.0, left = 1.0;
  if (r < 0.40) {
    ivec2 tile = ivec2(t);
    int id = 48 + (tile.x % 2) + 2 * (tile.y % 2);
    vec4 e = uLandSlot[id];
    if (e.w >= 0.0 && all(equal(vec2(tile), e.xy))) {
      float w = (1.0 - smoothstep(0.23, 0.40, r)) * joinHeight(t, 48, e.z);
      left -= w;
      if (e.w > 0.0) {
        float h = textureLod(uHeight, vec3((fract(t)*LAND_C + LAND_B) / 1112.0, float(id-40)), 0.0).r;
        z += w * patchHeight(5.0*t, 5.0*r, h);
      }
    }
  }
  if (left > 0.0) {
    t *= 0.10;
    ivec2 tile = ivec2(t);
    int id = 40 + tile.x + 4*tile.y;
    vec4 e = uLandSlot[id];
    if (e.w > 0.0 && e.z > 0.0)
      z += left * joinHeight(t, 40, e.z) * textureLod(uHeight, vec3((fract(t) * LAND_C + LAND_B) / 1112.0, float(id - 40)), 0.0).r;
  }
  return z;
}

void firstLand(vec3 o, vec3 d, inout float tmax, inout bool ground) {
  vec2 shell = raySphere(o,d,RG+9.0);
  float t = max(shell.x, 0.0), end = min(shell.y, tmax);
  if (t >= end) return;
  // A grazing ray can travel 677 km inside the 9 km shell before
  // reaching the far side. The 479 advances cover more than 800 km.
  // Count from entry so orbital views keep detail. Use the same sample
  // distances on neighbouring rays. Letting clearance set the next step
  // can miss a crest on a lower ray that the one above it sees.
  float start = t, prev = t;
  float orbit = smoothstep(120.0, 200.0, uAlt);
  for (int i = 0; i < 480; i++) {
    vec3 p = o + d*t;
    float alt = length(p)-RG;
    float gap = alt - reliefAt(p);
    if (gap <= 0.0) {
      for (int k = 0; k < 7; k++) {
        float m = 0.5 * (prev + t);
        vec3 q = o + d*m;
        if (length(q)-RG > reliefAt(q)) prev = m;
        else t = m;
      }
      tmax = t;
      ground = true;
      return;
    }
    prev = t;
    float walk = t - start;
    float stepKm = 0.080 + 0.0065*walk + 0.009*max(0.0,walk-55.0);
    t += mix(stepKm, 0.12 + 0.0125*walk, orbit);
    if (t >= end) {
      if (!ground || prev >= end || reliefAt(o + d*end) < 0.0002) break;
      t = end;
    }
  }
}

// Sub-cell relief on the illuminated faces. 3-D interpolation keeps both
// the colour and the tangent slope fixed on the globe, including at 180°.
vec4 samplesOf(uvec4 h) {
  h ^= h >> 16u;
  h *= 0x7feb352du;
  h ^= h >> 15u;
  h *= 0x846ca68bu;
  h ^= h >> 16u;
  return vec4(h)*(1.0/4294967296.0) - 0.5;
}
vec4 hills(vec3 p) {
  const uint y = 0x13f43417u, z = 0x7b90fbc1u;
  uvec3 i = uvec3(ivec3(floor(p)));
  uvec4 xy = i.x + i.y*y + i.z*z + uvec4(0u,1u,y,y+1u);
  vec4 a = samplesOf(xy), b = samplesOf(xy + z);
  vec3 f = fract(p), d = 6.0*f*(1.0-f);
  f = f*f*(3.0-2.0*f);
  vec4 v = mix(a,b,f.z);
  vec2 r = mix(v.xz,v.yw,f.x), g = mix((b-a).xz,(b-a).yw,f.x);
  return vec4(mix(r.x,r.y,f.y), d*vec3(mix(v.y-v.x,v.w-v.z,f.y),r.y-r.x,mix(g.x,g.y,f.y)));
}

vec3 roughSlope(vec3 p, vec3 n, float t, vec3 slope, inout vec3 m) {
  float base = length(slope), height = max(length(p)-RG,0.0);
  if (base <= 0.01 || height <= 0.0) return slope;
  float rock = smoothstep(0.07,0.55,base);
  float footprint = (t * 2.0*uTan/uRes.y);
  vec3 up = uLandFrame * n;
  vec3 at = up * RG;
  vec3 extra = vec3(0.0), axis = uLandFrame * slope;
  float tone = 0.0, gain = 1.0, freq = 1.35;
  const mat3 roll = mat3(0.0,0.8,0.6, -0.8,0.36,-0.48, -0.6,-0.48,0.64);
  mat3 rot = mat3(1.0);
  for (int i = 0; i<7; i++) {
    float vis = 1.0 - smoothstep(.27,.8,footprint * freq);
    if (vis <= 0.0) break;
    vec4 value = hills(rot*(at*freq));
    vec3 grad = value.yzw * rot;
    grad -= dot(grad,up)*up;
    float ridge = value.x / sqrt(0.002 + value.x*value.x);
    vec3 flow = axis + extra*0.18;
    grad -= flow * dot(grad,flow) * (0.72 / (0.018 + dot(flow,flow)));
    extra -= ridge*vis*gain*grad;
    tone += vis*gain*(abs(value.x)-0.15);
    at += (0.075/freq)*grad;
    gain *= 0.91;
    freq *= 2.13;
    rot *= roll;
  }
  vec3 bump = extra * uLandFrame;
  float altShare = smoothstep(0.0,1.0,height);
  float weight = smoothstep(0.01, 0.12, base) * smoothstep(0.0, 0.10, height);
  float relief = (0.06 + 0.065*altShare + 0.26*rock) * weight;
  vec3 grade = slope + relief*bump;
  float steep = length(grade);
  float snow = smoothstep(0.32,0.70,min(m.r,min(m.g,m.b))) * altShare;
  // The global colour map paints most of a snowy mountain white.
  // Leave more rock showing on steep slopes than on a glacier.
  float bare = smoothstep(0.22,0.63,steep + 0.18*tone);
  m = mix(m, vec3(0.028,0.026,0.025), snow*bare);
  m *= exp((-0.61*tone - 0.095*dot(extra,extra)) * weight);
  return grade;
}

// Gradient of the displaced surface, in the tangent frame at the hit.
float slopeLight(vec3 p, float t, inout vec3 m) {
  vec3 n = normalize(p);
  float mu = dot(n, uLight);
  vec3 x = normalize(cross(n, vec3(0.0,0.0,1.0))), z = cross(x, n);
  float r = max(0.10, min(t * 0.0025, 4.0));
  float dx = reliefAt(p + r*x) - reliefAt(p - r*x);
  float dz = reliefAt(p + r*z) - reliefAt(p - r*z);
  vec3 grade = roughSlope(p,n,t,(dx*x+dz*z)/(2.0*r),m);
  // A face can still catch the low sun above the horizon. A ray through
  // the sea sphere cannot light it, even if the local slope faces the sun.
  float h0 = max(length(p) - RG, 0.0);
  if (mu < -sqrt(h0 * (2.0*RG + h0)) / (RG + h0) || uLightI == 0.0) return 0.0;
  float cosine = dot(normalize(n - grade), uLight);
  if (cosine <= 0.0) return 0.0;
  // Near a ridge follow the shadow closely. Away from it advance with
  // the clearance. The penumbra grows with the Sun's apparent radius
  // and the distance to the blocking ridge.
  float reach = 0.13, best = 1e6;
  float footprint = min(0.60, t * uTan / uRes.y);
  float ridge = 0.0, halfStep = 0.0;
  for (int i = 0; i < 42; i++) {
    vec3 q = p + reach * uLight;
    float h = length(q) - RG;
    if (h > 9.0) break;
    float gap = h + 0.020 - reliefAt(q);
    float penumbra = 0.015 + SUN_R * reach + min(footprint, 0.12 * reach);
    if (gap < -penumbra) return 0.0;
    // Take short steps near the hit, then recover the longer reach
    // needed for a shadow stretching across a valley at sunrise.
    float stride = mix(0.15, 0.28, smoothstep(0.4, 3.0, reach))
                 + min(0.068 * reach, 1.80) + 0.49 * max(0.0, gap);
    if (gap / penumbra < best) {
      ridge = reach;
      best = gap / penumbra;
      halfStep = stride;
    }
    reach += stride;
  }
  // Refine the tightest clearance along the ray. A ridge falling
  // between samples would leave a staircase in the shadow.
  if (ridge == 0.0) return cosine;
  for (int j = 0; j < 4; j++) {
    halfStep *= 0.5;
    float centre = ridge;
    for (int side = -1; side <= 1; side += 2) {
      float r = max(0.13, centre + float(side) * halfStep);
      vec3 q = p + r * uLight;
      float gap = (length(q) - RG + 0.020 - reliefAt(q)) /
                  (0.015 + SUN_R * r + min(footprint, 0.12 * r));
      if (gap < -1.0) return 0.0;
      if (gap < best) {
        ridge = r;
        best = gap;
      }
    }
  }
  return cosine * smoothstep(-1.0, 1.0, best);
}

// The two texels above the picture give the visible fraction of each
// disc to every pixel, including the three that feed the dazzle pass.
// Sample both sides of a ridge even when the centre is off screen.
float discOverLand(vec3 light, float radius) {
  vec3 o = vec3(0.0, RG + uAlt, 0.0);
  if (raySphere(o, light, RG).y >= 0.0) return 0.0;
  if (uAlt > 9.0 && raySphere(o, light, RG + 9.0).y <= 0.0 && light.y > 0.0) return 1.0;
  vec3 x = normalize(cross(abs(light.y) < 0.98 ? vec3(0,1,0) : vec3(1,0,0), light));
  vec3 y = cross(light, x);
  float visible = 0.0;
  for (int i = 0; i < LONG_N(16); i++) {
    float a = 2.39996323 * float(i), r = sqrt((float(i) + 0.5) / 16.0);
    vec3 d = normalize(light + r * radius * (cos(a) * x + sin(a) * y));
    float t = raySphere(o, d, RG).x;
    bool hit = t > 0.0 && t < 1e8;
    if (!hit) t = 1e8;
    firstLand(o, d, t, hit);
    if (!hit) visible += 1.0 / 16.0;
  }
  return visible;
}

void main() {
  if (gl_FragCoord.y >= uRes.y) {
    float visible = 1.0;
    if (gl_FragCoord.x < 1.0 && uSunI > 0.0) visible = discOverLand(uSun, SUN_R);
    else if (gl_FragCoord.x >= 1.0 && gl_FragCoord.x < 2.0 && uMoonTop > 0.0) visible = discOverLand(uMoon, MOON_R);
    outSurface = uvec4(floatBitsToUint(visible));
    return;
  }
  vec3 o,d,m;
  vec4 w;
  float t;
  bool ground;
  viewRay(1.0, 1.0, uJitter, o, d, t, ground);
  if (uLandOn > 1.0) firstLand(o, d, t, ground);
  if (!ground) { outSurface = uvec4(0u); return; }
  vec3 p = o + d*t;
  float share = materialAt(p, d, t, m, w);
  float direct = share > 0.0 && uLandOn > 1.0 ? slopeLight(p, t, m) : 0.0;
  uvec3 c = uvec3(sqrt(clamp(m, 0.0, 1.0))*1023.0 + 0.5);
  uvec4 b = uvec4(vec4(sqrt(clamp(w.rgb, 0.0, 1.0)),w.a)*255.0 + 0.5);
  outSurface = uvec4(floatBitsToUint(t), c.x | (c.y << 10u) | (c.z << 20u),
    b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u), packHalf2x16(vec2(share,direct)));
}
