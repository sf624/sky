"""Unit tests of tools/make-land-tiles.py: python3 -m unittest discover -s tools/test -p '*_test.py'"""
import importlib.util
import os
import struct
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('make_land_tiles', os.path.join(HERE, '..', 'make-land-tiles.py'))
T = importlib.util.module_from_spec(spec)
spec.loader.exec_module(T)


def ring(x0, y0, x1, y1, clockwise=True):
    """A rectangle of lon x0..x1 and lat y0..y1, closed, clockwise (an outer ring) or not (a hole)."""
    pts = [(x0, y0), (x0, y1), (x1, y1), (x1, y0), (x0, y0)]
    return pts if clockwise else pts[::-1]


def write_shp(path, polygons):
    """A polygon shapefile (.shp only) of `polygons`, each a list of rings."""
    recs = b''
    for i, rings in enumerate(polygons):
        pts = [p for r in rings for p in r]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        parts, at = [], 0
        for r in rings:
            parts.append(at)
            at += len(r)
        body = struct.pack('<i4d2i', 5, min(xs), min(ys), max(xs), max(ys), len(rings), len(pts))
        body += struct.pack(f'<{len(parts)}i', *parts) + b''.join(struct.pack('<2d', *p) for p in pts)
        recs += struct.pack('>2i', i + 1, len(body) // 2) + body
    head = struct.pack('>7i', 9994, 0, 0, 0, 0, 0, (100 + len(recs)) // 2)
    head += struct.pack('<2i4d4d', 1000, 5, -180, -90, 180, 90, 0, 0, 0, 0)
    with open(path, 'wb') as f:
        f.write(head + recs)


class ShapeTest(unittest.TestCase):
    def test_rings_and_their_sense(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'a.shp')
            write_shp(p, [[ring(0, 0, 10, 10), ring(2, 2, 4, 4, False)], [ring(20, 20, 21, 21)]])
            rings = T.shp_rings(p)
        self.assertEqual([s for _, s in rings], [1, -1, 1])
        self.assertEqual(rings[1][0].shape, (5, 2))

    def test_winding_land_hole_lake_island(self):
        # Land over the cells from 0 to 40 E, 0 to 40 N with a hole (a sea inlet) over 30-40 E, 30-40 N; a lake over
        # 10-20 E, 10-20 N with an island over 14-16 E, 14-16 N. One cell a degree; edges a fifth of a cell inside.
        land = [(np.array(ring(0.2, 0.2, 39.8, 39.8), float), 1), (np.array(ring(30.2, 30.2, 39.8, 39.8, False), float), -1)]
        lake = [(np.array(ring(10.2, 10.2, 19.8, 19.8), float), 1), (np.array(ring(14.2, 14.2, 15.8, 15.8, False), float), -1)]
        rings = land + [(q, -s) for q, s in lake]
        acc = np.zeros((180, 360), np.int8)
        T.winding(rings, 0, 180, 1, 360, acc)
        at = lambda lon, lat: acc[int(90 - lat), int(lon + 180)] > 0
        self.assertTrue(at(5.5, 5.5))
        self.assertFalse(at(35.5, 35.5))       # the hole
        self.assertFalse(at(12.5, 12.5))       # the lake
        self.assertTrue(at(15.5, 15.5))        # the island in the lake
        self.assertFalse(at(-5.5, 5.5))        # the sea
        self.assertEqual(int((acc > 0).sum()), 40 * 40 - 100 - 100 + 4)

    def test_counts_per_source_pixel(self):
        # A world of 4 x 2 source tiles of 6 pixels each (15 degrees a pixel, 5 a cell): land over the cells from
        # 30 W to 30 E and from the equator to 30 N, with a lake over one cell (0 to 5 E, 10 to 15 N).
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, 'land.shp')
            write_shp(p, [[ring(-29, 1, 29, 29)]])
            q = os.path.join(d, 'lakes.shp')
            write_shp(q, [[ring(0.5, 10.5, 4.5, 14.5)]])
            m = T.ne_cache(p, q, d, src=6, band=2)
            whole = np.vstack([np.hstack([m[T.NAMES[ty * 4 + tx]] for tx in range(4)]) for ty in range(2)])
        want = np.zeros((12, 24), int)
        want[4:6, 10:14] = 9
        want[5, 12] = 8
        np.testing.assert_array_equal(whole, want)


class LandTest(unittest.TestCase):
    def scene(self):
        """A coast: land (olive) on the left with a dark river, sea on the right, far out a patch of turbid brown
        water and an ice shelf; Natural Earth's land ends 2 pixels short of the coast."""
        rgb = np.zeros((40, 60, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[:, :20] = (90, 100, 50)
        rgb[10:12, :18] = (5, 8, 25)
        rgb[20:30, 35:45] = (120, 90, 60)
        rgb[0:3, 50:60] = (230, 235, 240)
        ne = np.zeros((40, 60), np.uint8)
        ne[:, :18] = 9
        return rgb, ne

    def test_colour_near_the_coast_map_far_out(self):
        rgb, ne = self.scene()
        share, a2, sure = T.land_share(rgb, ne)
        self.assertTrue((share[np.r_[0:10, 12:40], :20] == 1).all())   # land to the coast seen in the colour
        self.assertTrue((share[10:12, :18] == 0).all())                # the dark river is water
        self.assertTrue((share[20:30, 35:45] == 0).all())              # turbid water at sea is water
        self.assertTrue((share[0:3, 50:60] == 1).all())                # ice is land
        self.assertTrue(0 < a2[5, 20] < 1)                             # a soft coast

    def test_round_2_rule_without_the_map(self):
        rgb, _ = self.scene()
        share, a2, sure = T.land_share(rgb)
        self.assertTrue((share[20:30, 35:45] == 1).all())

    def test_fill_from_the_land_further_in(self):
        rgb, ne = self.scene()
        share, a2, sure = T.land_share(rgb, ne)
        filled, core = T.fill(rgb, share, sure)
        np.testing.assert_allclose(filled[30:35, 5:10], rgb[30:35, 5:10])
        np.testing.assert_allclose(filled[10:12, 5:12], np.broadcast_to([90, 100, 50], (2, 7, 3)), atol=1)
        np.testing.assert_allclose(filled[25, 22], [90, 100, 50], atol=1)

    def test_atoll_keeps_its_colour(self):
        rgb = np.zeros((64, 64, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[30:33, 30:33] = (200, 190, 150)
        share, a2, sure = T.land_share(rgb, np.ones((64, 64), np.uint8))
        filled, core = T.fill(rgb, share, sure)
        self.assertFalse(core.any())
        np.testing.assert_allclose(filled[31, 31], [200, 190, 150], atol=1)


if __name__ == '__main__':
    unittest.main()
