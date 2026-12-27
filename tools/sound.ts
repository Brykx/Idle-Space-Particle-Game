import {
  LIFE_ROOT,
  chorusLevels,
  createAmbience,
  lifeChordVoices,
  renderScenario,
  type Ambience,
  type AmbienceScenario,
  type DroneState,
} from '../src/audio/ambience';
import { LAST_RUNG, LIFE_RUNGS, lifeAt, rungStart } from '../src/sim/life';
import { stageIndexById } from '../src/sim/stages';

/**
 * A dev-only gallery for the sound of Life (docs/life.md, section 11).
 *
 * Every life scenario of the ambience is rendered offline, as the browser test renders it, and
 * drawn as a spectrogram with the stretches the test measures; each can be played or saved.
 * Underneath, the game's own ambience can be played live and driven by hand.
 *
 *   npx vite     then open /sound.html
 *
 *   ?only=firstLife,chorus   render only those scenarios
 *   &width=1100              the spectrograms' width in pixels
 *
 * For scripted screenshots, `window.soundReady` is true once everything asked for is drawn.
 */

const params = new URLSearchParams(location.search);
const WIDTH = Math.max(400, Number(params.get('width')) || 1100);
const HEIGHT = 220;
/** The pitches drawn, low to high: under life's root, to over the highest cricket. */
const LOW = 45;
const HIGH = 6000;

const SCENARIOS: Array<{ name: AmbienceScenario; title: string; what: string }> = [
  {
    name: 'firstLife',
    title: 'First Life, watched',
    what: 'The run’s drone; from 8 s the moment: one note, the key turning, the phrase at 14 s, the round from 18, the drone back from 28, and at 32 the turn and its bell.',
  },
  { name: 'alive', title: 'First Life, unwatched', what: 'The bell alone at 8 s, and the drone coming back under it in D♭.' },
  { name: 'cancelFirstLife', title: 'First Life, cancelled', what: 'Ended at 17 s, in its round: the round stops and the drone is back at once, with no bell.' },
  { name: 'lifeChord', title: 'The chord that grows', what: 'A voice for each order of magnitude of kinds of life: ten kinds from 4 s, then up to nine million.' },
  { name: 'livingOcean', title: 'An ocean world', what: 'The sea’s wash, its waves ten seconds apart. The drone is hushed so the sea is heard for itself.' },
  { name: 'livingDesert', title: 'A desert world', what: 'The wind, gusting. The drone is hushed so the wind is heard for itself.' },
  { name: 'chorus', title: 'The chorus', what: 'Up onto Land and past it: a field cricket on D♭8, a tree cricket’s trill on A♭7, a katydid on F7.' },
];

// ------------------------------------------------------------------------------- spectrograms

/** An in-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(step * k);
        const wi = Math.sin(step * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = (re[b] as number) * wr - (im[b] as number) * wi;
        const ti = (re[b] as number) * wi + (im[b] as number) * wr;
        re[b] = (re[a] as number) - tr;
        im[b] = (im[a] as number) - ti;
        re[a] = (re[a] as number) + tr;
        im[a] = (im[a] as number) + ti;
      }
    }
  }
}

/** Night, through the sea's blue, to candlelight. */
const STOPS: Array<[number, [number, number, number]]> = [
  [0, [5, 7, 15]],
  [0.3, [22, 32, 72]],
  [0.55, [38, 110, 140]],
  [0.8, [226, 196, 132]],
  [1, [255, 248, 226]],
];
function colour(x: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, x));
  for (let i = 1; i < STOPS.length; i++) {
    const [at, c] = STOPS[i] as [number, [number, number, number]];
    const [was, p] = STOPS[i - 1] as [number, [number, number, number]];
    if (v <= at) {
      const t = (v - was) / (at - was);
      return [p[0] + (c[0] - p[0]) * t, p[1] + (c[1] - p[1]) * t, p[2] + (c[2] - p[2]) * t];
    }
  }
  return [255, 248, 226];
}

const yOf = (frequency: number) => HEIGHT * (1 - Math.log(frequency / LOW) / Math.log(HIGH / LOW));

