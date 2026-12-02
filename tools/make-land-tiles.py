#!/usr/bin/env python3
"""Builds land/, the tiles of the land's colour and mask that the page reads with ?land=1.

Source: NASA's Blue Marble: Next Generation, the base map without relief or
bathymetry, August 2004, at full resolution (500 m a pixel at the equator,
240 a degree): eight JPEGs of 21600 x 21600, world.200408.3x21600x21600.X.jpg
with X in A1 B1 C1 D1 (90 N to the equator, from 180 W eastwards, 90 degrees
each) and A2 B2 C2 D2 (the equator to 90 S), from
https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/.
The coast is told with Natural Earth's land and lakes at 1:10 million
(ne_10m_land.zip and ne_10m_lakes.zip, public domain) from
https://www.naturalearthdata.com/downloads/10m-physical-vectors/.
See THIRD_PARTY_NOTICES.md for the terms of both.

    python3 tools/make-land-tiles.py SRC_DIR WORK_DIR OUT_DIR --land ne_10m_land.zip --lakes ne_10m_lakes.zip
        [--q 90] [--part K/N] [--finish] [--within IX0,IY0,IX1,IY1 ...]

Three levels, each cut into square tiles of C texels plus a border of G
texels on each side (the neighbours' texels, so that filtering, mipmaps and
anisotropy read across a tile's edge as across no edge):
- level 0: 12 texels a degree (9.3 km), tiles of 90 degrees: 4 x 2;
- level 1: 60 texels a degree (1.9 km), tiles of 18 degrees: 20 x 10;
- level 2: 240 texels a degree (0.46 km, the source's), tiles of 4.5
  degrees: 80 x 40.
A tile is ix_iy.webp in OUT_DIR/qQ/L/, ix from 180 W eastwards, iy from the
north pole southwards. A tile without any land (its border included) is not
written: tiles.json lists the tiles with land of each level.

What it does, region by region (a tile of level 1 with a margin of 4 G
source pixels):
- Water by the colour: within WATER_D levels of the open sea's flat colour
  (2, 5, 20); or dark (all channels under LAKE_MAX); or a dark blue (red
  and green at most DARK, blue no less than they less one); or a blue-grey
  no brighter than BLUE[2] (blue BLUE[0] over red and BLUE[1] over green).
  The map paints turbid and green water as it looks (the Amazon's mouth,
  the Rio de la Plata, the Bohai Sea, the head of the Bay of Bengal, many
  lakes): the colour alone counts it as land.
- Land: what the colour counts as land, within NEAR pixels of Natural
  Earth's land (its lakes taken out), or ice (every channel at least ICE:
  the ice shelves, which Natural Earth's land leaves out). Near the coast
  the colour decides, as Natural Earth's coast is a few pixels off the
  map's (one at clear coasts); further out at sea and in Natural Earth's
  lakes, what looks like land is water. Natural Earth is drawn into the
  source pixels at 3 x 3 cells each, once, into WORK_DIR (NAME.ne.npy).
  Without --land the colour alone decides (as before).
- Level 2: the colour where the land is, more than CORE pixels from the
  water; the rest filled from the land further in (push_pull), so that the
  filter mixes land with land along a coast. Alpha: the land mask blurred
  by a Gaussian of BLUR texels.
- Level 1: the 4 x 4 mean of level 2's filled colour and of the binary
  land mask (so alpha is the share of land of the texel).
- Level 0 (--finish, after all parts): the 5 x 5 mean of level 1's colour
  and share, filled again where a whole region was sea.
- WebP, lossy at quality Q for the colour, the alpha lossless.
- --part K/N does the level-1 columns ix with ix % N == K (to run in
  parallel); --finish then makes level 0, tiles.json and stats.json (bytes,
  and the PSNR of the colour over the land against the source).
- --within limits level 2 in tiles.json to rectangles of tiles (inclusive):
  the page then knows level 2 only there, and only those tiles need to be
  published.

Needs Pillow and NumPy; some 1.9 GB of disk a source tile in WORK_DIR (the
JPEGs decoded once, Natural Earth drawn once) and about 2 GB of memory a
process (3.3 GB while Natural Earth is drawn).
"""
import argparse
import io
import json
import os
import struct
import sys
import zipfile

import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None

