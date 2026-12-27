import {
  Application,
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Sprite,
  Texture,
} from 'pixi.js';
import { createBodies, type Bodies, type BodyState } from './impostor';
import { DEFAULT_TUNING, ParticlePool, type FieldGeometry } from './pool';
import { LUMINOUS, makeSceneTextures } from './textures';
import { createSky, type SkyStar } from './sky';
import { createRelease, type ReleaseSpec } from './release';
import {
  hueColour,
  makeArc,
  makeEcho,
  makeGlare,
  makeNebula,
  makeRing,
  makeShell,
  makeStreak,
  makeTail,
  RING_RADIUS,
} from './nebula';
import { FULL_LENS, Moment, QUIET, signatureFor, WEAK_LENS, type MomentKind } from './moment';
import { createLens } from './lens';
import { createJets } from './jets';
import { createFutureView, type FutureViewStar } from './futureView';
import { createGalaxyView, galaxyCamera, skyAlphaAt, stepGalaxyLevel, type GalaxyLife, type GalaxyStar } from './galaxyView';
import { EDGE_REACHED, EDGE_SECONDS, createEdgeView, edgeAway, edgeFade, stepEdge } from './edgeView';
import type { GalaxyShape } from '../sim/galaxy';
import { holeAt, skyDimAt, type FutureShow } from '../sim/future';
import { DISC_EDGE } from './shading';
import { createSystem } from './orbits';
import { cameraAt } from './camera';
import { createSights, type SightFrame } from './sights';
import { createSystemView } from './systemView';
import type { Planet } from '../sim/planets';
import { STAGES, type BodyKind, type GrainKind } from '../sim/stages';
import type { SightKind } from '../sim/sights';

export type { SkyStar } from './sky';
export type { ReleaseSpec } from './release';
export type { MomentKind } from './moment';

/**
 * The particle field — the only file in the project that imports Pixi.
 *
 * It reads rates and draws them. It never writes game state, and switching it off changes
 * nothing but the view. That is what lets the economy have offline progress and exact
 * arithmetic while this side gets to be pure cosmetics at whatever budget the device allows.
 */

/**
 * Life on the world in the middle, as the field needs it to draw the world. Everything here is
 * a function of the time since First Life and of the forks; see `sim/life.ts`.
 */
export interface WorldLifeSpec {
  /** Where life is on its ladder: the rung's index plus how far through it, 0 at First Life. */
  ladder: number;
  /** Seconds since First Life: the world's own clock, for its seasons. */
  seconds: number;
  /** Its star: 0 a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
  light: number;
  /** Where it began, which is where the first glints are. */
  origin: 'vents' | 'pools';
  /** The colour of what eats light. */
  leaves: 'green' | 'purple';
  /** The world's own seed, so its coasts and weather are its own. */
  seed: number;
}

export interface FieldRates {
  /** Particles per second to emit. A visual rate, clamped — not the economy's. */
  spawnRate: number;
  /** 0..1. Decides the ratio of catches to near-misses on screen. */
  captureFraction: number;
  /** 0..1, how large to draw the core. Comes from the current stage. */
  coreScale: number;
  /** Packed RGB for the core, from the current stage. */
  coreColour: number;
  /** Packed RGB for the particles falling in, from the current stage. */
  particleColour: number;
  /** Sprite size multiplier, from the current stage. */
  particleSize: number;
  /** Multiplier on emission. Falls as size rises, so the lit area stays in a band. */
  particleCount: number;
  /** Tangential speed of a capture trajectory, as a fraction of orbital speed. */
  orbit: [number, number];
  /** Per-second damping on capture trajectories. */
  drag: number;
  /** Seconds before an unabsorbed particle gives up. */
  lifetime: number;
  /** How far out particles are drawn from, as a fraction of the screen's own reach. */
  width: number;
  /** What a single infalling particle is drawn as. */
  grain: GrainKind;
  /** 0 face-on, 1 strongly inclined. Squashes the field into a disc seen from above it. */
  tilt: number;
  /** Which family of body the core is, and therefore how it is drawn. */
  body: BodyKind;
  /** Maximum live particles. */
  budget: number;
  reducedMotion: boolean;
  /**
   * 0..1, how much of the cloud is left to fall in, as the eye should see it. Multiplies
   * emission after every floor and ceiling, so a finished star really does sit in a cleared
   * field, and between stars nothing falls at all.
   */
  density: number;
  /** Whether there is a body at the centre at all. Between stars there is not. */
  present: boolean;
  /** How many moons orbit the body, and whether it has a ring system. */
  moons: number;
  rings: boolean;
  /** A planet's fork: how far its sea has risen or fallen, and how arid its land is. */
  sea: number;
  arid: number;
  /** Seeds the moons' orbits: the same run draws the same system after a reload. */
  systemSeed: number;
  /**
   * Where the body is on the ladder: the stage's index plus how far towards the next. The view
   * stands further back the higher it is; see `camera.ts`.
   */
  ladder: number;
  /**
   * 0..1, how much is being fed in, for the two bodies that show it. At a black hole it is how lit
   * the disc is: near 0 a thin ring round the shadow and a faint disc, as the EHT saw, and at 1 the
   * disc fully lit. At a neutron star it is how far it has been spun up, which quickens its beams,
   * up to two and a half times their sweep at rest. Eased, so a change is never a cut. Left out it
   * is 0, though a hole's disc lights for anything the field shows falling in all the same.
   */
  feed?: number;
  /**
   * 0..6, a black hole's class on its own ladder (Black Hole to Ultramassive): a heavier hole's
   * disc is cooler, so its colour peak falls from about 6800 K towards 4500 K. Eased; left out, 0.
   */
  holeClass?: number;
  /**
   * Packed RGB of the light that falls on the body and the rocks, where it is not the body's
   * own. A rich cloud's world is lit by the star forming beside it, out of view, and so is the
   * world after: red, orange or gold. Left out, the light is as it always was.
   */
  sun?: number;
  /** Life on the world in the middle, from First Life on. Left out, the world has none. */
  life?: WorldLifeSpec;
}

export interface FieldHandle {
  setRates(rates: FieldRates): void;
  /** The stars you have made, in the sky behind everything. */
  setSky(stars: SkyStar[]): void;
  /** The cloud this run condenses from, drawn as a nebula that thins as it is spent. */
  setCloud(cloud: { seed: number; hue: number } | null): void;
  /** Let a star go: its shell or its supernova, and its light rising to its place. */
  release(spec: ReleaseSpec): void;
  /**
   * A promotion is beginning. The field slows and holds still, and at the turn — when the
   * game shows the new body, `turnDelay(kind)` seconds from now — a wave leaves the body and
   * crosses the field. `colour` is the wave's, or First Light's. `to` is the kind of body it
   * leads to, which decides whether it carries a signature: the rock pulling itself round,
   * the planet swallowed by its envelope, a star's new temperature spreading across it.
   */
  promote(spec: { kind: MomentKind; colour: number; to?: BodyKind; origin?: 'vents' | 'pools' }): void;
  /**
   * A rare sight: a comet, a meteor stream, a flare off the star, or a nova in the sky. False
   * if it cannot be shown now — one is already showing, or there is nothing for it to happen
   * to — and then it never happened. `onSight` says when one has been seen.
   */
  sight(kind: SightKind, seed: number): boolean;
  /**
   * Step back to see the star's planets, or come back in to the field. The planets are the
   * star's, innermost first; the field keeps running underneath while you are away from it.
   */
  setSystem(open: boolean, planets: Planet[]): void;
  /** Whether this device draws the system view at all: it needs the shader bodies. */
  readonly hasSystem: boolean;
  /**
   * The far future of your sky, to be watched round the hole, or null to come back to now.
   * `stars` are your stars in the order of the sky the show was made from.
   */
  setFuture(show: FutureShow | null, stars: FutureViewStar[]): void;
  /** How far into the show it is, in seconds: the game keeps its clock. */
  futureAt(t: number): void;
  /**
   * Step back past the sky to see it as a galaxy round the hole, or come back in. Your stars are
   * placed by `galaxyOf`, with their names and colours. Once there is life, `life` is its spread
   * now (`spreadNow` in sim/spread.ts) and each star carries when life reaches it; left out, the
   * galaxy has no life in it.
   */
  setGalaxy(open: boolean, stars: GalaxyStar[], shape?: GalaxyShape, life?: GalaxyLife | null): void;
  /** Whether this device draws the galaxy at all: it needs the shader bodies. */
  readonly hasGalaxy: boolean;
  /**
   * From the galaxy view, step back to the edge: past the galaxy to its neighbours, the web, and
   * everything that can be seen, and the light leaving now going out as far as it ever can. It
   * goes out once the galaxy has arrived, and closing the galaxy brings it back in first.
   * `onEdgeReached` says when the light has stopped.
   */
  setEdge(open: boolean): void;
  /** Whether this device draws the edge: wherever it draws the galaxy. */
  readonly hasEdge: boolean;
  /**
   * Whether this device bends the sky round a black hole or a neutron star. It needs WebGL 2:
   * without it the sky is drawn straight, as it always was.
   */
  readonly hasLens: boolean;
  destroy(): void;
}

const CORE_MIN_RADIUS = 14;
const CORE_MAX_RADIUS = 64;
/** Hard ceiling on emission so a late-game rate cannot flood the pool. */
const MAX_VISUAL_SPAWN = 260;
/**
 * Floor on emission. The field is cosmetic, and an empty screen in the opening minute reads
 * as broken rather than as sparse — so it always drifts, even when income is a trickle. The
 * one thing allowed under the floor is the cloud running out, through `density`.
 */
const MIN_VISUAL_SPAWN = 22;

