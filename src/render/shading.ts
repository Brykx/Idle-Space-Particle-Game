import { STAGES, type BodyKind } from '../sim/stages';

/**
 * The GLSL that makes each stage an object rather than a picture of one.
 *
 * Every body is one quad. The fragment shader recovers the sphere's surface normal from the
 * fragment's own position -- `z = sqrt(1 - x^2 - y^2)` -- and everything else follows from
 * that normal, computed at the screen's resolution rather than baked into a texture at
 * start-up. So the terminator curves, the limb darkens, the surface turns, and none of it
 * stretches when the core grows.
 *
 * Each kind supplies one function:
 *
 *   vec4 shade(vec2 p, float d)
 *
 * where `p` is the fragment in body radii (so the body's surface is at |p| = 1, and the quad
 * reaches out to `uExtent` for anything that has an atmosphere, a corona or a disc around
 * it), and `d` is `length(p)`. It returns straight colour and coverage; `main` premultiplies.
 *
 * The house style is restraint. Everything turns slowly enough that you notice only by
 * looking away and back, nothing flickers, nothing is fully saturated, and every edge is soft
 * except the two the physics insists on: a black hole's shadow and its photon ring.
 */

/**
 * A black hole's disc, in M (G = c = 1): from the innermost stable orbit at 6 M out to here. Seen
 * from the side its edge is about 3.1 shadow radii out, which is where the field takes in what
 * falls into a hole.
 */
export const DISC_OUTER_M = 16;
/** The disc's outer edge in shadow radii, √27 M each. */
export const DISC_EDGE = DISC_OUTER_M / Math.sqrt(27);
/** Half-width of the hole's quad, in shadow radii: room for the disc and its lifted far side. */
export const HOLE_EXTENT = 3.8;
/** Novikov-Thorne's temperature profile at its peak, r = 49/6 M, for normalising it to 1 there. */
const NT_PEAK = Math.pow(49 / 6, -0.75) * Math.pow(1 / 7, 0.25);

/**
 * The temperatures the game's class colours stand for, M to O, and one cooler stop below them for
 * the far side of a heavy hole's disc, shifted redder than any star you can make.
 */
const CLASS_KELVIN = [3200, 4500, 5800, 6800, 9200, 16000, 32000];
const BELOW_M: [number, number] = [2000, 0xff4a1c];

/** GLSL for the colour of something at a temperature, in the game's own class colours. */
function classColourGlsl(): string {
  const classes = STAGES.filter((stage) => stage.spectral !== undefined).map((stage) => stage.look.core);
  const stops: Array<[number, number]> = [BELOW_M, ...classes.map((colour, i): [number, number] => [CLASS_KELVIN[i] ?? 32000, colour])];
  const rgb = (c: number): string =>
    `vec3(${glslFloat(((c >> 16) & 0xff) / 255)}, ${glslFloat(((c >> 8) & 0xff) / 255)}, ${glslFloat((c & 0xff) / 255)})`;
  const lines = [`vec3 classColour(float kelvin) {`, `  float l = log(max(kelvin, 1.0));`, `  vec3 c = ${rgb(stops[0]![1])};`];
  for (let i = 1; i < stops.length; i++) {
    const from = Math.log(stops[i - 1]![0]);
    const span = Math.log(stops[i]![0]) - from;
    lines.push(`  c = mix(c, ${rgb(stops[i]![1])}, clamp((l - ${glslFloat(from)}) / ${glslFloat(span)}, 0.0, 1.0));`);
  }
  lines.push('  return c;', '}');
  return lines.join('\n');
}

/** Upper-left and slightly towards the viewer. One light, for the whole ladder. */
const LIGHT = 'vec3(-0.52, -0.58, 0.63)';

/**
 * The rock's seed and the way it turns. Rounded Off hands a molten rock over to the world, and
 * the world draws the cooling seams with these, so they carry on across the handover in the
 * same places rather than jumping to a pattern of the world's own.
 */
const ROCK_SEED = 4.1;

/**
 * How each body that can be struck turns: its rate, in radians per second of the field's
 * clock, and how far its pole tilts towards the viewer. Shared with the code that marks where
 * something struck it, which has to make the same turn to put the mark on the right spot.
 */
export const SPIN = {
  // About two minutes a turn, a giant less than a minute and a half: slow enough to be calm and
  // quick enough to see. A surface sliding faster across the middle than at the edge is the
  // strongest sign there is that a disc is a ball, and at four or five minutes a turn it was
  // too slow to see, so the bodies read as painted.
  rock: [0.05, 0.5],
  world: [0.05, 0.38],
  gas: [0.075, 0.22],
  ember: [0.05, 0.2],
} as const;

export type StruckKind = keyof typeof SPIN;

/** A GLSL float literal: `0.5`, never `1`, which GLSL would read as an int. */
const glslFloat = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const turn = (kind: StruckKind): string => SPIN[kind].map(glslFloat).join(', ');

const ROCK_TURN = turn('rock');

const PREAMBLE = `#version 300 es
precision highp float;

in vec2 vUV;
out vec4 finalColor;

uniform float uTime;
uniform float uAlpha;
uniform float uFlash;
/** One screen pixel, in body radii. Every soft edge is this wide, so nothing ever aliases. */
uniform float uEdge;
/** Half-width of the quad, in body radii. */
uniform float uExtent;
uniform vec3 uTint;
uniform float uSeed;
/**
 * The colour of the light that falls on a body from outside, brightest channel 1: white, or a
 * rich cloud's star's, which is out of view beside its world and lights the world and its rocks.
 */
uniform vec3 uSun;

// The signature moments. Each kind reads only its own, and at rest each is at the value that
// leaves the body exactly as it always was.
/** A rock pulling itself round: 0 lumpy, 1 a sphere. And the heat of it, glowing in the seams. */
uniform float uRound;
uniform float uHeat;
/** A gas envelope still gathering round a planet: 1 is a whole gas giant. The planet's radius inside it, in body radii. */
uniform float uEnvelope;
uniform float uInner;
/** A star changing class: 1 when the new temperature has reached everywhere, and the colour it is replacing. */
uniform float uSweep;
uniform vec3 uFrom;
/** A planet's fork: how far its sea has risen or fallen, and how arid its land is. */
uniform float uSea;
uniform float uArid;
/** A gas giant's rings, for the shadow they cast on it: how strong, and how squashed the plane. */
uniform float uRingShade;
uniform float uRingSquash;
/**
 * Up to four impacts: where each struck, as a direction in body space (xyz), and how many
 * seconds ago (w). A negative age is no impact at all.
 */
uniform vec4 uScar0;
uniform vec4 uScar1;
uniform vec4 uScar2;
uniform vec4 uScar3;

const vec3 LIGHT = normalize(${LIGHT});
/**
 * What lights a night side: not the sun but the sky round it, the dust and the moons. Faint
 * and cool, and enough that the dark half of a body is still the dark half of a ball rather
 * than a bite out of the sky.
 */
const vec3 NIGHT = vec3(0.045, 0.052, 0.075);


/** Value noise. Hash from iq: cheap, seamless in 3D, and good enough under an fbm. */
float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i + vec3(0, 0, 0)), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

/**
 * Every octave has to be rotated as well as scaled.
 *
 * Value noise is built on an axis-aligned lattice, and stacking octaves that all share those
 * axes lines their features up: the lattice planes cut the sphere in the same places at every
 * scale and show through as straight creases. On a star it came out as a bright Y across the
 * disc. Turning each octave off-axis scatters the planes instead of stacking them.
 */
const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

float fbm2(vec3 p) {
  float s = noise(p) * 0.62;
  return (s + noise(ROT * p * 2.02 + vec3(0.13, 0.71, 0.29)) * 0.31) * 1.07;
}

/** A single ridged octave, for detail that only ever needed one. */
float crease(vec3 p) {
  return 1.0 - abs(2.0 * noise(p) - 1.0);
}

float fbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * noise(p);
    p = ROT * p * 2.02 + vec3(0.13, 0.71, 0.29);
    a *= 0.5;
  }
  return s * 1.14;
}

float fbm4(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = ROT * p * 2.02 + vec3(0.13, 0.71, 0.29);
    a *= 0.5;
  }
  return s * 1.07;
}

/**
 * Ridged noise: fold the value noise about its midpoint so the peaks become creases. It is
 * what turns a smear into cells -- a bright top with a dark lane around it, which is what
 * convection looks like from outside.
 */
float ridged3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * (1.0 - abs(2.0 * noise(p) - 1.0));
    p = ROT * p * 2.06 + vec3(0.37, 0.11, 0.83);
    a *= 0.5;
  }
  return s * 1.14;
}

/** An antialiased "inside radius r" test. */
float disc(float d, float r) {
  return 1.0 - smoothstep(r - uEdge, r + uEdge, d);
}

/** The whole trick: the sphere's normal, recovered from where the fragment is. */
vec3 sphereNormal(vec2 p, float d) {
  return vec3(p, sqrt(max(0.0, 1.0 - min(d * d, 1.0))));
}

/**
 * View space -> body space: tilt the pole towards the viewer, then spin about it.
 *
 * Returned as a matrix rather than applied to a vector, because the light has to make the
 * same trip. Shading a turning body in view space means its own features are lit from a
 * direction that drifts as it rotates; doing it in body space keeps the sun where it is.
 */
mat3 toBodyAt(float rate, float tilt, float seed) {
  float ct = cos(tilt), st = sin(tilt);
  mat3 T = mat3(1.0, 0.0, 0.0, 0.0, ct, st, 0.0, -st, ct);
  float a = uTime * rate + seed;
  float ca = cos(a), sa = sin(a);
  mat3 S = mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca);
  return S * T;
}

mat3 toBody(float rate, float tilt) {
  return toBodyAt(rate, tilt, uSeed);
}

/**
 * How much of an impact is at a point of the surface, in body space: 1 at its heart, falling
 * away over \`size\` radians, and spreading by \`spread\` radians a second as it ages. Fixed to
 * the surface, so a scar turns away with the body and comes back round.
 */
float scarAt(vec3 b, vec4 s, float size, float spread) {
  if (s.w < 0.0) return 0.0;
  float d = acos(clamp(dot(b, s.xyz), -1.0, 1.0));
  float r = size + spread * s.w;
  return exp(-(d * d) / (r * r));
}

/**
 * Struck rock: a crater glowing white-hot, cooling through orange to a dull red over half a
 * minute or so, in a blanket of darker ground thrown out round it that outlasts the glow. The
 * glow is the rock's own light, so it shows on the night side as well as the day.
 */
vec3 crater(vec3 col, vec3 b, vec4 s) {
  if (s.w < 0.0) return col;
  float blanket = scarAt(b, s, 0.22, 0.0008) * (1.0 - smoothstep(80.0, 160.0, s.w));
  col *= 1.0 - 0.55 * blanket;
  float heart = scarAt(b, s, 0.085, 0.0);
  vec3 hot = mix(vec3(1.0, 0.30, 0.07), vec3(1.0, 0.92, 0.72), exp(-s.w / 4.0));
  return col + hot * heart * exp(-s.w / 24.0) * 1.6;
}

vec3 craters(vec3 col, vec3 b) {
  return crater(crater(crater(crater(col, b, uScar0), b, uScar1), b, uScar2), b, uScar3);
}

/**
 * Struck cloud: a fireball for a moment, then a dark stain in the cloud deck that spreads
 * and slowly fades, as the fragments of a comet left on Jupiter in 1994.
 */
vec3 stain(vec3 col, vec3 b, vec4 s) {
  if (s.w < 0.0) return col;
  float dark = scarAt(b, s, 0.08, 0.0014) * (1.0 - smoothstep(90.0, 170.0, s.w));
  float fire = scarAt(b, s, 0.09, 0.0) * exp(-s.w / 1.6);
  return col * (1.0 - 0.85 * dark) + vec3(1.0, 0.82, 0.55) * fire * 1.6;
}

vec3 stains(vec3 col, vec3 b) {
  return stain(stain(stain(stain(col, b, uScar0), b, uScar1), b, uScar2), b, uScar3);
}

/**
 * How much of a ring system there is at a radius from the planet's centre, in its radii. The
 * rings draw it and the planet's shadow reads it, so the two cannot disagree: a few broad
 * rings of fine ringlets, a faint inner one, and a dark division between the two brightest.
 */
float ringDensity(float r) {
  if (r < 1.16 || r > 2.34) return 0.0;
  float d = smoothstep(1.16, 1.30, r) * (1.0 - smoothstep(2.18, 2.34, r));
  d *= mix(0.35, 1.0, smoothstep(1.30, 1.48, r));
  d *= 0.62 + 0.38 * noise(vec3(r * 41.0, 0.5, 1.7));
  d *= 0.78 + 0.22 * noise(vec3(r * 9.0, 3.1, 0.2));
  d *= 1.0 - 0.88 * exp(-pow((r - 1.88) / 0.04, 2.0));
  return d;
}
`;

