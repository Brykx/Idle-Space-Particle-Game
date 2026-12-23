import { describe, expect, it } from 'vitest';
import { D } from '../src/sim/numbers';
import { SAVE_VERSION, initialState, type GameState } from '../src/sim/state';
import { tick } from '../src/sim/economy';
import { applyOffline } from '../src/sim/offline';
import { chooseCloud, offersFor, release, type StarRecord } from '../src/sim/sky';
import { firstCloud, type Cloud } from '../src/sim/clouds';
import { stageAt, stageIndexById } from '../src/sim/stages';
import { deserialize, serialize } from '../src/sim/save';
import {
  FEEDING_HOURS,
  FIRST_FEEDING_HOURS,
  HOLE_CLASSES,
  HOLE_LIMIT,
  NEUTRON_HOURS,
  NEUTRON_STAR,
  REMNANT_GAIN,
  TOV_LIMIT,
  chooseFeeding,
  classFraction,
  closeFeeding,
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
} from '../src/sim/hole';

const NOW = 1_700_000_000_000;
const HOUR = 3600;

/** A star already in the sky, let go as the given class. */
function star(id: number, stage: string, name = `Star ${id}`): StarRecord {
  return {
    id,
    name,
    stage,
    orders: 3,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: NOW - id * 86_400_000,
    cloud: `${name} Cloud`,
    hue: 214,
    trait: 'quiet',
    x: 0.3,
    y: 0.4,
  };
}

/** Between stars, with a sky. */
function between(sky: StarRecord[]): GameState {
  const s = initialState(NOW);
  s.cloud = null;
  s.sky = sky;
  return s;
}

/** Feed a neutron star from the sky to the limit and let it fall: a hole of 2.3 suns, still feeding. */
function withHole(): GameState {
  const s = between([star(1, 'blueGiant', 'Heron')]);
  expect(chooseFeeding(s, 0)).toBe(true);
  tick(s, NEUTRON_HOURS * HOUR + 60);
  expect(letItFall(s, NOW)).toBe(true);
  return s;
}

describe('the ladder', () => {
  it('climbs in real suns from the TOV limit to the end of what a disc can feed', () => {
    expect(HOLE_CLASSES[0]?.from).toBe(TOV_LIMIT);
    for (let i = 1; i < HOLE_CLASSES.length; i++) {
      expect(HOLE_CLASSES[i]!.from).toBeGreaterThan(HOLE_CLASSES[i - 1]!.from);
    }
    expect(HOLE_CLASSES.at(-1)!.from).toBeLessThan(HOLE_LIMIT);
    expect(holeClassFor(NEUTRON_STAR)).toBe(-1);
    expect(holeClassFor(TOV_LIMIT)).toBe(0);
    expect(holeClassFor(4.3e6)).toBe(HOLE_CLASSES.findIndex((c) => c.id === 'supermassiveHole'));
    expect(holeClassFor(HOLE_LIMIT)).toBe(HOLE_CLASSES.length - 1);
    expect(classFraction(TOV_LIMIT)).toBeCloseTo(0, 9);
    expect(classFraction(Math.sqrt(TOV_LIMIT * 10))).toBeCloseTo(0.5, 6);
  });

  it('takes longer to climb each class, but never more than two and a half times the last', () => {
    for (let i = 1; i < HOLE_CLASSES.length - 1; i++) {
      const ratio = HOLE_CLASSES[i]!.hours / HOLE_CLASSES[i - 1]!.hours;
      expect(ratio).toBeLessThanOrEqual(2.5);
    }
  });
});

describe('growth', () => {
  it('is exact however the time is split', () => {
    const total = 200 * HOUR;
    const whole = grow(TOV_LIMIT, total, false).suns;
    let suns = TOV_LIMIT;
    let left = total;
    // Uneven pieces, crossing several classes.
    for (const piece of [17, 3600, 1, 86_399, 250_000, 5]) {
      const step = Math.min(left, piece);
      suns = grow(suns, step, false).suns;
      left -= step;
    }
    suns = grow(suns, left, false).suns;
    expect(Math.log10(suns)).toBeCloseTo(Math.log10(whole), 9);
  });

  it('takes a neutron star to the limit in half an hour, and holds it there', () => {
    const at = grow(NEUTRON_STAR, NEUTRON_HOURS * HOUR, true);
    expect(at.suns).toBeCloseTo(TOV_LIMIT, 9);
    const later = grow(NEUTRON_STAR, 10 * HOUR, true);
    expect(later.held).toBe(true);
    expect(later.suns).toBe(TOV_LIMIT);
    expect(later.seconds).toBeCloseTo(NEUTRON_HOURS * HOUR, 6);
  });

  it('stops at the limit, and agrees with the time it says a climb takes', () => {
    expect(grow(1e10, 1e9, false).suns).toBe(HOLE_LIMIT);
    for (const [from, to] of [
      [TOV_LIMIT, 10],
      [3, 4.3e6],
      [NEUTRON_STAR, 1e9],
    ] as const) {
      const seconds = secondsToReach(from, to);
      expect(Math.log10(grow(from, seconds, false).suns)).toBeCloseTo(Math.log10(to), 9);
    }
    const hours = HOLE_CLASSES.reduce((sum, c) => sum + c.hours, 0);
    expect(secondsToReach(TOV_LIMIT, HOLE_LIMIT) / HOUR).toBeCloseTo(hours, 6);
  });
});

