# The zen redesign

*What changed when the brief became "calmer, and satisfying for longer", and why. The economy
and the fiction are still in `game-design.md`; the visual direction is still in
`visual-design.md`. This document is the reasoning that reshaped both.*

---

## 1. Two diagnoses

**Why it was not calm.** Nothing about the picture — the picture was already slow. It was the
*logic*. The game kept asking for you:

- **Gravity Pulse** paid five seconds of income on a ten-second cooldown. That is a tax on
  attention with a timer attached: the optimal way to play was to click every ten seconds,
  forever, and three achievements were named after doing exactly that.
- **Upgrades cost attention, not mass.** Two hundred purchases in the first hour, with every
  second of not-clicking a second of lost compounding. Automation existed, but it had to be
  earned with twenty-five manual levels per card — a hundred and twenty-five clicks of
  proof that you wanted not to click.
- **Automation could not tell when to stop**, so the default way to use it poured over half
  of everything into two cards reading `+0.00% income`, and the fix was for the player to
  supervise it.
- **Absence had an edge.** Twelve hours, then nothing, and an achievement for hitting the cap.
- **Everything announced itself**: a pip on a tab, a banner in a box, a number repainting
  twelve times a second.

**Why it did not last.** The first run was a good hour. The trouble was everything after it:

- The supernova paid `12 x (mass / threshold) ^ 0.6`, and mass keeps growing after the ladder
  ends. One night left at the top of the ladder was worth millions of Stardust, the tree
  swallowed it, and every run after that took minutes. The long game ended the first time
  the player slept.
- What a collapse *gave* was a bigger multiplier on the same hour. Nothing persisted that you
  could look at. The second run was the first run, faster; the tenth was the same, in a blur.
- Nothing about one run differed from the next.

Neither diagnosis is about content. Both are about what the game asks of the player and what
it gives back.

## 2. Three rules

### Nothing asks for you

Being present should be pleasant and never required; being absent should cost nothing and
never be scolded. Concretely:

- **The pulse is a toy.** Touching the field stirs it — a ripple, a tug on whatever is near.
  It pays nothing, so there is no best rhythm to click it in. The opening minute no longer
  leans on it.
- **Open a current once; then it flows.** Each upgrade is begun by hand — one deliberate act,
  about eight per run on the first run and none at all on later ones — and from then on it
  grows by itself. A current can be *held* if you would rather tend it by hand.
- **Automation is value-aware.** It buys whatever pays itself back soonest and leaves alone
  anything that would not soon enough, so a saturated card *settles* instead of eating the
  run. "Soon enough" is measured in the run's own time — a dozen tenfolds of its present
  growth, which is about an hour in the first run and much longer in a vast, slow cloud. The
  default behaviour is now the sensible one, which is the precondition for it being the
  default at all.
- **An absence is just time.** The horizon is thirty days with an adaptive step, the report
  says what happened rather than what was forfeited, and the cap achievement is gone.
- **The interface recedes.** One quiet caption; the rest behind a sheet you summon. It dims
  when you stop moving. Announcements are a line of text that fades, not a box that arrives.
- **Presence is rewarded with something to see, never with something to have.** Now and then
  something passes through on its own (3.7). It happens only while someone is looking, and
  it pays nothing, so there is no reason to stay for it except that it is nice to see.

### Tend, do not click

The frequent decisions were never decisions — buy everything, cheapest first. Those are now
the game's job. What is left to the player is rarer and weightier:

- *which cloud* to condense the next star from,
- *when to let a star go*, and as what,
- *what the sky should remember* (the tree),
- and whether to hold a current back.

### The sky remembers

A run is no longer a lap. **A run is one star.** It condenses out of a cloud, grows until
the cloud is spent, and when you let it go it takes a place in your night sky — permanently,
in its own colour, with its name and the day you made it. The background of every later run
is made of the ones before.

That is the long game: not a larger number but a sky that fills.

## 3. The logic, concretely

### 3.1 Clouds

Every run condenses from a **cloud**, and a cloud is finite:

| Property | What it does |
|---|---|
| **ceiling** | The largest class of star this cloud can make. Its mass budget is where that class ends. |
| **pace** | Small clouds are dense and quick; vast ones are thin and slow. A flat multiplier: M x1.6, K x1.25, G x1, F x0.5, A x0.22, B x0.12, O x0.065, each cloud within 12% of its class. |
| **trait** | *quiet*, *icy*, *ferrous* or *turning*. Changes what the infall looks like and shifts the shape of the run a little. Near-equal by design: there is no wrong one. |
| **hue** | The colour of the nebula behind the run. |

