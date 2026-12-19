import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, ParticlePool, type FieldGeometry } from '../src/render/pool';
import { ACCRETION_STAGES, STAGES } from '../src/sim/stages';

/**
 * The particle pool is pure arithmetic over typed arrays and imports nothing from Pixi, which
 * is the whole reason the renderer was split this way — the part with rules in it can be
 * tested without a browser.
 */

function geometry(width: number): FieldGeometry {
  const viewRadius = 600;
  return {
    centreX: 0,
    centreY: 0,
    viewRadius,
    spawnRadius: viewRadius * width,
    coreRadius: 30,
  };
}

/**
 * Put one particle at a given distance out, hold it there, and read its alpha.
 *
 * The pool hands out whichever slot its free list has next rather than index 0, so the live
 * one is found rather than assumed. Gravity is switched off and the position rewritten each
 * step so the particle stays where it is put while the fades settle.
 */
function alphaAt(distance: number, width: number): number {
  const pool = new ParticlePool(4);
  const geo = geometry(width);
  pool.spawn(geo, DEFAULT_TUNING, true);

  const i = [...pool.active].findIndex((live) => live === 1);
  expect(i, 'the pool handed out no particle').toBeGreaterThanOrEqual(0);

  const still = { ...DEFAULT_TUNING, gravity: 0 };
  for (let n = 0; n < 40; n++) {
    pool.x[i] = distance;
    pool.y[i] = 0;
    pool.vx[i] = 0;
    pool.vy[i] = 0;
    pool.update(0.05, geo, still);
  }
  return pool.alpha[i] as number;
}

describe('the field has an edge', () => {
  it('draws nothing much beyond where the stage says the matter is', () => {
    const inside = alphaAt(200, 0.45);
    const outside = alphaAt(560, 0.45);
    expect(inside).toBeGreaterThan(0.2);
    expect(outside).toBeLessThan(inside / 3);
  });

  it('leaves a full-width field alone right out to the corners', () => {
    // At width 1 the edge sits past the screen, so nothing visible should be touched by it.
    const near = alphaAt(200, 1);
    const far = alphaAt(590, 1);
    expect(far).toBeGreaterThan(near * 0.25);
  });
});

describe('a particle is visible for the whole of its life', () => {
  /**
   * Regression. A particle's life is the stage's `lifetime` times a random 0.7 to 1.3, and
   * the fade-in was computed against the stage figure rather than against the particle's own.
   * For the three in ten that drew a longer life than average that is a negative alpha, so
   * they were invisible for their first seconds — since the pool was written.
   */
  it('fades in from spawn however long it was given', () => {
    const geo = geometry(1);
    const pool = new ParticlePool(64);
    // Long enough that the random spread puts plenty of particles above the stage figure.
    const tuning = { ...DEFAULT_TUNING, gravity: 0, lifetime: 10 };

    pool.emit(1, 64, geo, tuning, 1);
    pool.update(0.5, geo, tuning);

    let live = 0;
    for (let i = 0; i < pool.capacity; i++) {
      if (pool.active[i] !== 1) continue;
      live += 1;
      expect(pool.alpha[i] as number, `particle ${i} alpha`).toBeGreaterThan(0);
      expect(pool.ttl[i] as number).toBeLessThanOrEqual(pool.life[i] as number);
    }
    expect(live, 'nothing spawned').toBeGreaterThan(10);
  });
});

describe('every stage declares a whole field', () => {
  it('narrows as the core climbs', () => {
    const widths = ACCRETION_STAGES.map((stage) => stage.look.width);
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i]!, ACCRETION_STAGES[i]!.name).toBeLessThanOrEqual(widths[i - 1]!);
    }
    expect(widths[0]).toBe(1);
    expect(widths[widths.length - 1]).toBeLessThan(0.6);
  });

  it('never asks for a field the core would not fit inside', () => {
    for (const stage of STAGES) {
      expect(stage.look.width, stage.name).toBeGreaterThan(0.2);
      expect(stage.look.width, stage.name).toBeLessThanOrEqual(1);
    }
  });
});

