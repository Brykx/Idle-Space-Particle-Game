import { describe, expect, it } from 'vitest';
import { Moment, QUIET, signatureFor, turnDelay, type MomentFrame, type MomentKind, type Signature } from '../src/render/moment';
import { ParticlePool } from '../src/render/pool';
import { FIRST_LIFE_GLINTS, FIRST_LIFE_SHEEN, worldLifeLook } from '../src/render/lifeLook';

/**
 * A promotion is a moment with a shape: gather, stillness, turn, recovery. The timeline is
 * plain arithmetic with no Pixi in it, so the shape can be held to here — what the field is
 * doing at each point, and that it always comes back to rest.
 */

const FRAME = 1 / 60;

/** Every frame of a moment, with the time since it began. */
function play(kind: MomentKind, until = 12, signature: Signature | null = null): Array<{ t: number; f: MomentFrame }> {
  const moment = new Moment(kind, signature);
  const frames: Array<{ t: number; f: MomentFrame }> = [];
  for (let t = FRAME; t <= until; t += FRAME) frames.push({ t, f: moment.advance(FRAME) });
  return frames;
}

function at(frames: Array<{ t: number; f: MomentFrame }>, t: number): MomentFrame {
  const found = frames.find((frame) => frame.t >= t);
  if (!found) throw new Error(`no frame at ${t}`);
  return found.f;
}

const KINDS: MomentKind[] = ['promotion', 'brief', 'ignition'];

describe('every moment has the same shape', () => {
  for (const kind of KINDS) {
    it(`${kind}: slows to its stillest at the turn and comes all the way back`, () => {
      const frames = play(kind);
      const turnAt = turnDelay(kind);

      expect(at(frames, 0.05).speed).toBeGreaterThan(0.95);
      // Stillest just before the turn, and nowhere near normal pace.
      const stillest = at(frames, turnAt - 0.02).speed;
      expect(stillest).toBeLessThan(0.6);
      for (const { t, f } of frames) if (t < turnAt) expect(f.speed).toBeGreaterThanOrEqual(stillest - 1e-9);

      // Nothing leaves the body before the turn; the front crosses after it, outwards only.
      for (const { t, f } of frames) if (t < turnAt - FRAME) expect(f.front).toBeNull();
      let last = -1;
      for (const { t, f } of frames) {
        if (t < turnAt + FRAME || f.front === null) continue;
        expect(f.front).toBeGreaterThanOrEqual(last);
        last = f.front;
      }
      expect(last).toBeGreaterThan(0.9);

      // And it ends at rest: the last frames are exactly the quiet one.
      expect(frames.at(-1)?.f).toEqual(QUIET);
    });

    it(`${kind}: never produces a number the field cannot draw`, () => {
      for (const { f } of play(kind)) {
        for (const value of [f.speed, f.dim, f.bodyGlow, f.bodyLevel, f.previousLevel, f.blendRate, f.frontAlpha, f.spark, f.flare]) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
        expect(f.speed).toBeLessThanOrEqual(1);
        expect(f.dim).toBeLessThan(1);
        expect(f.frontAlpha).toBeLessThanOrEqual(1);
      }
    });
  }

  it('gives the brief moment, the one late promotions get, a fraction of the time', () => {
    expect(turnDelay('brief')).toBeLessThan(turnDelay('promotion') / 2);
    const brief = play('brief');
    const done = brief.findIndex(({ f }) => f === QUIET || (f.speed === 1 && f.front === null && f.bodyGlow === 0));
    expect(done * FRAME).toBeLessThan(3.5);
  });
});

