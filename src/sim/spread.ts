import { galaxyOf, type Galaxy } from './galaxy';
import { LIFE_RUNGS, lifeSeconds, rungIndexById, rungStart, type Life } from './life';
import type { StarRecord } from './sky';
import type { GameState } from './state';

/**
 * Life reaching your stars, and the edge of what it can ever reach.
 *
 * Nothing natural crosses between stars in time; minds do. Once something has left its world
 * and not fallen back, life goes out to every star you made, nearest first, as a front crossing
 * the galaxy's arms. At a tenth of the speed of light a galaxy takes a million years to cross,
 * which is short against its age (Hart 1975): here it takes the four days of the Your Stars
 * rung. The front goes out from life's star at a steady pace and has crossed the whole disc by
 * the edge, so every star you made is reached by then, wherever it is.
 *
 * A star you make after the front has passed is reached almost at once: life is already all
 * round it. So each star is reached at whichever is later, the front arriving or a moment after
 * the star was made.
 *
 * Like the rest of life this is closed-form: when each star is reached is fixed by the sky, and
 * whether it has been is a comparison with the time since First Life. Time away, the forecast
 * and the away report need nothing new, one long step is exactly many short ones, and a star
 * added later never moves when another is reached, because `galaxyOf` never moves a star it has
 * placed and the front's pace is set by life's own star alone.
 *
 * Life's clock is `playTime` since First Life, and a star's record says when it was made in
 * wall-clock milliseconds. The game's `playTime` advances through time away as well, so the two
 * clocks agree near enough, and a star's making is read on life's clock through `life.bornAt`.
 */

// ----------------------------------------------------------------------------- the front

/** Seconds from First Life to the front setting out, and to its having crossed the galaxy. */
export const SPREAD_FROM = rungStart(rungIndexById('yourStars'));
export const SPREAD_TO = rungStart(rungIndexById('edge'));
const SPREAD_SECONDS = SPREAD_TO - SPREAD_FROM;

/**
 * How far past the centre the disc reaches, in disc radii: `galaxyOf` puts no star of yours
 * further out than 0.97. A front that goes from life's star to this far past the centre has
 * crossed all of it.
 */
export const DISC_REACH = 1;

/**
 * How soon a star made among the living is reached: ten minutes of life's clock. Almost at once,
 * as the design asks, but not quite, so a star let go while the galaxy is watched can be seen
 * to be reached, and its name said.
 */
export const AMONG_THE_LIVING = 10 * 60;

/** One of your stars, as life reaches it. */
export interface StarReach {
  /** The record's id. */
  id: number;
  /** Seconds since First Life when life reaches it: 0 for the star life began by. */
  at: number;
  /** How far it is from life's star, across the disc, in disc radii. */
  distance: number;
  /** When it was made, in seconds of life's clock: 0 for a star made before First Life. */
  made: number;
}

export interface Spread {
  /** The id of the star life began by. */
  origin: number;
  /** Where it is in the disc, as `galaxyOf` places it: radius, and angle in the arms' frame. */
  r: number;
  theta: number;
  /** How far the front goes in all, in disc radii: from life's star to the far side of the disc. */
  reach: number;
  /** Every star you made, in the order life reaches it, its own star first. */
  stars: readonly StarReach[];
  /** The same, by record id. */
  byId: ReadonlyMap<number, StarReach>;
}

