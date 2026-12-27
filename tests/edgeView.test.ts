import { beforeAll, describe, expect, it } from 'vitest';
import { DOMAdapter, Geometry, Mesh, Text, type UniformGroup, Texture, type Container } from 'pixi.js';
import {
  DISC_MLY,
  EDGE_BACK_SECONDS,
  EDGE_DISSOLVE_SECONDS,
  EDGE_REACHED,
  EDGE_SECONDS,
  EDGE_WORDS,
  EVENT_HORIZON_GLY,
  GYR_PER_SECOND,
  PARTICLE_HORIZON_GLY,
  REACHABLE_SHARE,
  SPHERE_FROM,
  createEdgeView,
  edgeAway,
  edgeFade,
  edgeFraming,
  edgePopulationOf,
  edgePopulationSize,
  edgeZoom,
  fitRadius,
  sphereRadiusGly,
  stepEdge,
  type EdgeViewFrame,
  type EdgeViewLayer,
} from '../src/render/edgeView';
import { galaxyCamera } from '../src/render/galaxyView';

const DESK = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

function frameFor(screen: { width: number; height: number }, t: number, reducedMotion = false): EdgeViewFrame {
  return {
    t,
    centreX: screen.width / 2,
    centreY: screen.height / 2,
    width: screen.width,
    height: screen.height,
    camera: galaxyCamera(screen.width, screen.height, 0.42),
    dt: 1 / 20,
    reducedMotion,
  };
}

function pointsOf(view: EdgeViewLayer): Mesh<Geometry> | undefined {
  return view.back.children.find((child): child is Mesh<Geometry> => child instanceof Mesh && child.geometry.instanceCount > 1);
}

function uniformsOf(view: EdgeViewLayer): Record<string, unknown> {
  return ((pointsOf(view) as Mesh<Geometry>).shader?.resources.edgePoints as UniformGroup).uniforms;
}

function texts(root: Container): Text[] {
  return root.children.filter((child): child is Text => child instanceof Text);
}