describe('First Light', () => {
  const frames = play('ignition');
  const turnAt = turnDelay('ignition');

  it('goes dark through the gather, and the brown dwarf goes out before the turn', () => {
    expect(at(frames, 0.05).dim).toBeLessThan(0.05);
    expect(at(frames, turnAt - 0.05).dim).toBeGreaterThan(0.8);
    expect(at(frames, turnAt - 0.05).bodyLevel).toBeLessThan(0.02);
    // Only First Light darkens anything.
    for (const kind of ['promotion', 'brief'] as const) for (const { f } of play(kind)) expect(f.dim).toBe(0);
  });

  it('waits on a pinpoint, then catches all at once', () => {
    expect(at(frames, 0.5).spark).toBe(0);
    expect(at(frames, turnAt - 0.05).spark).toBeGreaterThan(0.9);
    for (const { t, f } of frames) if (t < turnAt) expect(f.flare).toBe(0);
    const peak = Math.max(...frames.map(({ f }) => f.flare));
    expect(peak).toBeGreaterThan(0.85);
    const peakAt = frames.find(({ f }) => f.flare === peak)?.t ?? 0;
    expect(peakAt - turnAt).toBeLessThan(0.2);
    // The pinpoint is swallowed by what it lit.
    expect(at(frames, turnAt + 0.6).spark).toBe(0);
  });

  it('never lets the old body back in once the new one has come', () => {
    // For as long as the moment lasts, which is longer than the crossfade it guards.
    for (const { t, f } of frames) if (t > turnAt + FRAME && f !== QUIET) expect(f.previousLevel).toBe(0);
    expect(frames.filter(({ t, f }) => t > turnAt + FRAME && f !== QUIET).length * FRAME).toBeGreaterThan(4);
    // The new star is up within a second, overbright, and settles.
    expect(at(frames, turnAt + 1).bodyLevel).toBeGreaterThan(0.99);
    expect(at(frames, turnAt + 0.3).bodyGlow).toBeGreaterThan(at(frames, turnAt + 3).bodyGlow * 3);
  });

  it('lights the field by its front, and gives the light back as it crosses', () => {
    for (const { f } of frames) if (f !== QUIET) expect(f.frontLights).toBe(true);
    expect(at(frames, turnAt + 0.5).dim).toBeGreaterThan(at(frames, turnAt + 3).dim);
    expect(at(frames, 9.5).dim).toBeLessThan(0.02);
  });
});

describe('the game and the field keep one turn', () => {
  it('jumps to the turn when the game shows the new body first', () => {
    const moment = new Moment('ignition');
    moment.advance(0.5);
    expect(moment.turned).toBe(false);
    moment.turnNow();
    expect(moment.turned).toBe(true);
    // The front leaves on the very next frame.
    expect(moment.advance(FRAME).front).not.toBeNull();
  });

  it('does not rewind a moment that has already turned', () => {
    const moment = new Moment('promotion');
    for (let t = 0; t < 5; t += FRAME) moment.advance(FRAME);
    const front = moment.advance(FRAME).front as number;
    moment.turnNow();
    expect(moment.advance(FRAME).front as number).toBeGreaterThanOrEqual(front);
  });
});

describe('the wave of a promotion', () => {
  /** A ring of still particles at the given radii, and their velocities after one tug. */
  function tugged(radii: number[], strength: number): number[] {
    const pool = new ParticlePool(radii.length);
    const geo = { centreX: 0, centreY: 0, viewRadius: 600, spawnRadius: 600, coreRadius: 30 };
    for (let n = 0; n < radii.length; n++) pool.spawn(geo, { gravity: 0, captureDrag: 0, captureTangential: [0, 0], lifetime: 10 }, true);
    const live = [...pool.active].map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
    live.forEach((i, n) => {
      pool.x[i] = radii[n] as number;
      pool.y[i] = 0;
      pool.vx[i] = 0;
      pool.vy[i] = 0;
    });
    pool.tug(0, 0, 300, 40, strength);
    return live.map((i) => pool.vx[i] as number);
  }

  it('pulls in only what it is passing, most at its crest', () => {
    // A wave at 300 reaching 40 either side of it.
    const [inside, justOutside, halfway, crest, beyond] = tugged([200, 255, 280, 300, 400], 50);
    expect(inside).toBe(0);
    expect(justOutside).toBe(0);
    expect(beyond).toBe(0);
    // Inward is towards the centre: a negative x velocity for something at positive x, full
    // strength on the crest and half of it halfway down the band.
    expect(crest).toBeCloseTo(-50, 5);
    expect(halfway).toBeCloseTo(-25, 5);
  });

  it('pushes outwards instead when the strength is negative, as First Light does', () => {
    const [, crest] = tugged([200, 300], -30);
    expect(crest).toBeCloseTo(30, 5);
  });
});

