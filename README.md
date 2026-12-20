# Idle Space Particle Game

An idle game about gravity. Loose particles drift through empty space; you pull them in. What
you catch becomes mass, mass is gravity, and gravity catches more. Eventually the thing you
have built ignites — and when you let it go, it takes a place in your night sky for good.

It is meant to be calm. Nothing asks for you: being present is pleasant and never required,
and being away costs nothing.

## What it is now

**A run is one star.** It condenses out of a cloud, climbs a ladder of real bodies — dust,
pebble, planetesimal, planet, gas giant, brown dwarf — ignites, and grows through the
spectral classes its cloud allows, M through O, until the cloud is spent. The field thins as
it happens, and a finished star sits alone in a cleared sky.

**Then you let it go.** What happens depends on its mass, as it does in the sky: a red dwarf
simply rises; a star up to eight solar masses sheds a shell of glowing gas around a white
dwarf; anything heavier ends in a supernova. Its light rises to its own place in your sky,
with its name and the day you made it, and every run after is played in front of the ones
before. Then you choose the next cloud — small and quick, or vast and slow — from three or
more on offer.

**It gathers a system on the way.** Moons from the protoplanet on, and two forks that
decide what it is: an ocean world or a desert, and a ringed giant or one with five moons.
They are already answered by the cloud and yours to change while they are open; none of it
touches the economy, and every star in your sky is listed with what it was.

**The view steps back as it grows,** so a blue supergiant towers over the field it is
swallowing instead of being a bigger ball.

**Now and then, something passes through** — a meteor stream, a comet swinging round the
body, a planet with no star of its own drifting past and pulling the dust after it, something
striking the body hard enough to scar it, a flare off a star's limb, a nova in the sky behind.
Only while someone is watching, about once in ten minutes of it, and never made up for
afterwards; nothing to click, and the Journal remembers what you have seen. Two more are once
in a long while, and the Journal does not name them until they have come.

**Promotions are moments.** The field holds its breath, and the new body arrives with its
name and a bell. Where the physics is the event, you see it: the asteroid pulls itself round,
molten, and cools into a protoplanet; a gas envelope gathers round the planet and swallows
it; a star's new temperature spreads across it from the middle. Once a run, when the core
ignites, the screen goes dark first, and the new star's light crosses the field and turns
every rock towards it.

**The rest is quiet.** Each upgrade is a *current*: begun once by hand, after which it flows
by itself, buying whatever repays itself soonest and leaving alone whatever would not. The
screen is the field and a single caption — the stage, the mass in words, a hairline, and a
rough sense of when — with everything else in a sheet you summon. Sound, if you want it, is
a generated drone that follows the body in the middle of the screen.

The first star takes about two hours. The largest the sky allows is a couple of weeks of
looking in now and then. The reasoning behind all of it is in
[the zen redesign](docs/zen-redesign.md).

## Running it

```sh
npm install
npm run dev        # http://localhost:5173
```

| Script | What it does |
|---|---|
| `npm run check` | Typecheck, including `.svelte` files |
| `npm run test` | Unit tests — economy, clouds, the sky, saves, pacing, careers |
| `npm run test:e2e` | Browser tests (Playwright), including a phone viewport and the audio |
| `npm run build` | Production bundle into `dist/` |
| `npm run balance` | Pacing report: the first star stage by stage, and whole careers on a calendar |
| `npm run bodies` | A gallery of every body, release, sky and promotion, at `/bodies.html?stage=…` |

## How it is put together

The economy simulation is authoritative and the particle field is a readout of it. Absorbed
particles are drawn at whatever rate makes the income legible; the number on screen would be
identical with the canvas switched off.

That split is the whole architecture. It means offline progress, exact big-number arithmetic
and the particle budget are three independent concerns rather than one tangle — and it means
`src/sim/` imports no DOM, no Pixi and no framework, so it runs in Node and gets real tests.

```
src/sim/      pure economy: numbers, upgrades, stages, clouds and the sky as data;
              rates, automation, offline, forecasts, saves; the rules for rare sights
src/render/   the field, the sky, the release, the sights; the only place Pixi is imported
src/audio/    the generated ambience
src/ui/       Svelte components: the caption, the sheet and its pages
src/game.svelte.ts   the loop: 20 Hz fixed tick, wall-clock reconciliation, autosave
tools/        headless pacing and career simulation; the body gallery
```

## Documents

- [The zen redesign](docs/zen-redesign.md) — what the game asks of the player and gives back,
  and the measurements it was tuned to
- [Game design](docs/game-design.md) — the core formula, the ladder, the economy
- [Visual design](docs/visual-design.md) — real in the window, minimal in the margins
- [Implementation plan](docs/implementation-plan.md) — module layout, phases, testing, risks
- [The system view](docs/system-view.md) — stepping back from a star to see its planets
  (built), and visiting the systems in your sky (still to come)
- [The black hole](docs/black-hole.md) — made from a neutron star in your sky and never let
  go: its own ladder in real suns, the lens, its galaxy, and the far future of your sky
- [Life](docs/life.md) — what comes after the hole: a world made from what your stars made,
  life on it, and life reaching every star you made (designed, not yet built)
- [Technology evaluation](docs/tech-evaluation.md) — the simulation/economy split, and the
  stack that follows from it

## Licence

All rights reserved. The source is public to read and to play; it is not licensed for reuse.
See [LICENSE](LICENSE).

## Stack

TypeScript · Vite · Svelte 5 · PixiJS v8 · Web Audio · break_infinity.js · Vitest · Playwright
