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
import { onLand, parcelAt } from './meadows';
import { coatOf } from '../seasonCoat';
import { CAST_FOOT } from './shade';

export interface UnderTone {
  /** the grass in the shade, and how much of it covers */
  pool: number;
  cover: number;
  /** the blades round a foot */
  blades: number;
  /** it falls to the lower right as one long shade, as that of the beasts does (tools/land-sprites.mjs) */
  cast?: true;
}
export type UnderBook = Readonly<Record<Season, UnderTone>>;

/** The green biomes that have it, by the tile's climate. */
export const UNDER: Readonly<Partial<Record<number, UnderBook>>> = {
  [Biome.Plains]: {
    spring: { pool: 0x4a6a30, cover: 0.8, blades: 0x93b04a, cast: true },
    summer: { pool: 0x48642e, cover: 0.8, blades: 0x96a548, cast: true },
    autumn: { pool: 0x5a5a2c, cover: 0.76, blades: 0xb09a4c, cast: true },
    winter: { pool: 0x8c9cb8, cover: 0.46, blades: 0xb7a676, cast: true },
  },
  // a wood's shade is cool, and what grows over a foot there is dark
  [Biome.Forest]: {
    spring: { pool: 0x3f5230, cover: 0.66, blades: 0x627238 },
    summer: { pool: 0x3c4a2c, cover: 0.68, blades: 0x5a6432 },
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
  // of the wood
  // an old oak's roots lie in its own leaves, and no grass comes up there
  { of: /^land_forest\/oak_old/, pool: 1.12, blades: 0 },
  { of: /^land_forest\/(oak_|beech_)/, pool: 1.12, blades: 0.52 },
  { of: /^land_forest\/(birch_|maple_)/, pool: 1.15, blades: 0.44 },
  { of: /^land_forest\/shrub_/, pool: 1.3, blades: 0, skirt: true },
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
  UNCUT = 46;

/** A tree narrower than this, world px, is a young one: thin in its crown, and so is its shade. */
const YOUNG = 36;
/** Bushes: their own leaves come down to the ground, and a tone's `cast` lies close under them. */
const BUSH = /shrub_|bush|rose|broom|raspberry|thornbush|willow/;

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
  /** a pool of shade, which the ground's painter lays down (shade.ts): half its width and height, world px; the height below 0 is the shade of a trunk and a crown */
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
    // what is gone with the summer leaves no shade behind
    gone = (season === 'autumn' || season === 'winter') && coatOf(key) === 'summer',
    foot = tone && !gone && ROOTED.find((f) => f.of.test(key));
  if (!tone || !foot) return [];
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
  // in the heart of a wood no foot is seen, but the leaves its trees shed are
  const leaves: UnderPiece[] =
    season === 'autumn' && TREE.test(key)
      ? [
          {
            ...{ key: 'land_under/pool_0', dx: 0, dy: 0, sx: 1, sy: 1, tint: 0, alpha: 0 },
            ...{ flat: true, pool: [width * 0.56, width * 0.3] },
          },
        ]
      : [];
  if (wood >= 8) return leaves;
  const wx = Math.round((x + map.originX) * 16),
    wy = Math.round((y + map.originY) * 16),
    roll = (k: number) => hash2(wx + k, wy - k * 3, map.seed + 5601),
    out: UnderPiece[] = [];
  onLand(map);
  // a tree in a meadow under the scythe keeps the grass at its foot; nobody mows in a wood
  const tree = TREE.test(key),
    young = tree && !tone.cast && width < YOUNG ? 0.55 + 0.45 * (width / YOUNG) ** 2 : 1,
    ring =
      tree &&
      map.terrain[i] !== Terrain.Forest &&
      !!parcelAt(map.seed, x + map.originX, y + map.originY, -0.4);
  if (even && foot.pool) {
    const k = (Math.min(92, width * foot.pool * young) / POOL) * (0.94 + 0.14 * roll(1)),
      one = {
        key: `land_under/pool_${Math.floor(roll(2) * 3)}`,
        sx: roll(3) < 0.5 ? -k : k,
        sy: k,
        tint: tone.pool,
        alpha: tone.cover * young,
        flat: true,
      };
    // of a tree it begins at the foot of the trunk; a bush's own leaves come down to the ground
    const wide = foot.skirt ? 0.5 : 0.48,
      high = width * 0.19 + 2;
    out.push(
      tone.cast
        ? {
            ...one,
            dx: width * (foot.skirt ? 0.22 : wide - 0.04),
            dy: high * -CAST_FOOT[1],
            pool: [width * wide, -high],
          }
        : {
            ...one,
            dx: width * (foot.skirt ? 0.12 : 0.2),
            dy: width * (foot.skirt ? 0.02 : 0.05),
            pool: [k * POOL * 0.5, k * POOL * 0.29],
          },
    );
  }
  // nor has one on a bank any shade there
  else out.push(...leaves);
  if (ring) {
    const k = (Math.max(26, width * 0.62) / UNCUT) * (0.92 + 0.16 * roll(4));
    out.push({
      ...{ key: 'land_under/uncut', dx: 0, dy: -1, tint: 0xffffff, alpha: 1, flat: true },
      ...{ sx: roll(5) < 0.5 ? -k : k, sy: k },
    });
  }
  // a foot with a wood standing right before it is behind crowns: no blades there
  const wooded = (dx: number, dy: number) =>
      tx + dx < map.w &&
      ty + dy < map.h &&
      map.terrain[(ty + dy) * map.w + tx + dx] === Terrain.Forest,
    covered = wooded(1, 1) && (wooded(1, 0) || wooded(0, 1));
  // (blades before a bush were a pale skirt round it)
  if (foot.blades && !covered && !(tone.cast && BUSH.test(key))) {
    const [name, wide] = foot.skirt ? ['skirt', SKIRT] : ['collar', COLLAR],
      k = (width * foot.blades * young) / wide,
      // small ones are not flattened to a line
      high = Math.max(0.5, Math.min(0.85, k));
    out.push({
      key: `land_under/${name}_${Math.floor(roll(6) * 2)}`,
      dx: 0,
      dy: 4 - 7 * high,
      sx: roll(7) < 0.5 ? -k : k,
      sy: high,
      tint: tone.blades,
      // (the dark between its blades is a disc under a stem as thin as a young tree's)
      alpha: young < 1 ? 0.25 + 0.55 * young : 1,
      flat: false,
    });
  }
  return out;
}
