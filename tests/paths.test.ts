import { describe, expect, it } from 'vitest';
import { barker, barkerTime, hyperbolicAnomaly } from '../src/render/paths';
import { SPIN, viewToBody } from '../src/render/shading';

/**
 * The sights move on real orbits: a comet on a parabola timed by Barker's equation, a wanderer
 * on a hyperbola timed by Kepler's. And a scar is put on the surface by the same turn the
 * shader makes, or it would drift off the spot that was struck.
 */

describe("a comet's clock", () => {
  it("inverts Barker's equation wherever the comet is", () => {
    for (const d of [-6, -2, -0.5, 0, 0.3, 1, 4, 9]) expect(barker(barkerTime(d))).toBeCloseTo(d, 9);
  });

  it('spends longer far out than close in, as anything falling does', () => {
    // Equal stretches of path, one near the body and one far out.
    const near = barkerTime(0.5) - barkerTime(0);
    const far = barkerTime(4.5) - barkerTime(4);
    expect(far).toBeGreaterThan(near * 10);
  });
});

describe("a wanderer's clock", () => {
  it("solves Kepler's equation for a hyperbola, close in and far out", () => {
    for (const e of [1.2, 1.5, 2.4]) {
      for (const m of [-80, -7, -0.4, 0, 0.1, 3, 60]) {
        const h = hyperbolicAnomaly(e, m);
        expect(e * Math.sinh(h) - h).toBeCloseTo(m, 7);
      }
    }
  });
});

describe('a scar stays where it struck', () => {
  it('turns a view direction into the body by a rotation, which keeps it a unit vector', () => {
    const v: [number, number, number] = [0.3, -0.4, Math.sqrt(1 - 0.09 - 0.16)];
    for (const kind of ['rock', 'world', 'gas', 'ember'] as const) {
      const b = viewToBody(kind, 12.5, v);
      expect(Math.hypot(...b)).toBeCloseTo(1, 9);
    }
  });

  it('comes back to the same spot after one whole turn of the body', () => {
    const v: [number, number, number] = [0, 0, 1];
    for (const kind of ['rock', 'world', 'gas', 'ember'] as const) {
      const turn = (Math.PI * 2) / SPIN[kind][0];
      const now = viewToBody(kind, 3, v);
      const later = viewToBody(kind, 3 + turn, v);
      for (let i = 0; i < 3; i++) expect(later[i]).toBeCloseTo(now[i] as number, 6);
      // And not before: half a turn on, the middle of the face is somewhere else on the body.
      const half = viewToBody(kind, 3 + turn / 2, v);
      expect(Math.hypot(half[0] - now[0], half[1] - now[1], half[2] - now[2])).toBeGreaterThan(0.5);
    }
  });
});
