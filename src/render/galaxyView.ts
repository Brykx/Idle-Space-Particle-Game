import {
  Container,
  Geometry,
  GlProgram,
  Mesh,
  MeshGeometry,
  Shader,
  Sprite,
  Text,
  UniformGroup,
  type Texture,
} from 'pixi.js';
import { VERTEX } from './shading';
import { GALAXY, populationOf, windingOf, type GalaxyPlace, type GalaxyShape } from '../sim/galaxy';
import type { SpreadNow } from '../sim/spread';

/**
 * The galaxy view: your sky, seen from outside it.
 *
 * Once the hole is supermassive the view can step back past the sky, and the band that has
 * crossed it since the first dust turns out to be a galaxy seen from inside. As the view steps
 * back the band's stars flow out of it into an inclined disc and the rest gather into a bulge and
 * a halo; your own stars leave their places in the sky for theirs on the arms, and once the view
 * has arrived each of their names comes up once, in the order you made them.
 *
 * Everything that moves here moves on the GPU. The stars the view makes up are one instanced
 * quad over a buffer written once: each knows its radius, its angle at time zero, its height and
 * its kind, and the vertex shader works out the rest every frame from a handful of uniforms. They
 * go round on a flat rotation curve, so the inner disc turns faster than the outer. The arms are a
 * density wave turning more slowly than the stars, so the old stars crowd into an arm as they pass
 * through it, and the young ones light as an arm passes them, blue, then gold as the blue ones burn
 * out, then gone. The light no star resolves — the disc's, the bulge's — and the dust along the arms'
 * inner edges are one more quad, which adds the one and takes away behind the other in a single
 * premultiplied pass, as the hole's disc does.
 *
 * Once life has left its world, the view shows it reaching your stars (`sim/spread.ts`). Its own
 * star is alive from First Life, and from Your Stars a front goes out from it across the arms:
 * the disc's light is warmed a little behind it, and where it is now its edge lights the arms
 * as it crosses them. Each star it has reached lights a soft gold-green, and stays. Each time the
 * view arrives the front goes out again from life's star to where it is now, and as it reaches
 * each star that star's name comes up once with the day you made it: the credits of Let time
 * pass, run the other way. A star reached while the view is watched is named as it is reached.
 *
 * Only on the WebGL renderer, like the shader bodies: create it where they exist.
 */

/** One of your stars, as the view draws it: where `galaxyOf` put it, with its name and colour. */
export interface GalaxyStar extends GalaxyPlace {
  name: string;
  /** Packed RGB: the class's colour, as in the sky. */
  colour: number;
  /**
   * Seconds since First Life when life reaches it: `spread.byId.get(id).at`. Absent before First
   * Life, and then the star is drawn as it always was.
   */
  reachedAt?: number;
  /** The day you made it, as the Sky sheet writes it ("3 Dec 2026"): said under its name as life reaches it. */
  made?: string;
  /** Its class, as the Sky sheet names it ("Red Dwarf"), said with the day. */
  className?: string;
}

/** Life's spread now, as `spreadNow(spread, seconds)` gives it: what the front is drawn from. */
export type GalaxyLife = SpreadNow;

/** The soft gold-green of a star life has reached, and of its front. */
export const LIFE_GLOW = 0xd2e59a;

export interface GalaxyViewFrame {
  centreX: number;
  centreY: number;
  width: number;
  height: number;
  /** How flattened the field's plane is on screen, 1 face-on. The galaxy rises from it as the view steps back. */
  squash: number;
  /** 0..1, how far the view has stepped back. Move it with `stepGalaxyLevel`, which paces the reveal. */
  level: number;
  /** The view's own clock, in seconds, which the galaxy turns by. */
  time: number;
  /** Seconds of wall time since the last frame. */
  dt: number;
  reducedMotion: boolean;
  /** The hole's shadow radius on screen. */
  holeRadius: number;
  /**
   * How much smaller than it fits the screen the galaxy is drawn, 1 or left out as it always is:
   * stepping back past it to the edge, it shrinks to a point among its neighbours.
   */
  away?: number;
  /** How much of it to draw, 1 or left out as it always is: under reduced motion the edge dissolves in over it. */
  fade?: number;
}

export interface GalaxyViewLayer {
  /** Behind the hole: the stars, the light and the dust, and those of yours on the far side. */
  back: Container;
  /** In front of it: those of yours on the near side, and their names. */
  front: Container;
  /** Your stars. `shape` is `galaxyOf(...).shape`, which seeds the stars made up round them. */
  setStars(stars: GalaxyStar[], shape?: GalaxyShape): void;
  /** Life's spread now, or null before First Life. Cheap: call it as often as the game refreshes. */
  setLife(life: GalaxyLife | null): void;
  frame(f: GalaxyViewFrame): void;
  destroy(): void;
}

// ----------------------------------------------------------------------------- pacing

/** Seconds the reveal takes, stepping back; coming back in, which is quicker; and under reduced motion, a dissolve. */
export const GALAXY_REVEAL_SECONDS = 12;
export const GALAXY_RETURN_SECONDS = 6;
export const GALAXY_DISSOLVE_SECONDS = 2;

/**
 * The next frame's level: towards 1 while the galaxy is open and towards 0 when it is not, at an
 * even pace. The reveal's easing is in the view, so the level itself can be linear.
 */
export function stepGalaxyLevel(level: number, open: boolean, dt: number, reducedMotion: boolean): number {
  const seconds = reducedMotion ? GALAXY_DISSOLVE_SECONDS : open ? GALAXY_REVEAL_SECONDS : GALAXY_RETURN_SECONDS;
  const step = Math.max(0, dt) / seconds;
  return open ? Math.min(1, level + step) : Math.max(0, level - step);
}

/**
 * How long the front takes to go out again from life's star, each time the view arrives: half a
 * second for each star it reaches on the way, so each name has its moment, and from six seconds
 * to forty. Eased at both ends, so it sets out slowly, among the first names, and settles.
 */
export function sweepSeconds(stars: number): number {
  return clamp(Math.max(0, stars) * 0.5, 6, 40);
}

/** Where the retold front is, `t` seconds into a sweep of `seconds` towards where it is now. */
export function sweptFront(front: number, t: number, seconds: number): number {
  return front * smooth(t / Math.max(1e-6, seconds));
}

/** How far a star is from life's own, across the disc, in disc radii: as `spreadOf` measures it. */
export function distanceInDisc(a: Pick<GalaxyPlace, 'r' | 'theta'>, b: Pick<GalaxyPlace, 'r' | 'theta'>): number {
  return Math.hypot(a.r * Math.cos(a.theta) - b.r * Math.cos(b.theta), a.r * Math.sin(a.theta) - b.r * Math.sin(b.theta));
}

/** The span of the reveal over which the sky gives way to the galaxy's own stars, in the same places. */
const SKY_OUT: readonly [number, number] = [0.02, 0.22];

