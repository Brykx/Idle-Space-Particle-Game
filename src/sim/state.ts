import { D, type Notation, type Num } from './numbers';
import { UPGRADE_IDS, type UpgradeId } from './upgrades';
import { STARDUST_IDS, type StardustId, type StarRecord } from './sky';
import { firstCloud, mix, type Cloud } from './clouds';
import type { SightLog } from './sights';
import type { Feeding, Hole } from './hole';
import type { Life } from './life';

export const SAVE_VERSION = 7;

export interface Settings {
  notation: Notation;
  /** Maximum live particles. A graphics setting only — it cannot change income. */
  particleBudget: number;
  reducedMotion: boolean;
  /**
   * Fraction of your mass auto-buyers will not touch, so you can save towards something by
   * hand while automation handles the cheap end. 0 means they spend freely.
   */
  autoBuyReserve: number;
  /** Generated ambience. Off until asked for: a game that makes noise uninvited is asking. */
  sound: boolean;
  /** 0..1. */
  volume: number;
}

export interface Stats {
  /** Wall-clock ms when this save was first created. */
  startedAt: number;
  purchases: number;
  /** Longest single absence, in seconds. Achievements read it; nothing else does. */
  longestAway: number;
  exports: number;
  /** Times the far future of your sky has been watched to its end. */
  futuresWatched: number;
}

export interface GameState {
  version: number;
  mass: Num;
  /** Never decreases. Drives unlocks, and later the prestige formula. */
  totalMassEver: Num;
  /** Capital for the energy-side upgrades. Spending it never costs you an element tier. */
  energy: Num;
  totalEnergyEver: Num;
  levels: Record<UpgradeId, number>;
  /**
   * Levels ever bought, per upgrade. Never decreases, not even at a promotion.
   *
   * `levels` is what the economy reads; this is what *investment* reads. They were the same
   * number until Density started resetting, at which point deriving the auto-buy unlock from
   * the current level began confiscating an auto-buyer the player had already earned, once
   * per promotion. Splitting them keeps one rule for every upgrade instead of an exception
   * for the rebased ones.
   */
  levelsEver: Record<UpgradeId, number>;
  /** Seconds of simulated time. The sim's only clock — no wall clock in here. */
  playTime: number;
  /** Highest stage the player has been told about, so each one announces itself once. */
  stageSeen: number;
  /**
   * The ladder stage the rebased upgrade levels belong to.
   *
   * Distinct from `stageSeen`, which is a UI acknowledgement. This one is a simulation fact:
   * it records that the reset has already happened for that stage, so a promotion cannot be
   * applied twice and cannot be missed across a reload.
   */
  rebasedStage: number;
  /**
   * Which currents are allowed to flow. True unless the player is holding one back.
   *
   * It says nothing about whether a current has been *opened* — that is derived from
   * `levelsEver`, so it is not stored twice. A current flows when it is both.
   */
  autoBuy: Record<UpgradeId, boolean>;
  /** Ids of unlocked achievements. Survive a collapse; they record what you did. */
  achievements: string[];

  // --- the run --------------------------------------------------------------------------
  /**
   * The cloud this star is condensing from, or null between stars while the next is chosen.
   * Null is a real state, not a missing value: it is the one moment the field is empty.
   */
  cloud: Cloud | null;
  /** `playTime` when this star's cloud was chosen. */
  runStartedAt: number;

  // --- what a star leaves --------------------------------------------------------------
  /** Seeds every draw this save makes — clouds, names, places in the sky — so none rerolls. */
  skySeed: number;
  /** Every star you have let go, in the order you made them. */
  sky: StarRecord[];
  /**
   * Unspent Stardust. A plain number: it is paid in orders of magnitude, bounded by the
   * cloud, so a lifetime of it fits comfortably in a double.
   */
  stardust: number;
  /** Ever earned. Drives achievements and the "how far have you come" readouts. */
  stardustEver: number;
  stardustLevels: Record<StardustId, number>;
  /** Wall-clock ms at the last save. The one bridge to real time, used for offline catch-up. */
  lastSeen: number;
  settings: Settings;
  stats: Stats;
  /** What rare sights you have seen, and when. A lifetime record: it survives every star. */
  sights: SightLog;

  // --- the black hole ------------------------------------------------------------------
  /** Null until a neutron star from your sky is fed past the limit and let fall. Never let go. */
  hole: Hole | null;
  /**
   * What is falling into the hole, or into the neutron star before First Dark. Only one of a
   * cloud and a feeding is ever under way, except a neutron star waiting at the limit, which
   * can wait through a star for you to let it fall.
   */
  feeding: Feeding | null;

  // --- life -------------------------------------------------------------------------------
  /**
   * Null until First Life, on the world a rich cloud made; then for good. Where it is on its
   * ladder is a function of the time since it began, so nothing else about it is stored.
   */
  life: Life | null;
}

export function initialState(now = Date.now()): GameState {
  const levels = {} as Record<UpgradeId, number>;
  const levelsEver = {} as Record<UpgradeId, number>;
  const autoBuy = {} as Record<UpgradeId, boolean>;
  const stardustLevels = {} as Record<StardustId, number>;
  for (const id of STARDUST_IDS) stardustLevels[id] = 0;
  for (const id of UPGRADE_IDS) {
    levels[id] = 0;
    levelsEver[id] = 0;
    // Flowing is the default. Holding a current back is the exception you opt into.
    autoBuy[id] = true;
  }

  return {
    version: SAVE_VERSION,
    mass: D(0),
    totalMassEver: D(0),
    energy: D(0),
    totalEnergyEver: D(0),
    levels,
    levelsEver,
    playTime: 0,
    stageSeen: 0,
    rebasedStage: 0,
    autoBuy,
    achievements: [],
    cloud: firstCloud(),
    runStartedAt: 0,
    // From the creation time, so a fresh save is reproducible in tests and different for
    // every player in practice.
    skySeed: mix(now % 0x1_0000_0000, Math.floor(now / 0x1_0000_0000)),
    sky: [],
    stardust: 0,
    stardustEver: 0,
    stardustLevels,
    lastSeen: now,
    settings: {
      notation: 'words',
      particleBudget: 1200,
      reducedMotion: false,
      autoBuyReserve: 0,
      sound: false,
      volume: 0.6,
    },
    stats: {
      startedAt: now,
      purchases: 0,
      longestAway: 0,
      exports: 0,
      futuresWatched: 0,
    },
    sights: {},
    hole: null,
    feeding: null,
    life: null,
  };
}

/** Deep-ish clone. `Num` values are treated as immutable, because every operation returns a new one. */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    mass: D(s.mass),
    totalMassEver: D(s.totalMassEver),
    energy: D(s.energy),
    totalEnergyEver: D(s.totalEnergyEver),
    levels: { ...s.levels },
    levelsEver: { ...s.levelsEver },
    autoBuy: { ...s.autoBuy },
    achievements: [...s.achievements],
    cloud: s.cloud ? { ...s.cloud } : null,
    sky: s.sky.map((star) => ({ ...star })),
    stardustLevels: { ...s.stardustLevels },
    settings: { ...s.settings },
    stats: { ...s.stats },
    sights: { ...s.sights },
    hole: s.hole ? { ...s.hole } : null,
    feeding: s.feeding ? { ...s.feeding } : null,
    life: s.life ? { ...s.life } : null,
  };
}
