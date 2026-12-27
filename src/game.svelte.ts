import { format, formatDuration, type Notation } from './sim/numbers';
import {
  buy,
  canAfford,
  currentsOpen,
  deriveRates,
  isFlowing,
  isOpen,
  isUnlocked,
  nextCost,
  paybackHorizon,
  paybackSeconds,
  promotionMultiplier,
  tick,
} from './sim/economy';
import { ACHIEVEMENTS, multiplierFor } from './sim/achievements';
import { ELEMENTS, REACHABLE_ELEMENTS, elementAt } from './sim/elements';
import { initialState, type GameState } from './sim/state';
import { UPGRADE_LIST, maxAffordable, type UpgradeId } from './sim/upgrades';
import { applyOffline, type AwayReport } from './sim/offline';
import {
  STARDUST_LIST,
  buyStardust,
  canRelease,
  chooseCloud,
  discoveryFor,
  offersFor,
  release,
  releaseValue,
  renameStar,
  stardustCost,
  treeEffects,
  yieldFor,
  type StarRecord,
  type StardustId,
} from './sim/sky';
import { TRAIT_DEFS, capOf, ceilingStageOf } from './sim/clouds';
import { forecastCloud, forecastRun, roughly } from './sim/forecast';
import {
  IGNITION_STAGE,
  STAGES,
  SUMMIT_STAGE,
  stageAt,
  stageIndexById,
  stageIndexFor,
  stageOfClass,
  stageProgress,
  type Fate,
} from './sim/stages';
import {
  HOLE_CLASSES,
  HOLE_LIMIT,
  TOV_LIMIT,
  chooseFeeding,
  classFraction,
  feedingDone,
  feedingOffers,
  firstNeutronStar,
  formatSuns,
  grow,
  holeClassFor,
  holeSuns,
  isFeeding,
  isHeld,
  letItFall,
  restHole,
  secondsToReach,
  type Feeding,
  type Hole,
} from './sim/hole';
import { COMPLETE_AT } from './sim/clouds';
import {
  FERMI_AT,
  FERMI_LINE,
  placesWords,
  reachedBetween,
  reachedDayLine,
  reachedLine,
  spreadIn,
  spreadNow,
  starsReached,
  type SpreadNow,
} from './sim/spread';
import {
  LAST_RUNG,
  LIFE_FORK_OPTIONS,
  LIFE_FORK_WORDS,
  LIFE_RUNGS,
  LIGHT_WORDS,
  beginLife,
  chooseLifeFork,
  chooseRich,
  formatKinds,
  lifeAt,
  lifeCanBegin,
  lifeProgress,
  lifeSeconds,
  lightOf,
  lightStage,
  openLifeFork,
  originOf,
  richOffers,
  rungIndexById,
  whatTheyMade,
  worldReady,
  type LifeForkId,
  type LightId,
} from './sim/life';

