// Measures of a still for the look invariants (tools/look.json): pure functions of an { w, h, rgb } picture
// (8-bit sRGB, as readPng gives) and the options of a registry entry. Each returns one number. What each can
// and cannot tell is in tools/README.md ("look").
export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// The pixels of a region [x, y, w, h] (fractions of the picture), as Float32Array planes l (luma), r, g, b.
export function region(img, box = [0, 0, 1, 1]) {
  const x0 = Math.round(box[0] * img.w), y0 = Math.round(box[1] * img.h);
  const w = Math.max(1, Math.min(img.w - x0, Math.round(box[2] * img.w))), h = Math.max(1, Math.min(img.h - y0, Math.round(box[3] * img.h)));
  const n = w * h, l = new Float32Array(n), r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = ((y0 + y) * img.w + x0 + x) * 3, i = y * w + x;
      r[i] = img.rgb[s]; g[i] = img.rgb[s + 1]; b[i] = img.rgb[s + 2];
      l[i] = luma(r[i], g[i], b[i]);
    }
  }
  return { w, h, l, r, g, b };
}

const sorted = (arr) => Float32Array.from(arr).sort();
const at = (s, p) => s[Math.min(s.length - 1, Math.max(0, Math.round(p / 100 * (s.length - 1))))];
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const median = (a) => (a.length ? at(sorted(a), 50) : 0);

// The cloud mask of a region: pixels at least `cloudLuma` in luma whose saturation ((max - min) / max of r, g,
// b) is at most `cloudSat`. A rough mask: grey haze near the horizon passes it, and so does a white glitter.
export function cloudMask(R, { cloudLuma: min = 120, cloudSat: sat = 0.22 } = {}) {
  const m = new Uint8Array(R.l.length);
  for (let i = 0; i < m.length; i++) {
    const hi = Math.max(R.r[i], R.g[i], R.b[i]), lo = Math.min(R.r[i], R.g[i], R.b[i]);
    m[i] = R.l[i] >= min && hi > 0 && (hi - lo) / hi <= sat ? 1 : 0;
  }
  return m;
}

// First sharp colour change in each column of a plain background.
// Measure the drop in the middle from a line through the two ends.
// A tilt of the camera then contributes no bend. Positive is down.
export function edgeBow(img, { region: box } = {}) {
  const { w, h, r, g, b } = region(img, box);
  const band = Math.max(1, Math.round(w * 0.04));
  const height = start => {
    let sum = 0;
    for (let x = start; x < start + band; x++) {
      let y = 1;
      for (; y < h; y++) {
        const i = y * w + x;
        if ((r[i] - r[i - w]) ** 2 + (g[i] - g[i - w]) ** 2 + (b[i] - b[i - w]) ** 2 >= 14 ** 2) break;
      }
      if (y === h) return null;
      sum += y;
    }
    return sum / band;
  };
  const last = w - band;
  const a = height(0), b1 = height(Math.floor(last / 2)), b2 = height(Math.ceil(last / 2)), c = height(last);
  if ([a, b1, b2, c].includes(null)) return 0;
  return (b1 + b2 - a - c) / 2;
}

// lumaPct: the p-th percentile (default 50) of the luma (0 to 255, as shown) in the region.
export function lumaPct(img, { region: box, p = 50 } = {}) {
  return at(sorted(region(img, box).l), p);
}

// The brightest pixels of the region (luma at or over the p-th percentile, default 95): their mean r/g (rg),
// b/g (bg), or saturation (sat), by opt.of. Sunlit cloud tops: near 1, 1 and 0 when white.
export function brightColour(img, { region: box, p = 95, of = 'sat' } = {}) {
  const R = region(img, box), cut = at(sorted(R.l), p);
  const v = [];
  for (let i = 0; i < R.l.length; i++) {
    if (R.l[i] < cut || R.g[i] <= 0) continue;
    const hi = Math.max(R.r[i], R.g[i], R.b[i]), lo = Math.min(R.r[i], R.g[i], R.b[i]);
    v.push(of === 'rg' ? R.r[i] / R.g[i] : of === 'bg' ? R.b[i] / R.g[i] : (hi - lo) / hi);
  }
  return mean(v);
}

// The colour of the whole region in the page's linear light: each level undone with the power 2.2 that the page
// encodes with (not the sRGB curve, whose straight foot near black makes a dim colour far less saturated), the
// mean of each channel over the region, then their ratio by opt.of: b/g (bg, default) or r/g (rg). The twilit
// Earth seen from 40 km: 2.97 on main at #142 (navy), where photographs from orbit give 1.2 to 2.
export function meanColour(img, { region: box, of = 'bg' } = {}) {
  const R = region(img, box), lin = (v) => (v / 255) ** 2.2;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < R.l.length; i++) { r += lin(R.r[i]); g += lin(R.g[i]); b += lin(R.b[i]); }
  return g > 0 ? (of === 'rg' ? r : b) / g : 0;
}

// cover: the share of the region in the cloud mask (opt.cloudLuma, opt.cloudSat as in cloudMask).
export function cover(img, opt = {}) {
  const m = cloudMask(region(img, opt.region), opt);
  return mean(m);
}

// coverRise and coverFall, of a sweep (a list of pictures, the slider's steps in order): the largest rise and the
// largest fall of the cover (above) between neighbouring pictures. A field that grows steadily: small rises, no fall.
const coverSteps = (imgs, opt) => {
  const c = imgs.map((img) => cover(img, opt)), d = c.slice(1).map((v, i) => v - c[i]);
  return d.length ? d : [0];
};
export const coverRise = (imgs, opt = {}) => Math.max(0, ...coverSteps(imgs, opt));
export const coverFall = (imgs, opt = {}) => Math.max(0, ...coverSteps(imgs, opt).map((v) => -v));

// exposureStep, of a sweep: the largest change of the exposure the page showed the pictures at (img.exposure,
// window.__exposure, log2: stops) between neighbouring pictures. A sweep of the sun's height: no jump.
export function exposureStep(imgs) {
  const x = imgs.map((img) => img.exposure);
  if (x.some((v) => typeof v !== 'number')) throw new Error('exposureStep: a still without its exposure (window.__exposure)');
  return Math.max(0, ...x.slice(1).map((v, i) => Math.abs(v - x[i])));
}

// balanceStep, of a sweep: the largest change of the white balance the page showed the pictures with
// (img.balance, window.__balance) between neighbouring pictures, as the log of red over green (opt.of 'rg', the
// default) or of blue over green ('bg'). A sweep of the view's direction at dusk: the colour does not jump as
// the view turns.
export function balanceStep(imgs, { of = 'rg' } = {}) {
  const x = imgs.map((img) => img.balance);
  if (x.some((v) => !Array.isArray(v) || v.length !== 3)) throw new Error('balanceStep: a still without its balance (window.__balance)');
  const at = x.map((v) => Math.log(v[of === 'bg' ? 2 : 0] / v[1]));
  return Math.max(0, ...at.slice(1).map((v, i) => Math.abs(v - at[i])));
}

// lumaRise, of a sweep: the largest rise of the mean luma of the region (levels of 255) from any picture to a
// later one. A sweep of the sun's height, going down: the picture never grows brighter, so about 0. Over the whole
// sweep, not between neighbours: a slow rise over many stills counts in full. opt.from: the first still that
// counts (its index in the sweep, 0 by default): the stills before it are left out.
export function lumaRise(imgs, opt = {}) {
  let low = Infinity, rise = 0;
  for (const img of imgs.slice(opt.from || 0)) {
    const m = mean(region(img, opt.region).l);
    rise = Math.max(rise, m - low);
    low = Math.min(low, m);
  }
  return rise;
}

