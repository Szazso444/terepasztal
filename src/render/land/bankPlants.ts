/**
 * Shrubs and tall plants along the banks: a few at the foot, more on the crest of a bank that falls away
 * from the camera, whose line is all that is seen of it. They stand in stretches with bare turf
 * between, so that no bank runs on as a ruled line. Which ones goes by the land; the season comes over
 * them as over any plant (seasonCoat.ts). Picture only, a function of seed, position and levels.
 */
import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import { surfaceNoise } from '../terrainMaterials';
import { strayAt } from './bank';
import { bankKindAt } from './bankKinds';
import { wetAt } from './taiga';

/** The plants of a land's banks, the commonest first. */
const PLANTS: Readonly<Record<number, readonly string[]>> = {
  [Biome.Plains]: [
    'banks/grass_tall',
    'banks/thornbush',
    'props/bush_2',
    'banks/ferns',
    'banks/shrub_white',
  ],
  [Biome.Forest]: [
    'land_forest/bracken',
    'banks/ferns',
    'land_forest/shrub_bramble',
    'land_forest/bracken_b',
    'land_forest/shrub_hazel_b',
  ],
  [Biome.Taiga]: ['land_taiga/birch_dwarf', 'banks/juniper', 'banks/heather', 'banks/grass_tall'],
  [Biome.Swamp]: ['land_swamp/sedge', 'land_swamp/sedge_small', 'land_swamp/cattail'],
};
/**
 * What lies in groups on the edge above a soft bank (land/bank.ts), of uneven width: between them only
 * the broad shade tells the level.
 */
const EDGE = [
  'land_taiga/heather_low',
  'land_taiga/lichen',
  'land_taiga/heather_low',
  'land_taiga/birch_dwarf',
  'banks/heather',
  'land_taiga/boulders_sunk',
  'land_taiga/heather_low',
];
const stray: [number, number] = [0, 0];
/** Those of the high country. */
const HIGH = ['land_stone/dwarf_pine', 'land_stone/pale_grass', 'land_stone/alpine_rose'];
/** The level from which it is high, and from which nothing of the kind grows. */
const FROM = 4,
  TILL = 11;
const TURF: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
]);

/** What grows on tile (x, y) along the banks at its sides. */
export function bankPlants(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [],
    i = y * map.w + x;
  if (!TURF.has(map.terrain[i]) || map.biome[i] === Biome.Beach) return out;
  const level = levelAt(map, x, y),
    list = PLANTS[climateAtIndex(map, i)] && level >= FROM ? HIGH : PLANTS[climateAtIndex(map, i)];
  if (!list || level >= TILL) return out;
  const wx = x + map.originX,
    wy = y + map.originY,
    thick = surfaceNoise(wx / 2.3 + 7, wy / 2.3 - 3, map.seed + 5441) - 0.44;
  const soft = bankKindAt(map, i, map.generatedLevel) === 'soft';
  if (soft)
    for (const [k, [dx, dy]] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].entries()) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
      if (levelAt(map, nx, ny) >= level || !TURF.has(map.terrain[ny * map.w + nx])) continue;
      const roll = (n: number) => hash2(wx * 5 + k + n * 11, wy * 5 - k - n * 17, map.seed + 5449),
        group = surfaceNoise(wx / 1.9 - 13, wy / 1.9 + 5, map.seed + 5451) - 0.48;
      for (let n = 0; n < 4; n++) {
        if (roll(n) > group * 3.6) continue;
        const t = (n - 1.5) * 0.25 + (roll(4 + n) - 0.5) * 0.2,
          // on the line itself, a little to its upper side, wherever the line has strayed to
          o = 0.34 + 0.14 * roll(8 + n);
        strayAt(wx + dx * 0.5 + (dx ? 0 : t), wy + dy * 0.5 + (dy ? 0 : t), 0, stray, 1);
        // but on its own tile, which it gives up where something is built
        const own = (v: number) => Math.max(-0.48, Math.min(0.48, v)),
          px = x + own(dx * o + (dx ? -stray[0] : t)),
          py = y + own(dy * o + (dy ? -stray[1] : t));
        // nothing stands in a pool of the bog
        if (wetAt(px + map.originX, py + map.originY)) continue;
        out.push({
          id: EDGE[Math.floor(roll(12 + n) * EDGE.length)],
          x: px,
          y: py,
          foam: false,
          scale: 0.45 + 0.55 * roll(16 + n),
          // two of three lie under the snow in winter
          ...(roll(24 + n) < 0.67 && { buried: true as const }),
          ...(roll(20 + n) < 0.5 && { flip: true }),
        });
      }
    }
  if (thick <= 0) return out;
  // the sides of the tile: [step in x, step in y, whether what is seen there is the foot of the bank]
  for (const [k, [dx, dy, foot]] of SIDES.entries()) {
    const nx = x + dx,
      ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
    if (!TURF.has(map.terrain[ny * map.w + nx])) continue;
    // at a foot the other tile is the higher, on a far crest the lower
    const rise = levelAt(map, nx, ny) - level;
    if (foot ? rise <= 0 : rise >= 0) continue;
    const roll = (n: number) => hash2(wx * 4 + k + n * 13, wy * 4 - k - n * 7, map.seed + 5443);
    for (let n = 0; n < 2; n++) {
      // high up every tile is a bank: few of them have any
      if (roll(n) > thick * (list === HIGH ? 0.8 : foot ? 3 : 4)) continue;
      const t = (n - 0.5) * 0.5 + (roll(2 + n) - 0.5) * 0.5,
        o = foot ? 0.1 + 0.14 * roll(4 + n) : 0.2 + 0.14 * roll(4 + n);
      const id = list[Math.floor(roll(6 + n) ** 1.5 * list.length)],
        scale = 0.65 + 0.4 * roll(8 + n),
        buried = soft && roll(12 + n) < 0.67,
        px = x + dx * o + (dx ? 0 : t),
        py = y + dy * o + (dy ? 0 : t),
        // nothing stands in a pool of the bog
        wet = (a: number, b: number) => soft && wetAt(a + map.originX, b + map.originY),
        within = (v: number, of: number) => Math.max(of - 0.48, Math.min(of + 0.48, v));
      // none stands alone: smaller ones of its kind grow about it
      for (let q = 0; q < 1 + Math.floor(2.4 * roll(14 + n)); q++) {
        const turn = 6.283 * roll(16 + n + q * 2),
          far = q ? 0.17 + 0.1 * roll(22 + n + q * 2) : 0;
        const ax = q ? within(px + Math.cos(turn) * far, x) : px,
          ay = q ? within(py + Math.sin(turn) * far, y) : py;
        if (wet(ax, ay)) continue;
        out.push({
          id,
          x: ax,
          y: ay,
          foam: false,
          scale: q ? scale * (0.45 + 0.3 * roll(28 + n + q * 2)) : scale,
          ...(buried && { buried: true as const }),
          ...(roll(10 + n) < 0.5 !== (q === 1) && { flip: true }),
        });
      }
    }
  }
  return out;
}
const SIDES: readonly (readonly [number, number, boolean])[] = [
  [-1, 0, true],
  [0, -1, true],
  [-1, 0, false],
  [0, -1, false],
];
