import { Container, Particle, ParticleContainer, Sprite, Text, Texture } from 'pixi.js';
import { BACK, STARS_END, holeAt, trailAt, turnAt, type FutureShow, type FutureStar } from '../sim/future';

/**
 * Let time pass, drawn: your sky's far future as a function of the time into the show.
 *
 * Your stars start where the sky has them, and the sky's turn quickens until each is a
 * coloured ring round the hole — a long exposure, the way a camera left open draws star
 * trails round the pole. Each goes as its mass says: a supernova flares where it was and is
 * gone; a Sun swells and reddens, sheds its gas, and leaves a small pale point that cools to
 * nothing; a red dwarf turns blue and then fades the same way. Its name and the day you made
 * it show beside it, once. Then the hole: hotter and smaller, a flash, and the dark. Then
 * your stars come back where they belong, the first one you made first, each with a glint.
 *
 * Nothing here keeps time of its own. Every frame is drawn from `t` alone, so the show can be
 * started anywhere, paused, or run backwards, and a slow phone sees the same show in fewer
 * frames. Reduced motion keeps the stars where they are, with no smear: they go out in place,
 * in the same order.
 *
 * Cheap on purpose: the rings are short soft segments in one particle container, a few
 * thousand at most, and the stars are two sprites each. Names are made only while they show.
 */

/** One of your stars, as the view needs it: its place in the sky (0..1, as in a `StarRecord`) and its colour. */
export interface FutureViewStar {
  x: number;
  y: number;
  colour: number;
}

export interface FutureViewFrame {
  /** Seconds into the show. */
  t: number;
  centreX: number;
  centreY: number;
  width: number;
  height: number;
  /** The hole's shadow on screen, in pixels: where its last light is drawn. */
  holeRadius: number;
  reducedMotion: boolean;
  /**
   * The sky's own turn now, in radians, as render/sky.ts sets it on its view (0 under reduced
   * motion). The show turns on from there, so nothing jumps as it begins, and its stars come
   * back exactly where the sky draws them as it ends.
   */
  skyAngle?: number;
  /** Pixels at the top and the bottom of the screen that names keep clear of: the caption, the controls. */
  clearTop?: number;
  clearBottom?: number;
}

export interface FutureViewLayer {
  view: Container;
  /** The show, and your stars in the order of the sky it was made from. */
  setShow(show: FutureShow, stars: FutureViewStar[]): void;
  frame(f: FutureViewFrame): void;
  destroy(): void;
}

// ------------------------------------------------------------------------------- the place

/**
 * Where a star of your sky sits, as an angle round the centre and a fraction of the sky's
 * reach. Mirrors `place` inside `createSky` in render/sky.ts, which is not exported: spread by
 * area rather than by radius, and never in the very middle. Keep the two the same.
 */
export function skyPlace(x: number, y: number): { angle: number; reach: number } {
  const u = Math.min(1, Math.max(0, (x - 0.08) / 0.84));
  const v = Math.min(1, Math.max(0, (y - 0.08) / 0.84));
  return { angle: u * Math.PI * 2, reach: Math.sqrt(0.03 + 0.97 * v) };
}

/** How far out your stars may sit, in pixels: render/sky.ts's `reach`. */
export function skyReach(width: number, height: number): number {
  return (Math.hypot(width, height) / 2) * 0.97;
}

// ---------------------------------------------------------------------------------- the look

const WHITE_DWARF = 0xdfe8ff;
/** A Sun swelling into a red giant before it sheds its gas. */
const GIANT = 0xffa46a;
/** A red dwarf, near its end, as the models have it: hotter, bluer and a little brighter. */
const BLUE_DWARF = 0xa9c4ff;
/** The gas a Sun sheds: oxygen's teal and hydrogen's rose, as planetary nebulae glow. */
const SHED = 0x9fd8d2;
const SUPERNOVA = 0xf4f7ff;

/** Seconds of the show a star takes to swell before it sheds its gas, or to turn blue before it fades. */
const SWELL = 3;
const BLUE = 4;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export function mixColour(a: number, b: number, t: number): number {
  const k = clamp01(t);
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * k);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** How one of your stars looks at a moment of the show. */
export interface StarLook {
  /** The point's brightness: 1 as the sky draws it. */
  light: number;
  colour: number;
  /** The point's size: 1 as the sky draws it. */
  size: number;
  /** How much brighter than at rest the glow round the point is (the Return's glint). */
  glint: number;
  /** The ring of its light behind it, 0..1 and over. */
  trail: number;
  /** A flare where it went: a supernova, or the gas a Sun sheds. Size is in the glow's own radius. */
  flare: number;
  flareSize: number;
  flareColour: number;
  /** Whether it turns with the sky. Once back, it rests where the sky has it. */
  turning: boolean;
}

