import { Container, DOMAdapter, Geometry, GlProgram, Mesh, Shader, Sprite, Text, Texture, UniformGroup } from 'pixi.js';
import { LIFE_GLOW } from './galaxyView';

/**
 * The edge: the last rung of life, and the end of the ladder.
 *
 * From the galaxy view the view steps back past your galaxy to its neighbours, then to the web of
 * galaxies, then to everything that can be seen, and a sphere of light spreads out from yours and
 * stops. Even at the speed of light, something leaving now could only ever reach about one galaxy
 * in twenty of those we can see; the rest are being carried off faster than anything can cross.
 *
 * All of it is drawn as it is now, in comoving distances: the map on which galaxies stay where they
 * are while the universe expands. On it the light leaving now goes out fast and then ever more
 * slowly, because the space it crosses grows under it, and it never gets further than 16.6 billion
 * light years, the event horizon. What can be seen goes out to the particle horizon, 46.2 billion,
 * whose edge is the light left over from the beginning. Both are worked out here from the same
 * expansion, not written in: flat, with matter, radiation and a cosmological constant, at the
 * measured Hubble constant. The sphere's growth is that expansion's own curve, only quicker: seven
 * billion years a second.
 *
 * Every point is a galaxy, or at the larger scales many: drawn as they would be at each scale, so
 * the screen is never emptier or fuller than the sky it shows. The neighbours are the real ones,
 * where they are: Andromeda and Triangulum two and a half million light years off, the Magellanic
 * Clouds close by, and the dwarfs round them. The web is made up, as the galaxy's stars are, with
 * the Virgo cluster where it is and the Local Group on a filament near it.
 *
 * Like the galaxy view, only on the WebGL renderer, and built the first time it opens.
 */

// ----------------------------------------------------------------------------- the expansion

/** The Hubble constant (km/s/Mpc) and the shares of matter, radiation and the cosmological constant now. */
const H0 = 67.7;
const MATTER = 0.31;
const RADIATION = 9.1e-5;
const LAMBDA = 1 - MATTER - RADIATION;
/** c/H0 in billions of light years, and 1/H0 in billions of years. */
const HUBBLE_GLY = (299_792.458 / H0) * 3.26156e-3;
const HUBBLE_GYR = 977.8 / H0;

/** a²E(a), the expansion rate times the scale factor squared, which every distance here divides by. */
function rate2(a: number): number {
  return Math.sqrt(RADIATION + MATTER * a + LAMBDA * a ** 4);
}

/** Simpson's rule over [a, b], evenly. */
function simpson(f: (x: number) => number, a: number, b: number, n = 4000): number {
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += f(a + i * h) * (i % 2 === 1 ? 4 : 2);
  return (sum * h) / 3;
}

/**
 * How far away, now, the furthest things that can be seen are: light from them has had all of
 * time to get here. In billions of light years.
 */
export const PARTICLE_HORIZON_GLY = HUBBLE_GLY * simpson((a) => 1 / rate2(a), 0, 1);

/**
 * How far anything leaving now can ever get: the light it sends out comes closer and closer to
 * this, and never passes it. In billions of light years, measured now. With u = 1/a, so the
 * integral to forever is over a finite range.
 */
export const EVENT_HORIZON_GLY = HUBBLE_GLY * simpson((u) => 1 / Math.sqrt(RADIATION * u ** 4 + MATTER * u ** 3 + LAMBDA), 0, 1);

/** The share of what can be seen that can ever be reached, by volume: about one in twenty. */
export const REACHABLE_SHARE = (EVENT_HORIZON_GLY / PARTICLE_HORIZON_GLY) ** 3;

/** The two distances as the view says them: "16.6 billion light years". */
export const REACHABLE_WORDS = `${EVENT_HORIZON_GLY.toFixed(1)} billion light years`;
export const SEEN_WORDS = `${PARTICLE_HORIZON_GLY.toFixed(1)} billion light years`;

/** Light leaving now: its distance in billions of light years against billions of years, worked out once. */
let sphere: { gyr: Float64Array; gly: Float64Array } | null = null;

function sphereTable(): { gyr: Float64Array; gly: Float64Array } {
  if (sphere) return sphere;
  // Stepped in the log of the scale factor, so the long slow end is as well resolved as the start.
  const step = 2e-3;
  const gyr: number[] = [0];
  const gly: number[] = [0];
  let x = 0;
  let t = 0;
  let chi = 0;
  while (t < 400) {
    const a = Math.exp(x + step / 2);
    const e = rate2(a) / (a * a);
    t += (HUBBLE_GYR * step) / e;
    chi += (HUBBLE_GLY * step) / (a * e);
    x += step;
    gyr.push(t);
    gly.push(chi);
  }
  sphere = { gyr: Float64Array.from(gyr), gly: Float64Array.from(gly) };
  return sphere;
}

/** How far light leaving now has got after `gyr` billion years, in billions of light years, as the map is now. */
export function sphereRadiusGly(gyr: number): number {
  if (!(gyr > 0)) return 0;
  const { gyr: ts, gly } = sphereTable();
  const last = ts.length - 1;
  if (gyr >= (ts[last] as number)) return gly[last] as number;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((ts[mid] as number) <= gyr) lo = mid;
    else hi = mid;
  }
  const t0 = ts[lo] as number;
  const t1 = ts[hi] as number;
  return (gly[lo] as number) + ((gly[hi] as number) - (gly[lo] as number)) * ((gyr - t0) / (t1 - t0));
}

// ----------------------------------------------------------------------------- the pacing

/**
 * The three steps back, each eased in and out, with a while between to look: to the neighbours,
 * to the web, to everything. In seconds from the edge opening.
 */
