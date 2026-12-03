/**
 * How far back the view stands, as the body grows.
 *
 * The body is drawn at much the same size from the Red Dwarf to the Blue Supergiant, on
 * purpose: drawn to scale a red dwarf would be a dot. But at the same size and with the same
 * rocks falling into it, a supergiant was only a bigger, bluer ball. So the view pulls back
 * instead. The body keeps its size on screen and everything round it is seen from further
 * away: what falls in is smaller and slower, the field it falls from is wider, its planets
 * are specks beside it, and the cloud it condensed from shrinks to a shape behind it.
 *
 * It follows mass, not stages, so it never jumps: it creeps back through a long stage as the
 * mass climbs, slowly enough that you notice only by looking away and back. Through the
 * rocky stages it barely moves; most of it is across the stars, where it is needed.
 */

/** Where the view stands at points on the ladder: stage index, and how close it is (1 nearest). */
const ANCHORS: Array<[number, number]> = [
  [0, 1],
  [6, 0.93],
  [9, 0.8],
  [15, 0.45],
];

export interface Camera {
  /** 1 as near as it gets; smaller is further back. Scales what is round the body, not the body. */
  zoom: number;
  /** How large the cloud behind the field is drawn, against its size at the start of a run. */
  cloud: number;
}

/**
 * The view at a point on the ladder: the stage's index plus how far it is towards the next,
 * in orders of magnitude, as `stageProgress` gives it.
 */
export function cameraAt(ladder: number): Camera {
  const at = Math.max(0, Math.min(ANCHORS[ANCHORS.length - 1]?.[0] ?? 0, Number.isFinite(ladder) ? ladder : 0));
  let zoom = 1;
  for (let i = 1; i < ANCHORS.length; i++) {
    const [x0, z0] = ANCHORS[i - 1] as [number, number];
    const [x1, z1] = ANCHORS[i] as [number, number];
    if (at <= x1) {
      // Even in its logarithm, so each stage is the same kind of step back.
      const t = (at - x0) / (x1 - x0);
      zoom = Math.exp(Math.log(z0) + (Math.log(z1) - Math.log(z0)) * t);
      break;
    }
  }
  // From inside the cloud at the start, to a shape behind the star at the top.
  return { zoom, cloud: 1.15 * Math.pow(zoom, 1.2) };
}
