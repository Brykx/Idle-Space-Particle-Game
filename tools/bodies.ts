import { createField, type FieldRates, type WorldLifeSpec } from '../src/render/Field';
import { turnDelay, type MomentKind } from '../src/render/moment';
import { YEAR } from '../src/render/lifeLook';
import { IGNITION_STAGE, STAGES, stageAt, stageIndexById, type Stage } from '../src/sim/stages';
import { planetsOf } from '../src/sim/planets';
import { LAST_RUNG, LIFE_RUNGS, lifeAt, lightStage, rungIndexById, rungStart } from '../src/sim/life';

/**
 * A dev-only gallery for the shader bodies.
 *
 * The last two stages carry no mass threshold — they arrive with the supernova in Phase 3 —
 * so there is no way to see a neutron star or a black hole by playing. This mounts the field
 * on its own and drives it straight from a stage's look, which also makes it the fastest way
 * to iterate on a shader without grinding a ladder.
 *
 *   npx vite --port 4174     then open /bodies.html?stage=blackHole
 *
 * Other switches, for the parts of the field you cannot see without playing for days:
 *
 *   &sky=40              a sky with forty of your stars in it
 *   &hue=338             the nebula of a cloud of that hue
 *   &release=supernova   let the star go after two seconds (or nebula, or ember)
 *   &promote=redDwarf    after two seconds, the promotion to that stage, as a moment;
 *                        from a brown dwarf to any star it is First Light. &brief for the
 *                        short one that late promotions get. The signatures:
 *                        ?stage=asteroid&promote=protoplanet   Rounded Off
 *                        ?stage=planet&promote=gasGiant        the swallow
 *                        ?stage=yellowDwarf&promote=whiteStar  a change of class
 *                        &at=8 starts it later, once the body has grown to its size.
 *   &moons=5             that many moons orbiting the body
 *   &rings               a ring system
 *   &world=desert        the planet's fork (or ocean)
 *   &ladder=9            where the view stands, as a point on the ladder (default: the stage's)
 *   &spawn=150           how fast things fall in; late in a real run it is much faster than 30
 *   &sight=comet         a rare sight, after two seconds (or meteors, flare, nova, wanderer,
 *                        impact, and the rarest: swallowed, at a star, and merger; at the
 *                        black hole, torn, and heard); &at= as above, and &seed= draws a
 *                        different one
 *   &view=system         step back to the star's planets after a second and a half; at a star
 *                        stage. &giant=moons for five moons, a family round the first giant,
 *                        &world=desert for a desert sister world, &climbed=6 for a full system,
 *                        &form=4 for one more planet to form four seconds after that
 *
 * The black hole and the neutron star are drawn with the rates the game sends them (see
 * `refreshHoleField`), and the sky behind them bent by the lens wherever the device can:
 *
 *   ?stage=blackHole     the hole, fed, its disc lit, the sky bent round it; &sky=40 to fill the
 *                        sky with your stars, which is when the bending shows best
 *   &feed=0.3            how much is falling in, 0..1: at 0 nothing falls and the hole is what the
 *                        EHT saw, a thin ring round the shadow and a faint disc. Defaults to 1 at a
 *                        hole and to 0 (today's sweep, things still falling) at a neutron star;
 *                        ?stage=neutronStar&feed=0.5 quickens its beams
 *   &class=4             the hole's class on its own ladder, 0..6, which cools its disc
 *   &lens=0              no lens: the sky straight, as on a device without WebGL 2
 *   &k=2                 the lens's strength in place of the body's (4.5 a hole, 0.6 a neutron star);
 *                        &k=0 should land the bent sky exactly on the straight one
 *   &reduced             reduced motion
 *
 * Life, drawn with the rates the game sends its world (see `refreshWorldField`):
 *
 *   ?life=land           the living world at a rung (or &life=7.4, a point on its ladder), still,
 *                        lit by its star, with its two moons; its clock runs from there. &light=0
 *                        under a red dwarf, 1 an orange dwarf, 2 a yellow one (the default);
 *                        &leaves=purple; &origin=pools (an ocean's default is the vents); &world=
 *                        desert; &seed= another world; &pace=3600 runs life's clock an hour a second;
 *                        &scale=1 to see it close; &year=0.5 half a calm year on, for the other season
 *   ?stage=planet&sun=0  a rich run's world and rocks, lit by the red dwarf forming beside it (or
 *                        1, 2); ?stage=asteroid&sun=1 for its rocks while they fall
 *   ?stage=planet&sun=2&promote=firstLife
 *                        First Life, after two seconds (&at= as above), turning at twenty-four into
 *                        the world at the bottom of its ladder; &origin=pools for the pools
 *   ?life=leaving        Leaving: glints in orbit, and its moons coming alight
 *   ?life=eyes&sight=bloom
 *                        the living world's own sights: bloom, milkySea, aurora, lightning, and from
 *                        late in Minds, launch; &at= and &seed= as for the other sights
 *   ?stage=neutronStar&promote=blackHole
 *                        First Dark: the neutron star let fall, after two seconds (&at= as above),
 *                        turning at seventeen. With &reduced it is the game's two-second dissolve.
 *                        `window.momentStart` is when it began, in page time, and
 *                        `window.momentTurned` when it turned.
 */

