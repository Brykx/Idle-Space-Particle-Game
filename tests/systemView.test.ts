import { Container, DOMAdapter, Graphics, Sprite, Texture, type Mesh, type UniformGroup } from 'pixi.js';
import { quadMesh } from '../src/render/impostor';
import { MOON_FRAGMENT, WANDERER_FRAGMENT } from '../src/render/shading';
import { GLINT, createSystemView, type SystemViewFrame, type SystemViewLayer } from '../src/render/systemView';
import { LEAVING_FROM, LEAVING_TO, alivenessAt, lifeBodiesOf, lifeSystemOf, planetsOf, type SystemSpec } from '../src/sim/planets';

const SPEC: SystemSpec = { seed: 7, moons: 2, climbed: 2, world: 'ocean', giant: 'rings' };

const FRAME: SystemViewFrame = {
  centreX: 500,
  centreY: 320,
  width: 1000,
  height: 640,
  squash: 0.52,
  level: 1,
  time: 10,
  dt: 1 / 60,
  reducedMotion: false,
  starRadius: 18,
};

/** How visible each planet is, in no particular order: they move between the two layers. */
function alphas(view: SystemViewLayer): number[] {
  return [...view.back.children, ...view.front.children]
    .filter((child) => child instanceof Container && !(child instanceof Graphics))
    .map((group) => group.children.find((child) => child.zIndex === 0) as Mesh)
    .map((mesh) => (mesh.shader?.resources.bodyUniforms as UniformGroup).uniforms.uAlpha as number)
    .sort((a, b) => a - b);
}

describe('the system view', () => {
  beforeAll(() => {
    // No browser here. A program asks a canvas what precision the device has; one with no
    // context is enough for programs and meshes to be built, which is all this needs.
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });

  it('leaves the programs it shares alone when a planet forms', () => {
    // Built as the field builds them, before the view has drawn anything: the wanderer waits,
    // undrawn, for one to come, and the moons go round the body in the field.
    const wanderer = quadMesh(WANDERER_FRAGMENT, 'wanderer', 1.3, 7).shader.glProgram;
    const moon = quadMesh(MOON_FRAGMENT, 'moon-0', 1.1, 1).shader.glProgram;
    const sources = [wanderer.fragment, moon.fragment];

    const view = createSystemView({ dot: Texture.EMPTY });
    view.setPlanets(planetsOf(SPEC));
    view.frame(FRAME);
    // The star climbs a class, and the planets are built again with one more.
    view.setPlanets(planetsOf({ ...SPEC, climbed: 3 }));
    for (let i = 0; i < 300; i++) view.frame({ ...FRAME, time: FRAME.time + i / 60 });

    // A program emptied under a mesh that has not been drawn yet throws the first time it is:
    // the first wanderer after a promotion would have taken the field down with it.
    expect([wanderer.fragment, moon.fragment]).toEqual(sources);
    expect(sources.every((source) => typeof source === 'string' && source.length > 0)).toBe(true);
    expect(wanderer._attributeData).not.toBeNull();
    expect(moon._attributeData).not.toBeNull();

    view.destroy();
  });

  it('brings a planet that has just formed up out of nothing, and leaves the rest as they were', () => {
    const view = createSystemView({ dot: Texture.EMPTY });
    const before = planetsOf(SPEC);
    view.setPlanets(before);
    view.frame(FRAME);
    expect(alphas(view)).toEqual(before.map(() => 1));

    view.setPlanets(planetsOf({ ...SPEC, climbed: 3 }));
    view.frame(FRAME);
    const [forming, ...rest] = alphas(view);
    expect(forming).toBeLessThan(0.01);
    expect(rest).toEqual(before.map(() => 1));

    for (let i = 0; i < 200; i++) view.frame(FRAME);
    expect(alphas(view)).toEqual([...before, null].map(() => 1));

    // One that forms while the view is in the field is simply there the next time you look.
    view.setPlanets(planetsOf({ ...SPEC, climbed: 4 }));
    view.frame({ ...FRAME, level: 0 });
    view.frame(FRAME);
    expect(alphas(view)).toEqual([...before, null, null].map(() => 1));

    // Another star's system has nothing in common with this one, and is simply there.
    view.setPlanets(planetsOf({ ...SPEC, seed: 8 }));
    view.frame(FRAME);
    expect(alphas(view)).toEqual(before.map(() => 1));
    view.destroy();
  });
});

/** Every overlay that brings a body alive, with how far its lights and its colour have come. */
function alive(view: SystemViewLayer): { visible: boolean; lights: number; cover: number }[] {
  const meshes: Mesh[] = [];
  const walk = (node: Container): void => {
    for (const child of node.children) {
      const mesh = child as Mesh;
      if (mesh.shader?.glProgram?.fragment?.includes('uniform float uLights;')) meshes.push(mesh);
      else if (child instanceof Container) walk(child);
    }
  };
  walk(view.back);
  walk(view.front);
  return meshes.map((mesh) => {
    const u = (mesh.shader?.resources.bodyUniforms as UniformGroup).uniforms;
    return { visible: mesh.visible, lights: u.uLights as number, cover: u.uCover as number };
  });
}

