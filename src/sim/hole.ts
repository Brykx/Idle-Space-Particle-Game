import { mix, rng } from './clouds';
import { stageAt, stageIndexById } from './stages';
import type { GameState } from './state';
import type { StarRecord } from './sky';

/**
 * The black hole: made from your sky, and never let go.
 *
 * A star is a run; the hole is a career. The supernovae your blue stars leave are neutron
 * stars. Feed one, between stars, until nothing can hold it up, and let it fall. From then on
 * the hole waits at the heart of your sky between stars, and grows whenever you feed it.
 *
 * It keeps only its mass — a hole has no other hair worth keeping in a save — and its mass is
 * weighed in real suns, which the star game's unitless mass never was. Nothing here enters
 * the economy: the hole multiplies nothing, pays nothing and resets nothing. What it gives is
 * a ladder of its own, and what it does to light.
 *
 * Growth is closed-form. Within a class the hole climbs at a constant rate in orders of
 * magnitude per hour of feeding, so its mass is an exact function of the time it has been fed,
 * across any number of classes. Offline catch-up, the forecast and the balance tool step it
 * however they like and get the same answer: one long step is many short ones.
 */

// ----------------------------------------------------------------------------- the ladder

/** What a supernova leaves, in suns. */
export const NEUTRON_STAR = 1.4;
/**
 * The Tolman-Oppenheimer-Volkoff limit: past about 2.3 suns no neutron star holds itself up.
 * A spinning one is held up a little past it, and collapses as it slows — which is why the
 * game can let it wait there until you let it fall.
 */
export const TOV_LIMIT = 2.3;
/**
 * Past about fifty billion suns no disc can feed a hole: further out, gas becomes stars before
 * it can fall in (King 2016). The ladder ends here the way the main sequence ends at iron.
 */
export const HOLE_LIMIT = 5e10;
/** What a neutron star adds when it falls in. The rest leaves as gravitational waves. */
export const REMNANT_GAIN = 1.3;
/** Hours of feeding a neutron star takes to reach the limit. */
export const NEUTRON_HOURS = 0.5;

export interface HoleClass {
  id: string;
  name: string;
  /** Suns at which this class begins. */
  from: number;
  /** Hours of feeding to climb from here to the next class, or to the limit. */
  hours: number;
  /** A real one of about this mass, in the catalogue's words. */
  analogue: string;
  blurb: string;
}

export const HOLE_CLASSES: readonly HoleClass[] = [
  {
    id: 'blackHole',
    name: 'Black Hole',
    from: TOV_LIMIT,
    hours: 6,
    analogue: "GW170817's remnant, 2.7 suns",
    blurb: 'Past the Tolman-Oppenheimer-Volkoff limit, nothing holds. Not even light leaves.',
  },
  {
    id: 'stellarHole',
    name: 'Stellar Black Hole',
    from: 10,
    hours: 12,
    analogue: 'Cygnus X-1, 21 suns',
    blurb: 'The first black hole anyone was sure of was one of these, pulling a blue supergiant apart.',
  },
  {
    id: 'heavyHole',
    name: 'Heavy Black Hole',
    from: 60,
    hours: 24,
    analogue: "GW150914's remnant, 62 suns",
    blurb: 'Heavier than a single star should be able to leave: the largest blow themselves apart instead. This one grew by eating.',
  },
  {
    id: 'intermediateHole',
    name: 'Intermediate Black Hole',
    from: 1e3,
    hours: 60,
    analogue: "Omega Centauri's, at least 8,200 suns",
    blurb: 'Between the ones stars leave and the ones galaxies keep. For decades nobody could find one.',
  },
  {
    id: 'supermassiveHole',
    name: 'Supermassive Black Hole',
    from: 1e6,
    hours: 72,
    analogue: 'Sagittarius A*, 4.3 million suns',
    blurb: 'Every large galaxy has one at its centre. Ours would fit inside the orbit of Mercury.',
  },
  {
    id: 'quasar',
    name: 'Quasar',
    from: 1e8,
    hours: 96,
    analogue: '3C 273, the first quasar found',
    blurb: 'Fed at its limit, it outshines its galaxy, and its own light blows away what feeds it.',
  },
  {
    id: 'ultramassiveHole',
    name: 'Ultramassive Black Hole',
    from: 1e10,
    hours: 60,
    analogue: 'TON 618, about 40 billion suns',
    blurb: 'You could fall through this horizon and feel nothing. Past it, gas becomes stars before it can fall in.',
  },
];

