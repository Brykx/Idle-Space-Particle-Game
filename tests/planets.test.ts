import { describe, expect, it } from 'vitest';
import { firstCloud, type Cloud } from '../src/sim/clouds';
import { IGNITION_STAGE, stageAt, stageIndexById } from '../src/sim/stages';
import { LIFE_RUNGS, lightStage, rungIndexById, rungStart } from '../src/sim/life';
import {
  INNER_PERIOD,
  LEAVING_FROM,
  LEAVING_TO,
  MAX_PLANETS,
  alivenessAt,
  habitableZone,
  lifeBodiesOf,
  lifeStarOf,
  lifeSystemOf,
  planetsOf,
  systemSpecOf,
  worldsAlive,
  worldsWords,
  type LifeStar,
  type SystemSpec,
} from '../src/sim/planets';

/**
 * A star's planets are cosmetic, but they are a system, and the rules that make one are worth
 * holding: the moons first, one more for each class climbed, rock then a world then giants then
 * ice, Kepler's periods, and the forks' marks.
 */

const spec = (over: Partial<SystemSpec> = {}): SystemSpec => ({
  seed: 42,
  moons: 2,
  climbed: 6,
  world: 'ocean',
  giant: 'rings',
  ...over,
});

describe('which planets a star has', () => {
  it('has only the moons it gathered if it never climbed past its first class', () => {
    expect(planetsOf(spec({ climbed: 0 })).map((p) => p.kind)).toEqual(['rock', 'rock']);
    expect(planetsOf(spec({ climbed: 0, moons: 5 })).map((p) => p.kind)).toEqual(['rock', 'rock', 'rock', 'rock', 'rock']);
  });

  it('gains one further out for every class it climbs: a world, then giants, then ice', () => {
    expect(planetsOf(spec({ climbed: 1 })).map((p) => p.kind)).toEqual(['rock', 'rock', 'world']);
    expect(planetsOf(spec({ climbed: 2 })).map((p) => p.kind)).toEqual(['rock', 'rock', 'world', 'giant']);
    expect(planetsOf(spec({ climbed: 6 })).map((p) => p.kind)).toEqual([
      'rock',
      'rock',
      'world',
      'giant',
      'giant',
      'ice',
      'ice',
      'ice',
    ]);
  });

  it('never has more than nine', () => {
    const planets = planetsOf(spec({ moons: 5, climbed: 6 }));
    expect(planets).toHaveLength(MAX_PLANETS);
    expect(planets.map((p) => p.kind)).toEqual(['rock', 'rock', 'rock', 'rock', 'rock', 'world', 'giant', 'giant', 'ice']);
  });

  it('never loses one: each class climbed keeps every planet it had and adds one beyond them', () => {
    for (const moons of [2, 5]) {
      let before = planetsOf(spec({ moons, climbed: 0 }));
      for (let climbed = 1; climbed <= 6; climbed++) {
        const after = planetsOf(spec({ moons, climbed }));
        expect(after.slice(0, before.length)).toEqual(before);
        expect(after.length).toBe(Math.min(9, before.length + 1));
        before = after;
      }
    }
  });

  it('is the same system every time for the same star, and a different one for another', () => {
    expect(planetsOf(spec())).toEqual(planetsOf(spec()));
    expect(planetsOf(spec({ seed: 43 }))).not.toEqual(planetsOf(spec()));
  });
});

describe('where they are', () => {
  it('moves outwards in order, wider past the frost line, on Kepler periods', () => {
    const planets = planetsOf(spec());
    expect(planets[0]?.orbit).toBe(1);
    expect(planets[0]?.period).toBe(INNER_PERIOD);
    for (let i = 1; i < planets.length; i++) {
      const p = planets[i]!;
      const q = planets[i - 1]!;
      const step = p.orbit / q.orbit;
      expect(step).toBeGreaterThanOrEqual(1.45);
      // The gap before the first giant is wider: where a belt would be.
      if (p.kind === 'giant' && q.kind !== 'giant') expect(step).toBeGreaterThanOrEqual(1.45 * 1.5);
      // Kepler's third law: the square of the period goes as the cube of the distance.
      expect((p.period / INNER_PERIOD) ** 2).toBeCloseTo(p.orbit ** 3, 6);
    }
  });
});

