import { beforeAll, describe, expect, it } from 'vitest';
import { DOMAdapter, Sprite, Texture } from 'pixi.js';
import { createSky } from '../src/render/sky';
import { createFutureView, skyPlace, skyReach, starLookAt, type FutureViewFrame } from '../src/render/futureView';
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
