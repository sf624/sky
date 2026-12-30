#!/usr/bin/env python3
"""Build two periodic ground materials from a fixed seed, in metres.

Use python3 tools/make-parcels.py land/parcels.webp. Requires NumPy
and Pillow. The red channel holds built-up areas and alpha holds fields.
Both describe variation around the colour map, with 128 as neutral.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

SIZE, REGIONS, METRES = 1536, 6, 2.25


def plots(rng, at, lengths):
    """Index, distance to first edge, length. Vary each row or column."""
    edges = np.cumsum(rng.uniform(*lengths, 256)) - 1600
    k = np.searchsorted(edges, at)
    return k, at - edges[k - 1], edges[k] - edges[k - 1]


def town(rng, x, y):
    # One street serves two rows of houses, a group of sheds or a park.
    # Pick by block, so a single street does not repeat the same roofs.
    j, b, h = plots(rng, y, (39, 88))
    i, a, w = plots(rng, x + rng.uniform(-27, 27, 256)[j // 4], (100, 245))
    block = i + 256*j

    def blocks():
        return rng.random(256 * 256)[block]

    district = blocks()
    sheds = district < 0.115
    green = district > 0.95
    width = np.where(sheds, 43+47*blocks(), 11+10*blocks())
    lots = np.maximum(1, np.rint(w/width)).astype(int)
    door = a * lots / w
    street = (b < np.where(j % 6 == 0, 11, 5)) | (a < np.where(i % 4 == 0, 12, 6))
    back = (b > 0.5*h) & ~sheds
    depth = np.where(back, h-b, b)
    lot = (2 * (block*24 + door.astype(int)) + back).astype(int)

    def sites():
        return rng.random(2 * 24 * 256 * 256)[lot]

    side = door - np.floor(door) - 0.5
    road = np.where((i % 4 == 0) & (a < 12), 0.16, -0.15)
    yard = -0.25 + 0.23*sites() + 0.10*sheds
    margin = np.where(sheds, 8, 5) + 3.8 * sites()
    roof = ((np.abs(side) < 0.30+0.13*sites()) & (depth > margin)
            & (depth < np.where(sheds, h-5, 0.5*h-1))
            & (depth < margin + np.where(sheds, 24+31*sites(), 7+9*sites()))
            & (sites() > 0.11) & ~green)
    tone = (sites()-0.5)*1.25 + 0.18 + 0.18*sheds
    tone += np.where(sites() < 0.048, 0.58, 0) + np.sign(side)*0.12
    return np.where(street, road, np.where(roof, tone, yard-0.28*green))


def fields(rng, x, y):
    # A strip of fields often shares the same crop and access road.
    scale = rng.uniform(0.7, 1.7)
    j, b, _ = plots(rng, y / scale, (60, 180))
    i, a, _ = plots(rng, x / scale + rng.uniform(-80, 80, 256)[j], (21, 80))
    value = rng.normal(0, 0.13, (256, 256))[i, j] + rng.normal(0, 0.09, 256)[j]
    edge = np.minimum(a, b)
    track = (j % 3 == 0) & (b < 4.5)
    return np.where(track, 0.12, np.where(edge < 1.9, -0.17, value))


def make():
    rng = np.random.default_rng(9845)
    n, step = SIZE, SIZE // REGIONS
    first = np.full((n,n), np.inf)
    second = first.copy()
    along, across = np.empty_like(first), np.empty_like(first)
    # Periodic Voronoi districts. Every point in a district uses the
    # same survey axes. Some of the borders carry wider roads.
    dx, dy = np.mgrid[-2*step:2*step, -2*step:2*step]
    for i in range(REGIONS):
        for j in range(REGIONS):
            x, y = rng.uniform(-0.31, 0.31, 2) * step
            a, b = dx - x, dy - y
            dist = np.hypot(a,b)
            u, v = (i*step+dx) % n, (j*step+dy) % n
            best = first[u,v]
            second[u,v] = np.minimum(second[u,v], np.maximum(best, dist))
            mask = dist < best
            first[u,v] = np.minimum(best,dist)
            angle = rng.normal(0, 0.35)
            cs, sn = np.cos(angle), np.sin(angle)
            at = u[mask], v[mask]
            along[at] = (a[mask]*cs+b[mask]*sn)*METRES + i*147
            across[at] = (b[mask]*cs-a[mask]*sn)*METRES + j*115
    x, y = along, across
    urban = town(rng,x,y)
    rural = fields(rng,x,y)
    road = second - first < 2.0
    urban[road] = -0.10
    rural[road] = -0.08
    rgb = np.clip(np.rint(128 + (urban-urban.mean())*108), 1, 254).astype(np.uint8)
    alpha = np.clip(np.rint(128 + (rural-rural.mean())*170), 1, 254).astype(np.uint8)
    return Image.fromarray(np.stack((rgb, rgb, rgb, alpha), axis=-1))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dest', type=Path)
    args = parser.parse_args()
    make().save(args.dest, quality=80, method=5)
