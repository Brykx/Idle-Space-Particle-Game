import { mix, type Cloud } from './clouds';
import { LIGHTS, rungIndexById, rungStart, type Life } from './life';
import type { StarRecord } from './sky';
import { IGNITION_STAGE, stageIndexById } from './stages';
import { giantOf, worldOf, type GiantFork, type WorldFork } from './system';

/**
 * A star's planets, as the system view draws them.
 *
 * The run already makes most of a system. It gathers moons on the way — two, or five if the
 * giant took a family of moons — and at First Light they stay, to be the new star's planets.
 * This finishes the thought: those are its first planets, close in and rocky, and every class
 * the star climbs after that leaves one more, further out, from the disc it is still
 * swallowing. Where a planet forms decides what it is — hot rock close in, then a temperate
 * world, then giants past the frost line, then ice giants — and the forks leave their mark: the
 * world you chose leaves a sister world with the same answer, and the giant you chose decides
 * whether the first giant has rings or a family of moons.
 *
 * Cosmetic, like the forks, and worked out from a handful of facts about a star, so any star
 * in the sky has a system without anything new in a save. No names: a planet is what it is.
 */

export type PlanetKind = 'rock' | 'world' | 'giant' | 'ice';

export interface Planet {
  kind: PlanetKind;
  /** Its distance from the star, with the innermost at 1. */
  orbit: number;
  /** Seconds for one orbit in the view: Kepler's, from the innermost's. */
  period: number;
  /** Where on its orbit it starts, in radians. */
  phase: number;
  /** How large to draw it, against the others. Not to scale: nothing in an orrery is. */
  size: number;
  /** Packed RGB. */
  tint: number;
  /** For the shaders: decorrelates two planets of a kind. */
  seed: number;
  /** A temperate world's fork: how far its sea has risen, and how arid its land is. */
  sea: number;
  arid: number;
  /** A giant's: a ring system, or a family of small moons. */
  rings: boolean;
  moons: number;
  /** The world life began on. Only the world's own system has one, and its moons are the world's two. */
  home?: boolean;
  /** How far it is from its star, in astronomical units, where that is known: the world's system says. */
  au?: number;
}

/** The facts a system is worked out from. */
export interface SystemSpec {
  seed: number;
  /** How many moons the run gathered: two, or five. */
  moons: number;
  /** How many classes the star climbed past its first. */
  climbed: number;
  world: WorldFork;
  giant: GiantFork;
}

const TOP_CLASS = stageIndexById('blueSupergiant');

/** More than this is a list, not a system. */
export const MAX_PLANETS = 9;
/** Seconds the innermost planet takes to go round, in the view. */
export const INNER_PERIOD = 30;

const ROCK_TINTS = [0x9a8f86, 0xa0786a, 0x8b8f96, 0xb09a7c, 0x8e7f74];
const GIANT_TINTS = [0xd9a066, 0xc9b48f, 0xc79a78];
const ICE_TINTS = [0x8fb8d8, 0x9fcadb, 0x86a6cf];
/** The planet's own colour, which a world takes its seas and land from. */
const WORLD_TINT = 0x6fa8dc;

/** Mulberry32: the same star draws the same system every time. */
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

/** What the planet formed `index`th is, given how many of the first were moons. */
function kindAt(index: number, moons: number): PlanetKind {
  if (index < moons) return 'rock';
  if (index === moons) return 'world';
  if (index <= moons + 2) return 'giant';
  return 'ice';
}

