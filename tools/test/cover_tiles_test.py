"""Land cover packing, footprints and padding in tools/make-cover.py."""
import importlib.util
from itertools import product
from pathlib import Path
import unittest

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('make_cover', ROOT / 'make-cover.py')
T = importlib.util.module_from_spec(spec)
spec.loader.exec_module(T)


class Grid:
    def __init__(self, data):
        self.data = data
        self.height, self.width = data.shape

    def read(self, band, *, window):
        assert band == 1
        return self.data[tuple(slice(*pair) for pair in window)]


class Cover(unittest.TestCase):
    def test_all_blocks(self):
        blocks = list(product([0, 40, 50, 80, 100, 200], repeat=4))
        packed = T.encode(np.array(blocks, dtype=np.uint8).reshape(-1, 2))
        for block, byte in zip(blocks, packed.flat):
            n = int(byte)
            if 0 in block:
                self.assertEqual(n >> 4, 15)
                continue
            for bit, code in enumerate(block):
                self.assertEqual(n >> bit & 1, int(code in (80, 200)), block)
            if 200 in block:
                self.assertEqual(n >> 4, 14)
                continue
            # Inverse of the high nibble, as decoded in the shader.
            high = n >> 4
            u = sum(high >= index for index in (5, 9, 12, 14))
            self.assertEqual(u, block.count(50))
            self.assertEqual(high - u*(11-u)//2, block.count(40))
            self.assertEqual(n > 224, False)

    def test_padding_and_wrapping(self):
        data = np.full((32, 48), 200, np.uint8)
        data[9:26, -4:] = 50
        data[12:25, :3] = 40
        grid = Grid(data)

        def tile(x, y):
            return T.coast(T.tile(grid, x, y, core=16, border=8), radius=2)

        a, b, c = tile(2, 0), tile(0, 0), tile(0, 1)
        np.testing.assert_array_equal(a[:, -4:], b[:, :4])
        np.testing.assert_array_equal(b[-4:, :], c[:4, :])
        self.assertTrue(np.all(b[:2, :] >= 240))
        self.assertTrue(np.any(b < 240))

    def test_open_water_hands_back_to_the_colour_map(self):
        a = np.full((48, 48), 200, np.uint8)
        a[24:26, 24:26] = 100
        out = T.coast(a)
        self.assertEqual(out[6, 6], 0)
        self.assertEqual(out[6, 5], 239)
        self.assertTrue(np.all(T.coast(np.full_like(a, 200)) == 255))
        a[24:26, 24:26] = 80
        self.assertEqual(T.coast(a)[6, 6], 15)

    def test_saved_tiles_match_on_both_sides(self):
        def read(key):
            with Image.open(ROOT / 'land' / '5' / f'{key}.webp') as image:
                self.assertEqual(image.size, (1024, 1024))
                return np.asarray(image.getchannel('R'))
        np.testing.assert_array_equal(read('158_27')[:, -16:], read('159_27')[:, :16])
