import { drawOffers, isSpent, mix, type Cloud } from './clouds';
import { HOLE_LIMIT, closeFeeding, holeSuns, isFeeding } from './hole';
import { endWorldRun, type StarRecord } from './sky';
import { stageAt, stageIndexById } from './stages';
import type { GameState } from './state';
import { worldOf, type WorldFork } from './system';

/**
 * Life: what comes after the hole.
 *
 * In every run until now, the body you grew became the star. Once the hole has climbed to the
 * end of its ladder — the quasars long quiet, the galaxy old and rich — the clouds hold what
 * your stars made: carbon and nitrogen from the ones let go as white dwarfs, oxygen,
 * phosphorus and iron from the supernovae. A cloud rich in it makes a star like any other, and
 * this time the run follows something else: a world, forming beside it. At the Planet the run
 * stops. The rain of rock eases, and something in its water starts to copy itself.
 *
 * From then on life climbs a ladder of its own. It is not fed and not tended: it goes on all
 * the time, there or away, and where it is on its ladder is an exact function of the time
 * since it began — one long step is many short ones, as the hole's growth is. It multiplies
 * nothing, pays nothing and resets nothing. What it gives is the world, changing, and later
 * every star you made, alive.
 *
 * The ladder follows Earth's, because Earth's is the only history of life anyone knows.
 */

// ----------------------------------------------------------------------------- the ladder

export interface LifeRung {
  id: string;
  name: string;
  /** When it happened on Earth, in the Journal's words. Empty where it has not happened. */
  earth: string;
  /**
   * Kinds of life as the rung begins: the caption's number, as mass and then suns were. Null
   * from Leaving on, where the caption counts places instead.
   */
  kinds: number | null;
  /** Hours from this rung to the next. The last rung has nowhere further to go. */
  hours: number;
  /** The line said at the turn. */
  line: string;
  /** What the Journal says about it. */
  blurb: string;
}

export const LIFE_RUNGS: readonly LifeRung[] = [
  {
    id: 'firstLife',
    name: 'First Life',
    earth: 'Earlier still',
    kinds: 1,
    hours: 6,
    line: 'Something in the water is copying itself.',
    blurb: 'Nobody knows how this happens. It only had to happen once. The first thing to copy itself was probably RNA, which can both carry a message and act on it.',
  },
  {
    id: 'cells',
    name: 'Cells',
    earth: 'Perhaps 4.2 billion years ago',
    kinds: 10,
    hours: 12,
    line: 'It has an inside now.',
    blurb: 'A skin, a code, and the machine that reads it. Everything alive on Earth descends from one population of these. DNA, the better store, comes in here.',
  },
  {
    id: 'light',
    name: 'Light',
    earth: 'By 3.4 billion years ago',
    kinds: 100,
    hours: 24,
    line: 'It has learned to eat light.',
    blurb: 'Mats of it along every coast, building mounds a layer at a time. Over everything an orange haze of methane: from far off the young Earth may have looked orange, not blue.',
  },
  {
    id: 'oxygen',
    name: 'Oxygen',
    earth: '2.4 billion years ago',
    kinds: 1e3,
    hours: 36,
    line: 'What it breathes out is changing the air. To most of what lives, it is poison.',
    blurb: 'The haze clears and the sky turns blue, and the land rusts. With the methane gone the air holds less warmth, and the world freezes over, and thaws.',
  },
  {
    id: 'complexCells',
    name: 'Complex Cells',
    earth: 'By 1.6 billion years ago',
    kinds: 3e3,
    hours: 36,
    line: 'Inside one cell, another is living. It will never leave.',
    blurb: 'One cell took in another and did not digest it. Its descendants are in every plant, animal and fungus: the mitochondria that let them breathe.',
  },
  {
    id: 'bodies',
    name: 'Bodies',
    earth: 'About a billion years ago',
    kinds: 1e4,
    hours: 48,
    line: 'Cells have started to stay together.',
    // No colours here or at Land: what eats light here may be purple.
    blurb: 'Seaweed first, then sponges, then soft things that lie on the sea floor and feed. Twice more the world freezes from the poles to the equator, for millions of years at a time, and thaws.',
  },
  {
    id: 'eyes',
    name: 'Eyes',
    earth: '539 million years ago',
    kinds: 3e4,
    hours: 48,
    line: 'Something has eyes.',
    blurb: 'In a few tens of millions of years nearly every kind of animal body there is appears: shells, legs, jaws and eyes. The first reefs.',
  },
  {
    id: 'land',
    name: 'Land',
    earth: '470 million years ago',
    kinds: 3e5,
    hours: 72,
    line: 'Life has come out of the sea.',
    blurb: 'Plants first, small and low, then insects, then forests. On Earth, plants are about four fifths of everything alive, by weight.',
  },
  {
    id: 'flowers',
    name: 'Flowers',
    earth: '130 million years ago',
    kinds: 3e6,
    hours: 72,
    line: 'There are flowers.',
    blurb: 'Flowers and the insects that carry their pollen grew up together. Earth has about nine million kinds of plant, animal and fungus, five and a half million of them insects.',
  },
  {
    id: 'minds',
    name: 'Minds',
    earth: '300,000 years ago',
    kinds: 9e6,
    hours: 24,
    line: 'One kind of life has started to look at the sky. It has names for your stars. Not yours.',
    blurb: 'Fire first, then fields, then lights. The lights on the night side are only the last hundred and fifty years of it.',
  },
  {
    id: 'leaving',
    name: 'Leaving',
    earth: 'From 1957',
    kinds: null,
    hours: 48,
    line: 'Something has left the world, and not fallen back.',
    blurb: 'Rock thrown off by impacts might carry life between planets: Earth has a few hundred meteorites from Mars. Nothing natural crosses between stars in time. Minds do.',
  },
  {
    id: 'yourStars',
    name: 'Your Stars',
    earth: '',
    kinds: null,
    hours: 96,
    line: 'Life has left for your other stars.',
    blurb: "At a tenth of the speed of light a galaxy takes a million years to cross: short, against its age. That is what makes Fermi's question sharp. Where is everybody?",
  },
  {
    id: 'edge',
    name: 'The Edge',
    earth: '',
    kinds: null,
    hours: 0,
    line: 'Nothing further can ever be reached.',
    blurb: 'Even at the speed of light, something leaving now could only ever reach about one galaxy in twenty of those we can see. The rest are being carried off faster than anything can cross.',
  },
];

