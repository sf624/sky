"""Unit tests of tools/make-land-tiles.py: python3 -m unittest discover -s tools/test -p '*_test.py'"""
import importlib.util
import io
import os
import struct
import tempfile
import unittest
import zlib

import numpy as np
from PIL import Image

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


def write_tiff(a, big=False, tile=None, rows=None, deflate=False, predictor=1, per=None, order='<', top=90.0):
    """A one-band 8-bit TIFF of `a` (strips of `rows` rows, or tiles of `tile` squared), optionally georeferenced."""
    h, w = a.shape
    blocks = []
    if tile:
        for y in range(0, h, tile):
            for x in range(0, w, tile):
                b = np.zeros((tile, tile), np.uint8)
                part = a[y:y + tile, x:x + tile]
                b[:part.shape[0], :part.shape[1]] = part
                blocks.append(b)
    else:
        rows = rows or h
        blocks = [a[y:y + rows] for y in range(0, h, rows)]
    datas = []
    for b in blocks:
        if predictor == 2:
            b = np.diff(b.astype(np.int16), axis=1, prepend=0).astype(np.uint8)
        raw = np.ascontiguousarray(b).tobytes()
        datas.append(zlib.compress(raw) if deflate else raw)
    off_fmt, cnt_fmt = ('Q', 16) if big else ('I', 4)
    entries = [(256, 4, [w]), (257, 4, [h]), (258, 3, [8]), (259, 3, [8 if deflate else 1]), (262, 3, [1]),
               (277, 3, [1]), (317, 3, [predictor])]
    if tile:
        entries += [(322, 3, [tile]), (323, 3, [tile]), (324, cnt_fmt, None), (325, cnt_fmt, [len(d) for d in datas])]
    else:
        entries += [(273, cnt_fmt, None), (278, 3, [rows]), (279, cnt_fmt, [len(d) for d in datas])]
    if per:
        entries += [(33550, 12, [1 / per, 1 / per, 0.0]), (33922, 12, [0.0, 0.0, 0.0, -180.0, top, 0.0])]
    entries.sort()
    fmt = {3: 'H', 4: 'I', 12: 'd', 16: 'Q'}
    head = 16 if big else 8
    esize, inline = (20, 8) if big else (12, 4)
    ifd_size = (8 if big else 2) + esize * len(entries) + (8 if big else 4)
    extra_at = head + ifd_size
    extra = b''
    data_at = None
    # Values that do not fit inline go after the IFD; the data after them.
    sizes = {t: struct.calcsize(order + fmt[k] * len(v if v is not None else datas)) for t, k, v in entries}
    data_at = extra_at + sum(s for t, s in sizes.items() if s > inline)
    offsets, at = [], data_at
    for d in datas:
        offsets.append(at)
        at += len(d)
    out_entries = b''
    for t, k, v in entries:
        v = offsets if v is None else v
        packed = struct.pack(order + fmt[k] * len(v), *v)
        if len(packed) > inline:
            val = struct.pack(order + ('Q' if big else 'I'), extra_at + len(extra))
            extra += packed
        else:
            val = packed.ljust(inline, b'\0')
        out_entries += struct.pack(order + ('HHQ' if big else 'HHI'), t, k, len(v)) + val
    mark = b'II' if order == '<' else b'MM'
    if big:
        header = mark + struct.pack(order + 'HHHQ', 43, 8, 0, head)
        ifd = struct.pack(order + 'Q', len(entries)) + out_entries + struct.pack(order + 'Q', 0)
    else:
        header = mark + struct.pack(order + 'HI', 42, head)
        ifd = struct.pack(order + 'H', len(entries)) + out_entries + struct.pack(order + 'I', 0)
    assert len(header) + len(ifd) == extra_at and extra_at + len(extra) == data_at
    return header + ifd + extra + b''.join(datas)


