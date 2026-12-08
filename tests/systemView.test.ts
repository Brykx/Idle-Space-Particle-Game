import { Container, DOMAdapter, Graphics, Texture, type Mesh, type UniformGroup } from 'pixi.js';
import { quadMesh } from '../src/render/impostor';
import { MOON_FRAGMENT, WANDERER_FRAGMENT } from '../src/render/shading';
import { createSystemView, type SystemViewFrame, type SystemViewLayer } from '../src/render/systemView';
import { planetsOf, type SystemSpec } from '../src/sim/planets';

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