export const LAST_RUNG = LIFE_RUNGS.length - 1;

/** Seconds from First Life to the start of each rung. */
const RUNG_STARTS: readonly number[] = LIFE_RUNGS.reduce<number[]>((starts, _rung, i) => {
  starts.push(i === 0 ? 0 : (starts[i - 1] as number) + (LIFE_RUNGS[i - 1]?.hours ?? 0) * 3600);
  return starts;
}, []);

/** Seconds from First Life to the start of a rung. */
export function rungStart(index: number): number {
  return RUNG_STARTS[Math.max(0, Math.min(LAST_RUNG, index))] ?? 0;
}

/** Seconds from First Life to the edge: the whole ladder. */
export const LADDER_SECONDS = rungStart(LAST_RUNG);

export function rungIndexById(id: string): number {
  return LIFE_RUNGS.findIndex((rung) => rung.id === id);
}

export interface LifeProgress {
  /** Seconds since First Life. */
  seconds: number;
  /** The rung it is on. */
  index: number;
  /** 0..1 across the rung, in time. 1 on the last. */
  fraction: number;
  /** Rung index plus the fraction: 7.4 is two fifths of the way through Land. */
  ladder: number;
  /** Kinds of life now: log-linear across a rung, flat where the count stops being the story. */
  kinds: number;
  /** Seconds to the next rung, or Infinity on the last. */
  toNext: number;
}

/** Where life is, `seconds` after it began. Exact for any split of the time. */
export function lifeAt(seconds: number): LifeProgress {
  const t = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  let index = 0;
  while (index < LAST_RUNG && t >= rungStart(index + 1)) index++;
  const start = rungStart(index);
  const span = index < LAST_RUNG ? rungStart(index + 1) - start : 0;
  const fraction = span > 0 ? Math.min(1, (t - start) / span) : 1;
  return {
    seconds: t,
    index,
    fraction,
    ladder: index + (index < LAST_RUNG ? fraction : 0),
    kinds: kindsAt(index, fraction),
    toNext: index < LAST_RUNG ? Math.max(0, rungStart(index + 1) - t) : Infinity,
  };
}

/** The last count of kinds at or before a rung. */
function kindsBy(index: number): number {
  for (let i = Math.min(index, LAST_RUNG); i >= 0; i--) {
    const kinds = LIFE_RUNGS[i]?.kinds;
    if (kinds !== null && kinds !== undefined) return kinds;
  }
  return 1;
}

function kindsAt(index: number, fraction: number): number {
  const here = LIFE_RUNGS[index]?.kinds;
  const next = LIFE_RUNGS[index + 1]?.kinds;
  if (here === null || here === undefined) return kindsBy(index);
  if (next === null || next === undefined) return here;
  return Math.pow(10, Math.log10(here) + (Math.log10(next) - Math.log10(here)) * fraction);
}

// ----------------------------------------------------------------------------- the state

export type Origin = 'vents' | 'pools';
export type Leaves = 'green' | 'purple';

/** The three stars that last long enough for life to get anywhere, M, K and G. */
export const LIGHTS = ['redDwarf', 'orangeDwarf', 'yellowDwarf'] as const;
export type LightId = (typeof LIGHTS)[number];

