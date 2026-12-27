import { describe, expect, it } from 'vitest';
import { D } from '../src/sim/numbers';
import { initialState, type GameState } from '../src/sim/state';
import { capOf, firstCloud } from '../src/sim/clouds';
import { release } from '../src/sim/sky';
import { deserialize, serialize } from '../src/sim/save';
import { stageAt, stageIndexById } from '../src/sim/stages';
import { SIGHTS, SIGHT_GAP, SIGHT_LIST, chanceIn, isListed, possibleSights, recordSight } from '../src/sim/sights';
import { rungStart } from '../src/sim/life';

/**
 * Rare sights are cosmetic and only for someone watching, so the rules worth holding are the
 * ones about when they can happen, how rare they are, and that what was seen is remembered.
 */

const NOW = 1_700_000_000_000;

function at(stageId: string | null): GameState {
  const s = initialState(NOW);
  if (stageId === null) {
    s.cloud = null;
    return s;
  }
  s.cloud = firstCloud();
  s.totalMassEver = (stageAt(stageIndexById(stageId)).threshold ?? D(1)).mul(1.5);
  return s;
}

describe('what can be seen', () => {
  it('between stars, only the sky: a nova, or two stars merging', () => {
    expect(possibleSights(at(null), false).sort()).toEqual(['merger', 'nova']);
  });

  it('with a body, comets, streams and wanderers too; impacts where there is a surface', () => {
    expect(possibleSights(at('dust'), false).sort()).toEqual(['comet', 'merger', 'meteors', 'nova', 'wanderer']);
    expect(possibleSights(at('planet'), false).sort()).toEqual(['comet', 'impact', 'merger', 'meteors', 'nova', 'wanderer']);
    for (const stage of ['pebble', 'asteroid', 'protoplanet', 'gasGiant', 'brownDwarf']) {
      expect(possibleSights(at(stage), false)).toContain('impact');
    }
  });

  it('flares, and a wanderer falling in, only once it is a star; and nothing strikes a star', () => {
    expect(possibleSights(at('brownDwarf'), false)).not.toContain('flare');
    expect(possibleSights(at('brownDwarf'), false)).not.toContain('swallowed');
    expect(possibleSights(at('redDwarf'), false).sort()).toEqual([
      'comet',
      'flare',
      'merger',
      'meteors',
      'nova',
      'swallowed',
      'wanderer',
    ]);
  });

  it('with reduced motion, only what does not move', () => {
    expect(possibleSights(at('yellowDwarf'), true).sort()).toEqual(['merger', 'nova']);
  });
});

describe('at the hole', () => {
  function withHole(suns: number): GameState {
    const s = at(null);
    s.hole = { suns, bornAt: NOW, star: 1, mergers: 0, fed: 0, feedings: 1 };
    return s;
  }

  it('hears two holes becoming one once you have one, and never before', () => {
    expect(possibleSights(at('blueSupergiant'), false)).not.toContain('heard');
    expect(possibleSights(withHole(4), false)).toContain('heard');
    // Heard, not seen: it comes with reduced motion too.
    expect(possibleSights(withHole(4), true)).toContain('heard');
  });

  it('tears a star apart only between a heavy hole and the Hills mass', () => {
    expect(possibleSights(withHole(20), false)).not.toContain('torn');
    expect(possibleSights(withHole(500), false)).toContain('torn');
    expect(possibleSights(withHole(5e8), false)).not.toContain('torn');
    expect(possibleSights(withHole(500), true)).not.toContain('torn');
    // A hole has no surface to scar.
    expect(possibleSights(withHole(500), false)).not.toContain('impact');
    // And while a star is being made, the hole is not in the middle.
    const making = withHole(500);
    making.cloud = firstCloud();
    expect(possibleSights(making, false)).not.toContain('torn');
  });
});

describe('how rare', () => {
  it('comes to about one sight every ten minutes of watching, all together', () => {
    // At a planet, where most of the ordinary ones can happen, and with the gap after each.
    const possible = possibleSights(at('planet'), false);
    const perSecond = SIGHT_LIST.filter((def) => possible.includes(def.kind)).reduce((sum, def) => sum + 1 / def.every, 0);
    const minutes = (1 / perSecond + SIGHT_GAP) / 60;
    expect(minutes).toBeGreaterThan(7);
    expect(minutes).toBeLessThan(14);
    // And never two within minutes of each other.
    expect(SIGHT_GAP).toBeGreaterThanOrEqual(120);
  });

  it('keeps the rarest for hours of watching, and the rest within the hour', () => {
    for (const def of SIGHT_LIST) {
      if (def.tier === 'rarest') expect(def.every).toBeGreaterThanOrEqual(8 * 3600);
      else expect(def.every).toBeLessThanOrEqual(3600);
    }
    expect(SIGHT_LIST.filter((def) => def.tier === 'rarest').map((def) => def.kind).sort()).toEqual([
      'heard',
      'merger',
      'milkySea',
      'swallowed',
    ]);
  });

  it('has no memory: the chance in a step depends only on the step', () => {
    const def = SIGHTS.meteors;
    expect(chanceIn('meteors', 0)).toBe(0);
    expect(chanceIn('meteors', 0.05)).toBeCloseTo(0.05 / def.every, 6);
    // Twenty steps of a twentieth of a second are one second, whichever way it is cut.
    const inSteps = 1 - Math.pow(1 - chanceIn('meteors', 0.05), 20);
    expect(inSteps).toBeCloseTo(chanceIn('meteors', 1), 9);
    expect(chanceIn('meteors', -3)).toBe(0);
  });
});