const MAIN = `
void main() {
  vec2 p = (vUV * 2.0 - 1.0) * uExtent;
  vec4 c = shade(p, length(p));
  float a = clamp(c.a, 0.0, 1.0) * uAlpha;
  if (a <= 0.002) discard;
  // Pixi's blend factors assume premultiplied alpha, for both 'normal' and 'add'.
  finalColor = vec4(max(c.rgb, 0.0) * a, a);
}
`;

/** Dust: not a body yet, and the only kind with no surface to find. */
const MOTE = `
vec4 shade(vec2 p, float d) {
  float drift = uTime * 0.02;
  vec3 q = vec3(p * 1.5, drift);
  float n = mix(fbm3(q), fbm2(q * 2.3 + vec3(0.0, drift * 0.8, 0.0)), 0.45);

  // A cloud has no edge. The density simply runs out, and where it runs out is where the
  // stage ends -- which is the point of starting here.
  // Raising the noise to a power opens gaps in it. Without that the cloud fills in evenly
  // and reads as smoke rather than as an enormous number of separate specks.
  float density = exp(-d * d * 1.35) * (0.04 + pow(max(n, 0.0), 1.7) * 2.0);
  vec3 col = mix(uTint * 0.60, uTint * 1.15 + vec3(0.05), n);
  col += uFlash * 0.35 * uTint;
  return vec4(col, clamp(density, 0.0, 1.0) * 0.55);
}
`;

/**
 * Rock. The one kind the sphere impostor is wrong about, so the silhouette is displaced:
 * the surface sits at a radius that depends on which way you are looking, and craters and
 * grain are cut into it as a height field.
 */
const ROCK = `
float rockHeight(vec3 b) {
  return fbm4(b * 5.0) * 0.55 - ridged3(b * 2.6) * 0.80;
}

vec4 shade(vec2 p, float d) {
  if (d > 1.45) return vec4(0.0);
  mat3 M = toBody(${ROCK_TURN});

  // Guess the direction this pixel looks along, ask the lump field how far away the surface
  // is that way, and test against that instead of against a circle.
  vec3 gb = M * sphereNormal(p, min(d, 0.999));
  // Heavy enough, a rock's own gravity pulls the lumps down until it is round: the outline
  // relaxes to a circle and the relief slumps with it.
  float R = 1.0 + (fbm3(gb * 1.6) - 0.5) * 0.34 * (1.0 - uRound);
  float cov = disc(d, R);
  if (cov <= 0.0) return vec4(0.0);

  vec3 b = M * sphereNormal(p / R, min(d / R, 0.999));
  vec3 L = M * LIGHT;

  // Relief, from the gradient of the height field along two tangents. In body space, so the
  // craters keep being lit from the same side however far the rock has turned.
  vec3 t1 = normalize(cross(b, vec3(0.0, 1.0, 0.0)) + vec3(1e-3, 0.0, 0.0));
  vec3 t2 = cross(b, t1);
  float e = 0.045;
  float h = rockHeight(b);
  vec3 nb = normalize(
    b - (t1 * (rockHeight(b + t1 * e) - h) + t2 * (rockHeight(b + t2 * e) - h)) * 2.4 * (1.0 - 0.7 * uRound));

  // Regolith scatters back towards the light rather than falling off like a billiard ball,
  // which is why the moon is a flat disc at full and not a shaded ball.
  float diff = pow(clamp(dot(nb, L), 0.0, 1.0), 0.70);
  float ao = 0.70 + 0.30 * smoothstep(-0.45, 0.50, h);

  vec3 albedo = mix(uTint * 0.52, uTint * 1.08 + vec3(0.04), fbm3(b * 9.0));
  vec3 col = albedo * (diff * ao * uSun + NIGHT * ao);
  col += uFlash * 0.30 * albedo;

  // Pulling itself round melts it. The heat shows first along the creases, where the crust is
  // thinnest, and then as a dull glow through all of it; on the night side as much as the day,
  // because it is the rock's own light.
  if (uHeat > 0.0) {
    float seam = smoothstep(0.84, 0.97, crease(b * 3.4 + vec3(uSeed)));
    vec3 molten = vec3(1.0, 0.40, 0.10);
    col += molten * uHeat * (seam * 1.25 + 0.12 + 0.10 * uRound);
  }
  col = craters(col, b);
  return vec4(col, cov);
}
`;

/**
 * A world: ocean, land, ice where it is cold, and weather on its own clock. And, once there is
 * life on it, what life does to a world as seen from space: a few layers, each at rest until its
 * rung, and none of them read at all on a world with none.
 */
