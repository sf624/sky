# Sky: the manual

日本語: [manual.ja.md](manual.ja.md)

This page describes each control of [the page](https://sf624.github.io/sky/)
in full: its range, its limits and what it does exactly. To start, the
[README](../README.md) is enough.

- [Looking around](#looking-around)
- [Flying](#flying)
- [The window seat](#the-window-seat)
- [The HUD](#the-hud)
- [The debug box](#the-debug-box)
- [Language](#language)
- [What fades](#what-fades)
- [The panel](#the-panel): [time](#time-and-play), [place and clock](#place-clock-and-moon),
  [aurora](#aurora), [weather](#weather), [altitude](#altitude), [ISS Cupola](#iss-cupola), [speed](#speed),
  [clouds](#clouds), [sound](#sound-and-volume), [drawing resolution and quality](#drawing-resolution-and-quality)
- [The address](#the-address)
- [What it needs](#what-it-needs) and [running a local copy](#running-a-local-copy)
- [How the picture is made](#how-the-picture-is-made)

## Looking around

Drag the view to look around, with the mouse or a finger. You can look up
or down as far as straight up and straight down.

## Flying

You can also fly the aircraft. The keys work while no control of the panel
has the focus.

- **← →** or **A D**: bank to the left or right. A banked aircraft turns, as
  a real one does: at 900 km/h a bank of 30 degrees turns 1.3 degrees a
  second, and 60 degrees (the most) 3.9 degrees a second.
- **↑ ↓** or **W S**: lower or raise the nose, as in a flight simulator
  (↑ pushes the nose down). The aircraft climbs or descends, up to 15
  degrees, and the altitude follows. At 300 m and at 400 km it levels off.
- **Q E**: turn with the rudder, 3 degrees a second, without banking.
- **L**: back to straight and level flight.
- **H**: shows or hides [the HUD](#the-hud).
- **I**: shows or hides [the debug box](#the-debug-box).

A key held keeps rolling or pitching. Let go, and the aircraft keeps its
bank and its climb.

On a touch screen, a stick at the bottom left does the same. On a phone it
shows when the panel has faded. Push it to the side to bank; pull it down to
raise the nose. Its small button levels the wings.

The view turns with the aircraft: you keep looking out of the same window.
A bank tilts the horizon. The sun stays where it is in the sky.

At speed 0 the aircraft stands still. The bank and the climb only tilt it,
and the rudder turns it on the spot.

## The window seat

Choose **Left** or **Right** under **Flight** → **Wing** to look out from
a seat behind the wing. Choosing a side turns your view, keeping the
aircraft on course. Drag as usual to look along the wing or away from it.
Choose **Off** to hide the wing and glass without moving the camera.

**Glass** adds light scattered by the pane and small reflections.
Clear the box to keep the wing and its exposure without the reflections
and scattered light. Under a wet ceiling, the camera at the window adjusts
to the dimmer light. Choose **Off** under **Wing** to restore the open
view. **Copy URL** includes the seat, wing position and glass settings when a wing is
visible. The browser does not remember the seat on a fresh visit.
Try `?wing=left&heading=73&alt=0.5&speed=500&climb=7` for a
departure, or `?wing=right&pane=0` to see the opposite wing without glass.

The wing is based on a Boeing 767-300 without winglets.
It flexes a little in flight. In mist the tip fades first.
At night you can see a white light at the back of the tip. The paint
picks up a faint red tint on the left wing and green on the right.
The wing has no effect on the controls or the flight path.

Under **Seat**, choose **Over the wing** for a closer view. Use
**Wing position** to compare the same wing at four stages.

- **Retracted** hides the front of the flap under the wing.
- **Takeoff** moves the flap back and a little down. The slats at
  the front of the wing slide forward.
- **Approach** lowers the flap further. A second flap opens near
  the fuselage.
- **Touchdown** raises the spoilers while the flaps stay down.
  This shows the shape of the wing after landing. The flight continues.

To watch the whole sequence, go from **Retracted** to **Touchdown**
during flight. Allow about 30 seconds. The flaps slide back from under
the wing before they turn steeply down. Near the fuselage, the rear
section of the flap turns down further. The spoilers rise last.

Set the speed to zero to pause partway through. Choosing a position
at zero speed or opening a link shows that position immediately.

With **Auto**, the flaps and slats extend on a low, slow descent
and retract as the aircraft climbs or speeds up. Only **Touchdown**
raises the spoilers. Try the [right window on approach](https://sf624.github.io/sky/?wing=right&row=wing&flaps=landing&alt=0.65&speed=300&heading=125&pane=0&lang=en)
and change `flaps=landing` to `flaps=ground` to raise them.

[Watch the flaps from the left window](https://sf624.github.io/sky/?date=200&lat=35&time=15.1&alt=1.36&wing=left&pitch=2&climb=7.4&heading=125&speed=500&cloud=0&cirrus=0&haze=0.96&quality=high&lang=en).
The aircraft is flying at 500 km/h as it climbs from 1,360 m.
Watch the flaps slide back into the wing over about 30 seconds.

To [record a flight](../tools/README.md#record-a-flight) from a checkout,
run `SKY_GPU=1 node tools/sky.mjs record --out left.webm` for a ten-second
example. For your own view, start moving, press **I**, choose **Copy URL**
and add `--q` followed by that address in quotes. Recording needs Node 22,
Chrome and FFmpeg with libvpx-vp9. The output is a silent 720p video at
60 frames a second.

## The HUD

The HUD (head-up display) shows the flight in green, as the display in a
pilot's helmet does. It is off at first. **H** or the switch in the panel
turns it on, and the browser remembers the choice. It has two parts.

Fixed to the screen, always in view wherever you look:

- the speed (km/h; in km/s from 10,000 km/h on) on the left;
- the altitude and the vertical speed on the right;
- the aircraft's heading at the top (a compass bearing, 0 north): where
  the aircraft flies, not where you look.

Fixed to the aircraft, in the direction of flight (about 20 degrees across).
You see it when you look ahead, and it slides out of view as you look aside:

- the flight path marker (a circle with wings): where the aircraft goes,
  which is where its nose points;
- the horizon line and a pitch ladder every 5 degrees (solid above the
  horizon, dashed below). They lie on the true directions: the horizon
  line is the level of your eye. The sea's horizon lies a little below it,
  more so the higher you fly (0.6 degrees at 300 m, 3.4 degrees at 11 km).
- the bank around the marker (marks at 10, 20, 30, 45 and 60 degrees).

Looking ahead, the two parts make one display. The initial view is
60 degrees to the right of the heading. Only the first part is visible
there. Drag to the right to look ahead.

## The debug box

**I** shows or hides a debug box with the build and the address that draws
this view again, even in full screen. `?debug=1` opens it on arrival.
The box also gives the
size the picture is drawn at (`picture`), which follows your choice of
[drawing resolution](#drawing-resolution-and-quality). Use it to report a
flaw with a screenshot.

With `?land=1`, **Copy URL** keeps the position and orientation reached
in flight. The latitude and longitude in the panel still give the starting point.

**The debug box and the link from Copy URL include latitude and longitude.**
Check both before sharing, especially after using **Here and now**.

## Language

The page is in English or Japanese, following the browser's language:
Japanese if the browser prefers Japanese to English, English otherwise.
**Language / 言語** in **Settings** switches it, and the browser remembers the
choice.

## What fades

The title and the hint about dragging fade out after a few seconds.

The panel and the full-screen button (top right) fade out when nothing moves
for a few seconds. Moving the mouse, touching the screen, pressing a key or
tabbing into them brings them back. The steering keys and the stick do not:
the panel would cover the view. The panel and the button stay while the
pointer is on them.

The mouse cursor hides with them over the view, and comes back with them.

## The panel

Use the sliders at the bottom to change the time and the altitude. The four
buttons below them open one group of controls at a time.

- **Date & place** sets the date, clock, moon and location.
- **Weather** changes the clouds, haze and wind.
- **Flight** sets the speed, levels the aircraft, switches the HUD on or off and
  lets you choose a window seat or the Cupola.
- **Settings** covers sound, drawing resolution, quality and language.

Press a button again to close its group. From the keyboard, press Tab to
move from the button into its controls and Esc to return to the button.
On a small screen, scroll inside the open group to reach the last controls.

### Time and play

- **Play (▶)**: runs the time, at the speed chosen beside it. Press again to
  stop. Past midnight the date moves on to the next day, and the moon's age
  with it.
- **Now (clock)**: sets today's date and the present time, then plays in
  real time, so the sky stays on the present. On the solar clock, the clock
  of your device is taken as local solar time. On the UTC clock, the moment
  is exact.
- **Here and now (pin)** asks for your location only when you press the button.
  With your permission, Sky rounds the coordinates to the nearest 0.1 degree,
  switches to UTC and starts the clock at the current time. It does not save
  your location in the browser settings. Sky does not fetch live weather.
  With `?land=1`, the [map tiles](#running-a-local-copy) can reveal the
  approximate position of the aircraft.
- **Speed of time**: real time, 1 min/s, 10 min/s, 16 min/s (a day in a
  minute and a half; the first choice) or 1 h/s. In real time the sky is
  drawn again every 10 seconds and rests in between.
- **Time**: 0:00 to 24:00, on the clock chosen below. On the solar clock the
  sun is highest at 12:00.
- **Date**: 1 January to 31 December. It starts at today. Moving the date
  also sets the moon's age for that day.

### Place, clock and moon

- **Latitude**: 90 degrees south to 90 degrees north (35 degrees north at
  first). The sun, the moon and the stars take their paths for that place:
  the midnight sun and the polar night, the southern stars.
- **Longitude**: 180 degrees west to 180 degrees east (135 degrees east at
  first). Moving it changes where the aurora can appear. On UTC it also
  changes the positions of the sun, moon and stars.
- **Clock**:
  - **Solar time** (at first): the time is the place's local solar time.
  - **UTC**: the date and the time are UTC, and the longitude says where you
    are. Moving it moves the sun and the stars as the earth turns beneath
    them. On the UTC clock the moon is the real moon of that moment, on its
    tilted orbit.

  Changing the clock keeps the moment and the moon's age.
- **Moon**: the age of the moon, 0 to 29.5 days. On the solar clock it
  places the moon on the sun's path through the sky (the ecliptic), that
  many days ahead of the sun. On the UTC clock it is greyed out and shows
  the age of the real moon.

### Aurora

Try [a December night over northern Europe](https://sf624.github.io/sky/?date=351&time=22&lat=69.6&lon=24&moon=0&alt=11&yaw=180&pitch=14&cloud=0.4&cirrus=0&speed=900).
Look north above the clouds. Drag up to follow the folds overhead,
or take the altitude to 400 km and look down towards the horizon.
You can [look for the southern lights in June](https://sf624.github.io/sky/?date=172&time=23&lat=-67&lon=140&moon=0&alt=0.3&yaw=180&pitch=25&cloud=0&cirrus=0&aurora=4&speed=900) too.
Stop the flight and pause the clock to hold the curtains still.

The oval follows the Earth's magnetic poles. Change the longitude even
on solar time to see different parts of it. Moonlight can wash out the
fainter bands and thick cloud can hide them entirely.

Sky simulates changes in activity from the date and time. It has no
live space weather feed. Try adding `&aurora=5` to the northern Europe
address. In the southern example, change the value of `aurora=4`.
Higher values, up to 9, spread the oval towards the equator.
`aurora=0` turns the effect off. **Copy URL** keeps an explicit setting.

### Weather

With the experimental map (`?land=1`), **Local climate** chooses the clouds
for each part of the view. A flight from the coast into the mountains can
take you from a low deck into patches of higher cloud. Changing the month
also changes the sky. Sky uses average cloud cover for 1991–2020 and
estimates how much belongs in each layer. It cannot tell you the weather
on a particular day.

You can still change haze and wind. Pick a preset below to adjust the
three cloud layers by hand. Choose **Local climate** again to go back.
Links that specify a preset or cloud amounts keep those settings.

- The nine presets are Clear, Fair weather (small cumulus),
  Partly cloudy (cumulus and cirrus, the default without the map), Overcast,
  Rain clouds, Cirrus, Altocumulus, Two layers (altocumulus over cumulus)
  and Altostratus (a grey sheet over low cloud). Choosing one sets Clouds, Middle clouds,
  Thin clouds, Haze and Wind at sea, and moves the aircraft to a place on
  the weather map.

  Choose **Rain clouds** to fly in mist below a low sheet of cloud. A
  second, broken layer starts about 2 km up. Try lowering the altitude to
  300 m, then climbing through both layers. There are no falling raindrops.
  **Overcast** keeps the air below the clouds dry.

  The die picks from the other eight options, varies the values a little
  and shows "random". Choose **Rain clouds** directly from the list.

  Moving a slider after choosing a preset changes the label to "Custom".

  The address follows a choice (`?weather=overcast`, or
  `?weather=random&seed=1234` for a draw), so a sky can be shared.
- **Haze**: the amount of dust and small droplets in the air, 0 to 6 (1 at
  first: a clear day of fair weather; 0.3 is very clean air, 3 and more a
  hazy day). With more, the horizon and the sky around the sun turn white,
  and distant clouds and sea fade into the haze.
- **Wind at sea**: 1 to 15 m/s. Stronger wind makes the sun's glare on the
  sea wider and fainter, and raises whitecaps.

### Altitude

**Altitude**: 300 m to 400 km, the height of the International Space
Station (11,000 m at first).

With the experimental map (`?land=1`), the sea can appear first, even
over land. **Loading map** at the top right means Sky is still loading
the area. You can look around and fly while you wait. The message goes
away once the first map is in place. Press **I** to see the map status
during flight. If the map cannot load, Sky says **Map unavailable**.

Altitude is measured from sea level.
The view rises to stay at least 300 m above the ground below you. When this
happens, the panel shows your actual altitude separately. The slider keeps
your chosen altitude, and the view returns to it over lower ground.

The elevation data has a spacing of about 1 km near the equator.
For nearby mountains, Sky estimates the shape between samples and adds
fine ridges and gullies to the slopes. The position and height of a peak
may differ from the real mountain. Distant terrain uses a coarser grid.
Closer to the ground, Sky uses a 2017 land cover map with samples about
110 m apart from north to south. It shows which areas are water, fields
or towns. Sky fills in the banks, plots and rooftops. Individual buildings
and roads can be missing or in different places. Streams narrower than a
sample can disappear. Use `?land=1&relief=0` for a flat map without these details.

Over Japan, `?land=1&aerial=gsi` adds roads, field boundaries and other
detail from [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html).
Try looking down at 3 km. The photographs appear a few tiles at a time
and fade into the map about 7 km from the point below you. They fade
out between 8 and 14 km above the ground. Coverage and survey dates
vary. Some tiles use satellite images. The sky, light and reflections
continue to change with the time of day. The water follows a separate
map, so a bank can miss the one in the photo. Where an image is missing,
Sky keeps the underlying map.

- Above the cruise the sky overhead turns dark, the horizon curves and a
  thin blue band lies along it.
- Above 100 km the eye is out of the air: the sky is black, and the air is a
  thin blue band along the curve of the Earth. How the Earth itself looks
  from orbit, its clouds and its night side, is still to come.

The slider has a row of its own. Up to 13 km it moves evenly, 20 m a step
(a pixel is about 30 m on a desktop, 75 m on a phone). Above, it moves
faster: about 360 m a pixel at 40 km and 3.6 km at 400 km on a desktop.

For an exact height, type it into the value beside the slider, in m or km.
A number below 300 is km, from 300 on metres. So type 300 to 400 km with
"km", as "400 km".

### ISS Cupola

In **Flight**, press **ISS Cupola** to look through the round window
at the ground 400 km below. Drag towards the edge of the window to look
through one of the six side panes. The stick and the steering keys turn
your view while the station keeps its heading. **Down** and **Horizon**
return to [the round window](https://sf624.github.io/sky/?cupola=1&date=80&lat=0&time=12&heading=0&pitch=-90) and a side window.
Try [a sunset with the Sun just above the limb](https://sf624.github.io/sky/?cupola=1&date=80&lat=0&time=18.7&heading=90&yaw=90&pitch=-17&speed=0).

If you were moving, the ground now passes at 27,600 km/h. If you were
stopped, the view stays still. Use **Speed** as usual. The page follows
a straight course over its weather map. It does not track the location
of the ISS.

Press **ISS Cupola** again for an open view at the same height, or lower
the altitude to leave. To get back to a particular scene, copy its URL
before you enter. The Cupola takes the aircraft out of a bank or climb.

### Speed

**Speed**: 0 to 30,000 km/h (900 km/h at first), up to the speed of a
satellite in a low orbit. The slider moves in steps of 50 km/h up to 1,000,
coarser above. The speed is shown in km/s from 10,000 km/h on. The clouds
and the sea pass below. At 0 the aircraft stands still.

### Clouds

- **Clouds**: the amount of low cloud, from none to overcast. It is the
  weather at the start. Beyond some 1,200 km from it, and so from orbit, the
  weather changes with the place, over tens to thousands of km: decks with
  ragged edges, fields of small cumulus, clear sea, long bands. There the
  slider sets the weather of a middle place: some places have more cloud,
  as many have less.
- **Middle clouds**: the amount of middle cloud, none at first. It is
  altocumulus: a layer of small cells some 5 km up, in places in rolls side
  by side. In the weather Altostratus it is a grey sheet. The first time it
  is raised, the page takes a few seconds to prepare the layer.
- **Thin clouds**: the amount of high, thin cloud (cirrus).

### Level and HUD

**Level** (button): back to straight and level flight, as **L**.
**HUD**: shows or hides [the HUD](#the-hud), as **H**.

### Sound and volume

- **Sound**: background sound, made in the browser.
  - **Off** (at first).
  - **Airliner**: the cabin at cruise, with the rush of air on the
    fuselage, the engines' low drone and the air conditioning.
  - **Near engines**: the same cabin with more of the engines' high tones
    (the fan's and the compressor's whine), as in a seat near the engines.
  - **Wind**: no engine, only the air, in gusts.

  The air follows the speed and the altitude; the engines keep a steady
  cruise. Browsers allow sound only after a click or a key press, so a sound
  chosen on an earlier visit starts at the first click on the page. While
  the page loads (at the start, or after a change of Quality), the sound is
  silent; it comes back with the picture. The browser remembers the choice.
- **Volume**: 0 to 100 % (50 % at first). The browser remembers it.

### Drawing resolution and quality

- **Drawing resolution**: the most pixels the view may draw: Full HD, WQHD (the
  default) or 4K. Low, Medium and High draw a share of it (High: Full HD's
  worth at WQHD), so the choice acts at every level. The browser remembers
  the choice. The page never draws
  finer than the screen's own pixels. At High and Max, on a screen with more
  pixels than that, the page enlarges the picture to the screen's own pixels
  itself, sharper than the browser's plain stretch.
- **Quality**: **Low**, **Medium**, **High** or **Max**, or **Auto** (at
  first).
  - Lower levels draw fewer pixels and take fewer samples, so that phones
    and laptops can draw the sky at all. Max is the full picture, for strong
    desktop GPUs.
  - Auto picks a level from what the device says of itself (phones start at
    Low, the strongest desktop GPUs at Max). Then it steps down if frames
    are too slow, or up if they are fast (a phone goes no higher than
    Medium). It shows the level it chose, as "Auto (Low)".
  - Low and Medium draw each frame at half the size and build the full
    picture over several frames: still views are sharp, moving ones softer.
  - Changing the level prepares the picture again, which takes a few
    seconds.
  - A level that cannot start, or whose GPU stops drawing, falls back to the
    one below.
  - The browser remembers the choice. In the address, `?quality=low` (or
    `mid`, `high`, `max`, `auto`) sets the level for that visit only.

## The address

A view can also be given in the address, for example
`?time=16.75&yaw=60&pitch=-6`. All the parameters are listed in
[development.md](development.md#url-parameters).

## What it needs

Sky needs a browser and GPU with WebGL2. The first picture can take a
few seconds to appear. The four segments show which stage Sky has reached.
**Data** counts files as they arrive. **Graphics** includes a count of
the programs being prepared for the GPU. **Sky** builds the sky and clouds.
**First frame** sets the exposure and draws the first view.

Each stage takes a different amount of time. After six seconds the screen
also shows elapsed time. If Sky cannot start, it explains what went wrong.
Choose **Try again** to reload the page. If WebGL2 is unavailable, check
that your browser can use the GPU.

While you fly, Sky draws a new picture every frame. If the GPU falls behind,
Sky draws fewer pixels while the view moves. Try lowering **Quality** or
choosing **Full HD** under **Drawing resolution**. Set **Speed** to 0 to
stay in one place.

Add `?stats` to see the frame rate, quality, drawing size, estimated GPU
memory use and the renderer name reported by your browser. The [GPU timings](development.md#gpu-time)
from November 2026 give the cost of individual drawing passes on an RTX 3090.
A complete frame includes other work too.

### Running a local copy

Keep the project files together. Sky loads a stylesheet, JavaScript modules,
shaders and the star catalogue alongside `index.html`. The browser synthesizes
the sound.

Serve the folder over HTTP. With Python 3, run this in the folder containing
`index.html` and open [http://127.0.0.1:8000/](http://127.0.0.1:8000/).

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

**Local climate** loads one global file (742 kB) from the page's own site.
If it is unavailable, Sky uses the standard cloud settings. To retry,
choose a preset and then return to **Local climate**.

The optional land view (`?land=1`) loads an index, colours, heights and land cover for the area
around the aircraft, even when you look straight up. The browser requests
detailed colour, height and land cover tiles from `sf624.github.io/sky-land/` even when you run a local
copy. Their addresses identify regions on the map.

Adding `aerial=gsi` to a map with relief also requests tiles from
`cyberjapandata.gsi.go.jp`. Each address identifies a square about
2 km wide. If you use the location button, this can reveal your
neighbourhood to GSI. Omit `aerial=gsi` to avoid these requests.
**Copy URL** keeps the option. Keep the credit visible when sharing
a picture or recording.

## How the picture is made

- Sky: for each of 12 wavelengths, the light that air molecules and dust
  scatter is added up along the line of sight. The absorption of ozone and
  light scattered many times are included.
- Clouds: their shapes come from 3D noise. The ray steps through the
  clouds; how a cloud is lit is found by stepping through it towards the
  sun.
- Sea: from the spread of the waves' slopes, the page works out the sun's
  glitter, the mirrored sky, the blue light that comes back out of the
  water, and whitecaps.
- Thin cloud: soft, translucent bodies of ice with fibres in them, smooth in
  parts and finely fibrous in others.
  - Their forms: ice crystals that fall from ragged heads into long curved
    tails (mares' tails), broad soft plumes, long calm streets and fibrous
    sheets.
  - They gather in a few broad bands and groups whose way turns from region
    to region, with blue or a thin veil between.
  - They range from a few tails to a milky veil, with fine filaments that
    curve along the tails.
  - A 22-degree halo can appear in the veil: faint round the sun; by
    moonlight the veil is even and the ring clear.
- Night:
  - The moon is a sphere lit by the sun, so its phases come out by
    themselves.
  - The positions, brightness and colours of the stars come from Wikidata
    (CC0).
  - The night is shown as the eye sees it: dark under a half moon, brighter
    under a full moon, and in the grey of night vision, with colours fading
    as the light fails. A full moon's sky is a dark blue.
  - The stars are those the eye would see against that sky: thousands on a
    moonless night, fewer under the moon. The Milky Way is a plain grey band
    on a moonless night and fades as the moon brightens.
  - The moon's path on the sea is made of separate sparkles near the sea,
    which get smaller and denser with distance and merge into a bright
    streak at the horizon.
- One picture is the mean of many pictures, each drawn slightly shifted. At
  rest it turns smooth within a few dozen frames, and then drawing stops.
  While the view moves, the last picture is shifted with the movement and
  laid under the new one.

How a frame is made, for developers: [design.md](design.md).
