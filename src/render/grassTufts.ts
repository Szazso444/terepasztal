/**
 * Grass tufts of a painted chunk as compact geometry. Each tuft is four short strokes; each stroke
 * is a thin quad (butt ends) so a chunk's tufts become one mesh per colour group built from typed
 * arrays, instead of a Graphics path that keeps every command as a JS object. Pure, no Pixi.
 */
import { hash2 } from '../engine/rng';
import { Material } from './landscapeModel';

/** How wide a blade is seen, world px. */
export const TUFT_LINE = 0.65;
/** How wide its quad is: the rim over the line itself is for its soft edge (grassWind.ts). */
export const TUFT_WIDTH = 1.7;

/** The four blades of a tuft: [x0, x1, tip height as a share of the tuft length]. Start at y = 0. */
export const TUFT_BLADES: readonly (readonly [number, number, number, number])[] = [
  [-1.2, -1.5, 0.65, 0],
  [-0.35, -0.45, 1, 0],
  [0.45, 0.7, 0.82, 0],
  [1.1, 1.65, 0.5, 0],
];

/** The ground of the blades in tall grass gone to seed (land/plains.ts), beside the `Material`s: ripe. */
export const TALL_GRASS = 100;
/** Blades longer than this against a meadow's are those of tall grass. */
export const TALL_FROM = 2;
/** The same for deep green grass, on which the meadow's yellow blades looked like scratches. */
export const LUSH_GRASS = 101;
export const LUSH_FROM = 1.15;

/**
 * The colour of the tufts on each ground (`Material`): a lighter tone of that ground. On the cool
 * ground of the north the meadow's yellow strokes looked like marks laid over the map.
 */
export const TUFT_COLOURS: readonly (readonly [number, readonly [number, number, number]])[] = [
  [Material.Grass, [152, 162, 70]],
  [Material.Forest, [131, 145, 70]],
  [Material.Taiga, [139, 157, 116]],
  [Material.Swamp, [128, 144, 88]],
  [Material.Rock, [150, 156, 112]],
  [TALL_GRASS, [158, 146, 84]],
  [LUSH_GRASS, [106, 134, 58]],
];
export const TUFT_ALPHA = 0.66;

export interface TuftMesh {
  /** x, y pairs, 4 vertices per segment. */
  positions: Float32Array;
  /**
   * x, y, z per vertex, for the wind (grassWind.ts): where the tuft stands in the world, and how far
   * up the blade the vertex is, in px (less for a stiff one).
   */
  sway: Float32Array;
  /** Two triangles per segment. */
  indices: Uint32Array;
  /** 0xRRGGBB, the ground's tuft colour times the chunk tint. */
  colour: number;
  alpha: number;
}

/**
 * One mesh per ground of `TUFT_COLOURS`, in its order, from `[sx, sy, length, ground]` quads. The
 * picture they lie on has its corner at (left, top) in the world.
 */
export function buildTuftMeshes(
  grass: ArrayLike<number>,
  tint: number,
  left = 0,
  top = 0,
  width = TUFT_WIDTH,
): TuftMesh[] {
  const half = width / 2;
  return TUFT_COLOURS.map(([ground, base]) => {
    let tufts = 0;
    for (let i = 0; i + 3 < grass.length; i += 4) if (grass[i + 3] === ground) tufts++;
    const segments = tufts * TUFT_BLADES.length;
    const positions = new Float32Array(segments * 8);
    const sway = new Float32Array(segments * 12);
    const indices = new Uint32Array(segments * 6);
    let s = 0;
    for (let i = 0; i + 3 < grass.length; i += 4) {
      if (grass[i + 3] !== ground) continue;
      const sx = grass[i],
        sy = grass[i + 1],
        length = grass[i + 2],
        // no two tufts alike: turned about, leaning, one blade or another short
        own = hash2(Math.round((sx + left) * 4), Math.round((sy + top) * 4), 4703),
        turn = own < 0.5 ? -1 : 1,
        lean = ((own * 7) % 1) - 0.4,
        wide = 0.7 + 0.8 * ((own * 13) % 1);
      let blade = 0;
      for (const [bx0, bx1, full] of TUFT_BLADES) {
        const share = full * (0.35 + 0.65 * ((own * 29 + 0.37 * blade++) % 1)),
          x0 = sx + bx0 * turn * wide,
          y0 = sy,
          x1 = sx + bx1 * turn * wide + lean * length * share,
          y1 = sy - length * share;
        const dx = x1 - x0,
          dy = y1 - y0;
        const len = Math.hypot(dx, dy);
        const nx = len > 0 ? (-dy / len) * half : 0,
          ny = len > 0 ? (dx / len) * half : 0;
        const v = s * 4;
        positions.set(
          [x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny],
          s * 8,
        );
        const wx = sx + left,
          wy = sy + top,
          // a tall blade is stiff at its foot: its tip goes no further than half of its height would
          up = length * share * (ground === TALL_GRASS ? 0.45 : 1);
        sway.set([wx, wy, 0, wx, wy, 0, wx, wy, up, wx, wy, up], s * 12);
        indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], s * 6);
        s++;
      }
    }
    let colour = 0;
    for (let j = 0; j < 3; j++)
      colour |= Math.round((base[j] * ((tint >> (16 - j * 8)) & 255)) / 255) << (16 - j * 8);
    return { positions, sway, indices, colour, alpha: TUFT_ALPHA };
  });
}

/** All of a chunk's tufts as one mesh: a draw for each chunk and not for each colour in it. */
export interface TuftField {
  positions: Float32Array;
  sway: Float32Array;
  /** r, g, b and 255 per vertex */
  colours: Uint8Array;
  indices: Uint32Array;
  alpha: number;
}
/** `meshes` joined into one, each vertex in its mesh's colour; null where there is no tuft. */
export function joinTufts(meshes: readonly TuftMesh[]): TuftField | null {
  const vertices = meshes.reduce((n, m) => n + m.positions.length / 2, 0);
  if (!vertices) return null;
  const out: TuftField = {
    positions: new Float32Array(vertices * 2),
    sway: new Float32Array(vertices * 3),
    colours: new Uint8Array(vertices * 4),
    indices: new Uint32Array(meshes.reduce((n, m) => n + m.indices.length, 0)),
    alpha: TUFT_ALPHA,
  };
  let v = 0,
    k = 0;
  for (const m of meshes) {
    out.positions.set(m.positions, v * 2);
    out.sway.set(m.sway, v * 3);
    for (const i of m.indices) out.indices[k++] = i + v;
    const rgb = [m.colour >> 16, (m.colour >> 8) & 255, m.colour & 255, 255];
    for (const end = v + m.positions.length / 2; v < end; v++) out.colours.set(rgb, v * 4);
  }
  return out;
}