const parent = document.getElementById('field') as HTMLElement;
const label = document.getElementById('label') as HTMLElement;

const wanted = new URLSearchParams(location.search).get('stage') ?? 'dust';
const stage = STAGES.find((s) => s.id === wanted) ?? STAGES[0]!;
const scale = Number(new URLSearchParams(location.search).get('scale') ?? stage.look.scale);

label.textContent = `${stage.name}  ·  ${stage.look.body}`;

const params = new URLSearchParams(location.search);
const field = await createField(parent, {
  lens: params.get('lens') !== '0',
  ...(params.has('k') ? { lensStrength: Number(params.get('k')) } : {}),
  // For scripted screenshots: when a released star reached its place, in page time.
  onArrive: () => ((window as unknown as { arrivedAt?: number }).arrivedAt = performance.now()),
  onSight: (kind) => {
    (window as unknown as { sightSeen?: number }).sightSeen = performance.now();
    label.textContent = `${label.textContent}  ·  seen: ${kind}`;
  },
});

function looked(base: FieldRates, look: Stage['look']): FieldRates {
  return {
    ...base,
    coreColour: look.core,
    particleColour: look.particle,
    particleSize: look.particleSize,
    particleCount: look.particleCount,
    orbit: look.orbit,
    drag: look.drag,
    lifetime: look.lifetime,
    width: look.width,
    grain: look.grain,
    tilt: look.tilt,
    body: look.body,
  };
}

/**
 * At a neutron star or a hole, what the game sends (`refreshHoleField`): a stream while it is fed,
 * nothing at all at rest, and nearly everything that falls in caught. The hole is fed unless &feed
 * says otherwise; a neutron star is shown with things falling and its beams at today's sweep.
 */
function feeding(look: Stage['look']): Partial<FieldRates> {
  if (look.body !== 'hole' && look.body !== 'remnant') return {};
  const feed = Number(params.get('feed') ?? (look.body === 'hole' ? 1 : 0));
  const falling = params.has('feed') ? feed > 0 : true;
  return {
    feed,
    holeClass: Number(params.get('class') ?? 0),
    spawnRate: falling ? Number(params.get('spawn') ?? (look.body === 'hole' ? 70 : 40)) : 0,
    density: falling ? 1 : 0,
    captureFraction: 0.92,
  };
}

const reduced = params.has('reduced');
const rates: FieldRates = looked(
  {
    spawnRate: Number(params.get('spawn') ?? 30),
    captureFraction: 0.45,
    coreScale: scale,
    budget: 1200,
    reducedMotion: reduced,
    density: 1,
    present: true,
    moons: Number(params.get('moons') ?? 0),
    rings: params.has('rings'),
    sea: params.get('world') === 'desert' ? -0.16 : params.get('world') === 'ocean' ? 0.08 : 0,
    arid: params.get('world') === 'desert' ? 1 : 0,
    systemSeed: Number(params.get('seed') ?? 7),
    // Where the view stands: the stage's own, unless &ladder= says otherwise.
    ladder: Number(params.get('ladder') ?? STAGES.indexOf(stage)),
  } as FieldRates,
  stage.look,
);
Object.assign(rates, feeding(stage.look));
const sunParam = params.get('sun');
if (sunParam !== null) rates.sun = stageAt(lightStage(Number(sunParam))).look.core;

