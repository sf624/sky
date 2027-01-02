# Third-party notices

The page includes the following code and data by others (BSD-3-Clause, CC0-1.0, MIT, the Unlicense, a CIE data set that asks for a citation, NASA's Blue Marble, which asks for a credit, Copernicus Global Land Service's Land Cover map, under CC BY 4.0, Natural Earth, in the public domain, and optional GSI imagery under the Public Data License). Their license texts, and the attributions and citations they ask for, are reproduced below. The rest of the project is under the MIT license in [LICENSE](LICENSE).

## Code

| Component | Version | License | Included as |
| --- | --- | --- | --- |
| [Hash without Sine](https://www.shadertoy.com/view/4djSRW), by David Hoskins | 2014 | MIT | `hash` (hash12) in `glsl/hash.glsl` (included by `glsl/scene/helpers.glsl`, a part of the scene's shader, and by `mean.glsl`, `show.glsl` and `enlarge.glsl`), `hash3` (hash13) in `glsl/scene/night.glsl`, and `hash` (hash12) and `hash2` (hash22) in `glsl/aurora.glsl` |
| [Tex2DCatmullRom.hlsl](https://gist.github.com/TheRealMJP/c83b8c0f46b63f3a88a5986f4fa982b1), by MJP | gist of 2016 | MIT | the weights and the nine bilinear reads of the Catmull-Rom filter in the shader `glsl/mean.glsl`, in GLSL |
| [hash-prospector](https://github.com/skeeto/hash-prospector), by Chris Wellons: `lowbias32` | master branch, read 2026-11-16 | Unlicense | `ihash` in `glsl/ihash.glsl` (included by `glsl/noise.glsl`, `rolls.glsl`, `ice.glsl`, `waves.glsl`, `far.glsl` and `scene/helpers.glsl`, a part of the scene's shader) |
| [Mulberry32](https://gist.github.com/tommyettinger/46a874533244883189143505d203312c), by Tommy Ettinger: `mulberry32.c` | 2017, read 2026-11-21 | CC0-1.0 | the seeded `Math.random` of the capture harness, `tools/lib/inpage.mjs` (tools only; not served), in JavaScript |
| [FidelityFX Super Resolution 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR), by AMD: `ffx_fsr1.h` (EASU and RCAS) | 1.0 (v1.20210629, read 2026-11-21) | MIT | the edge-adaptive enlargement and the contrast-adaptive sharpening of the shader `glsl/enlarge.glsl` (the kernel, the measure of an edge, the limits of the sharpening), in GLSL |

## Data

| Component | Version | License | Included as |
| --- | --- | --- | --- |
| [Precomputed Atmospheric Scattering](https://github.com/ebruneton/precomputed_atmospheric_scattering), by Eric Bruneton: `atmosphere/demo/demo.cc` | 2017 (checked at commit 34f14e7) | BSD-3-Clause | the tables `SOLAR` and `OZONE` in `js/atmosphere.js`, 12 values each, resampled from `kSolarIrradiance` and `kOzoneCrossSection`; the parameters of the air taken from the same demo (Rayleigh scattering 13.558e-3 per km at 550 nm, `BETA_M`, `MIE_EXT`, the ozone density 5.374e21, the scale heights `HR` and `HM`, the ozone layer from 10 to 40 km, the Mie phase factor 0.8) |
| [CIE 1931 colour-matching functions, 2 degree observer](https://doi.org/10.25039/CIE.DS.xvudnb9b) | CIE 2019 data set | citation asked | the table `CMF` in `js/atmosphere.js`, 12 wavelengths |
| The moon's periodic terms of the ELP-2000/82 lunar theory (Chapront-Touzé and Chapront, Astronomy and Astrophysics 124, 1983), as abridged in Jean Meeus, *Astronomical Algorithms* (2nd ed., Willmann-Bell, 1998), chapter 47, tables 47.A and 47.B and the additive terms | 2nd edition, 1998 | numerical constants of a published theory; citation given | the tables `MOON_LR` (the first 32 of the 60 rows of 47.A) and `MOON_B` (the first 29 of the 60 rows of 47.B), with the mean arguments and the additive terms, in `moonPlace` in `js/astronomy.js`; typed in from the book, and checked against JPL Horizons (`tools/test/moon.test.mjs`) |
| [Wikidata](https://www.wikidata.org/) | retrieved 2026-11-15 | CC0-1.0 | the star catalogue `data/stars.bin` (its layout in `data/stars.md`), built by `tools/make-stars.py` |
| [NCEP/NCAR Reanalysis 1](https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.html), NOAA Physical Sciences Laboratory | 1991–2020 monthly means | CC0-1.0 | Total cloud cover in `land/weather-v1.bin`, built with `tools/make-climate.py` |
| [ETOPO 2022 Global Relief Model](https://doi.org/10.25921/fd45-gt74), NOAA National Centers for Environmental Information | v1, 30 arc-second Ice Surface grid | CC0-1.0 | heights for the map in `land/3` and `land/4`, built with `tools/make-relief.py` |
| [Blue Marble: Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/), by Reto Stöckli, NASA Earth Observatory: the base map of August 2004 at full resolution, eight tiles of 21600 x 21600 (`world.200408.3x21600x21600.A1.jpg` to `D2`) | 2004, retrieved 2026-12-02 | NASA media, not subject to copyright in the United States; credit asked | the land's tiles (read only with `?land=1`; levels 0 and 1 in `land/` beside `index.html`, level 2 on the data site https://sf624.github.io/sky-land/v1/): tiles of three levels (0.46, 1.9 and 9.3 km a texel), the colour re-encoded as WebP at quality 90 (42.2, 38.8 and 39.9 dB against the source over the land 2 pixels or more from the water), and the ice in the image taken as land, built by `tools/make-land-tiles.py` |
| [Copernicus Global Land Service: Land Cover 100m: collection 3: epoch 2017: Globe](https://zenodo.org/records/3518036) (doi:10.5281/zenodo.3518036), by Buchhorn, Smets, Bertels, De Roo, Lesiv, Tsendbazar, Herold and Fritz: the discrete classification (`PROBAV_LC100_global_v3.0.1_2017-conso_Discrete-Classification-map_EPSG-4326.tif`) | V3.0.1, retrieved 2026-12-03 | CC BY 4.0 | the land mask (the tiles' alpha) that `tools/make-land-tiles.py` builds: its water (permanent inland water and open sea) and land. `tools/make-cover.py` also encodes water, cropland and built-up areas in level 5 |
| [Natural Earth](https://www.naturalearthdata.com/downloads/10m-physical-vectors/), 1:10m physical vectors: Land (`ne_10m_land.zip`) and Lakes (`ne_10m_lakes.zip`) | land 5.1.1, lakes 5.0.0, retrieved 2026-12-02 | public domain | the land mask where the Land Cover map has no land: the remote islands it leaves out, north of 78.25 N and south of 60 S |
| [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan | Nationwide seamless photography (`seamlessphoto`), live zoom 14 | [GSI terms](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html), Public Data License 1.0 | Loaded directly by `js/aerial.js` only for `?land=1&aerial=gsi` |

### GSI Tiles

Adapted from [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html)
by the Geospatial Information Authority of Japan. Sky filters the
photographs and blends them with the land colours, relief and lighting.
No source images are bundled. The photographs include imagery from
different dates and some satellite data. Sky uses only level 14 and
keeps its window north of the GRUS imagery near Okinotorishima.

[地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（国土地理院）を加工して作成。

## License texts

### Hash without Sine

```text
Copyright (c)2014 David Hoskins.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Tex2DCatmullRom.hlsl

The gist says that its code is under the MIT license of
https://gist.github.com/TheRealMJP/bc503b0b87b643d3505d41eab8b332ae, which
reads:

```text
MIT License

Copyright (c) 2019 MJP

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### hash-prospector

The repository is dedicated to the public domain by its UNLICENSE file. Its
first sentence is given here with its address, not the whole text. No
credit is required.

```text
This is free and unencumbered software released into the public domain.
https://github.com/skeeto/hash-prospector/blob/master/UNLICENSE
https://unlicense.org/
```

### FidelityFX Super Resolution 1

```text
Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.  IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### Mulberry32

The gist's file dedicates it to the public domain under CC0 1.0 (its
header, without the author's mail address). No credit is required.

```text
Written in 2017 by Tommy Ettinger

To the extent possible under law, the author has dedicated all copyright
and related and neighboring rights to this software to the public domain
worldwide. This software is distributed without any warranty.

See <http://creativecommons.org/publicdomain/zero/1.0/>.
```

### Precomputed Atmospheric Scattering

```text
Copyright (c) 2017 Eric Bruneton
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:
1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in the
   documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holders nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.
```

The demo names the sources of its tables. The solar irradiance is the
extraterrestrial (ETR) column of "Reference Solar Spectral Irradiance: ASTM
G-173", averaged over 10 nm. The ozone cross-sections are those measured at
233 K by the University of Bremen (A. Serdyuchenko, V. Gorshelev, M. Weber,
W. Chehade and J. P. Burrows, Atmospheric Measurement Techniques 7, 609 and
625, 2014), averaged over 10 nm.

### CIE 1931 colour-matching functions

The CIE asks for this citation:

```text
CIE 2019, Colour-matching functions of CIE 1931 standard colorimetric observer,
International Commission on Illumination (CIE), Vienna, AT,
DOI: 10.25039/CIE.DS.xvudnb9b
```

### The moon's periodic terms

Cited as:

```text
M. Chapront-Touzé and J. Chapront, "The lunar ephemeris ELP 2000",
Astronomy and Astrophysics 124, 50-62 (1983).
J. Meeus, Astronomical Algorithms, 2nd ed., Willmann-Bell, Richmond (1998),
chapter 47, "Position of the Moon".
```

### Wikidata

The structured data of Wikidata are dedicated to the public domain under CC0
1.0. The statement of dedication is given here with its address, not the
whole legal code. No credit is required.

```text
All structured data from the main, Property, Lexeme, and EntitySchema
namespaces is available under the Creative Commons CC0 License; text in the
other namespaces is available under the Creative Commons Attribution-ShareAlike
License; additional terms may apply.
https://www.wikidata.org/wiki/Wikidata:Copyright
https://creativecommons.org/publicdomain/zero/1.0/
```

### NCEP/NCAR Reanalysis 1

NCEP Reanalysis data provided by the NOAA PSL, Boulder, Colorado, USA,
from their website at <https://psl.noaa.gov>. The [US government data
catalogue](https://catalog.data.gov/dataset/ncep-ncar-reanalysis-1)
lists the data under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

Sky uses the [monthly mean total cloud cover for 1991–2020](https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis.derived/surface_gauss/tcdc.eatm.mon.ltm.1991-2020.nc)
(`tcdc.eatm.mon.ltm.1991-2020.nc`, SHA-256
`61c7021d96fdf65d06ca63c8b1106b2e0dd94b93412a41b80463f3b306f7ef7e`).
It interpolates the Gaussian latitudes onto evenly spaced rows and
stores the fractions in eight bits. The same file also includes averages
from the global land mask and ETOPO heights described below. Sky estimates
the cloud layers and individual patches.

### ETOPO 2022

NOAA National Centers for Environmental Information. 2022. ETOPO 2022 15
Arc-Second Global Relief Model. NOAA National Centers for Environmental
Information. <https://doi.org/10.25921/fd45-gt74>. Accessed 2026-12-31.

MacFerrin, M., Amante, C., Carignan, K., Love, M., and Lim, E. (2025).
The Earth Topography 2022 (ETOPO 2022) global DEM dataset. Earth System
Science Data, 17, 1835–1849. <https://doi.org/10.5194/essd-17-1835-2025>.

Sky uses the [30 arc-second Ice Surface GeoTIFF](https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif)
that NOAA derived from the 15 arc-second grid. Sky clips negative heights
to zero, averages cells for the coarse grid and quantizes both grids to
eight bits. The [NOAA metadata](https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.dem%3Aetopo_2022)
dedicates NOAA's rights worldwide under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
For visualization only. Do not use for navigation.

### Blue Marble: Next Generation

NASA's images are not subject to copyright in the United States; the
collection asks for a credit. From NASA's guidelines for its images and
media (https://www.nasa.gov/nasa-brand-center/images-and-media/, read
2026-12-02): NASA content "generally are not subject to copyright in the
United States", and "NASA should be acknowledged as the source of the
material". The use here is factual and implies no endorsement by NASA; no
NASA insignia or logo is used. From the collection's page
(https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/):

```text
Anyone using or republishing Blue Marble: Next Generation please credit
"NASA Earth Observatory."
Blue Marble: Next Generation was produced by Reto Stöckli, NASA Earth
Observatory
```

Credit: NASA Earth Observatory (Reto Stöckli). Processing
(`tools/make-land-tiles.py`): the land mask is the share of land of each
pixel from Copernicus's Land Cover map and Natural Earth (below), and ice
in the image (the ice shelves); on the land within 2 pixels of water or
of the colour of water, the colour is that of the land further in; on the
water, the image's own flat open sea is kept as that flat colour, and its
measured water as its colour where that is a colour of its own (brown,
green, tea-black, turquoise; mixed into the flat colour where it meets the
open sea, and filled from the water further out within 2 pixels of land and
where the image shows it in the colour of the land round it),
else as the flat colour; a pixel's colour is the mean of its land's and its
water's by the share of land; the image is cut into tiles of three levels
(the source's, and its means over 4 x 4 and 20 x 20 pixels), each
re-encoded as WebP (lossy colour at quality 90, lossless alpha).

### Copernicus Global Land Service: Land Cover 100 m

The record (https://zenodo.org/records/3518036, read 2026-12-03) gives its
licence as "Creative Commons Attribution 4.0 International"
(https://creativecommons.org/licenses/by/4.0/). The product's user manual
(Copernicus Global Land Operations, CGLOPS1_PUM_LC100m-V3, issue I3.4,
31 March 2021, doi:10.5281/zenodo.3606295, section 3.5) asks:

```text
Where the user has adapted or modified the products, the statement should
be: Contains modified Copernicus Service information [Year]
```

Contains modified Copernicus Service information 2020.

The map shows land cover in 2017 (`time_reference_year` in the source
TIFF). Its `copyright` field gives the publication year, 2020.

For level 5, Sky repacks the classification into lossless WebP tiles
at [the data site](https://sf624.github.io/sky-land/cover-v1/).
Each block of four cells stores four water bits and a summary of
cropland, built-up areas, sea or missing data. Samples in
`tools/land/5` use the same format and licence. The smaller features
drawn around these samples are Sky's estimates.

Generated using European Union's Copernicus Land Monitoring Service
information ([data set](https://doi.org/10.5281/zenodo.3518036)).

The product was generated by the Global component of the Land Service of
Copernicus, the Earth Observation programme of the European Commission. The
research leading to the current version of the product has received funding
from various European Commission Research and Technical Development
programs. The product is based on PROBA-V data provided by Belgian Science
Policy Office (BELSPO) and distributed by VITO.

Buchhorn, M.; Smets, B.; Bertels, L.; De Roo, B.; Lesiv, M.;
Tsendbazar, N.-E.; Herold, M.; Fritz, S. (2020). Copernicus Global Land
Service: Land Cover 100m: collection 3: epoch 2017: Globe (Version V3.0.1)
[Data set]. Zenodo. doi:10.5281/zenodo.3518036.

Processing (`tools/make-land-tiles.py`): of the discrete classification
(1/1008 degree, 80 N to 60 S), the classes permanent water bodies (80) and
open sea (200) are water, no data (0) is left to Natural Earth, every other
class is land; the share of land of each pixel of Blue Marble's grid (4.2 x
4.2 cells) is taken by area. In levels 0–2, the alpha channel holds that
share. Level 5 retains the finer information described above.

### Natural Earth

From the terms of use of Natural Earth
(https://www.naturalearthdata.com/about/terms-of-use/, read 2026-12-02):

```text
All versions of Natural Earth raster + vector map data found on this website
are in the public domain. You may use the maps in any manner, including
modifying the content and design, electronic dissemination, and offset
printing. The primary authors, Tom Patterson and Nathaniel Vaughn Kelso, and
all other contributors renounce all financial claim to the maps and invites
you to use them for personal, educational, and commercial purposes.
```

Made with Natural Earth. Free vector and raster map data @
naturalearthdata.com. Processing (`tools/make-land-tiles.py`): the polygons
of land, less those of lakes, drawn at 720 cells a degree and counted over
3 x 3 cells a pixel of Blue Marble's grid; used, as a share of land of
each pixel, where the Land Cover map has no land (see above): on the
islands it leaves out, where it has no data, and north of 78.25 N and south
of 60 S (mixed with it over the last 0.25 degree inside those lines), less
what Blue Marble shows as its own flat open sea, and less the islands of
which Blue Marble shows no colour of land at all.