// flatPlate: the largest connected part (4 neighbours) of the bright pixels (luma at least opt.luma, 150) whose
// local relief is very low (the mean of |dx| + |dy| of the luma over a box of opt.k px, 7, under opt.grad, 3
// levels), as a share of the region. Cloud tops are knobbly; a flat pale plate (a closed floor without the relief
// of a sheet over it) is one large smooth part. Optional, for a pale patch on a darker cloud (a cut-out): opt.over,
// levels the pixel must lie above the mean luma over a box of opt.wide px (default 121) round it, in place of
// opt.luma, so that the patch counts by its contrast with the cloud round it, not by how bright it is; and
// opt.cloud, only pixels in the cloud mask (opt.cloudLuma, opt.cloudSat as in cloudMask), so that smooth clear sky
// does not count.
export function flatPlate(img, opt = {}) {
  const R = region(img, opt.region), { w, h, l } = R, lum = opt.luma ?? 150, gmax = opt.grad ?? 3, k = opt.k ?? 7;
  const g = new Float64Array((w + 1) * (h + 1)), L = new Float64Array((w + 1) * (h + 1));
  // (Integral images of the relief and of the luma, for the box means.)
  for (let y = 0; y < h; y++) {
    let row = 0, rowL = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      row += (x + 1 < w ? Math.abs(l[i + 1] - l[i]) : 0) + (y + 1 < h ? Math.abs(l[i + w] - l[i]) : 0);
      rowL += l[i];
      g[(y + 1) * (w + 1) + x + 1] = g[y * (w + 1) + x + 1] + row;
      L[(y + 1) * (w + 1) + x + 1] = L[y * (w + 1) + x + 1] + rowL;
    }
  }
  const box = (I, x, y, r) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    return (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const m = new Uint8Array(w * h), r = k >> 1, rw = (opt.wide ?? 121) >> 1, cm = opt.cloud ? cloudMask(R, opt) : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const lit = opt.over === undefined ? l[i] >= lum : l[i] >= box(L, x, y, rw) + opt.over;
      m[i] = lit && (!cm || cm[i]) && box(g, x, y, r) < gmax ? 1 : 0;
    }
  }
  let best = 0;
  const stack = new Int32Array(w * h);
  for (let i0 = 0; i0 < w * h; i0++) {
    if (m[i0] !== 1) continue;
    let n = 0, top = 0;
    stack[top++] = i0;
    m[i0] = 2;
    while (top) {
      const i = stack[--top], x = i % w;
      n++;
      for (const j of [x > 0 ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && m[j] === 1) { m[j] = 2; stack[top++] = j; }
      }
    }
    best = Math.max(best, n);
  }
  return best / (w * h);
}

// clumping: how unevenly the clouds lie over the region: the cover of the cloud mask in each window of a grid of
// opt.nx by opt.ny (default 8 by 5), the standard deviation over the windows, over their mean. An even sprinkle of
// heaps: low; clusters with clear lanes between: high.
export function clumping(img, opt = {}) {
  const R = region(img, opt.region), m = cloudMask(R, opt), nx = opt.nx || 8, ny = opt.ny || 5, c = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x0 = Math.floor(i * R.w / nx), x1 = Math.floor((i + 1) * R.w / nx), y0 = Math.floor(j * R.h / ny), y1 = Math.floor((j + 1) * R.h / ny);
      let s = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += m[y * R.w + x];
      c.push(s / Math.max(1, (x1 - x0) * (y1 - y0)));
    }
  }
  const mu = mean(c);
  return mu > 0 ? Math.sqrt(mean(c.map(v => (v - mu) * (v - mu)))) / mu : 0;
}

// The luma of a window with its plane (a linear slope of brightness) taken out, as a zero-mean field.
function detrend(R, x0, y0, n) {
  const f = new Float64Array(n * n);
  let sv = 0, sxv = 0, syv = 0, sxx = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = R.l[(y0 + y) * R.w + x0 + x], u = x - (n - 1) / 2, w = y - (n - 1) / 2;
    f[y * n + x] = v; sv += v; sxv += u * v; syv += w * v; sxx += u * u;
  }
  const m = sv / (n * n), ax = sxv / sxx, ay = syv / sxx;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) f[y * n + x] -= m + ax * (x - (n - 1) / 2) + ay * (y - (n - 1) / 2);
  return f;
}

// An in-place radix-2 FFT of n complex values (re, im), n a power of 2; inverse when inv.
function fft(re, im, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}
function fft2(re, im, n, inv) {
  const rr = new Float64Array(n), ri = new Float64Array(n);
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < n; j++) { const i = pass ? j * n + k : k * n + j; rr[j] = re[i]; ri[j] = im[i]; }
      fft(rr, ri, inv);
      for (let j = 0; j < n; j++) { const i = pass ? j * n + k : k * n + j; re[i] = rr[j]; im[i] = ri[j]; }
    }
  }
}

// The autocorrelation of a zero-mean n x n field at lags -n/2 < dx, dy < n/2, normalised to 1 at lag 0 (each
// lag divided by the number of pixel pairs it has, so that large lags are not damped). acf(dx, dy) reads it.
export function autocorrelation(f, n) {
  const m = 2 * n, re = new Float64Array(m * m), im = new Float64Array(m * m);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) re[y * m + x] = f[y * n + x];
  fft2(re, im, m, false);
  for (let i = 0; i < re.length; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
  fft2(re, im, m, true);
  const c0 = re[0];
  return (dx, dy) => (c0 > 0 ? re[((dy + m) % m) * m + ((dx + m) % m)] / c0 * (n * n) / ((n - Math.abs(dx)) * (n - Math.abs(dy))) : 0);
}

// Square windows of side n laid over the region, cols x rows of them (as many as fit, at most 4 x 3).
function windows(R, n) {
  const cols = Math.min(4, Math.floor(R.w / n)), rows = Math.min(3, Math.floor(R.h / n)), out = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    out.push([Math.round(cols > 1 ? i * (R.w - n) / (cols - 1) : (R.w - n) / 2), Math.round(rows > 1 ? j * (R.h - n) / (rows - 1) : (R.h - n) / 2)]);
  }
  return out;
}
const pow2 = (v) => 2 ** Math.floor(Math.log2(v));

// The rebound of an autocorrelation: over every lag L up to `reach` px, how far acf(L) climbs back above the
// lowest value on the straight way from 0 to L. A field that repeats (rows, a lattice of cells) has its
// autocorrelation fall below zero between repeats and rise again at each repeat: a rebound near 1. Natural
// cloud, whose autocorrelation falls without coming back, gives a small one (the noise of the estimate).
export function rebound(acf, reach) {
  let best = 0;
  for (let dy = 0; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const L = Math.hypot(dx, dy);
      if (L < 3 || L > reach || (dy === 0 && dx < 0)) continue;
      const v = acf(dx, dy);
      if (v + 1 <= best) continue;   // v - lo is at most v + 1
      let lo = 1;
      for (let s = 1; s < L; s++) lo = Math.min(lo, acf(Math.round(dx * s / L), Math.round(dy * s / L)));
      best = Math.max(best, v - lo);
    }
  }
  return best;
}

// regularity: the largest rebound of the autocorrelation of the luma over windows of the region (windows of
// side opt.n px, default the largest power of 2 up to a third of the region's height, at most 128; lags up to
// half of it). The max over windows: a lattice in one part of the view is enough. Perspective changes the
// period across the picture, which is why each window is measured alone.
export function regularity(img, { region: box, n } = {}) {
  const R = region(img, box);
  n = n || Math.min(128, pow2(Math.min(R.w, R.h) / 1.5));
  let best = 0;
  for (const [x, y] of windows(R, n)) best = Math.max(best, rebound(autocorrelation(detrend(R, x, y, n), n), n / 2 - 1));
  return best;
}

// spectrumPeak: the sharpest peak of the power spectrum of the luma, over windows of the region (as
// regularity's, under a Hann window): the power of a frequency over the median of the frequencies about it
// (within `k` bins each way, default 4), the largest over the periods of `pmin` to `pmax` px (6 to 40) and over
// the windows. A pattern that repeats exactly (a tile of noise shown again and again) puts its power in single
// frequencies, tens of times over their neighbours'; natural cloud spreads it, and its largest is the chance
// of one periodogram (10 to 25). It needs several repeats in a window, and tells a tile that the rebound of
// the autocorrelation misses when the tile's content is irregular.
export function spectrumPeak(img, { region: box, n, pmin = 6, pmax = 40, k = 4 } = {}) {
  const R = region(img, box);
  n = n || Math.min(128, pow2(Math.min(R.w, R.h) / 1.5));
  const hann = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n));
  let best = 0;
  for (const [x, y] of windows(R, n)) {
    const f = detrend(R, x, y, n), re = new Float64Array(n * n), im = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) re[j * n + i] = f[j * n + i] * hann[i] * hann[j];
    fft2(re, im, n, false);
    const P = (u, v) => { const i = ((v + n) % n) * n + ((u + n) % n); return re[i] * re[i] + im[i] * im[i]; };
    const near = new Float64Array((2 * k + 1) ** 2);
    for (let v = 0; v <= n / pmin; v++) {
      for (let u = -Math.floor(n / pmin); u <= n / pmin; u++) {
        const r = Math.hypot(u, v);
        if (r < n / pmax || r > n / pmin || (v === 0 && u < 0)) continue;
        let c = 0;
        for (let b = -k; b <= k; b++) for (let a = -k; a <= k; a++) near[c++] = P(u + a, v + b);
        const med = median(near);
        if (med > 0) best = Math.max(best, P(u, v) / med);
      }
    }
  }
  return best;
}

