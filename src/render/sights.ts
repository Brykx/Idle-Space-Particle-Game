import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { quadMesh, setRgb, type QuadMesh } from './impostor';
import { SPIN, WANDERER_FRAGMENT, viewToBody, type StruckKind } from './shading';
import { RING_RADIUS } from './nebula';
import { barker, barkerTime, hyperbolicAnomaly } from './paths';
import type { BodyKind } from '../sim/stages';
import { VIEW_LIGHT, WORLD_SEED, bodyToView, coastLevel, dot, landAt, viewToBodyAt, type Vec3 } from './lifeSites';

/**
 * Rare sights, as the field draws them: a comet swinging round the body and away, a meteor
 * stream crossing the field, a flare thrown off a star's limb, a planet with no star passing
 * through (and, once in a long while, falling into the star), and something striking the body
 * hard enough to scar it. The nova and the distant merger belong to the sky behind everything
 * and are drawn there.
 *
 * None of them is a picture laid over the field. Each is in the field's own space, moving on
 * its own clock, so a moment's stillness holds them still too, a body passes in front of them,
 * and the light that lights the rocks decides which way a comet's tails point.
 *
 * A sight says when it has been seen — when there is enough of it on screen that whoever is
 * looking could not miss it — and the game takes that as the time to name it and write it
 * down. One that never got that far was never seen.
 */

export type FieldSight =
  | 'comet'
  | 'meteors'
  | 'flare'
  | 'wanderer'
  | 'swallowed'
  | 'impact'
  | 'torn'
  | 'bloom'
  | 'milkySea'
  | 'aurora'
  | 'lightning'
  | 'launch';

/** The living world's own sights that hold still, which reduced motion keeps. */
export const STILL_SIGHTS: ReadonlySet<FieldSight> = new Set(['bloom', 'milkySea', 'aurora']);

export interface SightTextures {
  /** A point with soft wings, 256 pixels across. */
  glare: Texture;
  /** Brightest at its head, on the left, fading and widening to the right. 256 by 64. */
  tail: Texture;
  /** Brightest at its head, on the left, fading and narrowing to the right. 256 by 16. */
  streak: Texture;
  /** Loops of gas rooted along the bottom edge, the outer about 200 pixels wide. 256 by 128. */
  arc: Texture;
  /** A thin ring of light, `RING_RADIUS` pixels out. */
  ring: Texture;
}

export interface SightFrame {
  centreX: number;
  centreY: number;
  /** The screen. */
  width: number;
  height: number;
  /** The body's radius on screen. */
  radius: number;
  /** Half the screen's diagonal, a little over: the field's reach. */
  viewRadius: number;
  /** How flattened the plane is on screen: 1 face-on. */
  squash: number;
  /** The body's colour. */
  tint: number;
  /** What lights something this far out in the plane, in pixels: 0 the distant sun, 1 the core. */
  lightAt: (planeRadius: number) => number;
  /** 0..1, how far a moment has dimmed the field. */
  dim: number;
  /** 0..1, how much of a body there is. */
  presence: number;
  /** Whether the body is a star: the only thing with a limb to throw gas from. */
  star: boolean;
  /** What the body is, and the clock its surface turns by, which a scar has to turn with. */
  body: BodyKind;
  bodyTime: number;
  /** The field's gravity, GM in px³/s², which a wanderer's own pull is a small part of. */
  gm: number;
  /**
   * A world with life on it, when that is the body: which way its ground has turned, how fast
   * it is turning, in radians a second, and its coasts (`landFor` and its sea level).
   */
  living: { angle: number; spin: number; land: number; sea: number } | null;
  /** Reduced motion: a sight that holds still is drawn still. */
  still: boolean;
}

/** A passing mass for the field's particles to feel, in plane pixels from the centre. */
export interface Wake {
  x: number;
  y: number;
  gm: number;
  reach: number;
  catchRadius: number;
}

export interface SightsLayer {
  /** Behind the body. */
  back: Container;
  /** In front of it. */
  front: Container;
  /**
   * Begin one. False, and nothing happens, if it cannot be shown now: one is already showing,
   * there is no body for it, or there is no star for a flare. `onSeen` is called once, when
   * enough of it is on screen to have been seen.
   */
  start(kind: FieldSight, f: SightFrame, seed: number, onSeen: () => void): boolean;
  /**
   * Two black holes becoming one, far off: nothing to see but a ripple through space, which the
   * chirp the game plays with it is the point of. With reduced motion, not even the ripple.
   */
  heard(f: SightFrame | null, seed: number, onSeen: () => void, reducedMotion: boolean): boolean;
  /** Stop whatever is showing, at once: reduced motion has been turned on. */
  clear(): void;
  frame(dt: number, f: SightFrame): void;
  /** What the field's particles should feel this frame: a wanderer passing, or nothing. */
  wake(): Wake | null;
  /** The impacts on a body, four numbers each as its shader reads them; null for none. */
  scarsOn(body: BodyKind): Float32Array | null;
  /** Light the body gives off besides its own: a star flaring as it swallows a planet. */
  glow(): number;
  /**
   * What is happening on the surface of a living world, as its shader reads it: which (1 a
   * bloom, 2 a milky sea, 3 an aurora, 4 lightning), where in body space, how strong, and how
   * many seconds it has been going. Null for nothing.
   */
  worldSight(): Float32Array | null;
  destroy(): void;
}

/** The direction of the distant sun, in view space, as in the shaders: up and to the left. */
const SUN: [number, number, number] = [-0.52, -0.58, 0.63];

/** Seconds a comet is on screen, from the edge, round the body, and off again. */
const COMET_SECONDS = 48;
/** Seconds a meteor stream lasts, from its first streak to its last. */
const STREAM_SECONDS = 13;
/** Seconds a flare takes, from the first loop rising to the last of it fading. */
const FLARE_SECONDS = 11;

const COMET_HEAD = 0xeaf4ff;
const COMET_DUST = 0xfff0d8;
const COMET_ION = 0x8cc4ff;
const METEOR = 0xfff4e6;
/** The colour of hot hydrogen, which a flare takes on over its star's own. */
const PROMINENCE = 0xff8f80;

/** Mulberry32: a sight is drawn from its seed, so a gallery preview is the same every time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixColour(a: number, b: number, t: number): number {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

// --- the comet ------------------------------------------------------------------------
//
// A parabola with the body at its focus, timed by Barker's equation, so it does what a comet
// does: drifts in slowly from the edge, whips round the body, and drifts out again, faster the
// closer it is. Its tails grow as it nears the light and point away from it: away from the core
// round a star, away from the distant sun round anything darker.

interface Comet {
  kind: 'comet';
  t: number;
  /** Perihelion distance, in pixels of the plane. */
  q: number;
  /** The direction of perihelion in the plane, and which way round it goes. */
  cos: number;
  sin: number;
  sense: number;
  /** Barker's time scale, and the comet's Barker time at entry. */
  t0: number;
  from: number;
  /** How active it is, 0..1, which lags the distance a little: a comet is brightest just after. */
  activity: number;
  /** Where its tails point on screen, eased so a change of light swings them round. */
  tailX: number;
  tailY: number;
  seen: boolean;
  onSeen: () => void;
}

/** Where a comet is in the plane at D, and which way it is going there. */
function cometAt(c: Pick<Comet, 'q' | 'cos' | 'sin' | 'sense'>, d: number): { x: number; y: number; vx: number; vy: number } {
  const px = c.q * (1 - d * d);
  const py = 2 * c.q * d * c.sense;
  const vx = -2 * c.q * d;
  const vy = 2 * c.q * c.sense;
  return {
    x: px * c.cos - py * c.sin,
    y: px * c.sin + py * c.cos,
    vx: vx * c.cos - vy * c.sin,
    vy: vx * c.sin + vy * c.cos,
  };
}

// --- the meteor stream ------------------------------------------------------------------
//
// Dozens of streaks over a few seconds, all from one direction. Each starts wherever it starts,
// but every one of them points back to the same place off the edge of the screen, the radiant,
// which is what makes a shower read as one thing rather than as noise.

