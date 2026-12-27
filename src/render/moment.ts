/**
 * A promotion, as a moment: one slow breath rather than a palette swap.
 *
 * Every promotion has the same shape. **Gather**: the infall slows to a drift, as if the field
 * were holding its breath. **Stillness**: almost nothing moves, and the body warms a little.
 * **Turn**: the new body appears out of the old, and a single wave leaves it and crosses the
 * field — the new reach of your gravity — bending every rock it passes a little further in.
 *
 * One promotion is different, because what happens there is different: the core ignites.
 * **First Light** dims the whole field, lets the dying glow of the brown dwarf go out, waits
 * on a pinpoint at the centre, and then lets light flood outwards. Every rock the light front
 * passes turns its lit side to the core, because from that moment the core is what lights it.
 *
 * And three ordinary promotions carry a **signature**, because there the physics is the event.
 * **Rounded Off**: the asteroid's own gravity pulls it into a sphere, so the lumps slump away
 * and it glows along its seams with the heat of it, before it cools into a protoplanet. **The
 * swallow**: a planet starts keeping the hydrogen it catches, and a banded envelope gathers
 * round it, thickest at the limb, until it has swallowed the planet whole. **A change of
 * class**: a star's new temperature comes up from the middle of its disc and spreads outwards.
 *
 * And one moment is the opposite of all of them. **First Dark**, the collapse: a neutron star fed
 * past the limit is let fall, and it does not explode, it goes out. The field stills, the star
 * reddens and dims without a flash, everything goes dark but one faint ember, and the sky comes
 * back bent round a black disc. At the turn the photon ring catches, the shadow rings down like a
 * struck bell, and the disc lights from the inside out.
 *
 * This module is only the timeline: given the time since the moment began, what each part of
 * the field should be doing. The field draws it; the game decides when the new body is shown,
 * which is at `turnAt`, so the body and the wave arrive together.
 */

import type { BodyKind } from '../sim/stages';
import { FIRST_LIFE_GLINTS, FIRST_LIFE_SHEEN } from './lifeLook';

export type MomentKind = 'promotion' | 'brief' | 'ignition' | 'collapse' | 'firstLife';

export type Signature = 'rounding' | 'swallow' | 'sweep';

/** The promotions where the physics is the event, from the body before to the body after. */
export function signatureFor(from: BodyKind, to: BodyKind): Signature | null {
  if (from === 'rock' && to === 'world') return 'rounding';
  if (from === 'world' && to === 'gas') return 'swallow';
  if (from === 'star' && to === 'star') return 'sweep';
  return null;
}

interface Timeline {
  /** Seconds from the start to the turn, when the new body is shown. */
  turnAt: number;
  /** How slow the field gets at its stillest, as a fraction of its normal pace. */
  stillest: number;
  /** Seconds for the field to come back to its normal pace after the turn. */
  recover: number;
  /** Seconds for the wave or the light front to cross the field. */
  cross: number;
  end: number;
}

const TIMELINES: Record<MomentKind, Timeline> = {
  // The ordinary promotion: about seven seconds, most of it the field breathing out again.
  promotion: { turnAt: 3.0, stillest: 0.16, recover: 2.6, cross: 3.6, end: 7.2 },
  // When promotions come close together — late in a career, a small star can climb the whole
  // ladder in a couple of minutes — the same shape, short, so the screen is not a light show.
  brief: { turnAt: 0.8, stillest: 0.55, recover: 1.1, cross: 1.8, end: 2.8 },
  // First Light is allowed to take its time. It happens once a run, and it is the run's
  // middle: the moment the thing you are making becomes a star.
  ignition: { turnAt: 4.2, stillest: 0.07, recover: 3.4, cross: 4.6, end: 9.6 },
  // First Dark takes longest of all, and most of it is dark. Its own timeline is below, in
  // `collapse`; these are only the numbers the rest of the class reads.
  collapse: { turnAt: 17, stillest: 0, recover: 3, cross: 3.6, end: 24 },
  // First Life is slow and quiet: stillness, one glint, its doubling, and the turn at 24 s
  // (docs/life.md, section 5). Nothing falls; nothing is darkened; nothing slows, because the
  // world has to be seen turning. Its own timeline is below, in `firstLifeAt`.
  firstLife: { turnAt: 24, stillest: 1, recover: 4, cross: 4.6, end: 30 },
};