/** The class a hole of this mass is in, or -1 for a neutron star still under the limit. */
export function holeClassFor(suns: number): number {
  for (let i = HOLE_CLASSES.length - 1; i >= 0; i--) {
    if (suns >= (HOLE_CLASSES[i]?.from ?? Infinity) * (1 - 1e-9)) return i;
  }
  return -1;
}

/** 0..1 across the current class, in orders of magnitude, as the star ladder measures. */
export function classFraction(suns: number): number {
  const index = holeClassFor(suns);
  const from = index < 0 ? NEUTRON_STAR : (HOLE_CLASSES[index]?.from ?? NEUTRON_STAR);
  const to = index < 0 ? TOV_LIMIT : (HOLE_CLASSES[index + 1]?.from ?? HOLE_LIMIT);
  const span = Math.log10(to / from);
  return span <= 0 ? 1 : Math.max(0, Math.min(1, Math.log10(suns / from) / span));
}

// ------------------------------------------------------------------------------- growth

interface Segment {
  from: number;
  to: number;
  /** Orders of magnitude per second of feeding. */
  rate: number;
}

const SEGMENTS: readonly Segment[] = [
  { from: NEUTRON_STAR, to: TOV_LIMIT, hours: NEUTRON_HOURS },
  ...HOLE_CLASSES.map((c, i) => ({ from: c.from, to: HOLE_CLASSES[i + 1]?.from ?? HOLE_LIMIT, hours: c.hours })),
].map(({ from, to, hours }) => ({ from, to, rate: Math.log10(to / from) / (hours * 3600) }));

export interface Growth {
  /** The mass reached, in suns. */
  suns: number;
  /** Seconds of feeding actually spent getting there: less than asked if it stopped. */
  seconds: number;
  /** It stopped at the limit a neutron star can hold, waiting to fall. */
  held: boolean;
}

/**
 * Feed a hole (or a neutron star) of `from` suns for `seconds`.
 *
 * A neutron star is held at the TOV limit when `holdAtLimit` is set, and nothing grows past
 * the end of the ladder. Exact for any split of the time: feeding for a and then b is
 * feeding for a + b.
 */
export function grow(from: number, seconds: number, holdAtLimit: boolean): Growth {
  let orders = Math.log10(Math.max(NEUTRON_STAR, Math.min(HOLE_LIMIT, from)));
  let left = Math.max(0, seconds);
  let spent = 0;
  for (const segment of SEGMENTS) {
    const end = Math.log10(segment.to);
    if (orders >= end - 1e-12) continue;
    const needed = (end - orders) / segment.rate;
    if (left < needed) {
      orders += segment.rate * left;
      return { suns: Math.pow(10, orders), seconds: spent + left, held: false };
    }
    orders = end;
    left -= needed;
    spent += needed;
    if (segment.to === TOV_LIMIT && holdAtLimit) return { suns: TOV_LIMIT, seconds: spent, held: true };
  }
  return { suns: HOLE_LIMIT, seconds: spent, held: false };
}

/** Seconds of feeding to take a hole from `from` suns to `to`, or Infinity past the limit. */
export function secondsToReach(from: number, to: number): number {
  if (to > HOLE_LIMIT) return Infinity;
  let orders = Math.log10(Math.max(NEUTRON_STAR, from));
  const target = Math.log10(to);
  let seconds = 0;
  for (const segment of SEGMENTS) {
    if (orders >= target) break;
    const end = Math.log10(segment.to);
    if (orders >= end) continue;
    const stop = Math.min(end, target);
    seconds += (stop - orders) / segment.rate;
    orders = stop;
  }
  return seconds;
}

// ----------------------------------------------------------------------------- the state

export interface Hole {
  /** Its mass in suns, as of the end of its last feeding. During one, see `holeSuns`. */
  suns: number;
  /** Wall-clock ms it collapsed: the day it was made. */
  bornAt: number;
  /** Id of the star in your sky whose neutron star it was. */
  star: number;
  /** Neutron stars from later supernovae that have fallen in. */
  mergers: number;
  /** Seconds it has been fed, all told. */
  fed: number;
  /** How many feedings have begun. Seeds the names of the next ones, so nothing rerolls. */
  feedings: number;
}

export type FeedingKind = 'companion' | 'gas';

export interface Feeding {
  /** The first is a neutron star fed by its companion; every later one is gas. */
  kind: FeedingKind;
  /** What is falling in, as the offer named it. */
  name: string;
  /** The mass, in suns, when it began: a neutron star's for the first. */
  from: number;
  /** Seconds fed so far. Time held at the limit is not feeding, and does not count. */
  fed: number;
  /** Seconds it lasts in all. */
  length: number;
  /** `playTime` when it began. */
  startedAt: number;
  /** The star whose neutron star is being fed, for the first. */
  star?: number;
}