// Rolls in a window, from its autocorrelation along each of 36 directions:
//  - even: the autocorrelation at its first peak after its first trough (the largest within three times the
//    trough's lag; less the trough where that is over 0), along the direction where this is largest: across the
//    rolls, how well a roll's neighbour, one distance on, repeats it. Rolls packed side by side at one distance
//    near 1; with their distances spread by a share c about exp(-2 pi^2 c^2) of that (0.8 at 0.1, 0.45 at 0.2,
//    0.17 at 0.3); long lumps that begin and end anywhere, with no distance of their own, near 0.
//  - long: how far the autocorrelation stays over 0.3 at right angles to that direction (along the rolls), over
//    how far along it. Without a peak, the direction is the one where the autocorrelation falls fastest. Round
//    cells about 1; rolls, and noise drawn out one way, 3 and more.
//  - period: the lag of the peak, px (0 if there is none).
function rollsIn(acf, n) {
  const reach = n / 2 - 1;
  // (The autocorrelation between whole lags.)
  const at2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    return acf(xi, yi) * (1 - fx) * (1 - fy) + acf(xi + 1, yi) * fx * (1 - fy) + acf(xi, yi + 1) * (1 - fx) * fy + acf(xi + 1, yi + 1) * fx * fy;
  };
  const dirs = Array.from({ length: 36 }, (_, k) => {
    const a = k * Math.PI / 36, g = (s) => at2(s * Math.cos(a), s * Math.sin(a));
    let falls = reach;
    for (let s = 0.5; s <= reach; s += 0.5) if (g(s) < 0.3) { falls = s; break; }
    let s = Math.ceil(falls);
    while (s < reach && g(s + 1) < g(s)) s++;
    const trough = s;
    let peak = s;
    for (let t = s + 1; t <= Math.min(reach, 3 * trough); t++) if (g(t) > g(peak)) peak = t;
    // (A peak at the end of the reach is the way up to one further on, not a peak.)
    const even = peak > trough && peak < Math.min(reach, 3 * trough) ? Math.max(0, g(peak) - Math.max(g(trough), 0)) : 0;
    return { falls, even, period: even > 0 ? peak : 0 };
  });
  let across = 0;
  for (let k = 1; k < 36; k++) {
    const d = dirs[k], b = dirs[across];
    if (d.even > b.even || (d.even === b.even && d.falls < b.falls)) across = k;
  }
  return { long: dirs[(across + 18) % 36].falls / dirs[across].falls, even: dirs[across].even, period: dirs[across].period };
}
// rollEven, rollLong: over windows of the region (as regularity's), the mean of the upper quarter of the
// windows' values: a field of rolls in a quarter of the view is enough, and one window's chance is not.
function rolls(img, { region: box, n } = {}, of) {
  const R = region(img, box);
  n = n || Math.min(128, pow2(Math.min(R.w, R.h) / 1.5));
  const v = windows(R, n).map(([x, y]) => rollsIn(autocorrelation(detrend(R, x, y, n), n), n)[of]).sort((a, b) => b - a);
  return mean(v.slice(0, Math.max(1, Math.round(v.length / 4))));
}
export const rollEven = (img, opt = {}) => rolls(img, opt, 'even');
export const rollLong = (img, opt = {}) => rolls(img, opt, 'long');

// detailScale: the typical size of the detail, as a share of the picture's width: over windows of the region,
// the median of the lag (px) at which the radial mean of the autocorrelation first falls below 0.5, divided by
// the picture's width. Larger blobs, smoother clouds: larger.
export function detailScale(img, { region: box, n } = {}) {
  const R = region(img, box);
  n = n || Math.min(128, pow2(Math.min(R.w, R.h) / 1.5));
  const half = [];
  for (const [x, y] of windows(R, n)) {
    const acf = autocorrelation(detrend(R, x, y, n), n);
    let r = n / 2;
    for (let k = 1; k < n / 2; k++) {
      let s = 0, c = 0;
      for (let a = 0; a < 16; a++) { s += acf(Math.round(k * Math.cos(a * Math.PI / 8)), Math.round(k * Math.sin(a * Math.PI / 8))); c++; }
      if (s / c < 0.5) { r = k; break; }
    }
    half.push(r);
  }
  return median(half) / img.w;
}

// Connected components (4-neighbour) of a 0/1 mask of w x h: their areas in px (and each pixel's component, 1 on, in
// label if one is given).
export function blobs(mask, w, h, label = new Int32Array(w * h)) {
  const areas = [], stack = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || label[i]) continue;
    let area = 0;
    label[i] = areas.length + 1;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      area++;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && mask[q] && !label[q]) { label[q] = areas.length + 1; stack.push(q); }
      }
    }
    areas.push(area);
  }
  return areas;
}

// blobSize: the size of the clouds: the connected parts of the cloud mask (opt.cloudLuma, opt.cloudSat), the mean of
// their areas weighted by area (the size of the cloud a pixel of cloud belongs to), as a share of the region.
// Larger, merged heaps: larger. Meant for views down onto clouds over the sea, where the mask is clean.
export function blobSize(img, opt = {}) {
  const R = region(img, opt.region), a = blobs(cloudMask(R, opt), R.w, R.h);
  const s = a.reduce((x, v) => x + v, 0);
  return s ? a.reduce((x, v) => x + v * v, 0) / s / (R.w * R.h) : 0;
}

// blobRelief: the relief inside each cloud at its own scale, for views where blobSize says how large the clouds are
// but not whether a large one is lumpy or smooth. For each connected part of the cloud mask (as blobSize's) at least
// 32 px across (the root of its area, s), the luma band-passed between boxes of about s/64 and s/16 (the mean over a
// box of side 2k + 1, k = s/128 and s/32, at least 0 and 1), over its lit inside: its pixels at or over its median luma
// whose outer box lies in cloud; the root mean square of that, divided by the part's mean luma there. The parts' values
// weighted by area, times 100. A large heap made of round turrets with shaded clefts: high; a smooth large raft: low.
export function blobRelief(img, opt = {}) {
  const R = region(img, opt.region), { w, h, l } = R, m = cloudMask(R, opt), label = new Int32Array(w * h);
  const areas = blobs(m, w, h, label);
  const W = w + 1, I = new Float64Array(W * (h + 1)), C = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y + 1) * W + x + 1;
    I[q] = l[y * w + x] + I[q - W] + I[q - 1] - I[q - W - 1];
    C[q] = m[y * w + x] + C[q - W] + C[q - 1] - C[q - W - 1];
  }
  const box = (T, x, y, k) => {
    const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1), y0 = Math.max(0, y - k), y1 = Math.min(h, y + k + 1);
    return [T[y1 * W + x1] - T[y0 * W + x1] - T[y1 * W + x0] + T[y0 * W + x0], (x1 - x0) * (y1 - y0)];
  };
  // Each part's pixels, and its median luma.
  const px = areas.map(() => []);
  for (let i = 0; i < label.length; i++) if (label[i] && areas[label[i] - 1] >= 1024) px[label[i] - 1].push(i);
  let sum = 0, wsum = 0;
  areas.forEach((area, b) => {
    if (area < 1024) return;
    const s = Math.sqrt(area), k1 = Math.floor(s / 128), k2 = Math.max(Math.round(s / 32), k1 + 1);
    const med = median(px[b].map((i) => l[i]));
    let e = 0, lum = 0, n = 0;
    for (const i of px[b]) {
      if (l[i] < med) continue;
      const x = i % w, y = (i - x) / w, [c, cn] = box(C, x, y, k2);
      if (c < cn) continue;
      const [a1, n1] = box(I, x, y, k1), [a2, n2] = box(I, x, y, k2), v = a1 / n1 - a2 / n2;
      e += v * v;
      lum += l[i];
      n++;
    }
    if (n < 64) return;
    sum += area * Math.sqrt(e / n) / (lum / n);
    wsum += area;
  });
  return wsum ? 100 * sum / wsum : 0;
}

