import { Container, Sprite, type Texture } from 'pixi.js';

/**
 * Rare sights, as the field draws them: a comet swinging round the body and away, a meteor
 * stream crossing the field, and a flare thrown off a star's limb. The fourth, a nova, belongs
 * to the sky behind everything and is drawn there.
 *
 * None of them is a picture laid over the field. Each is in the field's own space, moving on
 * its own clock, so a moment's stillness holds them still too, a body passes in front of them,
 * and the light that lights the rocks decides which way a comet's tails point.
 *
 * A sight says when it has been seen — when there is enough of it on screen that whoever is
 * looking could not miss it — and the game takes that as the time to name it and write it
 * down. One that never got that far was never seen.
 */

export type FieldSight = 'comet' | 'meteors' | 'flare';

export interface SightTextures {
  /** A point with soft wings, 256 pixels across. */
  glare: Texture;
  /** Brightest at its head, on the left, fading and widening to the right. 256 by 64. */
  tail: Texture;
  /** Brightest at its head, on the left, fading and narrowing to the right. 256 by 16. */
  streak: Texture;
  /** Loops of gas rooted along the bottom edge, the outer about 200 pixels wide. 256 by 128. */
  arc: Texture;
}

export interface SightFrame {
  centreX: number;
  centreY: number;
  /** The screen. */
  width: number;
  height: number;
  /** The body's radius on screen. */
  radius: number;
  /** Half the screen's diagonal, a little over: the field's reach. */
  viewRadius: number;
  /** How flattened the plane is on screen: 1 face-on. */
  squash: number;
  /** The body's colour. */
  tint: number;
  /** What lights something this far out in the plane, in pixels: 0 the distant sun, 1 the core. */
  lightAt: (planeRadius: number) => number;
  /** 0..1, how far a moment has dimmed the field. */
  dim: number;
  /** 0..1, how much of a body there is. */
  presence: number;
  /** Whether the body is a star: the only thing with a limb to throw gas from. */
  star: boolean;
}

export interface SightsLayer {
  /** Behind the body. */
  back: Container;
  /** In front of it. */
  front: Container;
  /**
   * Begin one. False, and nothing happens, if it cannot be shown now: one is already showing,
   * there is no body for it, or there is no star for a flare. `onSeen` is called once, when
   * enough of it is on screen to have been seen.
   */
  start(kind: FieldSight, f: SightFrame, seed: number, onSeen: () => void): boolean;
  /** Stop whatever is showing, at once: reduced motion has been turned on. */
  clear(): void;
  frame(dt: number, f: SightFrame): void;
  destroy(): void;
}

/** The direction of the distant sun, in view space, as in the shaders: up and to the left. */
const SUN: [number, number, number] = [-0.52, -0.58, 0.63];

/** Seconds a comet is on screen, from the edge, round the body, and off again. */
const COMET_SECONDS = 48;
/** Seconds a meteor stream lasts, from its first streak to its last. */
const STREAM_SECONDS = 13;
/** Seconds a flare takes, from the first loop rising to the last of it fading. */
const FLARE_SECONDS = 11;

const COMET_HEAD = 0xeaf4ff;
const COMET_DUST = 0xfff0d8;
const COMET_ION = 0x8cc4ff;
const METEOR = 0xfff4e6;
/** The colour of hot hydrogen, which a flare takes on over its star's own. */
const PROMINENCE = 0xff8f80;

/** Mulberry32: a sight is drawn from its seed, so a gallery preview is the same every time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mixColour(a: number, b: number, t: number): number {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

// --- the comet ------------------------------------------------------------------------
//
// A parabola with the body at its focus, timed by Barker's equation, so it does what a comet
// does: drifts in slowly from the edge, whips round the body, and drifts out again, faster the
// closer it is. Its tails grow as it nears the light and point away from it: away from the core
// round a star, away from the distant sun round anything darker.

/** Barker's equation, inverted: the parabolic anomaly D = tan(ν/2) at a time τ, in units of t0. */
function barker(tau: number): number {
  const a = 1.5 * tau;
  const b = Math.cbrt(a + Math.sqrt(a * a + 1));
  return b - 1 / b;
}

