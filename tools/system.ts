import { createField, type FieldRates } from '../src/render/Field';
import { LIFE_RUNGS, LIGHTS, lifeAt, lightStage, rungIndexById, rungStart, type Leaves } from '../src/sim/life';
import { LEAVING_FROM, LEAVING_TO, lifeSystemOf, worldsAlive, worldsWords } from '../src/sim/planets';
import { stageAt, stageIndexById } from '../src/sim/stages';

/**
 * A dev-only gallery for the living world's own system: the world in the middle, as the game
 * draws it between stars, stepping back after a second and a half to its star and planets, with
 * life on them as far as it has come. Leaving takes two days, so this is the only way to watch
 * its moons and planets come alive one by one.
 *
 *   npx vite --port 4194     then open /system.html
 *
 *   &light=red          the world's star: red, orange or yellow (the default)
 *   &world=desert       its fork (or ocean, the default)
 *   &leaves=purple      what eats light (or green, the default)
 *   &seed=7             the star's cloud's seed, which draws its system
 *   &rung=leaving       where life is: a rung's id, its start (default: Leaving, its start)
 *   &leaving=0.5        or how far through Leaving, 0..1
 *   &hours=400          or hours since First Life
 *   &speed=2            hours of life a second, to watch it come alive (default 0: still)
 *   &at=1.5             seconds before it steps back to the system; &at=-1 to stay with the world
 *   &reduced            reduced motion
 *
 * `window.systemAt(hours)` moves life to that many hours since First Life.
 */

const parent = document.getElementById('field') as HTMLElement;
const label = document.getElementById('label') as HTMLElement;
const params = new URLSearchParams(location.search);

const lightName = params.get('light') ?? 'yellow';
const light = Math.max(0, ['red', 'orange', 'yellow'].indexOf(lightName));
const world = params.get('world') === 'desert' ? 'desert' : 'ocean';
const leaves: Leaves = params.get('leaves') === 'purple' ? 'purple' : 'green';
const seed = Number(params.get('seed') ?? 7);
const star = { stage: LIGHTS[light] as string, world, seed } as const;
const planets = lifeSystemOf(star);

const HOUR = 3600;
let seconds = params.has('hours')
  ? Number(params.get('hours')) * HOUR
  : params.has('leaving')
    ? LEAVING_FROM + (LEAVING_TO - LEAVING_FROM) * Number(params.get('leaving'))
    : rungStart(Math.max(0, rungIndexById(params.get('rung') ?? 'leaving')));
const speed = Number(params.get('speed') ?? 0);
const reduced = params.has('reduced');

const field = await createField(parent, {
  onLeaveSystem: () => field.setSystem(false, planets),
});

const planet = stageAt(stageIndexById('planet'));
const look = planet.look;

function rates(): FieldRates {
  const progress = lifeAt(seconds);
  return {
    spawnRate: 0,
    captureFraction: 0.92,
    coreScale: look.scale,
    coreColour: look.core,
    particleColour: look.particle,
    particleSize: look.particleSize,
    particleCount: look.particleCount,
    orbit: look.orbit,
    drag: look.drag,
    lifetime: look.lifetime,
    width: look.width,
    grain: look.grain,
    tilt: look.tilt,
    body: look.body,
    budget: 1200,
    reducedMotion: reduced,
    density: 0,
    present: true,
    moons: 2,
    rings: false,
    sea: world === 'ocean' ? 0.08 : -0.16,
    arid: world === 'desert' ? 1 : 0,
    systemSeed: seed,
    ladder: stageIndexById('planet') + 0.999,
    sun: stageAt(lightStage(light)).look.core,
    life: { ladder: progress.ladder, seconds, light, origin: 'vents', leaves, seed },
  };
}

function show(): void {
  field.setRates(rates());
  const progress = lifeAt(seconds);
  const rung = LIFE_RUNGS[progress.index]?.name ?? '';
  label.textContent = `${lightName} dwarf · ${world} · ${rung} · ${(seconds / HOUR).toFixed(1)} h · ${worldsWords(worldsAlive(star, seconds))} alive`;
}
show();

const at = Number(params.get('at') ?? 1.5);
if (at >= 0)
  setTimeout(() => {
    field.setSystem(true, planets);
  }, at * 1000);

(window as unknown as { systemAt: (hours: number) => void }).systemAt = (hours: number) => {
  seconds = hours * HOUR;
  show();
};

// Life moves on at its own pace here, and the field is told four times a second, as the game tells
// it. Faster than about four hours a second, each step is long enough to read as an absence, and
// what comes alive does so without a glint.
if (speed > 0) {
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    seconds += ((now - last) / 1000) * speed * HOUR;
    last = now;
    show();
  }, 250);
}