SEA = np.array([2, 5, 20])
WATER_D = 18          # levels: the JPEG's halo round the flat sea
LAKE_MAX = 12         # levels: lakes and the darkest coastal water
DARK = 16             # levels: dark blue coastal water
BLUE = (10, 2, 70)    # blue-grey water (fjords): blue over red, over green, at most this bright
CORE = 2              # source pixels
BLUR = 0.7            # texels, level 2's mask
C, G = 1080, 16       # a tile's texels, and its border's on each side
S = C + 2 * G
LEVELS = [(90.0, 12), (18.0, 60), (4.5, 240)]   # degrees a tile, texels a degree
SRC = 21600           # a source tile's side
M = 4 * G             # a region's margin in source pixels (level 1's border)
R = 4 * C + 2 * M     # a region's side in source pixels
NAMES = ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'D2']


def raw(src_dir, work, name):
    """The source tile as an (SRC, SRC, 3) uint8 array, decoded once into WORK."""
    path = os.path.join(work, name + '.npy')
    if not os.path.exists(path):
        im = Image.open(os.path.join(src_dir, f'world.200408.3x21600x21600.{name}.jpg'))
        im.load()
        mm = np.lib.format.open_memmap(path + '.part', mode='w+', dtype=np.uint8, shape=(SRC, SRC, 3))
        for y in range(0, SRC, 540):
            mm[y:y + 540] = np.asarray(im.crop((0, y, SRC, y + 540)).convert('RGB'))
        mm.flush()
        del mm, im
        os.replace(path + '.part', path)
    return np.load(path, mmap_mode='r')


# The coast: Natural Earth's land and lakes at 1:10 million (public domain), drawn at 3 x 3 cells a source pixel.
NEAR = 3              # source pixels: how far from Natural Earth's land the colour still decides
ICE = 170             # levels: ice (every channel at least this) is land wherever it is (ice shelves)


def shp_rings(path):
    """The rings of the polygons of a shapefile (.shp, or a .zip that holds one): [(points (n, 2) of lon and lat,
    +1 for a clockwise (outer) ring, -1 for a hole)]."""
    if path.endswith('.zip'):
        z = zipfile.ZipFile(path)
        b = z.read([n for n in z.namelist() if n.endswith('.shp')][0])
    else:
        b = open(path, 'rb').read()
    rings, at = [], 100
    while at + 8 <= len(b):
        length = struct.unpack('>i', b[at + 4:at + 8])[0]
        rec = b[at + 8:at + 8 + 2 * length]
        at += 8 + 2 * length
        if struct.unpack('<i', rec[:4])[0] != 5:
            continue
        nparts, npts = struct.unpack('<ii', rec[36:44])
        parts = list(struct.unpack(f'<{nparts}i', rec[44:44 + 4 * nparts])) + [npts]
        pts = np.frombuffer(rec[44 + 4 * nparts:44 + 4 * nparts + 16 * npts], '<f8').reshape(npts, 2)
        for i in range(nparts):
            q = pts[parts[i]:parts[i + 1]]
            area = np.sum(q[:-1, 0] * q[1:, 1] - q[1:, 0] * q[:-1, 1])
            rings.append((q, 1 if area < 0 else -1))
    return rings


def winding(rings, y0, h, per, width, acc):
    """Adds each ring's sign to the cells of rows y0 .. y0 + h (1/per degree each, from 90 N and 180 W) inside it:
    the land's rings give 1 on land, 0 in its holes."""
    for q, sign in rings:
        y = (90 - q[:, 1]) * per - y0
        if y.max() < 0 or y.min() > h:
            continue
        x = (q[:, 0] + 180) * per
        x0, x1 = max(int(np.floor(x.min())), 0), min(int(np.ceil(x.max())) + 1, width)
        if x1 <= x0:
            continue
        im = Image.new('1', (x1 - x0, h), 0)
        # PIL fills from the vertices' floors to their floors, both ends in: a cell is in when its centre is, give or
        # take half a cell at an edge (75 m at 720 cells a degree).
        ImageDraw.Draw(im).polygon(list(zip(x - x0, y)), fill=1)
        acc[:, x0:x1] += sign * np.asarray(im, np.int8)


