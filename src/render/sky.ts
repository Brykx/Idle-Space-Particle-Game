import { Container, Particle, ParticleContainer, Sprite, Text, type Texture } from 'pixi.js';
import { ECHO_RADIUS, RING_RADIUS } from './nebula';

/**
 * The night sky, and your stars in it.
 *
 * Two layers in one turning frame. The background is generated and never changes; the stars
 * you made are records, drawn brighter and in their own colours, and they turn with the rest
 * — once every couple of hours, which is slow enough that you only notice by looking away and
 * back. The turn is read from the wall clock, not from the frame counter, so the sky is where
 * you left it after a reload rather than starting again from the same angle every time.
 */

/** One of your stars, as the renderer needs it. */
export interface SkyStar {
  id: number;
  /** 0..1 records from the sim; mapped onto a ring around the centre here. */
  x: number;
  y: number;
  /** Packed RGB: the class's colour. */
  colour: number;
  /** 0 for a red dwarf through 6 for a blue supergiant. Hotter stars are brighter. */
  heat: number;
  /** Shown beside it for a moment when it arrives. */
  name?: string;
  className?: string;
}

/** Seconds for the whole sky to turn once. */
const TURN_SECONDS = 2 * 3600;

/**
 * The arrival of a new star, in seconds. The flare settles over the first few; the ripple
 * runs through the rest of your sky at `RIPPLE_SPEED` pixels a second, each star brightening
 * for `RIPPLE_PULSE` as it passes; the name stays long enough to read twice.
 */
const RIPPLE_SPEED = 320;
const RIPPLE_DELAY = 0.7;
const RIPPLE_PULSE = 1.5;
const LABEL_IN = 0.6;
const LABEL_HOLD = 5.5;
const LABEL_OUT = 2.2;

/**
 * The sky is generated, not authored, but it should not reshuffle itself every time the
 * window is resized — a night sky that changes when you drag the corner of the browser stops
 * being a place. One seeded sequence, restarted on every rebuild.
 */