// The luma's local contrast: luma minus its box mean over (2k+1)^2 px, divided by the region's median luma.
function highPass(R, k) {
  const { w, h, l } = R, I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) I[(y + 1) * (w + 1) + x + 1] = l[y * w + x] + I[y * (w + 1) + x + 1] + I[(y + 1) * (w + 1) + x] - I[y * (w + 1) + x];
  const out = new Float32Array(w * h), m = Math.max(1, median(l));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1), y0 = Math.max(0, y - k), y1 = Math.min(h, y + k + 1);
    const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
    out[y * w + x] = (l[y * w + x] - s / ((x1 - x0) * (y1 - y0))) / m;
  }
  return out;
}

// Specks: the blobs of the region darker (opt.dark, default true) or brighter than their surroundings (the
// local contrast over a box of opt.k px, default 8, beyond opt.t, default 0.06), of at least 4 px. specksCv is
// the coefficient of variation of their areas: a field of equal specks gives a small one, natural detail of
// every size a large one. speckDensity is their count per 10 000 px of the region.
function specks(img, { region: box, k = 8, t = 0.06, dark = true } = {}) {
  const R = region(img, box), hp = highPass(R, k), m = new Uint8Array(hp.length);
  for (let i = 0; i < m.length; i++) m[i] = dark ? hp[i] < -t : hp[i] > t;
  return { areas: blobs(m, R.w, R.h).filter((a) => a >= 4), n: R.w * R.h };
}
export function specksCv(img, opt = {}) {
  const { areas } = specks(img, opt);
  if (areas.length < 5) return 9;
  const mu = mean(areas), sd = Math.sqrt(mean(areas.map((a) => (a - mu) ** 2)));
  return sd / mu;
}
export function speckDensity(img, opt = {}) {
  const { areas, n } = specks(img, opt);
  return areas.length / n * 1e4;
}

// grain: the root mean square of the luma's local contrast over a box of opt.k px (default 1: 3 x 3), as a
// percentage of the region's median luma: the finest detail, pixel to pixel. The noise that the mean over
// frames leaves (a pepper of single dark pixels in flight) gives most of it on a smooth cloud base; the base's
// own texture gives some 0.3 to 0.5 %.
export function grain(img, { region: box, k = 1 } = {}) {
  const hp = highPass(region(img, box), k);
  let s = 0;
  for (let i = 0; i < hp.length; i++) s += hp[i] * hp[i];
  return 100 * Math.sqrt(s / (hp.length || 1));
}

// pixelPairs: do alternate links between pixels carry more contrast?
// Compare mean absolute luma steps, so one extra column on a smooth
// ramp makes no difference. A step only every other pixel scores 2
// along that axis. Add the two scores to catch either direction.
export function pixelPairs(img, { region: box } = {}) {
  const { w, h, l } = region(img, box);
  function across(n, rows, dx, dy) {
    if (n < 3) return 0;
    const sum = [0, 0];
    for (let y = 0; y < rows; y++) {
      for (let x = 1, i = y * dy; x < n; x++, i += dx) sum[x % 2] += Math.abs(l[i + dx] - l[i]);
    }
    const a = sum[0] / Math.floor((n - 1) / 2), b = sum[1] / Math.floor(n / 2);
    return a + b ? 2 * Math.abs(a - b) / (a + b) : 0;
  }
  return across(w, h, 1, w) + across(h, w, w, 1);
}

// verticalWalls: the share of the strong edges of the region (gradient of the luma over the opt.p-th
// percentile, default 90, and at least 8 levels) that are near-vertical (within about 15 degrees) and lie in
// a vertical run of at least opt.run px (default 4 % of the picture's height). Walls and needles, which
// natural heaps seen from above have little of, give a large share.
export function verticalWalls(img, { region: box, p = 90, run } = {}) {
  const R = region(img, box), { w, h, l } = R;
  run = run || Math.max(6, Math.round(0.04 * img.h));
  const mag = new Float32Array(w * h), vert = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = l[i - w + 1] + 2 * l[i + 1] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - 1] - l[i + w - 1];
    const gy = l[i + w - 1] + 2 * l[i + w] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - w] - l[i - w + 1];
    mag[i] = Math.hypot(gx, gy) / 4;
    vert[i] = Math.abs(gx) > 3.7 * Math.abs(gy) ? 1 : 0;
  }
  const cut = Math.max(8, at(sorted(mag), p));
  const strong = new Uint8Array(w * h);
  let nStrong = 0;
  for (let i = 0; i < mag.length; i++) if (mag[i] >= cut) { strong[i] = 1; nStrong++; }
  // Vertical runs: a strong near-vertical edge pixel continues in the row below within one column.
  const len = new Int32Array(w * h);
  for (let y = h - 2; y >= 1; y--) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!(strong[i] && vert[i])) continue;
    let below = 0;
    for (const d of [-1, 0, 1]) { const j = i + w + d; if (strong[j] && vert[j]) below = Math.max(below, len[j]); }
    len[i] = below + 1;
  }
  // Mark the pixels of each run that reaches `run`, from its top down.
  let inWalls = 0;
  const mark = new Uint8Array(w * h);
  for (let i = 0; i < len.length; i++) {
    if (len[i] < run || mark[i]) continue;
    for (let j = i, k = len[i]; k > 0; k--) {
      if (!mark[j]) { mark[j] = 1; inWalls++; }
      let next = -1, best = 0;
      for (const d of [-1, 0, 1]) { const q = j + w + d; if (q < len.length && len[q] > best && len[q] === k - 1) { best = len[q]; next = q; } }
      if (next < 0) break;
      j = next;
    }
  }
  return nStrong ? inWalls / nStrong : 0;
}

// edgeRatio: the luma's horizontal gradient against its vertical one over the region (sum of |d/dx| over sum of
// |d/dy|, Sobel). Clouds seen obliquely are wider than tall and shaded from above: below 1. Walls, needles and
// columns shaded side by side (vertical stripes) raise it.
export function edgeRatio(img, { region: box } = {}) {
  const { w, h, l } = region(img, box);
  let sx = 0, sy = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    sx += Math.abs(l[i - w + 1] + 2 * l[i + 1] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - 1] - l[i + w - 1]);
    sy += Math.abs(l[i + w - 1] + 2 * l[i + w] + l[i + w + 1] - l[i - w - 1] - 2 * l[i - w] - l[i - w + 1]);
  }
  return sy ? sx / sy : 0;
}

// relief: the mean gradient of the luma inside the cloud mask (opt.cloudLuma, opt.cloudSat), at scales 1, 2 and 4 (the
// picture averaged over 1, 2 and 4 px squares), each divided by the mean luma of the mask, then averaged.
// Clouds with knobs, shade and folds: high; smooth plastic or flat cotton: low.
export function relief(img, opt = {}) {
  const R = region(img, opt.region), m = cloudMask(R, opt), res = [];
  for (const s of [1, 2, 4]) {
    const w = Math.floor(R.w / s), h = Math.floor(R.h / s), L = new Float32Array(w * h), M = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0, c = 0;
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const q = (y * s + j) * R.w + x * s + i; v += R.l[q]; c += m[q]; }
      L[y * w + x] = v / (s * s);
      M[y * w + x] = c === s * s ? 1 : 0;
    }
    let g = 0, lum = 0, n = 0;
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      if (!(M[i] && M[i + 1] && M[i + w])) continue;
      g += Math.hypot(L[i + 1] - L[i], L[i + w] - L[i]);
      lum += L[i];
      n++;
    }
    if (n) res.push(g / lum);
  }
  return res.length ? mean(res) : 0;
}

