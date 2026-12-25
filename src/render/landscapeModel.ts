import { MAX_LEVEL, levelTarget } from '../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../world/tiles';

export type LandscapeMap = Pick<
  GameMap,
  'w' | 'h' | 'seed' | 'originX' | 'originY' | 'terrain' | 'biome' | 'climate' | 'generatedLevel'
> &
  Pick<Partial<GameMap>, 'waterSurface' | 'flowDir' | 'feature'> & {
    /**
     * The level of each tile, where the painter has them (the relief's tiles): a Forest tile above
     * level 0 is painted as grass. Without it every tile is painted as its terrain says.
     */
    levels?: Uint8Array;
    /** the middles of the desert's oases, handed to the painter (land/oases.ts) */
    oases?: readonly number[];
  };
/**
 * The cells of the packed surface sheet, by material index (names in tools/terrain-surfaces.mjs),
 * and after them those of the second, wild sheet (tools/wild-surfaces.mjs), from `FIRST_WILD` on.
 */
export const Material = {
  Grass: 0,
  Forest: 1,
  Desert: 2,
  Taiga: 3,
  Swamp: 4,
  Water: 5,
  Sand: 6,
  Rock: 7,
  City: 8,
  Mountain: 9,
  River: 10,
  Bank: 11,
  Beach: 12,
  FallLit: 13,
  FallShade: 14,
  Snow: 15,
  HighRock: 16,
  Alpine: 17,
  Ice: 18,
  Moraine: 19,
  CliffLit: 20,
  CliffShade: 21,
  /** the red country's ground; it has no picture of its own and is made of the desert's (land/mesa.ts) */
  Mesa: 22,
} as const;
/** The first material of the wild sheet, and how many it holds. */
export const FIRST_WILD = Material.River;
export const WILD_CELLS = 12;
/**
 * The material each biome stands for, by biome id. Ids are appended and never renumbered
 * (src/sim/biomes.ts), so a biome added later needs its entry here: an id with none paints as
 * plains grass, never as the material that happens to share its number.
 */
export const BIOME_MATERIAL: readonly number[] = [
  Material.Grass, // 0 plains
  Material.Forest, // 1 forest
  Material.Desert, // 2 desert
  Material.Taiga, // 3 taiga
  Material.Swamp, // 4 swamp
  Material.Grass, // 5 ocean: the land in it is an island of plains grass
  Material.Water, // 6 lake
  Material.Water, // 7 river
  Material.Sand, // 8 beach
  Material.Rock, // 9 mountain
  Material.Mesa, // 10 mesa
];
/** The material of a biome id; plains grass for an id the table does not know. */
export function biomeMaterial(biome: number): number {
  return BIOME_MATERIAL[biome] ?? Material.Grass;
}
/**
 * The ground a biome lays under grass and hills, and between the stones of rock. Water and rock
 * are not ground, so a water or mountain biome (grass or hills there come only from the editor)
 * gives plains grass.
 */
export function groundMaterial(biome: number): number {
  const material = biomeMaterial(biome);
  return material === Material.Water || material === Material.Rock ? Material.Grass : material;
}
/**
 * The ground between the stones of the rock or mountain tile with index `tile` (`y * w + x`): its
 * climate's ground, whatever its biome. A map without a climate plane reads its biome, as before.
 */
export function stoneGroundAt(map: LandscapeMap, tile: number): number {
  return groundMaterial(climateAtIndex(map, tile));
}
/**
 * The ground between the stones of the tile with index `tile` as it is painted: the high meadow in
 * the mountains, else its climate's ground (`stoneGroundAt`). A stream through the mountains has a
 * climate but no height of its own, so its banks take the meadow of the mountain beside it: they
 * stood as bright lawns in the grey of the rock.
 */
export function stoneFill(map: LandscapeMap, tile: number): number {
  const { w, h, biome } = map;
  // the red country's massifs are of its own rock: no meadow lies on them
  if (climateAtIndex(map, tile) === Biome.Mesa) return Material.Mesa;
  if (biome[tile] === Biome.Mountain) return Material.Alpine;
  if (map.terrain[tile] === Terrain.Water) {
    const x = tile % w,
      y = (tile - x) / w;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++)
      for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++)
        if (biome[ny * w + nx] === Biome.Mountain) return Material.Alpine;
  }
  return stoneGroundAt(map, tile);
}
/**
 * The level where snow starts to show on the tile with index `tile`: the `snowLevel` of its
 * climate (src/data/biomes.json), read from `snowLevels` indexed by biome id. The painter runs
 * in a worker that cannot read the content tables, so the table travels with the map.
 */
export function snowLineAt(map: LandscapeMap, snowLevels: readonly number[], tile: number): number {
  return snowLevels[climateAtIndex(map, tile)] ?? snowLevels[0];
}
export const MATERIAL_COLORS = [
  [110, 125, 69],
  [88, 106, 60],
  [185, 158, 102],
  [106, 126, 103],
  [95, 112, 77],
  [65, 111, 116],
  [185, 161, 111],
  [127, 130, 118],
  [150, 140, 122],
  [127, 130, 118],
  [70, 122, 128],
  [120, 108, 88],
  [192, 170, 124],
  [190, 196, 192],
  [170, 178, 178],
  [214, 219, 223],
  [132, 134, 124],
  [116, 124, 96],
  [196, 208, 214],
  [120, 114, 104],
  [170, 186, 196],
  [150, 166, 178],
  [204, 122, 76],
] as const;
const clamp = (n: number, hi: number) => Math.max(0, Math.min(hi, n));
const smooth = (n: number) => n * n * (3 - 2 * n);
function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
export function landscapeNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = smooth(x - ix),
    fy = smooth(y - iy);
  const a = hash(ix, iy, seed),
    b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed),
    d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}
