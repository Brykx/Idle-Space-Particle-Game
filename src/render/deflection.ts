/**
 * How a black hole bends the light behind it, as plain arithmetic: the numbers the lens's shader
 * draws with, kept here so they can be tested without a browser.
 *
 * Distances are in shadow radii. The shadow's radius is the critical impact parameter
 * b_c = √27 GM/c²: a ray aimed closer than that falls in, and one aimed further out is bent by
 * the hole's gravity and goes on. `x = b / b_c`, so the edge of the shadow is at x = 1.
 */

/**
 * The weak-field term. Far out a ray is bent by 4GM/(c²b), which in shadow radii is
 * (4/√27)/x; the logarithm below supplies 1/x on its own, and this takes off the rest.
 */
export const WEAK = 1 - 4 / Math.sqrt(27);

/**
 * The strong-field term. Close to the edge of the shadow the exact bending goes as
 * -ln(x - 1) + ln(216(7 - 4√3)) - π (Bozza 2002); the fit has -ln(x - 1) - WEAK - STRONG there,
 * so this is what makes the two meet. About 0.17.
 */
export const STRONG = Math.PI - Math.log(216 * (7 - 4 * Math.sqrt(3))) - WEAK;

/**
 * The angle a ray passing at x shadow radii is bent through, in radians: a fit to the exact
 * Schwarzschild integral, within 0.02 radians everywhere outside the shadow, that runs to the
 * weak field far out and to the strong field at the edge. Infinite at the edge itself, where a
 * ray goes round and round before it leaves.
 */
export function deflection(x: number): number {
  if (!(x > 1)) return Infinity;
  return -Math.log(1 - 1 / x) - WEAK / x - STRONG / (x * x * x);
}

/**
 * Where on the sky a ray seen at `x` shadow radii from the hole came from, along the same line
 * through the centre, for a lens of strength `k`: x - k a(x). It is negative inside the
 * Einstein ring, where the sky you see is the far side's, mirrored. At k = 0 it is x itself.
 */
export function lensSource(x: number, k: number): number {
  return x - k * deflection(x);
}

/**
 * How far a ringdown's strain reaches: all of it at the hole, half at three shadow radii, and
 * fading from there, so the shadow and the sky round it ring while the far sky stays put.
 */
export function strainReach(x: number): number {
  return 1 / (1 + (x * x) / 9);
}

/**
 * A ringdown's strain, undone: the point of the unrung image that is seen at (dx, dy), in shadow
 * radii from the hole. The strain stretches by 1 + h along x and squeezes along y (and the other
 * way round as h changes sign), which turns a circle into an ellipse: the cos 2φ shape of a
 * hole's l = 2 ring. The lens and the hole's body both use this, so they ring together.
 */
export function unstrain(dx: number, dy: number, h: number): [number, number] {
  if (h === 0) return [dx, dy];
  const s = h * strainReach(Math.hypot(dx, dy));
  return [dx / (1 + s), dy / (1 - s)];
}

/**
 * The whole lens, as the shader does it, for one point of the screen: where in the sky behind
 * the hole to look, in the same pixels, or null inside the shadow, which is black.
 *
 * `centre` and `shadow` are the hole's position and the shadow's radius, in pixels; `k` the lens's
 * strength and `h` the ringdown's strain.
 */
export function lensSample(
  px: number,
  py: number,
  centre: { x: number; y: number },
  shadow: number,
  k: number,
  h = 0,
): { x: number; y: number } | null {
  const [dx, dy] = unstrain((px - centre.x) / shadow, (py - centre.y) / shadow, h);
  const x = Math.hypot(dx, dy);
  if (x < 1) return null;
  const scale = (lensSource(x, k) / x) * shadow;
  return { x: centre.x + dx * scale, y: centre.y + dy * scale };
}
