import { mix, rng } from './clouds';
import { STAGES, classIndexOf } from './stages';
import type { StarRecord } from './sky';

/**
 * The galaxy: your sky, seen from outside it.
 *
 * At Supermassive the hole is a galactic nucleus, and the band that has crossed your sky since
 * the first dust turns out to be the disc of a galaxy, seen from inside. This file is where
 * everything in that view sits: your stars on the arms, and the thousands of others the view
 * makes up around them. It is pure and seeded, like the sky: the same save draws the same
 * galaxy, and a new star never moves the ones already there.
 *
 * The arms are a density wave, which is what the arms of a grand-design spiral really are: not
 * a set of stars but a pattern that the stars pass through. Stars and gas go round on a flat
 * rotation curve, the same speed at every radius, so the inner disc turns faster than the
 * outer. The pattern turns rigidly and more slowly, so inside corotation everything overtakes
 * it. Gas meeting an arm from behind is squeezed: its dust shows as a dark lane along the
 * arm's inner, trailing edge, and it makes stars. The young ones are hot and blue, and they
 * come out of the arm on its leading side, ageing to gold as they drift on, because the blue
 * ones burn out first. The old stars crowd into the arms a little as they pass, as cars do in
 * slow traffic, and spread out again between them.
 *
 * Units: radii are in disc radii (the stellar disc ends near 1), angles in radians, measured
 * the way the disc turns, and time in seconds of the galaxy's own clock.
 */

// ----------------------------------------------------------------------------- the shape

export interface GalaxyShape {
  /** Two arms, as a grand-design spiral has. */
  arms: number;
  /** The angle between an arm and a circle: 14 degrees. */
  pitch: number;
  /** Where the arms begin, just outside the bulge, and where they end, just inside corotation. */
  armInner: number;
  armOuter: number;
  /** The disc's exponential scale length. */
  scaleLength: number;
  /** The flat rotation speed, in disc radii a second, and the radius inside which it rises from nothing. */
  speed: number;
  core: number;
  /** How fast the arms turn, in radians a second. Corotation is where the stars keep pace: `speed / patternSpeed`. */
  patternSpeed: number;
  /**
   * How long young stars stay blue, in seconds of the galaxy's clock. With the stars' speed past
   * the arm it sets how far past the arm they get: see `youthWindow`.
   */
  youth: number;
  /** The narrowest and widest the young stars' stretch past an arm is allowed to be, in radians. */
  windowMin: number;
  windowMax: number;
  /** How strongly the old disc crowds into the arms as it passes: 0 not at all, below 1. */
  crowding: number;
  /** The bulge: its scale radius (a Hernquist profile) and how flattened it is. */
  bulge: number;
  bulgeFlattening: number;
  /** The disc's thickness, as a scale height, for old stars and for young ones. */
  thickness: number;
  youngThickness: number;
  /** How large the halo reaches. */
  halo: number;
  /** Seeds the procedural population. */
  seed: number;
}

/** The outer disc turns once in twenty-five minutes: slow enough to be calm, quick enough to see. */
const TURN_AT_EDGE = 25 * 60;

/**
 * The one galaxy. Its shape is fixed, as the design is: two arms, fourteen degrees. A save's seed
 * changes where your stars fall on it and which stars it makes up, not what kind of galaxy it is.
 */
export const GALAXY: Readonly<GalaxyShape> = {
  arms: 2,
  pitch: (14 * Math.PI) / 180,
  armInner: 0.13,
  armOuter: 0.9,
  scaleLength: 0.27,
  speed: (Math.PI * 2) / TURN_AT_EDGE,
  core: 0.05,
  // Corotation at the edge of the disc, just past the end of the arms, as it is in most spirals:
  // the arms live between the inner resonance and corotation, where everything overtakes them.
  patternSpeed: (Math.PI * 2) / TURN_AT_EDGE,
  youth: 90,
  windowMin: 0.36,
  windowMax: 1.3,
  crowding: 0.42,
  bulge: 0.045,
  bulgeFlattening: 0.62,
  thickness: 0.016,
  youngThickness: 0.006,
  halo: 1.5,
  seed: 0x9a1a,
};

/** Where corotation is: the radius at which the disc keeps pace with the arms. */
export function corotation(shape: GalaxyShape): number {
  return shape.speed / shape.patternSpeed;
}

/** The rotation curve: rising through the core, then flat. */
export function rotationSpeed(shape: GalaxyShape, r: number): number {
  return shape.speed * (1 - Math.exp(-Math.max(0, r) / shape.core));
}

/** How fast a star at this radius goes round, in radians a second. Solid inside the core, v/r outside it. */
export function angularSpeed(shape: GalaxyShape, r: number): number {
  if (r < 1e-6) return shape.speed / shape.core;
  return rotationSpeed(shape, r) / r;
}