const WORLD = `
/** Where its coasts are: an offset into the noise, by its seed. 0 is the world it always was. */
uniform float uLand;
/**
 * 1 when life's own clock holds the ground's turn, at \`uTurn\` radians, so a red dwarf's world
 * can come to face its star for good; 0 when it turns on the field's clock, as every body does.
 */
uniform float uHeld;
uniform float uTurn;
/** Whether there is any life to draw. 0 skips everything below. */
uniform float uLife;
/** First Life's glints: where each is, in body space, and how bright, 0 for none. */
uniform vec4 uGlint[16];
uniform vec3 uGlintColour;
/** Where life began, in body space, and how far round it the sheen in the shallows has spread. */
uniform vec3 uSite;
uniform float uReach;
uniform float uSheen;
uniform vec3 uSheenColour;
/** Mats along every coast, the colour of what eats light. */
uniform float uMats;
uniform vec3 uMatsColour;
/** The orange haze of methane, and the clear air with its blue limb after it. */
uniform float uHaze;
uniform vec3 uHazeColour;
uniform float uClear;
/** The land rusting; the seas deepening; weed and reefs in the shallows. */
uniform float uRust;
uniform float uDeep;
uniform float uWeed;
uniform float uReefs;
/** The freezes: 0 the ice as ever, 1 to the equator. */
uniform float uIce;
/** Cover on the land, how far from the coasts; the forests; the flowers; and their colours. */
uniform float uCover;
uniform float uForest;
uniform float uFlowers;
uniform vec3 uLeafColour;
uniform vec3 uForestColour;
/** On the night side: fire, and then lights along the coasts and rivers. */
uniform float uFire;
uniform float uLights;
/** How far it has come to face its star for good; the season, and how fast it is turning. */
uniform float uLock;
uniform float uSeason;
uniform float uTurning;
/**
 * A sight on its surface: which (1 a bloom, 2 a milky sea, 3 an aurora, 4 lightning, 0 none),
 * where in body space and how strong (xyz, w), and how long it has been going, in seconds.
 */
uniform vec4 uWonder;
uniform float uWonderKind;
uniform float uWonderAge;

/** A sparse scatter of small soft points fixed to the surface, about \`size\` of a cell across. */
float specks(vec3 b, float cells, float chance, float size) {
  vec3 q = b * cells;
  vec3 id = floor(q);
  float h = hash(id + vec3(uLand));
  if (h > chance) return 0.0;
  vec3 at = vec3(hash(id + vec3(3.1, 0.7, 5.3)), hash(id + vec3(1.9, 4.4, 0.2)), hash(id + vec3(6.6, 2.8, 3.9)));
  float r = length(fract(q) - (0.2 + 0.6 * at));
  return 1.0 - smoothstep(size * 0.35, size, r);
}

/**
 * An aurora at body direction b: an oval of curtains round the pole, pushed out by a strong
 * wind from the star until it comes over the night side's limb. Green low down, a little red
 * above, and the curtains drift along the oval.
 */
vec3 auroraAt(vec3 b, vec3 pole, float age) {
  float from = acos(clamp(dot(b, pole), -1.0, 1.0));
  float wobble = 0.05 * noise(b * 3.0 + vec3(age * 0.015));
  float ring = exp(-pow((from - 0.62 - wobble) / 0.055, 2.0));
  float curtains = 0.30 + 0.70 * smoothstep(0.30, 0.80, noise(vec3(b.x * 14.0, b.y * 3.0, b.z * 14.0) + vec3(age * 0.04, 0.0, 0.0)));
  vec3 colour = mix(vec3(0.30, 1.0, 0.55), vec3(0.85, 0.35, 0.45), smoothstep(0.58, 0.70, from - wobble) * 0.4);
  return colour * ring * curtains;
}

vec4 shade(vec2 p, float d) {
  vec3 n = sphereNormal(p, min(d, 1.0));
  float mu = max(n.z, 0.0);
  float ndl = dot(n, LIGHT);

  // Air reaches past the ground, so the glow is computed everywhere and the surface only
  // inside the limb. It is brightest where you are looking through the most lit atmosphere.
  float t = max(0.0, d - 1.0);
  // A hazy sky is a deeper one.
  float air = exp(-t * 10.0 / (1.0 + 0.5 * uHaze * uLife));
  vec3 sky = mix(uTint * 0.5, vec3(0.42, 0.62, 0.95), 0.62);
  if (uLife > 0.0) {
    // Oxygen clears the air, and clear air scatters blue: the limb Earth has. Before it, a haze
    // of methane, orange, as Titan's is (Arney 2016).
    sky = mix(sky, vec3(0.26, 0.52, 1.0), uClear * 0.55);
    sky = mix(sky, uHazeColour, uHaze * 0.8);
  }
  // The air is lit by the star, so it is the star's colour too.
  sky *= uSun;
  vec3 glow = sky * air * (0.10 + 0.95 * smoothstep(-0.28, 0.55, ndl));

  float cov = disc(d, 1.0);
  mat3 M = toBodyAt(${glslFloat(SPIN.world[0])} * (1.0 - uHeld), ${glslFloat(SPIN.world[1])}, mix(uSeed, uTurn, uHeld));
  // An aurora's curtains stand high above the ground, so where its oval comes over the limb
  // they show against the dark beyond it, as they do from orbit.
  if (uLife > 0.0 && uWonderKind > 2.5 && uWonderKind < 3.5 && d > 0.985 && t < 0.1) {
    float over = (1.0 - smoothstep(-0.14, 0.05, ndl)) * exp(-t * 26.0);
    vec3 above = auroraAt(M * n, uWonder.xyz, uWonderAge) * uWonder.w * over;
    float a = air * 0.55 * (1.0 - cov);
    // Light added outside the limb, where the glow is mostly see-through.
    glow += above / max(a + cov, 0.04);
  }
  if (cov <= 0.0) return vec4(glow, air * 0.55);

  vec3 b = M * n;
  float lat = abs(b.y);
  vec3 Lb = M * LIGHT;
  float place = uSeed + uLand;

  // The fork: an ocean world raises the sea until only the high ground is left, and a desert
  // drains it to a few basins, dries the land to sand and stone, and thins the ice and cloud.
  float land = fbm4(b * 2.1 + vec3(place));
  float shelf = smoothstep(0.46 + uSea, 0.51 + uSea, land);
  float high = smoothstep(0.58 + uSea * 0.5, 0.74 + uSea * 0.5, land);
  float shoal = smoothstep(0.40 + uSea, 0.48 + uSea, land);

  vec3 deepSea = uTint * 0.30 + vec3(0.01, 0.05, 0.13);
  vec3 shallow = uTint * 0.52 + vec3(0.02, 0.12, 0.18);
  vec3 soil = mix(uTint * 0.70 + vec3(0.09, 0.09, 0.02), vec3(0.74, 0.57, 0.36), uArid);
  vec3 stone = mix(uTint * 0.60 + vec3(0.06, 0.05, 0.04), vec3(0.56, 0.40, 0.28), uArid);
  soil = mix(soil, stone, uArid * smoothstep(0.35, 0.75, fbm3(b * 6.0 + vec3(place))) * 0.6);

  // What decides where the ice is: latitude on a world that turns, and on one that faces its
  // star for good, how far a place is from under it. Its night side freezes, and its day side
  // keeps one round open sea, an eyeball looking at its star.
  float cold = lat;
  float iceLine = 0.62;
  float snow = 0.0;
  // How near a place is to water, on land: the coasts, and up the rivers.
  float inland = land - (0.485 + uSea);
  float river = 0.0;
  if (uLife > 0.0) {
    cold = mix(lat, 0.8 * (1.0 - max(dot(b, Lb), 0.0)), uLock);
    // The freezes bring the ice down to the equator, and the seasons move it: further towards
    // the equator in a hemisphere's winter, back in its summer.
    // Which hemisphere: +1 the one whose pole is up the screen, eased across the equator.
    float hemi = -clamp(b.y * 3.0, -1.0, 1.0);
    float summer = uSeason * hemi;
    iceLine = mix(0.62, -0.32, smoothstep(0.0, 0.85, uIce)) + 0.06 * summer;
    // Snow on land reaches further than the sea ice, in winter.
    snow = shelf * max(0.0, -summer) * smoothstep(iceLine - 0.2, iceLine, cold) * 0.7;
    river = smoothstep(0.80, 0.96, crease(b * 6.2 + vec3(place * 1.3))) * (1.0 - high) * shelf;

    // The seas: a sheen where life began, spreading until it is in every shallow sea; then mats
    // the colour of what eats light along every coast, with mounds of it at the shore; the open
    // sea deepening; weed in the shallows, red, brown and green; reefs on the warm shelves.
    float wet = shoal * (1.0 - shelf);
    float shore = wet * smoothstep(0.44 + uSea, 0.485 + uSea, land);
    float from = acos(clamp(dot(b, uSite), -1.0, 1.0));
    float reach = uReach * (0.8 + 0.4 * noise(b * 7.0 + vec3(place)));
    // The sheen is a film on the water: it takes its colour, and catches the light.
    float sheen = clamp(uSheen * (1.0 - smoothstep(reach * 0.6, reach, from)) * (wet + shore * 0.5) * 1.3, 0.0, 1.0);
    shallow = mix(shallow, uSheenColour * 0.8, sheen * 0.75);
    shallow = mix(shallow, uMatsColour, uMats * (0.38 + 0.4 * smoothstep(0.44 + uSea, 0.48 + uSea, land)));
    deepSea = mix(deepSea, vec3(0.010, 0.040, 0.150), uDeep * 0.75);
    float weed = fbm3(b * 13.0 + vec3(place * 1.7));
    vec3 weedColour = mix(mix(vec3(0.34, 0.12, 0.09), vec3(0.32, 0.24, 0.09), smoothstep(0.35, 0.55, weed)), uMatsColour, smoothstep(0.55, 0.75, weed));
    shallow = mix(shallow, weedColour, uWeed * smoothstep(0.38, 0.62, weed) * 0.45);
    float reef = (1.0 - smoothstep(0.0, 0.012, abs(land - (0.425 + uSea)))) * (1.0 - smoothstep(0.30, 0.50, lat));
    shallow = mix(shallow, vec3(0.44, 0.84, 0.80), uReefs * reef * smoothstep(0.4, 0.6, noise(b * 19.0 + vec3(place))) * 0.6);
    // Busy seas: the open ocean mottled with what lives in it.
    deepSea *= 1.0 + uReefs * 0.10 * (fbm3(b * 5.0 + vec3(place * 2.3)) - 0.5);
    // Oxygen rusts the land, as it rusted Earth's.
    vec3 rust = vec3(0.56, 0.31, 0.20);
    soil = mix(soil, rust, uRust * 0.38);
    stone = mix(stone, rust * 0.85, uRust * 0.22);
    shallow = mix(shallow, uMatsColour * 0.55, uMats * 0.6 * smoothstep(0.7, 0.85, noise(b * 34.0 + vec3(place))) * shore);
  }
  vec3 ground = mix(mix(deepSea, shallow, shoal), mix(soil, stone, high), shelf);

  // A plankton bloom: turquoise swirls on the open sea, drawn out by its eddies, as satellites
  // see them every spring. It is the sea's colour, so it is lit like the sea.
  if (uLife > 0.0 && uWonderKind > 0.5 && uWonderKind < 1.5) {
    float from = acos(clamp(dot(b, uWonder.xyz), -1.0, 1.0));
    float drift = uWonderAge * 0.004;
    float eddy = fbm3(b * 4.5 + vec3(place * 3.1 + drift));
    float swirl = noise(b * 15.0 + vec3(eddy * 3.4, drift, -eddy * 2.1));
    float strands = smoothstep(0.42, 0.62, swirl) * (1.0 - smoothstep(0.70, 0.92, swirl));
    float bloomed = (1.0 - smoothstep(0.16, 0.36 + 0.08 * eddy, from)) * (1.0 - shelf) * uWonder.w;
    vec3 bloom = mix(vec3(0.16, 0.52, 0.56), vec3(0.50, 0.86, 0.80), strands);
    ground = mix(ground, bloom, bloomed * (0.30 + 0.45 * strands));
  }

  if (uLife > 0.0 && uCover > 0.0) {
    // Cover, from the coasts and up the rivers, further the longer there has been life on land,
    // and darker where it is wet. Never on the mountains, the deserts or the ice. On a desert
    // world only along a few coasts and round its pools.
    float near = inland - river * 0.22 * uCover;
    float spread = uCover * 0.26;
    float cover = shelf * (1.0 - smoothstep(spread * 0.55, spread + 0.012, near)) * (1.0 - high * 0.85);
    float few = smoothstep(0.52, 0.66, fbm3(b * 2.4 + vec3(place * 0.7))) * (1.0 - smoothstep(0.0, 0.035, near));
    cover *= mix(1.0, few, uArid);
    // The dry heart of a continent, at the latitudes the deserts are at.
    cover *= 1.0 - (1.0 - uArid) * smoothstep(0.10, 0.20, inland) * smoothstep(0.18, 0.30, lat) * (1.0 - smoothstep(0.42, 0.55, lat)) * 0.8;
    float wetness = max(1.0 - smoothstep(0.0, 0.04, inland), river);
    float woods = uForest * smoothstep(0.35, 0.6, fbm3(b * 4.6 + vec3(place * 0.9))) * (1.0 - high);
    vec3 leaf = mix(uLeafColour, uForestColour, clamp(wetness * 0.45 + woods, 0.0, 1.0));
    // The year: away from the tropics, the cover browns and thins in a hemisphere's winter.
    float hemi = -clamp(b.y * 3.0, -1.0, 1.0);
    float summer = uSeason * hemi;
    float spring = uTurning * hemi;
    float temperate = smoothstep(0.22, 0.50, lat);
    float winter = max(0.0, -summer) * temperate;
    leaf = mix(leaf, vec3(0.40, 0.34, 0.24) * (0.6 + 0.4 * length(uLeafColour) / 0.6), winter * 0.55);
    // Flowers: the cover takes colour in spring, and turns in the autumn.
    float flowers = uFlowers * temperate * smoothstep(0.55, 0.75, noise(b * 21.0 + vec3(place)));
    leaf = mix(leaf, vec3(0.86, 0.72, 0.70), flowers * max(0.0, spring) * (1.0 - winter) * 0.55);
    leaf = mix(leaf, vec3(0.70, 0.38, 0.13), uFlowers * woods * temperate * max(0.0, -spring) * max(0.0, summer + 0.3) * 0.5);
    ground = mix(ground, leaf, cover * (1.0 - 0.35 * winter));
  }

  // Ice where it is cold: at the poles, and anywhere high enough to be cold on its own.
  float freeze = smoothstep(0.0, 0.85, uIce) * uLife;
  float ice = clamp(smoothstep(iceLine, iceLine + 0.26, cold) + high * 0.30 + snow, 0.0, 1.0);
  // Frozen over, it is not one white: sea ice is bluer and cracked, snow on the land greyer
  // where the rock shows through.
  vec3 white = vec3(0.90, 0.94, 1.0);
  white = mix(white, mix(vec3(0.80, 0.87, 0.96), vec3(0.84, 0.84, 0.86), shelf), freeze * smoothstep(0.35, 0.75, noise(b * 9.0 + vec3(place * 1.9))) * 0.8);
  ground = mix(ground, white, ice * mix(0.8, 0.94, freeze) * (1.0 - 0.75 * uArid * (1.0 - freeze)));

  // Relief: land rising towards the light catches it, and land falling away is in its own
  // shade. Strongest near the terminator, where the light comes in low, which is where you see
  // the shape of a world from orbit. One more look at the height, a step towards the sun.
  vec3 Lt = normalize(Lb - dot(Lb, b) * b + vec3(1e-4, 0.0, 0.0));
  float rise = fbm4((b + Lt * 0.03) * 2.1 + vec3(place)) - land;
  float graze = 1.0 - smoothstep(0.05, 0.85, abs(ndl));
  ground *= clamp(1.0 + rise * 11.0 * shelf * (0.3 + 0.7 * graze), 0.7, 1.3);

  // Cloud turns slower than the ground under it. That difference is most of what stops a
  // planet reading as painted. A frozen world is a dry one, with less of it.
  float cloud = smoothstep(0.50, 0.70, fbm4(toBody(0.036, 0.38) * n * 2.7 + vec3(place * 2.0))) * (1.0 - 0.7 * uArid) * (1.0 - 0.5 * freeze);
  ground = mix(ground, vec3(0.97), cloud * 0.82);

  // Water is a mirror at a glancing angle. Land is not, and cloud and ice are in the way.
  float spec = pow(max(0.0, dot(n, normalize(LIGHT + vec3(0.0, 0.0, 1.0)))), 46.0)
    * (1.0 - shelf) * (1.0 - cloud) * (1.0 - ice * freeze) * 0.55;

  float diff = pow(clamp((ndl + 0.07) / 1.07, 0.0, 1.0), 0.9);
  float limb = mix(1.0, pow(mu, 0.35), 0.40);

  vec3 col = ground * (diff * limb * uSun + NIGHT * 0.8) + vec3(spec) * uSun * smoothstep(-0.1, 0.3, ndl);
  // The rim is the atmosphere seen edge on, so it is thickest and brightest at the limb.
  col += sky * pow(1.0 - mu, 3.4) * (0.22 + clamp(ndl + 0.3, 0.0, 1.0)) * 0.95 * (1.0 + 0.35 * uClear * uLife);
  col += uFlash * 0.30 * ground;

  if (uLife > 0.0) {
    // The haze lies over everything, thickest at the limb, and hides the ground under it.
    vec3 hazeLit = uHazeColour * uSun * (diff * 0.85 + 0.05);
    col = mix(col, hazeLit, uHaze * (0.40 + 0.35 * pow(1.0 - mu, 2.0)));

    // Life's own light. First Life's glints, on the day side and the night side alike.
    float r = max(uEdge * 0.75, 0.010);
    for (int i = 0; i < 16; i++) {
      vec4 g = uGlint[i];
      if (g.w <= 0.0) continue;
      float c = dot(b, g.xyz);
      if (c < 0.985) continue;
      float a2 = 2.0 * (1.0 - c);
      col += uGlintColour * g.w * (exp(-a2 / (r * r)) * 0.55 + exp(-a2 / (r * r * 8.0)) * 0.10);
    }
    // And on the night side, fire on the dry land, and then the lights of towns along the coasts
    // and the rivers, thickest where the land meets the water.
    float dark = 1.0 - smoothstep(-0.14, 0.05, ndl);
    if (dark > 0.0 && uFire + uLights > 0.0) {
      float dry = shelf * (1.0 - ice) * (1.0 - high);
      float wetness = max(1.0 - smoothstep(0.0, 0.05, inland), river);
      float fire = specks(b, 30.0, 0.05, 0.22) * dry * (1.0 - wetness * 0.5) * (1.0 - smoothstep(0.35, 0.6, lat));
      float towns = specks(b, 38.0, 0.05 + 0.40 * wetness * wetness, 0.26) * shelf * (1.0 - ice);
      float sprawl = shelf * wetness * (1.0 - ice) * smoothstep(0.45, 0.8, noise(b * 16.0 + vec3(place)));
      vec3 own = vec3(1.0, 0.42, 0.10) * fire * uFire * 0.9 * (1.0 - uLights * 0.6)
        + vec3(1.0, 0.80, 0.48) * (towns * 1.7 + sprawl * 0.28) * uLights;
      col += own * dark * (1.0 - cloud * 0.7);
    }

    // The sights that are light of their own, on the night side.
    if (uWonderKind > 1.5) {
      float from = acos(clamp(dot(b, uWonder.xyz), -1.0, 1.0));
      if (uWonderKind < 2.5) {
        // A milky sea: the water itself glowing, softly and evenly, for mile after mile, in
        // long streaks where the currents have drawn it out.
        float edge = 0.30 + 0.10 * fbm3(b * 3.0 + vec3(place * 1.7));
        float streaks = 0.65 + 0.35 * noise(vec3(b.x * 26.0, b.y * 7.0, b.z * 26.0) + vec3(place));
        float glowing = (1.0 - smoothstep(edge * 0.45, edge, from)) * (1.0 - shelf) * streaks;
        col += vec3(0.45, 0.80, 1.0) * glowing * uWonder.w * dark * (1.0 - cloud * 0.6) * 0.30;
      } else if (uWonderKind < 3.5) {
        col += auroraAt(b, uWonder.xyz, uWonderAge) * uWonder.w * (dark * 0.9 + 0.04) * 0.9;
      } else {
        // Lightning: a stroke lighting the cloud round it from inside, and the storm round it a
        // little.
        float r = 0.07;
        float stroke = (exp(-from * from / (r * r)) + 0.2 * exp(-from * from / (r * r * 9.0)))
          * (0.55 + 0.45 * noise(b * 40.0 + uWonder.xyz * 17.0));
        col += vec3(0.80, 0.86, 1.0) * uWonder.w * stroke * (0.45 + 0.55 * cloud) * dark * 1.5;
      }
    }
  }

  // A protoplanet is born molten. Rounded Off hands it over still glowing along the seams the
  // rock had, in the same places, and it cools while you watch into the world it will be.
  if (uHeat > 0.0) {
    vec3 rb = toBodyAt(${ROCK_TURN}, ${ROCK_SEED.toFixed(1)}) * n;
    float seam = smoothstep(0.84, 0.97, crease(rb * 3.4 + vec3(${ROCK_SEED.toFixed(1)})));
    col += vec3(1.0, 0.40, 0.10) * uHeat * (seam * 1.1 + 0.10);
  }
  col = craters(col, b);
  return vec4(mix(glow, col, cov), max(cov, air * 0.55));
}
`;

