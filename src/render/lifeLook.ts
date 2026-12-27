import { lightStage, rungIndexById, rungStart } from '../sim/life';
import { stageAt } from '../sim/stages';

/**
 * What life does to the look of its world, rung by rung: plain numbers and colours, a function
 * of where life is on its ladder and of its forks. The world's shader only reads them.
 *
 * Everything here moves slowly and smoothly with the ladder, so no rung's turn is ever a pop:
 * a change that belongs to a rung comes in across the first part of it, and some of it before.
 * The table is docs/life.md, section 6, and each line of it is a few lines here.
 */

/**
 * Life on the world in the middle, as the field needs it to draw the world. Everything here is
 * a function of the time since First Life and of the forks; see `sim/life.ts`.
 */
export interface WorldLifeSpec {
  /** Where life is on its ladder: the rung's index plus how far through it, 0 at First Life. */
  ladder: number;
  /** Seconds since First Life: the world's own clock, for its seasons. */
  seconds: number;
  /** Its star: 0 a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
  light: number;
  /** Where it began, which is where the first glints are. */
  origin: 'vents' | 'pools';
  /** The colour of what eats light. */
  leaves: 'green' | 'purple';
  /** The world's own seed, so its coasts and weather are its own. */
  seed: number;
}

/**
 * The times the world freezes over, at positions on life's ladder. Each swells smoothly to its
 * peak at `at` and recedes, over `width` either side. The first is the big one, at Oxygen: the
 * methane that kept the world warm is gone with the haze, and the ice comes down from the poles
 * to the equator and builds slowly before it thaws (the Huronian, 2.4 billion years ago). Then,
 * at Bodies, twice more and shorter (the Sturtian and the Marinoan, 717 and 650 million years
 * ago), which came just before the first large bodies. The game says so as the first one peaks.
 */
export const LIFE_FREEZES: ReadonlyArray<{ at: number; width: number }> = [
  { at: 3.45, width: 0.3 },
  { at: 5.3, width: 0.12 },
  { at: 5.72, width: 0.12 },
];

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const ease = (x: number): number => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
/** Rises from 0 at `from` to 1 at `to`, smoothly at both ends. */
const across = (ladder: number, from: number, to: number): number => ease((ladder - from) / (to - from));

/** How frozen over the world is at a position on the ladder: 0 not at all, 1 to the equator. */
export function freezeAt(ladder: number): number {
  let ice = 0;
  for (const freeze of LIFE_FREEZES) {
    const d = Math.abs(ladder - freeze.at) / freeze.width;
    if (d < 1) ice = Math.max(ice, 1 - ease(d));
  }
  return ice;
}

export type Rgb = [number, number, number];

export const unpackRgb = (c: number): Rgb => [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];
export const packRgb = (c: Rgb): number =>
  (Math.round(clamp01(c[0]) * 255) << 16) | (Math.round(clamp01(c[1]) * 255) << 8) | Math.round(clamp01(c[2]) * 255);