/** Seconds from the start of a moment of this kind to its turn. The game times the body to it. */
export function turnDelay(kind: MomentKind): number {
  return TIMELINES[kind].turnAt;
}

export interface MomentFrame {
  /** Multiplies the field's own clock. 1 is normal; near 0 is stillness. */
  speed: number;
  /** 0..1, how far everything except the centre is darkened. First Light only. */
  dim: number;
  /** Extra glow on the body, before and just after the turn. */
  bodyGlow: number;
  /** Multiplies how much of the body is drawn. First Light lets the old one go out. */
  bodyLevel: number;
  /**
   * Multiplies the body being dissolved away after the turn. First Light's old body has
   * already gone out in the dark, so it must not come back for the crossfade.
   */
  previousLevel: number;
  /** How fast one body dissolves into the next at the turn, as a multiple of the usual rate. */
  blendRate: number;
  /** 0..1 of the way across the field the wave or front has travelled, or null before it leaves. */
  front: number | null;
  /** 0..1, how visible the wave or front is. */
  frontAlpha: number;
  /** 0..1, the pinpoint at the centre in the dark just before ignition. */
  spark: number;
  /** 0..1, the light of ignition itself: all at once at the turn, then settling. */
  flare: number;
  /**
   * Whether the front is what lights the field. During First Light nothing lights the rocks
   * until the turn, and after it each rock turns to the new light as the front reaches it.
   * Otherwise the body alone decides.
   */
  frontLights: boolean;
  /** How hard the wave pulls what it passes, as a multiple of an ordinary promotion's. */
  pull: number;
  /** Rounded Off: how round the rock has pulled itself, 0..1, and the heat in its seams. */
  round: number;
  heat: number;
  /** The swallow: how far the envelope has gathered over the planet, 0..1, or null. */
  envelope: number | null;
  /** A change of class: how far the new temperature has spread across the star, 0..1, or null. */
  sweep: number | null;

  // First Dark. At rest each of these leaves the neutron star and the hole as they always are.

  /** How hard the sky is bent, or null for whatever the body bends it by. */
  lens: number | null;
  /**
   * How far the lens's shadow has gone from the neutron star's size to the hole's, 0..1, or null
   * for the body's own. It changes in the dark, where nobody can see it change.
   */
  shadow: number | null;
  /** Multiplies how fast a neutron star's beams sweep round. */
  beams: number;
  /** 0..1, how far a neutron star's light has reddened as it goes out. */
  redden: number;
  /** How bright the hole's photon ring is: 1 at rest, more for a moment as it catches. */
  ring: number;
  /** The ringdown: a strain on the shadow and the sky round it, stretching x and squeezing y. */
  strain: number;
  /** 0..1, how far out from the inside the hole's disc has lit. */
  disc: number;

  // First Life. At rest, none: the world as it was.

  /**
   * How many times its glints have doubled: 0 none, 1 the first glint, then 2, 3 and 4 for two,
   * four and eight of them. A glint comes in over the last whole step, so 2.5 is two and a half-lit pair.
   */
  glints: number;
  /** 0..1, the sheen in the shallows round where it began. */
  sheen: number;
}

export const QUIET: MomentFrame = {
  speed: 1,
  dim: 0,
  bodyGlow: 0,
  bodyLevel: 1,
  previousLevel: 1,
  blendRate: 1,
  front: null,
  frontAlpha: 0,
  spark: 0,
  flare: 0,
  frontLights: false,
  pull: 1,
  round: 0,
  heat: 0,
  envelope: null,
  sweep: null,
  lens: null,
  shadow: null,
  beams: 1,
  redden: 0,
  ring: 1,
  strain: 0,
  disc: 1,
  glints: 0,
  sheen: 0,
};

/**
 * How long each signature runs past the turn, in seconds of an ordinary promotion; a brief
 * moment runs them at half the length. Rounded Off holds the rock while it slumps, then lets
 * it dissolve into the protoplanet.
 */