interface Meteor {
  at: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  life: number;
  bright: number;
  front: boolean;
}

interface Stream {
  kind: 'meteors';
  t: number;
  meteors: Meteor[];
  colour: number;
  seen: boolean;
  onSeen: () => void;
}

// --- the flare --------------------------------------------------------------------------
//
// A prominence: a loop of the star's gas, rooted at both ends on the limb, rising slowly and
// then faster as it erupts, spreading as it lifts away and fading into the dark.

interface Flare {
  kind: 'flare';
  t: number;
  angle: number;
  /** How far it leans off the vertical: no prominence stands quite straight. */
  lean: number;
  size: number;
  seen: boolean;
  onSeen: () => void;
}

// --- the wanderer ------------------------------------------------------------------------
//
// A planet with no star of its own. It comes in on a hyperbola, which is what an unbound path
// round a mass is: bent less than a comet's parabola, so it swings past rather than round, and
// it is on its way out again. Timed by Kepler's equation for a hyperbola. It is lit as the
// moons are, and it has gravity of its own, so the dust swerves after it and some lands on it.
// Once in a long while one comes in too close to a star, and does not come out.

/** Seconds a wanderer is on screen, edge to edge; and the approach of one that falls in. */
const WANDERER_SECONDS = 60;
const SWALLOWED_SECONDS = 40;
/** Cold, with nothing to warm them: grey-blue, ice, slate, a little violet. */
const WANDERER_TINTS = [0x8ea3c4, 0xa9c4d6, 0x8b98a8, 0xa49cc0];

interface Wanderer {
  kind: 'wanderer' | 'swallowed';
  t: number;
  /** The hyperbola: eccentricity, semi-major axis, the direction of its nearest point, and sense. */
  e: number;
  a: number;
  cos: number;
  sin: number;
  sense: number;
  /** Mean motion, radians of mean anomaly a second, and the mean anomaly at entry. */
  n: number;
  from: number;
  /** Seconds until it leaves, or reaches the star's surface. */
  duration: number;
  /** Its radius on screen, in pixels. */
  size: number;
  tint: number;
  seed: number;
  /** When it fell into the star, on its own clock, and where; -1 while it has not. */
  fell: number;
  fellX: number;
  fellY: number;
  seen: boolean;
  onSeen: () => void;
}

/** Where a wanderer is in the plane at hyperbolic anomaly H, how far out, and which way it goes. */
function wandererAt(
  w: Pick<Wanderer, 'e' | 'a' | 'cos' | 'sin' | 'sense'>,
  h: number,
): { x: number; y: number; r: number; vx: number; vy: number } {
  const b = w.a * Math.sqrt(w.e * w.e - 1);
  const px = w.a * (w.e - Math.cosh(h));
  const py = b * Math.sinh(h) * w.sense;
  const vx = -w.a * Math.sinh(h);
  const vy = b * Math.cosh(h) * w.sense;
  return {
    x: px * w.cos - py * w.sin,
    y: px * w.sin + py * w.cos,
    r: w.a * (w.e * Math.cosh(h) - 1),
    vx: vx * w.cos - vy * w.sin,
    vy: vx * w.sin + vy * w.cos,
  };
}

// --- the impact ---------------------------------------------------------------------------
//
// Something large enough to leave a mark. It comes in fast from the edge of the screen and
// strikes the face turned towards you: a flash, a spray of ejecta arcing out and falling back,
// and a scar that stays on that spot of the surface and turns with it. Rock gets a crater that
// glows and cools; the cloud deck of a giant or a brown dwarf takes a string of fragments, one
// after another into the same point of the sky, and because the planet turns between them
// they leave a line of dark stains along one latitude — as a broken comet did to Jupiter.

/** Seconds a fragment is in view before it strikes, and between the fragments of a string. */
const APPROACH = 2.4;
const FRAGMENT_GAP = 2.3;
/** How long a scar lasts, and how many the shaders can carry. */
const SCAR_SECONDS = 170;
const MAX_SCARS = 4;
const EJECTA = 48;

interface Hit {
  /** Seconds after the start that it strikes. */
  at: number;
  struck: boolean;
}

interface Impact {
  kind: 'impact';
  t: number;
  body: StruckKind;
  /** Where it strikes, as a view-space direction from the centre of the body. */
  view: [number, number, number];
  /** Where it comes in from, relative to the point it strikes, in pixels. */
  fromX: number;
  fromY: number;
  hits: Hit[];
  cloud: boolean;
  seen: boolean;
  onSeen: () => void;
}

interface Scar {
  dir: [number, number, number];
  age: number;
  body: BodyKind;
}

interface Ejectum {
  x: number;
  y: number;
  /** Launch velocity, and the way is up from the surface, both on screen. */
  vx: number;
  vy: number;
  upX: number;
  upY: number;
  /** The fall that brings it back down to the surface after `life` seconds. */
  fall: number;
  age: number;
  life: number;
  colour: number;
}

// --- a star torn apart ----------------------------------------------------------------
//
// A star on a parabola that passes too close to the hole. On the way in the tides stretch it
// along its path; at its nearest it comes apart into a stream. The pieces leave with a spread
// of energies: about half are bound and swing back round to fall in, the rest are flung out
// for good. Where the returning stream crosses itself there is a flash, and the disc lights
// and then fades, as t^-5/3, the way the light of every one seen so far has.

/** Seconds from the edge of the screen to the star's nearest pass. */
const TORN_APPROACH = 9;
const TORN_DEBRIS = 72;
/** Seconds the disc takes to fade after the stream falls back: long, and slower and slower. */
const TORN_GLOW = 90;
const TORN_STAR = 0xfff4e0;
const TORN_DEBRIS_COLOUR = 0xffe2c4;

interface Debris {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Bound pieces come back round; the rest leave. */
  bound: boolean;
  /** Seconds since it fell in, or -1 while it is still out there. */
  gone: number;
}

interface Torn {
  kind: 'torn';
  t: number;
  /** The parabola it arrives on, as the comet's. */
  q: number;
  cos: number;
  sin: number;
  sense: number;
  t0: number;
  from: number;
  /** The hole's pull, in the parabola's own units: GM = 2 q^3 / t0^2. */
  gm: number;
  /** Seconds since it came apart, or -1 before. */
  apart: number;
  debris: Debris[];
  /** Seconds since the stream first fell back across itself, or -1 before. */
  returned: number;
  /** Where it did, on screen. */
  crossX: number;
  crossY: number;
  seen: boolean;
  onSeen: () => void;
}

/** Two holes far off, becoming one: the wavefronts of the ripple, and when each was sent. */
interface Heard {
  t: number;
  /** Where the ripple comes from, well off the screen. */
  x: number;
  y: number;
  speed: number;
  still: boolean;
  seen: boolean;
  onSeen: () => void;
}

/** Seconds the chirp takes, which the wavefronts are sent over, closer and closer together. */
const HEARD_CHIRP = 1.6;
const HEARD_FRONTS = 7;

// --- the living world's own --------------------------------------------------------
//
// What satellites see on Earth, now and then. Each but the launch is drawn by the world's own
// shader, on its surface, so it turns with the world: a bloom on the sea in daylight, a milky
// sea and lightning on the night side, and an aurora round the pole tilted away, strong enough
// that its oval comes over the night side's limb. The launch is a point of fire climbing off
// the limb and turning over into orbit.

/**
 * How long each lasts, and how long it takes to come and to go. The world turns under the sea's
 * own and the storm's, so they cross the night side in a quarter of a minute or so whatever
 * their length: those are made to be at its middle halfway through.
 */
const WONDER_SECONDS = { bloom: 70, milkySea: 40, aurora: 56, lightning: 24 } as const;
const WONDER_FADE = { bloom: [10, 12], milkySea: [5, 6], aurora: [8, 10], lightning: [2, 3] } as const;
const WONDER_KIND = { bloom: 1, milkySea: 2, aurora: 3, lightning: 4 } as const;
const LAUNCH_SECONDS = 8;
const LAUNCH = 0xffe0b0;

