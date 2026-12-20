# Game Design

## Premise

You are a gravitational seed in cold, empty space. Loose particles drift past. You pull them
in. What you catch becomes mass; mass is gravity; gravity catches more. Eventually the thing
you have built ignites — and when you let it go, it takes a place in your night sky.

**Core loop:** particles → core → mass → currents → stronger pull → more particles.
**Long loop:** a cloud → a star → let it go → the sky remembers → a larger cloud.

> Since the zen redesign, a run is one star and the long game is a sky that fills.
> [`zen-redesign.md`](zen-redesign.md) is the reasoning and the measured numbers; this
> document is the economy and the fiction, updated to match it.

## The screen

```
┌─────────────────────────────────────────────────────────────────┐
│     ✦                        Pebble                     [≡]     │
│            ·           Enough grains to be a thing.        ✦    │
│                  ·    ╲   ·   ╱    ·                            │
│        ✦      ·    ·   ╲    ╱   ·      ·          ✦             │
│                ·   ·  ·  (CORE)  ·  ·   ·                       │
│          ·        ·    ╱    ╲    ·         ·                    │
│    ✦           ·      ╱   ·   ╲      ·                  ✦       │
│                                                                 │
│  Planet                                                         │
│  6.2 trillion                                                   │
│  ──────────────                                                 │
│  Gas Giant in a few minutes                                     │
└─────────────────────────────────────────────────────────────────┘
```

The window is the whole screen. The margin is one caption — the stage, the mass in words, a
hairline towards the next stage, and a rough sense of when — and a line of text that fades in
and out when something happens. Your own stars (✦) are in the sky behind everything.
Everything else is a sheet you summon with the button in the corner: **System** (the
currents, and how mass is made), **Energy**, **Sky** (letting a star go, the next cloud, the
tree, your catalogue), **Journal** and **Settings**. At the side on a desk, from the bottom on
a phone. The interface dims after a few seconds without movement.

### Reading the field

The field's job is to make the economy legible at a glance: how much is arriving, how much of
it you are catching, and how hard you are pulling. Three things carry that.

**Density** — how many particles are on screen, driven by `spawnRate`.

**The catch ratio** — every particle rolls against `captureFraction` when it spawns, so the
proportion that spiral in versus swing past is the same proportion the number is built from.
The near-misses are not decoration; they are what makes the capture upgrades legible.

**Motion** — and this is the one the current build under-serves.

#### Particle trails

A still frame of the field reads as a starfield: a scatter of dots with no direction. In
motion the inward drift is there, but it is subtle, and the moment something yanks the
field should be unmistakable. A short trail on each particle makes speed
and direction readable in a single frame.

How it is done matters, because the field is a pooled `ParticleContainer` holding exactly one
sprite per particle with no per-frame allocation. The obvious implementation — a few history
sprites trailing each particle — multiplies the particle budget by that number and throws
away the property the pool exists to protect.

Instead: **stretch each sprite along its own velocity vector.** Take rotation from
`atan2(vy, vx)` and scale the sprite's long axis with speed, leaving the short axis alone.
The particle texture is a soft radial dot, so stretching it produces a streak for free.

- No extra sprites and no extra draw calls; the budget slider keeps meaning what it says
- Costs one more dynamic property on the container (`rotation`) and an `atan2` per particle
- Falls out of the physics rather than being layered on top: particles accelerate as they
  fall, so streaks lengthen towards the core exactly where the motion is most interesting,
  and a stir swirls the streaks where you touched in a single frame

Two things to watch. Additive blending means overlapping streaks stack, so the stretch needs
a ceiling or the centre blows out at high particle counts. And a trail is motion, so under
`prefers-reduced-motion` it shortens to nothing — which the stretch factor makes a one-line
change rather than a separate code path.

## The one number

```
massPerSecond = spawnRate × captureFraction × massPerParticle × globalMultiplier
```

Four terms, one per early upgrade, each visible in a tooltip breakdown. A player who reads
that tooltip understands the whole game. Every later system enters by multiplying one of
these four terms — that constraint keeps a 40-upgrade endgame comprehensible.

### Capture, and why it saturates

```
effectiveReach  = captureRadius × sqrt(gravity)
captureFraction = effectiveReach / (effectiveReach + K)        // K = 30, tuned
```

Asymptotic to 1, never reaching it. Radius and gravity always do something, never break the
game, and the curve gives Phase 2's "efficiency" upgrades room to matter without needing a
hard cap the player can bump into.

### Upgrade formulas

Base values: gravity 1, radius 10, spawn 4/s, mass 1 per particle — an opening rate of
1.00 mass/s against a first upgrade costing 10.

