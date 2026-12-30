#!/usr/bin/env python3
"""Build land/weather-v1.bin from the checked-in global tiles and NOAA's
1991–2020 monthly means of total cloud cover (NCEP/NCAR Reanalysis 1).

python3 tools/make-climate.py tcdc.eatm.mon.ltm.1991-2020.nc land
Requires h5py, NumPy and Pillow with WebP support. See THIRD_PARTY_NOTICES.md.
"""
import argparse
import hashlib
from pathlib import Path

import numpy as np
from PIL import Image

SOURCE = '61c7021d96fdf65d06ca63c8b1106b2e0dd94b93412a41b80463f3b306f7ef7e'


def byte(unit):
    return np.rint(255 * np.clip(unit, 0, 1)).astype(np.uint8)


def months(lat, cover):
    """Gaussian latitudes to equally spaced rows. The extra row at each
    end holds the nearest ring's mean. All longitudes agree at a pole.
    """
    if (lat.shape != (94,) or not (np.diff(lat) < 0).all() or
            cover.shape != (12, 94, 192) or not ((0 <= cover) & (cover <= 100)).all()):
        raise ValueError('Expected 12 complete months on the 94 by 192 Gaussian grid')
    theta = np.linspace(-90, 90, 97)
    x = np.interp(theta, lat[::-1], np.arange(93, -1, -1))[::-1]
    lo = np.minimum(np.floor(x).astype(int), 92)
    panels = cover[:, lo] + np.diff(cover.astype(float), axis=1)[:, lo] * (x - lo)[:, None]
    for i in (0, -1):
        panels[:, i, :] = panels[:, i].mean(axis=1, keepdims=True)
    return byte(panels / 100)


def surface(folder):
    """Half-degree cells, from the NW corner of the map at 180° W.
    Average land fraction and height over the same 6 by 6 source cells.
    Read the unpadded core only. The colour and height grids share it.
    """
    cells = np.empty((360, 720, 2), np.uint8)
    v = np.arange(256) / 255
    heights = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
    for y in range(2):
        for x in range(4):
            def core(level, mode, channel):
                with Image.open(folder / str(level) / f'{x}_{y}.webp') as im:
                    if im.size != (1112, 1112):
                        raise ValueError('Unexpected global tile dimensions')
                    return np.asarray(im.convert(mode))[16:-16, 16:-16, channel]

            def mean(field):
                return field.reshape(180, 6, 180, 6).mean(axis=(1, 3))

            block = cells[y*180:(y+1)*180, x*180:(x+1)*180]
            block[..., 0] = byte(mean(core(0, 'RGBA', 3)) / 255)
            block[..., 1] = byte(np.sqrt(mean(heights[core(3, 'RGB', 0)])))
    # The last half-degree around each pole collapses to one value at
    # the tip. Average height in metres before encoding it again.
    for i in (0, -1):
        cells[i, :, 0] = byte(cells[i, :, 0].mean() / 255)
        cells[i, :, 1] = byte(np.sqrt(np.mean((cells[i, :, 1] / 255) ** 2)))
    return cells


def build(source, folder):
    import h5py
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE:
        raise ValueError('Expected the 1991–2020 total cloud cover file')
    with h5py.File(source, 'r') as f:
        if not np.allclose(f['lon'][:], np.arange(192) * (360 / 192)):
            raise ValueError('Expected longitudes east from Greenwich')
        cloud = months(f['lat'][:], f['tcdc'][:])
    return cloud.tobytes() + surface(folder).tobytes()


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('source', type=Path)
    args.add_argument('land', type=Path)
    opt = args.parse_args()
    data = build(opt.source, opt.land)
    out = opt.land / 'weather-v1.bin'
    out.write_bytes(data)
    print(f'{out}: {len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()}')