const NOTHING: StarLook = { light: 0, colour: 0xffffff, size: 1, glint: 0, flare: 0, flareSize: 1, flareColour: 0xffffff, trail: 0, turning: true };

/**
 * A star's look at `t`, worked out from its end and its return alone. Pure, so the view can be
 * drawn from any moment and the look tested without a screen.
 */
export function starLookAt(star: FutureStar, colour: number, show: FutureShow, t: number): StarLook {
  const fade = t >= show.times.back ? clamp01(1 - (t - show.times.back) / BACK) : 1;

  // --- back: a glint where the sky has it, and then at rest, as a star arriving in it is
  if (t >= star.back) {
    const dt = t - star.back;
    return {
      ...NOTHING,
      light: Math.min(1, dt / 0.06) * fade,
      colour,
      size: 1 + 1.6 * Math.exp(-dt / 1.1),
      glint: 3.2 * Math.exp(-dt / 1.7),
      turning: false,
    };
  }

  // --- burning
  const e = star.end;
  if (t < e) {
    if (star.how === 'white-dwarf' && t > e - SWELL) {
      const p = (t - (e - SWELL)) / SWELL;
      return { ...NOTHING, light: 1 + 0.25 * p, colour: mixColour(colour, GIANT, 0.75 * p), size: 1 + 0.9 * p, trail: 1 + 0.2 * p };
    }
    if (star.how === 'blue-dwarf' && t > e - BLUE) {
      const p = (t - (e - BLUE)) / BLUE;
      return { ...NOTHING, light: 1 + 0.5 * p, colour: mixColour(colour, BLUE_DWARF, p), size: 1 + 0.15 * p, trail: 1 + 0.3 * p };
    }
    return { ...NOTHING, light: 1, colour, trail: 1 };
  }

  // --- gone, or going
  const dt = t - e;
  // What a Sun or a red dwarf leaves cools to black by a thousand trillion years.
  const cool = Math.pow(clamp01((STARS_END - t) / Math.max(1e-6, STARS_END - e)), 1.4);
  if (star.how === 'supernova') {
    // All at once: the point is gone in a moment, the ring flashes and fades, and the flare
    // where it was spreads and dims over a couple of seconds. It leaves a neutron star, too
    // small and too cold to see.
    return {
      ...NOTHING,
      light: Math.exp(-dt / 0.12),
      colour: mixColour(colour, SUPERNOVA, 0.6),
      trail: 1.5 * Math.exp(-dt / 0.6),
      flare: 1.6 * (1 - Math.exp(-dt / 0.05)) * Math.exp(-dt / 0.9),
      flareSize: 1 + 7 * (1 - Math.exp(-dt / 0.8)),
      flareColour: mixColour(0xffffff, 0xbcd0ff, dt / 1.5),
    };
  }
  if (star.how === 'white-dwarf') {
    // It sheds its gas, which drifts out and dims, and what is left is small, pale and cooling.
    const settle = clamp01(dt / 0.8);
    return {
      ...NOTHING,
      light: (1.25 + (0.6 - 1.25) * settle) * cool,
      colour: mixColour(mixColour(colour, GIANT, 0.75), WHITE_DWARF, settle),
      size: 1.9 + (0.42 - 1.9) * settle,
      trail: (1.2 + (0.3 - 1.2) * settle) * cool,
      flare: 0.75 * (1 - Math.exp(-dt / 0.15)) * Math.exp(-dt / 1.6),
      flareSize: 1.5 + 5 * (1 - Math.exp(-dt / 1.4)),
      flareColour: mixColour(GIANT, SHED, dt / 1.2),
    };
  }
  // A red dwarf, blue at the end, fades to the same small pale point: it sheds nothing.
  const settle = clamp01(dt / 1.5);
  return {
    ...NOTHING,
    light: (1.5 + (0.6 - 1.5) * settle) * cool,
    colour: mixColour(mixColour(colour, BLUE_DWARF, 1), WHITE_DWARF, settle),
    size: 1.15 + (0.42 - 1.15) * settle,
    trail: (1.3 + (0.3 - 1.3) * settle) * cool,
  };
}

