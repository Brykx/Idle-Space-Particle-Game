/**
 * Where on a world things are: its coasts and its deep sea, read on the CPU from the same noise
 * the world's shader draws them with, so a glint put on a shore is on the shore you see.
 *
 * The shader's noise is GLSL floats, 32 bits. Its hash multiplies numbers of up to a few hundred
 * thousand and keeps only the fraction, which at that size is a different number in 64 bits, so
 * the hash rounds every step to 32 bits as the GPU does. The rest is smooth and needs no care.
 */

export type Vec3 = [number, number, number];

const f = Math.fround;
const K = f(0.3183099);
const O1 = f(0.71);
const O2 = f(0.113);
const O3 = f(0.419);

const fract32 = (x: number): number => f(x - Math.floor(x));

/** The shaders' `hash`, in 32-bit steps. */
export function hash3(x: number, y: number, z: number): number {
  const px = f(fract32(f(f(f(x) * K) + O1)) * 17);
  const py = f(fract32(f(f(f(y) * K) + O2)) * 17);
  const pz = f(fract32(f(f(f(z) * K) + O3)) * 17);
  return fract32(f(f(f(px * py) * pz) * f(f(px + py) + pz)));
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The shaders' value `noise`. */
export function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const h = (dx: number, dy: number, dz: number): number => hash3(ix + dx, iy + dy, iz + dz);
  return mix(
    mix(mix(h(0, 0, 0), h(1, 0, 0), fx), mix(h(0, 1, 0), h(1, 1, 0), fx), fy),
    mix(mix(h(0, 0, 1), h(1, 0, 1), fx), mix(h(0, 1, 1), h(1, 1, 1), fx), fy),
    fz,
  );
}

/** The shaders' `fbm4`, octaves turned by the same `ROT`. */
export function fbm4(x: number, y: number, z: number): number {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < 4; i++) {
    s += a * noise3(x, y, z);
    // ROT is mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64), column-major.
    const rx = -0.8 * y - 0.6 * z;
    const ry = 0.8 * x + 0.36 * y - 0.48 * z;
    const rz = 0.6 * x - 0.48 * y + 0.64 * z;
    x = rx * 2.02 + 0.13;
    y = ry * 2.02 + 0.71;
    z = rz * 2.02 + 0.29;
    a *= 0.5;
  }
  return s * 1.07;
}

/** How high the ground is at a body-space direction, as the world's shader has it. */
export function landAt(b: Vec3, place: number): number {
  return fbm4(f(f(b[0] * 2.1) + place), f(f(b[1] * 2.1) + place), f(f(b[2] * 2.1) + place));
}

/** The world shader's seed, and its spin about its pole: SPIN.world in `shading.ts`. */
export const WORLD_SEED = 9.3;
const WORLD_TILT = 0.38;

/**
 * Where each world's coasts are: an offset into the noise, by its seed. Every one of these was
 * looked at, and leaves an ocean world a scatter of continents and a desert a few basins, as the
 * one the field has always drawn does (the first). A test holds each to that.
 */
export const WORLD_LANDS: readonly number[] = [0, 11.9, 19.9, 23.6, 35.8, 38.4, 44.9, 52.3];

export function landFor(seed: number): number {
  const i = Math.abs(Math.floor(seed)) % WORLD_LANDS.length;
  return WORLD_LANDS[i] ?? 0;
}

/** Body space to view space for a world turned to `angle` about its pole: the inverse of `toBodyAt`. */
export function bodyToView(b: Vec3, angle: number): Vec3 {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  // S is mat3(ca,0,-sa, 0,1,0, sa,0,ca), so S^T takes body space back to the tilted frame.
  const tx = ca * b[0] - sa * b[2];
  const ty = b[1];
  const tz = sa * b[0] + ca * b[2];
  const ct = Math.cos(WORLD_TILT);
  const st = Math.sin(WORLD_TILT);
  // And T is mat3(1,0,0, 0,ct,st, 0,-st,ct).
  return [tx, ct * ty + st * tz, -st * ty + ct * tz];
}

/** View space to body space, as `toBodyAt` does it. */
export function viewToBodyAt(n: Vec3, angle: number): Vec3 {
  const ct = Math.cos(WORLD_TILT);
  const st = Math.sin(WORLD_TILT);
  const tx = n[0];
  const ty = ct * n[1] - st * n[2];
  const tz = st * n[1] + ct * n[2];
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  return [ca * tx + sa * tz, ty, -sa * tx + ca * tz];
}

/** The light, upper left and towards you: LIGHT in `shading.ts`, normalised. */
export const VIEW_LIGHT: Vec3 = normalise([-0.52, -0.58, 0.63]);