describe('what the forks leave', () => {
  it('leaves a sister world with the same answer as the world you made', () => {
    const ocean = planetsOf(spec({ world: 'ocean' })).find((p) => p.kind === 'world');
    const desert = planetsOf(spec({ world: 'desert' })).find((p) => p.kind === 'world');
    expect(ocean?.arid).toBe(0);
    expect(ocean?.sea).toBeGreaterThan(0);
    expect(desert?.arid).toBe(1);
    expect(desert?.sea).toBeLessThan(0);
  });

  it('gives the first giant rings, or a family of moons, and the others neither', () => {
    const ringed = planetsOf(spec({ giant: 'rings' })).filter((p) => p.kind === 'giant');
    expect(ringed.map((p) => p.rings)).toEqual([true, false]);
    expect(ringed.map((p) => p.moons)).toEqual([0, 0]);
    const moony = planetsOf(spec({ giant: 'moons', moons: 5 })).filter((p) => p.kind === 'giant');
    expect(moony.map((p) => p.rings)).toEqual([false, false]);
    expect(moony[0]?.moons).toBeGreaterThan(0);
    expect(moony[1]?.moons).toBe(0);
  });
});

describe("the current run's system", () => {
  it('exists from First Light, and counts the classes climbed so far', () => {
    const cloud: Cloud = { ...firstCloud(), forks: { world: 'desert', giant: 'moons' } };
    expect(systemSpecOf(cloud, IGNITION_STAGE - 1)).toBeNull();
    expect(systemSpecOf(null, IGNITION_STAGE)).toBeNull();
    expect(systemSpecOf(cloud, IGNITION_STAGE)).toMatchObject({ moons: 5, climbed: 0, world: 'desert', giant: 'moons' });
    expect(systemSpecOf(cloud, stageIndexById('yellowDwarf'))?.climbed).toBe(2);
    expect(systemSpecOf(cloud, stageIndexById('blueSupergiant'))?.climbed).toBe(6);
  });
});

describe("the world's system", () => {
  const STAGES = ['redDwarf', 'orangeDwarf', 'yellowDwarf'] as const;
  const stars: LifeStar[] = STAGES.flatMap((stage) =>
    [1, 2, 3, 7, 42, 99, 1234, 31337].flatMap((seed) => (['ocean', 'desert'] as const).map((world) => ({ stage, world, seed }))),
  );

  it("is the same drawn from life as from its star's record", () => {
    // First Life makes the record from the light's own stage (endWorldRun, beginLife).
    for (const light of [0, 1, 2]) {
      for (const world of ['ocean', 'desert'] as const) {
        const life = { light, world, seed: 4242 + light };
        const record = { stage: stageAt(lightStage(light)).id, world, seed: life.seed };
        expect(lifeSystemOf(lifeStarOf(life))).toEqual(lifeSystemOf(record));
      }
    }
  });

  it('is the same system every time for the same star, and another for another', () => {
    for (const star of stars) expect(lifeSystemOf(star)).toEqual(lifeSystemOf({ ...star }));
    expect(lifeSystemOf({ stage: 'yellowDwarf', world: 'ocean', seed: 8 })).not.toEqual(
      lifeSystemOf({ stage: 'yellowDwarf', world: 'ocean', seed: 9 }),
    );
  });

  it('has the world in the middle of its habitable zone, with its two moons and its fork', () => {
    for (const star of stars) {
      const planets = lifeSystemOf(star);
      const homes = planets.filter((p) => p.home);
      expect(homes).toHaveLength(1);
      const home = homes[0]!;
      const [inner, outer] = habitableZone(STAGES.indexOf(star.stage as (typeof STAGES)[number]));
      expect(home.au).toBeGreaterThanOrEqual(inner);
      expect(home.au).toBeLessThanOrEqual(outer);
      expect(home.kind).toBe('world');
      expect(home.moons).toBe(2);
      expect(home.arid).toBe(star.world === 'desert' ? 1 : 0);
      // Nothing else is in the zone's middle: inside it is hot rock, and the next one out is cold.
      for (const p of planets) if (!p.home) expect(p.kind === 'world' ? (p.au ?? 0) > (home.au ?? 0) : true).toBe(true);
    }
  });

  it('is small and shaped by its star: a red dwarf all rock and close in, a Sun with giants past the frost line', () => {
    for (const star of stars) {
      const planets = lifeSystemOf(star);
      expect(planets.length).toBeGreaterThanOrEqual(2);
      expect(planets.length).toBeLessThanOrEqual(MAX_PLANETS);
      // Innermost first, on Kepler's periods, and spaced as real systems space themselves.
      expect(planets[0]?.orbit).toBe(1);
      for (let i = 1; i < planets.length; i++) {
        const p = planets[i]!;
        const q = planets[i - 1]!;
        expect(p.orbit / q.orbit).toBeGreaterThanOrEqual(1.28 - 1e-9);
        expect((p.period / INNER_PERIOD) ** 2).toBeCloseTo(p.orbit ** 3, 6);
        expect(p.au).toBeCloseTo((planets[0]?.au ?? 0) * p.orbit, 9);
      }
      const giants = planets.filter((p) => p.kind === 'giant' || p.kind === 'ice');
      // A giant always has moons to light; a red dwarf's planets are all inside Mercury's orbit.
      for (const g of giants) expect(g.moons).toBeGreaterThan(0);
      if (star.stage === 'redDwarf') for (const p of planets) expect(p.au).toBeLessThan(0.39);
      if (star.stage === 'yellowDwarf') expect(planets.some((p) => p.kind === 'giant' && (p.au ?? 0) > 2.7)).toBe(true);
    }
  });
});