/**
 * How much of the sky to draw at this level: it hands over to the view's stars as they come up
 * where its own were. Under reduced motion the two dissolve into each other over the whole level.
 */
export function skyAlphaAt(level: number, reducedMotion = false): number {
  return reducedMotion ? 1 - smooth(level) : 1 - smoothstep(SKY_OUT[0], SKY_OUT[1], level);
}

/**
 * How many stars to make up for a screen of this size, in CSS pixels: six thousand on a phone,
 * rising with the screen's area to twenty thousand on a large desktop. The screen's size stands
 * in for what the device can draw.
 */
export function populationSize(width: number, height: number): number {
  const t = clamp01((width * height - PHONE_AREA) / (DESKTOP_AREA - PHONE_AREA));
  return Math.round(FEWEST_STARS + (MOST_STARS - FEWEST_STARS) * t);
}

const FEWEST_STARS = 6000;
const MOST_STARS = 20000;
/** A phone's screen and a large desktop's, in square CSS pixels. */
const PHONE_AREA = 420 * 950;
const DESKTOP_AREA = 1440 * 900;

// ----------------------------------------------------------------------------- the reveal

/**
 * Where in the reveal each part happens, as spans of level. A star starts to flow somewhere in the
 * first half, by its own stagger, and takes half the reveal to arrive: the inner disc first, the
 * outer last, as a disc settles.
 */
const FLOW_FROM = 0.08;
const FLOW_STAGGER = 0.42;
const FLOW_SPAN = 0.5;
/** The light no star resolves, coming up as the stars gather; then the dust. */
const LIGHT: readonly [number, number] = [0.45, 0.95];
const DUST: readonly [number, number] = [0.62, 1];
/** Your stars, leaving the sky for the arms. */
const YOURS: readonly [number, number] = [0.18, 0.86];
/** When the view has arrived, and the names can begin; and how far back it has to go to begin them again. */
const ARRIVED = 0.94;
const LEFT = 0.5;

/** Stepping back to the edge: the galaxy fades as its disc shrinks below this many pixels across its radius, and is gone at this. */
const FADE_PX = 26;
const GONE_PX = 3;

/** Seconds for life to come up when it is first given, for a star to take on its gold-green, and for a glint to settle. */
const LIFE_IN = 1.5;
const LIT_EASE = 0.7;
const GLINT = 1.6;
/** How bright the front's edge is at rest, against the edge going out as it is retold. */
const REST_EDGE = 0.5;

// ----------------------------------------------------------------------------- the sky it starts from

/**
 * The sky turns by the wall clock, once in two hours, and its band runs at this angle across its
 * own frame: `TURN_SECONDS` and the band in `sky.ts`. The reveal starts from where the sky has them
 * now, so the band the player has watched all along is the one that opens into the disc.
 */
const SKY_TURN_SECONDS = 2 * 3600;
const SKY_BAND_ANGLE = -0.42;
/** The band's half-width, as a share of the screen's shorter side, and how far past the corner the sky reaches. */
const SKY_BAND_WIDTH = 0.32;
const SKY_REACH_PAST = 8;

function skyTurn(reducedMotion: boolean): number {
  return reducedMotion ? 0 : (((Date.now() / 1000) % SKY_TURN_SECONDS) / SKY_TURN_SECONDS) * Math.PI * 2;
}

/** Where `sky.ts` draws a record, turned with the sky: the same place, so the hand-over does not jump. */
function skyPlace(x: number, y: number, width: number, height: number, turn: number): { x: number; y: number } {
  const reach = (Math.hypot(width, height) / 2) * 0.97;
  const u = clamp01((x - 0.08) / 0.84);
  const v = clamp01((y - 0.08) / 0.84);
  const angle = u * Math.PI * 2 + turn;
  const r = reach * Math.sqrt(0.03 + 0.97 * v);
  return { x: width / 2 + Math.cos(angle) * r, y: height / 2 + Math.sin(angle) * r };
}

// ----------------------------------------------------------------------------- the camera

/**
 * The steepest the view rises to: face-on shows the arms best, a little tilt shows it is a disc.
 * And the least: any more inclined and the arms close up.
 */
const STEEPEST = 0.82;
const SHALLOWEST = 0.5;
/** How far out the disc is drawn to fit the screen: past this its light is a few percent of the middle's. */
const DISC_EDGE = 0.95;

export interface GalaxyCamera {
  /** How flattened the disc is on screen: 1 face-on. */
  squash: number;
  /** Pixels to a disc radius. */
  scale: number;
  /** Which way the disc's long axis runs: across the screen, or down a tall one. */
  angle: number;
}

/**
 * How the galaxy sits on screen once the view has stepped back. It rises from the field's plane to
 * look down on the disc as steeply as the screen has room for, as the system view does, and fills
 * the screen without leaving it. On a tall screen the disc's long axis runs down it: across a phone
 * it would be a coin in the middle of the glass, and down it, it is twice the size.
 */
export function galaxyCamera(width: number, height: number, fieldSquash: number): GalaxyCamera {
  const margin = Math.min(width, height) * 0.04 + 8;
  const across = Math.max(40, width / 2 - margin);
  const down = Math.max(40, height / 2 - margin);
  const upright = down > across;
  const long = upright ? down : across;
  const short = upright ? across : down;
  const squash = clamp(Math.max(fieldSquash, short / long), SHALLOWEST, STEEPEST);
  return { squash, scale: Math.min(long, short / squash) / DISC_EDGE, angle: upright ? Math.PI / 2 : 0 };
}

// ----------------------------------------------------------------------------- the stars it makes up

