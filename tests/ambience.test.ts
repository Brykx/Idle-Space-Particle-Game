import { describe, expect, it } from 'vitest';
import {
  HOLE_ROOT,
  chirpCurves,
  evaporationQuanta,
  groupSkyVoices,
  heartbeatSeconds,
  quantumGap,
  quantumPitch,
  quantumWait,
  returnGlintPartials,
  skyChordLevel,
  skyChordPitch,
} from '../src/audio/ambience';

/**
 * The hole's sounds are numbers before they are sound: a key, the rate of a heartbeat, the
 * pitch of a quantum, the shape of a chirp. Those are held to here, where there is no Web Audio;
 * the browser test renders them and listens.
 */

/** Semitones from B♭, folded into one octave. */
const fromBflat = (frequency: number) => (((Math.round(12 * Math.log2(frequency / HOLE_ROOT)) % 12) + 12) % 12);
const PENTATONIC = [0, 3, 5, 7, 10];

/** A small seeded generator, the same every run. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('the key of the hole', () => {
  it('is B♭0, so its bell at eight times the root is B♭3', () => {
    expect(HOLE_ROOT).toBeCloseTo(29.135, 3);
    expect(HOLE_ROOT * 8).toBeCloseTo(233.08, 2);
  });
});

describe("the neutron star's heartbeat", () => {
  it('is one pulse per sweep of the beams, π/0.30 s at rest, quickening to four seconds fed', () => {
    expect(heartbeatSeconds(0)).toBeCloseTo(Math.PI / 0.3, 6);
    expect(heartbeatSeconds(1)).toBeCloseTo(4, 6);
    for (let i = 0; i < 10; i++) expect(heartbeatSeconds((i + 1) / 10)).toBeLessThan(heartbeatSeconds(i / 10));
  });

  it('stays in that range whatever it is given', () => {
    expect(heartbeatSeconds(-3)).toBeCloseTo(Math.PI / 0.3, 6);
    expect(heartbeatSeconds(7)).toBeCloseTo(4, 6);
    expect(heartbeatSeconds(Number.NaN)).toBeCloseTo(Math.PI / 0.3, 6);
  });
});

describe('Hawking quanta', () => {
  const youngest = Math.log10(2.3);

  it('come about every two and a half seconds from the youngest hole, and sparser as it grows', () => {
    expect(quantumGap(youngest)).toBeCloseTo(2.5, 6);
    let last = 0;
    for (let orders = youngest; orders <= 10.7; orders += 1) {
      expect(quantumGap(orders)).toBeGreaterThan(last);
      last = quantumGap(orders);
    }
    expect(quantumGap(10.7)).toBeGreaterThan(15);
  });

  it('come at random, averaging the gap, never bunched nor forgotten', () => {
    const orders = Math.log10(40);
    const mean = quantumGap(orders);
    const waits = Array.from({ length: 2000 }, (_, i) => quantumWait(orders, (i + 0.5) / 2000));
    const average = waits.reduce((a, b) => a + b, 0) / waits.length;
    expect(average / mean).toBeGreaterThan(0.95);
    expect(average / mean).toBeLessThan(1.05);
    for (const wait of waits) {
      expect(wait).toBeGreaterThanOrEqual(0.2 * mean - 1e-9);
      expect(wait).toBeLessThanOrEqual(4 * mean + 1e-9);
    }
  });

  it('are on the pentatonic over B♭, from B♭5 for the youngest hole, a step lower each order of magnitude', () => {
    const pitches = (orders: number) => [0, 0.2, 0.4, 0.6, 0.8, 0.999].map((u) => quantumPitch(orders, u));
    expect(Math.min(...pitches(youngest))).toBeCloseTo(HOLE_ROOT * 32, 6);
    for (let orders = youngest; orders <= 10.7; orders += 0.5) {
      for (const f of pitches(orders)) {
        expect(PENTATONIC).toContain(fromBflat(f));
        expect(f).toBeGreaterThan(200);
      }
    }
    // A Ultramassive hole is two octaves colder than the first.
    expect(Math.min(...pitches(10.7))).toBeCloseTo(HOLE_ROOT * 8, 6);
    expect(Math.max(...pitches(10.7))).toBeLessThan(Math.min(...pitches(youngest)));
  });
});

describe('the chirp of two holes becoming one', () => {
  const { frequency, gain, start, end } = chirpCurves(HOLE_ROOT, 1.6);

  it('starts on B♭2 and ends exactly on A♭5, as GW150914 went from 35 to 250 Hz', () => {
    expect(start).toBeCloseTo(HOLE_ROOT * 4, 6);
    expect(frequency[0]).toBeCloseTo(start, 3);
    expect(end).toBeCloseTo(830.61, 1);
    expect(frequency[frequency.length - 1]).toBeCloseTo(end, 1);
    expect(end / start).toBeCloseTo(250 / 35, 1);
    expect(fromBflat(end)).toBe(10);
  });

  it('rises ever faster, as (1 - t/T)^(-3/8)', () => {
    for (let i = 1; i < frequency.length; i++) expect(frequency[i]!).toBeGreaterThan(frequency[i - 1]!);
    const third = frequency[Math.floor(frequency.length / 3)]! - frequency[0]!;
    const last = frequency[frequency.length - 1]! - frequency[Math.floor((2 * frequency.length) / 3)]!;
    expect(last).toBeGreaterThan(4 * third);
  });

  it('swells as f^(2/3) to its loudest at the merger, then rings down to nothing', () => {
    const peak = Math.max(...gain);
    expect(peak).toBeCloseTo(1, 1);
    const i = Math.floor(frequency.length / 2);
    const t = (1.6 * i) / (frequency.length - 1);
    const g = gain[Math.round((t / 1.9) * (gain.length - 1))]!;
    expect(g).toBeCloseTo(Math.pow(frequency[i]! / end, 2 / 3), 1);
    expect(gain[gain.length - 1]).toBe(0);
    for (const v of [...frequency, ...gain]) expect(Number.isFinite(v)).toBe(true);
  });

  it('starts between 100 and 200 Hz in any key, so a phone hears all of it', () => {
    for (const root of [27.5, 55, 220, 440]) {
      const curves = chirpCurves(root, 1.6);
      expect(curves.start).toBeGreaterThanOrEqual(100);
      expect(curves.start).toBeLessThan(200);
    }
  });
});

describe('the far future', () => {
  it('pitches each star by class up the B♭ pentatonic, M on 233 Hz to O on 554 Hz', () => {
    expect(skyChordPitch(0)).toBeCloseTo(233.08, 1);
    expect(skyChordPitch(6)).toBeCloseTo(554.37, 1);
    for (let c = 0; c < 6; c++) {
      expect(skyChordPitch(c + 1)).toBeGreaterThan(skyChordPitch(c));
      expect(PENTATONIC).toContain(fromBflat(skyChordPitch(c)));
    }
  });

  it('keeps the chord as loud with five stars as with five hundred', () => {
    for (const n of [1, 5, 50, 500]) expect(n * skyChordLevel(n) ** 2).toBeCloseTo(0.16 ** 2, 9);
  });

  it('gives each star a voice of its own while there are few, and shares them out past that', () => {
    const few = Array.from({ length: 12 }, (_, i) => ({ classIndex: i % 7, pan: i / 12 }));
    expect(groupSkyVoices(few)).toHaveLength(12);
    const many = Array.from({ length: 300 }, (_, i) => ({ classIndex: i % 7, pan: Math.sin(i) }));
    const groups = groupSkyVoices(many);
    expect(groups.length).toBeLessThanOrEqual(35);
    const members = groups.flatMap((g) => g.members).sort((a, b) => a - b);
    expect(members).toEqual(many.map((_, i) => i));
  });

  it("ends with the hole's last quanta, sparse and low, rising to many and high", () => {
    const quanta = evaporationQuanta(12, seeded(3));
    expect(quanta[0]!.frequency).toBeCloseTo(HOLE_ROOT * 8, 1);
    const last = quanta[quanta.length - 1]!;
    expect(last.frequency).toBeGreaterThan(3500);
    expect(last.frequency).toBeLessThan(5600);
    // From about 0.4 a second at the start to about 9 a second at the end.
    expect(quanta.filter((q) => q.time < 3).length).toBeLessThanOrEqual(3);
    expect(quanta.filter((q) => q.time > 11).length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < quanta.length; i++) expect(quanta[i]!.time).toBeGreaterThan(quanta[i - 1]!.time);
    for (const q of quanta) {
      expect(PENTATONIC).toContain(fromBflat(q.frequency));
      expect(q.time).toBeGreaterThanOrEqual(0);
      expect(q.time).toBeLessThan(12);
      expect(q.level).toBeGreaterThan(0);
      expect(q.decay).toBeGreaterThan(0);
    }
  });

  it('brings the sky back a step higher each glint, for as many stars as there are', () => {
    for (let step = 0; step < 60; step++) {
      const partials = returnGlintPartials(step);
      expect(partials.reduce((sum, p) => sum + p.weight, 0)).toBeCloseTo(1, 9);
      for (const p of partials) {
        expect(p.frequency).toBeGreaterThanOrEqual(100);
        expect(p.frequency).toBeLessThan(8000);
        // Every partial is the step's note, in one octave or another.
        expect(fromBflat(p.frequency)).toBe(PENTATONIC[step % 5]);
      }
    }
    // And it brightens as it climbs.
    const centre = (step: number) => returnGlintPartials(step).reduce((sum, p) => sum + p.weight * Math.log2(p.frequency), 0);
    expect(centre(40)).toBeGreaterThan(centre(0) + 0.5);
  });
});
