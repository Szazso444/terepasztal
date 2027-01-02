/**
 * What ties a tree, a bush, a hedge or a stone to the ground it grows out of: a wide pool of shade in
 * the grass to its lower right, and longer blades that stand over its foot. One set of pictures in
 * greys (`land_under`, scratchpad/land/under.py) serves every green biome, each in its own tones.
 *
 * To turn it on for a biome, give it an entry in `UNDER`: from then on the map's own trees and bushes
 * there have it (worldRenderer.ts), and so has every piece of its places and drifts whose picture
 * `ROOTED` knows (riverBankView.ts). Nothing of it is cast on a bank, on water or on sand.
 */
import { hash2 } from '../../engine/rng';
import type { Season } from '../../sim/weather';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import { coatOf } from '../seasonCoat';
import { parcelAt } from './meadows';

export interface UnderTone {
  /** the grass in the shade, and how much of it covers */
  pool: number;
  cover: number;
  /** the blades round a foot */
  blades: number;
  /** snow lies blown up against every foot, in the place of the blades */
  drifted?: true;
  /** the share of the feet that have none, 0 when left out: snow or moss lies up to the trunk */
  bare?: number;
}
export type UnderBook = Readonly<Record<Season, UnderTone>>;

/** The green biomes that have it, by the tile's climate. */
export const UNDER: Readonly<Partial<Record<number, UnderBook>>> = {
  [Biome.Plains]: {
    spring: { pool: 0x587a36, cover: 0.54, blades: 0x93b04a },
    summer: { pool: 0x567434, cover: 0.54, blades: 0x96a548 },
    autumn: { pool: 0x6a6a32, cover: 0.5, blades: 0xb09a4c },
    winter: { pool: 0x93a2bc, cover: 0.34, blades: 0xb7a676 },
  },
  [Biome.Taiga]: {
    spring: { pool: 0x303c2c, cover: 0.58, blades: 0x7d7a50, bare: 0.4 },
    summer: { pool: 0x22332c, cover: 0.58, blades: 0x617a52, bare: 0.4 },
    autumn: { pool: 0x322f26, cover: 0.6, blades: 0x66643e, bare: 0.1 },
    winter: { pool: 0x7f97bd, cover: 0.4, blades: 0xa8a08c, drifted: true },
  },
  // a wood's shade is cool, and what grows over a foot there is dark
  [Biome.Forest]: {
    spring: { pool: 0x3f5230, cover: 0.66, blades: 0x7c9a46 },
    summer: { pool: 0x3c4a2c, cover: 0.68, blades: 0x748c40 },
    autumn: { pool: 0x4c4028, cover: 0.62, blades: 0xa08444 },
    winter: { pool: 0x7d8ca6, cover: 0.4, blades: 0xa89468 },
  },
};