const STARS_VERTEX = `#version 300 es
precision highp float;

in vec2 aPosition;
/** Radius in the plane, angle at time zero, height above the plane, kind (disc, young, bulge, halo). */
in vec4 aOrbit;
/** Brightness, colour within its kind, its stagger in the reveal, its spread along the sky's band. */
in vec4 aLook;
/** Where it starts in the sky: across the band for the disc, anywhere in the sky for the rest. */
in vec2 aStart;

out vec3 vColour;
out vec2 vCorner;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;

uniform float uTime;
uniform float uPattern;
uniform vec2 uCentre;
uniform float uScale;
uniform float uSquash;
uniform float uBandAngle;
/** Which way the galaxy's long axis runs on screen, once it is there. */
uniform float uAngle;
/** The sky's band: how far it reaches along, and its half-width across, in pixels. */
uniform vec2 uBand;
uniform float uReach;
uniform float uFlow;
uniform float uAlpha;
uniform float uGain;
/** The rotation curve's flat speed and core, the arms' winding, and where they start. */
uniform vec4 uShape;
/** The pattern's speed, how hard the old disc crowds into it, how long the young stay young, where the arms end. */
uniform vec4 uWave;
uniform vec2 uWindow;

const float PI = 3.14159265;

/** The young stars' colours as they age, in the game's own class colours: O, B, A, then the Sun's white-gold, then gold. */
vec3 aged(float s) {
  vec3 o = vec3(0.52, 0.65, 1.0);
  vec3 b = vec3(0.66, 0.76, 1.0);
  vec3 a = vec3(0.86, 0.9, 1.0);
  vec3 g = vec3(1.0, 0.93, 0.72);
  vec3 gold = vec3(1.0, 0.7, 0.34);
  if (s < 0.18) return mix(o, b, s / 0.18);
  if (s < 0.4) return mix(b, a, (s - 0.18) / 0.22);
  if (s < 0.62) return mix(a, g, (s - 0.4) / 0.22);
  return mix(g, gold, min(1.0, (s - 0.62) / 0.3));
}

void main() {
  float r = aOrbit.x;
  float kind = aOrbit.w;

  // A flat rotation curve: the same speed everywhere outside the core, so the inside turns faster.
  // The bulge is held up mostly by its stars' own random motions and turns slowly; the halo hardly at all.
  float speed = uShape.x * (1.0 - exp(-r / uShape.y)) / max(r, 1e-4);
  float spin = kind < 1.5 ? 1.0 : (kind < 2.5 ? 0.55 : 0.1);
  float theta = aOrbit.y + speed * spin * uTime;

  // How far past the last arm it crossed: zero on a crest, rising the way the disc turns.
  float arm = uPattern - log(max(r, 1e-3) / uShape.w) * uShape.z;
  float past = mod(theta - arm, PI);

  // How far into the reveal it is: where it starts, by its stagger, eased.
  float e = clamp((uFlow - ${glsl(FLOW_FROM)} - ${glsl(FLOW_STAGGER)} * aLook.z) / ${glsl(FLOW_SPAN)}, 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);

  float bright;
  float size = 1.0;
  vec3 colour;
  if (kind < 0.5) {
    // The old disc crowds into an arm as it passes through, and spreads out again between them: a
    // remap of the angle whose density peaks on the crest.
    float inArms = smoothstep(uShape.w * 0.6, uShape.w * 1.2, r) * (1.0 - smoothstep(uWave.w, uWave.w * 1.15, r));
    theta -= 0.5 * uWave.y * inArms * sin(2.0 * past);
    colour = mix(vec3(1.0, 0.8, 0.6), vec3(1.0, 0.95, 0.88), aLook.y);
    if (aLook.y > 0.95) colour = vec3(0.86, 0.9, 1.0);
    // Faint and fine: the old disc is mostly light no star resolves, which the light quad draws.
    bright = 0.05 + 0.6 * aLook.x;
    size = 0.75;
  } else if (kind < 1.5) {
    // The young: lit as an arm passes, blue, ageing to gold as the blue ones burn out, then gone.
    // How far they get is their speed past the arm times how long they stay young.
    float window = clamp((speed - uWave.x) * uWave.z, uWindow.x, uWindow.y);
    float s = past / window;
    float lit = smoothstep(0.0, 0.04, s) * (1.0 - smoothstep(0.8, 1.0, s));
    // They light as they arrive: there are none in the sky's band.
    bright = (0.25 + 0.75 * aLook.x) * lit * (1.2 - 0.55 * min(s, 1.0)) * e;
    colour = aged(s);
    size = 1.0 + 0.45 * (1.0 - min(s, 1.0));
  } else if (kind < 2.5) {
    colour = mix(vec3(1.0, 0.7, 0.42), vec3(1.0, 0.88, 0.68), aLook.y);
    bright = 0.05 + 0.4 * aLook.x;
    size = 0.8;
  } else {
    colour = mix(vec3(1.0, 0.64, 0.5), vec3(1.0, 0.84, 0.7), aLook.y);
    bright = 0.05 + 0.35 * aLook.x;
    size = 0.8;
  }

  // Where it is in the galaxy, seen at the view's tilt: the near half of the plane below the middle,
  // and up the screen for up out of the plane.
  vec3 p = vec3(r * cos(theta), r * sin(theta), aOrbit.z);
  float rise = sqrt(max(0.0, 1.0 - uSquash * uSquash));
  vec2 there = vec2(p.x, p.y * uSquash - p.z * rise) * uScale;
  // Where it started: in the sky's band, as far along it as its angle round the disc puts it, so the
  // band opens into the disc rather than shuffling; or anywhere in the sky, for the bulge and halo.
  vec2 here = kind < 1.5 ? vec2(cos(theta) * aLook.w * uBand.x, aStart.y * uBand.y) : aStart * uReach;
  // The frame turns from the band's angle to the galaxy's as it goes.
  float turn = mix(uBandAngle, uAngle, e);
  vec2 local = mix(here, there, e);
  vec2 at = uCentre + vec2(cos(turn) * local.x - sin(turn) * local.y, sin(turn) * local.x + cos(turn) * local.y);

  // At least a device pixel and a bit across, keeping its light: a star smaller than a pixel would
  // sparkle as it moved.
  float dpr = max(0.5, uResolution.x * uProjectionMatrix[0][0] * 0.5);
  float radius = (0.4 + 1.4 * pow(aLook.x, 0.8)) * size;
  float least = 0.75 / dpr;
  float kept = radius < least ? (radius / least) * (radius / least) : 1.0;
  radius = max(radius, least);
  // In the sky a star is one of a few thousand, and brighter; in the galaxy, one of many and fainter.
  float settle = kind < 0.5 || kind > 1.5 ? mix(2.6, 1.0, e) : 1.0;
  float light = bright * settle * kept * uAlpha * uGain;
  if (light < 0.003) {
    // Not lit: a point off screen, so it fills nothing.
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

const STARS_FRAGMENT = `#version 300 es
precision mediump float;

in vec3 vColour;
in vec2 vCorner;
out vec4 finalColor;

