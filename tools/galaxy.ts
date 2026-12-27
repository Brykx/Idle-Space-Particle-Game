import { Application, Container, Graphics } from 'pixi.js';
import { makeSceneTextures } from '../src/render/textures';
import { createSky } from '../src/render/sky';
import { makeEcho, makeRing } from '../src/render/nebula';
import {
  createGalaxyView,
  galaxyCamera,
  populationSize,
  skyAlphaAt,
  stepGalaxyLevel,
  type GalaxyStar,
} from '../src/render/galaxyView';
import { EDGE_SECONDS, createEdgeView, edgeAway, edgeFade, edgePopulationSize, stepEdge } from '../src/render/edgeView';
import { galaxyOf } from '../src/sim/galaxy';
import type { Life } from '../src/sim/life';
import { SPREAD_FROM, SPREAD_TO, spreadNow, spreadOf, starsReached, type Spread } from '../src/sim/spread';
import { STAGES } from '../src/sim/stages';
import type { StarRecord } from '../src/sim/sky';

/**
 * A dev-only gallery for the galaxy view.
 *
 * The galaxy comes at Supermassive, weeks into a career, so there is no way to see it by playing
 * it on the way to building it. This mounts a Pixi app with nothing in it but a stand-in hole and
 * the view, and drives the view from the switches below.
 *
 *   npx vite --port 4182     then open /galaxy.html?stars=40
 *
 *   ?stars=40      a sky of that many of your stars, of every class, named
 *   &level=0.6     hold the view there; without it the reveal plays from the field, at its pace
 *   &back=30       after that many seconds, step back in to the field again
 *   &reduced       reduced motion: a two-second dissolve, and the galaxy holds still
 *   &seed=7        another save's galaxy
 *   &speed=20      run the galaxy's clock faster, to watch it turn and its young stars age
 *   &t=600         start the galaxy's clock there
 *   &squash=0.42   the field's plane, which the galaxy rises from (default: the hole's, 0.42)
 *   &hole=3        the hole's shadow radius once stepped back, in pixels
 *   &sky           the real sky behind, handing over to the galaxy as it would in the game
 *
 * Life, which goes out to your stars in the last days of a career:
 *
 *   &life          life on your newest star, made at First Life; `&life=12` on that one instead
 *   &rung=0.5      how far through Your Stars it is, 0 to 1, past 1 for after it has crossed
 *   &hours=474     or life's clock, in hours since First Life (Your Stars is 426 to 522)
 *   &lifeSpeed=1   life's clock, in seconds for each second here: 2000 to watch the front go out
 *   &late=3        that many stars made after life's, the newest of them a few minutes ago
 *
 * And the edge, the last step back, past the galaxy to everything that can be seen:
 *
 *   &edge          step back to it once the galaxy has arrived; `&edge=4` that many seconds later
 *   &edgeT=30      hold the edge's clock there, in seconds of its going out (about 38 in all)
 *
 * For scripted screenshots, `window.galaxy` has `setLevel(level)`, which holds the view at a
 * level, `setLifeHours(hours)`, which sets life's clock, `setEdge(open)` and `holdEdge(t)`, and
 * `stats()`, the frame times since the last call.
 */

const parent = document.getElementById('field') as HTMLElement;
const label = document.getElementById('label') as HTMLElement;
const params = new URLSearchParams(location.search);
const reduced = params.has('reduced');
const seed = Number(params.get('seed') ?? 7);
const speed = Number(params.get('speed') ?? 1);

const app = new Application();
await app.init({
  resizeTo: parent,
  // Over the page's own dark, as the game draws: light added onto nothing.
  backgroundAlpha: 0,
  antialias: false,
  autoDensity: true,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  preference: 'webgl',
});
parent.appendChild(app.canvas);
app.canvas.style.display = 'block';
app.canvas.style.width = '100%';
app.canvas.style.height = '100%';

const textures = makeSceneTextures();

// --- a sky of your stars ------------------------------------------------------------------

const CLASSES = STAGES.filter((stage) => stage.spectral);
/** How a career's sky is made up: mostly the small classes, a few of the large. */
const SHARE = [0.22, 0.2, 0.19, 0.14, 0.11, 0.08, 0.06];
const NAMES = [
  'Heron', 'Lantern', 'Ember', 'Halcyon', 'Willow', 'Tallow', 'Linnet', 'Saffron', 'Juniper', 'Thistle',
  'Calder', 'Wren', 'Sable', 'Osprey', 'Cinder', 'Meadow', 'Larkspur', 'Brindle', 'Quill', 'Harbour',
  'Solace', 'Tamar', 'Morrow', 'Vesper', 'Aster', 'Fennel', 'Rowan', 'Sorrel', 'Yarrow', 'Piper',
  'Mallow', 'Garnet', 'Opal', 'Tansy', 'Kestrel', 'Bramble', 'Lumen', 'Marlow', 'Petrel', 'Islet',
];