// lineDip: a thin dark line across the region: the region is cut into opt.cols vertical strips (default 8);
// for each row y, the dip of each strip's mean luma at rows y and y + 1 (the darker) below the rows on both
// sides (the lower of the medians of rows y - k .. y - 2 and y + 2 .. y + k, opt.k default 4), as a share of
// it; the measure is the largest over rows of the median over strips. A line of one or two rows across the
// width dips in every strip at the same row; the edge of a cloud is dark on one side only, and one cloud's
// dark seam is in one strip only. opt.tilt (rows down per pixel across, default 0): for a line that slopes, each
// column is read that many rows lower per pixel from the region's left (rows past the region's top or bottom read
// as its nearest row), so that a long sloping run still dips at one row in every strip. opt.bright: a thin light
// line instead (the rows y and y + 1, the lighter, over the lighter side), as of a coast drawn with a pale rim; a
// step from dark to light has none. opt.wander: each strip at its own row (the largest over its rows, then the
// median over strips), for a line that wanders, as a coast does; its strips are one column each unless opt.cols
// says otherwise.
export function lineDip(img, { region: box, cols, k = 4, tilt = 0, bright = false, wander = false } = {}) {
  const R = region(img, box);
  cols = Math.min(cols ?? (wander ? R.w : 8), R.w);
  const sw = Math.floor(R.w / cols);
  const rows = Array.from({ length: cols }, (_, c) => {
    const a = new Float32Array(R.h);
    for (let y = 0; y < R.h; y++) {
      let s = 0;
      for (let x = c * sw; x < (c + 1) * sw; x++) s += R.l[Math.min(Math.max(y + Math.round(tilt * x), 0), R.h - 1) * R.w + x];
      a[y] = s / sw;
    }
    return a;
  });
  const dip = (a, y) => {
    const up = [], down = [];
    for (let j = 2; j <= k; j++) { up.push(a[y - j]); down.push(a[y + j]); }
    if (bright) {
      const m = Math.max(median(up), median(down));
      return m > 1 ? (Math.max(a[y], a[y + 1]) - m) / m : 0;
    }
    const m = Math.min(median(up), median(down));
    return m > 1 ? (m - Math.min(a[y], a[y + 1])) / m : 0;
  };
  if (wander) {
    return median(rows.map((a) => {
      let b = 0;
      for (let y = k; y < R.h - k; y++) b = Math.max(b, dip(a, y));
      return b;
    }));
  }
  let best = 0;
  for (let y = k; y < R.h - k; y++) best = Math.max(best, median(rows.map((a) => dip(a, y))));
  return best;
}

// columnJump: a straight seam down the region: the mean luma of each column, and the largest step between
// neighbouring columns, in levels. A seam fixed in the world that a view crosses upright steps at one column; the
// edges of clouds, which wander, step a little in many.
export function columnJump(img, { region: box } = {}) {
  const R = region(img, box), c = new Float32Array(R.w);
  for (let x = 0; x < R.w; x++) { let s = 0; for (let y = 0; y < R.h; y++) s += R.l[y * R.w + x]; c[x] = s / R.h; }
  let best = 0;
  for (let x = 1; x < R.w; x++) best = Math.max(best, Math.abs(c[x] - c[x - 1]));
  return best;
}

// The points of light of a region (R, from region()): pixels at least t levels of luma above the mean of their
// surroundings ((2k+1)^2 px) and the brightest in their 5 x 5 px, each { x, y, over } (over: levels above that mean).
function lightPoints(R, k, t) {
  const { w, h, l } = R, I = new Float64Array((w + 1) * (h + 1)), out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) I[(y + 1) * (w + 1) + x + 1] = l[y * w + x] + I[y * (w + 1) + x + 1] + I[(y + 1) * (w + 1) + x] - I[y * (w + 1) + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = l[y * w + x];
    const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1), y0 = Math.max(0, y - k), y1 = Math.min(h, y + k + 1);
    const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
    const over = v - s / ((x1 - x0) * (y1 - y0));
    if (over < t) continue;
    let top = true;
    for (let dy = -2; dy <= 2 && top; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h && (l[yy * w + xx] > v || (l[yy * w + xx] === v && yy * w + xx < y * w + x))) { top = false; break; }
    }
    if (top) out.push({ x, y, over });
  }
  return out;
}

// stars: the points of light the region shows, per 10 000 px: pixels at least opt.t levels (default 12) of luma
// above the mean of their surroundings ((2k+1)^2 px, opt.k default 4), and the brightest in their 5 x 5 px. In
// levels as shown, not relative to the region: a star the screen shows 12 levels over a black sky is seen, one
// 3 levels over it is not.
// With opt.scale (a width in px, 1280 say), the picture is first brought to that width (binned, below), so that
// pictures drawn at different sizes are counted at the same angle per pixel. A point spread over more pixels
// can still fall below the threshold.
export function stars(img, { region: box, k = 4, t = 12, scale } = {}) {
  const R = region(scale ? binned(img, scale) : img, box);
  return lightPoints(R, k, t).length / (R.w * R.h) * 1e4;
}

// binned: average linear light (the page encodes it with power 2.2) over each output pixel, then return to
// levels as shown. A source pixel that straddles a boundary contributes on both sides, even when enlarging.
export function binned(img, scale) {
  if (img.w === scale) return img;
  const w = scale, h = Math.max(1, Math.round(img.h * scale / img.w));
  const rgb = new Uint8Array(w * h * 3), linear = Float64Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
  // Count the overlap in integer units. A source pixel spans w by h units, an output pixel img.w by img.h.
  const area = img.w * img.h, level = (sum) => Math.round(255 * (sum / area) ** (1 / 2.2));
  for (let y = 0; y < h; y++) {
    const y0 = y * img.h, y1 = y0 + img.h;
    for (let x = 0; x < w; x++) {
      const x0 = x * img.w, x1 = x0 + img.w;
      let r = 0, g = 0, b = 0;
      for (let sy = Math.floor(y0 / h); sy * h < y1; sy++) {
        const dy = Math.min(y1, (sy + 1) * h) - Math.max(y0, sy * h);
        for (let sx = Math.floor(x0 / w); sx * w < x1; sx++) {
          const dx = Math.min(x1, (sx + 1) * w) - Math.max(x0, sx * w);
          const s = (sy * img.w + sx) * 3, weight = dx * dy;
          r += linear[img.rgb[s]] * weight;
          g += linear[img.rgb[s + 1]] * weight;
          b += linear[img.rgb[s + 2]] * weight;
        }
      }
      const d = (y * w + x) * 3;
      rgb[d] = level(r);
      rgb[d + 1] = level(g);
      rgb[d + 2] = level(b);
    }
  }
  return { w, h, rgb };
}

// The light of the points of light of a region over their surroundings, each channel in linear light (the power
// 2.2 the page encodes with): for each point of lightPoints (k, t) whose height over its surroundings is at most
// tMax, the sum over the (2r+1)^2 px round it less the median of that square's rim times its area.
function pointLight(R, { k = 4, t = 12, tMax = Infinity, r = 2 } = {}) {
  const { w, h } = R, lin = (v) => (v / 255) ** 2.2, out = [];
  for (const p of lightPoints(R, k, t)) {
    if (p.over > tMax || p.x < r || p.y < r || p.x >= w - r || p.y >= h - r) continue;
    const sum = [0, 0, 0], rim = [[], [], []], ch = [R.r, R.g, R.b];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const i = (p.y + dy) * w + p.x + dx, edge = Math.abs(dx) === r || Math.abs(dy) === r;
      for (let c = 0; c < 3; c++) { const v = lin(ch[c][i]); sum[c] += v; if (edge) rim[c].push(v); }
    }
    const area = (2 * r + 1) ** 2;
    out.push(sum.map((v, c) => v - median(rim[c]) * area));
  }
  return out;
}

// starLight: the light of the stars a region shows, in linear light: the luminance of each point of light over
// its surroundings (pointLight: points at least t levels, default 6, over the mean of their (2k+1)^2 px, their
// light within r px, default 2), summed, per million px of the whole frame: the same stars drawn at another size
// give the same value. The picture is first brought to opt.scale px across (default 1280; binned), so that the
// points are found and summed at the same angle a pixel at every size.
export function starLight(img, { region: box, k = 4, t = 6, r = 2, scale = 1280 } = {}) {
  const B = binned(img, scale), R = region(B, box);
  const sum = pointLight(R, { k, t, r }).reduce((s, [a, b, c]) => s + 0.2126 * a + 0.7152 * b + 0.0722 * c, 0);
  return sum / (B.w * B.h) * 1e6;
}

