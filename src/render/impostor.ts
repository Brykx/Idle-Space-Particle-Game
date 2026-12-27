import {
  Container,
  GlProgram,
  Mesh,
  MeshGeometry,
  RendererType,
  Shader,
  UniformGroup,
  type Renderer,
} from 'pixi.js';
import { BODY_SHADERS, VERTEX } from './shading';
import type { BodyKind } from '../sim/stages';
import type { WorldLifeState } from './worldLife';

/**
 * Pixi plumbing for the shader bodies. The GLSL lives in `shading.ts`; this file only builds
 * a quad per kind, hands it its uniforms, and keeps them pointing at the right values.
 *
 * One mesh per kind rather than one mesh with a switchable shader: a stage change is a
 * crossfade, so two of them have to be on screen at once, and a program swap mid-fade would
 * cut. They are cheap -- four vertices each -- and Pixi does not compile a program until the
 * first frame that draws it, so the seven you have not reached yet cost nothing.
 */

export interface BodyState {
  /** On-screen radius of the body itself, in pixels. The quad is wider. */
  radius: number;
  /** Packed RGB from the current stage. */
  tint: number;
  /** 0..1, for the crossfade at a promotion. */
  alpha: number;
  /** 0..1, brightening from what the core just absorbed. */
  flash: number;
  /** Seconds. Frozen when the player has asked for reduced motion. */
  time: number;
  // The signature moments, each read by one kind only. Left out, each is at rest: a rock as
  // lumpy and cold as ever, a whole gas giant, a star one colour all over.

  /** Rock: 0 lumpy to 1 round, and the heat glowing in its seams as it slumps. */
  round?: number;
  heat?: number;
  /** Gas: how far the envelope has gathered, 0..1, and the planet's radius inside it, in body radii. */
  envelope?: number;
  inner?: number;
  /** Star: how far a new class's temperature has spread, 0..1, and the colour it is replacing. */
  sweep?: number;
  from?: number;
  /** World: the planet's fork, its sea level and how arid it is. */
  sea?: number;
  arid?: number;
  /** Gas: the shadow its rings cast on it, 0..1, and how squashed their plane is on screen. */
  ringShade?: number;
  ringSquash?: number;
  /**
   * Rock, world, gas and ember: up to four impacts, four numbers each — where on the body it
   * struck, as a body-space direction, and how many seconds ago. A negative age is none.
   */
  scars?: Float32Array;
  /** Neutron star: where its beams have swept to, in radians, and how far it has reddened going out. */
  spin?: number;
  redden?: number;
  /**
   * Black hole: how lit its disc is, from 0 (quiet, a thin ring round the shadow) to 1 (fed); its
   * class on its own ladder, 0..6, which cools the disc; which way the disc turns, +1 when its
   * right side comes towards you; and the cosine of its inclination, the field's squash.
   */
  level?: number;
  holeClass?: number;
  sense?: number;
  squash?: number;
  /** Black hole, at First Dark: how far out the disc has lit, the photon ring's brightness, and the ringdown. */
  lit?: number;
  ring?: number;
  strain?: number;
  /**
   * The colour of the light falling on it from outside, brightest channel 1. Left out, white:
   * every body as it always was. Read by the rock, the world and the gas giant.
   */
  sun?: readonly [number, number, number];
  /** World: life on it, and its coasts and its turn. Left out, a world with none. */
  life?: WorldLifeState;
}

/** Each kind's own uniforms, from the state's fields; a field left out leaves the kind at rest. */
const OWN_UNIFORMS: Record<string, keyof BodyState> = {
  uSpin: 'spin',
  uRedden: 'redden',
  uLevel: 'level',
  uClass: 'holeClass',
  uSense: 'sense',
  uSquash: 'squash',
  uLit: 'lit',
  uRing: 'ring',
  uStrain: 'strain',
};

const WHITE = new Float32Array([1, 1, 1]);