/**
 * A gas giant. The belts are not drawn: they fall out of sampling the cloud noise seven
 * times more finely in latitude than in longitude, and a latitude-dependent shear drags
 * their edges into curls the way real zonal jets do.
 */
const GAS = `
float clouds(vec3 b, vec3 flow) {
  float warp = fbm3(b * 2.2 + flow) - 0.5;
  return fbm4(vec3(b.x * 0.70, b.y * 7.0 + warp * 1.55, b.z * 0.70) + flow);
}

vec4 shade(vec2 p, float d) {
  float t = max(0.0, d - 1.0);
  float air = exp(-t * 13.0) * uEnvelope;
  vec3 haze = uTint * 0.45 + vec3(0.30, 0.43, 0.60);

  vec3 n = sphereNormal(p, min(d, 1.0));
  float ndl = dot(n, LIGHT);
  vec3 glow = haze * air * (0.10 + 0.9 * smoothstep(-0.3, 0.5, ndl));

  float cov = disc(d, 1.0);
  if (cov <= 0.0) return vec4(glow, air * 0.45);

  // An envelope still gathering is gas, not yet a cloud deck: you see the planet through it,
  // and see the most of it at the limb, where a line of sight crosses the most gas. Inside the
  // planet's own disc the line stops at its surface. Near the end the haze closes into the
  // deck a gas giant shows, limb and all.
  float env = 1.0;
  if (uEnvelope < 1.0) {
    float front = sqrt(max(0.0, 1.0 - d * d));
    float path = d < uInner ? front - sqrt(max(0.0, uInner * uInner - d * d)) : 2.0 * front;
    env = mix(1.0 - exp(-path * uEnvelope * 14.0), 1.0, smoothstep(0.75, 1.0, uEnvelope));
  }

  mat3 M = toBody(${turn('gas')});
  vec3 b = M * n;
  vec3 L = M * LIGHT;
  float mu = max(n.z, 0.0);

  // Differential rotation: fastest at the equator, near still at the poles.
  vec3 flow = vec3(0.0, 0.0, uTime * 0.013 * (1.0 - 1.6 * b.y * b.y));
  float cloud = clouds(b, flow);

  // One extra tap in latitude gives the belts relief, so they self-shadow at the terminator.
  vec3 nb = normalize(b + vec3(0.0, (clouds(b + vec3(0.0, 0.03, 0.0), flow) - cloud) * 0.45, 0.0));

  // Wrap lighting: a deep atmosphere scatters light past the geometric terminator, so the
  // day/night line on a gas giant is a gradient rather than the knife edge a rock has.
  float diff = pow(clamp((dot(nb, L) + 0.18) / 1.18, 0.0, 1.0), 0.85);
  float limb = mix(1.0, pow(mu, 0.42), 0.55);

  vec3 deep = uTint * 0.44;
  vec3 pale = uTint * 1.16 + vec3(0.05);
  vec3 crest = uTint * 1.55 + vec3(0.14);
  vec3 albedo = mix(deep, pale, smoothstep(0.34, 0.60, cloud));
  albedo = mix(albedo, crest, smoothstep(0.62, 0.78, cloud));

  // A storm, fixed in body space, so it turns out of view and comes back.
  vec3 spot = normalize(vec3(0.58, -0.30, 0.76));
  float sd = distance(vec3(b.x, b.y * 2.4, b.z), vec3(spot.x, spot.y * 2.4, spot.z));
  albedo = mix(albedo, uTint * 1.45 + vec3(0.11, 0.04, 0.0), smoothstep(0.60, 0.14, sd) * 0.75);

  vec3 col = stains(albedo * (diff * limb + NIGHT), b);

  // The rings' shadow: follow the light from this point of the cloud tops to the ring plane,
  // and see how much ring is in the way. On Saturn it is the dark band you see before you have
  // noticed the rings at all.
  if (uRingShade > 0.0) {
    float rs = uRingSquash;
    float rc = sqrt(max(0.0, 1.0 - rs * rs));
    vec3 S = vec3(p, sqrt(max(0.0, 1.0 - min(d * d, 1.0))));
    vec3 N = vec3(0.0, -rc, rs);
    float towards = dot(LIGHT, N);
    if (abs(towards) > 1e-3) {
      float t = -dot(S, N) / towards;
      if (t > 0.0) {
        vec3 H = S + t * LIGHT;
        col *= 1.0 - 0.72 * ringDensity(length(vec2(H.x, dot(H, vec3(0.0, rs, rc))))) * uRingShade;
      }
    }
  }

  col += haze * pow(1.0 - mu, 3.2) * (0.28 + 1.25 * clamp(dot(n, LIGHT) + 0.35, 0.0, 1.0));
  col += uFlash * 0.35 * (albedo + vec3(0.2));
  return vec4(mix(glow, col, cov), max(cov * env, (1.0 - cov) * air * 0.45));
}
`;