def ne_cache(land, lakes, work, src=SRC, band=540):
    """For each source pixel, how many of its 3 x 3 cells are Natural Earth's land and not in its lakes (0 to 9),
    as NAME.ne.npy in WORK, one array a source tile; made once."""
    paths = {name: os.path.join(work, f'{name}.ne.npy') for name in NAMES}
    if not all(os.path.exists(p) for p in paths.values()):
        rings = shp_rings(land) + [(q, -sign) for q, sign in shp_rings(lakes)]
        per, width = 3 * src / 90, 3 * 4 * src
        mm = {name: np.lib.format.open_memmap(p + '.part', mode='w+', dtype=np.uint8, shape=(src, src))
              for name, p in paths.items()}
        for y in range(0, 2 * src, band):
            acc = np.zeros((3 * band, width), np.int8)
            winding(rings, 3 * y, 3 * band, per, width, acc)
            n = (acc > 0).reshape(band, 3, 4 * src, 3).sum((1, 3), dtype=np.uint8)
            ty, oy = divmod(y, src)
            for tx in range(4):
                mm[NAMES[ty * 4 + tx]][oy:oy + band] = n[:, tx * src:(tx + 1) * src]
        for name in NAMES:
            mm[name].flush()
        del mm
        for p in paths.values():
            os.replace(p + '.part', p)
    return {name: np.load(p, mmap_mode='r') for name, p in paths.items()}


def segments(start, n, size, wrap):
    """Splits [start, start + n) into runs within one source tile: (source index, from, to, out from)."""
    out, i = [], 0
    while i < n:
        g = start + i
        if wrap:
            g %= size * 4
        else:
            g = min(max(g, 0), size * 2 - 1)
        t, o = divmod(g, size)
        run = 1 if (not wrap and (start + i < 0 or start + i >= size * 2)) else min(n - i, size - o)
        out.append((t, o, o + run, i))
        i += run
    return out


def region(src, r0, c0, n):
    """n x n source pixels from row r0 and column c0 (rows held at the poles, columns wrapped)."""
    out = np.empty((n, n) + src[NAMES[0]].shape[2:], src[NAMES[0]].dtype)
    for ty, a, b, oy in segments(r0, n, SRC, False):
        for tx, c, d, ox in segments(c0, n, SRC, True):
            out[oy:oy + b - a, ox:ox + d - c] = src[NAMES[ty * 4 + tx]][a:b, c:d]
    return out


def water(rgb):
    c = rgb.astype(np.int16)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    rg = np.maximum(r, g)
    w = np.abs(c - SEA).max(-1) <= WATER_D
    w |= c.max(-1) < LAKE_MAX
    w |= (rg <= DARK) & (b >= rg - 1)
    w |= (b >= r + BLUE[0]) & (b >= g + BLUE[1]) & (c.max(-1) <= BLUE[2])
    return w