void main() {
  float d2 = dot(vCorner, vCorner);
  if (d2 > 1.0) discard;
  // Light, added: nothing here hides anything.
  finalColor = vec4(vColour * exp(-d2 * 4.5), 0.0);
}
`;

// ----------------------------------------------------------------------------- the light and the dust

const LIGHT_FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
out vec4 finalColor;

/** Half the quad, in disc radii: across, and down the screen. */
uniform vec2 uExtent;
uniform float uSquash;
uniform float uPattern;
uniform vec4 uShape;
uniform vec4 uWave;
/** How much of the disc's light, the bulge's, and the dust is up; and the disc's scale length. */
uniform vec4 uLevels;
/** The bulge's scale radius and how flattened it looks from here. */
uniform vec2 uBulge;
uniform float uSeed;
/**
 * Life: where its own star is in the plane now; how far its front has come, as it is drawn (the
 * front itself, or the front told again as the view arrives); and how much of it to draw.
 */
uniform vec4 uLife;
/** How bright the front's edge is. */
uniform float uEdge;
uniform vec3 uLifeColour;

const float PI = 3.14159265;

float hash(vec2 p) {
  p = fract(p * vec2(0.3183099, 0.3678794) + vec2(0.71, 0.113));
  p *= 17.0;
  return fract(p.x * p.y * (p.x + p.y));
}

float noise(vec2 x) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float sq(float x) {
  return x * x;
}

void main() {
  vec2 q = (vUV * 2.0 - 1.0) * uExtent;
  // Back into the plane: the screen is the plane squashed.
  vec2 p = vec2(q.x, q.y / max(uSquash, 0.05));
  float r = length(p);

  // The bulge: a flattened spheroid round the hole, its middle much the brightest.
  float s = length(vec2(q.x, q.y / uBulge.y));
  float bulge = 0.5 / (1.0 + sq(s / (uBulge.x * 0.35))) + 0.32 * exp(-s / (uBulge.x * 1.3));
  // Past the disc's edge and clear of the bulge there is nothing to draw: on a phone this quad is
  // most of the screen, so what it can skip it does.
  if (r > 1.0 && bulge < 0.004) discard;

  float theta = atan(p.y, p.x);
  float arm = uPattern - log(max(r, 1e-3) / uShape.w) * uShape.z;
  float turns = (theta - arm) / PI;
  float past = (turns - floor(turns)) * PI;
  // Either side of the nearest crest: negative before it, positive past it.
  float side = past > PI * 0.5 ? past - PI : past;

  // Across the arm rather than round the orbit: an arm at fourteen degrees is crossed a quarter as
  // fast going round as going straight over it.
  float across = side * r / sqrt(1.0 + uShape.z * uShape.z);

  float inArms = smoothstep(uShape.w * 0.7, uShape.w * 1.5, r) * (1.0 - smoothstep(uWave.w * 0.85, uWave.w * 1.1, r));
  float disc = exp(-r / uLevels.w) * (1.0 - smoothstep(0.8, 1.0, r));
  // The arms in light no star resolves: brightest just past the crest, where the young light is.
  // Brighter in some stretches than others, as an arm is where its knots of young stars are; the
  // noise that says which is only asked where there is an arm.
  float crest = exp(-sq((across - 0.016) / 0.04)) * inArms;
  if (crest > 0.004) crest *= 0.45 + 1.1 * noise(vec2(log(max(r, 1e-3)) * 6.0 + floor(turns) * 7.3, uSeed * 0.37));
  vec3 discColour = mix(vec3(1.0, 0.84, 0.64), vec3(0.7, 0.8, 1.0), min(1.0, crest) * 0.5);
  vec3 light = discColour * disc * (0.55 + 0.5 * crest) * uLevels.x * 0.75 / max(uSquash, 0.3);

  // Life, from its own star. Behind its front the disc's light is warmed a little towards it; and
  // the front's edge lights the arms as it crosses them, brightest where the stars are thickest.
  // Light no star resolves, so a star moving through the front never seems to lose its life.
  if (uLife.w > 0.001) {
    float there = length(p - uLife.xy);
    float behind = 1.0 - smoothstep(uLife.z - 0.05, uLife.z + 0.015, there);
    float edge = exp(-sq((there - uLife.z) / 0.026)) * uEdge;
    float thick = disc * (0.3 + 0.9 * min(1.0, crest));
    light = mix(light, uLifeColour * dot(light, vec3(0.36)), behind * 0.3 * uLife.w);
    light += uLifeColour * (edge * thick * 1.3 + behind * thick * 0.05) * uLife.w / max(uSquash, 0.3);
  }

  // Dust, along each arm's inner edge, where the gas meeting it is squeezed before it makes stars.
  // In clumps, which stay with the arm: the lane is part of the pattern.
  // Most of the dust is in the inner disc, where most of the gas is.
  float lane = exp(-sq((across + 0.016) / 0.014)) * inArms * (1.0 - 0.6 * smoothstep(0.5, 0.85, r)) * uLevels.z;
  float dust = 0.0;
  if (lane > 0.004) {
    vec2 n = vec2(log(max(r, 1e-3)) * 22.0 + floor(turns) * 3.1, across * 40.0 + uSeed);
    float clumps = noise(n) * 0.6 + noise(n * 2.7 + 4.1) * 0.4;
    dust = lane * smoothstep(0.4, 0.8, clumps);
  }

  // Dust on the near side is in front of the bulge, and on the far side behind it.
  float near = smoothstep(-0.01, 0.03, p.y);
  vec3 bulgeColour = vec3(1.0, 0.8, 0.56);

  vec3 col = light * (1.0 - 0.7 * dust) + bulgeColour * bulge * uLevels.y * (1.0 - 0.9 * dust * near);
  // A soft ceiling, so the middle is bright without being a flat white plate.
  col = vec3(1.0) - exp(-col);
  // Premultiplied: the light is added, and the dust takes away what is behind it.
  finalColor = vec4(col, dust * 0.6);
}
`;

// ----------------------------------------------------------------------------- your stars and their names

/** The page's own type: `--sans` in app.css. */
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const NAME_SIZE = 11;
/** A name's life, in seconds: up, held, and gone. */
const NAME_IN = 1.1;
const NAME_OUT = 1.8;
/** The line under a name as life reaches its star: its class and the day you made it, as the far future's credits have it. */
const DETAIL_SIZE = 8.5;
const DETAIL_GAP = 12.5;

interface Mark {
  star: GalaxyStar;
  glow: Sprite;
  point: Sprite;
  name: Text;
  /** Under the name as life reaches the star: made the first time it is said. */
  detail: Text | null;
  /** Seconds since its name began to come up, or -1 if it has not yet this time. */
  t: number;
  /** How long it holds, decided when it begins. */
  hold: number;
  /** Where it is drawn this frame, and whether that is on the near half of the disc. */
  x: number;
  y: number;
  near: boolean;
  /** 0..1, how far it is lit by life, eased: lit once reached, and it stays. */
  lit: number;
  /** Seconds since the front reached it in this viewing, for its glint, or -1 if it has not. */
  touched: number;
  /** The order the front reached it in this viewing, which its name is said in, or -1. */
  order: number;
}

// ----------------------------------------------------------------------------- the view

