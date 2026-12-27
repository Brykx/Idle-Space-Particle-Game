import { describe, expect, it } from 'vitest';
import {
  FIRST_LIFE_GLINTS,
  FIRST_LIFE_REACH,
  FIRST_LIFE_SHEEN,
  LIFE_FREEZES,
  LOCK_SECONDS,
  YEAR,
  freezeAt,
  glintBrightness,
  glintGeneration,
  groundAngle,
  leafColours,
  lockAt,
  seasonAt,
  sunLight,
  unpackRgb,
  worldLifeLook,
  type WorldLifeLook,
  type WorldLifeSpec,
} from '../src/render/lifeLook';
import { LAST_RUNG, rungIndexById } from '../src/sim/life';
import { stageAt } from '../src/sim/stages';
import { lightStage } from '../src/sim/life';

/**
 * The look of life is a pure function of where life is on its ladder. These hold it to the
 * table in docs/life.md, section 6, and to the one rule that matters most for something that
 * changes over three weeks: it never jumps.
 */

const spec = (ladder: number, over: Partial<WorldLifeSpec> = {}): WorldLifeSpec => ({
  ladder,
  seconds: 0,
  light: 2,
  origin: 'vents',
  leaves: 'green',
  seed: 7,
  ...over,
});

const NUMBERS: Array<keyof WorldLifeLook> = [
  'glints',
  'glintFade',
  'sheen',
  'sheenReach',
  'mats',
  'haze',
  'clear',
  'rust',
  'ice',
  'deep',
  'weed',
  'reefs',
  'cover',
  'forest',
  'flowers',
  'fire',
  'lights',
  'leaving',
];

