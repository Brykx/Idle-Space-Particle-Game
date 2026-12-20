# The black hole, and what comes after it

A design, decided and built. It comes from five briefs written side by side — the economy,
the look, the words and the sound, the physics, and the player's whole career — and where they
disagreed this says which way it went and why. Section 13 is the build order; section 16 is
what was built, and where it differs.

## 1. What it is

The game is about making light. The black hole is where light ends, so it is the first thing
you make that is dark and quiet, and the thing that shows you everything you made: your own
sky, bent round it.

- **It is made from your sky.** The supernovae your blue giants and supergiants leave are
  neutron stars. Feed one, between stars, until nothing can hold it up, and let it fall.
- **It never leaves.** A star is a run; the hole is a career. It keeps only its mass, and
  from then on it waits at the heart of your sky between stars, and grows whenever you feed it.
- **It pays in sky, not in numbers.** No currency, no multiplier, no reset. What it gives is
  the best sight in the game, a ladder of its own in real solar masses, a galaxy, and at the
  end of the ladder a view of the far future of everything you made.

## 2. Decided, and what was cut

Every brief cut the same things, for the same reasons:

- **No new currency.** "Singularities" bought with Stardust is a second tree for bigger
  numbers — and names the one part of a hole that probably is not real.
- **No reset.** After weeks of making a sky, a reset is loss.
- **No multiplier from the hole.** Income tracks capital here, so a flat multiplier changes the
  growth rate of everything (the x1500 element chain once made the game seventy times faster).
  Nothing about the hole enters `deriveRates`.
- **No Hawking radiation as income.** It is backwards — radiating costs a hole mass — it is
  about 1e-30 W for a stellar hole, and `offline.ts` already pays for time away in full.
- **No time dilation as a speed multiplier.** It is a multiplier in costume, and the wrong way
  round. It survives as a look (infall slows, reddens and fades, and is never seen to cross),
  and as the reason the far-future view exists.
- **No jets as an "active layer".** Anything on a timer that pays breaks "nothing asks for you".
  Jets are a look, at high mass.
- **Nothing you made is spent.** Only remnants fall in, and the sky never draws them.
- **The Bounce waits.** Black-hole cosmology is a live hypothesis and a second game; it is not
  built now, and if it ever is, it keeps the first universe whole.

## 3. First Dark: a neutron star, fed until it falls

**Who can.** From the first time your sky holds a star let go as a supernova (a B or O star),
the choose screen, under the clouds, offers to feed its neutron star. The first such star in
the sky is the one offered (on the measured career, day ten or eleven).

**The feeding.** Its companion is the cloud. The neutron star is the body in the middle (the
`remnant` shader: a hard point, a trapped ring, two beams). As it is fed its beams quicken —
accretion really does spin neutron stars up — and the heartbeat you hear quickens with them.
It climbs from 1.4 suns to 2.3 in about half an hour.

**At the limit it waits.** A spinning neutron star is held up past the Tolman-Oppenheimer-
Volkoff limit by its spin, and collapses as it slows. So at 2.3 suns the feeding pauses, and
the caption says *At the limit. Let it fall when you like.* with **Let it fall**. The moment
never happens to an empty room, and nothing is lost by waiting.

**The collapse** is First Light run backwards: a `collapse` moment, turning at 17 seconds.

| s | Seen | Heard |
|---|---|---|
| 0–4 | the field stills; the beams slow | `hush`; the heartbeat slows |
| 4–8 | it reddens and dims, no flash; the field's own clock slows, so the infall freezes | the drone glides down two octaves into a low-pass; the breath stops |
| 8–13 | dark (`dim` to 1, where First Light stops at 0.86); one red ember at 2% so the screen never looks frozen | silence |
| 13–17 | the sky comes back, bent round a black disc: the lens grows from weak to full | silence |
| 17 | the photon ring catches; the shadow rings down (two cycles, each a quarter of the last); the disc lights from the inside out over six seconds; infall resumes | the hole's bell; the drone returns in B♭ over ten seconds |

Then the rest of the first feeding: its companion keeps falling in for about two and a half
hours more, and the hole grows. *Black Hole · 2.3 suns.*

## 4. The hole's ladder, in real solar masses

Mass in the star game is unitless. The hole's is not: it is weighed in suns, and for the first
time the caption counts real ones. Its ladder is its own list (`sim/hole.ts`), kept apart from
`ACCRETION_STAGES`, which prices Density and caps clouds.