export interface Life {
  /** Id of the star in your sky it lives by: the one its cloud made beside it. */
  star: number;
  /** The world it is on: the answer at its Planet, kept for good. */
  world: WorldFork;
  /** Its star's class, 0 for a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
  light: number;
  /** Seeds the world's look and its leanings, so it is the same world every time. */
  seed: number;
  /** Where it began: at the vents in the deep, or in warm pools on a shore. */
  origin: Origin;
  /** The colour of what eats light. */
  leaves: Leaves;
  /** `playTime` at First Life: the zero of its clock. */
  beganAt: number;
  /** Wall-clock ms at First Life: the day it began. */
  bornAt: number;
}

/** Seconds since First Life, or 0 before it. */
export function lifeSeconds(s: GameState): number {
  return s.life ? Math.max(0, s.playTime - s.life.beganAt) : 0;
}

export function lifeProgress(s: GameState): LifeProgress | null {
  return s.life ? lifeAt(lifeSeconds(s)) : null;
}

// ------------------------------------------------------------------------------- the gate

/**
 * Life can begin once the hole has reached the end of its ladder: nothing more falls in, and
 * the galaxy round it is old, rich and quiet. That is the real order of things — the quasars
 * were brightest about ten billion years ago, and the Sun formed long after.
 */
export function lifeCanBegin(s: GameState): boolean {
  // Weighed with whatever is still falling in, so the feeding that reaches the limit counts.
  return s.life === null && s.hole !== null && (holeSuns(s) ?? 0) >= HOLE_LIMIT * (1 - 1e-9);
}

/**
 * A world gathers more slowly than a star: the Earth took a hundred million years to come
 * together, its Sun about one. So a rich cloud is thin, and its run is a sit-down rather than
 * a minute.
 */
export const RICH_PACE = 0.05;

/**
 * The rich clouds on offer between stars: one for each of the three kinds of star a world can
 * live by for long enough. Drawn from the save's seed and the size of the sky, like every
 * other cloud, so nothing rerolls.
 */
export function richOffers(s: GameState): Cloud[] {
  if (!lifeCanBegin(s) || s.cloud !== null || isFeeding(s)) return [];
  return drawOffers(mix(s.skySeed, 0x11fe), s.sky.length, LIGHTS.length, LIGHTS.length - 1).map((cloud) => ({
    ...cloud,
    rich: true as const,
    star: cloud.ceiling,
    ceiling: 'planet',
    pace: RICH_PACE,
  }));
}

/** Begin the run from one of the rich clouds on offer. */
export function chooseRich(s: GameState, index: number): boolean {
  const cloud = richOffers(s)[index];
  if (!cloud) return false;
  // The last feeding is folded into the hole, as it is when any other cloud is chosen.
  closeFeeding(s);
  s.cloud = cloud;
  s.runStartedAt = s.playTime;
  return true;
}

/** A rich cloud's world is finished, and waits for someone to watch life begin on it. */
export function worldReady(s: GameState): boolean {
  return s.life === null && s.cloud?.rich === true && isSpent(s.cloud, s.totalMassEver);
}

/** The class index of the star a rich cloud makes beside its world: 0 M, 1 K, 2 G. */
export function lightOf(cloud: Pick<Cloud, 'star'>): number {
  const index = LIGHTS.indexOf((cloud.star ?? 'yellowDwarf') as LightId);
  return index < 0 ? 2 : index;
}

/** The stage of the star a light index names. */
export function lightStage(light: number): number {
  return stageIndexById(LIGHTS[Math.max(0, Math.min(LIGHTS.length - 1, Math.round(light)))] ?? 'yellowDwarf');
}

/** Where life began, if nobody said: an ocean world leans to its vents, a desert to its pools. */
export function originOf(world: WorldFork): Origin {
  return world === 'ocean' ? 'vents' : 'pools';
}

/** The colour of its leaves, if nobody said: half of all worlds go each way. */
export function leavesOf(seed: number): Leaves {
  return mix(seed, 0x1eaf) / 4294967296 < 0.5 ? 'green' : 'purple';
}

/** Life, as it begins on a finished world. The game ends the run and places its star. */
export function lifeFor(cloud: Cloud, world: WorldFork, star: number, playTime: number, now: number): Life {
  return {
    star,
    world,
    light: lightOf(cloud),
    seed: cloud.seed,
    origin: originOf(world),
    leaves: leavesOf(cloud.seed),
    beganAt: playTime,
    bornAt: now,
  };
}

/**
 * First Life: the world's run ends, its star joins your sky, and life's clock starts. The game
 * calls this at the turn of the moment, which waits for someone to watch; nothing else does.
 */