/** A uniform for a group: a value, its type, and for an array how many. */
type UniformSpec = { value: unknown; type: string; size?: number };

/** The world's uniforms for life, at rest: a world with none, turning as it always did. */
function lifeUniforms(): Record<string, UniformSpec> {
  const f = (value: number): UniformSpec => ({ value, type: 'f32' });
  const rgb = (): UniformSpec => ({ value: new Float32Array(3), type: 'vec3<f32>' });
  return {
    uLand: f(0),
    uHeld: f(0),
    uTurn: f(0),
    uLife: f(0),
    uGlint: { value: new Float32Array(64), type: 'vec4<f32>', size: 16 },
    uGlintColour: rgb(),
    uSite: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
    uReach: f(0),
    uSheen: f(0),
    uSheenColour: rgb(),
    uMats: f(0),
    uMatsColour: rgb(),
    uHaze: f(0),
    uHazeColour: rgb(),
    uClear: f(0),
    uRust: f(0),
    uDeep: f(0),
    uWeed: f(0),
    uReefs: f(0),
    uIce: f(0),
    uCover: f(0),
    uForest: f(0),
    uFlowers: f(0),
    uLeafColour: rgb(),
    uForestColour: rgb(),
    uFire: f(0),
    uLights: f(0),
    uLock: f(0),
    uSeason: f(0),
    uTurning: f(0),
    uWonder: { value: new Float32Array([0, 0, 1, 0]), type: 'vec4<f32>' },
    uWonderKind: f(0),
    uWonderAge: f(0),
  };
}

/** Life's look into the world's uniforms; without it, every layer back at rest. */
function writeLife(u: Record<string, unknown>, life: WorldLifeState | undefined): void {
  if (!life) {
    u.uLand = 0;
    u.uHeld = 0;
    u.uTurn = 0;
    u.uLife = 0;
    u.uWonderKind = 0;
    return;
  }
  const look = life.look;
  u.uLand = life.land;
  u.uHeld = life.held;
  u.uTurn = life.turn;
  u.uLife = life.life;
  (u.uGlint as Float32Array).set(life.glints);
  setRgb(u.uGlintColour as Float32Array, life.glintColour);
  (u.uSite as Float32Array).set(life.site);
  u.uReach = look.sheenReach;
  u.uSheen = look.sheen;
  setRgb(u.uSheenColour as Float32Array, look.sheenColour);
  u.uMats = look.mats;
  setRgb(u.uMatsColour as Float32Array, look.matsColour);
  u.uHaze = look.haze;
  setRgb(u.uHazeColour as Float32Array, look.hazeColour);
  u.uClear = look.clear;
  u.uRust = look.rust;
  u.uDeep = look.deep;
  u.uWeed = look.weed;
  u.uReefs = look.reefs;
  u.uIce = look.ice;
  u.uCover = look.cover;
  u.uForest = look.forest;
  u.uFlowers = look.flowers;
  setRgb(u.uLeafColour as Float32Array, look.leafColour);
  setRgb(u.uForestColour as Float32Array, look.forestColour);
  u.uFire = look.fire;
  u.uLights = look.lights;
  u.uLock = look.lock;
  u.uSeason = look.season;
  u.uTurning = look.turning;
  const wonder = life.wonder;
  u.uWonderKind = wonder ? (wonder[0] as number) : 0;
  if (wonder) {
    (u.uWonder as Float32Array).set(wonder.subarray(1, 5));
    u.uWonderAge = wonder[5] as number;
  }
}

/** No impacts: every age negative. */
const NO_SCARS = new Float32Array([0, 0, 1, -1, 0, 0, 1, -1, 0, 0, 1, -1, 0, 0, 1, -1]);
const SCAR_UNIFORMS = ['uScar0', 'uScar1', 'uScar2', 'uScar3'] as const;

