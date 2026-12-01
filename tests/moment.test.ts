import { describe, expect, it } from 'vitest';
import { Moment, QUIET, turnDelay, type MomentFrame, type MomentKind } from '../src/render/moment';
import { ParticlePool } from '../src/render/pool';

/**
 * A promotion is a moment with a shape: gather, stillness, turn, recovery. The timeline is
 * plain arithmetic with no Pixi in it, so the shape can be held to here — what the field is
 * doing at each point, and that it always comes back to rest.
 */

const FRAME = 1 / 60;

/** Every frame of a moment, with the time since it began. */
function play(kind: MomentKind, until = 12): Array<{ t: number; f: MomentFrame }> {
  const moment = new Moment(kind);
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
