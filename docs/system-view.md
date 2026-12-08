# The system view: a design note

A design, agreed, with its first phase built: the current star's planets, from the caption.
What was decided is in section 7, and what was built, and where it differs, in section 8.

## 1. What it is

From First Light on, you can step back from the field and see the star you are making as a
system: the star in the middle, small now, and its planets on their orbits round it. Every
star in your sky keeps its system, so the sky stops being a set of points and becomes a set
of places you can visit.

It is a view, not a mode. Nothing in it can be bought, clicked for gain or got wrong; the
economy goes on underneath exactly as before, and stepping back in again is one tap. Like the
forks, it is how one star differs from the next.

## 2. Which planets a star has

The fiction already has most of this. A run gathers moons on the way — one at the
Protoplanet, two at the Planet, two or five from the Gas Giant on, by the giant fork — and at
First Light the moons stay, to be the new star's planets (zen-redesign 3.6). The view only
has to finish the thought.

- **The first planets are the moons it gathered.** Two or five, close in, rocky, and hot:
  they were orbiting a planet a moment ago, and now they are orbiting a star.
- **Every class it climbs leaves one more, further out.** A star that stops as a red dwarf
  has only its first planets; one that climbs to a yellow dwarf gains two more, one at the
  orange dwarf and one at the yellow; a blue supergiant gains six. The cloud it is still
  swallowing is a disc, and a disc makes planets. So the system grows outward through the
  run, and you can watch it do so.
- **Where a planet forms decides what it is.** Inside the habitable zone, hot rock; in it, a
  temperate world; beyond the frost line, a gas giant; furthest out, ice giants, small and
  blue. A hotter star pushes all of these outwards, so a blue supergiant's system is wide and
  a red dwarf's is huddled close.
- **The forks leave a mark.** The world you chose, ocean or desert, leaves a sister world in
  the habitable zone with the same answer. The giant you chose decides the first giant beyond
  the frost line: rings, or a family of small moons.
- **Spacing is roughly geometric,** each orbit about one and a half to two times the last,
  jittered by the seed: what real systems look like, without pretending to be one.
- **At most nine.** More than that is a list, not a system.

All of it is worked out from what a star record already stores — its id, the class it was
let go as, the day you made it, and its forks — so **no save changes, and every star you have
already made gets its system the first time you look**. Stars from before the forks get the
cloud's leaning, as their catalogue line does.

## 3. What you see

- **The star**, small, drawn by the same shader as in the field, at the size a system view
  calls for.
- **Orbits, as faint lines**: thin ellipses in the same tilted plane as the field, barely
  there, so each planet's path can be followed and it is recognisably the same disc seen from
  further away.
- **Planets on Kepler's orbits**: each period goes as its distance to the power one and a
  half, scaled so the innermost goes round in about half a minute. The outer giants creep, as
  they should.
- **Lit by the star**, so each shows a phase as it goes round: full on the far side, a
  crescent on the near.
- **Drawn by the field's shaders**: rock, worlds with oceans or deserts, banded giants,
  rings. They need one change, to take their light from the star rather than from the fixed
  distant sun, which the moons and the wanderer already do.
- **No names.** A planet is what it is, not a label: on tap, a line about it — "hot and rocky,
  closer to its star than Mercury is to the Sun" — and nothing else.
- **The sky behind it**, turning as always, with your other stars in it.

## 4. Getting there and back

- **From the caption**, once there is a star: a quiet "Its planets" link, in the place the
  forks use. The field pulls back — the camera already steps back as a star grows, so this
  is the same motion carried on — the field's rocks fade into the disc, and the moons' orbits
  widen into planets' orbits. One tap on the star brings you back in.
- **From the Sky sheet**: each star in the catalogue gets "Visit", which opens its system,
  named and dated, with its planets.
- **Between stars** there is no caption link, but the Sky sheet's still works, so you can
  wander through your sky while choosing the next cloud.

## 5. Over time

While the current star climbs, the view is live. At each class promotion a new planet
condenses, out at the edge of the system: a ring of dust drawing in to a point over a few
seconds, a whisper saying what it is, and a soft chime. If the view is not open the planet is
simply there the next time you look, and the Journal's stats count the planets you have made.

Later, two things from the rare sights belong here:

- **The giant impact** that was on the list: a Mars-sized body grazes your planet, which glows
  molten again and throws out a ring of debris that gathers, over a minute or two, into a new
  moon. The run keeps the moon, and at First Light it becomes one more planet. It is how the
  Earth got its Moon.
- **A wanderer captured**, now and then, instead of passing through: the outermost planet of a
  system, with an orbit wilder than the rest.

## 6. How it would be built

- `sim/planets.ts`, pure and tested: a star record, or the current run, in; a list of
  planets out, each with its orbit, kind, look, name and line. Deterministic from the seed,
  like everything else in the sim.
- `render/systemView.ts`: a second scene in the same canvas, with the planets as shader
  quads lit from the star, the orbits as one mesh, and the star from the bodies the field
  already has.
- The caption link, the Sky sheet's "Visit", and the transition between the two scenes.
- Browser tests: the link appears at First Light and not before; a past star's system opens
  from the Sky sheet and has the planets its record says it should; nothing thrown.

In phases, each one deployable on its own:

1. **The current star's system** (medium–large): the rules, the view, the caption link.
2. **Visiting your sky** (medium): the Sky sheet's "Visit".
3. **Planets condensing as the star climbs, and the giant impact** (medium).
4. **The continuous pull-back** from the field into the view, instead of a crossfade
   (medium; optional).

## 7. Decided

- **Cosmetic only.** A planet worth something would be a planet to optimise.
- **It opens from the caption**, with a quiet link once there is a star, **and from the Sky
  sheet**, with "Visit" on each star.
- **No names**, not even on tap.
- **Orbits are drawn**, as faint lines.
- **Planets arrive as the star climbs**, rather than all at once, so the long star stages
  have something to look forward to.
- **At most nine, and a system never loses one of yours.**

## 8. As built: phase 1

The current star's system, from the caption.

- **The rules** are `sim/planets.ts`, pure and tested. A system is worked out from five facts —
  the cloud's seed, how many moons the run gathered (two, or five if the giant took a family
  of moons), how many classes the star has climbed past its first, and the two forks — so
  nothing new is saved. The planets are its moons, close in and rocky; then, one per class
  climbed, a temperate world (the sister of the world you made, ocean or desert), two giants
  past a wider gap at the frost line (the first with the rings or moons you chose), and ice
  giants beyond. At most nine. A planet is drawn from the seed in the order it formed, so a
  star that climbs keeps every planet it had and adds one further out: the test says so.
- **The view** is `render/systemView.ts`, layers in the field's own stage rather than a
  second scene. Stepping back is one motion: the field's rocks, moons and sights fade, the
  star draws in to a point of light, the planets' orbits come in from beyond the screen's
  edge and settle, and the view rises as it goes, to look down on the plane more steeply where
  the screen has the height for it — on a tall phone the system would otherwise be a thin band
  of crowded ellipses. Orbits are laid out on a log scale, so the inner planets clear the
  star's glow and the outer ones fit; a young system sits further in, with room for what is
  to come.
- **The planets** use the field's shaders — rock, a world with its oceans or deserts, banded
  giants, rings — each lit from the star, so a planet on the far side is full and one on the
  near side a crescent, and each passes in front of the star or behind it. A planet that forms
  while you watch comes up out of nothing over a few seconds, and if it lies beyond the rest
  they draw in to make room for it.
- **Getting there and back:** "Its planets" in the caption, from First Light on; "Back to the
  star", a tap on the star itself, or Escape to come back in.
- **While you are out there** the economy runs as ever and moments still happen: the bell,
  the line saying what you are now, the star changing class in the middle of its system, and
  the new planet forming at the turn. What does not happen is a rare sight, which would happen
  in the field where nobody was looking; the chance waits until you are back. A tap anywhere
  but the star does nothing, since there is nothing out there to stir.
- **Not built yet:** "Visit" in the Sky sheet (phase 2); the condensing ring of dust, the
  whisper and the chime at a new planet, and the giant impact (phase 3); and the continuous
  pull-back, which the crossfade stands in for (phase 4).

The gallery shows it: `bodies.html?stage=yellowDwarf&view=system` steps back after a second
and a half; add `&climbed=6` for a full system, `&giant=moons` or `&world=desert` for the
forks, and `&form=4` to watch one more planet form four seconds later.