/**
 * A brown dwarf. The important thing is that there is no terminator: it is lit from inside,
 * so the disc is brightest where you look straight down into it and fades towards the limb,
 * which is the opposite of everything above it on the ladder.
 */
const EMBER = `
vec4 shade(vec2 p, float d) {
  float t = max(0.0, d - 1.0);
  float halo = exp(-t * 13.0);
  vec3 emberGlow = (uTint * 1.1 + vec3(0.18, 0.02, 0.0)) * halo * 0.20;

  float cov = disc(d, 1.0);
  if (cov <= 0.0) return vec4(emberGlow, halo * 0.30);

  vec3 n = sphereNormal(p, min(d, 1.0));
  mat3 M = toBody(${turn('ember')});
  vec3 b = M * n;

  // What you see is how much glowing atmosphere you are looking through.
  float depth = pow(max(n.z, 0.0), 1.15);

  vec3 flow = vec3(0.0, 0.0, uTime * 0.008 * (1.0 - 1.4 * b.y * b.y));
  float warp = fbm3(b * 2.4 + flow) - 0.5;
  float cloud = fbm4(vec3(b.x * 0.8, b.y * 4.6 + warp * 1.3, b.z * 0.8) + flow);

  // Silicate weather: mineral cloud, cool enough to be opaque, drifting across the heat.
  vec3 hot = uTint * 1.25 + vec3(0.26, 0.04, 0.0);
  vec3 cool = uTint * 0.12 + vec3(0.02, 0.0, 0.01);
  vec3 col = stains(mix(hot, cool, smoothstep(0.34, 0.66, cloud)) * (0.08 + depth * 0.78), b);
  col += uFlash * 0.40 * hot;
  return vec4(mix(emberGlow, col, cov), max(cov, halo * 0.30));
}
`;

/**
 * A star.
 *
 * Four things do the work, and all four are real: granulation (the tops of convection cells),
 * limb darkening (you see shallower, cooler gas at the edge), starspots (cool, magnetically
 * held, carried round as the star turns), and faculae (the bright walls of the granules,
 * which only show up near the limb where you are looking sideways into them). Outside the
 * surface there is a thin chromosphere and a corona that fans out further in some directions
 * than others.
 *
 * Everything moves, nothing flickers. The granules churn over about a minute; the spots take
 * several minutes to cross the disc.
 */