function drawSpectrogram(canvas: HTMLCanvasElement, buffer: AudioBuffer, windows: Record<string, [number, number]>): void {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1));
  const rate = buffer.sampleRate;
  const size = 4096;
  const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const norm = 2 / hann.reduce((sum, w) => sum + w, 0);
  const image = ctx.createImageData(WIDTH, HEIGHT);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const rows = Array.from({ length: HEIGHT }, (_, y) => LOW * (HIGH / LOW) ** (1 - (y + 0.5) / HEIGHT));
  for (let x = 0; x < WIDTH; x++) {
    const centre = Math.floor(((x + 0.5) / WIDTH) * buffer.length);
    for (let i = 0; i < size; i++) {
      const at = centre - size / 2 + i;
      const v = at >= 0 && at < buffer.length ? ((left[at] ?? 0) + (right[at] ?? 0)) / 2 : 0;
      re[i] = v * (hann[i] as number);
      im[i] = 0;
    }
    fft(re, im);
    for (let y = 0; y < HEIGHT; y++) {
      // A row spans a band of bins high up: the loudest of them stands for it.
      const f = rows[y] as number;
      const from = Math.max(1, Math.floor((f * 2 ** (-0.5 / 40) * size) / rate));
      const to = Math.max(from, Math.ceil((f * 2 ** (0.5 / 40) * size) / rate));
      let magnitude = 0;
      for (let bin = from; bin <= to && bin < size / 2; bin++) {
        magnitude = Math.max(magnitude, Math.hypot(re[bin] as number, im[bin] as number) * norm);
      }
      const db = 20 * Math.log10(magnitude + 1e-12);
      const [r, g, b] = colour((db + 100) / 72);
      const p = (y * WIDTH + x) * 4;
      image.data[p] = r;
      image.data[p + 1] = g;
      image.data[p + 2] = b;
      image.data[p + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  // Every D♭, which is every octave of life's root.
  ctx.font = '10px ui-monospace, monospace';
  for (let octave = 0; octave <= 7; octave++) {
    const f = LIFE_ROOT * 2 ** (octave - 1);
    if (f < LOW || f > HIGH) continue;
    const y = Math.round(yOf(f)) + 0.5;
    ctx.strokeStyle = 'rgba(232, 236, 255, 0.13)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(232, 236, 255, 0.55)';
    ctx.fillText(`D♭${octave + 1}`, 4, y - 3);
  }
  // The stretches the test measures.
  const seconds = buffer.duration;
  for (const [name, [from, to]] of Object.entries(windows)) {
    const x0 = (from / seconds) * WIDTH;
    const x1 = (to / seconds) * WIDTH;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fillRect(x0, 0, x1 - x0, HEIGHT);
    ctx.fillStyle = 'rgba(255, 246, 224, 0.85)';
    ctx.fillText(name, x0 + 3, 12);
  }
  // Seconds.
  ctx.fillStyle = 'rgba(232, 236, 255, 0.5)';
  for (let t = 5; t < seconds; t += 5) {
    const x = (t / seconds) * WIDTH;
    ctx.fillRect(x, HEIGHT - 5, 1, 5);
    ctx.fillText(`${t} s`, x + 3, HEIGHT - 3);
  }
}

/** How loud each stretch is, in dB below full scale: what the spectrogram cannot say. */
function numbers(buffer: AudioBuffer, windows: Record<string, [number, number]>): string {
  const rms = (from: number, to: number) => {
    let sum = 0;
    let n = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const data = buffer.getChannelData(c);
      for (let i = Math.floor(from * buffer.sampleRate); i < Math.min(data.length, to * buffer.sampleRate); i++) {
        sum += (data[i] ?? 0) ** 2;
        n++;
      }
    }
    return 10 * Math.log10(sum / Math.max(1, n) + 1e-20);
  };
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) for (const v of buffer.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  const parts = Object.entries(windows).map(([name, [from, to]]) => `${name} ${rms(from, to).toFixed(1)} dB`);
  return `peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS · rms: ${parts.join(' · ')}`;
}

/** Sixteen-bit PCM, for listening elsewhere. */
function wav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const data = new DataView(new ArrayBuffer(44 + frames * channels * 2));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => data.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  data.setUint32(4, 36 + frames * channels * 2, true);
  text(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, channels, true);
  data.setUint32(24, buffer.sampleRate, true);
  data.setUint32(28, buffer.sampleRate * channels * 2, true);
  data.setUint16(32, channels * 2, true);
  data.setUint16(34, 16, true);
  text(36, 'data');
  data.setUint32(40, frames * channels * 2, true);
  const sources = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, sources[c]?.[i] ?? 0));
      data.setInt16(44 + (i * channels + c) * 2, Math.round(v * 32767), true);
    }
  }
  return new Blob([data.buffer], { type: 'audio/wav' });
}

// ------------------------------------------------------------------------------- playing them

let player: AudioContext | null = null;
let playing: { source: AudioBufferSourceNode; head: HTMLElement; started: number; seconds: number } | null = null;

function stopPlaying(): void {
  if (!playing) return;
  playing.source.onended = null;
  playing.source.stop();
  playing.head.style.display = 'none';
  playing = null;
}

function play(buffer: AudioBuffer, head: HTMLElement): void {
  stopPlaying();
  player ??= new AudioContext();
  void player.resume();
  const source = player.createBufferSource();
  source.buffer = buffer;
  source.connect(player.destination);
  source.start();
  playing = { source, head, started: player.currentTime, seconds: buffer.duration };
  source.onended = () => stopPlaying();
  head.style.display = 'block';
  const move = () => {
    if (!playing || playing.head !== head || !player) return;
    head.style.transform = `translateX(${((player.currentTime - playing.started) / playing.seconds) * WIDTH}px)`;
    requestAnimationFrame(move);
  };
  move();
}