describe('the field moves the same at any frame rate', () => {
  /** Mulberry32, so every run of a test spawns the same particles. */
  function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The Dust stage's field: a fifteen-pixel core, and motes that spiral in slowly. */
  function dust(): { geo: FieldGeometry; tuning: typeof DEFAULT_TUNING } {
    const look = STAGES[0]!.look;
    const coreRadius = 14 + 50 * look.scale;
    return {
      geo: { centreX: 0, centreY: 0, viewRadius: 760, spawnRadius: 760 * look.width, coreRadius },
      tuning: { ...DEFAULT_TUNING, lifetime: look.lifetime, captureTangential: look.orbit, captureDrag: look.drag },
    };
  }

  /** How many of the same few hundred captured motes reach the core, stepped at a frame rate. */
  function landed(fps: number): number {
    const { geo, tuning } = dust();
    const pool = new ParticlePool(400);
    const random = Math.random;
    Math.random = seeded(99);
    try {
      for (let i = 0; i < 400; i++) pool.spawn(geo, tuning, true);
    } finally {
      Math.random = random;
    }
    let caught = 0;
    for (let t = 0; t < 40 && pool.liveCount > 0; t += 1 / fps) {
      pool.update(1 / fps, geo, tuning);
      caught += pool.drainAbsorbed();
    }
    return caught;
  }

  it('catches as many motes at Dust on a slow screen as on a fast one', () => {
    // A mote on its last turn round the dust core moves further in a frame than the core is
    // wide. Stepped once a frame, a 60 Hz screen caught a third of what a 144 Hz one did and a
    // 30 Hz one almost none.
    const fast = landed(144);
    expect(fast).toBeGreaterThan(80);
    // Down to four frames a second, which is as long a step as the field ever takes.
    for (const fps of [60, 30, 20, 8, 4]) expect(landed(fps)).toBeGreaterThan(fast * 0.88);
  });

  it('does not let anything step clean over the core', () => {
    const { geo, tuning } = dust();
    const pool = new ParticlePool(1);
    pool.spawn(geo, tuning, false);
    // Aimed straight through the middle, fast enough to cross it within one slow frame.
    pool.x[0] = 200;
    pool.y[0] = 0;
    pool.vx[0] = -20000;
    pool.vy[0] = 0;
    pool.update(1 / 20, geo, tuning);
    expect(pool.drainAbsorbed()).toBe(1);
    expect(pool.liveCount).toBe(0);
  });

  it('keeps a close flyby on its orbit through a slow frame rate', () => {
    const { geo, tuning } = dust();
    const gm = tuning.gravity;
    const pool = new ParticlePool(1);
    pool.spawn(geo, tuning, false);
    // From 600 pixels out, slow and aimed in: it swings round about 80 pixels from the centre.
    const r = 600;
    const orbital = Math.sqrt(gm / r);
    pool.x[0] = r;
    pool.y[0] = 0;
    pool.vx[0] = -0.4 * orbital;
    pool.vy[0] = 0.5 * orbital;
    pool.ttl[0] = 60;
    const energy = (): number => (pool.vx[0]! ** 2 + pool.vy[0]! ** 2) / 2 - gm / Math.hypot(pool.x[0]!, pool.y[0]!);
    const start = energy();
    let closest = Infinity;
    for (let t = 0; t < 8; t += 1 / 20) {
      pool.update(1 / 20, geo, tuning);
      closest = Math.min(closest, Math.hypot(pool.x[0]!, pool.y[0]!));
    }
    expect(pool.liveCount).toBe(1);
    expect(closest).toBeLessThan(120);
    expect(Math.abs((energy() - start) / start)).toBeLessThan(0.002);
  });
});

describe('a passing mass pulls the dust', () => {
  function field(): { pool: ParticlePool; place: (x: number, y: number) => number } {
    const pool = new ParticlePool(8);
    const geo = geometry(1);
    return {
      pool,
      place(x: number, y: number): number {
        // The pool hands out whichever slot is free; the new one is the one that was not live.
        const before = [...pool.active];
        pool.spawn(geo, DEFAULT_TUNING, false);
        const i = [...pool.active].findIndex((live, k) => live === 1 && before[k] === 0);
        pool.x[i] = x;
        pool.y[i] = y;
        pool.vx[i] = 0;
        pool.vy[i] = 0;
        return i;
      },
    };
  }

  it('draws what is within reach towards it, catches what comes too close, and leaves the rest', () => {
    const { pool, place } = field();
    const near = place(100, 0);
    const far = place(400, 0);
    const touching = place(4, 3);
    const caught = pool.pull(0, 0, 1e6, 200, 8, 0.05);
    expect(caught).toBe(1);
    expect(pool.active[touching]).toBe(0);
    expect(pool.vx[near]).toBeLessThan(0);
    expect(pool.vy[near]).toBeCloseTo(0, 9);
    expect(pool.vx[far]).toBe(0);
  });
});

