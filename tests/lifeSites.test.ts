import { describe, expect, it } from 'vitest';
import {
  GLINTS,
  WORLD_LANDS,
  WORLD_SEED,
  apart,
  bodyToView,
  coastLevel,
  fbm4,
  landAt,
  lifeSite,
  noise3,
  viewToBodyAt,
  type Vec3,
} from '../src/render/lifeSites';
import { viewToBody } from '../src/render/shading';

/**
 * The CPU's copy of the world's noise, and where it puts life on a world. The shader cannot be
 * run here, so these hold the copy to the shader's own conventions and the places to the coasts.
 */

const OCEAN = 0.08;
const DESERT = -0.16;

function sphere(n: number): Vec3[] {
  const out: Vec3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - y * y);
    out.push([Math.cos(golden * i) * r, y, Math.sin(golden * i) * r]);
  }
  return out;
}

describe('the noise', () => {
  it('stays in range and is the same every time', () => {
    for (let i = 0; i < 200; i++) {
      const v = noise3(i * 0.37, i * 0.11 - 3, 5 - i * 0.07);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(fbm4(1.1, 2.2, 3.3)).toBe(fbm4(1.1, 2.2, 3.3));
  });

  it('turns the world the way the shader does', () => {
    const view: Vec3 = [0.3, -0.4, Math.sqrt(1 - 0.25)];
    for (const time of [0, 12.5, 400]) {
      const ours = viewToBodyAt(view, time * 0.05 + WORLD_SEED);
      const theirs = viewToBody('world', time, view);
      for (let i = 0; i < 3; i++) expect(ours[i]).toBeCloseTo(theirs[i] as number, 9);
      const back = bodyToView(ours, time * 0.05 + WORLD_SEED);
      for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(view[i] as number, 9);
    }
  });
});

describe("every world's coasts", () => {
  const points = sphere(3000);
  for (const offset of WORLD_LANDS) {
    it(`leave land and sea at offset ${offset}`, () => {
      const lands = points.map((b) => landAt(b, WORLD_SEED + offset));
      // An ocean world: a scatter of high ground. A desert: a few basins of sea.
      const oceanLand = lands.filter((l) => l > coastLevel(OCEAN)).length / points.length;
      const desertSea = lands.filter((l) => l < coastLevel(DESERT)).length / points.length;
      expect(oceanLand).toBeGreaterThan(0.18);
      expect(oceanLand).toBeLessThan(0.33);
      expect(desertSea).toBeGreaterThan(0.04);
      expect(desertSea).toBeLessThan(0.13);
    });
  }
});

describe('where life begins', () => {
  for (const land of [WORLD_LANDS[0]!, WORLD_LANDS[3]!]) {
    it(`puts the pools on a shore, and their glints along it (land ${land})`, () => {
      const site = lifeSite({ origin: 'pools', sea: DESERT, land, seed: 5 });
      expect(Math.abs(landAt(site.at, WORLD_SEED + land) - coastLevel(DESERT))).toBeLessThan(0.015);
      expect(site.glints).toHaveLength(GLINTS);
      const near = site.glints.filter((g) => Math.abs(landAt(g, WORLD_SEED + land) - coastLevel(DESERT)) < 0.05);
      expect(near.length).toBeGreaterThanOrEqual(12);
      for (let i = 0; i < site.glints.length; i++) {
        for (let j = 0; j < i; j++) expect(apart(site.glints[i]!, site.glints[j]!)).toBeGreaterThan(0.03);
      }
    });

    it(`puts the vents in the deep, not far from shallows (land ${land})`, () => {
      const site = lifeSite({ origin: 'vents', sea: OCEAN, land, seed: 5 });
      expect(landAt(site.at, WORLD_SEED + land)).toBeLessThan(0.38 + OCEAN + 1e-9);
      const deep = site.glints.filter((g) => landAt(g, WORLD_SEED + land) < 0.42 + OCEAN);
      expect(deep.length).toBeGreaterThanOrEqual(12);
      // Away from the poles' ice.
      expect(Math.abs(site.at[1])).toBeLessThan(0.5);
    });
  }

  it('is the same place every time, and takes a preference', () => {
    const a = lifeSite({ origin: 'pools', sea: OCEAN, land: 0, seed: 9 });
    const b = lifeSite({ origin: 'pools', sea: OCEAN, land: 0, seed: 9 });
    expect(a).toEqual(b);
    const right = lifeSite({ origin: 'pools', sea: OCEAN, land: 0, seed: 9 }, (p) => p[0]);
    const left = lifeSite({ origin: 'pools', sea: OCEAN, land: 0, seed: 9 }, (p) => -p[0]);
    expect(right.at[0]).toBeGreaterThan(left.at[0]);
  });
});