| Upgrade | Base cost | Growth | Effect / level | Unlocks at | Ratio |
|---|---|---|---|---|---|
| Gravity Well | 10 | 1.425 | gravity ×1.34 | — | 0.41 (saturates) |
| Capture Radius | 25 | 1.50 | radius +4 | — | additive (saturates) |
| Particle Density | 30 | 1.685 | spawnRate ×1.165 | 20 | 0.29 |
| Particle Mass | 100 | 1.826 | massPerParticle ×1.34 | 250 | 0.49 |
| Accretion Efficiency | 750 | 3.79 | global ×1.34 | 1,200 | 0.22 |

### The ratio that decides everything

`ln(effect) / ln(growth)` is how much income an upgrade returns per order of magnitude spent.
Below 1 it returns less than it costs and progress is polynomial. **At exactly 1, income
tracks spending and mass climbs at a constant number of orders of magnitude per minute.**
Above 1 it blows up in finite time.

The three upgrades that survive to the late game sum to
**0.998** — near enough to 1 that the curve is a straight line in log
space. Gravity Well and Capture Radius sit outside that sum on purpose: both feed a capture
fraction that saturates towards 1, so they are cheap, strong, and finished within ten minutes.
They are the opening, not an engine.

Getting here took five passes:

1. Every upgrade below 1 → polynomial. 1e6 took over two hours.
2. Late-game upgrades summing to ~1.5 → finite-time blowup. 1e6 to 1e12 in 37 seconds.
3. Density additive against an exponential cost → its returns decayed to nothing, opening a
   dead zone where minutes 5-25 gained 2.3 orders and the next 15 gained 8. Making density
   multiplicative closed it.
4. Sum at 1.00 → dead straight, but 275s per doubling. Too slow.
5. Base costs cut to raise the rate constant, then effects and growth scaled together to make
   purchases chunkier without touching pacing. 89s per doubling, +2.1% per purchase.

The rate constant and the shape are separate dials, which is what made the last two passes
possible: `Π baseCost^ratio` sets how fast, the ratio sum sets whether it stays straight.

### Touching the field

Touching the field stirs it: a ripple where you touched, and a swirl in whatever is near. It
pays nothing, on purpose.

It used to be Gravity Pulse — five seconds of income on a ten-second cooldown, which made the
optimal way to play clicking every ten seconds forever, with three achievements named after
doing exactly that. A timer that pays is a chore with a reward attached. Now there is no best
rhythm to touch it in, so it is a toy, and being present is pleasant rather than required.

## The stage ladder

The number is abstract; the thing in the middle of the screen is not. Every threshold on the
ladder changes what you are, and the core visibly morphs into it.

```
dust → pebble → boulder → planetesimal → asteroid → protoplanet → planet   accretion
planet → gas giant → brown dwarf                                           accretes H
red dwarf (M) → orange (K) → yellow (G) → white (F) → blue-white (A)       the main sequence,
           → blue giant (B) → blue supergiant (O)                          as far as the cloud allows
★ let go:  M rises · K–A shed a planetary nebula · B, O go supernova      → into your sky
neutron star · black hole                                                  what a star leaves
```

Each run climbs only as far as its cloud allows — the first can make a Sun, later ones are
chosen, and Reach in the tree finds larger ones. The spectral classes are real: their colours
are blackbody colours, and each one's fate is the one its mass decides.

Driven by lifetime mass, not current mass, so spending never demotes your core. You built
those upgrades out of what you caught; the core keeps what it was.

### What a stage controls, and what it should

`StageLook` currently carries three things: a core colour, a particle colour, and a core
scale. That is enough to tell Dust from Gas Giant at a glance, and not enough to make them
feel like different places.

Four things are missing, in rough order of how much they'd buy:

**Core form — done.** Stages carry a `BodyKind` and each kind is a procedural canvas drawn
once at start-up. The fix that mattered was not the textures but the blending: the core used
to be additive, and additive light on a dark background *cannot be dark anywhere*, so a
boulder could never have a shadowed side however it was drawn. Solid kinds — motes, rocks,
worlds, gas giants — now draw with normal blending, carrying their silhouette in alpha and
their lighting in RGB, and occlude the field behind them. Only stars, embers and remnants
keep the glow, because that is what light actually does. The permanent quarter-of-white wash
over every core went with it.

**Particle size and count, traded against each other.** This is the one that carries the
ladder, and it is a single rule rather than two settings:

> As the core climbs, particles get **bigger** and **fewer**.

Dust is a haze of hundreds of specks that barely fall — your gravity is feeble, and what you
catch is catching *itself* as much as you. By Planet it should be sparse traffic of
individually visible meteors, each one an event. By the blue supergiant you are swallowing
whole moons: a handful of large bodies on screen at a time, each arriving with weight.