/** A star's planets, innermost first, which is also the order they formed in. */
export function planetsOf(spec: SystemSpec): Planet[] {
  const next = random(mix(spec.seed, 0x91a4));
  const count = Math.min(MAX_PLANETS, Math.max(0, Math.floor(spec.moons)) + Math.max(0, Math.floor(spec.climbed)));
  const planets: Planet[] = [];
  let orbit = 1;
  for (let i = 0; i < count; i++) {
    const kind = kindAt(i, spec.moons);
    if (i > 0) {
      // Each orbit half as far again as the last, or a little more, as real systems space
      // themselves; and a wider gap where the giants begin, past the frost line, where a belt
      // of what never became a planet would be.
      orbit *= 1.45 + next() * 0.35;
      if (kind === 'giant' && kindAt(i - 1, spec.moons) !== 'giant') orbit *= 1.5;
    }
    const pick = (tints: number[]): number => tints[Math.floor(next() * tints.length)] ?? (tints[0] as number);
    const first = kind === 'giant' && kindAt(i - 1, spec.moons) !== 'giant';
    planets.push({
      kind,
      orbit,
      period: INNER_PERIOD * Math.pow(orbit, 1.5),
      phase: next() * Math.PI * 2,
      size: kind === 'rock' ? 0.45 + next() * 0.25 : kind === 'world' ? 0.85 : kind === 'giant' ? 1.6 + next() * 0.4 : 1.15 + next() * 0.2,
      tint: kind === 'rock' ? pick(ROCK_TINTS) : kind === 'world' ? WORLD_TINT : kind === 'giant' ? pick(GIANT_TINTS) : pick(ICE_TINTS),
      seed: next() * 100,
      sea: kind === 'world' ? (spec.world === 'ocean' ? 0.08 : -0.16) : 0,
      arid: kind === 'world' && spec.world === 'desert' ? 1 : 0,
      // The first giant is the one the fork decided: rings, or a family of moons.
      rings: first && spec.giant === 'rings',
      moons: first && spec.giant === 'moons' ? 4 : 0,
    });
  }
  return planets;
}

/** The current run's system: its moons, the classes it has climbed so far, and its forks. */
export function systemSpecOf(cloud: Cloud | null, stage: number): SystemSpec | null {
  if (!cloud || stage < IGNITION_STAGE) return null;
  const giant = giantOf(cloud);
  return {
    seed: cloud.seed,
    moons: giant === 'moons' ? 5 : 2,
    // The top of the main sequence is as far as accretion climbs.
    climbed: Math.max(0, Math.min(stage, TOP_CLASS) - IGNITION_STAGE),
    world: worldOf(cloud),
    giant,
  };
}

// ------------------------------------------------------------------------ the world's system

/**
 * The world's own system: the planets of the star a rich cloud made beside it.
 *
 * A run's system is worked out from what the run did, and the world's run did something else:
 * it stopped at the Planet, and the rest of its cloud became its star out of view. So this one
 * is drawn from the star instead, as the systems found round stars like it are: a red dwarf's
 * a tight family of rocky worlds, all of them closer in than Mercury is to the Sun; an orange
 * or a yellow dwarf's a few hot rocks inside, giants past the frost line, and an ice giant or
 * two beyond. The world is where water stays liquid, in the middle of its star's habitable
 * zone, with the two moons it caught as it formed.
 *
 * Everything comes from the star's record — its class, its world's fork and its cloud's seed —
 * so it is the same system every time and nothing new is saved. It is real distances first, in
 * astronomical units, and the view's `orbit` is read from them.
 */

/** The world's star, as its system needs it: its class, its world's fork, and the seed of its cloud. */
export type LifeStar = Pick<StarRecord, 'stage' | 'world' | 'seed'>;

/**
 * What each of life's three stars gives off, in suns, M, K and G: a red dwarf of a fifth of a
 * sun, about M^2.3, and an orange dwarf of 0.7, about M^4.
 */
export const LIGHT_SUNS = [0.0057, 0.24, 1] as const;
/**
 * The habitable zone round the Sun, in AU: from where a world would boil its seas to where no
 * air could keep them liquid (the conservative bounds of Kopparapu 2013). It scales as the
 * square root of a star's light.
 */
export const HABITABLE_AU = [0.99, 1.69] as const;
/** Where water freezes out of the disc round the Sun, in AU, and giants can gather: the frost line. */
export const FROST_AU = 2.7;

