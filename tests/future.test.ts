import { describe, expect, it } from 'vitest';
import type { Ambience, SkyVoice } from '../src/audio/ambience';
import type { StarRecord } from '../src/sim/sky';
import {
  BACK,
  CHIRP,
  CHIRP_DECADES,
  CLASS_SUNS,
  DARK,
  ENDINGS_FROM,
  ENDINGS_TO,
  ENDING_GAP,
  FLASH,
  RETURN_FIRST_GAP,
  RETURN_LEAST_GAP,
  RETURN_SHRINK,
  SPEED_UP,
  STARS_END,
  TURN_SECONDS,
  captionAt,
  dayOf,
  eventsBetween,
  futureOf,
  holeAt,
  holeLifetimeOf,
  lifetimeOf,
  playCue,
  powerOfTen,
  skyDimAt,
  spaceOut,
  sunsOf,
  timeOfDecade,
  trailAt,
  turnAt,
  turnRateAt,
  yearsAt,
  yearsInWords,
  type FutureEvent,
  type FutureLife,
  type FutureShow,
  type FutureSound,
} from '../src/sim/future';

/**
 * The far future is a schedule worked out once from the sky, so all of it can be checked here:
 * the order physics gives, the words, the cues the sound plays, and the shape of the Return.
 */

const CLASS_IDS = ['redDwarf', 'orangeDwarf', 'yellowDwarf', 'whiteStar', 'blueWhiteStar', 'blueGiant', 'blueSupergiant'] as const;
/** Orders of magnitude past ignition at which each class ends, M to O, as the ladder has them. */
const CLASS_END_ORDERS = [2, 4.3, 7, 10, 13.52, 17.52, 22.52];

/** Noon UTC, so the day is the same in any time zone the tests run in. */
const DAY = (d: number) => Date.UTC(2026, 10, d, 12);

function star(id: number, classIndex: number, options: Partial<StarRecord> = {}): StarRecord {
  return {
    id,
    name: `Star ${id}`,
    stage: CLASS_IDS[classIndex] ?? 'yellowDwarf',
    orders: CLASS_END_ORDERS[classIndex] ?? 7,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: DAY(1 + (id % 28)),
    cloud: `Star ${id} Veil`,
    hue: 214,
    trait: 'quiet',
    x: 0.08 + 0.84 * ((id * 0.618034) % 1),
    y: 0.08 + 0.84 * ((id * 0.381966 + 0.2) % 1),
    ...options,
  };
}

/** A sky as a career leaves one: a Sun first, every class, and a red dwarf let go as soon as it lit. */
function career(count = 50): StarRecord[] {
  const classes = [2, 0, 1, 2, 3, 0, 4, 5, 6, 6, 1, 2, 5, 6, 0, 3];
  return Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    if (id === 1) return star(id, 2, { name: 'Morning' });
    if (id === 7) return star(id, 0, { name: 'Linnet', completed: false, orders: 0.05, releasedAt: DAY(3) });
    return star(id, classes[i % classes.length] ?? 2);
  });
}

const ends = (show: FutureShow) => show.events.filter((e): e is Extract<FutureEvent, { kind: 'starEnds' }> => e.kind === 'starEnds');
const eras = (show: FutureShow) => show.events.filter((e): e is Extract<FutureEvent, { kind: 'era' }> => e.kind === 'era');
const returns = (show: FutureShow) => show.events.filter((e): e is Extract<FutureEvent, { kind: 'return' }> => e.kind === 'return');
const cues = (show: FutureShow) => show.events.filter((e): e is Extract<FutureEvent, { kind: 'sound' }> => e.kind === 'sound');
const era = (show: FutureShow, id: string) => eras(show).find((e) => e.id === id);

