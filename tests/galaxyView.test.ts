import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Container, DOMAdapter, Geometry, Mesh, Sprite, Text, Texture, type UniformGroup } from 'pixi.js';
import {
  GALAXY_DISSOLVE_SECONDS,
  GALAXY_RETURN_SECONDS,
  GALAXY_REVEAL_SECONDS,
  createGalaxyView,
  galaxyCamera,
  populationSize,
  skyAlphaAt,
  stepGalaxyLevel,
  type GalaxyStar,
  type GalaxyViewFrame,
  type GalaxyViewLayer,
} from '../src/render/galaxyView';
import { createSky } from '../src/render/sky';
import { GALAXY, galaxyOf } from '../src/sim/galaxy';
import { STAGES } from '../src/sim/stages';
import type { StarRecord } from '../src/sim/sky';

const CLASSES = STAGES.filter((stage) => stage.spectral);

const FRAME: GalaxyViewFrame = {
  centreX: 500,
  centreY: 320,
  width: 1000,
  height: 640,
  squash: 0.42,
  level: 1,
  time: 0,
  dt: 1 / 30,
  reducedMotion: false,
  holeRadius: 3,
};

function recordsOf(count: number): StarRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    name: `Star ${i + 1}`,
    stage: CLASSES[(i * 3) % CLASSES.length]?.id ?? 'redDwarf',
    orders: 3,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: 1_700_000_000_000 + i,
    cloud: 'Cloud',
    hue: 214,
    trait: 'quiet' as const,
    x: 0.08 + 0.84 * ((i * 0.618034) % 1),
    y: 0.08 + 0.84 * ((i * 0.381966 + 0.2) % 1),
  }));
}

/** Your stars as the game would hand them over, each its own colour so each can be found again. */
function starsOf(count: number, seed = 7): { stars: GalaxyStar[]; records: StarRecord[]; shape: typeof GALAXY } {
  const records = recordsOf(count);
  const galaxy = galaxyOf(records, seed);
  const stars = galaxy.stars.map((place, i) => ({ ...place, name: records[i]?.name ?? '', colour: 0x100000 + i * 0x101 }));
  return { stars, records, shape: galaxy.shape };
}

/** The made-up stars: the one mesh drawn many times over. */
function population(view: GalaxyViewLayer): Mesh<Geometry> {
  const meshes = view.back.children.filter((child): child is Mesh<Geometry> => child instanceof Mesh && child.geometry.instanceCount > 1);
  expect(meshes.length).toBe(1);
  return meshes[0] as Mesh<Geometry>;
}

function uniformsOf(view: GalaxyViewLayer): Record<string, unknown> {
  return (population(view).shader?.resources.galaxyStars as UniformGroup).uniforms;
}

/** Every sprite in a layer, wherever it is nested. */
function sprites(root: Container): Sprite[] {
  return root.children.flatMap((child) => (child instanceof Sprite ? [child] : child instanceof Container ? sprites(child) : []));
}

/** Where one of your stars is drawn: its glow is its colour, and its point is drawn just after it. */
function pointOf(view: GalaxyViewLayer, colour: number): { x: number; y: number } {
  const glow = [...sprites(view.back), ...sprites(view.front)].find((sprite) => sprite.tint === colour);
  expect(glow).toBeDefined();
  const parent = glow?.parent as Container;
  const point = parent.children[parent.children.indexOf(glow as Sprite) + 1] as Sprite;
  expect(point.position.x).toBeCloseTo(glow?.position.x as number, 9);
  return { x: point.position.x, y: point.position.y };
}

function names(view: GalaxyViewLayer): Text[] {
  const all: Text[] = [];
  const walk = (root: Container): void => {
    for (const child of root.children) {
      if (child instanceof Text) all.push(child);
      else if (child instanceof Container) walk(child);
    }
  };
  walk(view.front);
  return all;
}