export function createGalaxyView(textures: { dot: Texture }): GalaxyViewLayer {
  const back = new Container();
  const front = new Container();
  // Nothing here is touched: the field's own taps go to the stage.
  back.eventMode = 'none';
  front.eventMode = 'none';
  const mine = { back: new Container(), front: new Container() };
  const names = new Container();

  let shape: GalaxyShape = GALAXY;
  let marks: Mark[] = [];
  /** The same, in the order life reaches them. */
  let reachOrder: Mark[] = [];

  /** Whether life is on a star now, by the game's clock. */
  function reachedNow(mark: Mark): boolean {
    return life !== null && mark.star.reachedAt !== undefined && mark.star.reachedAt <= life.seconds;
  }

  /** The made-up stars, built the first time the view is shown, for the screen it is shown on. */
  let stars: { mesh: Mesh<Geometry, Shader>; geometry: Geometry; shader: Shader; uniforms: Record<string, unknown>; count: number; seed: number } | null = null;
  const light = buildLight();
  back.addChild(light.mesh, mine.back);
  front.addChild(mine.front, names);

  /** How far the reveal is drawn: the level, or under reduced motion a dissolve that follows it. */
  let reveal = 0;
  /** The galaxy's clock, which stands still under reduced motion. */
  let clock = 0;
  /** Whether the names have been called since the view last arrived, and how long since the last began. */
  let called = false;
  let sinceName = Infinity;

  /** Life's spread, as the game last said it, or null before First Life. */
  let life: GalaxyLife | null = null;
  /** Whether life's roll call is being said this frame, rather than the order you made them in. */
  let spreadingNow = false;
  /**
   * The front retold as the view arrives: seconds into it and how long it takes, or -1 before it
   * has begun this viewing. `told` counts the stars it has reached, which is the order they are named in.
   */
  let sweepT = -1;
  let sweepFor = 0;
  let told = 0;
  /** 0..1, how much of life there is to draw, eased in as it is first given. */
  let lifeLevel = 0;

  function buildStars(count: number): void {
    dropStars();
    const population = populationOf(shape, count);
    if (population.count === 0) return;
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), format: 'float32x2' },
        aOrbit: { buffer: population.orbit, format: 'float32x4', instance: true },
        aLook: { buffer: population.look, format: 'float32x4', instance: true },
        aStart: { buffer: population.start, format: 'float32x2', instance: true },
      },
      indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
      instanceCount: population.count,
    });
    const group = new UniformGroup({
      uTime: { value: 0, type: 'f32' },
      uPattern: { value: 0, type: 'f32' },
      uCentre: { value: new Float32Array(2), type: 'vec2<f32>' },
      uScale: { value: 1, type: 'f32' },
      uSquash: { value: 1, type: 'f32' },
      uBandAngle: { value: 0, type: 'f32' },
      uAngle: { value: 0, type: 'f32' },
      uBand: { value: new Float32Array(2), type: 'vec2<f32>' },
      uReach: { value: 1, type: 'f32' },
      uFlow: { value: 0, type: 'f32' },
      uAlpha: { value: 0, type: 'f32' },
      uGain: { value: 1, type: 'f32' },
      uShape: { value: new Float32Array(4), type: 'vec4<f32>' },
      uWave: { value: new Float32Array(4), type: 'vec4<f32>' },
      uWindow: { value: new Float32Array(2), type: 'vec2<f32>' },
    } as ConstructorParameters<typeof UniformGroup>[0]);
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: STARS_VERTEX, fragment: STARS_FRAGMENT, name: 'galaxy-stars' }),
      resources: { galaxyStars: group },
    });
    const mesh = new Mesh<Geometry, Shader>({ geometry, shader });
    mesh.blendMode = 'add';
    back.addChildAt(mesh, 0);
    stars = { mesh, geometry, shader, uniforms: group.uniforms as Record<string, unknown>, count: population.count, seed: shape.seed };
  }

  function dropStars(): void {
    if (!stars) return;
    back.removeChild(stars.mesh);
    stars.mesh.destroy();
    // The shader but not its program: programs are cached by their source and shared.
    stars.shader.destroy();
    stars.geometry.destroy(true);
    stars = null;
  }

  function dropMark(mark: Mark): void {
    mark.glow.destroy();
    mark.point.destroy();
    mark.name.destroy();
    mark.detail?.destroy();
  }

  function clearMarks(): void {
    for (const mark of marks) dropMark(mark);
    marks = [];
  }

  function makeMark(star: GalaxyStar): Mark {
    const glow = new Sprite(textures.dot);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    const point = new Sprite(textures.dot);
    point.anchor.set(0.5);
    point.blendMode = 'add';
    const name = new Text({
      text: star.name,
      // A soft dark halo, so a name over the bulge still reads: quiet, not boxed.
      style: {
        fontFamily: SANS,
        fontSize: NAME_SIZE,
        fill: 0xd4dcf4,
        letterSpacing: 0.4,
        dropShadow: { color: 0x02030a, alpha: 0.85, blur: 4, distance: 0, angle: 0 },
      },
      resolution: Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2),
    });
    name.anchor.set(0, 0.5);
    name.alpha = 0;
    names.addChild(name);
    return { star, glow, point, name, detail: null, t: -1, hold: 0, x: 0, y: 0, near: false, lit: 0, touched: -1, order: -1 };
  }

  /** What is said under a name as life reaches its star, or nothing if it is not known. */
  function detailOf(star: GalaxyStar): string {
    const made = star.made ?? '';
    return (star.className && made ? `${star.className} · ${made}` : made).toUpperCase();
  }

  /** The line under a name, made the first time it is said. */
  function detailFor(mark: Mark): Text | null {
    const text = detailOf(mark.star);
    if (!text) return null;
    if (!mark.detail) {
      mark.detail = new Text({
        text,
        style: {
          fontFamily: SANS,
          fontSize: DETAIL_SIZE,
          fill: 0xb9c79a,
          letterSpacing: 1.4,
          dropShadow: { color: 0x02030a, alpha: 0.85, blur: 4, distance: 0, angle: 0 },
        },
        resolution: Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2),
      });
      mark.detail.anchor.set(0, 0.5);
      mark.detail.alpha = 0;
      names.addChild(mark.detail);
    } else if (mark.detail.text !== text) {
      mark.detail.text = text;
    }
    return mark.detail;
  }

  /** Where one of your stars is drawn this frame, and how far it has come from the sky. */
  function place(
    mark: Mark,
    order: number,
    f: GalaxyViewFrame,
    camera: GalaxyCamera,
    pattern: number,
    flow: number,
    turn: number,
  ): number {
    const theta = mark.star.theta + pattern;
    // In the galaxy's own frame, then turned to the way its long axis runs.
    const lx = Math.cos(theta) * mark.star.r * camera.scale;
    const ly = Math.sin(theta) * mark.star.r * camera.squash * camera.scale;
    mark.near = ly > 0;
    const endX = f.centreX + Math.cos(camera.angle) * lx - Math.sin(camera.angle) * ly;
    const endY = f.centreY + Math.sin(camera.angle) * lx + Math.cos(camera.angle) * ly;
    // A little after one another, in the order you made them: `order` runs 0..1 through them.
    const lag = 0.18 * order;
    const e = flow >= 1 ? 1 : smooth((flow - YOURS[0] - lag * (YOURS[1] - YOURS[0])) / ((YOURS[1] - YOURS[0]) * (1 - lag)));
    if (e >= 1) {
      mark.x = endX;
      mark.y = endY;
      return 1;
    }
    const start = skyPlace(mark.star.skyX, mark.star.skyY, f.width, f.height, turn);
    // Round the middle rather than straight across it: radius and angle each eased, the short way.
    const sx = start.x - f.centreX;
    const sy = start.y - f.centreY;
    const ex = endX - f.centreX;
    const ey = endY - f.centreY;
    const a0 = Math.atan2(sy, sx);
    const a1 = Math.atan2(ey, ex);
    const da = a1 - a0 - Math.PI * 2 * Math.round((a1 - a0) / (Math.PI * 2));
    const a = a0 + da * e;
    const d = Math.hypot(sx, sy) + (Math.hypot(ex, ey) - Math.hypot(sx, sy)) * e;
    mark.x = f.centreX + Math.cos(a) * d;
    mark.y = f.centreY + Math.sin(a) * d;
    return e;
  }

  /** The names: once the view has arrived, each comes up once, in the order you made them. */
  /**
   * The names: once the view has arrived, each comes up once, in the order you made them. Once
   * life is going out to your stars it is life's roll call instead: each star it has reached,
   * named as the front reaches it, with the day you made it, and no others.
   */
  function callNames(f: GalaxyViewFrame, reached: number, spreading: boolean, away: boolean): void {
    const leaving = reached < ARRIVED - 0.04 || away;
    if (reached < LEFT) called = false;
    if (!called && reached >= ARRIVED && marks.length > 0) {
      called = true;
      sinceName = Infinity;
      for (const mark of marks) mark.t = -1;
    }

    // Few at once: a phone has room for four, a wide screen seven; fewer with a line under each.
    const most = Math.max(spreading ? 3 : 4, Math.min(spreading ? 5 : 7, Math.floor(f.width / (spreading ? 190 : 150))));
    const spacing = clamp(16 / Math.max(1, marks.length), 0.45, 1.3);
    const hold = clamp(4.2 - marks.length * 0.03, 2.4, 4.2);
    const life = (mark: Mark): number => NAME_IN + mark.hold + NAME_OUT;
    const showing = marks.filter((mark) => mark.t >= 0 && mark.t < life(mark));

    sinceName += f.dt;
    if (called && !leaving && sinceName >= spacing && showing.length < most) {
      // The next in order that has room beside it; one that has not waits its turn. Life's roll
      // call names only the stars the front has reached, in the order it reached them.
      const waiting = spreading
        ? marks.filter((mark) => mark.order >= 0 && mark.t < 0).sort((a, b) => a.order - b.order)
        : marks;
      for (const mark of waiting) {
        if (mark.t >= 0) continue;
        if (crowded(mark, showing, f, spreading)) continue;
        mark.t = 0;
        mark.hold = hold;
        sinceName = 0;
        break;
      }
    }

    for (const mark of marks) {
      const label = mark.name;
      const detail = mark.t >= 0 && spreading ? detailFor(mark) : mark.detail;
      if (mark.t < 0) {
        label.alpha = 0;
        label.visible = false;
        if (detail) {
          detail.alpha = 0;
          detail.visible = false;
        }
        continue;
      }
      // Leaving, a name that is up goes quickly; one that has been goes nowhere.
      if (leaving && mark.t < NAME_IN + mark.hold) mark.t = NAME_IN + mark.hold + NAME_OUT * (1 - Math.min(1, label.alpha / 0.85));
      mark.t += f.dt * (leaving ? 2.5 : 1);
      const up = smooth(mark.t / NAME_IN);
      const down = 1 - smooth((mark.t - NAME_IN - mark.hold) / NAME_OUT);
      label.alpha = 0.85 * up * down;
      label.visible = label.alpha > 0.002;
      const right = !flips(mark, f);
      // With a line under it, the two sit either side of the star's own height.
      const lifted = detail && spreading ? DETAIL_GAP / 2 : 0;
      if (detail) {
        detail.alpha = spreading ? 0.8 * label.alpha : 0;
        detail.visible = detail.alpha > 0.002;
        detail.anchor.set(right ? 0 : 1, 0.5);
        detail.position.set(mark.x + (right ? 8 : -8), mark.y - lifted + DETAIL_GAP);
      }
      if (!label.visible) continue;
      label.anchor.set(right ? 0 : 1, 0.5);
      label.position.set(mark.x + (right ? 8 : -8), mark.y - lifted);
    }
  }

  /** How wide a name is, near enough, with the line under it while life's roll call is said. */
  function labelWidth(mark: Mark): number {
    return spreadingNow ? Math.max(nameWidth(mark.star.name), detailWidth(detailOf(mark.star))) : nameWidth(mark.star.name);
  }

  /** A name would run off the right of the screen beside its star: put it on the left. */
  function flips(mark: Mark, f: GalaxyViewFrame): boolean {
    return mark.x + 8 + labelWidth(mark) > f.width - 8;
  }

  /** Whether a name would overlap one already up, or the hole. Measured roughly: no text is laid out to ask. */
  function crowded(mark: Mark, showing: Mark[], f: GalaxyViewFrame, spreading = false): boolean {
    const box = (m: Mark): [number, number, number, number] => {
      const w = labelWidth(m);
      const x = flips(m, f) ? m.x - 8 - w : m.x + 8;
      const below = spreading ? DETAIL_GAP : 0;
      return [x - 6, m.y - NAME_SIZE - below / 2, x + w + 6, m.y + NAME_SIZE + below / 2];
    };
    const [ax0, ay0, ax1, ay1] = box(mark);
    const hole = Math.max(6, f.holeRadius * 1.6);
    if (ax1 > f.centreX - hole && ax0 < f.centreX + hole && ay1 > f.centreY - hole && ay0 < f.centreY + hole) return true;
    return showing.some((other) => {
      const [bx0, by0, bx1, by1] = box(other);
      return ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1;
    });
  }

  return {
    back,
    front,

    setStars(next: GalaxyStar[], nextShape: GalaxyShape = shape): void {
      if (nextShape.seed !== shape.seed) {
        shape = nextShape;
        // Another galaxy's stars: built again the next time it is shown.
        dropStars();
      } else {
        shape = nextShape;
      }
      // A star already there keeps what it has, its name's place in the roll call included.
      const kept = new Map(marks.map((mark) => [mark.star.id, mark]));
      const made: Mark[] = [];
      for (const star of next) {
        const mark = kept.get(star.id);
        if (mark) {
          kept.delete(star.id);
          if (mark.star.name !== star.name) mark.name.text = star.name;
          mark.star = star;
          made.push(mark);
        } else {
          made.push(makeMark(star));
        }
      }
      for (const gone of kept.values()) dropMark(gone);
      // In the order you made them, which is the order their names are called in. One made while
      // they are being called takes its turn with the rest.
      marks = made.sort((a, b) => a.star.id - b.star.id);
      reachOrder = [...marks].sort((a, b) => (a.star.reachedAt ?? Infinity) - (b.star.reachedAt ?? Infinity) || a.star.id - b.star.id);
    },

    setLife(next: GalaxyLife | null): void {
      life = next;
    },

    frame(f: GalaxyViewFrame): void {
      const level = clamp01(f.level);
      reveal = f.reducedMotion
        ? reveal + clamp(level - reveal, -f.dt / GALAXY_DISSOLVE_SECONDS, f.dt / GALAXY_DISSOLVE_SECONDS)
        : level;
      // Stepping back past it to the edge, the galaxy shrinks to a point among its neighbours. Once
      // it is a few pixels across the edge draws it as one, and none of this is drawn at all.
      const away = clamp(Number.isFinite(f.away) ? (f.away as number) : 1, 0, 1);
      const fitted = galaxyCamera(f.width, f.height, f.squash);
      const small = smoothstep(GONE_PX, FADE_PX, fitted.scale * away) * clamp01(Number.isFinite(f.fade) ? (f.fade as number) : 1);
      const shown = reveal > 0.001 && small > 0.001;
      back.visible = front.visible = shown;
      if (reveal < LEFT) {
        // Gone back in: the next time, the front is told again from life's own star.
        sweepT = -1;
        told = 0;
        for (const mark of marks) {
          mark.touched = -1;
          mark.order = -1;
        }
      }
      if (!shown) {
        if (reveal <= 0.001) {
          called = false;
          // A screen that has changed size a good deal gets a population made for it the next time.
          if (stars && Math.abs(populationSize(f.width, f.height) / stars.count - 1) > 0.3) dropStars();
        }
        for (const mark of marks) {
          mark.t = -1;
          mark.name.alpha = 0;
          mark.name.visible = false;
          if (mark.detail) {
            mark.detail.alpha = 0;
            mark.detail.visible = false;
          }
        }
        return;
      }
      if (!f.reducedMotion) clock = f.time;

      if (!stars || stars.seed !== shape.seed) buildStars(populationSize(f.width, f.height));

      const camera: GalaxyCamera = { ...fitted, scale: fitted.scale * away };
      const pattern = (shape.patternSpeed * clock) % (Math.PI * 2);
      const turn = skyTurn(f.reducedMotion);
      // Under reduced motion nothing flows: the galaxy dissolves in where it is, and the sky out.
      const flow = f.reducedMotion ? 1 : reveal;
      const fade = f.reducedMotion ? smooth(reveal) : 1 - skyAlphaAt(reveal);
      const glowLevel = f.reducedMotion ? smooth(reveal) : smoothstep(LIGHT[0], LIGHT[1], reveal);
      const dustLevel = f.reducedMotion ? smooth(reveal) : smoothstep(DUST[0], DUST[1], reveal);

      if (stars) {
        const u = stars.uniforms;
        u.uTime = clock;
        u.uPattern = pattern;
        (u.uCentre as Float32Array).set([f.centreX, f.centreY]);
        u.uScale = camera.scale;
        u.uSquash = camera.squash;
        // The band is a line: of its two directions, the one nearer the galaxy's, so it turns at most a quarter.
        const band = SKY_BAND_ANGLE + turn - camera.angle;
        u.uBandAngle = camera.angle + band - Math.PI * Math.round(band / Math.PI);
        u.uAngle = camera.angle;
        const reach = Math.hypot(f.width, f.height) / 2 + SKY_REACH_PAST;
        (u.uBand as Float32Array).set([reach, Math.min(f.width, f.height) * SKY_BAND_WIDTH]);
        u.uReach = reach;
        u.uFlow = flow;
        u.uAlpha = fade * small;
        // Denser on a small screen: each star a little fainter, so the galaxy is as bright. Going
        // small towards the edge, fainter still, so it keeps the light it has across it and does
        // not burn white: its stars are no longer told apart.
        const density = stars.count / (Math.PI * fitted.scale * fitted.scale * camera.squash);
        u.uGain = clamp(Math.sqrt(DENSITY / Math.max(1e-6, density)), 0.55, 1.25) * away * away;
        (u.uShape as Float32Array).set([shape.speed, shape.core, windingOf(shape), shape.armInner]);
        (u.uWave as Float32Array).set([shape.patternSpeed, shape.crowding, shape.youth, shape.armOuter]);
        (u.uWindow as Float32Array).set([shape.windowMin, shape.windowMax]);
      }

      // The light and the dust: over the disc and no further.
      const lu = light.uniforms;
      const flat = Math.sqrt(camera.squash * camera.squash + shape.bulgeFlattening * shape.bulgeFlattening * (1 - camera.squash * camera.squash));
      // To the disc's edge, where its light has gone; the bulge is well inside it.
      const extentX = 1.02;
      const extentY = 1.02 * Math.max(camera.squash, flat * 0.4);
      light.mesh.visible = glowLevel > 0.002;
      light.mesh.position.set(f.centreX, f.centreY);
      light.mesh.rotation = camera.angle;
      light.mesh.scale.set(extentX * camera.scale, extentY * camera.scale);
      (lu.uExtent as Float32Array).set([extentX, extentY]);
      lu.uSquash = camera.squash;
      lu.uPattern = pattern;
      (lu.uShape as Float32Array).set([shape.speed, shape.core, windingOf(shape), shape.armInner]);
      (lu.uWave as Float32Array).set([shape.patternSpeed, shape.crowding, shape.youth, shape.armOuter]);
      // The bulge keeps clear of the hole, however large the hole is drawn.
      const bulge = Math.max(shape.bulge, (f.holeRadius * 2.5) / Math.max(1, camera.scale));
      (lu.uLevels as Float32Array).set([glowLevel * small, glowLevel * small, dustLevel * small, shape.scaleLength]);
      (lu.uBulge as Float32Array).set([bulge, flat]);
      lu.uSeed = (shape.seed % 1000) / 10;

      // Life: alive on its own star from First Life, and from Your Stars going out across the arms.
      const home = life ? (marks.find((mark) => mark.star.id === life?.origin) ?? null) : null;
      const spreading = life !== null && home !== null && life.front > 0;
      spreadingNow = spreading;
      lifeLevel = clamp01(lifeLevel + (home ? 1 : -1) * (f.dt / LIFE_IN));
      // The front is told again as the view arrives: from life's own star out to where it is now,
      // each star it reaches named as it reaches it.
      if (spreading && reveal >= ARRIVED && away >= 0.999 && sweepT < 0) {
        sweepT = 0;
        sweepFor = sweepSeconds(marks.filter((mark) => reachedNow(mark)).length);
      }
      if (sweepT >= 0 && !f.reducedMotion) sweepT += f.dt;
      const lifeNow = spreading ? (life as GalaxyLife) : null;
      const ring = !lifeNow || sweepT < 0 ? 0 : f.reducedMotion ? lifeNow.front : sweptFront(lifeNow.front, sweepT, sweepFor);
      if (lifeNow && home && sweepT >= 0) {
        // In the order life reached them, so stars the front reaches in the same frame are named in turn.
        for (const mark of reachOrder) {
          if (mark.touched >= 0 || !reachedNow(mark)) continue;
          if (mark !== home && distanceInDisc(mark.star, home.star) > ring + 1e-6) continue;
          mark.touched = 0;
          mark.order = told++;
        }
      }
      const homeAngle = home ? home.star.theta + pattern : 0;
      (lu.uLife as Float32Array).set([
        home ? home.star.r * Math.cos(homeAngle) : 0,
        home ? home.star.r * Math.sin(homeAngle) : 0,
        ring,
        lifeNow ? lifeLevel * glowLevel * small : 0,
      ]);
      // Told again, the front is a bright edge going out; at rest, a soft one, and none once it has
      // crossed the whole galaxy and there is no edge left.
      const resting = lifeNow ? REST_EDGE * (1 - smoothstep(lifeNow.reach - 0.12, lifeNow.reach, lifeNow.front)) : 0;
      const retelling = lifeNow !== null && sweepT >= 0 && sweepT < sweepFor && !f.reducedMotion;
      lu.uEdge = !lifeNow || sweepT < 0
        ? 0
        : retelling
          ? smooth(sweepT / 0.8) * (1 + (resting - 1) * smoothstep(0.8, 1, sweepT / sweepFor))
          : resting;

      // Your stars: the brightest points there, the hottest brightest; those life has reached in its gold-green.
      const yours = f.reducedMotion ? 1 : reveal;
      const kLit = 1 - Math.exp(-f.dt / LIT_EASE);
      for (const [index, mark] of marks.entries()) {
        const e = place(mark, marks.length > 1 ? index / (marks.length - 1) : 0, f, camera, pattern, yours, turn);
        const heat = clamp(mark.star.classIndex, 0, 6);
        // Going out again, the front lights each star as it reaches it; before it has, only life's own is lit.
        const lit = reachedNow(mark) && (!spreading || mark === home || mark.touched >= 0);
        mark.lit += ((lit ? 1 : 0) - mark.lit) * kLit;
        if (mark.touched >= 0) mark.touched += f.dt;
        // As the front reaches it, a glint: a breath of light that settles into the gold-green it keeps.
        const glint = mark.touched >= 0 && !f.reducedMotion ? smooth(mark.touched / 0.35) * Math.exp(-mark.touched / GLINT) : 0;
        // From the size the sky draws it at to the galaxy's, which is smaller in a smaller galaxy.
        const room = clamp(camera.scale / 500, 0.7, 1);
        const point = (8 + 0.6 * heat) * (1.3 - 0.3 * e) * (e + (1 - e) / room) * room * (1 + 0.25 * glint);
        const glow = (26 + 3 * heat) * (1.5 - 0.5 * e) * (e + (1 - e) / room) * room * (1 + 0.18 * mark.lit + 0.45 * glint);
        // Going small towards the edge, your stars' lights go before the galaxy does: they are far too big for it.
        const alpha = (f.reducedMotion ? smooth(reveal) : fade) * small * smoothstep(30, 150, camera.scale);
        mark.point.position.set(mark.x, mark.y);
        mark.point.scale.set(point / dotWidth(textures.dot));
        mark.point.tint = mixColour(mark.star.colour, 0xffffff, 0.35);
        mark.point.alpha = alpha;
        mark.glow.position.set(mark.x, mark.y);
        mark.glow.scale.set(glow / dotWidth(textures.dot));
        mark.glow.tint = mixColour(mark.star.colour, LIFE_GLOW, mark.lit);
        mark.glow.alpha = Math.min(1, alpha * (0.42 + 0.04 * heat) * (1 + 0.3 * mark.lit + 0.7 * glint));
        // The near half of the disc is in front of the hole.
        const layer = mark.near ? mine.front : mine.back;
        if (mark.point.parent !== layer) layer.addChild(mark.glow, mark.point);
      }

      callNames(f, reveal, spreading, away < 0.999);
    },

    destroy(): void {
      dropStars();
      clearMarks();
      light.mesh.destroy();
      light.shader.destroy();
      light.geometry.destroy(true);
      back.destroy({ children: true });
      front.destroy({ children: true });
    },
  };
}

