import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { quadMesh, setRgb, type QuadMesh } from './impostor';
import { LIT_RING_FRAGMENT, LIT_WORLD_FRAGMENT, MOON_FRAGMENT, WANDERER_FRAGMENT } from './shading';
import type { Planet } from '../sim/planets';

/**
 * The system view: the star you are making, seen from far enough back to see its planets.
 *
 * Not a second scene but the field's own camera, carried on pulling back. The star shrinks to
 * a point of light in the middle, the field's rocks fade into the disc they came from, and the
 * planets come in from beyond the edge of the screen to their orbits, in the same tilted plane
 * as the field: the same disc, from further away.
 *
 * The planets move on Kepler's orbits and are lit by the star, so each shows a phase as it goes
 * round — full beyond the star, a crescent on the near side — and passes behind the star or in
 * front of it. Their orbits are drawn as faint lines. Distances are compressed, as in any
 * orrery: equal steps on screen for equal ratios out, so the inner planets are not lost in the
 * star's glare and the outer ones still fit.
 *
 * As it pulls back the view also rises, to look down on the plane a little more steeply where
 * the screen has the height for it: on a tall phone the system would otherwise be a thin band
 * of crowded ellipses across the middle.
 */

export interface SystemViewFrame {
  centreX: number;
  centreY: number;
  width: number;
  height: number;
  /** How flattened the plane is on screen, as in the field: 1 face-on. */
  squash: number;
  /** 0..1, how far the view has pulled back into the system. */
  level: number;
  /** The view's own clock, in seconds. */
  time: number;
  /** Seconds of wall time since the last frame. */
  dt: number;
  reducedMotion: boolean;
  /** The star's radius on screen, which the innermost orbit keeps clear of. */
  starRadius: number;
}

export interface SystemViewLayer {
  /** Behind the star. */
  back: Container;
  /** In front of it. */
  front: Container;
  setPlanets(planets: Planet[]): void;
  frame(f: SystemViewFrame): void;
  destroy(): void;
}

/** A full system's span, outermost over innermost: a smaller one sits further in. */
const SPAN = 40;
/** How much bigger everything starts as the view begins to pull back. */
const PULL = 4;
/** The steepest the view rises to: any more and the planets stop passing behind the star. */
const STEEPEST = 0.8;
/** Seconds a planet that has just formed takes to come up out of nothing. */
const FORMING = 3;

interface Drawn {
  planet: Planet;
  /** The planet with its rings and moons, which go behind the star or in front of it together. */
  group: Container;
  quad: QuadMesh;
  light: Float32Array;
  rings: [QuadMesh, QuadMesh] | null;
  moons: Sprite[];
  /** 0..1, how far it has come up since it formed. */
  formed: number;
}

