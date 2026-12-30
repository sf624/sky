#!/usr/bin/env python3
"""Builds land/, the tiles of the land's colour and mask that the page reads with ?land=1.

Source: NASA's Blue Marble: Next Generation, the base map without relief or
bathymetry, August 2004, at full resolution (500 m a pixel at the equator,
240 a degree): eight JPEGs of 21600 x 21600, world.200408.3x21600x21600.X.jpg
with X in A1 B1 C1 D1 (90 N to the equator, from 180 W eastwards, 90 degrees
each) and A2 B2 C2 D2 (the equator to 90 S), from
https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/.
The water mask is Copernicus Global Land Service's Land Cover 100 m,
collection 3, epoch 2017 (CC BY 4.0), its discrete classification
PROBAV_LC100_global_v3.0.1_2017-conso_Discrete-Classification-map_EPSG-4326.tif
from https://zenodo.org/records/3518036 (doi:10.5281/zenodo.3518036), with
Natural Earth's land and lakes at 1:10 million (ne_10m_land.zip and
ne_10m_lakes.zip, public domain) from
https://www.naturalearthdata.com/downloads/10m-physical-vectors/ where that
map has no land: the remote islands it leaves out, north of 78.25 N and south
of 60 S. See THIRD_PARTY_NOTICES.md for the terms.

    python3 tools/make-land-tiles.py SRC_DIR WORK_DIR OUT_DIR --mask LC100.tif --land ne_10m_land.zip
        --lakes ne_10m_lakes.zip [--prepare] [--q 90] [--part K/N] [--finish] [--base LEVEL=URL ...]

To include elevation, run tools/make-relief.py on the finished index.
Rebuilding this colour map replaces tiles.json, including any height index.

Three levels, each cut into square tiles of C texels plus a border of G
texels on each side (the neighbours' texels, so that filtering, mipmaps and
anisotropy read across a tile's edge as across no edge):
- level 0: 12 texels a degree (9.3 km), tiles of 90 degrees: 4 x 2;
- level 1: 60 texels a degree (1.9 km), tiles of 18 degrees: 20 x 10;
- level 2: 240 texels a degree (0.46 km, the source's), tiles of 4.5
  degrees: 80 x 40.
A tile is ix_iy.webp in OUT_DIR/qQ/L/, ix from 180 W eastwards, iy from the
north pole southwards. A tile without any land and without water of a colour
of its own (its border included) is not written: tiles.json lists the tiles
of each level that are (as "land"); the page draws the open sea elsewhere.

What it does, region by region (a tile of level 1 with a margin of 4 G
source pixels):
- The share of land of each source pixel (mask_cache, once, into
  WORK_DIR as NAME.mask.npy, 0 to 255): the land map's, exact by area
  (4.2 of its cells a pixel; classes 80, permanent inland water, and 200,
  the open sea, are water; 0 is no data). Natural Earth, drawn at 3 x 3
  cells a pixel, decides on its islands that hold none of the map's land
  (joined in the open sea, 4.6 km off its coast, where both are sea), where
  the map has no data, and beyond the map's latitudes, the two mixed over
  the last RAMP degrees inside them; its land is water where the image
  shows its own open sea (its flat colour, within FLAT levels, and the
  halo round it), as its coast is off the image's by a few pixels, more in
  the far north and round Antarctica; and such an island of which the image
  shows no colour of land at all is dropped. Ice (every channel at least
  ICE: the ice shelves) is land wherever it is.
- Without --mask the colour decides (round 2's rule): water within WATER_D
  levels of the open sea's flat colour (2, 5, 20); or dark (all channels
  under LAKE_MAX); or a dark blue (red and green at most DARK, blue no less
  than they less one); or a blue-grey no brighter than BLUE[2] (blue
  BLUE[0] over red and BLUE[1] over green). It counts turbid and green
  water (the Amazon's mouth, the Bohai Sea) as land.
- North of POLE_SEA (83.7 N), where no land lies, the image is the open sea: there it holds the fill of its polar
  cap, whose seam along 180 degrees (white smears) the ice rule took for land.
- Level 2, the land's colour: the image's where the land is whole and not
  of the colour of water, more than CORE pixels from anything else; the
  rest filled from the land further in (push_pull), so that no
  sea-coloured fringe is drawn as land.
- Level 2, the water's colour (with the mask; water_colour): the flat colour
  SEA on the image's own open sea; elsewhere the image's colour of water,
  mixed with SEA by how much it is a colour of its own (own_colour: brown,
  green, tea-black, turquoise; the image's measured deep water, darker than
  its flat sea, is not) and, where wide water meets the painted open sea,
  over a pixel or two (SPREAD; a reef's rim among the open sea is kept
  whole: THIN); within CORE pixels of land, and where the image shows
  it in the colour of the land round it (LIKE: a narrow river, a flooded
  forest), the colour of the water near it (within NEAR pixels), else SEA. The texel's colour
  is the mean of the two by the share of land; without the mask, the
  land's colour everywhere.
- Alpha: the share of land (with the mask), or the colour's land blurred
  by a Gaussian of BLUR texels (without).
- Level 1: the 4 x 4 mean of level 2's colour and of the share of land.
- Level 0 (--finish, after all parts): the 5 x 5 mean of level 1's colour
  and share; where a whole region was sea, SEA (with the mask) or the land
  further in (without).
- WebP, lossy at quality Q for the colour, the alpha lossless.
- --prepare decodes the source and makes the mask's caches, once, before
  parts run in parallel (each part would otherwise make them itself).
- --part K/N does the level-1 columns ix with ix % N == K (to run in
  parallel); --finish then makes level 0, tiles.json and stats.json (bytes,
  and the PSNR of the colour over the land against the source).
- --base LEVEL=URL names where a level's tiles are fetched from (tiles.json's
  `base` of that level: the directory that holds LEVEL/IX_IY.webp, served
  with CORS when on another host); without it, beside the page (empty).

Needs Pillow and NumPy; some 1.9 GB of disk a source tile in WORK_DIR (the
JPEGs decoded once; the maps drawn once, 2.3 GB in all) and about 2 GB of
memory a process (3.3 GB while Natural Earth is drawn).
"""
import argparse
import io
import json
import os
import struct
import sys
import zipfile
import zlib

