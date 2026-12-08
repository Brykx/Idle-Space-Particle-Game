import { mix, type Cloud } from './clouds';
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