function normalise(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

export function createSystemView(textures: { dot: Texture }): SystemViewLayer {
  const back = new Container();
  const front = new Container();
  const orbits = new Graphics();
  back.addChild(orbits);

  let drawn: Drawn[] = [];
  /** The layout the orbit lines were last drawn for. */
  let drawnFor = '';
  /**
   * The span the orbits are laid out over, in log units. It eases rather than jumps, so when a
   * ninth planet forms further out than the system was drawn for, the rest draw in to make
   * room for it rather than all jumping at once.
   */
  let span = 0;

  function clear(): void {
    for (const d of drawn) {
      for (const quad of [d.quad, ...(d.rings ?? [])]) {
        // The shader, but not its program. Programs are cached by their source and shared: the
        // rocks' is the field's moons', the giants' the wanderer's. Destroying one here would
        // empty it under a mesh that has not been drawn yet, which then throws the first time
        // it is. Keeping them also means the next planet to form compiles nothing.
        quad.shader.destroy();
        quad.geometry.destroy();
      }
      d.group.destroy({ children: true });
    }
    drawn = [];
  }

  function build(planet: Planet): Drawn {
    const light = { uLightDir: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' } };
    const quad =
      planet.kind === 'rock'
        ? quadMesh(MOON_FRAGMENT, 'system-rock', 1.1, planet.seed, light)
        : planet.kind === 'world'
          ? quadMesh(LIT_WORLD_FRAGMENT, 'system-world', 1.35, planet.seed, light)
          : quadMesh(WANDERER_FRAGMENT, 'system-giant', 1.3, planet.seed, light);
    quad.mesh.blendMode = 'normal';
    setRgb(quad.uniforms.uTint as Float32Array, planet.tint);
    quad.uniforms.uSea = planet.sea;
    quad.uniforms.uArid = planet.arid;
    const rings = planet.rings
      ? ([-1, 1].map((half) => {
          const ring = quadMesh(LIT_RING_FRAGMENT, half < 0 ? 'system-ring-back' : 'system-ring-front', 4.5, planet.seed, {
            uHalf: { value: half, type: 'f32' },
            uSquash: { value: 0.6, type: 'f32' },
            uDisperse: { value: 0, type: 'f32' },
            uLevel: { value: 0, type: 'f32' },
            uLightDir: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
          });
          ring.mesh.blendMode = 'normal';
          setRgb(ring.uniforms.uTint as Float32Array, planet.tint);
          return ring;
        }) as [QuadMesh, QuadMesh])
      : null;
    const moons = Array.from({ length: planet.moons }, () => {
      const moon = new Sprite(textures.dot);
      moon.anchor.set(0.5);
      moon.tint = 0xc9c4bc;
      return moon;
    });
    // Behind the planet, the planet, in front of it: a ring's far half, the planet, its near half.
    const group = new Container();
    group.sortableChildren = true;
    if (rings) {
      rings[0].mesh.zIndex = -1;
      rings[1].mesh.zIndex = 1;
      group.addChild(rings[0].mesh, rings[1].mesh);
    }
    quad.mesh.zIndex = 0;
    group.addChild(quad.mesh, ...moons);
    return { planet, group, quad, light: quad.uniforms.uLightDir as Float32Array, rings, moons, formed: 1 };
  }

  const spanOf = (planets: Planet[]): number => Math.log(Math.max(SPAN, planets[planets.length - 1]?.orbit ?? 1));

  return {
    back,
    front,

    setPlanets(planets: Planet[]): void {
      // A planet that was already there stays as it was; one that was not has just formed, and
      // comes up out of nothing. A system with nothing in common with the last is another
      // star's, and is simply there.
      const before = new Set(drawn.map((d) => d.planet.seed));
      const kept = planets.some((p) => before.has(p.seed));
      clear();
      drawn = planets.map(build);
      if (kept) for (const d of drawn) d.formed = before.has(d.planet.seed) ? 1 : 0;
      else span = spanOf(planets);
      drawnFor = '';
    },

    frame(f: SystemViewFrame): void {
      const shown = f.level > 0.002 && drawn.length > 0;
      back.visible = front.visible = shown;
      if (!shown) {
        // Nothing forms unseen: a planet that formed while the view was in the field is simply
        // there the next time you look, with the rest already making room for it.
        for (const d of drawn) d.formed = 1;
        span = 0;
        return;
      }

      const e = smoothstep(f.level);
      // How much room there is: the outer orbit stays inside the screen.
      const across = f.width / 2 - 36;
      const down = f.height / 2 - 44;
      // Rising as it pulls back, as far as the screen's height has room for.
      const fieldSquash = Math.max(0.05, f.squash);
      const rise = Math.min(STEEPEST, Math.max(fieldSquash, down / Math.max(1, across)));
      const squash = fieldSquash + (rise - fieldSquash) * e;
      const depth = Math.sqrt(Math.max(0, 1 - squash * squash));
      // Inner orbit clear of the star and its glow.
      const inner = f.starRadius * 2.6 + 12;
      const outer = Math.max(inner + 40, Math.min(across, down / squash));
      const spanTo = spanOf(drawn.map((d) => d.planet));
      span = f.reducedMotion || span === 0 ? spanTo : span + (spanTo - span) * (1 - Math.exp(-0.8 * f.dt));
      // Pulling back: everything starts bigger and settles in as the view steps back.
      const pull = PULL + (1 - PULL) * e;
      const radiusOf = (orbit: number): number => (inner + (outer - inner) * (Math.log(orbit) / span)) * pull;
      const unit = Math.min(9.5, Math.max(4.5, Math.min(f.width, f.height) * 0.012)) * (1 + (pull - 1) * 0.5);

      // The orbits, as faint lines: redrawn only when the layout changes.
      for (const d of drawn) d.formed = f.reducedMotion ? 1 : Math.min(1, d.formed + f.dt / FORMING);
      const layout = [inner, outer, squash * 1000, pull * 1000, span * 1000, ...drawn.map((d) => d.formed * 50)]
        .map(Math.round)
        .join('|');
      if (layout !== drawnFor) {
        drawnFor = layout;
        orbits.clear();
        for (const d of drawn) {
          const r = radiusOf(d.planet.orbit);
          orbits.ellipse(0, 0, r, r * squash).stroke({ width: 1, color: 0xa9b8dc, alpha: 0.16 * d.formed });
        }
      }
      orbits.position.set(f.centreX, f.centreY);
      orbits.alpha = e;

      for (const d of drawn) {
        const p = d.planet;
        const angle = p.phase + (f.time / p.period) * Math.PI * 2;
        const r = radiusOf(p.orbit);
        const x = Math.cos(angle) * r;
        const y = Math.sin(angle) * r;
        const sx = f.centreX + x;
        const sy = f.centreY + y * squash;
        // The near half of the plane is in front of the star.
        const layer = y > 0 ? front : back;
        if (d.group.parent !== layer) layer.addChild(d.group);
        // A planet that has just formed comes up out of nothing, and a little larger than it
        // will settle at, as the last of its dust falls in.
        const forming = smoothstep(d.formed);
        const size = unit * p.size * (1 + (1 - forming) * 0.6);
        d.quad.mesh.position.set(sx, sy);
        d.quad.mesh.scale.set(size);
        const u = d.quad.uniforms;
        u.uAlpha = e * forming;
        u.uEdge = Math.min(0.5, 1.5 / Math.max(2, size));
        u.uTime = f.time;
        // Lit by the star: from the planet towards the middle, in view space.
        const toStar = normalise(-x, -y * squash, -y * depth);
        d.light.set(toStar);

        if (d.rings) {
          for (const ring of d.rings) {
            ring.mesh.position.set(sx, sy);
            ring.mesh.scale.set(size, size * squash);
            const ru = ring.uniforms;
            ru.uSquash = squash;
            ru.uLevel = e * forming;
            ru.uTime = f.time;
            ru.uEdge = Math.min(0.5, 1.5 / Math.max(2, size));
            (ru.uLightDir as Float32Array).set(toStar);
          }
        }

        d.moons.forEach((moon, k) => {
          const moonAngle = (f.time / (7 + k * 3.5)) * Math.PI * 2 + k * 1.7;
          const mr = size * (1.7 + k * 0.45);
          const mx = Math.cos(moonAngle) * mr;
          const my = Math.sin(moonAngle) * mr;
          // Behind its giant on the far side of its orbit, in front on the near.
          moon.zIndex = my > 0 ? 2 : -2;
          moon.position.set(sx + mx, sy + my * squash);
          moon.scale.set(Math.max(1.2, size * 0.16) / 60);
          moon.alpha = e * forming * 0.9;
        });
      }
    },

    destroy(): void {
      clear();
      back.destroy({ children: true });
      front.destroy({ children: true });
    },
  };
}