class TiffTest(unittest.TestCase):
    def setUp(self):
        self.a = np.random.default_rng(1).integers(0, 256, (37, 53), dtype=np.uint8)

    def read(self, data, r0=0, r1=None):
        f = io.BytesIO(data)
        lay = T.tiff_layout(f)
        return T.tiff_rows(f, lay, r0, r1 or lay['height'], {}), lay

    def test_layouts(self):
        for kw in [{}, {'rows': 5}, {'rows': 5, 'deflate': True}, {'rows': 7, 'deflate': True, 'predictor': 2},
                   {'big': True, 'tile': 16}, {'big': True, 'tile': 16, 'deflate': True, 'predictor': 2},
                   {'tile': 16, 'order': '>'}, {'big': True, 'rows': 4, 'order': '>', 'deflate': True}]:
            with self.subTest(**kw):
                got, lay = self.read(write_tiff(self.a, **kw))
                self.assertEqual((lay['width'], lay['height']), (53, 37))
                np.testing.assert_array_equal(got, self.a)

    def test_rows_across_blocks(self):
        data = write_tiff(self.a, big=True, tile=16, deflate=True)
        f = io.BytesIO(data)
        lay = T.tiff_layout(f)
        cache = {}
        for r0, r1 in [(0, 3), (3, 20), (20, 37), (14, 18)]:
            np.testing.assert_array_equal(T.tiff_rows(f, lay, r0, r1, cache), self.a[r0:r1])

    def test_lzw_through_pillow(self):
        buf = io.BytesIO()
        Image.fromarray(self.a).save(buf, 'TIFF', compression='tiff_lzw')
        got, lay = self.read(buf.getvalue())
        self.assertEqual(lay['compression'], 5)
        np.testing.assert_array_equal(got, self.a)

    def test_grid(self):
        # 4.2 cells a source pixel: source tiles of 10 pixels (9 degrees each) give 0.4667 cells a degree.
        per = 4.2 * 10 / 90
        lay = T.tiff_layout(io.BytesIO(write_tiff(np.zeros((42, 168), np.uint8), rows=21, per=per, top=45.0)))
        self.assertAlmostEqual(T.lc_grid(lay, 10), 45.0)
        with self.assertRaises(ValueError):
            T.lc_grid(lay, 20)
        lay['tiepoint'] = (0.0, 0.0, 0.0, -180.0, 44.0, 0.0)
        with self.assertRaises(ValueError):
            T.lc_grid(lay, 10)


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


class LandMapTest(unittest.TestCase):
    def test_overlap(self):
        w = T.overlap(21, 5)
        np.testing.assert_array_equal(w.sum(0), [21] * 5)
        np.testing.assert_array_equal(w.sum(1), [5] * 21)
        self.assertEqual(w[4, 0], 1)          # the fifth cell: 4/5 in the first pixel, 1/5 in the second
        self.assertEqual(w[4, 1], 4)

    def test_shares_by_area(self):
        # Source tiles of 10 pixels (9 degrees); the map from 45 N to 45 S, 0.4667 cells a degree (4.2 a pixel).
        src, per = 10, 4.2 * 10 / 90
        rng = np.random.default_rng(3)
        cells = rng.choice([0, 10, 80, 200], size=(42, 168), p=[0.1, 0.5, 0.2, 0.2]).astype(np.uint8)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'm.tif')
            with open(path, 'wb') as f:
                f.write(write_tiff(cells, big=True, tile=16, deflate=True, per=per, top=45.0))
            lc, lv = T.lc_cache(path, d, src=src, groups=1)
            whole = lambda m: np.vstack([np.hstack([m[T.NAMES[ty * 4 + tx]] for tx in range(4)]) for ty in range(2)])
            got_lc, got_lv = whole(lc), whole(lv)
        fine = lambda m: np.repeat(np.repeat(m, 5, 0), 5, 1).reshape(10, 21, 40, 21).mean((1, 3))
        land = (cells != 0) & (cells != 80) & (cells != 200)
        np.testing.assert_allclose(got_lc[5:15] / 255, fine(land), atol=0.5 / 255 + 1e-6)
        np.testing.assert_allclose(got_lv[5:15] / 255, fine(cells != 0), atol=0.5 / 255 + 1e-6)
        self.assertFalse(got_lv[:5].any() or got_lv[15:].any())