describe('the signatures', () => {
  it('belong to the promotions where the physics is the event, and only those', () => {
    expect(signatureFor('rock', 'world')).toBe('rounding');
    expect(signatureFor('world', 'gas')).toBe('swallow');
    expect(signatureFor('star', 'star')).toBe('sweep');
    for (const [from, to] of [
      ['mote', 'rock'],
      ['rock', 'rock'],
      ['world', 'world'],
      ['gas', 'ember'],
      ['ember', 'star'],
      ['star', 'remnant'],
    ] as const) {
      expect(signatureFor(from, to)).toBeNull();
    }
    // First Light is its own signature, whatever it is handed.
    expect(new Moment('ignition', 'sweep').signature).toBeNull();
  });

  for (const kind of ['promotion', 'brief'] as const) {
    describe(`as a ${kind} moment`, () => {
      const turnAt = turnDelay(kind);
      const live = (signature: Signature) => play(kind, 20, signature).filter(({ f }) => f !== QUIET);

      it('Rounded Off: glows before the turn, pulls itself round after it, and is held until round', () => {
        const frames = live('rounding');
        const before = frames.filter(({ t }) => t < turnAt);
        expect(before.every(({ f }) => f.round === 0)).toBe(true);
        expect(before.at(-1)?.f.heat).toBeGreaterThan(0.4);

        let round = 0;
        for (const { f } of frames) {
          expect(f.round).toBeGreaterThanOrEqual(round);
          round = f.round;
        }
        expect(round).toBe(1);

        // Not a moment of dissolving until the rock is round.
        for (const { f } of frames) if (f.blendRate > 0 && f.round > 0) expect(f.round).toBe(1);
        const dissolving = frames.filter(({ t, f }) => t > turnAt && f.blendRate > 0);
        expect(dissolving.length).toBeGreaterThan(0);
      });

      it('Rounded Off: has finished dissolving, and cooled to nothing, before the moment ends', () => {
        const frames = live('rounding');
        const dissolveStart = frames.find(({ t, f }) => t > turnAt && f.blendRate > 0)?.t ?? Infinity;
        const rate = frames.find(({ t }) => t >= dissolveStart)?.f.blendRate ?? 0;
        // The field dissolves at a quarter of the way a second, times the rate.
        const dissolved = dissolveStart + 1 / (0.25 * rate);
        expect(frames.at(-1)?.t).toBeGreaterThanOrEqual(dissolved - FRAME);
        // So nothing jumps when the moment ends and the quiet frame takes over.
        expect(frames.at(-1)?.f.heat).toBeLessThan(0.02);
      });

      it('the swallow: gathers its envelope after the turn, closes it, and pulls harder', () => {
        const frames = live('swallow');
        for (const { t, f } of frames) if (t < turnAt - FRAME) expect(f.envelope).toBeNull();
        let envelope = 0;
        for (const { t, f } of frames) {
          if (t < turnAt + FRAME) continue;
          expect(f.envelope).not.toBeNull();
          expect(f.envelope as number).toBeGreaterThanOrEqual(envelope);
          envelope = f.envelope as number;
        }
        // Closed before the moment lets go of it, so the planet never shows through a gap.
        expect(envelope).toBe(1);
        expect(frames.find(({ t }) => t > turnAt)?.f.pull).toBeGreaterThan(2);
      });

      it('a change of class: spreads across the star after the turn, all the way', () => {
        const frames = live('sweep');
        for (const { t, f } of frames) if (t < turnAt - FRAME) expect(f.sweep).toBeNull();
        let sweep = 0;
        for (const { t, f } of frames) {
          if (t < turnAt + FRAME) continue;
          expect(f.sweep as number).toBeGreaterThanOrEqual(sweep);
          sweep = f.sweep as number;
        }
        expect(sweep).toBe(1);
      });
    });
  }

  it('runs the brief version of each in about half the time', () => {
    for (const signature of ['rounding', 'swallow', 'sweep'] as const) {
      const long = play('promotion', 20, signature).filter(({ f }) => f !== QUIET).length;
      const short = play('brief', 20, signature).filter(({ f }) => f !== QUIET).length;
      expect(short).toBeLessThan(long * 0.75);
    }
  });

  it('leaves an ordinary promotion with no signature exactly as it was', () => {
    for (const { f } of play('promotion')) {
      expect(f.round).toBe(0);
      expect(f.heat).toBe(0);
      expect(f.envelope).toBeNull();
      expect(f.sweep).toBeNull();
      expect(f.pull).toBe(1);
    }
  });
});

