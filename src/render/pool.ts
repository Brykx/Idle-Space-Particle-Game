/**
 * The particle pool: fixed capacity, parallel typed arrays, zero allocation after construction.
 *
 * GC pauses are what actually break 60 fps in a field like this, not draw calls — so nothing
 * is ever `new`-ed per spawn. A dead particle is a slot pushed back onto the free list.
 *
 * No Pixi in here, and no game state either. This is cosmetics with a physics flavour: the
 * economy decides income, and this decides what that income looks like.
 */

export interface FieldGeometry {
  centreX: number;
  centreY: number;
  /**
   * Particles appear out here. Narrower than `viewRadius` at the late stages, where the
   * field draws from close in rather than from everywhere.
   */
  spawnRadius: number;
  /**
   * How far the screen itself reaches from the centre.
   *
   * Separate from `spawnRadius`, and it has to be: a flyby that swings wide must not be
   * culled while it is still visible, and nothing should brighten on approach relative to a
   * rim it never came from. These were one number until the field got a width per stage, at
   * which point every use of it meant one of the two and not the other.
   */
  viewRadius: number;
  /** Absorbed once inside this. */
  coreRadius: number;
  /**
   * Where what falls in starts to fade on its way to `coreRadius`, or nothing for nowhere. A
   * black hole has no surface to land on: what falls in is taken at its disc's outer edge, and it
   * goes into the disc as light, so it fades over its last stretch instead of arriving.
   */
  fadeRadius?: number;
}

export interface PoolTuning {
  /** GM, in px^3/s^2. Sets how briskly things fall in. */
  gravity: number;
  /** Per-second velocity damping applied to particles on a capture trajectory. */
  captureDrag: number;
  /**
   * Tangential speed of a capture trajectory as a fraction of the local circular-orbit speed,
   * sampled between the two. Near 1 it holds an orbit and loiters; near 0 it drops straight in.
   * Comes from the current stage, which is what makes dust drift and a supergiant swallow.
   */
  captureTangential: [number, number];
  /** Seconds before an unabsorbed particle gives up and fades. */
  lifetime: number;
  /**
   * Which way round things go, from -1 to 1: the mean of every particle's sense of rotation.
   * Left out, or 0, it is half each way, as round everything but a black hole, whose disc turns
   * one way and takes most of what falls in round with it.
   */
  spin?: number;
}

export const DEFAULT_TUNING: PoolTuning = {
  gravity: 2.6e7,
  captureDrag: 0.3,
  captureTangential: [0.12, 0.46],
  lifetime: 11,
};

/** Stops acceleration going to infinity as r approaches zero. */
const MIN_RADIUS = 18;

/**
 * The longest a step may be, as a fraction of the local orbital time, sqrt(r³ / GM): about
 * eighty steps to an orbit. Out in the field that is longer than a frame, so a particle takes
 * one step per frame as it always did; on its last turns round a small core it takes several.
 *
 * One step per frame is what the field had, and it was not enough. The dust core is fifteen
 * pixels across, and a mote on its final turn moves further than that in a frame, so it stepped
 * clean over the core and carried on. Measured against a fine reference, a 60 Hz screen caught
 * three in ten of the motes that should have landed at Dust and a 30 Hz one almost none, so
 * the opening minutes looked different on every device and the core went hungry on most. Now
 * every frame rate from 20 to 144 catches within a few percent of the reference, at about twice
 * the old cost: a twentieth of a millisecond a frame at the default budget.
 */
const STEP_OF_ORBIT = 0.08;
/** A bound on the steps one particle takes in a frame, however close in it is. */
const MAX_STEPS = 32;

/**
 * Whether a straight step from (ax, ay) to (bx, by) comes within `r2` of the centre. Most steps
 * start more than twice their own length and the core's radius out, which no step can close,
 * so they are answered without the division.
 */
function crossesCore(ax: number, ay: number, bx: number, by: number, r2: number): boolean {
  const ex = bx - ax;
  const ey = by - ay;
  const length2 = ex * ex + ey * ey;
  if (ax * ax + ay * ay > 4 * Math.max(r2, length2)) return false;
  const t = length2 > 0 ? Math.max(0, Math.min(1, -(ax * ex + ay * ey) / length2)) : 0;
  const px = ax + ex * t;
  const py = ay + ey * t;
  return px * px + py * py <= r2;
}

export class ParticlePool {
  capacity = 0;