/** A point on life's ladder, from a rung's id or a number. */
function ladderOf(value: string): number {
  const asNumber = Number(value);
  if (Number.isFinite(asNumber)) return Math.max(0, Math.min(LAST_RUNG, asNumber));
  const index = rungIndexById(value);
  return index < 0 ? 0 : index + (index < LAST_RUNG ? 0.5 : 0);
}

/** Seconds since First Life at a point on the ladder: the inverse of `lifeAt`. */
function secondsAt(ladder: number): number {
  const index = Math.min(LAST_RUNG, Math.floor(ladder));
  const span = index < LAST_RUNG ? rungStart(index + 1) - rungStart(index) : 0;
  return rungStart(index) + span * (ladder - index);
}

const world = params.get('world') === 'desert' ? 'desert' : 'ocean';
const light = Number(params.get('light') ?? 2);
const origin = params.get('origin') === 'pools' || (params.get('origin') !== 'vents' && world === 'desert') ? 'pools' : 'vents';

/** The world between stars, as the game draws it: still, lit by its star, its life on it. */
function worldRates(seconds: number): FieldRates {
  const look = STAGES[stageIndexById('planet')]!.look;
  const progress = lifeAt(seconds);
  const life: WorldLifeSpec = {
    ladder: progress.ladder,
    seconds,
    light,
    origin,
    leaves: params.get('leaves') === 'purple' ? 'purple' : 'green',
    seed: Number(params.get('seed') ?? 7),
  };
  return {
    ...looked(rates, look),
    spawnRate: 0,
    captureFraction: 0.92,
    coreScale: Number(params.get('scale') ?? look.scale),
    density: 0,
    present: true,
    moons: 2,
    rings: false,
    sea: world === 'ocean' ? 0.08 : -0.16,
    arid: world === 'desert' ? 1 : 0,
    systemSeed: life.seed,
    ladder: stageIndexById('planet') + 0.999,
    sun: stageAt(lightStage(light)).look.core,
    life,
  };
}

/** Life's clock in the gallery: from where it was asked to start, at `pace` seconds a second. */
function runLife(from: number): void {
  const pace = Number(params.get('pace') ?? 1);
  const began = performance.now();
  const tick = (): void => {
    const seconds = from + ((performance.now() - began) / 1000) * pace;
    const next = worldRates(seconds);
    const rung = LIFE_RUNGS[lifeAt(seconds).index];
    label.textContent = `${rung?.name ?? ''}  ·  ${next.life!.ladder.toFixed(3)}  ·  ${['red', 'orange', 'yellow'][light] ?? ''} light`;
    field.setRates(next);
  };
  tick();
  setInterval(tick, 250);
}

const lifeParam = params.get('life');
// &year=0.5 moves life's clock on by half a calm year, to see the other season.
if (lifeParam !== null) runLife(secondsAt(ladderOf(lifeParam)) + Number(params.get('year') ?? 0) * YEAR);
else field.setRates(rates);

if (params.get('promote') === 'firstLife') {
  // A finished world: nothing is left to fall on it, as in the game.
  field.setRates({ ...rates, spawnRate: 0, density: 0 });
  setTimeout(() => {
    (window as unknown as { momentStart?: number }).momentStart = performance.now();
    field.promote({ kind: 'firstLife', colour: 0xbfeee0, to: 'world', origin });
    setTimeout(() => {
      (window as unknown as { momentTurned?: number }).momentTurned = performance.now();
      runLife(0);
    }, turnDelay('firstLife') * 1000);
  }, Number(params.get('at') ?? 2) * 1000);
}

const classes = STAGES.filter((s) => s.spectral);
const skyCount = Number(params.get('sky') ?? 0);
const sky = Array.from({ length: skyCount }, (_, i) => {
  const cls = classes[(i * 5) % classes.length]!;
  return {
    id: i + 1,
    x: 0.08 + 0.84 * ((i * 0.618034) % 1),
    y: 0.08 + 0.84 * ((i * 0.381966 + 0.2) % 1),
    colour: cls.look.core,
    heat: classes.indexOf(cls),
  };
});
field.setSky(sky);

const hue = params.get('hue');
if (hue !== null) field.setCloud({ seed: 12345, hue: Number(hue) });

const fate = params.get('release');
if (fate === 'nebula' || fate === 'supernova' || fate === 'ember') {
  setTimeout(() => {
    const id = sky.length + 1;
    const star = { id, x: 0.85, y: 0.3, colour: stage.look.core, heat: 3, name: 'Vela Minor', className: stage.name };
    field.setSky([...sky, star]);
    field.release({ fate, colour: stage.look.core, starId: id });
    field.setRates({ ...rates, present: false, density: 0 });
  }, 2000);
}

