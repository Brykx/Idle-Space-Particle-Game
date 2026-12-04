import { describe, expect, it } from 'vitest';
import { cameraAt } from '../src/render/camera';
import { IGNITION_STAGE, SUMMIT_STAGE, stageIndexById } from '../src/sim/stages';

/**
 * Where the view stands as the body grows. It is pure arithmetic with no Pixi in it, so its
 * promises can be held to here: it starts close, only ever steps back, never jumps, leaves the
 * rocky stages almost as they were, and does its work across the stars.
 */

describe('the view', () => {
  it('starts as close as it gets, and only ever steps back', () => {
    expect(cameraAt(0).zoom).toBe(1);
    let zoom = 1;
    let cloud = Infinity;
    for (let ladder = 0; ladder <= SUMMIT_STAGE; ladder += 0.01) {
      const camera = cameraAt(ladder);
      expect(camera.zoom).toBeLessThanOrEqual(zoom + 1e-12);
      expect(camera.cloud).toBeLessThanOrEqual(cloud + 1e-12);
      zoom = camera.zoom;
      cloud = camera.cloud;
    }
  });

  it('never jumps: it follows mass, so a promotion is only another step', () => {
    for (let ladder = 0; ladder < SUMMIT_STAGE; ladder += 0.01) {
      const here = cameraAt(ladder).zoom;
      const next = cameraAt(ladder + 0.01).zoom;
      expect(Math.abs(next - here)).toBeLessThan(0.003);
    }
  });

  it('leaves the rocky stages almost as they were, and does its work across the stars', () => {
    expect(cameraAt(stageIndexById('planet')).zoom).toBeGreaterThan(0.9);
    const ignition = cameraAt(IGNITION_STAGE).zoom;
    const summit = cameraAt(SUMMIT_STAGE).zoom;
    // Most of the distance is covered after First Light.
    expect(1 - ignition).toBeLessThan((ignition - summit) * 0.6);
    // Far enough back that a supergiant towers over what falls into it, not so far it is bare.
    expect(summit).toBeGreaterThan(0.35);
    expect(summit).toBeLessThan(0.55);
  });

  it('shrinks the cloud behind the field from round you to a shape behind the star', () => {
    expect(cameraAt(0).cloud).toBeGreaterThan(1);
    expect(cameraAt(SUMMIT_STAGE).cloud).toBeLessThan(0.5);
  });

  it('stays sensible off the ends of the ladder, and for nonsense', () => {
    expect(cameraAt(-3)).toEqual(cameraAt(0));
    expect(cameraAt(99)).toEqual(cameraAt(SUMMIT_STAGE));
    expect(cameraAt(Number.NaN)).toEqual(cameraAt(0));
  });
});