/** Seconds over which the core's feeding is averaged. Long enough that no single hit shows. */
const FEEDING_SMOOTHING = 4;
/** Absorptions per second at which the feeding glow is halfway to its ceiling. */
const FEEDING_HALF = 25;

/** The radius the occluding disc is tessellated at, before it is scaled to the body. */
const OCCLUDER_RADIUS = 512;

/** Where the light comes from on every rock sprite: the upper left, as on every body. */
const SPRITE_LIGHT_ANGLE = Math.atan2(-0.58, -0.52);

/** The black hole's look, which the field needs before the game sends it, at First Dark. */
const HOLE_LOOK = STAGES.find((stage) => stage.look.body === 'hole')?.look;
/**
 * How far one way round what falls into a hole goes: nine in ten turn with its disc. A disc turns
 * one way, and so does almost everything that ends up in it.
 */
const HOLE_SPIN = 0.8;
/**
 * Where what falls into a hole starts to fade, as a multiple of the disc's edge, where it is
 * taken in: over the last stretch of its fall it goes into the disc as light, and nothing lands.
 */
const HOLE_FADE = 1.6;
/** Particles a second of infall at which a hole's disc is fully lit, when nobody says how lit. */
const HOLE_FULL_FLOW = 60;
/**
 * A neutron star bends light too, if far more weakly: its shadow, for the lens, is the critical
 * impact parameter of a star its mass, about 0.72 of its own apparent radius, which is the hard
 * point the remnant shader draws at 0.30 of the body's radius.
 */
const REMNANT_SHADOW = 0.3 * 0.72;
/** Reduced motion has no moments: a body becoming a hole, or leaving one, is a two-second dissolve. */
const STILL_DISSOLVE = 2;

/**
 * The bodies that light the rocks around them. A brown dwarf glows, but far too dimly to
 * light anything: the first body that does is the one First Light makes, and the rocks turn
 * to it as its light reaches them.
 */
const LIGHTS_FIELD: ReadonlySet<BodyKind> = new Set<BodyKind>(['star', 'remnant']);

/**
 * The most a moment advances in one frame, in seconds: the same cap the game's loop puts on its
 * own step, so the two clocks agree however slowly frames come. Measured from the real clock,
 * not from the ticker, which caps its own step at a tenth of a second.
 */
const MOMENT_STEP_CAP = 1;

/**
 * The most the field itself advances in one frame, in seconds. It was a twentieth, so that a
 * slow frame could not throw particles through the core in one step; the pool now steps each
 * particle by a small part of its own orbit and catches any step that crosses the core, so that
 * no longer needs the frame to be short. And a twentieth meant that on a renderer drawing a few
 * frames a second the whole field ran at a fraction of real time: a planet took a minute to
 * take on its fork, a meteor stream a minute to cross. Now it keeps real time down to four
 * frames a second, and slows only below that.
 */
const FIELD_STEP_CAP = 0.25;

/** How soft the edge of a moving front is, in pixels of the plane. */
const FRONT_SOFT = 110;
/** How far either side of a promotion's wave it reaches, and how hard it pulls, per second. */
const WAVE_BAND = 48;
const WAVE_PULL = 340;
/** First Light pushes instead: the new star's light easing the dust back a little. */
const LIGHT_PUSH = 160;

/** An angle wrapped into -π..π, so a rock turning to the light takes the short way round. */
function wrapAngle(a: number): number {
  return a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * A black hole's radius on screen, which is its shadow's, from its stage's scale. The same reach
 * any other body has at that scale, drawn as the bodies are (120 pixels at 64 of reach).
 */
function holeRadius(scale: number): number {
  return (lerp(CORE_MIN_RADIUS, CORE_MAX_RADIUS, scale) / 64) * 120;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function unpack(colour: number): Rgb {
  return { r: (colour >> 16) & 0xff, g: (colour >> 8) & 0xff, b: colour & 0xff };
}

function pack(c: Rgb): number {
  return (Math.round(c.r) << 16) | (Math.round(c.g) << 8) | Math.round(c.b);
}

/** Ease a live colour towards a target, in place. */
function easeColour(current: Rgb, target: number, k: number): void {
  const to = unpack(target);
  current.r += (to.r - current.r) * k;
  current.g += (to.g - current.g) * k;
  current.b += (to.b - current.b) * k;
}

/** Blend two packed RGB colours. Used to warm the palette as the core grows. */
function mixColour(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(lerp(ar, br, t)) << 16) | (Math.round(lerp(ag, bg, t)) << 8) | Math.round(lerp(ab, bb, t))
  );
}

/** What the field looks like before the first `setRates` arrives — the dust stage. */
const INITIAL_CORE = 0x8892a6;
const INITIAL_PARTICLE = 0x9fc6ff;

/**
 * How fast the core morphs when the stage changes, in e-folds per second. Slow enough that
 * becoming a planet is something you watch happen over several seconds — a promotion is a
 * moment, and moments are slow — rather than a palette swap.
 */
const MORPH_RATE = 0.5;

/** How fast one body dissolves into the next, per second. Four seconds for a promotion. */
const BODY_BLEND_RATE = 0.25;

/**
 * Trails.
 *
 * Not history sprites — the pool holds exactly one sprite per particle, and trailing three
 * more behind each would triple the budget and make the particle slider a lie. Instead each
 * sprite is stretched along its own velocity: rotation from atan2, long axis scaled by speed,
 * short axis left alone. The texture is a soft radial dot, so a stretched one is a streak.
 *
 * It falls out of the physics rather than being layered on top. Particles accelerate as they
 * fall, so streaks lengthen towards the core where the motion is most worth seeing, and a
 * Gravity Pulse turns the whole field into inward streaks in a single frame.
 */
const TRAIL_SPEED_REF = 190;
const TRAIL_MAX_STRETCH = 5;

export interface FieldOptions {
  /** Called when the player touches the field. It pays nothing; it is a toy. */
  onStir?: () => void;
  /** Called when a released star reaches its place in the sky. */
  onArrive?: () => void;
  /** Called when a rare sight has been on screen long enough to have been seen. */
  onSight?: (kind: SightKind) => void;
  /** Called when the star is touched in the system view: one tap on it brings you back in. */
  onLeaveSystem?: () => void;
  /**
   * Called once each time the edge is watched to its end: when the light leaving now has all but
   * stopped, or under reduced motion once it has dissolved in.
   */
  onEdgeReached?: () => void;
  /** False draws the sky straight round a black hole too, as on a device that cannot bend it. */
  lens?: boolean;
  /** How hard a hole or a neutron star bends the sky, in place of their own: for the gallery. */
  lensStrength?: number;
}

