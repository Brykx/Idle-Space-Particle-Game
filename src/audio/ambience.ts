import { TOV_LIMIT } from '../sim/hole';
import { stageIndexById } from '../sim/stages';

/**
 * Sound, if you want it.
 *
 * Generated, not recorded: a drone that follows what is in the middle of the screen, a few
 * sparse notes over it, and a bell when something changes. No files to load, nothing that
 * loops audibly, and nothing at all until the player asks — a game that makes noise
 * uninvited is a game asking for attention, which is the thing this one is trying not to do.
 *
 * The neutron star and the black hole have a key of their own, B♭, and sounds of their own: a
 * heartbeat, one pulse each time the neutron star's beams sweep past; at a hole, Hawking quanta
 * in place of the notes and a breath while it feeds; the collapse, which sinks into silence and
 * comes back as the hole's bell; the chirp of two holes becoming one; and the far future, in
 * which the drone becomes your sky as a chord, star by star, and then goes out.
 *
 * Every piece of the graph is built against a `BaseAudioContext`, so the same code that plays
 * it can also render it offline, which is how it is tested: a few seconds into an
 * `OfflineAudioContext`, then the samples checked for silence, clipping and NaN.
 */

/**
 * The drone's root for each step of the ladder, as semitones below A3. A minor pentatonic,
 * descending: the heavier the body, the lower it hums, and a pentatonic has no interval in it
 * that sounds wrong against any other, so the notes above it can be chosen at random.
 */
const LADDER_SEMITONES = [0, -3, -5, -7, -10, -12, -15, -17, -19, -22, -24, -27, -29, -31, -34, -36];
const A3 = 220;
/** Notes above the drone: the same scale, an octave or two up. */
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];

const semitone = (n: number) => Math.pow(2, n / 12);

/** Ambience level at full volume. Low on purpose: this sits under whatever else is playing. */
const MASTER = 0.35;

/**
 * The key of the neutron star and the hole: B♭0, 29.1 Hz. The pressure waves round the black
 * hole in the Perseus cluster are a B♭, fifty-seven octaves below middle C. It is lower than any
 * step of the ladder, so the drone's own fundamental is felt more than heard, and everything
 * over it carries an octave a phone's speaker can play.
 */
export const HOLE_ROOT = A3 * semitone(-35);

/** The youngest hole, just past the limit, in orders of magnitude of suns. */
const FIRST_HOLE_ORDERS = Math.log10(TOV_LIMIT);

/** The breath at its fullest, while a hole is fed as fast as it can be. */
const BREATH_LEVEL = 0.1;
/**
 * The breath's three bands, as multiples of the root, with their sharpness and the period in
 * seconds of the slow drift that detunes each: B♭2, B♭3 and F4, never quite still.
 */
const BREATH_BANDS: Array<[ratio: number, q: number, drift: number]> = [
  [4, 12, 29],
  [8, 9, 41],
  [12, 7, 53],
];
/** Two noises of lengths that share no rhythm, so their sum never audibly repeats. */
const BREATH_NOISES: Array<[seconds: number, seed: number, pan: number]> = [
  [7.3, 0x2f6b1e3d, -0.35],
  [11.9, 0x51c3a97b, 0.35],
];

/**
 * The key of life: D♭ major pentatonic, which is the hole's B♭ minor pentatonic heard from its
 * third. None of the five notes change; what was dark becomes warm. The drone's root is D♭2,
 * 69 Hz, an octave and a minor third over the hole's, so it is heard more than felt, and its
 * octave and fifths above carry it on a phone.
 */
export const LIFE_ROOT = HOLE_ROOT * semitone(15);
/** Notes over life's drone: the major pentatonic over D♭, one and two octaves up. */
const LIFE_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
/** How much of the fifths and octaves over the root a living world's drone carries: all, for warmth. */
const LIFE_UPPER = 1;
/** Seconds the drone's filter takes to open and close: its slow breath. */
const DRONE_BREATH = 31;
/** The drone's filter at a living world: warm, and warmer in a brighter light. And how deeply it breathes. */
const lifeCutoff = (light: number) => 560 + 120 * Math.round(clamp(light, 0, 2, 2));
const LIFE_BREATH = 150;
/** Seconds the drone takes to come back in D♭ under First Life's bell, when it had to be retuned first. */
const ALIVE_RETURN = 6;
/** A world just alive, as First Life's turn hears it until it is told which world it is. */
const JUST_ALIVE: LifeSound = { ladder: 0, kinds: 1, world: 'ocean', light: 1 };

/**
 * The chord that grows, one voice for each order of magnitude of kinds of life, as degrees of
 * life's scale over its root (`lifePitch`). From the bottom up, the way the sky's chord in the
 * far future empties from the top down: D♭4, then its fifth, its octave, the third that makes
 * it major, the fifth again, and the sixth and ninth that colour it. That is the order a
 * string's overtones come in, with the sixth standing in for the seventh, which is not in the key.
 */
const LIFE_CHORD = [10, 13, 15, 17, 18, 19, 21];
/** One voice of the chord at its fullest: a pair of sines, each carrying half of it. */
const LIFE_CHORD_VOICE = 0.035;

/**
 * First Life, in seconds from its start (docs/life.md, section 5). The drone thins to one note,
 * and once everything else has gone the key turns; the phrase; the round; the drone back.
 */
export const FIRST_LIFE = {
  /** Everything but the one note has gone, and is retuned to D♭ where nobody can hear it. */
  keyTurn: 4.6,
  phrase: 6,
  /** The round begins: the phrase again, and each second another voice over it. */
  round: 10,
  /** The drone comes back from here, and is whole by the turn. */
  settle: 20,
  turn: 24,
} as const;

/**
 * The phrase: sol, mi sol, la sol mi re, do. One note, then two, then four, as the glint
 * doubles, and home. Each entry is [beat in seconds, length, degree of life's scale], from A♭5
 * down to D♭5. Sung against itself a second apart, every beat of it is D♭ major with its sixth
 * and ninth, so it can copy itself as often as it likes.
 */
const PHRASE: ReadonlyArray<readonly [at: number, length: number, degree: number, accent: number]> = [
  [0, 1, 18, 1],
  [1, 0.5, 17, 0.8],
  [1.5, 0.5, 18, 0.8],
  [2, 0.25, 19, 0.7],
  [2.25, 0.25, 18, 0.62],
  [2.5, 0.25, 17, 0.62],
  [2.75, 0.25, 16, 0.62],
  [3, 1, 15, 0.9],
];
/**
 * The round's four voices: the octave each sings in, where it is across the sky, how loud, and
 * the times it starts the phrase. The first sings it alone, then again; each of the others comes
 * in a second after the last, spreading out like the glints, and sings it twice. They end one by
 * one, as a round does, and the last of them ends on D♭4, which is the drone's own note.
 */
const ROUND_VOICES: ReadonlyArray<{ octave: number; pan: number; level: number; starts: readonly number[] }> = [
  { octave: 0, pan: 0, level: 1, starts: [6, 10, 14] },
  { octave: 0, pan: -0.4, level: 0.85, starts: [11, 15] },
  { octave: 1, pan: 0.45, level: 0.5, starts: [12, 16] },
  { octave: -1, pan: -0.12, level: 0.8, starts: [13, 17] },
];
/** A note of the round at its loudest, and how quickly it dies away: a soft mallet, in a large room. */
const ROUND_LEVEL = 0.14;
const ROUND_DECAY = 0.65;

/**
 * The insects, from Land on: three songs, each a pure tone on a note of the key, as a cricket's
 * is — it sings on the one note its wing resonates at — pulsed in its own rhythm. `syllable` is
 * how long each pulse lasts and `gap` the time from one to the next; `pulses` come in each
 * chirp, one chirp each `period`; and two of each sing, a little apart in pitch and in time, so
 * they drift in and out of step as crickets do. `from` and `to` are where on the ladder each
 * comes in: crickets first, on land, and the rest with the flowers.
 */
export const CHORUS_SONGS: ReadonlyArray<{
  degree: number;
  syllable: number;
  gap: number;
  pulses: number;
  period: number;
  level: number;
  /** Where it sings on the night side, from the evening's edge. */
  pan: number;
  from: number;
  to: number;
}> = [
  // A field cricket's chirp, four pulses at thirty a second, three chirps a second: D♭8.
  { degree: 30, syllable: 0.014, gap: 0.034, pulses: 4, period: 0.36, level: 1, pan: -0.25, from: 7, to: 7.7 },
  // A tree cricket's trill, long and soft, on A♭7.
  { degree: 28, syllable: 0.009, gap: 0.024, pulses: 60, period: 2.3, level: 0.6, pan: 0.3, from: 7.4, to: 8.3 },
  // A katydid's call, three rasps and a rest, on F7.
  { degree: 27, syllable: 0.05, gap: 0.14, pulses: 3, period: 1.15, level: 0.7, pan: 0.05, from: 8, to: 8.9 },
];
/** The two singers of each song: their detune in cents, how much slower, and where in the song each starts. */
const SINGERS: ReadonlyArray<readonly [cents: number, stretch: number, offset: number]> = [
  [-6, 1, 0],
  [7, 1.037, 0.43],
];
/** One singer at its loudest. Two to four kilohertz is where hearing is keenest, so: quietly. */
const CHORUS_LEVEL = 0.03;
/** Samples a second for a song's pulses: far fewer than a sound needs, and plenty for its shape. */
const ENVELOPE_RATE = 8000;
/**
 * The world turns in about two minutes in the field (`SPIN.world` in render/shading.ts), so the
 * chorus swells and fades with it, as the land on it passes into evening. Its near face turns
 * from the right limb into the light, so the evening side is round behind the left one.
 */
const WORLD_DAY = (2 * Math.PI) / 0.05;
const DUSK_PAN = -0.35;
/**
 * The sea and the wind are low-passed here before anything else, so that nothing of them is
 * left up where the insects sing: band-limited, as weather heard from far off is.
 */
const WORLD_NOISE_BELOW = 1100;

/**
 * The world's water and wind: where each band is, how loud, and how it swells: the sea's waves,
 * and the wind's gusts; and under them a slower rise and fall, which is the drone's own breath,
 * so the world and its drone breathe together.
 */
interface Swell {
  period: number;
  depth: number;
  /** How far it moves the band, in Hz, at its height. */
  brighten: number;
  /** A wave on the shore, up quickly as it breaks and back slowly; or a sine. */
  breaking: boolean;
}
interface Weather {
  floor: number;
  centre: number;
  q: number;
  rest: number;
  level: number;
  swell: Swell;
  breath: { depth: number; brighten: number };
}
export const SEA: Weather = {
  floor: 110,
  centre: 520,
  q: 0.5,
  rest: 0.6,
  level: 0.45,
  swell: { period: 10.3, depth: 0.25, brighten: 260, breaking: true },
  breath: { depth: 0.08, brighten: 0 },
};
export const WIND: Weather = {
  floor: 150,
  centre: 400,
  q: 1.4,
  rest: 0.55,
  level: 0.38,
  swell: { period: 13.7, depth: 0.25, brighten: 170, breaking: false },
  breath: { depth: 0.15, brighten: 60 },
};

/**
 * First Life's bell, a major-third bell on D♭4: each partial as [multiple of its note, level,
 * seconds to die away]. Its hum, its note, the major third, the fifth, the nominal an octave up,
 * and the tenth, twelfth and double octave over that, shorter the higher they are.
 */
const LIFE_BELL: ReadonlyArray<readonly [ratio: number, level: number, decay: number]> = [
  [0.5, 0.55, 9],
  [1, 0.6, 7.5],
  [semitone(4), 0.5, 6],
  [semitone(7), 0.32, 4.5],
  [2, 0.7, 5.5],
  [2 * semitone(4), 0.22, 3],
  [2 * semitone(7), 0.16, 2.4],
  [4, 0.1, 1.6],
];
const LIFE_BELL_LEVEL = 0.16;
/** How quickly a note of the round speaks, and how quickly what is left of it is damped. */
const ROUND_ATTACK = 0.006;
const ROUND_DAMP = 0.012;

/** Seconds into a collapse at which the drone begins to sink, and at which there is nothing. */
const COLLAPSE_GLIDE = 4;
const COLLAPSE_DARK = 8;
/** Seconds the drone takes to come back after the hole's bell. */
const RING_RETURN = 10;
/** How long the chirp holds its last note while it rings down. */
const RINGDOWN = 0.3;

export interface HoleSound {
  /** A neutron star being fed until it falls, or the hole it became. */
  kind: 'neutron' | 'hole';
  /** How much is falling in, 0 to 1. */
  feed: number;
  /** log10 of its mass in suns. */
  orders: number;
}

