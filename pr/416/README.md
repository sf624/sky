# Sky

日本語: [README.ja.md](README.ja.md)

A web page that draws the sky as seen from the window of an aircraft.
It draws the air, low clouds, the sea, high thin cloud, the sun, the moon
and the stars, from the way light scatters.

**The page: https://sf624.github.io/sky/**

[![Sunlight on the sea beyond the right wing at 11 km](docs/images/cruise.jpg)](https://sf624.github.io/sky/?date=319&time=15.85&lat=35&heading=6&wing=right&yaw=81&pitch=-6&at=150,90&cloud=0.57&cirrus=0.25&lang=en)

<p>
<a href="https://sf624.github.io/sky/?date=319&time=10&alt=1.9&cloud=0.7&pitch=-3&at=150,90&lang=en"><img src="docs/images/cloud-tops.jpg" width="49%" alt="Skimming the cloud tops at 1,900 m"></a>
<a href="https://sf624.github.io/sky/?land=1&date=104&time=10.8&lat=30.3&lon=31.2&alt=250&pitch=-79&yaw=180&cloud=0.05&mid=0&cirrus=0&haze=0.7&lang=en"><img src="docs/images/sea.jpg" width="49%" alt="The Nile Delta between the desert and the Mediterranean from 250 km"></a>
<a href="https://sf624.github.io/sky/?date=319&time=16.9&yaw=64&pitch=-7&at=200,150&cirrus=0.18&cloud=0.56&lang=en"><img src="docs/images/sunset.jpg" width="49%" alt="Shafts of sunlight between the clouds as the sun sets"></a>
<a href="https://sf624.github.io/sky/?date=172&time=19.46&lat=35&yaw=121&pitch=-4&cloud=0.52&cirrus=0.47&lang=en"><img src="docs/images/twilight.jpg" width="49%" alt="A streak of pink high cloud at dusk"></a>
<a href="https://sf624.github.io/sky/?cupola=1&date=80&lat=0&time=14&heading=0&pitch=-29&cloud=0.5&mid=0.2&cirrus=0.24&lang=en"><img src="docs/images/orbit.jpg" width="49%" alt="The curve of Earth through three side windows of the ISS Cupola"></a>
<a href="https://sf624.github.io/sky/?date=355&time=23&lat=60&lon=0&moon=0&alt=400&cloud=0.5&cirrus=0&yaw=175&pitch=-18&aurora=5&lang=en"><img src="docs/images/night.jpg" width="49%" alt="The red and green arc of the aurora seen from 400 km"></a>
</p>

Click a picture to open the page with that view. On a dark night near
either magnetic pole you can also [watch the aurora from 11 km](https://sf624.github.io/sky/?date=351&time=22&lat=69.6&lon=24&moon=0&alt=11&yaw=180&pitch=14&cloud=0.4&cirrus=0&speed=900).
The activity varies with the date and time in the simulation.

[Look down through the ISS Cupola](https://sf624.github.io/sky/?cupola=1&date=80&lat=0&time=12&heading=0&pitch=-90) at 400 km.
Choose **Horizon** to see the curve of Earth through a side window.

## How to use it

Drag the view with the mouse or a finger to look around. The view starts
60 degrees to the right of the heading. Drag to the right to look ahead.

You can also fly the aircraft, with these keys (while no control of the
panel has the focus) or with the stick at the bottom left of a touch screen:

| Key | What it does |
|---|---|
| **← →** or **A D** | Bank to the left or right. A banked aircraft turns. |
| **↑ ↓** or **W S** | Lower or raise the nose (↑ pushes it down). The aircraft descends or climbs. |
| **Q E** | Turn with the rudder, without banking. |
| **L**, or **Level** in the panel | Back to straight and level flight. |
| **H**, or **HUD** in the panel | Show or hide the HUD: the speed, the altitude and the heading, in green. |
| **I** | Show the debug box and copy a link to this view, even in full screen. Press again to hide it. |

Play, the clock speed, the time and the altitude are at the bottom of the picture.
Open **Date & place** to set the moon or use your location, **Weather** for clouds
and wind, **Flight** for speed, the window seat or the ISS Cupola, and **Settings**
for sound, image quality and language. Press the same button again to close it.

| Control | What it does |
|---|---|
| **Play (▶)**, **Speed of time** | Runs the time, from real time to an hour a second. |
| **Now (clock)** | Today's date and the present time, in real time. |
| **Here and now (pin)** | The sky where you are, now. Needs your permission. The weather is simulated. |
| **Time**, **Date**, **Clock** | The time of day and the day of the year, in local solar time or UTC. |
| **Latitude**, **Longitude** | Where you are. Longitude places you relative to the auroral oval on either clock. |
| **Moon** | The age of the moon, 0 to 29.5 days. |
| **Weather** | Nine presets, including **Rain clouds** for mist under a low ceiling. The die picks from the other eight. The experimental map also offers **Local climate**. |
| **Haze**, **Wind at sea** | A whiter horizon; a wider glare of the sun on the sea, and whitecaps. |
| **Altitude**, **Speed** | 300 m to 400 km (type an exact height beside the slider); 0 to 30,000 km/h. |
| **Clouds**, **Middle clouds**, **Thin clouds** | The amount of low cloud, middle cloud and high thin cloud. |
| **Wing**, **Glass** | Choose a left or right window. Move to the seat over the wing to see the flaps and spoilers up close. Switch off reflections separately. The wing is off at first. |
| **Sound**, **Volume** | Background sound: off, airliner, near engines or wind. |
| **Drawing resolution**, **Quality** | The most pixels drawn, and the level of detail. Lower them on a phone or laptop. |
| **Language / 言語** | English or Japanese. At first, as the browser prefers. |

The panel and the full-screen button fade when nothing moves; move the mouse,
touch the screen or press a key to bring them back. The browser remembers
the language, the HUD, the sound and its volume, the drawing resolution and the quality.

A view can also be given in the address, for example `?time=16.75&yaw=60&pitch=-6`.
Press **I** and choose **Copy URL** to share the current view. The link includes
latitude and longitude. Check them before sharing, especially after using the pin.
See the [list of parameters](docs/development.md#url-parameters).

Details of each control, its range and its limits, and how the picture is made:
[docs/manual.md](docs/manual.md).

To [record a flight](tools/README.md#record-a-flight) from a checkout,
use Node 22, Chrome and FFmpeg with libvpx-vp9.

## What it needs

- A browser with WebGL2. Without it, the page says so.
- A GPU fast enough to draw the view. If motion is jerky, lower **Quality**
  or **Drawing resolution**. For a fixed viewpoint, set **Speed** to 0.
- The first view can take several seconds to appear.

See [how to check performance](docs/manual.md#what-it-needs) or
[run a local copy](docs/manual.md#running-a-local-copy).

## What is unfinished

- From orbit, how the Earth itself looks, its clouds and its night side, is
  still to come.
- Try the experimental map with `?land=1`. Look for ridges, riverbanks and patches of farmland. Sky estimates small features between map samples, including the shapes of fields and rooftops. [See Mount Fuji above a sea of clouds](https://sf624.github.io/sky/?land=1&date=210&time=11.5&lat=35.1&lon=138.7&alt=3.4&yaw=180&pitch=-3&weather=overcast&cloud=1&mid=0&cirrus=0&speed=0&lang=en).
- Over Japan, [see the roads and fields from 3,320 m](https://sf624.github.io/sky/?land=1&aerial=gsi&lat=35.3&lon=136.5&date=365&time=15&alt=3.32&yaw=116.03&pitch=-50&cloud=0&mid=0&cirrus=0&haze=0.45&speed=0&lang=en). With `?land=1&aerial=gsi`, the browser requests nearby photographs directly from the Geospatial Information Authority of Japan (GSI). The tile addresses reveal the area in view.
- On the map, **Local climate** varies the clouds with the season, sea and terrain. [Try Ise Bay in July](https://sf624.github.io/sky/?land=1&weather=local&date=183&time=14&lat=35.2&lon=136.7&alt=11&pitch=-38&yaw=-23.45&speed=0&lang=en). Move the date to January to compare. Choose a preset to adjust the three cloud layers yourself.
- Known flaws and plans are in the
  [issues](https://github.com/sf624/sky/issues).

## Licence

MIT licence ([LICENSE](LICENSE)).
A few small pieces of code and data by others are under their own terms (MIT, BSD and others); [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists them, with the star data from Wikidata (CC0).
The map uses Blue Marble: Next Generation (credit "NASA Earth Observatory"), modified Land Cover 100 m from the Copernicus Global Land Service (CC BY 4.0), elevation from NOAA's ETOPO 2022 (CC0) and Natural Earth (public domain).
The optional photographs are adapted from [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html).

## For developers

How the page works and how to work on it is in [docs/](docs/).

- [docs/design.md](docs/design.md): how a frame is made
- [docs/development.md](docs/development.md): running the page, judging a change, the rules
