import { describe, expect, it } from 'vitest';
import { D } from '../src/sim/numbers';
import { SAVE_VERSION, initialState, type GameState } from '../src/sim/state';
import { tick } from '../src/sim/economy';
import { applyOffline } from '../src/sim/offline';
import { UPGRADE_IDS } from '../src/sim/upgrades';
import { chooseCloud, offersFor, type StarRecord } from '../src/sim/sky';
import { capOf, ceilingStageOf, isSpent } from '../src/sim/clouds';
import { stageIndexById } from '../src/sim/stages';
import { deserialize, migrate, serialize } from '../src/sim/save';
import { HOLE_LIMIT } from '../src/sim/hole';
import { chooseFork, openFork } from '../src/sim/system';
import {
  LADDER_SECONDS,
  LAST_RUNG,
  LIFE_FORK_RUNG,
  LIFE_RUNGS,
  LIGHTS,
  beginLife,
  chooseLifeFork,
  chooseRich,
  formatKinds,
  leavesOf,
  lifeAt,
  lifeCanBegin,
  lifeProgress,
  lightOf,
  openLifeFork,
  richOffers,
  rungIndexById,
  rungStart,
  whatTheyMade,
  worldReady,
} from '../src/sim/life';

const NOW = 1_700_000_000_000;
const HOUR = 3600;
const PLANET = stageIndexById('planet');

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

/** Between stars, with a sky and a hole at the end of its ladder. */
function atTheLimit(): GameState {
  const s = initialState(NOW);
  s.cloud = null;
  s.sky = [star(1, 'yellowDwarf', 'Morning'), star(2, 'blueSupergiant', 'Heron'), star(3, 'redDwarf', 'Ember')];
  s.hole = { suns: HOLE_LIMIT, bornAt: NOW, star: 2, mergers: 4, fed: 0, feedings: 40 };
  s.playTime = 100 * HOUR;
  return s;
}

/** The run's cloud, all but spent. */
function finish(s: GameState): void {
  if (!s.cloud) return;
  s.totalMassEver = capOf(s.cloud).mul(0.9995);
  s.mass = s.totalMassEver.mul(0.1);
  s.playTime += 1800;
}

describe('the ladder of life', () => {
  it('runs from First Life to the edge in about three weeks', () => {
    expect(LIFE_RUNGS[0]?.id).toBe('firstLife');
    expect(LIFE_RUNGS[LAST_RUNG]?.id).toBe('edge');
    expect(LADDER_SECONDS / HOUR).toBe(522);
    expect(LADDER_SECONDS / 86_400).toBeGreaterThan(20);
    expect(LADDER_SECONDS / 86_400).toBeLessThan(23);
  });

  it('is where the table says, at the start of each rung', () => {
    expect(rungStart(rungIndexById('cells'))).toBe(6 * HOUR);
    expect(rungStart(rungIndexById('light'))).toBe(18 * HOUR);
    expect(rungStart(rungIndexById('minds'))).toBe(354 * HOUR);
    for (let i = 0; i <= LAST_RUNG; i++) {
      const at = lifeAt(rungStart(i));
      expect(at.index).toBe(i);
      expect(at.fraction).toBe(i === LAST_RUNG ? 1 : 0);
    }
  });

  it('counts kinds of life from one to about nine million, steadily in orders of magnitude', () => {
    expect(lifeAt(0).kinds).toBe(1);
    expect(lifeAt(rungStart(rungIndexById('cells'))).kinds).toBeCloseTo(10, 6);
    // Half-way through First Life, half-way in orders of magnitude: about 3.
    expect(lifeAt(3 * HOUR).kinds).toBeCloseTo(Math.sqrt(10), 6);
    expect(lifeAt(rungStart(rungIndexById('minds'))).kinds).toBeCloseTo(9e6, 0);
    // From Minds the count stops being the story, and holds.
    expect(lifeAt(rungStart(rungIndexById('leaving')) + HOUR).kinds).toBeCloseTo(9e6, 0);
    expect(lifeAt(LADDER_SECONDS * 2).kinds).toBeCloseTo(9e6, 0);
    let last = 0;
    for (let t = 0; t <= LADDER_SECONDS; t += 1800) {
      const kinds = lifeAt(t).kinds;
      expect(kinds).toBeGreaterThanOrEqual(last * (1 - 1e-12));
      last = kinds;
    }
  });

  it('is the same however the time is split', () => {
    for (const t of [0, 1, 7 * HOUR + 13, 200 * HOUR, LADDER_SECONDS - 1, LADDER_SECONDS + 5e6]) {
      const at = lifeAt(t);
      expect(at.ladder).toBeGreaterThanOrEqual(0);
      expect(at.ladder).toBeLessThanOrEqual(LAST_RUNG);
      expect(at.toNext).toBe(at.index < LAST_RUNG ? rungStart(at.index + 1) - t : Infinity);
    }
    expect(lifeAt(-50).seconds).toBe(0);
    expect(lifeAt(Number.NaN).index).toBe(0);
  });

  it('stops at the edge', () => {
    const end = lifeAt(LADDER_SECONDS + 1e9);
    expect(end.index).toBe(LAST_RUNG);
    expect(end.ladder).toBe(LAST_RUNG);
    expect(end.fraction).toBe(1);
  });

  it('says kinds of life as a person would', () => {
    expect(formatKinds(1)).toBe('one kind of life');
    expect(formatKinds(41)).toBe('41 kinds of life');
    expect(formatKinds(412_345)).toBe('410,000 kinds of life');
    expect(formatKinds(3_040_000)).toBe('3 million kinds of life');
    expect(formatKinds(8_960_000)).toBe('9 million kinds of life');
    expect(formatKinds(2_460_000)).toBe('2.5 million kinds of life');
  });
});