const SLUMP = 2.2;
const HOLD = 2.4;
const DISSOLVE = 1.6;
/** And once it is round, how long it takes to cool, through the dissolve and after it. */
const COOL = 3.4;
const SWALLOW = 3.6;
const SWEEP = 3.0;

/** How dark First Light gets at its darkest, as a fraction taken off everything but the centre. */
const DARKEST = 0.86;

/**
 * First Dark, in seconds from the moment it is let fall (docs/black-hole.md, section 3). The
 * gather stills the field and slows the beams; then the star reddens and dims, the field's own
 * clock slowing to a freeze with it; then the dark, with one ember in it; then the sky, coming
 * back bent; and the turn.
 */
const COLLAPSE = {
  gather: 4,
  /** The star has gone out to its last glimmer, and the field is frozen. */
  out: 8,
  /** The field and the sky darken from here, and are dark by `dark`. */
  dimFrom: 5,
  dark: 8.5,
  /** In the dark the lens's shadow grows from the neutron star's size to the hole's. */
  growFrom: 9.5,
  grown: 11.5,
  /** The sky comes back from here, and the lens strengthens from weak to full over `bend`. */
  skyFrom: 13,
  skyBack: 2.5,
  bendFrom: 13.5,
  bend: 3,
  /** The ember goes out as the sky comes back. */
  emberOut: 1,
  turn: 17,
  /** After the turn: infall resumes over this, and the disc lights out to its edge over `light`. */
  resume: 3,
  light: 6,
} as const;
/** The ember's brightness, as a fraction of the star's: enough that the screen never looks frozen. */
const EMBER = 0.02;
/** The lens's strength round a neutron star, and round a hole. */
export const WEAK_LENS = 0.6;
export const FULL_LENS = 4.5;
/**
 * The ringdown: two cycles of a hole's l = 2 ring, each a quarter of the last (its real damping,
 * near enough), slowed to something that can be watched.
 */
const RING_PERIOD = 1.4;
const RING_STRAIN = 0.11;
const RING_CYCLES = 2;

const ease = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

export class Moment {
  readonly kind: MomentKind;
  readonly signature: Signature | null;
  private t = 0;
  private readonly tl: Timeline;
  /** A signature's lengths scale with the moment: a brief one runs them at half. */
  private readonly pace: number;
  private readonly end: number;

  constructor(kind: MomentKind, signature: Signature | null = null) {
    this.kind = kind;
    // First Light is its own signature, and so is First Dark.
    this.signature = kind === 'ignition' || kind === 'collapse' || kind === 'firstLife' ? null : signature;
    this.tl = TIMELINES[kind];
    this.pace = this.tl.cross / TIMELINES.promotion.cross;
    const after =
      this.signature === 'rounding'
        ? Math.max(HOLD + DISSOLVE, SLUMP + COOL) * this.pace + 0.1
        : this.signature === 'swallow'
          ? SWALLOW * this.pace + 0.1
          : this.signature === 'sweep'
            ? SWEEP * this.pace + 0.1
            : 0;
    // A signature is never cut off half done: the moment lasts until it has finished.
    this.end = Math.max(this.tl.end, this.tl.turnAt + after);
  }

  get done(): boolean {
    return this.t >= this.end;
  }

  get turned(): boolean {
    return this.t >= this.tl.turnAt;
  }

  /**
   * The game keeps its own time and shows the new body when its clock says so. If that comes
   * before this timeline reaches its turn — a frame early, or a whole gather early when the
   * tab was hidden and nothing was drawn — the moment jumps to its turn, so the body and the
   * wave still arrive together.
   */
  turnNow(): void {
    if (this.t < this.tl.turnAt) this.t = this.tl.turnAt;
  }