// ?cycle=<other stage> flips between the two every few seconds, which is the only way to
// watch a promotion without playing to it.
const other = new URLSearchParams(location.search).get('cycle');
if (other) {
  const second = STAGES.find((s) => s.id === other);
  if (second) {
    let showingFirst = true;
    setInterval(() => {
      showingFirst = !showingFirst;
      const look = (showingFirst ? stage : second).look;
      label.textContent = `${(showingFirst ? stage : second).name}  ·  ${look.body}`;
      field.setRates(looked(rates, look));
    }, 4000);
  }
}

const promoteTo = STAGES.find((s) => s.id === params.get('promote'));
if (promoteTo) {
  const ignition = stage.look.body === 'ember' && promoteTo.look.body === 'star';
  // A neutron star let fall: First Dark. The game turns it at once, a dissolve, when motion is reduced.
  const collapse = stage.look.body === 'remnant' && promoteTo.look.body === 'hole';
  const kind: MomentKind = ignition ? 'ignition' : collapse ? 'collapse' : params.has('brief') ? 'brief' : 'promotion';
  const turnTo = (): void => {
    (window as unknown as { momentTurned?: number }).momentTurned = performance.now();
    label.textContent = `${promoteTo.name}  ·  ${promoteTo.look.body}`;
    // A star keeps its moons and loses its rings, as in the game.
    const rings = promoteTo.look.body === 'star' ? false : rates.rings;
    const ladder = STAGES.indexOf(promoteTo);
    const next = looked({ ...rates, coreScale: promoteTo.look.scale, rings, ladder }, promoteTo.look);
    // After First Dark the rest of the companion keeps falling in: the hole is fed.
    field.setRates(collapse ? { ...next, feed: 1, spawnRate: 70, density: 1, captureFraction: 0.92 } : next);
  };
  setTimeout(() => {
    // For scripted screenshots: when the moment began, in page time.
    (window as unknown as { momentStart?: number }).momentStart = performance.now();
    if (collapse && reduced) {
      turnTo();
      return;
    }
    field.promote({
      kind,
      colour: ignition ? promoteTo.look.core : promoteTo.look.particle,
      to: promoteTo.look.body,
    });
    setTimeout(turnTo, turnDelay(kind) * 1000);
  }, Number(params.get('at') ?? 2) * 1000);
}

const sight = params.get('sight');
const SIGHT_KINDS = [
  'comet',
  'meteors',
  'flare',
  'nova',
  'wanderer',
  'impact',
  'swallowed',
  'merger',
  'torn',
  'heard',
  'bloom',
  'milkySea',
  'aurora',
  'lightning',
  'launch',
] as const;
if (SIGHT_KINDS.some((kind) => kind === sight)) {
  setTimeout(() => {
    // For scripted screenshots: when the sight began, in page time.
    (window as unknown as { sightStart?: number }).sightStart = performance.now();
    const kind = sight as (typeof SIGHT_KINDS)[number];
    const started = field.sight(kind, Number(params.get('seed') ?? 7));
    (window as unknown as { sightStarted?: boolean }).sightStarted = started;
    if (!started) label.textContent = `${label.textContent}  ·  no ${kind} here`;
  }, Number(params.get('at') ?? 2) * 1000);
}

if (params.get('view') === 'system') {
  const giant = params.get('giant') === 'moons' ? 'moons' : 'rings';
  const climbed = Number(params.get('climbed') ?? Math.max(0, STAGES.indexOf(stage) - IGNITION_STAGE));
  const system = (more: number) =>
    planetsOf({
      seed: Number(params.get('seed') ?? 7),
      moons: giant === 'moons' ? 5 : 2,
      climbed: climbed + more,
      world: params.get('world') === 'desert' ? 'desert' : 'ocean',
      giant,
    });
  setTimeout(() => {
    // For scripted screenshots: when the view began to step back, in page time.
    (window as unknown as { systemAt?: number }).systemAt = performance.now();
    field.setSystem(true, system(0));
    const form = params.get('form');
    if (form !== null) setTimeout(() => field.setSystem(true, system(1)), Number(form) * 1000);
  }, Number(params.get('at') ?? 1.5) * 1000);
}
