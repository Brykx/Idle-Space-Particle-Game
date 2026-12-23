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
   * The living world in the middle, between stars, from First Life on. While there is one the
   * key is D♭ major, on the hole's own five notes, and the world is heard as section 11 of
   * docs/life.md says.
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
function makeNoise(ctx: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let s = seed >>> 0;
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    data[i] = (s / 4294967296) * 2 - 1;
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
  // movement in a drone that keeps it from sounding like a test tone.
  const partials: Array<{ osc: OscillatorNode; ratio: number; detune: number }> = [];
  const voices: Array<[number, OscillatorType, number]> = [
    [1, 'sine', 0.5],
    [1.5, 'triangle', 0.16],
    [2, 'sine', 0.12],
  ];
  for (const [ratio, type, level] of voices) {
    for (const detune of [-3, 4]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = A3 * ratio;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level / 2;
      osc.connect(g).connect(filter);
      osc.start();
      partials.push({ osc, ratio, detune });
    }
  }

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
      partials.push({ osc, ratio, detune });
    }
  }

  // A very slow breath on the filter: the drone opens and closes over half a minute.
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 1 / 31;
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
  /** The drone; a collapse, from its start until the bell; or the far future, until it ends. */
  let phase: 'drone' | 'collapse' | 'future' = 'drone';
  /** When the collapse's silence is complete. */
  let darkAt = Infinity;
  let lastPulseAt = -Infinity;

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

  const cutoff = (state: DroneState) => (state.hole?.kind === 'hole' ? 220 : state.luminous ? 1100 : 480);
  // At a hole the filter is lower, so it breathes less deeply too: it would close almost shut.
  const lfoRange = (state: DroneState) => (state.hole?.kind === 'hole' ? 90 : 180);
  const breathLevel = (state: DroneState) => (state.hole?.kind === 'hole' ? BREATH_LEVEL * clamp(state.hole.feed, 0, 1) : 0);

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
        p.osc.frequency.setValueAtTime(root * p.ratio, at);
      } else {
        hold(p.osc.frequency, at);
        p.osc.frequency.setTargetAtTime(root * p.ratio, at, 1);
      }
    }
    hold(filter.frequency, at);
    filter.frequency.setTargetAtTime(cutoff(current), at, seconds / 3);
    hold(lfoDepth.gain, at);
    lfoDepth.gain.setTargetAtTime(lfoRange(current), at, seconds / 3);
    droneGain.gain.setTargetAtTime(current.present ? 0.55 : 0.04, at, 2);
    upper.gain.setTargetAtTime(current.hole ? 1 : 0, at, 3);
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
      const step = LADDER_SEMITONES[Math.max(0, Math.min(LADDER_SEMITONES.length - 1, state.stage))] ?? 0;
      root = state.hole ? HOLE_ROOT : A3 * semitone(step);
      if (state.hole) ensureBreath();
      // A collapse keeps the drone on its own course, down into silence, until the bell.
      if (phase === 'collapse') return;
      for (const p of partials) p.osc.frequency.setTargetAtTime(root * p.ratio, at, 3);
      // A star opens the filter: brighter, as it is. Rock and dust stay dark and close.
      filter.frequency.setTargetAtTime(cutoff(state), at, 4);
      droneGain.gain.setTargetAtTime(state.present ? 0.55 : 0.04, at, state.present ? 3 : 2);
      upper.gain.setTargetAtTime(state.hole ? 1 : 0, at, 3);
      lfoDepth.gain.setTargetAtTime(lfoRange(state), at, 4);
      setBreath(breathLevel(state), at);
    },

    setLevel(level, at = ctx.currentTime): void {
      master.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * MASTER, at, 0.6);
    },

    note(at = ctx.currentTime): void {
      if (phase !== 'drone') return;
      if (current.hole?.kind === 'hole') {
        // A Hawking quantum: a pip high over the hole, at random, panned at random.
        pip(quantumPitch(current.hole.orders, rollHole()), 0.012, 0.35, (rollHole() * 2 - 1) * 0.7, at);
        return;
      }
      // An octave or two above the drone, from the same scale, so it never clashes.
      const degree = SCALE[Math.floor(roll() * SCALE.length)] ?? 0;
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
      for (const p of partials) p.osc.frequency.setTargetAtTime((root * p.ratio) / 4, glide, 1.2);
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
      if (phase === 'collapse') {
        wake(at, RING_RETURN);
      } else {
        for (const p of partials) p.osc.frequency.setTargetAtTime(root * p.ratio, at, 3);
      }
      upper.gain.setTargetAtTime(1, at, 3);
      // Its quasinormal modes, l = 2, 3 and 4: the notes a disturbed hole rings at, set only by
      // its mass and spin. The old bell is a struck bar; this one is the hole.
      strike(root * 8, [1, 1.604, 2.165], 14, 0.12, at);
      // And its lowest partial, with the octave over it for speakers too small to play it.
      strike(root * 2, [1, 2], 10, 0.07, at);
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
   * First Life: call as its moment begins. The drone thins to one note and the key turns to D♭;
   * a phrase, then the phrase over itself, a round, settling into the drone by the turn.
   */
  firstLife(): void;
  /** First Life's turn, at twenty-four seconds, or at once when it began unwatched: its bell. */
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
  /** The drone with its notes; a collapse, until its bell; or the far future, until it ends. */
  let mode: 'drone' | 'collapse' | 'future' = 'drone';
  let collapsedAt = 0;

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
   * drone silent for good. Measured on the audio clock, which stands still while the tab is hidden.
   */
  function watchForTurn(): void {
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => {
      if (mode !== 'collapse' || !ctx || !voice) return;
      if (ctx.currentTime - collapsedAt < COLLAPSE_TURN_LATEST) {
        watchForTurn();
        return;
      }
      voice.endFuture();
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
        holeMoved(told.hole, next.hole);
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
      collapsedAt = ctx.currentTime;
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

    // First Life's sound is still to be written: until it is, a hush and a bell.
    firstLife(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.hush(24);
    },

    alive(): void {
      if (enabled && ctx?.state === 'running' && mode === 'drone') voice?.bell();
    },

    cancelFirstLife(): void {},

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
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const windows: Record<string, SampleWindow> = {};
  for (const [name, [from, to]] of Object.entries(stretches)) {
    const start = Math.max(0, Math.floor(from * sampleRate));
    const end = Math.min(buffer.length, Math.floor(to * sampleRate));
    let wPeak = 0;
    let wSum = 0;
    let wPhone = 0;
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
      n += 1;
    }
    windows[name] = {
      from,
      to,
      peak: wPeak,
      rms: Math.sqrt(wSum / Math.max(1, n * buffer.numberOfChannels)),
      phone: Math.sqrt(wPhone / Math.max(1, n)),
    };
  }
  return { scenario, seconds: length, peak, rms: Math.sqrt(sum / Math.max(1, count)), nan, windows };
}
