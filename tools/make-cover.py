#!/usr/bin/env python3
"""Add level 5 to the Sky map. Source and terms in THIRD_PARTY_NOTICES.md.

Run python3 tools/make-cover.py LC100.tif land after make-relief.py.
Pass --base URL to serve the resulting 5/ directory from URL/5/.
Requires Rasterio, NumPy and Pillow with WebP support.
"""
import argparse
import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

SOURCE = 'd07d6812dc94a57de8928e9a57af83b725d07507297658d22eeea6034745a300'
PER, CORE, BORDER = 1008, 2016, 16


def encode(data):
    # One byte per block. Water has a bit of its own in each source cell.
    # The high half stores counts of cropland and settlement, 15 when unknown.
    cells = np.zeros(256, np.uint16)
    cells[40] = 16
    cells[50] = 128
    cells[0] = 8192
    total = np.zeros((data.shape[0] // 2, data.shape[1] // 2), np.uint16)
    for k in range(4):
        cells[80] = 1 << k
        cells[200] = 1024 + (1 << k)
        total += cells[data[k // 2::2, k % 2::2]]
    urban = (total >> 7) & 7
    code = urban * (11 - urban) // 2 + ((total >> 4) & 7)
    # Four built-up cells are impossible where there is water. Reuse
    # that code for marine water, keeping small inland waters distinct.
    code[total >= 1024] = 14
    code[total >= 8192] = 15
    return ((code << 4) | (total & 15)).astype(np.uint8)


def coast(data, radius=6):
    """Keep the coarse map's islands beyond the reach of LC100's coast.

    A block of open sea at least 12 cells from all other classes has
    no say. The coarse map can carry a Natural Earth island there.
    Include the search radius outside the common tile border.
    """
    a = encode(data)
    valid = a < 239  # 0xef is all marine, 0xf? has no data.
    def any_near(rows):
        n = len(rows) - 2 * radius
        near = rows[:n].copy()
        for k in range(1, 2 * radius + 1):
            near |= rows[k:k+n]
        return near
    coast = any_near(any_near(valid).T).T
    pixels = a[radius:-radius, radius:-radius]
    pixels[~coast] = 255
    return pixels


def tile(src, x, y, core=CORE, border=BORDER):
    """Read a padded square. Wrap longitude, fill missing latitudes with 0."""
    n = core + 2 * border
    out = np.zeros((n, n), np.uint8)
    top, left = y * core - border, (x * core - border) % src.width
    i, j = max(0, top), min(src.height, top + n)
    if i < j:
        k = min(n, src.width - left)
        out[i-top:j-top, :k] = src.read(1, window=((i, j), (left, left + k)))
        if k < n:
            out[i-top:j-top, k:] = src.read(1, window=((i, j), (0, n - k)))
    return out


def write(source, dest, base='', workers=1):
    import rasterio
    with source.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != SOURCE:
            raise ValueError('Expected the 2017 LC100 discrete map, v3.0.1')
    index = dest / 'tiles.json'
    m = json.loads(index.read_text())
    if len(m['levels']) != 3 or len(m['relief']) != 2:
        raise ValueError('Expected a Sky map with colour and height levels')
    folder = dest / '5'
    folder.mkdir(exist_ok=True)

    def row(y):
        # Read from a separate handle on each thread. LC100 starts at
        # 80 N. Sky's tile rows start at 90 N, five tiles farther north.
        keys = []
        with rasterio.open(source) as src:
            if src.shape != (140 * PER, 360 * PER) or not np.allclose(src.bounds, (-180, -60, 180, 80)):
                raise ValueError('Unexpected LC100 grid')
            for x in range(180):
                radius = 6
                data = tile(src, x, y - 5, border=BORDER + 2 * radius)
                if np.all((data == 200) | (data == 0)):
                    continue
                pixels = coast(data, radius)
                if np.all(pixels >= 240):
                    continue
                key = f'{x}_{y}'
                path = folder / f'{key}.webp'
                Image.fromarray(pixels).save(path, lossless=True, method=3)
                with Image.open(path) as image:
                    if not np.array_equal(image.getchannel('R'), pixels):
                        raise ValueError(f'{path} changed on disk')
                keys.append(key)
        return keys

    with rasterio.Env(GDAL_CACHEMAX=128 << 20), ThreadPoolExecutor(max_workers=workers) as pool:
        keys = []
        for y, row_keys in enumerate(pool.map(row, range(5, 75)), start=5):
            keys.extend(row_keys)
            print(f'Row {y} of 74, {len(keys)} tiles so far', flush=True)
    m['cover'] = dict(deg=2, per=PER, cols=180, rows=90, land=keys)
    if base:
        m['cover']['base'] = base.rstrip('/') + '/'
    index.write_text(json.dumps(m, separators=(',', ':')))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--base', default='', help='URL of the directory containing 5/')
    parser.add_argument('--workers', type=int, default=1)
    args = parser.parse_args()
    write(args.source, args.dest, args.base, args.workers)