const MOVES: ReadonlyArray<readonly [number, number]> = [
  [0.5, 6.5],
  [8.5, 15],
  [17, 24.5],
];

/** When the light sets out, as the last step settles, and how fast its billions of years go by. */
export const SPHERE_FROM = 23.5;
export const GYR_PER_SECOND = 7;

/** When the light has all but stopped, at 99% of the furthest it can go: the moment the edge is reached. */
export const EDGE_REACHED = SPHERE_FROM + gyrToReach(0.99) / GYR_PER_SECOND;
/** The whole of it: once the light has stopped and been named, it holds. */
export const EDGE_SECONDS = EDGE_REACHED + 3;
/** Coming back in, much quicker than going out; and under reduced motion, a dissolve each way. */
export const EDGE_BACK_SECONDS = 5;
export const EDGE_DISSOLVE_SECONDS = 2;

function gyrToReach(share: number): number {
  const { gyr, gly } = sphereTable();
  const goal = share * EVENT_HORIZON_GLY;
  for (let i = 0; i < gly.length; i++) if ((gly[i] as number) >= goal) return gyr[i] as number;
  return gyr[gyr.length - 1] as number;
}

/**
 * The edge's own clock, in seconds of its going out: forward while it is open, back down to
 * nothing quickly once it is not. Under reduced motion it dissolves each way over two seconds,
 * and the clock only says how far.
 */
export function stepEdge(t: number, open: boolean, dt: number, reducedMotion: boolean): number {
  const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const rate = reducedMotion ? EDGE_SECONDS / EDGE_DISSOLVE_SECONDS : open ? 1 : EDGE_SECONDS / EDGE_BACK_SECONDS;
  return clamp(t + (open ? 1 : -1) * step * rate, 0, EDGE_SECONDS);
}

/** Your galaxy's disc radius, in millions of light years: the galaxy view's unit. */
export const DISC_MLY = 0.05;
/** Andromeda, the furthest thing the neighbours' step has to show, and how far each step back looks. */
const NEIGHBOURS_MLY = 2.9;
const WEB_MLY = 330;
/** What can be seen, with a margin round it. */
const EVERYTHING_MLY = PARTICLE_HORIZON_GLY * 1000 * 1.1;

/** The radius the steps back fit into the screen: the galaxy view's own camera's, near enough. */
export function fitRadius(width: number, height: number): number {
  return Math.max(40, Math.min(width, height) / 2 - (Math.min(width, height) * 0.04 + 8));
}

/** How far back each step goes, in decades of zoom past the galaxy fitting the screen. */
export interface EdgeFraming {
  neighbours: number;
  web: number;
  everything: number;
}

export function edgeFraming(width: number, height: number, galaxyScale: number): EdgeFraming {
  const atGalaxy = Math.max(1e-6, galaxyScale) / DISC_MLY;
  const fit = fitRadius(width, height);
  const decades = (mly: number): number => Math.max(0, Math.log10((atGalaxy * mly) / fit));
  return { neighbours: decades(NEIGHBOURS_MLY), web: decades(WEB_MLY), everything: decades(EVERYTHING_MLY) };
}

/** How far stepped back the view is at `t`, in decades of zoom: 0 for the galaxy, and `everything` at the end. */
export function edgeZoom(t: number, framing: EdgeFraming): number {
  const stops = [framing.neighbours, framing.web, framing.everything];
  let s = 0;
  let from = 0;
  for (const [i, [a, b]] of MOVES.entries()) {
    const to = stops[i] as number;
    s += (to - from) * smoother((t - a) / (b - a));
    from = to;
  }
  return s;
}

/**
 * How much smaller than it fits the screen the galaxy is drawn at `t`: what the galaxy view is
 * told as `away`. Under reduced motion it does not shrink; it dissolves, by `edgeFade`.
 */
export function edgeAway(t: number, width: number, height: number, galaxyScale: number, reducedMotion: boolean): number {
  if (reducedMotion || t <= 0) return 1;
  return 10 ** -edgeZoom(t, edgeFraming(width, height, galaxyScale));
}

/** How much of the galaxy view is left as the edge dissolves in under reduced motion; 1 otherwise. */
export function edgeFade(t: number, reducedMotion: boolean): number {
  return reducedMotion ? 1 - smooth(t / EDGE_SECONDS) : 1;
}

// ----------------------------------------------------------------------------- what is out there

/**
 * The scales the points are made at: each a ball round us, in millions of light years, drawn
 * while the view is stepped back about that far. The neighbours, the web, two between, and
 * everything that can be seen.
 */
const LEVELS = [5, 520, 2000, 8000, PARTICLE_HORIZON_GLY * 1000] as const;
/** Each scale's share of the points made up, past the neighbours' few. */
const SHARES = [0, 0.33, 0.17, 0.17, 0.33] as const;
/** The Local Group's own volume, which the web keeps out of: the neighbours draw it. */
const LOCAL_MLY = 6;
/** Dwarfs too faint to have been found yet, made up where the found ones are. */
const FAINT_DWARFS = 45;

export interface EdgePopulation {
  /** Per point: where it is, in millions of light years in your galaxy's frame, and its scale. */
  point: Float32Array;
  /** Per point: brightness, size, colour from warm to cool, and nothing. */
  look: Float32Array;
  count: number;
  /** How many of each scale. */
  counts: number[];
}

/** How many points to make up for a screen: as many as fill it at every scale, fewer on a phone. */
export function edgePopulationSize(width: number, height: number): number {
  return Math.round(clamp((Math.max(1, width) * Math.max(1, height)) / 68, 7000, 16000));
}

/** Where a direction in galactic longitude and latitude (degrees) points, in your galaxy's frame. */
function galactic(l: number, b: number, d: number): [number, number, number] {
  const lr = (l * Math.PI) / 180;
  const br = (b * Math.PI) / 180;
  return [d * Math.cos(br) * Math.cos(lr), d * Math.cos(br) * Math.sin(lr), d * Math.sin(br)];
}