/** How a picture stands: the widths of its pool and of its blades against its own, or 0 for none. */
interface Foot {
  of: RegExp;
  pool: number;
  /** a collar for a trunk, a skirt for what is as wide at its foot as above */
  blades: number;
  skirt?: true;
  /** how high its pool is against another's of that width, 1 when left out */
  low?: number;
  /** how strong it is, 1 when left out; a weak one lies right under the stems and not beside them */
  thin?: number;
}
const ROOTED: readonly Foot[] = [
  { of: /^props\/poplar/, pool: 1.5, blades: 0.95 },
  { of: /^props\/(birch|deadtree)/, pool: 1.05, blades: 0.4 },
  { of: /^props\/(pine|spruce|larch)/, pool: 1.1, blades: 0.45 },
  { of: /^props\/(oak|tree|beech|maple|apple)/, pool: 1.02, blades: 0.56 },
  { of: /^props\/bush/, pool: 1.45, blades: 0.95, skirt: true },
  // the seat round it has worn earth under it
  { of: /^land_plains\/lime/, pool: 1.05, blades: 0 },
  { of: /^land_plains\/tree_young/, pool: 1.1, blades: 0.45 },
  {
    of: /^(land_plains\/(rose|broom|willow)|banks\/(shrub_|raspberry|thornbush))/,
    pool: 1.35,
    blades: 1,
    skirt: true,
  },
  // (from the trunk on, and no disc beside it)
  { of: /^land_taiga\/(spruce|larch|scratched|deadtree)/, pool: 0.95, blades: 0.5, thin: 0.72 },
  { of: /^land_taiga\/(boulders|slab_)/, pool: 1.2, blades: 0.95, skirt: true },
  // what lies along the ground shades a narrow strip
  { of: /^land_taiga\/(root_plate|log_)/, pool: 0.95, blades: 0.9, skirt: true, low: 0.5 },
  {
    of: /^land_taiga\/(birch|bilberry|cloudberry|heather|lichen|hummock)/,
    pool: 1.1,
    thin: 0.6,
    blades: 0,
    skirt: true,
  },
  // of the wood
  { of: /^land_forest\/(oak_|beech_)/, pool: 1.12, blades: 0.52 },
  { of: /^land_forest\/(birch_|maple_)/, pool: 1.15, blades: 0.44 },
  { of: /^land_forest\/shrub_/, pool: 1.3, blades: 0.92, skirt: true },
  {
    of: /^land_forest\/(moss_stones|stump_moss|hollow_oak|log_ivy)/,
    pool: 1.2,
    blades: 0.85,
    skirt: true,
  },
  { of: /^land_forest\/(fallen_giant|kiln|hut|spring|woodcutter)/, pool: 1.12, blades: 0 },
  { of: /^land_forest\/(bracken|garlic)/, pool: 1.12, blades: 0 },
  { of: /^land_plains\/hedge/, pool: 1.05, blades: 0 },
  { of: /^dressing\/hay(stack|_rick)/, pool: 1.5, blades: 1, skirt: true },
  { of: /^dressing\/(shepherd_hut|beehives)/, pool: 1.2, blades: 0 },
  {
    of: /^(land_plains\/fieldstones|banks\/(boulder|cluster|pair|rock_|stones_flower))/,
    pool: 1.2,
    blades: 1,
    skirt: true,
  },
];
/** What else snow drifts against: the low plants every land has. */
const LOW: Foot = {
  of: /^(banks\/(heather|juniper|ferns|grass_tall|dwarf_pine|lupins)|props\/fern)/,
  pool: 0,
  blades: 0,
  skirt: true,
};
/** The grass a pool's colour was chosen on, by season: what of its light the shade leaves is worked out from it. */
const LIT: Readonly<Record<Season, readonly [number, number, number]>> = {
  spring: [122, 144, 58],
  summer: [130, 140, 58],
  autumn: [148, 138, 62],
  winter: [214, 220, 226],
};
/** What the shade `tone` leaves of red, green and blue. */
export const leftBy = (season: Season, tone: number) =>
  LIT[season].map((v, c) => Math.min(1, (0.86 * ((tone >> (16 - c * 8)) & 255)) / v));

/** Every picture of a tree the open land shows (fieldTrees.ts, woods.ts): one in a mown parcel keeps a ring of grass. */
export const TREE =
  /^(props\/(oak|tree|beech|maple|apple|poplar|birch)|land_forest\/(oak_|beech_|birch_|maple_))/;
/** Widths of the pictures, world px (assets/source/land-under/pieces.json). */
const POOL = 60,
  COLLAR = 40,
  SKIRT = 50,
  UNCUT = 46,
  DRIFT = 24;

/** One of its pictures: where from the foot it lies, world px, and how. */
export interface UnderPiece {
  key: string;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  tint: number;
  alpha: number;
  /** it lies on the ground; else it stands just before what it belongs to */
  flat: boolean;
  /** a pool of shade, which the ground's painter lays down (shade.ts): half its width and height, world px */
  pool?: readonly [number, number];
}

/**
 * What lies under the picture `key`, drawn `width` world px wide with its foot at map point (x, y);
 * nothing where the land does not have it.
 */
