"""The two height levels of tools/make-relief.py (NumPy and Pillow)."""
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

spec = importlib.util.spec_from_file_location('make_relief', Path(__file__).resolve().parents[1] / 'make-relief.py')
T = importlib.util.module_from_spec(spec)
spec.loader.exec_module(T)


class Grid:
    def __init__(self, a):
        self.a = a
        self.height, self.width = a.shape

    def read(self, band, *, window, out_dtype):
        assert band == 1
        return self.a[tuple(slice(*pair) for pair in window)].astype(out_dtype)


class Relief(unittest.TestCase):
    def test_heights(self):
        a = np.arange(30 * 60).reshape(30, 60) - 700
        low, high = T.heights(Grid(a), block=20)
        self.assertTrue(np.array_equal(high, T.encode(np.maximum(0, a))))
        for y, row in enumerate(low):
            for x, m in enumerate(row):
                cell = a[y * 10:y * 10 + 10, x * 10:x * 10 + 10]
                self.assertEqual(m, T.encode(np.maximum(0, cell).mean()))
        for bad in (-99999, np.nan, 9100):
            with self.assertRaises(ValueError):
                T.heights(Grid(np.full((10, 10), bad)))

    def test_precision(self):
        a = np.arange(9001)
        x = T.encode(a) / 255
        back = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4) * 9000
        self.assertEqual(back[0], 0)
        self.assertEqual(back[-1], 9000)
        self.assertLess(np.abs(a - back).max(), 41)
        self.assertLess(np.abs(a[:101] - back[:101]).max(), 3)

    def test_border(self):
        a = np.arange(8 * 16).reshape(8, 16)
        for y in range(2):
            for x in range(4):
                t = T.tile(a, x, y, 4, 1)
                right = T.tile(a, (x + 1) % 4, y, 4, 1)
                self.assertTrue(np.array_equal(t[:, -2:], right[:, :2]))
                if y == 0:
                    below = T.tile(a, x, 1, 4, 1)
                    self.assertTrue(np.array_equal(t[-2:], below[:2]))
                k = 0 if y == 0 else -1
                self.assertTrue(np.array_equal(t[k, 1:-1], np.roll(a[k], 8)[4 * x:4 * x + 4]))

    def test_lossless(self):
        a = np.zeros((180, 360), dtype=np.uint8)
        a[31, 0] = 227
        with TemporaryDirectory() as dest:
            entry = T.level(a, Path(dest), 90, 2)
            self.assertEqual(entry, dict(deg=90, per=1, cols=4, rows=2, land=['0_0', '3_0']))
            for x in (0, 3):
                with Image.open(Path(dest) / f'{x}_0.webp') as image:
                    self.assertTrue(np.array_equal(image.getchannel('R'), T.tile(a, x, 0, 90, 2)))
