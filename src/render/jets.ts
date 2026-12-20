import { Container, Sprite, type Texture } from 'pixi.js';

/**
 * A quasar's jets: a look, and nothing else. They pay nothing and ask for nothing.
 *
 * Fed hard enough, a spinning hole drives two beams out along its spin axis, at very nearly the
 * speed of light (Blandford and Znajek's mechanism spends the spin to do it). Seen from just above
 * the disc the axis runs straight up and down the screen through the hole. The jet coming towards
 * you is beamed thousands of times brighter than the one going away, and its knots seem to race
 * outward at several times the speed of light, which is real geometry, not a mistake: something
 * moving almost at light speed almost straight at you nearly keeps up with its own light. So,
 * honestly, one jet shows, and its counter-jet is only a hint.
 *
 * Drawn behind the hole, so its shadow and the disc's far side hide where the jets begin.
 */

export interface JetFrame {
  centreX: number;
  centreY: number;
  /** The hole's shadow radius on screen. */
  shadow: number;
  /** 0..1: none below a quasar, brightest while it is fed. */
  level: number;
  /** Seconds, the field's clock. */
  time: number;
  height: number;
  reducedMotion: boolean;
}

export interface JetsLayer {
  view: Container;
  frame(f: JetFrame): void;
  destroy(): void;
}

/** Knots in flight along each jet. */
const KNOTS = 9;
/** Seconds a knot takes from the hole to the jet's end: fast, as an apparent 3c is. */
const KNOT_SECONDS = 2.6;
/** The counter-jet, against the jet: the beaming at about 0.95c, seventy-odd degrees from face-on. */
const COUNTER = 0.04;
const BEAM = 0xc6d6ff;
const KNOT = 0xf2f6ff;

export function createJets(textures: { streak: Texture; glow: Texture }): JetsLayer {
  const view = new Container();
  const make = (texture: Texture, anchorX: number): Sprite => {
    const s = new Sprite(texture);
    s.anchor.set(anchorX, 0.5);
    s.blendMode = 'add';
    return s;
  };
  // Each jet: a soft beam, and its knots. Index 0 comes towards you, up the screen; 1 goes away.
  const jets = [0, 1].map(() => ({
    glow: make(textures.streak, 0),
    beam: make(textures.streak, 0),
    knots: Array.from({ length: KNOTS }, () => make(textures.glow, 0.5)),
  }));
  for (const jet of jets) view.addChild(jet.glow, jet.beam, ...jet.knots);
  view.visible = false;

  return {
    view,

    frame(f: JetFrame): void {
      view.visible = f.level > 0.003 && f.shadow > 1;
      if (!view.visible) return;
      // From just outside the shadow to most of the way to the screen's edge.
      const start = f.shadow * 1.4;
      const length = Math.max(f.shadow * 4, f.height * 0.46 - start);
      jets.forEach((jet, i) => {
        const up = i === 0 ? -1 : 1;
        const strength = f.level * (i === 0 ? 1 : COUNTER);
        // The streak texture runs along x; turned to point up or down the screen.
        const rotation = up < 0 ? -Math.PI / 2 : Math.PI / 2;
        const x0 = f.centreX;
        const y0 = f.centreY + up * start;

        jet.glow.position.set(x0, y0);
        jet.glow.rotation = rotation;
        jet.glow.scale.set(length / 256, (Math.max(2, f.shadow * 0.32) / 16) * 2.4);
        jet.glow.tint = BEAM;
        jet.glow.alpha = strength * 0.3;

        jet.beam.position.set(x0, y0);
        jet.beam.rotation = rotation;
        jet.beam.scale.set(length / 256, (Math.max(1, f.shadow * 0.09) / 16) * 2.4);
        jet.beam.tint = BEAM;
        jet.beam.alpha = strength * 0.75;

        // Knots: blobs of plasma riding out along it, each fading as it goes. With reduced motion
        // they hold still where they are.
        jet.knots.forEach((knot, k) => {
          const phase = (k / KNOTS + (f.reducedMotion ? 0 : f.time / KNOT_SECONDS)) % 1;
          const along = phase * length;
          // A slight wander, the way a real jet's knots never quite line up.
          const wander = Math.sin(k * 2.7 + phase * 5.1) * f.shadow * 0.06;
          knot.position.set(x0 + wander, y0 + up * along);
          const size = Math.max(4, f.shadow * (0.4 - 0.22 * phase));
          knot.scale.set(size / 128);
          knot.tint = KNOT;
          knot.alpha = strength * 0.85 * Math.pow(1 - phase, 1.4) * Math.min(1, phase * 12);
        });
      });
    },

    destroy(): void {
      view.destroy({ children: true });
    },
  };
}