const scale = (c: number, k: number): number => {
  const [r, g, b] = unpackRgb(c);
  return packRgb([r * k, g * k, b * k]);
};
const mixRgb = (a: number, b: number, t: number): number => {
  const x = unpackRgb(a);
  const y = unpackRgb(b);
  return packRgb([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};

/**
 * How much of a star's colour reaches what it lights, as the eye sees it. Under any sun the eye
 * adapts, so a red dwarf's world is not painted red: it is warm, and its blues are muted. Taken
 * all the way, the colour drowned everything; at this its rocks and seas still read as rock and
 * sea, and the three lights are still plainly three.
 */
const SUN_HUE = 0.6;

/**
 * And the eye is adapted to our own Sun, a yellow dwarf, whose light we call white. So colours
 * are taken against a white halfway to it: a yellow dwarf's world is a touch golden, as the game
 * says it is, and not the yellow its star is drawn.
 */
const WHITE_POINT = (() => {
  const sun = unpackRgb(stageAt(lightStage(2)).look.core);
  return sun.map((c) => 0.5 + 0.5 * c) as Rgb;
})();

/**
 * The colour of the light that falls on things from a star of this core colour, brightest
 * channel 1.
 */
export function sunLight(core: number): Rgb {
  const [r, g, b] = unpackRgb(core).map((c, i) => c / WHITE_POINT[i]!) as Rgb;
  const top = Math.max(r, g, b, 1e-6);
  return [1 + (r / top - 1) * SUN_HUE, 1 + (g / top - 1) * SUN_HUE, 1 + (b / top - 1) * SUN_HUE];
}

// ------------------------------------------------------------------------ First Life

/**
 * First Life's moment hands the world over to its life with this much showing, and the look at
 * the bottom of the ladder starts from exactly here: eight glints (four doublings of one), a
 * sheen this strong in the shallows, this far round where it began. So the turn is not a pop.
 */
export const FIRST_LIFE_GLINTS = 4;
export const FIRST_LIFE_SHEEN = 0.45;
export const FIRST_LIFE_REACH = 0.25;
/** The glints' colour, unless the moment said otherwise: the game's. */
export const FIRST_GLINT = 0xbfeee0;

/** Which doubling a glint came in: the first is 0, its copy 1, then two more, four, eight. */
export function glintGeneration(i: number): number {
  return i <= 0 ? 0 : Math.floor(Math.log2(i)) + 1;
}

/** How bright glint `i` is when the doublings have got to `generations`, 0..1. */
export function glintBrightness(generations: number, i: number): number {
  return clamp01(generations - glintGeneration(i));
}

// ------------------------------------------------------------------ the world turning

/** The world's turn, in radians a second: SPIN.world in `shading.ts`. */
const TURN = 0.05;
/** A calm year: a few minutes, so the seasons can be watched going round. */
export const YEAR = 300;
/**
 * A red dwarf's world is close in to its star, and its star's pull slows its turning until one
 * side always faces it. That happened to the Moon long ago, and to most planets round red
 * dwarfs. Here it has stopped by Light: the days lengthen until there is only one.
 */
export const LOCK_SECONDS = rungStart(rungIndexById('light'));

/** How far a world has slowed towards facing its star for good: 0 turning, 1 locked. */
export function lockAt(seconds: number, light: number): number {
  if (light >= 0.5) return 0;
  const u = clamp01(seconds / LOCK_SECONDS);
  return 1 - (1 - u) * (1 - u);
}

/**
 * Which way the world has turned, in radians, `seconds` after First Life: its ground's own
 * angle about its pole. `settle` is where a locked world comes to rest, and everything turns
 * from it, so a red dwarf's world ends where `settle` says, facing its star with it.
 */
export function groundAngle(seconds: number, light: number, settle: number): number {
  const s = Math.max(0, seconds);
  let a: number;
  if (light >= 0.5) {
    a = settle + TURN * (s % ((Math.PI * 2) / TURN));
  } else {
    // Its rate falls as (1 - u)^2, so it has turned this much less than it would have by now.
    const u = clamp01(s / LOCK_SECONDS);
    a = settle - ((TURN * LOCK_SECONDS) / 3) * Math.pow(1 - u, 3);
  }
  const turn = Math.PI * 2;
  return ((a % turn) + turn) % turn;
}

/**
 * The season: +1 midsummer in the hemisphere whose pole is up the screen, -1 its midwinter,
 * and how fast that is changing (the spring and the autumn). A locked world has none: its
 * star's pull has stood its pole upright too.
 */
export function seasonAt(seconds: number, light: number): { season: number; turning: number } {
  const amplitude = 1 - lockAt(seconds, light);
  const phase = ((seconds % YEAR) / YEAR) * Math.PI * 2;
  return { season: Math.sin(phase) * amplitude, turning: Math.cos(phase) * amplitude };
}

// ---------------------------------------------------------------------- the colours

/**
 * The colours of what eats light, by its kind and its star. Chlorophyll's green, or retinal's
 * purple; mats in the shallows bluer than leaves on land. Under an orange dwarf a little darker,
 * and under a red dwarf darker still, nearly black: a plant there takes every colour of light it
 * can get (Kiang 2007).
 */
export function leafColours(leaves: 'green' | 'purple', light: number): { mats: number; leaf: number; forest: number } {
  const green = leaves !== 'purple';
  const mats = green ? 0x3f9474 : 0x93589a;
  const leaf = green ? 0x4d7a33 : 0x7a4778;
  const forest = green ? 0x264a22 : 0x45244a;
  const dark = light < 0.5 ? 0.33 : light < 1.5 ? 0.78 : 1;
  return { mats: scale(mats, 0.4 + 0.6 * dark), leaf: scale(leaf, dark), forest: scale(forest, dark * 0.85) };
}

const SHEEN = 0xb8efe0;
const HAZE = 0xd38a45;

// ----------------------------------------------------------------------- the look

export interface WorldLifeLook {
  /** First Life's glints: how many doublings have shown (0..5), and how much of them is left. */
  glints: number;
  glintFade: number;
  /** A sheen in the shallows: how strong, how far round where life began (radians), its colour. */
  sheen: number;
  sheenReach: number;
  sheenColour: number;
  /** Mats along every coast, the shallows gone the colour of what eats light. */
  mats: number;
  matsColour: number;
  /** The orange haze of methane, and once it has cleared, the clear air and its blue limb. */
  haze: number;
  hazeColour: number;
  clear: number;
  /** The land rusting in the new oxygen. */
  rust: number;
  /** Ice towards the equator, from the freezes: 0 as ever, 1 the whole world. */
  ice: number;
  /** The seas deepening in colour, weed in the shallows, reefs on the shelves. */
  deep: number;
  weed: number;
  reefs: number;
  /** Cover on the land: how far from the coasts and up the rivers, the forests, the flowers. */
  cover: number;
  forest: number;
  flowers: number;
  leafColour: number;
  forestColour: number;
  /** On the night side: fire, then lights along the coasts and rivers. */
  fire: number;
  lights: number;
  /** How far a red dwarf's world has slowed towards facing its star for good. */
  lock: number;
  /** The year: +1 midsummer in the upper hemisphere, and how fast the season is turning. */
  season: number;
  turning: number;
  /** How far into Leaving, in rungs: 0 until it begins. */
  leaving: number;
}

const RUNG = {
  cells: rungIndexById('cells'),
  light: rungIndexById('light'),
  oxygen: rungIndexById('oxygen'),
  complexCells: rungIndexById('complexCells'),
  bodies: rungIndexById('bodies'),
  eyes: rungIndexById('eyes'),
  land: rungIndexById('land'),
  flowers: rungIndexById('flowers'),
  minds: rungIndexById('minds'),
  leaving: rungIndexById('leaving'),
};

/** The world's look, at a place on life's ladder. Pure: the same spec is the same world. */
export function worldLifeLook(spec: WorldLifeSpec): WorldLifeLook {
  const L = Math.max(0, spec.ladder);
  const colours = leafColours(spec.leaves, spec.light);
  const { season, turning } = seasonAt(spec.seconds, spec.light);
  const mats = across(L, RUNG.light, RUNG.light + 0.5);
  return {
    // The eight glints the moment left double once more over the first hours, and fade as the
    // sheen they began becomes all the shallows.
    glints: FIRST_LIFE_GLINTS + across(L, 0, 0.4),
    glintFade: 1 - across(L, RUNG.cells + 0.2, RUNG.light),
    // The sheen spreads from where it began until, by Light, it is in every shallow sea, and
    // then the mats take its place.
    sheen: (FIRST_LIFE_SHEEN + (1 - FIRST_LIFE_SHEEN) * across(L, 0, RUNG.cells + 0.3)) * (1 - mats),
    sheenReach: FIRST_LIFE_REACH + (Math.PI - FIRST_LIFE_REACH) * across(L, 0, RUNG.cells + 0.8),
    sheenColour: SHEEN,
    mats,
    matsColour: colours.mats,
    haze: across(L, RUNG.light + 0.05, RUNG.light + 0.6) * (1 - across(L, RUNG.oxygen, RUNG.oxygen + 0.3)),
    hazeColour: HAZE,
    clear: across(L, RUNG.oxygen, RUNG.oxygen + 0.35),
    rust: across(L, RUNG.oxygen + 0.05, RUNG.oxygen + 0.65),
    ice: freezeAt(L),
    deep: across(L, RUNG.complexCells, RUNG.complexCells + 0.6),
    weed: across(L, RUNG.bodies, RUNG.bodies + 0.5),
    reefs: across(L, RUNG.eyes, RUNG.eyes + 0.5),
    // Green from the coasts and up the rivers across all of Land, then the forests.
    cover: across(L, RUNG.land, RUNG.land + 0.9),
    forest: across(L, RUNG.land + 0.4, RUNG.flowers),
    flowers: across(L, RUNG.flowers, RUNG.flowers + 0.4),
    leafColour: colours.leaf,
    forestColour: colours.forest,
    fire: across(L, RUNG.minds, RUNG.minds + 0.25),
    lights: across(L, RUNG.minds + 0.75, RUNG.leaving + 0.2),
    lock: lockAt(spec.seconds, spec.light),
    season,
    turning,
    leaving: Math.max(0, L - RUNG.leaving),
  };
}

/** The look of a world with no life on it: every layer at rest. */
export const LIFELESS: WorldLifeLook = {
  glints: 0,
  glintFade: 0,
  sheen: 0,
  sheenReach: 0,
  sheenColour: SHEEN,
  mats: 0,
  matsColour: 0,
  haze: 0,
  hazeColour: HAZE,
  clear: 0,
  rust: 0,
  ice: 0,
  deep: 0,
  weed: 0,
  reefs: 0,
  cover: 0,
  forest: 0,
  flowers: 0,
  leafColour: 0,
  forestColour: 0,
  fire: 0,
  lights: 0,
  lock: 0,
  season: 0,
  turning: 0,
  leaving: 0,
};

/** Mix two packed colours, for the field's easing of a look's colours. */
export { mixRgb };
