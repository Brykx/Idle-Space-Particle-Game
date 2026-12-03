import { Container } from 'pixi.js';
import { quadMesh, setRgb, type QuadMesh } from './impostor';
import { MOON_FRAGMENT, RING_FRAGMENT } from './shading';

/**
 * The system round the body: its moons and its rings.
 *
 * Both lie in the plane of the field, squashed with it, so they are of a piece with everything
 * else orbiting the core. Each is drawn in two layers, the half behind the body before it and
 * the half in front after it: a moon passes behind a planet and across the face of a star,
 * and a ring goes behind the giant and in front of it.
 *
 * What a moon is lit by changes at First Light. Round a planet the light is the distant sun,
 * up and to the left, as on every body; from ignition on it is the star itself, so a moon
 * behind the star is full and one crossing in front of it is new, and between the two it
 * goes through its phases. Like the rocks in the field, each turns to the new light as First
 * Light's front reaches it.
 */

/** The direction the distant sun is in, in view space: the same as `LIGHT` in the shaders. */
const SUN = normalise([-0.52, -0.58, 0.63]);

const MOON_TINTS = [0x9b958e, 0xd3dce6, 0xcfb877, 0xab785b, 0x7a746e, 0xb9b2a6];
export const MAX_MOONS = 5;

function normalise(v: [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** Mulberry32, as in the sim: the same seed gives the same system after a reload. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Orbit {
  /** In the body's radii: all of them outside the rings, which end at 2.34. */
  radius: number;
  /** Seconds for one orbit. Kepler's, roughly: the outer ones are slower. */
  period: number;
  phase: number;
  /** In the body's radii, before the clamp to a sensible size on screen. */
  size: number;
  tint: number;
  seed: number;
}

function orbitsFor(seed: number): Orbit[] {
  const next = random(seed ^ 0x5eed);
  return Array.from({ length: MAX_MOONS }, (_, i) => {
    const radius = 2.75 + i * 0.68 + next() * 0.22;
    return {
      radius,
      period: 64 * Math.pow(radius / 2.75, 1.5) * (0.9 + next() * 0.2),
      phase: next() * Math.PI * 2,
      size: 0.12 + next() * 0.08,
      tint: MOON_TINTS[Math.floor(next() * MOON_TINTS.length)] ?? 0x9b958e,
      seed: next() * 100,
    };
  });
}

export interface SystemFrame {
  centreX: number;
  centreY: number;
  /** The body's radius on screen, which the whole system is measured in. */
  radius: number;
  /** Where the view stands: further back, the moons are specks beside the body. */
  zoom: number;
  /** How flattened the plane is on screen: 1 face-on. */
  squash: number;
  /** The field's own clock, which slows through a moment's stillness. */
  time: number;
  /** How many moons there should be. They come and go gradually. */
  moons: number;
  /** 0..1, how much of a ring system there is. */
  rings: number;
  /** 0..1, First Light blowing the rings outward and away. */
  disperse: number;
  /** The body's colour, which the rings take a little of. */
  tint: number;
  /** How far the core lights something this far out in the plane, in pixels: 0 the sun, 1 the core. */
  lightAt: (planeRadius: number) => number;
  /** 0..1, how much of a body there is at all. */
  presence: number;
  reducedMotion: boolean;
}

export interface SystemLayer {
  /** Add before the body: the half of everything behind it. */
  back: Container;
  /** Add after the body. */
  front: Container;
  /** A new run's system. */
  setSeed(seed: number): void;
  frame(dt: number, f: SystemFrame): void;
  destroy(): void;
}

export function createSystem(): SystemLayer {
  const back = new Container();
  const front = new Container();

  const ring = (half: number): QuadMesh => {
    // Room for the rings at rest, which end at 2.34 radii, and for First Light blowing them out
    // to nearly twice that as they fade; a quad any smaller cuts them off square.
    const quad = quadMesh(RING_FRAGMENT, half < 0 ? 'ring-back' : 'ring-front', 4.5, 1, {
      uHalf: { value: half, type: 'f32' },
      uSquash: { value: 0.6, type: 'f32' },
      uDisperse: { value: 0, type: 'f32' },
      uLevel: { value: 0, type: 'f32' },
    });
    quad.mesh.blendMode = 'normal';
    quad.mesh.visible = false;
    return quad;
  };
  const ringBack = ring(-1);
  const ringFront = ring(1);
  back.addChild(ringBack.mesh);
  front.addChild(ringFront.mesh);

  const moons = Array.from({ length: MAX_MOONS }, (_, i) => {
    const quad = quadMesh(MOON_FRAGMENT, `moon-${i}`, 1.1, i + 1, {
      uLightDir: { value: new Float32Array(SUN), type: 'vec3<f32>' },
    });
    quad.mesh.blendMode = 'normal';
    quad.mesh.visible = false;
    back.addChild(quad.mesh);
    return { quad, light: quad.uniforms.uLightDir as Float32Array, level: 0 };
  });

  let orbits = orbitsFor(1);

  return {
    back,
    front,

    setSeed(seed: number): void {
      orbits = orbitsFor(seed);
    },

    frame(dt: number, f: SystemFrame): void {
      const time = f.reducedMotion ? 0 : f.time;
      const edge = Math.min(0.5, 1.5 / Math.max(2, f.radius));

      const ringOn = f.rings > 0.003 && f.presence > 0.01;
      for (const quad of [ringBack, ringFront]) {
        quad.mesh.visible = ringOn;
        if (!ringOn) continue;
        quad.mesh.position.set(f.centreX, f.centreY);
        // Squashed into the plane's ellipse, so the fragments' coordinates are the plane's own.
        quad.mesh.scale.set(f.radius, f.radius * Math.max(0.05, f.squash));
        const u = quad.uniforms;
        u.uSquash = f.squash;
        u.uDisperse = f.disperse;
        u.uLevel = f.rings * f.presence;
        u.uTime = time;
        u.uEdge = edge;
        setRgb(u.uTint as Float32Array, f.tint);
      }

      const c = Math.sqrt(Math.max(0, 1 - f.squash * f.squash));
      for (let i = 0; i < MAX_MOONS; i++) {
        const moon = moons[i];
        const orbit = orbits[i];
        if (!moon || !orbit) continue;
        moon.level += ((i < f.moons ? 1 : 0) - moon.level) * (1 - Math.exp(-0.6 * dt));
        const visible = moon.level > 0.003 && f.presence > 0.01;
        moon.quad.mesh.visible = visible;
        if (!visible) continue;

        const angle = orbit.phase + (time / orbit.period) * Math.PI * 2;
        const planeRadius = orbit.radius * f.radius;
        const x = Math.cos(angle) * planeRadius;
        const y = Math.sin(angle) * planeRadius;
        // The near half of the plane is the half drawn below the centre.
        const layer = y > 0 ? front : back;
        if (moon.quad.mesh.parent !== layer) layer.addChild(moon.quad.mesh);
        moon.quad.mesh.position.set(f.centreX + x, f.centreY + y * f.squash);
        // Larger than anything falling in, so a moon reads as a moon: a smooth ball with a
        // terminator, not one more rock.
        const size = Math.min(12, Math.max(2.5, orbit.size * f.radius * Math.sqrt(f.zoom)));
        moon.quad.mesh.scale.set(size);

        const u = moon.quad.uniforms;
        u.uAlpha = moon.level * f.presence;
        u.uEdge = Math.min(0.5, 1.5 / Math.max(2, size));
        u.uTime = time;
        u.uSeed = orbit.seed;
        setRgb(u.uTint as Float32Array, orbit.tint);

        // Lit by the distant sun, or by the core: from the moon towards the middle of the star,
        // in view space, so its phase follows where it is on its orbit.
        const lit = f.lightAt(planeRadius);
        const toCore = normalise([-x, -y * f.squash, -y * c]);
        const light = normalise([
          SUN[0] + (toCore[0] - SUN[0]) * lit,
          SUN[1] + (toCore[1] - SUN[1]) * lit,
          SUN[2] + (toCore[2] - SUN[2]) * lit,
        ]);
        moon.light[0] = light[0];
        moon.light[1] = light[1];
        moon.light[2] = light[2];
      }
    },

    destroy(): void {
      for (const quad of [ringBack, ringFront, ...moons.map((m) => m.quad)]) {
        quad.mesh.destroy();
        quad.shader.destroy(true);
        quad.geometry.destroy();
      }
      back.destroy();
      front.destroy();
    },
  };
}
