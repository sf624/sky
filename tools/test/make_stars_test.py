"""Unit tests of tools/make-stars.py, without the network (standard library only):
python3 -m unittest discover -s tools/test -p 'make_stars_test.py'

The script's own path from the chosen stars to the file (encode, and main with --out) is run on stars given
here, and on every record of data/stars.bin read back as the page reads it (buildStars in js/stars.js)."""
import contextlib
import importlib.util
import io
import os
import struct
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True  # no __pycache__ beside the script
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
spec = importlib.util.spec_from_file_location('make_stars', os.path.join(HERE, '..', 'make-stars.py'))
T = importlib.util.module_from_spec(spec)
spec.loader.exec_module(T)


def read(data):
    """The records as the page reads them (js/stars.js): ra and dec in degrees, V, B-V."""
    out = []
    for i in range(0, len(data) - 5, 6):
        ra, dec, v, bv = struct.unpack_from('<HHBB', data, i)
        out.append({'ra': ra / 65536 * 360, 'dec': dec / 65535 * 180 - 90, 'v': v / 255 * 8 - 1.5, 'bv_used': bv / 255 * 2.5 - 0.5})
    return out


STARS = [
    # Sirius, Canopus, a star past the clamps (V and B-V), a right ascension a hair under 360 degrees.
    {'qid': 'Q3409', 'ra': 101.287155, 'dec': -16.716116, 'v': -1.46, 'bv_used': 0.0},
    {'qid': 'Q80174', 'ra': 95.987958, 'dec': -52.695661, 'v': -0.74, 'bv_used': 0.15},
    {'qid': 'Q1', 'ra': 10.0, 'dec': 89.9, 'v': 7.2, 'bv_used': 2.6},
    {'qid': 'Q2', 'ra': 359.9999, 'dec': -90.0, 'v': -2.0, 'bv_used': -0.7},
]


class Encode(unittest.TestCase):
    def test_six_bytes_per_star_little_endian_in_the_rows_order(self):
        data = T.encode(STARS)
        self.assertIsInstance(data, bytes)
        self.assertEqual(len(data), 6 * len(STARS))
        # Sirius: 101.287155 / 360 * 65536 = 18438.6 -> 18439 = 0x4807; (90 - 16.716116) / 180 * 65535 = 26681.4 -> 0x6839;
        # (-1.46 + 1.5) / 8 * 255 = 1.3 -> 1; B-V 0 -> 0.5 / 2.5 * 255 = 51 = 0x33. The first record of data/stars.bin.
        self.assertEqual(data[:6], bytes([0x07, 0x48, 0x39, 0x68, 0x01, 0x33]))
        with open(os.path.join(ROOT, 'data', 'stars.bin'), 'rb') as f:
            self.assertEqual(f.read(6), data[:6])
        back = read(data)
        for r, b in zip(STARS[:2], back[:2]):
            self.assertAlmostEqual(r['ra'], b['ra'], delta=360 / 65536)
            self.assertAlmostEqual(r['dec'], b['dec'], delta=180 / 65535)
            self.assertAlmostEqual(r['v'], b['v'], delta=8 / 255)
            self.assertAlmostEqual(r['bv_used'], b['bv_used'], delta=2.5 / 255)
        # Clamped: V to 6.5 and -1.5, B-V to 2.0 and -0.5; 360 degrees is 0.
        self.assertEqual(data[12 + 4:12 + 6], bytes([255, 255]))
        self.assertEqual(data[18:24], bytes([0, 0, 0, 0, 0, 0]))

    def test_every_record_of_data_stars_bin_read_as_the_page_reads_it_encodes_to_the_same_bytes(self):
        with open(os.path.join(ROOT, 'data', 'stars.bin'), 'rb') as f:
            data = f.read()
        self.assertEqual(len(data) % 6, 0)
        self.assertEqual(T.encode(read(data)), data)


class Main(unittest.TestCase):
    def test_out_writes_the_bytes_as_they_are(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, 'stars.bin')
            build, argv = T.build, sys.argv
            T.build = lambda log=print: STARS  # the chosen stars, without the network
            sys.argv = ['make-stars.py', '--offline', '--cache', d, '--out', out]
            said = io.StringIO()
            try:
                with contextlib.redirect_stdout(said):
                    T.main()
            finally:
                T.build, sys.argv = build, argv
            with open(out, 'rb') as f:
                self.assertEqual(f.read(), T.encode(STARS))
            self.assertIn('stars: 4, 24 bytes', said.getvalue())


if __name__ == '__main__':
    unittest.main()
