// Surface hit and reflected colours at a pixel of the scene.
// Slots 40..47 cover the globe at 5 arc minutes, 48..51 follow the
// eye at 30 arc seconds. Slots 52..55 hold reconstructed patches
// with one fifth the grid spacing. All 16 layers use uHeight.
uniform highp sampler2DArray uHeight;
// The displacement from the point under the eye. Recover n.y - 1
// from x and z so a short step keeps its vertical component too.
uniform highp ivec3 uWholeKm;
uniform vec3 uPartKm;
uniform vec4 uCoverOrigin, uParcelOrigin;
vec3 groundStep(vec3 n) {
  return uLandFrame * vec3(n.x,-dot(n.xz,n.xz)/(1.0+n.y),n.z);
}

// Compute the small angle to the sample from the sine and cosine
// of the difference. Used up to about seven degrees away from the
// poles. In particular there is no 360° step at the date line.
vec2 coverStep(vec3 up, vec3 delta) {
  vec3 a = uLandFrame[1];
  float r = length(up.xy), r0 = length(a.xy);
  float dr = dot(delta.xy,up.xy+a.xy)/(r+r0);
  vec2 s = vec2(a.x*delta.y-a.y*delta.x,a.z*dr-r0*delta.z);
  vec2 c = vec2(dot(a.xy,up.xy),a.z*up.z+r*r0);
  vec2 q = s/c;
  return (90.0/PI)*q*(1.0-q*q*(1.0/3.0-q*q*(.2-q*q/7.0)));
}

#ifdef AERIAL
uniform sampler2D uAerial;
uniform vec3 uAerialEye;
uniform vec4 uAerialFade[16];

float aerialFade(ivec2 cell) {
  ivec2 i = cell & 7;
  return uAerialFade[i.y*2+i.x/4][i.x%4];
}

void aerialColour(inout vec3 colour, vec3 base, vec3 up, vec3 delta, vec2 da, vec2 db) {
  if (uAerialEye.z == 0.0 || dot(delta,delta) > 1e-5) return;
  // Web Mercator, relative to the eye in tiles at z14. Expand the
  // change in northing over the last few km to retain metre precision.
  vec2 dg = 2.0*coverStep(up,delta);
  float sec = 1.0/length(uLandFrame[1].xy);
  float a = sec*uLandFrame[1].z, y = radians(dg.y);
  dg.y *= sec*(1.0-y*.5*a+y*y*(1.0+2.0*a*a)/6.0);
  const float scale = 16384.0/360.0;
  vec2 d = dg*scale;
  float weight = uAerialEye.z*(1.0-smoothstep(2.1,3.4,length(d)));
  if (weight <= 0.0) return;
  // The mip chain ends at eight texels per tile. Keep the widest
  // bilinear footprint clear of any missing or recycled neighbour.
  vec2 p = uAerialEye.xy+d, f = fract(p)-.5;
  ivec2 cell = ivec2(floor(p)), side = ivec2(sign(f));
  vec2 edge = smoothstep(vec2(.28),vec2(.425),abs(f));
  float own = aerialFade(cell);
  float ex = aerialFade(cell+ivec2(side.x,0));
  float ey = aerialFade(cell+ivec2(0,side.y));
  float both = aerialFade(cell+side);
  vec3 neighbour = mix(vec3(1.0),vec3(ex,ey,both),vec3(edge,edge.x*edge.y));
  weight *= min(min(own,neighbour.x),min(neighbour.y,neighbour.z));
  if (weight <= 0.0) return;

  // Use the photographic texture at short wavelengths. The broader
  // colours come from the same map as the surrounding hills, so changes
  // of date and illumination in the survey do not relight the scene.
  vec2 uv = p/8.0, grad = vec2(1.0,1.0/length(up.xy))*(scale/8.0);
  vec3 photo = textureGrad(uAerial,uv,da*grad,db*grad).rgb;
  vec3 wide = textureLod(uAerial,uv,5.0).rgb;
  const vec3 Y = vec3(.2126,.7152,.0722);
  float v = dot(photo,Y), avg = dot(wide,Y), l = dot(base,Y);
  vec3 tint = mix(base,l*photo/max(v,.002),.34);
  float contrast = clamp((v+.012)/(avg+.012),.22,4.2);
  colour = mix(colour,tint*contrast,weight);
}
#endif

