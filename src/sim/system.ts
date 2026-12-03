import { mix, type Cloud } from './clouds';
import { IGNITION_STAGE, stageIndexById, stageIndexFor } from './stages';
import type { GameState } from './state';

/**
 * What a run makes on the way besides the star: its moons, a ring system if it keeps one, and
 * the two places where you get to say what kind of body it is.
 *
 * **Forks.** At the Planet you choose an ocean world or a desert; at the Gas Giant, a ring
 * system or a family of moons. They are offers, not questions: each is already answered by
 * the cloud's own leaning, half one way and half the other, and the caption only says which
 * and lets you change it while the body is at that stage. Nothing waits on them, and none of
 * it touches the economy. There is no better answer, so there is nothing to optimise: they
 * are how one star differs from the next, kept with it in your sky.
 *
 * **The system.** A protoplanet keeps the first rock it catches as a moon, a planet two. From
 * the gas giant on the fork decides: rings and the two moons it already had, or a family of
 * five. Rings do not survive ignition — the new star's light clears the dust — and the moons
 * do: from First Light on they are the new star's planets.
 */

export type WorldFork = 'ocean' | 'desert';
export type GiantFork = 'rings' | 'moons';

export interface Forks {
  world?: WorldFork;
  giant?: GiantFork;
}

export type ForkId = keyof Forks;

const PROTOPLANET = stageIndexById('protoplanet');
const PLANET = stageIndexById('planet');
const GAS_GIANT = stageIndexById('gasGiant');

/** The stage at which each fork is yours to choose. */
export const FORK_STAGE: Record<ForkId, number> = { world: PLANET, giant: GAS_GIANT };

export const FORK_OPTIONS = {
  world: ['ocean', 'desert'],
  giant: ['rings', 'moons'],
} as const satisfies Record<ForkId, readonly string[]>;

/** A cloud's leaning on a fork nobody chose: half of all clouds go each way. */
function leaning(cloud: Cloud, salt: number): number {
  return mix(cloud.seed, salt) / 4294967296;
}

export function worldOf(cloud: Cloud): WorldFork {
  return cloud.forks?.world ?? (leaning(cloud, 0x77a1) < 0.5 ? 'ocean' : 'desert');
}

export function giantOf(cloud: Cloud): GiantFork {
  return cloud.forks?.giant ?? (leaning(cloud, 0x61a7) < 0.5 ? 'rings' : 'moons');
}

/** The fork open at a stage: offered for as long as the body is at that stage. */
export function openFork(cloud: Cloud | null, stage: number): ForkId | null {
  if (!cloud) return null;
  if (stage === FORK_STAGE.world) return 'world';
  if (stage === FORK_STAGE.giant) return 'giant';
  return null;
}

/** Answer a fork. Only the open one, and only with one of its own options. */
export function chooseFork(s: GameState, fork: ForkId, option: string): boolean {
  const cloud = s.cloud;
  if (!cloud || openFork(cloud, stageIndexFor(s.totalMassEver)) !== fork) return false;
  if (!(FORK_OPTIONS[fork] as readonly string[]).includes(option)) return false;
  cloud.forks = { ...cloud.forks, [fork]: option };
  return true;
}

export interface SystemState {
  /** How many moons orbit the body. */
  moons: number;
  /** Whether it has a ring system. */
  rings: boolean;
}

/** The system round the body at a stage. */
export function systemAt(cloud: Cloud | null, stage: number): SystemState {
  if (!cloud || stage < PROTOPLANET) return { moons: 0, rings: false };
  if (stage === PROTOPLANET) return { moons: 1, rings: false };
  if (stage === PLANET) return { moons: 2, rings: false };
  const giant = giantOf(cloud);
  return { moons: giant === 'moons' ? 5 : 2, rings: giant === 'rings' && stage < IGNITION_STAGE };
}

/** The forks as a line about a star in your sky: "an ocean world, then a ringed giant". */
export function systemWords(world: WorldFork | undefined, giant: GiantFork | undefined): string {
  if (!world || !giant) return '';
  return `${world === 'ocean' ? 'An ocean world' : 'A desert world'}, then ${giant === 'rings' ? 'a ringed giant' : 'a giant with five moons'}`;
}