/**
 * The world's star as `Life` remembers it, which is the same as its record in the sky: First
 * Life makes the record from the same cloud, its light, its fork and its seed.
 */
export function lifeStarOf(life: Pick<Life, 'light' | 'world' | 'seed'>): LifeStar {
  return { stage: LIGHTS[life.light] ?? 'yellowDwarf', world: life.world, seed: life.seed };
}

/** Which of life's three stars a record is: 0 a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
export function lightOfStar(star: Pick<StarRecord, 'stage'>): number {
  const index = (LIGHTS as readonly string[]).indexOf(star.stage);
  return index < 0 ? 2 : index;
}

/** The habitable zone round one of life's stars, in AU. */
export function habitableZone(light: number): [number, number] {
  const scale = Math.sqrt(LIGHT_SUNS[Math.max(0, Math.min(2, Math.round(light)))] ?? 1);
  return [HABITABLE_AU[0] * scale, HABITABLE_AU[1] * scale];
}

/** Rock that formed cold, and stayed so: grey ice and dust. */
const COLD_TINTS = [0xa9b2bb, 0xb7bdc2, 0x9ea7b1];

/** Each of life's stars, as its system is drawn: how widely its planets are spaced, and how often each kind turns up. */
const SHAPES = [
  // A red dwarf: rocky, tightly spaced, as TRAPPIST-1's seven are; a giant is rare round one.
  { step: [1.28, 0.24], inside: [2, 3], mars: 0.5, outside: [1, 2], giants: 0, giant2: 0, ice: 0.15 },
  { step: [1.45, 0.35], inside: [1, 2], mars: 0.4, outside: [0, 1], giants: 0.85, giant2: 0.2, ice: 0.5 },
  // A yellow dwarf: like the Sun's, more or less.
  { step: [1.45, 0.35], inside: [1, 2], mars: 0.75, outside: [0, 0], giants: 1, giant2: 0.8, ice: 0.7 },
] as const;

/**
 * The planets round the world's star, innermost first, with the world among them.
 *
 * The world is the one with `home`: it sits in the middle of the habitable zone, where the
 * Earth is in the Sun's, and keeps its two moons. Inside it are hot rocks. Just outside, often,
 * a small cold desert like Mars, which can hold air and water if anything gives it some. Past
 * the frost line the giants, each with moons of its own, the first sometimes ringed; and
 * furthest out an ice giant.
 */