const luminance = (c: number): number => {
  const [r, g, b] = unpackRgb(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('the freezes', () => {
  it('are where the game says them', () => {
    expect(LIFE_FREEZES).toEqual([
      { at: 3.45, width: 0.3 },
      { at: 5.3, width: 0.12 },
      { at: 5.72, width: 0.12 },
    ]);
  });

  it('peak at their places and are gone outside them', () => {
    for (const { at, width } of LIFE_FREEZES) {
      expect(freezeAt(at)).toBeCloseTo(1, 9);
      expect(freezeAt(at - width - 1e-6)).toBe(0);
      expect(freezeAt(at + width + 1e-6)).toBe(0);
      expect(freezeAt(at - width / 2)).toBeCloseTo(freezeAt(at + width / 2), 9);
    }
    expect(freezeAt(0)).toBe(0);
    expect(freezeAt(4.5)).toBe(0);
    expect(freezeAt(9)).toBe(0);
  });

  it('swell and recede smoothly, with no step anywhere', () => {
    let last = freezeAt(0);
    for (let l = 0.001; l < 7; l += 0.001) {
      const now = freezeAt(l);
      expect(Math.abs(now - last)).toBeLessThan(0.02);
      last = now;
    }
  });

  it('drive the ice on the world', () => {
    expect(worldLifeLook(spec(3.45)).ice).toBeCloseTo(1, 6);
    expect(worldLifeLook(spec(3.0)).ice).toBe(0);
    expect(worldLifeLook(spec(5.72)).ice).toBeCloseTo(1, 6);
  });
});

describe('the light of its star', () => {
  it('takes a yellow dwarf as nearly white, as an eye that grew up under one does', () => {
    const yellow = sunLight(stageAt(lightStage(2)).look.core);
    for (const v of yellow) expect(v).toBeGreaterThan(0.9);
  });

  it('is warmer the cooler the star, and never dark', () => {
    const [red, orange, yellow] = [0, 1, 2].map((light) => sunLight(stageAt(lightStage(light)).look.core));
    for (const c of [red, orange, yellow]) {
      for (const v of c!) {
        expect(v).toBeGreaterThan(0.45);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(red![2]).toBeLessThan(orange![2]);
    expect(orange![2]).toBeLessThan(yellow![2]);
    expect(red![1]).toBeLessThan(yellow![1]);
  });
});

describe('First Life hands over to the ladder without a pop', () => {
  it('starts the ladder where the moment leaves it', () => {
    const look = worldLifeLook(spec(0));
    expect(look.glints).toBe(FIRST_LIFE_GLINTS);
    expect(look.sheen).toBe(FIRST_LIFE_SHEEN);
    expect(look.sheenReach).toBe(FIRST_LIFE_REACH);
    expect(look.glintFade).toBe(1);
  });

  it('doubles the glints: one, then two, four, eight, sixteen', () => {
    expect([0, 1, 2, 3, 4, 7, 8, 15].map(glintGeneration)).toEqual([0, 1, 2, 2, 3, 3, 4, 4]);
    const lit = (g: number): number => Array.from({ length: 16 }, (_, i) => glintBrightness(g, i)).filter((b) => b >= 1).length;
    expect([1, 2, 3, 4, 5].map(lit)).toEqual([1, 2, 4, 8, 16]);
    expect(glintBrightness(0.5, 0)).toBe(0.5);
    expect(glintBrightness(0.5, 1)).toBe(0);
  });
});

describe('the world climbs the ladder smoothly', () => {
  for (const light of [0, 1, 2]) {
    it(`never jumps, under light ${light}`, () => {
      let last = worldLifeLook(spec(0, { light }));
      for (let l = 0.002; l <= LAST_RUNG; l += 0.002) {
        const now = worldLifeLook(spec(l, { light }));
        for (const key of NUMBERS) {
          expect(Math.abs((now[key] as number) - (last[key] as number)), `${key} at ${l.toFixed(3)}`).toBeLessThan(0.03);
        }
        last = now;
      }
    });
  }

  it('follows the table', () => {
    const at = (id: string, through = 0.5): WorldLifeLook => worldLifeLook(spec(rungIndexById(id) + through));
    // Cells: a sheen in the shallows, everywhere by the end of it.
    expect(at('cells', 0.9).sheen).toBeGreaterThan(0.9);
    expect(at('cells', 0.9).sheenReach).toBeGreaterThan(3);
    // Light: mats, and an orange haze over everything.
    expect(at('light', 0.7).mats).toBe(1);
    expect(at('light', 0.7).haze).toBeGreaterThan(0.9);
    expect(at('light', 0.7).sheen).toBe(0);
    // Oxygen: the haze clears, the limb turns blue, the land rusts.
    expect(at('oxygen', 0.8).haze).toBe(0);
    expect(at('oxygen', 0.8).clear).toBe(1);
    expect(at('oxygen', 0.8).rust).toBe(1);
    expect(at('cells').clear).toBe(0);
    // Complex Cells, Bodies, Eyes: the seas, the weed, the reefs.
    expect(at('complexCells', 0.8).deep).toBe(1);
    expect(at('bodies', 0.6).weed).toBe(1);
    expect(at('eyes', 0.6).reefs).toBe(1);
    expect(at('complexCells').weed).toBe(0);
    // Land: nothing on it before, cover by the end, then forests and flowers.
    expect(at('eyes', 0.99).cover).toBe(0);
    expect(at('land', 0.95).cover).toBe(1);
    expect(at('flowers', 0.5).flowers).toBe(1);
    expect(at('land', 0.2).flowers).toBe(0);
    // Minds: fire on the night side, and later the lights.
    expect(at('flowers', 0.99).fire).toBe(0);
    expect(at('minds', 0.4).fire).toBe(1);
    expect(at('minds', 0.4).lights).toBe(0);
    expect(at('leaving', 0.3).lights).toBe(1);
    // Leaving counts from its rung.
    expect(at('minds', 0.99).leaving).toBe(0);
    expect(at('leaving', 0.5).leaving).toBeCloseTo(0.5, 9);
  });
});

describe('the colour of what eats light', () => {
  it('is green or purple, and darker under a red dwarf', () => {
    const green = leafColours('green', 2);
    const purple = leafColours('purple', 2);
    const [gr, gg] = unpackRgb(green.leaf);
    const [pr, pg, pb] = unpackRgb(purple.leaf);
    expect(gg).toBeGreaterThan(gr);
    expect(pr).toBeGreaterThan(pg);
    expect(pb).toBeGreaterThan(pg);
    for (const leaves of ['green', 'purple'] as const) {
      const red = leafColours(leaves, 0);
      const orange = leafColours(leaves, 1);
      const yellow = leafColours(leaves, 2);
      expect(luminance(red.leaf)).toBeLessThan(luminance(orange.leaf));
      expect(luminance(orange.leaf)).toBeLessThan(luminance(yellow.leaf));
      // A red dwarf's forests are nearly black.
      expect(luminance(red.forest)).toBeLessThan(0.08);
    }
  });
});

describe('the turning world', () => {
  it('turns at its usual pace round a yellow or an orange dwarf', () => {
    for (const light of [1, 2]) {
      const a = groundAngle(1000, light, 0.4);
      const b = groundAngle(1010, light, 0.4);
      expect(((b - a + Math.PI * 4) % (Math.PI * 2)) / 10).toBeCloseTo(0.05, 9);
      expect(lockAt(1e6, light)).toBe(0);
    }
  });

  it('slows round a red dwarf until one side always faces it', () => {
    expect(lockAt(0, 0)).toBe(0);
    expect(lockAt(LOCK_SECONDS, 0)).toBe(1);
    const settle = 1.234;
    expect(groundAngle(LOCK_SECONDS, 0, settle)).toBeCloseTo(settle, 9);
    expect(groundAngle(LOCK_SECONDS * 3, 0, settle)).toBeCloseTo(settle, 9);
    // At First Life it is still turning at the usual pace, and it slows without a jolt.
    const rate = (s: number): number => {
      const d = groundAngle(s + 0.5, 0, settle) - groundAngle(s - 0.5, 0, settle);
      return ((d + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    };
    expect(rate(1)).toBeCloseTo(0.05, 4);
    expect(rate(LOCK_SECONDS / 2)).toBeCloseTo(0.05 * 0.25, 4);
    expect(Math.abs(rate(LOCK_SECONDS - 1))).toBeLessThan(1e-6);
  });

  it('has seasons, a year of a few minutes, and none once locked', () => {
    expect(seasonAt(YEAR / 4, 2).season).toBeCloseTo(1, 9);
    expect(seasonAt(YEAR / 4 + YEAR, 2).season).toBeCloseTo(1, 6);
    expect(seasonAt((YEAR * 3) / 4, 2).season).toBeCloseTo(-1, 9);
    expect(YEAR).toBeGreaterThanOrEqual(120);
    expect(YEAR).toBeLessThanOrEqual(600);
    expect(Math.abs(seasonAt(LOCK_SECONDS + YEAR / 4, 0).season)).toBe(0);
    expect(worldLifeLook(spec(5, { light: 0, seconds: LOCK_SECONDS * 2 })).lock).toBe(1);
  });
});
