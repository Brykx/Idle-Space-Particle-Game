import { ACCRETION_STAGES, IGNITION_STAGE, ceilingMass, classIndexOf, stageAt, stageIndexById, type Fate } from './stages';
import type { StarRecord } from './sky';

/**
 * Let time pass: the far future of your own sky, as a view about two and a half minutes long.
 *
 * Close to a black hole's edge, a second of yours is a year outside, then a century. The view
 * takes that literally and goes on: your sky's turn speeds up until your stars smear into rings
 * round the hole, and then ten seconds of the view pass for every order of magnitude of years.
 * Each star ends when its mass says it does — the heaviest first, as supernovae; Suns shedding
 * their gas into white dwarfs; red dwarfs last, turning blue near the end — and the white
 * dwarfs cool to black. Then only the hole is left, and it evaporates: a chirp, a flash, and
 * First Light's chord, because the first light and the last light are the same chord. Eight
 * seconds of dark. *None of this has happened yet*, and your sky comes back in the order you
 * made it, each star a step higher than the last.
 *
 * Everything here is a schedule in seconds, worked out once from the sky and the hole, and
 * nothing in it is random: the same sky always has the same future. It changes no record. The
 * game plays it, the view draws it as a function of the time into it, and the sound follows
 * the cues (`skyChord`, `voiceLeaves`, `evaporate`, `returnGlint`, `endFuture`, the names of
 * the ambience's own methods, so routing one is a single call).
 *
 * Two things in it are models rather than anything seen, and the words say so: no red dwarf
 * has lived long enough to turn blue, and no proton has been seen to decay.
 */

// ------------------------------------------------------------------------------ the clock

/** Seconds of the speed-up, from the sky's ordinary turn to your stars smeared into rings. */
export const SPEED_UP = 10;
/** Seconds of the view for each order of magnitude of years. */
export const PER_DECADE = 10;
/** The orders of magnitude of years the stars' part spans: a million years to a thousand trillion. */
export const FIRST_DECADE = 6;
export const LAST_DECADE = 15;
/** Show time at which the stars' part ends: nothing of your sky gives light after it. */
export const STARS_END = SPEED_UP + PER_DECADE * (LAST_DECADE - FIRST_DECADE);
/** Seconds from a thousand trillion years to the hole's last four orders of magnitude. */
export const WAIT = 10;
/** Seconds the last four orders of magnitude of the hole's remaining life take: the chirp. */
export const CHIRP = 12;
/** How many orders of magnitude of its remaining life the chirp covers. */
export const CHIRP_DECADES = 4;
/** Seconds the flash takes to fade, before the dark. */
export const FLASH = 2.5;
/** Seconds of dark and silence. */
export const DARK = 8;
/** Seconds from *None of this has happened yet* to the first star coming back. */
export const RETURN_DELAY = 2;
/** The Return's gaps: the first, how each shrinks, and the shortest. */
export const RETURN_FIRST_GAP = 1.2;
export const RETURN_SHRINK = 0.85;
export const RETURN_LEAST_GAP = 0.08;
/** Seconds from the last star coming back to the present returning, and for the present to fade in. */
export const RETURN_SETTLE = 2;
export const BACK = 3;

/** Seconds the turn takes in the ordinary sky, as `TURN_SECONDS` in render/sky.ts, and at its fastest. */
export const TURN_SECONDS = 2 * 3600;
const FASTEST_TURN = 3;
/** The turn at the end of the speed-up: once in six seconds, and still quickening. */
const TURN_AT_SPEED = 6;
/** How long a star's light stays on the view's long exposure: what smears it into a ring. */
export const EXPOSURE = 3;

/**
 * Where the endings may fall: after the rings have formed, and early enough that the last
 * white dwarf has cooled to black by a thousand trillion years.
 */
export const ENDINGS_FROM = SPEED_UP + 1;
export const ENDINGS_TO = STARS_END - 5;
/** Two stars ending closer than this would be one moment; their names are kept this far apart. */
export const ENDING_GAP = 0.9;

/** Show time for an order of magnitude of years in the stars' part. */
export function timeOfDecade(decade: number): number {
  return SPEED_UP + PER_DECADE * (decade - FIRST_DECADE);
}

// ----------------------------------------------------------------------------- the stars

