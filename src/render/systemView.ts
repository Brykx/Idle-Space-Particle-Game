import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { quadMesh, setRgb, type QuadMesh } from './impostor';
import { BODY_SHADERS, LIT_RING_FRAGMENT, LIT_WORLD_FRAGMENT, MOON_FRAGMENT, SPIN, WANDERER_FRAGMENT } from './shading';
import { ALIVE_FRAGMENT, homeLookAt, leavesColour } from './aliveShading';
import { alivenessAt, lifeBodiesOf, type LifeBody, type Planet } from '../sim/planets';
import { lightStage, type Leaves } from '../sim/life';
import { stageAt } from '../sim/stages';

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
 *
 * **The world's own system** is the one exception to "the star you are making". What is in the
 * middle of the field then is the world, not its star, so stepping back the world goes out to
 * its orbit with its two moons and the view draws the star itself, in the middle. From Leaving
 * its moons and planets come alive one by one (`sim/planets.ts`): lights on their night sides,
 * or on a giant's moons, and colour on the worlds that can hold it. The world is alive all along.
 * All of it is lit by its star's own colour, red, orange or gold. One that comes alive while the
 * view is watched gives a glint as it does, a breath of warm light that settles; one that came
 * alive while nobody was looking is simply alive the next time you do.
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
  /**
   * The star's radius on screen, which the innermost orbit keeps clear of. In the world's own
   * system, the size the view draws its star at.
   */
  starRadius: number;
}

/**
 * Life round the world's star, as the view needs it: the same fields as the field's
 * `WorldLifeSpec`, so the game can hand over the one it already has.
 */
export interface SystemLife {
  /** Seconds since First Life. */
  seconds: number;
  /** Its star: 0 a red dwarf, 1 an orange dwarf, 2 a yellow dwarf. */
  light: number;
  /** The colour of what eats light. */
  leaves: Leaves;
}

export interface SystemViewLayer {
  /** Behind the star. */
  back: Container;
  /** In front of it. */
  front: Container;
  setPlanets(planets: Planet[]): void;
  /** Life round the world's star, or null. Only a system with the world in it comes alive. */
  setLife(life: SystemLife | null): void;
  /** Whether the planets are the world's own system, with its star drawn by the view. */
  readonly home: boolean;
  /** Where the world is on screen while its system is shown, so a tap on it can bring you back. */
  homeOnScreen(): { x: number; y: number; radius: number } | null;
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
  /**
   * Life on it, in the world's system: where it comes in the order of coming alive, and the
   * quad over it that draws its colour and its lights. A giant has no quad: its lights are on
   * its moons. Both null for a run's planets.
   */
  body: LifeBody | null;
  alive: QuadMesh | null;
  /** The world's own two moons: small rocks lit by the star, each lighting in its turn. */
  homeMoons: HomeMoon[];
  /** Its glint as it came alive while watched, made only then. */
  glint: Glint | null;
}

interface HomeMoon {
  quad: QuadMesh;
  alive: QuadMesh;
  body: LifeBody | null;
  glint: Glint | null;
}

interface Glint {
  sprite: Sprite;
  /** On the view's own clock. */
  at: number;
}

/** A body coming alive while watched: the warm light of its first lights, and how long it takes to settle. */
export const GLINT = 0xffdcae;
const GLINT_SECONDS = 2.4;
/**
 * More of life's clock than this between two frames is an absence, which the game credits all at
 * once when you come back: what came alive in it came alive unseen, and does not glint.
 */
const WATCHED_GAP = 3600;

/** The world's moons, against the world: their size, how far out they go, and how long they take. */
const HOME_MOON_SIZE = 0.3;
const HOME_MOON_ORBITS = [2.1, 3.0] as const;
const HOME_MOON_PERIODS = [9, 16] as const;
/** The world's moons: grey, as rock with no air is. */
const ROCK_GREYS = [0xa39d96, 0x8f8a86];
/** A giant's moons once lit: the warm light of somewhere lived in. */
const LIT_MOON = 0xffd8a0;
const MOON_GREY = 0xc9c4bc;
/** How much of its star's own colour the light on the world's system takes. */
const STARLIGHT = 0.5;

