import { beforeAll, describe, expect, it } from 'vitest';
import { DOMAdapter, Sprite, Texture } from 'pixi.js';
import { createSky } from '../src/render/sky';
import {
  LIFE_GLOW,
  backgroundAt,
  createFutureView,
  lifeGlowAt,
  skyPlace,
  skyReach,
  starLookAt,
  worldAt,
  type FutureViewFrame,
} from '../src/render/futureView';
import { BACK, STARS_END, futureOf, type FutureShow, type FutureStar } from '../src/sim/future';
import type { StarRecord } from '../src/sim/sky';

/**
 * The view draws the far future from the time into it alone, so how each star looks at any
 * moment can be checked without a screen, and so can where it puts them: exactly where the
 * sky does, which is what lets the Return hand your stars back to it without a jump.
 */

const CLASS_IDS = ['redDwarf', 'orangeDwarf', 'yellowDwarf', 'whiteStar', 'blueWhiteStar', 'blueGiant', 'blueSupergiant'] as const;

function star(id: number, classIndex: number, options: Partial<StarRecord> = {}): StarRecord {
  return {
    id,
    name: `Star ${id}`,
    stage: CLASS_IDS[classIndex] ?? 'yellowDwarf',
    orders: [2, 4.3, 7, 10, 13.52, 17.52, 22.52][classIndex] ?? 7,
    completed: true,
    stardust: 10,
    seconds: 3600,
    releasedAt: Date.UTC(2026, 10, id, 12),
    cloud: 'Veil',
    hue: 214,
    trait: 'quiet',
    x: 0.08 + 0.84 * ((id * 0.618034) % 1),
    y: 0.08 + 0.84 * ((id * 0.381966 + 0.2) % 1),
    ...options,
  };
}

const sky = [star(1, 2), star(2, 0, { completed: false, orders: 0.1 }), star(3, 6), star(4, 3), star(5, 0)];
const show: FutureShow = futureOf(sky, { suns: 10, star: 3 });
const of = (how: FutureStar['how']) => show.stars.find((s) => s.how === how) as FutureStar;
const red = (c: number) => (c >> 16) & 0xff;
const blue = (c: number) => c & 0xff;