/** The mass in the middle now, in suns: the hole's, or the neutron star's before it falls. */
export function holeSuns(s: GameState): number | null {
  if (s.feeding) return grow(s.feeding.from, s.feeding.fed, s.hole === null).suns;
  return s.hole?.suns ?? null;
}

/** A neutron star at the limit, held up by its spin, waiting for you to let it fall. */
export function isHeld(s: GameState): boolean {
  return s.hole === null && s.feeding !== null && grow(s.feeding.from, s.feeding.fed, true).held;
}

/** Everything it was given has fallen in. */
export function feedingDone(s: GameState): boolean {
  const f = s.feeding;
  if (!f || s.hole === null) return false;
  return f.fed >= f.length - 1e-6 || grow(f.from, f.fed, false).suns >= HOLE_LIMIT;
}

/** A feeding is under way: something is falling in, or a neutron star waits at the limit. */
export function isFeeding(s: GameState): boolean {
  return s.feeding !== null && !feedingDone(s);
}

/** Advance a feeding by `dt` seconds. Called from `tick`, so absence feeds exactly as presence. */
export function feedHole(s: GameState, dt: number): void {
  const f = s.feeding;
  if (!f || !(dt > 0)) return;
  const left = f.length - f.fed;
  if (left <= 0) return;
  const growth = grow(f.from, f.fed + Math.min(dt, left), s.hole === null);
  // Held at the limit, the clock of the feeding stops with it: nothing is fed while it waits.
  f.fed = growth.suns >= HOLE_LIMIT ? f.length : Math.min(f.length, growth.seconds);
}

/** Fold a feeding into the hole's own mass and close it. Nothing happens before First Dark. */
export function closeFeeding(s: GameState): void {
  const f = s.feeding;
  if (!f || !s.hole) return;
  s.hole.suns = Math.min(HOLE_LIMIT, grow(f.from, f.fed, false).suns);
  s.hole.fed += f.fed;
  s.feeding = null;
}

/** Stop a feeding early. The hole keeps everything that has fallen in so far. */
export function restHole(s: GameState): boolean {
  if (!s.hole || !s.feeding) return false;
  closeFeeding(s);
  return true;
}

/**
 * Let it fall: the neutron star at the limit becomes a black hole. The rest of its first
 * feeding goes on, its companion still falling in, now into a hole.
 */
export function letItFall(s: GameState, now: number): boolean {
  if (!isHeld(s) || !s.feeding) return false;
  s.hole = { suns: TOV_LIMIT, bornAt: now, star: s.feeding.star ?? 0, mergers: 0, fed: 0, feedings: 1 };
  return true;
}

// ---------------------------------------------------------------------------- remnants

/** Whether a star in your sky left a neutron star. */
export function leftNeutronStar(star: StarRecord): boolean {
  try {
    return stageAt(stageIndexById(star.stage)).fate === 'supernova';
  } catch {
    return false;
  }
}

/** The neutron star First Dark is offered from: the first your sky ever held. */
export function firstNeutronStar(sky: readonly StarRecord[]): StarRecord | null {
  return sky.find(leftNeutronStar) ?? null;
}

/**
 * A star let go as a supernova, with a hole already made: its neutron star falls in. Returns
 * whether it did. Called by `release`, with the record already in the sky.
 */
export function remnantFalls(s: GameState, star: StarRecord): boolean {
  if (!s.hole || !leftNeutronStar(star)) return false;
  // A feeding never runs beside a star, but a finished one may still be open.
  closeFeeding(s);
  s.hole.suns = Math.min(HOLE_LIMIT, s.hole.suns + REMNANT_GAIN);
  s.hole.mergers += 1;
  star.fell = true;
  return true;
}

// ----------------------------------------------------------------------------- feedings

/** The first feeding: its companion, for about three hours, through the collapse. */
export const FIRST_FEEDING_HOURS = 3;
/** About an hour, a few hours, overnight. Nothing longer, or play becomes one choice a day. */
export const FEEDING_HOURS = [1, 3, 9] as const;