export function beginLife(s: GameState, now: number): Life | null {
  const cloud = s.cloud;
  if (!cloud || !worldReady(s)) return null;
  const world = worldOf(cloud);
  const star = endWorldRun(s, now, lightStage(lightOf(cloud)));
  if (!star) return null;
  s.life = lifeFor(cloud, world, star.id, s.playTime, now);
  return s.life;
}

// ------------------------------------------------------------------------------- the forks

export type LifeForkId = 'origin' | 'leaves';

/** The rung at which each fork is yours to change. */
export const LIFE_FORK_RUNG: Record<LifeForkId, number> = {
  origin: rungIndexById('firstLife'),
  leaves: rungIndexById('light'),
};

export const LIFE_FORK_OPTIONS = {
  origin: ['vents', 'pools'],
  leaves: ['green', 'purple'],
} as const satisfies Record<LifeForkId, readonly string[]>;

/** The fork open now: offered for as long as life is on its rung. */
export function openLifeFork(s: GameState): LifeForkId | null {
  const progress = lifeProgress(s);
  if (!progress) return null;
  if (progress.index === LIFE_FORK_RUNG.origin) return 'origin';
  if (progress.index === LIFE_FORK_RUNG.leaves) return 'leaves';
  return null;
}

export function chooseLifeFork(s: GameState, fork: LifeForkId, option: string): boolean {
  if (!s.life || openLifeFork(s) !== fork) return false;
  if (fork === 'origin' && (option === 'vents' || option === 'pools')) {
    s.life.origin = option;
    return true;
  }
  if (fork === 'leaves' && (option === 'green' || option === 'purple')) {
    s.life.leaves = option;
    return true;
  }
  return false;
}

// ------------------------------------------------------------------------------- words

/** "one kind of life", "40 kinds of life", "410,000 kinds of life", "3 million kinds of life". */
export function formatKinds(kinds: number): string {
  if (!Number.isFinite(kinds) || kinds < 1.5) return 'one kind of life';
  if (kinds < 1e6) {
    // Two figures are as much as a count of this is worth.
    const magnitude = Math.pow(10, Math.max(0, Math.floor(Math.log10(kinds)) - 1));
    return `${(Math.round(kinds / magnitude) * magnitude).toLocaleString('en-GB')} kinds of life`;
  }
  const millions = kinds / 1e6;
  const shown = millions < 10 ? (Math.round(millions * 10) / 10).toString() : Math.round(millions).toString();
  return `${shown} million kinds of life`;
}

/** What each light is like for life, as the choose screen says it. */
export const LIGHT_WORDS: Record<LightId, { name: string; line: string }> = {
  yellowDwarf: { name: 'A yellow dwarf', line: 'A Sun: about ten billion years of light like ours.' },
  orangeDwarf: {
    name: 'An orange dwarf',
    line: 'Longer-lived and steadier than the Sun. Perhaps the best light there is for life.',
  },
  redDwarf: {
    name: 'A red dwarf',
    line: 'Dim and red for a trillion years. Its world will keep one face to it, and its plants may be black.',
  },
};

/** The words for each fork's options. */
export const LIFE_FORK_WORDS: Record<LifeForkId, { question: string; options: Record<string, string> }> = {
  origin: {
    question: 'Where it began',
    options: { vents: 'At the vents in the deep', pools: 'In warm pools on a shore' },
  },
  leaves: {
    question: 'What eats light',
    options: { green: 'Green, by chlorophyll', purple: 'Purple, by retinal' },
  },
};

/** Which of your stars made what life is made of, sorted by how each one ended. */
export interface WhatTheyMade {
  /** The white dwarfs, orange to blue-white: carbon and nitrogen, shed in their shells. */
  shells: StarRecord[];
  /** The blue stars' supernovae: oxygen, silicon, sulfur, phosphorus and some of the iron. */
  supernovae: StarRecord[];
  /** The red dwarfs, which have made nothing: none has ever died. */
  embers: StarRecord[];
}

/**
 * What each of your stars gave to the clouds, by how it ended.
 *
 * This is the real order of things, simplified. The rest of the iron came from white dwarfs
 * that exploded long after they formed, and the hydrogen from the first minutes, before any
 * star. The life star is left out: it has given nothing back yet, and it is still shining on
 * its world. A star from a build with a stage this one lacks is left out too, rather than
 * guessed at.
 */
export function whatTheyMade(sky: readonly StarRecord[], lifeStar: number | null): WhatTheyMade {
  const made: WhatTheyMade = { shells: [], supernovae: [], embers: [] };
  for (const star of sky) {
    if (star.id === lifeStar) continue;
    let fate: string | undefined;
    try {
      fate = stageAt(stageIndexById(star.stage)).fate;
    } catch {
      continue;
    }
    if (fate === 'nebula') made.shells.push(star);
    else if (fate === 'supernova') made.supernovae.push(star);
    else if (fate === 'ember') made.embers.push(star);
  }
  return made;
}