/** Barker's equation: the time, in units of t0, at which the comet is at D. */
function barkerTime(d: number): number {
  return d + (d * d * d) / 3;
}

interface Comet {
  kind: 'comet';
  t: number;
  /** Perihelion distance, in pixels of the plane. */
  q: number;
  /** The direction of perihelion in the plane, and which way round it goes. */
  cos: number;
  sin: number;
  sense: number;
  /** Barker's time scale, and the comet's Barker time at entry. */
  t0: number;
  from: number;
  /** How active it is, 0..1, which lags the distance a little: a comet is brightest just after. */
  activity: number;
  /** Where its tails point on screen, eased so a change of light swings them round. */
  tailX: number;
  tailY: number;
  seen: boolean;
  onSeen: () => void;
}

/** Where a comet is in the plane at D, and which way it is going there. */
function cometAt(c: Pick<Comet, 'q' | 'cos' | 'sin' | 'sense'>, d: number): { x: number; y: number; vx: number; vy: number } {
  const px = c.q * (1 - d * d);
  const py = 2 * c.q * d * c.sense;
  const vx = -2 * c.q * d;
  const vy = 2 * c.q * c.sense;
  return {
    x: px * c.cos - py * c.sin,
    y: px * c.sin + py * c.cos,
    vx: vx * c.cos - vy * c.sin,
    vy: vx * c.sin + vy * c.cos,
  };
}

// --- the meteor stream ------------------------------------------------------------------
//
// Dozens of streaks over a few seconds, all from one direction. Each starts wherever it starts,
// but every one of them points back to the same place off the edge of the screen, the radiant,
// which is what makes a shower read as one thing rather than as noise.

interface Meteor {
  at: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  life: number;
  bright: number;
  front: boolean;
}

interface Stream {
  kind: 'meteors';
  t: number;
  meteors: Meteor[];
  colour: number;
  seen: boolean;
  onSeen: () => void;
}

// --- the flare --------------------------------------------------------------------------
//
// A prominence: a loop of the star's gas, rooted at both ends on the limb, rising slowly and
// then faster as it erupts, spreading as it lifts away and fading into the dark.

interface Flare {
  kind: 'flare';
  t: number;
  angle: number;
  /** How far it leans off the vertical: no prominence stands quite straight. */
  lean: number;
  size: number;
  seen: boolean;
  onSeen: () => void;
}

type Sight = Comet | Stream | Flare;

const STREAKS = 16;