/**
 * The Local Group's dwarfs, round the Milky Way and Andromeda, and a few loose ones: distance in
 * millions of light years, and where they are in the sky.
 */
const DWARFS: ReadonlyArray<readonly [number, number, number]> = [
  // The Milky Way's: Sagittarius, the Clouds' neighbours, Sculptor, Draco, Ursa Minor, Carina,
  // Sextans, Fornax, Leo I and II.
  [0.07, 5.6, -14.2],
  [0.086, 287.5, 83.2],
  [0.26, 86.4, 34.7],
  [0.21, 104.9, 44.8],
  [0.33, 260.1, -22.2],
  [0.29, 243.5, 42.3],
  [0.46, 237.1, -65.7],
  [0.82, 226, 49.1],
  [0.69, 220.2, 67.2],
  // Andromeda's: M32, M110, NGC 147 and 185, and some of its fainter ones.
  [2.49, 121.2, -22],
  [2.69, 120.7, -21.1],
  [2.53, 119.8, -14.3],
  [2.04, 120.8, -14.5],
  [2.4, 123.8, -19.2],
  [2.5, 118.2, -24.8],
  [2.6, 124.5, -25.1],
  // Loose in the group: NGC 6822, IC 1613, WLM, Leo A, Pegasus, Phoenix, Tucana, Aquarius,
  // Sextans A and B, NGC 3109.
  [1.63, 25.3, -18.4],
  [2.38, 129.7, -60.6],
  [3.04, 75.9, -73.6],
  [2.6, 196.9, 52.4],
  [3.0, 94.8, -43.6],
  [1.44, 272.2, -68.9],
  [2.87, 322.9, -47.4],
  [3.2, 34, -31.3],
  [4.6, 246.2, 39.9],
  [4.4, 233.2, 43.8],
  [4.3, 262.1, 23.1],
];

/** The neighbours big enough to see as galaxies: where, how big (Mly), how round, which way, their colour. */
interface Neighbour {
  at: [number, number, number];
  radius: number;
  round: number;
  turn: number;
  colour: number;
}

const NEIGHBOURS: readonly Neighbour[] = [
  // Andromeda: larger than ours, seen nearly edge on; Triangulum, smaller and bluer, more open.
  { at: galactic(121.2, -21.6, 2.54), radius: 0.11, round: 0.32, turn: 0.66, colour: 0xffe9cf },
  { at: galactic(133.6, -31.3, 2.73), radius: 0.03, round: 0.6, turn: -0.4, colour: 0xd8e2ff },
  // The Large and Small Magellanic Clouds: ragged, and close.
  { at: galactic(280.5, -32.9, 0.163), radius: 0.007, round: 0.7, turn: 0.3, colour: 0xe2e6ff },
  { at: galactic(302.8, -44.3, 0.2), radius: 0.0035, round: 0.55, turn: -0.9, colour: 0xe6e8ff },
];

/** A fixed pseudo-random sequence from a seed, so a population is the same every time it is made. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The points: the Local Group's dwarfs, then the web, then the larger scales, each a ball round
 * us that the view draws while it is stepped back about that far. Pure: the same for a count.
 */