describe("the world's own system", () => {
  beforeAll(() => {
    DOMAdapter.set({ ...DOMAdapter.get(), createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement });
  });

  const STAR = { stage: 'yellowDwarf', world: 'ocean', seed: 77 } as const;
  const planets = lifeSystemOf(STAR);
  const bodies = lifeBodiesOf(planets);
  const life = (seconds: number) => ({ seconds, light: 2, leaves: 'green' as const });

  it("is known as the world's own, draws its star, and says where the world is", () => {
    const view = createSystemView({ dot: Texture.EMPTY });
    view.setPlanets(planetsOf(SPEC));
    view.frame(FRAME);
    expect(view.home).toBe(false);
    expect(view.homeOnScreen()).toBeNull();
    const runNodes = view.back.children.length + view.front.children.length;

    view.setPlanets(planets);
    view.setLife(life(LEAVING_FROM));
    view.frame(FRAME);
    expect(view.home).toBe(true);
    // One more thing in the layers than the planets: the star, which the field leaves to it.
    expect(view.back.children.length + view.front.children.length).toBe(planets.length + 2);
    expect(runNodes).toBe(planetsOf(SPEC).length + 1);
    const world = view.homeOnScreen();
    expect(world).not.toBeNull();
    expect(Math.hypot((world?.x ?? 0) - FRAME.centreX, (world?.y ?? 0) - FRAME.centreY)).toBeGreaterThan(FRAME.starRadius);

    // Back to a run's system, and the star is the field's again.
    view.setPlanets(planetsOf(SPEC));
    view.frame(FRAME);
    expect(view.home).toBe(false);
    view.destroy();
  });

  it('draws each body as alive as Leaving has made it, and nothing alive before it', () => {
    const view = createSystemView({ dot: Texture.EMPTY });
    view.setPlanets(planets);
    // An overlay on every rock and world, and on each of the world's two moons; a giant's are its moons'.
    const overlays = planets.filter((p) => p.kind === 'rock' || p.kind === 'world').length + 2;

    view.setLife(life(LEAVING_FROM - 3600));
    view.frame(FRAME);
    const before = alive(view);
    expect(before).toHaveLength(overlays);
    // Only the world: its land covered and its own lights on, from before Leaving.
    expect(before.filter((o) => o.visible && o.lights > 0)).toHaveLength(1);

    for (const hours of [6, 20, 36, 47]) {
      const seconds = LEAVING_FROM + hours * 3600;
      view.setLife(life(seconds));
      view.frame(FRAME);
      const lit = alive(view).filter((o) => o.visible && o.lights > 0).length;
      const expected = bodies.filter((b) => {
        const p = planets[b.planet];
        return alivenessAt(b, seconds).lights > 0 && (b.moon !== null || p?.kind === 'rock' || p?.kind === 'world');
      }).length;
      expect(lit).toBe(expected);
    }
    view.setLife(life(LEAVING_TO));
    view.frame(FRAME);
    expect(alive(view).every((o) => o.visible && o.lights === 1)).toBe(true);
    view.destroy();
  });

  it('glints where a body comes alive while it is watched, and not where it came alive unseen', () => {
    const view = createSystemView({ dot: Texture.EMPTY });
    view.setPlanets(planets);
    const glinting = () =>
      view.front.children
        .flatMap((c) => c.children)
        .filter((c): c is Sprite => c instanceof Sprite && c.tint === GLINT && c.visible && c.alpha > 0.01).length;
    const moon = bodies[1]!;
    const next = bodies[2]!;
    view.setLife(life(moon.from - 60));
    view.frame(FRAME);
    expect(glinting()).toBe(0);
    view.setLife(life(moon.from + 60));
    view.frame(FRAME);
    view.frame(FRAME);
    expect(glinting()).toBe(1);
    // It settles in a couple of seconds.
    for (let i = 0; i < 200; i++) view.frame(FRAME);
    expect(glinting()).toBe(0);
    // The next comes alive while the view is back in the field: it is simply alive when you look.
    view.frame({ ...FRAME, level: 0 });
    view.setLife(life(next.from + 60));
    view.frame({ ...FRAME, level: 0 });
    view.frame(FRAME);
    view.frame(FRAME);
    expect(glinting()).toBe(0);
    // And so does one that came alive while you were away with the view open, credited at once.
    const later = bodies[bodies.length - 1]!;
    view.setLife(life(later.from + 60));
    view.frame(FRAME);
    view.frame(FRAME);
    expect(glinting()).toBe(0);
    view.destroy();
  });

  it('has nothing alive round a run star, whatever the life it is told of', () => {
    const view = createSystemView({ dot: Texture.EMPTY });
    view.setPlanets(planetsOf({ ...SPEC, climbed: 6 }));
    view.setLife(life(LEAVING_TO));
    view.frame(FRAME);
    expect(alive(view)).toEqual([]);
    expect(alphas(view).every((a) => a === 1)).toBe(true);
    view.destroy();
  });
});