describe('the far future, drawn', () => {
  beforeAll(() => {
    // No browser here: a canvas with no context is enough to build sprites and containers.
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });

  it('puts your stars exactly where the sky does', () => {
    const layer = createSky({ star: Texture.EMPTY, glow: Texture.EMPTY, ring: Texture.EMPTY, echo: Texture.EMPTY });
    for (const [width, height] of [
      [1000, 640],
      [390, 844],
    ] as const) {
      layer.layout(width, height, true);
      layer.setStars(sky.map((s) => ({ id: s.id, x: s.x, y: s.y, colour: 0xffffff, heat: 2 })));
      for (const s of sky) {
        const place = skyPlace(s.x, s.y);
        const r = place.reach * skyReach(width, height);
        const at = layer.screenPositionOf(s.id);
        expect(at?.x).toBeCloseTo(width / 2 + Math.cos(place.angle) * r, 6);
        expect(at?.y).toBeCloseTo(height / 2 + Math.sin(place.angle) * r, 6);
      }
    }
  });

  it('burns as the sky draws it, and turns with it, until its end', () => {
    for (const s of show.stars) {
      const look = starLookAt(s, 0x123456, show, 5);
      expect(look).toMatchObject({ light: 1, colour: 0x123456, size: 1, trail: 1, flare: 0, turning: true });
    }
  });

  it('flares as a supernova, and is gone', () => {
    const s = of('supernova');
    expect(starLookAt(s, 0x9bb7ff, show, s.end + 0.3).flare).toBeGreaterThan(0.8);
    expect(starLookAt(s, 0x9bb7ff, show, s.end + 1).light).toBeLessThan(0.01);
    expect(starLookAt(s, 0x9bb7ff, show, s.end + 4).trail).toBeLessThan(0.01);
    expect(starLookAt(s, 0x9bb7ff, show, s.end + 8).flare).toBeLessThan(0.01);
  });

  it('swells and reddens, sheds its gas, and leaves a small pale point that cools to black', () => {
    const s = of('white-dwarf');
    const colour = 0xfff3c4;
    const giant = starLookAt(s, colour, show, s.end - 0.2);
    expect(giant.size).toBeGreaterThan(1.5);
    expect(blue(giant.colour)).toBeLessThan(blue(colour));
    expect(starLookAt(s, colour, show, s.end + 0.5).flare).toBeGreaterThan(0.3);
    const dwarf = starLookAt(s, colour, show, s.end + 2);
    expect(dwarf.size).toBeCloseTo(0.42, 6);
    expect(blue(dwarf.colour)).toBeGreaterThan(red(dwarf.colour) - 0x30);
    // Cooling all the while, and black by a thousand trillion years.
    expect(starLookAt(s, colour, show, s.end + 10).light).toBeLessThan(dwarf.light);
    expect(starLookAt(s, colour, show, STARS_END).light).toBe(0);
  });

  it('turns a red dwarf blue near its end, and then fades it', () => {
    const s = show.stars.find((x) => x.how === 'blue-dwarf' && x.id === 2) as FutureStar;
    const colour = 0xff7a45;
    expect(starLookAt(s, colour, show, s.end - 5).colour).toBe(colour);
    const near = starLookAt(s, colour, show, s.end - 0.1);
    expect(blue(near.colour)).toBeGreaterThan(red(near.colour));
    expect(near.light).toBeGreaterThan(1);
    expect(starLookAt(s, colour, show, s.end + 3).light).toBeLessThan(0.6);
    expect(starLookAt(s, colour, show, STARS_END).light).toBe(0);
  });

  it('comes back with a glint where the sky has it, and hands over to the sky at the end', () => {
    for (const s of show.stars) {
      // Nothing of it in the dark.
      expect(starLookAt(s, 0xffffff, show, show.times.dark + 1).light).toBe(0);
      const back = starLookAt(s, 0xffffff, show, s.back + 0.1);
      expect(back.turning).toBe(false);
      expect(back.glint).toBeGreaterThan(2.5);
      expect(back.trail).toBe(0);
      expect(starLookAt(s, 0xffffff, show, show.times.back - 0.01).light).toBe(1);
      expect(starLookAt(s, 0xffffff, show, show.times.back + BACK).light).toBe(0);
    }
  });

  it('builds, draws any moment in any order, and lets go', () => {
    const view = createFutureView({ dot: Texture.EMPTY, glow: Texture.EMPTY });
    view.setShow(
      show,
      sky.map((s) => ({ x: s.x, y: s.y, colour: 0xfff3c4 })),
    );
    const frame = (t: number, reducedMotion = false): FutureViewFrame => ({
      t,
      centreX: 500,
      centreY: 320,
      width: 1000,
      height: 640,
      holeRadius: 30,
      reducedMotion,
      skyAngle: 1.2,
    });
    const points = () => view.view.children.flatMap((c) => c.children).filter((c): c is Sprite => c instanceof Sprite && c.visible);
    // Moments with no name showing: names need a canvas to be measured.
    view.frame(frame(5));
    expect(points().length).toBeGreaterThanOrEqual(sky.length * 2);
    view.frame(frame(STARS_END + 1));
    expect(points()).toHaveLength(0);
    view.frame(frame(show.times.dark + 2));
    // Only the dark.
    expect(points()).toHaveLength(0);
    expect(view.view.children[0]?.alpha).toBe(1);
    view.frame(frame(show.times.back - 0.01, true));
    expect(points().length).toBeGreaterThanOrEqual(sky.length * 2);
    view.frame(frame(5, true));
    expect(points().length).toBeGreaterThanOrEqual(sky.length * 2);
    view.destroy();
  });
});

