import { describe, expect, it } from 'vitest';
import { galaxyOf } from '../src/sim/galaxy';
import { rungIndexById, rungStart, type Life } from '../src/sim/life';
import { initialState } from '../src/sim/state';
import { STAGES } from '../src/sim/stages';
import type { StarRecord } from '../src/sim/sky';
import {
  AMONG_THE_LIVING,
  EDGE_LINE,
  FERMI_AT,
  FERMI_LINE,
  SPREAD_FROM,
  SPREAD_TO,
  careerDay,
  everyStarReached,
  everyStarReachedIn,
  fermiDue,
  frontAt,
  isReached,
  madeOnLifeClock,
  placesWords,
  reachedBetween,
  reachedDayLine,
  reachedDayLineIn,
  reachedLine,
  spreadIn,
  spreadNow,
  spreadOf,
  starsReached,
  starsReachedIn,
} from '../src/sim/spread';

const CLASSES = STAGES.filter((stage) => stage.spectral).map((stage) => stage.id);
const DAY = 86_400_000;
const HOUR = 3600;
/** Midday, so no time zone moves a day. */
const STARTED = Date.UTC(2026, 10, 1, 12);
/** First Life on day 31. */
const BORN = STARTED + 30 * DAY;

/** A career's sky: a star a day before First Life, then life's own star, made at First Life. */
function skyOf(count: number): StarRecord[] {
  const sky: StarRecord[] = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: i === 0 ? 'Morning' : `Star ${i + 1}`,
    stage: CLASSES[(i * 5) % CLASSES.length] ?? 'redDwarf',
    orders: 3,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: STARTED + Math.floor((i * 29 * DAY) / Math.max(1, count)),
    cloud: `Cloud ${i}`,
    hue: 214,
    trait: 'quiet' as const,
    x: 0.08 + 0.84 * ((i * 0.618034) % 1),
    y: 0.08 + 0.84 * ((i * 0.381966 + 0.2) % 1),
  }));
  sky.push({ ...(sky[0] as StarRecord), id: count + 1, name: 'Hearth', stage: 'orangeDwarf', releasedAt: BORN, world: 'ocean' });
  return sky;
}

function lifeOn(sky: StarRecord[]): Life {
  return { star: sky.length, world: 'ocean', light: 1, seed: 77, origin: 'vents', leaves: 'green', beganAt: 1000, bornAt: BORN };
}

/** A star made `seconds` after First Life, as the next in the sky. */
function madeLater(sky: StarRecord[], seconds: number, name = 'Late'): StarRecord[] {
  const last = sky[sky.length - 1] as StarRecord;
  return [...sky, { ...last, id: last.id + 1, name, stage: 'yellowDwarf', releasedAt: BORN + seconds * 1000, x: 0.5, y: 0.5 }];
}

