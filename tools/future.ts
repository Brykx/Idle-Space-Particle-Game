import { Application, Graphics, Sprite } from 'pixi.js';
import { createAmbience } from '../src/audio/ambience';
import { createFutureView } from '../src/render/futureView';
import { makeSceneTextures } from '../src/render/textures';
import { mix, rng } from '../src/sim/clouds';
import { captionAt, eventsBetween, futureOf, holeAt, playCue, powerOfTen, yearsAt } from '../src/sim/future';
import type { StarRecord } from '../src/sim/sky';
import { ACCRETION_STAGES, IGNITION_STAGE, STAGES, ceilingMass, stageAt, stageIndexById } from '../src/sim/stages';

/**
 * A dev-only gallery for Let time pass: the far future of a sky, on its own.
 *
 * The show is only offered once there is a black hole, which is weeks into a career, so this
 * mounts the view over a stand-in hole with a made-up sky and plays it, or holds it still at
 * any moment of it.
 *
 *   npx vite --port 4183 --strictPort     then open /future.html
 *
 *   ?stars=20        a sky of that many stars, of every class, with names and the days they
 *                    were made (default 20; the first is Morning, and Linnet is a red dwarf let
 *                    go as soon as it lit, the last light of the sky)
 *   &seed=3          a different made-up sky
 *   &hole=0          no black hole: no evaporation, and the last of your stars is the last light
 *   &suns=4.3e6      the hole's mass, in suns (default: Sagittarius A*)
 *   &t=42            hold the show still at 42 seconds in; &play to play on from there
 *   &speed=4         play that many times faster
 *   &rm              reduced motion: no turn and no smear, the stars go out in place
 *   &sound           tap to listen: the cues played through the game's own ambience
 *   &label=0         without the line of numbers at the bottom
 *
 * For scripted screenshots: `window.futureSeek(t)` holds the show at `t`, and
 * `window.futureShow` is the schedule being played.
 */

const params = new URLSearchParams(location.search);
const parent = document.getElementById('field') as HTMLElement;
const label = document.getElementById('label') as HTMLElement;
const caption = document.getElementById('caption') as HTMLElement;
const listen = document.getElementById('listen') as HTMLElement;
const [eyebrow, title, body] = Array.from(caption.children) as HTMLElement[];

// ------------------------------------------------------------------------------- a made-up sky

const NAMES = [
  'Heron', 'Lantern', 'Ember', 'Halcyon', 'Willow', 'Tallow', 'Saffron', 'Juniper', 'Thistle',
  'Calder', 'Wren', 'Sable', 'Osprey', 'Cinder', 'Meadow', 'Larkspur', 'Brindle', 'Quill',
  'Harbour', 'Solace', 'Tamar', 'Morrow', 'Vesper', 'Aster', 'Fennel', 'Rowan', 'Sorrel',
];
const ROMAN = ['', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];
const CLASS_IDS = STAGES.filter((s) => s.spectral).map((s) => s.id);
/** How often a career leaves each class, M to O: small stars are quick, and blue ones are where it ends up. */
const WEIGHTS = [0.2, 0.15, 0.2, 0.12, 0.1, 0.11, 0.12];

/** Orders of magnitude past ignition at which a class begins and ends. */
function classOrders(classIndex: number): [number, number] {
  const ignition = ACCRETION_STAGES[IGNITION_STAGE]?.threshold;
  const from = ACCRETION_STAGES[IGNITION_STAGE + classIndex]?.threshold;
  if (!ignition || !from) return [0, 2];
  return [from.div(ignition).log10(), ceilingMass(IGNITION_STAGE + classIndex).div(ignition).log10()];
}

function fakeSky(count: number, seed: number): StarRecord[] {
  const random = rng(mix(seed, 0x5f17));
  const day = (n: number) => Date.UTC(2026, 10, 14, 9) + n * 86400e3;
  const used = new Map<string, number>();
  const sky: StarRecord[] = [];
  let made = 0;
  for (let i = 0; i < count; i++) {
    let classIndex = 0;
    let pick = random();
    for (let c = 0; c < WEIGHTS.length; c++) {
      pick -= WEIGHTS[c] ?? 0;
      if (pick <= 0) {
        classIndex = c;
        break;
      }
    }
    let completed = random() < 0.75;
    let base = NAMES[Math.floor(random() * NAMES.length)] ?? 'Heron';
    if (i === 0) {
      // Everyone's first star is Morning, and Morning makes a Sun.
      classIndex = 2;
      completed = true;
      base = 'Morning';
    } else if (i === 3) {
      // A red dwarf let go the moment it lit, for the discovery: the last light of the sky.
      classIndex = 0;
      completed = false;
      base = 'Linnet';
    }
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    const [from, to] = classOrders(classIndex);
    const orders = completed ? to : i === 3 ? from + 0.05 : from + random() * (to - from) * 0.9;
    made += 0.4 + random() * 1.1;
    // Kept apart, as the game places them: the emptiest of a few tries.
    let best = { x: 0.5, y: 0.5 };
    let bestGap = -1;
    for (let attempt = 0; attempt < 24; attempt++) {
      const x = 0.08 + 0.84 * random();
      const y = 0.08 + 0.84 * random();
      const gap = Math.min(Infinity, ...sky.map((s) => Math.hypot(s.x - x, s.y - y)));
      if (gap > bestGap) {
        bestGap = gap;
        best = { x, y };
      }
      if (gap >= 0.09) break;
    }
    sky.push({
      id: i + 1,
      name: `${base}${ROMAN[n] ?? ` ${n + 1}`}`,
      stage: CLASS_IDS[classIndex] ?? 'yellowDwarf',
      orders: Math.round(orders * 100) / 100,
      completed,
      stardust: 10,
      seconds: 3600,
      releasedAt: i === 3 ? Date.UTC(2026, 11, 3, 12) : day(made),
      cloud: `${base} Veil`,
      hue: 214,
      trait: 'quiet',
      x: Math.round(best.x * 1e4) / 1e4,
      y: Math.round(best.y * 1e4) / 1e4,
    });
  }
  // Linnet was made on the third of December; the rest keep their order.
  return sky;
}