// starColour: the colour of the light of the faint stars a region shows, in linear light: of the points of light
// between t (12) and tMax (40) levels over their surroundings (pointLight), their light summed by channel, blue over
// green (of: 'bg', default) or red over green ('rg'). Faint stars are colourless to the eye: near 1, 1 (the white
// balance of the night moves both by a few per cent); a blue cast gives b/g well over 1.
export function starColour(img, { region: box, k = 4, t = 12, tMax = 40, r = 1, of = 'bg', scale = 1280 } = {}) {
  const R = region(binned(img, scale), box);
  const s = pointLight(R, { k, t, tMax, r }).reduce((a, p) => a.map((v, c) => v + p[c]), [0, 0, 0]);
  return s[1] > 0 ? (of === 'rg' ? s[0] : s[2]) / s[1] : 0;
}

// In a pair of pictures of the same sky, how far did the bright points
// move? The median distance to the nearest peak in the other picture,
// in both directions. A few faint stars can come or go between scales.
export function starDrift(imgs, { region: box, k = 4, t = 20, n = 12 } = {}) {
  if (imgs.length !== 2 || imgs[0].w !== imgs[1].w || imgs[0].h !== imgs[1].h) {
    throw new Error('starDrift needs two pictures of the same size');
  }
  const peaks = (img) => lightPoints(region(img, box), k, t).sort((p, q) => q.over - p.over);
  const [a, b] = imgs.map(peaks);
  if (a.length < n || b.length < n) return Infinity;
  const offsets = (from, to) => from.slice(0, n).map((p) =>
    to.reduce((d, q) => Math.min(d, Math.hypot(q.x - p.x, q.y - p.y)), Infinity));
  return median([...offsets(a, b), ...offsets(b, a)]);
}

// starShape: the shape of the brightest points of light. For each of the opt.n (default 12) points of
// `stars` that stand furthest over their surroundings (opt.t default 30), in a window of (2r+1)^2 px (opt.r
// default 6): the luma over the median of the window's rim, where it is at least a quarter of the point's own;
// the ratio of the long axis of its second moments to the short one (each at least 0.08 px^2, about a
// pixel's). The median over the points: a point 1.1 to 1.4, a streak 2 and more. With of: 'radius', take
// the RMS distance from the light's centroid in pixels. This catches a soft spot even when it stays round.
export function starShape(img, { region: box, k = 4, t = 30, n = 12, r = 6, of = 'ratio' } = {}) {
  const R = region(img, box), { w, h, l } = R;
  const pts = lightPoints(R, k, t).filter((p) => p.x >= r && p.y >= r && p.x < w - r && p.y < h - r);
  pts.sort((a, b) => b.over - a.over);
  const values = [];
  for (const p of pts.slice(0, n)) {
    const rim = [];
    for (let d = -r; d <= r; d++) rim.push(l[(p.y - r) * w + p.x + d], l[(p.y + r) * w + p.x + d], l[(p.y + d) * w + p.x - r], l[(p.y + d) * w + p.x + r]);
    const bg = median(rim), peak = l[p.y * w + p.x] - bg;
    let s = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const v = l[(p.y + dy) * w + p.x + dx] - bg;
      if (v < 0.25 * peak) continue;
      s += v; sx += v * dx; sy += v * dy; sxx += v * dx * dx; syy += v * dy * dy; sxy += v * dx * dy;
    }
    const cx = sx / s, cy = sy / s, a = sxx / s - cx * cx, c = syy / s - cy * cy, b = sxy / s - cx * cy;
    const m = (a + c) / 2, q = Math.sqrt(((a - c) / 2) ** 2 + b * b);
    values.push(of === 'radius' ? Math.sqrt(Math.max(a + c, 0)) : Math.sqrt(Math.max(m + q, 1e-6) / Math.max(m - q, 0.08)));
  }
  return median(values);
}

// texture: the contrast of detail some 5 to 50 px across, against the light round about: the luma, cleared of
// single bright points (a median of 3 x 3, so that stars do not count), is averaged over boxes of 2 k1 + 1 and
// 2 k2 + 1 px (opt.k1 default 2, opt.k2 default 24); the measure is the RMS of their difference over the mean of the
// larger, away from the region's edge (k2). Streaks of cirrus against the sky: some 0.02 to 0.1; an even veil or a
// clear sky: under 0.01.
function boxMean(L, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { s += L[y * w + i]; n++; }
    t[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) { s += t[j * w + x]; n++; }
    o[y * w + x] = s / n;
  }
  return o;
}
export function texture(img, { region: box, k1 = 2, k2 = 24, m = 2 } = {}) {
  const R = region(img, box), { w, h } = R, M = new Float32Array(w * h), v = new Float32Array((2 * m + 1) ** 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0;
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) v[n++] = R.l[Math.min(h - 1, Math.max(0, y + j)) * w + Math.min(w - 1, Math.max(0, x + i))];
    M[y * w + x] = v.sort()[n >> 1];
  }
  const a = boxMean(M, w, h, k1), b = boxMean(M, w, h, k2);
  let s = 0, sb = 0, n = 0;
  for (let y = k2; y < h - k2; y++) for (let x = k2; x < w - k2; x++) { const i = y * w + x, d = a[i] - b[i]; s += d * d; sb += b[i]; n++; }
  return n ? Math.sqrt(s / n) / Math.max(sb / n, 1) : 0;
}

// patchStops: the contrast of light and dark patches across the region, in stops. The region in a grid of
// opt.nx by opt.ny blocks (24 by 14); each block's mean luminance (linear, from the sRGB levels); blocks with a
// pixel of luma opt.top (250) or more are left out (the sun's disc and its glare). The 95th less the 5th
// percentile of log2 of the blocks. With opt.flat, less the plane that fits them best: a smooth gradient across
// the frame (towards the horizon, away from the sun) does not count, only patches.
export function patchStops(img, { region: box, nx = 24, ny = 14, top = 250, flat = false } = {}) {
  const R = region(img, box), lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const pts = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x0 = Math.floor(i * R.w / nx), x1 = Math.floor((i + 1) * R.w / nx), y0 = Math.floor(j * R.h / ny), y1 = Math.floor((j + 1) * R.h / ny);
      let s = 0, n = 0, hi = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const k = y * R.w + x;
        s += 0.2126 * lin(R.r[k]) + 0.7152 * lin(R.g[k]) + 0.0722 * lin(R.b[k]); n++;
        hi = Math.max(hi, R.l[k]);
      }
      if (n && hi < top) pts.push([i, j, Math.log2(Math.max(s / n, 1e-5))]);
    }
  }
  if (pts.length < 8) return 0;
  let v = pts.map((q) => q[2]);
  if (flat) {
    // (Least squares of v = a x + b y + c: the normal equations, by Cramer's rule.)
    let sxx = 0, sxy = 0, sx = 0, syy = 0, sy = 0, sxv = 0, syv = 0, sv = 0;
    for (const [x, y, w] of pts) { sxx += x * x; sxy += x * y; sx += x; syy += y * y; sy += y; sxv += x * w; syv += y * w; sv += w; }
    const n = pts.length, det3 = (a, b, c, d, e, f, g, h, i) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    const D = det3(sxx, sxy, sx, sxy, syy, sy, sx, sy, n);
    if (Math.abs(D) > 1e-9) {
      const a = det3(sxv, sxy, sx, syv, syy, sy, sv, sy, n) / D, b = det3(sxx, sxv, sx, sxy, syv, sy, sx, sv, n) / D, c = det3(sxx, sxy, sxv, sxy, syy, syv, sx, sy, sv) / D;
      v = pts.map(([x, y, w]) => w - (a * x + b * y + c));
    }
  }
  const s = sorted(v);
  return at(s, 95) - at(s, 5);
}

// fringe: foam beside the white of the whitecaps, not white itself: the pixels within k px (default 10) of a
// white one (luma at least `white`, default 235) that are brighter than their surroundings (their luma over its
// mean over 33 x 33 px by more than t, default 25) without being white, per white pixel. Whitecaps drawn as flat
// white blobs on dark water have few (0.45 at 15 m/s from 0.3 km on main at #141); with trails of foam
// torn into streaks behind them, more (0.65).
export function fringe(img, { region: box, k = 10, t = 25, white = 235 } = {}) {
  const R = region(img, box), { w, h, l } = R, m = boxMean(l, w, h, 16);
  const W = new Uint8Array(w * h), row = new Uint8Array(w * h);
  let nw = 0;
  for (let i = 0; i < W.length; i++) { W[i] = l[i] >= white ? 1 : 0; nw += W[i]; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let any = 0;
    for (let i = Math.max(0, x - k); i <= Math.min(w - 1, x + k) && !any; i++) any = W[y * w + i];
    row[y * w + x] = any;
  }
  let part = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (W[i] || l[i] - m[i] <= t) continue;
    let near = 0;
    for (let j = Math.max(0, y - k); j <= Math.min(h - 1, y + k) && !near; j++) near = row[j * w + x];
    part += near;
  }
  return part / Math.max(nw, 1);
}