  advance(dt: number): MomentFrame {
    this.t += dt;
    const { t, tl } = this;
    if (t >= this.end) return QUIET;
    if (this.kind === 'collapse') return collapseAt(t);
    if (this.kind === 'firstLife') return firstLifeAt(t);

    const gatherEnd = tl.turnAt * 0.66;
    const sinceTurn = t - tl.turnAt;

    // The pace: down through the gather, held at its stillest until the turn, then back.
    const speed =
      sinceTurn < 0
        ? 1 - (1 - tl.stillest) * ease(t / gatherEnd)
        : tl.stillest + (1 - tl.stillest) * ease(sinceTurn / tl.recover);

    const front = sinceTurn < 0 ? null : easeOut(sinceTurn / tl.cross);
    const frontAlpha = front === null ? 0 : Math.min(1, sinceTurn / 0.25) * Math.pow(1 - front, 1.3);

    if (this.kind !== 'ignition') {
      // The body warms through the stillness and cools after the turn.
      const bodyGlow =
        sinceTurn < 0
          ? 0.3 * ease((t - gatherEnd) / (tl.turnAt - gatherEnd))
          : 0.3 * (1 - ease(sinceTurn / 1.6));
      const frame: MomentFrame = { ...QUIET, speed, bodyGlow, front, frontAlpha };
      return this.sign(frame, t, sinceTurn, gatherEnd);
    }

    // First Light. The field and the sky darken through the gather, and the brown dwarf's own
    // dull glow goes out a little before the turn, so there is a breath of real darkness with
    // only a pinpoint in it.
    const dim = sinceTurn < 0 ? DARKEST * ease(t / gatherEnd) : DARKEST * (1 - ease(sinceTurn / tl.cross));
    // After the turn the new star comes up quickly and overbright, white-hot, and settles to
    // its own colour over the next few seconds: a newborn star is not yet in balance.
    const bodyLevel = sinceTurn < 0 ? 1 - ease(t / (tl.turnAt * 0.88)) : ease(sinceTurn / 0.6);
    const bodyGlow = sinceTurn < 0 ? 0 : 2.2 * Math.min(1, sinceTurn / 0.08) * Math.exp(-sinceTurn * 0.85);
    const spark = sinceTurn < 0 ? ease((t - gatherEnd) / (tl.turnAt - gatherEnd)) : 1 - ease(sinceTurn / 0.5);
    const flare = sinceTurn < 0 ? 0 : Math.min(1, sinceTurn / 0.06) * Math.exp(-sinceTurn * 1.3);
    const previousLevel = sinceTurn < 0 ? 1 : 0;
    return {
      ...QUIET,
      speed,
      dim,
      bodyGlow,
      bodyLevel,
      previousLevel,
      blendRate: 3,
      front,
      frontAlpha,
      spark,
      flare,
      frontLights: true,
    };
  }

  /** What a signature adds to an ordinary promotion's frame. */
  private sign(frame: MomentFrame, t: number, sinceTurn: number, gatherEnd: number): MomentFrame {
    const { pace, tl } = this;
    switch (this.signature) {
      case 'rounding': {
        // The seams start to glow in the stillness; at the turn the rock pulls itself round,
        // glowing hottest as it does, and is held there, round, until it has finished slumping.
        // Then it cools, through the dissolve and on in the protoplanet, to nothing at all by
        // the moment's end.
        const slump = SLUMP * pace;
        const cooled = (sinceTurn - slump) / (COOL * pace);
        const heat =
          sinceTurn < 0
            ? 0.55 * ease((t - gatherEnd) / (tl.turnAt - gatherEnd))
            : sinceTurn < slump
              ? 0.55 + 0.45 * ease(sinceTurn / (0.6 * pace))
              : Math.exp(-(sinceTurn - slump) / (2 * pace)) * (1 - ease(cooled));
        return {
          ...frame,
          round: sinceTurn < 0 ? 0 : ease(sinceTurn / slump),
          heat,
          // The field dissolves one body into the next a quarter of the way a second; this many
          // times that takes it `DISSOLVE` seconds, once the rock has been held long enough.
          blendRate: sinceTurn < HOLD * pace ? 0 : 4 / (DISSOLVE * pace),
        };
      }
      case 'swallow':
        // The envelope gathers after the turn, and the wave that goes out pulls in harder: a
        // body that has started keeping its hydrogen takes everything near it.
        return { ...frame, envelope: sinceTurn < 0 ? null : ease(sinceTurn / (SWALLOW * pace)), pull: 2.6 };
      case 'sweep':
        return { ...frame, sweep: sinceTurn < 0 ? null : ease(sinceTurn / (SWEEP * pace)) };
      default:
        return frame;
    }
  }
}

