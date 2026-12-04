import { describe, expect, it } from 'vitest';
import { D } from '../src/sim/numbers';
import { initialState, type GameState } from '../src/sim/state';
import { capOf, drawOffers, firstCloud, type Cloud } from '../src/sim/clouds';
import { release } from '../src/sim/sky';
import { deserialize, serialize } from '../src/sim/save';
import { IGNITION_STAGE, STAGES, stageAt, stageIndexById } from '../src/sim/stages';
import {
  FORK_STAGE,
  chooseFork,
  giantOf,
  openFork,
  systemAt,
  systemWords,
  worldOf,
} from '../src/sim/system';

/**
 * The forks and the system round the body: cosmetic, recorded, and never in the way. These
 * hold the rules that make them so — every fork already has an answer, only the open one can
 * be changed, and what you chose is kept with the star.
 */

const NOW = 1_700_000_000_000;

/** A run at a given stage of the ladder. */
function at(stageId: string, cloud: Cloud = firstCloud()): GameState {
  const s = initialState(NOW);
  s.cloud = { ...cloud };
  const threshold = stageAt(stageIndexById(stageId)).threshold;
  s.totalMassEver = (threshold ?? D(1)).mul(1.5);
  s.mass = s.totalMassEver;
  s.stageSeen = stageIndexById(stageId);
  s.rebasedStage = s.stageSeen;
  return s;
}

describe('a fork', () => {
  it("always has an answer, the cloud's own, and about half of clouds lean each way", () => {
    const clouds = drawOffers(42, 0, 400, 6);
    const oceans = clouds.filter((c) => worldOf(c) === 'ocean').length;
    const rings = clouds.filter((c) => giantOf(c) === 'rings').length;
    expect(oceans / clouds.length).toBeGreaterThan(0.4);
    expect(oceans / clouds.length).toBeLessThan(0.6);
    expect(rings / clouds.length).toBeGreaterThan(0.4);
    expect(rings / clouds.length).toBeLessThan(0.6);
    // And the two leanings are not the same coin.
    const same = clouds.filter((c) => (worldOf(c) === 'ocean') === (giantOf(c) === 'rings')).length;
    expect(same / clouds.length).toBeGreaterThan(0.35);
    expect(same / clouds.length).toBeLessThan(0.65);
  });

  it('is open only while the body is at its stage', () => {
    const cloud = firstCloud();
    for (let stage = 0; stage < STAGES.length; stage++) {
      const open = openFork(cloud, stage);
      if (stage === FORK_STAGE.world) expect(open).toBe('world');
      else if (stage === FORK_STAGE.giant) expect(open).toBe('giant');
      else expect(open).toBeNull();
    }
    expect(openFork(null, FORK_STAGE.world)).toBeNull();
  });

  it('takes an answer only at its own stage, and only one of its own', () => {
    const planet = at('planet');
    expect(chooseFork(planet, 'giant', 'rings')).toBe(false);
    expect(chooseFork(planet, 'world', 'rings')).toBe(false);
    expect(chooseFork(planet, 'world', 'lava')).toBe(false);
    expect(chooseFork(planet, 'world', 'desert')).toBe(true);
    expect(worldOf(planet.cloud as Cloud)).toBe('desert');
    // And can be changed back while it is still open.
    expect(chooseFork(planet, 'world', 'ocean')).toBe(true);
    expect(worldOf(planet.cloud as Cloud)).toBe('ocean');

    const giant = at('gasGiant');
    expect(chooseFork(giant, 'world', 'desert')).toBe(false);
    expect(chooseFork(giant, 'giant', 'moons')).toBe(true);
    expect(giantOf(giant.cloud as Cloud)).toBe('moons');
    // Choosing one leaves the other as it was.
    expect(giant.cloud?.forks?.world).toBeUndefined();
  });
});

describe('the system round the body', () => {
  it('gathers a moon at the protoplanet and another at the planet, and nothing before', () => {
    const cloud = firstCloud();
    for (let stage = 0; stage < stageIndexById('protoplanet'); stage++) {
      expect(systemAt(cloud, stage)).toEqual({ moons: 0, rings: false });
    }
    expect(systemAt(cloud, stageIndexById('protoplanet'))).toEqual({ moons: 1, rings: false });
    expect(systemAt(cloud, stageIndexById('planet'))).toEqual({ moons: 2, rings: false });
    expect(systemAt(null, stageIndexById('planet'))).toEqual({ moons: 0, rings: false });
  });

  it('keeps rings or a family of moons from the giant on, and loses the rings at ignition', () => {
    const ringed: Cloud = { ...firstCloud(), forks: { giant: 'rings' } };
    const moony: Cloud = { ...firstCloud(), forks: { giant: 'moons' } };
    for (const id of ['gasGiant', 'brownDwarf']) {
      expect(systemAt(ringed, stageIndexById(id))).toEqual({ moons: 2, rings: true });
      expect(systemAt(moony, stageIndexById(id))).toEqual({ moons: 5, rings: false });
    }
    for (let stage = IGNITION_STAGE; stage < STAGES.length; stage++) {
      expect(systemAt(ringed, stage).rings).toBe(false);
      // The moons stay: from First Light they are the new star's planets.
      expect(systemAt(ringed, stage).moons).toBe(2);
      expect(systemAt(moony, stage).moons).toBe(5);
    }
  });
});

describe('a star remembers its forks', () => {
  it('records what was chosen, and what the cloud chose where nobody did', () => {
    const cloud: Cloud = { ...firstCloud(), forks: { world: 'desert' } };
    const s = at('yellowDwarf', cloud);
    s.totalMassEver = capOf(cloud).mul(0.9995);
    const done = release(s, NOW);
    expect(done).not.toBeNull();
    expect(done?.star.world).toBe('desert');
    expect(done?.star.giant).toBe(giantOf(cloud));
  });

  it('keeps them across a save, and drops answers this build does not have', () => {
    const s = at('gasGiant', { ...firstCloud(), forks: { world: 'ocean', giant: 'moons' } });
    const back = deserialize(JSON.parse(JSON.stringify(serialize(s))));
    expect(back.cloud?.forks).toEqual({ world: 'ocean', giant: 'moons' });

    const blob = JSON.parse(JSON.stringify(serialize(s))) as { cloud: { forks: unknown } };
    blob.cloud.forks = { world: 'lava', giant: 'moons', extra: 1 };
    expect(deserialize(blob).cloud?.forks).toEqual({ giant: 'moons' });
    blob.cloud.forks = 'rings';
    expect(deserialize(blob).cloud?.forks).toBeUndefined();
  });

  it('says them in a line for the sky list, and nothing for stars made before forks', () => {
    expect(systemWords('ocean', 'rings')).toBe('An ocean world, then a ringed giant');
    expect(systemWords('desert', 'moons')).toBe('A desert world, then a giant with five moons');
    expect(systemWords(undefined, undefined)).toBe('');
  });
});