/** Life on the world in the middle, as the drone hears it. See `sim/life.ts`. */
export interface LifeSound {
  /** Where life is on its ladder: the rung's index plus how far through it, 0 at First Life. */
  ladder: number;
  /** Kinds of life now, one to about nine million: the chord has a voice per order of magnitude. */
  kinds: number;
  /** An ocean world's sea, or a desert's wind. */
  world: 'ocean' | 'desert';
  /** Its star: 0 a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
  light: number;
}

export interface DroneState {
  /** Ladder index, 0 for dust. */
  stage: number;
  /** A body that shines: the drone opens up and brightens. */
  luminous: boolean;
  /** Whether there is a star being made at all. Between stars the drone all but stops. */
  present: boolean;
  /**
   * A neutron star or a hole in the middle, between stars. While there is one the key is B♭. A
   * neutron star has a heartbeat that quickens with `feed`; at a hole Hawking quanta take the
   * notes' place, sparser and lower with every order of magnitude, and while something is
   * falling in the breath plays at the level of `feed`, silent at 0.
   */
  hole?: HoleSound;
  /**
   * The living world in the middle, from First Life on: between stars, or visited during a run.
   * While there is one the key is D♭ major, on the hole's own five notes, whatever `hole` says,
   * and the drone is there whatever `present` says; and the world is heard as section 11 of
   * docs/life.md says. Into it and out of it the drone is cut and retuned unheard, as a change
   * of scene, rather than heard sliding from key to key.
   */
  life?: LifeSound;
}

/** One of your stars, as the far future hears it. */
export interface SkyVoice {
  /** Its spectral class, 0 for M up to 6 for O. */
  classIndex: number;
  /** Where it is across the sky, -1 at the left to 1 at the right. */
  pan: number;
}

/** A number, or `fallback` when it is not one, kept between `lo` and `hi`. */
function clamp(x: number, lo: number, hi: number, fallback = lo): number {
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
}

/** Semitones above the root of the pentatonic's `d`th degree, five to an octave, for any whole d. */
function pentatonic(d: number): number {
  const octave = Math.floor(d / 5);
  return octave * 12 + (SCALE[d - octave * 5] ?? 0);
}

/** The note of the pentatonic over `base` nearest to `frequency`. */
function nearestPentatonic(frequency: number, base: number): number {
  const semis = 12 * Math.log2(frequency / base);
  const octave = Math.floor(semis / 12);
  let best = 0;
  for (const step of [0, 3, 5, 7, 10, 12]) {
    if (Math.abs(semis - octave * 12 - step) < Math.abs(semis - octave * 12 - best)) best = step;
  }
  return base * semitone(octave * 12 + best);
}

/** The same note moved by octaves into [lo, 2 lo). */
function octaveInto(frequency: number, lo: number): number {
  let f = Number.isFinite(frequency) && frequency > 0 ? frequency : lo;
  while (f < lo) f *= 2;
  while (f >= lo * 2) f /= 2;
  return f;
}

/** A small seeded generator, for sounds that should come out the same every time they are rendered. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * Seconds between the neutron star's heartbeats: one pulse per sweep of its beams. At the
 * remnant shader's rate a sweep takes π/0.30 s, about ten and a half. Accretion spins a neutron
 * star up — it is how millisecond pulsars are made — so fed, it quickens towards four.
 */
export function heartbeatSeconds(feed: number): number {
  const rest = Math.PI / 0.3;
  return rest * Math.pow(4 / rest, clamp(feed, 0, 1));
}

/**
 * Mean seconds between Hawking quanta: two and a half for the youngest hole. A hole radiates
 * like a body whose temperature falls as its mass grows, so a hole you feed gets colder, and
 * every order of magnitude it gains makes them sparser.
 */
export function quantumGap(orders: number): number {
  return 2.5 * Math.pow(1.25, Math.max(0, clamp(orders, -20, 20, FIRST_HOLE_ORDERS) - FIRST_HOLE_ORDERS));
}

/** One wait between quanta, at random as radiation is, for a uniform `u` in [0, 1). */
export function quantumWait(orders: number, u: number): number {
  const mean = quantumGap(orders);
  return clamp(-Math.log(1 - clamp(u, 0, 0.999999)) * mean, 0.2 * mean, 4 * mean);
}

/**
 * The pitch of one quantum, for a uniform `u`: B♭5 and the pentatonic over it for the youngest
 * hole, a step lower for every order of magnitude it has grown, down to B♭3 at the ladder's top.
 */
export function quantumPitch(orders: number, u: number): number {
  const steps = Math.min(10, Math.floor(Math.max(0, clamp(orders, -20, 20, FIRST_HOLE_ORDERS) - FIRST_HOLE_ORDERS)));
  return HOLE_ROOT * 32 * semitone(pentatonic(-steps + Math.min(4, Math.floor(clamp(u, 0, 1) * 5))));
}

/**
 * Two holes becoming one, as GW150914 was heard, slowed eightfold: the frequency rises as
 * (1 - t/T)^(-3/8) and the amplitude as f^(2/3), then a short ringdown holds the last note. It
 * starts on the key's root between 100 and 200 Hz and ends two octaves and a minor seventh up —
 * A♭5 in B♭ — because the real one's 35 to 250 Hz lands there, on the pentatonic. T is chosen
 * so that it arrives exactly. `gain` covers the chirp and its ringdown, peaking at 1.
 */
export function chirpCurves(root: number, seconds: number, rate = 400): { frequency: Float32Array; gain: Float32Array; start: number; end: number } {
  const s = clamp(seconds, 0.2, 30, 1.6);
  const start = octaveInto(root, 100);
  const end = start * 4 * semitone(10);
  const T = s / (1 - Math.pow(end / start, -8 / 3));
  const at = (t: number) => (t >= s ? end : start * Math.pow(1 - t / T, -3 / 8));
  const n = Math.max(32, Math.ceil(s * rate));
  const frequency = new Float32Array(n);
  for (let i = 0; i < n; i++) frequency[i] = at((s * i) / (n - 1));
  const total = s + RINGDOWN;
  const m = Math.max(32, Math.ceil(total * rate));
  const gain = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const t = (total * i) / (m - 1);
    const ringdown = t <= s ? 1 : Math.exp(-(t - s) / (RINGDOWN / 5));
    gain[i] = Math.pow(at(t) / end, 2 / 3) * Math.min(1, t / 0.04) * ringdown;
  }
  gain[m - 1] = 0;
  return { frequency, gain, start, end };
}

/** A star's note in the sky's chord: M on B♭3, up the pentatonic to O on D♭5. */
export function skyChordPitch(classIndex: number): number {
  return HOLE_ROOT * 8 * semitone(SCALE[Math.round(clamp(classIndex, 0, 6))] ?? 0);
}

/** Each star's share, so that the chord is as loud with five stars as with five hundred. */
export function skyChordLevel(count: number): number {
  return 0.16 / Math.sqrt(Math.max(1, count));
}

export interface SkyGroup {
  classIndex: number;
  pan: number;
  /** Which of the voices given sound through this one. */
  members: number[];
}

/**
 * The oscillators the chord needs: one voice per star while there are few, and past that one
 * per class and place in the sky, which the stars that share them sound through together.
 */
export function groupSkyVoices(voices: readonly SkyVoice[], most = 24): SkyGroup[] {
  const each = voices.length <= most;
  const groups = new Map<string, SkyGroup>();
  voices.forEach((voice, index) => {
    const classIndex = Math.round(clamp(voice.classIndex, 0, 6));
    const pan = each ? clamp(voice.pan, -1, 1, 0) : Math.round(clamp(voice.pan, -1, 1, 0) * 2) / 2;
    const key = each ? String(index) : `${classIndex}|${pan}`;
    let group = groups.get(key);
    if (!group) {
      group = { classIndex, pan, members: [] };
      groups.set(key, group);
    }
    group.members.push(index);
  });
  return [...groups.values()];
}

export interface Quantum {
  /** Seconds after the evaporation begins. */
  time: number;
  frequency: number;
  level: number;
  decay: number;
  pan: number;
}

/**
 * The hole's last quanta. The last four orders of magnitude of its life take `seconds`, and the
 * pitch and the rate both go as (remaining life)^(-1/3): from B♭3 and 0.4 a second to about
 * 5 kHz and 9 a second, each on the pentatonic. The higher they go the shorter and softer.
 */
export function evaporationQuanta(seconds: number, random: () => number): Quantum[] {
  const s = clamp(seconds, 1, 60, 12);
  const k = ((4 / 3) * Math.LN10) / s;
  const quanta: Quantum[] = [];
  for (let t = 0.2 + random() * 0.5; t < s - 0.04; ) {
    const rise = Math.exp(k * t);
    quanta.push({
      time: t,
      frequency: nearestPentatonic(HOLE_ROOT * 8 * rise, HOLE_ROOT * 8),
      level: 0.08 * Math.pow(rise, -0.2),
      decay: 0.35 * Math.pow(rise, -0.3),
      pan: (random() * 2 - 1) * 0.7,
    });
    t += (0.55 + 0.9 * random()) / (0.4 * rise);
  }
  return quanta;
}

/**
 * One glint of the sky's return, `step` steps up the pentatonic from B♭. Fifty stars are fifty
 * steps, ten octaves, more than anyone can hear, so each glint is a Shepard tone: the same note
 * in every octave, weighted towards the middle, which sounds a step higher than the last every
 * time and never runs out of room. The middle brightens a little as it climbs. Weights sum to 1.
 */
export function returnGlintPartials(step: number): Array<{ frequency: number; weight: number }> {
  const s = Math.max(0, Math.floor(clamp(step, 0, 1e6)));
  const pitchClass = pentatonic(s) % 12;
  const centre = 640 * Math.pow(2, (0.8 * Math.min(s, 40)) / 40);
  const partials: Array<{ frequency: number; weight: number }> = [];
  for (let k = 0; k < 7; k++) {
    const frequency = HOLE_ROOT * 4 * semitone(pitchClass) * Math.pow(2, k);
    const x = Math.log2(frequency / centre) / 0.9;
    const weight = Math.exp(-0.5 * x * x);
    if (weight > 0.05 && frequency >= 100 && frequency < 8000) partials.push({ frequency, weight });
  }
  const sum = partials.reduce((total, p) => total + p.weight, 0);
  for (const p of partials) p.weight /= sum;
  return partials;
}

// ------------------------------------------------------------------------------ life

/** The `degree`th note of D♭ major pentatonic over life's root, D♭2, five to an octave, for any whole degree. */
export function lifePitch(degree: number): number {
  const d = Math.round(clamp(degree, -40, 60, 0));
  const octave = Math.floor(d / 5);
  return LIFE_ROOT * semitone(octave * 12 + (LIFE_SCALE[d - octave * 5] ?? 0));
}

/**
 * The chord's seven voices for a count of kinds of life: each one's pitch, and how far its order
 * of magnitude has filled, 0 to 1. One kind of life is silence; ten is one voice; Minds, nine
 * million, is six voices and most of the seventh, which never quite arrives.
 */
export function lifeChordVoices(kinds: number): Array<{ frequency: number; level: number }> {
  const orders = clamp(Math.log10(Math.max(1, clamp(kinds, 1, 1e12, 1))), 0, LIFE_CHORD.length);
  return LIFE_CHORD.map((degree, i) => ({ frequency: lifePitch(degree), level: clamp(orders - i, 0, 1) }));
}

export interface RoundNote {
  /** Seconds after First Life begins. */
  time: number;
  /** Its length in the phrase, in seconds: it rings on past that, until its mallet strikes again. */
  length: number;
  frequency: number;
  /** Peak level, before the round's own. */
  level: number;
  /** Which of the round's voices sings it, from 0. */
  voice: number;
  pan: number;
}

/** Every note First Life plays: the phrase at six seconds, then the round, in time order. */
export function firstLifeRound(): RoundNote[] {
  const notes: RoundNote[] = [];
  ROUND_VOICES.forEach((voice, v) => {
    for (const start of voice.starts) {
      for (const [at, length, degree, accent] of PHRASE) {
        notes.push({
          time: start + at,
          length,
          frequency: lifePitch(degree + voice.octave * 5),
          level: accent * voice.level,
          voice: v,
          pan: voice.pan,
        });
      }
    }
  });
  return notes.sort((a, b) => a.time - b.time || a.voice - b.voice);
}

/**
 * How loud each of the chorus's songs is at a point on life's ladder, 0 to 1: nothing until
 * Land, crickets first, and all of them by Minds. Minds add nothing; from orbit, minds are quiet.
 */
export function chorusLevels(ladder: number): number[] {
  const at = clamp(ladder, 0, 100, 0);
  return CHORUS_SONGS.map(({ from, to }) => {
    const x = clamp((at - from) / (to - from), 0, 1);
    return x * x * (3 - 2 * x);
  });
}

/**
 * How far the chorus swells and fades with the world's turn, as a fraction of it. A red dwarf's
 * world keeps one face to its star, so no side of it ever turns into night: its insects sing in
 * a twilight that does not move, and do not swell at all.
 */
export function chorusSwell(light: number): number {
  return Math.round(clamp(light, 0, 2, 2)) === 0 ? 0 : 0.38;
}

/**
 * A wave on the shore, as the sea's swell: up quickly as it breaks, a little over a quarter of
 * the way through, and slowly back down as it draws away. Four harmonics of that, peaking at
 * one, are smooth enough for an oscillator to play as it is.
 */
export function breakerHarmonics(): { real: Float32Array; imag: Float32Array } {
  const harmonics = 4;
  const steps = 512;
  const rise = 0.28;
  const shape = (x: number) =>
    x < rise ? (1 - Math.cos((Math.PI * x) / rise)) / 2 : (1 + Math.cos((Math.PI * (x - rise)) / (1 - rise))) / 2;
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < steps; i++) {
      const x = i / steps;
      a += shape(x) * Math.cos(2 * Math.PI * n * x);
      b += shape(x) * Math.sin(2 * Math.PI * n * x);
    }
    real[n] = (2 * a) / steps;
    imag[n] = (2 * b) / steps;
  }
  let peak = 0;
  for (let i = 0; i < steps; i++) peak = Math.max(peak, Math.abs(breaker(i / steps, real, imag)));
  for (let n = 1; n <= harmonics; n++) {
    real[n] = (real[n] ?? 0) / peak;
    imag[n] = (imag[n] ?? 0) / peak;
  }
  return { real, imag };
}

