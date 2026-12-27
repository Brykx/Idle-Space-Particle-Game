import { stageAt, stageIndexFor } from './stages';
import type { GameState } from './state';
import { holeSuns } from './hole';
import { lifeProgress, rungIndexById } from './life';

/**
 * Rare sights: things that pass through by themselves, now and then, for whoever is watching.
 *
 * A meteor stream crossing the field, a comet swinging round the body and away, a planet with no
 * star passing through, something striking the body hard enough to scar it, a flare thrown off
 * a star's limb, a nova brightening for a while in the sky behind. Nothing to click and nothing
 * to collect them for: they do not touch the economy, they happen only while the page is in
 * front of someone, and they are never made up for afterwards. Being present is meant to be
 * pleasant and never required, and this is the pleasant half of that sentence: something the
 * person who was looking saw, and the Journal remembers they saw it.
 *
 * They are rare on purpose. The ordinary ones together come about once every ten minutes of
 * watching, and never two within a few minutes of each other. Two more are once in a long
 * while, ten hours of watching or so, and the Journal does not name them until they have come.
 *
 * And at a world with life on it, a few of its own, as satellites see them on Earth: a bloom of
 * plankton, a milky sea, an aurora, lightning on the night side, and from Minds on, a launch.
 */

export type SightKind =
  | 'meteors'
  | 'comet'
  | 'wanderer'
  | 'impact'
  | 'flare'
  | 'nova'
  | 'swallowed'
  | 'merger'
  | 'torn'
  | 'heard'
  | 'bloom'
  | 'milkySea'
  | 'aurora'
  | 'lightning'
  | 'launch';

/** Rare, or once in a long while: the second kind are not named in the Journal until seen. */
export type SightTier = 'rare' | 'rarest';

export interface SightDef {
  kind: SightKind;
  /** What the whisper and the Journal call it. */
  name: string;
  /** A line about it, for the Journal. */
  about: string;
  /** Mean seconds of watching between two of these, where it can happen at all. */
  every: number;
  /** Whether it is motion. Reduced motion leaves these out. */
  moves: boolean;
  tier: SightTier;
  /** It can only happen once there is a black hole, and the Journal keeps quiet about it until then. */
  needsHole?: boolean;
  /** It can only happen at a world with life on it, and the Journal keeps quiet about it until there is one. */
  needsLife?: boolean;
}