export function lifeSystemOf(star: LifeStar): Planet[] {
  const light = lightOfStar(star);
  const shape = SHAPES[light] ?? SHAPES[2];
  const scale = Math.sqrt(LIGHT_SUNS[light] ?? 1);
  const next = random(mix(star.seed ?? 1, 0x11fe5));
  const between = (lo: number, hi: number): number => lo + next() * (hi - lo);
  const count = (range: readonly [number, number]): number => range[0] + Math.floor(next() * (range[1] - range[0] + 1));
  const step = (): number => shape.step[0] + next() * shape.step[1];
  const pick = (tints: readonly number[]): number => tints[Math.floor(next() * tints.length)] ?? (tints[0] as number);

  type Draft = Omit<Planet, 'orbit' | 'period'> & { au: number };
  const make = (kind: PlanetKind, au: number, size: number, tint: number, extra: Partial<Planet> = {}): Draft => ({
    kind,
    au,
    phase: next() * Math.PI * 2,
    size,
    tint,
    seed: next() * 100,
    sea: 0,
    arid: 0,
    rings: false,
    moons: 0,
    ...extra,
  });

  // The world, a little outside the inner edge of its zone, as the Earth is.
  const home = scale * between(1.0, 1.25);
  const world = make('world', home, 0.9, WORLD_TINT, {
    home: true,
    moons: 2,
    sea: star.world === 'desert' ? -0.16 : 0.08,
    arid: star.world === 'desert' ? 1 : 0,
  });

  // Inside it, hot rock, each closer in by the system's own spacing.
  const inside: Draft[] = [];
  let au = home;
  for (let i = count(shape.inside); i > 0; i--) {
    au /= step();
    inside.unshift(make('rock', au, between(0.42, 0.66), pick(ROCK_TINTS)));
  }

  // Outside it: a cold desert, often, and for a red dwarf more cold rock.
  const outside: Draft[] = [];
  au = home;
  if (next() < shape.mars) {
    au *= step();
    outside.push(make('world', au, between(0.55, 0.68), WORLD_TINT, { sea: -0.16, arid: 1 }));
  }
  for (let i = count(shape.outside); i > 0; i--) {
    au *= step();
    outside.push(make('rock', au, between(0.45, 0.65), pick(COLD_TINTS)));
  }

  // Past the frost line, and a wider gap before it, where a belt would be: the giants.
  const frost = FROST_AU * scale;
  const giants = next() < shape.giants ? 1 + (next() < shape.giant2 ? 1 : 0) : 0;
  for (let g = 0; g < giants; g++) {
    au = g === 0 ? Math.max(au * step() * 1.5, frost * between(1.5, 2.1)) : au * between(1.7, 2.0);
    const ringed = g === 0 && next() < 0.45;
    outside.push(
      make('giant', au, between(1.6, 2.0), pick(GIANT_TINTS), {
        rings: ringed,
        moons: ringed ? 2 : 3 + Math.floor(next() * 2),
      }),
    );
  }
  if (next() < shape.ice) {
    au = Math.max(au * between(1.8, 2.3), frost * 3);
    outside.push(make('ice', au, between(1.15, 1.35), pick(ICE_TINTS), { moons: 1 + Math.floor(next() * 2) }));
  }

  const drafts = [...inside, world, ...outside].slice(0, MAX_PLANETS);
  const innermost = drafts[0]?.au ?? home;
  return drafts.map((draft) => {
    const orbit = draft.au / innermost;
    return { ...draft, orbit, period: INNER_PERIOD * Math.pow(orbit, 1.5) };
  });
}

// ------------------------------------------------------------------------ coming alive

/**
 * Leaving: from the world to its moons and planets, one by one.
 *
 * Something leaves the world and does not fall back, and over the rung's two days the bodies
 * round its star come alive: the world's two moons first, then its planets, nearest first.
 * Each shows lights first, on its night side or on the moons of a giant, coming up from one to
 * many; and on those that can hold air and water, colour after, spreading.
 *
 * All of it is a pure function of the seconds since First Life, like the rest of life, so time
 * away lands in the right place and one long step is many short ones. Rock thrown off by impacts
 * might carry life between planets, but nothing here is natural: what lights them is minds.
 */

const HOUR = 3600;
const LEAVING = rungIndexById('leaving');
/** Seconds from First Life to Leaving, and to the end of it. */
export const LEAVING_FROM = rungStart(LEAVING);
export const LEAVING_TO = rungStart(LEAVING + 1);
/** Hours into Leaving at which the world's two moons light, once the first glints are in orbit. */
const MOON_HOURS = [4, 9] as const;
/** Hours into Leaving across which the planets light, nearest first. */
const PLANETS_FROM_HOURS = 14;
const PLANETS_TO_HOURS = 40;
/** Hours a body's lights take to come up, from the first to all of them. */
export const LIGHTS_RISE_HOURS = 2;
/** Hours after a body's lights that colour starts on it, if it can hold any, and the most it takes to spread. */
const COLOUR_AFTER_HOURS = 2;
const COLOUR_SPREAD_HOURS = 10;

const MINDS = rungIndexById('minds');
const LAND = rungIndexById('land');

