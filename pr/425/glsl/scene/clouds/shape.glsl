// Slant the noise with height and bend it around the dome (RAG_KM).
// Integer horizontal frequencies preserve the map's period.
vec3 ragPlace(vec3 q) {
  return vec3(2.0 * q.x + q.z + RAG_SLANT / BASE_KM * overBase + RAG_BEND * heapKm, RAG_FLAT * q.y, RAG_LONG * (2.0 * q.z - q.x) - RAG_BEND * heapKm);
}
float cloudShape(vec3 p, float lod, bool fine, out float y, out vec4 q, out float body, out float lump, out float base) {
  float lodH = heapLod(lod, fine);
#ifdef TOPS_MAP
  float h = topsH;
  vec2 x = topsX;
#else
  float h = heightAt(p);
  vec2 x = p.xz + uDrift;
#endif
  q = vec4(0.0, 0.0, 0.0, 1.0);
  body = 1.0;
  lump = 0.0;
  base = -9.0;
  heapUp = 0.0;
  veil = 0.0;
  heapKm = -9.0;
  heapMix = 0.0;
  heapAll = false;
  heapRag = 0.0;
  // (These too are set at every call, though cloudField reads them only where they are set below. Else the compiler
  // keeps each from the call before through every loop that reads the field: on Direct3D 11, under heaps at 0.3 km,
  // the frame took a quarter longer. Knob, swirl and sheetF are set below. Not heapGate: set here too, it moved a few pixels by a few levels on this machine's GL.)
  overBase = 0.0;
  formAt = 0.0;
  sheetGap = -1.0;
  heapHeads = 0.0;
  heapCav = 0.0;
  sheetDip = 0.0;
  heapIn = 0.0;
  heapDeep = 9.0;
  heapOut = CF_OUT - CF_FINE_OUT;
  heapReach = CF_OUT;
  heapSmall = 1.0;
  // (And the three that the note above leaves out, to "no sheet, no swirl, the neutral knob": the returns above the
  // heaps' reach (t >= tTop) leave them unset, and cloudField then read those of the read before.)
  sheetF = -9.0;
  swirl = vec3(0.0);
  knob = 0.5;
  y = (h - CB) / (CT - CB);
  if (y <= 0.0 || y >= 1.0) return -9.0;
#ifdef TOPS_MAP
  Layer a = cloudLayer(x, lod, uCloud);
#else
  // (Not read at all where no place in view is thinned, uBigOn.x 0: read there too, the frame took up to a fifth
  // longer on Direct3D 11 among heaps at 3 km.)
  float cloud = cloudAt(p.xz);
#ifdef CELLS
  // The record, read at the cell's place in the map, and across a border blended with the neighbours' (mapCells);
  // mixed with the unturned map's by the place's share (turnedAt): the first read at x where that share is under 1,
  // else in the cell itself, then the others weighed (both only while it is between 0 and 1). The towers' cells stay those of
  // the place itself: the record says how far they grow. (The cell's own record by itself, and the neighbours' only
  // across a border: all in one loop, the frame at 11 km took a fifth longer.)
  float turned = turnedAt(x);
  vec2 sa = vec2(0.0), sc = vec2(0.0), sn, sw;
  if (turned > 0.0) mapCells(p.xz, sa, sc, sn, sw);
  Layer a = cloudLayer(turned < 1.0 ? x : cellPlace(sa, sc), lod, cloud);
  if (turned > 0.0) {
    float w0 = (1.0 - sw.x) * (1.0 - sw.y);
    if (turned < 1.0 || w0 < 1.0) {
      layerAdd(a, turned < 1.0 ? 1.0 - turned : w0, a, 0.0);
      for (int k = turned < 1.0 ? 0 : 1; k < 4; k++) {
        float wk;
        vec2 ck = cellAt(k, sc, sn, sw, wk);
        if (wk > 0.0) layerAdd(a, 1.0, cloudLayer(cellPlace(sa, ck), lod, cloud), turned * wk);
      }
    }
  }
#else
  Layer a = cloudLayer(x, lod, cloud);
#endif
  // As the low clouds clear, the middle layer can sink faster than the last few
  // heaps. Sample their whole height in the room left above each base. Clipping
  // them at the ceiling left flat white tops. The original tops still bound them.
  if (uLowLimit.x < CT) {
    if (h >= uLowLimit.x) return -9.0;
    h += uLowLimit.y * max(h - a.level, 0.0) / max(uLowLimit.x - a.level, 0.001);
  }
#endif
  overBase = h - a.level;
  formAt = a.form;
  y = overBase / (CT - CB);
  // (The base: the field of a flat floor, steep, so that only the lowest
  // 60 m count as a base.)
  base = 8.0 * overBase;
  float t = overBase / a.depth;
  heapUp = clamp(t, 0.0, 1.0);
  // The profile 1 - t^k: flat under, round over (k = 2; a tower's is
  // lower towards its sides, below). The amount takes 1 - am of the shape;
  // no cloud above tTop: the profile there is under that. Over CF_CLOSE the
  // amount takes no more, and a floor under the shape closes the cover
  // instead (below): so a closed sheet keeps the relief of its top.
  float am = min(a.amount, CF_CLOSE), k = 2.0;
  // (A heap's heads stand out of it by up to 0.2 CF_KNOB of density, see
  // cloudField: cut off at the bound without them, distant tops had flat,
  // stepped outlines.)
  float tTop = pow(min(am * (1.0 + 0.2 * CF_KNOB * a.form), 1.0), 1.0 / k);
  // (Heaps: no higher than their domes and the heads on them.)
  // From heaps to a sheet, as the slider goes from 0.5 to 0.8 (turn: 1 from 0.575 to 0.75): the sheet's own shape
  // comes back as the form falls (keep, below), most of it while the form is still near 1, the last share slowly, over
  // a form of 0.92 to 0.4 (a slider of 0.575 to 0.7 at a mean region); and the heaps sink into the layer only as that
  // last share comes, and where a tower stands: sink, km. (A sheet whose shape came back over a form of 1 to 0.6 alone
  // covered the sea within a slider of 0.05, wherever its cover closed: the cover from 11 km rose by 0.35 there, and
  // the heaps had sunk before it came. Without turn, at 0.5 and at 0.8, both are as they were: the form there also
  // follows the region, and from 40 km some places at 0.5 have a form of 0.8.) (heapMix: 1 where there are heaps at
  // all; all: nothing but heaps.)
  float turn = smoothstep(0.5, 0.575, a.cloud) * (1.0 - smoothstep(0.75, 0.8, a.cloud));
  // (hmax: the highest a dome may be, the layer's or the tallest heap's, CF_TALL.z, within the shell with its heads;
  // hlay: the layer's. hcap: CF_TALL.z, lower where a lifted base leaves less room under CT.)
  float hlay = CF_DOME * a.depth, hcap = min(CF_TALL.z, CT - CF_OUT - 0.15 - a.level), hmax = max(hlay, hcap);
  float sink = (hmax + CF_OUT) * min((1.0 - a.form) * (1.0 - a.form) * (1.0 - turn * smoothstep(0.15, 0.92, a.form)), 1.0);
  float tHeap = (hmax + CF_OUT - sink) / a.depth;
  // (UNSEEN: Direct3D's compiler knows that the form is at most 1, and with the bare test it read the sheet's noise
  // below at every read of the field, a fifth of the frame in the default view. Until the towers were models, a
  // term from the weather map stood in this test and hid it.)
  bool all = a.form >= UNSEEN(1.0);
  heapAll = all;
  // (Not in the column map: it holds a deck's depth over each place, which the light from below goes by (see
  // columnDepth). With the heaps in it, a tall heap's column of 2 km spread over the map's texels round it, and the
  // sheet's base beside it took the light of a deck as deep: dark blocks with straight edges in front of the heap.)
  heapMix = tHeap > 0.0 && columnOnly < 0.5 ? 1.0 : 0.0;
  float tOld = tTop;
  if (heapMix > 0.0) tTop = all ? tHeap : max(tTop, tHeap);
  // A tower: the model of this cell of the map, turned and sized by the cell's hash, standing on the layer's base
  // and leaning as the heaps do. towerKm: how far inside its surface the place is, km; outside the model's bounds
  // (a cylinder about its box, up to its top), no nearer than that. It grows taller and wider, as a whole, as the
  // air rises more and as the layer lets it.
  float towerKm = -9.0, towerTop = -9.0, towerFoot = 0.0;
  if (a.tower > 0.0 && heapMix > 0.0) {
    vec2 cell = floor(x / TW_CELL), cw = cell - (WEATHER_KM / TW_CELL) * floor(cell * (TW_CELL / WEATHER_KM));
    uint h1 = ihash(uint(cw.x) + 64u * uint(cw.y) + 0x3c6ef372u);
    // (The tower stands anywhere in the middle half of its cell, and every third cell along x and along z holds
    // none whatever the air does, so that no three stand in a row: in cells of 8 km, within 0.8 km of the middle,
    // three towers in neighbouring cells stood in a row, 8 km apart; in cells of 16 km with three in ten empty by a
    // hash, three could still.)
    if ((int(cw.x) + 2 * int(cw.y)) % 3 != 1) {
      uint h2 = ihash(h1);
      vec4 r1 = vec4(h1 & 255u, (h1 >> 8u) & 255u, (h1 >> 16u) & 255u, h1 >> 24u) / 255.0;
      vec4 r2 = vec4(h2 & 255u, (h2 >> 8u) & 255u, (h2 >> 16u) & 255u, h2 >> 24u) / 255.0;
      vec2 c = (cell + 0.5 + 0.5 * (r1.xy - 0.5)) * TW_CELL;
      float grow = a.tower * smoothstep(TW_RISE.x, TW_RISE.y, textureLod(uWeather, c / WEATHER_KM, 4.0).a + TW_CHANCE * (r2.x - 0.62));
      if (grow > 0.0) {
        float ht = mix(TW_HEIGHT.x, TW_HEIGHT.y, r1.z * r1.z) * grow, side = ht / TW_TOP;
        towerTop = ht;
        towerFoot = grow * (1.0 - smoothstep(TW_FOOT.x, TW_FOOT.y, length(x - c)));
        vec2 dx = x - CF_LEAN * overBase - c;
        float outside = max(length(dx) - 0.42 * side, overBase - towerTop - CF_OUT);
#ifdef TOPS_MAP
        // (The map of the tops: the tower's top, as far out as its box and its lean reach.)
        towerKm = length(x - c) < 0.4 * side + length(CF_LEAN) * towerTop + CF_OUT + 0.15 ? a.level + towerTop + CF_OUT + 0.05 - h : -9.0;
#else
        if (outside < 0.0) {
          float ang = 6.2832 * r1.w, up = overBase / side;
          vec2 e = vec2(cos(ang), sin(ang)), l = vec2(e.x * dx.x - e.y * dx.y, e.y * dx.x + e.x * dx.y) / side + 0.5;
          // (The model by the cell's place, so that no two cells that touch, by a side or a corner, hold the same one.)
          float v = mod(cw.x + 3.0 * cw.y, TW_N);
          towerKm = (0.32 * textureLod(uTower, vec3((v + clamp(l.x, 0.008, 0.992)) / TW_N, l.y, up), clamp(lod, 0.0, 2.0)).r - 0.25 - max(up - 1.0, 0.0)) * side;
        } else {
          // (As far out as the model says just inside its bounds: nearer, the march crept round every tower.)
          towerKm = -outside - max(0.3, 0.08 * side);
        }
#endif
      }
    }
  }
#ifdef TOPS_MAP
  // (A margin: the map of the tops reads four places in each texel, and a
  // heap's depth rises steeply across one.)
  float topsOld = max(am > 0.0 && !all ? a.level + a.depth * tOld * (1.0 + 0.7 * CF_RELIEF * (1.0 - a.form)) + 0.03 + 0.06 * a.depth - h : -9.0, towerKm);
  // (Where there are heaps, their own domes say how high: below.)
  if (heapMix <= 0.0) return topsOld;
#else
  if (am <= 0.0 && heapMix <= 0.0) return -9.0;
  // (A sheet's top stands higher and lower with its cells, below: by up to
  // 0.7 CF_RELIEF of its height.)
  tTop *= 1.0 + 0.7 * CF_RELIEF * (1.0 - a.form);
  // (And lower by the least its domes sink it, below, where no heap stands: from afar that is their mean. Over the
  // old bound, the march stepped through clear air with the whole shape worked out at each step.)
  if (heapMix <= 0.0) tTop -= CF_DOMES.x * CF_DOME_MEAN.y * smoothstep(-1.75, -0.25, lod) * (1.0 - a.form) * (1.0 - uLow.w);
  if (t >= tTop && towerKm < -CF_OUT) return max(-(t - tTop) * a.depth - 0.02, towerKm + 0.5 * CF_OUT);
  if (overBase <= -max(0.1, baseDrop(a.form))) return base;
#endif
  // (big, domed: a sheet's domes, below.)
  float rise = 0.0, big = 0.0, domed = 0.0;
  // The place in the noise: its tile is BASE_KM wide; a depth into it that
  // drifts from place to place (far) keeps two tiles from showing the same
  // clouds; and it leans with the wind's shear.
  vec4 far = a.far;
  vec2 xs = x - CF_LEAN * overBase;
  vec3 off = vec3(far.b, 2.5 * far.r, far.g);
  q.xyz = vec3(xs.x, h, xs.y) / BASE_KM + off;
  // (Near the eye, where a pixel is finer than 1 m, the read moves by up to
  // half a texel each frame: the mean over the frames smooths the facets of
  // the GPU's filter.)
  float shaken = fine ? clamp(-6.0 - log2(1.6 * uTan / uRes.y * length(p) / TEXEL_KM), 0.0, 1.0) * mix(1.0, 0.3, smoothstep(0.1, 0.3, length(p))) : 0.0;
  // The noise of the heaps' old shape and of the sheet: none where all is heaps (their discs are read below), and
  // what is made of it in the same branch. (One large branch: with only the two reads in it, Direct3D's compiler
  // took the branch out or kept it at a whim of the code around it, and with the reads made everywhere the clouds'
  // second stage took 1.4 ms more.)
  vec4 n = vec4(0.5), m = vec4(0.5);
  float wm = 0.625 * m.g + 0.25 * m.b + 0.125 * m.a, sm = (m.r + 1.0 - wm) / (2.0 - wm), shape = 0.0;
  // (The old heaps' shape is left to the towers, and comes back as the sheet forms: keep, see turn above.)
  float back = smoothstep(0.4, 0.92, a.form);
  float keep = mix(1.0 - smoothstep(0.6, 1.0, a.form), 1.0 - 0.12 * back * back - 0.88 * smoothstep(0.92, 1.0, a.form), turn);
#ifndef TOPS_MAP
  if (!all)
#else
  // (The map of the tops takes the heaps' domes below and the layer's bound above: no noise.)
  if (false)
#endif
  {
    n = textureLod(uNoise, q.xyz + shake * (shaken / 128.0), max(lod, 0.0));
    m = textureLod(uNoise, q.xyz * 0.25 + vec3(0.31, 0.17, 0.73), max(lod - 2.0, 0.0));
    // Heaps: Perlin-Worley, swollen by its Worley cells (2 km to 500 m), and
    // the same 4 times larger, which gathers them. A tower is a larger heap:
    // the larger cells weigh more there (broad masses, not stems). (A shape
    // drawn out upwards made stems: its cells became columns, and the carving
    // fluted them into bundles of needles, like a ridge of rock.)
    float wn = 0.625 * n.g + 0.25 * n.b + 0.125 * n.a;
    wm = 0.625 * m.g + 0.25 * m.b + 0.125 * m.a;
    float sn = (n.r + 1.0 - wn) / (2.0 - wn);
    sm = (m.r + 1.0 - wm) / (2.0 - wm);
    // (And its cells of 1 km by themselves: small heaps between the large.)
    shape = keep * clamp((mix(sn, sm, CF_BIG) - CF_LO) / (CF_HI - CF_LO) + CF_SMALL * (n.b - 0.46), 0.0, 1.0);
    // (UNSEEN: at a form of 1 a sheet's terms mix to nothing, so Direct3D's compiler dropped this branch, and every read
    // of the heaps' field read the sheet's too: the first stage of the clouds took a quarter longer.)
    if (a.form < UNSEEN(1.0)) {
      // The sheet hangs lower under its clumps and gathers in the mist in wet weather.
      // The same two scales of noise as the sheet, through the depth of the cloud.
      float rag = clamp(2.7 * (0.68 * n.r + 0.32 * m.r - 0.46) + 0.36 * (n.a - 0.5), -0.55, 1.0);
      float drop = baseDrop(a.form) * rag;
      base = mix(8.0, 3.0, uWet * (1.0 - a.form)) * (overBase + drop);
      // A sheet: packed cells at every size from 8 km to 500 m (the Worley
      // cells themselves, which meet in creases: thin lines where two large
      // cells meet, and breaks where the amount is low). The small cells are
      // drawn out across the wind, here more and there less (far.g): ranks
      // as a tendency. (The matrix has whole numbers of 32nds: the pattern
      // still repeats with the weather map.)
      vec2 xa = mat2(53.0, 10.0, 10.0, 37.0) / 32.0 * xs;
      vec4 c = textureLod(uNoise, vec3(xa.x, h, xa.y) / BASE_KM + off.zxy, max(lod + 0.5, 0.0));
      c = mix(n, c, smoothstep(0.35, 0.65, far.g));
      float cells = 0.4 * (0.6 * m.g + 0.4 * m.b) + 0.6 * (0.45 * c.g + 0.35 * c.b + 0.2 * c.a);
      shape = mix(clamp((cells - 0.2) / 0.5, 0.0, 1.0), shape, a.form);
      // (The record's smooth: the cells go, and one even sheet is left, with less taken by the fine noise, see
      // cloudField. Its amount opens gaps in it where the Perlin-Worley noise of 8 km and of 2 km is low: the sheet
      // thins out towards a gap over the 0.2 of the noise about the mark thr, which falls as the amount rises; over
      // CF_CLOSE the floor below closes them, and they are shallow hollows in its top. Filled in to 1 everywhere, the
      // sheet stayed whole at every amount.)
      // (pn, pm: the Perlin-Worley noise swollen by its cells, sn and sm above, written another way. With sn and sm
      // themselves read here, the compiler summed the heaps' shape above otherwise, and a still of main's views moved
      // by 2 levels in a few pixels; so did the swells mixed in with mix().)
      float thr = 0.72 - 0.6 * (a.amount - 0.69), pn = 1.0 - (1.0 - n.r) / (2.0 - wn), pm = 1.0 - (1.0 - m.r) / (2.0 - wm);
      shape = mix(shape, 1.0 - am + am * smoothstep(thr - 0.1, thr + 0.1, 0.7 * pm + 0.3 * pn), uLow.w);
      // The top of a sheet stands higher over its cells of 4 km to 1 km and
      // over the largest of them, by up to 0.7 CF_RELIEF of its height (some 100 m): relief
      // without holes, which a low sun shows and a high one hardly. (A lower
      // floor under the shape gave relief too, and pits: specks from 40 km.)
      // (The record's smooth: long swells in place of the cells' relief, from the same Perlin-Worley noise, some 100 m
      // over 8 km and half of that over 2 km; within the same bound, 0.7 CF_RELIEF, that the map of the tops takes.)
      rise = CF_RELIEF * max(0.35 * m.b + 0.35 * c.g + 0.3 * c.b - 0.3, 0.0) * (1.0 - a.form) * (1.0 - uLow.w) + CF_RELIEF * clamp(0.8 * (pm - 0.3) + 0.4 * (pn - 0.3), 0.0, 0.7) * (1.0 - a.form) * uLow.w;
      // (Its domes, below: patches of large and of small ones, and how much they sink it.)
      big = smoothstep(0.45, 0.75, m.r);
      domed = (1.0 - a.form) * (1.0 - uLow.w);
    }
  }
  swirl = CF_SWIRL * (1.0 - 0.7 * heapUp) * (n.gba - n.bag);
  knob = 1.0 - (0.6 * n.b + 0.4 * n.a);
  // (A tower stands highest over the middle of its large cell and lower
  // towards its sides: a dome of turrets, not a block with a flat top.)
  float prof = 1.0 - pow(max(t / (1.0 + rise), 0.0), k);
  // (Where the amount is over CF_CLOSE the cover closes: no place is quite
  // empty. Only where the sheet's shape is (nearly) whole: under a shape held
  // back, the floor and the veil below were flat pale plates with straight
  // edges among the heaps, like floes, at a slider of 0.65.)
  float closed = smoothstep(CF_CLOSE + 0.1, CF_CLOSE + 0.18, a.amount) * smoothstep(0.95, 1.0, keep);
  shape = mix(CF_FLOOR * closed, 1.0, shape);
  // (Outside, the field falls about as fast as the shape does per km: the
  // march strides by it.)
  float d = shape * prof - (1.0 - am);
  // A sheet's domes of unlike size packed edge to edge: the top sinks between them (dip, a shift of the profile, so
  // that the lumps on it keep their size). Each ball of uHeads (2 km, 1 km, 500 m) as a paraboloid, 1 - d^2 / 2 of its
  // radius d: wider than the ball, to the read's floor at d^2 = 2, so that every place lies under some dome and
  // neighbours meet in V-shaped creases. (As the balls themselves, flat-topped half-spheres on a floor, the largest
  // was a pancake a km wide from 3 km, and the floor between them broad soft hollows.) Where the noise of 32 km is
  // high (big) the 2 km domes stand highest, elsewhere those of 1 km: patches of large and of small cells. (A second
  // read drawn out along or across the wind, for rows, gave streaks or nothing to see.) From afar (the read's level
  // -1.75 to -0.25) the top only sinks by the mean, unread: the creases of domes a few pixels wide were fields of
  // equal dark specks from 40 km.
  // The dip only lowers the field, so only where the sheet may hold cloud without it: elsewhere the place is outside
  // either way. (Read at every place under the layer's bound, mostly clear air over the top, the read and its dome
  // made the overcast deck's frame a quarter dearer on Direct3D 11 and on GL.) That is where its field is over 0, or
  // under it by no more than the knobs that the fine noise raises where the form is high (see cloudField): from the
  // field over 0 alone, such knobs kept the top undipped just over it, and could stand over a crease.
  if (d > -0.2 * CF_KNOB * a.form && domed > 0.0) {
    float meanFall = mix(CF_DOME_MEAN.x, CF_DOME_MEAN.y, big);
    float fade = smoothstep(-1.75, -0.25, lod), fall = meanFall;
    if (fade < 1.0) {
      vec3 v = 2.0 * textureLod(uHeads, q.xyz, max(lod, 0.0)).rgb - 1.0;
      vec3 hs = clamp(0.5 * (mix(v, v * v, step(0.0, v)) + 1.0), 0.0, 1.0);
      float dome = max(mix(CF_DOME_W.x, CF_DOME_W.y, big) * hs.r, max(mix(CF_DOME_W.z, CF_DOME_W.w, big) * hs.g, CF_DOME_B * hs.b));
      fall = mix(pow(1.0 - dome, CF_DOMES.y), fall, fade);
    }
    sheetDip = (fall - meanFall) * domed;
    float dip = CF_DOMES.x * fall * domed;
    prof = 1.0 - pow(max((t + dip) / (1.0 + rise), 0.0), k);
    d = shape * prof - (1.0 - am);
    // Over the sunk top: how far, km, from the profile solved for d = 0 here (see the march). Not where heaps or towers
    // stand in the sheet: the march's stride by it would not see them.
    if (d <= 0.0 && heapMix <= 0.0) sheetGap = max(t + dip - (1.0 + rise) * pow(max(1.0 - (1.0 - am) / max(shape, 1e-3), 0.0), 1.0 / k), 0.0) * a.depth;
  }
  // Keep a veil at the base of a closed sheet. Between cells one sees
  // grey cloud through the thinnest places. Holes down to the sea were
  // dark specks from far above. Keep it only under a thick enough sheet (its
  // field over a third of what it may be at most, as a closed deck's is at
  // its base everywhere): where the cover was closing and the sheet thin,
  // the noise took the sheet and left the veil, a smooth film of haze with
  // the crisp edge of the amount's contour, over the sea in the gaps of a
  // deck (cloud 0.78 to 0.9; main too).
  veil = CF_VEIL.x * closed * clamp(1.0 - t / CF_VEIL.y, 0.0, 1.0) * smoothstep(0.28, 0.33, d / max(am, 1e-3));
  float f = CF_K * (d > 0.0 ? d / am : d);
  if (heapMix > 0.0) {
    // Heaps. Discs: the Worley cells of 4 km and of 2 km (the noise's cells of 2 km and 1 km read at half their
    // frequency) and of 500 m, read at one level (a cut through balls: discs of many sizes) and smoothed (their smaller
    // cells would stand as columns); rho: how far inside a disc's rim a place is, km. The amount sets how much of a cell
    // is disc: the weather map gathers the heaps and clears lanes between them.
    // (Never smoother than that by much: read from afar or for the depth maps, the discs would melt away.)
    // (With the cells of 2 km, 1 km and 500 m alone, the largest heaps were some 2 km wide, half the photographs' from
    // orbit: area-weighted chords straight down from 11 km of 0.9 km at the median and 1.6 km at nine tenths.)
    // The cells of 4 km and 2 km are read at level 2 at least (texels of 500 m): the GPU's linear filter makes each
    // texel a sloped flat face of the dome, and each thin fringe of the field over its threshold a wall; on a dome 2 km
    // tall, read at level 0.5 (texels of 180 m), those were slabs and blades under the heads.
    vec4 c = textureLod(uNoise, vec3(0.5 * q.x, off.y + 0.11, 0.5 * q.z), clamp(lodH - 1.0, 2.0, 2.5));
    c.a = textureLod(uNoise, vec3(q.x, off.y + 0.11, q.z), clamp(lodH, 1.5, 2.5)).a;
    vec3 thr = max(CF_DISC - CF_DISC_AM * a.fair - CF_GATHER * a.gather - vec3(CF_CORE * a.core, 0.0, 0.0) - TW_FOOT.z * towerFoot * vec3(1.0, 1.0, 0.0), CF_DISC_MIN) + CF_LANE * a.lane * (1.0 - towerFoot);
    // A dome over each disc, half an ellipsoid: as wide as the disc, and as high as the layer lets a whole cell's be
    // (the smaller cells' lower, CF_SIZES): so a small disc is a low dome and a large one a high one, and discs that
    // overlap keep their own domes, with a cleft between. In km, to first order; the nearest of the three sizes counts.
    vec3 rmax = max(CF_PEAK - thr, 0.02) / (CF_FBM * CF_SLOPE);
    vec3 hm = max(hlay * CF_SIZES, min(CF_TALL.x * rmax * min(rmax / CF_TALL.y, 1.0), hcap));
    vec3 U = max(1.0 - (c.gba - thr) / (CF_FBM * CF_SLOPE * rmax), 0.0), W = vec3(max(overBase, 0.0)) / hm;
    vec3 E = sqrt(U * U + W * W);
    vec3 km = mix(hm, (1.0 - E) * E / max(sqrt(U * U / (rmax * rmax) + W * W / (hm * hm)), 1e-4), step(1e-3, E));
    // A very flat dome can seem close even far outside its disc.
    // The first-order estimate above can approach the height over
    // the base there, putting a fringe in an empty lane. The smallest
    // dome fits in a cylinder. Its surface is at least as far away as
    // the cylinder, even above the rim.
    if (km.z < 0.0) {
      vec2 gap = vec2((U.z - 1.0) * rmax.z, overBase - hm.z);
      km.z = min(km.z, -length(max(gap, 0.0)));
    }
    // (The seams between heads go in by a share of the dome's height here at most: its core is whole, no pit goes
    // through it.)
    // Ease the height in at the rim. The square root of the ellipsoid
    // alone made the depth of the seams rise abruptly there.
    vec3 rim = max(1.0 - U * U, 0.0), top = hm * rim / sqrt(rim + CF_BRIM);
#ifdef TOPS_MAP
    // (The map of the tops: as high as the domes within the heads' reach of the place, and the heads on them.)
    vec3 Uo = max(U - CF_OUT / rmax, 0.0), to = hm * sqrt(max(1.0 - Uo * Uo, 0.0));
    float tall = max(to.x, max(to.y, to.z));
    return max(topsOld, tall > 0.0 ? a.level + tall + CF_OUT - sink + 0.03 + 0.06 * a.depth - h : -9.0);
#endif
    // (The nearest dome; and its height here and its width, which size the heads, as a mean over the domes that come
    // within CF_JOIN km of being the nearest. Taken from the nearest alone, the heads' sizes jumped where two domes
    // meet, by up to half a km: a flat wall through the heap, with a straight edge.)
    float nearest = max(km.x, max(km.y, km.z));
    vec3 share = max(km - nearest + CF_JOIN, 0.0);
    share *= share / dot(share, share);
    vec2 near = vec2(nearest, dot(share, top));
    float nearW = CF_FIT_W * dot(share, rmax);
    // (How much of the place is a small heap's, under some 1.5 km wide (little), and how much a scrap's, under some 0.7 km
    // (heapRag): by the same cells smoothed over some 2 km, those of 2 km over 1 km, which are over the threshold in a
    // wide disc and under it in a small one. The 500 m cells' heaps are scraps.)
    float little = 0.0;
    if (nearest > -RAG_REACH.x && nearest < RAG_REACH.y) {
      vec3 at = vec3(0.5 * q.x, off.y + 0.11, 0.5 * q.z);
      vec2 broad = vec2(textureLod(uNoise, at, 4.0).g, textureLod(uNoise, at, 3.0).b) - thr.xy;
      little = 1.0 - dot(share.xy, smoothstep(RAG_LITTLE.xy, RAG_LITTLE.zw, broad));
      heapRag = 1.0 - dot(share.xy, smoothstep(RAG_SIZE.xy, RAG_SIZE.zw, broad));
    }
    // (A tower is a heap of its own shape: its heads are the heaps', at their full size.)
    // (Its heads go over into the heaps' where a heap's dome stands out of it, within 150 m either way: switched at
    // the line where the two meet, the heads' sizes jumped there, and the dome ended in a flat face.)
    float tw = smoothstep(-0.15, 0.15, towerKm - near.x + sink);
    vec4 hd = CF_HEAD * mix(vec4(1.0), TW_HEAD, tw);
    heapDeep = mix(CF_SEAMS.x + CF_SEAMS.y * near.y, 9.0, tw);
    heapRag *= 1.0 - tw;
    little *= 1.0 - tw;
    near = vec2(max(near.x, towerKm + sink), mix(near.y, TW_SEAM, tw));
    // (How far the large heads stand out, by the tallest dome here: 0.28 km on a heap under 0.8 km, as before the tall
    // heaps, to CF_OUT - CF_FINE_OUT on one of 2 km. The march reads the heads within that and the fine heads' share:
    // over low heaps it steps through a thinner shell.)
    heapOut = mix(clamp(0.2 + 0.1 * max(top.x, max(top.y, top.z)), 0.28, CF_OUT - CF_FINE_OUT), TW_OUT * (1.0 - CF_FINE_OUT / CF_OUT), tw);
    heapReach = heapOut + CF_FINE_OUT;
    heapKm = near.x - sink;
    // (Deep enough that the march reads the heads wherever their seams may reach, heapDeep on a heap.)
    heapIn = max(min(heapReach, 0.5 * near.y), (1.0 - tw) * (heapDeep - heapReach));
    // The heads of 1 km to 125 m, in 3D, where they may reach the surface.
    heapHeads = 0.0;
    heapGate = 1.0;
    // (The seams of the large heads go in by a share of the dome's height at most, and the smaller heads stand on
    // their floor: clamped all together, that floor was the dome itself, smooth, wherever two large seams met.)
    // (Not from so far that a texel of the read is a head and more: they are smoothed away there, and fade out before.)
    if (heapKm > -heapReach && heapKm < heapIn + heapReach && lodH < 3.5) {
      if (heapRag < 1.0) {
        // On an upward face, read the heads up to 50 m higher so a loose crown comes down onto its cloud.
        // The shift grows from zero on the dome to its full size 250 m out.
        float headClear = max(-heapKm, 0.0);
        // Vertical component of each dome's outward normal, from the slope of E above.
        vec3 headUpEach = (W / hm) / max(sqrt(U * U / (rmax * rmax) + W * W / (hm * hm)), 1e-4);
        float headUpward = dot(share, headUpEach);
        float headFace = smoothstep(0.65, 0.88, headUpward) * (1.0 - tw) * (1.0 - little);
        float headShift = -0.05 * smoothstep(0.0, 0.25, headClear) * headFace;
        vec4 hk = (1.0 - heapRag) * (1.0 - smoothstep(2.5, 3.5, lodH)) * headsEach(
          textureLod(uHeads, (q.xyz - vec3(0.0, headShift / BASE_KM, 0.0)) + shake * (shaken / 128.0), max(lodH, 0.0)),
          hd * vec4(vec2(smoothstep(0.0, 0.4, heapUp)), vec2(smoothstep(0.0, 0.2, heapUp))), heapGate);
        vec4 fit = mix(smoothstep(0.5, 1.0, nearW / vec4(2.0, 1.0, 0.5, 0.25)), vec4(1.0, 1.0, TW_SMALL, TW_SMALL), tw);
        // Damp positive offsets far from a small dome. Large heads
        // there could hang in the air as separate balls.
        hk.rgb = mix(hk.rgb, min(hk.rgb, 0.0), little * smoothstep(0.03, 0.2, -heapKm));
        heapHeads = max(dot(hk.rg, fit.rg), -heapIn);
        // In the neck, soften cuts by the 500 m and 250 m heads by up to half.
        float neckWin = smoothstep(0.02, 0.08, headClear) * (1.0 - smoothstep(0.14, 0.24, headClear));
        float neckEase = 0.5 * headFace * neckWin;
        vec2 neckRider = hk.ba * fit.ba;
        float neckAdd = dot(hk.ba, fit.ba) - neckEase * dot(min(neckRider, vec2(0.0)), vec2(1.0));
        float headSum = heapHeads + neckAdd;
        // Lowering the crown brings it nearer the dome. Subtract that gain outside the neck or the crown swells.
        float headDue = -headShift * headUpward * smoothstep(0.1, 0.25, headClear);
        // Invert the outward easing in cloudField. While the result stays positive this takes headDue off
        // the eased sum. Keep a zero shift exact even if the GPU rounds log(1) away from zero.
        float headRepay = sign(headDue) * heapOut * log(1.0 + headDue / heapOut * exp(max(headSum, 0.0) / heapOut));
        heapHeads += neckAdd - headRepay;
      }
      // Keep fine heads on the dome to give its lit side relief. Fade
      // them outside the dome, where they made round lumps on the rim.
      heapSmall = (1.0 - heapRag * mix(1.0, RAG_PLAIN, smoothstep(-0.12, 0.0, heapKm))) * mix(smoothstep(0.5, 1.0, nearW / 0.285), TW_SMALL, tw);
      if (little > 0.0) {
        // A small heap's own shape (see RAG_KM).
        vec4 r = textureLod(uNoise, ragPlace(q.xyz), max(lodH, 0.0) + 2.0);
        // (Outside the dome it adds less and less: else the scraps of the 500 m cells lay all over the sea.)
        float add = RAG_KM * mix(0.4 * little, 1.0, heapRag) * (r.r - RAG_MEAN);
        heapHeads += (add > 0.0 ? add * smoothstep(-RAG_REACH.z, 0.0, heapKm) : add) - heapRag * RAG_LOW * smoothstep(0.1, 0.8, overBase);
      }
    }
    sheetF = f;
    // (Outside the heads' reach the march may stride farther: the field falls faster there.)
    f = max(f, CF_K * (heapKm > 0.0 ? min(heapKm / CF_EDGE, 1.0) : min(heapKm, 2.0 * heapKm + heapReach)));
  }
  return f;
}