describe('let time pass', () => {
  it('runs in order: the speed-up, the stars, the hole, a flash, the dark, and the Return', () => {
    const show = futureOf(career(), { suns: 4.3e6, star: 9 });
    const times = show.events.map((e) => e.t);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(show.events[0]).toMatchObject({ kind: 'sound', t: 0, cue: 'skyChord' });

    for (const e of ends(show)) {
      expect(e.t).toBeGreaterThanOrEqual(SPEED_UP);
      expect(e.t).toBeLessThanOrEqual(STARS_END);
    }
    const evaporate = cues(show).find((e) => e.cue === 'evaporate');
    expect(evaporate).toMatchObject({ t: STARS_END + 10, seconds: CHIRP });
    const flash = show.events.find((e) => e.kind === 'flash');
    expect(flash?.t).toBeCloseTo((evaporate?.t ?? 0) + CHIRP, 9);
    const dark = show.events.find((e) => e.kind === 'dark');
    expect(dark).toMatchObject({ t: (flash?.t ?? 0) + FLASH, seconds: DARK });
    expect(era(show, 'now')?.t).toBeCloseTo((dark?.t ?? 0) + DARK, 9);
    expect(returns(show)[0]?.t).toBeGreaterThan(era(show, 'now')?.t ?? Infinity);

    const back = show.events.find((e) => e.kind === 'back');
    expect(back?.t).toBeGreaterThan(returns(show).at(-1)?.t ?? Infinity);
    expect(cues(show).at(-1)).toMatchObject({ cue: 'endFuture', t: back?.t });
    expect(show.duration).toBeCloseTo((back?.t ?? 0) + BACK, 9);
    expect(Math.max(...times)).toBeLessThanOrEqual(show.duration);
  });

  it('lasts about two and a half minutes', () => {
    const show = futureOf(career(50), { suns: 1e7 });
    expect(show.duration).toBeGreaterThan(140);
    expect(show.duration).toBeLessThan(160);
  });

  it('ends each star when its mass says, ten seconds to the order of magnitude', () => {
    expect(lifetimeOf(1)).toBeCloseTo(10, 9);
    // A star that filled its class weighs what a typical one of the class does.
    CLASS_IDS.forEach((_, c) => {
      const alone = futureOf([star(1, c)], null);
      const years = 10 - 2.5 * Math.log10(CLASS_SUNS[c] ?? 1);
      expect(sunsOf(star(1, c))).toBeCloseTo(CLASS_SUNS[c] ?? 1, 9);
      expect(alone.stars[0]?.years).toBeCloseTo(years, 9);
      // Alone, it is exactly on time.
      expect(alone.stars[0]?.end).toBeCloseTo(SPEED_UP + 10 * (years - 6), 9);
    });
    // The Sun: ten billion years, fifty seconds in.
    expect(futureOf([star(1, 2)], null).stars[0]?.end).toBeCloseTo(50, 9);
    expect(timeOfDecade(15)).toBe(STARS_END);
  });

  it('weighs a star stopped short as lighter, down to the lightest a star can be', () => {
    // A red dwarf let go the moment it lit is as light as a star gets: about six trillion years.
    const lightest = sunsOf(star(1, 0, { completed: false, orders: 0 }));
    expect(lightest).toBeCloseTo(0.08, 9);
    expect(lifetimeOf(lightest)).toBeCloseTo(12.74, 2);
    // An orange dwarf just past the line weighs what a full red dwarf does.
    expect(sunsOf(star(1, 1, { completed: false, orders: 2 }))).toBeCloseTo(CLASS_SUNS[0], 6);
    // Halfway through a class is halfway in orders of magnitude of suns.
    // (A Sun's class runs from 2e4 times the mass at ignition to 1e7 times it.)
    expect(sunsOf(star(1, 2, { completed: false, orders: (Math.log10(2e4) + 7) / 2 }))).toBeCloseTo(Math.sqrt(0.7 * 1), 9);
    // Nothing under eight suns ends as a supernova, so the stars that do stay at least that heavy.
    expect(sunsOf(star(1, 5, { completed: false, orders: 13.6 }))).toBeCloseTo(8, 9);
    expect(sunsOf(star(1, 6, { completed: false, orders: Math.log10(2e32 / 6e14) }))).toBeCloseTo(8, 9);
  });

  it('sends the heaviest first, and your lightest red dwarf last', () => {
    const sky = [
      star(1, 2, { name: 'Morning' }),
      star(2, 0, { name: 'Sedge' }),
      star(3, 0, { name: 'Linnet', completed: false, orders: 0.4 }),
      star(4, 6, { name: 'Heron' }),
      star(5, 3),
      star(6, 0, { name: 'Wren', completed: false, orders: 1.2 }),
      star(7, 5),
      star(8, 1),
      star(9, 4),
    ];
    const show = futureOf(sky, { suns: 10 });
    const order = ends(show).map((e) => sky[e.index]);
    // By class, hottest first.
    const classes = order.map((s) => CLASS_IDS.indexOf(s?.stage as (typeof CLASS_IDS)[number]));
    expect(classes).toEqual([...classes].sort((a, b) => b - a));
    // Among the red dwarfs, the one stopped shortest is the last light of your sky.
    expect(order.slice(-3).map((s) => s?.name)).toEqual(['Sedge', 'Wren', 'Linnet']);
    const last = ends(show).filter((e) => e.last);
    expect(last).toHaveLength(1);
    expect(last[0]?.name).toBe('Linnet');
    expect(show.times.lastStar).toBe(last[0]?.t);
  });

  it('keeps stars that end together far enough apart to name, in the order they were made', () => {
    // Twenty blue supergiants that each filled their cloud weigh exactly the same.
    const sky = Array.from({ length: 20 }, (_, i) => star(20 - i, 6));
    const show = futureOf(sky, null);
    const e = ends(show);
    expect(e.map((x) => x.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (let i = 1; i < e.length; i++) expect((e[i]?.t ?? 0) - (e[i - 1]?.t ?? 0)).toBeGreaterThanOrEqual(ENDING_GAP - 1e-9);
    // Not before the rings have formed.
    expect(e[0]?.t).toBeGreaterThanOrEqual(ENDINGS_FROM - 1e-9);

    // However many there are, they all go between the rings forming and the white dwarfs going cold.
    const huge = futureOf(career(400), null);
    const t = ends(huge).map((x) => x.t);
    expect(Math.min(...t)).toBeGreaterThanOrEqual(ENDINGS_FROM - 1e-9);
    expect(Math.max(...t)).toBeLessThanOrEqual(ENDINGS_TO + 1e-9);
    for (let i = 1; i < t.length; i++) expect((t[i] ?? 0) - (t[i - 1] ?? 0)).toBeGreaterThan((ENDINGS_TO - ENDINGS_FROM) / 400 - 1e-9);
  });

  it('moves an ending no further than it must', () => {
    expect(spaceOut([20, 40, 60], 1, 10, 90)).toEqual([20, 40, 60]);
    // Two at once part evenly about where they were.
    const two = spaceOut([30, 30], 1, 10, 90);
    expect(two[0]).toBeCloseTo(29.5, 9);
    expect(two[1]).toBeCloseTo(30.5, 9);
    // Against the start, they wait for it.
    expect(spaceOut([5, 5, 5], 1, 10, 90)).toEqual([10, 11, 12]);
    expect(spaceOut([], 1, 10, 90)).toEqual([]);
  });

  it('lets each star go the way its class does', () => {
    const sky = CLASS_IDS.map((_, c) => star(c + 1, c));
    const how = Object.fromEntries(ends(futureOf(sky, null)).map((e) => [sky[e.index]?.stage, e.how]));
    expect(how).toEqual({
      redDwarf: 'blue-dwarf',
      orangeDwarf: 'white-dwarf',
      yellowDwarf: 'white-dwarf',
      whiteStar: 'white-dwarf',
      blueWhiteStar: 'white-dwarf',
      blueGiant: 'supernova',
      blueSupergiant: 'supernova',
    });
  });

  it('names each star once, with the day it was made, as its voice leaves the chord', () => {
    const sky = career(30);
    const show = futureOf(sky, { suns: 5 });
    const e = ends(show);
    expect(e).toHaveLength(30);
    expect(new Set(e.map((x) => x.index)).size).toBe(30);
    const linnet = e.find((x) => x.name === 'Linnet');
    expect(linnet?.made).toBe(dayOf(DAY(3)));
    expect(linnet?.line).toBe(`A red dwarf, made on ${dayOf(DAY(3))}. It burned for about five trillion years.`);
    expect(e.find((x) => x.name === 'Morning')?.line).toMatch(/^A yellow dwarf, made on .+\. It burned for about ten billion years\.$/);
    for (const x of e) {
      const leaves = cues(show).find((c) => c.cue === 'voiceLeaves' && c.index === x.index);
      expect(leaves?.t).toBe(x.t);
    }
    // The caption names the last of them.
    expect(show.captions.find((c) => c.eyebrow === 'The last of your stars')?.title).toBe('Linnet');
  });

  it('says the eras in order, and says what is a model', () => {
    const show = futureOf(career(), { suns: 10 });
    expect(eras(show).map((e) => e.title)).toEqual([
      'Time runs slow',
      'Ten million years from now',
      'Ten billion years',
      'Ten trillion years',
      'A thousand trillion years',
      '10⁴⁰ years',
      'Your black hole',
      'None of this has happened yet',
    ]);
    expect(era(show, 'red')?.body).toContain('models say');
    expect(era(show, 'red')?.body).toMatch(/^One red dwarf is the last star you have burning\./);
    expect(era(show, 'dark')?.body).toContain('Nothing in your sky gives light.');
    expect(era(show, 'protons')?.body).toMatch(/^If protons decay \(no one has seen one do it\)/);
    expect(era(show, 'now')?.body).toBe('The universe is not yet fourteen billion years old. Not one red dwarf has gone out.');
    // Each era a little before its round number, never after: the words come first.
    expect(era(show, 'blue')?.t).toBeLessThanOrEqual(timeOfDecade(7));
    expect(era(show, 'suns')?.t).toBeLessThanOrEqual(timeOfDecade(10));
    expect(era(show, 'red')?.t).toBeLessThanOrEqual(timeOfDecade(13));
    expect(era(show, 'dark')?.t).toBe(timeOfDecade(15));
  });

  it('only says what is true of this sky', () => {
    const blue = futureOf([star(1, 6), star(2, 5)], null);
    expect(era(blue, 'blue')?.body).toBe('The heaviest burn fastest. Your blue stars go first.');
    expect(era(blue, 'suns')?.body).toContain('You made none like the Sun');
    expect(era(blue, 'red')?.body).toContain('You made none.');
    expect(era(blue, 'dark')?.body).toBe('Nothing in your sky gives light.');

    // Red dwarfs that filled their clouds are gone before ten trillion years.
    const red = futureOf([star(1, 0), star(2, 0), star(3, 2)], null);
    expect(era(red, 'blue')?.body).toContain('You made none so heavy');
    expect(era(red, 'red')?.body).toMatch(/^Your red dwarfs were the last stars to burn\./);
    const light = futureOf([star(1, 0, { completed: false, orders: 0 }), star(2, 0, { completed: false, orders: 0.2 })], null);
    expect(era(light, 'red')?.body).toMatch(/^Your red dwarfs are the last stars burning\./);
  });

  it('compresses the hole into the last part, and lets it go as a chirp', () => {
    expect(holeLifetimeOf(10)).toBeCloseTo(Math.log10(2e70), 9);
    expect(holeLifetimeOf(4.3e6)).toBeCloseTo(Math.log10(2e67 * 4.3e6 ** 3), 9);
    for (const suns of [2.3, 60, 4.3e6, 5e10]) {
      const show = futureOf(career(), { suns, star: 9 });
      const hole = show.hole;
      expect(hole).not.toBeNull();
      if (!hole) continue;
      expect(hole.to - hole.from).toBe(CHIRP);
      // Ten to the forty years is said before the hole's last light, and the years keep pace.
      expect(show.times.protons).toBeGreaterThan(STARS_END);
      expect(show.times.protons).toBeLessThan(hole.from - 4);
      expect(yearsAt(show, show.times.protons)).toBeCloseTo(40, 9);
      expect(yearsAt(show, hole.from)).toBeCloseTo(hole.years, 9);
      const last = era(show, 'lastLight');
      expect(last?.t).toBe(hole.from);
      expect(last?.title).toBe('Star 9');
      expect(last?.body).toContain(`${powerOfTen(hole.years)} years from now`);
      // It shrinks as it heats: its mass goes as the cube root of the life it has left.
      expect(holeAt(show, hole.from - 1)).toEqual({ shown: 1, size: 1, heat: 0 });
      const end = holeAt(show, hole.to - 1e-6);
      expect(end.size).toBeCloseTo(Math.pow(10, -CHIRP_DECADES / 3), 4);
      expect(end.heat).toBeCloseTo(1, 4);
      expect(holeAt(show, hole.to + 1).shown).toBe(0);
      expect(holeAt(show, show.duration).shown).toBe(1);
    }
    // Without a star to name it after, it is your black hole.
    expect(era(futureOf(career(), { suns: 10 }), 'lastLight')?.title).toBe('Your black hole');
  });

  it('without a hole, has no evaporation: the last of your stars is the last light', () => {
    const show = futureOf(career(), null);
    expect(show.hole).toBeNull();
    expect(cues(show).some((c) => c.cue === 'evaporate')).toBe(false);
    expect(show.events.some((e) => e.kind === 'flash')).toBe(false);
    expect(era(show, 'lastLight')).toBeUndefined();
    expect(era(show, 'protons')?.body).toContain('Nothing you made is left.');
    expect(show.times.flash).toBeNull();
    // The dark, the present and the Return come all the same.
    expect(show.events.some((e) => e.kind === 'dark')).toBe(true);
    expect(returns(show)).toHaveLength(50);
    expect(holeAt(show, 50).shown).toBe(0);
    expect(show.duration).toBeLessThan(futureOf(career(), { suns: 10 }).duration);
  });

  it('brings your stars back in the order you made them, faster and faster', () => {
    const sky = career(50).reverse();
    const show = futureOf(sky, { suns: 10 });
    const r = returns(show);
    expect(r.map((x) => x.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(r[0]?.name).toBe('Morning');
    expect(r.map((x) => x.step)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    // The gaps shrink by 0.85 from 1.2 s, down to 0.08 s, and stay there.
    let gap = RETURN_FIRST_GAP;
    for (let i = 1; i < r.length; i++) {
      expect((r[i]?.t ?? 0) - (r[i - 1]?.t ?? 0)).toBeCloseTo(gap, 9);
      gap = Math.max(RETURN_LEAST_GAP, gap * RETURN_SHRINK);
    }
    expect(gap).toBe(RETURN_LEAST_GAP);
    // Fifty stars in about ten seconds.
    const span = (r.at(-1)?.t ?? 0) - (r[0]?.t ?? 0);
    expect(span).toBeGreaterThan(9);
    expect(span).toBeLessThan(11);
    // Each glint a step higher.
    const glints = cues(show).filter((c) => c.cue === 'returnGlint');
    expect(glints.map((c) => (c.cue === 'returnGlint' ? c.step : -1))).toEqual(r.map((x) => x.step));
    expect(glints.map((c) => c.t)).toEqual(r.map((x) => x.t));
    // The stars' own records agree.
    for (const x of r) expect(show.stars[x.index]).toMatchObject({ back: x.t, step: x.step, id: x.id });
  });

  it('cues the sound by the ambience methods themselves', () => {
    const sky = career(12);
    const show = futureOf(sky, { suns: 10 });
    // The ambience can play every cue as it is.
    const ambience: FutureSound = {} as Pick<Ambience, 'skyChord' | 'voiceLeaves' | 'evaporate' | 'returnGlint' | 'endFuture'>;
    const voices: SkyVoice[] = show.voices;
    void ambience;
    expect(voices).toHaveLength(12);
    expect(voices.map((v) => v.classIndex)).toEqual(show.stars.map((s) => s.classIndex));
    for (const v of voices) {
      expect(v.pan).toBeGreaterThanOrEqual(-1);
      expect(v.pan).toBeLessThanOrEqual(1);
    }

    const heard: string[] = [];
    const recorder: FutureSound = {
      skyChord: (v) => heard.push(`skyChord ${v.length}`),
      voiceLeaves: (index) => heard.push(`voiceLeaves ${index}`),
      evaporate: (seconds) => heard.push(`evaporate ${seconds}`),
      returnGlint: (step) => heard.push(`returnGlint ${step}`),
      endFuture: () => heard.push('endFuture'),
    };
    for (const e of show.events) if (e.kind === 'sound') playCue(e, recorder);
    expect(heard[0]).toBe('skyChord 12');
    expect(heard.filter((h) => h.startsWith('voiceLeaves'))).toHaveLength(12);
    expect(heard.filter((h) => h === `evaporate ${CHIRP}`)).toHaveLength(1);
    expect(heard.filter((h) => h.startsWith('returnGlint'))).toEqual(Array.from({ length: 12 }, (_, i) => `returnGlint ${i}`));
    expect(heard.at(-1)).toBe('endFuture');
    // Every voice has left before the hole evaporates, which takes whatever is left with it.
    expect(heard.indexOf(`evaporate ${CHIRP}`)).toBeGreaterThan(heard.lastIndexOf('voiceLeaves ' + (ends(show).at(-1)?.index ?? 0)));
  });

  it('hands each event over once, however the frames fall', () => {
    const show = futureOf(career(40), { suns: 10 });
    let seen = 0;
    let last = -1;
    let state = 7;
    for (let t = 0; last < show.duration + 1; ) {
      seen += eventsBetween(show, last, t).length;
      last = t;
      state = (state * 1664525 + 1013904223) >>> 0;
      t += 0.004 + (state / 4294967296) * 0.25;
    }
    expect(seen).toBe(show.events.length);
    expect(eventsBetween(show, -1, 0).some((e) => e.kind === 'sound' && e.cue === 'skyChord')).toBe(true);
  });

  it('gives the caption one line at a time, each long enough to read', () => {
    const show = futureOf(career(), { suns: 10, star: 9 });
    const c = show.captions;
    for (let i = 0; i < c.length; i++) {
      const line = c[i];
      if (!line) continue;
      expect(line.to).toBeGreaterThan(line.from);
      const next = c[i + 1];
      if (next) {
        expect(next.from).toBeGreaterThanOrEqual(line.to - 1e-9);
        expect(line.to - line.from).toBeGreaterThanOrEqual(3.6 - 1e-9);
      }
    }
    expect(captionAt(show, 0.2)).toBeNull();
    expect(captionAt(show, 3)?.title).toBe('Time runs slow');
    expect(captionAt(show, 3)?.alpha).toBe(1);
  });

  it('turns the sky faster and faster until your stars are rings', () => {
    expect(turnRateAt(0)).toBeCloseTo((Math.PI * 2) / TURN_SECONDS, 12);
    expect(turnRateAt(SPEED_UP)).toBeCloseTo((Math.PI * 2) / 6, 9);
    expect(turnRateAt(30)).toBeCloseTo((Math.PI * 2) / 3, 9);
    // The turn is the integral of its rate.
    for (const t of [1, 5, 9.5, 11, 20]) {
      const dt = 1e-4;
      expect((turnAt(t + dt) - turnAt(t - dt)) / (2 * dt)).toBeCloseTo(turnRateAt(t), 3);
    }
    expect(trailAt(0)).toBe(0);
    expect(trailAt(5)).toBeLessThan(0.05);
    expect(trailAt(15)).toBeCloseTo(Math.PI * 2, 9);
  });

  it('dims the rest of the sky for the show and brings it back with the present', () => {
    const show = futureOf(career(), { suns: 10 });
    expect(skyDimAt(show, 0)).toBe(0);
    expect(skyDimAt(show, SPEED_UP)).toBe(1);
    expect(skyDimAt(show, show.times.back)).toBe(1);
    expect(skyDimAt(show, show.duration)).toBe(0);
  });

  it('is the same future every time, and changes nothing it is given', () => {
    const sky = career(25).map((s) => Object.freeze({ ...s }));
    const hole = Object.freeze({ suns: 4.3e6, star: 9 });
    const a = futureOf(sky, hole);
    const b = futureOf(sky, hole);
    expect(a).toEqual(b);
  });

  it('plays an empty sky', () => {
    const show = futureOf([], { suns: 10 });
    expect(ends(show)).toHaveLength(0);
    expect(returns(show)).toHaveLength(0);
    expect(show.times.lastStar).toBeNull();
    expect(cues(show).map((c) => c.cue)).toEqual(['skyChord', 'evaporate', 'endFuture']);
    expect(show.duration).toBeGreaterThan(show.times.now);
    expect(futureOf([], null).events.some((e) => e.kind === 'dark')).toBe(true);
  });

  it('says years in words, to one figure', () => {
    expect(yearsInWords(lifetimeOf(30))).toBe('two million years');
    expect(yearsInWords(lifetimeOf(8))).toBe('sixty million years');
    expect(yearsInWords(6)).toBe('a million years');
    expect(yearsInWords(10)).toBe('ten billion years');
    expect(yearsInWords(lifetimeOf(0.2))).toBe('six hundred billion years');
    expect(yearsInWords(lifetimeOf(0.08))).toBe('six trillion years');
    expect(yearsInWords(lifetimeOf(0.085))).toBe('five trillion years');
    expect(yearsInWords(15)).toBe('a thousand trillion years');
    expect(powerOfTen(68.4)).toBe('10⁶⁸');
    expect(powerOfTen(40)).toBe('10⁴⁰');
  });
});

describe('let time pass, with life', () => {
  /** A sky with life in it: its world's star a Sun (id 1), and life reached out to some of the rest. */
  const sky = career(30);
  const hole = { suns: 4.3e6, star: 9 };
  const without = futureOf(sky, hole);
  const reached = (ids: number[], from?: FutureLife['from']): FutureLife => ({ star: 1, living: new Set(ids), ...(from ? { from } : {}) });
  const captions = (show: FutureShow, eyebrow: string) => show.captions.filter((c) => c.eyebrow === eyebrow);

  it('changes nothing without it: no flags, no part of its own, and every time the same', () => {
    expect(without.life).toBeUndefined();
    expect(futureOf(sky, hole, null)).toEqual(without);
    expect(without.stars.some((s) => s.living || s.home)).toBe(false);
    expect(ends(without).some((e) => e.living || e.home || e.lastLiving)).toBe(false);
    expect(without.captions.some((c) => /life/i.test(c.body))).toBe(false);
  });

  it('keeps the show its length and pacing: only the words and the flags are new', () => {
    const show = futureOf(sky, hole, reached([3, 6, 7, 14]));
    expect(show.duration).toBe(without.duration);
    expect(show.times).toEqual(without.times);
    expect(show.events.map((e) => [e.kind, e.t])).toEqual(without.events.map((e) => [e.kind, e.t]));
    expect(show.stars.map((s) => [s.end, s.back])).toEqual(without.stars.map((s) => [s.end, s.back]));
  });

  it('opens from its world in words of its own, and from the hole in the hole\'s', () => {
    const fromWorld = futureOf(sky, hole, reached([3]));
    expect(era(fromWorld, 'edge')).toMatchObject({ eyebrow: 'From its world', title: 'Time runs on' });
    expect(era(fromWorld, 'edge')?.body).not.toMatch(/edge|slow|outside/i);
    expect(fromWorld.life?.from).toBe('world');
    const fromHole = futureOf(sky, hole, reached([3], 'hole'));
    expect(era(fromHole, 'edge')).toEqual(era(without, 'edge'));
    expect(fromHole.life?.from).toBe('hole');
  });

  it('marks the stars with life round them, the one it began round, and the last of them', () => {
    const show = futureOf(sky, hole, reached([3, 6, 7, 999]));
    expect(show.stars.filter((s) => s.living).map((s) => s.id).sort((a, b) => a - b)).toEqual([1, 3, 6, 7]);
    expect(show.stars.filter((s) => s.home).map((s) => s.id)).toEqual([1]);
    const living = ends(show).filter((e) => e.living);
    const last = living[living.length - 1];
    expect(ends(show).filter((e) => e.lastLiving)).toEqual([last]);
    // Linnet, the red dwarf let go as soon as it lit, is the lightest star there is, and the last.
    expect(last?.name).toBe('Linnet');
    expect(show.life).toEqual({ from: 'world', home: ends(show).find((e) => e.home)?.t, last: last?.t, hole: 8 });
  });

  it("says its world is dark when its star goes out, and that life had already left it", () => {
    const show = futureOf(sky, hole, reached([3, 6, 7]));
    const home = show.stars.find((s) => s.home);
    const [line] = captions(show, 'Where life began');
    expect(line?.title).toBe('Morning');
    expect(line?.body).toBe('A yellow dwarf, made on 2 Nov 2026. It burned for about ten billion years. Its world is dark. Life had already left.');
    // Said as it goes, or as soon after as the line before it has been read.
    expect(line?.from).toBeGreaterThanOrEqual(home?.end ?? 0);
    expect(line?.from).toBeLessThan((home?.end ?? 0) + 3.6);
    expect(captionAt(show, (line?.from ?? 0) + 1)?.title).toBe('Morning');
  });

  it('says when the last star with life round it goes out, as the last of your stars when it is', () => {
    // Linnet is the last of your stars: life's line joins its caption, and there is no other.
    const last = futureOf(sky, hole, reached([3, 7]));
    expect(captions(last, 'The last star with life')).toEqual([]);
    expect(captions(last, 'The last of your stars')[0]?.body).toMatch(/^A red dwarf, made on 3 Nov 2026\. .* Life lasted as long as it did\.$/);

    // Without Linnet, the last with life round it goes before the last of your stars, under its own line.
    const show = futureOf(sky, hole, reached([3, 6]));
    const star = show.stars.find((s) => s.id === 6);
    const [line] = captions(show, 'The last star with life');
    expect(line?.title).toBe(star?.name);
    expect(line?.body).toMatch(/It burned for about .*\. Life lasted as long as it did\.$/);
    expect(line?.from).toBeGreaterThanOrEqual(star?.end ?? 0);
    expect(captions(show, 'The last of your stars')[0]?.body).not.toMatch(/life/i);
  });

  it('says nothing it does not know: life that never left its star, or a sky without its star', () => {
    // Its star alone: dark, and no word of leaving.
    const alone = futureOf(sky, hole, reached([]));
    expect(captions(alone, 'Where life began')[0]?.body).toMatch(/Its world is dark\.$/);
    expect(captions(alone, 'The last star with life')).toEqual([]);
    // Its star the last of your stars, and the only one with life.
    const solo = [star(1, 0, { name: 'Ember' }), star(2, 2), star(3, 4)];
    const one = futureOf(solo, null, { star: 1, living: new Set() });
    expect(captions(one, 'The last of your stars')[0]?.body).toMatch(/Life began round it\.$/);
    expect(captions(one, 'Where life began')).toEqual([]);
    // And with others alive before it: it lasted as long as it did.
    const many = futureOf(solo, null, { star: 1, living: new Set([2, 3]) });
    expect(captions(many, 'The last of your stars')[0]?.body).toMatch(/Life began round it, and lasted as long as it did\.$/);
    // Its star not in the sky the show is made from: no line about it at all.
    const missing = futureOf(sky.slice(1), hole, reached([3, 7]));
    expect(missing.life?.home).toBeNull();
    expect(captions(missing, 'Where life began')).toEqual([]);
  });
});
