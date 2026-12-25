/**
 * Grass tufts of a painted chunk as compact geometry. Each tuft is four short strokes; each stroke
 * is a thin quad (butt ends) so a chunk's tufts become one mesh per colour group built from typed
 * arrays, instead of a Graphics path that keeps every command as a JS object. Pure, no Pixi.
 */
import { hash2 } from '../engine/rng';
import { Material } from './landscapeModel';

/** Stroke width of a tuft blade in world pixels. */
export const TUFT_WIDTH = 0.65;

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
];
/**
 * Ripe blades are drawn in the meadow's mesh, one draw for both: their colour is the meadow's times
 * this, done on the graphics card (grassWind.ts).
 */
export const RIPE = [158 / 152, 146 / 162, 84 / 70] as const;
export const TUFT_ALPHA = 0.66;

/** The ground whose mesh holds the tufts of `ground`. */
const meshOf = (ground: number) => (ground === TALL_GRASS ? Material.Grass : ground);

export interface TuftMesh {
  /** x, y pairs, 4 vertices per segment. */
  positions: Float32Array;
  /**
   * x, y, z and ripe per vertex, for the wind (grassWind.ts): where the tuft stands in the world, and how far
   * up the blade the vertex is, in px (less for a stiff one), and 1 for
   * a blade of tall grass, else 0.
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
): TuftMesh[] {
  const half = TUFT_WIDTH / 2;
  return TUFT_COLOURS.map(([ground, base]) => {
    let tufts = 0;
    for (let i = 0; i + 3 < grass.length; i += 4) if (meshOf(grass[i + 3]) === ground) tufts++;
    const segments = tufts * TUFT_BLADES.length;
    const positions = new Float32Array(segments * 8);
    const sway = new Float32Array(segments * 16);
    const indices = new Uint32Array(segments * 6);
    let s = 0;
    for (let i = 0; i + 3 < grass.length; i += 4) {
      if (meshOf(grass[i + 3]) !== ground) continue;
      const ripe = grass[i + 3] === TALL_GRASS ? 1 : 0;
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
          up = length * share * (ripe ? 0.45 : 1);
        sway.set([wx, wy, 0, ripe, wx, wy, 0, ripe, wx, wy, up, ripe, wx, wy, up, ripe], s * 16);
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