const count = Math.max(0, Math.min(500, Math.floor(Number(params.get('stars') ?? 20))));
const sky = fakeSky(count, Number(params.get('seed') ?? 1));
const holeStar = sky.find((s) => s.stage === 'blueGiant' || s.stage === 'blueSupergiant');
const suns = Number(params.get('suns') ?? 4.3e6);
const hole = params.get('hole') === '0' ? null : { suns: Number.isFinite(suns) && suns > 0 ? suns : 4.3e6, ...(holeStar ? { star: holeStar.id } : {}) };
const show = futureOf(sky, hole);

// --------------------------------------------------------------------------------- the page

const app = new Application();
await app.init({
  resizeTo: parent,
  background: '#05070f',
  antialias: false,
  autoDensity: true,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  preference: 'webgl',
});
parent.appendChild(app.canvas);

const textures = makeSceneTextures();

/** A stand-in for the field's hole: a black disc, the thin ring round it, and a little light. */
const standIn = new Graphics();
const glow = new Sprite(textures.glow);
glow.anchor.set(0.5);
glow.blendMode = 'add';
glow.tint = 0xffb070;

const future = createFutureView({ dot: textures.particles.star, glow: textures.glow });
future.setShow(
  show,
  sky.map((s) => ({ x: s.x, y: s.y, colour: stageAt(stageIndexById(s.stage)).look.core })),
);
app.stage.addChild(glow, standIn, future.view);

const reducedMotion = params.has('rm');
const speed = Number(params.get('speed') ?? 1) || 1;
const held = params.get('t');
let t = held !== null ? Number(held) || 0 : 0;
let playing = held === null || params.has('play');
let last = t - 1e-6;
const showLabel = params.get('label') !== '0';

const sound = params.has('sound') ? createAmbience() : null;
if (sound) {
  listen.style.display = 'flex';
  listen.addEventListener('click', () => {
    listen.style.display = 'none';
    sound.setEnabled(true);
    sound.unlock();
    sound.setState({ stage: STAGES.findIndex((s) => s.id === 'blackHole'), luminous: false, present: true, hole: { kind: 'hole', feed: 0, orders: Math.log10(hole?.suns ?? 10) } });
    // Let the drone settle in its key, then start the show from the beginning.
    setTimeout(() => {
      t = 0;
      last = -1;
      playing = true;
    }, 1500);
  });
}

(window as unknown as { futureShow: typeof show }).futureShow = show;
(window as unknown as { futureSeek: (at: number) => void }).futureSeek = (at: number) => {
  t = at;
  last = at - 1e-6;
  playing = false;
};

function draw(): void {
  const w = app.screen.width;
  const h = app.screen.height;
  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * 0.05;

  const shown = holeAt(show, t);
  standIn.clear();
  if (shown.shown > 0 && shown.size > 0) {
    const r = radius * shown.size;
    standIn.circle(cx, cy, r).fill({ color: 0x000000 });
    standIn.circle(cx, cy, r * 1.06).stroke({ width: 1.5, color: 0xffe2b0, alpha: 0.7 * shown.shown });
  }
  glow.position.set(cx, cy);
  glow.alpha = 0.18 * shown.shown * shown.size;
  glow.scale.set((radius * 7) / Math.max(1, textures.glow.width));
  standIn.alpha = shown.shown;

  const line = captionAt(show, t);
  caption.style.opacity = String(line?.alpha ?? 0);
  if (eyebrow && title && body) {
    eyebrow.textContent = line?.eyebrow ?? '';
    title.textContent = line?.title ?? '';
    body.textContent = line?.body ?? '';
  }
  // Names keep clear of the caption while there is one, as the game's would of its whisper.
  const clearTop = line ? caption.getBoundingClientRect().bottom + 6 : 26;

  const before = performance.now();
  future.frame({ t, centreX: cx, centreY: cy, width: w, height: h, holeRadius: radius, reducedMotion, clearTop });
  // What a frame of the view costs in script, averaged, for anyone measuring.
  const timing = window as unknown as { futureFrameMs?: number };
  timing.futureFrameMs = 0.9 * (timing.futureFrameMs ?? 0) + 0.1 * (performance.now() - before);
  const years = yearsAt(show, t);
  label.textContent = showLabel
    ? `t ${t.toFixed(1)} s of ${show.duration.toFixed(0)}  ·  ${years === null ? 'now' : `${powerOfTen(years)} years (10^${years.toFixed(1)})`}  ·  ${sky.length} stars${hole ? ` · hole ${hole.suns.toExponential(1)} suns` : ' · no hole'}${reducedMotion ? ' · reduced motion' : ''}`
    : '';
}

let previous = performance.now();
app.ticker.add(() => {
  const now = performance.now();
  const dt = Math.min(0.25, (now - previous) / 1000);
  previous = now;
  if (playing) {
    t += dt * speed;
    if (sound) for (const event of eventsBetween(show, last, t)) if (event.kind === 'sound') playCue(event, sound);
    last = t;
    if (t > show.duration + 2) playing = false;
  }
  draw();
});