class JoinTest(unittest.TestCase):
    """The land map and Natural Earth joined: a world of source tiles of 100 pixels (0.9 degrees each), the map from
    45 N to 45 S with its data's last latitudes there and a ramp of 4.5 degrees (5 pixels)."""

    def setUp(self):
        self.saved = T.LC_N, T.LC_S, T.RAMP
        T.LC_N, T.LC_S, T.RAMP = 45.0, -45.0, 4.5

    def tearDown(self):
        T.LC_N, T.LC_S, T.RAMP = self.saved

    def build(self):
        src, per = 100, 4.2 * 100 / 90
        cells = np.full((420, 1680), 200, np.uint8)
        cell = lambda lon, lat: (int(round((45 - lat) * per)), int(round((lon + 180) * per)))
        def box(lon0, lat0, lon1, lat1, v):
            (r1, c0), (r0, c1) = cell(lon0, lat0), cell(lon1, lat1)
            cells[max(r0, 0):r1, c0:c1] = v
        box(-90, -20, -45, 20, 10)            # a continent in both maps, the map's 1.8 degrees further east
        box(-88.2, -20, -43.2, 20, 10)
        cells[:, cell(-90, 0)[1]:cell(-88.2, 0)[1]] = 200
        box(0, 36, 18, 45, 10)                # land across the map's last latitude (both maps)
        box(140, -10, 144, -6, 10)            # an island only the map has
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'm.tif')
            with open(path, 'wb') as f:
                f.write(write_tiff(cells, big=True, tile=64, deflate=True, per=per, top=45.0))
            land, lakes = os.path.join(d, 'land.shp'), os.path.join(d, 'lakes.shp')
            write_shp(land, [[ring(-90, -20, -45, 20)], [ring(0, 36, 18, 54)], [ring(90, 0, 94.5, 4.5)],
                             [ring(-150, 0, -145.5, 4.5)]])
            write_shp(lakes, [[ring(91, 1, 92, 2)]])
            # The image: land colour, with its own flat open sea over a strip of Natural Earth's island and of the
            # map's continent.
            img = np.zeros((2 * src, 4 * src, 3), np.uint8)
            img[:] = (90, 100, 50)
            at = lambda lon, lat: (int((90 - lat) / 0.9), int((lon + 180) / 0.9))
            img[at(0, 4.5)[0]:at(0, 2.7)[0], at(93.6, 0)[1]:at(94.5, 0)[1]] = T.SEA
            img[at(0, 4.5)[0]:at(0, 2.7)[0], at(-81, 0)[1]:at(-80.1, 0)[1]] = T.SEA
            # An island of Natural Earth's where the image shows water only: dark water and a reef's turquoise.
            img[at(0, 6.3)[0]:at(0, -1.8)[0], at(-151.2, 0)[1]:at(-144, 0)[1]] = (0, 0, 8)
            img[at(0, 2.7)[0]:at(0, 1.8)[0], at(-148.5, 0)[1]:at(-147.6, 0)[1]] = (12, 67, 74)
            rgb = {T.NAMES[ty * 4 + tx]: img[ty * src:(ty + 1) * src, tx * src:(tx + 1) * src] for ty in range(2) for tx in range(4)}
            m = T.mask_cache(path, land, lakes, d, rgb, src=src, band=50)
            whole = np.vstack([np.hstack([m[T.NAMES[ty * 4 + tx]] for tx in range(4)]) for ty in range(2)])
        return whole.astype(np.float32) / 255

    def test_join(self):
        m = self.build()
        px = lambda lon, lat: m[int((90 - lat) / 0.9), int((lon + 180) / 0.9)]
        self.assertEqual(px(-89.5, 0), 0)     # the map decides on its continent: its west coast
        self.assertEqual(px(-44.5, 0), 1)
        self.assertEqual(px(92, 3), 1)        # an island it leaves out: Natural Earth's, with its lake
        self.assertEqual(px(91.5, 1.5), 0)
        self.assertEqual(px(142, -8), 1)      # an island only the map has
        self.assertEqual(px(9, 40), 1)        # land across the last latitude: whole on both sides, mixed between
        self.assertEqual(px(9, 50), 1)
        col = m[int((90 - 54) / 0.9):int((90 - 36) / 0.9), int((9 + 180) / 0.9)]
        self.assertTrue((col == 1).all())
        coast = m[int((90 - 50) / 0.9):int((90 - 40) / 0.9), int((18 + 180) / 0.9) - 1:int((18 + 180) / 0.9) + 2]
        self.assertTrue((np.abs(np.diff(coast, axis=0)) <= 0.25).all())
        self.assertEqual(px(9, 60), 0)        # beyond: sea in both
        self.assertEqual(px(94, 3.5), 0)      # the image's open sea cuts Natural Earth's land
        self.assertEqual(px(93.1, 3.5), 1)
        self.assertEqual(px(-80.5, 3.5), 1)   # but not the map's
        self.assertEqual(px(-148, 2), 0)      # an island of which the image shows no colour of land is dropped
        self.assertEqual(px(-146, 3.5), 0)

    def test_open_sea_and_its_halo(self):
        rgb = np.zeros((9, 12, 3), np.uint8)
        rgb[:] = (90, 100, 50)
        rgb[:, :4] = T.SEA
        rgb[:, 4] = (10, 15, 30)              # the JPEG's halo next to the sea
        rgb[:, 9] = (12, 18, 32)              # dark land away from it
        got = T.open_sea(rgb)
        self.assertTrue(got[:, :5].all())
        self.assertFalse(got[:, 5:].any())


