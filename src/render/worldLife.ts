import {
  FIRST_GLINT,
  FIRST_LIFE_REACH,
  LIFELESS,
  LOCK_SECONDS,
  glintBrightness,
  groundAngle,
  seasonAt,
  sunLight,
  unpackRgb,
  worldLifeLook,
  YEAR,
  type Rgb,
  type WorldLifeLook,
  type WorldLifeSpec,
} from './lifeLook';
import {
  GLINTS,
  VIEW_LIGHT,
  WORLD_SEED,
  bodyToView,
  dot,
  landFor,
  lifeSite,
  normalise,
  type LifeSite,
  type Vec3,
} from './lifeSites';

/**
 * The field's side of life on its world: which way the world has turned, where its life began
 * and its glints are, the light it is lit by, and the look of the rung it is on, as the numbers
 * the world's shader reads. Kept out of the field so the field only hands it what it knows and
 * passes on what comes back.
 */

/** What the world's shader reads for life, ready to upload. At rest, a world with none. */
export interface WorldLifeState {
  /** The light it is lit by: white, or its star's. */
  sun: Rgb;
  /** Its geography, by its seed: an offset into the noise. */
  land: number;
  /** 1 when life's clock holds the world's turn, at `turn` radians; 0 when it turns as ever. */
  held: number;
  turn: number;
  /** 0 when there is no life to draw at all. */
  life: number;
  look: WorldLifeLook;
  /** Sixteen glints, four numbers each: where (body space) and how bright. */
  glints: Float32Array;
  glintColour: number;
  /** Where life began, in body space. */
  site: Vec3;
  /** How fast the ground is turning now, in radians a second of real time. */
  spin: number;
  /** A sight on its surface, as the sights layer gives it (`worldSight`), or none. */
  wonder?: Float32Array | null;
}

/** What the field knows, each frame. */
export interface WorldLifeInput {
  /** Real seconds since the last frame, capped as the field caps them. */
  wallDt: number;
  /** The field's own clock, which the world turns by when life does not hold it. */
  time: number;
  life: WorldLifeSpec | undefined;
  sun: number | undefined;
  /** The world's fork, as the field's rates have it. */
  sea: number;
  systemSeed: number;
  reducedMotion: boolean;
  /** Whether the body being drawn is a world, and was last frame. */
  isWorld: boolean;
  /** First Life's moment, before its turn: the doublings so far and the sheen, or null. */
  moment: { glints: number; sheen: number } | null;
}

export interface WorldLife {
  /**
   * First Life has begun: choose where, on the part of the world that will be in view and in
   * the light while it happens. `time` is the field's clock now, and the world turns on it.
   */
  begin(origin: 'vents' | 'pools', colour: number, time: number, sea: number, systemSeed: number): void;
  frame(input: WorldLifeInput): WorldLifeState;
  /** The site life began at, for the sights that happen where it is. */
  readonly site: LifeSite | null;
}

/** The world's turn on the field's clock, and its tilt: SPIN.world in `shading.ts`. */
const TURN = 0.05;
/** First Life's glints show from 6 s to the end of the moment and on; these are the times to see them at. */
const SEEN_AT = [6, 12, 18, 24, 30];
/** Where the sea mirrors the sun to the eye: halfway between the light and the viewer. */
const MIRROR: Vec3 = normalise([VIEW_LIGHT[0], VIEW_LIGHT[1], VIEW_LIGHT[2] + 1]);
/** A session's turn is eased back into the world's own over this many seconds of life. */
const RETURN = 3600;

const wrap = (a: number): number => {
  const turn = Math.PI * 2;
  return ((((a + Math.PI) % turn) + turn) % turn) - Math.PI;
};

/** The angle at which a body-space direction faces the light as nearly as the world's turn allows. */
function facing(b: Vec3): number {
  // The light, tilted into the world's frame (T in `toBodyAt`), and its longitude there.
  const ct = Math.cos(0.38);
  const st = Math.sin(0.38);
  const l = VIEW_LIGHT;
  const tx = l[0];
  const tz = st * l[1] + ct * l[2];
  return Math.atan2(b[0], b[2]) - Math.atan2(tx, tz);
}