describe('First Dark', () => {
  const turnAt = turnDelay('collapse');
  const frames = play('collapse', 30);
  const live = frames.filter(({ f }) => f !== QUIET);

  it('turns at seventeen seconds, as the game times it', () => {
    expect(turnAt).toBe(17);
    const moment = new Moment('collapse');
    moment.advance(16.9);
    expect(moment.turned).toBe(false);
    moment.advance(0.2);
    expect(moment.turned).toBe(true);
  });

  it('stills the field and slows the beams through the gather, then freezes it until the turn', () => {
    expect(at(frames, 0.05).speed).toBeGreaterThan(0.95);
    expect(at(frames, 3.9).speed).toBeLessThan(0.4);
    expect(at(frames, 3.9).beams).toBeLessThan(0.3);
    for (const { t, f } of frames) if (t > 8.05 && t < turnAt - FRAME) expect(f.speed).toBe(0);
    // And lets it go again after the turn.
    expect(at(frames, turnAt + 4).speed).toBeGreaterThan(0.99);
  });

  it('goes out without a flash: the star dims to an ember and reddens, and nothing brightens', () => {
    for (const { f } of frames) {
      expect(f.spark).toBe(0);
      expect(f.flare).toBe(0);
      expect(f.bodyGlow).toBe(0);
      expect(f.front).toBeNull();
    }
    let last = 1;
    for (const { t, f } of frames) {
      if (t < 4 || t > 8) continue;
      expect(f.bodyLevel).toBeLessThanOrEqual(last + 1e-9);
      last = f.bodyLevel;
    }
    expect(at(frames, 7.95).bodyLevel).toBeLessThan(0.025);
    expect(at(frames, 7.95).redden).toBeGreaterThan(0.95);
  });

  it('is dark, all of it, but for one faint ember that never looks frozen', () => {
    const dark = frames.filter(({ t }) => t > 8.6 && t < 13);
    for (const { f } of dark) {
      expect(f.dim).toBe(1);
      expect(f.bodyLevel).toBeGreaterThan(0.005);
      expect(f.bodyLevel).toBeLessThan(0.03);
    }
    const levels = dark.map(({ f }) => f.bodyLevel);
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.005);
    // And the ember has gone before the turn.
    expect(at(frames, turnAt - 0.5).bodyLevel).toBe(0);
  });

  it('brings the sky back bent: the shadow grows in the dark, and the lens from weak to full', () => {
    for (const { f } of frames) if (f.shadow !== null && f.shadow > 0 && f.shadow < 1) expect(f.dim).toBe(1);
    expect(at(frames, 2).lens).toBeCloseTo(0.6, 6);
    expect(at(frames, 13.4).lens).toBeCloseTo(0.6, 6);
    expect(at(frames, 16.6).lens).toBeCloseTo(4.5, 6);
    let lens = 0;
    for (const { f } of live) {
      expect(f.lens as number).toBeGreaterThanOrEqual(lens - 1e-9);
      lens = f.lens as number;
    }
    expect(at(frames, 15.6).dim).toBeLessThan(0.01);
  });

  it('at the turn the photon ring catches and the shadow rings down, two cycles each a quarter of the last', () => {
    expect(at(frames, turnAt + 0.3).ring).toBeGreaterThan(1.3);
    expect(at(frames, turnAt + 5).ring).toBeCloseTo(1, 1);
    const strains = live.filter(({ t }) => t >= turnAt).map(({ t, f }) => ({ t: t - turnAt, h: f.strain }));
    // Peaks of the same sign, a cycle apart.
    const peak = (from: number, to: number): number => Math.max(...strains.filter(({ t }) => t >= from && t < to).map(({ h }) => h));
    const first = peak(0, 0.7);
    const second = peak(1.4, 2.1);
    expect(first).toBeGreaterThan(0.05);
    expect(second / first).toBeGreaterThan(0.2);
    expect(second / first).toBeLessThan(0.3);
    for (const { t, h } of strains) if (t > 2.85) expect(h).toBe(0);
    for (const { t, f } of frames) if (t < turnAt) expect(f.strain).toBe(0);
  });

  it('lights the disc from the inside out over six seconds, with the neutron star gone for good', () => {
    for (const { t, f } of frames) if (t < turnAt - FRAME) expect(f.disc).toBe(0);
    let disc = 0;
    for (const { t, f } of live) {
      if (t < turnAt + FRAME) continue;
      expect(f.disc).toBeGreaterThanOrEqual(disc);
      disc = f.disc;
      expect(f.previousLevel).toBe(0);
    }
    expect(at(frames, turnAt + 3).disc).toBeGreaterThan(0.3);
    expect(at(frames, turnAt + 3).disc).toBeLessThan(0.7);
    expect(at(frames, turnAt + 6.05).disc).toBe(1);
  });

  it('never produces a number the field cannot draw, and ends at rest', () => {
    for (const { f } of frames) {
      for (const value of [f.speed, f.dim, f.bodyLevel, f.previousLevel, f.blendRate, f.beams, f.redden, f.ring, f.disc, f.strain]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(f.speed).toBeGreaterThanOrEqual(0);
      expect(f.speed).toBeLessThanOrEqual(1);
      expect(f.dim).toBeGreaterThanOrEqual(0);
      expect(f.dim).toBeLessThanOrEqual(1);
    }
    expect(frames.at(-1)?.f).toEqual(QUIET);
    // The last frame of the moment is the hole at rest, so nothing jumps when it lets go.
    const last = live.at(-1)?.f as MomentFrame;
    expect(last.lens).toBeCloseTo(4.5, 6);
    expect(last.disc).toBe(1);
    expect(last.ring).toBeCloseTo(1, 2);
    expect(last.speed).toBe(1);
  });

  it('leaves the other moments exactly as they were', () => {
    for (const kind of KINDS) {
      for (const { f } of play(kind)) {
        expect(f.lens).toBeNull();
        expect(f.shadow).toBeNull();
        expect(f.beams).toBe(1);
        expect(f.redden).toBe(0);
        expect(f.ring).toBe(1);
        expect(f.strain).toBe(0);
        expect(f.disc).toBe(1);
      }
    }
    expect(signatureFor('remnant', 'hole')).toBeNull();
    expect(new Moment('collapse', 'sweep').signature).toBeNull();
  });
});

