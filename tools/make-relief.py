#!/usr/bin/env python3
"""Build the two height levels in an existing land map.

Run python3 tools/make-relief.py ETOPO_2022_v1_30s_N90W180_surface.tif land
after make-land-tiles.py. Use --base URL to serve the fine grid from
URL/4/IX_IY.webp and copy the generated 4/ there. The default serves
both grids beside the index. See THIRD_PARTY_NOTICES.md for the source.
Requires Rasterio, NumPy and Pillow with WebP support.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

SOURCE = '8630abc401cc6bdd30b507a68d3eb9eda5b65f5636f7199e4b1eefd476b5a9e2'
CORE, BORDER, SCALE = 1080, 16, 9000


def encode(metres):
    """The sRGB transfer, decoded to km by js/relief.js before filtering."""
    x = metres / SCALE
    return np.rint(255 * np.where(x < 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)).astype(np.uint8)


def heights(src, block=240):
    """One sample at each cell centre, north to south. No grid-node shift.

    A 5-minute cell covers exactly 10 by 10 of the 30-second cells. Average
    heights in metres. Keep oceans and below-sea-level basins at zero.
    Read strips to avoid holding a 3.7 GB array of floats in memory.
    """
    h, w = src.height, src.width
    if h % 10 or w % 10 or block % 10:
        raise ValueError('Expected whole 5-minute cells')
    coarse = np.empty((h // 10, w // 10), dtype=np.uint8)
    fine = np.empty((h, w), dtype=np.uint8)
    for y in range(0, h, block):
        end = min(y + block, h)
        a = src.read(1, window=((y, end), (0, w)), out_dtype='float32')
        if not np.isfinite(a).all() or a.min() < -12000 or a.max() > SCALE:
            raise ValueError(f'Invalid or missing surface heights at row {y}')
        np.maximum(a, 0, out=a)
        fine[y:end] = encode(a)
        coarse[y // 10:end // 10] = encode(a.reshape(-1, 10, w // 10, 10).mean(axis=(1, 3)))
    return coarse, fine


def tile(a, x, y, core=CORE, border=BORDER):
    """Continue across the date line and over either pole into the opposite meridian."""
    h, w = a.shape
    at = np.arange(-border, core + border)
    i = y * core + at[:, None]
    j = x * core + at[None, :]
    pole = (i < 0) | (i >= h)
    rows = np.where(i < 0, -1 - i, np.where(i >= h, 2 * h - 1 - i, i))
    return a[rows, (j + pole * (w // 2)) % w]


def level(a, folder, core=CORE, border=BORDER):
    rows, cols = a.shape[0] // core, a.shape[1] // core
    folder.mkdir(exist_ok=True)
    keys = []
    for y in range(rows):
        for x in range(cols):
            pixels = tile(a, x, y, core, border)
            if not pixels.any():  # No height even in the border.
                continue
            key = f'{x}_{y}'
            path = folder / f'{key}.webp'
            Image.fromarray(pixels).save(path, lossless=True, method=3)
            with Image.open(path) as image:
                if not np.array_equal(image.getchannel('R'), pixels):
                    raise ValueError(f'{path} changed on disk')
            keys.append(key)
    return dict(deg=360 // cols, per=a.shape[1] // 360, cols=cols, rows=rows, land=keys)


def write(source, dest, base=''):
    import rasterio
    with source.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != SOURCE:
            raise ValueError('Expected ETOPO 2022 v1 30-second global Ice Surface GeoTIFF')
    index = dest / 'tiles.json'
    m = json.loads(index.read_text())
    if m['size'] != CORE + 2 * BORDER or m['border'] != BORDER or len(m['levels']) != 3:
        raise ValueError('Expected a Sky map with three colour levels')
    with rasterio.Env(GDAL_CACHEMAX=96 << 20), rasterio.open(source) as src:
        if src.shape != (21600, 43200) or not np.allclose(src.bounds, (-180, -90, 180, 90)):
            raise ValueError('Expected a whole Earth in 30-second cells')
        grids = heights(src)
    m['relief'] = []
    for k, a in enumerate(grids, start=3):
        entry = level(a, dest / str(k))
        if k == 4 and base:
            entry['base'] = base.rstrip('/') + '/'
        m['relief'].append(entry)
        print(f"Level {k}: {len(entry['land'])} tiles at {entry['per']} samples per degree")
    index.write_text(json.dumps(m, separators=(',', ':')))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--base', default='', help='URL of the folder holding 4/')
    args = parser.parse_args()
    write(args.source, args.dest, args.base)