const STAR = `
/**
 * Starspots sit in two activity belts either side of the equator, and each is a dark umbra
 * inside a softer penumbra -- the same structure as a sunspot, at the same rough contrast.
 */
float spotField(vec3 b) {
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float lon = uSeed * 3.1 + fi * 2.37;
    float lat = (mod(fi, 2.0) < 1.0 ? 0.30 : -0.26) + fi * 0.04;
    vec3 c = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
    float dd = distance(b, c);
    s = max(s, smoothstep(0.30, 0.11, dd) * 0.55 + smoothstep(0.14, 0.04, dd) * 0.45);
  }
  return clamp(s, 0.0, 1.0);
}

vec4 shade(vec2 p, float d) {
  // A change of class. The new temperature comes up from the middle of the disc and spreads to
  // the limb and then out through the corona, along a front as uneven as the convection
  // carrying it; everything below reads the colour here, so the granules and spots change
  // with it.
  vec3 tint = uTint;
  if (uSweep < 1.0) {
    float reach = d < 1.0 ? 1.0 - sqrt(1.0 - d * d) : 1.0 + (d - 1.0) * 0.5;
    float front = uSweep * 1.95 - 0.25 + (fbm2(vec3(p * 2.6, uSeed)) - 0.5) * 0.35;
    tint = mix(uFrom, uTint, 1.0 - smoothstep(front - 0.12, front + 0.12, reach));
  }

  float t = max(0.0, d - 1.0);
  float ang = atan(p.y, p.x);

  // How hot the star is, read from its own colour: 0 for a red dwarf, about 0.4 for the Sun,
  // 1 for a blue supergiant. The colours are blackbody colours, so this is the temperature in
  // all but units, and everything below that should change along the main sequence reads it.
  float heat = smoothstep(-0.75, 0.40, tint.b - tint.r);

  // The corona reaches further along some directions than others, and the pattern turns
  // over slowly enough that you only notice by looking away and back.
  // Both of these depend only on the angle, but they are evaluated per pixel over the whole
  // quad -- and the quad outside the star is several times the area of the star. It is the
  // most expensive part of the most expensive body, so the corona gets one cheap fbm and the
  // prominences get a single octave, and the falloff is steep enough to fit a smaller quad.
  float fan = fbm2(vec3(cos(ang) * 2.6, sin(ang) * 2.6, uTime * 0.012 + uSeed));
  float corona = exp(-t * mix(9.0, 3.2, fan)) * 0.34;
  // The chromosphere is a thin skin, faint in white light. Drawn bright, it put a lit rim round
  // a limb that should be the darkest part of the disc, and the star read as a flat plate.
  float chromo = exp(-t * 26.0) * 0.20;

  // Prominences: loops of cooler gas held up off the surface by the magnetic field, which
  // is why they cluster in a few places round the limb instead of ringing it evenly.
  float arch = smoothstep(0.50, 0.84, noise(vec3(cos(ang) * 3.6, sin(ang) * 3.6, uTime * 0.018 + uSeed * 3.0)));
  float loops = arch * exp(-t * 14.0) * 0.70;

  // Hot stars blow their gas away as a wind rather than holding it up in loops, so the
  // prominences thin out towards the blue end and what light there is shifts blue with them.
  loops *= 1.0 - 0.7 * heat;
  vec3 hotAir = tint * 1.15 + mix(vec3(0.22, 0.09, 0.02), vec3(0.02, 0.06, 0.18), heat);
  vec3 flame = tint * 0.85 + mix(vec3(0.30, 0.02, 0.0), vec3(0.04, 0.06, 0.20), heat);
  vec3 outer = hotAir * (corona + chromo) + flame * loops;
  float outerA = clamp(corona * 0.9 + chromo + loops * 0.8, 0.0, 1.0);

  float cov = disc(d, 1.0);
  if (cov <= 0.0) return vec4(outer, outerA);

  vec3 n = sphereNormal(p, min(d, 1.0));
  // About three minutes a turn, so the spots are carried across the face while you watch and
  // foreshorten as they near the limb.
  vec3 b = toBody(0.035, 0.22) * n;
  float mu = max(n.z, 1e-3);

  // Granulation. Two scales, drifting in different directions, so the surface is never
  // still and never twitches.
  // The fine scale is a single ridged octave: it is detail on top of detail, and three
  // octaves of it cost more than the whole rest of the star for something nobody can see.
  float g = mix(ridged3(b * 9.0 + vec3(0.0, uTime * 0.05, 0.0)),
                crease(b * 20.0 - vec3(uTime * 0.04, 0.0, 0.0)), 0.45);
  // Supergranulation: a far larger, far slower cell pattern underneath the small one. It is
  // what stops the surface reading as an evenly dimpled ball.
  g *= 0.62 + noise(b * 2.6 + vec3(0.0, uTime * 0.008, 0.0)) * 0.82;

  // Limb darkening, the real law: I(mu)/I(0) = 1 - u(1 - mu), u about 0.6 in the visible.
  // It is the reason the edge of the Sun looks like an edge at all.
  float limb = 1.0 - 0.68 * (1.0 - mu);
  float faculae = smoothstep(0.55, 0.92, fbm2(b * 7.0 + vec3(uSeed))) * (1.0 - mu) * 0.30;

  // A hot star has a radiative envelope and no surface convection: the granules fade out
  // towards the blue end and so do the spots, which is why a blue giant is smooth next to a
  // red dwarf. Faded towards their mean rather than to nothing, so the disc keeps its weight.
  float cool = 1.0 - heat;
  float grain = mix(g, 0.5, heat * 0.85);
  // And the granules fade out towards the limb, where you look across them at a grazing angle
  // through more gas: textured in the middle and smooth at the edge, as a ball is.
  float texture = smoothstep(0.04, 0.6, mu);
  float bright = limb * mix(0.94, 0.76 + grain * 0.44, texture) * (1.0 - spotField(b) * 0.72 * cool * cool) + faculae * cool;

  // A star's colour is its temperature, and the limb is genuinely cooler than the centre --
  // you are looking at shallower, cooler gas. So the ramp runs from ember red at the edge
  // through the stage's own colour to near-white in the hottest granules, multiplied by the
  // tint rather than mixed towards it, which keeps a red dwarf red and a supergiant amber
  // while giving all three the same physics.
  //
  // How far the limb reddens depends on the temperature too. On a red dwarf the cooler gas is
  // ember red; on the Sun it is only gold; on a blue star the whole ramp stays near white,
  // and multiplying a blue tint by the red dwarf's ramp is what made one look beige.
  vec3 cold = tint * mix(vec3(0.80, 0.30, 0.09), vec3(0.80, 0.80, 0.92), heat);
  vec3 warm = tint * mix(vec3(1.12, 0.82, 0.44), vec3(1.0, 1.0, 1.04), heat);
  vec3 hot = mix(tint, vec3(1.0), 0.50) * 1.05;
  vec3 col = bright < 0.56
    ? mix(cold, warm, smoothstep(0.16, 0.58, bright))
    : mix(warm, hot, smoothstep(0.54, 1.06, bright));

  // The exposure matters more here than anywhere else on the ladder. A star is the one body
  // bright enough to clip, and everything worth looking at -- the granules, the spots, the
  // limb itself -- lives in the top fifth of the range that clipping throws away.
  // Hotter stars are also brighter for their size, which is the other half of a blackbody.
  col *= mix(0.14 + bright * 0.62, 0.26 + bright * 0.74, heat);
  // What it just swallowed brightens it, less so the hotter it already is: a white star is
  // near the top of the range already, and the same flash on it only clips.
  col += uFlash * 0.40 * hot * (1.0 - 0.7 * heat);
  return vec4(mix(outer, col, cov), max(cov, outerA));
}
`;

/**
 * A neutron star is the size of a city, so none of the drama is on its surface. It is a hard
 * point, a trapped ring of plasma, and two beams along a magnetic axis tilted away from the
 * spin axis -- which is the entire reason a pulsar pulses rather than just shines.
 */
const REMNANT = `
/** Where the beams have swept to, in radians: the field turns it, faster as the star is fed. */
uniform float uSpin;
/** 0..1, how far its light has reddened as it goes out, at First Dark. */
uniform float uRedden;

vec4 shade(vec2 p, float d) {
  // The surface is not flat white: it runs up to white-hot at the centre and falls away, or
  // the whole body clips to a paper disc and the thing looks like a hole in the screen.
  float edge = disc(d, 0.30);
  float core = edge * (0.52 + 0.80 * exp(-d * d * 9.0));
  // Gravity bends light round it hard enough that you see past the horizon of the sphere,
  // and the far surface piles up as a thin bright ring at the limb.
  float halo = exp(-abs(d - 0.30) * 38.0) * 0.40;
  float glow = exp(-max(0.0, d - 0.30) * 5.2);

  // The real thing turns hundreds of times a second. Here it sweeps, because a strobe at
  // that rate would be unwatchable and would say less about what is happening.
  float a = uSpin + uSeed;
  vec2 axis = normalize(vec2(cos(a) * 0.94, -0.36));
  vec2 dir = d > 1e-4 ? p / d : vec2(0.0, 1.0);
  float beam = pow(smoothstep(0.87, 1.0, abs(dot(dir, axis))), 3.0) * exp(-d * 1.0) * 0.85;
  // Brightest side on, dimmest pointing at you: the beam sweeps past rather than blinking.
  beam *= 0.35 + 0.65 * abs(cos(a));

  float torus = exp(-abs(d - 0.72) * 7.0) * 0.15;

  // Collapsing, its light leaves more slowly every instant, redder and fainter, and the beams go
  // with its spin.
  beam *= 1.0 - uRedden;
  torus *= 1.0 - 0.7 * uRedden;

  vec3 white = mix(uTint, vec3(0.88, 0.94, 1.0), 0.80);
  white = mix(white, vec3(1.0, 0.27, 0.09), uRedden);
  vec3 col = white * (core + halo + glow * 0.55 + beam + torus);
  col += uFlash * 0.50 * white;
  return vec4(col, clamp(edge + halo + glow * 0.5 + beam * 0.8 + torus, 0.0, 1.0));
}
`;

/**
 * A black hole, drawn entirely as what it does to light: Luminet's 1979 picture, not
 * Interstellar's (which took out the Doppler asymmetry on purpose) and not the EHT's false colour.
 *
 * The unit here is the shadow's radius, √27 GM/c², and everything else is in M (G = c = 1). For
 * each point of the quad the shader asks where a ray through it, traced back past the hole, meets
 * the plane of the disc:
 *
 * - **The primary image.** The ray meets the plane at an angle ψ from the line of sight, which the
 *   point's place round the hole and the inclination decide; Beloborodov's bending relation,
 *   1 - cos α = (1 - cos ψ)(1 - 2M/r), solved as a quadratic for r, says at what radius (within 1%
 *   to ψ = 120°, 7% at 160°). The far side of the disc, behind the hole, needs the most bending, so
 *   its image is lifted clear over the top of the shadow; the near side runs across in front of it.
 * - **The underside.** A ray that grazes the shadow goes on round and meets the plane again on its
 *   far face: a thin second image wrapped beneath and round the shadow (a fit, ~20%, invisible in a
 *   band that thin).
 * - **The photon ring**, a hairline just outside the shadow: light that went round before it left.
 *
 * The gas goes round at the Kepler rate, so the side coming towards you is shifted blue and
 * brightened and the side going away reddened and dimmed: g = √(1 - 3M/r) / (1 - Ω λ). The disc's
 * temperature is Novikov-Thorne's, seen at gT, in the game's own class colours; its brightness is
 * (gT)^2.2 through 1 - exp(-kI), because the true g⁴ would make one side thirty times the other and
 * the far side would simply vanish.
 *
 * Everything is returned premultiplied, (light, coverage), with its own `main`, so one normal-blended
 * pass both glows and occludes: the shadow is opaque black, the disc covers what is behind it as
 * much as it is lit, and the rings are light. The hole needs no occluder.
 */