describe('life reaching your stars', () => {
  const sky = skyOf(60);
  const life = lifeOn(sky);
  const spread = spreadOf(sky, 7, life);

  it('runs through the Your Stars rung, from its start to the edge', () => {
    expect(SPREAD_FROM).toBe(rungStart(rungIndexById('yourStars')));
    expect(SPREAD_TO).toBe(rungStart(rungIndexById('edge')));
    expect((SPREAD_TO - SPREAD_FROM) / HOUR).toBe(96);
    expect(frontAt(spread, 0)).toBe(0);
    expect(frontAt(spread, SPREAD_FROM)).toBe(0);
    expect(frontAt(spread, (SPREAD_FROM + SPREAD_TO) / 2)).toBeCloseTo(spread.reach / 2, 9);
    expect(frontAt(spread, SPREAD_TO)).toBe(spread.reach);
    expect(frontAt(spread, SPREAD_TO * 10)).toBe(spread.reach);
    expect(frontAt(spread, Number.NaN)).toBe(0);
  });

  it('is on its own star from First Life, and on no other until the front sets out', () => {
    expect(spread.origin).toBe(life.star);
    expect(spread.stars[0]?.id).toBe(life.star);
    expect(spread.stars[0]?.at).toBe(0);
    expect(isReached(spread, life.star, 0)).toBe(true);
    expect(starsReached(spread, SPREAD_FROM - 1)).toEqual({ reached: 1, total: 61 });
    expect(isReached(spread, 999, SPREAD_TO * 2)).toBe(false);
  });

  it('reaches the nearest first, as a front at a steady pace', () => {
    const others = spread.stars.slice(1);
    for (let i = 1; i < others.length; i++) {
      expect((others[i] as { distance: number }).distance).toBeGreaterThanOrEqual((others[i - 1] as { distance: number }).distance);
    }
    // When each is reached is how far it is, at the front's pace.
    for (const star of others) {
      expect(star.at).toBeCloseTo(SPREAD_FROM + ((SPREAD_TO - SPREAD_FROM) * star.distance) / spread.reach, 6);
    }
    // Measured across the disc, from where `galaxyOf` put life's star.
    const places = galaxyOf(sky, 7).stars;
    const home = places.find((place) => place.id === life.star);
    const far = places.find((place) => place.id === 5);
    expect(spread.r).toBe(home?.r);
    expect(spread.byId.get(5)?.distance).toBeCloseTo(
      Math.hypot(
        (far?.r ?? 0) * Math.cos(far?.theta ?? 0) - (home?.r ?? 0) * Math.cos(home?.theta ?? 0),
        (far?.r ?? 0) * Math.sin(far?.theta ?? 0) - (home?.r ?? 0) * Math.sin(home?.theta ?? 0),
      ),
      9,
    );
  });

  it('only ever reaches more, never fewer', () => {
    let last = 0;
    const seen = new Set<number>();
    for (let t = 0; t <= SPREAD_TO + HOUR; t += 1800) {
      const { reached } = starsReached(spread, t);
      expect(reached).toBeGreaterThanOrEqual(last);
      last = reached;
      for (const id of seen) expect(isReached(spread, id, t)).toBe(true);
      for (const star of spread.stars) if (isReached(spread, star.id, t)) seen.add(star.id);
    }
  });

  it('has reached every star you made by the edge, wherever they are', () => {
    for (const seed of [1, 7, 42, 9001]) {
      for (const count of [1, 5, 40, 160]) {
        const s = skyOf(count);
        const each = spreadOf(s, seed, lifeOn(s));
        expect(everyStarReached(each, SPREAD_TO)).toBe(true);
        expect(starsReached(each, SPREAD_TO)).toEqual({ reached: count + 1, total: count + 1 });
        for (const star of each.stars) expect(star.at).toBeLessThanOrEqual(SPREAD_TO);
        // And only just: the front takes the whole rung to cross the galaxy.
        expect(everyStarReached(each, SPREAD_FROM + 1)).toBe(count === 0);
      }
    }
    expect(everyStarReached(spread, SPREAD_TO - (SPREAD_TO - SPREAD_FROM) * 0.5)).toBe(false);
  });

  it('reaches a star made after the front has passed almost at once', () => {
    // Made as the front is at the edge, so it is long past wherever the star is.
    const late = madeLater(sky, SPREAD_TO + 5 * HOUR);
    const after = spreadOf(late, 7, life);
    const star = after.byId.get(late.length) as { at: number; made: number };
    expect(star.made).toBeCloseTo(SPREAD_TO + 5 * HOUR, 6);
    expect(star.at).toBeCloseTo(star.made + AMONG_THE_LIVING, 6);
    expect(isReached(after, late.length, star.made + AMONG_THE_LIVING - 1)).toBe(false);
    expect(isReached(after, late.length, star.made + AMONG_THE_LIVING)).toBe(true);
    // A short time, against the front's four days.
    expect(AMONG_THE_LIVING).toBeLessThanOrEqual(HOUR);

    // Made before the front got there, it waits for the front like any other.
    const early = madeLater(sky, SPREAD_FROM - 20 * HOUR);
    const before = spreadOf(early, 7, life);
    const waiting = before.byId.get(early.length) as { at: number; distance: number };
    expect(waiting.at).toBeCloseTo(SPREAD_FROM + ((SPREAD_TO - SPREAD_FROM) * waiting.distance) / before.reach, 6);
    expect(waiting.at).toBeGreaterThan(SPREAD_FROM - 20 * HOUR + AMONG_THE_LIVING);

    // Before First Life counts as First Life: a star never reached before it was made.
    expect(madeOnLifeClock({ releasedAt: BORN - DAY }, life)).toBe(0);
    expect(madeOnLifeClock({ releasedAt: Number.NaN }, life)).toBe(0);
  });

  it('never moves a star already there when another is made', () => {
    let s = sky;
    for (const [i, when] of [SPREAD_FROM - HOUR, SPREAD_FROM + 30 * HOUR, SPREAD_TO + HOUR].entries()) {
      const before = spreadOf(s, 7, life);
      s = madeLater(s, when, `Late ${i}`);
      const after = spreadOf(s, 7, life);
      for (const star of before.stars) expect(after.byId.get(star.id)).toEqual(star);
      expect(after.reach).toBe(before.reach);
    }
  });

  it('is the same every time, and the same however the time is split', () => {
    expect(spreadOf(sky, 7, life)).toEqual(spread);
    expect(spreadOf(sky, 7, life, galaxyOf(sky, 7))).toEqual(spread);
    expect(spreadOf(sky, 8, life)).not.toEqual(spread);

    const all = reachedBetween(spread, -1, SPREAD_TO + HOUR).map((star) => star.id);
    // Every star but life's own, each once, in the order it is reached.
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
    expect(all).not.toContain(life.star);
    expect(all).toEqual(spread.stars.slice(1).map((star) => star.id));

    let seed = 12345;
    const roll = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let trial = 0; trial < 5; trial++) {
      const said: number[] = [];
      let t = -1;
      while (t < SPREAD_TO + HOUR) {
        // Steps from a twentieth of a second to two days, as ticks and time away are.
        const step = trial === 0 ? 0.05 : Math.pow(10, -1.3 + roll() * 6.5);
        const next = t + step;
        said.push(...reachedBetween(spread, t, next).map((star) => star.id));
        t = next;
        if (trial === 0 && t > SPREAD_FROM + 60) break;
      }
      if (trial === 0) {
        expect(said).toEqual(reachedBetween(spread, -1, t).map((star) => star.id));
        continue;
      }
      expect(said).toEqual(all);
      expect(starsReached(spread, t)).toEqual(starsReached(spread, SPREAD_TO + HOUR));
    }
    expect(reachedBetween(spread, 10, 10)).toEqual([]);
    expect(reachedBetween(spread, 10, 5)).toEqual([]);
  });

  it('counts the places for the caption: Your Stars · 41 of 120', () => {
    const halfway = (SPREAD_FROM + SPREAD_TO) / 2;
    const count = starsReached(spread, halfway);
    expect(count.total).toBe(61);
    expect(count.reached).toBe(spread.stars.filter((star) => star.at <= halfway).length);
    expect(count.reached).toBeGreaterThan(1);
    expect(count.reached).toBeLessThan(61);
    expect(placesWords({ reached: 41, total: 120 })).toBe('41 of 120');
    expect(placesWords({ reached: 1200, total: 1500 })).toBe('1,200 of 1,500');
    expect(spreadNow(spread, halfway)).toEqual({ seconds: halfway, origin: life.star, front: spread.reach / 2, reach: spread.reach });
  });

  it('says the day life reached each star, counted from the day the save began', () => {
    expect(careerDay(STARTED, STARTED)).toBe(1);
    expect(careerDay(STARTED, STARTED + DAY - 1)).toBe(1);
    expect(careerDay(STARTED, STARTED + DAY)).toBe(2);
    expect(careerDay(STARTED, STARTED - DAY)).toBe(1);
    expect(careerDay(STARTED, Number.NaN)).toBe(1);

    const first = spread.stars[1] as { id: number; at: number };
    const day = careerDay(STARTED, BORN + first.at * 1000);
    // First Life on day 31, and the front sets out about eighteen days later.
    expect(day).toBeGreaterThanOrEqual(31 + 17);
    expect(day).toBeLessThanOrEqual(31 + 22);
    expect(reachedDayLine(spread, first.id, first.at, life, STARTED)).toBe(`Life reached it on day ${day}.`);
    expect(reachedDayLine(spread, first.id, first.at - 1, life, STARTED)).toBeNull();
    // Life's own star says its world is alive instead.
    expect(reachedDayLine(spread, life.star, SPREAD_TO, life, STARTED)).toBeNull();
    expect(reachedDayLine(spread, 999, SPREAD_TO, life, STARTED)).toBeNull();
  });

  it('says each star as it is reached: the first by its place, the rest by the day you made them', () => {
    const now = Date.UTC(2026, 11, 20, 12);
    expect(reachedLine(sky, 1, now)).toBe('Life has reached Morning, the first star you made.');
    const second = sky[1] as StarRecord;
    const made = new Date(second.releasedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
    expect(made).toMatch(/^\d{1,2} [A-Z][a-z]+$/);
    expect(reachedLine(sky, 2, now)).toBe(`Life has reached Star 2, made on ${made}.`);
    // Said in a year after the one it was made in, the year too.
    expect(reachedLine(sky, 2, Date.UTC(2027, 0, 4, 12))).toBe(`Life has reached Star 2, made on ${made} 2026.`);
    expect(reachedLine(sky, 999, now)).toBe('');
  });

  it("asks Fermi's question near the end of Your Stars, apart from the edge's own line", () => {
    expect(FERMI_LINE).toBe('It has looked for anyone else. So far, it has found nobody.');
    expect(EDGE_LINE).toBe('Nothing further can ever be reached.');
    expect(FERMI_AT).toBeGreaterThan(SPREAD_FROM + (SPREAD_TO - SPREAD_FROM) * 0.9);
    expect(SPREAD_TO - FERMI_AT).toBe(6 * HOUR);
    expect(fermiDue(FERMI_AT - 1)).toBe(false);
    expect(fermiDue(FERMI_AT)).toBe(true);
    expect(fermiDue(SPREAD_TO * 3)).toBe(true);
  });

  it('is worked out from a save, and kept until the sky changes', () => {
    const s = initialState(STARTED);
    expect(spreadIn(s)).toBeNull();
    expect(everyStarReachedIn(s)).toBe(false);
    expect(starsReachedIn(s)).toBeNull();
    expect(reachedDayLineIn(s, 1)).toBeNull();

    s.sky = sky;
    s.skySeed = 7;
    s.life = { ...life, beganAt: 500 };
    s.playTime = 500 + SPREAD_FROM + 10 * HOUR;
    const kept = spreadIn(s);
    expect(kept).toEqual(spread);
    expect(spreadIn(s)).toBe(kept);
    expect(starsReachedIn(s)).toEqual(starsReached(spread, SPREAD_FROM + 10 * HOUR));
    expect(everyStarReachedIn(s)).toBe(false);
    s.playTime = 500 + SPREAD_TO;
    expect(everyStarReachedIn(s)).toBe(true);
    expect(reachedDayLineIn(s, 1)).toMatch(/^Life reached it on day \d+\.$/);

    // A star made, and it is worked out again; the old ones keep their days.
    s.sky = madeLater(sky, SPREAD_TO + HOUR);
    const again = spreadIn(s);
    expect(again).not.toBe(kept);
    expect(again?.byId.get(1)).toEqual(kept?.byId.get(1));
    expect(everyStarReachedIn(s)).toBe(false);
    s.playTime = 500 + SPREAD_TO + HOUR + AMONG_THE_LIVING;
    expect(everyStarReachedIn(s)).toBe(true);
  });
});
