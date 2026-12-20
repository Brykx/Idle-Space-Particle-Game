import {
  Container,
  GlProgram,
  Mesh,
  MeshGeometry,
  RendererType,
  RenderTexture,
  Shader,
  UniformGroup,
  type Renderer,
  type WebGLRenderer,
} from 'pixi.js';
import { STRONG, WEAK } from './deflection';
import { VERTEX } from './shading';

/**
 * The sky, bent round a black hole.
 *
 * A hole cannot be seen. What can be seen is what it does to the light from behind it, so the sky
 * and the cloud are drawn into a texture, and one quad over the whole screen draws that texture
 * bent: each pixel looks back along the ray that reached it, and the ray has passed the hole and
 * been turned through the Schwarzschild angle on the way (`deflection.ts`, with the same numbers).
 * Inside the shadow nothing comes back, so it is black. Inside the Einstein ring the sky you see is
 * the sky on the other side of the hole, mirrored, as it should be; rays bent past a right angle
 * fetch sky from beyond the screen's edge, which mirror-repeat addressing supplies; and close to the
 * shadow, where the rays have gone round and round, the texture's smallest mipmaps give the average
 * of the whole sky, which is what all those higher-order images add up to.
 *
 * It is the whole screen and not a window round the hole, because the bending falls off only as
 * 1/b: at four and a half shadow radii a ray is still bent by almost one. A window tapered round
 * the hole shows a ring of squashed stars. And it is not a Pixi `Filter`, whose input has no
 * mipmaps: the inner images would sparkle as the sky turned.
 *
 * It costs one texture tap a pixel. The texture is drawn about once a second, which is as fast as
 * the sky turns anything you could see (half a pixel a second at a phone's corner), and every
 * frame only while something in it is changing.
 */

export interface LensFrame {
  centreX: number;
  centreY: number;
  /** The shadow's radius, in pixels. */
  shadow: number;
  /** How hard the sky is bent: 0.6 round a neutron star, 4.5 round a hole, 0 not at all. */
  strength: number;
  /** 0..1, how dark the shadow is: it comes and goes with the body. */
  dark: number;
  /** A ringdown's strain on the picture, stretching x and squeezing y. */
  strain: number;
}

export interface Lens {
  /** The full-screen quad: the first thing on the stage while the lens is on. */
  view: Mesh<MeshGeometry, Shader>;
  /** What the lens bends. The sky and the cloud go in here while it is on, and nowhere else. */
  backdrop: Container;
  /** The screen's size, in its own pixels. */
  resize(width: number, height: number): void;
  /** The backdrop changed: draw it again on the next frame. */
  invalidate(): void;
  /**
   * One frame. `busy` redraws the backdrop now (something in it is changing); `still` never
   * redraws it on a timer (reduced motion: the sky does not turn, so once is enough); `dt` is
   * real seconds.
   */
  frame(f: LensFrame, busy: boolean, still: boolean, dt: number): void;
  destroy(): void;
}

/** Seconds between redraws of a backdrop that is only turning. */
const REFRESH = 1;

const FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUV;
out vec4 finalColor;

uniform sampler2D uSky;
/** The hole, the shadow's radius and the screen's size, all in the screen's own pixels. */
uniform vec2 uCentre;
uniform float uShadow;
uniform vec2 uRes;
uniform float uK;
uniform float uDark;
uniform float uStrain;

const float WEAK = ${WEAK};
const float STRONG = ${STRONG};

void main() {
  vec2 d = (vUV * uRes - uCentre) / uShadow;
  // A ringdown strains the picture, fading with distance: undone here exactly as the hole's own
  // shader undoes it, so the shadow and the sky round it ring together.
  float s = uStrain / (1.0 + dot(d, d) / 9.0);
  d = vec2(d.x / (1.0 + s), d.y / (1.0 - s));
  float x = length(d);
  // Inside the shadow nothing comes back. The edge is a pixel soft, as every edge here is.
  float inside = clamp((1.0 - x) / max(fwidth(x), 1e-4) + 0.5, 0.0, 1.0);
  float xo = max(x, 1.0001);
  // The Schwarzschild deflection, as fitted in deflection.ts.
  float a = -log(1.0 - 1.0 / xo) - WEAK / xo - STRONG / (xo * xo * xo);
  vec2 source = uCentre + d / xo * (xo - uK * a) * uShadow;
  vec4 sky = texture(uSky, source / uRes);
  finalColor = mix(sky, vec4(0.0, 0.0, 0.0, 1.0), inside * uDark);
}
`;

/**
 * Build the lens, or return null where it cannot be drawn well: without WebGL 2 there are no
 * mipmaps on a texture the size of the screen, and without them the inner images sparkle. Then
 * there is no lens and the sky is drawn as it always was.
 */
export function createLens(renderer: Renderer): Lens | null {
  if (renderer.type !== RendererType.WEBGL) return null;
  const context = (renderer as WebGLRenderer).context;
  if (context.webGLVersion !== 2 || !context.supports.nonPowOf2mipmaps || !context.supports.nonPowOf2wrapping) return null;

  const backdrop = new Container();
  let width = 1;
  let height = 1;

  const target = (): RenderTexture =>
    RenderTexture.create({
      width,
      height,
      resolution: renderer.resolution,
      autoGenerateMipmaps: true,
      addressMode: 'mirror-repeat',
      scaleMode: 'linear',
    });
  let texture = target();

  const geometry = new MeshGeometry({
    positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const group = new UniformGroup({
    uCentre: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
    uShadow: { value: 40, type: 'f32' },
    uRes: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uK: { value: 0, type: 'f32' },
    uDark: { value: 1, type: 'f32' },
    uStrain: { value: 0, type: 'f32' },
  });
  // Every frame's values land on `uniforms`, not on the structures: see `quadMesh`.
  const u = group.uniforms as Record<string, unknown>;
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'lens' }),
    resources: { lensUniforms: group, uSky: texture.source },
  });
  const view = new Mesh<MeshGeometry, Shader>({ geometry, shader });
  view.blendMode = 'normal';

  let dirty = true;
  let since = 0;

  function draw(): void {
    renderer.render({ container: backdrop, target: texture, clear: true, clearColor: [0, 0, 0, 0] });
    texture.source.updateMipmaps();
    dirty = false;
    since = 0;
  }

  return {
    view,
    backdrop,

    resize(w: number, h: number): void {
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      const previous = texture;
      texture = target();
      shader.resources.uSky = texture.source;
      previous.destroy(true);
      view.scale.set(width, height);
      const res = u.uRes as Float32Array;
      res[0] = width;
      res[1] = height;
      dirty = true;
    },

    invalidate(): void {
      dirty = true;
    },

    frame(f: LensFrame, busy: boolean, still: boolean, dt: number): void {
      const centre = u.uCentre as Float32Array;
      centre[0] = f.centreX;
      centre[1] = f.centreY;
      u.uShadow = Math.max(0.5, f.shadow);
      u.uK = f.strength;
      u.uDark = f.dark;
      u.uStrain = f.strain;
      since += dt;
      if (dirty || busy || (!still && since >= REFRESH)) draw();
    },

    destroy(): void {
      view.destroy();
      shader.destroy(true);
      geometry.destroy();
      texture.destroy(true);
      backdrop.destroy({ children: true });
    },
  };
}