/**
 * A typical star of each class, in suns, M to O: what a star that filled its class weighs.
 * A star stopped short of its class's end is lighter, down to what the class below fills to —
 * and, under a red dwarf, to the lightest a star can be. Mass in the star game has no units;
 * this is the one place it is read in suns, and only to say how long each star burns.
 */
export const CLASS_SUNS = [0.2, 0.7, 1, 1.4, 2, 8, 30] as const;
/** The lightest a star can be and still burn hydrogen. */
export const LIGHTEST_STAR = 0.08;
/** Nothing lighter than this ends as a supernova, so the classes that do stay at least this heavy. */
export const SUPERNOVA_SUNS = 8;

/** Years a star of this mass burns, as log10: roughly 10 - 2.5 log10(M/suns). */
export function lifetimeOf(suns: number): number {
  return 10 - 2.5 * Math.log10(Math.max(1e-3, suns));
}

/** Years a black hole of this mass lasts before it has evaporated, as log10: about 2e67 (M/suns)^3. */
export function holeLifetimeOf(suns: number): number {
  return Math.log10(2e67) + 3 * Math.log10(Math.max(1e-3, suns));
}

/** 0 for M up to 6 for O; a stage this build does not know reads as a Sun. */
export function classOf(star: Pick<StarRecord, 'stage'>): number {
  try {
    const index = classIndexOf(stageIndexById(star.stage));
    return index >= 0 ? index : 2;
  } catch {
    return 2;
  }
}

/** How far through its class a star grew, 0 at the class's start to 1 at its end. */
function fractionOf(star: Pick<StarRecord, 'orders' | 'completed'>, classIndex: number): number {
  if (star.completed) return 1;
  const ignition = ACCRETION_STAGES[IGNITION_STAGE]?.threshold;
  const from = ACCRETION_STAGES[IGNITION_STAGE + classIndex]?.threshold;
  if (!ignition || !from) return 1;
  const start = from.div(ignition).log10();
  const end = ceilingMass(IGNITION_STAGE + classIndex).div(ignition).log10();
  const f = (star.orders - start) / Math.max(1e-9, end - start);
  return Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 1;
}

/** What a star of your sky weighs, in suns. */
export function sunsOf(star: Pick<StarRecord, 'stage' | 'orders' | 'completed'>): number {
  const c = classOf(star);
  const top = CLASS_SUNS[c] ?? 1;
  const below = c === 0 ? LIGHTEST_STAR : (CLASS_SUNS[c - 1] ?? LIGHTEST_STAR);
  const floor = fateOf(c) === 'supernova' ? Math.max(below, SUPERNOVA_SUNS) : below;
  return floor * Math.pow(top / floor, fractionOf(star, c));
}

function fateOf(classIndex: number): Fate {
  return stageAt(IGNITION_STAGE + classIndex).fate ?? 'nebula';
}

/** How a star goes: as a supernova, by shedding its gas into a white dwarf, or as a red dwarf turning blue. */
export type StarEnd = 'supernova' | 'white-dwarf' | 'blue-dwarf';

function endOf(classIndex: number): StarEnd {
  const fate = fateOf(classIndex);
  return fate === 'supernova' ? 'supernova' : fate === 'ember' ? 'blue-dwarf' : 'white-dwarf';
}

// ----------------------------------------------------------------------------- the words

/** The day a star was made, as the Sky sheet writes it: "3 Dec 2026". */
export function dayOf(ms: number): string {
  const date = new Date(Number.isFinite(ms) ? ms : 0);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const UNITS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] as const;
