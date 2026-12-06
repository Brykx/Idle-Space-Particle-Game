/**
 * The two paths the sights take round the body, as pure arithmetic with nothing drawn: a
 * comet's parabola, timed by Barker's equation, and a wanderer's hyperbola, timed by Kepler's
 * equation for a hyperbola. Kept apart from the drawing so they can be tested without a
 * renderer.
 */

/** Barker's equation, inverted: the parabolic anomaly D = tan(ν/2) at a time τ, in units of t0. */
export function barker(tau: number): number {
  const a = 1.5 * tau;
  const b = Math.cbrt(a + Math.sqrt(a * a + 1));
  return b - 1 / b;
}

/** Barker's equation: the time, in units of t0, at which the comet is at D. */
export function barkerTime(d: number): number {
  return d + (d * d * d) / 3;
}

/** Kepler's equation for a hyperbola, M = e sinh H - H, solved for H by Newton's method. */
export function hyperbolicAnomaly(e: number, m: number): number {
  let h = Math.asinh(m / e);
  for (let i = 0; i < 16; i++) {
    const step = (e * Math.sinh(h) - h - m) / (e * Math.cosh(h) - 1);
    h -= step;
    if (Math.abs(step) < 1e-9) break;
  }
  return h;
}