/**
 * First Life, in seconds from when it is watched (docs/life.md, section 5): stillness, with the
 * world turning in its light and nothing falling; one faint glint, and it stays; its doubling,
 * two, four, eight, one doubling every three seconds as the round goes over itself; then a
 * sheen in the shallows, and the turn. From there it holds, and the world's life carries on
 * from exactly here (`FIRST_LIFE_GLINTS`, `FIRST_LIFE_SHEEN`).
 */
const FIRST_LIFE = {
  glint: 6,
  glinted: 8,
  double: 10,
  doubled: 19,
  sheen: 20,
  turn: 24,
} as const;

function firstLifeAt(t: number): MomentFrame {
  const c = FIRST_LIFE;
  const glints =
    t < c.double
      ? ease((t - c.glint) / (c.glinted - c.glint))
      : 1 + (FIRST_LIFE_GLINTS - 1) * Math.min(1, (t - c.double) / (c.doubled - c.double));
  const sheen = FIRST_LIFE_SHEEN * ease((t - c.sheen) / (c.turn - c.sheen));
  return { ...QUIET, glints, sheen };
}

/**
 * First Dark at `t` seconds: First Light run backwards. Nothing flashes. The star goes out the
 * way a collapse looks from outside, which is never quite finishing: its light leaves more slowly
 * every instant, redder and fainter, until there is only an ember of it, and then not that.
 */
function collapseAt(t: number): MomentFrame {
  const c = COLLAPSE;
  const sinceTurn = t - c.turn;

  // The field's own clock: stilled through the gather, slowed to a freeze as the star goes out,
  // held frozen through the dark, and after the turn back to its pace as the infall resumes.
  const speed =
    t < c.gather
      ? 1 - 0.7 * ease(t / c.gather)
      : sinceTurn < 0
        ? 0.3 * (1 - ease((t - c.gather) / (c.out - c.gather)))
        : ease(sinceTurn / c.resume);
  // And the beams slow with it, more than the field does: the star is spinning down.
  const beams = 1 - 0.75 * ease(t / c.gather);
  const redden = ease((t - c.gather) / (c.out - c.gather));

  // Its light: whole through the gather; then falling by e every second, to the ember by the
  // time it is out; the ember breathing, slowly, so the dark is never a frozen screen; and gone
  // as the sky comes back.
  let bodyLevel: number;
  if (sinceTurn >= 0) bodyLevel = 1;
  else if (t < c.gather) bodyLevel = 1;
  else if (t < c.out) bodyLevel = Math.exp((-(t - c.gather) * Math.log(1 / EMBER)) / (c.out - c.gather));
  else bodyLevel = EMBER * (1 + 0.35 * Math.sin(((t - c.out) * Math.PI * 2) / 3.1)) * (1 - ease((t - c.skyFrom) / c.emberOut));

  const dim =
    t < c.skyFrom ? ease((t - c.dimFrom) / (c.dark - c.dimFrom)) : 1 - ease((t - c.skyFrom) / c.skyBack);

  const lens = WEAK_LENS + (FULL_LENS - WEAK_LENS) * ease((t - c.bendFrom) / c.bend);
  const shadow = ease((t - c.growFrom) / (c.grown - c.growFrom));

  if (sinceTurn < 0) {
    return { ...QUIET, speed, dim, bodyLevel, beams, redden, lens, shadow, ring: 0, disc: 0 };
  }

  // The turn. The photon ring catches, all at once and a little overbright, and settles; the
  // shadow rings down; the disc lights from its inner edge outwards.
  const ring = Math.min(1, sinceTurn / 0.15) * (1 + 0.8 * Math.exp(-sinceTurn / 0.9));
  const cycles = sinceTurn / RING_PERIOD;
  const strain =
    cycles < RING_CYCLES ? RING_STRAIN * Math.pow(0.25, cycles) * Math.sin(cycles * Math.PI * 2) : 0;
  return {
    ...QUIET,
    speed,
    dim,
    bodyLevel,
    // The neutron star has gone; the hole comes in at once, under the shadow the lens has drawn.
    previousLevel: 0,
    blendRate: 10,
    beams,
    redden,
    lens,
    shadow,
    ring,
    strain,
    disc: ease(sinceTurn / c.light),
  };
}