// --------------------------------------------------------------------------------- the view

/**
 * The rings are drawn as straight segments, so each segment's middle sags inside the true circle.
 * A ring of radius r needs about pi sqrt(r / 2s) of them to sag no more than s pixels, which is
 * how they are shared out: by need, for a sky about this far across, and fewer for everyone when
 * a very large sky would need more than the budget.
 */
const SEGMENT_SAG = 0.6;
const SEGMENT_REACH = 600;
const SEGMENT_BUDGET = 6000;
const LEAST_SEGMENTS = 12;
const MOST_SEGMENTS = 96;
/** The segment texture: a soft line whose ends ramp, so overlapping neighbours add up to an even line. */
const SEG_W = 64;
const SEG_H = 16;
const SEG_RAMP = 16;
/** How bright a ring is beside its star, and how thick, in pixels. */
const TRAIL_ALPHA = 0.55;
const TRAIL_THICKNESS = 0.5;
/** A name stays this long: in, held, and out. */
const LABEL_IN = 0.5;
const LABEL_HOLD = 3.6;
const LABEL_OUT = 1.4;

/** A soft line, white, with linear ramps at both ends and a soft edge across. */
function makeSegment(): Texture {
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = SEG_W;
  canvas.height = SEG_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.WHITE;
  const image = ctx.createImageData(SEG_W, SEG_H);
  for (let y = 0; y < SEG_H; y++) {
    const across = Math.exp(-Math.pow((y + 0.5 - SEG_H / 2) / 2.6, 2));
    for (let x = 0; x < SEG_W; x++) {
      const along = Math.min(1, (x + 0.5) / SEG_RAMP, (SEG_W - x - 0.5) / SEG_RAMP);
      const i = (y * SEG_W + x) * 4;
      image.data[i] = 255;
      image.data[i + 1] = 255;
      image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(255 * along * across);
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

interface Drawn {
  star: FutureStar;
  colour: number;
  angle: number;
  reach: number;
  /** Sizes as the sky draws this class, in pixels across. */
  pointPx: number;
  glowPx: number;
  point: Sprite;
  glow: Sprite;
  flare: Sprite;
  segments: Particle[];
  /** The colour its segments were last tinted. */
  tinted: number;
}

interface Label {
  view: Container;
  /** Which star, and whether this is its going or its coming back. */
  key: string;
}

export function createFutureView(textures: { dot: Texture; glow: Texture }): FutureViewLayer {
  const view = new Container();
  const veil = new Sprite(Texture.WHITE);
  veil.tint = 0x000000;
  veil.alpha = 0;
  const segmentTexture = makeSegment();
  const trails = new ParticleContainer({
    texture: segmentTexture,
    dynamicProperties: { position: true, rotation: true, vertex: true, color: true },
  });
  trails.blendMode = 'add';
  const flares = new Container();
  const glows = new Container();
  const points = new Container();
  for (const layer of [flares, glows, points]) layer.blendMode = 'add';
  const hole = new Container();
  hole.blendMode = 'add';
  const heat = new Sprite(textures.glow);
  const halo = new Sprite(textures.glow);
  const flash = new Sprite(textures.glow);
  const bloom = new Sprite(textures.glow);
  for (const sprite of [heat, halo, bloom, flash]) {
    sprite.anchor.set(0.5);
    sprite.visible = false;
    hole.addChild(sprite);
  }
  const labels = new Container();
  view.addChild(veil, trails, flares, glows, points, hole, labels);

  let show: FutureShow | null = null;
  let drawn: Drawn[] = [];
  const shown = new Map<number, Label>();

  const dotWidth = () => Math.max(1, textures.dot.width);
  const glowWidth = () => Math.max(1, textures.glow.width);
  const resolution = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;

  function clear(): void {
    for (const d of drawn) {
      d.point.destroy();
      d.glow.destroy();
      d.flare.destroy();
    }
    drawn = [];
    trails.particleChildren.length = 0;
    trails.update();
    for (const [, label] of shown) label.view.destroy({ children: true });
    shown.clear();
  }

  function makeLabel(star: FutureStar): Container {
    const label = new Container();
    const name = new Text({
      text: star.name,
      style: { fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', fontSize: 15, fill: 0xeef2ff, letterSpacing: 0.5 },
      resolution,
    });
    const detail = new Text({
      text: `${star.className} · ${star.made}`.toUpperCase(),
      style: { fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', fontSize: 10, fill: 0x9aa6c8, letterSpacing: 1.6 },
      resolution,
    });
    detail.y = 20;
    label.addChild(name, detail);
    labels.addChild(label);
    return label;
  }

  /**
   * Where a star is seen to go: where it was at its end, or, if that is off the screen or under
   * the caption, the nearest place on its ring that is not. Smeared into a ring, its light is
   * all the way round, so any of it is where it was; held still, it is only where it is.
   */
  function wentAt(d: Drawn, f: FutureViewFrame, base: number, reach: number): { x: number; y: number } {
    const r = d.reach * reach;
    const angle = d.angle + base + (f.reducedMotion ? 0 : turnAt(d.star.end));
    const point = (a: number) => ({ x: f.centreX + Math.cos(a) * r, y: f.centreY + Math.sin(a) * r });
    if (f.reducedMotion) return point(angle);
    const top = (f.clearTop ?? 0) + 24;
    const bottom = f.height - (f.clearBottom ?? 0) - 24;
    const fits = (p: { x: number; y: number }) => p.x >= 24 && p.x <= f.width - 24 && p.y >= top && p.y <= bottom;
    for (let k = 0; k <= 36; k++) {
      for (const sign of k === 0 ? [1] : [1, -1]) {
        const p = point(angle + (sign * k * Math.PI) / 36);
        if (fits(p)) return p;
      }
    }
    return point(angle);
  }

  /**
   * Each name shows once as its star goes, and the first star you made says its name again as
   * it comes back. Beside the star, on whichever side has room, on the screen, clear of the
   * caption and of each other: the earlier name keeps its place and a later one steps aside.
   */
  function placeLabels(f: FutureViewFrame, base: number, reach: number): void {
    const t = f.t;
    const span = LABEL_IN + LABEL_HOLD + LABEL_OUT;
    const windowOf = (since: number) => (since >= 0 && since < span ? Math.min(1, since / LABEL_IN, (span - since) / LABEL_OUT) : 0);
    const want: Array<{ index: number; key: string; d: Drawn; x: number; y: number; alpha: number; since: number }> = [];
    for (const d of drawn) {
      const going = windowOf(t - d.star.end);
      const back = d.star.step === 0 ? windowOf(t - d.star.back) : 0;
      if (going > 0) {
        want.push({ index: d.star.index, key: `end:${d.star.index}`, d, ...wentAt(d, f, base, reach), alpha: going, since: t - d.star.end });
      } else if (back > 0) {
        const angle = d.angle + base;
        const r = d.reach * reach;
        want.push({
          index: d.star.index,
          key: `back:${d.star.index}`,
          d,
          x: f.centreX + Math.cos(angle) * r,
          y: f.centreY + Math.sin(angle) * r,
          alpha: back,
          since: t - d.star.back,
        });
      }
    }
    const keys = new Map(want.map((w) => [w.index, w.key]));
    for (const [index, label] of shown) {
      if (keys.get(index) === label.key) continue;
      label.view.destroy({ children: true });
      shown.delete(index);
    }
    // Oldest first, so a name never moves to make room for a newer one.
    want.sort((a, b) => b.since - a.since || a.index - b.index);
    const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
    const top = (f.clearTop ?? 0) + 4;
    const bottom = f.height - (f.clearBottom ?? 0) - 40;
    for (const w of want) {
      let label = shown.get(w.index);
      if (!label) {
        label = { key: w.key, view: makeLabel(w.d.star) };
        shown.set(w.index, label);
      }
      const width = label.view.width;
      const height = 34;
      const flip = w.x > f.width - 170;
      const x = Math.min(f.width - width - 12, Math.max(12, flip ? w.x - 18 - width : w.x + 18));
      const y0 = Math.min(bottom, Math.max(top, w.y - 22));
      let y = y0;
      for (let k = 1; k <= 8; k++) {
        if (!placed.some((p) => x < p.x + p.w + 8 && p.x < x + width + 8 && y < p.y + p.h && p.y < y + height)) break;
        const step = Math.ceil(k / 2) * (height + 4) * (k % 2 === 1 ? 1 : -1);
        y = Math.min(bottom, Math.max(top, y0 + step));
      }
      placed.push({ x, y, w: width, h: height });
      label.view.x = Math.round(x);
      label.view.y = Math.round(y);
      label.view.alpha = w.alpha;
    }
  }

  return {
    view,

    setShow(next: FutureShow, stars: FutureViewStar[]): void {
      clear();
      show = next;
      const places = next.stars.map((star) => {
        const s = stars[star.index];
        return s ? skyPlace(s.x, s.y) : { angle: 0, reach: 0.5 };
      });
      const need = places.map((p) => Math.PI * Math.sqrt((p.reach * SEGMENT_REACH) / (2 * SEGMENT_SAG)));
      const share = Math.min(1, SEGMENT_BUDGET / Math.max(1, need.reduce((sum, n) => sum + n, 0)));
      drawn = next.stars.map((star, i) => {
        const place = places[i] ?? { angle: 0, reach: 0.5 };
        const colour = stars[star.index]?.colour ?? 0xffffff;
        const make = (texture: Texture, layer: Container): Sprite => {
          const sprite = new Sprite(texture);
          sprite.anchor.set(0.5);
          sprite.visible = false;
          layer.addChild(sprite);
          return sprite;
        };
        const count = Math.round(Math.min(MOST_SEGMENTS, Math.max(LEAST_SEGMENTS, (need[i] ?? LEAST_SEGMENTS) * share)));
        const segments = Array.from({ length: count }, () => {
          const p = new Particle({ texture: segmentTexture, anchorX: 0.5, anchorY: 0.5, tint: colour, alpha: 0 });
          trails.addParticle(p);
          return p;
        });
        return {
          star,
          colour,
          angle: place.angle,
          reach: place.reach,
          // As render/sky.ts sizes them: brighter and larger the hotter the class.
          pointPx: 256 * (0.075 + star.classIndex * 0.008),
          glowPx: 256 * (0.09 + star.classIndex * 0.012),
          glow: make(textures.glow, glows),
          point: make(textures.dot, points),
          flare: make(textures.glow, flares),
          segments,
          tinted: colour,
        };
      });
      trails.update();
    },

    frame(f: FutureViewFrame): void {
      if (!show) return;
      const t = f.t;
      const cx = f.centreX;
      const cy = f.centreY;
      const reach = skyReach(f.width, f.height);
      const base = f.reducedMotion ? 0 : (f.skyAngle ?? 0);
      const turn = f.reducedMotion ? 0 : turnAt(t);
      const arc = f.reducedMotion ? 0 : trailAt(t);
      const closed = arc / (Math.PI * 2);
      const at = (d: Drawn, angle: number) => ({ x: cx + Math.cos(angle) * d.reach * reach, y: cy + Math.sin(angle) * d.reach * reach });

      for (const d of drawn) {
        const look = starLookAt(d.star, d.colour, show, t);
        const angle = d.angle + base + (look.turning ? turn : 0);
        const p = at(d, angle);

        // The point, and the glow round it.
        d.point.visible = look.light > 0.002;
        d.glow.visible = d.point.visible;
        if (d.point.visible) {
          d.point.position.set(p.x, p.y);
          d.point.tint = mixColour(look.colour, 0xffffff, 0.25);
          d.point.alpha = Math.min(1, look.light);
          d.point.scale.set((d.pointPx * look.size * Math.max(1, Math.sqrt(look.light))) / dotWidth());
          d.glow.position.set(p.x, p.y);
          d.glow.tint = look.colour;
          d.glow.alpha = Math.min(1, 0.32 * look.light * (1 + look.glint));
          d.glow.scale.set((d.glowPx * look.size * (1 + look.glint * 0.25)) / glowWidth());
        }

        // A flare, where it went: frozen there while the sky turns on.
        d.flare.visible = look.flare > 0.004;
        if (d.flare.visible) {
          const where = wentAt(d, f, base, reach);
          d.flare.position.set(where.x, where.y);
          d.flare.tint = look.flareColour;
          d.flare.alpha = Math.min(1, look.flare);
          // Reduced motion: it brightens in place, without spreading.
          d.flare.scale.set((d.glowPx * (f.reducedMotion ? 2.2 : look.flareSize)) / glowWidth());
        }

        // The ring: segments of the arc it has swept in the exposure, brightest at the star.
        const level = look.turning ? look.trail * TRAIL_ALPHA : 0;
        const segments = d.segments;
        if (level <= 0.002 || arc < 0.002) {
          for (const s of segments) s.alpha = 0;
          continue;
        }
        if (d.tinted !== look.colour) {
          for (const s of segments) s.tint = look.colour;
          d.tinted = look.colour;
        }
        const r = d.reach * reach;
        const k = segments.length;
        const floor = 0.55 * closed * closed;
        for (let j = 0; j < k; j++) {
          const s = segments[j];
          if (!s) continue;
          const a0 = angle - (arc * j) / k;
          const a1 = angle - (arc * (j + 1)) / k;
          const x0 = cx + Math.cos(a0) * r;
          const y0 = cy + Math.sin(a0) * r;
          const x1 = cx + Math.cos(a1) * r;
          const y1 = cy + Math.sin(a1) * r;
          const chord = Math.hypot(x1 - x0, y1 - y0);
          s.x = (x0 + x1) / 2;
          s.y = (y0 + y1) / 2;
          s.rotation = Math.atan2(y1 - y0, x1 - x0);
          // Neighbours overlap by one ramp, so their sum is an even line.
          s.scaleX = chord / (SEG_W - SEG_RAMP);
          s.scaleY = TRAIL_THICKNESS;
          const u = (j + 0.5) / k;
          s.alpha = Math.min(1, level * (floor + (1 - floor) * (1 - u) * (1 - u)));
        }
      }

      // --- the hole: hotter and smaller as it evaporates, then everything it had left at once
      const h = holeAt(show, t);
      const shadow = Math.max(4, f.holeRadius);
      heat.visible = show.hole !== null && h.heat > 0 && h.shown > 0;
      halo.visible = heat.visible;
      if (heat.visible) {
        const colour =
          h.heat < 0.4
            ? mixColour(0xb03a1c, 0xffa060, h.heat / 0.4)
            : h.heat < 0.75
              ? mixColour(0xffa060, 0xfff6ea, (h.heat - 0.4) / 0.35)
              : mixColour(0xfff6ea, 0xcfe0ff, (h.heat - 0.75) / 0.25);
        heat.position.set(cx, cy);
        heat.tint = colour;
        heat.alpha = 0.06 + 0.94 * Math.pow(h.heat, 1.6);
        heat.scale.set((2 * shadow * (0.6 + 2.2 * h.size)) / glowWidth());
        halo.position.set(cx, cy);
        halo.tint = colour;
        halo.alpha = 0.3 * h.heat * h.heat;
        halo.scale.set((2 * shadow * (2 + 4 * h.heat)) / glowWidth());
      }
      // A point too bright to look at, and its light spreading over everything, fading.
      const sinceFlash = show.hole ? t - show.hole.to : -1;
      flash.visible = sinceFlash >= 0 && sinceFlash < 4;
      bloom.visible = flash.visible;
      if (flash.visible) {
        const big = Math.max(f.width, f.height);
        const spread = (tau: number) => (f.reducedMotion ? 1 : 1 - Math.exp(-sinceFlash / tau));
        flash.position.set(cx, cy);
        flash.tint = 0xffffff;
        flash.alpha = Math.min(1, 1.3 * (1 - Math.exp(-sinceFlash / 0.02)) * Math.exp(-sinceFlash / 0.4));
        flash.scale.set((2 * Math.max(shadow * 2, big * (0.08 + 0.22 * spread(0.25)))) / glowWidth());
        bloom.position.set(cx, cy);
        bloom.tint = mixColour(0xffffff, 0xcfdcff, sinceFlash / 1.2);
        bloom.alpha = 0.5 * (1 - Math.exp(-sinceFlash / 0.05)) * Math.exp(-sinceFlash / 1.1);
        bloom.scale.set((2 * big * (0.35 + 0.75 * spread(0.6))) / glowWidth());
      }

      // --- the dark: over everything under the view, from the flash (or the dark, without a
      // hole) until the present comes back
      const from = show.times.flash ?? show.times.dark;
      const rise = show.times.flash !== null ? 0.6 : 1.5;
      veil.alpha =
        t < from ? 0 : t < show.times.back ? clamp01((t - from) / rise) : clamp01(1 - (t - show.times.back) / BACK);
      veil.visible = veil.alpha > 0;
      veil.position.set(0, 0);
      veil.width = f.width;
      veil.height = f.height;

      placeLabels(f, base, reach);
    },

    destroy(): void {
      clear();
      view.destroy({ children: true });
      if (segmentTexture !== Texture.WHITE) segmentTexture.destroy(true);
    },
  };
}