describe('rich clouds', () => {
  it('are not offered before the hole has reached its limit', () => {
    const s = atTheLimit();
    s.hole = { ...s.hole!, suns: HOLE_LIMIT / 3 };
    expect(lifeCanBegin(s)).toBe(false);
    expect(richOffers(s)).toEqual([]);
    s.hole = null;
    expect(richOffers(s)).toEqual([]);
  });

  it('come three at a time at the limit, one for each star a world can live by', () => {
    const s = atTheLimit();
    expect(lifeCanBegin(s)).toBe(true);
    const offers = richOffers(s);
    expect(offers.map((cloud) => cloud.star)).toEqual([...LIGHTS]);
    for (const cloud of offers) {
      expect(cloud.rich).toBe(true);
      expect(ceilingStageOf(cloud)).toBe(PLANET);
      expect(capOf(cloud).eq(D(0))).toBe(false);
    }
    // The same draw every time, so nothing rerolls.
    expect(richOffers(s)).toEqual(offers);
    // The ordinary clouds are still there beside them.
    expect(offersFor(s).length).toBeGreaterThan(0);
  });

  it('are not offered while a cloud or a feeding is under way, or once there is life', () => {
    const s = atTheLimit();
    chooseCloud(s, 0);
    expect(richOffers(s)).toEqual([]);
    // A hole still being fed is short of its limit.
    const t = atTheLimit();
    t.hole = { ...t.hole!, suns: HOLE_LIMIT / 2 };
    t.feeding = { kind: 'gas', name: 'Gas', from: HOLE_LIMIT / 2, fed: 0, length: HOUR, startedAt: 0 };
    expect(richOffers(t)).toEqual([]);
    const u = atTheLimit();
    u.life = { star: 1, world: 'ocean', light: 2, seed: 1, origin: 'vents', leaves: 'green', beganAt: 0, bornAt: NOW };
    expect(lifeCanBegin(u)).toBe(false);
    expect(richOffers(u)).toEqual([]);
  });

  it('come with the feeding that carries the hole to its limit, which is folded in when one is taken', () => {
    const s = atTheLimit();
    s.hole = { ...s.hole!, suns: HOLE_LIMIT / 1.01 };
    s.feeding = { kind: 'gas', name: 'Gas', from: HOLE_LIMIT / 1.01, fed: 9 * HOUR, length: 9 * HOUR, startedAt: 0 };
    expect(lifeCanBegin(s)).toBe(true);
    expect(chooseRich(s, 0)).toBe(true);
    expect(s.feeding).toBeNull();
    expect(s.hole?.suns).toBe(HOLE_LIMIT);
  });

  it('make a world: the run stops at the Planet, offers its fork, and waits for First Life', () => {
    const s = atTheLimit();
    expect(chooseRich(s, 1)).toBe(true);
    expect(s.cloud?.rich).toBe(true);
    expect(lightOf(s.cloud!)).toBe(1);
    expect(worldReady(s)).toBe(false);
    // It grows like any run.
    tick(s, 600);
    expect(s.totalMassEver.gt(D(0))).toBe(true);
    finish(s);
    expect(isSpent(s.cloud, s.totalMassEver)).toBe(true);
    // It never ignites: there is no star to let go, only a world.
    expect(s.totalMassEver.lt(capOf(s.cloud!))).toBe(true);
    expect(openFork(s.cloud, PLANET)).toBe('world');
    expect(chooseFork(s, 'world', 'desert')).toBe(true);
    expect(worldReady(s)).toBe(true);
    // Nothing else can be chosen until life has begun.
    expect(offersFor(s)).toEqual([]);
  });

  it('pays nothing at First Life, and its star joins the sky', () => {
    const s = atTheLimit();
    chooseRich(s, 0);
    finish(s);
    const stardust = s.stardust;
    const skyBefore = s.sky.length;
    const life = beginLife(s, NOW + 5);
    expect(life).not.toBeNull();
    expect(s.stardust).toBe(stardust);
    expect(s.sky.length).toBe(skyBefore + 1);
    const record = s.sky[s.sky.length - 1]!;
    expect(record.stage).toBe('redDwarf');
    expect(record.completed).toBe(true);
    expect(record.stardust).toBe(0);
    expect(life?.star).toBe(record.id);
    expect(life?.light).toBe(0);
    expect(life?.beganAt).toBe(s.playTime);
    expect(s.cloud).toBeNull();
    expect(s.totalMassEver.eq(D(0))).toBe(true);
    // Only one world is ever made this way.
    expect(richOffers(s)).toEqual([]);
    expect(beginLife(s, NOW + 6)).toBeNull();
  });

  it('keeps the world the run made: an ocean leans to the vents, a desert to the pools', () => {
    for (const world of ['ocean', 'desert'] as const) {
      const s = atTheLimit();
      chooseRich(s, 2);
      finish(s);
      chooseFork(s, 'world', world);
      const life = beginLife(s, NOW)!;
      expect(life.world).toBe(world);
      expect(life.origin).toBe(world === 'ocean' ? 'vents' : 'pools');
      expect(s.sky[s.sky.length - 1]?.world).toBe(world);
    }
  });
});

