# `stars.bin`: the star catalogue

The stars the page draws: 8,873 stars to magnitude 6.5 in the V band,
53,238 bytes. `js/shaders.js` fetches the file with the shaders' files, and
`buildStars` in `js/stars.js` makes the star texture from it.

## The record

Six bytes per star, little-endian, one record after another, no header:

| Bytes | Type | Value | The page reads |
| --- | --- | --- | --- |
| 0-1 | u16 | right ascension: `round(ra / 360 * 65536) mod 65536` (ra in degrees, J2000) | `u16 / 65536` turns |
| 2-3 | u16 | declination: `round((dec + 90) / 180 * 65535)` (dec in degrees) | `u16 / 65535 * 180 - 90` degrees |
| 4 | u8 | V magnitude: `round((V + 1.5) / 8 * 255)`, V clamped to -1.5 .. 6.5 | `u8 / 255 * 8 - 1.5` |
| 5 | u8 | B-V colour: `round((B-V + 0.5) / 2.5 * 255)`, B-V clamped to -0.5 .. 2.0 | `u8 / 255 * 2.5 - 0.5` |

## The order

Brightest first: by V (ties by the Wikidata item's id). The page relies on
it: a cell of the texture that is full keeps the brighter stars.

## The source

Every value comes from [Wikidata](https://www.wikidata.org/), retrieved
2026-11-15. Its structured data are dedicated to the public domain under
CC0 1.0 (https://www.wikidata.org/wiki/Wikidata:Copyright); no credit is
required. `THIRD_PARTY_NOTICES.md` lists the source and its terms.

101 stars that Wikidata gives no V magnitude have an estimate from the same
item's other bands. A star without a B magnitude gets the median B-V of the
catalogue. Nothing is copied from another catalogue.

## How it is made

`tools/make-stars.py` (standard library only) asks the Wikidata Query
Service, keeps real stars, merges double entries and writes this file:

    python3 tools/make-stars.py --cache wikidata-cache --out data/stars.bin

See "The star catalogue" in `docs/development.md`.