export function edgePopulationOf(count: number, seed = 1): EdgePopulation {
  const rand = seeded(seed);
  const gauss = (): number => {
    const u = Math.max(1e-9, rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const inBall = (radius: number): [number, number, number] => {
    for (;;) {
      const p: [number, number, number] = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1];
      if (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] <= 1) return [p[0] * radius, p[1] * radius, p[2] * radius];
    }
  };
  const points: number[] = [];
  const looks: number[] = [];
  const counts = [0, 0, 0, 0, 0];
  const add = (p: readonly number[], level: number, bright: number, size: number): void => {
    points.push(p[0] as number, p[1] as number, p[2] as number, level);
    looks.push(clamp(bright, 0, 1), size, rand(), 0);
    counts[level] = (counts[level] as number) + 1;
  };

  for (const [d, l, b] of DWARFS) add(galactic(l, b, d), 0, 0.3 + 0.4 * rand(), 0.85);
  // And the faint ones not yet found, as many again: most round the two large galaxies.
  const andromeda = (NEIGHBOURS[0] as Neighbour).at;
  for (let i = 0; i < FAINT_DWARFS; i++) {
    const round: readonly number[] | null = i % 5 < 2 ? [0, 0, 0] : i % 5 < 4 ? andromeda : null;
    const d = round ? 0.06 + 0.8 * rand() ** 1.6 : 1 + 3.5 * rand();
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const [ox, oy, oz] = round ?? [0, 0, 0];
    add([(ox ?? 0) + r * Math.cos(a) * d, (oy ?? 0) + r * Math.sin(a) * d, (oz ?? 0) + u * d], 0, 0.15 + 0.3 * rand(), 0.75);
  }
  const rest = Math.max(0, count - DWARFS.length - FAINT_DWARFS);

  // The web: knots of galaxies where filaments meet, the filaments between them, and a few in the
  // voids. Virgo is 54 million light years off, and the Local Group lies on a filament through it.
  const webCount = Math.round(rest * SHARES[1]);
  const radius = LEVELS[1];
  const virgo = VIRGO;
  const nodes: Array<{ p: [number, number, number]; rich: number }> = [
    { p: virgo, rich: 0.9 },
    { p: [-virgo[0] * 1.2 + 14, -virgo[1] * 1.2 - 9, -virgo[2] * 1.2 + 6], rich: 0.35 },
  ];
  for (let tries = 0; nodes.length < 96 && tries < 20000; tries++) {
    const p = inBall(radius * 0.97);
    if (Math.hypot(...p) < 40) continue;
    if (nodes.some((node) => Math.hypot(node.p[0] - p[0], node.p[1] - p[1], node.p[2] - p[2]) < 82)) continue;
    nodes.push({ p, rich: 0.15 + 0.85 * rand() ** 2 });
  }
  const edges: Array<[number, number]> = [[0, 1]];
  for (const [i, node] of nodes.entries()) {
    const near = nodes
      .map((other, j) => ({ j, d: Math.hypot(other.p[0] - node.p[0], other.p[1] - node.p[1], other.p[2] - node.p[2]) }))
      .filter((other) => other.j !== i && other.d < 190)
      .sort((x, y) => x.d - y.d)
      .slice(0, 3);
    for (const other of near) {
      const [a, b] = i < other.j ? [i, other.j] : [other.j, i];
      if (!edges.some(([x, y]) => x === a && y === b)) edges.push([a, b]);
    }
  }
  const lengths = edges.map(([a, b]) => {
    const p = (nodes[a] as { p: number[] }).p;
    const q = (nodes[b] as { p: number[] }).p;
    return Math.hypot((p[0] as number) - (q[0] as number), (p[1] as number) - (q[1] as number), (p[2] as number) - (q[2] as number));
  });
  const totalLength = lengths.reduce((sum, length) => sum + length, 0) || 1;
  const totalRich = nodes.reduce((sum, node) => sum + node.rich, 0) || 1;
  const clear = (p: readonly number[]): boolean => Math.hypot(p[0] as number, p[1] as number, p[2] as number) > LOCAL_MLY;
  const inKnots = Math.round(webCount * 0.32);
  const inVoids = Math.round(webCount * 0.08);
  const onFilaments = webCount - inKnots - inVoids;
  for (let i = 0; i < inKnots; i++) {
    // A knot as rich as its node, galaxies crowded to its middle.
    let pick = rand() * totalRich;
    let node = nodes[0] as { p: [number, number, number]; rich: number };
    for (const each of nodes) {
      pick -= each.rich;
      node = each;
      if (pick <= 0) break;
    }
    const spread = 2.5 + 5 * node.rich;
    const p = [node.p[0] + gauss() * spread, node.p[1] + gauss() * spread, node.p[2] + gauss() * spread];
    if (clear(p)) add(p, 1, 0.35 + 0.65 * rand(), 1);
    else i--;
  }
  for (let i = 0; i < onFilaments; i++) {
    let pick = rand() * totalLength;
    let edge = 0;
    for (const [j, length] of lengths.entries()) {
      pick -= length;
      edge = j;
      if (pick <= 0) break;
    }
    const [a, b] = edges[edge] as [number, number];
    const p0 = (nodes[a] as { p: number[] }).p;
    const p1 = (nodes[b] as { p: number[] }).p;
    const t = rand();
    // Thin, and thinnest where it leaves a knot.
    const spread = 2.2 + 3.2 * Math.sin(Math.PI * t);
    const p = [0, 1, 2].map((k) => (p0[k] as number) + ((p1[k] as number) - (p0[k] as number)) * t + gauss() * spread);
    if (clear(p) && Math.hypot(...p) < radius * 1.02) add(p, 1, 0.2 + 0.6 * rand(), 0.9);
    else i--;
  }
  for (let i = 0; i < inVoids; i++) {
    const p = inBall(radius);
    if (clear(p)) add(p, 1, 0.1 + 0.3 * rand(), 0.8);
    else i--;
  }

  // Further out, each point many galaxies: grainy at two billion light years, then even.
  for (const level of [2, 3, 4] as const) {
    const n = level === 4 ? rest - webCount - Math.round(rest * SHARES[2]) - Math.round(rest * SHARES[3]) : Math.round(rest * SHARES[level]);
    const clump = level === 2 ? 5 : level === 3 ? 2 : 1;
    const spread = level === 2 ? 30 : 110;
    let centre = inBall(LEVELS[level]);
    for (let i = 0; i < n; i++) {
      if (i % clump === 0) centre = inBall(LEVELS[level]);
      const p = clump === 1 ? centre : [centre[0] + gauss() * spread, centre[1] + gauss() * spread, centre[2] + gauss() * spread];
      add(p, level, 0.2 + 0.8 * rand() ** 1.5, 1);
    }
  }

  return {
    point: Float32Array.from(points),
    look: Float32Array.from(looks),
    count: points.length / 4,
    counts,
  };
}

// ----------------------------------------------------------------------------- drawing it