/** The density of made-up stars on a desktop's galaxy, which the brightness of each is set for. */
const DENSITY = 0.022;

/** A name's width on screen, near enough: an average letter, and the spacing between letters. */
function nameWidth(name: string): number {
  return name.length * (NAME_SIZE * 0.58 + 0.4);
}

/** The line under a name: capitals, spaced wide. */
function detailWidth(text: string): number {
  return text.length * (DETAIL_SIZE * 0.68 + 1.4);
}

/** The dot texture's width, which sizes are divided by. */
function dotWidth(texture: Texture): number {
  return Math.max(1, texture.width || 1);
}

function buildLight(): { mesh: Mesh<MeshGeometry, Shader>; geometry: MeshGeometry; shader: Shader; uniforms: Record<string, unknown> } {
  const geometry = new MeshGeometry({
    positions: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const group = new UniformGroup({
    uExtent: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uSquash: { value: 1, type: 'f32' },
    uPattern: { value: 0, type: 'f32' },
    uShape: { value: new Float32Array(4), type: 'vec4<f32>' },
    uWave: { value: new Float32Array(4), type: 'vec4<f32>' },
    uLevels: { value: new Float32Array(4), type: 'vec4<f32>' },
    uBulge: { value: new Float32Array([0.05, 1]), type: 'vec2<f32>' },
    uSeed: { value: 0, type: 'f32' },
    uLife: { value: new Float32Array(4), type: 'vec4<f32>' },
    uEdge: { value: 0, type: 'f32' },
    uLifeColour: { value: new Float32Array(rgb(LIFE_GLOW)), type: 'vec3<f32>' },
  } as ConstructorParameters<typeof UniformGroup>[0]);
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment: LIGHT_FRAGMENT, name: 'galaxy-light' }),
    resources: { galaxyLight: group },
  });
  const mesh = new Mesh<MeshGeometry, Shader>({ geometry, shader });
  // Premultiplied: light added where there is light, and what is behind the dust taken away.
  mesh.blendMode = 'normal';
  mesh.visible = false;
  return { mesh, geometry, shader, uniforms: group.uniforms as Record<string, unknown> };
}

// ----------------------------------------------------------------------------- small things

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return clamp(Number.isFinite(v) ? v : 0, 0, 1);
}

function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

function smoothstep(a: number, b: number, x: number): number {
  return smooth((x - a) / (b - a));
}

/** A GLSL float literal: `0.5`, never `1`, which GLSL would read as an int. */
function glsl(n: number): string {
  return Number.isInteger(n) ? n.toFixed(1) : String(n);
}

function mixColour(a: number, b: number, t: number): number {
  const ch = (c: number, s: number): number => (c >> s) & 0xff;
  const m = (s: number): number => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** A packed colour as three 0..1 channels, for a shader. */
function rgb(c: number): [number, number, number] {
  return [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];
}
