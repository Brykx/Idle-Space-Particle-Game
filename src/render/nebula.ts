import { Texture } from 'pixi.js';

/**
 * Two textures made once on a canvas: the cloud a run condenses from, and the shell a star
 * throws off when it is let go.
 *
 * Both are greyscale with the shape in alpha, so the colour is a tint applied at draw time —
 * a cloud's hue, a nebula's oxygen teal — and one texture serves every cloud.
 */

/** Seeded value noise, smoothly interpolated. Small and good enough for something this soft. */
function noise2(seed: number): (x: number, y: number) => number {
  const hash = (ix: number, iy: number): number => {
    let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

function fbm(n: (x: number, y: number) => number, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

const SIZE = 256;

/**
 * The cloud: a soft, uneven haze, densest towards the middle and torn at the edges.
 *
 * Generated per cloud from its seed, so the same cloud looks the same after a reload and two
 * clouds never look alike. A quarter of a megapixel of noise takes a few milliseconds, once
 * per star.
 */
export function makeNebula(seed: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(SIZE, SIZE);
  const n = noise2(seed % 100000);
  const warp = noise2((seed + 17) % 100000);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE - 0.5;
      const v = y / SIZE - 0.5;
      // Domain warp: what makes a cloud look like gas rather than like a texture.
      const wx = fbm(warp, u * 3 + 11, v * 3, 3) - 0.5;
      const wy = fbm(warp, u * 3, v * 3 + 7, 3) - 0.5;
      const density = fbm(n, (u + wx * 0.6) * 4 + 3, (v + wy * 0.6) * 4 + 5, 5);
      const falloff = Math.max(0, 1 - Math.hypot(u, v) * 2);
      const t = Math.min(1, Math.max(0, (density - 0.32) / 0.4));
      const a = t * t * (3 - 2 * t) * Math.pow(falloff, 1.4);

      const at = (y * SIZE + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = Math.min(255, Math.round(a * 255));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/**
 * A shell of gas seen from outside: brightest where you look through the most of it, which is
 * at its edge. Clumped, because a real one is.
 */
export function makeShell(seed = 7): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(SIZE, SIZE);
  const n = noise2(seed);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x / SIZE - 0.5) * 2;
      const v = (y / SIZE - 0.5) * 2;
      const r = Math.hypot(u, v);
      // Limb brightening of a thin shell: path length through it peaks just inside its edge.
      const shell = r < 0.97 ? 0.07 + 0.93 * Math.pow(r / 0.97, 7) : Math.max(0, 1 - (r - 0.97) / 0.03);
      const clumps = 0.35 + 1.3 * fbm(n, u * 3.5 + 4, v * 3.5 + 9, 4);
      const a = Math.max(0, Math.min(1, shell * clumps * 0.85));
      const at = (y * SIZE + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/** An HSL hue as packed RGB at a fixed, muted saturation: what a nebula photographs as. */
export function hueColour(hue: number, saturation = 0.42, lightness = 0.56): number {
  const h = (((hue % 360) + 360) % 360) / 60;
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = lightness - c / 2;
  const [r, g, b] =
    h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255);
  return (to(r) << 16) | (to(g) << 8) | to(b);
}

/**
 * A soft ring: the wave that leaves the body at a promotion, the light front of First Light,
 * the ripple round a new star arriving in your sky. The peak sits at 112 of the texture's 128
 * pixels of radius, so a sprite of scale `s` draws a ring of radius `112 * s`.
 */
export const RING_RADIUS = 112;

export function makeRing(width = 0.035): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(SIZE, SIZE);
  const peak = RING_RADIUS / (SIZE / 2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const r = Math.hypot(x / SIZE - 0.5, y / SIZE - 0.5) * 2;
      const a = Math.exp(-Math.pow((r - peak) / width, 2));
      const at = (y * SIZE + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/**
 * Glare: a hot point with long soft wings, the way a bright light looks through an eye. The
 * halo's glow has a shoulder, which is invisible small and shows as the rim of a disc when it
 * is drawn large and bright; this has no edge anywhere, so it can be the flash of a star
 * catching fire, or the light behind First Light's front, at any size.
 */
export function makeGlare(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(SIZE, SIZE);
  // Dithered. The wings fall so gently that each step of eight-bit alpha spans several pixels,
  // and drawn three or four times its size over a dark screen every step shows as a ring. A
  // little noise below one step breaks the rings up into nothing the eye can find.
  let seed = 0x6d2b79f5;
  const noise = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const r = Math.min(1, Math.hypot(x / SIZE - 0.5, y / SIZE - 0.5) * 2);
      const point = 1 / (1 + Math.pow(r / 0.05, 2));
      const wings = Math.exp(-Math.pow(r / 0.45, 2));
      const a = (0.75 * point + 0.25 * wings) * Math.pow(1 - r * r, 2);
      const at = (y * SIZE + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = a <= 0 ? 0 : Math.max(0, Math.min(255, Math.round(Math.min(1, a) * 255 + noise())));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/** A little noise below one step of eight-bit alpha, so soft gradients drawn large do not band. */
function ditherer(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296 - 0.5;
  };
}

/**
 * A tail: brightest at its head, on the left, and fading and widening towards the right. A
 * comet's tails and a meteor's streak are this one texture, stretched and turned.
 */
export function makeTail(): Texture {
  const width = 256;
  const height = 64;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(width, height);
  const noise = ditherer(0x7a11);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const v = (y + 0.5) / height * 2 - 1;
      const spread = 0.16 + 0.84 * u;
      const a = Math.exp(-Math.pow(v / spread, 2) * 2.6) * Math.pow(1 - u, 1.4) * Math.min(1, u * 40 + 0.35);
      const at = (y * width + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = a <= 0 ? 0 : Math.max(0, Math.min(255, Math.round(a * 255 + noise())));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/**
 * A prominence: a loop of hot gas arching off a surface, rooted along the bottom edge. Never a
 * drawn semicircle: its radius wanders along it, it is made of strands that run its length,
 * one leg is brighter than the other, and both are brightest where they are rooted. About
 * 180 of the 256 pixels wide.
 */
export function makeArc(): Texture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(width, height);
  const n = noise2(4421);
  const wobble = noise2(911);
  const noise = ditherer(0x4a5c);
  const cx = width / 2;
  const base = height - 4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = base - y;
      let a = 0;
      if (dy > -6) {
        const r = Math.hypot(dx, dy);
        // 0 at the right foot, 1 at the left.
        const along = Math.atan2(Math.max(0, dy), dx) / Math.PI;
        const ridge = 84 + 28 * (fbm(wobble, along * 3 + 0.5, 0.3, 2) - 0.45);
        // Strands: noise that changes fast across the loop and slowly along it.
        const strands = fbm(n, (r - ridge) * 0.22 + 7, along * 4, 3);
        const across = (r - ridge) / (9 + 6 * fbm(wobble, along * 5 + 9, 2.1, 2));
        const body = Math.exp(-across * across) * (0.45 + 0.9 * strands);
        // Wisps trailing inside it, fainter.
        const wisps = 0.35 * Math.exp(-Math.pow((r - ridge + 16) / 14, 2)) * Math.max(0, strands * 1.8 - 0.55);
        const glow = 0.22 * Math.exp(-Math.pow((r - ridge) / 22, 2));
        const leg = 0.75 + 0.25 * Math.cos(along * Math.PI);
        const roots = 1 + 0.6 * Math.exp(-Math.pow(dy / 12, 2));
        // And nothing at all by the texture's edges, which would show as the sprite's outline.
        const edge = 1 - Math.max(0, Math.min(1, (r - 112) / 14));
        a = (body + wisps + glow) * leg * roots * Math.min(1, (dy + 6) / 10) * edge * edge * (3 - 2 * edge);
      }
      const at = (y * width + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = a <= 0 ? 0 : Math.max(0, Math.min(255, Math.round(Math.min(1, a) * 255 + noise())));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/**
 * A meteor's streak: brightest at its head, on the left, and narrowing as it fades to the
 * right, where a comet's tail widens. 256 by 16.
 */
export function makeStreak(): Texture {
  const width = 256;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(width, height);
  const noise = ditherer(0x5e7a);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const v = ((y + 0.5) / height) * 2 - 1;
      const narrow = 0.55 - 0.35 * u;
      const a = Math.exp(-Math.pow(v / narrow, 2) * 3) * Math.pow(1 - u, 1.6) * Math.min(1, u * 30 + 0.5);
      const at = (y * width + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = a <= 0 ? 0 : Math.max(0, Math.min(255, Math.round(a * 255 + noise())));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/** The radius of an echo's arcs in its texture, in pixels. */
export const ECHO_RADIUS = 110;

/**
 * A light echo: a flash's light reaching the dust round it a shell at a time, seen as broken,
 * wispy arcs rather than a ring, with fainter wisps inside. No fill: the dust between is dark.
 */
export function makeEcho(seed = 31): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;

  const image = ctx.createImageData(SIZE, SIZE);
  const n = noise2(seed);
  const m = noise2(seed + 17);
  const noise = ditherer(seed);
  const edge = ECHO_RADIUS / (SIZE / 2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = ((x + 0.5) / SIZE - 0.5) * 2;
      const v = ((y + 0.5) / SIZE - 0.5) * 2;
      const r = Math.hypot(u, v);
      const angle = Math.atan2(v, u);
      // Noise round the ring, sampled on a circle so it has no seam.
      const cx = Math.cos(angle) * 2.4;
      const cy = Math.sin(angle) * 2.4;
      const width = 0.035 + 0.05 * fbm(m, cx + 7, cy + 2, 3);
      const ring = Math.exp(-Math.pow((r - edge + 0.04 * (fbm(n, cx + 1, cy + 9, 3) - 0.5)) / width, 2));
      const arcs = Math.max(0, Math.min(1, (fbm(n, cx * 1.3 + 3, cy * 1.3 + 5, 4) - 0.32) / 0.3));
      const wisps =
        0.3 * Math.exp(-Math.pow((r - edge * 0.78) / 0.1, 2)) * Math.max(0, fbm(m, cx * 2 + r * 4, cy * 2, 4) - 0.45) * 3;
      const window = Math.max(0, Math.min(1, (1 - r) / 0.06));
      const a = (ring * arcs + wisps) * window;
      const at = (y * SIZE + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = a <= 0 ? 0 : Math.max(0, Math.min(255, Math.round(Math.min(1, a) * 255 + noise())));
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}