describe('Leaving: its system coming alive', () => {
  const star: LifeStar = { stage: 'yellowDwarf', world: 'ocean', seed: 77 };
  const planets = lifeSystemOf(star);
  const bodies = lifeBodiesOf(planets);
  const home = planets.findIndex((p) => p.home);
  const leaving = rungIndexById('leaving');

  it('counts the world, its two moons and its other planets, and has nothing to say of a run star', () => {
    expect(bodies).toHaveLength(planets.length + 2);
    expect(bodies[0]).toEqual({ planet: home, moon: null, from: 0, holds: true });
    expect(lifeBodiesOf(planetsOf(spec()))).toEqual([]);
  });

  it('runs across the Leaving rung: the moons first, then the planets, nearest the world first', () => {
    expect(LEAVING_FROM).toBe(rungStart(leaving));
    expect(LEAVING_TO - LEAVING_FROM).toBe((LIFE_RUNGS[leaving]?.hours ?? 0) * 3600);
    const rest = bodies.slice(1);
    expect(rest.slice(0, 2).map((b) => b.moon)).toEqual([0, 1]);
    for (const b of rest) {
      expect(b.from).toBeGreaterThan(LEAVING_FROM);
      expect(b.from).toBeLessThan(LEAVING_TO);
    }
    // One by one, in order.
    for (let i = 1; i < rest.length; i++) expect(rest[i]!.from).toBeGreaterThan(rest[i - 1]!.from);
    // Nearest first, by the ratio of their distances from the star.
    const away = rest.slice(2).map((b) => Math.abs(Math.log((planets[b.planet]?.orbit ?? 1) / (planets[home]?.orbit ?? 1))));
    expect(away).toEqual([...away].sort((a, b) => a - b));
  });

  it('lights each first, and gives colour only to those that can hold it, after', () => {
    for (const b of bodies.slice(1)) {
      expect(alivenessAt(b, b.from - 1)).toEqual({ lights: 0, colour: 0 });
      const lit = alivenessAt(b, b.from + 3 * 3600);
      expect(lit.lights).toBe(1);
      expect(b.holds).toBe(planets[b.planet]?.kind === 'world' && b.moon === null);
      // Colour never comes before the lights, and is all there by the end of Leaving.
      for (let t = b.from; t < LEAVING_TO + 3600; t += 1800) {
        const a = alivenessAt(b, t);
        expect(a.colour).toBeLessThanOrEqual(a.lights);
      }
      expect(alivenessAt(b, LEAVING_TO).colour).toBe(b.holds ? 1 : 0);
    }
    // The world was alive all along: colour through Land, its own lights through Minds.
    const world = bodies[0]!;
    expect(alivenessAt(world, rungStart(rungIndexById('land')))).toEqual({ lights: 0, colour: 0 });
    expect(alivenessAt(world, rungStart(rungIndexById('flowers'))).colour).toBe(1);
    expect(alivenessAt(world, LEAVING_FROM)).toEqual({ lights: 1, colour: 1 });
  });

  it('says how many worlds are alive: one until Leaving, then each in turn, and all of them by its end', () => {
    const total = planets.length + 2;
    expect(worldsAlive(star, 0)).toEqual({ alive: 1, total });
    expect(worldsAlive(star, LEAVING_FROM)).toEqual({ alive: 1, total });
    let before = 1;
    for (let t = LEAVING_FROM; t <= LEAVING_TO; t += 600) {
      const { alive } = worldsAlive(star, t);
      expect(alive).toBeGreaterThanOrEqual(before);
      expect(alive - before).toBeLessThanOrEqual(1);
      before = alive;
    }
    expect(worldsAlive(star, LEAVING_TO)).toEqual({ alive: total, total });
    expect(worldsAlive(star, LEAVING_TO * 10)).toEqual({ alive: total, total });
    expect(worldsWords(worldsAlive(star, LEAVING_FROM))).toBe(`1 of ${total} worlds`);
  });
});