describe('the field at a black hole', () => {
  /** Mulberry32, so every run of a test spawns the same particles. */
  function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Spawn `n` particles with Math.random seeded, and return the pool. */
  function spawned(n: number, tuning: typeof DEFAULT_TUNING, seed = 5): ParticlePool {
    const pool = new ParticlePool(n);
    const geo = geometry(1);
    const random = Math.random;
    Math.random = seeded(seed);
    try {
      for (let i = 0; i < n; i++) pool.spawn(geo, tuning, true);
    } finally {
      Math.random = random;
    }
    return pool;
  }

  /** Which way round each live particle is going: the sign of its angular momentum. */
  function senses(pool: ParticlePool): number[] {
    const out: number[] = [];
    for (let i = 0; i < pool.capacity; i++) {
      if (pool.active[i] !== 1) continue;
      out.push(Math.sign((pool.x[i] as number) * (pool.vy[i] as number) - (pool.y[i] as number) * (pool.vx[i] as number)));
    }
    return out;
  }

  it('sends nine in ten round one way, the way the disc turns, and either way on request', () => {
    for (const spin of [0.8, -0.8]) {
      const s = senses(spawned(2000, { ...DEFAULT_TUNING, spin }));
      const along = s.filter((v) => v === Math.sign(spin)).length / s.length;
      expect(along).toBeGreaterThan(0.87);
      expect(along).toBeLessThan(0.93);
    }
    const even = senses(spawned(2000, DEFAULT_TUNING));
    const half = even.filter((v) => v > 0).length / even.length;
    expect(half).toBeGreaterThan(0.45);
    expect(half).toBeLessThan(0.55);
  });

  it('spawns exactly what it always did when no way round is asked for', () => {
    const before = spawned(300, DEFAULT_TUNING, 11);
    const after = spawned(300, { ...DEFAULT_TUNING, spin: 0 }, 11);
    expect([...after.vx]).toEqual([...before.vx]);
    expect([...after.vy]).toEqual([...before.vy]);
    expect([...after.x]).toEqual([...before.x]);
    expect([...after.life]).toEqual([...before.life]);
  });

  /** A particle held still at a distance from a core of 140, with or without a fade from 224. */
  function heldAlpha(distance: number, fadeRadius?: number): number {
    const pool = new ParticlePool(2);
    const geo: FieldGeometry = { centreX: 0, centreY: 0, viewRadius: 600, spawnRadius: 600, coreRadius: 140, ...(fadeRadius ? { fadeRadius } : {}) };
    pool.spawn(geo, DEFAULT_TUNING, true);
    const i = [...pool.active].findIndex((live) => live === 1);
    const still = { ...DEFAULT_TUNING, gravity: 0 };
    for (let n = 0; n < 40; n++) {
      pool.x[i] = distance;
      pool.y[i] = 0;
      pool.vx[i] = 0;
      pool.vy[i] = 0;
      pool.update(0.05, geo, still);
    }
    return pool.alpha[i] as number;
  }

  it('fades what falls in over its last stretch, to nothing at the edge it is taken at', () => {
    const outside = heldAlpha(300, 224);
    expect(outside).toBeCloseTo(heldAlpha(300), 9);
    expect(heldAlpha(200, 224)).toBeLessThan(heldAlpha(200));
    expect(heldAlpha(150, 224)).toBeLessThan(heldAlpha(200, 224));
    expect(heldAlpha(141, 224)).toBeLessThan(0.01);
    // Without a fade, nothing changes: every other body's field is as it was.
    expect(heldAlpha(150)).toBeGreaterThan(0.2);
  });

  it('takes it in at the edge, as any core does, so nothing reaches the shadow', () => {
    const pool = new ParticlePool(1);
    const geo: FieldGeometry = { centreX: 0, centreY: 0, viewRadius: 600, spawnRadius: 600, coreRadius: 140, fadeRadius: 224 };
    pool.spawn(geo, DEFAULT_TUNING, true);
    pool.x[0] = 160;
    pool.y[0] = 0;
    pool.vx[0] = -2000;
    pool.vy[0] = 0;
    pool.update(1 / 30, geo, DEFAULT_TUNING);
    expect(pool.drainAbsorbed()).toBe(1);
  });
});