async function renderAll(): Promise<void> {
  const only = params.get('only')?.split(',');
  const list = SCENARIOS.filter((s) => !only || only.includes(s.name));
  const host = document.getElementById('renders') as HTMLElement;
  for (const { name, title, what } of list) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `<div class="head"><span class="name"></span><button>Play</button><a download>wav</a></div><p class="what"></p>`;
    (card.querySelector('.name') as HTMLElement).textContent = title;
    (card.querySelector('.what') as HTMLElement).textContent = what;
    const wrap = document.createElement('div');
    wrap.style.position = 'relative';
    wrap.style.width = `${WIDTH}px`;
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const head = document.createElement('div');
    head.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${HEIGHT}px;background:#fff6e0;display:none;`;
    wrap.append(canvas, head);
    const line = document.createElement('div');
    line.className = 'numbers';
    line.textContent = 'rendering…';
    card.append(wrap, line);
    host.append(card);
    const started = performance.now();
    const { buffer, windows } = await renderScenario(name);
    const took = performance.now() - started;
    drawSpectrogram(canvas, buffer, windows);
    line.textContent = `${numbers(buffer, windows)} · rendered ${buffer.duration.toFixed(0)} s in ${took.toFixed(0)} ms`;
    const button = card.querySelector('button') as HTMLButtonElement;
    button.onclick = () => (playing?.head === head ? stopPlaying() : play(buffer, head));
    const link = card.querySelector('a') as HTMLAnchorElement;
    link.href = URL.createObjectURL(wav(buffer));
    link.download = `life-${name}.wav`;
  }
}

// ------------------------------------------------------------------------------- live

const PLANET = stageIndexById('planet');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ladderInput = $<HTMLInputElement>('ladder');
const worldInput = $<HTMLSelectElement>('world');
const lightInput = $<HTMLSelectElement>('light');
const aliveInput = $<HTMLInputElement>('alive');
const readout = $<HTMLOutputElement>('readout');
let ambience: Ambience | null = null;
let turnTimer: ReturnType<typeof setTimeout> | undefined;

/** Kinds of life at a point on the ladder, as the game counts them. */
function kindsAt(ladder: number): number {
  const index = Math.min(LAST_RUNG, Math.floor(ladder));
  const span = rungStart(index + 1) - rungStart(index);
  return lifeAt(rungStart(index) + (ladder - index) * span).kinds;
}

function stateNow(): DroneState {
  const run: DroneState = { stage: PLANET, luminous: false, present: true };
  if (!aliveInput.checked) return run;
  const ladder = Number(ladderInput.value);
  return {
    ...run,
    life: { ladder, kinds: kindsAt(ladder), world: worldInput.value === 'desert' ? 'desert' : 'ocean', light: Number(lightInput.value) },
  };
}

function apply(): void {
  const state = stateNow();
  ambience?.setState(state);
  const ladder = Number(ladderInput.value);
  const rung = LIFE_RUNGS[Math.min(LAST_RUNG, Math.floor(ladder))]?.name ?? '';
  if (!state.life) {
    readout.textContent = 'the run’s drone, on the Planet';
    return;
  }
  const voices = lifeChordVoices(state.life.kinds).reduce((sum, v) => sum + v.level, 0);
  const chorus = chorusLevels(ladder).map((v) => v.toFixed(2)).join(' ');
  readout.textContent = `${rung} · ${state.life.kinds.toExponential(1)} kinds · chord ${voices.toFixed(2)} voices · chorus ${chorus}`;
}

$('listen').onclick = () => {
  if (!ambience) {
    ambience = createAmbience();
    ambience.setEnabled(true);
    $('listen').textContent = 'Stop';
    apply();
    return;
  }
  ambience.setEnabled(false);
  ambience = null;
  $('listen').textContent = 'Listen';
};
for (const input of [ladderInput, worldInput, lightInput, aliveInput]) input.oninput = apply;

// First Life as the game plays it: the run's drone during the moment, and at its turn, 24 s
// later, the world alive and the bell.
$('firstLife').onclick = () => {
  aliveInput.checked = false;
  ladderInput.value = '0';
  apply();
  ambience?.firstLife();
  clearTimeout(turnTimer);
  turnTimer = setTimeout(() => $('turn').click(), 24000);
};
$('turn').onclick = () => {
  clearTimeout(turnTimer);
  aliveInput.checked = true;
  apply();
  ambience?.alive();
};
$('cancel').onclick = () => {
  clearTimeout(turnTimer);
  ambience?.cancelFirstLife();
};

apply();
void renderAll().then(() => {
  (window as unknown as { soundReady: boolean }).soundReady = true;
});