function mixRgb(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * k);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** A colour lit by a light: the two multiplied, channel by channel. */
function litBy(colour: number, light: number): number {
  const ch = (c: number, s: number) => (c >> s) & 0xff;
  const m = (s: number) => Math.round((ch(colour, s) * ch(light, s)) / 255);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

/** The overlay that brings a body alive, with the turn of the shader it lies over. */
function aliveQuad(name: string, extent: number, seed: number, turn: readonly [number, number], land: boolean): QuadMesh {
  const quad = quadMesh(ALIVE_FRAGMENT, name, extent, seed, {
    uLightDir: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
    uTurn: { value: new Float32Array(turn), type: 'vec2<f32>' },
    uLand: { value: land ? 1 : 0, type: 'f32' },
    uLights: { value: 0, type: 'f32' },
    uCover: { value: 0, type: 'f32' },
    uShallows: { value: 0, type: 'f32' },
    uHaze: { value: 0, type: 'f32' },
    uLeaves: { value: new Float32Array([0.22, 0.4, 0.15]), type: 'vec3<f32>' },
    uSun: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
  });
  quad.mesh.blendMode = 'normal';
  quad.mesh.zIndex = 0.5;
  return quad;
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
      for (const quad of [d.quad, ...(d.rings ?? []), ...(d.alive ? [d.alive] : []), ...d.homeMoons.flatMap((m) => [m.quad, m.alive])]) {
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
    for (const sprite of glints.splice(0)) sprite.destroy();
    glintLayer.removeFromParent();
  }

  function build(planet: Planet, index: number, bodies: readonly LifeBody[]): Drawn {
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
    // The world's own moons are small rocks, lit by the star as it is; anyone else's are points.
    const moons = planet.home
      ? []
      : Array.from({ length: planet.moons }, () => {
          const moon = new Sprite(textures.dot);
          moon.anchor.set(0.5);
          moon.tint = MOON_GREY;
          return moon;
        });
    const body = bodies.find((b) => b.planet === index && b.moon === null) ?? null;
    // Lights on its own night side, and colour on its land: on rock and on worlds. A giant's
    // lights are on its moons.
    const alive =
      body && (planet.kind === 'rock' || planet.kind === 'world')
        ? aliveQuad(
            'system-alive',
            planet.kind === 'world' ? 1.35 : 1.1,
            planet.seed,
            planet.kind === 'world' ? SPIN.world : [0.02, 0.3],
            planet.kind === 'world',
          )
        : null;
    if (alive) {
      alive.uniforms.uSea = planet.sea;
      alive.uniforms.uArid = planet.arid;
    }
    const homeMoons: HomeMoon[] = planet.home
      ? Array.from({ length: planet.moons }, (_, k) => {
          const seed = planet.seed + 17 + k * 29;
          const quad = quadMesh(MOON_FRAGMENT, 'system-rock', 1.1, seed, {
            uLightDir: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
          });
          quad.mesh.blendMode = 'normal';
          setRgb(quad.uniforms.uTint as Float32Array, ROCK_GREYS[k % ROCK_GREYS.length] ?? MOON_GREY);
          const lights = aliveQuad('system-alive', 1.1, seed, [0.02, 0.3], false);
          return { quad, alive: lights, body: bodies.find((b) => b.planet === index && b.moon === k) ?? null, glint: null };
        })
      : [];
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
    if (alive) group.addChild(alive.mesh);
    for (const moon of homeMoons) group.addChild(moon.quad.mesh, moon.alive.mesh);
    const giantBody = planet.kind === 'giant' || planet.kind === 'ice' ? body : null;
    return {
      planet,
      group,
      quad,
      light: quad.uniforms.uLightDir as Float32Array,
      rings,
      moons,
      formed: 1,
      body: alive || giantBody ? body : null,
      alive,
      homeMoons,
      glint: null,
    };
  }

  const spanOf = (planets: Planet[]): number => Math.log(Math.max(SPAN, planets[planets.length - 1]?.orbit ?? 1));

  // --- the world's own star, drawn here because the field's middle is the world

  let life: SystemLife | null = null;
  /** The life the view last drew, while it was watched; and its own clock, which glints settle by. */
  let watchedSeconds: number | null = null;
  let clock = 0;
  const glints: Sprite[] = [];
  // In the layers only while there are glints: a run's system never has any.
  const glintLayer = new Container();
  glintLayer.blendMode = 'add';
  let home = false;
  let homeAt: { x: number; y: number; radius: number } | null = null;
  let sun: { group: Container; quad: QuadMesh; glow: Sprite } | null = null;

  /** A glint where a body has just come alive, while the view is watched: its own, begun again if it had one. */
  function glintAt(previous: Glint | null): Glint {
    if (previous) {
      previous.at = clock;
      return previous;
    }
    const sprite = new Sprite(textures.dot);
    sprite.anchor.set(0.5);
    sprite.tint = GLINT;
    sprite.visible = false;
    glintLayer.addChild(sprite);
    glints.push(sprite);
    return { sprite, at: clock };
  }

  /** Draw a glint, if there is one, over a body `size` across at (x, y): a breath that settles. */
  function drawGlint(glint: Glint | null, x: number, y: number, size: number, e: number, reduced: boolean): void {
    if (!glint) return;
    const since = clock - glint.at;
    glint.sprite.visible = since < GLINT_SECONDS && e > 0.01;
    if (!glint.sprite.visible) return;
    const rise = Math.min(1, since / 0.25);
    const fall = Math.exp(-since / 0.7);
    glint.sprite.position.set(x, y);
    glint.sprite.alpha = 0.85 * rise * fall * e;
    // Reduced motion: it brightens and fades in place, without spreading.
    const spread = reduced ? 1 : 1 + 1.2 * (1 - fall);
    glint.sprite.scale.set((Math.max(6, size * 3.2) * spread) / Math.max(1, textures.dot.width));
  }

  function makeSun(): { group: Container; quad: QuadMesh; glow: Sprite } {
    const spec = BODY_SHADERS.star;
    const quad = quadMesh(spec.fragment, 'system-sun', spec.extent, spec.seed);
    quad.mesh.blendMode = 'add';
    const glow = new Sprite(textures.dot);
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    const group = new Container();
    group.addChild(glow, quad.mesh);
    // Behind the field's middle, where the world is: as the view pulls back the world draws
    // away in front of its star, which comes out from behind it, its corona round the limb.
    back.addChildAt(group, 1);
    return { group, quad, glow };
  }

  return {
    back,
    front,

    get home(): boolean {
      return home;
    },

    homeOnScreen(): { x: number; y: number; radius: number } | null {
      return home ? homeAt : null;
    },

    setLife(next: SystemLife | null): void {
      life = next;
    },

    setPlanets(planets: Planet[]): void {
      // A planet that was already there stays as it was; one that was not has just formed, and
      // comes up out of nothing. A system with nothing in common with the last is another
      // star's, and is simply there.
      const before = new Set(drawn.map((d) => d.planet.seed));
      const kept = planets.some((p) => before.has(p.seed));
      clear();
      const bodies = lifeBodiesOf(planets);
      home = bodies.length > 0;
      homeAt = null;
      drawn = planets.map((planet, index) => build(planet, index, bodies));
      if (kept) for (const d of drawn) d.formed = before.has(d.planet.seed) ? 1 : 0;
      else span = spanOf(planets);
      drawnFor = '';
    },

    frame(f: SystemViewFrame): void {
      const shown = f.level > 0.002 && drawn.length > 0;
      back.visible = front.visible = shown;
      if (sun) sun.group.visible = shown && home;
      clock += f.dt;
      // What has come alive since the last frame it was watched in glints; what came alive while
      // it was not is simply alive.
      const watched = shown && f.level > 0.5 && home && life !== null;
      const since = watched ? watchedSeconds : null;
      watchedSeconds = watched && life ? life.seconds : null;
      if (since !== null && life && life.seconds > since && life.seconds - since <= WATCHED_GAP) {
        for (const d of drawn) {
          if (d.body && d.body.from > since && d.body.from <= life.seconds) d.glint = glintAt(d.glint);
          for (const moon of d.homeMoons) {
            if (moon.body && moon.body.from > since && moon.body.from <= life.seconds) moon.glint = glintAt(moon.glint);
          }
        }
      }
      // Over the planets, which move from layer to layer as they go round.
      if (glints.length > 0 && front.children[front.children.length - 1] !== glintLayer) front.addChild(glintLayer);
      if (!shown) {
        homeAt = null;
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

      // The world's own star, in the middle, in its own colour; and its light on everything round it.
      const starColour = home && life ? stageAt(lightStage(life.light)).look.core : 0xffffff;
      const light = home ? mixRgb(0xffffff, starColour, STARLIGHT) : 0xffffff;
      if (home) {
        sun ??= makeSun();
        const r = f.starRadius * (1 + (pull - 1) * 0.5);
        sun.quad.mesh.position.set(f.centreX, f.centreY);
        sun.quad.mesh.scale.set(r);
        const su = sun.quad.uniforms;
        su.uAlpha = e;
        su.uTime = f.time;
        su.uEdge = Math.min(0.5, 1.5 / Math.max(2, r));
        setRgb(su.uTint as Float32Array, starColour);
        setRgb(su.uFrom as Float32Array, starColour);
        sun.glow.position.set(f.centreX, f.centreY);
        sun.glow.tint = starColour;
        sun.glow.alpha = 0.42 * e;
        sun.glow.scale.set((r * 6) / Math.max(1, textures.dot.width));
      }
      const look = home && life ? homeLookAt(life.seconds) : null;
      const leaves = life ? leavesColour(life.leaves, life.light) : null;
      const sunRgb = [((light >> 16) & 0xff) / 255, ((light >> 8) & 0xff) / 255, (light & 0xff) / 255] as const;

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
        if (home) {
          setRgb(u.uTint as Float32Array, litBy(p.tint, light));
          if (p.home) homeAt = { x: sx, y: sy, radius: size };
        }

        // Life on it: its colour and its lights, as far as they have come.
        const now = d.body && life ? alivenessAt(d.body, life.seconds) : null;
        if (d.alive) {
          const a = d.alive;
          a.mesh.visible = now !== null;
          if (now) {
            a.mesh.position.set(sx, sy);
            a.mesh.scale.set(size);
            const au = a.uniforms;
            au.uAlpha = e * forming;
            au.uEdge = u.uEdge;
            au.uTime = f.time;
            au.uLights = now.lights;
            au.uCover = now.colour;
            au.uShallows = p.home ? (look?.shallows ?? 0) : now.colour;
            au.uHaze = p.home ? (look?.haze ?? 0) : 0;
            (au.uLightDir as Float32Array).set(toStar);
            if (leaves) (au.uLeaves as Float32Array).set(leaves);
            (au.uSun as Float32Array).set(sunRgb);
          }
        }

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

        // A giant's moons, which are where its lights are once it is alive.
        const lit = d.alive === null && now ? now.lights : 0;
        d.moons.forEach((moon, k) => {
          const moonAngle = (f.time / (7 + k * 3.5)) * Math.PI * 2 + k * 1.7;
          // Out past a ring system, if it has one.
          const mr = size * ((p.rings ? 2.6 : 1.7) + k * 0.45);
          const mx = Math.cos(moonAngle) * mr;
          const my = Math.sin(moonAngle) * mr;
          // Behind its giant on the far side of its orbit, in front on the near.
          moon.zIndex = my > 0 ? 2 : -2;
          moon.position.set(sx + mx, sy + my * squash);
          moon.scale.set(Math.max(1.2, size * 0.16) / 60);
          moon.tint = lit > 0 ? mixRgb(MOON_GREY, LIT_MOON, lit * 0.6) : MOON_GREY;
          moon.alpha = e * forming * 0.9;
        });

        // The world's own two moons: rocks lit by the star, going round it, each lighting in turn.
        d.homeMoons.forEach((moon, k) => {
          const period = HOME_MOON_PERIODS[k] ?? 16 + 7 * k;
          const moonAngle = (f.time / period) * Math.PI * 2 + k * 2.4 + p.phase;
          const mr = size * (HOME_MOON_ORBITS[k] ?? 3 + 0.9 * k);
          const mx = Math.cos(moonAngle) * mr;
          const my = Math.sin(moonAngle) * mr;
          const z = my > 0 ? 2 : -2;
          const ms = Math.max(1.6, size * HOME_MOON_SIZE);
          const edge = Math.min(0.5, 1.5 / Math.max(2, ms));
          for (const quad of [moon.quad, moon.alive]) {
            quad.mesh.zIndex = z + (quad === moon.alive ? 0.5 : 0);
            quad.mesh.position.set(sx + mx, sy + my * squash);
            quad.mesh.scale.set(ms);
            const mu = quad.uniforms;
            mu.uAlpha = e * forming;
            mu.uEdge = edge;
            mu.uTime = f.time;
            (mu.uLightDir as Float32Array).set(toStar);
          }
          setRgb(moon.quad.uniforms.uTint as Float32Array, litBy(ROCK_GREYS[k % ROCK_GREYS.length] ?? MOON_GREY, light));
          const moonNow = moon.body && life ? alivenessAt(moon.body, life.seconds) : null;
          moon.alive.mesh.visible = moonNow !== null && moonNow.lights > 0;
          moon.alive.uniforms.uLights = moonNow?.lights ?? 0;
          (moon.alive.uniforms.uSun as Float32Array).set(sunRgb);
          drawGlint(moon.glint, sx + mx, sy + my * squash, ms, e * forming, f.reducedMotion);
        });
        drawGlint(d.glint, sx, sy, size, e * forming, f.reducedMotion);
      }
    },

    destroy(): void {
      clear();
      glintLayer.destroy();
      if (sun) {
        sun.quad.shader.destroy();
        sun.quad.geometry.destroy();
        sun = null;
      }
      back.destroy({ children: true });
      front.destroy({ children: true });
    },
  };
}