describe('what was seen is remembered', () => {
  it('counts each kind, and keeps the day of the first', () => {
    const s = at('planet');
    recordSight(s, 'comet', NOW);
    recordSight(s, 'comet', NOW + 5000);
    recordSight(s, 'nova', NOW + 9000);
    expect(s.sights.comet).toEqual({ count: 2, first: NOW, last: NOW + 5000 });
    expect(s.sights.nova).toEqual({ count: 1, first: NOW + 9000, last: NOW + 9000 });
    expect(s.sights.flare).toBeUndefined();
  });

  it('keeps the log across a save, and drops anything this build cannot read', () => {
    const s = at('planet');
    recordSight(s, 'meteors', NOW);
    const blob = JSON.parse(JSON.stringify(serialize(s))) as Record<string, unknown>;
    expect(deserialize(blob).sights).toEqual({ meteors: { count: 1, first: NOW, last: NOW } });

    blob.sights = {
      meteors: { count: 3, first: NOW, last: NOW - 10 },
      comet: { count: 0, first: NOW, last: NOW },
      flare: { count: 'many', first: NOW },
      unicorn: { count: 1, first: NOW, last: NOW },
    };
    expect(deserialize(blob).sights).toEqual({ meteors: { count: 3, first: NOW, last: NOW } });
    blob.sights = 'lots';
    expect(deserialize(blob).sights).toEqual({});
    delete blob.sights;
    expect(deserialize(blob).sights).toEqual({});
  });

  it('survives letting a star go: it is a lifetime record', () => {
    const s = at('yellowDwarf');
    s.totalMassEver = capOf(firstCloud()).mul(0.9995);
    recordSight(s, 'comet', NOW);
    expect(release(s, NOW)).not.toBeNull();
    expect(s.cloud).toBeNull();
    expect(s.sights).toEqual({ comet: { count: 1, first: NOW, last: NOW } });
  });
});

describe('at a living world', () => {
  const LIFE_KINDS = ['aurora', 'bloom', 'launch', 'lightning', 'milkySea'];
  const world = (ladder: number, world: 'ocean' | 'desert' = 'ocean') => ({ life: { ladder, world } });

  /** Between stars, with life on its world this far up its ladder. */
  function alive(rung: number): GameState {
    const s = at(null);
    s.playTime = 1e7;
    s.life = { star: 1, world: 'ocean', light: 2, seed: 7, origin: 'vents', leaves: 'green', beganAt: s.playTime - rungStart(rung) - 60, bornAt: NOW };
    return s;
  }

  it('has a comet, a stream or a wanderer pass, and nothing strike it', () => {
    const possible = possibleSights(at(null), false, world(0));
    for (const kind of ['comet', 'meteors', 'wanderer', 'nova', 'merger', 'aurora', 'lightning']) expect(possible).toContain(kind);
    expect(possible).not.toContain('impact');
    expect(possible).not.toContain('flare');
    expect(possible).not.toContain('torn');
  });

  it('brings each of its own from its rung', () => {
    expect(possibleSights(at(null), false, world(1.9))).not.toContain('bloom');
    expect(possibleSights(at(null), false, world(2))).toContain('bloom');
    expect(possibleSights(at(null), false, world(3.9))).not.toContain('milkySea');
    expect(possibleSights(at(null), false, world(4))).toContain('milkySea');
    expect(possibleSights(at(null), false, world(9.5))).not.toContain('launch');
    expect(possibleSights(at(null), false, world(9.8))).toContain('launch');
    expect(possibleSights(at(null), false, world(12, 'desert'))).toContain('launch');
  });

  it('keeps them to a living world', () => {
    for (const stage of ['planet', 'yellowDwarf'])
      for (const kind of LIFE_KINDS) expect(possibleSights(at(stage), false)).not.toContain(kind);
    expect(possibleSights(at(null), false).filter((kind) => LIFE_KINDS.includes(kind))).toEqual([]);
  });

  it('knows its world is in the middle between stars, without being told', () => {
    const possible = possibleSights(alive(10), false);
    expect(possible).toContain('launch');
    expect(possible).toContain('comet');
    expect(possible).not.toContain('impact');
    // And a visit is the game's to say: told there is no living world, there is none.
    expect(possibleSights(alive(10), false, { life: null })).not.toContain('launch');
  });

  it('with reduced motion, keeps only what holds still: an aurora, a bloom, a milky sea', () => {
    const possible = possibleSights(at(null), true, world(12));
    for (const kind of ['aurora', 'bloom', 'milkySea']) expect(possible).toContain(kind);
    for (const kind of ['lightning', 'launch', 'meteors', 'comet']) expect(possible).not.toContain(kind);
  });

  it('is busier than a run, but never a light show', () => {
    const possible = possibleSights(at(null), false, world(12));
    const perSecond = SIGHT_LIST.filter((def) => possible.includes(def.kind)).reduce((sum, def) => sum + 1 / def.every, 0);
    const minutes = (1 / perSecond + SIGHT_GAP) / 60;
    expect(minutes).toBeGreaterThan(5);
    expect(minutes).toBeLessThan(10);
  });

  it('names none of them in the Journal before there is life, unless one was seen', () => {
    const none = at('planet');
    const some = alive(3);
    some.hole = none.hole;
    for (const kind of LIFE_KINDS) {
      expect(isListed(SIGHTS[kind as keyof typeof SIGHTS], none)).toBe(false);
    }
    expect(isListed(SIGHTS.comet, none)).toBe(true);
    expect(isListed(SIGHTS.heard, none)).toBe(false);
    recordSight(none, 'aurora', NOW);
    expect(isListed(SIGHTS.aurora, none)).toBe(true);
  });
});