The first cloud is fixed and can make a Sun. After each star you are offered three, drawn
from a seed — no rerolls, nothing to gamble on — and the run does not begin until you choose.
One of them is always as large as you can currently reach, so the summit you are working
towards is never withheld by a roll. Each comes with a rough forecast — *within the hour*,
*overnight* — made by running the star on a copy, because a word still has to be true.
**Between stars the field is empty.** That pause is deliberate; it is the one moment the game
has nothing happening in it.

**The cloud runs out.** Income is multiplied by the fraction of the cloud still unspent, so
growth is logistic: exponential for almost all of the run, then easing off over the last
order of magnitude until the star has everything the cloud held. The field thins as it
happens. *Completion looks like stillness* — a finished star alone in a cleared sky, which
is also what a real young star does to its disc.

This is what fixes the overnight exploit, and it does it without a rule. There is no "top of
the ladder" to sit at accumulating: a finished star is finished, and waiting longer earns
nothing because there is nothing left to fall in.

### 3.2 The top of the ladder is the spectral sequence

Red Dwarf, Star and Supergiant become the seven real classes, by mass:

| Class | Stage | Colour | What it leaves |
|---|---|---|---|
| M | Red Dwarf | ember red | nothing yet — it will burn for a trillion years |
| K | Orange Dwarf | orange | a white dwarf in a shell of its own gas |
| G | Yellow Dwarf | the Sun's white-gold | the same |
| F | White Star | white | the same |
| A | Blue-White Star | blue-white | the same |
| B | Blue Giant | blue | a supernova |
| O | Blue Supergiant | deep blue | a supernova |

The colours are blackbody colours and the fates are the real ones, so the release sequence
is decided by physics rather than taste: under eight solar masses a star sheds a planetary
nebula; over it, it explodes. Hot stars have radiative envelopes and no surface convection,
so the granulation and the starspots fade out towards the blue end. That is correct, and it
is also why a blue giant looks *smooth* next to a red dwarf.

### 3.3 Letting go

Any star can be released, from the moment it ignites.

```
u        = log10( mass / mass at ignition )        orders of magnitude grown as a star
stardust = 1 + floor( 3 x u ^ 1.4 )
```

Log-based on purpose. The old yield was a power of mass and mass is exponential in time, so
it rewarded waiting without limit. This one is a gentle power of *orders of magnitude*,
bounded by the cloud — so the best time to let a star go is simply when it is finished, and
there is no clock to optimise against.

The one real choice is **as what**. A cloud that could make a Sun can be stopped as a red
dwarf, and the first star of each class pays a discovery bonus and fills a slot in the
catalogue. That is a decision about what you want in your sky, not about efficiency.

### 3.4 What the sky remembers

Stardust buys a small, **bounded** tree. Every card ends.

| Card | Levels | Does | Costs |
|---|---|---|---|
| **Reach** | 4 | Larger clouds can be found: F, then A, B, O | 150, 400, 1,000, 2,500 |
| **Enrichment** | 8 | x1.15 to all mass | 6 rising to 250 |
| **Prior Ignition** | 4 | Begin one element further up the chain | 20, 80, 250, 700 |
| **Wider Gaze** | 2 | A fourth and a fifth cloud to choose between | 40, 200 |

The first star of each class pays a discovery bonus on top: 5, 20, 45, 80, 125, 180 and 245
from M to O. And one thing that is not bought: **every star in your sky adds 2% to all
mass**, up to fifty of them. The collection is the progression.

Bounded matters. Total permanent speed-up is finite, so a run never collapses into seconds,
and the summit — a blue supergiant in your own sky — stays a long way up.

The first draft of this tree had ten levels of x1.25 and costs a third of these, and the
career simulation finished it in six days, with a blue supergiant on day six and late Suns
taking minutes. That is the failure this section exists to prevent, arrived at by the
numbers rather than by intent, so the tree was weakened, repriced and the pace ladder
steepened until the measurements below came out.

### 3.5 What was removed, and why it is not coming back