// fray: how ragged the outline of the bright forms is. The mask of the pixels at least opt.t over the region's
// median luma (default: a third of the way from the median to the 98th percentile) has an outline; so has the mask
// of the luma averaged over boxes of 2 opt.k + 1 px (k default 6) at the same level. The measure is the length of
// the first outline (the steps between a pixel in the mask and a neighbour out of it) over the second's, away from
// the region's edge (k). A patch that ends on one smooth curve: about 1; an edge frayed into filaments with gaps
// between them: 2 and more.
export function fray(img, { region: box, k = 6, t } = {}) {
  const R = region(img, box), { w, h } = R, s = sorted(R.l), med = at(s, 50);
  const level = med + (t ?? (at(s, 98) - med) / 3), B = boxMean(R.l, w, h, k);
  const outline = (L) => {
    let n = 0;
    for (let y = k; y < h - k - 1; y++) for (let x = k; x < w - k - 1; x++) {
      const i = y * w + x, v = L[i] >= level;
      if (v !== (L[i + 1] >= level)) n++;
      if (v !== (L[i + w] >= level)) n++;
    }
    return n;
  };
  const smooth = outline(B);
  return smooth ? outline(R.l) / smooth : 0;
}

// Whole silhouettes against a bright sky. A crop can cut one cloud into
// several pieces, so leave out anything touching the edge. Ignore specks.
export function darkPieces(img, { region: box, t = 110, area = 25 } = {}) {
  const { w, h, l } = region(img, box), labels = new Int32Array(w * h);
  const sizes = blobs(Uint8Array.from(l, (y) => y <= t), w, h, labels);
  const cut = new Set();
  for (let x = 0; x < w; x++) {
    cut.add(labels[x]);
    cut.add(labels[(h - 1) * w + x]);
  }
  for (let y = 0; y < h; y++) {
    cut.add(labels[y * w]);
    cut.add(labels[(y + 1) * w - 1]);
  }
  return sizes.filter((size, i) => size >= area && !cut.has(i + 1)).length;
}

// outlineWidth: how wide the outlines are, in px. Round each pixel, over a box of 2 opt.k + 1 px (k default 12), the
// darkest and the brightest luma stand for the two sides of an outline, where they differ by at least opt.t levels
// (default 50). The measure is the area of the pixels between a quarter and three quarters of the way from the one to
// the other, over the length of the half-way line (the steps between a pixel over it and a neighbour under it). A hard
// edge drawn with one pixel of anti-aliasing: about 1 and less; a cumulus from a few km in a photograph 1280 px wide:
// 3.6 to 3.8. Folds and shadows with that much contrast count too.
export function outlineWidth(img, { region: box, k = 12, t = 50 } = {}) {
  const { w, h, l } = region(img, box);
  // (The box's extreme, along the rows and then along the columns; sign 1 for the largest, -1 for the smallest.)
  const extreme = (src, sign) => {
    const run = (from, n, rows, dx, dy) => {
      const to = new Float32Array(w * h);
      for (let y = 0; y < rows; y++) for (let x = 0; x < n; x++) {
        let m = -Infinity;
        for (let j = Math.max(0, x - k); j <= Math.min(n - 1, x + k); j++) m = Math.max(m, from[y * dy + j * dx]);
        to[y * dy + x * dx] = m;
      }
      return to;
    };
    return run(run(Float32Array.from(src, (v) => sign * v), w, h, 1, w), h, w, w, 1).map((v) => sign * v);
  };
  const hi = extreme(l, 1), lo = extreme(l, -1), at = (i) => (l[i] - lo[i]) / Math.max(hi[i] - lo[i], 1);
  let area = 0, length = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, f = at(i);
    if (hi[i] - lo[i] < t) continue;
    if (f > 0.25 && f < 0.75) area++;
    if (x && (f >= 0.5) !== (at(i - 1) >= 0.5)) length++;
    if (y && (f >= 0.5) !== (at(i - w) >= 0.5)) length++;
  }
  return length ? area / length : 0;
}

// Foam on a sea, for the measures below: each pixel's luminance (linear: the levels undone with the power 2.2
// the page encodes with) over the water's, the median of its row and of the 8 rows either side of it (the water
// pales with distance, row by row). For views without the sun's glitter, whose sparkles would count as foam.
function foamRatio(img, box) {
  const R = region(img, box), { w, h } = R, ratio = new Float32Array(w * h), rows = new Float32Array(h), lin = (v) => (v / 255) ** 2.2;
  for (let i = 0; i < ratio.length; i++) ratio[i] = luma(lin(R.r[i]), lin(R.g[i]), lin(R.b[i]));
  for (let y = 0; y < h; y++) rows[y] = median(ratio.subarray(y * w, (y + 1) * w));
  for (let y = 0; y < h; y++) {
    const level = Math.max(median(rows.subarray(Math.max(0, y - 8), Math.min(h, y + 9))), 1e-5);
    for (let x = 0; x < w; x++) ratio[y * w + x] /= level;
  }
  return { R, w, h, ratio };
}
// Four-connected pieces above a threshold, with the long and short
// axes of the second moments and the number of rows each piece spans.
function piecesAbove({ w, h, ratio }, k, ceiling = Infinity) {
  if (ceiling < Infinity) for (let i = 0; i < ratio.length; i++) if (ratio[i] > ceiling) ratio[i] = 0;
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || !(ratio[i] > k)) continue;
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, top = h, bottom = -1;
    seen[i] = 1; stack.push(i);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !seen[q] && ratio[q] > k) { seen[q] = 1; stack.push(q); }
      }
    }
    const cxx = sxx / n - (sx / n) ** 2 + 1 / 12, cyy = syy / n - (sy / n) ** 2 + 1 / 12, cxy = sxy / n - sx * sy / (n * n);
    const t = (cxx + cyy) / 2, d = Math.sqrt(Math.max((cxx - cyy) ** 2 / 4 + cxy * cxy, 0));
    out.push({ area: n, rows: bottom - top + 1, long: Math.sqrt((t + d) / Math.max(t - d, 1e-6)), way: 0.5 * Math.atan2(2 * cxy, cxx - cyy) });
  }
  return out;
}

// Count distinct blue channels that span this downward view. Tuned
// to the clear daylight river case. A bridge can split a channel.
export function waterChannels(img, { region: box } = {}) {
  const { r, g, b, w, h } = region(img, box);
  const ratio = r.map((red, i) => Number(b[i] - red > 28 && red < 121 && b[i] - g[i] > 5));
  return piecesAbove({ w, h, ratio }, 0).filter(p => p.rows === h).length;
}

// foamCover: the share of the region, in %, whose luminance is over opt.k (default 2.2) times the water's: the
// whitecaps' cover as a photograph is read for it (Monahan and O'Muircheartaigh, 1980: 0.98 % at 10 m/s, 1.86 %
// at 12, 4.1 % at 15).
export function foamCover(img, { region: box, k = 2.2 } = {}) {
  const { ratio } = foamRatio(img, box);
  let n = 0;
  for (let i = 0; i < ratio.length; i++) if (ratio[i] > k) n++;
  return 100 * n / ratio.length;
}

// foamLight: the foam's light over the region, in % of the water's: the mean of the luminance over the water's,
// less 1, of the pixels over opt.k (default 1.6) times the water (so that the waves' own relief does not count),
// spread over the whole region. Unlike foamCover it does not depend on how finely the foam is divided: a breaker
// spread over four pixels at a quarter of its light counts once.
export function foamLight(img, { region: box, k = 1.6 } = {}) {
  const { ratio } = foamRatio(img, box);
  let s = 0;
  for (let i = 0; i < ratio.length; i++) if (ratio[i] > k) s += ratio[i] - 1;
  return 100 * s / ratio.length;
}

