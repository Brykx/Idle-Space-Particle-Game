import { stageAt, stageIndexFor } from './stages';
import type { GameState } from './state';

/**
 * Rare sights: things that pass through by themselves, now and then, for whoever is watching.
 *
 * A meteor stream crossing the field, a comet swinging round the body and away, a flare thrown
 * off a star's limb, a nova brightening for a while in the sky behind. Nothing to click and
 * nothing to collect them for: they do not touch the economy, they happen only while the page
 * is in front of someone, and they are never made up for afterwards. Being present is meant to
 * be pleasant and never required, and this is the pleasant half of that sentence: something
 * the person who was looking saw, and the Journal remembers they saw it.
 *
 * They are rare on purpose. All four together come about once every ten minutes of watching,
 * and never two within a few minutes of each other.
 */

export type SightKind = 'meteors' | 'comet' | 'flare' | 'nova';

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
}

export const SIGHT_LIST: readonly SightDef[] = [
  {
    kind: 'meteors',
    name: 'A meteor stream',
    about: 'Grit from a comet that broke up long ago, crossing the field all at once.',
    every: 1200,
    moves: true,
  },
  {
    kind: 'comet',
    name: 'A comet',
    about: 'Ice from the edge of the cloud, falling round the body once and away again.',
    every: 2400,
    moves: true,
  },
  {
    kind: 'flare',
    name: 'A flare',
    about: "A loop of the star's own gas, thrown off its limb.",
    every: 1800,
    moves: true,
  },
  {
    kind: 'nova',
    name: 'A nova',
    about: "Somebody else's star, flaring for a while a long way off.",
    every: 3600,
    moves: false,
  },
];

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

/** The sights that can happen now: what is in the field decides. */
export function possibleSights(s: GameState, reducedMotion: boolean): SightKind[] {
  const body = s.cloud ? stageAt(stageIndexFor(s.totalMassEver)).look.body : null;
  return SIGHT_LIST.filter((def) => {
    if (reducedMotion && def.moves) return false;
    // The sky is always there, even between stars.
    if (def.kind === 'nova') return true;
    // Only a star has a limb to throw gas from.
    if (def.kind === 'flare') return body === 'star';
    // A comet needs something to swing round, and a stream something to cross in front of.
    return body !== null;
  }).map((def) => def.kind);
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