| Removed | Because |
|---|---|
| Gravity Pulse income, its cooldown, its four achievements | A timer that pays is a chore with a reward attached |
| The 25-level gate on automation | Proving you want not to click, by clicking |
| Seed Mass | It deleted the dust stage from every later run, and the dust stage is the best part |
| Deep Slumber, Muscle Memory | Both patched problems that no longer exist |
| The twelve-hour offline cap and its achievement | An edge on absence |
| Yield as a power of mass | See 3.3 |
| Tab pips, the banner box, the 12 Hz mass readout | Each one is the interface asking to be looked at |

### 3.6 What a run makes on the way

A run is one star, and it gathers a small system on the way. A protoplanet keeps the first
rock it catches as a moon, a planet two, and two **forks** decide the rest: at the Planet, an
ocean world or a desert; at the Gas Giant, a ring system or a family of five moons. The rings
are blown away at First Light, and the moons stay to be the new star's planets.

A fork is an offer, not a question. Each is already answered by the cloud's own leaning —
half of all clouds go each way — and the caption only says which, and lets you change it for
as long as the body is at that stage. Nothing waits on it and none of it touches the economy:
there is no better answer, so nothing to optimise. It is what one star was that the next was
not, and the sky keeps it: each of your stars is listed with its world and its giant.

### 3.7 Now and then

"Being present should be pleasant and never required" has two halves, and everything above
is the second. This is the first: things that pass through by themselves, for whoever happens
to be looking.

- **A meteor stream**: forty or fifty streaks over a few seconds, all from one radiant off the
  edge of the screen, some passing behind the body.
- **A comet**: a parabola round the body, timed by Barker's equation, so it drifts in from the
  edge, whips round and drifts out again over most of a minute. Its blue ion tail points
  straight away from the light and its warm dust tail fans back along its path, and the light
  is whatever lights the rocks: the distant sun round a dark body, the core round a star.
- **A wanderer**: a planet with no star of its own — a cold, banded giant, as most of the
  ones found so far are — on a hyperbola timed by Kepler's equation, so it swings past rather
  than round and is on its way out again. It is lit as the moons are, and it has gravity: the
  dust swerves after it, and some of it lands on it.
- **An impact**: something large comes in fast from the edge of the screen and strikes the
  face turned towards you — a flash, a spray of ejecta arcing out and falling back, and a
  scar. On rock it is a crater that glows and cools; in the cloud deck of a giant or a brown
  dwarf it is a string of fragments into the same point of the sky, and because the planet
  turns between them they leave a line of dark stains along one latitude, as a broken comet
  did to Jupiter in 1994. The scar is drawn on the surface itself, so it turns away with the
  body and comes back round.
- **A flare**: a loop of the star's own gas rising off its limb, lifting away and fading.
  Only a star has one.
- **A nova**: one of the faint stars of the background brightening to the brightest point in
  the sky, holding, and fading over a minute or so as it reddens. It can happen between stars,
  and under reduced motion, since it does not move.

And two that come once in a long while, ten hours of watching or so, which the Journal lists
only as *something rarer* until they have come:

- **A wanderer, swallowed**: one that came in too close to a star. It crosses the star's face
  dark, lit from behind, and falls in: a flash, a ripple of light spreading from where it went
  in, a spray of what is left of it, and the star brightening for a while. It happens to a
  wanderer and never to one of your planets, so nothing you made is ever lost to it.
- **Two stars, becoming one**: far off in the sky, a faint star swelling red as a pair merges,
  and its light reaching the dust round it a shell at a time — broken arcs spreading outwards
  long after the flash, as round V838 Monocerotis. Between stars too, and under reduced motion
  without the echo, which is motion.

The rules are what keep them pleasant rather than demanding. They come only while the page
is in front of someone, with a field to show them, and never over a moment. Each kind that
can happen has a memoryless chance per second of watching — together about one sight in ten
minutes at a planet — the first no sooner than a minute after the page opens, and none within
three minutes of the last. Time away is not watching, so nothing is ever owed and nothing is made
up for. There is nothing to click and nothing to gain: they do not touch the economy.

When one is far enough on screen to have been seen — the field decides that, not a clock — a
line names it, a soft glint sounds, and the Journal writes it down: each sight, how many times,
and when you first saw one. That record is a lifetime's and survives every star.

The first idea for this list was a moon's shadow crossing its planet. It cannot happen here:
the moons orbit in the plane of the field and the light comes from well out of that plane, so
no moon ever passes between the planet and its sun. The flare and the nova took its place.