// The field at p; fine: with the fine noise, which erodes it (after
// Schneider 2015: a remap by Worley noise of 285 m to 71 m, wisps low in a
// cloud and billows higher up; near the eye the same noise 8 times finer).
// The base shape's noise moves the place it is read at (in place of the
// talk's curl noise), most low in a cloud. It is read at the pixel's own
// level: from far, cells smaller than a few pixels thin the cloud evenly
// and do not speckle it.
float cloudField(vec3 p, float lod, bool fine, out float y, out float bump, out float body, out float edge, out float lump,
                 out vec4 q, out float fb) {
  float base;
  float f = cloudShape(p, lod, fine, y, q, body, lump, base);
  float lodH = heapLod(lod, fine);
  float c = min(f, base);
  // (co: the sheet's and the towers' own field, which the noise erodes and carves; a heap's surface is moved by its
  // heads instead. Carved from the field of both, a heap kept a smooth dome 90 m under its surface, which showed
  // wherever a seam between heads went deeper.)
  float co = heapMix > 0.0 ? min(sheetF, base) : c;
  // (The base that the light from below goes by is the sheet's. That light is a slab's, which lets a share of what
  // falls on it through; a heap is as wide as deep, light leaves it by its sides, and its base is darker: lit so, a
  // heap's base was a bright patch with the column map's texels in it.)
  fb = (heapMix > 0.0 ? sheetF : f) - base;
  // Fade both the veil and the smoothing from the local, ragged base.
  // Either one alone leaves a level line across the view on entering.
  float wet = uWet * (1.0 - formAt);
  float under = min(CF_K * veil * mix(1.0, smoothstep(0.0, 0.3, base), wet), base);
  edge = CF_K * CF_FULL;
  bump = 0.0;
  bool heap = heapMix > 0.0 && heapKm > -heapReach && base > -0.05;
  if (co > -0.2 * CF_KNOB * CF_K * formAt || heap) {
    // How much the fine noise takes, of the most it may (e). A read without
    // it (the light's long steps, the depth maps) takes its mean: with none
    // taken from a sheet, the map of the clouds' shadow held its top some
    // 50 m over the top drawn, and with the sun at 3 degrees no crest of a
    // deck was lit. Nor is it read where the cloud is dense whatever it
    // takes (it was half the cost of the clouds' pass).
    float e = 0.45;
    bool carve = fine && co < CF_K * mix(0.6, 1.0, formAt) && !heapAll;
    float heads = 0.0;
    if (carve) {
      vec3 qd = q.xyz * DETAIL + swirl;
      vec4 d = textureLod(uNoise, qd, lod + 2.8);
      // (On heaps the small cells weigh more: grain down to 70 m, and with
      // the finer read below to some 10 m near the eye.)
      float hf = dot(d.gba, mix(vec3(0.625, 0.25, 0.125), vec3(0.4, 0.33, 0.27), formAt));
      // Wisps low in a cloud (the Worley cells' middles go), billows higher
      // up (their seams go: round heads in creases). On heaps the base
      // shape's own cells of 1 km and 500 m carve too: knobs on knobs.
      e = mix(hf, mix(1.0 - hf, 0.5 * (1.0 - hf) + 0.5 * knob, formAt), smoothstep(0.05, 0.3, heapUp));
#if Q_MICRO
      float l1 = lod + 4.7;
      if (l1 < 1.5) {
        vec3 u = vec3(fract(q.x), q.y, fract(q.z));
        vec4 mm = textureLod(uNoise, vec3(50.0 * u.x + 25.0 * u.z, 56.0 * u.y, 50.0 * u.z - 25.0 * u.x), l1);
        e += mix(0.3, 0.6, formAt) * (1.0 - smoothstep(0.5, 1.5, l1)) * (1.0 - dot(mm.gba, mix(vec3(0.5, 0.3, 0.2), vec3(0.34, 0.33, 0.33), formAt)) - 0.4);
      }
#endif
    }
    if (fine && heap && heapKm < heapIn + heapReach && lodH < 1.5) {
      // A heap's heads of 143 to 18 m, and near the eye of 20 to 2.5 m.
      float gate = heapGate;
      heads += heapSmall * (1.0 - smoothstep(0.5, 1.5, lodH)) * headsKm(textureLod(uHeads, q.xyz * DETAIL, lodH + 2.8), CF_HEAD1, gate);
#if Q_MICRO
      float l1 = lod + 4.7;
      if (l1 < 1.5) {
        vec3 u = vec3(fract(q.x), q.y, fract(q.z));
        heads += (1.0 - smoothstep(0.5, 1.5, l1)) * headsKm(textureLod(uHeads, vec3(50.0 * u.x + 25.0 * u.z, 56.0 * u.y, 50.0 * u.z - 25.0 * u.x), l1), CF_HEAD2, gate);
      }
#endif
    }
    // A small heap: finer shreds of the same noise.
    float shred = RAG_SHRED;
    if (fine && heap && heapRag > 0.0 && heapKm < heapIn + heapReach) {
      shred = dot(textureLod(uNoise, 4.0 * ragPlace(q.xyz), lod + 4.0).gba, vec3(0.5, 0.3, 0.2));
      heads += heapRag * RAG_FINE * (shred - RAG_SHRED);
    }
    // A sheet is eroded (a remap: its thin places go first). A heap is
    // carved about its surface by CF_KNOB of density, some 200 m from the
    // deepest crease to the highest head (heads stand out where the noise is
    // under 0.2, creases go in elsewhere; its mean is 0.54): billows on its
    // whole outside, a cauliflower.
    e = clamp(e, 0.0, 1.0);
    float er = CF_ERODE * e * (1.0 - 0.75 * uLow.w * mix(1.0, smoothstep(0.0, 0.45, base), wet));
    float dn = mix((max(co, 0.0) / CF_K - er) / (1.0 - er), co / CF_K - CF_KNOB * ((carve ? e : 0.54) - 0.2), formAt);
    // A heap is dense right behind its surface (a sheet thickens slowly):
    // what is left after the carving is CF_SHARP times as dense, up to 1.
    // So its outline is hard and knobbly, and a fragment too thin to
    // outlast the carving is gone, not a grey ghost.
    // (Less CF_CUT first: the thinnest of it, a skirt of specks smaller
    // than a step of the march, was a grain in the air round a tower.)
    dn -= CF_CUT * mix(0.5, 1.0, formAt);
    // A sheet breaking up into heaps can lose its surface and leave
    // a smooth, bright lip along a gap. Thin the veil there with the
    // same carving as the cloud above it, before sharpening the edge.
    // Keep the veil whole between the cells of an unbroken sheet.
    if (under > 0.0) {
      float broken = smoothstep(0.0, 0.16, formAt);
      under *= mix(1.0, smoothstep(-0.18, 0.2, dn), broken);
    }
    if (heapMix > 0.0) {
      // A heap: the heads move the dome's surface, in km (none at the base, which is flat).
      // (Nor do they stand out farther than they are high over the base: a heap widens upwards from a flat base, and
      // no head hangs free beside it.)
      // (The base is level but not smooth: the heads' seams reach up into it by up to CF_RAG, lighter ragged gaps
      // under a large heap; as a plane it was a featureless slab from below. Eased in and out: cut off at CF_RAG,
      // the hollows had flat roofs with hard edges, angular patches from below.)
      // The large heads eased outwards to the reach less the fine heads' share, and inwards to heapDeep; the fine heads
      // (heads, so far) added after that, uncut.
      float outL = heapOut;
      float big = heapHeads >= 0.0 ? outL * (1.0 - exp(-heapHeads / outL)) : -heapDeep * (1.0 - exp(heapHeads / heapDeep));
      // (For the light, see CAV: none over the lowest 50 to 300 m, the flat base. There the heads' crowns, lit more, were
      // pale flat plates on the base from below.)
      // (Where the larger heads do not come near, the fine ones make no crumbs in the air.)
      if (heads > 0.0) heads *= smoothstep(-RAG_CRUMB, -0.02, heapKm + big);
      heapCav = (CAV.y * heads / (0.7 * CF_FINE_OUT) + CAV.z * big / (CF_OUT - CF_FINE_OUT)) * smoothstep(0.05, 0.3, overBase);
      heads += big;
      // Keep the displacement after easing and adding the fine heads, for the slope of a lit wall (clouds).
      heapHeads = heads;
      // Keep the upper, broad part of a dome crisp. Dry air mixes into a low
      // flank or a scrap outside the dome. Extend the surface by at most 80 m
      // to keep its thinning edge connected. A distant fringe is too small
      // to resolve and makes the march search a long way through clear air.
      float loose = 1.0 - smoothstep(0.35, 0.92, overBase - heapRag + 0.7 * big) * smoothstep(-0.16, 0.0, heapKm + big);
      float resolve = 1.0 - smoothstep(1.5, 5.5, length(p));
      float side = heapKm + min(heads, max(overBase, 0.0)) + 0.08 * resolve * loose * smoothstep(0.0, 0.3, overBase);
      float km = min(side, overBase - CF_RAG * (1.0 - exp(-min(heads, 0.0) * min(heads, 0.0) / (CF_RAG * CF_RAG)))) / CF_EDGE;
      loose *= resolve;
      // The same shreds that move the edge break up the thin water there.
      // Ease back to the full slope on the inside of the fringe.
      float wet = loose <= 0.0 ? 1.0 : clamp(side / max(1e-5, 0.075 * loose) - 2.5 * loose * (shred - RAG_SHRED), 0.0, 1.0);
      float thin = max(0.0, wet * wet - 0.002);
      if (km > 0.0 && wet < 1.0) {
        float shallow = min(km, CF_FULL / CF_SHARP * thin);
        km = mix(shallow, km, smoothstep(0.78, 1.0, wet));
      }
      dn = max(dn, km < 0.0 ? 0.8 * km : km);
    }
    // (Where a pixel is wider than that edge, only as sharp as a pixel and
    // a half: a harder edge stood in steps, and fragments of a few texels
    // of the noise were small squares.)
    // (A sheet half as sharp: with a soft top, the sun at 3 degrees came
    // through a kilometre of its fringe and lit no crest of it. The reads
    // of the light take the full sharpness whatever their level: thinner,
    // they let the sun through a heap, which glowed evenly from behind.)
    float sharp = mix(0.5, 1.0, formAt) * CF_SHARP;
    // (The record's smooth: an even sheet is no sharper near the eye than far off. Twice as dense in its fringe within
    // some 15 km, it was lit otherwise there: a pale blob under the eye from 11 km.)
    if (dn > 0.0) dn = min(dn * (fine ? clamp(0.39 * exp2(-mix(lod, lodH, formAt)), 1.0, mix(sharp, 1.0, uLow.w * (1.0 - formAt))) : sharp), 1.0);
    bump = CF_K * dn - c;
  }
  return veil > 0.0 ? max(c + bump, under) : c + bump;
}

