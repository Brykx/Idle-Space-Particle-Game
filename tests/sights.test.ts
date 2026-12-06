import { describe, expect, it } from 'vitest';
import { D } from '../src/sim/numbers';
import { initialState, type GameState } from '../src/sim/state';
import { capOf, firstCloud } from '../src/sim/clouds';
import { release } from '../src/sim/sky';
import { deserialize, serialize } from '../src/sim/save';
import { stageAt, stageIndexById } from '../src/sim/stages';
import { SIGHTS, SIGHT_GAP, SIGHT_LIST, chanceIn, possibleSights, recordSight } from '../src/sim/sights';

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
  it('between stars, only the sky: a nova', () => {
    expect(possibleSights(at(null), false)).toEqual(['nova']);
  });

  it('with a body, comets and meteor streams too; flares only once it is a star', () => {
    expect(possibleSights(at('planet'), false).sort()).toEqual(['comet', 'meteors', 'nova']);
    expect(possibleSights(at('brownDwarf'), false)).not.toContain('flare');
    expect(possibleSights(at('redDwarf'), false).sort()).toEqual(['comet', 'flare', 'meteors', 'nova']);
  });

  it('with reduced motion, only what does not move', () => {
    expect(possibleSights(at('yellowDwarf'), true)).toEqual(['nova']);
  });
});

describe('how rare', () => {
  it('comes to about one sight every ten minutes of watching, all together', () => {
    const perSecond = SIGHT_LIST.reduce((sum, def) => sum + 1 / def.every, 0);
    const minutes = 1 / perSecond / 60;
    expect(minutes).toBeGreaterThan(6);
    expect(minutes).toBeLessThan(12);
    // And never two within minutes of each other.
    expect(SIGHT_GAP).toBeGreaterThanOrEqual(120);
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
      aurora: { count: 1, first: NOW, last: NOW },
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