export interface Bodies {
  /** Add this to the stage where the core belongs. */
  view: Container;
  /** Draw one kind at the given strength; anything not named this frame is hidden. */
  show(kind: BodyKind, state: BodyState, depth?: number): void;
  /** Hide everything that `show` was not called for since the last `begin`. */
  begin(): void;
  end(): void;
  destroy(): void;
}

interface Entry {
  mesh: Mesh<MeshGeometry, Shader>;
  uniforms: Record<string, unknown>;
  /** This kind's own uniforms and the values that leave it at rest. */
  own: Array<[string, number]>;
  tint: Float32Array;
  from: Float32Array;
  extent: number;
  shader: Shader;
  geometry: MeshGeometry;
}

/** Write a packed RGB colour into a vec3 uniform. */
export function setRgb(target: Float32Array, colour: number): void {
  target[0] = ((colour >> 16) & 0xff) / 255;
  target[1] = ((colour >> 8) & 0xff) / 255;
  target[2] = (colour & 0xff) / 255;
}

export interface QuadMesh {
  mesh: Mesh<MeshGeometry, Shader>;
  /** Write each frame's values here: see the note in `quadMesh`. */
  uniforms: Record<string, unknown>;
  shader: Shader;
  geometry: MeshGeometry;
}

/**
 * One quad running to +/- `extent` in local space, so whatever it draws has a radius of 1, with
 * a fragment program from `shading.ts` and the uniforms every one of them reads, plus `extra`.
 */
export function quadMesh(
  fragment: string,
  name: string,
  extent: number,
  seed: number,
  extra: Record<string, UniformSpec> = {},
): QuadMesh {
  const e = extent;
  const geometry = new MeshGeometry({
    positions: new Float32Array([-e, -e, e, -e, e, e, -e, e]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });

  // A UniformGroup flattens its structures into a `uniforms` map at construction and copies
  // scalars by value, so writing back to the structures uploads nothing. Every frame's
  // update has to land on `group.uniforms`.
  const group = new UniformGroup({
    uTime: { value: 0, type: 'f32' },
    uAlpha: { value: 1, type: 'f32' },
    uFlash: { value: 0, type: 'f32' },
    uEdge: { value: 0.02, type: 'f32' },
    uExtent: { value: e, type: 'f32' },
    uTint: { value: new Float32Array([0.8, 0.7, 0.55]), type: 'vec3<f32>' },
    uSeed: { value: seed, type: 'f32' },
    uSun: { value: new Float32Array([1, 1, 1]), type: 'vec3<f32>' },
    uRound: { value: 0, type: 'f32' },
    uHeat: { value: 0, type: 'f32' },
    uEnvelope: { value: 1, type: 'f32' },
    uInner: { value: 0, type: 'f32' },
    uSweep: { value: 1, type: 'f32' },
    uFrom: { value: new Float32Array([0.8, 0.7, 0.55]), type: 'vec3<f32>' },
    uSea: { value: 0, type: 'f32' },
    uArid: { value: 0, type: 'f32' },
    uRingShade: { value: 0, type: 'f32' },
    uRingSquash: { value: 1, type: 'f32' },
    uScar0: { value: new Float32Array([0, 0, 1, -1]), type: 'vec4<f32>' },
    uScar1: { value: new Float32Array([0, 0, 1, -1]), type: 'vec4<f32>' },
    uScar2: { value: new Float32Array([0, 0, 1, -1]), type: 'vec4<f32>' },
    uScar3: { value: new Float32Array([0, 0, 1, -1]), type: 'vec4<f32>' },
    ...extra,
  } as ConstructorParameters<typeof UniformGroup>[0]);

  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment, name }),
    resources: { bodyUniforms: group },
  });

  const mesh = new Mesh<MeshGeometry, Shader>({ geometry, shader });
  return { mesh, uniforms: group.uniforms as Record<string, unknown>, shader, geometry };
}

