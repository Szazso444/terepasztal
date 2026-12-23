/**
 * Grass tufts of a painted chunk as compact geometry. Each tuft is four short strokes; each stroke
 * is a thin quad (butt ends) so a chunk's tufts become one mesh per colour group built from typed
 * arrays, instead of a Graphics path that keeps every command as a JS object. Pure, no Pixi.
 */

/** Stroke width of a tuft blade in world pixels. */
export const TUFT_WIDTH = 0.65;

/** The four blades of a tuft: [x0, x1, tip height as a share of the tuft length]. Start at y = 0. */
export const TUFT_BLADES: readonly (readonly [number, number, number, number])[] = [
  [-1.2, -1.5, 0.65, 0],
  [-0.35, -0.45, 1, 0],
  [0.45, 0.7, 0.82, 0],
  [1.1, 1.65, 0.5, 0],
];

const BASE_COLOURS = [
  [172, 175, 84],
  [131, 145, 70],
] as const;
const GROUP_ALPHA = [0.68, 0.65] as const;

export interface TuftMesh {
  /** x, y pairs, 4 vertices per segment. */
  positions: Float32Array;
  /** Two triangles per segment. */
  indices: Uint32Array;
  /** 0xRRGGBB, the group's base colour times the chunk tint. */
  colour: number;
  alpha: number;
}

/** One mesh per colour group (0 and 1) from `[sx, sy, length, group]` quads. */
export function buildTuftMeshes(grass: ArrayLike<number>, tint: number): [TuftMesh, TuftMesh] {
  const counts = [0, 0];
  for (let i = 0; i + 3 < grass.length; i += 4) counts[grass[i + 3] === 1 ? 1 : 0]++;
  const out = [0, 1].map((group) => {
    const segments = counts[group] * TUFT_BLADES.length;
    let colour = 0;
    for (let j = 0; j < 3; j++)
      colour |=
        Math.round((BASE_COLOURS[group][j] * ((tint >> (16 - j * 8)) & 255)) / 255) << (16 - j * 8);
    return {
      positions: new Float32Array(segments * 8),
      indices: new Uint32Array(segments * 6),
      colour,
      alpha: GROUP_ALPHA[group],
    };
  });
  const fill = [0, 0];
  const half = TUFT_WIDTH / 2;
  for (let i = 0; i + 3 < grass.length; i += 4) {
    const group = grass[i + 3] === 1 ? 1 : 0;
    // The old path drew group 0 then group 1 and skipped anything else.
    if (grass[i + 3] !== group) continue;
    const sx = grass[i],
      sy = grass[i + 1],
      length = grass[i + 2];
    const mesh = out[group];
    for (const [bx0, bx1, share] of TUFT_BLADES) {
      const x0 = sx + bx0,
        y0 = sy,
        x1 = sx + bx1,
        y1 = sy - length * share;
      const dx = x1 - x0,
        dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      const nx = len > 0 ? (-dy / len) * half : 0,
        ny = len > 0 ? (dx / len) * half : 0;
      const s = fill[group]++;
      const p = s * 8,
        v = s * 4;
      mesh.positions.set(
        [x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny],
        p,
      );
      mesh.indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], s * 6);
    }
  }
  // Tufts with a group other than 0 or 1 were counted into 0; trim any unused tail.
  return out.map((m, g) =>
    fill[g] === m.indices.length / 6
      ? m
      : {
          ...m,
          positions: m.positions.slice(0, fill[g] * 8),
          indices: m.indices.slice(0, fill[g] * 6),
        },
  ) as [TuftMesh, TuftMesh];
}