/** Where a wave is, `phase` of the way through it: what an oscillator playing these harmonics gives. */
export function breaker(phase: number, real: Float32Array, imag: Float32Array): number {
  let v = 0;
  for (let n = 1; n < real.length; n++) {
    v += (real[n] ?? 0) * Math.cos(2 * Math.PI * n * phase) + (imag[n] ?? 0) * Math.sin(2 * Math.PI * n * phase);
  }
  return v;
}

/**
 * One loop of a song's pulses, as a level from 0 to 1: raised-cosine pulses, so nothing clicks.
 * `rate` is the buffer's own sample rate; an envelope needs far fewer samples than a sound.
 */
export function songEnvelope(song: (typeof CHORUS_SONGS)[number], rate: number, stretch = 1): Float32Array {
  const period = song.period * stretch;
  const length = Math.max(1, Math.round(period * rate));
  const out = new Float32Array(length);
  for (let p = 0; p < song.pulses; p++) {
    const start = p * song.gap;
    if (start + song.syllable > period) break;
    const from = Math.floor(start * rate);
    const to = Math.min(length, Math.ceil((start + song.syllable) * rate));
    for (let i = from; i < to; i++) {
      const x = (i / rate - start) / song.syllable;
      if (x >= 0 && x <= 1) out[i] = Math.max(out[i] ?? 0, 0.5 - 0.5 * Math.cos(2 * Math.PI * x));
    }
  }
  return out;
}

/** A generated reverb: noise with an exponential tail, which is all a large space is. */
function makeImpulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  let seed = 12345;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) data[i] = random() * 2 * Math.pow(1 - i / length, decay);
  }
  return buffer;
}

/** Seeded white noise, for the breath. */
/**
 * Uniform noise, `channels` of it, each unlike the others. With `below`, it is low-passed there
 * too, twice, as it is made — which costs nothing while it plays — and round the loop, so the
 * loop has no seam.
 */
function makeNoise(ctx: BaseAudioContext, seconds: number, seed: number, channels = 1, below = 0): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(channels, length, ctx.sampleRate);
  let s = seed >>> 0;
  const a = 1 - Math.exp((-2 * Math.PI * below) / ctx.sampleRate);
  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i] = (s / 4294967296) * 2 - 1;
    }
    if (below <= 0) continue;
    // The first time round only settles the filters, so they end where they begin.
    let y1 = 0;
    let y2 = 0;
    for (let pass = 0; pass < 2; pass++) {
      const raw = pass === 0 ? data : Float32Array.from(data);
      for (let i = 0; i < length; i++) {
        y1 += a * ((raw[i] ?? 0) - y1);
        y2 += a * (y1 - y2);
        if (pass === 1) data[i] = y2;
      }
    }
  }
  return buffer;
}

/**
 * The gain that brings uniform noise through a band at `frequency` with quality `q` to the
 * same loudness at any sample rate: white noise spreads its power over the whole band to
 * Nyquist, and a resonator's noise bandwidth is π/2 times its width, f/q.
 */
function bandTrim(frequency: number, q: number, sampleRate: number): number {
  const perBand = 0.5 / Math.sqrt(BREATH_BANDS.length * BREATH_NOISES.length);
  return perBand / ((1 / Math.sqrt(3)) * Math.sqrt((Math.PI * frequency) / (q * sampleRate)));
}

/** Keep whatever a parameter is doing up to `at`, and drop anything planned after it. */
function hold(param: AudioParam, at: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(at);
  } else {
    param.cancelScheduledValues(at);
    param.setValueAtTime(param.value, at);
  }
}

/** The graph, built against any context so it can be heard or rendered offline. */
export interface Voice {
  setState(state: DroneState, at?: number): void;
  setLevel(level: number, at?: number): void;
  /** One of the sparse notes, now. At a hole, a Hawking quantum in its place. */
  note(at?: number): void;
  /** Something changed. */
  bell(at?: number): void;
  /** The drone draws in for `seconds`, as the field holds still before a promotion, and returns. */
  hush(seconds: number, at?: number): void;
  /** First Light: a slow, rolled chord in the new key, and the drone coming back up under it. */
  chord(at?: number): void;
  /** A star arriving in your sky: two soft high notes. */
  chime(at?: number): void;
  /** A heavier bell, for the promotion past which a star can only end in a supernova. */
  toll(at?: number): void;
  /** A rare sight: three soft high notes, close together, like something catching the light. */
  glint(at?: number): void;
  /** One beat of the neutron star's heartbeat, as its beams sweep past. */
  pulse(at?: number): void;
  /**
   * Let it fall: the collapse, from the moment it begins. For four seconds the drone draws in
   * and the heartbeat slows; then it glides down two octaves into a low-pass and the breath
   * stops; from eight seconds there is nothing at all, until `ring`.
   */
  collapse(at?: number): void;
  /** The hole's bell, at the collapse's turn, and the drone coming back in B♭ over ten seconds. */
  ring(at?: number): void;
  /**
   * First Life, from the moment it begins. The drone thins to one note, and inside that
   * stillness the key turns to D♭; at six seconds one short phrase, and from ten the phrase over
   * itself, a round; from twenty the round settles into the drone, whole again in the new key.
   */
  firstLife(at?: number): void;
  /** First Life's turn, or First Life unwatched: its bell, and the drone in D♭ whatever it was in. */
  alive(at?: number): void;
  /** A First Life that will not turn: what is left of the round stops, and the drone is back at once. */
  cancelFirstLife(at?: number): void;
  /** Two holes becoming one: GW150914, slowed, over `seconds` (1.6), ending on the key. */
  chirp(seconds?: number, at?: number): void;
  /** The far future begins: the drone crossfades into your sky as a chord, one voice per star. */
  skyChord(voices: readonly SkyVoice[], at?: number): void;
  /** A star has ended: its voice, `index` in the list given to `skyChord`, leaves the chord. */
  voiceLeaves(index: number, at?: number): void;
  /** Only the hole is left: its last quanta over `seconds` (12), sparse to many, then First Light's chord. */
  evaporate(seconds?: number, at?: number): void;
  /** One star of your sky returning: a glint `step` steps up the pentatonic, 0 for the first. */
  returnGlint(step: number, at?: number): void;
  /** Back to now: whatever is left of the far future fades, and the drone returns. */
  endFuture(at?: number): void;
  stop(): void;
}