describe('First Dark', () => {
  it('is offered once your sky holds a neutron star, and not before', () => {
    expect(feedingOffers(between([star(1, 'yellowDwarf'), star(2, 'whiteStar')]))).toEqual([]);
    const s = between([star(1, 'yellowDwarf'), star(2, 'blueGiant', 'Heron'), star(3, 'blueSupergiant')]);
    expect(firstNeutronStar(s.sky)?.name).toBe('Heron');
    const offers = feedingOffers(s);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ kind: 'companion', star: 2, hours: FIRST_FEEDING_HOURS, reaches: 'Black Hole' });
    expect(offers[0]!.name).toContain('Heron');
  });

  it('feeds the neutron star to the limit, waits there for you, and becomes a hole when let fall', () => {
    const s = between([star(1, 'blueGiant', 'Heron')]);
    chooseFeeding(s, 0);
    expect(isFeeding(s)).toBe(true);
    tick(s, 10 * 60);
    expect(holeSuns(s)).toBeGreaterThan(NEUTRON_STAR);
    expect(holeSuns(s)).toBeLessThan(TOV_LIMIT);
    expect(letItFall(s, NOW)).toBe(false);

    // A day away: it waits at the limit, and nothing is fed while it waits.
    applyOffline(s, s.lastSeen + 24 * 3600_000);
    expect(isHeld(s)).toBe(true);
    expect(holeSuns(s)).toBe(TOV_LIMIT);
    expect(s.feeding!.fed).toBeCloseTo(NEUTRON_HOURS * HOUR, 3);

    expect(letItFall(s, NOW)).toBe(true);
    expect(s.hole).toMatchObject({ suns: TOV_LIMIT, star: 1, mergers: 0 });
    expect(isHeld(s)).toBe(false);
    // The rest of the first feeding goes on, into a hole now.
    tick(s, HOUR);
    expect(holeSuns(s)).toBeGreaterThan(TOV_LIMIT);
    tick(s, 10 * HOUR);
    expect(feedingDone(s)).toBe(true);
    expect(holeSuns(s)).toBeCloseTo(grow(NEUTRON_STAR, FIRST_FEEDING_HOURS * HOUR, false).suns, 6);
  });

  it('lets a star be made while the neutron star waits, and the neutron star waits through it', () => {
    const s = between([star(1, 'blueGiant', 'Heron')]);
    chooseFeeding(s, 0);
    tick(s, HOUR);
    expect(isHeld(s)).toBe(true);
    expect(chooseCloud(s, 0)).toBe(true);
    tick(s, 2 * HOUR);
    expect(isHeld(s)).toBe(true);
    expect(holeSuns(s)).toBe(TOV_LIMIT);
  });
});

describe('feedings', () => {
  it('offers three lengths, none longer than overnight, once the first has finished', () => {
    const s = withHole();
    expect(feedingOffers(s)).toEqual([]);
    tick(s, FIRST_FEEDING_HOURS * HOUR);
    const offers = feedingOffers(s);
    expect(offers.map((o) => o.hours)).toEqual([...FEEDING_HOURS]);
    expect(Math.max(...offers.map((o) => o.hours))).toBeLessThanOrEqual(9);
    const now = holeSuns(s)!;
    for (const offer of offers) {
      expect(offer.kind).toBe('gas');
      expect(Math.log10(offer.to)).toBeCloseTo(Math.log10(grow(now, offer.hours * HOUR, false).suns), 9);
    }
    // The same offers after a reload: nothing rerolls.
    expect(feedingOffers(deserialize(serialize(s), NOW)).map((o) => o.name)).toEqual(offers.map((o) => o.name));
  });

  it('allows only one of a star and a feeding at a time', () => {
    const s = withHole();
    expect(offersFor(s)).toEqual([]);
    expect(chooseCloud(s, 0)).toBe(false);
    tick(s, FIRST_FEEDING_HOURS * HOUR);
    expect(offersFor(s).length).toBeGreaterThan(0);
    const before = holeSuns(s)!;
    expect(chooseCloud(s, 0)).toBe(true);
    // Choosing a star folds the finished feeding into the hole.
    expect(s.feeding).toBeNull();
    expect(s.hole!.suns).toBeCloseTo(before, 9);
    expect(feedingOffers(s)).toEqual([]);
  });

  it('can be stopped early, and the hole keeps everything that has fallen in', () => {
    const s = withHole();
    tick(s, FIRST_FEEDING_HOURS * HOUR);
    chooseFeeding(s, 2);
    tick(s, 2 * HOUR);
    const now = holeSuns(s)!;
    expect(restHole(s)).toBe(true);
    expect(s.feeding).toBeNull();
    expect(s.hole!.suns).toBeCloseTo(now, 9);
    expect(feedingOffers(s)).toHaveLength(3);
  });

  it('feeds a week away exactly as it would have been fed watched', () => {
    const away = withHole();
    tick(away, FIRST_FEEDING_HOURS * HOUR);
    chooseFeeding(away, 2);
    const watched = deserialize(serialize(away), NOW);
    const report = applyOffline(away, away.lastSeen + 7 * 24 * 3600_000);
    for (let i = 0; i < 9 * 60; i++) tick(watched, 60);
    expect(holeSuns(away)).toBeCloseTo(holeSuns(watched)!, 6);
    expect(report?.holeBefore).toBeLessThan(report!.holeAfter!);
  });

  it('offers nothing more once the hole is at the limit', () => {
    const s = withHole();
    s.feeding = null;
    s.hole!.suns = HOLE_LIMIT;
    expect(feedingOffers(s)).toEqual([]);
  });
});