def gauss(a, sigma):
    r = int(np.ceil(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    p = np.pad(a, r, mode='edge')
    h = sum(k[i] * p[:, i:i + a.shape[1]] for i in range(2 * r + 1))
    return sum(k[i] * h[i:i + a.shape[0]] for i in range(2 * r + 1))


def dilate(m, n):
    for _ in range(n):
        m = np.maximum.reduce([m, np.roll(m, 1, 0), np.roll(m, -1, 0), np.roll(m, 1, 1), np.roll(m, -1, 1)])
    return m


def erode(m, n):
    for _ in range(n):
        m = np.minimum.reduce([m, np.roll(m, 1, 0), np.roll(m, -1, 0), np.roll(m, 1, 1), np.roll(m, -1, 1)])
    return m


def push_pull(rgb, w):
    """Keeps rgb where w is 1 or more; fills the rest with the weighted mean of what lies near (weights under 1 only
    count where nothing of weight 1 is near)."""
    if min(rgb.shape[:2]) <= 1:
        return rgb
    h, wd = rgb.shape[:2]
    hh, ww = (h + 1) // 2, (wd + 1) // 2
    pr = np.zeros((hh * 2, ww * 2, 3), np.float32)
    pw = np.zeros((hh * 2, ww * 2), np.float32)
    pr[:h, :wd] = rgb * w[..., None]
    pw[:h, :wd] = w
    sr = pr.reshape(hh, 2, ww, 2, 3).sum((1, 3))
    sw = pw.reshape(hh, 2, ww, 2).sum((1, 3))
    coarse = push_pull(np.where(sw[..., None] > 0, sr / np.maximum(sw, 1e-9)[..., None], 0).astype(np.float32), np.minimum(sw, 1))
    up = np.repeat(np.repeat(coarse, 2, 0), 2, 1)[:h, :wd]
    return np.where(w[..., None] >= 1, rgb, up)


def mean(a, k):
    h, w = a.shape[:2]
    return a.reshape(h // k, k, w // k, k, *a.shape[2:]).mean((1, 3))


def encode(rgb, alpha, q):
    rgba = np.dstack([np.clip(np.round(rgb), 0, 255), np.clip(np.round(alpha * 255), 0, 255)]).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgba, 'RGBA').save(buf, 'WEBP', quality=q, alpha_quality=100, method=4, exact=True)
    return buf.getvalue()


def sse(data, ref, where):
    """The squared error of the colour over `where` (the tile's inside only), and the count."""
    got = np.asarray(Image.open(io.BytesIO(data)).convert('RGB')).astype(np.float64)[G:G + C, G:G + C]
    m = where[G:G + C, G:G + C]
    d = (got - ref[G:G + C, G:G + C])[m]
    return float((d * d).sum()), int(m.sum()) * 3


def put(out, qs, level, ix, iy, rgb, alpha, ref, where, stats):
    key = f'{ix}_{iy}'
    rec = {'level': level, 'tile': key, 'bytes': {}, 'sse': {}, 'n': 0}
    for q in qs:
        data = encode(rgb, alpha, q)
        d = os.path.join(out, f'q{q}', str(level))
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, key + '.webp'), 'wb') as f:
            f.write(data)
        rec['bytes'][q] = len(data)
        rec['sse'][q], rec['n'] = sse(data, ref, where)
    stats.append(rec)


def land_share(rgb, ne=None):
    """The land (0 or 1) of each source pixel, level 2's alpha (the land blurred), and where the land is sure (its
    colour may be kept). The colour decides (round 2's rule: `water`); with Natural Earth's counts (`ne`, 0 to 9 cells
    of land a pixel), only within NEAR pixels of its land, or where the colour is ice: turbid water further out at
    sea (the Amazon's mouth, the Rio de la Plata, the Bohai Sea) is water."""
    land = ~water(rgb)
    if ne is not None:
        land &= dilate(ne > 0, NEAR) | (rgb.min(-1) >= ICE)
    share = land.astype(np.float32)
    return share, gauss(share, BLUR), land


def fill(rgb, share, sure):
    """The colour, kept on sure land more than CORE pixels in from anything else; filled elsewhere from the land
    further in: from that core, else (an atoll, a narrow strip) from sure land, else from any land."""
    core = erode(sure.astype(np.uint8), CORE) > 0
    w = core + 1e-6 * sure + 1e-12 * (share > 0)
    return push_pull(rgb.astype(np.float32), w.astype(np.float32)), core


def part(args, k, n):
    src = {name: raw(args.src, args.work, name) for name in NAMES}
    masks = ne_cache(args.land, args.lakes, args.work) if args.land else None
    os.makedirs(os.path.join(args.out, 'parts'), exist_ok=True)
    stats, chunks = [], {}
    for iy in range(10):
        for ix in range(20):
            if ix % n != k:
                continue
            rgb = region(src, iy * 4 * C - M, ix * 4 * C - M, R)
            cells = region(masks, iy * 4 * C - M, ix * 4 * C - M, R) if masks else None
            share, a2, sure = land_share(rgb, cells)
            land = share > 0
            if not land.any():
                chunks[f'{ix}_{iy}'] = None
                continue
            filled, core = fill(rgb, share, sure)
            ref = rgb.astype(np.float64)
            # Level 2: 4 x 4 tiles in this region.
            for jy in range(4):
                for jx in range(4):
                    y0, x0 = M + jy * C - G, M + jx * C - G
                    sl = np.s_[y0:y0 + S, x0:x0 + S]
                    if land[sl].any():
                        put(args.out, args.q, 2, ix * 4 + jx, iy * 4 + jy, filled[sl], a2[sl], ref[sl], core[sl] > 0, stats)
            # Level 1: this region at a quarter.
            share = mean(share, 4)
            col1 = mean(filled, 4)
            ref1 = mean(ref, 4)
            put(args.out, args.q, 1, ix, iy, col1, share, ref1, share >= 1, stats)
            # Level 0's piece: the inside, a fifth again (216 x 216), with its share.
            chunks[f'{ix}_{iy}'] = (mean(col1[G:G + C, G:G + C], 5), mean(share[G:G + C, G:G + C], 5))
            print(f'part {k}/{n}: {ix}_{iy} land {land.mean():.3f}', flush=True)
    np.savez(os.path.join(args.out, 'parts', f'{k}.npz'),
             **{f'c{key}': v[0] for key, v in chunks.items() if v is not None},
             **{f's{key}': v[1] for key, v in chunks.items() if v is not None})
    with open(os.path.join(args.out, 'parts', f'{k}.json'), 'w') as f:
        json.dump({'stats': stats, 'sea': [key for key, v in chunks.items() if v is None]}, f)