describe('life, once it has begun', () => {
  function living(): GameState {
    const s = atTheLimit();
    chooseRich(s, 2);
    finish(s);
    beginLife(s, NOW);
    return s;
  }

  it('goes on by itself, on the game clock', () => {
    const s = living();
    expect(lifeProgress(s)?.index).toBe(0);
    s.playTime += 30 * HOUR;
    expect(lifeProgress(s)?.index).toBe(rungIndexById('light'));
    s.playTime += 10_000 * HOUR;
    expect(lifeProgress(s)?.index).toBe(LAST_RUNG);
  });

  it('offers each fork on its own rung only, and keeps the answer', () => {
    const s = living();
    expect(openLifeFork(s)).toBe('origin');
    expect(chooseLifeFork(s, 'origin', 'pools')).toBe(true);
    expect(s.life?.origin).toBe('pools');
    expect(chooseLifeFork(s, 'leaves', 'purple')).toBe(false);
    s.playTime = s.life!.beganAt + rungStart(LIFE_FORK_RUNG.leaves) + 1;
    expect(openLifeFork(s)).toBe('leaves');
    expect(chooseLifeFork(s, 'leaves', 'purple')).toBe(true);
    expect(chooseLifeFork(s, 'leaves', 'blue')).toBe(false);
    expect(chooseLifeFork(s, 'origin', 'vents')).toBe(false);
    s.playTime += 200 * HOUR;
    expect(openLifeFork(s)).toBeNull();
    expect(s.life?.leaves).toBe('purple');
    expect(s.life?.origin).toBe('pools');
  });

  it('leans half one way and half the other on what eats light', () => {
    let green = 0;
    for (let seed = 1; seed <= 400; seed++) if (leavesOf(seed * 2654435761) === 'green') green++;
    expect(green).toBeGreaterThan(160);
    expect(green).toBeLessThan(240);
  });

  it('survives a save, and a version 6 save loads with none', () => {
    const s = living();
    s.life!.leaves = 'purple';
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(s))), NOW);
    expect(loaded.life).toEqual(s.life);
    expect(loaded.version).toBe(SAVE_VERSION);

    const old = serialize(atTheLimit()) as unknown as Record<string, unknown>;
    delete old.life;
    old.version = 6;
    const migrated = migrate(old as never);
    expect(migrated.version).toBe(7);
    const fromSix = deserialize(old, NOW);
    expect(fromSix.life).toBeNull();
    expect(richOffers(fromSix).length).toBe(3);
  });

  it('drops a life whose star is not in the sky, and mends what is missing', () => {
    const s = living();
    const blob = serialize(s) as unknown as Record<string, unknown>;
    blob.life = { ...(s.life as object), star: 999 };
    expect(deserialize(blob, NOW).life).toBeNull();
    blob.life = { star: s.life!.star, beganAt: -40 };
    const mended = deserialize(blob, NOW).life!;
    expect(mended.world).toBe(s.sky.find((record) => record.id === s.life!.star)?.world);
    expect(mended.light).toBe(2);
    expect(mended.beganAt).toBe(0);
    expect(['green', 'purple']).toContain(mended.leaves);
  });

  it('arrives with its achievements, rung by rung, whether watched or not', () => {
    const s = living();
    tick(s, 1);
    expect(s.achievements).toContain('somethingInTheWater');
    expect(s.achievements).not.toContain('changeInTheAir');
    s.lastSeen = NOW - (rungStart(rungIndexById('land')) + HOUR) * 1000;
    applyOffline(s, NOW);
    expect(s.achievements).toEqual(expect.arrayContaining(['changeInTheAir', 'outOfTheSea']));
    expect(s.achievements).not.toContain('lookingUp');
  });

  it('says in the away report how far life climbed', () => {
    const s = living();
    s.lastSeen = NOW - 30 * HOUR * 1000;
    const report = applyOffline(s, NOW)!;
    expect(report.lifeBefore).toBe(0);
    expect(report.lifeAfter).toBe(rungIndexById('light'));
    expect(report.world).toBe(false);
  });

  it('says in the away report how many of your stars life reached, and that it found nobody', () => {
    const s = living();
    // An hour before the front sets out: life is on its own star alone.
    s.life!.beganAt = s.playTime - (rungStart(rungIndexById('yourStars')) - HOUR);
    s.lastSeen = NOW - 100 * HOUR * 1000;
    const report = applyOffline(s, NOW)!;
    expect(report.reachedBefore).toBe(1);
    expect(report.reachedAfter).toBe(s.sky.length);
    expect(report.fermi).toBe(true);
    expect(s.achievements).toContain('everythingYouMade');
  });

  it('says in the away report that a world was finished, and leaves First Life to be watched', () => {
    const s = atTheLimit();
    // Every current already opened, as it is for anyone who has come this far.
    for (const id of UPGRADE_IDS) s.levelsEver[id] = 40;
    chooseRich(s, 2);
    s.lastSeen = NOW - 400 * HOUR * 1000;
    const report = applyOffline(s, NOW)!;
    expect(report.world).toBe(true);
    expect(worldReady(s)).toBe(true);
    expect(s.life).toBeNull();
    expect(report.lifeBefore).toBeNull();
  });

  it('keeps a rich cloud under way across a save', () => {
    const s = atTheLimit();
    chooseRich(s, 0);
    tick(s, 60);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(s))), NOW);
    expect(loaded.cloud?.rich).toBe(true);
    expect(loaded.cloud?.star).toBe('redDwarf');
    expect(ceilingStageOf(loaded.cloud!)).toBe(PLANET);
  });
});