Indicative shape across the twelve accretion stages:

| Stage | Size | Count | Reads as |
|---|---|---|---|
| Dust | ×0.3 | ×4 | a haze, barely moving inward |
| Planetesimal | ×0.7 | ×2 | gravel, starting to fall |
| Asteroid | ×0.9 | ×1.5 | rocks on visible arcs |
| Planet | ×1.6 | ×0.8 | meteors, each one an event |
| Brown Dwarf | ×2.5 | ×0.45 | large bodies, sparse |
| Blue Supergiant | ×4.2 | ×0.22 | moons, one or two at a time |

**Count falls roughly as the inverse square of size**, so the total lit area stays in a narrow
band. That matters because the field blends additively: hold area roughly constant and the
screen stays evenly bright while its *character* changes completely. Let the area climb freely
and the late game is a white blowout; hold it exactly constant and the late game feels no
weightier than the early. A gentle rise — perhaps two-fold across the whole ladder — is right.

Keep a per-particle size spread at every stage and just move its centre, so each stage has
variety and the transitions read as gradual rather than as a costume change.

None of this touches the economy. Income is what it was; what changes is what income *looks
like*. The particle budget slider still caps the whole thing, and at the top of the ladder it
will barely be reached.

**Field density.** A stage can also widen or narrow the band the particles arrive in, so the
cloud visibly tightens as the core grows.

The first needs shader work. The other three are extra fields on `StageLook` threaded through
`FieldRates` — cheap, and they would make the early game read very differently from the late.

### More to buy as you climb

Measured on the current curve: the last new upgrade card — Field Lines, at 1e8 lifetime mass
— appears about **20 minutes** in. The ladder runs to about **55**. So for the last
thirty-five minutes the Core tab never changes: the same five cards with bigger numbers on
them.

The stage ladder tells you that you are growing; the thing you actually interact with does
not. Two ways to fix it:

- **Second-tier upgrades gated on stages** — a new line that appears at Planet, another at
  Brown Dwarf, each feeding a term the opening upgrades already feed but from a fresh cost
  base. Recommended: it reuses the whole upgrades-as-data pipeline, so each one is an entry
  in `upgrades.ts` and nothing else.
- **Stage perks** — a one-off choice presented on arrival at each stage. More interesting,
  much more to author and to balance.

**The constraint either way:** any new multiplicative upgrade adds to the cost-exponent sum,
and that sum is 0.998 for a reason. A second-tier upgrade must either take over a saturating
upgrade's share or be tuned so the total still lands near 1. Adding one "because it feels
good" is precisely how the ×1500 element chain made the game seventy times faster.

### Why the ladder resets where it does

The physics is mostly honest, and where it isn't, the break is useful.

**Dust through planet is core accretion** — real, and gravity-driven once you pass about a
kilometre. Below that, grains stick by electrostatic and van der Waals forces rather than by
gravity, which is why Planetesimal's blurb is the first to mention your own gravity holding
you together.

**Planet through star works, as long as what you accrete is hydrogen.** A rocky planet does
not become a star by putting on more rock; stars form top-down from collapsing gas clouds.
But gas giant → brown dwarf (13 Jupiter masses, deuterium fusion) → red dwarf (~0.08 solar
masses, hydrogen fusion) is a real, mass-gated sequence. Phase 2's element chain is what
gates it in the game, which means the correction pays for a system already planned.

**The main sequence is mass-gated too**, and it is the honest end of accretion: a star's
class is its mass. M through O is the whole range a cloud can make, and the cloud decides
where in it a run stops.

**A star to what it leaves is the one that runs backwards.** A star does not become a white
dwarf or a neutron star by gaining mass. It runs out of fuel and throws most of itself away —
gently, as a shell of gas, under about eight solar masses; all at once, as a supernova, over
it. That is the end of a run: you let the star go, it keeps its place in your sky, and what it
threw off is the Stardust the next one is enriched with. Supernovae and planetary nebulae
genuinely are where the heavy elements come from, so Stardust stops being a game-ism and
becomes the mechanism. The last two bodies carry no threshold at all: no amount of accretion
reaches them.

**Neutron star to black hole is correct and mass-driven.** Past the Tolman-Oppenheimer-
Volkoff limit (~2.2-2.9 solar masses) nothing holds it up. A pure threshold, no reset.

### Units

Mass is unitless, and each stage carries its real-world analogue as flavour — "≈ Earth",
"≈ Ceres". Making the currency literal kilograms was tempting, and the thresholds would have
written themselves, but prestige multipliers blow past any real threshold within two runs, at
which point literal units become a lie you have to keep maintaining.

### Thresholds