export function normalise(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The angle between two directions, in radians. */
export const apart = (a: Vec3, b: Vec3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** Evenly spread directions over the sphere: a Fibonacci lattice. */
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

const LATTICE = sphere(1600);

/** Where the sea meets the land, in the shader's terms: the middle of its shelf. */
export const coastLevel = (sea: number): number => 0.485 + sea;
/** Below this is the deep, dark open sea. */
const deepLevel = (sea: number): number => 0.38 + sea;
/** And above this the shallows begin. */
const shallowLevel = (sea: number): number => 0.43 + sea;

/** How many glints First Life can have: one, and four doublings. */
export const GLINTS = 16;
/** How far a copy lands from the glint it came from, in radians: a few pixels on the world. */
const STEP = 0.07;
/** And never nearer than this to any other. */
const SPACING = 0.05;

export interface LifeSite {
  /** Where it began, in body space. */
  at: Vec3;
  /** The glints in the order they come: the first, then each doubling. */
  glints: Vec3[];
}

export interface SiteSpec {
  origin: 'vents' | 'pools';
  /** The world's sea level, its fork's: as the field's `sea`. */
  sea: number;
  /** The world's geography: `landFor(seed)`. */
  land: number;
  seed: number;
}

/** A small deterministic random number in [0, 1), from integers. */
function rand(seed: number, i: number): number {
  let h = (Math.imul(Math.floor(seed) | 0, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The places on a world where life could begin, by its origin: shores, or the deep near them. */
export function candidates(spec: SiteSpec): Vec3[] {
  const lands = LATTICE.map((b) => landAt(b, WORLD_SEED + spec.land));
  // Not under the ice at the poles, where nothing would be seen beginning.
  const warm = (b: Vec3): boolean => Math.abs(b[1]) < 0.5;
  if (spec.origin === 'pools') {
    const coast = coastLevel(spec.sea);
    return LATTICE.filter((b, i) => warm(b) && Math.abs((lands[i] as number) - coast) < 0.012);
  }
  // The vents are out in the deep, but not so far out that their life has no shallows to reach.
  const shallows = LATTICE.filter((_, i) => (lands[i] as number) > shallowLevel(spec.sea));
  const deep = deepLevel(spec.sea);
  return LATTICE.filter((b, i) => {
    if (!warm(b) || (lands[i] as number) > deep) return false;
    let nearest = Infinity;
    for (const s of shallows) nearest = Math.min(nearest, apart(b, s));
    return nearest > 0.12 && nearest < 0.28;
  });
}

/**
 * Where life begins on a world, and where its glints go as it doubles: along the shore for the
 * pools, out along the deep floor for the vents. `prefer` scores a place; left out, the world
 * picks one of its own by its seed, the same one every time.
 */
export function lifeSite(spec: SiteSpec, prefer?: (b: Vec3) => number): LifeSite {
  const places = candidates(spec);
  let at: Vec3 = places[0] ?? [0.6, 0.2, 0.77];
  if (places.length > 0) {
    let best = -Infinity;
    places.forEach((b, i) => {
      // Ties, and a world with no preference, go by the seed.
      const score = (prefer ? prefer(b) : 0) + rand(spec.seed, i) * 1e-3;
      if (score > best) {
        best = score;
        at = b;
      }
    });
  }
  return { at, glints: spread(at, spec) };
}

/** Each glint copies itself once per doubling, a step away, keeping to its shore or its deep. */
function spread(at: Vec3, spec: SiteSpec): Vec3[] {
  const glints: Vec3[] = [at];
  const coast = coastLevel(spec.sea);
  const deep = deepLevel(spec.sea);
  for (let i = 1; i < GLINTS; i++) {
    const generation = Math.floor(Math.log2(i)) + 1;
    const parent = glints[i - (1 << (generation - 1))] as Vec3;
    // Two directions across the surface at the parent.
    const up: Vec3 = Math.abs(parent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const t1 = normalise(cross(parent, up));
    const t2 = cross(parent, t1);
    // Outwards from where it began, so the frost spreads rather than piling up.
    const away = normalise([parent[0] - at[0], parent[1] - at[1], parent[2] - at[2]]);
    let best: Vec3 = parent;
    let bestScore = -Infinity;
    for (let k = 0; k < 16; k++) {
      // Each try a little nearer or further, so the frost grows unevenly, as frost does.
      const a = (k / 16) * Math.PI * 2 + rand(spec.seed, i * 31) * 0.4;
      const step = STEP * (0.75 + 0.5 * rand(spec.seed, i * 53 + k));
      const c = Math.cos(a) * Math.sin(step);
      const s = Math.sin(a) * Math.sin(step);
      const q = normalise([
        parent[0] * Math.cos(step) + t1[0] * c + t2[0] * s,
        parent[1] * Math.cos(step) + t1[1] * c + t2[1] * s,
        parent[2] * Math.cos(step) + t1[2] * c + t2[2] * s,
      ]);
      let nearest = Infinity;
      for (const g of glints) nearest = Math.min(nearest, apart(q, g));
      const land = landAt(q, WORLD_SEED + spec.land);
      const keep = spec.origin === 'pools' ? -Math.abs(land - coast) * 60 : -Math.max(0, land - deep) * 60;
      // Never on top of another: a glint that lands on one is not a doubling anyone can see.
      const crowd = nearest < SPACING ? -100 - (SPACING - nearest) * 100 : 0;
      const out = i > 1 ? dot([q[0] - parent[0], q[1] - parent[1], q[2] - parent[2]], away) * 4 : 0;
      const score = keep + crowd + out + rand(spec.seed, i * 97 + k) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        best = q;
      }
    }
    glints.push(best);
  }
  return glints;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