describe('what your stars made', () => {
  const sky = [
    star(1, 'redDwarf', 'Ember'),
    star(2, 'orangeDwarf', 'Lark'),
    star(3, 'yellowDwarf', 'Morning'),
    star(4, 'whiteStar', 'Wren'),
    star(5, 'blueWhiteStar', 'Tern'),
    star(6, 'blueGiant', 'Heron'),
    star(7, 'blueSupergiant', 'Kestrel'),
    star(8, 'aStageThisBuildLacks', 'Odd'),
    star(9, 'orangeDwarf', 'Home'),
  ];
  const names = (stars: readonly StarRecord[]) => stars.map((s) => s.name);

  it('sorts each star by how it ended: shells, supernovae, or nothing yet', () => {
    const made = whatTheyMade(sky, null);
    expect(names(made.shells)).toEqual(['Lark', 'Morning', 'Wren', 'Tern', 'Home']);
    expect(names(made.supernovae)).toEqual(['Heron', 'Kestrel']);
    expect(names(made.embers)).toEqual(['Ember']);
  });

  it('leaves out the star still shining on the living world, and any it cannot read', () => {
    const made = whatTheyMade(sky, 9);
    expect(names(made.shells)).not.toContain('Home');
    const all = [...made.shells, ...made.supernovae, ...made.embers];
    expect(names(all)).not.toContain('Odd');
    expect(all).toHaveLength(7);
  });
});