/** A star's making on life's clock: seconds after First Life, and never before it. */
export function madeOnLifeClock(record: Pick<StarRecord, 'releasedAt'>, life: Pick<Life, 'bornAt'>): number {
  const seconds = (record.releasedAt - life.bornAt) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

/**
 * When life reaches each of your stars. `galaxy` is `galaxyOf(sky, skySeed)`, if the caller
 * already has it; the places are the same either way.
 */
export function spreadOf(
  sky: readonly StarRecord[],
  skySeed: number,
  life: Pick<Life, 'star' | 'bornAt'>,
  galaxy: Galaxy = galaxyOf(sky, skySeed),
): Spread {
  const places = new Map(galaxy.stars.map((place) => [place.id, place]));
  const home = places.get(life.star);
  // A life star missing from the sky would be a broken save: the front then starts from the
  // middle of the galaxy, so everything is still reached in time.
  const r = home?.r ?? 0;
  const theta = home?.theta ?? 0;
  const hx = r * Math.cos(theta);
  const hy = r * Math.sin(theta);
  const reach = r + DISC_REACH;

  const stars: StarReach[] = sky.map((record) => {
    const place = places.get(record.id);
    const distance = place ? Math.hypot(place.r * Math.cos(place.theta) - hx, place.r * Math.sin(place.theta) - hy) : reach;
    const made = madeOnLifeClock(record, life);
    if (record.id === life.star) return { id: record.id, at: 0, distance: 0, made };
    const front = SPREAD_FROM + SPREAD_SECONDS * Math.min(1, distance / reach);
    return { id: record.id, at: Math.max(front, made + AMONG_THE_LIVING), distance, made };
  });
  stars.sort((a, b) => a.at - b.at || a.distance - b.distance || a.id - b.id);
  return { origin: life.star, r, theta, reach, stars, byId: new Map(stars.map((star) => [star.id, star])) };
}

/** How far the front has come, in disc radii from life's star: 0 until Your Stars, `reach` from the edge. */
export function frontAt(spread: Pick<Spread, 'reach'>, seconds: number): number {
  const f = (seconds - SPREAD_FROM) / SPREAD_SECONDS;
  return spread.reach * (Number.isFinite(f) ? Math.min(1, Math.max(0, f)) : 0);
}

/** How many of your stars come before `seconds` in the spread's order: the ones reached by then. */
function countBy(spread: Spread, seconds: number): number {
  // The stars are in the order they are reached, so this is a search, not a count.
  let lo = 0;
  let hi = spread.stars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((spread.stars[mid]?.at ?? Infinity) <= seconds) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Whether life has reached a star `seconds` after First Life. False for a star not in the sky. */
export function isReached(spread: Spread, id: number, seconds: number): boolean {
  const star = spread.byId.get(id);
  return star !== undefined && star.at <= seconds;
}

/** The places the caption counts during Your Stars: *Your Stars · 41 of 120*. Life's own star is one of them. */
export function starsReached(spread: Spread, seconds: number): { reached: number; total: number } {
  return { reached: countBy(spread, seconds), total: spread.stars.length };
}

/** Whether life is on every star you made: the achievement Everything You Made. */
export function everyStarReached(spread: Spread, seconds: number): boolean {
  return spread.stars.length > 0 && countBy(spread, seconds) === spread.stars.length;
}

/**
 * The stars life reaches after `from` and by `to`, in the order it reaches them: what to say as
 * each is reached. Any split of the time says each star once. Life's own star is not among
 * them: it was alive from First Life, and First Life says so.
 */
export function reachedBetween(spread: Spread, from: number, to: number): StarReach[] {
  if (!(to > from)) return [];
  return spread.stars.slice(countBy(spread, from), countBy(spread, to)).filter((star) => star.id !== spread.origin);
}

/**
 * Life's spread now, as the galaxy view is told it: life's clock, the star it began by, and how
 * far its front has come of how far it goes. `setGalaxy`'s fourth argument.
 */
export interface SpreadNow {
  seconds: number;
  origin: number;
  front: number;
  reach: number;
}

export function spreadNow(spread: Spread, seconds: number): SpreadNow {
  return { seconds, origin: spread.origin, front: frontAt(spread, seconds), reach: spread.reach };
}

/** "41 of 120": the places part of the caption during Your Stars. */
export function placesWords(count: { reached: number; total: number }): string {
  return `${count.reached.toLocaleString('en-GB')} of ${count.total.toLocaleString('en-GB')}`;
}

// ----------------------------------------------------------------------------- the words

/** The day of a career, counted from the save's start as day 1, for a wall-clock time. */
export function careerDay(startedAt: number, ms: number): number {
  const days = Math.floor((ms - startedAt) / 86_400_000);
  return Number.isFinite(days) ? Math.max(1, days + 1) : 1;
}

/** Wall-clock ms at a moment of life's clock: First Life's day plus the seconds since. */
export function wallClockAt(life: Pick<Life, 'bornAt'>, seconds: number): number {
  return life.bornAt + seconds * 1000;
}

/**
 * The catalogue's line for a star life has reached, *Life reached it on day 52.*, or null if it
 * has not been yet. Null for life's own star too: its line says its world is alive.
 */
export function reachedDayLine(spread: Spread, id: number, seconds: number, life: Pick<Life, 'bornAt'>, startedAt: number): string | null {
  const star = spread.byId.get(id);
  if (!star || star.id === spread.origin || star.at > seconds) return null;
  return `Life reached it on day ${careerDay(startedAt, wallClockAt(life, star.at))}.`;
}

/** "3 March", or "3 March 2026" when it is said in another year. */
function dayInWords(ms: number, now: number): string {
  const made = new Date(Number.isFinite(ms) ? ms : 0);
  const sameYear = made.getFullYear() === new Date(Number.isFinite(now) ? now : 0).getFullYear();
  return made.toLocaleDateString('en-GB', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * What is said as life reaches a star. Only the first star you made is told by its place in
 * the order, *Life has reached Morning, the first star you made.*; the rest by the day you made
 * them, *Life has reached Heron, made on 3 March.* `now` is when it is said, for the year.
 */
export function reachedLine(sky: readonly StarRecord[], id: number, now: number): string {
  const record = sky.find((star) => star.id === id);
  if (!record) return '';
  const first = sky.reduce((least, star) => Math.min(least, star.id), Infinity);
  if (record.id === first) return `Life has reached ${record.name}, the first star you made.`;
  return `Life has reached ${record.name}, made on ${dayInWords(record.releasedAt, now)}.`;
}

/**
 * Fermi's question, which ends Your Stars: the galaxy is short to cross against its age, so
 * where is everybody? Due a quarter of a day before the edge, once the front has crossed nearly
 * all of the galaxy, and far enough from the edge's own line that the two are said apart.
 */
export const FERMI_LINE = 'It has looked for anyone else. So far, it has found nobody.';
export const FERMI_AT = SPREAD_TO - 6 * 3600;

/** Whether Fermi's line is due: from a quarter of a day before the edge, for good. */
export function fermiDue(seconds: number): boolean {
  return seconds >= FERMI_AT;
}

/** The edge's own line, said once the light from it has stopped: the last rung's. */
export const EDGE_LINE = LIFE_RUNGS[rungIndexById('edge')]?.line ?? 'Nothing further can ever be reached.';

// ----------------------------------------------------------------------------- from a save

/** The spread last worked out, and what it was worked out from: a sky only changes when a star is made. */
let cached: { key: string; spread: Spread } | null = null;

function keyOf(s: GameState, life: Life): string {
  let key = `${s.skySeed}|${life.star}|${life.bornAt}`;
  for (const star of s.sky) key += `|${star.id}:${star.releasedAt}`;
  return key;
}

/**
 * The spread for a save, or null before First Life. Kept until the sky changes, so asking every
 * frame costs a string, not a galaxy. `galaxy` is `galaxyOf(s.sky, s.skySeed)`, if the caller has it.
 */
export function spreadIn(s: GameState, galaxy?: Galaxy): Spread | null {
  const life = s.life;
  if (!life) return null;
  const key = keyOf(s, life);
  if (cached?.key !== key) cached = { key, spread: spreadOf(s.sky, s.skySeed, life, galaxy) };
  return cached.spread;
}

/** Whether life is on every star you made, in a save: the test for Everything You Made. */
export function everyStarReachedIn(s: GameState): boolean {
  const spread = spreadIn(s);
  return spread !== null && everyStarReached(spread, lifeSeconds(s));
}

/** *Your Stars · 41 of 120*, in a save: null before First Life. */
export function starsReachedIn(s: GameState): { reached: number; total: number } | null {
  const spread = spreadIn(s);
  return spread ? starsReached(spread, lifeSeconds(s)) : null;
}

/** The catalogue's *Life reached it on day 52.* for one of a save's stars, or null. */
export function reachedDayLineIn(s: GameState, id: number): string | null {
  const spread = spreadIn(s);
  if (!spread || !s.life) return null;
  return reachedDayLine(spread, id, lifeSeconds(s), s.life, s.stats.startedAt);
}
