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
 * This module is only the timeline: given the time since the moment began, what each part of
 * the field should be doing. The field draws it; the game decides when the new body is shown,
 * which is at `turnAt`, so the body and the wave arrive together.
 */

export type MomentKind = 'promotion' | 'brief' | 'ignition';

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
};

/** How dark First Light gets at its darkest, as a fraction taken off everything but the centre. */
const DARKEST = 0.86;

const ease = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

export class Moment {
  readonly kind: MomentKind;
  private t = 0;
  private readonly tl: Timeline;

  constructor(kind: MomentKind) {
    this.kind = kind;
    this.tl = TIMELINES[kind];
  }

  get done(): boolean {
    return this.t >= this.tl.end;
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
    if (t >= tl.end) return QUIET;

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
      return { ...QUIET, speed, bodyGlow, front, frontAlpha };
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
    return { speed, dim, bodyGlow, bodyLevel, previousLevel, blendRate: 3, front, frontAlpha, spark, flare, frontLights: true };
  }
}