import numpy as np
from PIL import Image, ImageDraw

# Pillow's guard against decompression bombs stops at some 179 million pixels; the inputs are the named mosaics
# (21600 x 21600, 467 million pixels each) and the Land Cover map, larger than that by design.
Image.MAX_IMAGE_PIXELS = None
# A cache being written: NAME.npy plus this, of this process alone, then renamed at once (os.replace), so that parts
# run in parallel without --prepare each write their own and read only whole files.
PART = f'.{os.getpid()}.part'

SEA = np.array([2, 5, 20])
WATER_D = 18          # levels: the JPEG's halo round the flat sea
LAKE_MAX = 12         # levels: lakes and the darkest coastal water
DARK = 16             # levels: dark blue coastal water
BLUE = (10, 2, 70)    # blue-grey water (fjords): blue over red, over green, at most this bright
CORE = 2              # source pixels
BLUR = 0.7            # texels, level 2's mask
# The water's own colour (see water_colour): how far a colour lies from the clear-ocean line k SEA (k from 0 to
# OWN_K), as a share of its brightest channel plus OWN_DARK levels: from OWN[0] to OWN[1] it goes from the page's sea
# to a colour of its own. SPREAD: source pixels, a Gaussian over which it falls to nothing at the image's open sea. WET:
# levels from SEA over which a tile holds water of its own colour.
OWN, OWN_K, OWN_DARK = (0.2, 0.45), 1.5, 6.0
SPREAD = 1.0
THIN = (0.2, 0.4)     # share of water of its own colour within some 4 pixels: from a reef's rim to a plume's edge
LIKE = (6.0, 16.0)    # levels from the land's colour round it under which water shows no colour of its own
NEAR = 3.0            # source pixels: the Gaussian over which water near land takes the colour of the water near it
WET = 2
C, G = 1080, 16       # a tile's texels, and its border's on each side
S = C + 2 * G
LEVELS = [(90.0, 12), (18.0, 60), (4.5, 240)]   # degrees a tile, texels a degree
SRC = 21600           # a source tile's side
M = 4 * G             # a region's margin in source pixels (level 1's border)
R = 4 * C + 2 * M     # a region's side in source pixels
NAMES = ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'D2']
# Degrees: no land lies north of this (Kaffeklubben Island, 83.66 N). There the image is the fill of its polar cap,
# the open sea's flat colour but for a seam of its mosaic: white smears along 180 degrees, up to 7 degrees of
# longitude wide, from 83.8 N to the pole, and its first rows. The ice rule (ICE) took them for land, and the page drew
# pale wedges from the pole. North of it the image is taken as the open sea (polar_sea).
POLE_SEA = 83.7


def raw(src_dir, work, name):
    """The source tile as an (SRC, SRC, 3) uint8 array, decoded once into WORK; north of POLE_SEA the open sea."""
    path = os.path.join(work, name + '.npy')
    if not os.path.exists(path):
        im = Image.open(os.path.join(src_dir, f'world.200408.3x21600x21600.{name}.jpg'))
        im.load()
        mm = np.lib.format.open_memmap(path + PART, mode='w+', dtype=np.uint8, shape=(SRC, SRC, 3))
        for y in range(0, SRC, 540):
            mm[y:y + 540] = np.asarray(im.crop((0, y, SRC, y + 540)).convert('RGB'))
        mm.flush()
        del mm, im
        os.replace(path + PART, path)
    a = np.load(path, mmap_mode='r')
    return PolarSea(a) if name.endswith('1') else a