describe('the galaxy view', () => {
  beforeAll(() => {
    // No browser here. A program asks a canvas what precision the device has; one with no
    // context is enough for programs and meshes to be built, which is all this needs.
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });
  afterEach(() => vi.useRealTimers());

  it('paces the reveal: twelve seconds out, six back, and a two-second dissolve under reduced motion', () => {
    let level = 0;
    for (let i = 0; i < 6 * 30; i++) level = stepGalaxyLevel(level, true, 1 / 30, false);
    expect(level).toBeCloseTo(0.5, 6);
    for (let i = 0; i < 7 * 30; i++) level = stepGalaxyLevel(level, true, 1 / 30, false);
    expect(level).toBe(1);
    for (let i = 0; i < 3 * 30; i++) level = stepGalaxyLevel(level, false, 1 / 30, false);
    expect(level).toBeCloseTo(1 - 3 / GALAXY_RETURN_SECONDS, 6);
    expect(stepGalaxyLevel(0, true, 1, true)).toBeCloseTo(1 / GALAXY_DISSOLVE_SECONDS, 9);
    expect(stepGalaxyLevel(0.2, false, 10, false)).toBe(0);
    expect(GALAXY_REVEAL_SECONDS).toBe(12);
    // The sky hands over to the galaxy's own stars early in the reveal, and is gone by a quarter.
    expect(skyAlphaAt(0)).toBe(1);
    expect(skyAlphaAt(0.12)).toBeGreaterThan(0.2);
    expect(skyAlphaAt(0.12)).toBeLessThan(0.8);
    expect(skyAlphaAt(0.25)).toBe(0);
    expect(skyAlphaAt(0.5, true)).toBeCloseTo(0.5, 9);
  });

  it('makes up six thousand stars for a phone and twenty thousand for a large desktop', () => {
    expect(populationSize(390, 844)).toBe(6000);
    expect(populationSize(1440, 900)).toBe(20000);
    expect(populationSize(2560, 1440)).toBe(20000);
    const laptop = populationSize(1000, 640);
    expect(laptop).toBeGreaterThan(6000);
    expect(laptop).toBeLessThan(20000);
  });

  it('fits the galaxy to the screen, its long axis down a tall one', () => {
    const desk = galaxyCamera(1000, 640, 0.42);
    expect(desk.angle).toBe(0);
    expect(desk.scale * 0.95).toBeLessThanOrEqual(500);
    expect(desk.scale * 0.95 * desk.squash).toBeLessThanOrEqual(320);
    const phone = galaxyCamera(390, 844, 0.42);
    expect(phone.angle).toBeCloseTo(Math.PI / 2, 9);
    expect(phone.scale * 0.95).toBeLessThanOrEqual(422);
    expect(phone.scale * 0.95 * phone.squash).toBeLessThanOrEqual(195);
    // Twice the size it would be lying across the phone.
    expect(phone.scale).toBeGreaterThan((195 / 0.95) * 1.7);
    for (const camera of [desk, phone]) {
      expect(camera.squash).toBeGreaterThanOrEqual(0.5);
      expect(camera.squash).toBeLessThanOrEqual(0.82);
    }
  });

  it('draws the stars it makes up as one instanced quad over buffers written once', () => {
    const view = createGalaxyView({ dot: Texture.WHITE });
    const { stars, shape } = starsOf(12);
    view.setStars(stars, shape);
    view.frame({ ...FRAME, level: 0 });
    expect(view.back.visible).toBe(false);

    view.frame({ ...FRAME, level: 0.3 });
    expect(view.back.visible).toBe(true);
    const mesh = population(view);
    expect(mesh.geometry.instanceCount).toBe(populationSize(1000, 640));
    expect(mesh.blendMode).toBe('add');

    // Nothing is written to the stars' buffers again, however the view moves.
    const writes: string[] = [];
    for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) {
      attribute.buffer.on('update', () => writes.push(name));
      attribute.buffer.on('change', () => writes.push(name));
    }
    for (let i = 0; i < 120; i++) view.frame({ ...FRAME, level: 0.3 + (i / 120) * 0.7, time: i * 7 });
    expect(writes).toEqual([]);
    expect(population(view)).toBe(mesh);
    // The galaxy turns by its clock: uniforms, not data.
    const u = uniformsOf(view);
    expect(u.uTime).toBeCloseTo(119 * 7, 6);
    expect(u.uPattern as number).toBeCloseTo((GALAXY.patternSpeed * 119 * 7) % (Math.PI * 2), 6);
    view.destroy();
  });

  it('starts your stars where the sky has them, and lands them on their arms, turning with them', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_765_432_100_000);
    const { stars, records, shape } = starsOf(10);

    // The sky itself, as the field draws it.
    const sky = createSky({ star: Texture.WHITE, glow: Texture.WHITE, ring: Texture.WHITE, echo: Texture.WHITE });
    sky.layout(1000, 640, false);
    sky.setStars(records.map((r, i) => ({ id: r.id, x: r.x, y: r.y, colour: stars[i]?.colour ?? 0, heat: 0 })));
    sky.frame(0, false, 0);

    const view = createGalaxyView({ dot: Texture.WHITE });
    view.setStars(stars, shape);
    view.frame({ ...FRAME, level: 0.01 });
    for (const star of stars) {
      const there = sky.screenPositionOf(star.id);
      const here = pointOf(view, star.colour);
      expect(here.x).toBeCloseTo(there?.x as number, 6);
      expect(here.y).toBeCloseTo(there?.y as number, 6);
    }

    // Arrived: each where `galaxyOf` put it, carried round by the arms as they turn.
    const camera = galaxyCamera(1000, 640, FRAME.squash);
    for (const time of [0, 600]) {
      view.frame({ ...FRAME, level: 1, time });
      for (const star of stars) {
        const theta = star.theta + ((GALAXY.patternSpeed * time) % (Math.PI * 2));
        const at = pointOf(view, star.colour);
        expect(at.x).toBeCloseTo(500 + Math.cos(theta) * star.r * camera.scale, 6);
        expect(at.y).toBeCloseTo(320 + Math.sin(theta) * star.r * camera.scale * camera.squash, 6);
      }
    }
    view.destroy();
  });

  it('calls each of your stars by name once as the view arrives, a few at a time, in the order you made them', () => {
    const view = createGalaxyView({ dot: Texture.WHITE });
    const { stars, shape } = starsOf(24);
    view.setStars(stars, shape);

    const rises = new Map<string, number[]>();
    let most = 0;
    let t = 0;
    const run = (seconds: number, level: number): void => {
      for (let i = 0; i < seconds * 20; i++) {
        t += 1 / 20;
        view.frame({ ...FRAME, level, dt: 1 / 20, time: t });
        const up = names(view).filter((name) => name.alpha > 0.01);
        most = Math.max(most, up.length);
        for (const name of names(view)) {
          const list = rises.get(name.text) ?? [];
          const was = (name as unknown as { was?: number }).was ?? 0;
          if (was <= 0.5 && name.alpha > 0.5) list.push(t);
          (name as unknown as { was?: number }).was = name.alpha;
          rises.set(name.text, list);
        }
      }
    };

    // Not while it is still on its way.
    run(2, 0.8);
    expect([...rises.values()].every((list) => list.length === 0)).toBe(true);

    run(120, 1);
    for (const star of stars) expect(rises.get(star.name)).toHaveLength(1);
    expect(most).toBeLessThanOrEqual(6);
    expect(most).toBeGreaterThanOrEqual(3);
    // In the order you made them, but for one that waits a moment for room.
    const firsts = stars.map((star) => rises.get(star.name)?.[0] ?? Infinity);
    let inOrder = 0;
    for (let i = 1; i < firsts.length; i++) if ((firsts[i] as number) >= (firsts[i - 1] as number)) inOrder += 1;
    expect(inOrder / (firsts.length - 1)).toBeGreaterThan(0.75);
    // And then they are gone: the galaxy is quiet.
    expect(names(view).every((name) => name.alpha === 0)).toBe(true);

    // Stepping back in and out again calls them again.
    run(2, 0.3);
    run(60, 1);
    for (const star of stars) expect(rises.get(star.name)).toHaveLength(2);
    view.destroy();
  });

  it('under reduced motion, dissolves in over two seconds wherever the level jumps to, and holds still', () => {
    const view = createGalaxyView({ dot: Texture.WHITE });
    const { stars, shape } = starsOf(8);
    view.setStars(stars, shape);
    const still = { ...FRAME, reducedMotion: true, time: 50 };
    for (let i = 0; i < 30; i++) view.frame({ ...still, time: 50 + i });
    expect(uniformsOf(view).uAlpha as number).toBeCloseTo(0.5, 2);
    const before = stars.map((star) => pointOf(view, star.colour));
    for (let i = 0; i < 40; i++) view.frame({ ...still, time: 100 + i * 30 });
    expect(uniformsOf(view).uAlpha).toBe(1);
    // The orbits stand still: the clock it last had, and every star where it was.
    expect(uniformsOf(view).uTime).toBe(0);
    expect(uniformsOf(view).uFlow).toBe(1);
    stars.forEach((star, i) => expect(pointOf(view, star.colour)).toEqual(before[i]));
    view.destroy();
  });

  it('keeps what it has of a star it is given again, and lets go of one it is not', () => {
    const view = createGalaxyView({ dot: Texture.WHITE });
    const { stars, shape } = starsOf(5);
    view.setStars(stars, shape);
    view.frame(FRAME);
    const before = new Map(names(view).map((name) => [name.text, name]));

    const renamed = stars.map((star) => (star.id === 2 ? { ...star, name: 'Wren' } : star)).filter((star) => star.id !== 4);
    view.setStars(renamed, shape);
    view.frame(FRAME);
    const after = names(view);
    expect(after.map((name) => name.text).sort()).toEqual(['Star 1', 'Star 3', 'Star 5', 'Wren']);
    expect(after.find((name) => name.text === 'Star 1')).toBe(before.get('Star 1'));
    expect(after.find((name) => name.text === 'Wren')).toBe(before.get('Star 2'));
    expect(before.get('Star 4')?.destroyed).toBe(true);

    // Another save's galaxy is made up again.
    const mesh = population(view);
    view.setStars(starsOf(5, 99).stars, starsOf(5, 99).shape);
    view.frame(FRAME);
    expect(population(view)).not.toBe(mesh);
    view.destroy();
    expect(view.back.destroyed).toBe(true);
  });
});