const TENS = ['', 'ten', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'] as const;
const SCALES = ['', ' thousand', ' million', ' billion', ' trillion', ' thousand trillion'] as const;
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** An order of magnitude written as a power of ten: 10⁶⁸. */
export function powerOfTen(decade: number): string {
  const digits = String(Math.round(decade)).replace(/-/g, '⁻');
  return `10${[...digits].map((d) => (d === '⁻' ? d : SUPERSCRIPT[Number(d)] ?? d)).join('')}`;
}

/** Years, to one figure, in words: "two million years", "six hundred billion years". */
export function yearsInWords(decade: number): string {
  let e = Math.floor(decade);
  let d = Math.round(Math.pow(10, decade - e));
  if (d >= 10) {
    d = 1;
    e += 1;
  }
  const scale = Math.floor(e / 3);
  if (e < 0 || scale >= SCALES.length) return `${powerOfTen(e)} years`;
  const place = e - scale * 3;
  const head = place === 0 ? (d === 1 ? 'a' : UNITS[d]) : place === 1 ? TENS[d] : d === 1 ? 'a hundred' : `${UNITS[d]} hundred`;
  return `${head}${SCALES[scale]} years`;
}

/** "a red dwarf", "an orange dwarf". */
function withArticle(name: string): string {
  const lower = name.toLowerCase();
  return `${/^[aeiou]/.test(lower) ? 'an' : 'a'} ${lower}`;
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ----------------------------------------------------------------------------- the show

/** One of your stars, as the sound hears it: the same shape as `SkyVoice` in audio/ambience.ts. */
export interface FutureVoice {
  /** 0 for M up to 6 for O. */
  classIndex: number;
  /** Where it is across the sky, -1 at the left to 1 at the right. */
  pan: number;
}

/** One of your stars in the far future. `index` is its place in the sky the show was made from. */
export interface FutureStar {
  index: number;
  id: number;
  name: string;
  /** 0 for M up to 6 for O. */
  classIndex: number;
  className: string;
  /** What it weighs, in suns, and how long it burns, as log10 years. */
  suns: number;
  years: number;
  /** Show time at which it ends, and how. */
  end: number;
  how: StarEnd;
  /** "3 Dec 2026". */
  made: string;
  /** Show time at which it comes back, and its step in the Return: 0 for the first star you made. */
  back: number;
  step: number;
  /** With life: whether there is life round it, and whether it is the star life began round. */
  living?: true;
  home?: true;
}

export type EraId = 'edge' | 'blue' | 'suns' | 'red' | 'dark' | 'protons' | 'lastLight' | 'now';

/** A sound to play, by the name of the ambience method that plays it. */
export type FutureCue =
  | { kind: 'sound'; t: number; cue: 'skyChord'; voices: FutureVoice[] }
  | { kind: 'sound'; t: number; cue: 'voiceLeaves'; index: number }
  | { kind: 'sound'; t: number; cue: 'evaporate'; seconds: number }
  | { kind: 'sound'; t: number; cue: 'returnGlint'; step: number }
  | { kind: 'sound'; t: number; cue: 'endFuture' };

export type FutureEvent =
  /** A line of words: an era, or one of the show's turns. `eyebrow` may be empty. */
  | { kind: 'era'; t: number; id: EraId; eyebrow: string; title: string; body: string }
  /** One of your stars ends. `line` names what it was and the day it was made. */
  | {
      kind: 'starEnds';
      t: number;
      index: number;
      id: number;
      name: string;
      line: string;
      made: string;
      how: StarEnd;
      /** The last of your stars to go out: As Promised is earned here. */
      last: boolean;
      /** With life: there was life round it; it was the star life began round; it was the last with life round it. */
      living?: true;
      home?: true;
      lastLiving?: true;
    }
  | FutureCue
  /** The hole's last instant: everything it had left, at once. */
  | { kind: 'flash'; t: number }
  /** Dark and silence, for `seconds`. */
  | { kind: 'dark'; t: number; seconds: number }
  /** A star comes back, `step` steps into the Return. */
  | { kind: 'return'; t: number; step: number; index: number; id: number; name: string }
  /** Back to now: the sky as it is, and the hole, return; the show is over `BACK` seconds later. */
  | { kind: 'back'; t: number };

/** A line for the game's caption, with when it shows. Never two at once. */
export interface FutureCaption {
  from: number;
  to: number;
  eyebrow: string;
  title: string;
  body: string;
}

export interface FutureShow {
  /** Seconds, start to end. */
  duration: number;
  /** Everything that happens, in order of `t`. */
  events: FutureEvent[];
  /** Your stars, in the order of the sky the show was made from. */
  stars: FutureStar[];
  /** The voices `skyChord` is given, in the same order. */
  voices: FutureVoice[];
  /** The era lines and the last star, for the caption, spaced so each can be read. */
  captions: FutureCaption[];
  /** The hole's part, or null without one. */
  hole: {
    suns: number;
    /** How long it lasts, as log10 years. */
    years: number;
    /** The chirp: its last four orders of magnitude, from `from` to `to`, then the flash at `to`. */
    from: number;
    to: number;
  } | null;
  /** Where its parts begin and end, in show time. */
  times: {
    speedUp: number;
    /** The last of your stars goes out; null with an empty sky. */
    lastStar: number | null;
    starsEnd: number;
    /** Ten to the forty years: if protons decay, nothing is left but black holes. */
    protons: number;
    flash: number | null;
    dark: number;
    now: number;
    returnFrom: number;
    back: number;
  };
  /** Life's part, with life: where it is watched from, and when its stars go out. */
  life?: {
    from: 'world' | 'hole';
    /** Show time at which the star life began round goes out; null if it is not in the sky. */
    home: number | null;
    /** Show time at which the last star with life round it goes out. */
    last: number | null;
    /**
     * Where the hole is in the sky, for its last light watched from the world: the index of the
     * star whose neutron star it was, or null if that is not known or not in the sky.
     */
    hole: number | null;
  };
}

/** What the show needs of the hole: its mass, and the star in your sky whose neutron star it was, if known. */
export interface FutureHole {
  suns: number;
  star?: number;
}

/**
 * Life, as the show needs it: the star it began round, the stars it has reached since, and
 * where the show is watched from. Life lasts as long as the last of its stars does: the
 * lightest red dwarf it reached, if it reached one, burns for trillions of years.
 */
export interface FutureLife {
  /** The id of the star life began round: its world's. */
  star: number;
  /** The ids of your stars with life round them now (`isReached` in sim/spread.ts). Its own star always is. */
  living: ReadonlySet<number>;
  /** From its world, where the game offers it once there is life (the default), or from the hole. */
  from?: 'world' | 'hole';
}

/** The voice of a star: its class, and where across the sky it stands, as render/sky.ts places it. */
function voiceOf(star: Pick<StarRecord, 'x' | 'y'>, classIndex: number): FutureVoice {
  const u = Math.min(1, Math.max(0, (star.x - 0.08) / 0.84));
  const v = Math.min(1, Math.max(0, (star.y - 0.08) / 0.84));
  const pan = Math.cos(u * Math.PI * 2) * Math.sqrt(0.03 + 0.97 * v);
  return { classIndex, pan: Number.isFinite(pan) ? Math.round(pan * 1000) / 1000 : 0 };
}

/**
 * Keep `times`, already in order, at least `gap` apart and inside [lo, hi], moving them as little
 * as possible: a least-squares fit, solved by pooling adjacent violators. Each ending is where
 * physics puts it unless that would crowd it against another, and then it gives way only as far
 * as it must, so the order never changes and a lone star is exactly on time.
 */
export function spaceOut(times: readonly number[], gap: number, lo: number, hi: number): number[] {
  const n = times.length;
  if (n === 0) return [];
  const g = n > 1 ? Math.min(gap, (hi - lo) / (n - 1)) : gap;
  // With u_i = s_i - i g, "at least g apart" is "u never decreasing": an isotonic regression.
  const blocks: Array<{ sum: number; count: number }> = [];
  times.forEach((t, i) => {
    blocks.push({ sum: t - i * g, count: 1 });
    for (;;) {
      const last = blocks[blocks.length - 1];
      const before = blocks[blocks.length - 2];
      if (!last || !before || before.sum / before.count <= last.sum / last.count) break;
      before.sum += last.sum;
      before.count += last.count;
      blocks.pop();
    }
  });
  const top = hi - (n - 1) * g;
  const out: number[] = [];
  for (const block of blocks) {
    const u = Math.min(top, Math.max(lo, block.sum / block.count));
    for (let k = 0; k < block.count; k++) out.push(u + out.length * g);
  }
  return out;
}

/**
 * Lines for the caption, one at a time: each stays at least `least` seconds, and at most `most`,
 * and one that comes while another is still being read waits for it.
 */
function captionTrack(lines: Array<{ t: number; eyebrow: string; title: string; body: string }>, least = 3.6, most = 6.5): FutureCaption[] {
  const sorted = [...lines].sort((a, b) => a.t - b.t);
  const out: FutureCaption[] = [];
  for (const line of sorted) {
    const previous = out[out.length - 1];
    const from = previous ? Math.max(line.t, previous.from + least) : line.t;
    if (previous) previous.to = Math.min(previous.to, from);
    out.push({ from, to: from + most, eyebrow: line.eyebrow, title: line.title, body: line.body });
  }
  return out;
}

/**
 * The far future of this sky, and of this hole.
 *
 * `sky` is your stars in any order; each is referred to by its place in it (`index`), which is
 * also its voice's place in `voices` and in `skyChord`. Without a hole the last of your stars
 * is the last light: there is no evaporation, and the dark follows the last of the eras.
 */
export function futureOf(sky: readonly StarRecord[], hole: FutureHole | null, life?: FutureLife | null): FutureShow {
  // --- the stars, heaviest first -----------------------------------------------------------
  const stars: FutureStar[] = sky.map((record, index) => {
    const classIndex = classOf(record);
    const suns = sunsOf(record);
    return {
      index,
      id: record.id,
      name: record.name,
      classIndex,
      className: stageAt(IGNITION_STAGE + classIndex).name,
      suns,
      years: lifetimeOf(suns),
      end: 0,
      how: endOf(classIndex),
      made: dayOf(record.releasedAt),
      back: 0,
      step: 0,
    };
  });
  // Equal masses go in the order they were made.
  const byEnd = [...stars].sort((a, b) => a.years - b.years || a.id - b.id || a.index - b.index);
  const ends = spaceOut(
    byEnd.map((star) => timeOfDecade(star.years)),
    ENDING_GAP,
    ENDINGS_FROM,
    ENDINGS_TO,
  );
  byEnd.forEach((star, i) => (star.end = ends[i] ?? timeOfDecade(star.years)));
  const lastStar = byEnd[byEnd.length - 1] ?? null;

  // --- life: which stars have it round them, and the last of them to go out ------------------
  if (life) {
    for (const star of stars) {
      if (star.id === life.star) star.home = true;
      if (star.id === life.star || life.living.has(star.id)) star.living = true;
    }
  }
  const homeStar = life ? (stars.find((star) => star.home) ?? null) : null;
  const lastLiving = life ? ([...byEnd].reverse().find((star) => star.living) ?? null) : null;

  // --- the hole ----------------------------------------------------------------------------
  const holeYears = hole ? holeLifetimeOf(hole.suns) : null;
  const chirpFrom = STARS_END + WAIT;
  const flash = holeYears !== null ? chirpFrom + CHIRP : null;
  // Without a hole nothing is left to wait for: the last era is said, and then the dark.
  const protonsAt =
    holeYears !== null
      ? STARS_END + Math.min(WAIT - 4.5, Math.max(4, (WAIT * (40 - LAST_DECADE)) / Math.max(1, holeYears - LAST_DECADE)))
      : STARS_END + 4;
  const dark = flash !== null ? flash + FLASH : protonsAt + 4.5;
  const now = dark + DARK;

  // --- the Return, in the order you made them -----------------------------------------------
  const returnFrom = now + RETURN_DELAY;
  const byMade = [...stars].sort((a, b) => a.id - b.id || a.index - b.index);
  let at = returnFrom;
  let gap = RETURN_FIRST_GAP;
  byMade.forEach((star, step) => {
    star.step = step;
    star.back = at;
    at += gap;
    gap = Math.max(RETURN_LEAST_GAP, gap * RETURN_SHRINK);
  });
  const lastBack = byMade[byMade.length - 1]?.back ?? null;
  const back = lastBack !== null ? lastBack + RETURN_SETTLE : returnFrom + 1;
  const duration = back + BACK;

  // --- the words ----------------------------------------------------------------------------
  const has = (how: StarEnd) => stars.some((star) => star.how === how);
  const redAt = timeOfDecade(12.5);
  const redDwarfs = stars.filter((star) => star.how === 'blue-dwarf');
  const redBurning = redDwarfs.filter((star) => star.end > redAt).length;
  const holeStar = hole?.star !== undefined ? sky.find((record) => record.id === hole.star) : undefined;

  // From the world there is no edge to stand near, so nothing slows time: the show is simply
  // watched faster and faster, and says so.
  const fromWorld = life ? (life.from ?? 'world') === 'world' : false;
  const eras: Array<{ t: number; id: EraId; eyebrow: string; title: string; body: string }> = [
    fromWorld
      ? {
          t: 0.5,
          id: 'edge',
          eyebrow: 'From its world',
          title: 'Time runs on',
          body: 'Faster and faster: a second of yours is a year, then a century.',
        }
      : {
          t: 0.5,
          id: 'edge',
          eyebrow: 'Close to the edge',
          title: 'Time runs slow',
          body: 'Near enough, a second of yours is a year outside, then a century.',
        },
    {
      // Each era is said a little before its round number, which is still "about" it: half an
      // order of magnitude early, so the words come before what they are about, not after.
      t: timeOfDecade(6.5),
      id: 'blue',
      eyebrow: '',
      title: 'Ten million years from now',
      body: has('supernova')
        ? 'The heaviest burn fastest. Your blue stars go first.'
        : 'The heaviest stars burn fastest and go first. You made none so heavy: all of yours are still burning.',
    },
    {
      t: timeOfDecade(9.5),
      id: 'suns',
      eyebrow: '',
      title: 'Ten billion years',
      body: has('white-dwarf')
        ? 'Your Suns shed their gas and settle into white dwarfs, cooling.'
        : 'Stars like the Sun shed their gas now and settle into white dwarfs. You made none like the Sun.',
    },
    {
      t: redAt,
      id: 'red',
      eyebrow: '',
      title: 'Ten trillion years',
      body:
        redBurning > 1
          ? 'Your red dwarfs are the last stars burning. Near the end, models say, each turns blue.'
          : redBurning === 1
            ? 'One red dwarf is the last star you have burning. Near the end, models say, it turns blue.'
            : redDwarfs.length > 0
              ? 'Your red dwarfs were the last stars to burn. Near the end, models say, each turned blue.'
              : 'Red dwarfs would be the last stars burning, turning blue near the end, models say. You made none.',
    },
    {
      t: STARS_END,
      id: 'dark',
      eyebrow: '',
      title: 'A thousand trillion years',
      body: has('white-dwarf') || has('blue-dwarf')
        ? 'Your white dwarfs have cooled to black. Nothing in your sky gives light.'
        : 'Nothing in your sky gives light.',
    },
    {
      t: protonsAt,
      id: 'protons',
      eyebrow: '',
      title: `${powerOfTen(40)} years`,
      body: hole
        ? 'If protons decay (no one has seen one do it), even the cold stars are gone. Only black holes are left.'
        : 'If protons decay (no one has seen one do it), even the cold stars are gone. Nothing you made is left.',
    },
  ];
  if (hole && holeYears !== null) {
    eras.push({
      t: chirpFrom,
      id: 'lastLight',
      eyebrow: 'The last light',
      title: holeStar ? holeStar.name : 'Your black hole',
      body: `${holeStar ? 'Your black hole, about' : 'About'} ${powerOfTen(holeYears)} years from now. The smaller it gets, the hotter it is. At the end it gives off the rest at once.`,
    });
  }
  eras.push({
    t: now,
    id: 'now',
    eyebrow: 'Now',
    title: 'None of this has happened yet',
    body: 'The universe is not yet fourteen billion years old. Not one red dwarf has gone out.',
  });

  // --- the events ---------------------------------------------------------------------------
  const voices = sky.map((record, i) => voiceOf(record, stars[i]?.classIndex ?? 2));
  const events: FutureEvent[] = [{ kind: 'sound', t: 0, cue: 'skyChord', voices }];
  for (const era of eras) events.push({ kind: 'era', ...era });
  const lineOf = (star: FutureStar): string =>
    `${capitalise(withArticle(star.className))}, made on ${star.made}. It burned for about ${yearsInWords(star.years)}.`;
  for (const star of byEnd) {
    events.push({
      kind: 'starEnds',
      t: star.end,
      index: star.index,
      id: star.id,
      name: star.name,
      line: lineOf(star),
      made: star.made,
      how: star.how,
      last: star === lastStar,
      ...(star.living ? { living: true as const } : {}),
      ...(star.home ? { home: true as const } : {}),
      ...(star === lastLiving ? { lastLiving: true as const } : {}),
    });
    events.push({ kind: 'sound', t: star.end, cue: 'voiceLeaves', index: star.index });
  }
  if (flash !== null) {
    // The chirp ends in the flash: `evaporate` plays First Light's chord `seconds` after it begins.
    events.push({ kind: 'sound', t: chirpFrom, cue: 'evaporate', seconds: CHIRP });
    events.push({ kind: 'flash', t: flash });
  }
  events.push({ kind: 'dark', t: dark, seconds: DARK });
  for (const star of byMade) {
    events.push({ kind: 'return', t: star.back, step: star.step, index: star.index, id: star.id, name: star.name });
    events.push({ kind: 'sound', t: star.back, cue: 'returnGlint', step: star.step });
  }
  events.push({ kind: 'back', t: back });
  events.push({ kind: 'sound', t: back, cue: 'endFuture' });
  // Stable: what was pushed first at the same moment stays first.
  const order = new Map(events.map((event, i) => [event, i]));
  events.sort((a, b) => a.t - b.t || (order.get(a) ?? 0) - (order.get(b) ?? 0));

  // --- the caption -------------------------------------------------------------------------
  const lines = eras.map(({ t, eyebrow, title, body }) => ({ t, eyebrow, title, body }));
  // Life's own lines, which join the last star's where they fall on it, as one caption.
  const others = stars.some((star) => star.living && star !== homeStar);
  const lifeLine = (star: FutureStar): string | null => {
    if (star === homeStar) {
      // Said under its own name, or as the last of your stars, when nothing outlives it.
      if (star !== lastStar) return star === lastLiving ? 'Its world is dark.' : 'Its world is dark. Life had already left.';
      return others ? 'Life began round it, and lasted as long as it did.' : 'Life began round it.';
    }
    return star === lastLiving ? 'Life lasted as long as it did.' : null;
  };
  const withLife = (star: FutureStar): string => {
    const more = lifeLine(star);
    return more ? `${lineOf(star)} ${more}` : lineOf(star);
  };
  if (lastStar) lines.push({ t: lastStar.end, eyebrow: 'The last of your stars', title: lastStar.name, body: withLife(lastStar) });
  if (homeStar && homeStar !== lastStar) {
    lines.push({ t: homeStar.end, eyebrow: 'Where life began', title: homeStar.name, body: withLife(homeStar) });
  }
  if (lastLiving && lastLiving !== lastStar && lastLiving !== homeStar) {
    lines.push({ t: lastLiving.end, eyebrow: 'The last star with life', title: lastLiving.name, body: withLife(lastLiving) });
  }

  return {
    duration,
    events,
    stars,
    voices,
    captions: captionTrack(lines),
    hole: hole && holeYears !== null && flash !== null ? { suns: hole.suns, years: holeYears, from: chirpFrom, to: flash } : null,
    times: {
      speedUp: SPEED_UP,
      lastStar: lastStar?.end ?? null,
      starsEnd: STARS_END,
      protons: protonsAt,
      flash,
      dark,
      now,
      returnFrom,
      back,
    },
    ...(life
      ? {
          life: {
            from: fromWorld ? ('world' as const) : ('hole' as const),
            home: homeStar?.end ?? null,
            last: lastLiving?.end ?? null,
            hole: hole?.star !== undefined ? (stars.find((star) => star.id === hole.star)?.index ?? null) : null,
          },
        }
      : {}),
  };
}

// ------------------------------------------------------------------- reading it, frame by frame

/** Whatever plays the cues: the ambience (audio/ambience.ts) has exactly these. */
export interface FutureSound {
  skyChord(voices: readonly FutureVoice[]): void;
  voiceLeaves(index: number): void;
  evaporate(seconds?: number): void;
  returnGlint(step: number): void;
  endFuture(): void;
}

/** Play one cue: each is the ambience method of the same name, with its argument. */
export function playCue(cue: FutureCue, sound: FutureSound): void {
  switch (cue.cue) {
    case 'skyChord':
      sound.skyChord(cue.voices);
      return;
    case 'voiceLeaves':
      sound.voiceLeaves(cue.index);
      return;
    case 'evaporate':
      sound.evaporate(cue.seconds);
      return;
    case 'returnGlint':
      sound.returnGlint(cue.step);
      return;
    case 'endFuture':
      sound.endFuture();
  }
}

/** The events with `from < t <= to`: call once a frame with the last frame's time and this one's. */
export function eventsBetween(show: FutureShow, from: number, to: number): FutureEvent[] {
  // The first frame, at 0, has to catch what happens at 0.
  return show.events.filter((event) => (from < 0 ? event.t >= 0 : event.t > from) && event.t <= to);
}

/** The caption showing at `t`, with how far it is faded in (0..1), or null. */
export function captionAt(show: FutureShow, t: number, fade = 1.2): (FutureCaption & { alpha: number }) | null {
  const caption = show.captions.find((c) => t >= c.from && t < c.to);
  if (!caption) return null;
  const alpha = Math.min(1, (t - caption.from) / fade, (caption.to - t) / fade);
  return { ...caption, alpha: Math.max(0, alpha) };
}

/** Radians per second the sky turns at `t`, beyond nothing: from once in two hours to once in three seconds. */
export function turnRateAt(t: number): number {
  const slow = (Math.PI * 2) / TURN_SECONDS;
  const quick = (Math.PI * 2) / FASTEST_TURN;
  const growth = Math.log(TURN_SECONDS / TURN_AT_SPEED) / SPEED_UP;
  return Math.min(quick, slow * Math.exp(growth * Math.max(0, t)));
}

/**
 * Radians the sky has turned by show time `t`, beyond where it was when the show began: the
 * integral of `turnRateAt`, growing exponentially and then steady once it is at its fastest.
 */
export function turnAt(t: number): number {
  if (t <= 0) return 0;
  const slow = (Math.PI * 2) / TURN_SECONDS;
  const quick = (Math.PI * 2) / FASTEST_TURN;
  const growth = Math.log(TURN_SECONDS / TURN_AT_SPEED) / SPEED_UP;
  // When the exponential reaches the fastest turn.
  const capped = Math.log(quick / slow) / growth;
  const ramp = (until: number) => (slow / growth) * (Math.exp(growth * until) - 1);
  return t <= capped ? ramp(t) : ramp(capped) + quick * (t - capped);
}

/** Radians of light each star leaves behind it at `t`: what it has swept in the last `EXPOSURE` seconds, up to a ring. */
export function trailAt(t: number): number {
  return Math.min(Math.PI * 2, turnAt(t) - turnAt(t - EXPOSURE));
}

/** Years at `t`, as log10, for anything that wants to say it. Null once time stops meaning much: after the flash, or the dark. */
export function yearsAt(show: FutureShow, t: number): number | null {
  if (t < 0) return 0;
  if (t < SPEED_UP) return FIRST_DECADE * (t / SPEED_UP);
  if (t <= STARS_END) return FIRST_DECADE + (t - SPEED_UP) / PER_DECADE;
  // Through ten to the forty years when its line is said, and on to the hole's last instant.
  const protons = show.times.protons;
  if (t <= protons) return LAST_DECADE + ((40 - LAST_DECADE) * (t - STARS_END)) / Math.max(1e-9, protons - STARS_END);
  if (show.hole) {
    if (t <= show.hole.from) return 40 + ((show.hole.years - 40) * (t - protons)) / Math.max(1e-9, show.hole.from - protons);
    return t <= show.hole.to ? show.hole.years : null;
  }
  return t < show.times.dark ? 40 + ((40 - LAST_DECADE) * (t - protons)) / Math.max(1e-9, protons - STARS_END) : null;
}

/**
 * How dim the rest of the sky should be at `t` (render/sky.ts's `setDim`): its faint stars wash
 * out as the turn speeds up, it stays dark through the show — the view draws your own stars — and
 * it comes back with the present.
 */
export function skyDimAt(show: FutureShow, t: number): number {
  if (t >= show.duration) return 0;
  if (t >= show.times.back) return 1 - (t - show.times.back) / BACK;
  const s = Math.min(1, Math.max(0, t / (SPEED_UP * 0.8)));
  return s * s * (3 - 2 * s);
}

/**
 * The hole as the field should draw it at `t`: whether it is there (0..1), how large against its
 * own size (it shrinks as it evaporates: its mass goes as the cube root of the life it has left),
 * and how hot (0..1, through the chirp). Gone from the flash until the present returns.
 */
export function holeAt(show: FutureShow, t: number): { shown: number; size: number; heat: number } {
  const hole = show.hole;
  if (!hole) return { shown: 0, size: 0, heat: 0 };
  if (t >= show.times.back) return { shown: Math.min(1, (t - show.times.back) / BACK), size: 1, heat: 0 };
  if (t >= hole.to) return { shown: 0, size: 0, heat: 1 };
  if (t < hole.from) return { shown: 1, size: 1, heat: 0 };
  const heat = (t - hole.from) / (hole.to - hole.from);
  return { shown: 1, size: Math.pow(10, (-CHIRP_DECADES / 3) * heat), heat };
}