export const SIGHT_LIST: readonly SightDef[] = [
  {
    kind: 'meteors',
    name: 'A meteor stream',
    about: 'Grit from a comet that broke up long ago, crossing the field all at once.',
    every: 1200,
    moves: true,
    tier: 'rare',
  },
  {
    kind: 'comet',
    name: 'A comet',
    about: 'Ice from the edge of the cloud, falling round the body once and away again.',
    every: 2400,
    moves: true,
    tier: 'rare',
  },
  {
    kind: 'wanderer',
    name: 'A wanderer',
    about: 'A planet with no star of its own, passing through and pulling the dust after it.',
    every: 3000,
    moves: true,
    tier: 'rare',
  },
  {
    kind: 'impact',
    name: 'An impact',
    about: 'Something big enough to leave a mark, striking the surface. The scar takes a while to fade.',
    every: 2400,
    moves: true,
    tier: 'rare',
  },
  {
    kind: 'flare',
    name: 'A flare',
    about: "A loop of the star's own gas, thrown off its limb.",
    every: 1800,
    moves: true,
    tier: 'rare',
  },
  {
    kind: 'nova',
    name: 'A nova',
    about: "Somebody else's star, flaring for a while a long way off.",
    every: 3600,
    moves: false,
    tier: 'rare',
  },
  {
    kind: 'swallowed',
    name: 'A wanderer, swallowed',
    about: 'A planet with no star of its own that came too close to yours, and fell in.',
    every: 36000,
    moves: true,
    tier: 'rarest',
  },
  {
    kind: 'merger',
    name: 'Two stars, becoming one',
    about: 'Far off, a pair of stars spiralling together, and their light spreading through the dust around them.',
    every: 36000,
    moves: false,
    tier: 'rarest',
  },
  {
    kind: 'torn',
    name: 'A star, torn apart',
    about: 'A star that came too close to the hole. Half of it fell back and lit the disc; the rest was flung away.',
    every: 3000,
    moves: true,
    tier: 'rare',
    needsHole: true,
  },
  {
    kind: 'heard',
    name: 'Two black holes, becoming one',
    about: 'Nothing to see: a ripple in space itself, rising as they close. First heard on 14 September 2015.',
    every: 36000,
    moves: false,
    tier: 'rarest',
    needsHole: true,
  },
  // At a living world. Life comes after the hole, so each of these needs one too, and the
  // Journal names none of them before there is life to see them by.
  {
    kind: 'aurora',
    name: 'An aurora',
    about: "Curtains of light round a pole, where the star's wind meets the world's own field and the air glows.",
    every: 3600,
    moves: false,
    tier: 'rare',
    needsHole: true,
    needsLife: true,
  },
  {
    kind: 'lightning',
    name: 'Lightning',
    about: 'A storm on the night side, lit from inside by its own lightning.',
    every: 3600,
    moves: true,
    tier: 'rare',
    needsHole: true,
    needsLife: true,
  },
  {
    kind: 'bloom',
    name: 'A plankton bloom',
    about: 'Turquoise swirls on the sea: more small things eating light than the water can hide, as satellites see them every spring.',
    every: 3600,
    moves: false,
    tier: 'rare',
    needsHole: true,
    needsLife: true,
  },
  {
    kind: 'launch',
    name: 'A launch',
    about: 'Something leaving the world on a line of fire, faster and faster, until it is going round.',
    every: 3000,
    moves: true,
    tier: 'rare',
    needsHole: true,
    needsLife: true,
  },
  {
    kind: 'milkySea',
    name: 'A milky sea',
    about: 'The sea glowing at night for mile after mile, with bacteria that make their own light. Sailors told of it for centuries; satellites have seen it too.',
    every: 36000,
    moves: false,
    tier: 'rarest',
    needsHole: true,
    needsLife: true,
  },
];

/**
 * Where on life's ladder each of the living world's own sights can first come: storms and
 * aurorae from the start, blooms once something eats light, a milky sea once there are complex
 * cells for its bacteria to live on, and launches once there are towns to launch them from.
 */
export const LIFE_SIGHTS_FROM: Partial<Record<SightKind, number>> = {
  aurora: 0,
  lightning: 0,
  bloom: rungIndexById('light'),
  milkySea: rungIndexById('complexCells'),
  launch: rungIndexById('minds') + 0.75,
};

/** Whether the Journal lists a sight yet: not one that needs a hole, or life, before there is one, unless seen. */
export function isListed(def: SightDef, s: GameState): boolean {
  if (s.sights[def.kind]) return true;
  if (def.needsHole && s.hole === null) return false;
  if (def.needsLife && s.life === null) return false;
  return true;
}

/** A living world in the middle of the field: where life is on its ladder, and which world it is. */
export interface LivingWorld {
  ladder: number;
  world: 'ocean' | 'desert';
}

/**
 * Where a star can be torn apart rather than swallowed whole: heavy enough for the tides to win
 * (a heavy black hole and up) and below the Hills mass, about a hundred million suns, past which
 * a star like the Sun crosses the horizon before the tides can pull it apart, with no flare.
 */
export const TORN_FROM = 60;
export const HILLS_MASS = 1e8;

/** The bodies with a surface to strike: rock, a world, and the cloud decks of a giant or a brown dwarf. */
const STRUCK: ReadonlySet<string> = new Set(['rock', 'world', 'gas', 'ember']);

export const SIGHTS: Record<SightKind, SightDef> = Object.fromEntries(SIGHT_LIST.map((d) => [d.kind, d])) as Record<
  SightKind,
  SightDef