/** Blend two packed RGB colours. */
function mixRgb(a: number, b: number, t: number): number {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** "At the vents in the deep" -> "at the vents in the deep", for the middle of a sentence. */
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** "Heron", "Heron and Morning", "Heron, Morning and Ember", then "Heron, Morning, Ember and 31 more". */
function namesOf(stars: readonly StarRecord[], shown = 3): string {
  const names = stars.map((star) => star.name);
  if (names.length > shown + 1) return `${names.slice(0, shown).join(', ')} and ${names.length - shown} more`;
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Stardust is a counting number, so it is shown as one. */
function formatStardust(value: number): string {
  return Math.floor(value).toLocaleString('en-US');
}

/** What a star leaves, as a phrase that finishes "it leaves…". */
const FATE_WORDS: Record<Fate, string> = {
  ember: 'nothing: a red dwarf has never died',
  nebula: 'a white dwarf, in a shell of its own gas',
  supernova: 'a supernova, and a neutron star',
};

/** CSS colour for a packed RGB number. */
const css = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`;

/**
 * The interface's one colour, taken from whatever is in the middle of the screen.
 *
 * Lifted towards white until it reads against the dark: a boulder's grey-brown is the right
 * hue for the accent and much too dim to be one.
 */
function accentOf(rgb: number): string {
  let r = (rgb >> 16) & 255;
  let g = (rgb >> 8) & 255;
  let b = rgb & 255;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const want = 0.72;
  if (luminance < want) {
    const t = (want - luminance) / (1 - luminance);
    r = Math.round(r + (255 - r) * t);
    g = Math.round(g + (255 - g) * t);
    b = Math.round(b + (255 - b) * t);
  }
  return `rgb(${r}, ${g}, ${b})`;
}
import { deserialize, exportSave as exportSaveString, importSave, serialize } from './sim/save';
import { askToKeep, clearSave, readSave, writeSave } from './storage';
import { createField, type FieldHandle, type MomentKind, type SkyStar } from './render/Field';
import {
  FORK_STAGE,
  chooseFork,
  giantOf,
  openFork,
  systemAt,
  systemWords,
  worldOf,
  type ForkId,
} from './sim/system';
import { turnDelay } from './render/moment';
import { createAmbience, type Ambience } from './audio/ambience';
import { SIGHTS, SIGHT_GAP, SIGHT_LIST, chanceIn, possibleSights, recordSight, type SightKind } from './sim/sights';
import { planetsOf, systemSpecOf, type Planet } from './sim/planets';
import { captionAt, eventsBetween, futureOf, playCue, type FutureEvent, type FutureShow } from './sim/future';
import { galaxyOf, type GalaxyShape } from './sim/galaxy';
import type { GalaxyStar } from './render/galaxyView';

/**
 * The loop, and the view the UI reads.
 *
 * Three clocks, deliberately separate:
 *   - the economy advances in fixed 20 Hz steps, so a 144 Hz monitor cannot out-earn a 60 Hz one
 *   - the UI refreshes at 12 Hz, because nobody reads digits faster than that
 *   - the renderer runs on its own ticker at whatever the display gives it
 *
 * Elapsed time comes from `Date.now()`, never from frame deltas. Background tabs throttle
 * `requestAnimationFrame` to a crawl or stop it altogether, and the wall clock is the only
 * thing that keeps telling the truth through that.
 */

const TICK = 1 / 20;
const UI_INTERVAL = 1 / 12;
const FIELD_INTERVAL = 1 / 4;
const AUTOSAVE_INTERVAL = 10;
/** How long an announcement stays on screen. */
const ANNOUNCE_SECONDS = 5;

/** How long letting a star go is a moment, for the parts of the view that wait on it. */
const RELEASE_SECONDS = 9;
/**
 * A promotion this soon after the last one gets the brief moment. Late in a career a small
 * star can climb the whole ladder in a couple of minutes, and seven seconds of held breath at
 * every rung would make the screen a light show.
 */
const BRIEF_WITHIN = 45;
/** How long the view says a moment is still happening after its turn, or after an arrival. */
const MOMENT_AFTER_TURN = 5;
const ARRIVAL_SECONDS = 7;
/** More than this unlocking at once is summarised rather than queued one by one. */
const ANNOUNCE_BATCH_LIMIT = 2;
/**
 * Seconds of watching before the first rare sight can come. Never on arrival: a sight is for
 * whoever stays, not a welcome. It is also longer than any browser test runs, so none of them
 * ever has one come by chance into what it is measuring.
 */
const FIRST_SIGHT_AFTER = 60;

/** A gap larger than this is treated as an absence and credited through the offline path. */
const OFFLINE_THRESHOLD = 2;

/** From here the hole is a galactic nucleus, and the sky round it can be seen as its galaxy. */
const GALAXY_FROM = 1e6;
/** Particles a second falling into a hole being fed, as the eye should see it. */
const HOLE_SPAWN = 70;
/** And into a neutron star being fed by its companion: a thinner stream. */
const NEUTRON_SPAWN = 40;

/** Where a world's run stops, and where the camera stands for the world between stars. */
const PLANET_STAGE = stageIndexById('planet');
/** What a rich cloud's rocks are: dark with carbon, glinting with ice. */
const CARBON = 0x35302c;
/** First Life's glint, the colour of the first light anything alive ever gave back. */
const FIRST_GLINT = 0xbfeee0;
/** The interface's colour once something on the world eats light: its own colour. */
const LEAF_ACCENT = { green: 0x86d39a, purple: 0xc49ae6 } as const;
/** From this rung on, something on the world eats light. */
const LIGHT_RUNG = LIFE_RUNGS.findIndex((rung) => rung.id === 'light');
/** The forks' answers, short enough for the caption. */
const LIFE_FORK_LABELS: Record<string, string> = { vents: 'Vents', pools: 'Pools', green: 'Green', purple: 'Purple' };

/** "second", "third", … for the line a sight you have seen before gets. */
function ordinal(n: number): string {
  const words = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
  const word = words[n];
  if (word) return word;
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

export interface UpgradeView {
  id: UpgradeId;
  name: string;
  blurb: string;
  term: string;
  perLevel: string;
  level: number;
  cost: string;
  affordable: boolean;
  maxLevels: number;
  maxCost: string;
  /** Seconds until affordable, already formatted. Empty when affordable now. */
  eta: string;
  /** What one more level does to income, e.g. "+4.2%". Shows when an upgrade has gone flat. */
  gain: string;
  autoBuy: boolean;
  /** Begun by hand at least once, so it can flow. */
  open: boolean;
  /**
   * Where the current stands:
   * - `closed`: never begun. One purchase by hand opens it.
   * - `flowing`: growing by itself.
   * - `settled`: flowing, but a level would not repay itself soon enough, so it is left alone.
   * - `held`: held back by the player, to be tended by hand.
   */
  state: 'closed' | 'flowing' | 'settled' | 'held';
  /** Closed, and the first level can be afforded now. */
  canBegin: boolean;
  /** Resets to zero at every promotion, and is repriced to the new stage. */
  rebased: boolean;
  currency: 'mass' | 'energy';
}

export interface StardustView {
  id: StardustId;
  name: string;
  blurb: string;
  perLevel: string;
  /** What the levels you own currently do, e.g. "x2.01 to all mass". */
  effect: string;
  level: number;
  cost: string;
  affordable: boolean;
  maxed: boolean;
  maxLevel: number;
}

export interface CloudView {
  index: number;
  name: string;
  /** The largest class it can make, e.g. "Blue Giant". */
  ceiling: string;
  letter: string;
  colour: string;
  trait: string;
  traitBlurb: string;
  /** Roughly how long a star from it would take, in words. */
  eta: string;
  /** Stardust the finished star would pay, discovery included. */
  worth: number;
  /** The first of its class: it would fill a place in the catalogue. */
  discovery: boolean;
  hue: number;
}

/** A fork on offer in the caption: already answered, and yours to change while it is open. */
export interface ForkView {
  id: ForkId | LifeForkId;
  /** What it is about, in a word or two. */
  ask: string;
  options: Array<{ id: string; label: string; chosen: boolean }>;
}

/** What is falling into the hole, or into the neutron star before it falls. */
export interface FeedingView {
  name: string;
  /** The first: a neutron star, fed by its companion. */
  first: boolean;
  /** The mass now, and when everything has fallen in. */
  suns: string;
  to: string;
  /** How long until it has all fallen in, in words. Empty while a neutron star waits. */
  left: string;
  /** A hole can be let rest; a neutron star on its way to the limit cannot. */
  canRest: boolean;
  /** For the first, the name of the star whose neutron star it is. */
  star: string;
}

/** A feeding on offer between stars, beside the clouds. */
export interface FeedingOfferView {
  index: number;
  name: string;
  /** "about an hour", "a few hours", "overnight". */
  length: string;
  /** The mass it leaves the hole at. */
  to: string;
  /** The class it reaches, if it climbs to a new one. Empty if not. */
  reaches: string;
  /** The first: a neutron star from your sky. */
  first: boolean;
  /** For the first, the name of the star whose neutron star it is. */
  star: string;
}

/** Your black hole, as the Sky sheet tells it. */
export interface HoleView {
  className: string;
  suns: string;
  analogue: string;
  blurb: string;
  /** The star whose neutron star it was. */
  star: string;
  /** The day it fell. */
  born: string;
  /** Neutron stars that have fallen in since. */
  mergers: number;
  /** 0..1 across its class, and the class after it, or the end of the ladder after the last. */
  fraction: number;
  next: string;
  /** Nothing more can fall in fast enough to feed it. */
  atLimit: boolean;
}

/** A rich cloud on offer, once the hole has reached its limit: a world, and the star it lives by. */
export interface RichOfferView {
  index: number;
  name: string;
  /** "A red dwarf". */
  light: string;
  /** What that star is like for life, in a line. */
  line: string;
  /** Packed RGB of that star, as CSS. */
  colour: string;
  /** Roughly how long the world takes to finish, in words. */
  eta: string;
  hue: number;
}

/** The living world, as the Sky sheet tells it. */
export interface LifeView {
  /** The rung it is on, e.g. "Land". */
  rung: string;
  /** "410,000 kinds of life". */
  kinds: string;
  /** The rung's line, and what the Journal says about it. */
  line: string;
  blurb: string;
  /** When it happened on Earth, or empty where it has not. */
  earth: string;
  /** The star it lives by, by name, and what kind of star that is: "a red dwarf". */
  star: string;
  light: string;
  /** "An ocean world" or "A desert world". */
  world: string;
  /** The day it began. */
  began: string;
  /** 0..1 across the rung; the rung after it, and roughly when. Empty at the edge. */
  fraction: number;
  next: string;
  nextIn: string;
  /** A fork open on this rung, already answered. */
  fork: ForkView | null;
  /** Where it began and what eats light, in words, once each is settled or offered. */
  origin: string;
  leaves: string;
}

/** A rung on life's ladder, for the Journal. One not yet reached keeps its words to itself. */
export interface LifeRungView {
  id: string;
  name: string;
  earth: string;
  /** Kinds of life at its start, or empty where the ladder counts places instead. */
  kinds: string;
  blurb: string;
  reached: boolean;
  current: boolean;
}

/** One line of what your stars made, for the Journal: "Carbon and nitrogen" and how. */
export interface MadeView {
  what: string;
  how: string;
}

export interface StarView {
  id: number;
  name: string;
  className: string;
  /** What it was on the way, in a line: its world, and its giant. Empty for older stars. */
  system: string;
  letter: string;
  colour: string;
  /** The day you made it. */
  made: string;
  /** How long it took, from choosing its cloud. */
  took: string;
  completed: boolean;
  cloud: string;
  x: number;
  y: number;
  /** Its neutron star fell into your black hole. */
  fell: boolean;
  /** Its world is alive: the star life began by. */
  alive: boolean;
  /** "Life reached it on day 52.", once it has; empty before, and for life's own star. */
  reached: string;
}

export interface ElementRowView {
  id: string;
  name: string;
  symbol: string;
  multiplier: string;
  /** Throughput it asks for, formatted — or an em dash for iron. */
  requires: string;
  reached: boolean;
  current: boolean;
  unreachable: boolean;
}

export interface AchievementRowView {
  id: string;
  name: string;
  how: string;
  unlocked: boolean;
}

/** A rare sight in the Journal: what it is, and whether and when you have seen one. */
export interface SightView {
  kind: SightKind;
  name: string;
  about: string;
  seen: boolean;
  /** "Once · 5 Dec 2026", "3 times · first 5 Dec 2026", or empty. */
  when: string;
}

/** A class on the hole's own ladder, weighed in suns. */
export interface HoleRungView {
  id: string;
  name: string;
  analogue: string;
  /** Where it begins, in suns. */
  from: string;
  reached: boolean;
  current: boolean;
}

export interface StageRowView {
  id: string;
  name: string;
  analogue: string;
  /** Formatted threshold, or an em dash for the stages a collapse brings. */
  threshold: string;
  viaCollapse: boolean;
  reached: boolean;
  current: boolean;
}

export interface View {
  /** Mass in words. Repainted once a second: a number that changes faster is a clock to watch. */
  mass: string;
  massPerSecond: string;

  /** The interface's one colour, taken from the body in the middle of the screen. */
  accent: string;
  /** 0..1 along the caption's hairline: towards the next stage, or towards the cloud's end. */
  hairline: number;
  /** The caption's second line: what comes next, and roughly when. */
  captionNext: string;
  /** A current that can be begun right now, offered in the caption. Null when there is none. */
  beginnable: { id: UpgradeId; name: string; cost: string } | null;
  /** The fork open at this stage, if one is. */
  fork: ForkView | null;

  stageName: string;
  stageAnalogue: string;
  /** 0..1 towards the next stage, measured in orders of magnitude. */
  stageFraction: number;
  nextStageName: string;
  nextStageThreshold: string;
  /** What the ladder is paying right now, e.g. "x24". Empty at the bottom, where it pays nothing. */
  ladderBonus: string;
  /** What the next promotion would multiply income by, e.g. "x2.9". Empty at the top. */
  nextPromotion: string;
  stages: StageRowView[];
  /** The hole's ladder, from the TOV limit to the end of what a disc can feed. */
  holeLadder: HoleRungView[];

  // --- the run -------------------------------------------------------------------------
  /** Between stars, choosing the next cloud. The field is empty. */
  choosing: boolean;
  cloudName: string;
  /** The largest class this cloud can make. */
  cloudCeiling: string;
  cloudTrait: string;
  cloudHue: number;
  /** 0..1 of the cloud still unspent. */
  remaining: number;
  /** The cloud is spent: the star is finished, and waiting to be let go. */
  complete: boolean;
  /** Roughly how long until it is, in words. Empty when it is, or between stars. */
  eta: string;
  offers: CloudView[];

  // --- letting go ----------------------------------------------------------------------
  canRelease: boolean;
  /** The class it would be let go as. */
  releaseAs: string;
  /** What it would leave behind, in words. */
  releaseFate: string;
  releaseStardust: number;
  releaseDiscovery: number;
  /** True while the field is showing what the star left, just after it was let go. */
  releasing: boolean;

  // --- the sky -------------------------------------------------------------------------
  stardust: string;
  stardustUpgrades: StardustView[];
  sky: StarView[];
  /** What the stars in your sky multiply all mass by, e.g. "x1.12". */
  skyBonus: string;

  /**
   * The moment happening now, if any: a promotion (or the brief one, or First Light) from its
   * gather to a few seconds past its turn, or a released star arriving in your sky. The page
   * dims the caption through First Light's dark, and the browser tests wait on it.
   */
  moment: MomentKind | 'arrival' | 'collapse' | '';
  /** Before a promotion's turn, or after it. */
  momentPhase: 'gather' | 'after' | '';

  /** Set when something is unlocked; clears itself after a few seconds. */
  announceEyebrow: string;
  announceTitle: string;
  announceBody: string;

  achievements: AchievementRowView[];
  achievementsUnlocked: number;
  achievementCount: number;
  achievementMultiplier: string;

  /** The rare sights, seen or not yet. */
  sights: SightView[];

  // --- the black hole --------------------------------------------------------------------
  /**
   * What is in the middle of the screen: a star being made, a neutron star or a hole being fed
   * (or a hole at rest between stars), or nothing at all.
   */
  subject: 'star' | 'neutron' | 'hole' | 'world' | 'none';
  /** A neutron star at the limit, held up by its spin, waiting for you to let it fall. */
  held: boolean;
  /** The feeding under way, if there is one. */
  feeding: FeedingView | null;
  /** Feedings on offer between stars. */
  feedingOffers: FeedingOfferView[];
  /** Your black hole, once there is one. */
  hole: HoleView | null;

  /** Whether the sky can be seen as a galaxy round the hole: from Supermassive, with it in the middle. */
  galaxyAvailable: boolean;
  galaxyOpen: boolean;

  /** Whether the far future of your sky can be watched: round the hole, with nothing else going on. */
  futureAvailable: boolean;
  /** Whether it is being watched. */
  futureOpen: boolean;

  // --- life ------------------------------------------------------------------------------
  /** The living world, once life has begun on it. */
  life: LifeView | null;
  /** Rich clouds on offer between stars, from the hole's limit until one is taken. */
  richOffers: RichOfferView[];
  /** The run is a rich cloud's: it makes a world, not a star. */
  richRun: boolean;
  /** Its star, in words: "a red dwarf". */
  richStar: string;
  /** Life's ladder, from First Life to the edge. Empty until there is life. */
  lifeLadder: LifeRungView[];
  /** Which of your stars made what life is made of: from when a world can be made. Empty before. */
  made: MadeView[];
  /** Whether the Journal says that life by a red dwarf is an open question: before a world is
   *  chosen, and after, for a red dwarf's world. */
  madeRedDwarf: boolean;
  /** On the last rung, the view can step back from the galaxy to the edge of what can ever be reached. */
  edgeAvailable: boolean;
  edgeOpen: boolean;
  /** "Life reached 12 more of your stars.", and Fermi's line, if they came while you were away. */
  awayReached: string;
  awayFermi: string;
  /** During a run, the world can be visited, and the visit is under way; and the way back, in words. */
  worldVisitAvailable: boolean;
  worldVisit: boolean;
  worldBack: string;

  /** Whether the star's planets can be visited: from First Light, while there is a star. */
  systemAvailable: boolean;
  /** Whether the view has stepped back to them. */
  systemOpen: boolean;

  autoBuyReserve: number;
  autoBuyersUnlocked: number;

  spawnRate: string;
  captureFraction: string;
  massPerParticle: string;
  globalMultiplier: string;

  /** The five that feed the mass formula. */
  upgrades: UpgradeView[];
  /** The energy economy's own upgrades. */
  energyUpgrades: UpgradeView[];

  energyUnlocked: boolean;
  energy: string;
  energyPerSecond: string;
  throughput: string;
  elementName: string;
  elementSymbol: string;
  elementBlurb: string;
  elementMultiplier: string;
  /** 0..1 towards the next fusion tier, in orders of throughput. */
  elementProgress: number;
  nextElementName: string;
  elements: ElementRowView[];

  playTime: string;
  purchases: number;

  notation: Notation;
  particleBudget: number;
  reducedMotion: boolean;
  sound: boolean;
  volume: number;

  away: AwayReport | null;
  awayGained: string;
  awayDuration: string;
  /** Set when the absence promoted you, e.g. "Planet". */
  awayStage: string;
  /** What fell into the hole while you were away, as "4.1 suns to 9.8 suns". Empty if nothing. */
  awayHole: string;
  /** The rungs life climbed while you were away, from and to. Empty if it did not. */
  awayLifeFrom: string;
  awayLifeTo: string;
  /** Kinds of life on the world now, said in place of mass when there was no run. */
  awayKinds: string;
  /** A world was finished while you were away, and life is waiting to begin on it. */
  awayWorld: boolean;

  message: string;
  saved: boolean;
}

function emptyView(): View {
  return {
    mass: '0',
    massPerSecond: '0',
    accent: 'rgb(200, 210, 230)',
    hairline: 0,
    captionNext: '',
    beginnable: null,
    fork: null,
    stageName: '',
    stageAnalogue: '',
    stageFraction: 0,
    nextStageName: '',
    nextStageThreshold: '',
    ladderBonus: '',
    nextPromotion: '',
    choosing: false,
    cloudName: '',
    cloudCeiling: '',
    cloudTrait: '',
    cloudHue: 214,
    remaining: 1,
    complete: false,
    eta: '',
    offers: [],
    canRelease: false,
    releaseAs: '',
    releaseFate: '',
    releaseStardust: 0,
    releaseDiscovery: 0,
    releasing: false,
    stardust: '0',
    stardustUpgrades: [],
    sky: [],
    skyBonus: 'x1.00',
    stages: [],
    holeLadder: [],
    moment: '',
    momentPhase: '',
    announceEyebrow: '',
    announceTitle: '',
    announceBody: '',
    achievements: [],
    achievementsUnlocked: 0,
    achievementCount: ACHIEVEMENTS.length,
    achievementMultiplier: 'x1.00',
    sights: [],
    subject: 'star',
    held: false,
    feeding: null,
    feedingOffers: [],
    hole: null,
    galaxyAvailable: false,
    galaxyOpen: false,
    futureAvailable: false,
    futureOpen: false,
    life: null,
    richOffers: [],
    richRun: false,
    richStar: '',
    lifeLadder: [],
    made: [],
    madeRedDwarf: false,
    edgeAvailable: false,
    edgeOpen: false,
    awayReached: '',
    awayFermi: '',
    worldVisitAvailable: false,
    worldVisit: false,
    worldBack: '',
    systemAvailable: false,
    systemOpen: false,
    autoBuyReserve: 0,
    autoBuyersUnlocked: 0,
    spawnRate: '0',
    captureFraction: '0%',
    massPerParticle: '0',
    globalMultiplier: 'x1',
    upgrades: [],
    energyUpgrades: [],
    energyUnlocked: false,
    energy: '0',
    energyPerSecond: '0',
    throughput: '0%',
    elementName: '',
    elementSymbol: '',
    elementBlurb: '',
    elementMultiplier: 'x1.00',
    elementProgress: 0,
    nextElementName: '',
    elements: [],
    playTime: '0s',
    purchases: 0,
    notation: 'words',
    particleBudget: 1200,
    reducedMotion: false,
    sound: false,
    volume: 0.6,
    away: null,
    awayGained: '0',
    awayDuration: '',
    awayStage: '',
    awayHole: '',
    awayLifeFrom: '',
    awayLifeTo: '',
    awayKinds: '',
    awayWorld: false,
    message: '',
    saved: false,
  };
}

function createGame() {
  const view = $state<View>(emptyView());

  let state: GameState = initialState();
  let field: FieldHandle | null = null;
  let ambience: Ambience | null = null;

  let running = false;
  let frameHandle = 0;
  let accumulator = 0;
  /** `playTime` until which the field shows what the last star left, not the new run. */
  let releasingUntil = 0;
  /** Forecasts are a simulation, so they are kept and refreshed rather than redone per frame. */
  let etaCache = { key: '', at: -Infinity, finished: '', nextStage: '' };
  /** Wall-clock ms the caption's mass was last repainted. */
  let massPaintedAt = 0;
  let offersCache: { key: string; views: CloudView[] } = { key: '', views: [] };
  let uiTimer = 0;
  let fieldTimer = 0;
  let saveTimer = 0;
  let messageTimer = 0;
  let announceTimer = 0;
  /** Lines waiting to be said, each with a sound to make as it is, if it has one. */
  const announcements: Array<{ eyebrow: string; title: string; body: string; sound?: () => void }> = [];
  /**
   * A promotion being shown as a moment. Until its turn the field, the caption and the drone
   * all stay on the stage it is leaving, so the new body, its name and the bell arrive
   * together, when the field is stillest.
   */
  let pending: { from: number; to: number; kind: MomentKind; turnIn: number } | null = null;
  /** `playTime` the last promotion moment began. */
  let lastMomentAt = -Infinity;
  /** Seconds until `view.moment` clears. */
  let momentTimer = 0;
  /** How many unlocked achievements have already been announced. */
  let achievementsAnnounced = 0;
  /** Seconds of watching since the page was opened, and since the last rare sight began. */
  let watched = 0;
  let sinceSight = Infinity;
  /** A sight asked for by the address, `?sight=comet`, for the browser tests to watch. */
  let askedSight: SightKind | null = null;
  /** The Journal's sights, kept until a record changes: they carry dates, which are not free. */
  let sightsCache: { key: string; views: SightView[] } = { key: '', views: [] };
  /** Whether the view has stepped back to the star's planets. Not saved: a visit, not a place. */
  let systemOpen = false;
  /** A neutron star let fall, until the collapse turns and it is a hole. */
  let collapsing: { turnIn: number } | null = null;
  /** First Life being watched, until its turn. */
  let firstLifeing: { turnIn: number } | null = null;
  /**
   * The rung life was on when it was last said. A UI acknowledgement, so not saved: on a load it
   * starts where life is, and the away dialog says what changed while nobody was here.
   */
  let lifeRungSeen = -1;
  /** During a run, a visit to the living world: a visit, not a place, so not saved. */
  let worldVisit = false;
  /** Whether the view has stepped back past the galaxy to the edge. A visit, like the galaxy: not saved. */
  let edgeOpen = false;
  /** Life's clock when its spread was last looked at, so each star it reaches is said once. -1 until then. */
  let spreadSeen = -1;
  /** What your stars made, kept until the sky or life changes. */
  let madeCache: { key: string; views: MadeView[] } = { key: '', views: [] };
  /** The rich clouds on offer, kept until something they are worked out from changes. */
  let richCache: { key: string; views: RichOfferView[] } = { key: '', views: [] };
  /** Whether the view has stepped back past the sky to its galaxy. A visit, not a place: not saved. */
  let galaxyOpen = false;
  /** Your stars placed in the galaxy, kept until the sky changes. */
  let galaxyCache: { key: string; stars: GalaxyStar[]; shape: GalaxyShape | undefined } = { key: '', stars: [], shape: undefined };
  /** The far future of your sky while it is watched: the show, and how far into it. Not saved. */
  let future: { show: FutureShow; t: number; first: boolean } | null = null;
  /** The current star's planets, kept until a fact they are worked out from changes. */
  let planetsCache: { key: string; planets: Planet[] } = { key: '', planets: [] };

  // ---------------------------------------------------------------- loading and saving

  function load(): void {
    const raw = readSave();
    if (raw === null) {
      state = initialState();
      return;
    }
    try {
      state = deserialize(raw);
      const stageBefore = stageIndexFor(state.totalMassEver);
      achievementsAnnounced = state.achievements.length;
      const report = applyOffline(state);
      if (report) showAway(report, stageBefore);
    } catch (error) {
      // A save we cannot read is not a save we should overwrite silently.
      state = initialState();
      flash(`Could not load your save (${(error as Error).message}). Started fresh.`);
    }
  }

  function save(): void {
    state.lastSeen = Date.now();
    view.saved = writeSave(serialize(state));
    if (!view.saved) flash('Could not write to local storage — progress is not being saved.');
  }

  function showAway(report: AwayReport, stageBefore: number): void {
    view.away = report;
    view.awayGained = format(report.gained, state.settings.notation);
    view.awayDuration = formatDuration(report.awaySeconds);

    const stageAfter = stageIndexFor(state.totalMassEver);
    view.awayStage = stageAfter > stageBefore ? stageAt(stageAfter).name : '';
    view.awayHole =
      report.holeBefore !== null && report.holeAfter !== null && report.holeAfter > report.holeBefore * 1.0001
        ? `${formatSuns(report.holeBefore)} to ${formatSuns(report.holeAfter)}`
        : '';
    const climbed = report.lifeBefore !== null && report.lifeAfter !== null && report.lifeAfter > report.lifeBefore;
    view.awayLifeFrom = climbed ? (LIFE_RUNGS[report.lifeBefore ?? 0]?.name ?? '') : '';
    view.awayLifeTo = climbed ? (LIFE_RUNGS[report.lifeAfter ?? 0]?.name ?? '') : '';
    const progress = lifeProgress(state);
    view.awayKinds = progress && state.cloud === null ? formatKinds(progress.kinds) : '';
    view.awayWorld = report.world;
    const more = report.reachedBefore !== null && report.reachedAfter !== null ? report.reachedAfter - report.reachedBefore : 0;
    view.awayReached = more > 1 ? `Life reached ${more} more of your stars.` : more === 1 ? 'Life reached one more of your stars.' : '';
    view.awayFermi = report.fermi ? FERMI_LINE : '';
    // The dialog says it, so the banner does not need to as well.
    state.stageSeen = Math.max(state.stageSeen, stageAfter);
  }

  function flash(message: string): void {
    view.message = message;
    messageTimer = 6;
  }

  /**
   * Announcements queue rather than overwrite: a long absence can land a stage promotion and
   * several achievements at once, and the last one winning would hide the rest.
   */
  function announce(eyebrow: string, title: string, body: string): void {
    announcements.push({ eyebrow, title, body });
  }

  function showNextAnnouncement(): void {
    const next = announcements.shift();
    if (!next) return;
    view.announceEyebrow = next.eyebrow;
    view.announceTitle = next.title;
    view.announceBody = next.body;
    announceTimer = ANNOUNCE_SECONDS;
    next.sound?.();
  }

  // ---------------------------------------------------------------- forecasts

  /** A stage id from a save, as a ladder index, without throwing on one this build lacks. */
  function safeStageIndex(id: string): number {
    try {
      return stageIndexById(id);
    } catch {
      return 0;
    }
  }

  /**
   * Roughly when this star will be finished. Re-forecast every half minute of play, or when
   * something the forecast depends on changes; a word does not need refreshing per frame.
   */
  function runEta(): { finished: string; nextStage: string } {
    if (!state.cloud) return { finished: '', nextStage: '' };
    const key = `${state.sky.length}|${state.cloud.seed}|${stageIndexFor(state.totalMassEver)}|${Object.values(state.stardustLevels).join(',')}`;
    if (key !== etaCache.key || state.playTime - etaCache.at > 30) {
      const forecast = forecastRun(state);
      etaCache = {
        key,
        at: state.playTime,
        finished: forecast.finished > 0 ? roughly(forecast.finished) : '',
        nextStage: forecast.nextStage !== null ? roughly(forecast.nextStage) : '',
      };
    }
    return etaCache;
  }

  /** The clouds on offer, each with a forecast. Computed once per choice, not per frame. */
  function offerViews(): CloudView[] {
    if (state.cloud) return [];
    // Whether a feeding is under way changes what can be chosen: nothing while it is, and the
    // clouds again once it has finished or a neutron star is waiting at the limit.
    const blocked = isFeeding(state) && !isHeld(state);
    const key = `${state.skySeed}|${state.sky.length}|${Object.values(state.stardustLevels).join(',')}|${blocked}`;
    if (key === offersCache.key) return offersCache.views;

    const views = offersFor(state).map((cloud, index) => {
      const stage = stageAt(ceilingStageOf(cloud));
      const discovery = discoveryFor(state, ceilingStageOf(cloud));
      return {
        index,
        name: cloud.name,
        ceiling: stage.name,
        letter: stage.spectral ?? '',
        colour: css(stage.look.core),
        trait: TRAIT_DEFS[cloud.trait].name,
        traitBlurb: TRAIT_DEFS[cloud.trait].blurb,
        eta: roughly(forecastCloud(state, cloud)),
        worth: yieldFor(capOf(cloud).mul(0.9995)) + discovery,
        discovery: discovery > 0,
        hue: cloud.hue,
      };
    });
    offersCache = { key, views };
    return views;
  }

  // ---------------------------------------------------------------- the system view

  /** The current star's planets, or null while there is no star to visit: before First Light,
   *  between stars, or with no field to draw them in. */
  function currentPlanets(): Planet[] | null {
    if (!field?.hasSystem) return null;
    const spec = systemSpecOf(state.cloud, shownStage());
    if (!spec) return null;
    const key = `${spec.seed}|${spec.moons}|${spec.climbed}|${spec.world}|${spec.giant}`;
    if (key !== planetsCache.key) planetsCache = { key, planets: planetsOf(spec) };
    return planetsCache.planets;
  }

  /** Step back to the planets, or in again. A star that is no longer there closes it. */
  function showSystem(open: boolean): void {
    if (systemOpen === open) return;
    systemOpen = open;
    refreshField();
    refreshView();
  }

  // ---------------------------------------------------------------- the black hole

  /** What the middle of the screen holds when no star is being made: a neutron star, a hole, or nothing. */
  function holeInMiddle(): 'neutron' | 'hole' | null {
    // A star just let go has the field to itself until its light has risen.
    if (state.cloud !== null || state.playTime < releasingUntil) return null;
    // Once there is life, the middle is the world's: the hole keeps its place at the heart of
    // its galaxy, where the galaxy view still finds it.
    if (state.life) return null;
    if (state.hole) return 'hole';
    return state.feeding ? 'neutron' : null;
  }

  /** The living world, between stars once life has begun on it, or visited during a run. */
  function worldInMiddle(): boolean {
    return state.life !== null && (state.cloud === null || worldVisit) && state.playTime >= releasingUntil;
  }

  /** Visit the world during a run, or come back to the run. A moment in the run ends the visit. */
  function showWorld(open: boolean): void {
    const next = open && state.life !== null && state.cloud !== null && !pending && !collapsing && !firstLifeing;
    if (next === worldVisit) return;
    worldVisit = next;
    if (worldVisit) {
      systemOpen = false;
      endFuture(true);
    }
    galaxyOpen = false;
    refreshField();
    refreshView();
  }

  /** The rich clouds on offer, each with its star's words. Computed once per choice, not per frame. */
  function richOfferViews(): RichOfferView[] {
    const key = `${state.skySeed}|${state.sky.length}|${lifeCanBegin(state)}|${state.cloud === null}|${Object.values(state.stardustLevels).join(',')}`;
    if (key === richCache.key) return richCache.views;
    const views = richOffers(state).map((cloud, index) => {
      const words = LIGHT_WORDS[(cloud.star ?? 'yellowDwarf') as LightId] ?? LIGHT_WORDS.yellowDwarf;
      return {
        index,
        name: cloud.name,
        light: words.name,
        line: words.line,
        colour: css(stageAt(lightStage(lightOf(cloud))).look.core),
        eta: roughly(forecastCloud(state, cloud)),
        hue: cloud.hue,
      };
    });
    richCache = { key, views };
    return views;
  }

  /** The fork open on life's rung, as the caption and the Sky sheet offer it. */
  function lifeForkView(): ForkView | null {
    const id = openLifeFork(state);
    if (!id || !state.life) return null;
    const chosen = id === 'origin' ? state.life.origin : state.life.leaves;
    return {
      id,
      ask: LIFE_FORK_WORDS[id].question,
      options: LIFE_FORK_OPTIONS[id].map((option) => ({
        id: option,
        label: LIFE_FORK_LABELS[option] ?? option,
        chosen: option === chosen,
      })),
    };
  }

  function lifeView(): LifeView | null {
    const life = state.life;
    if (!life) return null;
    const progress = lifeAt(lifeSeconds(state));
    const rung = LIFE_RUNGS[progress.index];
    const next = LIFE_RUNGS[progress.index + 1];
    const star = state.sky.find((record) => record.id === life.star);
    const light = LIGHT_WORDS[(star?.stage ?? 'yellowDwarf') as LightId] ?? LIGHT_WORDS.yellowDwarf;
    const leavesFrom = LIFE_RUNGS.findIndex((r) => r.id === 'light');
    return {
      rung: rung?.name ?? '',
      kinds: formatKinds(progress.kinds),
      line: rung?.line ?? '',
      blurb: rung?.blurb ?? '',
      earth: lowerFirst(rung?.earth ?? ''),
      star: star?.name ?? '',
      light: lowerFirst(light.name),
      world: life.world === 'ocean' ? 'An ocean world' : 'A desert world',
      began: new Date(life.bornAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      fraction: progress.index < LAST_RUNG ? progress.fraction : 1,
      next: next?.name ?? '',
      nextIn: next ? roughly(progress.toNext) : '',
      fork: lifeForkView(),
      origin: lowerFirst(LIFE_FORK_WORDS.origin.options[life.origin] ?? ''),
      leaves: progress.index >= leavesFrom ? lowerFirst(LIFE_FORK_WORDS.leaves.options[life.leaves] ?? '') : '',
    };
  }

  /** Life's ladder for the Journal: every rung named, and the words of those already reached. */
  function lifeLadderViews(): LifeRungView[] {
    const at = lifeProgress(state)?.index ?? -1;
    if (at < 0) return [];
    return LIFE_RUNGS.map((rung, index) => ({
      id: rung.id,
      name: rung.name,
      earth: index <= at ? rung.earth : '',
      kinds: rung.kinds !== null ? formatKinds(rung.kinds) : '',
      blurb: index <= at ? rung.blurb : '',
      reached: index <= at,
      current: index === at,
    }));
  }

  /**
   * What life is made of, and which of your stars made it, from when a world can first be made:
   * the rich clouds are rich in this. Hydrogen and the rest of the iron are no star's in
   * particular, so they are said without names.
   */
  function madeViews(): MadeView[] {
    if (state.life === null && state.cloud?.rich !== true && !lifeCanBegin(state)) return [];
    const key = `${state.sky.length}|${state.life?.star ?? 0}`;
    if (key === madeCache.key) return madeCache.views;
    const made = whatTheyMade(state.sky, state.life?.star ?? null);
    const views: MadeView[] = [
      { what: 'Hydrogen', how: 'is older than any star. It was made in the first minutes, before there were stars.' },
    ];
    if (made.shells.length > 0) {
      views.push({
        what: 'Carbon and nitrogen',
        how:
          made.shells.length === 1
            ? `were shed in the shell of ${namesOf(made.shells)}, as it became a white dwarf.`
            : `were shed in the shells of ${namesOf(made.shells)}, as they became white dwarfs.`,
      });
    }
    if (made.supernovae.length > 0) {
      views.push({
        what: 'Oxygen, silicon, sulfur, phosphorus and some of the iron',
        how: `were made in the ${made.supernovae.length === 1 ? 'supernova' : 'supernovae'} of ${namesOf(made.supernovae)}.`,
      });
    }
    views.push({ what: 'The rest of the iron', how: 'came from white dwarfs that exploded long after they formed.' });
    if (made.embers.length > 0) {
      const one = made.embers.length === 1;
      views.push({
        what: one ? 'Your red dwarf' : `Your ${made.embers.length} red dwarfs`,
        how: one ? 'has made nothing yet. No red dwarf has ever died.' : 'have made nothing yet. None has ever died.',
      });
    }
    madeCache = { key, views };
    return views;
  }

  /**
   * A finished world waits for someone to watch life begin on it. Once someone is, First Life:
   * a moment, or at once with reduced motion or without a field to show it in. Never while
   * another moment has the screen, or while the away dialog is still being read.
   */
  function watchForFirstLife(): void {
    if (!worldReady(state) || firstLifeing || pending || collapsing || future || view.moment !== '' || view.away) return;
    if (document.visibilityState !== 'visible') return;
    const cloud = state.cloud;
    if (!cloud) return;
    if (!field || state.settings.reducedMotion) {
      firstLifeTurn();
      return;
    }
    systemOpen = false;
    galaxyOpen = false;
    firstLifeing = { turnIn: turnDelay('firstLife') };
    field.promote({ kind: 'firstLife', colour: FIRST_GLINT, to: 'world', origin: originOf(worldOf(cloud)) });
    ambience?.firstLife();
    view.moment = 'firstLife';
    view.momentPhase = 'gather';
    momentTimer = 0;
  }

  /** First Life's turn: the world's star joins your sky, and life's clock starts. */
  function firstLifeTurn(): void {
    firstLifeing = null;
    if (!beginLife(state, Date.now())) {
      // Nothing waits on a finished world any more: the moment ends without life, and quietly.
      view.moment = '';
      view.momentPhase = '';
      ambience?.cancelFirstLife();
      return;
    }
    lifeRungSeen = 0;
    refreshScene();
    refreshField();
    ambience?.alive();
    const first = LIFE_RUNGS[0];
    announcements.unshift({
      eyebrow: first?.name ?? 'First Life',
      title: first?.line ?? '',
      body: 'Nobody knows how this happens. It only had to happen once.',
    });
    showNextAnnouncement();
    askToKeep();
    save();
    refreshView();
    view.moment = 'firstLife';
    view.momentPhase = 'after';
    momentTimer = MOMENT_AFTER_TURN;
  }

  /** Life has climbed a rung while the page was open: say so, with the rung's line. */
  function noticeLifeRung(): void {
    const progress = lifeProgress(state);
    if (!progress) {
      lifeRungSeen = -1;
      return;
    }
    if (lifeRungSeen < 0 || progress.index < lifeRungSeen) {
      lifeRungSeen = progress.index;
      return;
    }
    if (progress.index === lifeRungSeen) return;
    lifeRungSeen = progress.index;
    const rung = LIFE_RUNGS[progress.index];
    if (!rung) return;
    announcements.push({
      eyebrow: rung.name,
      title: rung.line,
      body: '',
      // A bell only where the world is the one being watched; in a run, the line alone.
      sound: () => {
        if (worldInMiddle()) ambience?.bell();
      },
    });
  }

  function feedingView(feeding: Feeding, suns: number): FeedingView {
    const held = isHeld(state);
    return {
      name: feeding.name,
      // Still a neutron star until it falls; after that it is the hole being fed.
      first: feeding.kind === 'companion' && state.hole === null,
      suns: formatSuns(suns),
      to: formatSuns(grow(feeding.from, feeding.length, false).suns),
      left: held ? '' : roughly(feeding.length - feeding.fed),
      canRest: state.hole !== null,
      star: feeding.star !== undefined ? (state.sky.find((star) => star.id === feeding.star)?.name ?? '') : '',
    };
  }

  /** The feedings on offer, kept until something they are worked out from changes. */
  let feedingOffersCache: { key: string; views: FeedingOfferView[] } = { key: '', views: [] };

  function feedingOfferViews(): FeedingOfferView[] {
    const key = [state.cloud === null, state.sky.length, state.hole?.feedings ?? -1, (holeSuns(state) ?? 0).toPrecision(5), isFeeding(state)].join('|');
    if (key === feedingOffersCache.key) return feedingOffersCache.views;
    const views = feedingOffers(state).map((offer, index) => ({
      index,
      name: offer.name,
      length: offer.length,
      to: formatSuns(offer.to),
      reaches: offer.reaches ?? '',
      first: offer.kind === 'companion',
      star: offer.star !== undefined ? (state.sky.find((star) => star.id === offer.star)?.name ?? '') : '',
    }));
    feedingOffersCache = { key, views };
    return views;
  }

  function holeView(hole: Hole, suns: number): HoleView {
    const index = Math.max(0, holeClassFor(suns));
    const here = HOLE_CLASSES[index];
    return {
      className: here?.name ?? 'Black Hole',
      suns: formatSuns(suns),
      analogue: here?.analogue ?? '',
      blurb: here?.blurb ?? '',
      star: state.sky.find((star) => star.id === hole.star)?.name ?? '',
      born: new Date(hole.bornAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      mergers: hole.mergers,
      fraction: classFraction(suns),
      next: HOLE_CLASSES[index + 1]?.name ?? 'the end of its ladder',
      atLimit: suns >= HOLE_LIMIT * (1 - 1e-9),
    };
  }

  /**
   * Let the neutron star at the limit fall. First Light run backwards: a moment when someone
   * is watching, and at once when nobody is. It never happens to an empty room on its own,
   * because it only happens when asked.
   */
  function beginCollapse(): void {
    if (!isHeld(state) || collapsing || pending || state.cloud !== null) return;
    const watched = field !== null && !state.settings.reducedMotion && document.visibilityState === 'visible';
    if (!watched) {
      collapseTurn();
      return;
    }
    collapsing = { turnIn: turnDelay('collapse') };
    // It does not explode, it goes out: the field stills, it reddens and dims, the dark, and the
    // sky coming back bent round a black disc. The field turns with the game's clock.
    field?.promote({ kind: 'collapse', colour: stageAt(stageIndexById('blackHole')).look.particle, to: 'hole' });
    // From the moment it begins: drawn in, then a glide down into silence until the bell.
    ambience?.collapse();
    view.moment = 'collapse';
    view.momentPhase = 'gather';
    momentTimer = 0;
  }

  /** The turn: it is a black hole, and the light coming back is bending round it. */
  function collapseTurn(): void {
    collapsing = null;
    if (!letItFall(state, Date.now())) {
      // Nothing waits at the limit any more: the moment ends without a hole, and without a bell.
      view.moment = '';
      view.momentPhase = '';
      ambience?.cancelCollapse();
      return;
    }
    refreshField();
    // The hole ringing, as it settles: its own notes, and the drone back in its key.
    ambience?.ring();
    const first = HOLE_CLASSES[0];
    announcements.unshift({ eyebrow: 'Collapse', title: first?.name ?? 'Black Hole', body: first?.blurb ?? '' });
    showNextAnnouncement();
    save();
    refreshView();
    view.moment = 'collapse';
    view.momentPhase = 'after';
    momentTimer = MOMENT_AFTER_TURN;
  }

  // ---------------------------------------------------------------- the galaxy

  /** At Supermassive the hole is a galactic nucleus: the band across your sky is the galaxy round it. */
  function canSeeGalaxy(): boolean {
    return (
      field?.hasGalaxy === true &&
      state.hole !== null &&
      (holeInMiddle() === 'hole' || worldInMiddle()) &&
      (holeSuns(state) ?? 0) >= GALAXY_FROM &&
      !future &&
      !collapsing &&
      !pending &&
      view.moment === ''
    );
  }

  function galaxyStars(): { stars: GalaxyStar[]; shape: GalaxyShape | undefined } {
    const key = `${state.skySeed}|${state.sky.map((star) => star.id).join(',')}|${state.life?.star ?? 0}|${state.life?.bornAt ?? 0}`;
    if (key !== galaxyCache.key) {
      const galaxy = galaxyOf(state.sky, state.skySeed);
      // When life reaches each star is fixed by the sky, so it is worked out with the places.
      const spread = spreadIn(state, galaxy);
      const stars = galaxy.stars.flatMap((place) => {
        const record = state.sky.find((star) => star.id === place.id);
        if (!record) return [];
        const stage = stageAt(safeStageIndex(record.stage));
        const reachedAt = spread?.byId.get(record.id)?.at;
        return [
          {
            ...place,
            name: record.name,
            colour: stage.look.core,
            ...(reachedAt !== undefined
              ? {
                  reachedAt,
                  made: new Date(record.releasedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
                  className: stage.name,
                }
              : {}),
          },
        ];
      });
      galaxyCache = { key, stars, shape: galaxy.shape };
    }
    return galaxyCache;
  }

  function showGalaxy(open: boolean): void {
    const next = open && canSeeGalaxy();
    if (next === galaxyOpen) return;
    galaxyOpen = next;
    // The edge is seen from the galaxy: closing one closes both, and the field brings it in first.
    if (!galaxyOpen) edgeOpen = false;
    if (galaxyOpen) {
      announcements.unshift({ eyebrow: 'Its galaxy', title: 'Everything you made, seen from outside it', body: '' });
      showNextAnnouncement();
    }
    refreshField();
    refreshView();
  }

  /** Life's spread now, as the galaxy view is told it: null before First Life. */
  function lifeNow(): SpreadNow | null {
    const spread = spreadIn(state);
    return spread ? spreadNow(spread, lifeSeconds(state)) : null;
  }

  /** On the last rung, from the galaxy: everything that can ever be reached, and how little that is. */
  function canSeeEdge(): boolean {
    return galaxyOpen && field?.hasEdge === true && lifeProgress(state)?.index === LAST_RUNG;
  }

  function showEdge(open: boolean): void {
    const next = open && canSeeEdge();
    if (next === edgeOpen) return;
    edgeOpen = next;
    refreshField();
    refreshView();
  }

  /** The light from your galaxy has gone as far as it ever can. Said once per viewing. */
  function edgeReached(): void {
    if (!edgeOpen) return;
    announcements.unshift({
      eyebrow: 'The Edge',
      title: 'Nothing further can ever be reached.',
      body: 'Even at the speed of light, something leaving now could only ever reach about one galaxy in twenty of those we can see. The rest are being carried off faster than anything can cross.',
    });
    showNextAnnouncement();
  }

  /**
   * Life has reached more of your stars while the page was open: say each, by name. Many at once
   * (the tab was hidden a while) are said as one line, and Fermi's question when its time comes.
   */
  function noticeSpread(): void {
    const spread = spreadIn(state);
    if (!spread) {
      spreadSeen = -1;
      return;
    }
    const now = lifeSeconds(state);
    if (spreadSeen < 0 || now < spreadSeen) {
      spreadSeen = now;
      return;
    }
    if (now === spreadSeen) return;
    const reached = reachedBetween(spread, spreadSeen, now);
    const fermi = spreadSeen < FERMI_AT && now >= FERMI_AT;
    spreadSeen = now;
    if (reached.length > 2) {
      announce('Your Stars', `Life has reached ${reached.length} more of your stars.`, '');
    } else {
      for (const star of reached) announce('Your Stars', reachedLine(state.sky, star.id, Date.now()), '');
    }
    if (fermi) announce('Your Stars', FERMI_LINE, '');
  }

  // ---------------------------------------------------------------- let time pass

  /** Close to the edge a second of yours is a year outside, then a century: round the hole, when nothing else is happening. */
  function canLetTimePass(): boolean {
    return (
      field !== null &&
      state.hole !== null &&
      holeInMiddle() === 'hole' &&
      !collapsing &&
      !pending &&
      view.moment === '' &&
      !systemOpen &&
      !galaxyOpen
    );
  }

  function letTimePass(): void {
    if (future || !canLetTimePass() || !state.hole) return;
    const show = futureOf(state.sky, { suns: holeSuns(state) ?? state.hole.suns, star: state.hole.star });
    future = { show, t: 0, first: true };
    field?.setFuture(
      show,
      state.sky.map((star) => ({ x: star.x, y: star.y, colour: stageAt(safeStageIndex(star.stage)).look.core })),
    );
    // The show's own lines have the whisper while it runs; anything waiting waits for the end.
    announceTimer = 0;
    view.announceEyebrow = '';
    view.announceTitle = '';
    view.announceBody = '';
    refreshView();
  }

  /** Back to now: at the end of the show, or early, which the sound has to be told. */
  function endFuture(early: boolean): void {
    if (!future) return;
    future = null;
    field?.setFuture(null, []);
    if (early) ambience?.endFuture();
    view.announceEyebrow = '';
    view.announceTitle = '';
    view.announceBody = '';
    refreshView();
  }

  function onFutureEvent(event: FutureEvent): void {
    if (event.kind === 'sound') {
      if (ambience) playCue(event, ambience);
      return;
    }
    // The last of your stars has gone out, and the promise is kept: a red dwarf outlived the rest.
    if (event.kind === 'starEnds' && event.last) {
      state.stats.futuresWatched += 1;
      save();
    }
  }

  /** The show's clock, which the game keeps and the field draws by. */
  function stepFuture(dt: number): void {
    if (!future) return;
    // Something took the hole out of the middle: a star chosen, the sheet's doing. Back to now.
    if (holeInMiddle() !== 'hole') {
      endFuture(true);
      return;
    }
    const from = future.t;
    future.t += dt;
    for (const event of eventsBetween(future.show, future.first ? -1 : from, future.t)) onFutureEvent(event);
    future.first = false;
    field?.futureAt(future.t);
    const caption = captionAt(future.show, future.t);
    view.announceEyebrow = caption?.eyebrow ?? '';
    view.announceTitle = caption?.title ?? '';
    view.announceBody = caption?.body ?? '';
    if (future.t >= future.show.duration) endFuture(false);
  }

  // ---------------------------------------------------------------- moments

  /** The stage the field, the caption and the drone show: the old one until a moment turns. */
  function shownStage(): number {
    return pending ? pending.from : stageIndexFor(state.totalMassEver);
  }

  /**
   * Notice a promotion, once, before anything is drawn from the new stage.
   *
   * Both refreshes call this first. The field refreshes on its own, slower timer, and when it
   * was the first to run after the tick that crossed a threshold it drew the new body before
   * the moment existed; the moment then held the old stage for its gather, the field saw the
   * body change back, took that for the turn, and the moment was over before it began. If
   * several stages were crossed at once only the highest is worth saying, and a long absence
   * says it in its own dialog instead.
   */
  function noticePromotion(): void {
    const index = stageIndexFor(state.totalMassEver);
    if (index <= state.stageSeen) return;
    const from = state.stageSeen;
    state.stageSeen = index;
    beginMoment(from, index);
  }

  /** A promotion was crossed: make it a moment, or say it at once if nobody is watching. */
  function beginMoment(from: number, to: number): void {
    if (pending) {
      const becomesIgnition = pending.kind !== 'ignition' && pending.from < IGNITION_STAGE && to >= IGNITION_STAGE;
      if (!becomesIgnition) {
        // Another before the last has turned: the turn shows this one instead.
        pending.to = to;
        return;
      }
      // The climb ran on into ignition before the last one turned. That is First Light, which
      // happens once a run, so it starts again as one rather than being folded into a bell.
      from = pending.from;
      pending = null;
    }
    const ignition = from < IGNITION_STAGE && to >= IGNITION_STAGE;
    const kind: MomentKind = ignition ? 'ignition' : state.playTime - lastMomentAt < BRIEF_WITHIN ? 'brief' : 'promotion';
    lastMomentAt = state.playTime;
    const watched = field !== null && !state.settings.reducedMotion && document.visibilityState === 'visible';
    if (!watched) {
      turn(kind, from, to);
      return;
    }
    // A moment in the run has the screen: a visit to the world ends for it.
    if (worldVisit) {
      worldVisit = false;
      refreshField();
    }
    const stage = stageAt(to);
    field?.promote({ kind, colour: ignition ? stage.look.core : stage.look.particle, to: stage.look.body });
    ambience?.hush(turnDelay(kind));
    pending = { from, to, kind, turnIn: turnDelay(kind) };
    view.moment = kind;
    view.momentPhase = 'gather';
    momentTimer = 0;
  }

  /**
   * The turn: the new body, its name, and the bell. At First Light, a chord instead; and past
   * eight solar masses, where a star can only end in a supernova, a heavier bell.
   */
  function turn(kind: MomentKind, from: number, to: number): void {
    pending = null;
    const stage = stageAt(to);
    // The field and the drone first, so the chord is struck in the new key.
    refreshField();
    if (kind === 'ignition') ambience?.ignite();
    else if (stage.fate === 'supernova' && stageAt(from).fate !== 'supernova') ambience?.toll();
    else ambience?.bell();
    announcements.unshift({ eyebrow: kind === 'ignition' ? 'First light' : 'You are now', title: stage.name, body: stage.blurb });
    showNextAnnouncement();
    refreshView();
    view.moment = kind;
    view.momentPhase = 'after';
    momentTimer = MOMENT_AFTER_TURN;
  }

  /** A released star has reached its place in your sky. */
  function arrived(): void {
    ambience?.chime();
    if (pending) return;
    view.moment = 'arrival';
    view.momentPhase = 'after';
    momentTimer = ARRIVAL_SECONDS;
  }

  /** Forget any moment in flight: the run it belonged to is gone. */
  function clearMoment(): void {
    pending = null;
    momentTimer = 0;
    view.moment = '';
    view.momentPhase = '';
    // A collapse, the far future and the galaxy all belong to the state they began in. When
    // that is gone — a reset, an import — they go with it, and the sound comes back to the drone.
    if (collapsing) {
      collapsing = null;
      ambience?.cancelCollapse();
    }
    if (firstLifeing) {
      firstLifeing = null;
      ambience?.cancelFirstLife();
    }
    lifeRungSeen = -1;
    spreadSeen = -1;
    worldVisit = false;
    endFuture(true);
    galaxyOpen = false;
    edgeOpen = false;
  }

  /** A fork as the caption offers it, with the answer it already has marked. */
  function forkView(id: ForkId, cloud: NonNullable<GameState['cloud']>): ForkView {
    if (id === 'world') {
      const world = worldOf(cloud);
      return {
        id,
        ask: 'This world',
        options: [
          { id: 'ocean', label: 'Ocean', chosen: world === 'ocean' },
          { id: 'desert', label: 'Desert', chosen: world === 'desert' },
        ],
      };
    }
    const giant = giantOf(cloud);
    return {
      id,
      ask: 'Around it',
      options: [
        { id: 'rings', label: 'Rings', chosen: giant === 'rings' },
        { id: 'moons', label: 'Moons', chosen: giant === 'moons' },
      ],
    };
  }

  // ---------------------------------------------------------------- the view

  function refreshView(): void {
    const rates = deriveRates(state);
    const notation = state.settings.notation;

    const now = Date.now();
    if (now - massPaintedAt >= 1000 || view.mass === '0') {
      view.mass = format(state.mass, notation);
      massPaintedAt = now;
    }
    view.massPerSecond = format(rates.massPerSecond, notation);

    // First, so that everything below already knows whether a moment is holding the old stage.
    noticePromotion();
    noticeLifeRung();
    noticeSpread();
    const progress = stageProgress(state.totalMassEver);

    view.stageName = progress.stage.name;
    view.stageAnalogue = progress.stage.analogue;
    view.stageFraction = progress.fraction;
    // The ladder goes on, but this cloud does not: past its ceiling there is no next stage.
    const next = state.cloud && progress.index >= ceilingStageOf(state.cloud) ? null : progress.next;
    view.nextStageName = next?.name ?? '';
    view.nextStageThreshold = next?.threshold ? format(next.threshold, notation) : '';

    // The ladder has to be visibly worth climbing, or this is the old problem wearing a
    // different hat: the multiplier is real but folded into a number nobody attributes to it.
    view.ladderBonus = rates.promotionMultiplier > 1.005 ? `x${rates.promotionMultiplier.toFixed(2)}` : '';
    view.nextPromotion = next
      ? `x${(promotionMultiplier(progress.index + 1) / rates.promotionMultiplier).toFixed(2)}`
      : '';

    // --- the run -----------------------------------------------------------------------
    const cloud = state.cloud;
    view.choosing = cloud === null;
    view.cloudName = cloud?.name ?? '';
    view.cloudCeiling = cloud ? stageAt(ceilingStageOf(cloud)).name : '';
    view.cloudTrait = cloud ? TRAIT_DEFS[cloud.trait].name : '';
    view.cloudHue = cloud?.hue ?? view.cloudHue;
    view.remaining = rates.remaining;
    view.complete = rates.complete;
    const eta = runEta();
    view.eta = eta.finished;
    view.offers = offerViews();

    // The caption: one line about what comes next, in words.
    view.accent = accentOf(stageAt(progress.index).look.core);
    if (!cloud) {
      view.captionNext = 'Choose the next cloud when you like.';
      view.hairline = 0;
    } else if (rates.complete) {
      // A world has nothing to let go: it is finished when nothing more falls on it.
      view.captionNext = cloud.rich ? 'Nothing more is falling on it.' : 'Its cloud is spent. Let it go when you like.';
      view.hairline = 1;
    } else if (next) {
      view.captionNext = eta.nextStage ? `${next.name} ${eta.nextStage}` : next.name;
      view.hairline = progress.fraction;
    } else {
      // At the cloud's ceiling, the hairline measures the cloud running out, in orders.
      const from = stageAt(progress.index).threshold;
      const to = capOf(cloud).mul(COMPLETE_AT);
      const span = from && from.gt(0) ? to.log10() - from.log10() : 1;
      const here = from && from.gt(0) ? state.totalMassEver.log10() - from.log10() : 0;
      view.hairline = span > 0 ? Math.max(0, Math.min(1, here / span)) : 1;
      view.captionNext = eta.finished ? `Finished ${eta.finished}` : 'Finishing';
    }

    // --- the black hole --------------------------------------------------------------------
    const middle = holeInMiddle();
    const suns = holeSuns(state);
    const held = isHeld(state);
    const feeding = isFeeding(state);
    view.held = held;
    view.subject = worldInMiddle() ? 'world' : cloud ? 'star' : (middle ?? 'none');
    // Between stars is wherever a star can be chosen: with nothing under way, or with a neutron
    // star waiting at the limit, which can wait through one.
    view.choosing = cloud === null && (!feeding || held);
    view.feeding = !cloud && feeding && state.feeding && suns !== null ? feedingView(state.feeding, suns) : null;
    view.feedingOffers = view.choosing ? feedingOfferViews() : [];
    view.richOffers = view.choosing ? richOfferViews() : [];
    view.hole = state.hole ? holeView(state.hole, suns ?? state.hole.suns) : null;

    if (middle && suns !== null) {
      // The caption speaks of what is in the middle, weighed in real suns.
      view.mass = formatSuns(suns);
      if (middle === 'neutron') {
        view.stageName = 'Neutron Star';
        view.accent = accentOf(stageAt(stageIndexById('neutronStar')).look.particle);
        view.hairline = held ? 1 : classFraction(suns);
        view.captionNext = held
          ? 'At the limit. Let it fall when you like.'
          : `At the limit ${roughly(secondsToReach(suns, TOV_LIMIT))}`;
      } else {
        const index = Math.max(0, holeClassFor(suns));
        view.stageName = HOLE_CLASSES[index]?.name ?? 'Black Hole';
        view.accent = accentOf(stageAt(stageIndexById('blackHole')).look.particle);
        view.hairline = classFraction(suns);
        const f = state.feeding;
        if (feeding && f) {
          const next = HOLE_CLASSES[index + 1];
          const toNext = next ? secondsToReach(suns, next.from) : Infinity;
          view.captionNext =
            next && toNext <= f.length - f.fed
              ? `${next.name} ${roughly(toNext)}`
              : `${formatSuns(grow(f.from, f.length, false).suns)} when it has all fallen in`;
        } else if (suns >= HOLE_LIMIT * (1 - 1e-9)) {
          view.captionNext = lifeCanBegin(state)
            ? 'Nothing more falls in. Choose what comes next when you like.'
            : 'Nothing more falls in.';
        } else if (f && feedingDone(state)) {
          view.captionNext = 'It has eaten everything it was given. Feed it again when you like.';
        } else {
          view.captionNext = 'Nothing is falling in. Feed it, or choose the next cloud, when you like.';
        }
      }
    } else if (!cloud) {
      const neutron = state.hole ? null : firstNeutronStar(state.sky);
      if (neutron) view.captionNext = `Choose the next cloud, or feed ${neutron.name}'s neutron star, when you like.`;
    }

    // --- the living world ------------------------------------------------------------------
    // Between stars, the caption speaks of life: its rung, and how many kinds of it there are.
    if (worldInMiddle() && state.life) {
      const progress = lifeAt(lifeSeconds(state));
      const rung = LIFE_RUNGS[progress.index];
      const next = LIFE_RUNGS[progress.index + 1];
      view.stageName = rung?.name ?? 'First Life';
      view.mass = formatKinds(progress.kinds);
      // From Your Stars the caption counts places instead: how many of your stars life is on.
      const spread = progress.index >= rungIndexById('yourStars') ? spreadIn(state) : null;
      if (spread) view.mass = placesWords(starsReached(spread, progress.seconds));
      view.accent = accentOf(progress.index >= LIGHT_RUNG ? LEAF_ACCENT[state.life.leaves] : stageAt(PLANET_STAGE).look.core);
      view.hairline = next ? progress.fraction : 1;
      view.captionNext = next ? `${next.name} ${roughly(progress.toNext)}` : (rung?.line ?? '');
    }

    // Through a moment's gather the caption holds the stage being left, its line drawn full
    // and nothing said after it: the name changes at the turn, with the body.
    if (pending) {
      const leaving = stageAt(pending.from);
      view.stageName = leaving.name;
      view.accent = accentOf(leaving.look.core);
      view.hairline = 1;
      view.captionNext = '';
    }
    if (firstLifeing) {
      view.hairline = 1;
      view.captionNext = '';
    }

    // --- letting go ----------------------------------------------------------------------
    view.canRelease = canRelease(state);
    const value = releaseValue(state);
    const asStage = stageAt(progress.index);
    view.releaseAs = view.canRelease ? asStage.name : '';
    view.releaseFate = view.canRelease && asStage.fate ? FATE_WORDS[asStage.fate] : '';
    view.releaseStardust = value.stardust;
    view.releaseDiscovery = value.discovery;
    view.releasing = state.playTime < releasingUntil;

    // --- the fork ------------------------------------------------------------------------
    const forkId = openFork(cloud, shownStage());
    view.fork = worldInMiddle() ? lifeForkView() : forkId && cloud ? forkView(forkId, cloud) : null;

    // --- life --------------------------------------------------------------------------------
    view.life = lifeView();
    view.lifeLadder = lifeLadderViews();
    view.made = madeViews();
    view.madeRedDwarf = view.made.length > 0 && (state.life ? state.life.light === 0 : cloud?.rich !== true || lightOf(cloud) === 0);
    view.richRun = cloud?.rich === true;
    if (worldVisit && (!state.life || !cloud)) worldVisit = false;
    view.worldVisit = worldVisit;
    view.worldVisitAvailable = worldVisit || (state.life !== null && cloud !== null && !pending && !collapsing && !firstLifeing);
    const body = stageAt(shownStage());
    view.worldBack = `Back to the ${body.spectral ? 'star' : body.name.toLowerCase()}`;
    view.richStar = cloud?.rich ? lowerFirst(LIGHT_WORDS[cloud.star as LightId]?.name ?? '') : '';

    // --- the system view ------------------------------------------------------------------
    view.systemAvailable = !worldVisit && currentPlanets() !== null;
    if (!view.systemAvailable) systemOpen = false;
    view.systemOpen = systemOpen;

    // --- the galaxy -----------------------------------------------------------------------
    if (galaxyOpen && !canSeeGalaxy()) galaxyOpen = false;
    view.galaxyOpen = galaxyOpen;
    view.galaxyAvailable = galaxyOpen || canSeeGalaxy();
    if (edgeOpen && !canSeeEdge()) edgeOpen = false;
    view.edgeOpen = edgeOpen;
    view.edgeAvailable = edgeOpen || canSeeEdge();

    // --- let time pass --------------------------------------------------------------------
    view.futureOpen = future !== null;
    view.futureAvailable = future !== null || canLetTimePass();

    // --- the sky -----------------------------------------------------------------------
    view.stardust = formatStardust(state.stardust);
    view.skyBonus = `x${rates.skyMultiplier.toFixed(2)}`;
    // Worked out once for the whole catalogue, not once a star.
    const spread = spreadIn(state);
    const lifeClock = lifeSeconds(state);
    view.sky = state.sky
      .map((star) => {
        const stage = stageAt(safeStageIndex(star.stage));
        return {
          id: star.id,
          name: star.name,
          className: stage.name,
          system: systemWords(star.world, star.giant),
          letter: stage.spectral ?? '',
          colour: css(stage.look.core),
          made: new Date(star.releasedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
          took: formatDuration(star.seconds),
          completed: star.completed,
          cloud: star.cloud,
          x: star.x,
          y: star.y,
          fell: star.fell === true,
          alive: state.life?.star === star.id,
          reached:
            spread && state.life ? (reachedDayLine(spread, star.id, lifeClock, state.life, state.stats.startedAt) ?? '') : '',
        };
      })
      .reverse();

    const tree = treeEffects(state);
    const effectOf: Record<StardustId, string> = {
      reach: `clouds up to ${stageAt(stageOfClass(tree.maxClass)).name}`,
      enrichment: tree.massMultiplier > 1 ? `x${tree.massMultiplier.toFixed(2)} to all mass` : 'none yet',
      ignition: tree.startingTier > 0 ? `start at ${elementAt(tree.startingTier).name}` : 'start at hydrogen',
      gaze: `${tree.offers} clouds to choose from`,
    };

    view.stardustUpgrades = STARDUST_LIST.map((def) => {
      const level = state.stardustLevels[def.id];
      const cost = stardustCost(def, level);
      return {
        id: def.id,
        name: def.name,
        blurb: def.blurb,
        perLevel: def.perLevel,
        effect: effectOf[def.id],
        level,
        maxLevel: def.maxLevel,
        cost: cost === null ? '' : formatStardust(cost),
        affordable: cost !== null && state.stardust >= cost,
        maxed: cost === null,
      };
    });

    // The two a collapse brings are reached once they are yours: a neutron star in your sky,
    // and the hole one of them became.
    const haveNeutronStar = firstNeutronStar(state.sky) !== null;
    view.stages = STAGES.map((stage, index) => ({
      id: stage.id,
      name: stage.name,
      analogue: stage.analogue,
      threshold: stage.threshold ? format(stage.threshold, notation) : '—',
      viaCollapse: stage.threshold === null,
      reached:
        stage.threshold !== null
          ? index <= progress.index
          : (stage.id === 'neutronStar' && haveNeutronStar) || (stage.id === 'blackHole' && state.hole !== null),
      current: index === progress.index && state.cloud !== null,
    }));
    const holeAt = state.hole ? holeClassFor(holeSuns(state) ?? state.hole.suns) : -1;
    view.holeLadder = HOLE_CLASSES.map((rung, index) => ({
      id: rung.id,
      name: rung.name,
      analogue: rung.analogue,
      from: formatSuns(rung.from),
      reached: index <= holeAt,
      current: index === holeAt,
    }));

    view.spawnRate = rates.spawnRate.toFixed(1);
    view.captureFraction = `${(rates.captureFraction * 100).toFixed(1)}%`;
    view.massPerParticle = format(rates.massPerParticle, notation);
    // Shown without the ladder's share, which gets its own line. Multiplying them together
    // is the reader's job and the breakdown says so.
    view.globalMultiplier = `x${(rates.globalMultiplier / rates.promotionMultiplier).toFixed(2)}`;

    const buildRow = (def: (typeof UPGRADE_LIST)[number]): UpgradeView => {
      const cost = nextCost(state, def.id);
      const wallet = def.currency === 'energy' ? state.energy : state.mass;
      const income = def.currency === 'energy' ? rates.energyPerSecond : rates.massPerSecond;
      const affordable = wallet.gte(cost);
      const best = maxAffordable(def, state.levels[def.id], wallet, rates.stage);
      const seconds = affordable
        ? 0
        : income.lte(0)
          ? Infinity
          : cost.sub(wallet).div(income).toNumber();

      // What one more level actually does. Cheapest-first automation cannot tell that an
      // upgrade has saturated, so the player needs to be able to.
      //
      // Measured against the thing the upgrade actually moves: a disk level usually changes
      // mass income by nothing at all, right up until it tips the core over a fusion
      // threshold, so showing it as "+0% income" would read as broken rather than as
      // progress towards the next element.
      const probe: GameState = {
        ...state,
        levels: { ...state.levels, [def.id]: state.levels[def.id] + 1 },
      };
      const after = deriveRates(probe);
      const gainFraction =
        def.term === 'energy'
          ? after.diskThroughput / rates.diskThroughput - 1
          : def.term === 'requirement'
            ? 1 - after.requirementScale / rates.requirementScale
            : after.massPerSecond.div(rates.massPerSecond).toNumber() - 1;
      const gainLabel =
        def.term === 'energy' ? 'throughput' : def.term === 'requirement' ? 'cheaper to hold' : 'income';

      const open = isOpen(state, def.id);
      const settled =
        open &&
        isFlowing(state, def.id) &&
        def.currency === 'mass' &&
        paybackSeconds(state, def.id, rates) > paybackHorizon(state, rates);
      const status: UpgradeView['state'] = !open
        ? 'closed'
        : !state.autoBuy[def.id]
          ? 'held'
          : settled
            ? 'settled'
            : 'flowing';

      return {
        id: def.id,
        name: def.name,
        blurb: def.blurb,
        term: def.term,
        perLevel: def.perLevel,
        level: state.levels[def.id],
        cost: format(cost, notation),
        affordable,
        maxLevels: best.levels,
        maxCost: format(best.cost, notation),
        eta: affordable ? '' : roughly(seconds),
        gain: `+${(gainFraction * 100).toFixed(gainFraction < 0.01 ? 2 : 1)}% ${gainLabel}`,
        autoBuy: state.autoBuy[def.id],
        open,
        state: status,
        canBegin: !open && affordable,
        rebased: def.rebased === true,
        currency: def.currency,
      };
    };

    const visible = UPGRADE_LIST.filter((def) => isUnlocked(state, def));
    view.upgrades = visible.filter((def) => def.term !== 'energy' && def.term !== 'requirement').map(buildRow);
    view.energyUpgrades = visible.filter((def) => def.term === 'energy' || def.term === 'requirement').map(buildRow);

    // The one thing the game asks of a first run: begin each current once. Offered in the
    // caption only when it can actually be done, so it is an invitation and never a nag.
    const begin = cloud ? UPGRADE_LIST.find((def) => isUnlocked(state, def) && !isOpen(state, def.id) && canAfford(state, def.id)) : undefined;
    view.beginnable = begin ? { id: begin.id, name: begin.name, cost: format(nextCost(state, begin.id), notation) } : null;

    // --- the energy economy ---------------------------------------------------------
    view.energyUnlocked = rates.energyPerSecond.gt(0);
    view.energy = format(state.energy, notation);
    view.energyPerSecond = format(rates.energyPerSecond, notation);
    view.throughput = `${(rates.diskThroughput * 100).toPrecision(3)}%`;

    const element = elementAt(rates.elementTier);
    view.elementName = element.name;
    view.elementSymbol = element.symbol;
    view.elementBlurb = element.blurb;
    view.elementMultiplier = `x${rates.elementMultiplier.toFixed(2)}`;
    view.nextElementName = REACHABLE_ELEMENTS[rates.elementTier + 1]?.name ?? '';

    // Measured in orders of throughput, because that is how throughput moves.
    const need = rates.nextElementRequirement;
    const have = element.requires === null ? 0 : element.requires * rates.requirementScale;
    view.elementProgress =
      need === null || need <= 0
        ? 1
        : Math.max(
            0,
            Math.min(
              1,
              (Math.log10(rates.diskThroughput) - Math.log10(Math.max(have, 1e-12))) /
                (Math.log10(need) - Math.log10(Math.max(have, 1e-12))),
            ),
          );

    view.elements = ELEMENTS.map((entry, index) => ({
      id: entry.id,
      name: entry.name,
      symbol: entry.symbol,
      multiplier: `x${entry.multiplier.toFixed(2)}`,
      requires: entry.requires === null ? '—' : `${(entry.requires * rates.requirementScale * 100).toPrecision(3)}%`,
      reached: entry.requires !== null && index <= rates.elementTier,
      current: index === rates.elementTier,
      unreachable: entry.requires === null,
    }));

    const unlocked = new Set(state.achievements);
    view.achievements = ACHIEVEMENTS.map((achievement) => ({
      id: achievement.id,
      name: achievement.name,
      how: achievement.how,
      unlocked: unlocked.has(achievement.id),
    }));
    view.achievementsUnlocked = state.achievements.length;
    view.achievementMultiplier = `x${multiplierFor(state.achievements.length).toFixed(2)}`;
    view.sights = sightViews();
    view.autoBuyReserve = state.settings.autoBuyReserve;
    view.autoBuyersUnlocked = currentsOpen(state);

    if (state.achievements.length > achievementsAnnounced) {
      const fresh = state.achievements.slice(achievementsAnnounced);
      achievementsAnnounced = state.achievements.length;
      if (fresh.length > ANNOUNCE_BATCH_LIMIT) {
        announce('Achievements', `${fresh.length} unlocked`, 'Everything you earned while you were away.');
      } else {
        for (const id of fresh) {
          const achievement = ACHIEVEMENTS.find((a) => a.id === id);
          if (achievement) announce('Achievement', achievement.name, achievement.how);
        }
      }
    }

    view.playTime = formatDuration(state.playTime);
    view.purchases = state.stats.purchases;

    view.notation = notation;
    view.particleBudget = state.settings.particleBudget;
    view.reducedMotion = state.settings.reducedMotion;
    view.sound = state.settings.sound;
    view.volume = state.settings.volume;
  }

  function refreshField(): void {
    if (!field) return;
    noticePromotion();
    if (refreshWorldField()) return;
    if (refreshHoleField()) return;
    // No hole in the middle, so no galaxy round it: it closes, keeping its stars as it goes.
    galaxyOpen = false;
    edgeOpen = false;
    if (field.hasEdge) field.setEdge(false);
    if (field.hasGalaxy) field.setGalaxy(false, galaxyCache.stars, galaxyCache.shape, lifeNow());
    const rates = deriveRates(state);
    const shown = shownStage();
    const { look } = stageAt(shownStage());
    const system = systemAt(state.cloud, shown);
    // A planet's fork, from the planet on: it is the planet under the swallow too.
    const desert = state.cloud !== null && shown >= FORK_STAGE.world && worldOf(state.cloud) === 'desert';
    const ocean = state.cloud !== null && shown >= FORK_STAGE.world && !desert;

    // What kind of cloud it is changes what falls in, and only that: an icy cloud is a fine
    // pale snow, a ferrous one is dark and heavy, a turning one swings round before it drops.
    let particleColour = look.particle;
    let particleSize = look.particleSize;
    let particleCount = look.particleCount;
    let orbit = look.orbit;
    switch (state.cloud?.trait) {
      case 'icy':
        particleColour = mixRgb(look.particle, 0xe2f2ff, 0.45);
        particleSize *= 0.85;
        particleCount *= 1.3;
        break;
      case 'ferrous':
        particleColour = mixRgb(look.particle, 0xa07a5e, 0.45);
        particleSize *= 1.12;
        particleCount *= 0.8;
        break;
      case 'turning':
        orbit = [Math.min(0.95, orbit[0] * 1.25), Math.min(0.97, orbit[1] * 1.25)];
        break;
      default:
        break;
    }
    // A rich cloud's rocks are dark with carbon, and lit by the star forming beside its world,
    // out of view: red, orange or gold. The light was that star's all along.
    const rich = state.cloud?.rich === true ? state.cloud : null;
    if (rich) particleColour = mixRgb(particleColour, CARBON, 0.55);
    const sun = rich ? stageAt(lightStage(lightOf(rich))).look.core : undefined;

    field.setRates({
      // Emission tracks the real spawn rate until it outgrows the screen, then grows
      // logarithmically so the field keeps thickening without ever flooding.
      spawnRate: rates.spawnRate <= 60 ? rates.spawnRate : 60 + Math.log10(rates.spawnRate / 60) * 80,
      captureFraction: rates.captureFraction,
      coreScale: look.scale,
      coreColour: look.core,
      particleColour,
      particleSize,
      particleCount,
      orbit,
      drag: look.drag,
      lifetime: look.lifetime,
      width: look.width,
      grain: look.grain,
      tilt: look.tilt,
      body: look.body,
      budget: state.settings.particleBudget,
      reducedMotion: state.settings.reducedMotion,
      // The field thins as the cloud is spent, and is still once it is: completion looks like
      // stillness. Square-rooted so the thinning is visible before the very end.
      density: rates.complete ? 0 : Math.sqrt(rates.remaining),
      present: state.cloud !== null,
      moons: system.moons,
      rings: system.rings,
      sea: ocean ? 0.08 : desert ? -0.16 : 0,
      arid: desert ? 1 : 0,
      systemSeed: state.cloud?.seed ?? 1,
      // Where the view stands follows mass, not stages, so it never jumps. Between stars it
      // comes back in close for the next run's first speck of dust.
      ladder: state.cloud ? ladderOf(state.totalMassEver) : 0,
      ...(sun !== undefined ? { sun } : {}),
    });
    // The planets the star has so far. A promotion's new one forms at the turn, when the rest
    // of the new stage arrives, and if the view is open it is seen forming.
    const planets = currentPlanets();
    if (!planets) systemOpen = false;
    field.setSystem(systemOpen, planets ?? []);
    refreshSound();
  }

  /**
   * Between stars, once there is life, the field shows its world: still, now that nothing more
   * falls on it, lit from one side by its star, and changing as life climbs. Returns false when
   * there is no living world in the middle.
   */
  function refreshWorldField(): boolean {
    const life = state.life;
    if (!field || !life || !worldInMiddle()) return false;
    const look = stageAt(PLANET_STAGE).look;
    const progress = lifeAt(lifeSeconds(state));
    field.setRates({
      spawnRate: 0,
      captureFraction: 0.92,
      coreScale: look.scale,
      coreColour: look.core,
      particleColour: look.particle,
      particleSize: look.particleSize,
      particleCount: look.particleCount,
      orbit: look.orbit,
      drag: look.drag,
      lifetime: look.lifetime,
      width: look.width,
      grain: look.grain,
      tilt: look.tilt,
      body: look.body,
      budget: state.settings.particleBudget,
      reducedMotion: state.settings.reducedMotion,
      density: 0,
      present: true,
      // The two moons it caught as it formed, on the orbits they had then.
      moons: 2,
      rings: false,
      sea: life.world === 'ocean' ? 0.08 : -0.16,
      arid: life.world === 'desert' ? 1 : 0,
      systemSeed: life.seed,
      // Where the camera stood as the world was finished, so First Life's turn does not move it.
      ladder: PLANET_STAGE + 0.999,
      sun: stageAt(lightStage(life.light)).look.core,
      life: {
        ladder: progress.ladder,
        seconds: progress.seconds,
        light: life.light,
        origin: life.origin,
        leaves: life.leaves,
        seed: life.seed,
      },
    });
    systemOpen = false;
    field.setSystem(false, []);
    // The galaxy round the hole is still there to step back to.
    if (galaxyOpen && !canSeeGalaxy()) galaxyOpen = false;
    const galaxy = galaxyStars();
    field.setGalaxy(galaxyOpen, galaxy.stars, galaxy.shape, lifeNow());
    if (edgeOpen && !canSeeEdge()) edgeOpen = false;
    if (field.hasEdge) field.setEdge(edgeOpen);
    refreshSound();
    return true;
  }

  /**
   * With no star being made, the field shows what is in the middle instead: a neutron star fed
   * by its companion, or the hole, fed or at rest. Returns false when there is neither.
   */
  function refreshHoleField(): boolean {
    const middle = holeInMiddle();
    if (!field || !middle) return false;
    const look = stageAt(stageIndexById(middle === 'neutron' ? 'neutronStar' : 'blackHole')).look;
    // Falling in while it is fed; nothing at all while it waits at the limit or at rest.
    const flowing = isFeeding(state) && !isHeld(state);
    const suns = holeSuns(state) ?? 0;
    field.setRates({
      // A hole's disc lit while something falls in, and a thin ring round its shadow at rest; a
      // neutron star spun up as it is fed, its beams quickest at the limit.
      feed: middle === 'hole' ? (flowing ? 1 : 0) : isHeld(state) ? 1 : classFraction(suns),
      // Across a class as well as up the ladder, so the disc cools as the hole grows, not in steps.
      holeClass: middle === 'hole' ? Math.min(6, Math.max(0, holeClassFor(suns)) + classFraction(suns)) : 0,
      spawnRate: flowing ? (middle === 'neutron' ? NEUTRON_SPAWN : HOLE_SPAWN) : 0,
      captureFraction: 0.92,
      coreScale: look.scale,
      coreColour: look.core,
      particleColour: look.particle,
      particleSize: look.particleSize,
      particleCount: look.particleCount,
      orbit: look.orbit,
      drag: look.drag,
      lifetime: look.lifetime,
      width: look.width,
      grain: look.grain,
      tilt: look.tilt,
      body: look.body,
      budget: state.settings.particleBudget,
      reducedMotion: state.settings.reducedMotion,
      density: flowing ? 1 : 0,
      present: true,
      moons: 0,
      rings: false,
      sea: 0,
      arid: 0,
      systemSeed: state.hole?.star ?? state.feeding?.star ?? 1,
      // As far back as the camera stands: the hole is the top of everything.
      ladder: SUMMIT_STAGE,
    });
    systemOpen = false;
    field.setSystem(false, []);
    // The galaxy round it, from Supermassive, when the view has stepped back to see it.
    if (galaxyOpen && !canSeeGalaxy()) galaxyOpen = false;
    const galaxy = galaxyStars();
    field.setGalaxy(galaxyOpen, galaxy.stars, galaxy.shape, lifeNow());
    if (edgeOpen && !canSeeEdge()) edgeOpen = false;
    if (field.hasEdge) field.setEdge(edgeOpen);
    refreshSound();
    return true;
  }

  /** How far up the ladder a mass is: the stage's index plus how far towards the next. */
  function ladderOf(mass: GameState['totalMassEver']): number {
    const progress = stageProgress(mass);
    return progress.index + (progress.next ? progress.fraction : 0);
  }

  /** The drone follows what is in the middle of the screen, and all but stops between stars. */
  function refreshSound(): void {
    if (!ambience) return;
    // The living world, between stars: in D♭, on the hole's own notes.
    if (worldInMiddle() && state.life) {
      const progress = lifeAt(lifeSeconds(state));
      ambience.setState({
        stage: PLANET_STAGE,
        luminous: false,
        present: true,
        life: { ladder: progress.ladder, kinds: progress.kinds, world: state.life.world, light: state.life.light },
      });
      return;
    }
    const middle = holeInMiddle();
    const stage = middle ? stageIndexById(middle === 'neutron' ? 'neutronStar' : 'blackHole') : shownStage();
    const body = stageAt(stage).look.body;
    const suns = middle ? holeSuns(state) : null;
    ambience.setState({
      stage,
      luminous: body === 'star' || body === 'ember',
      present: state.cloud !== null || middle !== null,
      // In B♭, the note of the hole in the Perseus cluster: a heartbeat for a neutron star,
      // quicker while it is fed; Hawking quanta for a hole, colder as it grows, and its breath
      // while something is falling in.
      ...(middle && suns !== null
        ? { hole: { kind: middle, feed: isFeeding(state) && !isHeld(state) ? 1 : 0, orders: Math.log10(suns) } }
        : {}),
    });
  }

  /** The stars you have made, as the renderer draws them. */
  function skyStars(): SkyStar[] {
    return state.sky.map((star) => {
      const index = safeStageIndex(star.stage);
      const stage = stageAt(index);
      return {
        id: star.id,
        x: star.x,
        y: star.y,
        colour: stage.look.core,
        heat: Math.max(0, STAGES.filter((st) => st.spectral).findIndex((st) => st.id === stage.id)),
        name: star.name,
        className: stage.name,
      };
    });
  }

  /** Everything about the field that is not a rate: the sky and the cloud. */
  function refreshScene(): void {
    if (!field) return;
    field.setSky(skyStars());
    field.setCloud(state.cloud ? { seed: state.cloud.seed, hue: state.cloud.hue } : null);
  }

  // ---------------------------------------------------------------- rare sights

  /**
   * Now and then, while somebody is watching, something passes through.
   *
   * Only while the page is in front of someone, with a field to show it in, and never over a
   * moment: a promotion, a star let go, or one arriving has the screen to itself. Each kind
   * that can happen now has its own slow chance per second of watching, and after one has come
   * nothing else can for a few minutes. Time away is not watching, so nothing is ever owed.
   */
  function watchSights(dt: number): void {
    if (!field || document.visibilityState !== 'visible') return;
    if (pending || collapsing || future || galaxyOpen || view.moment !== '' || state.playTime < releasingUntil) return;
    // Out among the planets the field is not on screen, so nothing can be seen happening in it.
    if (systemOpen) return;
    watched += dt;
    sinceSight += dt;
    if (askedSight !== null && watched >= 1) {
      const kind = askedSight;
      askedSight = null;
      startSight(kind);
      return;
    }
    if (watched < FIRST_SIGHT_AFTER || sinceSight < SIGHT_GAP) return;
    for (const kind of possibleSights(state, state.settings.reducedMotion)) {
      if (Math.random() < chanceIn(kind, dt)) {
        startSight(kind);
        return;
      }
    }
  }

  function startSight(kind: SightKind): void {
    // One the field cannot show now never happened, and costs nothing.
    if (!field?.sight(kind, Math.floor(Math.random() * 2 ** 31))) return;
    sinceSight = 0;
    // Two holes far off, becoming one: what there is of it is the chirp, rising as they close.
    if (kind === 'heard') ambience?.chirp();
  }

  /** The field says a sight has been on screen long enough to have been seen. */
  function sightSeen(kind: SightKind): void {
    recordSight(state, kind, Date.now());
    const count = state.sights[kind]?.count ?? 1;
    const def = SIGHTS[kind];
    announce('Now and then', def.name, count === 1 ? def.about : `The ${ordinal(count)} you have seen.`);
    ambience?.glint();
    view.sights = sightViews();
    // Written down at once, as anything kept for a lifetime is.
    save();
  }

  function sightViews(): SightView[] {
    const key =
      SIGHT_LIST.map((def) => `${state.sights[def.kind]?.count ?? 0}@${state.sights[def.kind]?.first ?? 0}`).join('|') +
      `|${state.hole !== null}`;
    if (key === sightsCache.key) return sightsCache.views;
    const date = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    // What only a black hole shows is left out of the list until there is one: it is not a
    // promise the Journal should make before the game does.
    const listed = SIGHT_LIST.filter((def) => !def.needsHole || state.hole !== null || state.sights[def.kind]);
    const views = listed.map((def) => {
      const record = state.sights[def.kind];
      // The rarest are a surprise: named once they have come, and not before.
      const secret = def.tier === 'rarest' && !record;
      return {
        kind: def.kind,
        name: secret ? 'Something rarer' : def.name,
        about: secret ? '' : def.about,
        seen: record !== undefined,
        when: !record ? '' : record.count === 1 ? `Once · ${date(record.first)}` : `${record.count} times · first ${date(record.first)}`,
      };
    });
    sightsCache = { key, views };
    return views;
  }

  // ---------------------------------------------------------------- the loop

  function step(): void {
    const now = Date.now();
    const gap = (now - state.lastSeen) / 1000;

    if (gap > OFFLINE_THRESHOLD) {
      // Throttled to a standstill, asleep, or the tab was hidden. Credit it properly.
      applyOffline(state, now);
      accumulator = 0;
    } else if (gap > 0) {
      state.lastSeen = now;
      accumulator += gap;
      // Bound the catch-up so a hitch cannot spiral into a long synchronous burst.
      if (accumulator > 1) accumulator = 1;
      while (accumulator >= TICK) {
        tick(state, TICK);
        accumulator -= TICK;
      }
    } else {
      state.lastSeen = now;
    }

    // At most a second per frame. The field advances its moments by the same cap, so the
    // two agree on when a turn comes even on a renderer drawing a frame a second.
    const dt = Math.max(0, Math.min(gap, 1));

    if (collapsing) {
      collapsing.turnIn -= dt;
      if (collapsing.turnIn <= 0) collapseTurn();
    } else if (firstLifeing) {
      firstLifeing.turnIn -= dt;
      if (firstLifeing.turnIn <= 0) firstLifeTurn();
    } else if (pending) {
      pending.turnIn -= dt;
      if (pending.turnIn <= 0) turn(pending.kind, pending.from, pending.to);
    } else if (momentTimer > 0) {
      momentTimer -= dt;
      if (momentTimer <= 0) {
        view.moment = '';
        view.momentPhase = '';
      }
    }

    stepFuture(dt);
    watchSights(dt);
    watchForFirstLife();

    uiTimer -= dt;
    if (uiTimer <= 0) {
      uiTimer = UI_INTERVAL;
      refreshView();
    }

    fieldTimer -= dt;
    if (fieldTimer <= 0) {
      fieldTimer = FIELD_INTERVAL;
      refreshField();
    }

    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = AUTOSAVE_INTERVAL;
      save();
    }

    if (messageTimer > 0) {
      messageTimer -= dt;
      if (messageTimer <= 0) view.message = '';
    }

    // While the far future runs, the whisper is its own; anything waiting is said after.
    if (!future) {
      if (announceTimer > 0) {
        announceTimer -= dt;
        if (announceTimer <= 0) {
          view.announceEyebrow = '';
          view.announceTitle = '';
          view.announceBody = '';
        }
      }
      if (announceTimer <= 0) showNextAnnouncement();
    }

    if (running) frameHandle = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- lifecycle

  async function start(fieldParent: HTMLElement): Promise<void> {
    load();
    refreshView();
    const asked = new URLSearchParams(location.search).get('sight');
    askedSight = SIGHT_LIST.find((def) => def.kind === asked)?.kind ?? null;

    try {
      field = await createField(fieldParent, {
        onArrive: arrived,
        onSight: sightSeen,
        onLeaveSystem: () => showSystem(false),
        onEdgeReached: edgeReached,
      });
      refreshScene();
      refreshField();
    } catch (error) {
      // No WebGL, or a context that refused to start. The game is entirely playable without
      // the canvas — that is the whole point of keeping it cosmetic.
      flash('Could not start the particle field. The game still works.');
      console.warn('Particle field unavailable:', error);
    }

    // Built now but silent: no context exists until sound is on and the player has touched
    // the page, which is when a browser allows one to start.
    ambience = createAmbience();
    ambience.setVolume(state.settings.volume);
    ambience.setEnabled(state.settings.sound);
    refreshSound();

    running = true;
    // The loop derives elapsed time from `lastSeen`; stamp it so the first frame is not
    // credited with the whole load time.
    state.lastSeen = Date.now();
    frameHandle = requestAnimationFrame(step);

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', save);
  }

  function onVisibilityChange(): void {
    // `beforeunload` does not fire reliably on mobile; this and `pagehide` do.
    if (document.visibilityState === 'hidden') save();
  }

  function stop(): void {
    running = false;
    cancelAnimationFrame(frameHandle);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', save);
    field?.destroy();
    field = null;
    ambience?.destroy();
    ambience = null;
    save();
  }

  // ---------------------------------------------------------------- actions

  const actions = {
    buy(id: UpgradeId, amount: number | 'max'): void {
      if (buy(state, id, amount) > 0) {
        refreshView();
        refreshField();
      }
    },

    toggleAutoBuy(id: UpgradeId): void {
      if (!isOpen(state, id)) return;
      state.autoBuy[id] = !state.autoBuy[id];
      refreshView();
    },

    buyStardust(id: StardustId): void {
      if (!buyStardust(state, id)) return;
      save();
      refreshView();
      refreshField();
    },

    /**
     * Let the star go.
     *
     * The field keeps showing what it left for a few seconds before it empties, which is the
     * only place the remnant is drawn for now. The run has already ended underneath.
     */
    release(): void {
      // Let go from a visit to the world: the star is put back in the middle first, while it is
      // still there to draw, so what is seen leaving is the star.
      if (worldVisit && state.cloud) {
        worldVisit = false;
        refreshField();
      }
      const done = release(state, Date.now());
      if (!done) return;
      clearMoment();
      releasingUntil = state.playTime + RELEASE_SECONDS;
      // The record is in the sky before the light that carries it there sets off, so the
      // field knows where it is going; the field keeps it dark until it arrives.
      refreshScene();
      ambience?.bell();
      field?.release({
        fate: done.fate,
        colour: stageAt(safeStageIndex(done.star.stage)).look.core,
        starId: done.star.id,
      });
      const paid = done.stardust + done.discovery;
      // Ahead of anything already waiting: this is the line the moment is about.
      announcements.unshift({
        eyebrow: 'Into your sky',
        title: done.star.name,
        body: `${stageAt(safeStageIndex(done.star.stage)).name}. It leaves ${FATE_WORDS[done.fate]}. ${formatStardust(paid)} stardust${done.discovery ? ', for a discovery among it' : ''}.`,
      });
      // There is a star in the sky now: worth asking the browser to keep.
      askToKeep();
      if (done.fell && state.hole) {
        announcements.splice(1, 0, {
          eyebrow: 'Its neutron star',
          title: 'Fell into your black hole',
          body: `It is ${formatSuns(state.hole.suns)} now. The rest left as a ripple in space.`,
          // The two becoming one, heard as the line says it.
          sound: () => ambience?.chirp(),
        });
      }
      showNextAnnouncement();
      save();
      refreshView();
      refreshField();
    },

    /** From the galaxy on the last rung, step back to the edge of what can ever be reached, or come back. */
    toggleEdge(): void {
      showEdge(!edgeOpen);
    },

    /** During a run, visit the living world, or come back to the run. */
    toggleWorld(): void {
      showWorld(!worldVisit);
    },

    /** Step back past the sky to see the galaxy round the hole, or come back in. */
    toggleGalaxy(): void {
      showGalaxy(!galaxyOpen);
    },

    /** Watch the far future of your sky, round the hole. */
    letTimePass(): void {
      letTimePass();
    },

    /** Leave it early: the sky as it is now, at once. */
    backToNow(): void {
      endFuture(true);
    },

    /** Step back from the field to see the star's planets, or come back in to it. */
    toggleSystem(): void {
      showSystem(!systemOpen && currentPlanets() !== null);
    },

    /**
     * Answer the fork that is open: an ocean world or a desert, rings or moons; or on a living
     * world, where life began and what eats light.
     */
    chooseFork(fork: ForkId | LifeForkId, option: string): void {
      const chosen =
        fork === 'origin' || fork === 'leaves' ? chooseLifeFork(state, fork, option) : chooseFork(state, fork, option);
      if (!chosen) return;
      save();
      refreshView();
      refreshField();
    },

    /** Begin the next star from one of the clouds on offer. */
    chooseCloud(index: number): void {
      if (collapsing) return;
      if (!chooseCloud(state, index)) return;
      refreshScene();
      save();
      refreshView();
      refreshField();
    },

    /** Begin a world from one of the rich clouds on offer. */
    chooseRich(index: number): void {
      if (collapsing || firstLifeing) return;
      if (!chooseRich(state, index)) return;
      refreshScene();
      save();
      refreshView();
      refreshField();
    },

    /** Feed the hole, or the neutron star First Dark is made from. */
    chooseFeeding(index: number): void {
      if (collapsing) return;
      if (!chooseFeeding(state, index)) return;
      save();
      refreshView();
      refreshField();
    },

    /** Let the neutron star at the limit fall. */
    letItFall(): void {
      beginCollapse();
      refreshView();
    },

    /** Stop a feeding early. The hole keeps what has fallen in. */
    restHole(): void {
      if (!restHole(state)) return;
      save();
      refreshView();
      refreshField();
    },

    renameStar(id: number, name: string): void {
      if (!renameStar(state, id, name)) return;
      save();
      refreshView();
    },

    setAutoBuyReserve(fraction: number): void {
      state.settings.autoBuyReserve = Math.max(0, Math.min(0.9, fraction));
      refreshView();
    },

    setNotation(notation: Notation): void {
      state.settings.notation = notation;
      refreshView();
    },

    setParticleBudget(budget: number): void {
      state.settings.particleBudget = Math.max(0, Math.min(20000, Math.round(budget)));
      refreshView();
      refreshField();
    },

    setSound(on: boolean): void {
      state.settings.sound = on;
      // This is a click, so it is the gesture a browser wants before it will play anything.
      ambience?.setEnabled(on);
      ambience?.unlock();
      refreshSound();
      refreshView();
    },

    setVolume(volume: number): void {
      state.settings.volume = Math.max(0, Math.min(1, volume));
      ambience?.setVolume(state.settings.volume);
      refreshView();
    },

    /** Called on any gesture: starts the audio context if sound is on and it is not running. */
    unlockAudio(): void {
      ambience?.unlock();
    },

    setReducedMotion(on: boolean): void {
      state.settings.reducedMotion = on;
      refreshView();
      refreshField();
    },

    dismissAway(): void {
      view.away = null;
    },

    exportSave(): string {
      save();
      return exportSaveString(state);
    },

    importSave(text: string): boolean {
      try {
        state = importSave(text);
        applyOffline(state);
        clearMoment();
        ambience?.setVolume(state.settings.volume);
        ambience?.setEnabled(state.settings.sound);
        save();
        refreshView();
        refreshScene();
        refreshField();
        flash('Save imported.');
        return true;
      } catch (error) {
        flash(`Import failed: ${(error as Error).message}`);
        return false;
      }
    },

    hardReset(): void {
      const settings = { ...state.settings };
      clearSave();
      state = initialState();
      state.settings = settings;
      accumulator = 0;
      clearMoment();
      save();
      refreshView();
      refreshScene();
      refreshField();
      flash('Everything reset.');
    },
  };

  return { view, start, stop, ...actions };
}

export const game = createGame();

export type Game = ReturnType<typeof createGame>;