/** What falls in, by how large the hole has grown, and by how long it takes. */
const FEEDING_NAMES: ReadonlyArray<readonly [readonly string[], readonly string[], readonly string[]]> = [
  [
    ['A stray gas cloud', 'A passing filament', 'A wisp of nebula'],
    ['A dense core', 'A clump of cold gas', 'A dark globule'],
    ['A molecular cloud', 'A dark nebula', 'A cold cloud, whole'],
  ],
  [
    ["A cluster's loose gas", 'A stream of stars', 'A shredded cluster'],
    ['A globular cluster', 'A swarm of old stars', 'A cluster sinking inward'],
    ['A giant molecular cloud', 'A nursery of stars', 'A cloud the size of a nebula'],
  ],
  [
    ['A gas stream', 'A cooling flow', 'A cold filament'],
    ['A dwarf galaxy', 'A satellite galaxy', 'A torn dwarf galaxy'],
    ['A galaxy merging', 'A gas-rich galaxy', 'Two galaxies, becoming one'],
  ],
];

const LENGTH_WORDS: Record<number, string> = { 1: 'about an hour', 3: 'a few hours', 9: 'overnight' };

export interface FeedingOffer {
  kind: FeedingKind;
  /** What falls in. */
  name: string;
  /** How long it lasts, in words and in hours. */
  length: string;
  hours: number;
  /** The mass it leaves the hole at, in suns. */
  to: number;
  /** The class it reaches, if it climbs past the one it is in. */
  reaches: string | null;
  /** For the first: the star whose neutron star it is. */
  star?: number;
}

function tierOf(suns: number): number {
  return suns < 1e3 ? 0 : suns < 1e6 ? 1 : 2;
}

/** The class name a climb from `from` to `to` reaches, if it reaches a new one. */
function reaches(from: number, to: number): string | null {
  const before = holeClassFor(from);
  const after = holeClassFor(to);
  return after > before ? (HOLE_CLASSES[after]?.name ?? null) : null;
}

/**
 * What can be fed now. Nothing while a star is being made or a feeding is under way; the
 * first neutron star in your sky until there is a hole; and then three lengths of gas, until
 * the hole is at the limit and nothing more can fall in.
 */
export function feedingOffers(s: GameState): FeedingOffer[] {
  if (s.cloud !== null || isFeeding(s)) return [];
  if (!s.hole) {
    const star = firstNeutronStar(s.sky);
    if (!star) return [];
    const to = grow(NEUTRON_STAR, FIRST_FEEDING_HOURS * 3600, false).suns;
    return [
      {
        kind: 'companion',
        name: `${star.name}'s companion`,
        length: 'a few hours',
        hours: FIRST_FEEDING_HOURS,
        to,
        reaches: HOLE_CLASSES[0]?.name ?? null,
        star: star.id,
      },
    ];
  }
  const now = holeSuns(s) ?? s.hole.suns;
  if (now >= HOLE_LIMIT * (1 - 1e-9)) return [];
  const names = FEEDING_NAMES[tierOf(now)] ?? FEEDING_NAMES[0];
  const roll = rng(mix(s.skySeed ^ 0x6b1d, s.hole.feedings));
  return FEEDING_HOURS.map((hours, i) => {
    const options = names?.[i] ?? ['Gas'];
    const to = grow(now, hours * 3600, false).suns;
    return {
      kind: 'gas' as const,
      name: options[Math.floor(roll() * options.length)] ?? options[0] ?? 'Gas',
      length: LENGTH_WORDS[hours] ?? `${hours} hours`,
      hours,
      to,
      reaches: reaches(now, to),
    };
  });
}

/** Begin one of the feedings on offer. A finished one is folded into the hole first. */
export function chooseFeeding(s: GameState, index: number): boolean {
  const offer = feedingOffers(s)[index];
  if (!offer) return false;
  closeFeeding(s);
  s.feeding = {
    kind: offer.kind,
    name: offer.name,
    from: s.hole ? s.hole.suns : NEUTRON_STAR,
    fed: 0,
    length: offer.hours * 3600,
    startedAt: s.playTime,
    ...(offer.star !== undefined ? { star: offer.star } : {}),
  };
  if (s.hole) s.hole.feedings += 1;
  return true;
}

// ------------------------------------------------------------------------------- words

/** "2.3 suns", "41 suns", "8,200 suns", "4.3 million suns", "50 billion suns". */
export function formatSuns(suns: number): string {
  if (!Number.isFinite(suns)) return '';
  if (suns < 10) return `${(Math.round(suns * 10) / 10).toFixed(1)} suns`;
  if (suns < 1e6) return `${Math.round(suns).toLocaleString('en-GB')} suns`;
  const [scale, word] = suns >= 1e9 ? [1e9, 'billion'] : [1e6, 'million'];
  const value = suns / scale;
  const shown = value < 10 ? (Math.round(value * 10) / 10).toString() : Math.round(value).toString();
  return `${shown} ${word} suns`;
}