  x!: Float32Array;
  y!: Float32Array;
  vx!: Float32Array;
  vy!: Float32Array;
  /** Seconds of life remaining. */
  ttl!: Float32Array;
  /**
   * Seconds this particle was given when it spawned.
   *
   * Stored rather than inferred from the stage's `lifetime`, because a particle's life is
   * that figure times a random 0.7 to 1.3 and is not the figure itself. The fade-in used to
   * be computed as `lifetime - ttl`, which is *negative* for the three particles in ten that
   * drew a longer life than average — so they were held at zero alpha for their first
   * seconds and simply were not there. It had been that way since the pool was written.
   */
  life!: Float32Array;
  /** 0..1, fades in on spawn and out on death. */
  alpha!: Float32Array;
  /** Visual size multiplier. */
  size!: Float32Array;
  active!: Uint8Array;
  /** Capture trajectories get drag; flybys do not. */
  captured!: Uint8Array;

  private free!: Int32Array;
  private freeCount = 0;

  /** Absorptions since the last `drainAbsorbed()`. Drives the core's flash. */
  private absorbed = 0;
  /** Fractional particles carried between frames, so low spawn rates still spawn. */
  private spawnCredit = 0;

  constructor(capacity: number) {
    this.resize(capacity);
  }

  get liveCount(): number {
    return this.capacity - this.freeCount;
  }

  /** Rebuild at a new capacity. Called when the player moves the budget slider, not per frame. */
  resize(capacity: number): void {
    const n = Math.max(0, Math.floor(capacity));
    this.capacity = n;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.ttl = new Float32Array(n);
    this.life = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.size = new Float32Array(n);
    this.active = new Uint8Array(n);
    this.captured = new Uint8Array(n);

    this.free = new Int32Array(n);
    for (let i = 0; i < n; i++) this.free[i] = i;
    this.freeCount = n;
    this.spawnCredit = 0;
    this.absorbed = 0;
  }

  private take(): number {
    if (this.freeCount === 0) return -1;
    this.freeCount -= 1;
    return this.free[this.freeCount] ?? -1;
  }

  private release(i: number): void {
    if (this.active[i] === 0) return;
    this.active[i] = 0;
    this.alpha[i] = 0;
    this.free[this.freeCount] = i;
    this.freeCount += 1;
  }

  drainAbsorbed(): number {
    const n = this.absorbed;
    this.absorbed = 0;
    return n;
  }

  /**
   * Spawn one particle at the rim.
   *
   * `willBeCaptured` is rolled by the caller from the economy's capture fraction, so the
   * screen shows the same ratio of catches to near-misses that the number is built from.
   */
  spawn(geo: FieldGeometry, tuning: PoolTuning, willBeCaptured: boolean): void {
    const i = this.take();
    if (i < 0) return;

    const angle = Math.random() * Math.PI * 2;
    const r = geo.spawnRadius * (0.92 + Math.random() * 0.16);

    this.x[i] = geo.centreX + Math.cos(angle) * r;
    this.y[i] = geo.centreY + Math.sin(angle) * r;

    // Circular-orbit speed at this radius; everything else is expressed relative to it.
    const orbital = Math.sqrt(tuning.gravity / r);

    // Tangential component decides the shape of the path: under orbital speed it spirals in,
    // over it swings past and leaves.
    // Captured particles start well under orbital speed and aimed inward, so they visibly
    // fall rather than loitering in a wide orbit off-screen. Flybys start above it and swing
    // past — the near-misses are what make the capture fraction legible.
    const [tanMin, tanMax] = tuning.captureTangential;
    const tangential = willBeCaptured
      ? orbital * (tanMin + Math.random() * Math.max(0, tanMax - tanMin))
      : orbital * (0.5 + Math.random() * 0.35);
    const radial = willBeCaptured
      ? -orbital * (0.35 + Math.random() * 0.4)
      : -orbital * (0.4 + Math.random() * 0.4);

    // Half each way, unless one way round is asked for. One draw either way, so a seeded run of
    // the field spawns exactly what it always did.
    const spin = Math.random() < 0.5 + Math.max(-1, Math.min(1, tuning.spin ?? 0)) / 2 ? 1 : -1;
    const tx = -Math.sin(angle) * spin;
    const ty = Math.cos(angle) * spin;
    const rx = Math.cos(angle);
    const ry = Math.sin(angle);

    this.vx[i] = tx * tangential + rx * radial;
    this.vy[i] = ty * tangential + ry * radial;

    this.life[i] = tuning.lifetime * (0.7 + Math.random() * 0.6);
    this.ttl[i] = this.life[i] as number;
    this.alpha[i] = 0;
    this.size[i] = 0.55 + Math.random() * 0.75;
    this.active[i] = 1;
    this.captured[i] = willBeCaptured ? 1 : 0;
  }