interface Wonder {
  kind: keyof typeof WONDER_SECONDS;
  t: number;
  duration: number;
  /** Where it is, in body space. */
  dir: Vec3;
  /** Lightning: the stroke now, where and how strong, when it struck, and when the next one will. */
  strokeDir: Vec3;
  strokePower: number;
  strokeAt: number;
  nextStroke: number;
  strokes: number;
  seen: boolean;
  onSeen: () => void;
}

interface Launch {
  kind: 'launch';
  t: number;
  /** Where on the limb it rises from, as an angle on screen, and which way it turns over. */
  angle: number;
  sense: number;
  seen: boolean;
  onSeen: () => void;
}

type Sight = Comet | Stream | Flare | Wanderer | Impact | Torn | Wonder | Launch;

const STREAKS = 16;

/** The direction of the distant sun, normalised, for lighting the wanderer as the moons are lit. */
const SUN_DIR = ((): [number, number, number] => {
  const l = Math.hypot(SUN[0], SUN[1], SUN[2]);
  return [SUN[0] / l, SUN[1] / l, SUN[2] / l];
})();

function normalise(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

const norm3 = (v: Vec3): Vec3 => normalise(v[0], v[1], v[2]);
const cross3 = (a: Vec3, b: Vec3): Vec3 =>
  norm3([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);

export function createSights(textures: SightTextures, options: { shaders: boolean }): SightsLayer {
  const back = new Container();
  const front = new Container();

  const sprite = (texture: Texture, anchorX = 0.5, anchorY = 0.5): Sprite => {
    const s = new Sprite(texture);
    s.anchor.set(anchorX, anchorY);
    s.blendMode = 'add';
    s.visible = false;
    return s;
  };

  // The comet: its head, two dust tails fanned behind it, and the straight ion tail.
  const cometHead = sprite(textures.glare);
  const cometDust = [sprite(textures.tail, 0, 0.5), sprite(textures.tail, 0, 0.5)];
  const cometIon = sprite(textures.tail, 0, 0.5);
  const cometParts = [cometIon, ...cometDust, cometHead];

  // The stream: a streak for each meteor in flight, and a point at the head of the bright ones.
  const streaks = Array.from({ length: STREAKS }, () => ({
    streak: sprite(textures.streak, 0, 0.5),
    head: sprite(textures.glare),
  }));

  // The flare: the loop, and the brightening where it is rooted.
  const loop = sprite(textures.arc, 0.5, 124 / 128);
  const roots = sprite(textures.glare);

  // The wanderer: a planet drawn by its own shader, where there are shaders to draw it, and
  // the flash where one falls into a star.
  const planet: QuadMesh | null = options.shaders
    ? quadMesh(WANDERER_FRAGMENT, 'wanderer', 1.3, 7, { uLightDir: { value: new Float32Array(SUN_DIR), type: 'vec3<f32>' } })
    : null;
  if (planet) {
    planet.mesh.blendMode = 'normal';
    planet.mesh.visible = false;
  }
  const fallFlash = sprite(textures.glare);
  const fallRipple = sprite(textures.ring);

  // The impact: the fragments coming in, the flash where each strikes, and the ejecta.
  const fragments = Array.from({ length: MAX_SCARS }, () => ({
    streak: sprite(textures.streak, 0, 0.5),
    head: sprite(textures.glare),
  }));
  const strikeFlash = sprite(textures.glare);
  // Hot streaks, each drawn along its own path: head first, trailing behind.
  const ejectaSprites = Array.from({ length: EJECTA }, () => sprite(textures.streak, 0, 0.5));
  const ejecta: Ejectum[] = [];

  // The star the hole tears apart, the stream it becomes, and the flash where it falls back.
  const tornStar = sprite(textures.glare);
  const tornDebris = Array.from({ length: TORN_DEBRIS }, () => sprite(textures.streak, 0, 0.5));
  const tornFlash = sprite(textures.glare);
  // The ripple of two holes merging far off: thin circles, redrawn as they pass.
  const ripple = new Graphics();
  ripple.blendMode = 'add';
  let heardState: Heard | null = null;

  for (const part of cometParts) back.addChild(part);
  for (const s of streaks) back.addChild(s.streak, s.head);
  if (planet) back.addChild(planet.mesh);
  front.addChild(roots, loop, fallRipple, fallFlash);
  for (const f of fragments) front.addChild(f.streak, f.head);
  front.addChild(strikeFlash, ...ejectaSprites);
  back.addChild(tornStar, ...tornDebris);
  front.addChild(tornFlash, ripple);

  // A launch: its fire, and the short trail behind it.
  const launchHead = sprite(textures.glare);
  const launchTrail = sprite(textures.streak, 0, 0.5);
  front.addChild(launchTrail, launchHead);
  /** What the world's shader reads for the sight on its surface. */
  const wonderBuffer = new Float32Array(6);

  let sight: Sight | null = null;
  /** The running sight's own random draws, for what it decides as it goes. */
  let sightRandom: () => number = Math.random;
  /** Marks left on the body, which outlast the sight that made them. */
  const scars: Scar[] = [];
  const scarBuffer = new Float32Array(MAX_SCARS * 4);
  let wake: Wake | null = null;
  let glow = 0;
  /** The last strike's flash: where, and how long ago. */
  let flash = { x: 0, y: 0, age: Infinity, size: 0, colour: 0xffffff };

  /** Put a set of sprites behind the body or in front of it. */
  function place(parts: Sprite[], inFront: boolean): void {
    const layer = inFront ? front : back;
    for (const part of parts) if (part.parent !== layer) layer.addChild(part);
  }

  function hideAll(): void {
    for (const part of cometParts) part.visible = false;
    for (const s of streaks) {
      s.streak.visible = false;
      s.head.visible = false;
    }
    loop.visible = false;
    roots.visible = false;
    if (planet) planet.mesh.visible = false;
    fallFlash.visible = false;
    fallRipple.visible = false;
    for (const f of fragments) {
      f.streak.visible = false;
      f.head.visible = false;
    }
    tornStar.visible = false;
    for (const d of tornDebris) d.visible = false;
    tornFlash.visible = false;
    launchHead.visible = false;
    launchTrail.visible = false;
    wake = null;
    glow = 0;
  }

  function startWonder(kind: Wonder['kind'], f: SightFrame, next: () => number, onSeen: () => void): Wonder | null {
    const living = f.living;
    if (!living || f.body !== 'world') return null;
    const duration = WONDER_SECONDS[kind];
    let dir: Vec3 | null = kind === 'aurora' ? [0, 1, 0] : null;
    // Somewhere on the face that will be in view at its middle: in the light for a bloom, in
    // the dark for the rest, and on the open sea for the sea's own.
    const angle = living.angle + living.spin * Math.min(duration / 2, 30);
    for (let i = 0; i < 32 && !dir; i++) {
      const r = Math.sqrt(next()) * 0.42;
      const a = next() * Math.PI * 2;
      const x = (kind === 'bloom' ? -0.22 : 0.46) + Math.cos(a) * r;
      const y = (kind === 'bloom' ? -0.06 : 0.40) + Math.sin(a) * r;
      if (x * x + y * y > 0.8) continue;
      const view: Vec3 = [x, y, Math.sqrt(1 - x * x - y * y)];
      const lit = dot(view, VIEW_LIGHT);
      // A bloom in the light; the rest in the dark, but not so far round that it is all limb.
      if (kind === 'bloom' ? lit < 0.3 : lit > -0.08 || lit < -0.5 || view[2] < 0.42) continue;
      const b = viewToBodyAt(view, angle);
      if (kind !== 'lightning' && landAt(b, WORLD_SEED + living.land) > coastLevel(living.sea) - 0.05) continue;
      dir = b;
    }
    if (!dir) return null;
    return {
      kind,
      t: 0,
      duration,
      dir,
      strokeDir: dir,
      strokePower: 0,
      strokeAt: -10,
      nextStroke: 3 + next() * 2,
      strokes: 0,
      seen: false,
      onSeen,
    };
  }

  function frameWonder(w: Wonder, dt: number, f: SightFrame, next: () => number): boolean {
    w.t += dt;
    const living = f.living;
    if (w.t >= w.duration || !living) return false;
    const [rise, fall] = WONDER_FADE[w.kind];
    const level = smoothstep(0, rise, w.t) * (1 - smoothstep(w.duration - fall, w.duration, w.t)) * f.presence;
    let at = w.dir;
    let power = level;
    if (w.kind === 'lightning') {
      // A storm's strokes come every second or two, now and then two close together, each a
      // soft brightening of the cloud round it that dies away in half a second.
      if (w.t >= w.nextStroke && level > 0.2) {
        const spread = 0.11;
        const up: Vec3 = Math.abs(w.dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const t1 = cross3(w.dir, up);
        const t2 = cross3(w.dir, t1);
        const u = (next() - 0.5) * 2 * spread;
        const v = (next() - 0.5) * 2 * spread;
        w.strokeDir = norm3([w.dir[0] + t1[0] * u + t2[0] * v, w.dir[1] + t1[1] * u + t2[1] * v, w.dir[2] + t1[2] * u + t2[2] * v]);
        w.strokeAt = w.t;
        w.strokePower = 0.55 + next() * 0.45;
        w.strokes += 1;
        w.nextStroke = w.t + (next() < 0.3 ? 0.18 + next() * 0.15 : 0.8 + next() * 2.0);
      }
      const since = w.t - w.strokeAt;
      at = w.strokeDir;
      power = level * w.strokePower * Math.min(1, since / 0.05) * Math.exp(-since / 0.22);
    }
    wonderBuffer[0] = WONDER_KIND[w.kind];
    wonderBuffer[1] = at[0];
    wonderBuffer[2] = at[1];
    wonderBuffer[3] = at[2];
    wonderBuffer[4] = power;
    wonderBuffer[5] = f.still ? 0 : w.t;
    const inView = w.kind === 'aurora' || bodyToView(w.dir, living.angle)[2] > 0.15;
    if (!w.seen && inView && level > 0.6 && (w.kind !== 'lightning' || w.strokes >= 3)) {
      w.seen = true;
      w.onSeen();
    }
    return true;
  }

  function frameLaunch(l: Launch, dt: number, f: SightFrame): boolean {
    l.t += dt;
    if (l.t >= LAUNCH_SECONDS || !f.living) return false;
    const u = l.t / LAUNCH_SECONDS;
    // Straight up off the limb at first, then turning over towards going round: a gravity turn.
    const at = (v: number): { x: number; y: number } => {
      const r = f.radius * (1 + 0.5 * (1 - Math.pow(1 - v, 2)));
      const a = l.angle + l.sense * 0.55 * v * v;
      return { x: f.centreX + Math.cos(a) * r, y: f.centreY + Math.sin(a) * r };
    };
    const p = at(u);
    // Its trail is the exhaust of the last second or so, lit by its own fire, thinning out.
    const q = at(Math.max(0, u - 0.16));
    const level = smoothstep(0, 0.05, u) * (1 - smoothstep(0.62, 1, u)) * (1 - f.dim) * f.presence;
    launchHead.visible = level > 0.003;
    launchHead.position.set(p.x, p.y);
    launchHead.scale.set(0.07 + 0.05 * (1 - u));
    launchHead.tint = LAUNCH;
    launchHead.alpha = level;
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    const length = Math.hypot(dx, dy);
    launchTrail.visible = level > 0.003 && length > 0.5;
    launchTrail.position.set(p.x, p.y);
    launchTrail.rotation = Math.atan2(-dy, -dx);
    launchTrail.scale.set((length * 1.2 + 3) / 256, 0.5);
    launchTrail.tint = LAUNCH;
    launchTrail.alpha = level * 0.8;
    if (!l.seen && u > 0.2) {
      l.seen = true;
      l.onSeen();
    }
    return true;
  }

  function startTorn(f: SightFrame, next: () => number, onSeen: () => void): Torn | null {
    // Only a black hole tears a star apart and leaves nothing to strike.
    if (f.body !== 'hole') return null;
    // Its nearest pass beside the hole and a little towards you, so it comes apart in view
    // rather than behind the shadow.
    const left = next() < 0.5;
    const lean = -0.2 + next() * 0.65;
    const angle = left ? Math.PI - lean : lean;
    const c = {
      // Inside the reach of the tides, outside the shadow: close enough to come apart.
      q: f.radius * (1.9 + next() * 0.6),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      sense: next() < 0.5 ? -1 : 1,
    };
    const outside = (d: number): boolean => {
      const p = cometAt(c, d);
      const x = f.centreX + p.x;
      const y = f.centreY + p.y * f.squash;
      return x < -60 || x > f.width + 60 || y < -60 || y > f.height + 60;
    };
    let dIn = 0;
    while (dIn > -30 && !outside(dIn)) dIn -= 0.02;
    const t0 = TORN_APPROACH / (barkerTime(0) - barkerTime(dIn));
    // Each piece leaves the nearest point with the star's speed scaled a little up or down:
    // below parabolic it is bound and comes back round, above it leaves for good.
    const vPeri = (2 * c.q) / t0;
    const debris: Debris[] = Array.from({ length: TORN_DEBRIS }, (_, i) => {
      const bound = i % 2 === 0;
      const scale = bound ? 0.62 + next() * 0.3 : 1.05 + next() * 0.35;
      return { x: 0, y: 0, vx: 0, vy: vPeri * scale, bound, gone: -1 };
    });
    return {
      kind: 'torn',
      t: 0,
      ...c,
      t0,
      from: barkerTime(dIn),
      gm: (2 * c.q * c.q * c.q) / (t0 * t0),
      apart: -1,
      debris,
      returned: -1,
      crossX: 0,
      crossY: 0,
      seen: false,
      onSeen,
    };
  }

  /** The disc's light after the stream falls back: up quickly, then down as t^-5/3. */
  function tornGlow(tn: Torn): number {
    if (tn.returned < 0) return 0;
    const rise = smoothstep(0, 1.2, tn.returned);
    return rise * Math.pow(1 + tn.returned / 2.5, -5 / 3);
  }

  function frameTorn(tn: Torn, dt: number, f: SightFrame): boolean {
    tn.t += dt;
    const level = (1 - f.dim) * f.presence;
    const toScreen = (x: number, y: number): [number, number] => [f.centreX + x, f.centreY + y * f.squash];

    if (tn.apart < 0) {
      // Still whole, on its way in.
      const tau = tn.from + tn.t / tn.t0;
      const d = barker(tau);
      const p = cometAt(tn, d);
      const r = Math.hypot(p.x, p.y) || 1;
      const [x, y] = toScreen(p.x, p.y);
      // The tides stretch it along its path the nearer it gets.
      const stretch = Math.min(6, 1 + 4 * Math.pow(tn.q / r, 3));
      tornStar.visible = level > 0.003;
      tornStar.position.set(x, y);
      tornStar.rotation = Math.atan2(p.vy * f.squash, p.vx);
      tornStar.scale.set(0.3 * stretch, 0.3 / Math.sqrt(stretch));
      tornStar.tint = TORN_STAR;
      tornStar.alpha = level * smoothstep(0, 1.5, tn.t);
      place([tornStar], p.y > 0);
      if (d >= 0) {
        // Its nearest: it comes apart, every piece starting from here.
        tn.apart = 0;
        tornStar.visible = false;
        const ux = tn.cos;
        const uy = tn.sin;
        for (const piece of tn.debris) {
          const speed = piece.vy;
          // Along the path, which at the nearest point is square to the radius.
          const tx = -uy * tn.sense;
          const ty = ux * tn.sense;
          piece.x = p.x;
          piece.y = p.y;
          piece.vx = tx * speed;
          piece.vy = ty * speed;
        }
        if (!tn.seen) {
          tn.seen = true;
          tn.onSeen();
        }
      }
      return true;
    }

    tn.apart += dt;
    // The pieces, under the hole's pull, in a few small steps a frame: they pass close.
    let live = 0;
    tn.debris.forEach((piece, i) => {
      const s = tornDebris[i] as Sprite;
      if (piece.gone < 0) {
        const steps = 4;
        const h = dt / steps;
        for (let k = 0; k < steps && piece.gone < 0; k++) {
          const r2 = piece.x * piece.x + piece.y * piece.y;
          const r = Math.sqrt(r2) || 1;
          const a = -tn.gm / (r2 * r);
          piece.vx += a * piece.x * h;
          piece.vy += a * piece.y * h;
          piece.x += piece.vx * h;
          piece.y += piece.vy * h;
          const out = Math.hypot(piece.x, piece.y);
          // Swallowed at the edge of the disc, never seen to cross; and a bound piece coming back
          // round falls in where the stream crosses itself, near where the star came apart.
          if (out < f.radius * 1.15 || (piece.bound && tn.apart > 0.6 && out < tn.q * 1.05)) piece.gone = 0;
        }
        // The first piece back marks where the stream crosses itself.
        if (piece.bound && piece.gone === 0 && tn.returned < 0) {
          tn.returned = 0;
          [tn.crossX, tn.crossY] = toScreen(piece.x, piece.y);
        }
      } else {
        piece.gone += dt;
      }
      const [x, y] = toScreen(piece.x, piece.y);
      const fade = piece.gone < 0 ? 1 : Math.exp(-piece.gone / 0.4);
      const away = Math.hypot(x - f.centreX, y - f.centreY) > f.viewRadius * 1.1;
      const shown = fade > 0.02 && !away && tn.apart < 40;
      s.visible = shown && level > 0.003;
      if (shown) live += 1;
      if (!s.visible) return;
      const speed = Math.hypot(piece.vx, piece.vy * f.squash);
      s.position.set(x, y);
      s.rotation = Math.atan2(-piece.vy * f.squash, -piece.vx);
      s.scale.set((Math.min(120, speed * 0.12) + 14) / 256, 0.42);
      s.tint = TORN_DEBRIS_COLOUR;
      s.alpha = level * 0.75 * fade * (1 - smoothstep(25, 40, tn.apart));
    });

    // The flash where the stream falls back across itself, and the disc's light after it.
    if (tn.returned >= 0) {
      tn.returned += dt;
      const flashAlpha = Math.exp(-tn.returned / 0.9) * level;
      tornFlash.visible = flashAlpha > 0.003;
      tornFlash.position.set(tn.crossX, tn.crossY);
      tornFlash.scale.set((f.radius * 3.2) / 128);
      tornFlash.tint = TORN_DEBRIS_COLOUR;
      tornFlash.alpha = flashAlpha;
    }
    glow = tornGlow(tn) * 0.9;
    // Over when the stream has gone and the disc has all but faded, or after the longest glow.
    const fading = tn.returned >= 0 ? tn.returned < TORN_GLOW && glow > 0.02 : tn.apart < 30;
    return live > 0 || fading;
  }

  function frameHeard(h: Heard, dt: number, f: SightFrame | null): void {
    h.t += dt;
    if (!h.seen && h.t > HEARD_CHIRP) {
      h.seen = true;
      h.onSeen();
    }
    ripple.clear();
    if (h.still || !f) {
      if (h.t > HEARD_CHIRP + 2) heardState = null;
      return;
    }
    // The fronts were sent closer and closer together as the two closed, and each crosses the
    // screen at the same speed. They are barely there: a ripple in space, not in light.
    let any = false;
    for (let k = 0; k < HEARD_FRONTS; k++) {
      const sent = HEARD_CHIRP * (1 - Math.pow(1 - k / (HEARD_FRONTS - 1), 0.55));
      const age = h.t - sent;
      if (age <= 0) continue;
      const radius = age * h.speed;
      const far = Math.hypot(h.x - f.centreX, h.y - f.centreY) + f.viewRadius;
      if (radius > far) continue;
      any = true;
      const strength = 0.05 + 0.07 * (k / (HEARD_FRONTS - 1));
      ripple.circle(h.x, h.y, radius).stroke({ width: 1.5 + k * 0.25, color: 0xcfd9ff, alpha: strength * (1 - f.dim) });
    }
    if (!any && h.t > HEARD_CHIRP) heardState = null;
  }

  function startWanderer(f: SightFrame, next: () => number, swallowed: boolean, onSeen: () => void): Wanderer | null {
    // Larger than any moon, so it reads as a planet in its own right.
    const size = Math.min(32, Math.max(10, f.radius * 0.42));
    const outside = (w: Pick<Wanderer, 'e' | 'a' | 'cos' | 'sin' | 'sense'>, h: number): boolean => {
      const p = wandererAt(w, h);
      const x = f.centreX + p.x;
      const y = f.centreY + p.y * f.squash;
      const margin = size + 40;
      return x < -margin || x > f.width + margin || y < -margin || y > f.height + margin;
    };
    // A few tries for one that does what it should: one that falls in has to reach the star on
    // the near side, in front of it, where it can be seen to.
    for (let attempt = 0; attempt < 24; attempt++) {
      const e = 1.4 + next() * 1.0;
      const q = swallowed
        ? f.radius * (0.15 + next() * 0.3)
        : Math.max(f.radius * (2.6 + next() * 1.8), f.radius + size * 3);
      const angle = next() * Math.PI * 2;
      const w = { e, a: q / (e - 1), cos: Math.cos(angle), sin: Math.sin(angle), sense: next() < 0.5 ? -1 : 1 };
      let hIn = 0;
      while (hIn > -12 && !outside(w, hIn)) hIn -= 0.01;
      let hOut = 0;
      while (hOut < 12 && !outside(w, hOut)) hOut += 0.01;
      let seconds = WANDERER_SECONDS;
      if (swallowed) {
        // On the way in, where it comes down to the star's surface: r = a (e cosh H - 1).
        const hContact = -Math.acosh((f.radius / w.a + 1) / e);
        if (wandererAt(w, hContact).y < f.radius * 0.25 || hContact <= hIn) continue;
        hOut = hContact;
        seconds = SWALLOWED_SECONDS;
      }
      const mIn = e * Math.sinh(hIn) - hIn;
      const mOut = e * Math.sinh(hOut) - hOut;
      return {
        kind: swallowed ? 'swallowed' : 'wanderer',
        t: 0,
        ...w,
        n: (mOut - mIn) / seconds,
        from: mIn,
        duration: seconds,
        size,
        tint: WANDERER_TINTS[Math.floor(next() * WANDERER_TINTS.length)] ?? 0x8d9cb4,
        seed: next() * 100,
        fell: -1,
        fellX: 0,
        fellY: 0,
        seen: false,
        onSeen,
      };
    }
    return null;
  }

  function frameWanderer(w: Wanderer, dt: number, f: SightFrame): boolean {
    w.t += dt;
    wake = null;
    if (w.fell >= 0) {
      // Gone into the star: a flash where it went in, a ripple of light spreading over the star
      // from there, and the whole star brightening for a while.
      const since = w.t - w.fell;
      if (planet) planet.mesh.visible = false;
      fallFlash.visible = since < 6;
      fallFlash.position.set(w.fellX, w.fellY);
      fallFlash.scale.set(((f.radius * 1.5) / 128) * (1 + since * 0.5));
      fallFlash.tint = 0xffffff;
      fallFlash.alpha = Math.exp(-since / 1.2) * (1 - f.dim);
      const spread = 1 - Math.exp(-since / 1.4);
      fallRipple.visible = since < 6;
      fallRipple.position.set(w.fellX, w.fellY);
      fallRipple.scale.set((f.radius * (0.1 + 0.75 * spread)) / RING_RADIUS);
      fallRipple.tint = mixColour(f.tint, 0xffffff, 0.6);
      fallRipple.alpha = 0.7 * Math.min(1, since / 0.2) * Math.exp(-since / 1.6) * (1 - f.dim);
      glow = 1.2 * Math.exp(-since / 3);
      return since < 8;
    }
    if (w.t >= w.duration) return false;

    const p = wandererAt(w, hyperbolicAnomaly(w.e, w.from + w.n * w.t));
    const x = f.centreX + p.x;
    const y = f.centreY + p.y * f.squash;
    if (w.kind === 'swallowed' && p.r <= f.radius * 1.02) {
      w.fell = w.t;
      w.fellX = x;
      w.fellY = y;
      // What is left of it thrown back out, glowing.
      spray(x, y, p.x, p.y * f.squash, 26, f.radius, 0xffe2b8);
      if (!w.seen) {
        w.seen = true;
        w.onSeen();
      }
      return true;
    }

    const level =
      smoothstep(0, 3, w.t) *
      (w.kind === 'wanderer' ? 1 - smoothstep(w.duration - 3, w.duration, w.t) : 1) *
      (1 - f.dim) *
      f.presence;
    if (planet) {
      // The near half of the plane is in front of the body.
      const layer = p.y > 0 ? front : back;
      if (planet.mesh.parent !== layer) layer.addChild(planet.mesh);
      planet.mesh.visible = level > 0.003;
      planet.mesh.position.set(x, y);
      planet.mesh.scale.set(w.size);
      const u = planet.uniforms;
      u.uAlpha = level;
      u.uEdge = Math.min(0.5, 1.5 / Math.max(2, w.size));
      u.uTime = w.t;
      u.uSeed = w.seed;
      setRgb(u.uTint as Float32Array, w.tint);
      // Lit as a moon is: the distant sun, or the core, and between them at First Light.
      const lit = f.lightAt(p.r);
      const c = Math.sqrt(Math.max(0, 1 - f.squash * f.squash));
      const toCore = normalise(-p.x, -p.y * f.squash, -p.y * c);
      const light = normalise(
        SUN_DIR[0] + (toCore[0] - SUN_DIR[0]) * lit,
        SUN_DIR[1] + (toCore[1] - SUN_DIR[1]) * lit,
        SUN_DIR[2] + (toCore[2] - SUN_DIR[2]) * lit,
      );
      (u.uLightDir as Float32Array).set(light);
    }

    // Its own pull on the dust, a few hundredths of the core's.
    if (level > 0.2) wake = { x: p.x, y: p.y, gm: f.gm * 0.06 * level, reach: Math.max(140, w.size * 10), catchRadius: w.size };

    if (w.kind === 'wanderer' && !w.seen && w.t > 4 && Math.hypot(x - f.centreX, y - f.centreY) < 0.5 * Math.min(f.width, f.height)) {
      w.seen = true;
      w.onSeen();
    }
    return true;
  }

  function startImpact(f: SightFrame, next: () => number, onSeen: () => void): Impact | null {
    if (!(f.body in SPIN)) return null;
    const body = f.body as StruckKind;
    const cloud = body === 'gas' || body === 'ember';
    // Somewhere on the face turned towards you, clear of the limb.
    const angle = next() * Math.PI * 2;
    const off = 0.25 + next() * 0.45;
    const view: [number, number, number] = [Math.cos(angle) * off, Math.sin(angle) * off, Math.sqrt(1 - off * off)];
    // In from beyond the edge of the screen, from roughly the side it strikes.
    const from = angle + (next() - 0.5) * 1.4;
    const reach = f.viewRadius * 0.95;
    const count = cloud ? MAX_SCARS : 1;
    return {
      kind: 'impact',
      t: 0,
      body,
      view,
      fromX: Math.cos(from) * reach,
      fromY: Math.sin(from) * reach,
      hits: Array.from({ length: count }, (_, k) => ({ at: APPROACH + k * FRAGMENT_GAP, struck: false })),
      cloud,
      seen: false,
      onSeen,
    };
  }

  function strike(im: Impact, f: SightFrame, x: number, y: number, next: () => number): void {
    scars.unshift({ dir: viewToBody(im.body, f.bodyTime, im.view), age: 0, body: im.body });
    if (scars.length > MAX_SCARS) scars.length = MAX_SCARS;
    flash = {
      x,
      y,
      age: 0,
      size: f.radius * (im.cloud ? 1.2 : 1.0),
      colour: im.cloud ? 0xffd9a8 : 0xfff0d0,
    };
    spray(x, y, im.view[0], im.view[1], im.cloud ? 16 : 40, f.radius, im.cloud ? 0xffe2c0 : 0xffc890, next);
  }

  /**
   * Ejecta: thrown up and out from (x, y), where "up" is (upX, upY) on screen, falling back to
   * the surface in a second or three.
   */
  function spray(
    x: number,
    y: number,
    upX: number,
    upY: number,
    count: number,
    radius: number,
    colour: number,
    next: () => number = sightRandom,
  ): void {
    const up = Math.hypot(upX, upY) || 1;
    const ux = upX / up;
    const uy = upY / up;
    for (let i = 0; i < count; i++) {
      if (ejecta.length >= EJECTA) ejecta.shift();
      const spread = (next() - 0.5) * 2.2;
      const dirX = ux * Math.cos(spread) - uy * Math.sin(spread);
      const dirY = ux * Math.sin(spread) + uy * Math.cos(spread);
      const speed = radius * (0.5 + next() * 1.3);
      const life = 1.4 + next() * 1.6;
      // Straight up it would fall back where it started: a fall that cancels the climb.
      const climb = speed * (dirX * ux + dirY * uy);
      ejecta.push({ x, y, vx: dirX * speed, vy: dirY * speed, upX: ux, upY: uy, fall: (2 * Math.max(0, climb)) / life, age: 0, life, colour });
    }
  }

  function frameImpact(im: Impact, dt: number, f: SightFrame, next: () => number): boolean {
    im.t += dt;
    const sx = f.centreX + im.view[0] * f.radius;
    const sy = f.centreY + im.view[1] * f.radius;
    im.hits.forEach((hit, k) => {
      const part = fragments[k];
      const u = (im.t - (hit.at - APPROACH)) / APPROACH;
      const showing = u >= 0 && !hit.struck;
      if (part) {
        part.streak.visible = showing;
        part.head.visible = showing;
      }
      if (u >= 1 && !hit.struck) {
        hit.struck = true;
        strike(im, f, sx, sy, next);
        if (!im.seen) {
          im.seen = true;
          im.onSeen();
        }
        return;
      }
      if (!showing || !part) return;
      // Falling: faster the closer it gets.
      const along = u * u;
      const x = sx + im.fromX * (1 - along);
      const y = sy + im.fromY * (1 - along);
      const speed = Math.hypot(im.fromX, im.fromY) * 2 * u;
      const level = smoothstep(0, 0.25, u) * (1 - f.dim);
      part.streak.position.set(x, y);
      part.streak.rotation = Math.atan2(im.fromY, im.fromX);
      part.streak.scale.set((Math.min(speed * 0.12, 160) + 4) / 256, 0.9);
      part.streak.tint = 0xffe8c8;
      part.streak.alpha = level;
      part.head.position.set(x, y);
      part.head.scale.set(0.16);
      part.head.tint = 0xfff4e0;
      part.head.alpha = level;
    });
    const last = im.hits[im.hits.length - 1];
    return !last || im.t < last.at + 6;
  }

  /** The flash of the last strike, and the ejecta, which run on after the sight is over. */
  function frameDebris(dt: number, f: SightFrame): void {
    flash.age += dt;
    strikeFlash.visible = flash.age < 3;
    if (strikeFlash.visible) {
      strikeFlash.position.set(flash.x, flash.y);
      strikeFlash.scale.set((flash.size / 128) * (1 + flash.age * 0.8));
      strikeFlash.tint = flash.colour;
      strikeFlash.alpha = Math.exp(-flash.age / 0.8) * (1 - f.dim);
    }
    for (let i = ejecta.length - 1; i >= 0; i--) {
      const e = ejecta[i] as Ejectum;
      e.age += dt;
      if (e.age >= e.life) ejecta.splice(i, 1);
    }
    for (let i = 0; i < ejectaSprites.length; i++) {
      const s = ejectaSprites[i] as Sprite;
      const e = ejecta[i];
      s.visible = e !== undefined;
      if (!e) continue;
      const t = e.age;
      s.position.set(e.x + e.vx * t - e.upX * 0.5 * e.fall * t * t, e.y + e.vy * t - e.upY * 0.5 * e.fall * t * t);
      // Its velocity now, which the streak trails behind.
      const vx = e.vx - e.upX * e.fall * t;
      const vy = e.vy - e.upY * e.fall * t;
      const speed = Math.hypot(vx, vy);
      s.rotation = Math.atan2(-vy, -vx);
      s.scale.set((speed * 0.12 + 3) / 256, 0.7);
      s.tint = e.colour;
      s.alpha = 0.95 * Math.pow(1 - t / e.life, 0.6) * (1 - f.dim);
    }
  }

  function startComet(f: SightFrame, next: () => number, onSeen: () => void): Comet {
    const angle = next() * Math.PI * 2;
    const c = {
      q: Math.max(f.radius + 36, f.radius * (2 + next() * 1.1)),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      sense: next() < 0.5 ? -1 : 1,
    };
    // In from wherever the parabola leaves the screen, and out where it leaves it again.
    const outside = (d: number): boolean => {
      const p = cometAt(c, d);
      const x = f.centreX + p.x;
      const y = f.centreY + p.y * f.squash;
      const margin = 60;
      return x < -margin || x > f.width + margin || y < -margin || y > f.height + margin;
    };
    let dIn = 0;
    while (dIn > -30 && !outside(dIn)) dIn -= 0.02;
    let dOut = 0;
    while (dOut < 30 && !outside(dOut)) dOut += 0.02;
    const t0 = COMET_SECONDS / (barkerTime(dOut) - barkerTime(dIn));
    return {
      kind: 'comet',
      t: 0,
      ...c,
      t0,
      from: barkerTime(dIn),
      activity: 0,
      tailX: SUN[0] * -1,
      tailY: SUN[1] * -1,
      seen: false,
      onSeen,
    };
  }

  function startStream(f: SightFrame, next: () => number, onSeen: () => void): Stream {
    // The radiant: well off the screen, so the streaks fan only a little.
    const heading = next() * Math.PI * 2;
    const rx = f.centreX - Math.cos(heading) * f.viewRadius * 2.4;
    const ry = f.centreY - Math.sin(heading) * f.viewRadius * 2.4;
    const count = 42 + Math.floor(next() * 16);
    const meteors: Meteor[] = [];
    for (let i = 0; i < count; i++) {
      // Bunched towards the middle of the stream: it thickens, peaks and thins.
      const at = Math.min(0.94, Math.max(0.02, (next() + next() + next()) / 3)) * STREAM_SECONDS;
      const x = f.width * (0.06 + next() * 0.88);
      const y = f.height * (0.06 + next() * 0.88);
      const length = Math.hypot(x - rx, y - ry) || 1;
      const u = next();
      meteors.push({
        at,
        x,
        y,
        dx: (x - rx) / length,
        dy: (y - ry) / length,
        speed: f.viewRadius * (0.9 + next() * 0.7),
        life: 0.45 + next() * 0.5,
        // Most are faint and a few are bright, as in any shower.
        bright: 0.45 + 0.55 * Math.pow(u, 1.8),
        front: next() < 0.35,
      });
    }
    meteors.sort((a, b) => a.at - b.at);
    return { kind: 'meteors', t: 0, meteors, colour: METEOR, seen: false, onSeen };
  }

  function frameComet(c: Comet, dt: number, f: SightFrame): boolean {
    c.t += dt;
    if (c.t >= COMET_SECONDS) return false;
    const d = barker(c.from + c.t / c.t0);
    const p = cometAt(c, d);
    const r = Math.hypot(p.x, p.y) || 1;
    const x = f.centreX + p.x;
    const y = f.centreY + p.y * f.squash;

    // Brighter and longer-tailed the nearer the light, a little after the nearest point.
    c.activity += (Math.min(1, Math.pow(c.q / r, 0.9)) - c.activity) * (1 - Math.exp(-0.5 * dt));
    const a = c.activity;

    // Away from the light: from the core, foreshortened as the plane is, or from the sun, whose
    // direction is partly into the screen.
    const lit = f.lightAt(r);
    const awayX = -SUN[0] + (p.x / r + SUN[0]) * lit;
    const awayY = -SUN[1] + ((p.y / r) * f.squash + SUN[1]) * lit;
    const k = 1 - Math.exp(-2 * dt);
    c.tailX += (awayX - c.tailX) * k;
    c.tailY += (awayY - c.tailY) * k;
    const foreshortened = Math.hypot(c.tailX, c.tailY);
    const tailAngle = Math.atan2(c.tailY, c.tailX);

    const level =
      smoothstep(0, 3, c.t) * (1 - smoothstep(COMET_SECONDS - 3, COMET_SECONDS, c.t)) * (1 - f.dim) * f.presence;
    const length = Math.min(0.55 * f.viewRadius, 5 * c.q) * (0.14 + 0.86 * a) * foreshortened;

    // The near half of the plane is in front of the body.
    place(cometParts, p.y > 0);

    cometHead.visible = level > 0.003;
    cometHead.position.set(x, y);
    cometHead.scale.set(0.3 + 0.16 * a);
    cometHead.tint = COMET_HEAD;
    cometHead.alpha = level * (0.6 + 0.4 * a);

    // The ion tail: straight back from the light, thin and blue.
    cometIon.visible = level > 0.003 && length > 2;
    cometIon.position.set(x, y);
    cometIon.rotation = tailAngle;
    cometIon.scale.set((length * 1.3) / 256, (4 + 5 * a) / 19.8);
    cometIon.tint = COMET_ION;
    cometIon.alpha = level * (0.2 + 0.45 * a);

    // The dust tails curve back along the path, lagging the light: a fan, warm and wide.
    const vs = Math.hypot(p.vx, p.vy * f.squash) || 1;
    const backX = -p.vx / vs;
    const backY = (-p.vy * f.squash) / vs;
    cometDust.forEach((tail, i) => {
      const lag = 0.25 + i * 0.3;
      const angle = Math.atan2(Math.sin(tailAngle) + backY * lag, Math.cos(tailAngle) + backX * lag);
      const reach = length * (1 - i * 0.22);
      tail.visible = level > 0.003 && reach > 2;
      tail.position.set(x, y);
      tail.rotation = angle;
      tail.scale.set(reach / 256, Math.max(0.3, (reach * 0.16) / 19.8));
      tail.tint = COMET_DUST;
      tail.alpha = level * (0.22 + 0.4 * a) * (1 - i * 0.35);
    });

    // Seen once it is well in: near enough the middle that nobody looking could miss it.
    if (!c.seen && c.t > 4 && Math.hypot(x - f.centreX, y - f.centreY) < 0.55 * Math.min(f.width, f.height)) {
      c.seen = true;
      c.onSeen();
    }
    return true;
  }

  function frameStream(s: Stream, dt: number, f: SightFrame): boolean {
    s.t += dt;
    let slot = 0;
    let begun = 0;
    let running = false;
    for (const m of s.meteors) {
      if (m.at <= s.t) begun++;
      const age = s.t - m.at;
      if (age < 0 || age >= m.life) {
        if (age < 0) running = true;
        continue;
      }
      running = true;
      const entry = streaks[slot];
      if (!entry) continue;
      slot++;

      const travelled = m.speed * age;
      const hx = m.x + m.dx * travelled;
      const hy = m.y + m.dy * travelled;
      const trail = Math.min(travelled, m.speed * 0.15) + 2;
      const u = age / m.life;
      const level = smoothstep(0, 0.12, u) * (1 - smoothstep(0.5, 1, u)) * m.bright * (1 - f.dim);

      place([entry.streak, entry.head], m.front);
      entry.streak.visible = level > 0.003;
      entry.streak.position.set(hx, hy);
      entry.streak.rotation = Math.atan2(-m.dy, -m.dx);
      entry.streak.scale.set(trail / 256, 0.55 + 0.45 * m.bright);
      entry.streak.tint = s.colour;
      entry.streak.alpha = level;

      entry.head.visible = level > 0.003 && m.bright > 0.6;
      entry.head.position.set(hx, hy);
      entry.head.scale.set(0.08 + 0.1 * m.bright);
      entry.head.tint = s.colour;
      entry.head.alpha = level * 0.8;
    }
    for (let i = slot; i < streaks.length; i++) {
      const spare = streaks[i];
      if (!spare) continue;
      spare.streak.visible = false;
      spare.head.visible = false;
    }
    if (!s.seen && begun >= 4) {
      s.seen = true;
      s.onSeen();
    }
    return running;
  }

  function frameFlare(fl: Flare, dt: number, f: SightFrame): boolean {
    fl.t += dt;
    if (fl.t >= FLARE_SECONDS) return false;
    const p = fl.t / FLARE_SECONDS;
    // Slowly at first, then faster: an eruption, not a balloon.
    const rise = 0.55 + 1.6 * Math.pow(p, 1.5);
    const spread = 0.8 + 0.6 * p;
    // And it lifts away from the limb as it goes.
    const lift = f.radius * (0.96 + 0.2 * p * p);
    const level = smoothstep(0, 0.1, p) * (1 - smoothstep(0.45, 1, p)) * (1 - f.dim) * f.presence;
    const colour = mixColour(mixColour(f.tint, 0xffffff, 0.15), PROMINENCE, 0.45);

    const x = f.centreX + Math.cos(fl.angle) * lift;
    const y = f.centreY + Math.sin(fl.angle) * lift;
    loop.visible = level > 0.003;
    loop.position.set(x, y);
    loop.rotation = fl.angle + Math.PI / 2 + fl.lean * (1 + p);
    // A footprint nearly the star's radius across, and half as high.
    loop.scale.set(((f.radius * 0.95) / 176) * spread * fl.size, ((f.radius * 0.5) / 92) * rise * fl.size);
    loop.tint = colour;
    loop.alpha = Math.min(1, level * 1.1);

    // Where it is rooted brightens first, and lets go as it lifts.
    const footing = level * (1 - smoothstep(0.15, 0.6, p));
    roots.visible = footing > 0.003;
    roots.position.set(f.centreX + Math.cos(fl.angle) * f.radius * 0.97, f.centreY + Math.sin(fl.angle) * f.radius * 0.97);
    roots.scale.set((f.radius * 0.7) / 128);
    roots.tint = colour;
    roots.alpha = footing * 0.6;

    if (!fl.seen && fl.t > 1.6) {
      fl.seen = true;
      fl.onSeen();
    }
    return true;
  }

  return {
    back,
    front,

    start(kind: FieldSight, f: SightFrame, seed: number, onSeen: () => void): boolean {
      if (sight || f.presence < 0.5) return false;
      if ((kind === 'flare' || kind === 'swallowed') && !f.star) return false;
      if ((kind === 'wanderer' || kind === 'swallowed') && !planet) return false;
      const next = random(seed);
      sightRandom = next;
      if (kind === 'comet') sight = startComet(f, next, onSeen);
      else if (kind === 'meteors') sight = startStream(f, next, onSeen);
      else if (kind === 'wanderer' || kind === 'swallowed') sight = startWanderer(f, next, kind === 'swallowed', onSeen);
      else if (kind === 'impact') sight = startImpact(f, next, onSeen);
      else if (kind === 'torn') sight = startTorn(f, next, onSeen);
      else if (kind === 'bloom' || kind === 'milkySea' || kind === 'aurora' || kind === 'lightning') sight = startWonder(kind, f, next, onSeen);
      else if (kind === 'launch') {
        sight = f.living && f.body === 'world'
          ? { kind: 'launch', t: 0, angle: -0.4 + next() * 2.4, sense: next() < 0.5 ? -1 : 1, seen: false, onSeen }
          : null;
      } else {
        sight = {
          kind: 'flare',
          t: 0,
          angle: next() * Math.PI * 2,
          lean: (next() - 0.5) * 0.5,
          size: 0.85 + next() * 0.35,
          seen: false,
          onSeen,
        };
      }
      return sight !== null;
    },

    clear(): void {
      sight = null;
      heardState = null;
      ripple.clear();
      hideAll();
      ejecta.length = 0;
      flash.age = Infinity;
    },

    frame(dt: number, f: SightFrame): void {
      if (heardState) frameHeard(heardState, dt, f);
      // A scar fades on its own clock, whatever else is happening.
      for (let i = scars.length - 1; i >= 0; i--) {
        const scar = scars[i] as Scar;
        scar.age += dt;
        if (scar.age > SCAR_SECONDS) scars.splice(i, 1);
      }
      frameDebris(dt, f);
      if (!sight) return;
      let going: boolean;
      switch (sight.kind) {
        case 'comet':
          going = frameComet(sight, dt, f);
          break;
        case 'meteors':
          going = frameStream(sight, dt, f);
          break;
        case 'wanderer':
        case 'swallowed':
          going = frameWanderer(sight, dt, f);
          break;
        case 'impact':
          going = frameImpact(sight, dt, f, sightRandom);
          break;
        case 'flare':
          going = frameFlare(sight, dt, f);
          break;
        case 'torn':
          going = frameTorn(sight, dt, f);
          break;
        case 'bloom':
        case 'milkySea':
        case 'aurora':
        case 'lightning':
          going = frameWonder(sight, dt, f, sightRandom);
          break;
        case 'launch':
          going = frameLaunch(sight, dt, f);
          break;
      }
      // A flare needs its star: if the star goes, so does the flare.
      if (!going || (sight.kind === 'flare' && !f.star)) {
        sight = null;
        hideAll();
      }
    },

    wake(): Wake | null {
      return wake;
    },

    scarsOn(body: BodyKind): Float32Array | null {
      let n = 0;
      for (const scar of scars) {
        if (scar.body !== body || n >= MAX_SCARS) continue;
        scarBuffer.set([scar.dir[0], scar.dir[1], scar.dir[2], scar.age], n * 4);
        n += 1;
      }
      if (n === 0) return null;
      for (let i = n; i < MAX_SCARS; i++) scarBuffer.set([0, 0, 1, -1], i * 4);
      return scarBuffer;
    },

    glow(): number {
      return glow;
    },

    worldSight(): Float32Array | null {
      return sight && (sight.kind === 'bloom' || sight.kind === 'milkySea' || sight.kind === 'aurora' || sight.kind === 'lightning')
        ? wonderBuffer
        : null;
    },

    heard(f: SightFrame | null, seed: number, onSeen: () => void, reducedMotion: boolean): boolean {
      if (heardState || sight) return false;
      const next = random(seed);
      const angle = next() * Math.PI * 2;
      const width = f?.width ?? 1000;
      const height = f?.height ?? 640;
      const reach = Math.hypot(width, height);
      heardState = {
        t: 0,
        x: width / 2 + Math.cos(angle) * reach * 1.3,
        y: height / 2 + Math.sin(angle) * reach * 1.3,
        speed: reach * 0.9,
        still: reducedMotion,
        seen: false,
        onSeen,
      };
      return true;
    },

    destroy(): void {
      if (planet) {
        planet.mesh.destroy();
        planet.shader.destroy(true);
        planet.geometry.destroy();
      }
      back.destroy({ children: true });
      front.destroy({ children: true });
    },
  };
}