export function buildVoice(ctx: BaseAudioContext, destination: AudioNode): Voice {
  const master = ctx.createGain();
  master.gain.value = 0;
  // A gentle limiter last, so nothing the bells and the drone do together can clip.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 12;
  limiter.ratio.value = 6;
  // The collapse's silence. Everything passes through this, so while it is dark nothing at all
  // is heard — not the reverb's tail, not a stray bell — until the hole's bell opens it again.
  const gate = ctx.createGain();
  gate.gain.value = 1;
  master.connect(gate).connect(limiter).connect(destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = makeImpulse(ctx, 4.5, 2.6);
  const wet = ctx.createGain();
  wet.gain.value = 0.45;
  reverb.connect(wet).connect(master);

  // --- the drone ----------------------------------------------------------------------
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  filter.Q.value = 0.6;
  const droneGain = ctx.createGain();
  droneGain.gain.value = 0;
  // A second gain after the first, so a moment can draw the drone in and let it out again
  // without fighting `setState` over the same parameter.
  const breath = ctx.createGain();
  breath.gain.value = 1;
  // And a third, for what takes the drone away for longer than a breath: the collapse, which
  // lets it sink into silence, and the far future, which crossfades it into your sky.
  const body = ctx.createGain();
  body.gain.value = 1;
  filter.connect(droneGain).connect(breath).connect(body);
  body.connect(master);
  body.connect(reverb);

  // Three partials, each a pair slightly apart so they beat slowly against each other: the
  // movement in a drone that keeps it from sounding like a test tone. Each keeps its own gain,
  // so First Life can thin the drone to one note of it.
  interface Partial {
    osc: OscillatorNode;
    gain: GainNode;
    /** Its level, as each of the pair carries it. */
    level: number;
    /** Its multiple of the root. */
    ratio: number;
    /**
     * Its multiple of the root in life's key. The triangle sings the octave there, not the
     * fifth: on the Planet, whose root is F♯, its fifth is C♯ — which is D♭, the one note the
     * world's key and life's share. So First Life thins the drone to it, and keeps it.
     */
    life: number;
    /** Its level in life's key, whose root is lower: less of the root, so it is no heavier. */
    lifeLevel: number;
    detune: number;
  }
  const partials: Partial[] = [];
  const voices: Array<[number, OscillatorType, number, number, number]> = [
    [1, 'sine', 0.5, 1, 0.34],
    [1.5, 'triangle', 0.16, 2, 0.16],
    [2, 'sine', 0.12, 1.5, 0.12],
  ];
  for (const [ratio, type, level, life, lifeLevel] of voices) {
    for (const detune of [-3, 4]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = A3 * ratio;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level / 2;
      osc.connect(g).connect(filter);
      osc.start();
      partials.push({ osc, gain: g, level: level / 2, ratio, life, lifeLevel: lifeLevel / 2, detune });
    }
  }
  /** The one note First Life keeps: the triangle. */
  const kept = (p: Partial) => p.ratio === 1.5;

  // In the hole's key the drone's root is 29 Hz, which no phone can play and few headphones
  // can. So at a neutron star or a hole the fifths and octaves above it sound too (3, 4 and 6
  // times the root, from 87 to 175 Hz), and nothing under 100 Hz is without its octave.
  const upper = ctx.createGain();
  upper.gain.value = 0;
  upper.connect(filter);
  const overtones: Array<[number, number]> = [
    [3, 0.05],
    [4, 0.065],
    [6, 0.03],
  ];
  for (const [ratio, level] of overtones) {
    for (const detune of [-3, 4]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = A3 * ratio;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level / 2;
      osc.connect(g).connect(upper);
      osc.start();
      partials.push({ osc, gain: g, level: level / 2, ratio, life: ratio, lifeLevel: level / 2, detune });
    }
  }

  // A very slow breath on the filter: the drone opens and closes over half a minute.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 1 / DRONE_BREATH;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 180;
  lfo.connect(lfoDepth).connect(filter.frequency);
  lfo.start();

  // --- the heartbeat, which has a bus of its own so the collapse can stop it ---------------
  const pulses = ctx.createGain();
  pulses.connect(master);
  const pulseSend = ctx.createGain();
  pulseSend.gain.value = 0.5;
  pulses.connect(pulseSend).connect(reverb);

  let root = A3;
  let random = 0x2545f491;
  const roll = () => {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) / 4294967296;
  };
  // The hole's own dice, so the notes above the drone fall exactly as they always have.
  const rollHole = seeded(0x6c8e9cf5);

  let current: DroneState = { stage: 0, luminous: false, present: true };
  /**
   * The drone; a collapse, from its start until the bell; First Life, from its start until its
   * bell; or the far future, until it ends.
   */
  let phase: 'drone' | 'collapse' | 'firstLife' | 'future' = 'drone';
  /** When the collapse's silence is complete. */
  let darkAt = Infinity;
  let lastPulseAt = -Infinity;
  /** Which multiple of the root each partial sings: its own, or the one it sings in life's key. */
  let voicing: 'home' | 'life' = 'home';
  const ratioOf = (p: Partial) => (voicing === 'life' ? p.life : p.ratio);
  const levelOf = (p: Partial) => (voicing === 'life' ? p.lifeLevel : p.level);
  /** From when the partials are in life's key, or never, while they are not on their way there. */
  let lifeKeyFrom = Infinity;
  /** When First Life began, while it is under way. */
  let lifeMomentAt = -Infinity;

  function strike(frequency: number, partialRatios: number[], decay: number, level: number, at: number, bus?: AudioNode): void {
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(level, at + 0.02);
    out.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    if (bus) {
      out.connect(bus);
    } else {
      out.connect(master);
      out.connect(reverb);
    }
    partialRatios.forEach((ratio, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency * ratio;
      const g = ctx.createGain();
      g.gain.value = 1 / (i + 1.6);
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + decay + 0.1);
    });
  }

  /** First Light's chord: a major chord over three octaves of `base`, rolled upwards. */
  function rolledChord(base: number, at: number, bus?: AudioNode): void {
    const tones = [2, 3, 4, 5, 6, 8];
    tones.forEach((ratio, i) => strike(base * ratio, [1, 2.0, 3.0], 7.5 - i * 0.4, 0.075 / (1 + i * 0.18), at + i * 0.16, bus));
  }

  /** A single sine, struck softly and gone: a quantum. */
  function pip(frequency: number, level: number, decay: number, pan: number, at: number, bus?: AudioNode): void {
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1, 0);
    osc.connect(env).connect(panner);
    if (bus) {
      panner.connect(bus);
    } else {
      panner.connect(master);
      panner.connect(reverb);
    }
    osc.start(at);
    osc.stop(at + decay + 0.05);
  }

  /**
   * One heartbeat: a sine falling from three times the root to twice it in 80 ms, with its
   * octave over it, and softly the octave above that, which is what a phone's speaker plays of
   * it over the drone. `slow` drags it out, for the last one before a collapse.
   */
  function beat(at: number, level: number, slow: number): void {
    lastPulseAt = at;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(0.085 * level, at + 0.01);
    out.gain.exponentialRampToValueAtTime(0.0001, at + 0.6 * slow);
    out.connect(pulses);
    for (const [octave, gain] of [
      [1, 1],
      [2, 1],
      [4, 0.5],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(root * 3 * octave, at);
      osc.frequency.exponentialRampToValueAtTime(root * 2 * octave, at + 0.08 * slow);
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + 0.6 * slow + 0.1);
    }
  }

  // --- the breath while a hole feeds: NASA's 2022 Perseus sonification, in key -------------
  // Seeded noise through narrow bands at the key's notes, each slowly detuned, the whole slowly
  // swelling. Built the first time there is a neutron star or a hole, and never before.
  let perseus: GainNode | null = null;
  const breathSources: AudioScheduledSourceNode[] = [];

  function ensureBreath(): GainNode {
    if (perseus) return perseus;
    const level = ctx.createGain();
    level.gain.value = 0;
    const swell = ctx.createGain();
    swell.gain.value = 0.65;
    const swellLfo = ctx.createOscillator();
    swellLfo.frequency.value = 1 / 17;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.35;
    swellLfo.connect(swellDepth).connect(swell.gain);
    // A band-pass falls only 6 dB an octave either side, and noise is everywhere, so the
    // bands' skirts would hiss to the top of hearing and rumble under them: close both ends.
    const floor = ctx.createBiquadFilter();
    floor.type = 'highpass';
    floor.frequency.value = 90;
    const ceiling = ctx.createBiquadFilter();
    ceiling.type = 'lowpass';
    ceiling.frequency.value = 500;
    swell.connect(floor).connect(ceiling).connect(level).connect(breath);
    const drifts = BREATH_BANDS.map(([, , period]) => {
      const drift = ctx.createOscillator();
      drift.frequency.value = 1 / period;
      const cents = ctx.createGain();
      cents.gain.value = 150;
      drift.connect(cents);
      breathSources.push(drift);
      return cents;
    });
    for (const [seconds, seed, pan] of BREATH_NOISES) {
      const source = ctx.createBufferSource();
      source.buffer = makeNoise(ctx, seconds, seed);
      source.loop = true;
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      BREATH_BANDS.forEach(([ratio, q], i) => {
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = HOLE_ROOT * ratio;
        band.Q.value = q;
        drifts[i]?.connect(band.detune);
        const trim = ctx.createGain();
        trim.gain.value = bandTrim(HOLE_ROOT * ratio, q, ctx.sampleRate);
        source.connect(band).connect(trim).connect(panner);
      });
      panner.connect(swell);
      breathSources.push(source);
    }
    breathSources.push(swellLfo);
    for (const source of breathSources) source.start();
    perseus = level;
    return level;
  }

  /** Bring the breath to `level`, and when that is 0, to exactly 0. */
  function setBreath(level: number, at: number): void {
    if (!perseus) return;
    const g = perseus.gain;
    g.cancelScheduledValues(at);
    g.setTargetAtTime(level, at, 2.5);
    if (level === 0) g.setValueAtTime(0, at + 25);
  }

  // A living world is warm, and warmer in a brighter light: a red dwarf's world a little darker
  // than a Sun's. At a hole the filter is lower, so it breathes less deeply too: it would close
  // almost shut.
  const cutoff = (state: DroneState) =>
    state.life ? lifeCutoff(state.life.light) : state.hole?.kind === 'hole' ? 220 : state.luminous ? 1100 : 480;
  const lfoRange = (state: DroneState) => (state.life ? LIFE_BREATH : state.hole?.kind === 'hole' ? 90 : 180);
  const breathLevel = (state: DroneState) =>
    !state.life && state.hole?.kind === 'hole' ? BREATH_LEVEL * clamp(state.hole.feed, 0, 1) : 0;
  /** The fifths and octaves over the root: all of them in B♭, and most of them in D♭, for warmth. */
  const upperLevel = (state: DroneState) => (state.life ? LIFE_UPPER : state.hole ? 1 : 0);
  /** A living world in the middle is there, whatever else is. */
  const isPresent = (state: DroneState) => state.present || state.life !== undefined;

  /**
   * Back from the collapse. After its silence, the drone is retuned while nothing can be
   * heard — this is where the key changes, so no clash is ever heard — and comes up over
   * `seconds`, slowly at first, the way light does. Before the silence, it simply recovers.
   */
  function wake(at: number, seconds: number): void {
    phase = 'drone';
    const dark = at >= darkAt;
    darkAt = Infinity;
    for (const p of partials) {
      if (dark) {
        p.osc.frequency.cancelScheduledValues(at);
        p.osc.frequency.setValueAtTime(root * ratioOf(p), at);
      } else {
        hold(p.osc.frequency, at);
        p.osc.frequency.setTargetAtTime(root * ratioOf(p), at, 1);
      }
      hold(p.gain.gain, at);
      p.gain.gain.setTargetAtTime(levelOf(p), at, 1);
    }
    hold(filter.frequency, at);
    filter.frequency.setTargetAtTime(cutoff(current), at, seconds / 3);
    hold(lfoDepth.gain, at);
    lfoDepth.gain.setTargetAtTime(lfoRange(current), at, seconds / 3);
    droneGain.gain.setTargetAtTime(isPresent(current) ? 0.55 : 0.04, at, 2);
    upper.gain.setTargetAtTime(upperLevel(current), at, 3);
    hold(breath.gain, at);
    breath.gain.setTargetAtTime(1, at, dark ? 0.05 : 1);
    hold(pulses.gain, at);
    pulses.gain.setTargetAtTime(1, at, 0.05);
    setBreath(breathLevel(current), at);
    hold(body.gain, at);
    if (dark) {
      body.gain.setValueAtTime(0, at);
      for (let i = 1; i <= 4; i++) body.gain.linearRampToValueAtTime(Math.sin(((Math.PI / 2) * i) / 4) ** 2, at + (seconds * i) / 4);
    } else {
      body.gain.setTargetAtTime(1, at, 1);
    }
    if (dark) {
      gate.gain.cancelScheduledValues(at);
      gate.gain.setValueAtTime(0, at);
      gate.gain.linearRampToValueAtTime(1, at + 0.02);
    } else {
      hold(gate.gain, at);
      gate.gain.setTargetAtTime(1, at, 0.01);
    }
  }

  /** The root a state asks for: a living world's D♭, a neutron star's or a hole's B♭, or the body's own. */
  function rootOf(state: DroneState): number {
    if (state.life) return LIFE_ROOT;
    if (state.hole) return HOLE_ROOT;
    return A3 * semitone(LADDER_SEMITONES[Math.max(0, Math.min(LADDER_SEMITONES.length - 1, state.stage))] ?? 0);
  }

  /** From nothing up to `to` over `seconds`, slowly at first and slowly at the end. */
  function rise(param: AudioParam, to: number, start: number, seconds: number): void {
    for (let i = 1; i <= 4; i++) param.linearRampToValueAtTime(to * Math.sin(((Math.PI / 2) * i) / 4) ** 2, start + (seconds * i) / 4);
  }

  /**
   * The drone as `state` asks for it, from `at`, in whatever key `root` and `voicing` now say:
   * every partial at its level, tuned, over about `seconds`. `unheard` takes the drone away for
   * a moment first and retunes it while nothing of it can be heard, then brings it back slowly,
   * so a key that changes at once is never heard sliding.
   */
  function restore(at: number, seconds: number, unheard: boolean, state = current): void {
    const retuned = at + 0.3;
    if (unheard) {
      hold(body.gain, at);
      body.gain.setTargetAtTime(0, at, 0.05);
      body.gain.setValueAtTime(0, retuned);
      rise(body.gain, 1, retuned, seconds);
    }
    // Unheard, every level changes with the key, in the silence; heard, they move over it.
    const change = (param: AudioParam, to: number) => {
      hold(param, at);
      if (unheard) param.setValueAtTime(to, retuned);
      else param.setTargetAtTime(to, at, seconds / 4);
    };
    for (const p of partials) {
      change(p.osc.frequency, root * ratioOf(p));
      change(p.gain.gain, levelOf(p));
    }
    change(upper.gain, upperLevel(state));
    hold(filter.frequency, at);
    filter.frequency.setTargetAtTime(cutoff(state), at, seconds / 3);
    hold(lfoDepth.gain, at);
    lfoDepth.gain.setTargetAtTime(lfoRange(state), at, seconds / 3);
    droneGain.gain.setTargetAtTime(isPresent(state) ? 0.55 : 0.04, at, 2);
  }

  // --- the living world -----------------------------------------------------------------
  // Its chord, its sea or its wind, and from Land its insects. Built when a living world is
  // first in the middle, and let go when it is not, so nothing of it runs through a run.

  interface World {
    kind: 'ocean' | 'desert';
    light: number;
    /** Everything the world plays goes through this, so it can come and go as one. */
    bus: GainNode;
    sources: AudioScheduledSourceNode[];
    /** What the drone's own breath feeds, to let go of with the world. */
    taps: AudioNode[];
    /** The chord's voices, each made when its order of magnitude begins to fill. */
    chord: Array<GainNode | undefined>;
    /** The chorus, once there is land: where its swell is, and each song's level as it comes in. */
    chorus: GainNode | null;
    songs: Array<GainNode | undefined>;
  }
  let world: World | null = null;
  /** Generated once and kept, as the world comes and goes with every run. */
  let worldNoise: AudioBuffer | null = null;
  const envelopes = new Map<string, AudioBuffer>();

  /**
   * The world's water, or its wind: noise, band-limited and quiet, swelling slowly. The sea's
   * wash comes in waves about ten seconds apart, brighter as each one breaks, over a slower
   * swell that sets how high each runs. A desert's wind rises and falls in gusts, and the pitch
   * of its hiss rises with them.
   */
  function water(w: World, at: number): void {
    const shape = w.kind === 'ocean' ? SEA : WIND;
    // Two channels of it, unalike, so the sea and the wind are as wide as the sky: from one
    // source, through the same filters, for the cost of one.
    worldNoise ??= makeNoise(ctx, 6.1, 0x3c6ef372, 2, WORLD_NOISE_BELOW);
    const source = ctx.createBufferSource();
    source.buffer = worldNoise;
    source.loop = true;
    const floor = ctx.createBiquadFilter();
    floor.type = 'highpass';
    floor.frequency.value = shape.floor;
    const band = ctx.createBiquadFilter();
    // A low-pass over a high-pass: a band, falling away steeply over the top. The wind's is
    // resonant, so as a gust moves it there is a whistle in it, far off.
    band.type = 'lowpass';
    band.frequency.value = shape.centre;
    band.Q.value = shape.q;
    // White noise spreads its power up to Nyquist, so this keeps it as loud at any sample rate.
    const level = shape.level * Math.sqrt(ctx.sampleRate / 44100);
    const swell = ctx.createGain();
    swell.gain.value = shape.rest * level;
    source.connect(floor).connect(band).connect(swell).connect(w.bus);
    /** A slow wave into the swell's level, and into how bright the band is. */
    const drive = (from: AudioNode, depth: number, brighten: number): AudioNode[] => {
      const into: AudioNode[] = [];
      const d = ctx.createGain();
      d.gain.value = depth * level;
      from.connect(d).connect(swell.gain);
      into.push(d);
      if (brighten > 0) {
        const b = ctx.createGain();
        b.gain.value = brighten;
        from.connect(b).connect(band.frequency);
        into.push(b);
      }
      return into;
    };
    const waves = ctx.createOscillator();
    waves.frequency.value = 1 / shape.swell.period;
    if (shape.swell.breaking) {
      const { real, imag } = breakerHarmonics();
      waves.setPeriodicWave(ctx.createPeriodicWave(real, imag, { disableNormalization: true }));
    }
    drive(waves, shape.swell.depth, shape.swell.brighten);
    w.taps.push(...drive(lfo, shape.breath.depth, shape.breath.brighten));
    waves.start(at);
    source.start(at);
    // Once the world is let go and has stopped, nothing of it stays connected.
    source.onended = () => {
      for (const tap of w.taps) tap.disconnect();
      w.bus.disconnect();
    };
    w.sources.push(waves, source);
  }

  /** One voice of the chord: a pair of sines a cent or so apart, each pair beating at its own slow rate. */
  function chordVoice(w: World, index: number, frequency: number, at: number): GainNode {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.connect(w.bus);
    const cents = 0.6 + ((index * 0.618034) % 1);
    for (const detune of [-cents, cents]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = frequency;
      osc.detune.value = detune;
      osc.connect(gain);
      osc.start(at);
      w.sources.push(osc);
    }
    return gain;
  }

  /**
   * The chorus's bus: swelling with the world's turn, as the land on it passes into evening,
   * and leaning towards its evening side. Under a red dwarf, where nothing turns into night, it
   * holds still, and is heard all round the twilight.
   */
  function chorusBus(w: World, at: number): GainNode {
    const depth = chorusSwell(w.light);
    const bus = ctx.createGain();
    bus.gain.value = 1 - depth;
    bus.connect(w.bus);
    if (depth > 0) {
      const turn = ctx.createOscillator();
      turn.frequency.value = 1 / WORLD_DAY;
      const swell = ctx.createGain();
      swell.gain.value = depth;
      turn.connect(swell).connect(bus.gain);
      turn.start(at);
      w.sources.push(turn);
    }
    return bus;
  }

  /** One loop of a singer's pulses, generated once at a rate that is plenty for an envelope. */
  function envelope(index: number, stretch: number): AudioBuffer {
    const key = `${index}|${stretch}`;
    const known = envelopes.get(key);
    if (known) return known;
    const song = CHORUS_SONGS[index] as (typeof CHORUS_SONGS)[number];
    const data = songEnvelope(song, ENVELOPE_RATE, stretch);
    const buffer = ctx.createBuffer(1, data.length, ENVELOPE_RATE);
    buffer.getChannelData(0).set(data);
    envelopes.set(key, buffer);
    return buffer;
  }

  /**
   * One song of the chorus, as it comes in: two singers on the song's note, a few cents apart,
   * the second a little slower, so they drift in and out of step as crickets do. Each is a pure
   * tone, pulsed by its own loop of the song.
   */
  function song(w: World, chorus: GainNode, index: number, at: number): GainNode {
    const s = CHORUS_SONGS[index] as (typeof CHORUS_SONGS)[number];
    const level = ctx.createGain();
    level.gain.setValueAtTime(0, at);
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp((chorusSwell(w.light) > 0 ? DUSK_PAN : 0) + s.pan, -1, 1, 0);
    level.connect(panner).connect(chorus);
    for (const [cents, stretch, offset] of SINGERS) {
      const carrier = ctx.createOscillator();
      carrier.frequency.value = lifePitch(s.degree);
      carrier.detune.value = cents;
      const pulse = ctx.createGain();
      pulse.gain.value = 0;
      const loop = ctx.createBufferSource();
      loop.buffer = envelope(index, stretch);
      loop.loop = true;
      loop.connect(pulse.gain);
      carrier.connect(pulse).connect(level);
      carrier.start(at);
      loop.start(at, offset * s.period);
      w.sources.push(carrier, loop);
    }
    return level;
  }

  /** The world's sounds gone, over about five times `fade` seconds, and its sources stopped. */
  function releaseWorld(at: number, fade: number): void {
    const w = world;
    if (!w) return;
    world = null;
    hold(w.bus.gain, at);
    w.bus.gain.setTargetAtTime(0, at, fade);
    w.bus.gain.setValueAtTime(0, at + fade * 5);
    for (const source of w.sources) source.stop(at + fade * 5 + 0.05);
  }

  /**
   * The living world's sounds as `life` says, from `at`: brought in, followed, or let go over
   * about five times `fade` seconds.
   */
  function setWorld(life: LifeSound | undefined, at: number, fade: number): void {
    if (!life) {
      releaseWorld(at, fade);
      return;
    }
    const kind = life.world === 'desert' ? 'desert' : 'ocean';
    const light = Math.round(clamp(life.light, 0, 2, 2));
    if (world && (world.kind !== kind || world.light !== light)) releaseWorld(at, fade);
    if (!world) {
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0, at);
      bus.gain.setTargetAtTime(1, at, 3);
      bus.connect(body);
      world = { kind, light, bus, sources: [], taps: [], chord: [], chorus: null, songs: [] };
      water(world, at);
    }
    const w = world;
    lifeChordVoices(life.kinds).forEach(({ frequency, level }, i) => {
      if (level <= 0 && !w.chord[i]) return;
      const gain = (w.chord[i] ??= chordVoice(w, i, frequency, at));
      gain.gain.setTargetAtTime((LIFE_CHORD_VOICE / 2) * level, at, 4);
    });
    chorusLevels(life.ladder).forEach((level, i) => {
      if (level <= 0 && !w.songs[i]) return;
      const chorus = (w.chorus ??= chorusBus(w, at));
      const gain = (w.songs[i] ??= song(w, chorus, i, at));
      gain.gain.setTargetAtTime(CHORUS_LEVEL * (CHORUS_SONGS[i]?.level ?? 1) * level, at, 4);
    });
  }

  // --- First Life -----------------------------------------------------------------------
  /** The phrase and the round while they play, on a bus of their own so a turn that comes early can end them. */
  let round: { bus: GainNode; oscs: Array<{ osc: OscillatorNode; end: number }> } | null = null;
  let roundWave: PeriodicWave | null = null;

  /**
   * The phrase, and the round, from `at`. Each voice is two oscillators struck in turn, like two
   * mallets, so a note rings on under the next and is damped only as its mallet strikes again.
   */
  function playRound(at: number): void {
    const bus = ctx.createGain();
    bus.connect(master);
    bus.connect(reverb);
    // A soft mallet: the note, and a little of the three harmonics over it.
    roundWave ??= ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0, 0]), new Float32Array([0, 1, 0.28, 0.1, 0.04]));
    const wave = roundWave;
    const oscs: Array<{ osc: OscillatorNode; end: number }> = [];
    const notes = firstLifeRound();
    ROUND_VOICES.forEach((voice, v) => {
      const panner = ctx.createStereoPanner();
      panner.pan.value = voice.pan;
      panner.connect(bus);
      const mine = notes.filter((note) => note.voice === v);
      for (let hand = 0; hand < 2; hand++) {
        const struck = mine.filter((_, i) => i % 2 === hand);
        const first = struck[0];
        if (!first) continue;
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(wave);
        osc.frequency.value = first.frequency;
        const env = ctx.createGain();
        env.gain.value = 0;
        osc.connect(env).connect(panner);
        let last = -1;
        let peak = 0;
        for (const note of struck) {
          const t = at + note.time;
          if (last < 0) {
            env.gain.setValueAtTime(0, t);
          } else {
            const left = peak * Math.exp(-(t - ROUND_DAMP - last - ROUND_ATTACK) / ROUND_DECAY);
            env.gain.exponentialRampToValueAtTime(Math.max(1e-4, left), t - ROUND_DAMP);
            env.gain.linearRampToValueAtTime(0, t);
          }
          osc.frequency.setValueAtTime(note.frequency, t);
          peak = ROUND_LEVEL * note.level;
          env.gain.linearRampToValueAtTime(peak, t + ROUND_ATTACK);
          last = t;
        }
        const end = last + ROUND_ATTACK + 6 * ROUND_DECAY;
        env.gain.exponentialRampToValueAtTime(1e-4, end);
        env.gain.setValueAtTime(0, end + 0.01);
        osc.start(at + first.time - 0.02);
        osc.stop(end + 0.05);
        oscs.push({ osc, end: end + 0.05 });
      }
    });
    round = { bus, oscs };
  }

  /** Whatever of the round is still to come, gone over `fade` seconds. */
  function endRound(at: number, fade: number): void {
    if (!round) return;
    hold(round.bus.gain, at);
    round.bus.gain.setTargetAtTime(0, at, fade / 4);
    round.bus.gain.setValueAtTime(0, at + fade);
    for (const { osc, end } of round.oscs) if (end > at + fade) osc.stop(at + fade + 0.05);
    round = null;
  }

  /**
   * First Life's bell. Bells are cast with a minor third over their note, which is what makes
   * them grave; a few have been cast with a major third instead, and those ring bright. This is
   * one of them: its hum an octave down, its note, the major third and fifth over it and its
   * octave, every partial of it a D♭, an F or an A♭.
   */
  function lifeBell(at: number): void {
    const out = ctx.createGain();
    out.connect(master);
    out.connect(reverb);
    const note = root * 4;
    for (const [ratio, level, decay] of LIFE_BELL) {
      const osc = ctx.createOscillator();
      osc.frequency.value = note * ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(level * LIFE_BELL_LEVEL, at + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      osc.connect(env).connect(out);
      osc.start(at);
      osc.stop(at + decay + 0.05);
    }
  }

  // --- the far future -------------------------------------------------------------------
  interface ChordGroup {
    gain: GainNode;
    members: number;
    oscs: OscillatorNode[];
  }
  interface Show {
    /** Everything the far future plays goes through this, so leaving early silences what is still to come. */
    bus: GainNode;
    level: number;
    groups: ChordGroup[];
    /** Each voice given to `skyChord`, by its index, and the group it sounds through. */
    byIndex: Array<ChordGroup | undefined>;
  }
  let future: Show | null = null;

  function release(show: Show, at: number, seconds: number): void {
    show.bus.gain.cancelScheduledValues(at);
    show.bus.gain.setValueAtTime(1, at);
    show.bus.gain.linearRampToValueAtTime(0, at + seconds);
    for (const group of show.groups) for (const osc of group.oscs) osc.stop(at + seconds + 0.05);
    if (future === show) future = null;
  }

  function quieten(group: ChordGroup, level: number, at: number): void {
    const g = group.gain.gain;
    hold(g, at);
    if (group.members > 0) {
      g.setTargetAtTime(level * Math.sqrt(group.members), at, 0.8);
      return;
    }
    g.setTargetAtTime(0, at, 0.8);
    g.setValueAtTime(0, at + 6);
    for (const osc of group.oscs) osc.stop(at + 6.05);
  }

  return {
    setState(state, at = ctx.currentTime): void {
      current = state;
      const next = state.life ? 'life' : 'home';
      // Into life's key or out of it, which the field shows as a change of scene: the drone is
      // cut, retuned unheard and brought back, rather than heard sliding a fourth.
      const cut = next !== voicing && phase === 'drone';
      // The living world's own sounds follow it whatever the drone is doing, except into the
      // collapse's silence.
      if (phase !== 'collapse') setWorld(state.life, at, cut ? 0.1 : 1.2);
      // First Life keeps the drone on its own course until its bell, as a collapse does.
      if (phase === 'firstLife') return;
      root = rootOf(state);
      if (next !== voicing) {
        voicing = next;
        lifeKeyFrom = next === 'life' ? at + 0.3 : Infinity;
      }
      if (state.hole && !state.life) ensureBreath();
      // A collapse keeps the drone on its own course, down into silence, until the bell.
      if (phase === 'collapse') return;
      if (cut) {
        restore(at, 4, true);
        setBreath(breathLevel(state), at);
        return;
      }
      for (const p of partials) p.osc.frequency.setTargetAtTime(root * ratioOf(p), at, 3);
      // A star opens the filter: brighter, as it is. Rock and dust stay dark and close.
      filter.frequency.setTargetAtTime(cutoff(state), at, 4);
      const present = isPresent(state);
      droneGain.gain.setTargetAtTime(present ? 0.55 : 0.04, at, present ? 3 : 2);
      upper.gain.setTargetAtTime(upperLevel(state), at, 3);
      lfoDepth.gain.setTargetAtTime(lfoRange(state), at, 4);
      setBreath(breathLevel(state), at);
    },

    setLevel(level, at = ctx.currentTime): void {
      master.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * MASTER, at, 0.6);
    },

    note(at = ctx.currentTime): void {
      if (phase !== 'drone') return;
      if (current.hole?.kind === 'hole' && !current.life) {
        // A Hawking quantum: a pip high over the hole, at random, panned at random.
        pip(quantumPitch(current.hole.orders, rollHole()), 0.012, 0.35, (rollHole() * 2 - 1) * 0.7, at);
        return;
      }
      // An octave or two above the drone, from the same scale, so it never clashes.
      const scale = voicing === 'life' ? LIFE_SCALE : SCALE;
      const degree = scale[Math.floor(roll() * scale.length)] ?? 0;
      const frequency = root * 2 * semitone(degree) * (roll() < 0.3 ? 2 : 1);
      strike(frequency, [1, 2.01, 3.02], 3.2, 0.06, at);
    },

    bell(at = ctx.currentTime): void {
      // A bell's partials are not harmonic, which is what makes it a bell. These are the
      // ratios of a struck bar, close enough to a small bell.
      strike(root * 4, [1, 2.76, 5.4, 8.93], 5.5, 0.11, at);
    },

    hush(seconds, at = ctx.currentTime): void {
      breath.gain.cancelScheduledValues(at);
      breath.gain.setValueAtTime(breath.gain.value, at);
      breath.gain.setTargetAtTime(0.18, at, Math.max(0.2, seconds * 0.3));
      breath.gain.setTargetAtTime(1, at + seconds, 1.4);
    },

    chord(at = ctx.currentTime): void {
      // Harmonic partials this time, not a bell's: a major chord spread over three octaves,
      // rolled upwards from the bottom like light coming up. The drone returns under it.
      rolledChord(root, at);
      breath.gain.cancelScheduledValues(at);
      breath.gain.setValueAtTime(breath.gain.value, at);
      breath.gain.setTargetAtTime(1, at, 0.8);
    },

    chime(at = ctx.currentTime): void {
      strike(root * 6, [1, 2.76], 4.2, 0.05, at);
      strike(root * 8, [1, 2.76], 5.2, 0.045, at + 0.22);
    },

    toll(at = ctx.currentTime): void {
      // The ordinary bell an octave down and twice as long, with a plain octave above it to
      // carry it on speakers too small for the bottom of it. There is no quiet ending past here.
      strike(root * 2, [1, 2.76, 5.4, 8.93], 10, 0.14, at);
      strike(root * 4, [1, 2.0, 3.0], 8, 0.05, at + 0.04);
    },

    glint(at = ctx.currentTime): void {
      // Rising, from the drone's own scale, two and three octaves up, and quieter than the
      // chime: a sight is something you happened to see, not something that happened to you.
      [7, 12, 19].forEach((degree, i) => strike(root * 4 * semitone(degree), [1, 3.01], 3 - i * 0.4, 0.03 - i * 0.004, at + i * 0.11));
    },

    pulse(at = ctx.currentTime): void {
      if (phase !== 'drone') return;
      beat(at, 1, 1);
    },

    collapse(at = ctx.currentTime): void {
      if (phase !== 'drone') return;
      phase = 'collapse';
      const glide = at + COLLAPSE_GLIDE;
      const dark = at + COLLAPSE_DARK;
      darkAt = dark;
      // 0-4 s: the drone draws in, as it does before any turn, and the heartbeat slows: a beat
      // that was due comes late and drags, and none follows it.
      hold(breath.gain, at);
      breath.gain.setTargetAtTime(0.18, at, 1.2);
      if (current.hole?.kind === 'neutron') {
        const period = heartbeatSeconds(current.hole.feed);
        const next = lastPulseAt + period;
        if (next > at - 0.5 && next < glide) beat(Math.max(at + 0.3, Math.min(lastPulseAt + period * 1.35, glide - 0.4)), 0.75, 1.8);
      }
      // 4-8 s: it glides down two octaves into a low-pass, and the breath stops.
      for (const p of partials) p.osc.frequency.setTargetAtTime((root * ratioOf(p)) / 4, glide, 1.2);
      filter.frequency.setTargetAtTime(40, glide, 1);
      lfoDepth.gain.setTargetAtTime(0, glide, 0.6);
      breath.gain.setTargetAtTime(0, glide + 1.5, 0.8);
      if (perseus) {
        hold(perseus.gain, glide);
        perseus.gain.setTargetAtTime(0, glide, 0.8);
      }
      hold(pulses.gain, glide);
      pulses.gain.setTargetAtTime(0, glide, 0.2);
      // From 8 s, nothing: the gate closes behind everything, reverb and all, until the bell.
      gate.gain.cancelScheduledValues(dark - 0.6);
      gate.gain.setValueAtTime(1, dark - 0.6);
      gate.gain.linearRampToValueAtTime(0, dark);
      body.gain.cancelScheduledValues(dark);
      body.gain.setValueAtTime(0, dark);
    },

    ring(at = ctx.currentTime): void {
      if (phase === 'future') return;
      // The hole's key, whatever the drone was in.
      root = HOLE_ROOT;
      voicing = 'home';
      lifeKeyFrom = Infinity;
      if (phase === 'collapse') {
        wake(at, RING_RETURN);
      } else {
        for (const p of partials) p.osc.frequency.setTargetAtTime(root * ratioOf(p), at, 3);
      }
      upper.gain.setTargetAtTime(1, at, 3);
      // Its quasinormal modes, l = 2, 3 and 4: the notes a disturbed hole rings at, set only by
      // its mass and spin. The old bell is a struck bar; this one is the hole.
      strike(root * 8, [1, 1.604, 2.165], 14, 0.12, at);
      // And its lowest partial, with the octave over it for speakers too small to play it.
      strike(root * 2, [1, 2], 10, 0.07, at);
    },

    firstLife(at = ctx.currentTime): void {
      if (phase !== 'drone') return;
      phase = 'firstLife';
      lifeMomentAt = at;
      const turned = at + FIRST_LIFE.keyTurn;
      const settle = at + FIRST_LIFE.settle;
      const whole = at + FIRST_LIFE.turn - settle;
      // 0-6 s: stillness. The drone thins to the one note the world's key and life's share, and
      // its slow breath stills. Then, where nothing else of it can be heard, the rest is retuned
      // to D♭, and the note glides there if it was not already on it.
      root = LIFE_ROOT;
      voicing = 'life';
      lifeKeyFrom = turned;
      for (const p of partials) {
        hold(p.osc.frequency, at);
        hold(p.gain.gain, at);
        if (kept(p)) {
          p.osc.frequency.setTargetAtTime(root * p.life, at + 2, 0.8);
          continue;
        }
        p.gain.gain.setTargetAtTime(0, at, 0.9);
        p.gain.gain.setValueAtTime(0, turned);
        p.osc.frequency.setValueAtTime(root * p.life, turned);
        // 20-24 s: the drone comes back, whole and in D♭, and the round settles into it.
        p.gain.gain.setValueAtTime(0, settle);
        rise(p.gain.gain, p.lifeLevel, settle, whole);
      }
      hold(upper.gain, at);
      upper.gain.setTargetAtTime(0, at, 0.9);
      upper.gain.setValueAtTime(0, settle);
      rise(upper.gain, LIFE_UPPER, settle, whole);
      hold(lfoDepth.gain, at);
      lfoDepth.gain.setTargetAtTime(0, at, 1.5);
      lfoDepth.gain.setTargetAtTime(LIFE_BREATH, settle, 1.5);
      // Warm already, though whose light it lives by is not heard until the turn.
      hold(filter.frequency, at);
      filter.frequency.setTargetAtTime(lifeCutoff(1), at, 3);
      // 6-20 s: one short phrase, and then the round.
      playRound(at);
    },

    alive(at = ctx.currentTime): void {
      if (phase === 'collapse' || phase === 'future') return;
      const moment = phase === 'firstLife';
      const turned = moment ? at >= lifeMomentAt + FIRST_LIFE.keyTurn : at >= lifeKeyFrom;
      phase = 'drone';
      lifeMomentAt = -Infinity;
      endRound(at, 1.5);
      // Life's key, whatever the drone was in. Where it is not there yet, it gets there unheard.
      // And a living world's drone, whether or not `setState` has said so yet: it will.
      root = LIFE_ROOT;
      voicing = 'life';
      restore(at, turned ? 3 : ALIVE_RETURN, !turned, current.life ? current : { ...current, life: JUST_ALIVE });
      lifeKeyFrom = Math.min(lifeKeyFrom, turned ? at : at + 0.3);
      lifeBell(at);
    },

    cancelFirstLife(at = ctx.currentTime): void {
      if (phase !== 'firstLife') return;
      const turned = at >= lifeMomentAt + FIRST_LIFE.keyTurn;
      phase = 'drone';
      lifeMomentAt = -Infinity;
      endRound(at, 0.4);
      // Back to whatever key the drone is asked for: the world's own again, if life did not begin.
      root = rootOf(current);
      voicing = current.life ? 'life' : 'home';
      lifeKeyFrom = current.life ? at : Infinity;
      restore(at, 2.5, turned && !current.life);
    },

    chirp(seconds = 1.6, at = ctx.currentTime): void {
      if (phase === 'collapse') return;
      const s = clamp(seconds, 0.2, 30, 1.6);
      const { frequency, gain } = chirpCurves(root, s);
      const env = ctx.createGain();
      env.gain.setValueCurveAtTime(gain.map((g) => g * 0.16), at, s + RINGDOWN);
      env.connect(master);
      env.connect(reverb);
      // The wave itself, and a soft octave over it so a phone hears it from the start.
      for (const [octave, level] of [
        [1, 1],
        [2, 0.2],
      ] as const) {
        const osc = ctx.createOscillator();
        osc.frequency.setValueCurveAtTime(frequency.map((f) => f * octave), at, s);
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g).connect(env);
        osc.start(at);
        osc.stop(at + s + RINGDOWN + 0.05);
      }
    },

    skyChord(voices, at = ctx.currentTime): void {
      if (phase === 'collapse') return;
      if (future) release(future, at, 1.5);
      phase = 'future';
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(1, at);
      bus.connect(master);
      bus.connect(reverb);
      // The drone gives way over ten seconds while your sky comes in under it, from the red
      // dwarfs up, the way the chord at First Light rolls upwards.
      hold(body.gain, at);
      body.gain.setTargetAtTime(0, at, 3);
      body.gain.setValueAtTime(0, at + 14);
      // Each voice is a pair of sines, each carrying half of the voice's share.
      const level = skyChordLevel(voices.length) / 2;
      const byIndex: Array<ChordGroup | undefined> = [];
      const groups = groupSkyVoices(voices).map((group, i) => {
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(level * Math.sqrt(group.members.length), at + 6 + group.classIndex * 0.5);
        const panner = ctx.createStereoPanner();
        panner.pan.value = group.pan;
        gain.connect(panner).connect(bus);
        // One pair of sines per voice, a cent or so apart, each pair beating at its own slow rate.
        const cents = 0.6 + ((i * 0.618034) % 1);
        const oscs = [-cents, cents].map((detune) => {
          const osc = ctx.createOscillator();
          osc.frequency.value = skyChordPitch(group.classIndex);
          osc.detune.value = detune;
          osc.connect(gain);
          osc.start(at);
          return osc;
        });
        const made: ChordGroup = { gain, members: group.members.length, oscs };
        for (const index of group.members) byIndex[index] = made;
        return made;
      });
      future = { bus, level, groups, byIndex };
    },

    voiceLeaves(index, at = ctx.currentTime): void {
      const group = future?.byIndex[index];
      if (!future || !group) return;
      future.byIndex[index] = undefined;
      group.members -= 1;
      quieten(group, future.level, at);
    },

    evaporate(seconds = 12, at = ctx.currentTime): void {
      if (phase === 'collapse') return;
      const s = clamp(seconds, 1, 60, 12);
      const bus = future?.bus;
      // Only the hole is left: whatever of the sky is still sounding goes now.
      if (future) {
        for (const group of future.groups) {
          if (group.members === 0) continue;
          group.members = 0;
          quieten(group, future.level, at);
        }
        future.byIndex = [];
      }
      for (const q of evaporationQuanta(s, rollHole)) pip(q.frequency, q.level, q.decay, q.pan, at + q.time, bus);
      // Then a flash, and First Light's chord: the first light and the last light are the same.
      rolledChord(HOLE_ROOT, at + s, bus);
    },

    returnGlint(step, at = ctx.currentTime): void {
      if (phase === 'collapse') return;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, at);
      out.gain.linearRampToValueAtTime(0.09, at + 0.004);
      out.gain.exponentialRampToValueAtTime(0.0001, at + 1.5);
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamp(((Math.abs(step * 0.618034) % 1) - 0.5) * 0.8, -1, 1, 0);
      out.connect(panner);
      if (future) {
        panner.connect(future.bus);
      } else {
        panner.connect(master);
        panner.connect(reverb);
      }
      for (const { frequency, weight } of returnGlintPartials(step)) {
        const osc = ctx.createOscillator();
        osc.frequency.value = frequency;
        const g = ctx.createGain();
        g.gain.value = weight;
        osc.connect(g).connect(out);
        osc.start(at);
        osc.stop(at + 1.6);
      }
    },

    endFuture(at = ctx.currentTime): void {
      // A collapse whose turn never came ends the same way: the drone comes back, without a bell.
      if (phase === 'collapse') {
        wake(at, 4);
        return;
      }
      if (phase !== 'future') return;
      phase = 'drone';
      if (future) release(future, at, 3);
      hold(body.gain, at);
      body.gain.setTargetAtTime(1, at, 1.2);
    },

    stop(): void {
      for (const p of partials) p.osc.stop();
      lfo.stop();
      for (const source of breathSources) source.stop();
      for (const source of world?.sources ?? []) source.stop();
      for (const { osc } of round?.oscs ?? []) osc.stop();
      master.disconnect();
    },
  };
}

