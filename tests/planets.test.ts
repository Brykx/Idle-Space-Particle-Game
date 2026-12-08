import { describe, expect, it } from 'vitest';
import { firstCloud, type Cloud } from '../src/sim/clouds';
import { IGNITION_STAGE, stageIndexById } from '../src/sim/stages';
import { INNER_PERIOD, MAX_PLANETS, planetsOf, systemSpecOf, type SystemSpec } from '../src/sim/planets';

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