>;

/** Seconds that must pass after one sight before another, however the dice fall. */
export const SIGHT_GAP = 180;

export interface SightRecord {
  count: number;
  /** Wall-clock ms of the first one seen. */
  first: number;
  last: number;
}

export type SightLog = Partial<Record<SightKind, SightRecord>>;

/**
 * The sights that can happen now: what is in the field decides. `context.life` says the living
 * world is the one in the middle, as it is between stars once there is life, or while it is
 * visited during a run; left out, it is taken to be there between stars whenever there is life.
 */
export function possibleSights(
  s: GameState,
  reducedMotion: boolean,
  context: { life?: LivingWorld | null } = {},
): SightKind[] {
  const living = context.life !== undefined ? context.life : livingWorld(s);
  // Between stars the middle holds the living world, or the hole, or a neutron star being fed,
  // or nothing.
  const body = living
    ? 'world'
    : s.cloud
      ? stageAt(stageIndexFor(s.totalMassEver)).look.body
      : s.hole
        ? 'hole'
        : s.feeding
          ? 'remnant'
          : null;
  const suns = holeSuns(s) ?? 0;
  return SIGHT_LIST.filter((def) => {
    if (reducedMotion && def.moves) return false;
    // A living world's own, each from its rung.
    if (def.needsLife) return living !== null && living.ladder >= (LIFE_SIGHTS_FROM[def.kind] ?? 0);
    // The bombardment is over: nothing strikes a world with life on it.
    if (def.kind === 'impact' && living) return false;
    // Two holes far off, heard rather than seen: anywhere, once you have one of your own.
    if (def.kind === 'heard') return s.hole !== null;
    // Torn by the tides, between a heavy hole and the Hills mass.
    if (def.kind === 'torn') return body === 'hole' && suns >= TORN_FROM && suns < HILLS_MASS;
    // The sky is always there, even between stars.
    if (def.kind === 'nova' || def.kind === 'merger') return true;
    // Only a star has a limb to throw gas from, or the pull to swallow a planet whole.
    if (def.kind === 'flare' || def.kind === 'swallowed') return body === 'star';
    // Something to strike, with a surface to scar.
    if (def.kind === 'impact') return body !== null && STRUCK.has(body);
    // A comet or a wanderer needs something to swing round, and a stream something to cross.
    return body !== null;
  }).map((def) => def.kind);
}

/** The living world, if it is what is in the middle between stars. */
function livingWorld(s: GameState): LivingWorld | null {
  if (!s.life || s.cloud) return null;
  const progress = lifeProgress(s);
  return progress ? { ladder: progress.ladder, world: s.life.world === 'desert' ? 'desert' : 'ocean' } : null;
}

/** The chance of a sight in `dt` seconds of watching: the clock of a process with no memory. */
export function chanceIn(kind: SightKind, dt: number): number {
  return 1 - Math.exp(-Math.max(0, dt) / SIGHTS[kind].every);
}

export function recordSight(s: GameState, kind: SightKind, now: number): void {
  const record = s.sights[kind];
  s.sights[kind] = record ? { ...record, count: record.count + 1, last: now } : { count: 1, first: now, last: now };
}

/** A sight log from a save, keeping only kinds this build has and counts that make sense. */
export function asSightLog(v: unknown): SightLog {
  if (typeof v !== 'object' || v === null) return {};
  const raw = v as Record<string, unknown>;
  const log: SightLog = {};
  for (const def of SIGHT_LIST) {
    const r = raw[def.kind];
    if (typeof r !== 'object' || r === null) continue;
    const { count, first, last } = r as Record<string, unknown>;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) continue;
    if (typeof first !== 'number' || !Number.isFinite(first)) continue;
    log[def.kind] = {
      count: Math.floor(count),
      first,
      last: typeof last === 'number' && Number.isFinite(last) ? Math.max(first, last) : first,
    };
  }
  return log;
}