## 4. The picture, concretely

`visual-design.md` settled the direction — *real in the window, minimal in the margins* —
and this is that sentence taken literally.

- **The window is the whole screen.** The field is full-bleed; there is no panel beside it.
- **The margin is one caption.** Stage, mass in words, a hairline towards the next stage, and
  a rough sense of when: *moments*, *a few minutes*, *within the hour*, *overnight*. Coarse
  on purpose — a countdown is a clock to watch.
- **Everything else is a sheet** you open: System, Energy, Sky, Journal, Settings. At the
  side on a desk, from the bottom on a phone. This is also, finally, the phone layout.
- **Numbers are words.** `4.15 billion`, not `4.151 B`. The readout in the caption repaints
  once a second, not twelve times.
- **The accent is the body's own colour.** The interface takes its one colour from whatever
  is in the middle of the screen.
- **Your stars are in the sky**, brighter than the background, in their class colours. The
  run's nebula hangs behind the field in the cloud's hue and thins as the cloud is spent.
  The whole sky turns, once every couple of hours.
- **The core is the light.** When the body in the middle is luminous, the rocks falling into
  it are lit from it rather than from the upper left.
- **Moments are slow.** A promotion is one held breath: the infall slows to a drift and the
  body warms; then the new body appears out of the old, its name and a bell arrive with it,
  and a single faint wave — the new reach of your gravity — crosses the field. Letting a star
  go is a sequence — a shell of gas or a supernova, according to its mass — and then a point
  of light rising from the centre to its place in the sky.
- **First Light is the one promotion that is not like the others.** The field and the sky go
  dark, the brown dwarf's own dull glow goes out, and for a breath there is only a pinpoint
  at the centre. Then it catches: a white-hot flash, the newborn star overbright and settling
  to its colour, and a front of light crossing the field. Every rock it passes turns its lit
  side to the core, because from that moment the core is what lights it.
- **Three more promotions carry a signature, because there the physics is the event.**
  *Rounded Off*: the asteroid's seams start to glow in the stillness, and at the turn its own
  gravity pulls it round, molten; the protoplanet comes in over it still glowing along the
  same seams, and cools. *The swallow*: a planet starts keeping its hydrogen, and a banded
  envelope gathers round it, thickest at the limb, the oceans showing through until it closes.
  *A change of class*: a star's new temperature comes up from the middle of its disc and
  spreads to the limb. And the step past eight solar masses, after which a star can only end
  in a supernova, rings a heavier bell.
- **The view steps back as you grow.** A supergiant drawn at nearly the size of a red dwarf
  was only a bigger, bluer ball, so the view pulls back instead: the body keeps its size, and
  everything round it is seen from further away — smaller and slower infall over a wider
  field, planets that are specks beside it, the cloud it came from shrunk to a shape behind
  it. It follows mass rather than stages, so it never jumps, and it does almost all of its
  work across the stars.
- **A new star arrives in your sky.** When the light reaches its place it flares, a ring opens
  round it, its name and class fade in beside it, and a ripple brightens the rest of your
  stars outwards from it, nearest first.
- **Now and then, a sight** — a meteor stream, a comet, a flare, a nova (3.7) — in the
  field's own space, on its own clock: a moment's stillness holds it still too, the body
  passes in front of it, and the light that lights the rocks decides where a comet's tails
  point.
- **Sound, if you want it.** A generated drone that follows the stage, a few sparse notes, a
  bell when something changes. Off until asked for.

### As built

All of the above is built. Where the build differs from the plan, the build won:

- **Your stars are scattered over the whole turning sky**, not kept inside the circle that
  never leaves the screen. That was tried first and drew them as a ring round the middle,
  which no sky looks like; now they rise past the edge and set again.
- **Hot stars are smooth because the shader reads their temperature from their colour.** The
  first star shader multiplied every class by the red dwarf's colour ramp, which rendered the
  Sun tan and blue stars beige.
- **Rocks stopped tumbling.** Their light is painted on, so tumbling turned their sunlit side
  round with them; around a star each turns its lit side to the core instead.
- **The automation's horizon is relative.** A flat hour throttled the vast, slow clouds,
  where nearly every sound purchase takes longer than that to repay.