describe('the far future with life, drawn', () => {
  beforeAll(() => {
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });

  // Life began round the Sun (1) and reached the blue supergiant (3) and a red dwarf (5).
  const living = futureOf(sky, { suns: 10, star: 3 }, { star: 1, living: new Set([3, 5]) });
  const fromHole = futureOf(sky, { suns: 10, star: 3 }, { star: 1, living: new Set([3, 5]), from: 'hole' });
  const home = living.stars.find((s) => s.home) as FutureStar;
  const byId = (id: number) => living.stars.find((s) => s.id === id) as FutureStar;
  const frame = (t: number, extra: Partial<FutureViewFrame> = {}): FutureViewFrame => ({
    t,
    centreX: 500,
    centreY: 320,
    width: 1000,
    height: 640,
    holeRadius: 30,
    reducedMotion: false,
    skyAngle: 1.2,
    ...extra,
  });
  const sprites = (view: ReturnType<typeof createFutureView>) => view.view.children.flatMap((c) => c.children).filter((c): c is Sprite => c instanceof Sprite);

  it('glows round a star with life while it burns, goes out with it, and comes back with it', () => {
    expect(lifeGlowAt(byId(4), living, 5)).toBe(0);
    const red = byId(5);
    expect(lifeGlowAt(red, living, 5)).toBe(1);
    expect(lifeGlowAt(red, living, red.end - 0.1)).toBe(1);
    expect(lifeGlowAt(red, living, red.end + 1)).toBeLessThan(0.1);
    // A supernova takes it at once.
    const blue = byId(3);
    expect(lifeGlowAt(blue, living, blue.end + 0.5)).toBeLessThan(0.02);
    // In the Return, a breath after its glint, and then handed over with the rest.
    expect(lifeGlowAt(red, living, red.back + 0.1)).toBe(0);
    expect(lifeGlowAt(red, living, red.back + 1.5)).toBe(1);
    expect(lifeGlowAt(red, living, living.times.back + BACK)).toBe(0);
  });

  it('darkens the world it is watched from when its star goes, and lets it go entirely with the protons', () => {
    expect(worldAt(living, 5)).toMatchObject({ dark: 0, flush: 0 });
    // A Sun swells first, and its world is lit by it, warm.
    const swelling = worldAt(living, home.end - 1);
    expect(swelling.dark).toBe(0);
    expect(swelling.flush).toBeGreaterThan(0.5);
    expect(red(swelling.flushColour)).toBeGreaterThan(blue(swelling.flushColour));
    expect(worldAt(living, home.end + 2).dark).toBeGreaterThan(0.75);
    expect(worldAt(living, home.end + 2).dark).toBeLessThan(0.9);
    expect(worldAt(living, living.times.protons + 3).dark).toBe(1);
    // And back with the present.
    expect(worldAt(living, living.times.back + BACK).dark).toBe(0);
    // Not from the hole, and not without life.
    expect(worldAt(fromHole, home.end + 2)).toMatchObject({ dark: 0, flush: 0 });
    expect(worldAt(show, 60)).toMatchObject({ dark: 0, flush: 0 });
  });

  it('matches the game\'s background where the world is, so a world gone leaves nothing', () => {
    expect(backgroundAt(0)).toBe(0x070b1a);
    expect(backgroundAt(0.64)).toBe(0x03040b);
    expect(backgroundAt(1)).toBe(0x02030a);
    expect(backgroundAt(2)).toBe(0x02030a);
  });

  it('draws a glow of life only round the stars with life, and the same view as ever without it', () => {
    const plain = createFutureView({ dot: Texture.EMPTY, glow: Texture.EMPTY });
    plain.setShow(show, sky.map((s) => ({ x: s.x, y: s.y, colour: 0xfff3c4 })));
    const view = createFutureView({ dot: Texture.EMPTY, glow: Texture.EMPTY });
    view.setShow(living, sky.map((s) => ({ x: s.x, y: s.y, colour: 0xfff3c4 })));
    // One more sprite for each star with life round it: the Sun, the supergiant and the red dwarf.
    expect(sprites(view).length - sprites(plain).length).toBe(3);
    view.frame(frame(5));
    plain.frame(frame(5));
    const glowing = sprites(view).filter((s) => s.visible && s.tint === LIFE_GLOW);
    expect(glowing).toHaveLength(3);
    expect(sprites(plain).some((s) => s.tint === LIFE_GLOW)).toBe(false);
    // Without a world in the middle nothing of the world's is drawn.
    expect(view.view.children.filter((c) => c.visible).length).toBe(plain.view.children.filter((c) => c.visible).length);
    plain.destroy();
    view.destroy();
  });

  it('hides the stars behind the world in the middle, and puts the hole\'s last light far off', () => {
    const view = createFutureView({ dot: Texture.EMPTY, glow: Texture.EMPTY });
    view.setShow(living, sky.map((s) => ({ x: s.x, y: s.y, colour: 0xfff3c4 })));
    const lit = () => sprites(view).filter((s) => s.visible).length;
    view.frame(frame(5));
    const all = lit();
    // A world as big as the sky hides every one of them; a small one, none.
    view.frame(frame(5, { world: { radius: 2000 } }));
    expect(lit()).toBe(0);
    view.frame(frame(5, { world: { radius: 1 } }));
    expect(lit()).toBe(all);
    // The hole's last light, at the flash: from the world, not in the middle.
    view.frame(frame((living.hole?.to ?? 0) + 0.2, { world: { radius: 60 } }));
    const flash = sprites(view).filter((s) => s.visible && s.parent?.blendMode === 'add' && s.parent?.children.length === 4);
    expect(flash.length).toBeGreaterThan(0);
    for (const s of flash) expect(Math.hypot(s.x - 500, s.y - 320)).toBeGreaterThan(60);
    view.destroy();
  });
});