/**
 * The ambience as the game uses it: one live context, created on the first gesture after
 * sound is turned on, suspended while the tab is hidden, and sparse notes on a slow clock.
 */
export interface Ambience {
  setEnabled(on: boolean): void;
  setVolume(volume: number): void;
  /** What is in the middle. With `hole`, the key is B♭ and the heartbeat, quanta and breath follow it. */
  setState(state: DroneState): void;
  bell(): void;
  hush(seconds: number): void;
  /** First Light. */
  ignite(): void;
  /** A star arriving in your sky. */
  chime(): void;
  /** Past eight solar masses. */
  toll(): void;
  /** A rare sight, seen. */
  glint(): void;
  /**
   * Let it fall: call as the collapse moment begins. The drone draws in, sinks two octaves from
   * four seconds and is silent from eight; notes, quanta and heartbeat wait until `ring`.
   */
  collapse(): void;
  /**
   * The collapse's turn, at seventeen seconds, or at once when it fell unwatched: the hole's
   * bell, and the drone back in B♭ over ten seconds.
   */
  ring(): void;
  /**
   * A collapse that will not turn after all, because the state it belonged to is gone: back to
   * the drone at once, with no bell.
   */
  cancelCollapse(): void;
  /**
   * First Life: call as its moment begins, while the drone is still the run's. It thins to one
   * note and the key turns to D♭; a phrase, then the phrase over itself, a round, settling into
   * the drone by the turn. Until `alive` or `cancelFirstLife`, the drone keeps to its own course
   * whatever `setState` says, as it does through a collapse.
   */
  firstLife(): void;
  /**
   * First Life's turn, at twenty-four seconds, or at once when it began unwatched: its bell, and
   * the drone in D♭, retuned unheard under the bell if it was not in D♭ yet. Tell `setState`
   * the world is alive just before or just after; either way round is the same.
   */
  alive(): void;
  /** A First Life that will not turn after all: back to the drone at once, with no bell. */
  cancelFirstLife(): void;
  /** Two holes becoming one, or a neutron star falling into yours: a chirp of `seconds` (1.6). */
  chirp(seconds?: number): void;
  /** Let time pass: the drone becomes your sky as a chord, one quiet voice per star. */
  skyChord(voices: readonly SkyVoice[]): void;
  /** A star of the sky's chord has ended: its voice, by its index in `skyChord`'s list, leaves. */
  voiceLeaves(index: number): void;
  /** The hole's last light, over `seconds` (12), ending in First Light's chord. */
  evaporate(seconds?: number): void;
  /** A star of your sky coming back, `step` steps up from the first (0). */
  returnGlint(step: number): void;
  /** Back to now, early or at the end: the drone returns over a few seconds. */
  endFuture(): void;
  /** Browsers only start audio from a gesture; call this from one. */
  unlock(): void;
  destroy(): void;
}

