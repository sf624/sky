#!/usr/bin/env python3
"""Builds land.webp, the ground's colour and the land mask the page reads with ?land=1.

Source: NASA's Blue Marble: Next Generation, the base map without relief or
bathymetry, August 2004, 5400 x 2700 (world.200408.3x5400x2700.jpg, from
https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/).
See THIRD_PARTY_NOTICES.md for its terms.

    python3 tools/make-land.py world.200408.3x5400x2700.jpg land.webp

What it does:
- The land mask (alpha) is derived from the image itself: the map paints
  the sea one flat colour, (2, 5, 20), and the lakes near black. A pixel is
  water where it lies within WATER_D levels of that colour (the JPEG's halo
  along the coasts included), or where all of its channels are under
  LAKE_MAX. The mask is then blurred by a Gaussian of BLUR texels, so that
  the line where it crosses a half is a smooth curve through the texels,
  not their stairs.
- Under the water, and on the land within CORE texels of it (the JPEG
  mixed the sea's dark blue into those), the colour is that of the land
  further in (pushed out by a pyramid: each level the mean of the land
  below it, filled from the level above where it has none), so that the
  filter and the mipmaps along a coast mix land with land, not with the
  map's dark sea.
- WebP, lossy at QUALITY for the colour, the alpha lossless.

Needs Pillow and NumPy.
"""
import sys

import numpy as np
from PIL import Image

SEA = np.array([2, 5, 20])
WATER_D = 18      # levels: the JPEG's halo round the flat sea reaches some 18 (the counts fall to a valley there)
LAKE_MAX = 12     # levels: lakes are painted near black, land is not that dark
BLUR = 0.7        # texels, the Gaussian's sigma
CORE = 2          # texels
QUALITY = 95


def gauss(a, sigma):
    r = int(np.ceil(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    # Along x the map wraps; along y the edge repeats.
    a = sum(k[i] * np.roll(a, i - r, axis=1) for i in range(2 * r + 1))
    p = np.pad(a, ((r, r), (0, 0)), mode='edge')
    return sum(k[i] * p[i:i + a.shape[0]] for i in range(2 * r + 1))


def push_pull(rgb, w):
    """Fills where w is 0 with the weighted mean of what lies near."""
    if min(rgb.shape[:2]) <= 1:
        return rgb
    h, wd = rgb.shape[:2]
    hh, ww = (h + 1) // 2, (wd + 1) // 2
    pr = np.zeros((hh * 2, ww * 2, 3)); pw = np.zeros((hh * 2, ww * 2))
    pr[:h, :wd] = rgb * w[..., None]; pw[:h, :wd] = w
    sr = pr.reshape(hh, 2, ww, 2, 3).sum((1, 3)); sw = pw.reshape(hh, 2, ww, 2).sum((1, 3))
    coarse = push_pull(np.where(sw[..., None] > 0, sr / np.maximum(sw, 1e-9)[..., None], 0), np.minimum(sw, 1))
    up = np.repeat(np.repeat(coarse, 2, 0), 2, 1)[:h, :wd]
    return np.where(w[..., None] > 0, rgb, up)


def main(src, out):
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.int32)
    water = (np.abs(im - SEA).max(-1) <= WATER_D) | (im.max(-1) < LAKE_MAX)
    land = (~water).astype(np.float64)
    alpha = np.clip(gauss(land, BLUR), 0, 1)
    core = land.copy()
    for _ in range(CORE):
        core = np.minimum.reduce([core, np.roll(core, 1, 0), np.roll(core, -1, 0), np.roll(core, 1, 1), np.roll(core, -1, 1)])
    rgb = push_pull(im.astype(np.float64), core)
    rgba = np.dstack([np.clip(np.round(rgb), 0, 255), np.round(alpha * 255)]).astype(np.uint8)
    Image.fromarray(rgba).save(out, 'WEBP', quality=QUALITY, alpha_quality=100, method=6, exact=True)
    print(f'{out}: land {land.mean():.3f} of the texels')


if __name__ == '__main__':
    main(*sys.argv[1:3])
