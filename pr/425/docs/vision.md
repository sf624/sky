# What Sky is trying to achieve

Sky aims to be the most photorealistic open-source real-time renderer of
Earth's sky, clouds and atmosphere. Imagine an unbroken view from an
aircraft window as the aircraft climbs into a cloud bank and emerges in
sunlight. What would give away that the flight was rendered?

That question applies to a photograph and to an uninterrupted flight,
in daylight, at twilight and at night. The ambition extends from the
ground to space. Preserve continuous flight across the current
[altitude range](manual.md#altitude) of 300 m to 400 km. Keep that
whole range available on the altitude control too. Give people an
interactive view in a browser without limiting visual ambition to what
they expect of a web page.

A specific ambition is to surpass **Microsoft Flight Simulator 2024** in
the realism of the sky and clouds seen from an aircraft window. That is
a goal. It takes a controlled comparison to say how close Sky is.

## Where the effort belongs

- **First, the clouds and their motion.** Look for variation from a
  single sunlit billow to a whole weather system. Towers need plausible
  bases, neighbouring clouds should share the wind, and a deck should
  break up naturally. Check how multiple scattering lights thick clouds,
  how clouds shadow one another and how backlit edges glow. Fly into the
  layer and out again.
  The eye catches repeated shapes, sudden changes in detail, sliding
  shadows, trails and jumps in exposure that a still can hide.
- **Give the air and light a consistent explanation.** Follow contrast
  into the distance, across the horizon and up to orbit. Scattering,
  the Sun, Moon and surface all contribute. Effects such as a glory
  or a halo should depend on the light, the observer and the cloud.
  Compare wavelength-dependent models where colour gives a clue.
- **Make that work possible.** Technical research, trustworthy reference
  images and independent evaluation are as important as changing the
  shader. Protect responsive startup, reliable flight and the ability
  to compare two algorithms on the same inputs.
- **Use the rest of the scene for context.** Land, sea, elevation and
  local weather matter when they explain the air, the light or the
  cloud field. Better orbital views, recorded footage and support for
  more hardware can bring those results to more people.
- **Keep the aircraft in perspective.** A wing gives scale and a familiar
  viewpoint. Further mechanical detail, more aircraft and more involved
  flight dynamics take lower priority. Detailed cockpits, aircraft systems,
  airports and city infrastructure generally fall outside Sky's scope.

Explore other planets or a reusable atmosphere library only when those
directions can build on a convincing rendering of Earth's sky.
For the order of individual tasks, use the [project board](roadmap.md).

## How to judge realism

Start with a real photograph or flight segment and describe what gives
the rendering away. Match the altitude, camera orientation, field of
view, Sun direction, visibility, cloud type and cover. Account for location,
season, exposure, colour processing, resolution and playback speed.
Record important mismatches. A cloud that looks right at cruise can
still look flat from the side, or vanish too early on descent.

Use development scenes to tune an idea. Keep reported failures as
regression tests. Reserve other flights for an independent check, and
replace them once they influence tuning. A reproducible random seed can
uncover interactions beyond either set. Inspect motion as well as
frames. A metric can locate a seam or a flash. The comparison with
real footage decides whether the fix works.

For a comparative claim, use independent scenes, hide the sources and
randomise presentation. Ask separately which sky looks more realistic,
which clip looks real and what gives it away. Report the scenes, number
of observers and uncertainty. A preference over another renderer and
difficulty recognising real footage are different results. Both need
enough independent observations to support the claim.

These are ways to evaluate a question. For an ordinary change, choose
the [smallest relevant checks](development.md#judging-a-change).

## How to choose an algorithm

**Isolate the cause.** If a cloud wall looks flat, freeze the density,
camera, Sun and optical properties. Compare the light reaching the eye
before exposure and tone mapping where possible. Check the displayed
image separately. If a more accurate solver gives the same flat result,
inspect the shape and its sampling. If a still holds up and the flight
fails, check motion, sampling and temporal reconstruction.

Sky already has two useful controls. The [cloud experiment](../tools/README.md#the-cloud-reference)
traces paths through a finite grid sampled from the page and compares
light and shade with a captured still. It omits air and other layers.
The [atmospheric solver](../tools/README.md#the-reference) checks the
air separately. To check multiple scattering between air and clouds,
a joint reference would need the same 3D field, lighting, atmosphere,
boundaries and camera as the real-time path, with access to linear HDR
radiance on both sides. Before writing a solver, check what
can be reused. Check convergence with more paths, finer sampling and
a larger domain. Test simple cases with known answers.
A reference can be wrong too.

**Compare alternatives before a rewrite.** Review current research,
production techniques and reusable open-source tools. Separate published
facts from guesses about proprietary engines. For each promising method,
identify which limitation in Sky it addresses, what it assumes and the
smallest experiment that could rule it out. For example, compare cloud
organisation from simulated moisture and buoyancy with a procedural field
under the same light. An offline simulation, statistics from observations
or a coarse simulation with finer procedural detail may each be useful.
Judge them on the way clouds form, drift and disperse as well as on
the shape of a single tower.

Prefer physical models when they improve the picture, transfer to more
conditions or simplify the code. For a useful empirical correction, record
its purpose, assumptions and range. Revisit it when the underlying model
changes. If several corrections compensate for one another, look for a
shared cause. Separate density, light transport, sampling and display
processing where doing so lets an experiment change one thing at a time.

**Measure the trade.** Compare the visual gain, generality and stability
in motion with GPU time, memory, download size, complexity, uncertainty,
maintenance and licensing. State what fits WebGL 2, what a different
backend would buy and what can run offline. Research tools can use a
different platform from the browser.

For example, an experiment on an RTX 3090 could compare 16.7, 33.3 and
100 ms per frame for interaction, higher-quality flight and recorded
footage. An offline reference can take seconds or minutes. These are
illustrative budgets, separate from Sky's quality settings and
[measured timings](development.md#gpu-time). Report the device and
backend, scene, output and internal sizes, accumulation history and
whether the timing covers a pass or a whole frame.