function starRandom(): () => number {
  let seed = 0x9e3779b9;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mixColour(a: number, b: number, t: number): number {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

export interface SkyLayer {
  /** The turning frame. Add it to the stage under everything else. */
  view: Container;
  /** What must stay upright while the sky turns — a new star's name. Add it above the field. */
  overlay: Container;
  layout(width: number, height: number, reducedMotion: boolean): void;
  setStars(stars: SkyStar[]): void;
  /** Hide a star until something has brought it to its place. */
  hold(id: number | null): void;
  /** A star has just arrived at its place: let it, and the sky round it, say so. */
  welcome(id: number): void;
  /** Where a star currently is on screen, in the stage's coordinates. */
  screenPositionOf(id: number): { x: number; y: number } | null;
  /** 0..1, how far the whole sky is dimmed. First Light darkens it, briefly. */
  setDim(dim: number): void;
  /**
   * 0..1, how much of your own stars shows. The far future draws them itself while it runs, in
   * the same places, so the sky's own are hidden underneath it rather than shown twice.
   */
  setMine(level: number): void;
  /**
   * A nova: one of the faint stars in the background flaring up for a while. False if one is
   * already showing. `onSeen` is called once, at its brightest.
   */
  nova(seed: number, onSeen: () => void): boolean;
  /**
   * Two stars far off becoming one: a red star swelling where a faint one was, and rings of
   * its light spreading through the dust round it. False if one is already showing. `onSeen`
   * is called once, at its brightest.
   */
  merger(seed: number, onSeen: () => void): boolean;
  /**
   * `wallDt` is real time, capped at a second: a star's arrival, the nova and the merger run on
   * it, as the sky's turning runs on the wall clock, so they come and go at the same pace
   * however slowly the frames do.
   */
  frame(dt: number, reducedMotion: boolean, wallDt?: number): void;
  /**
   * Whether the last frame changed anything but the sky's slow turn: a star arriving or fading
   * in, a nova, a merger. Whatever draws the sky into a texture (the lens round a black hole)
   * draws it again every frame while this is true, and only now and then otherwise.
   */
  readonly busy: boolean;
}

interface Placed {
  glow: Sprite;
  point: Sprite;
  reveal: number;
  /** Resting sizes, which the arrival scales from and returns to. */
  size: number;
  glowSize: number;
  x: number;
  y: number;
}

/** A nova's life, in seconds: up to its brightest, held there, and a long fade. */
const NOVA_RISE = 2.4;
const NOVA_HOLD = 7;
const NOVA_END = 80;

interface Nova {
  t: number;
  point: Sprite;
  glow: Sprite;
  seen: boolean;
  onSeen: () => void;
}

/**
 * A merger's life, in seconds. Slower than a nova, redder, and it lasts: what is left of two
 * stars that became one swells and cools for a long time.
 */
const MERGER_RISE = 4;
const MERGER_HOLD = 12;
const MERGER_END = 130;
/** When each shell of echoed light sets out, how long it takes to spread, and its colour. */
const ECHOES: Array<{ at: number; spread: number; colour: number }> = [
  { at: 6, spread: 70, colour: 0xffb48c },
  { at: 20, spread: 80, colour: 0xa8c8ff },
];

interface Merger {
  t: number;
  point: Sprite;
  glow: Sprite;
  echoes: Sprite[];
  seen: boolean;
  onSeen: () => void;
}

interface Arrival {
  id: number;
  t: number;
  ring: Sprite;
  label: Container | null;
  /** When the ripple has passed every star and the name has gone. */
  end: number;
}

export function createSky(textures: { star: Texture; glow: Texture; ring: Texture; echo: Texture }): SkyLayer {
  const view = new Container();
  const background = new ParticleContainer({ dynamicProperties: {} });
  background.blendMode = 'add';
  const mine = new Container();
  view.addChild(background, mine);
  const overlay = new Container();

  let width = 1;
  let height = 1;
  let stars: SkyStar[] = [];
  let held: number | null = null;
  let arrival: Arrival | null = null;
  let nova: Nova | null = null;
  let merger: Merger | null = null;
  const placed = new Map<number, Placed>();
  /** Where the background's faint stars are, in the turning frame: a nova is one of them. */
  let faint: Array<{ x: number; y: number }> = [];
  /** Whether the last frame changed more than the turn. */
  let busy = false;

  /**
   * How far out your stars may sit: the whole of the turning disc, as the background does.
   *
   * Keeping them inside the circle that never leaves the screen was tried first, and it drew
   * them as a ring round the middle — an arrangement no sky has. A real one has stars rise
   * past the edge and set again, and so does this: at any moment most of yours are in view,
   * and the rest come round.
   */
  const reach = () => (Math.hypot(width, height) / 2) * 0.97;

  /**
   * A record's place. Spread by area rather than by radius, so the outside is not sparse, and
   * never in the very middle, which belongs to the star being made.
   */
  function place(star: SkyStar): { x: number; y: number } {
    const u = Math.min(1, Math.max(0, (star.x - 0.08) / 0.84));
    const v = Math.min(1, Math.max(0, (star.y - 0.08) / 0.84));
    const angle = u * Math.PI * 2;
    const r = reach() * Math.sqrt(0.03 + 0.97 * v);
    return { x: width / 2 + Math.cos(angle) * r, y: height / 2 + Math.sin(angle) * r };
  }

  /**
   * The background.
   *
   * Brightness is a power law, colour is temperature, and a third of it lies along a band —
   * the three things that make a sky read as a sky rather than as noise on the lens. It is
   * built over a disc that covers the screen at any angle, so the turn never shows an edge.
   */
  function rebuildBackground(reducedMotion: boolean): void {
    background.particleChildren.length = 0;
    const cx = width / 2;
    const cy = height / 2;
    const reach = Math.hypot(width, height) / 2 + 8;
    // The same density on screen as before the sky turned: scaled by the area actually drawn.
    const areaRatio = (Math.PI * reach * reach) / Math.max(1, width * height);
    const count = Math.round((reducedMotion ? 900 : 1800) * (reducedMotion ? 1 : areaRatio));
    const random = starRandom();

    const bandAngle = -0.42;
    const bandCos = Math.cos(bandAngle);
    const bandSin = Math.sin(bandAngle);
    const bandWidth = Math.min(width, height) * 0.32;
    faint = [];

    for (let i = 0; i < count; i++) {
      const inBand = random() < 0.34;
      let x: number;
      let y: number;
      if (inBand) {
        const along = (random() - 0.5) * reach * 2;
        const across = (random() + random() - 1) * bandWidth;
        x = cx + bandCos * along - bandSin * across;
        y = cy + bandSin * along + bandCos * across;
      } else {
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(random()) * reach;
        x = cx + Math.cos(a) * r;
        y = cy + Math.sin(a) * r;
      }
      if (Math.hypot(x - cx, y - cy) > reach) continue;

      const magnitude = Math.pow(random(), 3.4);
      const heat = Math.pow(random(), 1.8);
      const p = new Particle({
        texture: textures.star,
        x,
        y,
        anchorX: 0.5,
        anchorY: 0.5,
        alpha: 0.05 + magnitude * 0.95,
      });
      p.scaleX = p.scaleY = 0.012 + magnitude * 0.05;
      p.tint = mixColour(0xffd2a1, 0xcfe0ff, heat);
      background.addParticle(p);
      if (magnitude < 0.2) faint.push({ x, y });
    }
    background.update();
  }

  /** A faint star in the background that is on screen now, clear of the middle and the edges. */
  function novaPlace(next: () => number): { x: number; y: number } {
    const clear = Math.min(width, height) * 0.24;
    const fits = (at: { x: number; y: number }): boolean => {
      const g = view.toGlobal(at);
      return (
        g.x > width * 0.1 &&
        g.x < width * 0.9 &&
        g.y > height * 0.12 &&
        g.y < height * 0.88 &&
        Math.hypot(g.x - width / 2, g.y - height / 2) > clear
      );
    };
    const candidates = faint.filter(fits);
    const chosen = candidates[Math.floor(next() * candidates.length)];
    if (chosen) return chosen;
    // A sky with no faint star in a good place: anywhere good will do.
    const angle = next() * Math.PI * 2;
    return view.toLocal({ x: width / 2 + Math.cos(angle) * clear * 1.4, y: height / 2 + Math.sin(angle) * clear * 1.1 });
  }

  function endMerger(): void {
    if (!merger) return;
    for (const sprite of [merger.glow, merger.point, ...merger.echoes]) {
      mine.removeChild(sprite);
      sprite.destroy();
    }
    merger = null;
  }

  function endNova(): void {
    if (!nova) return;
    mine.removeChild(nova.glow, nova.point);
    nova.glow.destroy();
    nova.point.destroy();
    nova = null;
  }

  function rebuildMine(): void {
    const keep = new Set(stars.map((s) => s.id));
    for (const [id, sprites] of placed) {
      if (keep.has(id)) continue;
      mine.removeChild(sprites.glow, sprites.point);
      sprites.glow.destroy();
      sprites.point.destroy();
      placed.delete(id);
    }

    for (const star of stars) {
      let sprites = placed.get(star.id);
      if (!sprites) {
        const glow = new Sprite(textures.glow);
        glow.anchor.set(0.5);
        glow.blendMode = 'add';
        const point = new Sprite(textures.star);
        point.anchor.set(0.5);
        point.blendMode = 'add';
        mine.addChild(glow, point);
        sprites = { glow, point, reveal: star.id === held ? 0 : 1, size: 0, glowSize: 0, x: 0, y: 0 };
        placed.set(star.id, sprites);
      }
      const at = place(star);
      // Brighter than anything in the background, and brighter still the hotter the class:
      // a blue supergiant should be the first thing your eye finds in your own sky.
      sprites.size = 0.075 + star.heat * 0.008;
      sprites.glowSize = 0.09 + star.heat * 0.012;
      sprites.x = at.x;
      sprites.y = at.y;
      sprites.point.position.set(at.x, at.y);
      sprites.point.tint = mixColour(star.colour, 0xffffff, 0.25);
      sprites.glow.position.set(at.x, at.y);
      sprites.glow.tint = star.colour;
    }
  }

  /**
   * Every star's look for this frame: its reveal, and, while one is arriving, the flare on the
   * newcomer and the ripple of light running outwards from it through the rest.
   */
  function applyLook(): void {
    const newcomer = arrival ? placed.get(arrival.id) : undefined;
    for (const [id, sprites] of placed) {
      let grow = 0;
      let glowUp = 0;
      if (arrival && newcomer) {
        if (id === arrival.id) {
          // The newcomer: a flare that settles to its resting light over a few seconds.
          grow = 1.6 * Math.exp(-arrival.t / 1.1);
          glowUp = 3.2 * Math.exp(-arrival.t / 1.7);
        } else {
          // The rest: each brightens once as the ripple reaches it, nearest first.
          const distance = Math.hypot(sprites.x - newcomer.x, sprites.y - newcomer.y);
          const u = (arrival.t - RIPPLE_DELAY - distance / RIPPLE_SPEED) / RIPPLE_PULSE;
          const pulse = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
          grow = 0.4 * pulse;
          glowUp = 2.2 * pulse;
        }
      }
      // A point is already at full strength at rest, so it brightens by growing; the glow round
      // it has room to rise.
      sprites.point.alpha = sprites.reveal;
      sprites.point.scale.set(sprites.size * (1 + grow));
      sprites.glow.alpha = Math.min(1, sprites.reveal * 0.32 * (1 + glowUp));
      sprites.glow.scale.set(sprites.glowSize * (1 + grow * 0.8));
    }
  }

  /** Where a star currently is on screen, in the stage's coordinates: placed, then turned. */
  function screenPositionOf(id: number): { x: number; y: number } | null {
    const star = stars.find((s) => s.id === id);
    if (!star) return null;
    const at = place(star);
    const global = view.toGlobal({ x: at.x, y: at.y });
    return { x: global.x, y: global.y };
  }

  function endArrival(): void {
    if (!arrival) return;
    mine.removeChild(arrival.ring);
    arrival.ring.destroy();
    if (arrival.label) {
      overlay.removeChild(arrival.label);
      arrival.label.destroy({ children: true });
    }
    arrival = null;
  }

  function makeLabel(star: SkyStar): Container | null {
    if (!star.name) return null;
    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    const label = new Container();
    const name = new Text({
      text: star.name,
      style: { fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', fontSize: 15, fill: 0xeef2ff, letterSpacing: 0.5 },
      resolution,
    });
    label.addChild(name);
    if (star.className) {
      const className = new Text({
        text: star.className.toUpperCase(),
        style: { fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif', fontSize: 10, fill: 0x9aa6c8, letterSpacing: 1.6 },
        resolution,
      });
      className.y = 20;
      label.addChild(className);
    }
    label.alpha = 0;
    overlay.addChild(label);
    return label;
  }

  return {
    view,
    overlay,

    layout(w: number, h: number, reducedMotion: boolean): void {
      width = w;
      height = h;
      view.pivot.set(w / 2, h / 2);
      view.position.set(w / 2, h / 2);
      rebuildBackground(reducedMotion);
      rebuildMine();
      applyLook();
    },

    setStars(next: SkyStar[]): void {
      stars = next;
      rebuildMine();
      applyLook();
    },

    hold(id: number | null): void {
      held = id;
      const sprites = id === null ? undefined : placed.get(id);
      if (sprites) sprites.reveal = 0;
      applyLook();
    },

    welcome(id: number): void {
      const star = stars.find((s) => s.id === id);
      const sprites = placed.get(id);
      if (!star || !sprites) return;
      endArrival();
      if (held === id) held = null;
      // It arrives whole: the flare is its appearance, so there is no fade to wait through.
      sprites.reveal = 1;

      const ring = new Sprite(textures.ring);
      ring.anchor.set(0.5);
      ring.blendMode = 'add';
      ring.tint = star.colour;
      ring.position.set(sprites.x, sprites.y);
      ring.alpha = 0;
      mine.addChild(ring);

      // The ripple has to reach the farthest of your stars before the moment is over.
      let farthest = 0;
      for (const [, other] of placed) farthest = Math.max(farthest, Math.hypot(other.x - sprites.x, other.y - sprites.y));
      const rippleEnd = RIPPLE_DELAY + farthest / RIPPLE_SPEED + RIPPLE_PULSE;

      arrival = { id, t: 0, ring, label: makeLabel(star), end: Math.max(rippleEnd, LABEL_IN + LABEL_HOLD + LABEL_OUT, 4) };
      applyLook();
    },

    screenPositionOf,

    setDim(dim: number): void {
      view.alpha = 1 - Math.max(0, Math.min(1, dim));
    },

    setMine(level: number): void {
      mine.alpha = Math.max(0, Math.min(1, level));
    },

    nova(seed: number, onSeen: () => void): boolean {
      if (nova) return false;
      let state = seed >>> 0 || 1;
      const next = (): number => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
      const at = novaPlace(next);
      const glow = new Sprite(textures.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      const point = new Sprite(textures.star);
      point.anchor.set(0.5);
      point.blendMode = 'add';
      glow.position.set(at.x, at.y);
      point.position.set(at.x, at.y);
      glow.alpha = 0;
      point.alpha = 0;
      mine.addChild(glow, point);
      nova = { t: 0, point, glow, seen: false, onSeen };
      return true;
    },

    merger(seed: number, onSeen: () => void): boolean {
      if (merger) return false;
      let state = (seed ^ 0x5a17) >>> 0 || 1;
      const next = (): number => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
      const at = novaPlace(next);
      const make = (texture: Texture): Sprite => {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        sprite.position.set(at.x, at.y);
        sprite.alpha = 0;
        mine.addChild(sprite);
        return sprite;
      };
      // Broken arcs rather than rings: the echo is the dust round it, lit a shell at a time.
      const echoes = ECHOES.map((_, k) => {
        const echo = make(textures.echo);
        echo.rotation = next() * Math.PI * 2 + k;
        return echo;
      });
      merger = { t: 0, glow: make(textures.glow), point: make(textures.star), echoes, seen: false, onSeen };
      return true;
    },

    frame(dt: number, reducedMotion: boolean, wallDt = dt): void {
      view.rotation = reducedMotion ? 0 : ((Date.now() / 1000) % TURN_SECONDS) / TURN_SECONDS * Math.PI * 2;
      // A nova or a merger that ends this frame still changed it.
      const lit = nova !== null || merger !== null;

      // A star that has arrived without a welcome fades in; one still held stays dark.
      let changed = false;
      for (const [id, sprites] of placed) {
        if (id === held || sprites.reveal >= 1) continue;
        sprites.reveal = Math.min(1, sprites.reveal + dt * 0.8);
        changed = true;
      }

      if (arrival) {
        // A star's arrival keeps the wall clock too, like the release that brought it.
        arrival.t += wallDt;
        const t = arrival.t;

        // One ring of light opening round the newcomer, the way a struck surface rings.
        const p = easeOut(t / 2.8);
        arrival.ring.scale.set((6 + 74 * p) / RING_RADIUS);
        arrival.ring.alpha = t < 2.8 ? 0.6 * Math.min(1, t / 0.2) * Math.pow(1 - p, 1.4) : 0;

        // Its name, beside it, upright while the sky turns underneath.
        if (arrival.label) {
          const at = screenPositionOf(arrival.id);
          if (at) {
            const flip = at.x > width - 170;
            arrival.label.x = flip ? at.x - 18 - arrival.label.width : at.x + 18;
            arrival.label.y = at.y - 22;
          }
          const fadeIn = Math.min(1, Math.max(0, (t - 0.3) / LABEL_IN));
          const fadeOut = 1 - Math.min(1, Math.max(0, (t - LABEL_IN - LABEL_HOLD) / LABEL_OUT));
          arrival.label.alpha = fadeIn * fadeOut;
        }

        changed = true;
        if (t >= arrival.end) endArrival();
      }

      if (changed) applyLook();

      if (nova) {
        nova.t += wallDt;
        const t = nova.t;
        // Up to its brightest in a couple of seconds, held, then a long fade, reddening as it
        // goes: a nova's last light is the glow of its hydrogen.
        const level =
          t < NOVA_RISE
            ? easeOut(t / NOVA_RISE)
            : t < NOVA_HOLD
              ? 1
              : Math.exp(-(t - NOVA_HOLD) / 20) * (1 - Math.max(0, Math.min(1, (t - NOVA_END + 15) / 15)));
        const colour = mixColour(0xf2f6ff, 0xffb2a0, Math.max(0, Math.min(1, (t - NOVA_HOLD) / 30)));
        nova.point.tint = colour;
        // Nothing of its own at either end: it is the faint star under it, brightening.
        nova.point.alpha = Math.min(1, level * 1.3);
        nova.point.scale.set(0.02 + 0.08 * level);
        nova.glow.tint = colour;
        nova.glow.alpha = 0.5 * level;
        nova.glow.scale.set(0.06 + 0.2 * level);
        if (!nova.seen && t >= NOVA_RISE) {
          nova.seen = true;
          nova.onSeen();
        }
        if (t >= NOVA_END) endNova();
      }

      if (merger) {
        merger.t += wallDt;
        const t = merger.t;
        const level =
          t < MERGER_RISE
            ? easeOut(t / MERGER_RISE)
            : t < MERGER_HOLD
              ? 1
              : Math.exp(-(t - MERGER_HOLD) / 30) * (1 - Math.max(0, Math.min(1, (t - MERGER_END + 15) / 15)));
        // Red, and redder as it cools: what two stars leave when they merge is swollen and cold.
        const colour = mixColour(0xffd9a8, 0xff6e4a, Math.max(0, Math.min(1, (t - MERGER_RISE) / 46)));
        merger.point.tint = colour;
        merger.point.alpha = Math.min(1, level * 1.3);
        merger.point.scale.set(0.03 + 0.09 * level);
        merger.glow.tint = colour;
        merger.glow.alpha = 0.55 * level;
        merger.glow.scale.set(0.08 + 0.3 * level);
        // The echoes: its light reaching the dust round it, shell by shell, long after the flash.
        // They spread, which is motion, so reduced motion leaves them out.
        merger.echoes.forEach((ring, k) => {
          const echo = ECHOES[k];
          if (!echo) return;
          const age = t - echo.at;
          ring.visible = !reducedMotion && age > 0;
          if (!ring.visible) return;
          const r = 8 + 120 * easeOut(age / echo.spread);
          ring.scale.set(r / ECHO_RADIUS);
          ring.tint = echo.colour;
          ring.alpha = 0.45 * Math.min(1, age / 4) * (1 - Math.max(0, Math.min(1, (age - 40) / 40)));
        });
        if (!merger.seen && t >= MERGER_RISE) {
          merger.seen = true;
          merger.onSeen();
        }
        if (t >= MERGER_END) endMerger();
      }

      busy = changed || lit;
    },

    get busy(): boolean {
      return busy;
    },
  };
}