export function createSights(textures: SightTextures): SightsLayer {
  const back = new Container();
  const front = new Container();

  const sprite = (texture: Texture, anchorX = 0.5, anchorY = 0.5): Sprite => {
    const s = new Sprite(texture);
    s.anchor.set(anchorX, anchorY);
    s.blendMode = 'add';
    s.visible = false;
    return s;
  };

  // The comet: its head, two dust tails fanned behind it, and the straight ion tail.
  const cometHead = sprite(textures.glare);
  const cometDust = [sprite(textures.tail, 0, 0.5), sprite(textures.tail, 0, 0.5)];
  const cometIon = sprite(textures.tail, 0, 0.5);
  const cometParts = [cometIon, ...cometDust, cometHead];

  // The stream: a streak for each meteor in flight, and a point at the head of the bright ones.
  const streaks = Array.from({ length: STREAKS }, () => ({
    streak: sprite(textures.streak, 0, 0.5),
    head: sprite(textures.glare),
  }));

  // The flare: the loop, and the brightening where it is rooted.
  const loop = sprite(textures.arc, 0.5, 124 / 128);
  const roots = sprite(textures.glare);

  for (const part of cometParts) back.addChild(part);
  for (const s of streaks) back.addChild(s.streak, s.head);
  front.addChild(roots, loop);

  let sight: Sight | null = null;

  /** Put a set of sprites behind the body or in front of it. */
  function place(parts: Sprite[], inFront: boolean): void {
    const layer = inFront ? front : back;
    for (const part of parts) if (part.parent !== layer) layer.addChild(part);
  }

  function hideAll(): void {
    for (const part of cometParts) part.visible = false;
    for (const s of streaks) {
      s.streak.visible = false;
      s.head.visible = false;
    }
    loop.visible = false;
    roots.visible = false;
  }

  function startComet(f: SightFrame, next: () => number, onSeen: () => void): Comet {
    const angle = next() * Math.PI * 2;
    const c = {
      q: Math.max(f.radius + 36, f.radius * (2 + next() * 1.1)),
      cos: Math.cos(angle),
      sin: Math.sin(angle),
      sense: next() < 0.5 ? -1 : 1,
    };
    // In from wherever the parabola leaves the screen, and out where it leaves it again.
    const outside = (d: number): boolean => {
      const p = cometAt(c, d);
      const x = f.centreX + p.x;
      const y = f.centreY + p.y * f.squash;
      const margin = 60;
      return x < -margin || x > f.width + margin || y < -margin || y > f.height + margin;
    };
    let dIn = 0;
    while (dIn > -30 && !outside(dIn)) dIn -= 0.02;
    let dOut = 0;
    while (dOut < 30 && !outside(dOut)) dOut += 0.02;
    const t0 = COMET_SECONDS / (barkerTime(dOut) - barkerTime(dIn));
    return {
      kind: 'comet',
      t: 0,
      ...c,
      t0,
      from: barkerTime(dIn),
      activity: 0,
      tailX: SUN[0] * -1,
      tailY: SUN[1] * -1,
      seen: false,
      onSeen,
    };
  }

  function startStream(f: SightFrame, next: () => number, onSeen: () => void): Stream {
    // The radiant: well off the screen, so the streaks fan only a little.
    const heading = next() * Math.PI * 2;
    const rx = f.centreX - Math.cos(heading) * f.viewRadius * 2.4;
    const ry = f.centreY - Math.sin(heading) * f.viewRadius * 2.4;
    const count = 42 + Math.floor(next() * 16);
    const meteors: Meteor[] = [];
    for (let i = 0; i < count; i++) {
      // Bunched towards the middle of the stream: it thickens, peaks and thins.
      const at = Math.min(0.94, Math.max(0.02, (next() + next() + next()) / 3)) * STREAM_SECONDS;
      const x = f.width * (0.06 + next() * 0.88);
      const y = f.height * (0.06 + next() * 0.88);
      const length = Math.hypot(x - rx, y - ry) || 1;
      const u = next();
      meteors.push({
        at,
        x,
        y,
        dx: (x - rx) / length,
        dy: (y - ry) / length,
        speed: f.viewRadius * (0.9 + next() * 0.7),
        life: 0.45 + next() * 0.5,
        // Most are faint and a few are bright, as in any shower.
        bright: 0.45 + 0.55 * Math.pow(u, 1.8),
        front: next() < 0.35,
      });
    }
    meteors.sort((a, b) => a.at - b.at);
    return { kind: 'meteors', t: 0, meteors, colour: METEOR, seen: false, onSeen };
  }

  function frameComet(c: Comet, dt: number, f: SightFrame): boolean {
    c.t += dt;
    if (c.t >= COMET_SECONDS) return false;
    const d = barker(c.from + c.t / c.t0);
    const p = cometAt(c, d);
    const r = Math.hypot(p.x, p.y) || 1;
    const x = f.centreX + p.x;
    const y = f.centreY + p.y * f.squash;

    // Brighter and longer-tailed the nearer the light, a little after the nearest point.
    c.activity += (Math.min(1, Math.pow(c.q / r, 0.9)) - c.activity) * (1 - Math.exp(-0.5 * dt));
    const a = c.activity;

    // Away from the light: from the core, foreshortened as the plane is, or from the sun, whose
    // direction is partly into the screen.
    const lit = f.lightAt(r);
    const awayX = -SUN[0] + (p.x / r + SUN[0]) * lit;
    const awayY = -SUN[1] + ((p.y / r) * f.squash + SUN[1]) * lit;
    const k = 1 - Math.exp(-2 * dt);
    c.tailX += (awayX - c.tailX) * k;
    c.tailY += (awayY - c.tailY) * k;
    const foreshortened = Math.hypot(c.tailX, c.tailY);
    const tailAngle = Math.atan2(c.tailY, c.tailX);

    const level =
      smoothstep(0, 3, c.t) * (1 - smoothstep(COMET_SECONDS - 3, COMET_SECONDS, c.t)) * (1 - f.dim) * f.presence;
    const length = Math.min(0.55 * f.viewRadius, 5 * c.q) * (0.14 + 0.86 * a) * foreshortened;

    // The near half of the plane is in front of the body.
    place(cometParts, p.y > 0);

    cometHead.visible = level > 0.003;
    cometHead.position.set(x, y);
    cometHead.scale.set(0.3 + 0.16 * a);
    cometHead.tint = COMET_HEAD;
    cometHead.alpha = level * (0.6 + 0.4 * a);

    // The ion tail: straight back from the light, thin and blue.
    cometIon.visible = level > 0.003 && length > 2;
    cometIon.position.set(x, y);
    cometIon.rotation = tailAngle;
    cometIon.scale.set((length * 1.3) / 256, (4 + 5 * a) / 19.8);
    cometIon.tint = COMET_ION;
    cometIon.alpha = level * (0.2 + 0.45 * a);

    // The dust tails curve back along the path, lagging the light: a fan, warm and wide.
    const vs = Math.hypot(p.vx, p.vy * f.squash) || 1;
    const backX = -p.vx / vs;
    const backY = (-p.vy * f.squash) / vs;
    cometDust.forEach((tail, i) => {
      const lag = 0.25 + i * 0.3;
      const angle = Math.atan2(Math.sin(tailAngle) + backY * lag, Math.cos(tailAngle) + backX * lag);
      const reach = length * (1 - i * 0.22);
      tail.visible = level > 0.003 && reach > 2;
      tail.position.set(x, y);
      tail.rotation = angle;
      tail.scale.set(reach / 256, Math.max(0.3, (reach * 0.16) / 19.8));
      tail.tint = COMET_DUST;
      tail.alpha = level * (0.22 + 0.4 * a) * (1 - i * 0.35);
    });

    // Seen once it is well in: near enough the middle that nobody looking could miss it.
    if (!c.seen && c.t > 4 && Math.hypot(x - f.centreX, y - f.centreY) < 0.55 * Math.min(f.width, f.height)) {
      c.seen = true;
      c.onSeen();
    }
    return true;
  }

  function frameStream(s: Stream, dt: number, f: SightFrame): boolean {
    s.t += dt;
    let slot = 0;
    let begun = 0;
    let running = false;
    for (const m of s.meteors) {
      if (m.at <= s.t) begun++;
      const age = s.t - m.at;
      if (age < 0 || age >= m.life) {
        if (age < 0) running = true;
        continue;
      }
      running = true;
      const entry = streaks[slot];
      if (!entry) continue;
      slot++;

      const travelled = m.speed * age;
      const hx = m.x + m.dx * travelled;
      const hy = m.y + m.dy * travelled;
      const trail = Math.min(travelled, m.speed * 0.15) + 2;
      const u = age / m.life;
      const level = smoothstep(0, 0.12, u) * (1 - smoothstep(0.5, 1, u)) * m.bright * (1 - f.dim);

      place([entry.streak, entry.head], m.front);
      entry.streak.visible = level > 0.003;
      entry.streak.position.set(hx, hy);
      entry.streak.rotation = Math.atan2(-m.dy, -m.dx);
      entry.streak.scale.set(trail / 256, 0.55 + 0.45 * m.bright);
      entry.streak.tint = s.colour;
      entry.streak.alpha = level;

      entry.head.visible = level > 0.003 && m.bright > 0.6;
      entry.head.position.set(hx, hy);
      entry.head.scale.set(0.08 + 0.1 * m.bright);
      entry.head.tint = s.colour;
      entry.head.alpha = level * 0.8;
    }
    for (let i = slot; i < streaks.length; i++) {
      const spare = streaks[i];
      if (!spare) continue;
      spare.streak.visible = false;
      spare.head.visible = false;
    }
    if (!s.seen && begun >= 4) {
      s.seen = true;
      s.onSeen();
    }
    return running;
  }

  function frameFlare(fl: Flare, dt: number, f: SightFrame): boolean {
    fl.t += dt;
    if (fl.t >= FLARE_SECONDS) return false;
    const p = fl.t / FLARE_SECONDS;
    // Slowly at first, then faster: an eruption, not a balloon.
    const rise = 0.55 + 1.6 * Math.pow(p, 1.5);
    const spread = 0.8 + 0.6 * p;
    // And it lifts away from the limb as it goes.
    const lift = f.radius * (0.96 + 0.2 * p * p);
    const level = smoothstep(0, 0.1, p) * (1 - smoothstep(0.45, 1, p)) * (1 - f.dim) * f.presence;
    const colour = mixColour(mixColour(f.tint, 0xffffff, 0.15), PROMINENCE, 0.45);

    const x = f.centreX + Math.cos(fl.angle) * lift;
    const y = f.centreY + Math.sin(fl.angle) * lift;
    loop.visible = level > 0.003;
    loop.position.set(x, y);
    loop.rotation = fl.angle + Math.PI / 2 + fl.lean * (1 + p);
    // A footprint nearly the star's radius across, and half as high.
    loop.scale.set(((f.radius * 0.95) / 176) * spread * fl.size, ((f.radius * 0.5) / 92) * rise * fl.size);
    loop.tint = colour;
    loop.alpha = Math.min(1, level * 1.1);

    // Where it is rooted brightens first, and lets go as it lifts.
    const footing = level * (1 - smoothstep(0.15, 0.6, p));
    roots.visible = footing > 0.003;
    roots.position.set(f.centreX + Math.cos(fl.angle) * f.radius * 0.97, f.centreY + Math.sin(fl.angle) * f.radius * 0.97);
    roots.scale.set((f.radius * 0.7) / 128);
    roots.tint = colour;
    roots.alpha = footing * 0.6;

    if (!fl.seen && fl.t > 1.6) {
      fl.seen = true;
      fl.onSeen();
    }
    return true;
  }

  return {
    back,
    front,

    start(kind: FieldSight, f: SightFrame, seed: number, onSeen: () => void): boolean {
      if (sight || f.presence < 0.5) return false;
      if (kind === 'flare' && !f.star) return false;
      const next = random(seed);
      if (kind === 'comet') sight = startComet(f, next, onSeen);
      else if (kind === 'meteors') sight = startStream(f, next, onSeen);
      else {
        sight = {
          kind: 'flare',
          t: 0,
          angle: next() * Math.PI * 2,
          lean: (next() - 0.5) * 0.5,
          size: 0.85 + next() * 0.35,
          seen: false,
          onSeen,
        };
      }
      return true;
    },

    clear(): void {
      sight = null;
      hideAll();
    },

    frame(dt: number, f: SightFrame): void {
      if (!sight) return;
      const going =
        sight.kind === 'comet'
          ? frameComet(sight, dt, f)
          : sight.kind === 'meteors'
            ? frameStream(sight, dt, f)
            : frameFlare(sight, dt, f);
      // A flare needs its star: if the star goes, so does the flare.
      if (!going || (sight.kind === 'flare' && !f.star)) {
        sight = null;
        hideAll();
      }
    },

    destroy(): void {
      back.destroy({ children: true });
      front.destroy({ children: true });
    },
  };
}