describe('the edge', () => {
  beforeAll(() => {
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });

  it('works out the horizons from the expansion: about one galaxy in twenty can ever be reached', () => {
    expect(PARTICLE_HORIZON_GLY).toBeGreaterThan(45.7);
    expect(PARTICLE_HORIZON_GLY).toBeLessThan(46.7);
    expect(EVENT_HORIZON_GLY).toBeGreaterThan(16.3);
    expect(EVENT_HORIZON_GLY).toBeLessThan(16.9);
    expect(REACHABLE_SHARE).toBeGreaterThan(0.04);
    expect(REACHABLE_SHARE).toBeLessThan(0.052);
    expect(EDGE_WORDS.seen.detail).toBe('46.2 BILLION LIGHT YEARS');
    expect(EDGE_WORDS.reached.detail).toBe('16.6 BILLION LIGHT YEARS');
  });

  it('sends the light out fast and then ever more slowly, and never past the event horizon', () => {
    expect(sphereRadiusGly(0)).toBe(0);
    expect(sphereRadiusGly(-3)).toBe(0);
    // Near enough a light year a year to begin with, while space has hardly grown.
    expect(sphereRadiusGly(0.5)).toBeGreaterThan(0.47);
    expect(sphereRadiusGly(0.5)).toBeLessThan(0.5);
    expect(sphereRadiusGly(10)).toBeCloseTo(7.37, 1);
    let last = 0;
    let step = Infinity;
    for (let gyr = 1; gyr <= 400; gyr += 1) {
      const r = sphereRadiusGly(gyr);
      expect(r).toBeGreaterThan(last);
      expect(r - last).toBeLessThanOrEqual(step + 1e-9);
      expect(r).toBeLessThan(EVENT_HORIZON_GLY);
      step = r - last;
      last = r;
    }
    expect(sphereRadiusGly(80)).toBeGreaterThan(0.99 * EVENT_HORIZON_GLY);
    expect(sphereRadiusGly(1e6)).toBeCloseTo(EVENT_HORIZON_GLY, 3);
  });

  it('paces it: three steps back, then the light, which has all but stopped by the time it is reached', () => {
    expect(EDGE_REACHED).toBeCloseTo(SPHERE_FROM + 80 / GYR_PER_SECOND, 0);
    expect(EDGE_SECONDS).toBeGreaterThan(EDGE_REACHED);
    expect(EDGE_SECONDS).toBeLessThan(45);
    let t = 0;
    let seconds = 0;
    while (t < EDGE_SECONDS) {
      t = stepEdge(t, true, 1 / 20, false);
      seconds += 1 / 20;
    }
    expect(seconds).toBeCloseTo(EDGE_SECONDS, 1);
    expect(stepEdge(t, true, 10, false)).toBe(EDGE_SECONDS);
    seconds = 0;
    while (t > 0) {
      t = stepEdge(t, false, 1 / 20, false);
      seconds += 1 / 20;
    }
    expect(seconds).toBeCloseTo(EDGE_BACK_SECONDS, 1);
    // Under reduced motion, a dissolve each way.
    seconds = 0;
    while (t < EDGE_SECONDS) {
      t = stepEdge(t, true, 1 / 20, true);
      seconds += 1 / 20;
    }
    expect(seconds).toBeCloseTo(EDGE_DISSOLVE_SECONDS, 1);
    expect(stepEdge(5, true, Number.NaN, false)).toBe(5);
  });

  it('steps back from the galaxy to its neighbours, the web and everything, only ever further out', () => {
    for (const screen of [DESK, PHONE]) {
      const camera = galaxyCamera(screen.width, screen.height, 0.42);
      const framing = edgeFraming(screen.width, screen.height, camera.scale);
      const fit = fitRadius(screen.width, screen.height);
      const pxAt = (s: number): number => (camera.scale / DISC_MLY) * 10 ** -s;
      // Andromeda, 2.5 million light years off, fits at the first stop; what can be seen at the last.
      expect(2.54 * pxAt(framing.neighbours)).toBeLessThan(fit);
      expect(2.54 * pxAt(framing.neighbours)).toBeGreaterThan(fit * 0.7);
      expect(PARTICLE_HORIZON_GLY * 1000 * pxAt(framing.everything)).toBeLessThan(fit);
      expect(PARTICLE_HORIZON_GLY * 1000 * pxAt(framing.everything)).toBeGreaterThan(fit * 0.85);
      expect(framing.web).toBeGreaterThan(framing.neighbours);

      let last = -1;
      for (let t = 0; t <= EDGE_SECONDS; t += 0.1) {
        const s = edgeZoom(t, framing);
        expect(s).toBeGreaterThanOrEqual(last - 1e-12);
        last = s;
      }
      expect(edgeZoom(0, framing)).toBe(0);
      expect(edgeZoom(7.5, framing)).toBeCloseTo(framing.neighbours, 9);
      expect(edgeZoom(16, framing)).toBeCloseTo(framing.web, 9);
      expect(edgeZoom(EDGE_SECONDS, framing)).toBeCloseTo(framing.everything, 9);
      // The light sets out once the view has stepped all but all the way back.
      expect(edgeZoom(SPHERE_FROM, framing)).toBeGreaterThan(framing.everything - 0.05);

      expect(edgeAway(0, screen.width, screen.height, camera.scale, false)).toBe(1);
      expect(edgeAway(16, screen.width, screen.height, camera.scale, false)).toBeCloseTo(10 ** -framing.web, 12);
      // Under reduced motion nothing shrinks: the galaxy dissolves.
      expect(edgeAway(16, screen.width, screen.height, camera.scale, true)).toBe(1);
      expect(edgeFade(0, true)).toBe(1);
      expect(edgeFade(EDGE_SECONDS, true)).toBe(0);
      expect(edgeFade(EDGE_SECONDS, false)).toBe(1);
    }
  });

  it('makes up the same points every time: the neighbours, the web round us, and everything, evenly', () => {
    const a = edgePopulationOf(9000);
    const b = edgePopulationOf(9000);
    expect(a.point).toEqual(b.point);
    expect(a.look).toEqual(b.look);
    expect(a.count).toBe(9000);
    expect(a.point.length).toBe(9000 * 4);
    expect(a.counts.reduce((sum, n) => sum + n, 0)).toBe(9000);
    expect(edgePopulationOf(9000, 2).point).not.toEqual(a.point);
    expect(edgePopulationSize(PHONE.width, PHONE.height)).toBe(7000);
    expect(edgePopulationSize(DESK.width, DESK.height)).toBeGreaterThan(14000);
    expect(edgePopulationSize(4000, 3000)).toBe(16000);

    const at = (i: number): number => Math.hypot(a.point[i * 4] as number, a.point[i * 4 + 1] as number, a.point[i * 4 + 2] as number);
    let reachable = 0;
    let everything = 0;
    for (let i = 0; i < a.count; i++) {
      const level = a.point[i * 4 + 3] as number;
      const r = at(i);
      if (level === 0) expect(r).toBeLessThan(6);
      // The web keeps out of the Local Group, which the neighbours draw.
      if (level === 1) {
        expect(r).toBeGreaterThan(6);
        expect(r).toBeLessThan(560);
      }
      if (level === 4) {
        everything += 1;
        expect(r).toBeLessThanOrEqual(PARTICLE_HORIZON_GLY * 1000 + 1e-3);
        if (r < EVENT_HORIZON_GLY * 1000) reachable += 1;
      }
    }
    // Even, so the share of them the light reaches is the share of the volume.
    expect(reachable / everything).toBeGreaterThan(REACHABLE_SHARE * 0.7);
    expect(reachable / everything).toBeLessThan(REACHABLE_SHARE * 1.3);
  });

  it('is not built until it opens, and draws everything out there as one instanced quad over buffers written once', () => {
    const view = createEdgeView({ dot: Texture.WHITE });
    view.frame(frameFor(DESK, 0));
    expect(pointsOf(view)).toBeUndefined();
    expect(view.back.visible).toBe(false);

    view.frame(frameFor(DESK, 1));
    const mesh = pointsOf(view) as Mesh<Geometry>;
    expect(mesh.geometry.instanceCount).toBe(edgePopulationSize(DESK.width, DESK.height));
    const buffers = mesh.geometry.buffers.map((buffer) => buffer.data);
    for (let t = 1; t < EDGE_SECONDS; t += 0.5) view.frame(frameFor(DESK, t));
    expect(pointsOf(view)).toBe(mesh);
    mesh.geometry.buffers.forEach((buffer, i) => expect(buffer.data).toBe(buffers[i]));
    expect(view.back.visible).toBe(true);

    // Closed, it is not drawn, but kept for the next time.
    view.frame(frameFor(DESK, 0));
    expect(view.back.visible).toBe(false);
    view.frame(frameFor(DESK, 1));
    expect(pointsOf(view)).toBe(mesh);
    view.destroy();
    expect(view.back.destroyed).toBe(true);
  });

  it('sends the light out once the last step settles, lighting what it reaches, and names the horizons as each is there', () => {
    const view = createEdgeView({ dot: Texture.WHITE });
    const reach = (): number => (uniformsOf(view).uReach as Float32Array)[0] as number;
    const shown = (name: string): number => texts(view.front).find((text) => text.text === name)?.alpha ?? 0;
    let t = 0;
    const reaches: number[] = [];
    while (t < EDGE_SECONDS) {
      t = stepEdge(t, true, 1 / 20, false);
      view.frame({ ...frameFor(DESK, t) });
      reaches.push(reach());
      if (t < SPHERE_FROM) expect((uniformsOf(view).uReach as Float32Array)[1]).toBe(0);
      if (t < 20) {
        expect(shown(EDGE_WORDS.seen.name)).toBe(0);
        expect(shown(EDGE_WORDS.reached.name)).toBe(0);
      }
      if (t > 7 && t < 8) expect(shown(EDGE_WORDS.andromeda.name)).toBeGreaterThan(0.3);
      if (t > 15.6 && t < 16.4) expect(shown(EDGE_WORDS.virgo.name)).toBeGreaterThan(0.3);
      if (t > 20) expect(shown(EDGE_WORDS.andromeda.name)).toBe(0);
    }
    for (let i = 1; i < reaches.length; i++) expect(reaches[i]).toBeGreaterThanOrEqual((reaches[i - 1] as number) - 1e-3);
    expect(reach()).toBeGreaterThan(0.99 * EVENT_HORIZON_GLY * 1000);
    expect(reach()).toBeLessThan(EVENT_HORIZON_GLY * 1000);
    expect(shown(EDGE_WORDS.seen.name)).toBeGreaterThan(0.8);
    expect(shown(EDGE_WORDS.reached.name)).toBeGreaterThan(0.8);
    // Only everything that can be seen is drawn by the end: the web and the neighbours are too small.
    const weights = uniformsOf(view).uWeights as Float32Array;
    expect(weights[0]).toBe(0);
    expect(weights[1]).toBe(0);
    expect(uniformsOf(view).uWeightLast as number).toBeGreaterThan(0.5);

    // Coming back in, the light and its words go where they are, and do not shrink back.
    const held = reach();
    for (let i = 0; i < 20; i++) {
      t = stepEdge(t, false, 1 / 20, false);
      view.frame(frameFor(DESK, t));
    }
    expect(reach()).toBe(held);
    expect(shown(EDGE_WORDS.reached.name)).toBeLessThan(0.5);
    view.destroy();
  });

  it('under reduced motion, dissolves in at the last step, with the light where it stops', () => {
    const view = createEdgeView({ dot: Texture.WHITE });
    let t = 0;
    const px: number[] = [];
    while (t < EDGE_SECONDS) {
      t = stepEdge(t, true, 1 / 20, true);
      view.frame(frameFor(PHONE, t, true));
      px.push(uniformsOf(view).uPx as number);
    }
    // Never a step back: the same scale throughout.
    expect(new Set(px).size).toBe(1);
    expect((uniformsOf(view).uReach as Float32Array)[0]).toBeCloseTo(EVENT_HORIZON_GLY * 1000, 0);
    expect(uniformsOf(view).uAlpha).toBe(1);
    expect((uniformsOf(view).uTurn as Float32Array)[1]).toBe(0);
    view.destroy();
  });
});