function classFor(i: number): number {
  // A fixed shuffle of the shares: every class turns up, the small ones most.
  const u = (((i + 1) * 0.6180339887) % 1 + ((i * 7919) % 13) / 13) % 1;
  let total = 0;
  for (const [c, share] of SHARE.entries()) {
    total += share;
    if (u < total) return c;
  }
  return 0;
}

/** A fixed pseudo-random 0..1 from an integer. */
function scatter(n: number): number {
  const v = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return v - Math.floor(v);
}

const count = Number(params.get('stars') ?? 40);
const withLife = params.has('life');
const late = withLife ? Math.max(0, Math.min(count - 1, Number(params.get('late') ?? 0))) : 0;
/** Life's own star: the newest made before the late ones, unless one is asked for. */
const lifeStar = Number(params.get('life') || count - late);
const rung = params.get('rung');
let lifeClock = rung !== null ? SPREAD_FROM + (SPREAD_TO - SPREAD_FROM) * Number(rung) : Number(params.get('hours') ?? 474) * 3600;
const lifeSpeed = Number(params.get('lifeSpeed') ?? 1);
/** First Life, on the wall clock: life's clock is the time since. */
const bornAt = Date.now() - lifeClock * 1000;

/**
 * When a star was made, in the order of their ids as in a real sky: most of a day apart up to
 * life's, any after it through life's time so far, and the late ones in the last few minutes.
 */
function madeAt(i: number): number {
  if (!withLife) return Date.now() - (count - i) * 86_400_000;
  const id = i + 1;
  const lateFrom = count - late;
  if (id > lateFrom) return Date.now() - (count - id + 1) * 7 * 60_000;
  if (id <= lifeStar) return bornAt - (lifeStar - id) * 0.8 * 86_400_000;
  const span = Math.max(0, Date.now() - bornAt - (late + 1) * 7 * 60_000);
  return bornAt + (span * (id - lifeStar)) / (lateFrom - lifeStar + 1);
}

const records: StarRecord[] = Array.from({ length: count }, (_, i) => {
  const cls = CLASSES[classFor(i)] ?? CLASSES[0]!;
  const word = NAMES[i % NAMES.length] ?? 'Star';
  const round = Math.floor(i / NAMES.length);
  return {
    id: i + 1,
    name: round === 0 ? word : `${word} ${['', 'II', 'III', 'IV', 'V'][round] ?? round + 1}`,
    stage: cls.id,
    orders: 3,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: madeAt(i),
    cloud: `${word} Veil`,
    hue: 214,
    trait: 'quiet',
    // Scattered as a real sky's are, from a hash of the index: no pattern to them.
    x: 0.08 + 0.84 * scatter(i * 2 + 1),
    y: 0.08 + 0.84 * scatter(i * 2 + 2),
  };
});

const galaxy = galaxyOf(records, seed);
const life: Life | null = withLife
  ? { star: lifeStar, world: 'ocean', light: 1, seed: 1, origin: 'vents', leaves: 'green', beganAt: 0, bornAt }
  : null;
const spread: Spread | null = life ? spreadOf(records, seed, life, galaxy) : null;
const stars: GalaxyStar[] = galaxy.stars.map((place, i) => ({
  ...place,
  name: records[i]?.name ?? '',
  colour: CLASSES[place.classIndex]?.look.core ?? 0xffffff,
  // As the game hands them over once there is life: when it reaches each, and the day you made it.
  ...(spread
    ? {
        reachedAt: spread.byId.get(place.id)?.at,
        made: new Date(records[i]?.releasedAt ?? 0).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        className: CLASSES[place.classIndex]?.name,
      }
    : {}),
}));

// --- the scene -------------------------------------------------------------------------------

const view = createGalaxyView({ dot: textures.glow });
view.setStars(stars, galaxy.shape);
const edge = createEdgeView({ dot: textures.glow });

const sky = params.has('sky')
  ? createSky({ star: textures.particles.star, glow: textures.glow, ring: makeRing(0.03), echo: makeEcho() })
  : null;
sky?.setStars(
  records.map((record, i) => ({
    id: record.id,
    x: record.x,
    y: record.y,
    colour: stars[i]?.colour ?? 0xffffff,
    heat: stars[i]?.classIndex ?? 0,
  })),
);

/** A stand-in for the hole: a black disc and a thin ring. Built large and scaled down, so it stays round. */
const HOLE_BUILT = 256;
const hole = new Container();
const shadow = new Graphics().circle(0, 0, HOLE_BUILT).fill(0x000000);
const ring = new Graphics().circle(0, 0, HOLE_BUILT * 1.04).stroke({ width: 6, color: 0xffd9a0, alpha: 0.75 });
hole.addChild(shadow, ring);

if (sky) app.stage.addChild(sky.view);
app.stage.addChild(edge.back, view.back, hole, view.front, edge.front);
if (sky) app.stage.addChild(sky.overlay);

function layout(): void {
  sky?.layout(app.screen.width, app.screen.height, reduced);
}
layout();
new ResizeObserver(layout).observe(parent);

// --- driving it ------------------------------------------------------------------------------