/** 1 / tan(pitch): how many radians an arm turns per e-fold of radius. */
export function windingOf(shape: GalaxyShape): number {
  return 1 / Math.tan(shape.pitch);
}

/**
 * Where arm `arm` crosses radius `r`, with the pattern turned by `pattern` radians.
 *
 * A logarithmic spiral, trailing: further out it lies further back against the turn. The arms
 * start at `armInner`, one at angle 0 and the next half a turn on.
 */
export function armAngle(shape: GalaxyShape, r: number, arm = 0, pattern = 0): number {
  return pattern + (arm * Math.PI * 2) / shape.arms - Math.log(Math.max(r, 1e-4) / shape.armInner) * windingOf(shape);
}

/** An angle into 0 .. period. */
function wrap(angle: number, period: number): number {
  const a = angle % period;
  return a < 0 ? a + period : a;
}

/**
 * How far a point is past the last arm it crossed: 0 on an arm's crest, rising in the direction
 * the disc turns, up to the gap between arms (half a turn for two).
 */
export function armPhase(shape: GalaxyShape, r: number, theta: number, pattern = 0): number {
  return wrap(theta - armAngle(shape, r, 0, pattern), (Math.PI * 2) / shape.arms);
}

/**
 * How far past an arm young stars get before the blue ones have gone, in radians.
 *
 * It is their speed past the pattern times how long they stay young, so they spread widest in
 * the inner disc, where they overtake the arms fastest, and hug the arms near corotation. Kept
 * between bounds so the inner disc is not all young and the outer arms still have some.
 */
export function youthWindow(shape: GalaxyShape, r: number): number {
  const past = Math.max(0, angularSpeed(shape, r) - shape.patternSpeed) * shape.youth;
  return Math.min(shape.windowMax, Math.max(shape.windowMin, past));
}

// ------------------------------------------------------------------------- your stars

/** Where one of your stars sits in the galaxy. */
export interface GalaxyPlace {
  /** The record's id. */
  id: number;
  /** 0 for a red dwarf through 6 for a blue supergiant, as in the sky. */
  classIndex: number;
  /** Radius in the disc plane, in disc radii. */
  r: number;
  /**
   * Angle in the disc plane, in the arms' own frame: the pattern carries it round, so a young star
   * stays just past its arm however long you watch.
   */
  theta: number;
  /** Which arm it is nearest past, or -1 for a red dwarf, which can be anywhere. */
  arm: number;
  /** How far past that arm's crest it is, in radians. */
  phase: number;
  /** Where the record is in your sky, 0..1 across and down: the reveal starts from there. */
  skyX: number;
  skyY: number;
}

export interface Galaxy {
  /** One for each record, in the order given. */
  stars: GalaxyPlace[];
  /** What the procedural population is drawn from. */
  shape: GalaxyShape;
}

/**
 * How far past an arm's crest each class sits, as a fraction of the young stars' window there:
 * the hotter the class, the nearer. Indexed from M; M is not here because a red dwarf lives for
 * longer than the galaxy has existed and can be anywhere.
 */
const DRIFT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.9, 3.2],
  [0.6, 2.0],
  [0.35, 1.2],
  [0.18, 0.6],
  [0.1, 0.32],
  [0.05, 0.18],
];

/** Nearer than this, in disc radii as seen at a typical tilt, and two of your stars read as one. */
const SPACING = 0.065;
const SPACING_SQUASH = 0.6;
const ATTEMPTS = 24;

/** The class of a record, from M (0) to O (6). A record from an unknown stage counts as a red dwarf. */
export function classOfRecord(record: Pick<StarRecord, 'stage'>): number {
  const index = STAGES.findIndex((stage) => stage.id === record.stage);
  return Math.max(0, classIndexOf(index));
}

/** A radius drawn from an exponential disc (its surface density goes as e^(-r/h), so r e^(-r/h) by radius). */
function discRadius(roll: () => number, h: number, min: number, max: number): number {
  for (let i = 0; i < 12; i++) {
    const r = -h * Math.log(Math.max(1e-9, roll()) * Math.max(1e-9, roll()));
    if (r >= min && r <= max) return r;
  }
  return min + (max - min) * roll();
}

/** Two places, as far apart as they look from a typical angle. */
function apart(a: { r: number; theta: number }, b: { r: number; theta: number }): number {
  const dx = a.r * Math.cos(a.theta) - b.r * Math.cos(b.theta);
  const dy = (a.r * Math.sin(a.theta) - b.r * Math.sin(b.theta)) * SPACING_SQUASH;
  return Math.hypot(dx, dy);
}