// foamRepeat: foam that stands again one tile on: the correlation of the foam (the pixels over opt.k times the
// water, default 4) with itself moved opt.shift px along the rows. A sea whose breakers are drawn from a map that
// repeats, seen straight down with the rows along the map: 0.27 at a shift of one tile (the first state of the
// breakers on the crests, #169); foam that does not repeat: within some 0.05 of 0.
export function foamRepeat(img, { region: box, k = 4, shift } = {}) {
  const { w, h, ratio } = foamRatio(img, box);
  if (!(shift > 0 && shift < w)) return 0;
  let n = 0, both = 0, all = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = ratio[y * w + x] > k;
    if (a) all++;
    if (x + shift < w) { n++; if (a && ratio[y * w + x + shift] > k) both++; }
  }
  const m = all / (w * h);
  return m > 0 && m < 1 && n ? (both / n - m * m) / (m - m * m) : 0;
}

// foamBig: the size of the breakers that hold most of the foam: of the white pieces (over opt.k times the water,
// default 1.6, of opt.min px or more, default 4), the area, in px, that half of the foam lies in pieces larger
// than (the median weighted by area). Straight down from 0.3 km a pixel is 0.5 m.
export function foamBig(img, { region: box, k = 1.6, min = 4 } = {}) {
  const a = piecesAbove(foamRatio(img, box), k).map((p) => p.area).filter((v) => v >= min).sort((x, y) => x - y);
  const total = a.reduce((s, v) => s + v, 0);
  let run = 0;
  for (const v of a) { run += v; if (run >= total / 2) return v; }
  return 0;
}

// foamWays: how far the white pieces point one way: of the pieces of opt.min px or more (default 12) that are
// drawn out (long axis over short at least opt.long, default 1.5), the length of the mean of their directions
// (as unit vectors at twice the angle: a piece has no head and no tail). All one way: 1; every way: near 0.
// With fewer than 8 such pieces: 0.
export function foamWays(img, { region: box, k = 1.6, min = 12, long = 1.5 } = {}) {
  const p = piecesAbove(foamRatio(img, box), k).filter((q) => q.area >= min && q.long >= long);
  if (p.length < 8) return 0;
  return Math.hypot(mean(p.map((q) => Math.cos(2 * q.way))), mean(p.map((q) => Math.sin(2 * q.way))));
}

// foamWind: the alignment of those axes with the wind in the image (degrees clockwise from the right).
// Along the wind scores 1, across it -1. Isolate faint streaks by omitting pixels above ceiling times the water.
export function foamWind(img, { region: box, wind, k = 1.6, ceiling, area = 12, long = 1.5 } = {}) {
  const p = piecesAbove(foamRatio(img, box), k, ceiling).filter((q) => q.area >= area && q.long >= long);
  if (p.length < 8) return 0;
  const angle = wind * Math.PI / 180;
  return mean(p.map((q) => Math.cos(2 * (q.way - angle))));
}

// foamLong: how drawn out the white pieces are: the median of the long axis over the short one, of the pieces of
// opt.min px or more (default 12).
export function foamLong(img, { region: box, k = 1.6, min = 12 } = {}) {
  return median(piecesAbove(foamRatio(img, box), k).filter((q) => q.area >= min).map((q) => q.long));
}

// tileRepeat: a picture that shows the same tile again one tile on: the largest correlation of the luma (over the
// region) with itself moved by r px, r from opt.r[0] to opt.r[1] (every 6 px), over all directions (every 3
// degrees). Straight down from 400 km, the weather map of 256 km is some 384 px of a still 720 px high: 0.61 with
// cloud 0.9 at 5472698 (the map repeating in a grid); weather that does not repeat, about 0.2.
export function tileRepeat(img, { region: box, r = [330, 440] } = {}) {
  const R = region(img, box), { w, h, l } = R;
  let best = -1;
  for (let deg = 0; deg < 180; deg += 3) {
    for (let d = r[0]; d <= r[1]; d += 6) {
      const dx = Math.round(d * Math.cos(deg * Math.PI / 180)), dy = Math.round(d * Math.sin(deg * Math.PI / 180));
      if (Math.abs(dx) >= w - 50 || dy >= h - 50) continue;
      let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let y = 0; y + dy < h; y += 2) {
        for (let x = Math.max(0, -dx); x < w && x + dx < w; x += 2) {
          const a = l[y * w + x], b = l[(y + dy) * w + x + dx];
          n++; sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
        }
      }
      const va = saa - sa * sa / n, vb = sbb - sb * sb / n;
      if (n > 1000 && va > 0 && vb > 0) best = Math.max(best, (sab - sa * sb / n) / Math.sqrt(va * vb));
    }
  }
  return best;
}

// straightRun: a cut along a straight line, at any angle: the longest run, in px, of strong edges (the luma's
// gradient over its `pct`-th percentile, after a blur of about 1 px) that lie on one straight line (within a px)
// and run along it (their gradient within `tol` degrees of the line's normal), with gaps of at most `gap` px;
// the longest over the lines, every `step` degrees. The edges of natural cloud bend within some 50 px; a field cut
// along a line (two cells' records meeting without their blend) keeps a straight edge further.
export function straightRun(img, { region: box, pct = 80, tol = 8, gap = 3, step = 2 } = {}) {
  const R = region(img, box), { w, h } = R;
  // A blur of [1 4 6 4 1] / 16 each way.
  const blur = (src) => {
    const k = [1, 4, 6, 4, 1], a = new Float32Array(w * h), b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = -2; j <= 2; j++) s += k[j + 2] * src[y * w + Math.min(w - 1, Math.max(0, x + j))];
      a[y * w + x] = s / 16;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = -2; j <= 2; j++) s += k[j + 2] * a[Math.min(h - 1, Math.max(0, y + j)) * w + x];
      b[y * w + x] = s / 16;
    }
    return b;
  };
  const l = blur(R.l), gx = new Float32Array(w * h), gy = new Float32Array(w * h), g = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = (dx, dy) => l[(y + dy) * w + x + dx];
    const i = y * w + x;
    gx[i] = p(1, -1) + 2 * p(1, 0) + p(1, 1) - p(-1, -1) - 2 * p(-1, 0) - p(-1, 1);
    gy[i] = p(-1, 1) + 2 * p(0, 1) + p(1, 1) - p(-1, -1) - 2 * p(0, -1) - p(1, -1);
    g[i] = Math.hypot(gx[i], gy[i]);
  }
  const cut = at(sorted(g), pct);
  const xs = [], ys = [], an = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (g[i] > cut) { xs.push(x); ys.push(y); an.push(((Math.atan2(gy[i], gx[i]) % Math.PI) + Math.PI) % Math.PI); }
  }
  let best = 0;
  const half = tol * Math.PI / 180;
  for (let deg = 0; deg < 180; deg += step) {
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    // Along the line (u) for each row across it (v): the edges of this way.
    const rows = new Map();
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(((an[i] - t + 1.5 * Math.PI) % Math.PI) - Math.PI / 2);
      if (d >= half) continue;
      const v = Math.round(xs[i] * c + ys[i] * s), u = Math.round(-xs[i] * s + ys[i] * c);
      if (!rows.has(v)) rows.set(v, []);
      rows.get(v).push(u);
    }
    // (A row and the next together: a bend of a px.)
    for (const [v, a] of rows) {
      const us = Int32Array.from(a.concat(rows.get(v + 1) || [])).sort();
      let first = us[0];
      for (let k = 1; k <= us.length; k++) {
        if (k === us.length || us[k] - us[k - 1] > gap + 1) {
          best = Math.max(best, us[k - 1] - first + 1);
          if (k < us.length) first = us[k];
        }
      }
    }
  }
  return best;
}

export const MEASURES = { waterChannels, darkPieces, blobRelief, tileRepeat, straightRun, fray, outlineWidth, foamCover, foamLight, foamRepeat, foamBig, foamWays, foamWind, foamLong, edgeBow, lumaPct, brightColour, meanColour, cover, coverRise, coverFall, exposureStep, balanceStep, lumaRise, flatPlate, clumping, regularity, spectrumPeak, detailScale, specksCv, speckDensity, grain, pixelPairs, verticalWalls, edgeRatio, relief, blobSize, lineDip, columnJump, patchStops, stars, starLight, starColour, starDrift, starShape, texture, fringe, rollEven, rollLong };