Placed against the measured curve rather than on round numbers, so promotions arrive on a
rhythm: roughly six minutes apart at the start, stretching to ten by the Sun. Times are the
first run, from the first cloud; the classes above G come from later clouds, and the gaps
widen on the way up because the stars do.

| Stage | Threshold | First run | Analogue |
|---|---|---|---|
| Dust | 0 | start | a grain of interstellar dust |
| Pebble | 100 | 1:09 | a handful of gravel |
| Boulder | 2e3 | 6:17 | a boulder |
| Planetesimal | 4e4 | 15:20 | a 1 km planetesimal |
| Asteroid | 6e5 | 21:50 | Ceres |
| Protoplanet | 1.5e7 | 28:41 | the Moon |
| Planet | 6e8 | 36:48 | Earth |
| Gas Giant | 4e10 | 46:26 | Jupiter |
| Brown Dwarf | 4e12 | 55:53 | 13 Jupiter masses |
| Red Dwarf (M) | 6e14 | 1:06:55 | 0.08 solar masses |
| Orange Dwarf (K) | 6e16 | 1:16:57 | 0.7 solar masses |
| Yellow Dwarf (G) | 1.2e19 | 1:29:04 | the Sun |
| White Star (F) | 6e21 | — | Procyon |
| Blue-White Star (A) | 6e24 | — | Sirius |
| Blue Giant (B) | 2e28 | — | Rigel |
| Blue Supergiant (O) | 2e32, to 2e37 | — | Alnitak |
| Neutron Star | — | what a supernova leaves | 1.4 solar masses |
| Black Hole | — | made from a neutron star in your sky | beyond 2.3 solar masses |

The first cloud is spent at 1:59 — the last half hour is the Sun easing to a finish as the
field thins.

## Progression

### Act I — Accretion (0-30 min)
The five upgrades. Particles are grey hydrogen, and the core climbs from dust to protoplanet.

### Act II — Ignition (30 min - 2 h)
The core passes Gas Giant and starts keeping the hydrogen it catches.

- **Energy** accumulates from fusion and spends on multipliers mass cannot buy. Two currencies
  with genuinely different sinks — the standard fix for a single-currency game going flat.
- **Elements**: hydrogen → helium → carbon → oxygen → iron. Each tier needs a *fusion
  temperature* upgrade and multiplies `massPerParticle`. Particle colour in the field already
  tracks your stage, so the screen reports progress without a number.
- **Magnetic Field** captures charged particles the gravity well misses — a second, parallel
  capture stat so the build has a choice in it.
- **Iron is a wall.** Fusing iron costs energy instead of producing it. The rate stalls. That
  is the prestige prompt, it is the real astrophysics, and it is the brake the curve needs.

### Act III — The sky (the long game)

A run is one star, and it ends when you let it go. The full design and its measurements are
in [`zen-redesign.md`](zen-redesign.md); in short:

- **Clouds.** Every run condenses from a cloud with a ceiling (the largest class it can make),
  a pace (small clouds are dense and quick, vast ones thin and slow) and a character — quiet,
  icy, ferrous or turning — that changes what falls in without one being the right answer.
  Income is multiplied by what is left of the cloud, so growth is exponential for almost all
  of a run and then eases off until the star is finished. A finished star earns nothing more
  however long it is left, which is what closed the old overnight exploit.
- **Letting go.** Any star can be let go from the moment it ignites, and pays Stardust as a
  gentle power of the orders of magnitude it grew — `1 + floor(3 × u^1.4)` — bounded by its
  cloud. The first of each class pays a discovery bonus. It takes a permanent place in your
  sky with its name, its class and the day you made it, and adds 2% to all mass, up to fifty
  stars.
- **The next cloud** is a choice between three, seeded so nothing rerolls, with a forecast in
  words. Between stars the field is empty.
- **The tree is bounded**: Reach (larger clouds can be found), Enrichment (x1.15 to all mass),
  Prior Ignition (start further up the element chain), Wider Gaze (more clouds to choose
  between). Every card ends, so permanent progress is finite and the summit — a blue
  supergiant in your own sky — stays a long way up.

Measured, for someone looking in four times a day: the first Sun on day one, a white star on
day three, a blue supergiant on day fourteen, the tree complete just before it.

### Act IV — Collapse (built differently: see `black-hole.md`)

*What follows is the plan as first written. The black hole that was built keeps the start of
it — a neutron star from your sky, fed past the TOV limit — and none of the rest: no currency,
no reset, no multiplier, nothing on a timer. It pays in sky instead.*

The neutron stars your B and O stars leave are where this starts: accrete one past the TOV
limit and it becomes a black hole. It would trade Stardust for **Singularities**, and unlock
mechanics rather than numbers:

- **Hawking Radiation** — passive mass while fully offline, the black hole's version of idle.
- **Relativistic Jets** — periodic burst production, an active layer that isn't clicking.
- **Time Dilation** — a literal simulation speed multiplier. Rare in the genre, obvious here.
- **Gravitational Lensing** — a shader that warps the starfield around the core. Pure
  spectacle and the best screenshot in the game.

### Act V — Galactic (endgame)
The black hole becomes a galactic nucleus; particles become stars, then dust lanes, then
satellite galaxies. Content here is **challenges** — runs under a restriction ("particles
repel", "no capture radius", "10x costs") that pay permanent multipliers. Cheap to author,
high replay, and they exercise systems that already exist.

> **Visual direction lives in `visual-design.md`** — whether the game is minimalist or
> physically grounded, the principles that have held, and a costed catalogue of what could be
> built next. This document is the economy and the fiction.

## Rebased upgrades and what a promotion is worth

*Built. The concept below survived contact with the balance tool; two of its numbers did
not, and what replaced them is the interesting part.*

### Reaching a stage used to give you nothing

Promotions were cosmetic. The core changed colour and size, the particles changed character,
a banner appeared — and income did not move by a single percent. The ladder told you that you
were growing while the thing you interact with did not react at all.

### Density resets at every promotion

*More particles* goes back to zero each time you are promoted, and its cost is **rebased** to
the new stage — otherwise, at the top of the ladder, buying two hundred levels from a base of 30 mass
costs nothing and the reset means nothing. The rebase is taken from the ladder's own
thresholds (`costScaleAt`), so moving a threshold moves the pricing with it instead of
silently changing how many levels a stage is worth.

Two reasons this is the right upgrade to do it to:

**It says what the visuals now say.** Climbing the ladder makes particles bigger and fewer.
Density is literally the count. Resetting it at each promotion is the mechanic agreeing with
the picture: the flow coarsens, and you rebuild it from a new, coarser baseline.

**It turns one static card into a live one at every stage.** Not a new card — the same card,
mattering again. Eleven times.

### Which forces a promotion to pay

A rebased upgrade stops compounding across the run, so whatever it contributed has to come
from somewhere else. Measured with the promotion multiplier switched off, the rebase alone
drops the curve from exponential to polynomial: 11.2 orders of magnitude after twenty-four
hours, against the whole ladder's 19.2. That is the wall the concept predicted, and it is why
the two halves are one change.

### What a promotion is worth: the part the concept got wrong

*The measurements in this section and the next were taken on the old ladder, whose top was
called Supergiant and sat at 1.5e19 — roughly where the Sun is now. They are kept because the
reasoning is the reason the code looks the way it does.*

The original answer was a flat **x3**, from `10 ^ (0.293 x 1.56)` — Density's cost exponent
times the ladder's average gap. Building it showed two problems.

**A flat multiplier is not one number.** The ladder's gaps run from 1.18 orders of magnitude
early to 2.3 late, so the same x3 is worth 0.40 of the growth exponent at the bottom and 0.21
at the top — strongest exactly where the game is most fragile. Measured, x1.8 took eight and
a half hours to reach Supergiant and x2.2 took ninety minutes, with nothing stable in
between, because nothing in between was the same number twice.

So the multiplier is **derived from the gap** instead: each promotion is worth
`10 ^ (share x gap)`, which contributes exactly `share` wherever it lands. The response to
tuning becomes smooth and monotone, and late promotions come out larger than early ones,
which is both what the maths wants and what a promotion should feel like. Cumulatively the
product telescopes into `costScaleAt(stage) ^ share` — the same ladder scale that reprices
Density. One idea, used twice: what the ladder takes on the cost side it hands back on the
income side.

**The share is not Density's exponent.** 0.293 was derived on the assumption that a rebased
Density gives up exactly its own contribution. Measured, 0.293 finished the ladder in 54
minutes with income doubling every 55 seconds — and that was against a bot with a separate
bug (below). Against a corrected bot the settled value is **0.24**, giving 1h 16m to
Supergiant and a 78-second doubling time, both mid-range.

### The bot was buying things no player would

While tuning, gain-per-purchase fell from 1.2% to 0.4%, below the design floor. The cause was
not the change: 57% of the bot's decisions were going into Gravity Well and Capture Radius at
a measured **0.0%** income gain each.

Capture saturates towards 1 without ever reaching it, so those two keep a positive gain
forever — vanishingly small, but never zero, and therefore never infinite payback. Once
everything else was expensive they remained the best finite score, and the bot bought max of
them. No player does that; the per-upgrade toggles exist precisely so a human can stop buying
a card reading "+0.0% income".

Adding a payback ceiling to the bot was a change to the measuring instrument made after
seeing a number worth disliking, which is the moment to be most careful. The defence is that
the rule is stated in the player's terms rather than tuned to a target — an upgrade that will
not repay itself within an hour is one you buy something else instead of — and that every
consequence was re-measured rather than assumed. With the ceiling in, gain per purchase is
16.5%, and every one of the bot's decisions is a purchase that moves income.

It also means the historical numbers in this document and the old bot's numbers are not
comparable. Anything measured before the ceiling was measured against a player who could not
read their own screen.

### Levels and investment are now different things

The auto-buy unlock used to read the current level. A rebased upgrade resets, so that
confiscated an auto-buyer the player had already earned, once per promotion. `levelsEver`
records levels ever bought and never decreases, and whether a current is open reads that
instead — one rule for every upgrade rather than an exception for the rebased ones. It is
also why the second star needs no opening at all: letting a star go keeps `levelsEver`.

### Still open here

Gravity Well and Capture Radius remain finished about ten minutes in, and their rows honestly
read *settled*. Rebasing them was considered and rejected: capture is bounded at 1, so
resetting it costs a fixed ~4x at every promotion, and the promotion multiplier would have to
be inflated by the same 4x to cancel it. Two large numbers whose visible net effect is what
you would get from neither is not a mechanic, it is bookkeeping.

The honest reading is that capture is an **onboarding** term, not a growth term: bounded,
front-loaded, and finished by design. What the late game needs is not a repaired capture card
but genuinely new ones.

| Upgrade | Unlocks at | Feeds | Idea |
|---|---|---|---|
| Frame Dragging | Planet | capture | the core's spin drags spacetime, widening the cross-section |
| Tidal Shear | Brown Dwarf | mass per particle | bodies are torn apart before impact, so less of each escapes |
| Radiation Pressure | Star | spawn rate | your own light stirs the cloud, sweeping more into reach |

Every one of these adds to the exponent sum, so each must either take share from a tier-one
upgrade or be tuned small. Adding one because it feels good is exactly how the x1500 element
chain once made the game seventy times faster.

## Beyond the black hole — the second half of the game

*Vision, not a plan. Nothing below should start before Phase 5 ships and people have actually
played the first half.*

> Life now has its own design note, [`life.md`](life.md). It keeps the outward ladder, but
> puts it in this universe, after the hole, instead of after a Bounce.

### Why the game needs a third act at all

Acts I to V are one verb: **accretion**. You pull things in, and the reward for pulling well
is being able to pull harder. The arc ends at a black hole because that is where gravity ends
— there is nothing further down that road. Adding a fourth prestige that grants more
multipliers would be the same game with bigger numbers.

The way out is to change the verb. Not "pull harder" but **propagate**: stop being a thing in
the universe and become the thing a universe comes from.

### The Bounce

The last collapse does not deepen. The core's interior reaches a density where it stops being
a hole and starts being a beginning: a **Big Bang**, and a new universe on the other side.

This is not invented for the game. Black-hole cosmology — the idea that the interior of a
black hole buds a new spacetime, and Smolin's cosmological natural selection built on top of
it — is a real, if speculative, line of thought. It is the one place in this game where the
physics is a live hypothesis rather than settled, and the game should say so rather than
pretend otherwise.

**What the Bounce grants is different in kind from Stardust and Singularities.** Those were
currencies you spent on multipliers. The Bounce grants **Constants**: you tune the physics of
the universe you are about to create. Stronger gravity means faster accretion but shorter-lived
stars. A denser early universe means more seeds but a hotter, more hostile start. That is a
build, not a number — and it is cosmological natural selection as a game mechanic, which is
exactly what the idea is for.

### Life

In the new universe you seed, a planet does something the last one never did: it stays wet
long enough. **Life starts at the Planet stage** — the first ladder rung that could ever have
hosted it — and the second half of the game runs on a ladder that mirrors the first, pointing
outward instead of inward.

```
inward, gravity   dust ────────────────────────────> black hole
                                    ↓ Bounce
outward, life     tide pool ──────────────────────> Type III civilisation
```

The natural spine for the outward ladder already exists and is real: the **Kardashev scale**.

| Rung | What you are | What you harvest |
|---|---|---|
| Abiogenesis | chemistry that copies itself | gradients |
| Multicellular | bodies | sunlight |
| Intelligence | a species that models the world | fire, agriculture |
| Type I | a planetary civilisation | a planet's energy budget |
| Type II | a Dyson swarm | a whole star's output |
| Type III | a galactic civilisation | a galaxy's stars |

Mass stops being the currency somewhere around Type I — you cannot weigh a civilisation
usefully — and **energy captured** takes over, which is what Kardashev actually measures and
what the disk already taught the player to think about.

### What this reuses

The particle field does not need replacing, it needs **inverting**. The same pool, the same
trails, the same budget — but particles are no longer things falling *in* to be eaten. They
are stars you reach, and they **light up and stay** rather than being absorbed. The core stops
being a sink and becomes an origin. One renderer, two meanings, and the transition from one
to the other is the single best visual moment the game could have.

### The honest caveat

This is a second game bolted to the first. It is larger than Acts I to V put together: a new
economy, a new ladder, a new verb, and a UI that has to hold both. It earns its place only if
the first half is finished and people want more of it. Written down now so the first half can
be built without closing the door on it — the stage ladder as data, the renderer behind an
interface, and the economy with no DOM in it are all already the right shape for this.

## Supporting systems

### The energy economy

Five planned features turned out to be one system: the disk is where energy comes from, the
element chain is what it is for, and the two upgrades bought with energy bring the chain
closer. Nothing here is worth shipping alone.

**The disk** forms once the core is heavy enough to have one, and taxes the infall:

```
energyPerSecond = rawMassPerSecond × diskThroughput
```

*Raw* infall — before the element multiplier. That ordering is load-bearing, not cosmetic:
energy decides the element tier, the tier multiplies mass income, and if mass income then fed
energy the loop would close. It did, in the first attempt, and each tier funded the disk level
that reached the next one. The whole chain fired in under a second.

**The element chain** is gated on `diskThroughput` — the fraction of infall converted — not on
energy per second. Absolute energy requirements looked right and were not: energy income is
proportional to mass income, which spans twenty orders of magnitude over a run, so any fixed
set of thresholds is crossed almost simultaneously somewhere in the middle. A fraction does
not inflate, so tiers are paced by the disk's cost curve, which is a dial that behaves.

| Tier | Element | mass/particle × | Throughput needed |
|---|---|---|---|
| 0 | Hydrogen | ×1.00 | — |
| 1 | Helium | ×1.35 | 0.006% |
| 2 | Carbon | ×1.80 | 0.15% |
| 3 | Oxygen | ×2.40 | 3% |
| 4 | Silicon | ×3.00 | 60% |
| 5 | Iron | — | nothing reaches it |

**Those multipliers look timid and are not.** With the mass upgrades' cost exponents summing
to about 1, income tracks capital, so a flat multiplier scales the growth *rate* rather than
the total. The first attempt gave the chain a ×1500 top end and made the entire game roughly
seventy times faster — the last four stages arrived within one second of each other. A ×3
chain is worth about a doubling of pace, which is already a lot. **This is the single easiest
way to wreck the tuning, and it does not look dangerous while you are doing it.**

**Energy is the stock.** It buys two things, and both bring the next element closer from
opposite directions: *Accretion Disk* raises throughput, *Magnetic Confinement* lowers what
each tier asks for. Spending the stock never costs a tier, so the two pressures never fight.

**Iron is where it stops**, and that is astrophysics rather than a balance decision: fusing
iron consumes energy instead of releasing it, so no throughput reaches it. It is listed with
no requirement at all, the way the ladder lists the stages only a collapse can reach.

The stall it causes is Phase 3's prestige prompt. Until prestige exists it is *only* the end
of the chain — everything else keeps climbing, so there is no dead end. Shipping a real wall
before there is a way through it would be the worst state to leave a player in.

### Automation: currents

Every upgrade is a **current**. It is begun once, by hand — the only purchase the game asks
you to make yourself, about eight in a first run and none in later ones — and from then on it
flows. A current can be **held** if you would rather tend it by hand.

The automation buys whatever repays itself soonest and leaves alone anything that would not
soon enough. "Soon enough" is measured in the run's own time: a dozen tenfolds of its present
growth, which is about an hour in the first run and far longer in a vast, slow cloud. That is
what lets it be the default. Capture saturates towards 1 without arriving, so a level of
Gravity Well is always worth *something* — and the cheapest-first automation it replaced
poured over half of everything into two cards reading +0.00%, with the fix left to the
player. Now a saturated card simply **settles**, and says so.

It used to take twenty-five levels of an upgrade to unlock its auto-buyer: a hundred and
twenty-five clicks of proving you wanted not to click.

A **reserve** slider holds back a fraction of your mass, so the currents can handle the
cheap end while you save towards something by hand.

### Achievements

About seventy. Each multiplies everything by 1.02.

That sounds small and is not: a constant multiplier scales the growth *rate*, not just the
total, so across a run that gains twenty orders of magnitude a single 2% achievement is worth
a sizeable share of one. The full set is about x4 by the end of a career.

They avoid mirroring the stage ladder, which already rewards getting heavier. These are about
what you did to get there — levels bought, crossing half and then ninety percent capture,
letting your currents flow, coming back after a day away — and about the sky: a red dwarf
kept, a planetary nebula, a supernova, every class from M to O, a star stopped short. None
rewards doing something on a timer.

### The rest

- **Numbers are words**: `4.15 billion`, not `4.151 B`, and the caption repaints once a
  second. Letters, scientific and engineering remain a choice in Settings.
- **The sheet** — System, Energy, Sky, Journal, Settings. Energy appears with the disk; Sky
  once the core is a star that could be let go. A game that unfolds beats one that opens
  with four empty rooms.
- **Settings** — particle budget slider (perf and taste), reduced motion, sound and volume,
  the reserve, save export/import, hard reset behind a confirm.
- **Sound** — generated, never looped: a drone whose root walks down a pentatonic as the body
  grows, sparse notes over it, and a bell when something changes. Off until asked for.
- **Away** — an absence is just time, credited for up to a month. The note on return says
  what happened, including a star that finished while you were gone; it never says what was
  forfeited, because nothing is.

## Accessibility and performance targets

- `prefers-reduced-motion` → fewer particles, no particle trails, no camera shake, no bloom pulse.
- Colourblind-safe element palette; element tier is never signalled by colour alone.
- Full keyboard navigation of the upgrade column; the field is decorative and `aria-hidden`.
- 60 fps at 20k particles mid-range, 2k on mobile; economy tick < 1 ms; UI at 10-15 Hz.

## Balance methodology

Pacing gets tested, not guessed. A headless sim (`npm run balance`) plays the game the way it
now expects to be played — every current begun once, as soon as it can be, and then left to
the game's own automation — and prints time-to-milestone for the first star:

```
  Pebble                100       1:09
  Boulder           2.000e3       6:17
  Planetesimal      4.000e4      15:20
  Asteroid          6.000e5      21:50
  Protoplanet       1.500e7      28:41
  Planet            6.000e8      36:48
  Gas Giant        4.000e10      46:26
  Brown Dwarf      4.000e12      55:53
  Red Dwarf        6.000e14    1:06:55
  Orange Dwarf     6.000e16    1:16:57
  Yellow Dwarf     1.200e19    1:29:04
  Cloud spent        1:58:58

  curve shape — log10(mass) every 5 minutes
  0m:0.0  5m:3.1  10m:3.8  15m:4.5  20m:5.4  25m:6.4  30m:7.4  35m:8.4  40m:9.3  45m:10.3
  50m:11.3  55m:12.4  60m:13.3  65m:14.3  70m:15.4  75m:16.4  80m:17.2  85m:18.2  90m:19.2
  95m:20.1  100m:20.9  105m:21.6  110m:21.8  115m:21.8

  first hour: 234 levels bought   income doubles every 98s   (target 45-150s)
```

Because the tool no longer carries a bot of its own, **the thing being measured and the thing
doing the measuring are the same code**: it cannot disagree with the game about what playing
it looks like. It used to: an earlier bot spent more than half its decisions on two saturated
cards, and that was the clue that led to value-aware automation in the game itself.

It then plays **whole careers**: choose a cloud, let the star finish, let it go, spend the
Stardust, repeat — placed on the calendar of someone who looks in four times a day, so a star
that finishes at three in the morning waits until eight. It reports the day each class is
first made and the day the tree is complete, for a player who always takes the largest cloud
and one who always takes the smallest. Those two bracket every real player. The numbers are
in [`zen-redesign.md`](zen-redesign.md) §6.

The stage ladder *is* the milestone list, so a threshold moved in `sim/stages.ts` shows up
here without anything else changing.

Two metrics were wrong before they were right. Counting purchases turned out to measure the
bot's policy rather than the design — an agent that buys the moment it can afford anything
always buys one level at a time, whatever the curve. And doubling time was first computed as
a median of per-interval rates, which measured the sampling cadence rather than the game:
income only moves when something is bought, so most intervals gain nothing and the ones that
gain a sliver report an enormous seconds-per-doubling. It is now measured across the whole
window.

The assertion that matters most compares the slope of the curve early against the slope late,
up to the last promotion before the cloud starts to thin. A ratio outside 0.7-1.8 means the
exponent sum has drifted off 1, which is the single change that can quietly ruin the whole
game.

The bounds in `tests/balance.test.ts` are generous on purpose. They are not claiming the
tuning is good; they catch a change that doubles the first hour, opens a wall in the middle,
or collapses the long game into an afternoon — including the one that first tuned it: a tree
that made the summit a six-day trip. All of these are easy to do by accident and invisible in
a five-minute play test.