- **A hit no longer bumps the core.** Every absorption used to nudge the body larger and
  brighter, and at dozens a second the calmest thing on screen never stopped jumping. The
  infall now warms it once, averaged over seconds, and its size never moves.
- **The game keeps the clock for a moment, not the renderer.** The caption, the drone and the
  field all hold the old stage until the game's own clock says turn; if the field has fallen
  behind — a software renderer, a tab that was hidden — it jumps to the turn, so the body,
  the name and the bell always arrive together. Promotions within 45 seconds of the last get
  a short version of the same breath, so a late career's quick climb is not a light show.
- **Rocks are lit by stars, not by a brown dwarf.** A brown dwarf glows, but far too dimly to
  light anything; the first body that lights the field is the one First Light makes.
- **The bodies turn where you can see them turn.** At four or five minutes a turn — nine and a
  half for a star — a surface barely moves while you watch, and the bodies read as painted
  discs. Now a planet, a rock or a brown dwarf turns in about two minutes and a star in three,
  so their surfaces slide across the middle faster than at the edge. The rest of the roundness
  is light: a faint, cool fill on every night side, so the dark half is the dark half of a ball;
  land that catches the light, most of all near the terminator, where it comes in low; and on
  a star, granules that fade towards a limb that darkens into the glow round it, instead of a
  lit rim round a flat plate.
- **The field takes smaller steps near the core.** It moved each particle once a frame, and a
  mote on its last turn round the fifteen-pixel dust core moves further than that in one: it
  stepped clean over the core. Against a fine reference a 60 Hz screen caught three in ten of
  the motes that should have landed at Dust, and a 30 Hz one almost none. Now each particle
  steps a small part of its own orbit at a time, by leapfrog, and a step that passes through
  the core lands; every frame rate from 20 to 144 catches within a few percent of the
  reference, for a twentieth of a millisecond a frame.
- **A body keeps its own colour as it dissolves.** Both sides of a promotion used to take the
  new stage's colour as it eased in, so a planet turned orange under its own envelope. And
  where two solid bodies hand over, the old one stays whole underneath the new rather than
  both fading to half, which let the sky show through the middle of the screen.

## 5. Deliberately not done

- **Constellations** — lines between your stars. Wants a sky with enough stars in it first.
- **Second-tier upgrades.** Still designed, still unbuilt; they add to the exponent sum and
  the automation changes what a "new card" is for.
- ~~**The black hole.**~~ **Built**, from the remnants B and O stars leave, and without the
  second prestige the plan once gave it: no Singularities, no reset, no multiplier. See
  `black-hole.md`.

## 6. Measured

From `npm run balance`. The career is simulated star by star — choose a cloud, let the star
finish, let it go, spend the Stardust cheapest-first — and placed on a calendar of someone
who looks in at 8:00, 12:30, 18:00 and 22:00 and not overnight. A star that finishes at three
in the morning is let go at eight.

**The first star.** Pebble at 1:09, Red Dwarf at 1:07, a Sun at 1:29, and the cloud spent
at 1:59 — the last half hour is the star easing to a finish as the field thins. Income
doubles every 98 seconds through the first hour. The eight currents arrive to be opened at
9 s, 53 s, 1:23, 4:01, 10:09, 35:00, 39:40 and 41:20.

**The four kinds of cloud**, the same Sun from each: within 4% of each other.

**A career, choosing the largest cloud every time:**

| | Day | A star of the frontier class takes |
|---|---|---|
| First Sun (G) | 0.5 | 1:59, then 25–50 min |
| First white star (F) | 3.3 | about an hour, falling to 35 min |
| First blue-white (A) | 7.3 | 1:40, falling to 1:20 |
| First blue giant (B) | 10.8 | 3:25, falling to 2:55 |
| First blue supergiant (O) | 14.5 | 10:20, settling near 8:40 |
| Tree complete | 13.9 | |

Someone looking in twice a day takes roughly twice as long. Choosing the smallest cloud
every time instead fills the sky with red dwarfs at a quarter of an hour each, and never
reaches past them — the two policies bracket every real player.

**At the end of everything** — every card full, fifty stars, every achievement — a blue
supergiant still takes over four hours and a red dwarf about two minutes. The red dwarf is
quick on purpose: by then it pays nothing the tree still wants and the sky's bonus is full,
so speed there rewards no one for hovering. It is still the whole ladder, from dust.
