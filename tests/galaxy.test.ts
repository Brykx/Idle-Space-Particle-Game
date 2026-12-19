import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GALAXY,
  KIND,
  SHARES,
  angularSpeed,
  armAngle,
  armPhase,
  classOfRecord,
  corotation,
  galaxyOf,
  populationOf,
  rotationSpeed,
  windingOf,
  youthWindow,
  type GalaxyPlace,
} from '../src/sim/galaxy';
import { STAGES } from '../src/sim/stages';
import type { StarRecord } from '../src/sim/sky';

const CLASSES = STAGES.filter((stage) => stage.spectral).map((stage) => stage.id);

/** A sky of `count` records, the classes in turn unless `classOf` says otherwise. */
function skyOf(count: number, classOf: (i: number) => number = (i) => i % CLASSES.length): StarRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Star ${i + 1}`,
    stage: CLASSES[classOf(i)] ?? 'redDwarf',
    orders: 3,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: 1_700_000_000_000 + i * 86_400_000,
    cloud: `Cloud ${i}`,
    hue: 214,
    trait: 'quiet' as const,
    x: 0.08 + 0.84 * ((i * 0.618034) % 1),
    y: 0.08 + 0.84 * ((i * 0.381966 + 0.2) % 1),
  }));
}

const GAP = (Math.PI * 2) / GALAXY.arms;

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);
}

describe('the galaxy', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is two trailing arms at fourteen degrees, turning more slowly than the stars inside them', () => {
    expect(GALAXY.arms).toBe(2);
    expect((GALAXY.pitch * 180) / Math.PI).toBeCloseTo(14, 6);
    // A logarithmic spiral: the same turn for every e-fold of radius, and backwards against the
    // turn further out, which is what makes it trailing.
    const turn = armAngle(GALAXY, 0.5 * Math.E) - armAngle(GALAXY, 0.5);
    expect(turn).toBeCloseTo(-windingOf(GALAXY), 9);
    expect(turn).toBeCloseTo(-1 / Math.tan((14 * Math.PI) / 180), 9);
    // The second arm is half a turn on from the first, and each crest is phase zero.
    expect(armAngle(GALAXY, 0.4, 1) - armAngle(GALAXY, 0.4, 0)).toBeCloseTo(Math.PI, 9);
    for (const r of [0.2, 0.5, 0.8]) {
      expect(armPhase(GALAXY, r, armAngle(GALAXY, r, 1, 0.7) + 1e-9, 0.7)).toBeCloseTo(0, 6);
      expect(armPhase(GALAXY, r, armAngle(GALAXY, r, 0, 0.7) + 0.3, 0.7)).toBeCloseTo(0.3, 6);
    }
    // The arms end inside corotation, so everything on them overtakes them: what a young star
    // leaves on is the arm's leading side.
    expect(corotation(GALAXY)).toBeGreaterThan(GALAXY.armOuter);
    for (const r of [GALAXY.armInner, 0.5, GALAXY.armOuter]) {
      expect(angularSpeed(GALAXY, r)).toBeGreaterThan(GALAXY.patternSpeed);
    }
  });

  it('turns on a flat rotation curve: the same speed everywhere outside the core, so the inside turns faster', () => {
    for (const r of [0.3, 0.5, 0.8, 1]) expect(rotationSpeed(GALAXY, r) / GALAXY.speed).toBeGreaterThan(0.99);
    expect(rotationSpeed(GALAXY, 0)).toBe(0);
    expect(angularSpeed(GALAXY, 0.3) * 0.3).toBeCloseTo(angularSpeed(GALAXY, 0.9) * 0.9, 3);
    expect(angularSpeed(GALAXY, 0.2)).toBeGreaterThan(angularSpeed(GALAXY, 0.8) * 3.9);
    // Solid inside the core: finite at the very middle.
    expect(Number.isFinite(angularSpeed(GALAXY, 0))).toBe(true);
    expect(angularSpeed(GALAXY, 1e-3)).toBeCloseTo(angularSpeed(GALAXY, 0), 2);
    // The outer disc turns once in about twenty-five minutes, slow enough to be calm.
    expect((Math.PI * 2) / angularSpeed(GALAXY, 1) / 60).toBeCloseTo(25, 0);
  });

  it('lets young stars get furthest past the arms in the inner disc, where they overtake them fastest', () => {
    const windows = [0.15, 0.3, 0.5, 0.7, 0.9].map((r) => youthWindow(GALAXY, r));
    for (let i = 1; i < windows.length; i++) expect(windows[i]).toBeLessThanOrEqual(windows[i - 1] as number);
    expect(Math.max(...windows)).toBeLessThanOrEqual(GALAXY.windowMax);
    expect(Math.min(...windows)).toBeGreaterThanOrEqual(GALAXY.windowMin);
    expect(windows[0]).toBeGreaterThan(windows[4] as number);
  });

  it('places every star, in order, from the record and the seed alone', () => {
    const random = vi.spyOn(Math, 'random');
    const sky = skyOf(40);
    const galaxy = galaxyOf(sky, 1234);
    expect(galaxy.stars.map((s) => s.id)).toEqual(sky.map((s) => s.id));
    for (const [i, place] of galaxy.stars.entries()) {
      expect(place.r).toBeGreaterThan(0.1);
      expect(place.r).toBeLessThan(1);
      expect(Number.isFinite(place.theta)).toBe(true);
      expect(place.skyX).toBe(sky[i]?.x);
      expect(place.skyY).toBe(sky[i]?.y);
      expect(place.classIndex).toBe(classOfRecord(sky[i] as StarRecord));
    }
    // The same save draws the same galaxy, without a single unseeded roll.
    expect(galaxyOf(sky, 1234)).toEqual(galaxy);
    expect(random).not.toHaveBeenCalled();
    // Another save puts the same stars elsewhere on the same arms.
    const other = galaxyOf(sky, 99);
    expect(other.stars.map((s) => s.theta)).not.toEqual(galaxy.stars.map((s) => s.theta));
    expect({ ...other.shape, seed: 0 }).toEqual({ ...galaxy.shape, seed: 0 });
    expect(other.shape.seed).not.toBe(galaxy.shape.seed);
  });

  it('gives no two saves the same star', () => {
    // Seed and id once combined so that save 0's first star was save 2's third.
    const angles = new Set<number>();
    for (let seed = 0; seed < 10; seed++) for (const place of galaxyOf(skyOf(5, () => 0), seed).stars) angles.add(place.theta);
    expect(angles.size).toBe(50);
  });

  it('reads each record as its class, from red dwarf to blue supergiant', () => {
    expect(CLASSES.map((stage) => classOfRecord({ stage }))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(classOfRecord({ stage: 'nothing like it' })).toBe(0);
  });

  it('puts the hot classes on the arms, each nearer the leading edge the hotter it is, and red dwarfs anywhere', () => {
    // Fifty of each class, each galaxy sky its own: placed together they would crowd each other off.
    const byClass = CLASSES.map((_, c) => {
      const places: GalaxyPlace[] = [];
      for (let seed = 0; seed < 10; seed++) places.push(...galaxyOf(skyOf(5, () => c), seed).stars);
      return places;
    });

    // Where a star is past its arm, as a share of how far the young stars there get.
    const share = (p: GalaxyPlace): number => p.phase / youthWindow(GALAXY, p.r);
    const means = byClass.map((places) => mean(places.map(share)));
    for (let c = 2; c < CLASSES.length; c++) expect(means[c]).toBeLessThan(means[c - 1] as number);

    for (let c = 1; c < CLASSES.length; c++) {
      for (const place of byClass[c] as GalaxyPlace[]) {
        // On an arm, and past its crest on the side it leaves by, never behind it.
        expect(place.arm).toBeGreaterThanOrEqual(0);
        expect(place.r).toBeGreaterThanOrEqual(GALAXY.armInner);
        expect(place.r).toBeLessThanOrEqual(GALAXY.armOuter);
        expect(place.phase).toBeGreaterThan(0);
        expect(place.phase).toBeLessThan(GAP);
        // The arm it is on is where its angle says it is.
        expect(armPhase(GALAXY, place.r, place.theta)).toBeCloseTo(place.phase, 6);
      }
    }
    // The blue ones are still among the young stars there: in the blue third of their window.
    for (const c of [5, 6]) for (const place of byClass[c] as GalaxyPlace[]) expect(share(place)).toBeLessThan(0.35);

    // A red dwarf is on no arm in particular: anywhere in the gap between two.
    const dwarfs = byClass[0] as GalaxyPlace[];
    expect(dwarfs.every((p) => p.arm === -1)).toBe(true);
    const quarters = [0, 0, 0, 0];
    for (const p of dwarfs) quarters[Math.min(3, Math.floor((p.phase / GAP) * 4))]! += 1;
    for (const q of quarters) expect(q).toBeGreaterThan(dwarfs.length * 0.12);
    expect(Math.max(...dwarfs.map((p) => p.r)) - Math.min(...dwarfs.map((p) => p.r))).toBeGreaterThan(0.4);
  });

  it('never moves a star already placed when another is made', () => {
    const sky = skyOf(50, (i) => (i * 3) % 7);
    const all = galaxyOf(sky, 77).stars;
    for (const k of [1, 10, 33, 49]) expect(galaxyOf(sky.slice(0, k), 77).stars).toEqual(all.slice(0, k));
  });

  it('keeps fifty stars far enough apart to read as fifty', () => {
    for (const seed of [1, 2, 3]) {
      const stars = galaxyOf(skyOf(50, (i) => [0, 0, 1, 1, 2, 2, 3, 4, 5, 6][i % 10] as number), seed).stars;
      let nearest = Infinity;
      for (let i = 0; i < stars.length; i++) {
        for (let j = i + 1; j < stars.length; j++) {
          const a = stars[i] as GalaxyPlace;
          const b = stars[j] as GalaxyPlace;
          const dx = a.r * Math.cos(a.theta) - b.r * Math.cos(b.theta);
          const dy = (a.r * Math.sin(a.theta) - b.r * Math.sin(b.theta)) * 0.6;
          nearest = Math.min(nearest, Math.hypot(dx, dy));
        }
      }
      expect(nearest).toBeGreaterThan(0.05);
    }
  });

  it('places nothing for an empty sky', () => {
    expect(galaxyOf([], 5).stars).toEqual([]);
  });
});

describe('the population', () => {
  afterEach(() => vi.restoreAllMocks());

  const N = 20_000;
  const all = populationOf(GALAXY, N);
  const kinds = Array.from({ length: N }, (_, i) => all.orbit[i * 4 + 3] as number);
  const radii = (kind: number): number[] =>
    kinds.flatMap((k, i) => (k === kind ? [Math.hypot(all.orbit[i * 4] as number, all.orbit[i * 4 + 2] as number)] : []));

  it('is drawn from the seed alone, and a smaller one is the start of a larger one', () => {
    const random = vi.spyOn(Math, 'random');
    const phone = populationOf(GALAXY, 6000);
    expect(random).not.toHaveBeenCalled();
    expect(phone.count).toBe(6000);
    expect(phone.orbit.length).toBe(6000 * 4);
    expect(phone.look.length).toBe(6000 * 4);
    expect(phone.start.length).toBe(6000 * 2);
    expect(Array.from(phone.orbit)).toEqual(Array.from(all.orbit.subarray(0, 6000 * 4)));
    expect(Array.from(phone.look)).toEqual(Array.from(all.look.subarray(0, 6000 * 4)));
    expect(Array.from(phone.start)).toEqual(Array.from(all.start.subarray(0, 6000 * 2)));
    expect(Array.from(populationOf({ ...GALAXY, seed: 5 }, 100).orbit)).not.toEqual(Array.from(all.orbit.subarray(0, 400)));
    expect(populationOf(GALAXY, 0).count).toBe(0);
  });

  it('holds each kind in its share', () => {
    for (const [name, kind] of Object.entries(KIND)) {
      const share = kinds.filter((k) => k === kind).length / N;
      expect(share).toBeCloseTo(SHARES[name as keyof typeof KIND], 1);
    }
  });

  it('puts the disc in an exponential disc, the young along the arms, and the bulge and halo round the middle', () => {
    // An exponential disc's mean radius is twice its scale length; cut off at four of them, as
    // this one is, about 1.7.
    const disc = radii(KIND.disc);
    expect(mean(disc)).toBeGreaterThan(GALAXY.scaleLength * 1.6);
    expect(mean(disc)).toBeLessThan(GALAXY.scaleLength * 1.85);
    expect(Math.max(...disc)).toBeLessThan(1.2);

    const young = kinds.flatMap((k, i) => (k === KIND.young ? [all.orbit[i * 4] as number] : []));
    expect(Math.min(...young)).toBeGreaterThanOrEqual(GALAXY.armInner * 0.85 - 1e-6);
    expect(Math.max(...young)).toBeLessThanOrEqual(GALAXY.armOuter * 1.02 + 1e-6);

    // The bulge is cut off, not clamped: nothing piles up in a shell at its edge.
    const bulge = radii(KIND.bulge);
    const edge = Math.max(...bulge);
    expect(edge).toBeLessThanOrEqual(0.32 + 1e-6);
    expect(bulge.filter((s) => s > edge * 0.97).length / bulge.length).toBeLessThan(0.03);
    expect(bulge.filter((s) => s < 0.1).length / bulge.length).toBeGreaterThan(0.5);

    const halo = radii(KIND.halo);
    expect(Math.min(...halo)).toBeGreaterThan(0.1);
    expect(Math.max(...halo)).toBeLessThan(GALAXY.halo + 1e-6);

    // Thin: the disc's height is a small fraction of its radius.
    const heights = kinds.flatMap((k, i) => (k === KIND.disc ? [Math.abs(all.orbit[i * 4 + 2] as number)] : []));
    expect(mean(heights)).toBeLessThan(0.04);
  });

  it('starts the disc spread evenly along the sky’s band, and the rest anywhere in the sky', () => {
    // Where along the band a disc star starts: its angle round the disc, times its spread.
    const along: number[] = [];
    for (let i = 0; i < N; i++) {
      const kind = kinds[i];
      const sx = all.start[i * 2] as number;
      const sy = all.start[i * 2 + 1] as number;
      if (kind === KIND.disc || kind === KIND.young) {
        along.push(Math.cos(all.orbit[i * 4 + 1] as number) * (all.look[i * 4 + 3] as number));
        expect(sx).toBe(0);
        expect(Math.abs(sy)).toBeLessThanOrEqual(1);
      } else {
        expect(Math.hypot(sx, sy)).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
    // Even along the band, as the sky's own band is.
    const bins = [0, 0, 0, 0];
    for (const a of along) bins[Math.min(3, Math.floor((a + 1) * 2))]! += 1;
    for (const b of bins) expect(b / along.length).toBeCloseTo(0.25, 1);
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < 4; k++) {
        const v = all.look[i * 4 + k] as number;
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