const HOLE = `
/** 0 quiet: a thin ring round the shadow and a faint disc, as the EHT saw. 1 fed: the disc lit. */
uniform float uLevel;
/** The hole's class on its own ladder, 0..6: a heavier hole's disc is cooler. */
uniform float uClass;
/** Which way the disc turns: +1 when its right side comes towards you, -1 the other way. */
uniform float uSense;
/** The cosine of the inclination: the field's own squash. */
uniform float uSquash;
/** 0..1, how far out from its inner edge the disc has lit. First Dark lights it inside out. */
uniform float uLit;
/** The photon ring's brightness: 1, and more for a moment as it catches. */
uniform float uRing;
/** The ringdown: stretches x and squeezes y, fading with distance, as the lens does. */
uniform float uStrain;

const float SHADOW_M = ${glslFloat(Math.sqrt(27))};
/** The innermost stable orbit, and the disc's outer edge. */
const float R_IN = 6.0;
const float R_OUT = ${glslFloat(DISC_OUTER_M)};
const float NT_PEAK = ${glslFloat(NT_PEAK)};
const float HALF_PI = 1.5707963;
const float PI = 3.1415927;
/** Radians a second at the inner edge: a turn in about forty seconds, slow enough to watch. */
const float KEPLER = ${glslFloat((Math.PI * 2) / 40)};
/** Each copy of the streaks lives this long, half of it overlapping the other. */
const float STREAK_PERIOD = 44.0;
/** The streaks' noise: 1.3 cycles round an orbit, 16 per e-fold of radius. */
const float ROUND = ${glslFloat(1.3 / (Math.PI * 2))};
const float ACROSS = 16.0;

${classColourGlsl()}

/** Novikov-Thorne: a thin disc's temperature at r, as a fraction of its hottest (at 8.17 M). */
float discTemperature(float r) {
  if (r <= R_IN) return 0.0;
  return pow(r, -0.75) * pow(1.0 - sqrt(R_IN / r), 0.25) / NT_PEAK;
}

float streak(float theta, float across, float seed) {
  vec3 q = vec3(cos(theta) * ROUND, sin(theta) * ROUND, across) + vec3(seed * 7.13, seed * 3.71, seed * 1.37);
  return noise(q) * 0.68 + noise(ROT * q * vec3(2.0, 2.0, 2.1) + vec3(3.7, 1.9, 0.0)) * 0.32;
}

/**
 * The streaks, carried round at the Kepler rate. Two copies half a period apart, each starting
 * afresh while the other is at its strongest, so the pattern shears as a disc does and never
 * winds itself up tight.
 */
float streaks(float theta, float r) {
  float omega = uSense * KEPLER * pow(R_IN / r, 1.5);
  float cycle = uTime / STREAK_PERIOD;
  float a = fract(cycle);
  float b = fract(cycle + 0.5);
  float wa = 1.0 - abs(2.0 * a - 1.0);
  float wb = 1.0 - wa;
  float across = log(r) * ACROSS;
  float na = streak(theta + omega * a * STREAK_PERIOD, across, mod(floor(cycle), 61.0));
  float nb = streak(theta + omega * b * STREAK_PERIOD, across, mod(floor(cycle + 0.5), 61.0) + 0.5);
  // Blended so the contrast holds steady through the crossfade rather than dipping halfway.
  float n = ((na - 0.5) * wa + (nb - 0.5) * wb) / sqrt(wa * wa + wb * wb);
  return clamp(0.5 + 1.25 * n, 0.0, 1.0);
}

/** How bright, for a temperature as a fraction of the peak: (gT)^2.2, through 1 - exp(-kI). */
float exposure(float t, float scale) {
  return 1.0 - exp(-1.7 * pow(max(t, 0.0), 2.2) * scale);
}

/**
 * The disc where a ray meets it, at radius r and azimuth theta in its own plane, as premultiplied
 * light and coverage. \`lever\` is the photon's angular momentum about the disc's axis, which with
 * the gas's own motion decides the Doppler shift; \`aa\` is how much r changes across a pixel.
 */
vec4 discAt(float r, float lever, float theta, float aa, float peak, float level) {
  if (r < R_IN || r > R_OUT + aa + 0.5) return vec4(0.0);
  float soft = max(aa, 0.05);
  float edge = smoothstep(R_IN, R_IN + soft + 0.25, r) * (1.0 - smoothstep(R_OUT - 3.5, R_OUT + soft, r));
  float lit = R_IN + (R_OUT + 2.0 - R_IN) * uLit;
  edge *= 1.0 - smoothstep(lit - 1.6, lit, r);
  if (edge <= 0.0) return vec4(0.0);
  float g = sqrt(1.0 - 3.0 / r) / (1.0 - uSense * pow(r, -1.5) * lever);
  float t = discTemperature(r) * g;
  float grain = streaks(theta, r);
  float bright = exposure(t, mix(0.05, 1.0, level) * mix(0.42, 1.38, grain));
  vec3 light = classColour(t * peak) * bright;
  // Fed, the disc is thick enough to hide the sky behind it; at rest there is almost nothing there.
  float cover = edge * mix(0.07, 0.97, smoothstep(0.0, 0.7, level)) * mix(0.75, 1.0, grain);
  return vec4(light * edge, cover);
}

vec4 shade(vec2 q, float dq) {
  // The ringdown strains the whole picture; undo it, to find which point of the still one this is.
  float s = uStrain / (1.0 + dq * dq / 9.0);
  vec2 p = vec2(q.x / (1.0 + s), q.y / (1.0 - s));
  float x = length(p);
  float b = x * SHADOW_M;

  float cosI = clamp(uSquash, 0.02, 1.0);
  float sinI = sqrt(1.0 - cosI * cosI);
  vec2 dir = x > 1e-5 ? p / x : vec2(0.0, 1.0);
  float cosPhi = dir.x;
  // Up the screen is towards the far side of the disc; Pixi's y runs down.
  float sinPhi = -dir.y;
  // Where the ray meets the plane of the disc: an angle psi from the line of sight.
  float psi = HALF_PI + atan(sinPhi * sinI / cosI);
  float cpsi = cos(psi);
  float spsi = sin(psi);
  // And the place it meets it at, as an azimuth in the disc's own plane, for the streaks.
  float theta = atan(spsi * sinPhi * cosI - cpsi * sinI, spsi * cosPhi);
  float lever = b * sinI * cosPhi;

  float level = clamp(uLevel, 0.0, 1.0);
  // The colour's peak: 6800 K for a young hole, cooling towards 4500 K as it grows, as M^-1/4 would.
  float peak = 6800.0 * pow(4500.0 / 6800.0, clamp(uClass, 0.0, 6.0) / 6.0);

  // The primary image: Beloborodov's relation, solved for r.
  float c = 1.0 - cpsi;
  float r1 = b * b / (c * c + sqrt(c * c * c * c + b * b * c * (2.0 - c)));
  // The underside, where a ray that went on round meets the plane again.
  float den = 0.774 - (x - 1.0) * exp(psi);
  float r2 = x > 1.0 && den > 0.0 ? 3.03 / den : 1e4;
  float aa1 = fwidth(r1);
  float aa2 = min(fwidth(r2), 4.0);

  // Inside the shadow only the near half of the disc lies between it and you; the rest is behind.
  vec4 front = x >= 1.0 || psi < HALF_PI ? discAt(r1, lever, theta, aa1, peak, level) : vec4(0.0);
  vec4 back = discAt(r2, lever, theta + PI, aa2, peak, level);

  // The photon ring: a hairline, lit by the inner disc, Doppler and all.
  float w = max(uEdge * 0.75, 0.004);
  float hair = exp(-pow((x - 1.012) / w, 2.0));
  float gRing = sqrt(0.5) / (1.0 - uSense * pow(6.0, -1.5) * 1.012 * SHADOW_M * sinI * cosPhi);
  vec3 ring = classColour(gRing * peak) * exposure(gRing, mix(0.32, 1.0, level)) * hair * uRing;

  // Quiet, what is left is what the EHT saw: hot thin gas at the edge of the shadow, piled up by
  // the bending into a ring a few pixels wide, brighter on the side coming towards you.
  float quiet = 1.0 - smoothstep(0.05, 0.85, level);
  float gQuiet = sqrt(1.0 - 3.0 / 4.5) / (1.0 - uSense * pow(4.5, -1.5) * 1.05 * SHADOW_M * sinI * cosPhi);
  float band = exp(-pow((x - 1.055) / (x < 1.055 ? 0.032 : 0.06), 2.0));
  vec3 glow = classColour(gQuiet * peak) * exposure(pow(gQuiet, 0.75), 0.9) * band * quiet * min(uRing, 1.0);

  back.rgb += (1.0 - back.a) * (ring + glow);
  back.a += (1.0 - back.a) * min(1.0, 0.35 * hair * uRing);
  // The shadow: nothing behind it reaches you, so it is drawn opaque black rather than left out.
  float shadow = disc(x, 1.0);
  back += (1.0 - back.a) * vec4(0.0, 0.0, 0.0, shadow);
  return front + (1.0 - front.a) * back;
}
`;

