import { describe, expect, it } from 'vitest';
import { deflection, lensSample, lensSource, STRONG, unstrain, WEAK } from '../src/render/deflection';

/**
 * The lens's arithmetic, held to the physics it stands for. The shader draws with the same
 * numbers (`lens.ts` builds its GLSL from these constants), so what holds here holds on screen.
 */

const ROOT27 = Math.sqrt(27);

/**
 * The exact Schwarzschild deflection of a ray passing at x shadow radii, in radians, by
 * quadrature: 2 ∫ du / sqrt(1/b² - u² + 2u³) - π from u = 0 to the turning point, with G = M = 1.
 * Written out here rather than imported, so the fit is checked against something it was not
 * built from.
 */
function exactDeflection(x: number): number {
  const b = x * ROOT27;
  // The turning point: the largest root of r³ - b²r + 2b² = 0, which lies between 3 and b.
  const cubic = (r: number): number => r * r * r - b * b * r + 2 * b * b;
  let lo = 3;
  let hi = b;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (cubic(mid) < 0) lo = mid;
    else hi = mid;
  }
  const u0 = 1 / hi;
  const g = (u: number): number => 1 / (b * b) - u * u + 2 * u * u * u;
  // u = u0 (1 - t²) takes the inverse square root at the turning point out of the integrand.
  const f = (t: number): number => {
    if (t === 0) return (2 * u0) / Math.sqrt((2 * u0 - 6 * u0 * u0) * u0);
    const u = u0 * (1 - t * t);
    return (2 * u0 * t) / Math.sqrt(Math.max(1e-300, g(u)));
  };
  const simpson = (a: number, c: number, fa: number, fm: number, fc: number): number => ((c - a) / 6) * (fa + 4 * fm + fc);
  const adapt = (a: number, c: number, fa: number, fm: number, fc: number, whole: number, tol: number, depth: number): number => {
    const m = (a + c) / 2;
    const flm = f((a + m) / 2);
    const frm = f((m + c) / 2);
    const left = simpson(a, m, fa, flm, fm);
    const right = simpson(m, c, fm, frm, fc);
    if (depth > 40 || Math.abs(left + right - whole) < 15 * tol) return left + right + (left + right - whole) / 15;
    return adapt(a, m, fa, flm, fm, left, tol / 2, depth + 1) + adapt(m, c, fm, frm, fc, right, tol / 2, depth + 1);
  };
  const fa = f(0);
  const fm = f(0.5);
  const fc = f(1);
  return 2 * adapt(0, 1, fa, fm, fc, simpson(0, 1, fa, fm, fc), 1e-10, 0) - Math.PI;
}

describe('the bending', () => {
  it('runs to the weak field far out: 4GM/(c²b)', () => {
    for (const x of [200, 1000, 5000]) {
      const weak = 4 / (ROOT27 * x);
      expect(Math.abs(deflection(x) / weak - 1)).toBeLessThan(2 / x);
    }
    expect(WEAK).toBeCloseTo(0.2302, 4);
  });

  it('meets the strong field at the edge of the shadow', () => {
    expect(STRONG).toBeCloseTo(0.17, 3);
    // -ln(x - 1) - 0.4002 as x comes down to 1 (Bozza 2002).
    for (const e of [1e-4, 1e-6]) expect(deflection(1 + e) + Math.log(e)).toBeCloseTo(-0.4002, 3);
    expect(deflection(1)).toBe(Infinity);
    expect(deflection(0.5)).toBe(Infinity);
  });

  it('is within 0.02 radians of the exact integral everywhere outside the shadow', () => {
    for (let x = 1.002; x < 60; x *= 1.03) {
      const exact = exactDeflection(x);
      expect(Math.abs(deflection(x) - exact), `x = ${x.toFixed(4)}`).toBeLessThan(0.02);
      expect(Math.abs(deflection(x) / exact - 1), `x = ${x.toFixed(4)}`).toBeLessThan(0.012);
    }
  });

  it('bends less the further out a ray passes', () => {
    let last = Infinity;
    for (let x = 1.0001; x < 100; x *= 1.01) {
      const a = deflection(x);
      expect(a).toBeLessThan(last);
      expect(a).toBeGreaterThan(0);
      last = a;
    }
  });
});

describe('the lens', () => {
  const centre = { x: 500, y: 320 };

  it('lands the sky exactly where it was at strength 0', () => {
    for (let py = 0; py <= 640; py += 37) {
      for (let px = 0; px <= 1000; px += 41) {
        const at = lensSample(px, py, centre, 46, 0);
        if (Math.hypot(px - centre.x, py - centre.y) < 46) {
          expect(at).toBeNull();
          continue;
        }
        expect(at).not.toBeNull();
        expect(at!.x).toBeCloseTo(px, 9);
        expect(at!.y).toBeCloseTo(py, 9);
      }
    }
  });

  it('maps each ray to a different point of the sky, in order, at every strength', () => {
    for (const k of [0, 0.6, 2, 4.5, 8]) {
      let last = -Infinity;
      for (let x = 1.0001; x < 40; x *= 1.005) {
        const source = lensSource(x, k);
        expect(source, `k = ${k}, x = ${x}`).toBeGreaterThan(last);
        last = source;
      }
    }
  });

  it('puts the Einstein ring at about 2.2 shadow radii at full strength, mirrored inside it', () => {
    let lo = 1.001;
    let hi = 10;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (lensSource(mid, 4.5) < 0) lo = mid;
      else hi = mid;
    }
    expect(lo).toBeGreaterThan(2.1);
    expect(lo).toBeLessThan(2.3);
    // Inside the ring the sky seen to the right of the hole is the sky to its left.
    const inside = lensSample(centre.x + 1.5 * 46, centre.y, centre, 46, 4.5);
    expect(inside!.x).toBeLessThan(centre.x);
    // And far out the lens barely moves anything: under a shadow radius at twenty of them.
    const far = lensSample(centre.x + 20 * 46, centre.y, centre, 46, 4.5);
    expect(centre.x + 20 * 46 - far!.x).toBeLessThan(46);
  });

  it('is black inside the shadow and nowhere else', () => {
    expect(lensSample(centre.x + 45, centre.y, centre, 46, 4.5)).toBeNull();
    expect(lensSample(centre.x + 47, centre.y, centre, 46, 4.5)).not.toBeNull();
    expect(lensSample(centre.x, centre.y, centre, 46, 4.5)).toBeNull();
  });
});

describe('the ringdown', () => {
  it('leaves everything where it was with no strain', () => {
    expect(unstrain(1.3, -0.4, 0)).toEqual([1.3, -0.4]);
  });

  it('rings the shadow as cos 2φ, and the far sky hardly at all', () => {
    const h = 0.06;
    // Seen along x the shadow is stretched, along y squeezed, and the other way round at -h.
    expect(lensSample(500 + 47.5, 320, { x: 500, y: 320 }, 46, 4.5, h)).toBeNull();
    expect(lensSample(500, 320 + 44.5, { x: 500, y: 320 }, 46, 4.5, h)).not.toBeNull();
    expect(lensSample(500 + 47.5, 320, { x: 500, y: 320 }, 46, 4.5, -h)).not.toBeNull();
    // Far out the strain has all but gone: a twentieth of it at twenty shadow radii.
    const [fx] = unstrain(20, 0, h);
    expect(Math.abs(fx / 20 - 1)).toBeLessThan(h / 20);
  });
});
