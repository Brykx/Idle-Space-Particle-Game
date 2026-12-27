import { rungIndexById, rungStart, type Leaves } from '../sim/life';

/**
 * Life on the bodies of the world's system, as the system view draws it: one more quad over
 * each body that can come alive, drawn after it, which leaves the body's own shader alone.
 *
 * What it adds is what reads from that far back, where a world is a few pixels across: the
 * colour of what eats light on its land and in its shallows, an orange haze while methane
 * lasts, and lights on the night side once minds are there. Everything else about a body is
 * its own shader's. To keep the colour on the land and the lights on the coasts, this asks the
 * same noise the world shader asks, in the same place on its surface: the functions below are
 * `shading.ts`'s own, and must stay the same as them.
 *
 * The output is premultiplied, as the bodies' is, so one 'normal' pass both paints over the
 * surface (the colour) and adds to it (the lights, at no alpha).
 */

/** The noise and the sphere, exactly as `shading.ts` has them, so a coast here is a coast there. */
const NOISE = `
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

const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

float fbm4(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = ROT * p * 2.02 + vec3(0.13, 0.71, 0.29);
    a *= 0.5;
  }
  return s * 1.07;
}

float disc(float d, float r) {
  return 1.0 - smoothstep(r - uEdge, r + uEdge, d);
}

vec3 sphereNormal(vec2 p, float d) {
  return vec3(p, sqrt(max(0.0, 1.0 - min(d * d, 1.0))));
}

mat3 toBodyAt(float rate, float tilt, float seed) {
  float ct = cos(tilt), st = sin(tilt);
  mat3 T = mat3(1.0, 0.0, 0.0, 0.0, ct, st, 0.0, -st, ct);
  float a = uTime * rate + seed;
  float ca = cos(a), sa = sin(a);
  mat3 S = mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca);
  return S * T;
}
`;

export const ALIVE_FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
out vec4 finalColor;

uniform float uTime;
uniform float uAlpha;
/** One screen pixel and a half, in body radii, as the bodies have it. */
uniform float uEdge;
uniform float uExtent;
uniform float uSeed;
/** Towards the star, in view space. */
uniform vec3 uLightDir;
/** The body's own turn, its rate and tilt, as its own shader turns it, so what is drawn here stays on its surface. */
uniform vec2 uTurn;
/** 1 for a world, whose land and sea are followed; 0 for bare rock, lit anywhere. */
uniform float uLand;
uniform float uSea;
uniform float uArid;
/** How far each has come, 0..1: lights, cover on the land, colour in the shallows, and the methane haze. */
uniform float uLights;
uniform float uCover;
uniform float uShallows;
uniform float uHaze;
/** The colour of what eats light, and of the light it lives by. */
uniform vec3 uLeaves;
uniform vec3 uSun;

const vec3 NIGHT = vec3(0.045, 0.052, 0.075);
/** Lights, as the night side of the Earth shows them: sodium and fire, warm whatever the star. */
const vec3 LAMPS = vec3(1.0, 0.72, 0.40);
/** The Archean's pale orange: a haze of methane, lit. */
const vec3 METHANE = vec3(0.88, 0.55, 0.26);

${NOISE}

/** Paint a layer over what is there: its colour, already lit, and how much of it covers. */
void over(inout vec4 acc, vec3 rgb, float a) {
  acc.rgb = rgb * a + acc.rgb * (1.0 - a);
  acc.a = a + acc.a * (1.0 - a);
}