/** One star's place, from its own seeded stream: hotter classes just past an arm, red dwarfs anywhere. */
function draw(shape: GalaxyShape, classIndex: number, roll: () => number): Omit<GalaxyPlace, 'id' | 'classIndex' | 'skyX' | 'skyY'> {
  if (classIndex <= 0) {
    const r = discRadius(roll, shape.scaleLength * 1.3, 0.12, 0.97);
    const theta = roll() * Math.PI * 2;
    return { r, theta, arm: -1, phase: armPhase(shape, r, theta) };
  }
  // Even along the arms: an arm's length goes as its radius, so a uniform radius is a uniform
  // place along it.
  const r = shape.armInner + 0.04 + (shape.armOuter - shape.armInner - 0.06) * roll();
  const [low, high] = DRIFT[Math.min(DRIFT.length - 1, classIndex)] ?? [0, 0];
  const gap = (Math.PI * 2) / shape.arms;
  const phase = Math.min(gap - 0.12, (low + (high - low) * roll()) * youthWindow(shape, r));
  const arm = Math.min(shape.arms - 1, Math.floor(roll() * shape.arms));
  return { r, theta: armAngle(shape, r, arm) + phase, arm, phase };
}

/**
 * Where each of your stars sits in the galaxy: on the arms for the hot classes, each nearer its
 * arm's leading edge the younger and hotter it is, and red dwarfs anywhere in the disc.
 *
 * Each star is drawn from a stream seeded by its id, and keeps clear of the stars before it, so
 * adding a star never moves one already placed.
 */
export function galaxyOf(sky: readonly StarRecord[], seed: number, shape: GalaxyShape = GALAXY): Galaxy {
  const stars: GalaxyPlace[] = [];
  // Hashed on its own first: `mix` hashes only the two values xor'd, so mixing the id straight
  // into a lightly salted seed gave one save's third star another save's second.
  const base = mix(seed, 0x6a1a);
  for (const record of sky) {
    const classIndex = classOfRecord(record);
    const roll = rng(mix(base, record.id));
    let best: ReturnType<typeof draw> | null = null;
    let bestDistance = -1;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const candidate = draw(shape, classIndex, roll);
      let nearest = Infinity;
      for (const other of stars) nearest = Math.min(nearest, apart(candidate, other));
      if (nearest >= SPACING) {
        best = candidate;
        break;
      }
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = candidate;
      }
    }
    // A crowded galaxy takes the emptiest place it found rather than refusing a star.
    const place = best ?? draw(shape, classIndex, roll);
    stars.push({ id: record.id, classIndex, ...place, skyX: record.x, skyY: record.y });
  }
  return { stars, shape: { ...shape, seed: mix(shape.seed, seed) } };
}

// -------------------------------------------------------------------- the population

/** The four kinds of star the view makes up, in the order the shader reads them. */
export const KIND = { disc: 0, young: 1, bulge: 2, halo: 3 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** What share of the population each kind is. The young are only lit while they are young. */
export const SHARES: Readonly<Record<keyof typeof KIND, number>> = { disc: 0.5, young: 0.26, bulge: 0.16, halo: 0.08 };

/**
 * Most young stars are born together, in associations, so an arm is a string of knots rather
 * than a smooth line. Each young star belongs to one of a fixed number of them, so a phone's
 * knots are a desktop's with fewer stars in each. They are thin across their orbit, so the inner
 * edge of one keeps pace with the outer and a knot stays a knot for an hour of watching.
 */
const CLUSTERED = 0.72;
const KNOTS = 360;
const KNOT_DEPTH = 0.005;
const KNOT_LENGTH = 0.013;

/** Near enough a normal deviate, of unit spread: the sum of three rolls. */
function deviate(roll: () => number): number {
  return (roll() + roll() + roll() - 1.5) * 2;
}

export interface Population {
  count: number;
  /** Four floats a star: radius in the plane, angle at time zero, height above the plane, kind. */
  orbit: Float32Array;
  /** Four floats a star: brightness 0..1, colour 0..1 within its kind, when it moves in the reveal 0..1, and how far along the sky's band it starts, 0..1. */
  look: Float32Array;
  /** Two floats a star: where it starts in the sky. Across the band for the disc; a point in the sky's disc for the rest. */
  start: Float32Array;
}

/** Where the bulge is cut off, in disc radii: past it, its stars are the disc's and the halo's. */
const BULGE_REACH = 0.32;

/** A point on a sphere, uniformly. */
function onSphere(roll: () => number): [number, number, number] {
  const z = 2 * roll() - 1;
  const a = roll() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - z * z));
  return [s * Math.cos(a), s * Math.sin(a), z];
}