export function createWorldLife(): WorldLife {
  let site: LifeSite | null = null;
  let siteKey = '';
  let colour = FIRST_GLINT;
  let clock = 0;
  let clocked = false;
  /** The difference between the turn the world had when life came and its own, eased away. */
  let offset = 0;
  let offsetAt = 0;
  let lastHeld = false;
  let wasWorld = false;
  const sun: Rgb = [1, 1, 1];
  const glints = new Float32Array(GLINTS * 4);
  const keyOf = (origin: string, sea: number, seed: number): string => `${origin}|${sea.toFixed(3)}|${seed}`;

  function siteFor(origin: 'vents' | 'pools', sea: number, seed: number, prefer?: (b: Vec3) => number): LifeSite {
    const key = keyOf(origin, sea, seed);
    if (!site || siteKey !== key || prefer) {
      site = lifeSite({ origin, sea, land: landFor(seed), seed }, prefer ?? ((b) => -Math.abs(b[1] + 0.2)));
      siteKey = key;
    }
    return site;
  }

  return {
    get site() {
      return site;
    },

    begin(origin, glintColour, time, sea, systemSeed): void {
      colour = glintColour;
      // In view the whole time, and for the pools in the light: a shore is bright at its edge.
      // Never where the sea mirrors the sun, which would drown a faint glint in its glare.
      siteFor(origin, sea, systemSeed, (b) => {
        let worst = Infinity;
        for (const t of SEEN_AT) {
          const n = bodyToView(b, (time + t) * TURN + WORLD_SEED);
          const seen = n[2];
          const lit = dot(n, VIEW_LIGHT);
          const glare = Math.max(0, dot(n, MIRROR) - 0.9) * 8;
          worst = Math.min(worst, (origin === 'pools' ? Math.min(seen, lit + 0.15) : Math.min(seen, lit + 0.5)) - glare);
        }
        return worst;
      });
    },

    frame(input): WorldLifeState {
      // The light, eased from white to its star's, and exactly white again when there is none.
      const target = input.sun !== undefined ? sunLight(input.sun) : ([1, 1, 1] as Rgb);
      const k = 1 - Math.exp(-1.5 * input.wallDt);
      for (let i = 0; i < 3; i++) {
        const next = (sun[i] as number) + ((target[i] as number) - (sun[i] as number)) * k;
        sun[i] = Math.abs(next - (target[i] as number)) < 1e-4 ? (target[i] as number) : next;
      }
      // A rich run's world already has the coasts its life will have.
      const land = input.sun !== undefined || input.life ? landFor(input.systemSeed) : 0;
      const life = input.life;

      if (!life) {
        clocked = false;
        lastHeld = false;
        wasWorld = input.isWorld;
        const m = input.moment;
        if (!m || !site) {
          return { sun, land, held: 0, turn: 0, life: 0, look: LIFELESS, glints: clear(glints), glintColour: colour, site: [0, 0, 1], spin: TURN };
        }
        // The moment, before the turn: its glints and its sheen where it chose, nothing else.
        const look: WorldLifeLook = { ...LIFELESS, glints: m.glints, glintFade: 1, sheen: m.sheen, sheenReach: FIRST_LIFE_REACH };
        return { sun, land, held: 0, turn: 0, life: 1, look, glints: fill(glints, site, look), glintColour: colour, site: site.at, spin: TURN };
      }

      // Life's own clock, smoothed between the game's updates and taken whole after a gap.
      if (!clocked || Math.abs(life.seconds - clock) > 2) {
        clock = life.seconds;
        clocked = true;
      } else {
        clock += input.wallDt;
        clock += (life.seconds - clock) * Math.min(1, input.wallDt * 2);
      }

      const where = siteFor(life.origin, input.sea, life.seed);
      const settle = facing(where.at);
      let turn: number;
      if (input.reducedMotion) {
        // Held where its life is in view and in the light, and not turning.
        turn = settle;
        offset = 0;
      } else {
        const own = groundAngle(clock, life.light, settle);
        // Life came to a world that was turning on the field's clock: carry on from where it
        // had got to, and drift back to the world's own turn too slowly to see.
        if (!lastHeld && wasWorld && input.isWorld && life.ladder < 1) {
          offset = wrap(input.time * TURN + WORLD_SEED - own);
          offsetAt = clock;
        } else if (!lastHeld) {
          offset = 0;
        }
        // A red dwarf's world has to come to rest facing its star, so it is back by then.
        const fade = life.light < 0.5 ? Math.max(1, LOCK_SECONDS - offsetAt) : RETURN;
        const left = 1 - Math.min(1, Math.max(0, (clock - offsetAt) / fade));
        turn = own + offset * left * left;
      }
      lastHeld = true;
      wasWorld = input.isWorld;

      // The seasons stand still with reduced motion: a slow change, but a change all the same.
      const seconds = input.reducedMotion ? YEAR * 0.2 : clock;
      const look = worldLifeLook({ ...life, seconds });
      if (input.reducedMotion) {
        const still = seasonAt(seconds, life.light);
        look.season = still.season;
        look.turning = still.turning;
      }
      const spin = input.reducedMotion ? 0 : TURN * (1 - look.lock);
      return { sun, land, held: 1, turn, life: 1, look, glints: fill(glints, where, look), glintColour: colour, site: where.at, spin };
    },
  };
}

function clear(target: Float32Array): Float32Array {
  for (let i = 3; i < target.length; i += 4) target[i] = 0;
  return target;
}

function fill(target: Float32Array, site: LifeSite, look: WorldLifeLook): Float32Array {
  for (let i = 0; i < GLINTS; i++) {
    const g = site.glints[i] ?? site.at;
    target[i * 4] = g[0];
    target[i * 4 + 1] = g[1];
    target[i * 4 + 2] = g[2];
    target[i * 4 + 3] = glintBrightness(look.glints, i) * look.glintFade;
  }
  return target;
}

/** A packed colour as the shader's vec3. */
export function rgbOf(colour: number): Rgb {
  return unpackRgb(colour);
}