  /** Queue `rate` particles per second, carrying the fraction across frames. */
  emit(dt: number, rate: number, geo: FieldGeometry, tuning: PoolTuning, captureFraction: number): void {
    if (!(rate > 0)) return;
    this.spawnCredit += rate * dt;

    // Never let a huge rate and a long frame try to fill the whole pool at once.
    let budget = Math.min(this.spawnCredit, this.freeCount, 400);
    while (budget >= 1) {
      this.spawn(geo, tuning, Math.random() < captureFraction);
      this.spawnCredit -= 1;
      budget -= 1;
    }
    if (this.spawnCredit > 4) this.spawnCredit = 4;
  }

  /**
   * Integrate one frame.
   *
   * `pulseStrength` multiplies gravity for the brief moment after a Gravity Pulse, which is
   * what makes the click look like it did something.
   *
   * Each particle takes steps no longer than a small part of its own orbit (`STEP_OF_ORBIT`),
   * so the field moves the same on a 30 Hz phone as on a 144 Hz monitor, and a step that passes
   * through the core lands there even if neither of its ends is inside it.
   */
  update(dt: number, geo: FieldGeometry, tuning: PoolTuning, pulseStrength = 1): void {
    const gm = tuning.gravity * pulseStrength;
    const coreR2 = geo.coreRadius * geo.coreRadius;
    const killR = geo.viewRadius * 1.9;
    const killR2 = killR * killR;
    const minR2 = MIN_RADIUS * MIN_RADIUS;
    const drag = tuning.captureDrag;
    // A fade only where one is asked for, and only outside the core.
    const fadeR = geo.fadeRadius !== undefined && geo.fadeRadius > geo.coreRadius ? geo.fadeRadius : 0;
    // Out past this, cubed, one step is a small enough part of an orbit: most of the field.
    const oneStepReach3 = (gm * dt * dt) / (STEP_OF_ORBIT * STEP_OF_ORBIT);
    const frameDamp = Math.exp(-drag * dt);

    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] === 0) continue;

      // Relative to the centre, which is where all of this is simplest.
      let x = (this.x[i] as number) - geo.centreX;
      let y = (this.y[i] as number) - geo.centreY;
      let r2 = x * x + y * y;

      if (r2 <= coreR2) {
        this.release(i);
        this.absorbed += 1;
        continue;
      }

      let vx = this.vx[i] as number;
      let vy = this.vy[i] as number;

      // Equal steps through the frame, as many as this particle's distance from the core needs.
      let r = Math.sqrt(r2);
      const reach = Math.max(r, MIN_RADIUS);
      const reach3 = reach * reach * reach;
      const steps =
        reach3 >= oneStepReach3 ? 1 : Math.min(MAX_STEPS, Math.ceil(dt / (STEP_OF_ORBIT * Math.sqrt(reach3 / gm))));
      const h = dt / steps;
      const damp = this.captured[i] !== 1 ? 1 : steps === 1 ? frameDamp : Math.exp(-drag * h);

      // Leapfrog: half a kick, a drift, half a kick. Unlike stepping velocity and then position,
      // it does not drift off an orbit when the step changes size, which here it does every time
      // a particle moves closer in or further out.
      let accel = gm / Math.max(r2, minR2);
      let ax = (-x / r) * accel;
      let ay = (-y / r) * accel;
      let landed = false;
      for (let step = 0; step < steps; step++) {
        vx = (vx + ax * h * 0.5) * damp;
        vy = (vy + ay * h * 0.5) * damp;
        const nx = x + vx * h;
        const ny = y + vy * h;
        if (crossesCore(x, y, nx, ny, coreR2)) {
          landed = true;
          break;
        }
        x = nx;
        y = ny;
        r2 = x * x + y * y;
        r = Math.sqrt(r2);
        accel = gm / Math.max(r2, minR2);
        ax = (-x / r) * accel;
        ay = (-y / r) * accel;
        vx += ax * h * 0.5;
        vy += ay * h * 0.5;
      }

      if (landed) {
        this.release(i);
        this.absorbed += 1;
        continue;
      }

      this.vx[i] = vx;
      this.vy[i] = vy;
      this.x[i] = x + geo.centreX;
      this.y[i] = y + geo.centreY;

      const ttl = (this.ttl[i] as number) - dt;
      this.ttl[i] = ttl;

      if (ttl <= 0 || r2 > killR2) {
        this.release(i);
        continue;
      }

      // Fade in over about three quarters of a second, measured from this particle's own
      // age, and fade out over its last. The fade-in used to be four times quicker, which was
      // invisible while everything spawned off-screen; once the late stages started emitting
      // inside the frame it read as a pop.
      const fadeIn = Math.min(1, ((this.life[i] as number) - ttl) * 1.4);
      const fadeOut = Math.min(1, ttl);
      // Brighten steeply on approach: the last stretch into the core is the part worth watching.
      const proximity = 0.45 + 0.55 * Math.min(1, (geo.viewRadius * 0.5) / Math.max(r, 1));

      // And dim beyond the field's own edge. A flyby swings wider than it started, so
      // spawning closer in does nothing to how wide the traffic *looks* unless the field
      // actually ends somewhere: without this, narrowing the spawn ring moved where
      // particles appear and changed nothing anybody could see.
      const beyond = r - geo.spawnRadius * 1.15;
      const outer = beyond <= 0 ? 1 : Math.max(0, 1 - beyond / (geo.viewRadius * 0.45));

      // Taken in rather than landing: fading over the last stretch to the edge it is taken at.
      let into = 1;
      if (r < fadeR) {
        const u = Math.max(0, (r - geo.coreRadius) / (fadeR - geo.coreRadius));
        into = u * u * (3 - 2 * u);
      }

      this.alpha[i] = Math.min(1, fadeIn * fadeOut * proximity * outer * into);
    }
  }

  /** Give every live particle a hard shove inward. The visible half of a Gravity Pulse. */
  /**
   * A hand through water: everything near the point is swirled round it and eased away. Plane
   * coordinates, not screen ones — the caller undoes the tilt.
   */
  stir(x: number, y: number, radius: number, strength: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] === 0) continue;
      const dx = (this.x[i] as number) - x;
      const dy = (this.y[i] as number) - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= radius || d < 1e-3) continue;
      const f = (1 - d / radius) * (1 - d / radius) * strength;
      this.vx[i] = (this.vx[i] as number) + ((-dy / d) * 0.8 + (dx / d) * 0.5) * f;
      this.vy[i] = (this.vy[i] as number) + ((dx / d) * 0.8 + (dy / d) * 0.5) * f;
    }
  }

  /**
   * A wave of gravity passing through: everything within `band` of the given radius is pulled
   * a little further in, most at the crest. Plane coordinates, like everything in the pool.
   */
  tug(cx: number, cy: number, radius: number, band: number, strength: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] === 0) continue;
      const dx = (this.x[i] as number) - cx;
      const dy = (this.y[i] as number) - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const off = Math.abs(d - radius);
      if (off >= band || d < 1e-3) continue;
      const f = (1 - off / band) * strength;
      this.vx[i] = (this.vx[i] as number) - (dx / d) * f;
      this.vy[i] = (this.vy[i] as number) - (dy / d) * f;
    }
  }

  /**
   * A passing mass: everything within \`reach\` of (x, y) is pulled towards it as by its gravity,
   * fading to nothing at the edge of its reach, and anything that comes within \`catchRadius\`
   * lands on it and is gone. Plane coordinates, like everything in the pool. Returns how many
   * it caught, which feed nothing: they were never going to the core.
   */
  pull(x: number, y: number, gm: number, reach: number, catchRadius: number, dt: number): number {
    const reach2 = reach * reach;
    const catch2 = catchRadius * catchRadius;
    // Softened at twice its own radius, so a close pass bends a path rather than flinging it.
    const soft2 = 4 * catch2;
    let caught = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] === 0) continue;
      const dx = x - (this.x[i] as number);
      const dy = y - (this.y[i] as number);
      const d2 = dx * dx + dy * dy;
      if (d2 > reach2) continue;
      if (d2 <= catch2) {
        this.release(i);
        caught += 1;
        continue;
      }
      const d = Math.sqrt(d2);
      const a = (gm / Math.max(d2, soft2)) * (1 - d / reach);
      this.vx[i] = (this.vx[i] as number) + (dx / d) * a * dt;
      this.vy[i] = (this.vy[i] as number) + (dy / d) * a * dt;
    }
    return caught;
  }

  kick(geo: FieldGeometry, strength: number): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.active[i] === 0) continue;
      const dx = geo.centreX - (this.x[i] as number);
      const dy = geo.centreY - (this.y[i] as number);
      const r = Math.sqrt(dx * dx + dy * dy) || 1;
      this.vx[i] = (this.vx[i] as number) + (dx / r) * strength;
      this.vy[i] = (this.vy[i] as number) + (dy / r) * strength;
      // A pulse drags everything onto a capture trajectory; that is the point of it.
      this.captured[i] = 1;
    }
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) this.release(i);
  }
}