/**
 * The stars the view makes up: an old disc that crowds into the arms, young stars that light as
 * the arms pass, a bulge, and a thin halo.
 *
 * Each star comes from its own stream, so a smaller population is the start of a larger one:
 * a phone draws the first six thousand of the same galaxy a desktop draws twenty thousand of.
 */
export function populationOf(shape: GalaxyShape, count: number): Population {
  const n = Math.max(0, Math.floor(count));
  const orbit = new Float32Array(n * 4);
  const look = new Float32Array(n * 4);
  const start = new Float32Array(n * 2);
  const disc = SHARES.disc;
  const young = disc + SHARES.young;
  const bulge = young + SHARES.bulge;

  for (let i = 0; i < n; i++) {
    const roll = rng(mix(shape.seed, i));
    const which = roll();
    let r: number;
    let theta = roll() * Math.PI * 2;
    let z: number;
    let kind: Kind;
    let brightness: number;
    // Sky brightness is a power law: a few bright, most faint. The young are brighter, and the
    // halo is the faintest thing there.
    if (which < disc) {
      kind = KIND.disc;
      r = discRadius(roll, shape.scaleLength, 0.015, 1.08);
      // Laplacian: most stars near the plane, a few well out of it, and thicker further out.
      z = (roll() < 0.5 ? -1 : 1) * -Math.log(Math.max(1e-6, roll())) * shape.thickness * (0.7 + 0.8 * r);
      brightness = Math.pow(roll(), 2.6);
    } else if (which < young) {
      kind = KIND.young;
      if (roll() < CLUSTERED) {
        const knot = rng(mix(mix(shape.seed, 0x4b4e), Math.floor(roll() * KNOTS)));
        const middle = discRadius(knot, shape.scaleLength * 1.6, shape.armInner * 0.9, shape.armOuter);
        r = Math.max(shape.armInner * 0.85, middle + deviate(roll) * KNOT_DEPTH);
        theta = knot() * Math.PI * 2 + (deviate(roll) * KNOT_LENGTH) / middle;
      } else {
        r = discRadius(roll, shape.scaleLength * 1.6, shape.armInner * 0.85, shape.armOuter * 1.02);
      }
      z = (roll() < 0.5 ? -1 : 1) * -Math.log(Math.max(1e-6, roll())) * shape.youngThickness;
      brightness = Math.pow(roll(), 1.6);
    } else if (which < bulge) {
      kind = KIND.bulge;
      // A Hernquist bulge: the mass inside s goes as s^2 / (s + a)^2, which inverts in closed form.
      // Drawn from the mass inside the cut rather than clamped to it, which would pile the tail
      // into a shell at the cut.
      const reach = BULGE_REACH / (BULGE_REACH + shape.bulge);
      const u = reach * Math.sqrt(roll());
      const s = (shape.bulge * u) / (1 - u);
      const [x, y, h] = onSphere(roll);
      r = s * Math.hypot(x, y);
      theta = Math.atan2(y, x);
      z = s * h * shape.bulgeFlattening;
      brightness = Math.pow(roll(), 3);
    } else {
      kind = KIND.halo;
      // Thinning as 1/s^3, so equal numbers in every factor of radius.
      const s = 0.12 * Math.pow(shape.halo / 0.12, roll());
      const [x, y, h] = onSphere(roll);
      r = s * Math.hypot(x, y);
      theta = Math.atan2(y, x);
      z = s * h * 0.85;
      brightness = Math.pow(roll(), 3.6);
    }

    orbit[i * 4] = r;
    orbit[i * 4 + 1] = theta;
    orbit[i * 4 + 2] = z;
    orbit[i * 4 + 3] = kind;

    look[i * 4] = brightness;
    look[i * 4 + 1] = roll();
    // The outer disc settles last, as a disc does.
    look[i * 4 + 2] = Math.min(1, 0.65 * roll() + 0.35 * Math.min(1, r));
    // Spread along the sky's band so that, with the angle round the disc, it falls evenly along it:
    // the projection of a point on a sphere onto a line is uniform (Archimedes), and this is that
    // sphere's radius seen from above.
    const along = roll();
    look[i * 4 + 3] = Math.sqrt(Math.max(0, 1 - along * along));

    if (kind === KIND.disc || kind === KIND.young) {
      // Across the band: the sky's own spread, a triangle either side of its middle line.
      start[i * 2] = 0;
      start[i * 2 + 1] = roll() + roll() - 1;
    } else {
      // Anywhere in the sky's disc, evenly by area.
      const a = roll() * Math.PI * 2;
      const d = Math.sqrt(roll());
      start[i * 2] = Math.cos(a) * d;
      start[i * 2 + 1] = Math.sin(a) * d;
    }
  }
  return { count: n, orbit, look, start };
}