/** One body round the world's star: a planet, or one of the world's two moons. */
export interface LifeBody {
  /** The planet it is, or that it goes round: its index in the system. */
  planet: number;
  /** Which of the world's moons, or null for the planet itself. */
  moon: number | null;
  /** Seconds after First Life at which it counts as alive: when its first lights come on. 0 for the world. */
  from: number;
  /** Whether it can hold colour: only a world with air and water can. */
  holds: boolean;
}

/** How alive a body looks: its lights, and the colour on it, each 0..1. */
export interface Aliveness {
  lights: number;
  colour: number;
}

const ramp = (t: number, from: number, to: number): number => {
  const x = Math.min(1, Math.max(0, (t - from) / Math.max(1e-9, to - from)));
  return x * x * (3 - 2 * x);
};

/**
 * Every body round the world's star, in the order life reaches it: the world, its two moons,
 * then the planets, nearest to the world first, by the ratio of their distances from the star.
 */
export function lifeBodiesOf(planets: readonly Planet[]): LifeBody[] {
  const homeIndex = planets.findIndex((p) => p.home);
  if (homeIndex < 0) return [];
  const home = planets[homeIndex] as Planet;
  const bodies: LifeBody[] = [{ planet: homeIndex, moon: null, from: 0, holds: true }];
  for (let k = 0; k < home.moons; k++) {
    const hours = MOON_HOURS[k] ?? MOON_HOURS[1] + 3 * (k - 1);
    bodies.push({ planet: homeIndex, moon: k, from: LEAVING_FROM + hours * HOUR, holds: false });
  }
  const others = planets
    .map((planet, index) => ({ planet, index }))
    .filter(({ index }) => index !== homeIndex)
    .sort(
      (a, b) =>
        Math.abs(Math.log(a.planet.orbit / home.orbit)) - Math.abs(Math.log(b.planet.orbit / home.orbit)) || a.index - b.index,
    );
  others.forEach(({ planet, index }, i) => {
    const f = others.length > 1 ? i / (others.length - 1) : 0;
    const hours = PLANETS_FROM_HOURS + (PLANETS_TO_HOURS - PLANETS_FROM_HOURS) * f;
    bodies.push({ planet: index, moon: null, from: LEAVING_FROM + hours * HOUR, holds: planet.kind === 'world' });
  });
  return bodies;
}

/**
 * How alive a body looks `seconds` after First Life. The world has colour as its land is covered,
 * through Land, and lights as minds spread over it, through Minds; everything else lights in its
 * turn through Leaving, and a world that can hold colour takes it on a little after.
 */
export function alivenessAt(body: LifeBody, seconds: number): Aliveness {
  if (body.from === 0 && body.moon === null) {
    return {
      lights: ramp(seconds, rungStart(MINDS), rungStart(MINDS + 1)),
      colour: ramp(seconds, rungStart(LAND), rungStart(LAND + 1)),
    };
  }
  const colourFrom = body.from + COLOUR_AFTER_HOURS * HOUR;
  const colourTo = Math.max(colourFrom + HOUR, Math.min(colourFrom + COLOUR_SPREAD_HOURS * HOUR, LEAVING_TO));
  return {
    lights: ramp(seconds, body.from, body.from + LIGHTS_RISE_HOURS * HOUR),
    colour: body.holds ? ramp(seconds, colourFrom, colourTo) : 0,
  };
}

/**
 * How many worlds round its star are alive, of how many there are: the world, its two moons and
 * its other planets. The caption's count during Leaving: one until then, all of them by its end.
 */
export function worldsAlive(star: LifeStar, seconds: number): { alive: number; total: number } {
  const bodies = lifeBodiesOf(lifeSystemOf(star));
  return { alive: bodies.filter((body) => seconds >= body.from).length, total: bodies.length };
}

/** "4 of 9 worlds": the caption's count during Leaving, as spread.ts words the stars after it. */
export function worldsWords(count: { alive: number; total: number }): string {
  return `${count.alive} of ${count.total} ${count.total === 1 ? 'world' : 'worlds'}`;
}