class PolarSea:
    """A northern source tile (90 N to the equator) read with its rows north of POLE_SEA the open sea (SEA): each read
    (rows first, as the tiles are read) a copy. (The cache mapped copy on write and changed in place took the scope of
    a part past 6 GB: its pages read were kept.)"""

    def __init__(self, a):
        self.a, self.shape, self.dtype = a, a.shape, a.dtype
        self.rows = int(round((90 - POLE_SEA) * a.shape[0] / 90))

    def __getitem__(self, key):
        r = key[0] if isinstance(key, tuple) else key
        out = np.array(self.a[key])
        if isinstance(r, (int, np.integer)):
            if r < self.rows:
                out[...] = SEA
        else:
            start, stop, step = r.indices(self.shape[0])
            assert step == 1
            if self.rows > start:
                out[:min(stop, self.rows) - start] = SEA
        return out


# The water mask. Copernicus Global Land Service's Land Cover 100 m (collection 3, epoch 2017), its discrete map:
# 1008 cells a degree (4.2 a source pixel: 21 cells for 5 pixels), 80 N to 60 S with data from 78.25 N, read here with
# the standard library and NumPy. It leaves out remote islands (Tahiti, Samoa, Guam, Kerguelen, South Georgia, the
# atolls) and has no data beyond its latitudes: there Natural Earth's land and lakes at 1:10 million decide, drawn at
# 3 x 3 cells a source pixel. See THIRD_PARTY_NOTICES.md for the terms of both.
LC_WATER = (80, 200)  # permanent inland water, open sea (0: no data; every other class is land)
LC_N, LC_S = 78.25, -60.0   # degrees: the map's data
RAMP = 0.25           # degrees: Natural Earth takes over from the map over this band inside its last latitudes
COARSE = 10           # source pixels a cell of the grid on which the two maps are joined (4.6 km)
FLAT = 6              # levels: the image's own open sea (its flat colour SEA), which Natural Earth's land may not cover
ICE = 170             # levels: ice (every channel at least this) is land wherever it is (ice shelves)


def shp_rings(path):
    """The rings of the polygons of a shapefile (.shp, or a .zip that holds one): [(points (n, 2) of lon and lat,
    +1 for a clockwise (outer) ring, -1 for a hole)]."""
    if path.endswith('.zip'):
        z = zipfile.ZipFile(path)
        b = z.read([n for n in z.namelist() if n.endswith('.shp')][0])
    else:
        with open(path, 'rb') as f:
            b = f.read()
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
        # take half a cell at an edge.
        ImageDraw.Draw(im).polygon(list(zip(x - x0, y)), fill=1)
        acc[:, x0:x1] += sign * np.asarray(im, np.int8)


def tiles_out(work, kind, src):
    """New (src, src) uint8 arrays NAME.KIND.npy + PART in WORK, one a source tile."""
    return {name: np.lib.format.open_memmap(os.path.join(work, f'{name}.{kind}.npy{PART}'), mode='w+', dtype=np.uint8,
                                            shape=(src, src)) for name in NAMES}


def tiles_done(work, kind, mm):
    for a in mm.values():
        a.flush()
    mm.clear()
    for name in NAMES:
        p = os.path.join(work, f'{name}.{kind}.npy')
        os.replace(p + PART, p)


def tiles_in(work, kind):
    paths = {name: os.path.join(work, f'{name}.{kind}.npy') for name in NAMES}
    return {name: np.load(p, mmap_mode='r') for name, p in paths.items()} if all(map(os.path.exists, paths.values())) else None


def put_rows(mm, y, rows, src):
    """Writes rows (h, 4 src) of the whole width from source row y on."""
    for i in range(0, rows.shape[0]):
        ty, oy = divmod(y + i, src)
        for tx in range(4):
            mm[NAMES[ty * 4 + tx]][oy] = rows[i, tx * src:(tx + 1) * src]


def ne_cache(land, lakes, work, src=SRC, band=540):
    """For each source pixel, how many of its 3 x 3 cells are Natural Earth's land and not in its lakes (0 to 9),
    as NAME.ne.npy in WORK; made once."""
    got = tiles_in(work, 'ne')
    if got is None:
        rings = shp_rings(land) + [(q, -sign) for q, sign in shp_rings(lakes)]
        per, width = 3 * src / 90, 3 * 4 * src
        mm = tiles_out(work, 'ne', src)
        for y in range(0, 2 * src, band):
            acc = np.zeros((3 * band, width), np.int8)
            winding(rings, 3 * y, 3 * band, per, width, acc)
            put_rows(mm, y, (acc > 0).reshape(band, 3, 4 * src, 3).sum((1, 3), dtype=np.uint8), src)
        tiles_done(work, 'ne', mm)
        got = tiles_in(work, 'ne')
    return got