vec2 mapDegrees(vec3 pg) {
  vec3 g = uLandFrame * pg;
  float r = length(g.xy);
  return vec2(r > 0.0 ? atan(g.y, g.x) * (180.0/PI) + 180.0 : 180.0, 90.0 - atan(g.z, r) * (180.0/PI));
}

// The last 32 samples ease to the smaller of the two tiles' fades.
// Include the fourth tile near a corner. Keep in step with heightFade.
float adjoiningHeight(ivec2 tile, int first) {
  int cols = first == 40 ? 4 : first == 48 ? 40 : first == 52 ? 200 : 180;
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

// The texture unit can round the linear interpolation to a fixed
// fraction of a texel. Resolve the four samples during the last
// few steps so movement on a slope smaller than a texel stays smooth.
float sampleHeight(vec2 f, int layer, bool resolving) {
  vec2 uv = f*LAND_C+LAND_B;
  if (!resolving) return textureLod(uHeight,vec3(uv/1112.0,float(layer)),0.0).r;
  vec2 w = fract(uv-0.5);
  ivec3 s = ivec3(ivec2(uv-0.5),layer);
  float h0 = mix(texelFetch(uHeight,s,0).r,texelFetch(uHeight,s+ivec3(1,0,0),0).r,w.x);
  float h1 = mix(texelFetch(uHeight,s+ivec3(0,1,0),0).r,texelFetch(uHeight,s+ivec3(1,1,0),0).r,w.x);
  return mix(h0,h1,w.y);
}

float patchHeight(vec2 home, vec2 f, float r, float h, bool resolving) {
  if (r >= 0.40 || h <= 0.06 || uAlt >= 200.0) return h;
  vec2 child = f*5.0;
  ivec2 tile = ivec2(home*5.0+floor(child));
  int id = 52 + tile.x % 2 + 2*(tile.y % 2);
  vec4 e = uLandSlot[id];
  if (e.w <= 0.0 || !all(equal(vec2(tile),e.xy))) return h;
  float w = joinHeight(vec2(tile)+fract(child), 52, e.z) * (1.0 - smoothstep(0.26, 0.40, r));
  w *= (1.0 - smoothstep(120.0, 200.0, uAlt)) * min(1.0, (h-0.06)/0.18);
  return mix(h, sampleHeight(fract(child), id-40, resolving), w);
}

// Split 9° tile indices from the position within them. Form the
// offset at the eye first. Adding the full longitude before the
// fractional part would round metres away over an oblique slope.
vec2 reliefTile(vec3 pg, out vec2 uv) {
  vec3 n = normalize(pg), a = uLandFrame[1];
  if (abs(a.z) < 0.998 && dot(n.xz,n.xz) < 0.010) {
    vec3 delta = groundStep(n), up = a + delta;
    // The longitude can still change quickly at high latitudes.
    if (dot(up.xy,a.xy) > 0.0 &&
        abs(a.x*delta.y-a.y*delta.x) < .12*dot(up.xy,a.xy)) {
      vec2 start = 2.0*uCoverOrigin.xy;
      vec2 whole = floor(start/9.0);
      vec2 at = (start-whole*9.0 + 2.0*(uCoverOrigin.zw+coverStep(up,delta)))/9.0;
      vec2 tile = whole+floor(at);
      if (tile.x < 0.0) tile.x += 40.0;
      if (tile.x >= 40.0) tile.x -= 40.0;
      uv = fract(at);
      return tile;
    }
  }
  // Wrap after division. On D3D12 mod can return 40 at the date line.
  vec2 p = mapDegrees(pg)/9.0;
  if (p.x < 0.0) p.x += 40.0;
  vec2 t = vec2(p.x >= 40.0 ? 0.0 : p.x,clamp(p.y,0.0,19.999998));
  uv = fract(t);
  return floor(t);
}

float reliefAt(vec3 pg, bool resolving) {
  vec2 uv;
  vec2 home = reliefTile(pg,uv);
  vec2 t = home+uv;
  vec2 dt = abs(t - uLandEye.xy * 2.0);
  float r = max(min(dt.x, 40.0 - dt.x), dt.y);
  float z = 0.0, left = 1.0;
  if (r < 0.40) {
    ivec2 tile = ivec2(home);
    int id = 48 + (tile.x % 2) + 2 * (tile.y % 2);
    vec4 e = uLandSlot[id];
    if (e.w >= 0.0 && all(equal(vec2(tile), e.xy))) {
      float w = (1.0 - smoothstep(0.23, 0.40, r)) * joinHeight(t, 48, e.z);
      left -= w;
      if (e.w > 0.0) {
        float h = sampleHeight(uv,id-40,resolving);
        z += w * patchHeight(home,uv,5.0*r,h,resolving);
      }
    }
  }
  if (left > 0.0) {
    t = clamp(t*0.10,vec2(0.0),vec2(3.999999,1.999999));
    ivec2 tile = ivec2(t);
    int id = 40 + tile.x + 4*tile.y;
    vec4 e = uLandSlot[id];
    if (e.w > 0.0 && e.z > 0.0)
      z += left * joinHeight(t, 40, e.z) * textureLod(uHeight, vec3((fract(t) * LAND_C + LAND_B) / 1112.0, float(id - 40)), 0.0).r;
  }
  return z;
}

float reliefAt(vec3 p) { return reliefAt(p,false); }

// Squared-radius difference, factored to keep a short flight above
// the ground precise. Subtracting RG from length(p) loses about 0.5 m.
float clearance(vec3 o, vec3 ray, bool resolving) {
  vec3 p = o + ray;
  float y = uAlt + ray.y;
  float alt = (y*(2.0*RG+y)+dot(ray.xz,ray.xz))/(length(p)+RG);
  return alt - reliefAt(p,resolving);
}

// The same cancellation also affects a ray ending on the sea. Use
// the product of the two roots to obtain the near one.
float seaLimit(vec3 d) {
  float b = -(RG+uAlt)*d.y, c = uAlt*(2.0*RG+uAlt);
  float disc = b*b-c;
  return b > 0.0 && disc >= 0.0 ? c/(b+sqrt(disc)) : 1e9;
}

void firstLand(vec3 o, vec3 d, out float tmax, out bool ground) {
  tmax = seaLimit(d);
  ground = tmax < 1e8;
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
  for (int i = 0; i < LONG_N(480); i++) {
    float gap = clearance(o,d*t,false);
    if (gap <= 0.0) {
      // Use the same interpolation on both sides of the final
      // bracket. Leave a few metres for filtering error in the
      // earlier samples. Clamp to the original search interval.
      for (int k = 0; k < LONG_N(4); k++) {
        float m = 0.5 * (prev + t);
        if (clearance(o,d*m,false) > 0.0) prev = m;
        else t = m;
      }
      float lo = max(start,prev-0.003), hi = min(end,t+0.003);
      float a = clearance(o,d*lo,true), b = clearance(o,d*hi,true);
      tmax = mix(lo,hi,clamp(a/max(a-b,1e-9),0.0,1.0));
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

// Subtract the projected origin analytically, before scaling to
// repeats of a 3.456 km texture. Both charts use the same metre scale.
vec2 parcelStep(vec3 g, vec3 delta, float pole) {
  vec3 a = uLandFrame[1];
  vec2 phase = pole > 0.0 ? uParcelOrigin.xy : uParcelOrigin.zw;
  vec2 stepXY = delta.xy - a.xy*(pole*delta.z/(1.0+pole*a.z));
  return phase + (1.57*RG/3.456)*stepXY/(1.0+pole*g.z);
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
vec4 hillCell(ivec3 cell, vec3 f) {
  const uint y = 0x13f43417u, z = 0x7b90fbc1u;
  uvec3 i = uvec3(cell);
  uvec4 xy = i.x + i.y*y + i.z*z + uvec4(0u,1u,y,y+1u);
  vec4 a = samplesOf(xy), b = samplesOf(xy + z);
  vec3 d = 6.0*f*(1.0-f);
  f = f*f*(3.0-2.0*f);
  vec4 v = mix(a,b,f.z);
  vec2 r = mix(v.xz,v.yw,f.x), g = mix((b-a).xz,(b-a).yw,f.x);
  return vec4(mix(r.x,r.y,f.y), d*vec3(mix(v.y-v.x,v.w-v.z,f.y),r.y-r.x,mix(g.x,g.y,f.y)));
}

// Multiply only the small offset by the spatial frequency in floats.
// The lattice addresses remain exact even across an origin change.
float groundNoise(vec3 local, ivec3 whole, int rate) {
  vec3 cell = local*float(rate);
  return hillCell(whole*rate + ivec3(floor(cell)),fract(cell)).x;
}

// Perturb the reconstructed bank in metres at six wavelengths. The
// noise is fixed to the globe. Stop before it falls below a pixel.
float bankOffset(vec3 delta, float pixel) {
  vec3 local = uPartKm+RG*delta;
  float v = 0.0, freq = 7.25, amplitude = 0.051;
  for (int i = 0; i < 6; i++) {
    float vis = 1.0 - smoothstep(0.20, 0.58, pixel * freq);
    if (vis == 0.0) break;
    v += amplitude * vis * groundNoise(local,uWholeKm,int(freq+0.5));
    freq *= 2.06;
    amplitude *= 0.58;
  }
  return v;
}

// Each lossless byte covers 2 x 2 samples. Read four bytes to get
// 4 x 4 water bits around this point and the crop and settlement
// counts for each pair of rows and columns. All samples are centred.
uniform highp sampler2DArray uCover;
// The four nearest cells provide a smooth bound. It pins each
// sample centre and the segment between two adjacent cells of one
// class, even for a one-cell channel or a narrow spit of land.
vec4 bankPins(float at) {
  return 1.0-smoothstep(vec4(0.0),vec4(1.0),abs(at-vec4(0.5,1.5,2.5,3.5)));
}

// Average the bank over the next cell on either side. The quadratic
// kernel and its two neighbours fit in three packed bytes. The wider
// estimate reduces steps left by the grid along oblique shores.
vec3 softBank(vec3 x) {
  vec3 a = max(vec3(2.5)-abs(x),0.0), b = max(vec3(1.5)-abs(x),0.0);
  vec3 c = max(vec3(.5)-abs(x),0.0);
  return 0.16*a*a - 0.30*b*b + 0.10*c*c;
}

float broadBank(ivec3 b, vec2 f) {
  vec3 left = vec3(-1.5,.5,2.5), right = left+1.0;
  vec3 x0 = softBank(left-f.x), x1 = softBank(right-f.x);
  vec3 y0 = softBank(left-f.y), y1 = softBank(right-f.y);
  float sum = 0.0;
  for (int j = 0; j < 3; j++) {
    ivec3 row = b+ivec3(0,j-1,0);
    ivec3 bits = ivec3(255.0 * vec3(texelFetch(uCover,row-ivec3(1,0,0),0).r,
      texelFetch(uCover,row,0).r,texelFetch(uCover,row+ivec3(1,0,0),0).r) + 0.5);
    sum += y0[j]*(dot(x0,vec3(bits & 1)) + dot(x1,vec3((bits >> 1) & 1)))
         + y1[j]*(dot(x0,vec3((bits >> 2) & 1)) + dot(x1,vec3((bits >> 3) & 1)));
  }
  return sum;
}

vec4 pairOfRows(ivec4 blocks, int row) {
  ivec2 xy = (row < 2 ? blocks.xy : blocks.zw) >> ((row % 2) * 2);
  return vec4((xy.xxyy >> ivec4(0,1,0,1)) & 1);
}

// A block with 0 to 4 urban cells has room for 4 to 0 farm cells.
// Successive rows in the table begin at 0, 5, 9, 12 and 14.
vec2 coverCounts(ivec4 high, vec4 weight) {
  ivec4 towns = ivec4(greaterThanEqual(high,ivec4(5))) + ivec4(greaterThanEqual(high,ivec4(9)))
              + ivec4(greaterThanEqual(high,ivec4(12))) + ivec4(greaterThanEqual(high,ivec4(14)));
  ivec4 crop = high - towns*(11-towns)/2;
  return 0.25 * vec2(dot(vec4(crop),weight),dot(vec4(towns),weight));
}

float coverAt(vec2 p, vec3 earth, vec3 delta, float pixel, float old, inout vec4 body, out vec4 use) {
  use = vec4(0.0);
  if (pixel >= 0.11 || uAlt >= 68.0) return old;
  vec2 d = abs(p*0.5-uLandEye.xy*9.0);
  d.x = min(d.x,180.0-d.x);
  float fade = (1.0-smoothstep(0.23,0.40,max(d.x,d.y))) * (1.0-smoothstep(0.036,0.11,pixel))
             * (1.0-smoothstep(34.0,68.0,uAlt)) * smoothstep(11.75,12.0,p.y) * (1.0-smoothstep(149.75,150.0,p.y));
  if (fade <= 0.0) return old;
  vec2 uv = uCoverOrigin.zw+coverStep(earth,delta);
  ivec2 tile = ivec2(uCoverOrigin.xy)+ivec2(floor(uv));
  tile.x = (tile.x+180)%180;
  int slot = tile.x % 2 + 2*(tile.y % 2);
  vec4 e = uLandSlot[56+slot];
  if (e.w < 0.5 || any(notEqual(e.xy,vec2(tile)))) return old;
  fade *= joinHeight(vec2(tile)+fract(uv),56,e.z);
  if (fade <= 0.0) return old;
  vec2 x = fract(uv)*2016.0 + 16.0;
  vec2 km = vec2(max(0.20,length(earth.xy)),1.0)*(PI*RG/(180.0*1008.0));
  ivec3 b = ivec3(ivec2((x-1.0)*0.5),slot);
  vec2 f = x - 2.0*vec2(b.xy);
  ivec4 blocks = ivec4(255.0 * vec4(texelFetch(uCover,b,0).r,
           texelFetch(uCover,b+ivec3(1,0,0),0).r,texelFetch(uCover,b+ivec3(0,1,0),0).r,
           texelFetch(uCover,b+ivec3(1,1,0),0).r) + 0.5);
  vec2 q = 0.5*(f-1.0);
  vec4 wt = vec4(1.0-q.x,q.x,1.0-q.x,q.x)*vec4(1.0-q.y,1.0-q.y,q.y,q.y);
  ivec4 high = blocks >> 4;
  fade *= dot(wt,vec4(lessThan(high,ivec4(15))));
  ivec4 bits = blocks & 15;
  bvec4 marine = greaterThan(blocks,ivec4(224));
  use = vec4(coverCounts(high * ivec4(not(marine)),wt),0.0,fade);
  if (all(equal(bits,ivec4(0)))) return mix(old,1.0,fade);
  vec4 wet = wt * vec4(notEqual(bits,ivec4(0)));
  float inland = dot(wet,vec4(lessThan(high,ivec4(14)))) / max(1e-5,dot(wet,vec4(1.0)));
  // Keep the colour of a mapped water body. A narrow inland channel
  // has no pure water colour at the scale of the colour map.
  if (inland > 0.0 && body.a < 1.0) {
    float add = (1.0-body.a)*inland*fade;
    body.rgb = (body.rgb * body.a + add*vec3(.011,.019,.016))/max(body.a+add,1e-5);
    body.a += add;
  }
  if (all(equal(bits,ivec4(15)))) return mix(old,0.0,fade);

  // Preserve a thin river or island even when the wider filter would
  // erase it. At a pin, the strongest displacement (<0.11) still
  // leaves the water on the correct side of the 0.48 threshold.
  mat4 grid = mat4(pairOfRows(blocks,0),pairOfRows(blocks,1),
                   pairOfRows(blocks,2),pairOfRows(blocks,3));
  float pins = dot(bankPins(f.x),grid*bankPins(f.y));
  float water = broadBank(ivec3(ivec2(x*0.5),slot),mod(x,2.0));
  water = clamp(water,pins-.34,pins+.30);
  float hard = smoothstep(.04,.40,use.y+.38*use.x);
  float j = mix(1.0,.25,hard) * bankOffset(delta,pixel)/km.y;
  water += 4.0*water*(1.0-water)*0.55*clamp(j,-.19,.19);
  use.z = fade*smoothstep(.13,.45,water)*(1.0-smoothstep(.60,.98,water));
  float w = clamp(pixel/km.y,0.012,0.5);
  return mix(old, 1.0-smoothstep(0.48-w,0.48+w,water), fade);
}

// Adjacent streets and fields share the same orientation. Keep their
// size in metres with stereographic coordinates from the nearer pole.
// Change projections over the equator. Use the analytic footprint even
// where only some pixels in a group sample the texture.
uniform sampler2D uParcels;
uniform float uDetail;
vec2 parcels(vec3 g, vec3 delta, vec3 a, vec3 b, float pole, vec2 drift) {
  float z = pole / (1.0 + pole*g.z);
  float k = 1.57*abs(z)/(1536.0*0.00225);
  vec2 p = parcelStep(g,delta,pole) + drift;
  if (pole < 0.0) p += vec2(.34,.81);
  vec2 dx = k*(a.xy - g.xy*(z*a.z)), dy = k*(b.xy - g.xy*(z*b.z));
  return (textureGrad(uParcels,p,dx,dy).ar - 128.0/255.0)*vec2(1.5,2.36);
}

void groundDetail(inout vec3 colour, vec3 up, vec3 delta, vec3 da, vec3 db, vec4 use) {
  float pixel = max(length(db),0.25*length(da));
  float weight = (1.0-smoothstep(.045,.14,pixel))*(1.0-smoothstep(28.0,68.0,uAlt));
  if (weight <= 0.0) return;
  vec3 p = uPartKm+RG*delta;
  float base = dot(colour,vec3(.2126,.7152,.0722));
  float a = groundNoise(p,uWholeKm,1), b = groundNoise(p.zxy,uWholeKm.zxy,3), c = groundNoise(p.yzx,uWholeKm.yzx,9);
  // Fade each band as the footprint approaches half a noise cell.
  float forest = (1.0-smoothstep(.20,.58,28.0*pixel))*.60*groundNoise(p,uWholeKm,28)
               + (1.0-smoothstep(.20,.58,83.0*pixel))*.7*groundNoise(p,uWholeKm,83)
               + (1.0-smoothstep(.20,.58,204.0*pixel))*.6*groundNoise(p,uWholeKm,204);
  vec3 tone = vec3(forest+.34*a+.5*b+.45*c);
  float managed = smoothstep(.0,.48,use.x+use.y) * use.w;
  if (managed > 0.0) {
    vec2 m = vec2(0.0);
    float parcelsOn = managed*uDetail;
    if (parcelsOn > 0.0) {
      float north = smoothstep(-.012,.012,up.z);
      vec3 wide = (p+vec3(uWholeKm & 3))*0.25;
      ivec3 baseKm = uWholeKm >> 2;
      vec2 drift = .068*vec2(groundNoise(wide,baseKm,1),groundNoise(wide.yzx,baseKm.yzx,1));
      if (north > 0.0) m += north*parcels(up,delta,da,db,1.0,drift);
      if (north < 1.0) m += (1.0-north)*parcels(up,delta,da,db,-1.0,drift);
    }
    float houses = smoothstep(.21,.78,use.y+.72*c+.15*b+.3*forest);
    vec3 detail = mix(m.x*vec3(2.32,1.61,2.12),vec3(1.36*m.y),houses);
    tone = mix(tone,detail + .53*forest+.37*b+.25*c-.042,parcelsOn);
    float grey = 0.72 + 0.25*smoothstep(-.14,.27,m.y*uDetail);
    colour = mix(colour,base*vec3(1.03,1.0,.96),weight*managed*houses*grey);
    tone += managed * mix(vec3(-.01,.02,-.05),vec3(.04,.04,.075),houses);
  }
  float detail = 1.0-.65*smoothstep(.13,.4,base);
  colour *= exp(clamp(weight*detail*(tone-0.025),vec3(-1.25),vec3(1.45)));
  if (use.z > 0.0) {
    float sand = smoothstep(-.23,.21,a+.58*b+.42*c+.29*forest);
    vec3 bank = mix(vec3(.02,.036,.013),vec3(.14,.125,.085),sand);
    colour = mix(colour,bank,use.z*(.32+.27*forest));
  }
}

vec3 roughSlope(vec3 p, vec3 n, float t, vec3 slope, inout vec3 m) {
  float base = length(slope), height = max(length(p)-RG,0.0);
  if (base <= 0.01 || height <= 0.0) return slope;
  float rock = smoothstep(0.07,0.55,base);
  float footprint = (t * 2.0*uTan/uRes.y);
  vec3 up = uLandFrame * n;
  // Each column of a rotated lattice advances a whole number of
  // cells in 32 km. Its large part can be combined exactly, and
  // the fractional part stays attached to the slope as the eye moves.
  vec3 block = vec3(uWholeKm >> 5);
  vec3 at = vec3(uWholeKm & 31)+uPartKm+RG*groundStep(n);
  vec3 extra = vec3(0.0), axis = uLandFrame * slope;
  float tone = 0.0, gain = 1.0, freq = 1.35;
  const mat3 roll = mat3(0.0,0.8,0.6, -0.8,0.36,-0.48, -0.6,-0.48,0.64);
  mat3 rot = mat3(1.0);
  for (int i = 0; i<7; i++) {
    float vis = 1.0 - smoothstep(.27,.8,footprint * freq);
    if (vis <= 0.0) break;
    mat3 step32 = rot*(32.0*freq);
    mat3 cells = mat3(round(step32[0]),round(step32[1]),round(step32[2]));
    vec3 f = cells*(at/32.0);
    vec4 value = hillCell(ivec3(cells*block)+ivec3(floor(f)),fract(f));
    vec3 grad = value.yzw * cells / (32.0*freq);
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
  // One copy of the same height lookup for the four sides of the slope.
  vec4 height = vec4(0.0);
  for (int i = 0; i < LONG_N(4); i++) {
    vec3 offset = i < 2 ? r*x : r*z;
    height[i] = reliefAt((i & 1) == 0 ? p + offset : p - offset);
  }
  vec3 meanSlope = ((height.x - height.y)*x + (height.z - height.w)*z)/(2.0*r);
  vec3 grade = roughSlope(p,n,t,meanSlope,m);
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
  for (int i = 0; i < LONG_N(42); i++) {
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
  for (int j = 0; j < LONG_N(4); j++) {
    halfStep *= 0.5;
    float centre = ridge;
    for (int side = -1; side <= LONG_N(1); side += 2) {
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

// The extra row holds the visible fractions of the Sun and Moon. The
// first two texels there look along 16 rays each. A picture pixel has
// one view ray. Share a call to firstLand across all three paths to
// avoid giving the driver three copies of the terrain search.
void main() {
  bool disc = gl_FragCoord.y >= uRes.y;
  vec3 o, d, m, x, y, light;
  vec4 w;
  float t, radius;
  bool ground;
  if (disc) {
    bool sun = gl_FragCoord.x < 1.0;
    if (gl_FragCoord.x >= 2.0 || (sun ? uSunI : uMoonTop) <= 0.0) {
      outSurface = uvec4(floatBitsToUint(1.0));
      return;
    }
    o = vec3(0.0, RG + uAlt, 0.0);
    light = sun ? uSun : uMoon;
    radius = sun ? SUN_R : MOON_R;
    if (seaLimit(light) < 1e8) { outSurface = uvec4(0u); return; }
    if (uAlt > 9.0 && raySphere(o, light, RG + 9.0).y <= 0.0 && light.y > 0.0) {
      outSurface = uvec4(floatBitsToUint(1.0));
      return;
    }
    x = normalize(cross(abs(light.y) < 0.98 ? vec3(0,1,0) : vec3(1,0,0), light));
    y = cross(light, x);
  } else {
    viewRay(1.0, 1.0, uJitter, o, d, t, ground);
  }

  // With a flat map, viewRay already found the hit on the sea sphere.
  if (disc || uLandOn > 1.0) {
    float visible = 0.0;
    int rays = disc ? 16 : 1;
    for (int i = 0; i < rays; i++) {
      if (disc) {
        float a = 2.39996323 * float(i), r = sqrt((float(i) + 0.5) / 16.0);
        d = normalize(light + r * radius * (cos(a) * x + sin(a) * y));
      }
      firstLand(o, d, t, ground);
      if (disc && !ground) visible += 1.0 / 16.0;
    }
    if (disc) { outSurface = uvec4(floatBitsToUint(visible)); return; }
  }
  if (!ground) { outSurface = uvec4(0u); return; }
  vec3 p = o + d*t;
  float share = materialAt(p, d, t, m, w);
  float direct = share > 0.0 && uLandOn > 1.0 ? slopeLight(p, t, m) : 0.0;
  uvec3 c = uvec3(sqrt(clamp(m, 0.0, 1.0))*1023.0 + 0.5);
  uvec4 b = uvec4(vec4(sqrt(clamp(w.rgb, 0.0, 1.0)),w.a)*255.0 + 0.5);
  outSurface = uvec4(floatBitsToUint(t), c.x | (c.y << 10u) | (c.z << 20u),
    b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u), packHalf2x16(vec2(share,direct)));
}