| Class | From (suns) | Analogue | Feeding hours to cross |
|---|---|---|---|
| (Neutron Star) | 1.4 | what your supernova left | 0.5 |
| Black Hole | 2.3 | the TOV limit | 6 |
| Stellar Black Hole | 10 | Cygnus X-1, 21 suns | 12 |
| Heavy Black Hole | 60 | GW150914's remnant, 62 suns | 24 |
| Intermediate Black Hole | 1,000 | Omega Centauri's, at least 8,200 | 60 |
| Supermassive Black Hole | 1e6 | Sagittarius A\*, 4.3 million | 72 |
| Quasar | 1e8 | 3C 273, the first quasar found | 96 |
| Ultramassive Black Hole | 1e10, to the limit at 5e10 | TON 618, about 40 billion | 60 |

The ladder ends at about fifty billion suns because no disc can feed a hole past it: further
out, gas becomes stars before it can fall in (King 2016). That is the same kind of wall as
iron and the 150-sun star.

**Growth is closed-form.** Within a class the hole climbs at a constant rate in orders of
magnitude per hour of feeding (the class's width over its hours), so its mass is an exact
function of time fed, across any number of classes. Offline, the forecast and the balance tool
need no new stepping, and one long step equals many short ones exactly. At its real limit a
hole of any size doubles in about thirty-five million years; here the young ones are fed
faster, and the Journal says so.

**What each class changes** is what you see and hear, never income: the disc cools from white
towards amber as the hole grows (a disc's temperature falls as M^-1/4); the Hawking quanta get
sparser and lower (a heavier hole is colder); the hole's bell deepens (its ringing goes as
1/M); jets from Quasar on; and at Supermassive, the galaxy (section 8).

## 5. Feedings

Between stars, under the clouds, three feedings are offered. A feeding is a run whose body is
the hole, with nothing to buy: no currents, no fusion, no automation. Only one of a cloud and
a feeding is ever under way.

- **What is offered** is three lengths — *about an hour*, *a few hours*, *overnight* (1, 3 and
  9 hours of feeding) — named by what falls in, from the hole's scale: a stray gas cloud, a
  dense core, a molecular cloud; later a star cluster's gas, a globular cluster; later still a
  gas stream, a dwarf galaxy, a galaxy merging. The kind changes the look, not the pace:
  choosing one is about when you will be back. Nothing is offered longer than overnight, or the
  game collapses to one decision a day.
- **Each offer says where it takes the hole**: *to about 7 suns*, or *past Stellar*.
- **During a feeding** the caption reads `Stellar Black Hole · 41 suns`, the hairline runs
  towards the next class, and the line under it says when: *Heavy within the hour*.
- **When it ends**: *It has eaten everything it was given. Feed it again when you like.* The
  choose screen opens; the hole is back at the heart of your sky, exactly as heavy.
- **Letting it rest** early is allowed and costs nothing: the hole keeps what it has.

## 6. Your remnants fall in

Once there is a hole, every B or O star you let go sends its neutron star into it. The release
plays as before; then, between stars, the neutron star spirals into the hole with a chirp and a
ripple across the sky, and the hole gains 1.3 suns (the rest leaves as gravitational waves).
The star's record gains a line: *Its neutron star fell into your hole.* Worth a lot to a young
hole and little to an old one: its value is the moment, and a reason to keep making blue stars
after the tree is complete.

## 7. What you see

**The hole is drawn entirely as what it does to light** — Luminet's 1979 picture, not
Interstellar's (which removed the Doppler asymmetry on purpose) and not the EHT's false colour.

- **The lens.** The sky and the nebula are rendered into a mipmapped texture, about once a
  second (every frame during an arrival, a nova, a merger or a dim), and a full-screen quad
  draws them bent: `x = b/b_c`, `a(x) = -log(1 - 1/x) - 0.2302/x - 0.17/x^3` (a fit to the
  Schwarzschild deflection, within 1.2% outside the photon ring), `src = centre + d/x · (x -
  K·a) · shadow`. Inside the shadow, black. Inside the Einstein ring the sky is mirrored, as it
  should be. Not a Pixi `Filter` (no mipmaps: the inner images would sparkle), and not
  windowed (deflection falls only as 1/b). The particles are not lensed.
- **The body.** A true-black shadow of radius √27 GM/c²; a hairline photon ring; the disc's far
  side lifted over the top and its underside wrapped beneath; white on the side coming towards
  you and amber on the side going away; Novikov-Thorne temperature coloured with the game's own
  class colours; streaks that shear at the Kepler rate without winding up. The inclination comes
  from the field's tilt. One normal-blended, premultiplied pass both glows and occludes, so the
  hole needs no occluder.
- **Quiet and fed.** Between feedings almost nothing falls in, and the hole is what the EHT saw:
  a thin ring round a shadow. Fed, the disc lights.
- **Nothing lands.** Infall is plasma, not rock: it spirals one way round, brightens inward, and
  is absorbed at the disc's outer edge, fading, never with a flash. The impact flash never fires
  at a hole.
- **The neutron star** gets a weak lens, which the collapse grows.

## 8. After: the galaxy

At Supermassive the hole becomes a galactic nucleus, and the view can step back past the sky:
the band that has crossed your sky since the first dust turns out to be a galaxy, seen from
inside. *Its galaxy*, in the caption while the hole is the body:

- the hole at the bulge, two arms (a density wave: 14° log spirals at a pattern speed), dust
  lanes, young stars blue just past an arm and gold as they age;
- **your stars on the arms**, the brightest points, each name fading in once: *Everything you
  made, seen from outside it*;
- thousands of stars orbiting on the GPU on a flat rotation curve, one draw call.

## 9. After: let time pass

Close to the edge, a second of yours is a year outside, then a century. From the hole's birth,
the caption offers **Let time pass** (and **Back to now**): a two-and-a-half-minute view of the
far future of your sky, in the order physics gives. It changes no record and can be left at
any time.

- The sky's turn speeds up until your stars smear into coloured rings round the hole, and the
  drone becomes **your sky as a chord**: one voice per star, pitched by class.
- Ten seconds per order of magnitude of years. Each star ends at its lifetime
  (log₁₀ years ≈ 10 − 2.5 log₁₀ M): blue stars first, a supernova flaring as it goes; Suns
  shedding their gas into white dwarfs; red dwarfs last, each turning blue near the end. As each
  goes its name and the day you made it show once, and its voice leaves the chord. The credits
  are your stars. **The last to burn is your lightest red dwarf.**
- Then only the hole. Its evaporation is a chirp; then a flash; then the First Light chord. The
  first light and the last light are the same chord.
- Eight seconds of dark and silence. *None of this has happened yet.* The sky returns in the
  order you made it, the first star first, each glint a step higher: fifty stars in about ten
  seconds, as a rising arpeggio.

Proton decay and red dwarfs turning blue say what they are: models, not observations.

## 10. Sound

- **The key of B♭.** The pressure waves round the black hole in the Perseus cluster are a B♭,
  fifty-seven octaves below middle C. The neutron star and the hole are in B♭; the key changes
  inside the collapse's silence, so no clash is ever heard.
- **The hole's bell**: partials at its quasinormal ratios 1 : 1.604 : 2.165 (l = 2, 3, 4).
- **Breath while it feeds**: seeded noise through narrow bands at the key's notes, slowly
  detuned — the Perseus sonification, in key, at the level of the feeding.
- **Hawking quanta** in place of the drone's notes at a hole: sparse sine pips on the
  pentatonic, sparser and lower as the hole grows.
- **The neutron star's heartbeat**: one pulse per beam sweep, quickening as it is fed.
- **The chirp** (two holes becoming one; a remnant falling in): GW150914, slowed, ending on
  the key; amplitude rising as f^(2/3), then a short ringdown.
- Nothing below 100 Hz without its octave above it (phone speakers).

## 11. Rare sights at the hole

- **A star torn apart** (rare, at Heavy and up, below the Hills mass): a star on a parabola,
  stretched, half of it falling back and half leaving, a flash where the stream crosses itself,
  and the disc fading as t^-5/3.
- **Two black holes, becoming one** (rarest, heard): nothing to see but a ripple through the sky;
  the Journal's first thing *heard*. *First heard on 14 September 2015.*

## 12. Words

In the game's voice: plain, quiet, exact. The lines live with the code that shows them; these
set the tone.

- *At the limit. Let it fall when you like.*
- *Everything near it goes dark for a while. When the light comes back, it will be bending
  round a black hole.* — **Let it fall** / **Not yet**
- *What is behind it is not hidden. Its light bends round the edge and reaches you anyway.*
- *The collapse takes less than a millisecond. From outside it never finishes: its last light
  leaves more slowly every instant, redder and fainter.*
- *It does shine, a little: a few hundred-millionths of a degree warm.*
- *Disturbed, a black hole rings like a bell, at notes set only by its mass and spin.*
- *Nothing is falling in.*
- *None of this has happened yet. The universe is not yet fourteen billion years old. Not one
  red dwarf has gone out.*

## 13. Build order

1. **The hole** (the core): `sim/hole.ts` with the ladder and closed-form feeding, the state
   and a v6 save, feedings and First Dark on the choose screen, the caption, the Sky sheet's
   hole, remnants falling in at release, five achievements, the balance tool's hole career, and
   tests. *Built by the main line.*
2. **The look**: the new hole shader, the lens, nothing landing, the quiet and fed hole, the
   neutron star's weak lens, and the collapse moment. *Built in parallel.*
3. **The sound**: B♭, the bell, the breath, the quanta, the heartbeat, the collapse's glide and
   silence, the chirp, and the chord, the evaporation and the return for section 9. *In
   parallel.*
4. **The galaxy** view (section 8). *In parallel.*
5. **Let time pass** (section 9): the timeline as pure, tested data, and the view. *In parallel.*
6. **Integration**, browser tests, docs, and a review.
7. Then: the rare sights at the hole, jets, and an O star that goes out instead of exploding.

## 14. Saves

Version 6 adds `hole` (null until First Dark: its mass in suns, the day it was born, which
star's neutron star it was, how many remnants have fallen in) and `feeding` (null, or the kind,
the hole's mass when it began, seconds fed, its length, and whether it is held at the limit).
Star records gain the seed of their cloud, so a future "Visit" draws the planets you watched
form. A version 5 save migrates with both null: a veteran with blue stars in the sky is offered
First Dark the next time they choose.

## 15. Measured

The balance tool gains a hole career on top of the star career, under three policies —
hole-first (feed whenever there is a choice), summit-first (stars until the first O, then
feed), and alternating — reporting the day each class is reached. Targets, looking in four
times a day: First Dark within a day of the first B star; Supermassive between days 16 and 24
hole-first; the limit between days 25 and 35; twice a day within the same factor of two the
star career keeps. Every existing star measurement holds, and the end-of-everything blue
supergiant still takes over four hours.

## 16. As built

All of sections 3 to 11, and the optional rare sights and jets. In code:

- **The rules** are `sim/hole.ts`: the ladder in suns (with the hours of section 4 as built:
  6, 12, 24, 60, 72, 96 and 60), growth as an exact function of time fed, First Dark held at the
  limit until it is let fall (and able to wait through a star), three lengths of feeding named
  by the hole's scale, letting it rest, and every later supernova's neutron star falling in for
  1.3 suns. Save version 6. Star records keep their cloud's seed.
- **The game** (`game.svelte.ts`) makes the middle of the screen a subject of its own between
  stars: the caption weighs the neutron star or the hole in suns, the Sky sheet tells the hole's
  story and offers the feedings beside the clouds, the Journal shows its ladder, and the away
  dialog says what fell in. The collapse is a 17-second moment that only happens when asked.
- **The look**: the hole as Luminet drew it (`shading.ts`, `HOLE` with its own premultiplied
  main), the lens as a full-screen mesh over a mipmapped texture of the sky and the cloud, drawn
  again about once a second at rest (`lens.ts`, `deflection.ts`); nothing lands (what falls in
  is taken at the disc's outer edge and fades), nine in ten things fall one way round, the disc
  cools as the hole climbs its ladder, and the neutron star's beams quicken as it is fed. The
  collapse (`moment.ts`, `'collapse'`): it reddens and goes out, the dark, the sky back round a
  black disc, the photon ring catching, the ringdown, the disc lighting from the inside out.
- **The sound** (`ambience.ts`): B♭, the hole's bell on its quasinormal ratios, the breath while
  it feeds, Hawking quanta colder as it grows, the neutron star's heartbeat, the collapse's glide
  into true silence, the chirp, and the far future's chord, voices, last chirp and Return.
- **Rare sights at the hole**: a star torn apart (from a heavy hole up to the Hills mass), and two
  holes heard becoming one (rarest; only a ripple to see, and a sound under reduced motion).
- **Jets** (`jets.ts`) from the Quasar class, brightest while fed: one jet, its knots racing out,
  and the counter-jet only a hint.
- **The galaxy** (`sim/galaxy.ts`, `galaxyView.ts`) from Supermassive: the sky's band opening into
  the disc round the hole, your stars named on its arms, thousands more orbiting on the GPU.
- **Let time pass** (`sim/future.ts`, `futureView.ts`): the far future of your own sky as a show
  of about two and a half minutes, in the order physics gives, ending in the Return. Watching
  it to the end earns As Promised.
- **Five achievements**: Nothing Holds, Heavier Than Any Star, At the Centre, Nothing More Falls
  In, As Promised.

**Measured** (`npm run balance`, looking in four times a day): fed whenever it can be, First
Dark on day 10.9, Supermassive on day 17.3, the end of the ladder on day 29.8; fed from the
first blue supergiant, day 14.8, 20.5 and 33.3. Twice a day, the climb from First Dark to the end
takes the same nineteen days.

**Galleries**: `bodies.html?stage=blackHole` (with `&feed=`, `&class=`, `&lens=0`, `&k=`,
`&sky=`, `&sight=torn` or `heard`), `bodies.html?stage=neutronStar&promote=blackHole` for the
collapse, `galaxy.html?stars=40`, and `future.html?stars=20`.

**Not built**, and where it might go: the disc's orbiting hotspots, infall stretched by the
tides, the outward ring as the neutron star goes out, and an O star let go that goes out instead
of exploding. And the Bounce: the second half, in which, after a few universes, one has the
physics for life, and the game follows life outward instead of matter inward. Its design note
is `life.md`, which puts life in this universe instead, after the hole.