export async function createField(parent: HTMLElement, options: FieldOptions): Promise<FieldHandle> {
  const app = new Application();
  await app.init({
    resizeTo: parent,
    backgroundAlpha: 0,
    antialias: false,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    preference: 'webgl',
  });

  parent.appendChild(app.canvas);
  app.canvas.style.display = 'block';
  app.canvas.style.width = '100%';
  app.canvas.style.height = '100%';

  const textures = makeSceneTextures();
  const glow = textures.glow;

  // --- scene graph -------------------------------------------------------------------
  const sky = createSky({ star: textures.particles.star, glow, ring: makeRing(0.03), echo: makeEcho() });
  const release = createRelease({ glow, star: textures.particles.star, shell: makeShell() });

  /** The cloud this run condenses from. Behind the field, in front of the sky. */
  const nebula = new Sprite(Texture.WHITE);
  nebula.anchor.set(0.5);
  nebula.blendMode = 'add';
  nebula.alpha = 0;
  let nebulaSeed = -1;
  /** The cloud's size at the start of a run, which the view's distance shrinks. Set by `layout`. */
  let nebulaScale = 1;
  let nebulaTarget = 0;

  const field = new ParticleContainer({
    // `scale` is not one of these — size and anchor are baked into `vertex`, so per-frame
    // scale changes need `vertex: true`. Without it the pool's per-particle size variation
    // is uploaded once at build time and every particle renders the same size forever.
    // `uvs` is dynamic so a particle can switch between the soft and hard dot without
    // rebuilding the pool, which would kill every particle in flight at each promotion.
    dynamicProperties: { position: true, color: true, rotation: true, vertex: true, uvs: true },
  });
  field.blendMode = 'add';

  /**
   * The few particles that are in front of the core rather than behind it.
   *
   * Everything used to pass behind, which is why a tilted disc read as a halo: a ring has a
   * near half that crosses the body, and without it the field is a glow around the core
   * rather than something orbiting it.
   *
   * Doing it properly would mean every sprite existing in both layers and swapping each
   * frame, which doubles the upload for a distinction nobody can see. A particle in front of
   * empty space looks identical either way — **only the ones overlapping the core matter** —
   * and at any moment that is a handful. So this is a small fixed pool, filled each frame
   * from whichever particles are both on the near side and over the body.
   */
  const fieldFront = new ParticleContainer({
    dynamicProperties: { position: true, color: true, rotation: true, vertex: true, uvs: true },
  });
  const FRONT_SLOTS = 96;
  let frontSprites: Particle[] = [];

  const effects = new Container();

  const halo = new Sprite(glow);
  halo.anchor.set(0.5);
  halo.blendMode = 'add';
  halo.tint = INITIAL_PARTICLE;

  // Two core sprites. A stage change swaps the body on one and fades the other out, so the
  // blend mode can change from additive to normal without the core visibly cutting.
  const core = new Sprite(textures.body.mote);
  core.anchor.set(0.5);
  core.blendMode = 'add';

  const corePrevious = new Sprite(textures.body.mote);
  corePrevious.anchor.set(0.5);
  corePrevious.blendMode = 'add';
  corePrevious.alpha = 0;

  // Every stage is drawn by a shader when the renderer can run GLSL. If it cannot, this
  // stays null and the two core sprites above carry the body from `textures.ts` instead —
  // the same field, drawn less well, rather than no field at all.
  const bodies: Bodies | null = createBodies(app.renderer);

  /**
   * An opaque black disc, drawn under the body and over the field.
   *
   * A luminous body is additively blended, and additive blending cannot occlude: a meteoroid
   * passing *behind* a star had the star's light added on top of it and came out as a bright
   * blob sitting on the star's face. It is the same lesson as "additive light cannot be dark"
   * arriving from the other side — the body was not too dark, it was too transparent.
   *
   * So everything with a surface gets a hole punched for it first, and the light is added
   * onto that. Dust is the exception, because a cloud genuinely does not occlude.
   */
  const occluder = new Graphics();
  // Built large and scaled down, never small and scaled up: Pixi tessellates a circle by the
  // radius it is drawn at, and a unit circle blown up to a star's size is a visible polygon
  // showing through the soft edge of the limb.
  occluder.circle(0, 0, OCCLUDER_RADIUS).fill(0x000000);

  /**
   * The moments: the wave a promotion sends across the field, which lies in the plane and is
   * squashed with it; the light filling the field behind First Light's front; and, over the
   * body, the pinpoint in the dark and the flash when it catches.
   */
  const glare = makeGlare();
  const wave = new Sprite(makeRing(0.05));
  const flood = new Sprite(glare);
  const spark = new Sprite(glare);
  const flare = new Sprite(glare);
  for (const sprite of [wave, flood, spark, flare]) {
    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    sprite.visible = false;
  }

  /** Moons and rings: drawn by shader, so only where the bodies are. */
  const system = bodies ? createSystem() : null;

  /** The system view's planets and their orbits: drawn by shader, so only where the bodies are. */
  const systemView = bodies ? createSystemView({ dot: glow }) : null;
  /** The galaxy the sky turns out to be, round a supermassive hole: likewise only where the bodies are. */
  const galaxyView = bodies ? createGalaxyView({ dot: glow }) : null;
  /** And everything past it, to the edge of what can ever be reached: wherever the galaxy is. */
  const edgeView = galaxyView ? createEdgeView({ dot: glow }) : null;

  /** Comets, meteors and flares: behind the body or in front of it, as they are. */
  const sights = createSights(
    { glare, tail: makeTail(), streak: makeStreak(), arc: makeArc(), ring: makeRing(0.05) },
    // A wanderer is drawn by the moons' shader, so only where there are shaders.
    { shaders: bodies !== null },
  );

  app.stage.addChild(sky.view, nebula, field, flood, wave, halo, corePrevious, core);
  if (system) app.stage.addChild(system.back);
  app.stage.addChild(sights.back);
  if (systemView) app.stage.addChild(systemView.back);
  if (edgeView) app.stage.addChild(edgeView.back);
  if (galaxyView) app.stage.addChild(galaxyView.back);
  app.stage.addChild(occluder);
  // A quasar's jets, behind the hole, so its shadow hides where they begin.
  const jets = createJets({ streak: makeStreak(), glow });
  app.stage.addChild(jets.view);
  if (bodies) app.stage.addChild(bodies.view);
  if (system) app.stage.addChild(system.front);
  if (systemView) app.stage.addChild(systemView.front);
  if (galaxyView) app.stage.addChild(galaxyView.front);
  if (edgeView) app.stage.addChild(edgeView.front);
  // The far future goes over everything but the sky's own names: its veil covers the field
  // and the hole in the dark, and lifts when the sky comes back.
  const futureView = createFutureView({ dot: textures.particles.star, glow });
  futureView.view.visible = false;
  app.stage.addChild(sights.front, spark, flare, release.view, fieldFront, effects, futureView.view, sky.overlay);
  /** What fades away as the view steps back to the system: everything but the star and sky. */
  const fieldLayers = [field, fieldFront, effects, sights.back, sights.front, ...(system ? [system.back, system.front] : [])];

  /**
   * The lens. Round a black hole or a neutron star, the sky and the cloud are drawn into a texture
   * and one quad draws them bent, as the first thing on the stage; everywhere else they are drawn
   * straight onto the stage, as they always were. The names of new stars stay upright and unbent,
   * over everything. Null where the device cannot draw it well.
   */
  const lens = options.lens === false ? null : createLens(app.renderer);
  let lensOn = false;
  function useLens(on: boolean): void {
    if (!lens || on === lensOn) return;
    lensOn = on;
    if (on) {
      lens.backdrop.addChild(sky.view, nebula);
      app.stage.addChildAt(lens.view, 0);
      lens.invalidate();
    } else {
      app.stage.removeChild(lens.view);
      app.stage.addChildAt(nebula, 0);
      app.stage.addChildAt(sky.view, 0);
    }
  }
  /** What the lens last drew of the sky and the cloud, to tell when they have changed. */
  const drawnBackdrop = { sky: -1, cloud: -1, size: -1 };

  // --- state -------------------------------------------------------------------------
  const tuning = { ...DEFAULT_TUNING };
  let pool = new ParticlePool(1200);
  let sprites: Particle[] = [];

  let rates: FieldRates = {
    spawnRate: 4,
    captureFraction: 0.25,
    coreScale: 0.02,
    coreColour: INITIAL_CORE,
    particleColour: INITIAL_PARTICLE,
    particleSize: 0.3,
    particleCount: 8,
    orbit: [0.6, 0.9],
    drag: 0.06,
    lifetime: 26,
    width: 1,
    grain: 'mote',
    tilt: 0,
    body: 'mote',
    budget: 1200,
    reducedMotion: false,
    density: 1,
    present: true,
    moons: 0,
    rings: false,
    sea: 0,
    arid: 0,
    systemSeed: 1,
    ladder: 0,
  };

  /** 0..1, how much ring system there is: rings gather, and fade, over a few seconds. */
  let ringLevel = 0;
  /** A planet's surface, easing to its fork when it is chosen. */
  let sea = 0;
  let arid = 0;

  /** 0..1, how much of a body there is at the centre. Eases, so a star leaves gradually. */
  let presence = 1;

  // What is actually drawn, chasing `rates`. Kept separate so a stage change is a morph.
  const shown = {
    scale: rates.coreScale,
    core: unpack(INITIAL_CORE),
    particle: unpack(INITIAL_PARTICLE),
    // Size, count and width ease too, so a promotion is a field that thins, coarsens and
    // draws in over a couple of seconds rather than a cut.
    particleSize: rates.particleSize,
    particleCount: rates.particleCount,
    width: rates.width,
    tilt: rates.tilt,
    // Where the view stands, which eases more slowly still: a step back, not a cut.
    ...cameraAt(0),
  };

  const geo: FieldGeometry = {
    centreX: 0,
    centreY: 0,
    spawnRadius: 400,
    viewRadius: 400,
    coreRadius: CORE_MIN_RADIUS,
  };

  /** Decays to 1; above 1 while a pulse is in flight. */
  /** 0..1, ramps up after a body change while the previous body fades out. */
  let bodyBlend = 1;
  let shownBody: BodyKind = 'mote';
  let previousBody: BodyKind = 'mote';

  /**
   * Lit bodies are drawn over the field rather than added to it, because a rock has a dark
   * side and additive light cannot. Motes and grit stay additive: a dust cloud really is
   * light summing, and that is the stage nobody wanted changed.
   */
  const GRAIN_BLEND: Record<GrainKind, 'add' | 'normal'> = {
    mote: 'add',
    grit: 'add',
    rock: 'normal',
  };

  /** Which atlas frame a given particle gets. Rocks are handed one of four, by index. */
  function grainTexture(grain: GrainKind, index: number): Texture {
    if (grain === 'mote') return textures.particles.mote;
    if (grain === 'grit') return textures.particles.grit;
    const rocks = textures.particles.rocks;
    return rocks[index % rocks.length] ?? textures.particles.grit;
  }

  let shownGrain: GrainKind = 'mote';

  let pulseStrength = 1;
  /**
   * How hard the core is feeding: absorptions per second, smoothed over several seconds, and
   * the 0..1 glow that follows from it.
   *
   * This was a flash. Every absorption pushed the body a little larger and a little brighter,
   * and at dozens a second the core never stopped jumping — the one thing on screen that was
   * meant to be the calmest. What it carried was true, that you are catching things, but it
   * said so once per rock. `warmth` is that, said once. Averaged, it says it once: the core glows a little warmer while
   * the infall is heavy and cools as the cloud thins, and its size never moves at all.
   */
  let feeding = 0;
  let warmth = 0;
  let time = 0;

  /** The record a release is carrying to its place, while it is in flight. */
  let releasingStar: number | null = null;

  /** The field as the last frame left it, for a sight starting between frames. */
  let sightFrame: SightFrame | null = null;

  /** The far future of your sky, while it is watched, and how far into it. */
  let futureShow: FutureShow | null = null;
  let futureT = 0;

  /** Whether the view has stepped back to the system, and how far it has got: 0 in the field. */
  let systemOpen = false;
  let systemLevel = 0;
  /** The system view's own clock, which the planets go round by. */
  let systemTime = 0;
  let planetsKey = '';
  /** The star's radius out in the system view, which a tap has to land near to come back. */
  let systemStarRadius = 12;
  /** Whether the view has stepped back past the sky to its galaxy, and how far: 0 in the field. */
  let galaxyOpen = false;
  let galaxyLevel = 0;
  /** The galaxy's own clock, which its stars go round by. */
  let galaxyTime = 0;
  let galaxyKey = '';
  /** Whether the edge is asked for, how far it has gone out, and whether it has been reached this time. */
  let edgeOpen = false;
  let edgeT = 0;
  let edgeSaid = false;

  /** The promotion happening now, if one is. */
  let moment: Moment | null = null;
  let momentColour = 0xffffff;
  /**
   * What the body was at the turn of a promotion: its colour, which it keeps as it dissolves
   * rather than taking on the colour of what replaces it, and its size, which a planet keeps
   * while its envelope gathers round it.
   */
  let previousTint = INITIAL_CORE;
  let previousRadius = CORE_MIN_RADIUS;
  /** The stage's core colour last seen, and the colour a change of class sweeps away. */
  let coreTarget = INITIAL_CORE;
  let sweepFrom = INITIAL_CORE;
  /** How much of the cloud is drawn, before First Light takes any of it away. */
  let nebulaLevel = 0;
  /** Wall time, for the few things that must not slow down when the field does. */
  let clock = 0;

  /** A neutron star's beams: where they have swept to, and how far it has been spun up, eased. */
  let beamPhase = 0;
  let spunUp = 0;
  /** A black hole: how lit its disc is, its class, and which way it turns, each eased. */
  let discLevel = 0;
  let holeClass = 0;
  let holeSense = 1;
  /** The hole's size as the game last gave it; before then, its stage's. */
  let holeScale = HOLE_LOOK?.scale ?? 0.2;
  /** How much further out than the body's own reach things are taken in: a hole's disc, eased. */
  let holeReach = 0;

  const rings: Array<{ gfx: Graphics; life: number }> = [];
  for (let i = 0; i < 4; i++) {
    const gfx = new Graphics();
    gfx.visible = false;
    gfx.blendMode = 'add';
    effects.addChild(gfx);
    rings.push({ gfx, life: 0 });
  }

  function rebuildPool(capacity: number): void {
    pool = new ParticlePool(capacity);
    field.particleChildren.length = 0;
    sprites = [];
    for (let i = 0; i < capacity; i++) {
      const p = new Particle({
        texture: grainTexture(shownGrain, i),
        x: 0,
        y: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        alpha: 0,
      });
      p.scaleX = p.scaleY = 0.04;
      sprites.push(p);
      field.addParticle(p);
    }
    field.update();

    fieldFront.particleChildren.length = 0;
    frontSprites = [];
    for (let i = 0; i < FRONT_SLOTS; i++) {
      const p = new Particle({
        texture: grainTexture(shownGrain, i),
        x: 0,
        y: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        alpha: 0,
      });
      p.scaleX = p.scaleY = 0.04;
      frontSprites.push(p);
      fieldFront.addParticle(p);
    }
    fieldFront.update();
  }

  function layout(): void {
    const { width, height } = app.screen;
    geo.centreX = width / 2;
    geo.centreY = height / 2;
    // Just past the corner: far enough that nothing pops into view, close enough that the
    // field does not spend its whole budget on particles nobody can see.
    // Just past the corner: far enough that a full-width field never pops into view, close
    // enough that it does not spend its budget on particles nobody can see.
    geo.viewRadius = Math.max(220, (Math.hypot(width, height) / 2) * 1.04);
    sky.layout(width, height, rates.reducedMotion);
    lens?.resize(width, height);
    nebula.position.set(geo.centreX, geo.centreY);
    // The texture is 256 pixels across; the cloud should overfill the screen.
    nebulaScale = (Math.hypot(width, height) * 1.15) / 256;
    halo.position.set(geo.centreX, geo.centreY);
    core.position.set(geo.centreX, geo.centreY);
    corePrevious.position.set(geo.centreX, geo.centreY);
    occluder.position.set(geo.centreX, geo.centreY);
    bodies?.view.position.set(geo.centreX, geo.centreY);
  }

  rebuildPool(rates.budget);
  layout();

  const resizeObserver = new ResizeObserver(() => layout());
  resizeObserver.observe(parent);

  // --- interaction -------------------------------------------------------------------
  //
  // Touching the field stirs it: a ripple where you touched, and a tug on whatever is near.
  // It pays nothing, so there is no best rhythm to do it in. It is a toy.
  app.stage.eventMode = 'static';
  app.stage.hitArea = app.screen;
  const onTap = (event: { global: { x: number; y: number } }): void => {
    // There is nothing to stir from out in the system, and the star takes you back in. Its
    // target is generous: on a phone the star out there is only a few millimetres across.
    if (systemLevel > 0.5) {
      const reach = Math.max(32, systemStarRadius * 2.2);
      if (Math.hypot(event.global.x - geo.centreX, event.global.y - geo.centreY) < reach) options.onLeaveSystem?.();
      return;
    }
    stir(event.global.x, event.global.y);
    options.onStir?.();
  };
  app.stage.on('pointertap', onTap);

  function stir(x: number, y: number): void {
    const squash = 1 - shown.tilt * 0.72;
    // The pool lives in the orbital plane; the screen is that plane squashed.
    const planeY = geo.centreY + (y - geo.centreY) / Math.max(0.2, squash);
    const reach = Math.min(app.screen.width, app.screen.height) * 0.22;
    pool.stir(x, planeY, reach, rates.reducedMotion ? 40 : 140);

    if (rates.reducedMotion) return;
    const ring = rings.find((r) => r.life <= 0);
    if (!ring) return;
    ring.gfx.clear();
    ring.gfx.circle(0, 0, 40).stroke({ width: 1.5, color: pack(shown.particle), alpha: 1 });
    ring.gfx.position.set(x, y);
    ring.gfx.visible = true;
    ring.life = 1;
  }

  /**
   * Move a particle into the front layer if it is crossing the body on the near side.
   *
   * Copies the sprite rather than reassigning it, because a `ParticleContainer`'s membership
   * is fixed at build time — and hides the original, so it is the same particle in one place
   * rather than two. Returns the next free front slot.
   */
  function promote(sprite: Particle, used: number, crossing: number): number {
    if (crossing <= 0 || used >= frontSprites.length) return used;
    if (sprite.alpha <= 0) return used;

    const dy = sprite.y - geo.centreY;
    // Below centre is the near half of a plane seen from above.
    if (dy <= 0) return used;
    const dx = sprite.x - geo.centreX;
    if (dx * dx + dy * dy > crossing * crossing) return used;

    const front = frontSprites[used];
    if (!front) return used;
    front.x = sprite.x;
    front.y = sprite.y;
    front.tint = sprite.tint;
    front.rotation = sprite.rotation;
    front.scaleX = sprite.scaleX;
    front.scaleY = sprite.scaleY;
    front.alpha = sprite.alpha;
    sprite.alpha = 0;
    return used + 1;
  }

  // --- frame -------------------------------------------------------------------------
  /**
   * One frame. `dt` is capped at a quarter of a second (`FIELD_STEP_CAP`), so a tab coming back
   * does not leap; `wallDt` keeps a moment on the game's own clock, which turns it. The game
   * counts at most a second per frame, so this does too: capped any tighter, a renderer managing
   * a frame or two a second fell behind the game, which showed the new body before the field
   * had gone dark.
   */
  function frame(dt: number, wallDt: number): void {
    clock += wallDt;
    // A moment changes the field's own pace: everything that moves, moves on `fieldDt`. The
    // body's surface churns on it too, so in the stillness even the star holds its breath.
    const m = moment ? moment.advance(wallDt) : QUIET;
    if (moment?.done) moment = null;
    const fieldDt = dt * m.speed;
    time += fieldDt;

    // What is being fed in, eased. A neutron star's beams quicken as it is spun up; a hole's disc
    // lights with what falls into it, which is either said or seen falling. And the hole's class
    // cools its disc, and which way round it turns follows what falls in.
    const feed = Math.max(0, Math.min(1, rates.feed ?? 0));
    const kFeed = 1 - Math.exp(-0.5 * dt);
    spunUp += (feed - spunUp) * kFeed;
    if (!rates.reducedMotion) beamPhase += fieldDt * 0.3 * (1 + 1.5 * spunUp) * m.beams;
    const flowing = Math.max(0, Math.min(1, rates.density)) * Math.max(0, Math.min(1, rates.spawnRate / HOLE_FULL_FLOW));
    discLevel += ((rates.body === 'hole' ? Math.max(feed, flowing) : 0) - discLevel) * kFeed;
    const classTarget = Math.max(0, Math.min(6, rates.holeClass ?? 0));
    const senseTarget = Math.floor(Math.abs(rates.systemSeed)) % 2 === 0 ? -1 : 1;
    if (shownBody === 'hole') {
      holeClass += (classTarget - holeClass) * (1 - Math.exp(-0.3 * dt));
      holeSense += (senseTarget - holeSense) * (1 - Math.exp(-0.5 * dt));
    } else {
      holeClass = classTarget;
      holeSense = senseTarget;
    }
    if (rates.body === 'hole') holeScale = rates.coreScale;

    // Ease everything the stage controls, rather than snapping to it.
    const k = 1 - Math.exp(-MORPH_RATE * dt);
    shown.scale += (rates.coreScale - shown.scale) * k;
    shown.particleSize += (rates.particleSize - shown.particleSize) * k;
    shown.particleCount += (rates.particleCount - shown.particleCount) * k;
    shown.width += (rates.width - shown.width) * k;
    // First Dark tilts the field to the hole's in the dark, so the sky comes back on the new
    // geometry rather than the field swinging round after the turn.
    const collapsing = m.shadow !== null && m.shadow > 0 && HOLE_LOOK !== undefined;
    const tiltTarget = collapsing ? (HOLE_LOOK?.tilt ?? rates.tilt) : rates.tilt;
    shown.tilt += (tiltTarget - shown.tilt) * (collapsing && m.dim > 0.9 ? 1 - Math.exp(-2 * dt) : k);
    const camera = cameraAt(rates.ladder);
    const kCamera = 1 - Math.exp(-0.15 * dt);
    shown.zoom += (camera.zoom - shown.zoom) * kCamera;
    shown.cloud += (camera.cloud - shown.cloud) * kCamera;
    const zoom = shown.zoom;
    nebula.scale.set(nebulaScale * shown.cloud);
    // A change of class does not fade from one colour to the next: the new temperature spreads
    // across the star from its middle. So the colour it had is kept for the sweep to replace,
    // and the new one is taken at once.
    if (rates.coreColour !== coreTarget) {
      if (m.sweep !== null) {
        sweepFrom = pack(shown.core);
        Object.assign(shown.core, unpack(rates.coreColour));
      }
      coreTarget = rates.coreColour;
    }
    easeColour(shown.core, rates.coreColour, k);
    easeColour(shown.particle, rates.particleColour, k);
    sea += (rates.sea - sea) * k;
    arid += (rates.arid - arid) * k;
    ringLevel += ((rates.rings ? 1 : 0) - ringLevel) * (1 - Math.exp(-0.5 * dt));

    // Trajectory and lifetime come from the stage. They apply at spawn, so they do not need
    // easing — new particles simply start behaving like the stage you are now in.
    //
    // And from where the view stands. Seen from further back the same fall is smaller and
    // slower on screen: gravity by the square of the zoom makes every speed scale with it,
    // and a particle lives as much longer as it is slower, so it still gets where it is going.
    tuning.captureTangential = rates.orbit;
    tuning.captureDrag = rates.drag;
    tuning.lifetime = rates.lifetime / zoom;
    tuning.gravity = DEFAULT_TUNING.gravity * zoom * zoom;

    const particleTint = pack(shown.particle);
    const coreTint = pack(shown.core);

    // The stage's count multiplier lands *inside* the clamp, so a dust field is allowed to
    // ask for far more than the pool can hold — it saturates the budget, which is the point.
    const emission =
      Math.min(
        MAX_VISUAL_SPAWN,
        Math.max(MIN_VISUAL_SPAWN, rates.spawnRate) * shown.particleCount,
      ) *
      (rates.reducedMotion ? 0.4 : 1) *
      Math.max(0, Math.min(1, rates.density)) *
      // Living longer, fewer are needed to keep the same number in flight; but seen from
      // further back a field should look finer, not barer, so not that many fewer.
      Math.sqrt(zoom);

    // The body comes and goes slowly: a star let go fades out from under its shell, and the
    // next run's first speck of dust fades in.
    presence += ((rates.present ? 1 : 0) - presence) * (1 - Math.exp(-0.8 * dt));
    sky.frame(dt, rates.reducedMotion, wallDt);
    nebulaLevel += (nebulaTarget * Math.sqrt(Math.max(0, rates.density)) - nebulaLevel) * (1 - Math.exp(-0.4 * dt));
    // The far future, while it is watched: the sky beyond your stars dims away as it begins and
    // comes back at its end, and the hole goes as its last light does.
    const future = futureShow ? { dim: skyDimAt(futureShow, futureT), hole: holeAt(futureShow, futureT) } : null;
    const futureDim = future?.dim ?? 0;
    nebula.alpha = nebulaLevel * (1 - m.dim) * (1 - 0.5 * systemLevel) * (1 - futureDim);
    sky.setDim(Math.max(m.dim, futureDim));
    // Stepping back past the sky: its band opens out into the galaxy's disc, which takes its place.
    // The edge goes out from the galaxy once it has arrived, and the galaxy holds while it is out.
    edgeT = edgeView ? stepEdge(edgeT, edgeOpen && galaxyOpen && galaxyLevel >= 1, wallDt, rates.reducedMotion) : 0;
    if (edgeT <= 0) edgeSaid = false;
    else if (!edgeSaid && edgeOpen && edgeT >= (rates.reducedMotion ? EDGE_SECONDS : EDGE_REACHED)) {
      edgeSaid = true;
      options.onEdgeReached?.();
    }
    galaxyLevel = galaxyView ? stepGalaxyLevel(galaxyLevel, galaxyOpen || edgeT > 0, wallDt, rates.reducedMotion) : 0;
    if (!rates.reducedMotion) galaxyTime += wallDt;
    const galaxyIn = galaxyLevel * galaxyLevel * (3 - 2 * galaxyLevel);
    if (galaxyLevel > 0) sky.view.alpha *= skyAlphaAt(galaxyLevel, rates.reducedMotion);

    // A trail is motion, so reduced motion takes it to nothing — one factor, not a branch.
    const trail = rates.reducedMotion ? 0 : 1;

    // How much the field is flattened on screen. Face-on at Dust, which is the one stage of
    // the field that was already right.
    const squash = 1 - shown.tilt * 0.72;
    // Stepped back to the edge, the galaxy goes small, and the hole at its heart with it.
    const galaxyFit = galaxyView ? galaxyCamera(app.screen.width, app.screen.height, squash) : null;
    const away = galaxyFit && edgeT > 0 ? edgeAway(edgeT, app.screen.width, app.screen.height, galaxyFit.scale, rates.reducedMotion) : 1;
    const edgeLeft = edgeFade(edgeT, rates.reducedMotion);

    // How far the body itself reaches, which is where what falls in lands.
    const reach = lerp(CORE_MIN_RADIUS, CORE_MAX_RADIUS, shown.scale);
    // A hole has no surface to land on. What falls in is taken at the outer edge of its disc, 3.1
    // shadow radii out, and fades over the last stretch of its fall into the disc's light; and
    // nine in ten of the things falling go round the way the disc turns. Nowhere else does any of
    // this apply, and everywhere else the field moves exactly as it always has.
    const atHole = shownBody === 'hole' && rates.body === 'hole';
    // Shrinking through its last chirp, and gone from the flash until the sky comes back. Never
    // quite to nothing, so the lens always has a shadow to divide by.
    // And stepping back to the galaxy, it draws in to the point at its heart.
    const holePx =
      holeRadius(holeScale) *
      (future ? Math.max(0.001, future.hole.size) : 1) *
      (1 - 0.92 * Math.min(1, galaxyLevel / 0.7)) *
      Math.max(0.0003, away);
    holeReach += ((atHole ? holePx * DISC_EDGE - reach : 0) - holeReach) * (1 - Math.exp(-1.5 * dt));
    if (!atHole && Math.abs(holeReach) < 0.01) holeReach = 0;
    geo.coreRadius = reach + holeReach;
    geo.fadeRadius = atHole ? geo.coreRadius * HOLE_FADE : undefined;
    tuning.spin = atHole ? Math.sign(holeSense) * HOLE_SPIN : 0;
    // Never inside the core itself, whatever a stage asks for.
    // Further back, the field the body draws from fills more of the view.
    geo.spawnRadius = Math.max(geo.coreRadius * 2.5, geo.viewRadius * Math.min(1, shown.width / Math.sqrt(zoom)));

    pool.emit(fieldDt, emission, geo, tuning, rates.captureFraction);
    pool.update(fieldDt, geo, tuning, pulseStrength);

    // The front of a moment: a promotion's wave of gravity, or First Light's light. In the
    // plane, like the pool. A wave pulls what it passes a little further in; light pushes.
    const frontRadius = m.front === null ? -1 : lerp(geo.coreRadius, geo.viewRadius, m.front);
    if (m.front !== null && m.frontAlpha > 0.01) {
      const strength = (m.frontLights ? -LIGHT_PUSH : WAVE_PULL * m.pull) * dt * m.frontAlpha;
      pool.tug(geo.centreX, geo.centreY, frontRadius, WAVE_BAND, strength);
    }

    const absorbed = pool.drainAbsorbed();
    if (dt > 0) feeding += (absorbed / dt - feeding) * (1 - Math.exp(-dt / FEEDING_SMOOTHING));
    // Saturating, so no rate of infall can push the glow past a gentle ceiling.
    warmth = feeding / (feeding + FEEDING_HALF);
    pulseStrength = 1 + (pulseStrength - 1) * Math.max(0, 1 - dt * 2.6);

    // Sync physics -> sprites. One pass, no allocation.
    //
    // A particle is in front of the core when it is on the near side of the disc — which, for
    // a plane we are looking down onto, is the half drawn below centre — and close enough to
    // overlap the body. Anywhere else the layer it sits in makes no visible difference, so it
    // stays in the cheap one.
    //
    // The test scales with the tilt: face-on there is no near half to speak of, and Dust is
    // face-on, which is the one stage of the field that was already right.
    const crossing = shown.tilt > 0.08 ? geo.coreRadius * 1.35 : 0;
    let frontUsed = 0;
    // Whether the rocks are lit by the core, from 0 to 1. First Light decides it per rock, by
    // which side of its front the rock is on; otherwise the body does.
    const coreLight = LIGHTS_FIELD.has(shownBody) && presence > 0.5 ? 1 : 0;
    // Only First Light darkens the field, and only outside its front.
    const shading = m.dim > 0.001 || m.frontLights;

    const n = pool.capacity;
    for (let i = 0; i < n; i++) {
      const sprite = sprites[i];
      if (!sprite) continue;
      if (pool.active[i] === 0) {
        sprite.alpha = 0;
        continue;
      }
      sprite.x = pool.x[i] as number;
      // The simulation runs in the orbital plane and only the projection is tilted, which is
      // exactly what a circular orbit seen from above its plane looks like: unchanged in one
      // axis, squashed in the other. Nothing about the physics knows this is happening.
      sprite.y = geo.centreY + ((pool.y[i] as number) - geo.centreY) * squash;
      sprite.tint = particleTint;

      const s = (pool.size[i] as number) * 0.035 * shown.particleSize * zoom;
      let alpha = pool.alpha[i] as number;
      let lit = coreLight;
      if (shading) {
        let inside = 0;
        if (frontRadius >= 0) {
          const px = (pool.x[i] as number) - geo.centreX;
          const py = (pool.y[i] as number) - geo.centreY;
          inside = Math.max(0, Math.min(1, (frontRadius - Math.sqrt(px * px + py * py)) / FRONT_SOFT + 0.5));
        }
        alpha *= 1 - m.dim * (1 - inside);
        if (m.frontLights) lit = inside;
      }

      if (trail === 0) {
        sprite.rotation = 0;
        sprite.scaleX = s;
        sprite.scaleY = s;
        sprite.alpha = alpha;
        continue;
      }

      if (shownGrain === 'rock') {
        // A rock does not smear. Stretching the sprite along its velocity is what a streak
        // *is*, and it works because a soft dot has no shape to distort — the moment the
        // sprite has a silhouette, the same trick turns every meteoroid into a lozenge.
        //
        // Nor does it tumble, any more. The lighting is painted into the sprite, so a turning
        // rock turned its sunlit side with it. Around a dark body every rock keeps the light
        // where the body has it, upper left; around a star the star *is* the light, so each
        // rock turns its lit side towards the core.
        //
        // At First Light that turn happens while you watch: each rock swings its lit side
        // round to the new star as the light reaches it, the short way.
        sprite.rotation =
          lit <= 0
            ? 0
            : wrapAngle(Math.atan2(geo.centreY - sprite.y, geo.centreX - sprite.x) - SPRITE_LIGHT_ANGLE) * lit;
        sprite.scaleX = s;
        sprite.scaleY = s;
        sprite.alpha = alpha;
        frontUsed = promote(sprite, frontUsed, crossing);
        continue;
      }

      const vx = pool.vx[i] as number;
      // Screen velocity, not plane velocity: the streak has to lie along the path as drawn,
      // and the drawn path is the squashed one.
      const vy = (pool.vy[i] as number) * squash;
      const speed = Math.hypot(vx, vy);
      // A streak is a distance, not a multiple of the body. At the same speed a dust mote
      // smears across many times its own width while a heavier grain barely elongates, so
      // the stretch is divided by how large the stage draws its particles.
      const stretchScale = 1 / Math.max(0.55, shown.particleSize);
      // A streak is how far a grain moves while the eye looks, so in the stillness of a moment,
      // when everything barely moves, the streaks shorten to points.
      const stretch =
        1 + Math.min(TRAIL_MAX_STRETCH, ((speed * m.speed) / TRAIL_SPEED_REF) * trail * stretchScale);

      sprite.rotation = Math.atan2(vy, vx);
      sprite.scaleX = s * stretch;
      sprite.scaleY = s;
      // Spreading the same dot over more pixels should not also make it brighter. Full
      // energy conservation (alpha / stretch) makes the fast ones vanish, which is the
      // opposite of the point, so this splits the difference.
      sprite.alpha = alpha / Math.sqrt(stretch);
      frontUsed = promote(sprite, frontUsed, crossing);
    }

    // Anything not claimed this frame is parked.
    for (let i = frontUsed; i < frontSprites.length; i++) {
      const spare = frontSprites[i];
      if (spare) spare.alpha = 0;
    }

    // A change of body starts a crossfade. The sprite path also swaps textures here, since
    // the blend mode itself changes between solid and luminous kinds and cannot be eased.
    if (rates.body !== shownBody) {
      if (!bodies) {
        corePrevious.texture = core.texture;
        corePrevious.blendMode = core.blendMode;
        corePrevious.tint = core.tint;
        core.texture = textures.body[rates.body];
        core.blendMode = LUMINOUS.has(rates.body) ? 'add' : 'normal';
      }
      previousBody = shownBody;
      shownBody = rates.body;
      bodyBlend = 0;
      previousTint = coreTint;
      previousRadius = geo.coreRadius;
    }
    // Slow: a promotion is something you watch happen, not a palette swap. First Light is
    // quicker, because the old body has already gone out in the dark before the new one comes.
    // Reduced motion has no moments, so a body becoming a hole, or leaving one, is a dissolve.
    const holeChange = rates.reducedMotion && (shownBody === 'hole' || previousBody === 'hole');
    bodyBlend = Math.min(1, bodyBlend + dt * (holeChange ? 1 / STILL_DISSOLVE : BODY_BLEND_RATE * m.blendRate));

    // The swallow: a planet keeps its size and colour, whole, under an envelope that gathers
    // round it at the gas giant's growing size, and is only gone once the envelope is closed.
    const swallowing = m.envelope !== null && previousBody === 'world' && shownBody === 'gas';
    if (swallowing && (m.envelope as number) >= 1) bodyBlend = 1;

    if (rates.grain !== shownGrain) {
      shownGrain = rates.grain;
      field.blendMode = GRAIN_BLEND[shownGrain];
      fieldFront.blendMode = GRAIN_BLEND[shownGrain];
      for (let i = 0; i < sprites.length; i++) {
        const sprite = sprites[i];
        if (sprite) sprite.texture = grainTexture(shownGrain, i);
      }
      for (let i = 0; i < frontSprites.length; i++) {
        const sprite = frontSprites[i];
        if (sprite) sprite.texture = grainTexture(shownGrain, i);
      }
    }

    const luminous = LUMINOUS.has(shownBody);

    // Core: sized by progress and nothing else. A planet does not change size, so only what
    // shines breathes — a star's very slow, very slight pulse — and nothing reacts to a hit.
    const breath = rates.reducedMotion || !luminous ? 0 : Math.sin(time * 0.6) * 0.012;
    // Out in the system view the star is a point of light among its planets: the same star,
    // drawn from much further back. Everything sized from the core shrinks with it.
    systemLevel = rates.reducedMotion
      ? systemOpen
        ? 1
        : 0
      : systemLevel + ((systemOpen ? 1 : 0) - systemLevel) * (1 - Math.exp(-1.3 * wallDt));
    if (!rates.reducedMotion) systemTime += wallDt;
    const pulled = systemLevel * systemLevel * (3 - 2 * systemLevel);
    const starInView = Math.min(26, Math.max(12, Math.min(app.screen.width, app.screen.height) * 0.028));
    systemStarRadius = starInView;
    const coreScale = lerp((reach / 64) * (1 + breath), starInView / 120, pulled);
    // And the field fades into the disc it is, while the planets come in. Faded out, it is
    // not drawn at all: thousands of particles at no alpha still cost what they cost.
    // And while the far future is watched, what falls into the hole is not what is watched.
    const inField = (1 - pulled) * (1 - futureDim) * (1 - galaxyIn);
    for (const layer of fieldLayers) {
      layer.alpha = inField;
      layer.visible = inField > 0.002;
    }

    // Slightly inside the body's own edge, so the disc never shows as a black rim outside an
    // antialiased silhouette. A mote has no surface to hide behind, and a body mid-crossfade
    // is only half there, so the hole fades with it.
    // A hole draws its own shadow, opaque, so it needs none.
    const solid = shownBody !== 'mote' && shownBody !== 'hole';
    occluder.visible = solid && presence > 0.01;
    if (solid) {
      // What blocks the field behind a gathering envelope is the planet, and as much of the gas
      // as has thickened: the rest is still something you see through.
      const blocking = swallowing
        ? lerp((previousRadius / 64) * 120, coreScale * 120, m.envelope as number)
        : coreScale * 120;
      occluder.scale.set((blocking * 0.96) / OCCLUDER_RADIUS);
      // A neutron star going out at First Dark takes its dark round with it: what is left of it is
      // the lens's shadow, the size of the star itself.
      occluder.alpha = (previousBody === 'mote' ? bodyBlend : 1) * presence * (moment?.kind === 'collapse' ? m.bodyLevel : 1);
    }
    // And once its shadow has grown, in the dark, that is what hides what is behind it, before
    // there is a hole to draw: the black disc the sky comes back bent round.
    if (m.shadow !== null && m.shadow > 0 && shownBody !== 'hole') {
      occluder.visible = presence > 0.01;
      occluder.scale.set((lerp(coreScale * 120 * REMNANT_SHADOW, holePx, m.shadow) * 0.98) / OCCLUDER_RADIUS);
      occluder.alpha = presence * (1 - m.dim);
    }

    // The sprite bodies fill 94% of a 256px texture, so their drawn radius is 120 * scale.
    // The shader bodies inherit that number so the ladder keeps one sense of size.
    const radius = coreScale * 120;
    // What lights something in the plane is what lights the rocks: the core once it is a star,
    // the distant sun before, and at First Light whichever side of the front it is on.
    const lightAt = (planeRadius: number): number =>
      m.frontLights
        ? frontRadius < 0
          ? 0
          : Math.max(0, Math.min(1, (frontRadius - planeRadius) / FRONT_SOFT + 0.5))
        : coreLight;

    if (bodies) {
      // First Light's light front blows the rings outward and away as it crosses them.
      const disperse = m.frontLights && m.front !== null ? m.front : 0;
      const body: Omit<BodyState, 'alpha'> = {
        radius,
        tint: coreTint,
        // And a star flaring as it swallows a wanderer.
        flash: warmth * 0.35 + m.bodyGlow + sights.glow(),
        time: rates.reducedMotion ? 0 : time,
        sea,
        arid,
        ringShade: ringLevel * (1 - disperse),
        ringSquash: squash,
      };

      // Rounded Off is drawn on the rock and the world both: the rock starts to glow while it is
      // still the body and pulls itself round after the turn, and the protoplanet it dissolves
      // into is still glowing, and cools.
      // Whatever has struck it lately, on the spots of its surface where it struck.
      const marked = (kind: BodyKind): Partial<BodyState> => {
        const scars = sights.scarsOn(kind);
        return scars ? { scars } : {};
      };
      // A neutron star's beams and its going out; a hole's disc, its rings and its ringdown. A hole is
      // drawn at its shadow's size, whatever it is dissolving from, so the lens's shadow and its own
      // are always the same.
      const holeState: Partial<BodyState> = {
        radius: holePx,
        // Nothing that falls into a hole lands, so nothing flashes on it either. What would brighten
        // another body brightens a hole's disc instead, smoothly: more falling in is more light.
        flash: 0,
        level: Math.min(1, discLevel + sights.glow()),
        holeClass,
        sense: holeSense,
        squash,
        lit: m.disc,
        ring: m.ring,
        strain: m.strain,
      };
      const remnantState: Partial<BodyState> = { spin: rates.reducedMotion ? 0 : beamPhase, redden: m.redden };
      const shaped = (kind: BodyKind): Partial<BodyState> => ({
        ...(kind === 'rock' ? { round: m.round, heat: m.heat } : kind === 'world' ? { heat: m.heat } : {}),
        ...(kind === 'hole' ? holeState : kind === 'remnant' ? remnantState : {}),
        ...marked(kind),
      });
      // A change of class spreads across the star; at rest it has finished spreading.
      const swept: Partial<BodyState> = m.sweep !== null && shownBody === 'star' ? { sweep: m.sweep, from: sweepFrom } : {};

      // Both sides of a promotion are on screen together while it happens, with the new one
      // in front so the old one dissolves out from under it.
      bodies.begin();
      if (presence > 0.01) {
        if (swallowing) {
          const planet = (previousRadius / 64) * 120;
          if ((m.envelope as number) < 1) {
            bodies.show(previousBody, { ...body, ...marked(previousBody), radius: planet, tint: previousTint, alpha: presence }, 0);
          }
          bodies.show(
            shownBody,
            {
              ...body,
              ...marked(shownBody),
              envelope: m.envelope as number,
              inner: Math.min(1, planet / radius),
              alpha: presence * m.bodyLevel,
            },
            1,
          );
        } else {
          if (previousBody !== shownBody && bodyBlend < 1) {
            // Two solid bodies at half strength each let the sky show through both. Once the
            // rock has pulled itself round it is the same shape as the protoplanet, so it stays
            // whole underneath while the protoplanet comes in over it.
            const under = m.round >= 1 ? 1 : 1 - bodyBlend;
            bodies.show(
              previousBody,
              { ...body, ...shaped(previousBody), tint: previousTint, alpha: under * presence * m.previousLevel },
              0,
            );
          }
          bodies.show(shownBody, { ...body, ...shaped(shownBody), ...swept, alpha: bodyBlend * presence * m.bodyLevel }, 1);
        }
      }
      bodies.end();

      system?.frame(dt, {
        centreX: geo.centreX,
        centreY: geo.centreY,
        radius,
        zoom,
        squash,
        time,
        moons: rates.moons,
        rings: ringLevel,
        disperse,
        tint: coreTint,
        lightAt,
        presence,
        reducedMotion: rates.reducedMotion,
      });

      core.alpha = 0;
      corePrevious.alpha = 0;
    } else {
      core.scale.set(coreScale);
      corePrevious.scale.set(coreScale);

      // Solid bodies keep their own colour. Washing a quarter of white through everything is
      // what made rock look like fog; only a luminous body should be near-white at rest.
      core.tint = luminous
        ? mixColour(coreTint, 0xffffff, 0.3 + warmth * 0.15)
        : mixColour(coreTint, 0xffffff, warmth * 0.08);
      core.alpha = (luminous ? 0.85 + warmth * 0.1 : bodyBlend) * presence * m.bodyLevel;
      corePrevious.alpha = (1 - bodyBlend) * presence * m.previousLevel;
    }

    // The halo is light, so it belongs to bodies that emit it. A rock gets a hint of dust.
    // The shader bodies draw their own atmosphere and corona, so this is only the far-field
    // bloom for them, and most of it would be a second glow on top of a better one.
    const bloom = bodies ? 0.4 : 1;
    halo.scale.set(coreScale * (luminous ? 1.7 : 1.1));
    // A hole gives no glow of its own: everything it shows is the disc and the bending.
    halo.alpha =
      (luminous ? 0.16 + warmth * 0.08 + shown.scale * 0.12 : shownBody === 'hole' ? 0 : 0.05 + warmth * 0.05) *
      bloom *
      presence *
      m.bodyLevel;
    halo.tint = particleTint;

    // Stepped back to the galaxy from a world, the world is one planet of one of the stars on its
    // arms, far too small to see: it goes as the galaxy comes, and its star's mark says where it
    // is. A hole stays, drawn in to the point at the galaxy's heart.
    const fromWorld = (shownBody === 'hole' ? 1 : 1 - galaxyIn) * edgeLeft;
    if (bodies) bodies.view.alpha = fromWorld;
    occluder.alpha *= fromWorld;
    halo.alpha *= fromWorld;

    bend(m, radius, holePx, wallDt);

    // From the Quasar class on, while it is fed, the jets; at rest only their ghost.
    const quasar = Math.max(0, Math.min(1, (holeClass - 4.85) / 0.3));
    jets.frame({
      centreX: geo.centreX,
      centreY: geo.centreY,
      shadow: holePx,
      level:
        shownBody === 'hole'
          ? quasar * quasar * (3 - 2 * quasar) * (0.3 + 0.7 * discLevel) * presence * (1 - m.dim) * inField
          : 0,
      time,
      height: app.screen.height,
      reducedMotion: rates.reducedMotion,
    });

    drawMoment(m, frontRadius, squash);

    systemView?.frame({
      centreX: geo.centreX,
      centreY: geo.centreY,
      width: app.screen.width,
      height: app.screen.height,
      squash,
      level: systemLevel,
      time: systemTime,
      dt: wallDt,
      reducedMotion: rates.reducedMotion,
      starRadius: coreScale * 120,
    });

    if (galaxyView) {
      galaxyView.frame({
        centreX: geo.centreX,
        centreY: geo.centreY,
        width: app.screen.width,
        height: app.screen.height,
        squash,
        level: galaxyLevel,
        time: galaxyTime,
        dt: wallDt,
        reducedMotion: rates.reducedMotion,
        holeRadius: holePx,
        away,
        fade: edgeLeft,
      });
    }
    if (edgeView && galaxyFit) {
      edgeView.frame({
        t: edgeT,
        centreX: geo.centreX,
        centreY: geo.centreY,
        width: app.screen.width,
        height: app.screen.height,
        camera: galaxyFit,
        dt: wallDt,
        reducedMotion: rates.reducedMotion,
      });
    }

    if (futureShow) {
      futureView.frame({
        t: futureT,
        centreX: geo.centreX,
        centreY: geo.centreY,
        width: app.screen.width,
        height: app.screen.height,
        holeRadius: holeRadius(holeScale),
        reducedMotion: rates.reducedMotion,
        // Turning on from where the sky is, so nothing jumps as it begins, and the stars come
        // back exactly where the sky draws them as it ends.
        skyAngle: rates.reducedMotion ? 0 : sky.view.rotation,
        // Clear of the line at the top and the caption at the bottom.
        clearTop: 120,
        clearBottom: Math.min(220, app.screen.height * 0.3),
      });
    }

    sightFrame = {
      centreX: geo.centreX,
      centreY: geo.centreY,
      width: app.screen.width,
      height: app.screen.height,
      radius,
      viewRadius: geo.viewRadius,
      squash,
      tint: coreTint,
      lightAt,
      dim: m.dim,
      presence,
      star: shownBody === 'star',
      body: shownBody,
      bodyTime: rates.reducedMotion ? 0 : time,
      gm: tuning.gravity,
    };
    sights.frame(fieldDt, sightFrame);
    // A wanderer's own pull on the dust it passes through.
    const wake = sights.wake();
    if (wake) pool.pull(geo.centreX + wake.x, geo.centreY + wake.y, wake.gm, wake.reach, wake.catchRadius, fieldDt);

    if (release.running) {
      // On the wall clock, capped, as a moment is: letting a star go takes the same ten seconds
      // however slowly the frames come, as the game's own timer for it already does.
      release.frame(
        wallDt,
        { x: geo.centreX, y: geo.centreY },
        Math.min(app.screen.width, app.screen.height) / 2,
        releasingStar === null ? null : sky.screenPositionOf(releasingStar),
        () => {
          const arrived = releasingStar;
          releasingStar = null;
          if (arrived === null) sky.hold(null);
          else sky.welcome(arrived);
          options.onArrive?.();
        },
      );
    }

    for (const ring of rings) {
      if (ring.life <= 0) continue;
      ring.life -= dt * 1.6;
      if (ring.life <= 0) {
        ring.gfx.visible = false;
        continue;
      }
      const t = 1 - ring.life;
      ring.gfx.scale.set(0.2 + t * 2.6);
      ring.gfx.alpha = ring.life * 0.7;
    }
  }

  /** How hard a body bends the sky, and the radius of its shadow in pixels; none for most. */
  function lensOf(kind: BodyKind, radius: number, holePx: number): { strength: number; shadow: number; on: number } {
    const strength = (k: number): number => options.lensStrength ?? k;
    if (kind === 'hole') return { strength: strength(FULL_LENS), shadow: holePx, on: 1 };
    if (kind === 'remnant') return { strength: strength(WEAK_LENS), shadow: radius * REMNANT_SHADOW, on: 1 };
    return { strength: 0, shadow: 0, on: 0 };
  }

  /**
   * The lens, for this frame: on round a hole or a neutron star, easing between them with the
   * bodies as they dissolve, and as First Dark asks while it runs. The sky and the cloud are drawn
   * into its texture again when something in them has changed, and otherwise about once a second.
   */
  function bend(m: typeof QUIET, radius: number, holePx: number, wallDt: number): void {
    if (!lens) return;
    const from = lensOf(previousBody, radius, holePx);
    const to = lensOf(shownBody, radius, holePx);
    const b = previousBody === shownBody ? 1 : bodyBlend;
    let strength = lerp(from.strength, to.strength, b);
    let shadow = from.on > 0 && to.on > 0 ? lerp(from.shadow, to.shadow, b) : to.on > 0 ? to.shadow : from.shadow;
    let dark = lerp(from.on, to.on, b);
    if (m.lens !== null) strength = m.lens;
    if (m.shadow !== null) {
      shadow = lerp(lensOf('remnant', radius, holePx).shadow, holePx, m.shadow);
      // The shadow goes dark with everything else, and comes back with the sky: the dark holds
      // nothing but the ember.
      dark = 1 - m.dim;
    }
    dark *= presence;
    useLens(dark > 0.001);
    if (!lensOn) return;

    // Anything about the sky or the cloud that changed by more than a shade: a dim, the cloud
    // thinning, the view stepping back. The cloud's size counts only while there is a cloud to see.
    const skyAlpha = sky.view.alpha;
    const cloudAlpha = nebula.alpha;
    const size = cloudAlpha > 0.002 ? nebula.scale.x : drawnBackdrop.size;
    const changed =
      Math.abs(skyAlpha - drawnBackdrop.sky) > 0.002 ||
      Math.abs(cloudAlpha - drawnBackdrop.cloud) > 0.002 ||
      Math.abs(size - drawnBackdrop.size) > Math.abs(size) * 0.01;
    if (changed) {
      drawnBackdrop.sky = skyAlpha;
      drawnBackdrop.cloud = cloudAlpha;
      drawnBackdrop.size = size;
    }
    // A body fading takes its bending with it; First Dark sets its own, from weak to full.
    const bent = m.lens !== null ? strength * presence : strength * dark;
    lens.frame(
      { centreX: geo.centreX, centreY: geo.centreY, shadow, strength: bent, dark, strain: m.strain },
      sky.busy || changed,
      rates.reducedMotion,
      wallDt,
    );
  }

  /** The visible parts of a moment: its wave or front, and First Light's spark and flash. */
  function drawMoment(m: typeof QUIET, frontRadius: number, squash: number): void {
    const kind = moment?.kind;

    wave.visible = m.front !== null && m.frontAlpha > 0.004;
    if (wave.visible) {
      const strength = kind === 'ignition' ? 0.55 : kind === 'brief' ? 0.2 : 0.32;
      wave.position.set(geo.centreX, geo.centreY);
      wave.scale.set(frontRadius / RING_RADIUS, (frontRadius * squash) / RING_RADIUS);
      wave.tint = momentColour;
      wave.alpha = strength * m.frontAlpha;
    }

    // The light behind First Light's front: the whole disc it has crossed, brightest nearest
    // the star and fading as it spreads.
    flood.visible = m.frontLights && m.front !== null && m.frontAlpha > 0.004;
    if (flood.visible) {
      flood.position.set(geo.centreX, geo.centreY);
      const r = (frontRadius * 1.6) / 128;
      flood.scale.set(r, r * squash);
      flood.tint = momentColour;
      flood.alpha = 0.6 * m.frontAlpha;
    }

    // The pinpoint: small, and not quite steady.
    spark.visible = m.spark > 0.003;
    if (spark.visible) {
      const flicker = 1 + 0.12 * Math.sin(clock * 7.3) * Math.sin(clock * 2.9);
      spark.position.set(geo.centreX, geo.centreY);
      spark.scale.set((0.2 + 0.25 * m.spark) * flicker);
      spark.tint = 0xfff1dc;
      spark.alpha = Math.min(1, m.spark * 1.2);
    }

    // The catch: the whole centre goes white and the light spreads as it fades.
    flare.visible = m.flare > 0.003;
    if (flare.visible) {
      flare.position.set(geo.centreX, geo.centreY);
      flare.scale.set((geo.coreRadius * (7 + 6 * (1 - m.flare))) / 128);
      flare.tint = mixColour(momentColour, 0xffffff, 0.6);
      flare.alpha = Math.min(1, 1.4 * m.flare);
    }
  }

  let lastFrameAt = performance.now();
  app.ticker.add(() => {
    // Clamp: a backgrounded tab returns one enormous delta, and the field should come back where
    // it was rather than leap. Measured from the real clock, as a moment's step is, since the
    // ticker caps its own step at a tenth of a second.
    const now = performance.now();
    const wall = Math.max(0, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    frame(Math.min(wall, FIELD_STEP_CAP), Math.min(wall, MOMENT_STEP_CAP));
  });

  return {
    hasSystem: systemView !== null,
    hasLens: lens !== null,

    setRates(next: FieldRates): void {
      const budgetChanged = next.budget !== rates.budget;
      const motionChanged = next.reducedMotion !== rates.reducedMotion;
      if (next.systemSeed !== rates.systemSeed) system?.setSeed(next.systemSeed);
      // The game shows the new body by its own clock; the wave leaves when it does.
      if (moment && (next.body !== rates.body || next.coreColour !== rates.coreColour)) moment.turnNow();
      if (next.reducedMotion) {
        moment = null;
        sights.clear();
      }
      rates = next;
      if (budgetChanged) rebuildPool(next.budget);
      if (motionChanged) layout();
    },

    setSky(stars: SkyStar[]): void {
      sky.setStars(stars);
      lens?.invalidate();
    },

    setCloud(cloud: { seed: number; hue: number } | null): void {
      if (!cloud) {
        nebulaTarget = 0;
        return;
      }
      if (cloud.seed !== nebulaSeed) {
        nebulaSeed = cloud.seed;
        const previous = nebula.texture;
        nebula.texture = makeNebula(cloud.seed);
        if (previous !== Texture.WHITE) previous.destroy(true);
      }
      nebula.tint = hueColour(cloud.hue);
      // Faint on purpose: the cloud is the setting, not the subject.
      nebulaTarget = 0.42;
      lens?.invalidate();
    },

    release(spec: ReleaseSpec): void {
      // Whatever moment the field was in belonged to the star that is leaving.
      moment = null;
      if (rates.reducedMotion) {
        sky.hold(null);
        return;
      }
      releasingStar = spec.starId;
      sky.hold(spec.starId);
      lens?.invalidate();
      release.start(spec, geo.coreRadius);
      // A supernova does not fade: the star is gone under the flash, all at once.
      if (spec.fate === 'supernova') presence = 0;
      // What the star threw off pushes the field outwards: gently for a shell of gas, hard for
      // a supernova. The particles already falling are the last of the cloud.
      pool.kick(geo, spec.fate === 'supernova' ? -360 : spec.fate === 'nebula' ? -90 : 0);
      pulseStrength = 1;
    },

    promote(spec: { kind: MomentKind; colour: number; to?: BodyKind }): void {
      if (rates.reducedMotion) return;
      moment = new Moment(spec.kind, spec.to ? signatureFor(shownBody, spec.to) : null);
      momentColour = spec.colour;
    },

    sight(kind: SightKind, seed: number): boolean {
      const seen = (): void => options.onSight?.(kind);
      if (kind === 'nova') return sky.nova(seed, seen);
      if (kind === 'merger') return sky.merger(seed, seen);
      // Heard rather than seen, so it comes with reduced motion too, as only a sound.
      if (kind === 'heard') return sights.heard(sightFrame, seed, seen, rates.reducedMotion);
      // The rest are motion, and reduced motion leaves them out.
      if (rates.reducedMotion || !sightFrame) return false;
      return sights.start(kind, sightFrame, seed, seen);
    },

    setGalaxy(open: boolean, stars: GalaxyStar[], shape?: GalaxyShape, life?: GalaxyLife | null): void {
      galaxyOpen = open && galaxyView !== null;
      const key = stars
        .map((star) => `${star.id}:${star.r.toFixed(4)}:${star.theta.toFixed(4)}:${star.reachedAt ?? ''}:${star.made ?? ''}`)
        .join('|');
      if (galaxyView && key !== galaxyKey) {
        galaxyKey = key;
        galaxyView.setStars(stars, shape);
      }
      galaxyView?.setLife(life ?? null);
    },

    hasGalaxy: galaxyView !== null,

    setEdge(open: boolean): void {
      edgeOpen = open && edgeView !== null;
    },

    hasEdge: edgeView !== null,

    setFuture(show: FutureShow | null, stars: FutureViewStar[]): void {
      futureShow = show;
      futureT = 0;
      if (show) futureView.setShow(show, stars);
      futureView.view.visible = show !== null;
      // The show draws your stars itself, where the sky has them; the sky's own wait under it.
      sky.setMine(show ? 0 : 1);
    },

    futureAt(t: number): void {
      futureT = Math.max(0, t);
    },

    setSystem(open: boolean, planets: Planet[]): void {
      systemOpen = open && systemView !== null && planets.length > 0;
      // A star let go while the view is out has no planets any more, but the ones it had stay
      // to fade with the view as it comes back in, rather than vanishing before it has.
      if (planets.length === 0) return;
      const key = planets.map((p) => `${p.kind}${p.orbit.toFixed(4)}${p.seed.toFixed(3)}`).join('|');
      if (key !== planetsKey) {
        planetsKey = key;
        systemView?.setPlanets(planets);
      }
    },

    destroy(): void {
      systemView?.destroy();
      futureView.destroy();
      jets.destroy();
      galaxyView?.destroy();
      edgeView?.destroy();
      lens?.destroy();
      resizeObserver.disconnect();
      app.stage.off('pointertap', onTap);
      app.destroy(true, { children: true });
    },
  };
}