const POINTS_VERTEX = `#version 300 es
precision highp float;

in vec2 aPosition;
/** Where it is, in millions of light years in your galaxy's frame, and which scale it belongs to. */
in vec4 aPoint;
/** Brightness, size, colour from warm to cool. */
in vec4 aLook;

out vec3 vColour;
out vec2 vCorner;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;

uniform vec2 uCentre;
/** Pixels to a million light years. */
uniform float uPx;
/** The galaxy view's tilt and turn on screen: cos and sin of its angle, its squash, and how far that tips the plane. */
uniform vec4 uView;
/** The slow turn about the screen's upright: its cos and sin. */
uniform vec2 uTurn;
/** How much of each scale to draw, and how bright each point of it. */
uniform vec4 uWeights;
uniform float uWeightLast;
uniform vec4 uGains;
uniform float uGainLast;
/** How far the light leaving now has got, in millions of light years, and how much to show it. */
uniform vec2 uReach;
uniform vec3 uLifeColour;
uniform float uAlpha;

void main() {
  float level = aPoint.w;
  float w = level < 0.5 ? uWeights.x : level < 1.5 ? uWeights.y : level < 2.5 ? uWeights.z : level < 3.5 ? uWeights.w : uWeightLast;
  float g = level < 0.5 ? uGains.x : level < 1.5 ? uGains.y : level < 2.5 ? uGains.z : level < 3.5 ? uGains.w : uGainLast;

  // Seen as the galaxy view sees your galaxy's plane, then turned slowly about the upright.
  vec3 p = aPoint.xyz;
  float vx = p.x;
  float vy = p.y * uView.z - p.z * uView.w;
  float vz = p.y * uView.w + p.z * uView.z;
  vec2 s = vec2(uView.x * vx - uView.y * vy, uView.y * vx + uView.x * vy);
  vec2 at = uCentre + vec2(s.x * uTurn.x + vz * uTurn.y, s.y) * uPx;

  // Reached by the light, if it is inside the sphere: in three dimensions, whatever it looks like.
  float reached = step(length(p), uReach.x) * uReach.y;
  vec3 colour = mix(vec3(1.0, 0.88, 0.74), vec3(0.84, 0.89, 1.0), aLook.z);
  colour = mix(colour, uLifeColour, 0.85 * reached);

  float dpr = max(0.5, uResolution.x * uProjectionMatrix[0][0] * 0.5);
  float radius = (0.55 + 1.0 * pow(aLook.x, 0.8)) * aLook.y;
  float least = 0.75 / dpr;
  float kept = radius < least ? (radius / least) * (radius / least) : 1.0;
  radius = max(radius, least);
  float light = (0.12 + 0.88 * aLook.x) * w * g * kept * uAlpha * (1.0 + 0.5 * reached);
  if (light < 0.003) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColour = vec3(0.0);
    vCorner = vec2(0.0);
    return;
  }
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(at + aPosition * radius * 2.2, 1.0)).xy, 0.0, 1.0);
  vColour = colour * light;
  vCorner = aPosition;
}
`;

const POINTS_FRAGMENT = `#version 300 es
precision mediump float;

in vec3 vColour;
in vec2 vCorner;
out vec4 finalColor;

void main() {
  float d2 = dot(vCorner, vCorner);
  if (d2 > 1.0) discard;
  finalColor = vec4(vColour * exp(-d2 * 4.5), 0.0);
}
`;

export interface EdgeViewFrame {
  /** The edge's clock, from `stepEdge`. */
  t: number;
  centreX: number;
  centreY: number;
  width: number;
  height: number;
  /** The galaxy view's camera, fitted to the screen: `galaxyCamera(width, height, squash)`. */
  camera: { scale: number; squash: number; angle: number };
  dt: number;
  reducedMotion: boolean;
}

export interface EdgeViewLayer {
  /** Behind the body: everything out there. */
  back: Container;
  /** In front: the two distances, named. */
  front: Container;
  frame(f: EdgeViewFrame): void;
  destroy(): void;
}

/**
 * What the view says, each with how far it is: the two large neighbours as the first step back
 * settles, the nearest great cluster at the web, and then the two horizons.
 */
export const EDGE_WORDS = {
  andromeda: { name: 'Andromeda', detail: '2.5 MILLION LIGHT YEARS' },
  triangulum: { name: 'Triangulum', detail: '2.7 MILLION LIGHT YEARS' },
  virgo: { name: 'The Virgo Cluster', detail: '54 MILLION LIGHT YEARS' },
  reached: { name: 'Everything that can ever be reached', detail: REACHABLE_WORDS.toUpperCase() },
  seen: { name: 'Everything that can be seen', detail: SEEN_WORDS.toUpperCase() },
} as const;

/** Where Virgo is: the middle of its knot in the web. */
const VIRGO = galactic(283.8, 74.5, 54);

const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** The light's colour: life's, as on your stars. And the warm glow of the beginning, at the edge of what can be seen. */
const BEGINNING = 0xffb27a;
/** Your galaxy as one point among the rest: its own warm light, and life's. */
const HOME = 0xdfe8a8;

/** How far out a shell's texture reaches, past the shell itself: room for the glow round its rim. */
const SHELL_ROOM = 1.12;

/**
 * A sphere of light seen from outside: a shell, brightest where it is seen edge on, a glow round
 * it, and a faint fill. White, for tinting. The shell's radius is 1/`SHELL_ROOM` of the texture's.
 */
