import { describe, expect, it } from 'vitest';
import {
  CHORUS_SONGS,
  FIRST_LIFE,
  HOLE_ROOT,
  LIFE_ROOT,
  SEA,
  breaker,
  breakerHarmonics,
  chorusLevels,
  chorusSwell,
  firstLifeRound,
  lifeChordVoices,
  lifePitch,
  songEnvelope,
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

describe('the key of life', () => {
  it('is D♭ major, on D♭2, whose five notes are the five of the hole\'s B♭ minor', () => {
    expect(LIFE_ROOT).toBeCloseTo(69.3, 1);
    expect(fromBflat(LIFE_ROOT)).toBe(3);
    const classes = new Set(Array.from({ length: 10 }, (_, d) => fromBflat(lifePitch(d))));
    expect([...classes].sort((a, b) => a - b)).toEqual(PENTATONIC);
  });

  it('counts its degrees from D♭, five to an octave', () => {
    expect(lifePitch(0)).toBeCloseTo(LIFE_ROOT, 6);
    expect(lifePitch(5)).toBeCloseTo(LIFE_ROOT * 2, 6);
    expect(lifePitch(15)).toBeCloseTo(LIFE_ROOT * 8, 6);
    for (let d = 0; d < 30; d++) expect(lifePitch(d + 1)).toBeGreaterThan(lifePitch(d));
  });
});

describe('the chord that grows', () => {
  it('has no voice for one kind of life, one for ten, and a voice for each order of magnitude after', () => {
    const sounding = (kinds: number) => lifeChordVoices(kinds).reduce((sum, v) => sum + v.level, 0);
    expect(sounding(1)).toBe(0);
    expect(sounding(10)).toBeCloseTo(1, 6);
    expect(sounding(1000)).toBeCloseTo(3, 6);
    expect(sounding(9e6)).toBeCloseTo(Math.log10(9e6), 6);
    expect(sounding(1e12)).toBe(7);
  });

  it('fills each voice in turn, from the lowest', () => {
    const voices = lifeChordVoices(3e4);
    expect(voices.map((v) => v.level)).toEqual([1, 1, 1, 1, expect.closeTo(Math.log10(3), 6), 0, 0]);
    for (let i = 1; i < voices.length; i++) {
      expect(voices[i]?.frequency).toBeGreaterThan(voices[i - 1]?.frequency ?? 0);
    }
  });

  it('is in key, from D♭4 up, every voice of it over 100 Hz', () => {
    const voices = lifeChordVoices(9e6);
    expect(voices[0]?.frequency).toBeCloseTo(LIFE_ROOT * 4, 6);
    for (const { frequency } of voices) {
      expect(PENTATONIC).toContain(fromBflat(frequency));
      expect(frequency).toBeGreaterThan(100);
    }
  });
});

describe("First Life's round", () => {
  const notes = firstLifeRound();
  const byVoice = (v: number) => notes.filter((n) => n.voice === v);

  it('is one phrase alone, from six seconds to ten, then the round', () => {
    const alone = notes.filter((n) => n.time < FIRST_LIFE.round);
    expect(alone[0]?.time).toBe(FIRST_LIFE.phrase);
    expect(new Set(alone.map((n) => n.voice))).toEqual(new Set([0]));
    expect(Math.max(...alone.map((n) => n.time + n.length))).toBeLessThanOrEqual(FIRST_LIFE.round);
  });

  it('brings in another voice each second from ten, at most four at once', () => {
    const entries = [0, 1, 2, 3].map((v) => byVoice(v).find((n) => n.time >= FIRST_LIFE.round)?.time);
    expect(entries).toEqual([10, 11, 12, 13]);
    expect(new Set(notes.map((n) => n.voice)).size).toBeLessThanOrEqual(4);
  });

  it('sings the same phrase in every voice, an octave apart at most', () => {
    const phrase = (v: number) => byVoice(v).slice(0, 8);
    const first = phrase(0);
    for (let v = 1; v < 4; v++) {
      const mine = phrase(v);
      expect(mine.length).toBe(first.length);
      const shift = Math.log2((mine[0]?.frequency ?? 1) / (first[0]?.frequency ?? 1));
      expect(Math.abs(shift)).toBeLessThanOrEqual(1);
      mine.forEach((note, i) => {
        expect(note.time - (mine[0]?.time ?? 0)).toBeCloseTo((first[i]?.time ?? 0) - (first[0]?.time ?? 0), 9);
        expect(Math.log2(note.frequency / (first[i]?.frequency ?? 1))).toBeCloseTo(shift, 9);
      });
    }
  });

  it('is pentatonic in D♭, over 100 Hz, and ends on D♭ in time to settle into the drone', () => {
    for (const note of notes) {
      expect(PENTATONIC).toContain(fromBflat(note.frequency));
      expect(note.frequency).toBeGreaterThan(100);
      expect(note.level).toBeGreaterThan(0);
      expect(note.level).toBeLessThanOrEqual(1);
    }
    const last = notes[notes.length - 1];
    expect(fromBflat(last?.frequency ?? 0)).toBe(3);
    expect(last?.frequency).toBeCloseTo(LIFE_ROOT * 4, 6);
    expect((last?.time ?? 0) + (last?.length ?? 0)).toBeLessThanOrEqual(FIRST_LIFE.settle + 1);
  });

  it('turns the key while only one note is left, before the phrase', () => {
    expect(FIRST_LIFE.keyTurn).toBeGreaterThan(4);
    expect(FIRST_LIFE.keyTurn).toBeLessThan(FIRST_LIFE.phrase);
    expect(FIRST_LIFE.turn).toBe(24);
  });
});

describe('the chorus', () => {
  it('is silent until Land, comes in song by song, and is whole before Minds, which add nothing', () => {
    expect(chorusLevels(0)).toEqual([0, 0, 0]);
    expect(chorusLevels(6.99)).toEqual([0, 0, 0]);
    expect(chorusLevels(7.2)[0]).toBeGreaterThan(0);
    expect(chorusLevels(9)).toEqual([1, 1, 1]);
    expect(chorusLevels(12)).toEqual([1, 1, 1]);
    let before = chorusLevels(6);
    for (let ladder = 6; ladder <= 10; ladder += 0.05) {
      const now = chorusLevels(ladder);
      now.forEach((level, i) => expect(level).toBeGreaterThanOrEqual(before[i] ?? 0));
      before = now;
    }
  });

  it('sings high and in key, where a phone is loudest', () => {
    for (const song of CHORUS_SONGS) {
      const frequency = lifePitch(song.degree);
      expect(PENTATONIC).toContain(fromBflat(frequency));
      expect(frequency).toBeGreaterThan(2500);
      expect(frequency).toBeLessThan(5000);
    }
  });

  it('swells with the turn into night, except under a red dwarf, whose world never turns', () => {
    expect(chorusSwell(0)).toBe(0);
    expect(chorusSwell(1)).toBeGreaterThan(0.2);
    expect(chorusSwell(2)).toBeLessThan(0.5);
  });

  it('pulses: each song is pulses from nothing, between nothing and one, with rests', () => {
    for (const song of CHORUS_SONGS) {
      const envelope = songEnvelope(song, 8000);
      expect(envelope.length).toBe(Math.round(song.period * 8000));
      expect(envelope[0]).toBe(0);
      expect(Math.max(...envelope)).toBeCloseTo(1, 2);
      expect(Math.min(...envelope)).toBeGreaterThanOrEqual(0);
      const resting = envelope.filter((v) => v === 0).length / envelope.length;
      expect(resting).toBeGreaterThan(0.2);
    }
  });
});

describe('the sea', () => {
  it('breaks quickly and draws back slowly, and an oscillator playing it peaks at one', () => {
    const { real, imag } = breakerHarmonics();
    const wave = Array.from({ length: 400 }, (_, i) => breaker(i / 400, real, imag));
    const crest = wave.indexOf(Math.max(...wave)) / 400;
    const trough = wave.indexOf(Math.min(...wave)) / 400;
    expect(Math.max(...wave.map(Math.abs))).toBeCloseTo(1, 2);
    // Up in about a quarter of a wave, down over the rest of it.
    const rising = (crest - trough + 1) % 1;
    expect(rising).toBeGreaterThan(0.2);
    expect(rising).toBeLessThan(0.4);
  });

  it('never quite falls silent between waves, nor swells past twice its rest', () => {
    const depth = SEA.swells.reduce((sum, s) => sum + s.depth, 0);
    expect(SEA.rest - depth).toBeGreaterThan(0.2);
    expect(SEA.rest + depth).toBeLessThan(2 * SEA.rest);
  });
});