/**
 * The hole's own `main`. Its shade is premultiplied already, and its light does not depend on its
 * coverage: a faint disc that covers almost nothing still glows, and the usual `main` would throw
 * it away with everything under 0.2% coverage.
 */
const HOLE_MAIN = `
void main() {
  vec2 p = (vUV * 2.0 - 1.0) * uExtent;
  vec4 c = shade(p, length(p)) * uAlpha;
  if (c.a <= 0.002 && max(c.r, max(c.g, c.b)) <= 0.002) discard;
  finalColor = vec4(max(c.rgb, 0.0), clamp(c.a, 0.0, 1.0));
}
`;

/**
 * A moon: a small cratered ball, lit from wherever the light is. Round a planet that is the
 * distant sun, up and to the left like everything else; round a star it is the star, so a moon
 * crossing in front of it is dark and one behind it is full.
 */
const MOON = `
uniform vec3 uLightDir;

vec4 shade(vec2 p, float d) {
  float cov = disc(d, 1.0);
  if (cov <= 0.0) return vec4(0.0);
  vec3 n = sphereNormal(p, min(d, 1.0));
  vec3 b = toBody(0.02, 0.3) * n;
  float craters = fbm3(b * 3.2 + vec3(uSeed));
  float pits = smoothstep(0.62, 0.80, crease(b * 7.0 + vec3(uSeed * 3.0)));
  vec3 albedo = uTint * (0.62 + 0.55 * craters) * (1.0 - 0.22 * pits);
  float diff = pow(clamp(dot(n, normalize(uLightDir)), 0.0, 1.0), 0.75);
  // The night side is not black: light scattered back off the body it circles keeps it a dim
  // grey, close to the sky behind it, rather than a hole cut out of it.
  vec3 col = albedo * (diff * uSun + 0.07);
  return vec4(col, cov);
}
`;

/**
 * Rings, drawn on a quad squashed into the ring plane's ellipse. The fragment's coordinates
 * are the plane's own, so the radius is plain, and the half behind the planet and the half in
 * front of it are two draws of the same program: one before the planet, one after.
 */
const RING = `
uniform float uHalf;
uniform float uSquash;
uniform float uDisperse;
uniform float uLevel;

vec4 shade(vec2 p, float d) {
  if (p.y * uHalf <= 0.0) return vec4(0.0);
  // First Light blows them outward and thins them to nothing.
  float r = d / (1.0 + uDisperse * 0.9);
  float density = ringDensity(r);
  if (density <= 0.001) return vec4(0.0);
  // And tears them into clumps as it goes, so they leave as dust rather than as a sheet.
  density *= mix(1.0, smoothstep(0.42, 0.78, fbm2(vec3(p * 1.8, uSeed + 4.0))), smoothstep(0.0, 0.35, uDisperse));

  // Where the planet stands between this part of the ring and the light.
  float s = uSquash;
  float c = sqrt(max(0.0, 1.0 - s * s));
  vec3 P = vec3(p.x, p.y * s, p.y * c) / (1.0 + uDisperse * 0.9);
  // A point of ring outside the planet is in its shadow when the line from it towards the
  // light is heading into the planet and meets it; the margin softens the shadow's edge.
  float b = dot(P, LIGHT);
  float h = b * b - (dot(P, P) - 1.0);
  float shadow = b < 0.0 ? smoothstep(0.0, 0.03, h) : 0.0;

  vec3 colour = mix(uTint, vec3(0.92, 0.88, 0.80), 0.55) * (0.80 + 0.35 * noise(vec3(r * 23.0, 7.0, 0.3)));
  colour *= 1.0 - 0.82 * shadow;
  return vec4(colour, density * 0.78 * uLevel * (1.0 - uDisperse));
}
`;

export const MOON_FRAGMENT = PREAMBLE + MOON + MAIN;

/**
 * A surface lit from a given direction rather than from the field's distant sun. The planets
 * of a system are lit by their star, from whichever side it is on, so they show phases.
 */
function litBy(surface: string): string {
  return PREAMBLE + 'uniform vec3 uLightDir;\n' + surface.replace(/\bLIGHT\b/g, 'normalize(uLightDir)') + MAIN;
}

/** A world, and a ring system, lit by a star wherever it is: for the planets in the system view. */
export const LIT_WORLD_FRAGMENT = litBy(WORLD);
export const LIT_RING_FRAGMENT = litBy(RING);

/**
 * A wanderer: a planet with no star of its own. Most found so far are giants, so this is one:
 * belts of cold cloud, a faint blue haze at the limb, and lit by whatever it is passing, as a
 * moon is, so it shows phases and crosses a star's face dark.
 */
const WANDERER = `
uniform vec3 uLightDir;

vec4 shade(vec2 p, float d) {
  vec3 L = normalize(uLightDir);
  vec3 n = sphereNormal(p, min(d, 1.0));
  float ndl = dot(n, L);
  // A thin cold atmosphere, lit only where the light reaches it.
  float t = max(0.0, d - 1.0);
  float air = exp(-t * 16.0);
  vec3 haze = mix(uTint, vec3(0.55, 0.70, 0.95), 0.6);
  vec3 glow = haze * air * 0.5 * smoothstep(-0.3, 0.6, ndl);

  float cov = disc(d, 1.0);
  if (cov <= 0.0) return vec4(glow, air * 0.4);

  vec3 b = toBody(0.05, 0.35) * n;
  float warp = fbm3(b * 2.0 + vec3(uSeed)) - 0.5;
  float belts = fbm4(vec3(b.x * 0.7, b.y * 6.0 + warp * 1.3, b.z * 0.7) + vec3(uSeed * 0.3));
  vec3 albedo = mix(uTint * 0.55, uTint * 1.15 + vec3(0.05), smoothstep(0.32, 0.66, belts));
  float diff = pow(clamp((ndl + 0.12) / 1.12, 0.0, 1.0), 0.85);
  float limb = mix(1.0, pow(max(n.z, 0.0), 0.4), 0.5);
  vec3 col = albedo * (diff * limb + 0.05);
  col += haze * pow(1.0 - max(n.z, 0.0), 3.0) * clamp(ndl + 0.3, 0.0, 1.0) * 0.6;
  return vec4(mix(glow, col, cov), max(cov, air * 0.4));
}
`;

export const WANDERER_FRAGMENT = PREAMBLE + WANDERER + MAIN;
export const RING_FRAGMENT = PREAMBLE + RING + MAIN;

/** A uniform a kind reads that the others do not, with its value at rest. */
export interface ExtraUniform {
  value: number;
  type: 'f32';
}

export interface BodyShader {
  /** The whole fragment program for this kind. */
  fragment: string;
  /** The uniforms only this kind reads, each at the value that leaves it as it is at rest. */
  uniforms: Record<string, ExtraUniform>;
  /** Half-width of the quad, in body radii -- room for atmosphere, corona or a disc. */
  extent: number;
  /** Luminous kinds add their light to the scene; solid ones sit in front of it. */
  blend: 'add' | 'normal';
  /** Decorrelates each kind's noise, so two rocky stages are not the same rock. */
  seed: number;
}

function shader(
  surface: string,
  extent: number,
  blend: 'add' | 'normal',
  seed: number,
  uniforms: Record<string, number> = {},
  main = MAIN,
): BodyShader {
  const extra = Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value, type: 'f32' as const }]));
  return { fragment: PREAMBLE + surface + main, uniforms: extra, extent, blend, seed };
}

/**
 * The eight kinds.
 *
 * `hole` is normal-blended although its disc is the brightest thing on the ladder, because the
 * one thing it must be able to do is be darker than the space behind it, and additive light
 * cannot subtract.
 */
export const BODY_SHADERS: Record<BodyKind, BodyShader> = {
  mote: shader(MOTE, 2.0, 'add', 1.7),
  rock: shader(ROCK, 1.5, 'normal', ROCK_SEED),
  world: shader(WORLD, 1.35, 'normal', 9.3),
  gas: shader(GAS, 1.25, 'normal', 2.6),
  ember: shader(EMBER, 1.35, 'add', 6.4),
  star: shader(STAR, 2.0, 'add', 3.8),
  remnant: shader(REMNANT, 2.4, 'add', 8.2, { uSpin: 0, uRedden: 0 }),
  // The hole's radius is its shadow's, and the quad reaches out past the disc's lifted far side.
  hole: shader(
    HOLE,
    HOLE_EXTENT,
    'normal',
    5.5,
    { uLevel: 1, uClass: 0, uSense: 1, uSquash: 0.28, uLit: 1, uRing: 1, uStrain: 0 },
    HOLE_MAIN,
  ),
};

/**
 * Where a point of a body's surface, seen in direction `view` (a unit vector in view space,
 * z towards the viewer) at field time `time`, is on the body itself. The same turn the shader
 * makes, `toBodyAt`, so a mark put there stays on that spot of the surface as it turns.
 */
export function viewToBody(kind: StruckKind, time: number, view: [number, number, number]): [number, number, number] {
  const [rate, tilt] = SPIN[kind];
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  // GLSL matrices are column-major: T is mat3(1,0,0, 0,ct,st, 0,-st,ct).
  const tx = view[0];
  const ty = ct * view[1] - st * view[2];
  const tz = st * view[1] + ct * view[2];
  const a = time * rate + BODY_SHADERS[kind].seed;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // And S is mat3(ca,0,-sa, 0,1,0, sa,0,ca).
  return [ca * tx + sa * tz, ty, -sa * tx + ca * tz];
}

export const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;

out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}
`;