def overlap(n_in, n_out):
    """(n_in, n_out): how much of each of n_in equal cells lies in each of n_out equal pixels over the same span, in
    units of 1/(n_in n_out) of the span (a column sums to n_in, a row to n_out)."""
    w = np.zeros((n_in, n_out), np.float32)
    for i in range(n_in):
        for j in range(n_out):
            w[i, j] = max(0, min((i + 1) * n_out, (j + 1) * n_in) - max(i * n_out, j * n_in))
    return w


def lc_grid(lay, src):
    """Checks that the map spans all longitudes from 180 W at 4.2 cells a source pixel; its first row's latitude."""
    per = 4.2 * src / 90
    if abs(lay['width'] - 360 * per) > 1e-6 or lay['height'] % 21:
        raise ValueError(f'unexpected size {lay["width"]} x {lay["height"]}')
    if lay['scale'] is not None and any(abs(s - 1 / per) > 1e-9 for s in lay['scale'][:2]):
        raise ValueError(f'unexpected cell {lay["scale"]}')
    top = 90.0
    if lay['tiepoint'] is not None:
        i, j, _, x, y, _ = lay['tiepoint'][:6]
        top = y + j / per
        if abs(x - i / per + 180) > 1e-6:
            raise ValueError(f'unexpected corner {lay["tiepoint"]}')
    if abs((90 - top) * per / 21 - round((90 - top) * per / 21)) > 1e-6:
        raise ValueError(f'first row at {top} is not on the source grid')
    return top


def lc_cache(path, work, src=SRC, groups=12):
    """For each source pixel, the share of the land map's area in it that is land (NAME.lc.npy) and that has data
    (NAME.lv.npy), 0 to 255, exact by area (21 cells over 5 pixels each way); made once."""
    got = tiles_in(work, 'lc'), tiles_in(work, 'lv')
    if None not in got:
        return got
    w = overlap(21, 5)
    with open(path, 'rb') as f:
        lay = tiff_layout(f)
        y0 = round((90 - lc_grid(lay, src)) * src / 90)
        lc, lv = tiles_out(work, 'lc', src), tiles_out(work, 'lv', src)
        cache, n = {}, lay['height'] // 21
        for g in range(0, n, groups):
            k = min(groups, n - g)
            v = tiff_rows(f, lay, 21 * g, 21 * (g + k), cache)
            for mm, cells in ((lc, (v != 0) & ~np.isin(v, LC_WATER)), (lv, v != 0)):
                a = cells.astype(np.float32).reshape(21 * k, -1, 21) @ w               # columns: (21 k, W / 21, 5)
                a = np.einsum('io,gic->goc', w, a.reshape(k, 21, -1))              # rows: (k, 5, 5 W / 21)
                put_rows(mm, y0 + 5 * g, np.round(a.reshape(5 * k, -1) * (255 / 441)).astype(np.uint8), src)
        tiles_done(work, 'lc', lc)
        tiles_done(work, 'lv', lv)
    return tiles_in(work, 'lc'), tiles_in(work, 'lv')