def finish(args):
    stats = []
    col = np.zeros((2160, 4320, 3), np.float32)
    share = np.zeros((2160, 4320), np.float32)
    has = np.zeros((2160, 4320), np.float32)
    for name in sorted(os.listdir(os.path.join(args.out, 'parts'))):
        if name.endswith('.json'):
            stats += json.load(open(os.path.join(args.out, 'parts', name)))['stats']
        if name.endswith('.npz'):
            z = np.load(os.path.join(args.out, 'parts', name))
            for key in z.files:
                if key[0] != 'c':
                    continue
                ix, iy = map(int, key[1:].split('_'))
                sl = np.s_[iy * 216:(iy + 1) * 216, ix * 216:(ix + 1) * 216]
                col[sl] = z[key]
                share[sl] = z['s' + key[1:]]
                has[sl] = 1
    col = push_pull(col, has)
    for iy in range(2):
        for ix in range(4):
            rows = np.clip(np.arange(iy * C - G, iy * C + C + G), 0, 2159)
            cols = np.arange(ix * C - G, ix * C + C + G) % 4320
            c, s = col[np.ix_(rows, cols)], share[np.ix_(rows, cols)]
            put(args.out, args.q, 0, ix, iy, c, s, c.astype(np.float64), s >= 1, stats)
    manifest = {'size': S, 'border': G, 'levels': []}
    for level, (deg, per) in enumerate(LEVELS):
        keys = sorted({s['tile'] for s in stats if s['level'] == level}, key=lambda t: tuple(map(int, t.split('_')))[::-1])
        entry = {'deg': deg, 'per': per, 'cols': round(360 / deg), 'rows': round(180 / deg), 'land': keys}
        if level == 2 and args.within:
            rects = [list(map(int, r.split(','))) for r in args.within]
            inside = lambda t: any(r[0] <= int(t.split('_')[0]) <= r[2] and r[1] <= int(t.split('_')[1]) <= r[3] for r in rects)
            entry.update(land=[t for t in keys if inside(t)], within=rects)
        manifest['levels'].append(entry)
    with open(os.path.join(args.out, 'tiles.json'), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))
    summary = {}
    for level in range(3):
        rs = [s for s in stats if s['level'] == level]
        for q in args.q:
            b = sum(s['bytes'][str(q)] if str(q) in s['bytes'] else s['bytes'][q] for s in rs)
            e = sum(s['sse'][str(q)] if str(q) in s['sse'] else s['sse'][q] for s in rs)
            n = sum(s['n'] for s in rs)
            summary[f'L{level} q{q}'] = {'tiles': len(rs), 'bytes': b, 'psnr_land': round(10 * np.log10(255 ** 2 / max(e / max(n, 1), 1e-9)), 2)}
    with open(os.path.join(args.out, 'stats.json'), 'w') as f:
        json.dump({'summary': summary, 'tiles': stats}, f)
    print(json.dumps(summary, indent=1))


def main():
    p = argparse.ArgumentParser()
    p.add_argument('src')
    p.add_argument('work')
    p.add_argument('out')
    p.add_argument('--q', type=int, nargs='+', default=[90])
    p.add_argument('--part', default=None)
    p.add_argument('--finish', action='store_true')
    p.add_argument('--within', nargs='+', default=None)
    p.add_argument('--land', default=None)
    p.add_argument('--lakes', default=None)
    args = p.parse_args()
    if args.part:
        k, n = map(int, args.part.split('/'))
        part(args, k, n)
    if args.finish:
        finish(args)


if __name__ == '__main__':
    main()