const held = params.get('level');
let level = held === null ? 0 : Number(held);
let holding = held !== null;
let open = true;
let time = Number(params.get('t') ?? 0);
let elapsed = 0;
const backAt = params.get('back') === null ? Infinity : Number(params.get('back'));
const edgeParam = params.get('edge');
/** Seconds after the galaxy arrives to step back to the edge, or never. */
const edgeAfter = edgeParam === null ? Infinity : Number(edgeParam || 0);
const heldEdge = params.get('edgeT');
let edgeT = heldEdge === null ? 0 : Number(heldEdge);
let edgeHeld = heldEdge !== null;
let edgeOpen = false;
let arrivedFor = 0;
let frames: number[] = [];
/** Milliseconds the view's own frame takes, each frame. */
let spent: number[] = [];
let last = performance.now();

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

app.ticker.add(() => {
  const now = performance.now();
  const wall = Math.max(0, (now - last) / 1000);
  last = now;
  frames.push(wall * 1000);
  const dt = Math.min(wall, 0.25);
  elapsed += dt;
  if (elapsed > backAt) open = false;
  // The galaxy holds while the edge is out, and the edge only goes out from an arrived galaxy.
  if (!holding) level = stepGalaxyLevel(level, open || edgeT > 0, dt, reduced);
  arrivedFor = level >= 1 ? arrivedFor + dt : 0;
  if (arrivedFor > edgeAfter && open) edgeOpen = true;
  if (!edgeHeld) edgeT = stepEdge(edgeT, edgeOpen && open && level >= 1, dt, reduced);
  if (!reduced) time += dt * speed;
  lifeClock += dt * lifeSpeed;
  if (spread) view.setLife(spreadNow(spread, lifeClock));

  const { width, height } = app.screen;
  const centreX = width / 2;
  const centreY = height / 2;
  // The hole shrinks to the galaxy's nucleus as the view steps back: the main line decides how.
  const near = Math.min(width, height) * 0.055;
  const far = Number(params.get('hole') ?? 3);
  const fitted = galaxyCamera(width, height, Number(params.get('squash') ?? 0.424));
  const away = edgeAway(edgeT, width, height, fitted.scale, reduced);
  const holeRadius = (near + (far - near) * smooth(level / 0.7)) * away;
  hole.position.set(centreX, centreY);
  hole.alpha = edgeFade(edgeT, reduced);
  hole.scale.set(holeRadius / HOLE_BUILT);

  if (sky) {
    sky.frame(dt, reduced, dt);
    sky.view.alpha = skyAlphaAt(level, reduced);
  }

  const began = performance.now();
  view.frame({
    centreX,
    centreY,
    width,
    height,
    squash: Number(params.get('squash') ?? 0.424),
    level,
    time,
    dt,
    reducedMotion: reduced,
    holeRadius,
    away,
    fade: edgeFade(edgeT, reduced),
  });
  edge.frame({ t: edgeT, centreX, centreY, width, height, camera: fitted, dt, reducedMotion: reduced });
  spent.push(performance.now() - began);

  const places = spread ? starsReached(spread, lifeClock) : null;
  const lifeWords = places ? `  ·  life ${(lifeClock / 3600).toFixed(1)} h, on ${places.reached} of ${places.total}` : '';
  const edgeWords = edgeT > 0 ? `  ·  edge ${edgeT.toFixed(1)} of ${EDGE_SECONDS.toFixed(1)} s, ${edgePopulationSize(width, height)} points` : '';
  label.textContent = `Its galaxy  ·  level ${level.toFixed(2)}  ·  ${count} stars  ·  ${populationSize(width, height)} made up${lifeWords}${edgeWords}${reduced ? '  ·  reduced motion' : ''}`;
});

(window as unknown as { galaxy: unknown }).galaxy = {
  /** The view itself, to look inside. */
  view,
  setLevel(next: number): void {
    holding = true;
    level = next;
  },
  release(): void {
    holding = false;
  },
  /** Step back to the edge, or come back in. */
  setEdge(next: boolean): void {
    edgeHeld = false;
    edgeOpen = next;
  },
  /** Hold the edge's clock at `t` seconds of its going out. */
  holdEdge(t: number): void {
    edgeHeld = true;
    edgeT = t;
  },
  edgeT: (): number => edgeT,
  /** Life's clock, in hours since First Life. */
  setLifeHours(hours: number): void {
    lifeClock = hours * 3600;
  },
  level: (): number => level,
  /**
   * Since the last call: how many frames, the time between them in ms (mean, 95th percentile,
   * worst), and the time the view's own `frame` took (mean, worst).
   */
  stats(): { frames: number; mean: number; p95: number; worst: number; view: number; viewWorst: number } {
    const sorted = [...frames].sort((a, b) => a - b);
    const out = {
      frames: sorted.length,
      mean: sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length),
      p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      worst: sorted[sorted.length - 1] ?? 0,
      view: spent.reduce((s, v) => s + v, 0) / Math.max(1, spent.length),
      viewWorst: Math.max(0, ...spent),
    };
    frames = [];
    spent = [];
    return out;
  },
};