def coarse_of(fn, src):
    """(2 src / COARSE, 4 src / COARSE): whether fn(name, y, h), a (h, src) bool array of rows y .. y + h of a source
    tile, holds any pixel in a cell."""
    s = src // COARSE
    out = np.zeros((2 * s, 4 * s), bool)
    for i, name in enumerate(NAMES):
        ty, tx = divmod(i, 4)
        for y in range(0, src, 20 * COARSE):
            h = min(20 * COARSE, src - y)
            out[ty * s + y // COARSE:ty * s + (y + h) // COARSE, tx * s:(tx + 1) * s] = \
                fn(name, y, h).reshape(h // COARSE, COARSE, s, COARSE).any((1, 3))
    return out


def coarse_any(tiles, src):
    """(2 src / COARSE, 4 src / COARSE): whether any source pixel of a cell is above 0."""
    return coarse_of(lambda name, y, h: np.asarray(tiles[name][y:y + h]) > 0, src)


def land_colour(rgb):
    """Pixels of a colour that only land has: not the colour of water (water), not that of shallow water over sand
    or a reef (blue over red, not under green by much, red dark), or ice."""
    c = rgb.astype(np.int16)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    shallow = (b >= r + 12) & (b >= g - 5) & (r < 120)
    return (~water(rgb) & ~shallow) | (c.min(-1) >= ICE)


def runs_reached(seed, inside, axis):
    """Cells of `inside` in a run (along `axis`) of `inside` that holds a cell of `seed`."""
    m = np.moveaxis(inside, axis, -1)
    start = m.copy()
    start[..., 1:] &= ~m[..., :-1]
    ids = np.cumsum(start.ravel()).reshape(m.shape) * m
    hit = np.zeros(ids.max() + 1, bool)
    hit[ids[np.moveaxis(seed, axis, -1) & m]] = True
    hit[0] = False
    return np.moveaxis(hit[ids], -1, axis)


def reached(seed, inside, most=2000):
    """The parts of `inside` (4-connected, joined across the antimeridian) that hold a cell of `seed`."""
    got = seed & inside
    for _ in range(most):
        new = runs_reached(runs_reached(got, inside, 1), inside, 0)
        new[:, 0] |= new[:, -1] & inside[:, 0]
        new[:, -1] |= new[:, 0] & inside[:, -1]
        if (new == got).all():
            return got
        got = new
    raise RuntimeError('the parts did not settle')


def grow(m, n):
    for _ in range(n):
        m = m | np.roll(m, 1, 1) | np.roll(m, -1, 1)
        m[1:] |= m[:-1].copy()
        m[:-1] |= m[1:].copy()
    return m


def open_sea(rgb):
    """The image's own open sea: its flat colour (within FLAT levels of SEA), and the JPEG's halo round it (within
    WATER_D levels, up to 2 pixels from it). Columns wrap; the first and last rows are context only."""
    d = np.abs(rgb.astype(np.int16) - SEA).max(-1)
    return (d <= WATER_D) & grow(d <= FLAT, 2)


def full_rows(tiles, r0, h, src):
    """Rows r0 to r0 + h of the whole width (held at the poles)."""
    rows = np.clip(np.arange(r0, r0 + h), 0, 2 * src - 1)
    out = np.empty((h, 4 * src) + tiles[NAMES[0]].shape[2:], tiles[NAMES[0]].dtype)
    for i, r in enumerate(rows):
        ty, oy = divmod(r, src)
        for tx in range(4):
            out[i, tx * src:(tx + 1) * src] = tiles[NAMES[ty * 4 + tx]][oy]
    return out


def mask_cache(path, land, lakes, work, rgb, src=SRC, band=540):
    """The share of land of each source pixel, 0 to 255, as NAME.mask.npy in WORK; made once. The land map decides,
    except on Natural Earth's islands that it leaves out and beyond its latitudes:
    - On a grid of COARSE pixels, Natural Earth's land grown by a cell falls into parts; a part that holds none of the
      map's land is an island the map leaves out, and there Natural Earth decides. Such a part ends a cell (10 pixels)
      out from Natural Earth's coast, in the open sea of both maps: the switch draws no seam.
    - Towards the map's last latitudes (78.25 N, 60 S) its weight falls linearly from 1 to 0 over RAMP degrees, and the
      two shares are mixed: no seam on the land that crosses those lines (Spitsbergen, Greenland).
    - Where the map has no data in a pixel, Natural Earth decides in that part of it.
    Natural Earth's coast is a pixel or a few off the image's, more in the far north and round Antarctica: its land
    counts as water where the image (`rgb`, the source tiles) shows its own open sea (open_sea). The land map is not
    cut so: it decides at 100 m, and of its land only some 11 thousand pixels in all have that colour.
    - A part where Natural Earth decides, inside the map's latitudes, of which no pixel of its land shows a colour that
      only land has (land_colour) in the image is dropped: there is nothing of it in the picture (a wedge of open water
      in the Maldives, whose reefs keep their own colour as water)."""
    got = tiles_in(work, 'mask')
    if got is not None:
        return got
    ne = ne_cache(land, lakes, work, src, band)
    lc, lv = lc_cache(path, work, src)
    ne_land = grow(coarse_any(ne, src), 1)
    left_out = ne_land & ~reached(coarse_any(lc, src), ne_land)
    seen = coarse_of(lambda name, y, h: (np.asarray(ne[name][y:y + h]) > 0) & land_colour(np.asarray(rgb[name][y:y + h])), src)
    lat_c = 90 - (np.arange(left_out.shape[0]) + 0.5) * COARSE * 90 / src
    gone = left_out & ~reached(seen, left_out) & ((lat_c < LC_N) & (lat_c > LC_S))[:, None]
    print(f'mask: {int(gone.sum())} cells of Natural Earth without a colour of land dropped', flush=True)
    left_out &= ~gone
    mm = tiles_out(work, 'mask', src)
    for y in range(0, 2 * src, band):
        lat = 90 - (y + np.arange(band) + 0.5) * 90 / src
        ramp = np.clip((LC_N - lat) / RAMP, 0, 1) * np.clip((lat - LC_S) / RAMP, 0, 1)
        rows = np.empty((band, 4 * src), np.uint8)
        sea = open_sea(full_rows(rgb, y - 2, band + 4, src))[2:-2]
        for tx in range(4):
            name = NAMES[(y // src) * 4 + tx]
            oy = y % src
            a = np.asarray(lc[name][oy:oy + band], np.float32)
            v = np.asarray(lv[name][oy:oy + band], np.float32)
            cut = lambda m: np.repeat(np.repeat(m[y // COARSE:(y + band) // COARSE,
                                                  tx * src // COARSE:(tx + 1) * src // COARSE], COARSE, 0), COARSE, 1)
            n = np.asarray(ne[name][oy:oy + band], np.float32) / 9 * ~sea[:, tx * src:(tx + 1) * src] * ~cut(gone)
            keep = ~cut(left_out)
            wt = ramp[:, None] * keep * (v / 255)
            share = wt * np.where(v > 0, a / np.maximum(v, 1), 0) + (1 - wt) * n
            rows[:, tx * src:(tx + 1) * src] = np.round(share * 255)
        put_rows(mm, y, rows, src)
    tiles_done(work, 'mask', mm)
    return tiles_in(work, 'mask')



TIFF_TYPES = {1: 'B', 2: 'B', 3: 'H', 4: 'I', 5: 'II', 6: 'b', 7: 'B', 8: 'h', 9: 'i', 10: 'ii', 11: 'f', 12: 'd',
              16: 'Q', 17: 'q', 18: 'Q'}


def tiff_layout(f):
    """The first image of a TIFF or BigTIFF file (open, binary): its size, its strips or tiles, how they are packed."""
    f.seek(0)
    head = f.read(16)
    order = {b'II': '<', b'MM': '>'}[head[:2]]
    magic = struct.unpack(order + 'H', head[2:4])[0]
    if magic == 42:
        at, nfmt, efmt, inline, ofmt = struct.unpack(order + 'I', head[4:8])[0], 'H', 'HHI4s', 4, 'I'
    elif magic == 43:
        at, nfmt, efmt, inline, ofmt = struct.unpack(order + 'Q', head[8:16])[0], 'Q', 'HHQ8s', 8, 'Q'
    else:
        raise ValueError('not a TIFF')
    esize = struct.calcsize(order + efmt)
    f.seek(at)
    n = struct.unpack(order + nfmt, f.read(struct.calcsize(order + nfmt)))[0]
    entries = f.read(n * esize)
    tags = {}
    for i in range(n):
        tag, typ, count, val = struct.unpack(order + efmt, entries[i * esize:(i + 1) * esize])
        if typ not in TIFF_TYPES:
            continue
        fmt = TIFF_TYPES[typ] * count
        size = struct.calcsize(order + fmt)
        if size > inline:
            f.seek(struct.unpack(order + ofmt, val)[0])
            data = f.read(size)
        else:
            data = val[:size]
        tags[tag] = struct.unpack(order + fmt, data)
    one = lambda t, d=None: tags[t][0] if t in tags else d
    lay = {'width': one(256), 'height': one(257), 'bits': one(258, 1), 'compression': one(259, 1),
           'samples': one(277, 1), 'predictor': one(317, 1), 'scale': tags.get(33550), 'tiepoint': tags.get(33922),
           'tiled': 322 in tags}
    if lay['tiled']:
        lay.update(tw=one(322), th=one(323), offsets=tags[324], counts=tags[325])
    else:
        lay.update(tw=lay['width'], th=min(one(278, lay['height']), lay['height']), offsets=tags[273], counts=tags[279])
    if lay['bits'] != 8 or lay['samples'] != 1:
        raise ValueError('only one 8-bit band is read')
    return lay


def tiff_block(f, lay, i, h):
    """Strip or tile i, decoded: (h, tile width) uint8, h the rows it holds."""
    f.seek(lay['offsets'][i])
    data = f.read(lay['counts'][i])
    c, w = lay['compression'], lay['tw']
    if c == 1:
        out = data
    elif c in (8, 32946):
        out = zlib.decompress(data)
    else:
        # Other packings (LZW, PackBits): handed to Pillow as a TIFF of one strip.
        e = [(256, 4, w), (257, 4, h), (258, 3, 8), (259, 3, c), (262, 3, 1), (273, 4, 0), (277, 3, 1), (278, 4, h),
             (279, 4, len(data))]
        start = 8 + 2 + 12 * len(e) + 4
        ifd = struct.pack('<H', len(e)) + b''.join(
            struct.pack('<HHII', t, 4, 1, start if t == 273 else v) if k == 4 else struct.pack('<HHIH2x', t, 3, 1, v)
            for t, k, v in e) + b'\0' * 4
        out = np.asarray(Image.open(io.BytesIO(b'II*\0' + struct.pack('<I', 8) + ifd + data))).tobytes()
    a = np.frombuffer(out, np.uint8)[:w * h].reshape(h, w)
    if lay['predictor'] == 2:
        a = np.cumsum(a, axis=1, dtype=np.uint8)
    return a


def tiff_rows(f, lay, r0, r1, cache):
    """Rows r0 to r1 of the whole width, (r1 - r0, width) uint8; `cache` keeps the last band of blocks decoded."""
    W, H, tw, th = lay['width'], lay['height'], lay['tw'], lay['th']
    across = -(-W // tw)
    out = np.empty((r1 - r0, W), np.uint8)
    for b in range(r0 // th, (r1 - 1) // th + 1):
        if b not in cache:
            cache.clear()
            h = th if lay['tiled'] else min(th, H - b * th)
            row = np.empty((h, across * tw), np.uint8)
            for j in range(across):
                row[:, j * tw:(j + 1) * tw] = tiff_block(f, lay, b * across + j, h)
            cache[b] = row[:, :W]
        a, z = max(r0, b * th), min(r1, b * th + cache[b].shape[0])
        out[a - r0:z - r0] = cache[b][a - b * th:z - b * th]
    return out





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


def land_share(rgb, mask=None):
    """The share of land of each source pixel, level 2's alpha, and where the land is sure (its colour may be kept).
    With the mask (`mask`, the share of land 0 to 255 from mask_cache) the mask decides: the share is the mask's, or 1
    where the colour is ice (the ice shelves, which the maps count as water); the alpha is that share; sure land is
    whole land (or ice) whose colour is not the colour of water. Without the mask (round 2's rule) the colour
    decides: the share is 0 or 1, blurred for the alpha."""
    if mask is None:
        share = (~water(rgb)).astype(np.float32)
        return share, gauss(share, BLUR), share > 0
    ice = rgb.min(-1) >= ICE
    share = np.maximum(mask.astype(np.float32) / 255, ice)
    return share, share, ((mask >= 255) | ice) & ~water(rgb)


def fill(rgb, share, sure):
    """The colour, kept on sure land more than CORE pixels in from anything else; filled elsewhere from the land
    further in: from that core, else (an atoll, a narrow strip) from sure land, else from any land."""
    core = erode(sure.astype(np.uint8), CORE) > 0
    w = core + 1e-6 * sure + 1e-12 * (share > 0)
    return push_pull(rgb.astype(np.float32), w.astype(np.float32)), core


def to_linear(v):
    v = np.asarray(v, np.float32) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def to_levels(v):
    v = np.clip(v, 0, 1)
    return 255 * np.where(v <= 0.0031308, 12.92 * v, 1.055 * v ** (1 / 2.4) - 0.055)


def own_colour(rgb):
    """How much a colour of water is a colour of its own (0 to 1), not the open sea's: its distance from the line of
    clear water k SEA (0 <= k <= OWN_K), its largest channel, over its brightest channel plus OWN_DARK levels. The
    image's measured deep water is darker than its flat sea, (0, 0, 8) to (1, 3, 12) off Naples, in the Maldives' basin,
    in Lake Superior: darker than clear water is, it counts as the open sea. Brown, green, tea-black, turquoise and
    bright water have a colour of their own."""
    c = rgb.astype(np.float32)
    k = np.clip((c @ SEA) / float(SEA @ SEA), 0, OWN_K)
    d = np.abs(c - k[..., None] * SEA).max(-1) / (c.max(-1) + OWN_DARK)
    t = np.clip((d - OWN[0]) / (OWN[1] - OWN[0]), 0, 1)
    return t * t * (3 - 2 * t)


def water_colour(rgb, share, land=None):
    """The water's colour (levels, float32), for each pixel that is not all land: SEA on the image's open sea (its flat
    colour and the halo round it, where that has no colour of its own); elsewhere the image's colour of water, mixed
    with SEA (in linear light) by own_colour and, where it is wide, by how far it is from the open sea (from nothing
    at its edge to all some 2 SPREAD pixels in), so that it hands over to the open sea smoothly where the image's
    measured water meets its painted sea; a rim a pixel or two wide among the open sea (a reef) is kept whole. Water whose
    colour is that of the land round it (`land`, the land's colour filled out from fill: a narrow river, a flooded
    forest, that the image shows as land) has no colour of its own to give: it takes that of the water near it (within
    some NEAR pixels), as the water within CORE pixels of land does, or SEA where none is near. Also: where water has
    a colour of its own (more than WET levels from SEA)."""
    own = own_colour(rgb)
    # The open sea's halo (the JPEG's ringing round its flat colour) holds no colour of its own; a reef's rim or a
    # plume's edge beside it does, and is kept: a reef is a pixel or two wide, as wide as that halo.
    flat = np.abs(rgb.astype(np.int16) - SEA).max(-1) <= FLAT
    sea = open_sea(rgb) & ((own < 0.5) | flat)
    sure = share <= 0
    wet = sure & ~sea
    m = np.zeros(share.shape, np.float32)
    rel = np.ones(share.shape, np.float32)
    if wet.any():
        # Where wide water of its own colour meets the open sea (a plume, a turbid coast: more than THIN of the
        # pixels within some 4 pixels), from nothing at the open sea's edge to all some 2 SPREAD pixels in, so that
        # it hands over smoothly where the image's measured water meets its painted sea. A reef's rim or a lagoon,
        # a pixel or two wide among the open sea, is kept whole, as sharp as the image's: the ramp would leave
        # nothing of it.
        ns = (~sea).astype(np.float32)
        t = np.clip(2 * gauss(ns, SPREAD) - 1, 0, 1)
        wide = np.clip((gauss(ns, 4.0) - THIN[0]) / (THIN[1] - THIN[0]), 0, 1)
        m = own * (1 - wide * wide * (3 - 2 * wide) * (1 - t * t * (3 - 2 * t))) * wet
        if land is not None:
            d = np.abs(rgb.astype(np.float32) - land).max(-1)
            rel = np.clip((d - LIKE[0]) / (LIKE[1] - LIKE[0]), 0, 1)
            rel = np.where(sea, 1, rel * rel * (3 - 2 * rel))
    sea_lin = to_linear(SEA)
    lin = sea_lin + m[..., None] * (to_linear(rgb) - sea_lin)
    # Kept on water more than CORE pixels from land whose colour is its own; elsewhere the mean of such water within
    # some NEAR pixels (a Gaussian), falling to SEA where there is little of it: a narrow river or a flooded forest
    # without water of its own colour near it is the open sea's. (Filled from further, by push_pull, a narrow channel
    # took the pale glint of a lake 20 km off.)
    keep = (erode(sure.astype(np.uint8), CORE) > 0) * rel
    if (keep < 1).any():
        den = gauss(keep, NEAR)
        near = np.stack([gauss(keep * lin[..., i], NEAR) for i in range(3)], -1) / np.maximum(den, 1e-9)[..., None]
        conf = np.clip(den / 0.1, 0, 1)[..., None]
        fill_lin = sea_lin + conf * (near - sea_lin)
        lin = keep[..., None] * lin + (1 - keep[..., None]) * fill_lin
    got = to_levels(lin).astype(np.float32)
    return got, (np.abs(got - SEA).max(-1) > WET) & (share < 1)


def part(args, k, n):
    src = {name: raw(args.src, args.work, name) for name in NAMES}
    masks = mask_cache(args.mask, args.land, args.lakes, args.work, src) if args.mask else None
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
            wet = np.zeros_like(land)
            filled, core = fill(rgb, share, sure)
            if masks:
                # Water of its own colour, with the mask: the texel's colour is the mean of its land's and its water's.
                wcol, wet = water_colour(rgb, share, filled if land.any() else None)
            if not (land | wet).any():
                chunks[f'{ix}_{iy}'] = None
                continue
            if masks:
                filled = share[..., None] * filled + (1 - share[..., None]) * wcol
            land |= wet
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
    # Where a whole region was sea: the open sea's colour with the mask (the colour of the water is drawn), else the
    # land further in (round 2: the colour is drawn on land only).
    col = np.where(has[..., None] > 0, col, SEA) if args.mask else push_pull(col, has)
    for iy in range(2):
        for ix in range(4):
            rows = np.clip(np.arange(iy * C - G, iy * C + C + G), 0, 2159)
            cols = np.arange(ix * C - G, ix * C + C + G) % 4320
            c, s = col[np.ix_(rows, cols)], share[np.ix_(rows, cols)]
            put(args.out, args.q, 0, ix, iy, c, s, c.astype(np.float64), s >= 1, stats)
    manifest = {'size': S, 'border': G, 'levels': []}
    bases = parse_bases(args.base)
    for level, (deg, per) in enumerate(LEVELS):
        keys = sorted({s['tile'] for s in stats if s['level'] == level}, key=lambda t: tuple(map(int, t.split('_')))[::-1])
        entry = {'deg': deg, 'per': per, 'cols': round(360 / deg), 'rows': round(180 / deg), 'base': bases.get(level, ''), 'land': keys}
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


def parse_bases(items):
    """--base LEVEL=URL ... as {level: URL}; a URL ends with a slash."""
    out = {}
    for item in items or []:
        level, _, url = item.partition('=')
        if level not in ('0', '1', '2') or not url:
            raise ValueError(f'--base {item}: LEVEL=URL, LEVEL 0, 1 or 2')
        out[int(level)] = url if url.endswith('/') else url + '/'
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument('src')
    p.add_argument('work')
    p.add_argument('out')
    p.add_argument('--q', type=int, nargs='+', default=[90])
    p.add_argument('--part', default=None)
    p.add_argument('--finish', action='store_true')
    p.add_argument('--prepare', action='store_true')
    p.add_argument('--base', nargs='+', default=None)
    p.add_argument('--mask', default=None)
    p.add_argument('--land', default=None)
    p.add_argument('--lakes', default=None)
    args = p.parse_args()
    if args.mask and not (args.land and args.lakes):
        p.error('--mask needs --land and --lakes (Natural Earth, for what the map leaves out)')
    if args.prepare:
        src = {name: raw(args.src, args.work, name) for name in NAMES}
        if args.mask:
            mask_cache(args.mask, args.land, args.lakes, args.work, src)
    if args.part:
        k, n = map(int, args.part.split('/'))
        part(args, k, n)
    if args.finish:
        finish(args)


if __name__ == '__main__':
    main()