/** Seconds after a collapse begins by which its turn has surely come, measured on the audio clock. */
const COLLAPSE_TURN_LATEST = 30;
/** And after First Life begins, whose turn is at twenty-four. */
const FIRST_LIFE_TURN_LATEST = 40;

/** Whether a living world's slowly changing numbers have moved far enough to be worth telling the voice. */
function lifeMoved(a: LifeSound | undefined, b: LifeSound | undefined): boolean {
  if (!a || !b) return a !== b;
  return (
    a.world !== b.world ||
    a.light !== b.light ||
    Math.abs(a.ladder - b.ladder) > 0.002 ||
    Math.abs(Math.log10(Math.max(1, a.kinds)) - Math.log10(Math.max(1, b.kinds))) > 0.004
  );
}

/** Whether a hole's slowly changing numbers have moved far enough to be worth telling the voice. */
function holeMoved(a: HoleSound | undefined, b: HoleSound | undefined): boolean {
  if (!a || !b) return a !== b;
  return (
    a.kind !== b.kind ||
    Math.abs(a.feed - b.feed) > 0.02 ||
    (a.feed === 0) !== (b.feed === 0) ||
    Math.abs(a.orders - b.orders) > 0.02
  );
}

export function createAmbience(): Ambience {
  let ctx: AudioContext | null = null;
  let voice: Voice | null = null;
  let enabled = false;
  let volume = 0.6;
  let state: DroneState = { stage: 0, luminous: false, present: true };
  /** What the voice was last told, so a hole's numbers reach it in steps rather than every frame. */
  let told: DroneState = state;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  let turnTimer: ReturnType<typeof setTimeout> | undefined;
  /** The drone with its notes; a collapse or First Life, until its bell; or the far future, until it ends. */
  let mode: 'drone' | 'collapse' | 'firstLife' | 'future' = 'drone';
  /** When the collapse or First Life began, on the audio clock. */
  let momentAt = 0;

  const playing = () => enabled && ctx?.state === 'running';

  function ensure(): void {
    if (ctx || !enabled) return;
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    ctx = new Context();
    voice = buildVoice(ctx, ctx.destination);
    voice.setState(state);
    told = state;
    voice.setLevel(volume);
    scheduleNote();
    schedulePulse(true);
  }

  function scheduleNote(): void {
    clearTimeout(noteTimer);
    // Sparse: somewhere between six and sixteen seconds apart, and never on a beat. At a hole,
    // Hawking quanta in their place, at random, as radiation is.
    const wait = state.hole?.kind === 'hole' ? quantumWait(state.hole.orders, Math.random()) * 1000 : 6000 + Math.random() * 10000;
    noteTimer = setTimeout(() => {
      if (enabled && voice && ctx?.state === 'running' && state.present && mode === 'drone') voice.note();
      scheduleNote();
    }, wait);
  }

  /** The neutron star's heartbeat, one pulse per sweep of its beams. The first comes soon after it appears. */
  function schedulePulse(first = false): void {
    clearTimeout(pulseTimer);
    if (state.hole?.kind !== 'neutron') return;
    pulseTimer = setTimeout(
      () => {
        if (playing() && state.present && mode === 'drone' && state.hole?.kind === 'neutron') voice?.pulse();
        schedulePulse();
      },
      first ? 1500 : heartbeatSeconds(state.hole.feed) * 1000,
    );
  }

  /**
   * A collapse whose turn never comes — the hole did not form after all — must not leave the
   * drone silent for good, nor First Life leave it waiting for a bell. Measured on the audio
   * clock, which stands still while the tab is hidden.
   */
  function watchForTurn(): void {
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => {
      if ((mode !== 'collapse' && mode !== 'firstLife') || !ctx || !voice) return;
      if (ctx.currentTime - momentAt < (mode === 'collapse' ? COLLAPSE_TURN_LATEST : FIRST_LIFE_TURN_LATEST)) {
        watchForTurn();
        return;
      }
      if (mode === 'collapse') voice.endFuture();
      else voice.cancelFirstLife();
      mode = 'drone';
      resume();
    }, 5000);
  }

  /** Notes, quanta and the heartbeat again, after a collapse or the far future. */
  function resume(): void {
    if (!enabled || !voice) return;
    scheduleNote();
    schedulePulse(true);
  }

  function onVisibility(): void {
    if (!ctx) return;
    if (document.visibilityState === 'hidden') void ctx.suspend();
    else if (enabled) void ctx.resume();
  }
  document.addEventListener('visibilitychange', onVisibility);

  return {
    setEnabled(on: boolean): void {
      enabled = on;
      if (on) {
        ensure();
        void ctx?.resume();
        voice?.setLevel(volume);
        // Off and on again: the clocks the notes and the heartbeat keep were stopped with it.
        resume();
      } else {
        voice?.setLevel(0);
        clearTimeout(noteTimer);
        clearTimeout(pulseTimer);
        // Let the fade finish before going quiet for good.
        setTimeout(() => {
          if (!enabled) void ctx?.suspend();
        }, 1500);
      }
    },

    setVolume(next: number): void {
      volume = next;
      if (enabled) voice?.setLevel(volume);
    },

    setState(next: DroneState): void {
      const kindChanged = next.hole?.kind !== state.hole?.kind;
      const changed =
        next.stage !== told.stage ||
        next.luminous !== told.luminous ||
        next.present !== told.present ||
        holeMoved(told.hole, next.hole) ||
        lifeMoved(told.life, next.life);
      state = next;
      if (changed) {
        told = next;
        voice?.setState(state);
      }
      if (kindChanged) resume();
    },

    bell(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.bell();
    },

    hush(seconds: number): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.hush(seconds);
    },

    ignite(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.chord();
    },

    chime(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.chime();
    },

    toll(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.toll();
    },

    glint(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.glint();
    },

    collapse(): void {
      if (!playing() || !voice || !ctx || mode !== 'drone') return;
      voice.collapse();
      mode = 'collapse';
      momentAt = ctx.currentTime;
      clearTimeout(pulseTimer);
      watchForTurn();
    },

    ring(): void {
      if (!voice || mode === 'future') return;
      clearTimeout(turnTimer);
      const wasDark = mode === 'collapse';
      mode = 'drone';
      if (playing()) voice.ring();
      // Sound was turned off in the dark: come back without the bell, ready for when it is on.
      else if (wasDark) voice.endFuture();
      resume();
    },

    cancelCollapse(): void {
      if (mode !== 'collapse' || !voice) return;
      clearTimeout(turnTimer);
      voice.endFuture();
      mode = 'drone';
      resume();
    },

    firstLife(): void {
      if (!playing() || !voice || !ctx || mode !== 'drone') return;
      voice.firstLife();
      mode = 'firstLife';
      momentAt = ctx.currentTime;
      watchForTurn();
    },

    alive(): void {
      if (!voice || mode === 'future' || mode === 'collapse') return;
      clearTimeout(turnTimer);
      const during = mode === 'firstLife';
      mode = 'drone';
      if (playing()) voice.alive();
      // Sound was turned off, or the tab hidden, during the moment: back without the bell.
      else if (during) voice.cancelFirstLife();
      resume();
    },

    cancelFirstLife(): void {
      if (mode !== 'firstLife' || !voice) return;
      clearTimeout(turnTimer);
      voice.cancelFirstLife();
      mode = 'drone';
      resume();
    },

    chirp(seconds?: number): void {
      if (playing() && mode === 'drone') voice?.chirp(seconds);
    },

    skyChord(voices: readonly SkyVoice[]): void {
      if (!playing() || !voice || mode !== 'drone') return;
      voice.skyChord(voices);
      mode = 'future';
    },

    voiceLeaves(index: number): void {
      if (playing() && mode === 'future') voice?.voiceLeaves(index);
    },

    evaporate(seconds?: number): void {
      if (playing() && mode === 'future') voice?.evaporate(seconds);
    },

    returnGlint(step: number): void {
      if (playing() && mode === 'future') voice?.returnGlint(step);
    },

    endFuture(): void {
      if (mode !== 'future' || !voice) return;
      voice.endFuture();
      mode = 'drone';
      resume();
    },

    unlock(): void {
      if (!enabled) return;
      ensure();
      if (ctx && ctx.state !== 'running') void ctx.resume();
    },

    destroy(): void {
      clearTimeout(noteTimer);
      clearTimeout(pulseTimer);
      clearTimeout(turnTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      voice?.stop();
      void ctx?.close();
      ctx = null;
      voice = null;
    },
  };
}