void main() {
  vec2 p = (vUV * 2.0 - 1.0) * uExtent;
  float d = length(p);
  vec3 L = normalize(uLightDir);
  vec3 n = sphereNormal(p, min(d, 1.0));
  float ndl = dot(n, L);
  float mu = max(n.z, 0.0);
  float cov = disc(d, 1.0);
  // One pixel, in body radii; and the finest pattern that will not shimmer as the body turns.
  float px = uEdge / 1.5;
  float fine = clamp(0.55 / max(px, 1e-3), 1.5, 8.0);

  vec4 surface = vec4(0.0);
  vec3 lamps = vec3(0.0);
  if (cov > 0.0) {
    mat3 M = toBodyAt(uTurn.x, uTurn.y, uSeed);
    vec3 b = M * n;
    float lat = abs(b.y);
    float diff = pow(clamp((ndl + 0.07) / 1.07, 0.0, 1.0), 0.9);
    float limb = mix(1.0, pow(mu, 0.35), 0.40);
    vec3 lit = uSun * diff * limb + NIGHT * 0.8;
    float night = 1.0 - smoothstep(-0.16, 0.06, ndl);

    // Where there can be lights: anywhere on bare rock; on a world, its land, thickest on the coasts.
    float sites = 1.0;
    if (uLand > 0.5) {
      float land = fbm4(b * 2.1 + vec3(uSeed));
      float coast = 0.485 + uSea;
      float inland = land - coast;
      float shelf = smoothstep(0.46 + uSea, 0.51 + uSea, land);
      float high = smoothstep(0.58 + uSea * 0.5, 0.74 + uSea * 0.5, land);
      float ice = clamp(smoothstep(0.62, 0.88, lat) + high * 0.30, 0.0, 1.0) * 0.8 * (1.0 - 0.75 * uArid);
      float cloud = smoothstep(0.50, 0.70, fbm4(toBodyAt(0.036, 0.38, uSeed) * n * 2.7 + vec3(uSeed * 2.0))) * (1.0 - 0.7 * uArid);
      float clear = 1.0 - cloud * 0.82;

      // The shallows take the colour of what eats light, along every coast.
      float shallow = smoothstep(coast - 0.10, coast - 0.015, land) * (1.0 - shelf);
      over(surface, mix(uLeaves * 1.25, vec3(0.16, 0.42, 0.40), 0.3) * lit, shallow * uShallows * 0.5 * clear);

      // Cover on the land, spreading from the coasts inland, darker where it is wet, and never
      // on the ice or the high ground. A desert's stays on its few shores.
      float reach = uCover * mix(0.34, 0.045, uArid);
      float grown = shelf * (1.0 - smoothstep(reach * 0.55, reach + 0.012, inland)) * (1.0 - high * 0.85) * (1.0 - ice);
      float wet = 1.0 - smoothstep(0.0, 0.07, inland);
      over(surface, uLeaves * mix(1.0, 0.68, wet) * lit, grown * clear * 0.9 * step(0.001, uCover));

      sites = shelf * (1.0 - ice) * mix(0.35, 1.0, 1.0 - smoothstep(0.0, 0.12, inland));
    }

    // The lights: in clusters, the strongest first, so they come up one, then a few, then many.
    if (uLights > 0.001) {
      float cluster = noise(b * fine + vec3(uSeed * 1.37 + 11.0)) * 0.7 + noise(b * fine * 2.1 + vec3(uSeed * 0.71 + 3.0)) * 0.3;
      float threshold = mix(0.9, 0.64, uLights);
      float on = smoothstep(threshold, threshold + 0.06, cluster) * sites;
      // Seen from far enough back the points run together: the night side simply glows a
      // little, warm, where on a nearer body there would be its towns.
      float far = smoothstep(0.08, 0.3, px);
      lamps = LAMPS * night * mix(on * 0.85, uLights * 0.2 * min(1.0, sites + 0.3), far);
    }
  }

  vec4 colour = vec4(surface.rgb * cov + lamps * cov, surface.a * cov);

  // A haze of methane from Light until Oxygen: over the whole disc, and thickest at the limb,
  // where it hides the blue the air would otherwise have.
  if (uHaze > 0.001) {
    float t = max(0.0, d - 1.0);
    float air = exp(-t * 10.0);
    float lit = smoothstep(-0.28, 0.55, ndl);
    float veil = cov * (0.30 + 0.45 * pow(1.0 - mu, 2.0));
    float rim = (1.0 - cov) * air * 0.75;
    over(colour, METHANE * uSun * (0.12 + 0.95 * lit), (veil + rim) * uHaze);
  }

  colour *= uAlpha;
  if (colour.a <= 0.002 && max(colour.r, max(colour.g, colour.b)) <= 0.002) discard;
  finalColor = colour;
}
`;

// ------------------------------------------------------------------------ the world's own look

/** The colour of what eats light, lit by a Sun: chlorophyll's green, or retinal's purple. */
const LEAVES: Record<Leaves, [number, number, number]> = {
  green: [0.22, 0.4, 0.15],
  purple: [0.42, 0.2, 0.43],
};

/**
 * What eats light, as a colour: darker under a red dwarf, whose plants may be near black to
 * catch every photon it gives (Kiang 2007), and a little under an orange one.
 */
export function leavesColour(leaves: Leaves, light: number): [number, number, number] {
  const base = LEAVES[leaves] ?? LEAVES.green;
  const dark = light <= 0 ? 0.45 : light === 1 ? 0.85 : 1;
  return [base[0] * dark, base[1] * dark, base[2] * dark];
}

const LIGHT = rungIndexById('light');
const OXYGEN = rungIndexById('oxygen');

/**
 * The world itself in its system, from the ladder: colour in its shallows from Light on, and
 * the orange haze from Light until Oxygen clears it. Its cover and its lights come from
 * `alivenessAt`, like every other body's. Seen from that far back nothing finer than this reads.
 */
export function homeLookAt(seconds: number): { shallows: number; haze: number } {
  const span = (from: number, to: number): number => {
    const x = Math.min(1, Math.max(0, (seconds - from) / Math.max(1e-9, to - from)));
    return x * x * (3 - 2 * x);
  };
  const light = rungStart(LIGHT);
  const lightSpan = rungStart(LIGHT + 1) - light;
  const oxygen = rungStart(OXYGEN);
  const oxygenSpan = rungStart(OXYGEN + 1) - oxygen;
  return {
    shallows: span(light, light + lightSpan * 0.4),
    haze: span(light, light + lightSpan * 0.3) * (1 - span(oxygen, oxygen + oxygenSpan * 0.4)),
  };
}