class AlphaTest(unittest.TestCase):
    def scene(self):
        """A coast: land (olive) on the left, sea on the right, with a strip of sea-blue pixels that the map calls land
        and a brown river that the map calls water."""
        rgb = np.zeros((40, 40, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[:, :20] = (90, 100, 50)
        rgb[:, 17:20] = (3, 8, 30)          # sea-coloured fringe on the map's land
        rgb[10:12, :17] = (120, 90, 60)     # turbid river on the map's water
        cells = np.zeros((40, 40), np.uint8)
        cells[:, :20] = 255
        cells[:, 20] = 102                    # the coast inside a pixel
        cells[10:12, :17] = 0
        return rgb, cells

    def test_the_map_decides(self):
        rgb, cells = self.scene()
        share, a2, sure = T.land_share(rgb, cells)
        np.testing.assert_allclose(a2[:, 20], 0.4)
        self.assertTrue((a2[10:12, :17] == 0).all())
        self.assertTrue((a2[:, 17:20] == 1).all())
        self.assertFalse(sure[:, 17:20].any())

    def test_no_sea_coloured_fringe_on_land(self):
        rgb, cells = self.scene()
        share, a2, sure = T.land_share(rgb, cells)
        filled, core = T.fill(rgb, share, sure)
        fringe = filled[20:30, 17:21]
        np.testing.assert_allclose(fringe, np.broadcast_to([90, 100, 50], fringe.shape), atol=1)
        # Under the river the colour is the land's on each side, not the river's.
        np.testing.assert_allclose(filled[10:12, 5:12], np.broadcast_to([90, 100, 50], (2, 7, 3)), atol=1)
        np.testing.assert_array_equal(filled[30:35, 5:10], rgb[30:35, 5:10])

    def test_ice_shelf_is_land(self):
        rgb, cells = self.scene()
        rgb[30:40, 30:40] = (235, 240, 245)
        share, a2, sure = T.land_share(rgb, cells)
        self.assertTrue((share[30:40, 30:40] == 1).all())
        self.assertTrue(sure[30:40, 30:40].all())

    def test_polar_sea(self):
        # North of POLE_SEA the image's seam (white smears, ice by the colour) is the open sea; the cache is untouched.
        with tempfile.TemporaryDirectory() as d:
            a = np.full((900, 900, 3), 240, np.uint8)
            np.save(os.path.join(d, 'D1.npy'), a)
            np.save(os.path.join(d, 'D2.npy'), a)
            got = T.raw(d, d, 'D1')
            edge = int(round((90 - T.POLE_SEA) * 10))
            self.assertTrue((got[:edge] == T.SEA).all() and (got[edge:] == 240).all())
            self.assertTrue((got[edge - 2:edge + 2, 1:3] == [[T.SEA] * 2] * 2 + [[[240] * 3] * 2] * 2).all())
            self.assertTrue((got[edge - 1] == T.SEA).all() and (got[edge] == 240).all())
            self.assertFalse(T.land_share(got[:edge])[0].any())
            # As full_rows() reads them, row by row.
            src = {n: T.raw(d, d, 'D1' if n.endswith('1') else 'D2') for n in T.NAMES}
            self.assertTrue((T.full_rows(src, edge - 1, 2, 900)[:, :, 0] == [[T.SEA[0]] * 3600, [240] * 3600]).all())
            self.assertTrue((np.load(os.path.join(d, 'D1.npy')) == 240).all())
            self.assertTrue((T.raw(d, d, 'D2') == 240).all())

    def test_atoll_keeps_its_colour(self):
        rgb = np.zeros((64, 64, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[30:33, 30:33] = (200, 190, 150)
        cells = np.zeros((64, 64), np.uint8)
        cells[30:33, 30:33] = 255
        share, a2, sure = T.land_share(rgb, cells)
        filled, core = T.fill(rgb, share, sure)
        self.assertFalse(core.any())
        np.testing.assert_allclose(filled[31, 31], [200, 190, 150], atol=1)

    def test_round_2_rule_without_the_map(self):
        rgb, _ = self.scene()
        share, a2, sure = T.land_share(rgb)
        self.assertTrue((share[10:12, :17] == 1).all())      # the turbid river counts as land
        self.assertTrue((share[:, 17:20] == 0).all())        # the fringe counts as sea
        self.assertTrue(0 < a2[0, 16] < 1)


class WaterTest(unittest.TestCase):
    def test_own_colour(self):
        c = lambda *v: float(T.own_colour(np.array([v], np.uint8))[0])
        self.assertEqual(c(*T.SEA), 0)
        for v in [(0, 0, 8), (1, 1, 13), (1, 3, 8), (5, 9, 21), (0, 4, 12), (0, 0, 0)]:
            self.assertEqual(c(*v), 0, v)                 # dark blue, like the open sea or darker
        for v in [(98, 78, 38), (12, 67, 74), (12, 12, 8), (0, 16, 8), (116, 92, 52), (8, 32, 16), (120, 140, 170)]:
            self.assertEqual(c(*v), 1, v)                 # brown, turquoise, tea-black, green, pale
        self.assertTrue(0 < c(4, 4, 0) < 1)

    def scene(self):
        """Land on the left; a brown river mouth into measured dark water, then the image's flat open sea."""
        rgb = np.zeros((40, 80, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[:, :20] = (90, 100, 50)
        rgb[:, 20:50] = (0, 0, 8)
        rgb[10:20, 10:50] = (98, 78, 38)
        rgb[:, 50] = (8, 12, 28)                          # the JPEG's halo at the painted sea
        share = np.zeros((40, 80), np.float32)
        share[:, :20] = 1
        share[10:20, :18] = 0
        share[10:20, 18:20] = 0.5
        return rgb, share

    def test_water_colour(self):
        rgb, share = self.scene()
        got, wet = T.water_colour(rgb, share)
        np.testing.assert_array_equal(got[:, 60:], np.broadcast_to(T.SEA, (40, 20, 3)))
        np.testing.assert_allclose(got[30:, 24:40], np.broadcast_to(T.SEA, (10, 16, 3)), atol=0.01)   # dark: the sea's
        np.testing.assert_allclose(got[14, 25:40], np.broadcast_to([98, 78, 38], (15, 3)), atol=1)    # brown kept
        np.testing.assert_allclose(got[14, 10:16], np.broadcast_to([98, 78, 38], (6, 3)), atol=1)     # up the river
        self.assertTrue(wet[14, 25] and not wet[30, 30] and not wet[14, 70])
        self.assertFalse(wet[0, 5])                       # land is not wet
        # Where it meets the painted sea: from brown to SEA over a few pixels, not in one step (brown is 0.12 of red,
        # in linear light; a reef's edge stays nearly as sharp as the image's).
        steps = np.abs(np.diff(T.to_linear(got[14, 40:62]), axis=0)).max()
        self.assertLess(steps, 0.09)
        self.assertGreater(np.abs(got[14, 48] - T.SEA).max(), 5)

    def test_reef_rim_kept(self):
        """A reef's rim two pixels wide among the painted open sea keeps its colour: the hand-over ramp is for wide
        water, and a dim rim within the open sea's halo is not that halo. The halo's own ringing stays the sea's."""
        rgb = np.zeros((40, 40, 3), np.uint8)
        rgb[:] = T.SEA
        rgb[10:30, 10:12] = (12, 67, 74)
        rgb[10:30, 25:27] = (4, 20, 30)                   # dim, within WATER_D of SEA
        rgb[20, 33] = (2, 10, 26)                         # the JPEG's ringing
        share = np.zeros((40, 40), np.float32)
        got, wet = T.water_colour(rgb, share)
        np.testing.assert_allclose(got[20, 10:12], [[12, 67, 74]] * 2, atol=2)
        self.assertGreater(np.abs(got[20, 25] - T.SEA).max(), 8)
        np.testing.assert_allclose(got[20, 33], T.SEA, atol=0.01)
        self.assertTrue(wet[20, 10] and wet[20, 25] and not wet[20, 33])

    def test_water_shown_as_land_takes_the_water_near_it(self):
        """A side channel that the map calls water and the image shows as forest, off a brown river."""
        rgb = np.zeros((40, 60, 3), np.uint8)
        rgb[:] = (20, 40, 15)
        rgb[10:20] = (98, 78, 38)
        share = np.ones((40, 60), np.float32)
        share[10:20] = 0
        share[20:30, 30:33] = 0                           # the side channel, the colour of the forest
        _, _, sure = T.land_share(rgb, (share * 255).astype(np.uint8))
        land, _ = T.fill(rgb, share, sure)
        got, wet = T.water_colour(rgb, share, land)
        # Near the river it takes the river's colour, not the forest's; far up it, with no water of its own colour
        # near, the open sea's.
        self.assertGreater(got[21, 31, 0], 70)
        self.assertLess(abs(got[21, 31, 1] - got[21, 31, 0] * 78 / 98), 6)
        np.testing.assert_allclose(got[29, 31], T.SEA, atol=8)
        np.testing.assert_allclose(got[14, 30], [98, 78, 38], atol=1)
        self.assertTrue(wet[21, 31])

    def test_texel_colour_is_the_mean(self):
        rgb, share = self.scene()
        _, _, sure = T.land_share(rgb, (share * 255).astype(np.uint8))
        filled, _ = T.fill(rgb, share, sure)
        wcol, _ = T.water_colour(rgb, share)
        col = share[..., None] * filled + (1 - share[..., None]) * wcol
        np.testing.assert_allclose(col[0, 5], [90, 100, 50], atol=1)
        np.testing.assert_allclose(col[14, 19], 0.5 * (filled[14, 19] + wcol[14, 19]), atol=1e-3)



class BasesTest(unittest.TestCase):
    def test_bases(self):
        self.assertEqual(T.parse_bases(None), {})
        self.assertEqual(T.parse_bases(['2=https://example.org/land']), {2: 'https://example.org/land/'})
        with self.assertRaises(ValueError):
            T.parse_bases(['3=x'])


class PlacesTest(unittest.TestCase):
    def test_segments_across_180_degrees(self):
        # Columns wrap round the four source tiles: from the last tile's end into the first's start.
        self.assertEqual(T.segments(4 * 10 - 3, 6, 10, True), [(3, 7, 10, 0), (0, 0, 3, 3)])
        self.assertEqual(T.segments(-2, 4, 10, True), [(3, 8, 10, 0), (0, 0, 2, 2)])

    def test_segments_at_the_poles(self):
        # Rows past a pole hold the first or last row, one at a time; inside, whole runs.
        self.assertEqual(T.segments(-2, 4, 10, False), [(0, 0, 1, 0), (0, 0, 1, 1), (0, 0, 2, 2)])
        self.assertEqual(T.segments(18, 4, 10, False), [(1, 8, 10, 0), (1, 9, 10, 2), (1, 9, 10, 3)])

    def test_region_across_180_degrees_and_a_pole(self):
        n = 4
        src = {name: np.full((n, n), i, np.uint8) for i, name in enumerate(T.NAMES)}
        for name in T.NAMES:
            src[name] = src[name] * 10 + np.arange(n, dtype=np.uint8)[:, None]   # row in the tile, the tile's index
        was = T.SRC
        T.SRC = n
        try:
            out = T.region(src, -1, 4 * n - 2, 4)
        finally:
            T.SRC = was
        # Row -1 holds row 0; columns -2, -1 are tile D1's last two, 0, 1 tile A1's first two.
        self.assertEqual(out[:, 0].tolist(), [30, 30, 31, 32])
        self.assertEqual(out[:, 2].tolist(), [0, 0, 1, 2])


if __name__ == '__main__':
    unittest.main()