// ----------------------------------------------------------------------- listening to it

/** The scenarios `renderSample` can play. */
export const AMBIENCE_SCENARIOS = [
  'moments',
  'holeAtRest',
  'holeFed',
  'heartbeat',
  'collapse',
  'ring',
  'chirp',
  'farFuture',
  'bflatMoments',
  'firstLife',
  'alive',
  'cancelFirstLife',
  'lifeChord',
  'livingOcean',
  'livingDesert',
  'chorus',
] as const;
export type AmbienceScenario = (typeof AMBIENCE_SCENARIOS)[number];

/** A stretch of a render, measured on its own. */
export interface SampleWindow {
  from: number;
  to: number;
  peak: number;
  rms: number;
  /**
   * RMS of what a phone's speaker could play of it: the mono mix through a second-order
   * high-pass at 150 Hz. Sound under 100 Hz without its octave hardly registers here.
   */
  phone: number;
  /**
   * RMS of what is over 3 kHz of it, where insects sing: the mono mix through a fourth-order
   * high-pass there, which the chord's voices, all under one and a half, hardly reach.
   */
  high: number;
}

export interface Sample {
  scenario: AmbienceScenario;
  seconds: number;
  peak: number;
  rms: number;
  nan: boolean;
  /** The scenario's named stretches: when the dark is, when the bell rings, and so on. */
  windows: Record<string, SampleWindow>;
}

interface Script {
  seconds: number;
  play(voice: Voice, seconds: number): void;
  windows: Record<string, [number, number]>;
}

const NEUTRON_STAGE = () => stageIndexById('neutronStar');
const HOLE_STAGE = () => stageIndexById('blackHole');
/** A young hole of four suns, `feed` of the way to being fed as fast as it can be. */
const youngHole = (feed: number): DroneState => ({
  stage: HOLE_STAGE(),
  luminous: false,
  present: true,
  hole: { kind: 'hole', feed, orders: Math.log10(4) },
});
/** A neutron star, fed (`feed` 1) or waiting at the limit (0). */
const neutronStar = (feed: number, suns: number): DroneState => ({
  stage: NEUTRON_STAGE(),
  luminous: false,
  present: true,
  hole: { kind: 'neutron', feed, orders: Math.log10(suns) },
});

const PLANET_STAGE = () => stageIndexById('planet');
/** The run's drone at its world, as First Life begins. */
const planet = (): DroneState => ({ stage: PLANET_STAGE(), luminous: false, present: true });
/** The world in the middle, alive: `ladder` of the way up life's ladder, with `kinds` of life. */
const living = (ladder: number, kinds: number, world: 'ocean' | 'desert' = 'ocean', light = 2): DroneState => ({
  stage: PLANET_STAGE(),
  luminous: false,
  present: true,
  life: { ladder, kinds, world, light },
});
/**
 * When to bring a world in so that its swell's crest and the trough after it fall either side
 * of the drone's own breath at its darkest, 23¼ s in, where the drone is the same in both; and
 * those two stretches, `waves` of the swell after it begins.
 */
function swellWindows(swell: Swell, waves: number): { start: number; windows: Record<string, [number, number]> } {
  const steps = 256;
  const { real, imag } = breakerHarmonics();
  const at = (x: number) => (swell.breaking ? breaker(x, real, imag) : Math.sin(2 * Math.PI * x));
  let high = 0;
  let low = 0;
  for (let i = 1; i < steps; i++) {
    if (at(i / steps) > at(high / steps)) high = i;
    if (at(i / steps) < at(low / steps)) low = i;
  }
  const crest = high / steps;
  const trough = low / steps + (low < high ? 1 : 0);
  const darkest = DRONE_BREATH * 0.75;
  const apart = (trough - crest) * swell.period;
  const start = darkest - apart / 2 - (waves + crest) * swell.period;
  const around = (t: number): [number, number] => [t - 0.8, t + 0.8];
  return { start, windows: { crest: around(darkest - apart / 2), trough: around(darkest + apart / 2) } };
}
const OCEAN_SWELL = swellWindows(SEA.swell, 1);
const DESERT_SWELL = swellWindows(WIND.swell, 1);