float cloudField(vec3 p, float lod, bool fine, out float y, out float bump, out float body, out float edge) {
  float lump, fb;
  vec4 q;
  return cloudField(p, lod, fine, y, bump, body, edge, lump, q, fb);
}

// Extinction (per km) for a value of the field at height y: it grows with
// the density up to CF_FULL, and with the height over the base (more water
// higher up).
float cloudExtinction(float f, float lod, float y, float body, float edge) {
  float x = clamp(f / edge, 0.0, 1.0);
  float height = y * (CT - CB);
  float up = pow(max(height, 0.0), 2.0 / 3.0);
  // Let the sea fade through the base of a dry sheet. Move some water
  // from the first few metres to just above them. A wet sheet already
  // has a fringe of falling drops below the base.
  float dry = clamp(0.07 + height * (0.3 / 0.09), 0.07, 0.37);
  float sheet = clamp(up, mix(dry, 0.3, uWet), 1.2);
  // (Heaps are denser than a sheet: the air in them rises faster.)
  return SIGMA * x * mix(sheet, clamp(1.6 * up, 0.6, 1.2), formAt);
}

// Extinction (per km) at p. fine: with the fine noise.
float cloudDensity(vec3 p, float lod, bool fine) {
  float y, bump, body, edge;
  float f = cloudField(p, lod, fine, y, bump, body, edge);
  return f > 0.0 ? cloudExtinction(f, lod, y, body, edge) : 0.0;
}