export function underOf(
  map: GameMap,
  season: Season,
  key: string,
  x: number,
  y: number,
  width: number,
): UnderPiece[] {
  const tx = Math.round(x),
    ty = Math.round(y);
  if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return [];
  const i = ty * map.w + tx,
    tone = UNDER[climateAtIndex(map, i)]?.[season],
    foot =
      tone && (ROOTED.find((f) => f.of.test(key)) ?? (tone.drifted && LOW.of.test(key) && LOW));
  // what winter has buried throws no shade on the snow
  if (!tone || !foot || (season === 'winter' && coatOf(key) === 'gone')) return [];
  let wood = 0,
    even = true;
  const level = levelAt(map, tx, ty);
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const nx = tx + dx,
        ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
      const t = map.terrain[ny * map.w + nx];
      if (t === Terrain.Forest) wood++;
      // the light comes from the left: the pool lies toward higher x
      if (dx < 0) continue;
      if (t !== Terrain.Grass && t !== Terrain.Forest && t !== Terrain.Hill) even = false;
      if (levelAt(map, nx, ny) !== level) even = false;
    }
  // in the heart of a wood no foot is seen
  if (wood >= 8) return [];
  const wx = Math.round((x + map.originX) * 16),
    wy = Math.round((y + map.originY) * 16),
    roll = (k: number) => hash2(wx + k, wy - k * 3, map.seed + 5601),
    out: UnderPiece[] = [];
  // a tree in a meadow under the scythe keeps the grass at its foot; nobody mows in a wood
  const tree = TREE.test(key),
    ring =
      tree &&
      map.terrain[i] !== Terrain.Forest &&
      !!parcelAt(map.seed, x + map.originX, y + map.originY, -0.4);
  if (even && foot.pool) {
    const k = (Math.min(92, width * foot.pool) / POOL) * (0.94 + 0.14 * roll(1));
    out.push({
      key: `land_under/pool_${Math.floor(roll(2) * 3)}`,
      dx: width * (foot.skirt ? (foot.thin ? 0.05 : 0.12) : foot.thin ? 0.14 : 0.2),
      dy: foot.thin ? -1 : width * (foot.skirt ? 0.02 : 0.05),
      sx: roll(3) < 0.5 ? -k : k,
      sy: k,
      tint: tone.pool,
      alpha: tone.cover * (foot.thin ?? 1),
      flat: true,
      pool: [k * POOL * 0.5, k * POOL * 0.29 * (foot.low ?? 1)],
    });
  }
  if (ring) {
    const k = (Math.max(26, width * 0.62) / UNCUT) * (0.92 + 0.16 * roll(4));
    out.push({
      ...{ key: 'land_under/uncut', dx: 0, dy: -1, tint: 0xffffff, alpha: 1, flat: true },
      ...{ sx: roll(5) < 0.5 ? -k : k, sy: k },
    });
  }
  if (tone.drifted) {
    // as wide as a bush, and round a trunk no wider than a trunk's own
    const k = (width * (foot.skirt ? 0.95 : 0.6)) / DRIFT;
    out.push({
      key: `land_taiga/drift_${Math.floor(roll(6) * 3)}`,
      dx: width * 0.04,
      dy: foot.skirt ? 3 : -1,
      sx: roll(7) < 0.5 ? -k : k,
      sy: Math.max(0.5, Math.min(1, k)),
      tint: 0xffffff,
      alpha: 1,
      flat: false,
    });
  } else if (foot.blades && roll(8) >= (tone.bare ?? 0)) {
    const [name, wide] = foot.skirt ? ['skirt', SKIRT] : ['collar', COLLAR],
      k = (width * foot.blades) / wide,
      // small ones are not flattened to a line
      high = Math.max(0.5, Math.min(0.85, k));
    out.push({
      key: `land_under/${name}_${Math.floor(roll(6) * 2)}`,
      dx: 0,
      dy: 4 - 7 * high,
      sx: roll(7) < 0.5 ? -k : k,
      sy: high,
      tint: tone.blades,
      alpha: 1,
      flat: false,
    });
  }
  return out;
}