describe('First Life', () => {
  const frames = play('firstLife', 32);

  it('turns at twenty-four seconds, as the game times it, and is over by thirty', () => {
    expect(turnDelay('firstLife')).toBe(24);
    expect(frames.at(-1)?.f).toEqual(QUIET);
    expect(at(frames, 29.9)).not.toEqual(QUIET);
  });

  it('never stills, darkens or sends a wave: the world is seen turning in its light', () => {
    for (const { f } of frames) {
      expect(f.speed).toBe(1);
      expect(f.dim).toBe(0);
      expect(f.front).toBeNull();
      expect(f.frontAlpha).toBe(0);
      expect(f.bodyGlow).toBe(0);
      expect(f.bodyLevel).toBe(1);
      expect(f.flare).toBe(0);
    }
  });

  it('is still for six seconds, then one faint glint, and it stays', () => {
    expect(at(frames, 5.9).glints).toBe(0);
    expect(at(frames, 7).glints).toBeGreaterThan(0);
    expect(at(frames, 7).glints).toBeLessThan(1);
    expect(at(frames, 8.1).glints).toBe(1);
    expect(at(frames, 9.9).glints).toBe(1);
  });

  it('doubles from ten seconds, two, four, eight, and then holds', () => {
    let last = 0;
    for (const { f } of frames.filter(({ t }) => t < 30)) {
      expect(f.glints).toBeGreaterThanOrEqual(last - 1e-12);
      last = f.glints;
    }
    expect(at(frames, 13.1).glints).toBeGreaterThanOrEqual(2);
    expect(at(frames, 16.1).glints).toBeGreaterThanOrEqual(3);
    expect(at(frames, 19.1).glints).toBe(FIRST_LIFE_GLINTS);
  });

  it('brings a sheen into the shallows from twenty seconds, whole by the turn', () => {
    expect(at(frames, 19.9).sheen).toBe(0);
    expect(at(frames, 22).sheen).toBeGreaterThan(0);
    expect(at(frames, 24.05).sheen).toBe(FIRST_LIFE_SHEEN);
  });

  it('hands the world over to its life exactly where life starts, so the turn is not a pop', () => {
    const turn = at(frames, 24.05);
    const life = worldLifeLook({ ladder: 0, seconds: 0, light: 2, origin: 'vents', leaves: 'green', seed: 1 });
    expect(turn.glints).toBe(life.glints);
    expect(turn.sheen).toBe(life.sheen);
  });

  it('leaves every other moment without glints or a sheen', () => {
    for (const kind of [...KINDS, 'collapse'] as MomentKind[]) {
      for (const { f } of play(kind)) {
        expect(f.glints).toBe(0);
        expect(f.sheen).toBe(0);
      }
    }
  });
});