export function materialAt(map: LandscapeMap, x: number, y: number) {
  const k = clamp(Math.round(y), map.h - 1) * map.w + clamp(Math.round(x), map.w - 1);
  const t = map.terrain[k],
    own = biomeMaterial(map.biome[k]);
  if (t === Terrain.Water) return Material.Water;
  if (t === Terrain.Sand) {
    if (map.biome[k] === Biome.Beach) return Material.Beach;
    return own === Material.Desert || own === Material.Mesa ? own : Material.Sand;
  }
  if (t === Terrain.Ice) return Material.Moraine;
  if (t === Terrain.Rock || t === Terrain.Mountain) return Material.Rock;
  if (t === Terrain.Forest) {
    if (own === Material.Swamp || own === Material.Taiga) return own;
    // In a forest country the floor climbs with the wood; elsewhere trees on raised ground stand on grass.
    return map.levels?.[k] && own !== Material.Forest ? Material.Grass : Material.Forest;
  }
  return groundMaterial(map.biome[k]);
}

/** Visual relief only: generation, terrain membership, costs and saves stay unchanged. */
export function landscapeHeights(map: LandscapeMap, flat: ReadonlySet<number>): Float32Array {
  const heights = new Float32Array(map.w * map.h);
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      const k = y * map.w + x;
      if (flat.has(k) || !levelTarget(map, k)) continue;
      let mass = 0,
        weight = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const xx = clamp(x + dx, map.w - 1),
            yy = clamp(y + dy, map.h - 1);
          const level = levelTarget(map, yy * map.w + xx),
            w = (3 - Math.abs(dx)) * (3 - Math.abs(dy));
          mass += (level >= MAX_LEVEL ? 54 : level * 15.5) * w;
          weight += w;
        }
      heights[k] = mass / weight;
    }
  // Bound slopes even beside a freshly excavated railway. This keeps the surface
  // single-valued in isometric projection, and prevents overlapping chunk edges.
  for (let pass = 0; pass < 8; pass++)
    for (let j = 0; j < heights.length; j++) {
      const k = pass % 2 ? heights.length - 1 - j : j,
        x = k % map.w;
      let h = heights[k];
      if (x) h = Math.min(h, heights[k - 1] + 9);
      if (x < map.w - 1) h = Math.min(h, heights[k + 1] + 9);
      if (k >= map.w) h = Math.min(h, heights[k - map.w] + 9);
      if (k + map.w < heights.length) h = Math.min(h, heights[k + map.w] + 9);
      heights[k] = h;
    }
  return heights;
}
export function heightAt(map: LandscapeMap, heights: Float32Array, x: number, y: number) {
  x = clamp(x, map.w - 1);
  y = clamp(y, map.h - 1);
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const nx = Math.min(ix + 1, map.w - 1),
    ny = Math.min(iy + 1, map.h - 1);
  const a = heights[iy * map.w + ix],
    b = heights[iy * map.w + nx];
  const c = heights[ny * map.w + ix],
    d = heights[ny * map.w + nx];
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}

/** World-coordinate sampling: no texture restarts, mirroring or tile-sized motifs. */
export function landscapeColor(map: LandscapeMap, x: number, y: number, tint = 0xffffff): number[] {
  const wx = x + map.originX,
    wy = y + map.originY,
    seed = map.seed;
  // Coherent edge displacement, plus smaller broken tufts. Never move an edge
  // farther than .22 tile: the central buildable area still reads correctly.
  const warpX = (landscapeNoise(wx * 2.3, wy * 2.3, seed + 5) - 0.5) * 0.35;
  const warpY = (landscapeNoise(wx * 2.3, wy * 2.3, seed + 19) - 0.5) * 0.35;
  const u = x + warpX,
    v = y + warpY,
    ix = Math.floor(u),
    iy = Math.floor(v);
  const blend = (f: number) => smooth(clamp((f - 0.34) / 0.32, 1));
  const fx = blend(u - ix),
    fy = blend(v - iy);
  const a = MATERIAL_COLORS[materialAt(map, ix, iy)],
    b = MATERIAL_COLORS[materialAt(map, ix + 1, iy)];
  const c = MATERIAL_COLORS[materialAt(map, ix, iy + 1)],
    d = MATERIAL_COLORS[materialAt(map, ix + 1, iy + 1)];
  const waterWeight =
    (a === MATERIAL_COLORS[5] ? (1 - fx) * (1 - fy) : 0) +
    (b === MATERIAL_COLORS[5] ? fx * (1 - fy) : 0) +
    (c === MATERIAL_COLORS[5] ? (1 - fx) * fy : 0) +
    (d === MATERIAL_COLORS[5] ? fx * fy : 0);
  const broad = landscapeNoise(wx * 0.31, wy * 0.31, seed) - 0.5;
  const clumps = landscapeNoise(wx * 7.7, wy * 7.7, seed + 71) - 0.5;
  const grain = hash(Math.floor(wx * 33), Math.floor(wy * 33), seed + 331) - 0.5;
  const water = materialAt(map, x, y) === 5;
  const texture =
    broad * 15 + Math.round(clumps * 4) * (water ? 1.5 : 2.4) + grain * (water ? 2 : 5);
  return a.map(
    (n, i) =>
      (n + (b[i] - n) * fx + (c[i] - n + (n - b[i] - c[i] + d[i]) * fx) * fy + texture) *
      (waterWeight + ((1 - waterWeight) * ((tint >> (16 - i * 8)) & 255)) / 255),
  );
}