function makeShell(size: number, shell: number, fill: number, halo: number): Texture {
  const canvas = DOMAdapter.get().createCanvas(size, size);
  const ctx = canvas.getContext?.('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return Texture.WHITE;
  const image = ctx.createImageData(size, size);
  const inner = 1 - shell;
  const peak = Math.sqrt(1 - inner * inner);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2 * SHELL_ROOM;
      // The path through a shell, seen in projection: brightest at its rim, softened a little.
      const path = r < 1 ? Math.sqrt(1 - r * r) - (r < inner ? Math.sqrt(inner * inner - r * r) : 0) : 0;
      const body = r < 1 ? Math.sqrt(1 - r * r) : 0;
      const soft = 1 - smoothstep(0.99, 1.004, r);
      const glow = halo * Math.exp(-(((r - 1) / (r > 1 ? 0.045 : 0.09)) ** 2));
      const a = Math.min(1, ((path / peak) * (1 - fill) + body * fill) * soft + glow);
      const at = (y * size + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas as HTMLCanvasElement);
}

/** A galaxy far off: a bright middle and a disc fading out from it. White, for tinting and squashing. */
function makeGalaxy(size: number): Texture {
  const canvas = DOMAdapter.get().createCanvas(size, size);
  const ctx = canvas.getContext?.('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return Texture.WHITE;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const a = (Math.exp(-((r / 0.08) ** 2)) * 0.75 + 0.55 * Math.exp(-r / 0.42)) * (1 - smoothstep(0.6, 1, r));
      const at = (y * size + x) * 4;
      image.data[at] = 255;
      image.data[at + 1] = 255;
      image.data[at + 2] = 255;
      image.data[at + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return Texture.from(canvas as HTMLCanvasElement);
}

interface Points {
  mesh: Mesh<Geometry, Shader>;
  geometry: Geometry;
  shader: Shader;
  uniforms: Record<string, unknown>;
  population: EdgePopulation;
}

interface Label {
  name: Text;
  detail: Text;
}

/** How bright a point is meant to be among this many to a square pixel: thinner, brighter. */
const DENSITY = 0.004;
/** One turn of everything about the upright, while it is watched: ten minutes. */
const TURN_SECONDS = 600;

export function createEdgeView(textures: { dot: Texture }): EdgeViewLayer {
  const back = new Container();
  const front = new Container();
  back.visible = front.visible = false;

  let points: Points | null = null;
  let sprites: {
    home: Sprite;
    homeGlow: Sprite;
    neighbours: Sprite[];
    sphere: Sprite;
    edge: Sprite;
    haze: Sprite;
    shell: Texture;
    rim: Texture;
    fog: Texture;
    galaxy: Texture;
  } | null = null;
  let labels: { andromeda: Label; triangulum: Label; virgo: Label; reached: Label; seen: Label } | null = null;
  /** The furthest the clock has gone this time, and the turn so far. */
  let peak = 0;
  let last = 0;
  let turn = 0;

  function build(count: number): void {
    dropPoints();
    const population = edgePopulationOf(count);
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), format: 'float32x2' },
        aPoint: { buffer: population.point, format: 'float32x4', instance: true },
        aLook: { buffer: population.look, format: 'float32x4', instance: true },
      },
      indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
      instanceCount: population.count,
    });
    const group = new UniformGroup({
      uCentre: { value: new Float32Array(2), type: 'vec2<f32>' },
      uPx: { value: 1, type: 'f32' },
      uView: { value: new Float32Array([1, 0, 1, 0]), type: 'vec4<f32>' },
      uTurn: { value: new Float32Array([1, 0]), type: 'vec2<f32>' },
      uWeights: { value: new Float32Array(4), type: 'vec4<f32>' },
      uWeightLast: { value: 0, type: 'f32' },
      uGains: { value: new Float32Array(4), type: 'vec4<f32>' },
      uGainLast: { value: 0, type: 'f32' },
      uReach: { value: new Float32Array(2), type: 'vec2<f32>' },
      uLifeColour: { value: new Float32Array(rgb(LIFE_GLOW)), type: 'vec3<f32>' },
      uAlpha: { value: 0, type: 'f32' },
    } as ConstructorParameters<typeof UniformGroup>[0]);
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: POINTS_VERTEX, fragment: POINTS_FRAGMENT, name: 'edge-points' }),
      resources: { edgePoints: group },
    });
    const mesh = new Mesh<Geometry, Shader>({ geometry, shader });
    mesh.blendMode = 'add';
    back.addChildAt(mesh, 0);
    points = { mesh, geometry, shader, uniforms: group.uniforms as Record<string, unknown>, population };
  }

  function dropPoints(): void {
    if (!points) return;
    back.removeChild(points.mesh);
    points.mesh.destroy();
    points.shader.destroy();
    points.geometry.destroy(true);
    points = null;
  }

  function buildSprites(): void {
    const shell = makeShell(512, 0.045, 0.05, 0.4);
    const rim = makeShell(512, 0.02, 0.0, 0.16);
    const fog = makeShell(256, 1, 1, 0);
    const galaxy = makeGalaxy(128);
    const make = (texture: Texture): Sprite => {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.blendMode = 'add';
      sprite.visible = false;
      return sprite;
    };
    const neighbours = NEIGHBOURS.map((n) => {
      const sprite = make(galaxy);
      sprite.tint = n.colour;
      return sprite;
    });
    const edge = make(rim);
    edge.tint = BEGINNING;
    const haze = make(fog);
    haze.tint = 0xfff0dc;
    const sphere = make(shell);
    sphere.tint = LIFE_GLOW;
    const homeGlow = make(textures.dot);
    homeGlow.tint = LIFE_GLOW;
    const home = make(galaxy);
    home.tint = HOME;
    back.addChildAt(haze, 0);
    back.addChild(edge, ...neighbours, sphere, homeGlow, home);
    sprites = { home, homeGlow, neighbours, sphere, edge, haze, shell, rim, fog, galaxy };
  }

  function buildLabels(): void {
    const resolution = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2);
    const make = (words: { name: string; detail: string }, detailColour: number): Label => {
      const name = new Text({
        text: words.name,
        style: { fontFamily: SANS, fontSize: 11, fill: 0xd4dcf4, letterSpacing: 0.4, dropShadow: { color: 0x02030a, alpha: 0.9, blur: 4, distance: 0, angle: 0 } },
        resolution,
      });
      const detail = new Text({
        text: words.detail,
        style: { fontFamily: SANS, fontSize: 8.5, fill: detailColour, letterSpacing: 1.4, dropShadow: { color: 0x02030a, alpha: 0.9, blur: 4, distance: 0, angle: 0 } },
        resolution,
      });
      for (const text of [name, detail]) {
        text.anchor.set(0.5, 0.5);
        text.alpha = 0;
        text.visible = false;
        front.addChild(text);
      }
      return { name, detail };
    };
    const grey = 0x9aa6c8;
    labels = {
      andromeda: make(EDGE_WORDS.andromeda, grey),
      triangulum: make(EDGE_WORDS.triangulum, grey),
      virgo: make(EDGE_WORDS.virgo, grey),
      reached: make(EDGE_WORDS.reached, 0xb9c79a),
      seen: make(EDGE_WORDS.seen, 0xc9b49e),
    };
  }

  /**
   * A label's two lines, the name's middle at y and the detail under it: centred at x, or beside
   * a point there, on whichever side has room.
   */
  function placeLabel(label: Label, x: number, y: number, alpha: number, beside = false, width = 0): void {
    for (const text of [label.name, label.detail]) {
      text.alpha = 0.85 * alpha;
      text.visible = text.alpha > 0.002;
    }
    if (!beside) {
      label.name.anchor.set(0.5, 0.5);
      label.detail.anchor.set(0.5, 0.5);
      label.name.position.set(x, y);
      label.detail.position.set(x, y + 12.5);
      return;
    }
    const wide = Math.max(label.name.text.length * 6.8, label.detail.text.length * 7.2);
    const right = x + 12 + wide < width - 8;
    for (const text of [label.name, label.detail]) text.anchor.set(right ? 0 : 1, 0.5);
    label.name.position.set(x + (right ? 12 : -12), y - 6);
    label.detail.position.set(x + (right ? 12 : -12), y + 6.5);
  }

  function hide(): void {
    back.visible = front.visible = false;
  }

  return {
    back,
    front,

    frame(f: EdgeViewFrame): void {
      const t = clamp(Number.isFinite(f.t) ? f.t : 0, 0, EDGE_SECONDS);
      if (t <= 0) {
        peak = 0;
        last = 0;
        turn = 0;
        if (points && Math.abs(edgePopulationSize(f.width, f.height) / points.population.count - 1) > 0.3) dropPoints();
        hide();
        return;
      }
      if (!points) build(edgePopulationSize(f.width, f.height));
      if (!sprites) buildSprites();
      if (!labels) buildLabels();
      if (!points || !sprites || !labels) return;
      back.visible = front.visible = true;

      // Going out, or coming back in: coming back, the light and its words go at once, where they are.
      const opening = t >= last - 1e-9;
      if (opening) peak = t;
      last = t;
      const leaving = opening ? 1 : smoothstep(peak - 6, peak, t);

      const framing = edgeFraming(f.width, f.height, f.camera.scale);
      const s = f.reducedMotion ? framing.everything : edgeZoom(t, framing);
      const px = (f.camera.scale / DISC_MLY) * 10 ** -s;
      const fit = fitRadius(f.width, f.height);
      const framed = fit / px;
      const alpha = f.reducedMotion ? smooth(t / EDGE_SECONDS) : 1;

      // The slow turn, once your galaxy is too small to see turn with it.
      const turning = f.reducedMotion ? 0 : smoothstep(framing.neighbours + 0.6, framing.web, s);
      if (opening && !f.reducedMotion) turn += (f.dt * turning * Math.PI * 2) / TURN_SECONDS;
      const cosA = Math.cos(f.camera.angle);
      const sinA = Math.sin(f.camera.angle);
      const squash = f.camera.squash;
      const rise = Math.sqrt(Math.max(0, 1 - squash * squash));
      const project = (p: readonly number[]): [number, number] => {
        const vx = p[0] as number;
        const vy = (p[1] as number) * squash - (p[2] as number) * rise;
        const vz = (p[1] as number) * rise + (p[2] as number) * squash;
        const sx = cosA * vx - sinA * vy;
        const sy = sinA * vx + cosA * vy;
        return [f.centreX + (sx * Math.cos(turn) + vz * Math.sin(turn)) * px, f.centreY + sy * px];
      };

      // Each scale while the view is stepped back about that far: in as the screen reaches it,
      // and out once it has shrunk to a small ball in the middle. Each point as bright as there
      // are few of them on the screen, so the sky is as full at every scale.
      const counts = points.population.counts;
      const weights = LEVELS.map((radius, level) => {
        const u = framed / radius;
        if (level === 0) return smoothstep(6, 30, radius * px);
        // Gone soon after it is all on the screen: past that it would be a bright knot in the
        // middle of a sky that is the same everywhere.
        const into = level === 1 ? 1 : smoothstep(0.25, 0.6, u);
        const out = level === LEVELS.length - 1 ? 1 : 1 - smoothstep(1, 1.8, u);
        return into * out * Math.min(1, 1 / (u * u));
      });
      const gains = LEVELS.map((radius, level) => {
        // Points to a square pixel where it is drawn: over the whole screen while the ball is
        // larger, and inside the ball once it is smaller; the same either way.
        const u = framed / radius;
        const density = Math.max(1, counts[level] as number) * (u * u) / (Math.PI * fit * fit);
        return level === 0 ? 1.15 : clamp(Math.sqrt(DENSITY / Math.max(1e-9, density)), 0.35, 1.25);
      });

      // The light leaving now: out from the middle once the last step back settles.
      const lightT = opening ? t : peak;
      const gyr = f.reducedMotion ? Infinity : Math.max(0, lightT - SPHERE_FROM) * GYR_PER_SECOND;
      const reach = f.reducedMotion ? EVENT_HORIZON_GLY : sphereRadiusGly(gyr);
      const sphereLevel = (f.reducedMotion ? 1 : smooth((lightT - SPHERE_FROM) / 0.8)) * leaving * alpha;

      const u = points.uniforms;
      (u.uCentre as Float32Array).set([f.centreX, f.centreY]);
      u.uPx = px;
      (u.uView as Float32Array).set([cosA, sinA, squash, rise]);
      (u.uTurn as Float32Array).set([Math.cos(turn), Math.sin(turn)]);
      (u.uWeights as Float32Array).set(weights.slice(0, 4));
      u.uWeightLast = weights[4] as number;
      (u.uGains as Float32Array).set(gains.slice(0, 4));
      u.uGainLast = gains[4] as number;
      (u.uReach as Float32Array).set([reach * 1000, sphereLevel]);
      u.uAlpha = alpha;

      // Your galaxy, once the galaxy view has let it go: one warm point, alive.
      const disc = f.camera.scale * 10 ** -s;
      const { home, homeGlow, neighbours, sphere: ball, edge } = sprites;
      const handed = f.reducedMotion ? alpha : 1 - smoothstep(3, 26, disc);
      const homeR = Math.max(1.4, disc * 1.1);
      home.visible = homeGlow.visible = handed > 0.002;
      home.position.set(f.centreX, f.centreY);
      home.rotation = f.camera.angle;
      // Its disc while it is a disc; round once it is a point.
      const round = squash + (1 - squash) * (1 - smoothstep(2, 6, homeR));
      home.scale.set((homeR * 2) / sprites.galaxy.width, (homeR * 2 * round) / sprites.galaxy.height);
      home.alpha = handed * 0.5;
      homeGlow.position.set(f.centreX, f.centreY);
      homeGlow.scale.set((Math.max(5, homeR * 3) * 2) / textures.dot.width);
      homeGlow.alpha = handed * 0.22;

      // The neighbours, as they come into view and until the Local Group is a point.
      const local = f.reducedMotion ? 0 : (weights[0] as number);
      for (const [i, n] of NEIGHBOURS.entries()) {
        const sprite = neighbours[i] as Sprite;
        const r = n.radius * px;
        const [x, y] = project(n.at);
        sprite.visible = local > 0.002 && r > 0.5;
        if (!sprite.visible) continue;
        sprite.position.set(x, y);
        sprite.rotation = f.camera.angle + n.turn;
        sprite.scale.set((r * 2.6) / sprites.galaxy.width, (r * 2.6 * n.round) / sprites.galaxy.height);
        sprite.alpha = local * smoothstep(0.5, 2.5, r);
      }

      // What can be seen, to its edge: the light left over from the beginning, faint and warm.
      // How far into view everything is: as its points come in, without their brightness's share.
      const everything = smoothstep(0.25, 0.6, framed / LEVELS[4]);
      const seenR = PARTICLE_HORIZON_GLY * 1000 * px;
      edge.visible = everything * alpha > 0.002;
      edge.position.set(f.centreX, f.centreY);
      edge.scale.set((seenR * 2 * SHELL_ROOM) / sprites.rim.width);
      edge.alpha = 0.26 * everything * alpha;
      // Further back, each pixel holds more galaxies than can be told apart: their light together,
      // faint, all through what can be seen.
      const { haze } = sprites;
      const hazy = (f.reducedMotion ? 1 : smoothstep(framing.everything - 0.9, framing.everything, s)) * alpha;
      haze.visible = hazy > 0.002;
      haze.position.set(f.centreX, f.centreY);
      haze.scale.set((seenR * 2 * SHELL_ROOM) / sprites.fog.width);
      haze.alpha = 0.035 * hazy;

      // Brighter while it goes out fast, settling as it slows: the space it crosses grows under it.
      const reachR = reach * 1000 * px;
      const pace = f.reducedMotion ? 0 : clamp((sphereRadiusGly(gyr + 1) - reach) / 0.9, 0, 1);
      ball.visible = sphereLevel > 0.002 && reachR > 0.5;
      ball.position.set(f.centreX, f.centreY);
      ball.scale.set((reachR * 2 * SHELL_ROOM) / sprites.shell.width);
      ball.alpha = (0.5 + 0.4 * pace) * sphereLevel;

      // The neighbours named while the view rests on them, and Virgo at the web.
      const [first, second] = [MOVES[0] as readonly [number, number], MOVES[1] as readonly [number, number]];
      const third = MOVES[2] as readonly [number, number];
      const resting = (from: number, to: number): number =>
        f.reducedMotion ? 0 : smooth((t - from + 0.8) / 1.5) * (1 - smooth((t - to + 0.2) / 1.2)) * leaving;
      const [ax, ay] = project((NEIGHBOURS[0] as Neighbour).at);
      const [tx, ty] = project((NEIGHBOURS[1] as Neighbour).at);
      // Triangulum is just past Andromeda: its name goes on the far side from it.
      placeLabel(labels.andromeda, ax, ay, resting(first[1], second[0]), true, f.width);
      placeLabel(labels.triangulum, tx, ty + (ty >= ay ? 14 : -14), resting(first[1] + 0.6, second[0]), true, f.width);
      const [vx, vy] = project(VIRGO);
      placeLabel(labels.virgo, vx, vy, resting(second[1], third[0]), true, f.width);

      // The two distances, named once each is there: what can be seen as the last step settles,
      // and what can ever be reached once the light has all but stopped.
      const lastMove = third[1];
      const seenWords = (f.reducedMotion ? alpha : smooth((t - lastMove + 1) / 2.5)) * leaving * everything;
      const reachedWords = (f.reducedMotion ? alpha : smooth((lightT - SPHERE_FROM - 6) / 2.5)) * leaving;
      placeLabel(labels.seen, f.centreX, f.centreY - seenR + 20, seenWords);
      placeLabel(labels.reached, f.centreX, f.centreY - reachR - 26, reachedWords);
    },

    destroy(): void {
      dropPoints();
      back.destroy({ children: true });
      front.destroy({ children: true });
      if (sprites) {
        for (const texture of [sprites.shell, sprites.rim, sprites.fog, sprites.galaxy]) if (texture !== Texture.WHITE) texture.destroy(true);
      }
      sprites = null;
      labels = null;
    },
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function smooth(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Eased with no jolt at either end: the steps back start and stop as softly as can be. */
function smoother(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function smoothstep(a: number, b: number, x: number): number {
  return smooth((x - a) / (b - a));
}

function rgb(c: number): [number, number, number] {
  return [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];
}