function build(kind: BodyKind): Entry {
  const spec = BODY_SHADERS[kind];
  // Local space runs to +/- extent so the body's own radius is 1, whatever room the kind
  // needs around it for an atmosphere, a corona or a disc.
  const quad = quadMesh(spec.fragment, `body-${kind}`, spec.extent, spec.seed, {
    ...spec.uniforms,
    ...(kind === 'world' ? lifeUniforms() : {}),
  });
  quad.mesh.blendMode = spec.blend;
  quad.mesh.visible = false;
  return {
    mesh: quad.mesh,
    uniforms: quad.uniforms,
    own: Object.entries(spec.uniforms).map(([name, u]) => [name, u.value]),
    tint: quad.uniforms.uTint as Float32Array,
    from: quad.uniforms.uFrom as Float32Array,
    extent: spec.extent,
    shader: quad.shader,
    geometry: quad.geometry,
  };
}

const KINDS = Object.keys(BODY_SHADERS) as BodyKind[];

/**
 * Build the shader bodies, or return null if this renderer cannot run them.
 *
 * The shaders are GLSL, so a WebGPU renderer has nothing to compile. The app asks for WebGL,
 * but asking is not getting, and a caller that ignored the null would lose the core entirely
 * over what is meant to be a cosmetic upgrade.
 */
export function createBodies(renderer: Renderer): Bodies | null {
  if (renderer.type !== RendererType.WEBGL) return null;

  const view = new Container();
  // During a promotion two bodies are on screen at once, and which one is in front decides
  // whether the fade looks like a dissolve or like a flicker. Depth is set per frame by the
  // caller rather than left to the order these were built in.
  view.sortableChildren = true;
  const entries = new Map<BodyKind, Entry>();
  for (const kind of KINDS) {
    const entry = build(kind);
    entries.set(kind, entry);
    view.addChild(entry.mesh);
  }

  let drawn = new Set<BodyKind>();

  return {
    view,

    begin(): void {
      drawn = new Set();
    },

    show(kind, state, depth = 0): void {
      const entry = entries.get(kind);
      if (!entry) return;
      drawn.add(kind);

      entry.mesh.visible = true;
      entry.mesh.zIndex = depth;
      entry.mesh.scale.set(state.radius);

      const u = entry.uniforms;
      u.uTime = state.time;
      u.uAlpha = state.alpha;
      u.uFlash = state.flash;
      // One screen pixel, expressed in body radii, so every soft edge is a pixel wide
      // whatever size the core has reached.
      u.uEdge = Math.min(0.5, 1.5 / Math.max(2, state.radius));

      setRgb(entry.tint, state.tint);
      (u.uSun as Float32Array).set(state.sun ?? WHITE);
      if (kind === 'world') writeLife(u, state.life);

      u.uRound = state.round ?? 0;
      u.uHeat = state.heat ?? 0;
      u.uEnvelope = state.envelope ?? 1;
      u.uInner = state.inner ?? 0;
      u.uSweep = state.sweep ?? 1;
      setRgb(entry.from, state.from ?? state.tint);
      u.uSea = state.sea ?? 0;
      u.uArid = state.arid ?? 0;
      u.uRingShade = state.ringShade ?? 0;
      u.uRingSquash = state.ringSquash ?? 1;
      const scars = state.scars ?? NO_SCARS;
      SCAR_UNIFORMS.forEach((name, i) => (u[name] as Float32Array).set(scars.subarray(i * 4, i * 4 + 4)));
      for (const [name, rest] of entry.own) {
        const field = OWN_UNIFORMS[name];
        const value = field === undefined ? undefined : state[field];
        u[name] = typeof value === 'number' ? value : rest;
      }
    },

    end(): void {
      for (const [kind, entry] of entries) {
        if (!drawn.has(kind)) entry.mesh.visible = false;
      }
    },

    destroy(): void {
      for (const entry of entries.values()) {
        entry.mesh.destroy();
        entry.shader.destroy(true);
        entry.geometry.destroy();
      }
      entries.clear();
      view.destroy();
    },
  };
}