describe('remnants falling in', () => {
  function releasing(s: GameState, stage: string): ReturnType<typeof release> {
    const cloud: Cloud = { ...firstCloud(), ceiling: 'blueSupergiant' };
    // As choosing a cloud would: a finished feeding is folded into the hole first.
    closeFeeding(s);
    s.cloud = cloud;
    const threshold = stageAt(stageIndexById(stage)).threshold!;
    s.totalMassEver = D(threshold).mul(1.01);
    s.mass = D(s.totalMassEver);
    return release(s, NOW);
  }

  it('sends the neutron star of every later supernova into the hole', () => {
    const s = withHole();
    tick(s, FIRST_FEEDING_HOURS * HOUR);
    const before = holeSuns(s)!;
    const done = releasing(s, 'blueGiant');
    expect(done?.fell).toBe(true);
    expect(s.hole!.suns).toBeCloseTo(before + REMNANT_GAIN, 9);
    expect(s.hole!.mergers).toBe(1);
    expect(s.sky.at(-1)?.fell).toBe(true);
  });

  it('leaves a star with no supernova, and any star before there is a hole, as it was', () => {
    const s = withHole();
    tick(s, FIRST_FEEDING_HOURS * HOUR);
    expect(releasing(s, 'yellowDwarf')?.fell).toBe(false);
    const none = between([]);
    expect(releasing(none, 'blueGiant')?.fell).toBe(false);
    expect(none.hole).toBeNull();
    expect(none.sky.at(-1)?.fell).toBeUndefined();
  });

  it('keeps the cloud seed on the record, for its planets', () => {
    const s = between([]);
    const done = releasing(s, 'yellowDwarf');
    expect(done?.star.seed).toBe(firstCloud().seed);
  });
});

describe('saves', () => {
  it('migrates a version 5 save to no hole and nothing feeding', () => {
    const blob = serialize(between([star(1, 'blueGiant')]));
    const old = { ...blob, version: 5 } as Record<string, unknown>;
    delete old.hole;
    delete old.feeding;
    const loaded = deserialize(old, NOW);
    expect(loaded.version).toBe(SAVE_VERSION);
    expect(loaded.hole).toBeNull();
    expect(loaded.feeding).toBeNull();
    expect(feedingOffers(loaded)).toHaveLength(1);
  });

  it('round-trips a hole and its feeding', () => {
    const s = withHole();
    tick(s, HOUR);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(s))), NOW);
    expect(loaded.hole).toEqual(s.hole);
    expect(loaded.feeding).toEqual(s.feeding);
    expect(holeSuns(loaded)).toBeCloseTo(holeSuns(s)!, 9);
  });

  it('drops what does not make sense rather than guessing', () => {
    const s = withHole();
    const blob = serialize(s) as Record<string, unknown>;
    expect(deserialize({ ...blob, hole: { suns: 1 } }, NOW).hole).toBeNull();
    expect(deserialize({ ...blob, hole: { suns: 1e99 } }, NOW).hole?.suns).toBe(HOLE_LIMIT);
    // Gas only falls into a hole.
    expect(deserialize({ ...blob, hole: null, feeding: { ...s.feeding, kind: 'gas' } }, NOW).feeding).toBeNull();
    // A star and a feeding together keep the star, and fold the feeding into the hole.
    const both = deserialize({ ...blob, cloud: firstCloud() }, NOW);
    expect(both.cloud).not.toBeNull();
    expect(both.feeding).toBeNull();
    expect(both.hole!.suns).toBeCloseTo(holeSuns(s)!, 9);
  });
});

describe('words', () => {
  it('weighs it in suns', () => {
    expect(formatSuns(2.3)).toBe('2.3 suns');
    expect(formatSuns(41.2)).toBe('41 suns');
    expect(formatSuns(8200)).toBe('8,200 suns');
    expect(formatSuns(4.3e6)).toBe('4.3 million suns');
    expect(formatSuns(6.5e9)).toBe('6.5 billion suns');
    expect(formatSuns(5e10)).toBe('50 billion suns');
  });
});