/** The quanta a hole would give off between `from` and `to`, drawn as the live clock draws them. */
function quantaTimes(orders: number, from: number, to: number, seed: number): number[] {
  const random = seeded(seed);
  const times: number[] = [];
  for (let t = from; t < to; t += quantumWait(orders, random())) times.push(t);
  return times;
}

/**
 * Each scenario as the game would play it, with the voice's own clock standing in for the
 * live one's timers. Times are seconds into the render.
 */
const SCRIPTS: Record<AmbienceScenario, Script> = {
  // The drone in a star's key and every sound a moment makes, as this has always rendered.
  moments: {
    seconds: 4,
    play(voice) {
      voice.setState({ stage: 11, luminous: true, present: true }, 0);
      voice.setLevel(1, 0);
      voice.note(0.6);
      voice.bell(1.2);
      voice.hush(1.2, 1.6);
      voice.chord(2.8);
      voice.chime(3.4);
      voice.toll(4.2);
      voice.glint(4.6);
    },
    windows: {},
  },

  // The hole between feedings: the drone in B♭, low-passed, and Hawking quanta over it.
  holeAtRest: {
    seconds: 16,
    play(voice, seconds) {
      const state = youngHole(0);
      voice.setState(state, 0);
      voice.setLevel(1, 0);
      for (const t of quantaTimes(state.hole?.orders ?? 0, 0.5, seconds, 7)) voice.note(t);
    },
    windows: { settled: [8, 16] },
  },

  // The same hole being fed: the breath comes up under it.
  holeFed: {
    seconds: 16,
    play(voice, seconds) {
      const state = youngHole(1);
      voice.setState(state, 0);
      voice.setLevel(1, 0);
      for (const t of quantaTimes(state.hole?.orders ?? 0, 0.5, seconds, 7)) voice.note(t);
    },
    windows: { settled: [8, 16] },
  },

  // A neutron star being fed: a heartbeat every four seconds, one per sweep of its beams.
  heartbeat: {
    seconds: 16,
    play(voice, seconds) {
      voice.setState(neutronStar(1, 1.8), 0);
      voice.setLevel(1, 0);
      for (let t = 1; t < seconds; t += heartbeatSeconds(1)) voice.pulse(t);
    },
    windows: { settled: [6, 16], beat: [13, 13.3], between: [11.5, 12.5] },
  },

  // Let it fall. The neutron star waits at the limit, its heart slow; the collapse begins at
  // 8 s, so its dark, 9 to 16 s into it, is 17 to 24 here, and its turn at 17 s is at 25: the
  // hole, being fed.
  collapse: {
    seconds: 34,
    play(voice) {
      voice.setState(neutronStar(0, 2.3), 0);
      voice.setLevel(1, 0);
      voice.pulse(1);
      voice.collapse(8);
      voice.setState(youngHole(1), 25);
      voice.ring(25);
    },
    windows: { before: [5, 8], gather: [8, 12], glide: [12, 14], dark: [17, 24], bell: [25, 28], back: [31, 34] },
  },

  // Falling at once, unwatched or with reduced motion: the bell over the neutron star's drone.
  ring: {
    seconds: 16,
    play(voice) {
      voice.setState(neutronStar(0, 2.3), 0);
      voice.setLevel(1, 0);
      voice.setState(youngHole(1), 8);
      voice.ring(8);
    },
    windows: { before: [6, 8], bell: [8, 10.5], after: [13.5, 16] },
  },

  // Two holes becoming one, heard at the hole: 1.6 s of chirp and its ringdown on A♭5.
  chirp: {
    seconds: 11,
    play(voice) {
      voice.setState(youngHole(0), 0);
      voice.setLevel(1, 0);
      voice.chirp(1.6, 8);
    },
    windows: { before: [7, 8], chirp: [8, 9.9], rising: [9.2, 9.6], after: [10.6, 11] },
  },

  // The far future, shortened: fifty stars as a chord, ending in the order physics gives; the
  // hole's evaporation and First Light's chord; the sky's return, each glint a step higher; now.
  farFuture: {
    seconds: 46,
    play(voice) {
      voice.setState(youngHole(0), 0);
      voice.setLevel(1, 0);
      const classes = [0, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 4, 5, 6];
      const stars: SkyVoice[] = Array.from({ length: 50 }, (_, i) => ({ classIndex: classes[i % classes.length] ?? 0, pan: Math.sin(i * 2.4) }));
      voice.skyChord(stars, 2);
      // The heaviest go first; the last is a red dwarf.
      const order = stars.map((_, i) => i).sort((a, b) => (stars[b]?.classIndex ?? 0) - (stars[a]?.classIndex ?? 0) || a - b);
      const last = order.pop() ?? 0;
      order.forEach((index, n) => voice.voiceLeaves(index, 13 + n * 0.12));
      voice.voiceLeaves(last, 21);
      voice.evaporate(4, 22);
      let t = 30;
      let gap = 1.2;
      for (let step = 0; step < 50; step++) {
        voice.returnGlint(step, t);
        t += gap;
        gap = Math.max(0.08, gap * 0.85);
      }
      voice.endFuture(t + 0.5);
    },
    windows: {
      chord: [10, 13],
      lastStar: [19.5, 21],
      evaporation: [22, 26],
      lastLight: [26, 29],
      return: [30, 40.5],
      now: [44, 46],
    },
  },

  // The old moments in the new key, over a hush of the drone so each is heard for itself.
  bflatMoments: {
    seconds: 9,
    play(voice) {
      voice.setState({ ...youngHole(0), present: false }, 0);
      voice.setLevel(1, 0);
      voice.bell(1);
      voice.hush(1.2, 2);
      voice.chord(3);
      voice.chime(4.8);
      voice.toll(5.8);
      voice.glint(7.6);
    },
    windows: { bell: [1, 2.6], chord: [3, 4.6], chime: [4.8, 5.7], toll: [5.8, 7.4], glint: [7.6, 9] },
  },

  // First Life, watched: the run's drone at its world; the moment begins at 8 s, so the drone is
  // one note by 11.5, the phrase is at 14, the round from 18 and its settling from 28; the turn
  // at 32 s, with the world alive and its bell, and then the living world's drone in D♭.
  firstLife: {
    seconds: 40,
    play(voice) {
      voice.setState(planet(), 0);
      voice.setLevel(1, 0);
      voice.firstLife(8);
      voice.setState(living(0, 1), 32);
      voice.alive(32);
    },
    windows: { before: [5, 8], one: [11.5, 13.8], phrase: [14, 18], round: [20, 27], settle: [29.5, 31.8], bell: [32, 34.5], after: [37, 40] },
  },

  // First Life unwatched: the bell, and the drone in D♭ from the run's own key. Told it is alive
  // a quarter of a second after the bell, where firstLife tells it just before: either will do.
  alive: {
    seconds: 16,
    play(voice) {
      voice.setState(planet(), 0);
      voice.setLevel(1, 0);
      voice.alive(8);
      voice.setState(living(0, 1), 8.25);
    },
    windows: { before: [6, 8], bell: [8, 10.5], after: [13.5, 16] },
  },

  // A First Life that does not turn, ended in the middle of its round: the drone back, no bell.
  cancelFirstLife: {
    seconds: 24,
    play(voice) {
      voice.setState(planet(), 0);
      voice.setLevel(1, 0);
      voice.firstLife(6);
      voice.cancelFirstLife(17);
    },
    windows: { before: [3, 6], round: [14, 17], after: [20, 24] },
  },

  // The chord growing: one kind of life, then ten for a while, then up to nine million, an order
  // of magnitude every two and a half seconds. Below Land, so there is no chorus yet.
  lifeChord: {
    seconds: 40,
    play(voice) {
      voice.setState(living(5, 1, 'desert'), 0);
      voice.setLevel(1, 0);
      voice.setState(living(5, 10, 'desert'), 4);
      for (let t = 12; t <= 27; t += 0.5) voice.setState(living(5, Math.min(9e6, 10 ** (1 + (t - 12) / 2.5)), 'desert'), t);
    },
    windows: { one: [9, 12], seven: [34, 40] },
  },

  // An ocean world comes into the middle, just alive: the drone in D♭, and
  // the sea's wash, a crest and the trough after it. The drone is hushed, as for the moments
  // in B♭, so the sea is heard for itself.
  livingOcean: {
    seconds: 30,
    play(voice) {
      voice.setState(planet(), 0);
      voice.setLevel(1, 0);
      voice.hush(40, 0);
      voice.setState(living(0, 1, 'ocean'), OCEAN_SWELL.start);
    },
    windows: OCEAN_SWELL.windows,
  },

  // A desert world: the same, with wind, a gust and the lull after it.
  livingDesert: {
    seconds: 30,
    play(voice) {
      voice.setState(planet(), 0);
      voice.setLevel(1, 0);
      voice.hush(40, 0);
      voice.setState(living(0, 1, 'desert'), DESERT_SWELL.start);
    },
    windows: DESERT_SWELL.windows,
  },

  // Up from the sea onto Land, and up the ladder past it: the chorus comes in, song by song.
  chorus: {
    seconds: 30,
    play(voice) {
      voice.setState(living(6.5, 3e5), 0);
      voice.setLevel(1, 0);
      for (let t = 0.5; t <= 14; t += 0.5) voice.setState(living(6.5 + (2 * t) / 14, 3e5), t);
    },
    windows: { before: [1, 3.4], after: [22, 30] },
  },
};

/** A second-order high-pass (RBJ), run over a whole signal. */
function highpass(input: Float32Array, sampleRate: number, cutoff: number): Float32Array {
  const w = (2 * Math.PI * cutoff) / sampleRate;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 + cos) / 2 / a0;
  const b1 = -(1 + cos) / a0;
  const b2 = b0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i] ?? 0;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  return out;
}

/**
 * Render a scenario offline: the buffer itself, for a tool that wants to look at it, with the
 * scenario's named windows. `renderSample` measures it.
 */
export async function renderScenario(
  what: number | AmbienceScenario = 4,
  seconds?: number,
): Promise<{ scenario: AmbienceScenario; buffer: AudioBuffer; windows: Record<string, [number, number]> }> {
  const scenario: AmbienceScenario = typeof what === 'number' ? 'moments' : what;
  const script = SCRIPTS[scenario];
  if (!script) throw new Error(`No such scenario: ${String(what)}. There are ${AMBIENCE_SCENARIOS.join(', ')}.`);
  const length = typeof what === 'number' ? what : (seconds ?? script.seconds);
  const ctx = new OfflineAudioContext(2, Math.floor(22050 * length), 22050);
  const voice = buildVoice(ctx, ctx.destination);
  script.play(voice, length);
  return { scenario, buffer: await ctx.startRendering(), windows: script.windows };
}

/**
 * Render a scenario offline and report what came out. Used by the browser tests: the only
 * honest check of a synthesiser is to listen to it, and the closest a test can come is the
 * samples.
 *
 * `renderSample(seconds)` renders the drone and the moments' sounds for that long, as it always
 * has. `renderSample(name)` renders one of `AMBIENCE_SCENARIOS` for its own length, or for
 * `seconds` when given, and measures its named windows too.
 */
export async function renderSample(what: number | AmbienceScenario = 4, seconds?: number): Promise<Sample> {
  const { scenario, buffer, windows: stretches } = await renderScenario(what, seconds);
  const length = buffer.duration;
  const sampleRate = buffer.sampleRate;

  let peak = 0;
  let sum = 0;
  let nan = false;
  let count = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      const v = data[i] as number;
      if (!Number.isFinite(v)) {
        nan = true;
        continue;
      }
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
      count += 1;
    }
  }

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1));
  const mono = new Float32Array(buffer.length);
  for (let i = 0; i < mono.length; i++) {
    const v = ((left[i] ?? 0) + (right[i] ?? 0)) / 2;
    mono[i] = Number.isFinite(v) ? v : 0;
  }
  const phone = highpass(mono, sampleRate, 150);
  const high = highpass(highpass(mono, sampleRate, 3000), sampleRate, 3000);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const windows: Record<string, SampleWindow> = {};
  for (const [name, [from, to]] of Object.entries(stretches)) {
    const start = Math.max(0, Math.floor(from * sampleRate));
    const end = Math.min(buffer.length, Math.floor(to * sampleRate));
    let wPeak = 0;
    let wSum = 0;
    let wPhone = 0;
    let wHigh = 0;
    let n = 0;
    for (let i = start; i < end; i++) {
      for (const data of channels) {
        const v = data[i] ?? 0;
        if (!Number.isFinite(v)) continue;
        wPeak = Math.max(wPeak, Math.abs(v));
        wSum += v * v;
      }
      const p = phone[i] ?? 0;
      wPhone += p * p;
      const h = high[i] ?? 0;
      wHigh += h * h;
      n += 1;
    }
    windows[name] = {
      from,
      to,
      peak: wPeak,
      rms: Math.sqrt(wSum / Math.max(1, n * buffer.numberOfChannels)),
      phone: Math.sqrt(wPhone / Math.max(1, n)),
      high: Math.sqrt(wHigh / Math.max(1, n)),
    };
  }
  return { scenario, seconds: length, peak, rms: Math.sqrt(sum / Math.max(1, count)), nan, windows };
}
