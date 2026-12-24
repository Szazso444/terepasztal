// What a chunk of land holds, from the map the game already has: how much of it is water, and
// which biomes the rest is. The buy box says it before the purchase and the toast after it.

import { biomeDef } from './biomes';
import { Terrain, type Biome, type GameMap } from '../world/tiles';

/** A rectangle of tiles. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChunkHolds {
  /** percent of the chunk's tiles that are water, 0 to 100 */
  water: number;
  /** the biomes of its dry land, the largest first, each with its percent of that land; only those over `MIN_SHARE` */
  land: { biome: Biome; share: number }[];
}

/** A biome under this percent of the dry land is not worth a word. */
export const MIN_SHARE = 15;
/** At most this many biomes are named. */
export const MAX_NAMED = 2;

export function chunkHolds(
  map: Pick<GameMap, 'w' | 'h' | 'terrain' | 'biome'>,
  rect: Rect,
): ChunkHolds {
  const count = new Map<number, number>();
  let tiles = 0;
  let water = 0;
  for (let y = Math.max(0, rect.y); y < Math.min(map.h, rect.y + rect.h); y++)
    for (let x = Math.max(0, rect.x); x < Math.min(map.w, rect.x + rect.w); x++) {
      tiles++;
      if (map.terrain[y * map.w + x] === Terrain.Water) {
        water++;
        continue;
      }
      const b = map.biome[y * map.w + x];
      count.set(b, (count.get(b) ?? 0) + 1);
    }
  const dry = tiles - water;
  const land = [...count]
    .map(([b, n]) => ({ biome: b as Biome, share: Math.round((n / dry) * 100) }))
    .filter((l) => l.share >= MIN_SHARE)
    .sort((a, b) => b.share - a.share)
    .slice(0, MAX_NAMED);
  // 100 is said only of a chunk with no dry tile at all
  const percent = tiles ? Math.round((water / tiles) * 100) : 0;
  return { water: dry ? Math.min(99, percent) : percent, land };
}

/** The names of the biomes of a chunk's land, in the language on screen; empty for a chunk with no dry land. */
export function holdsNames(h: ChunkHolds): string[] {
  return h.land.map((l) => biomeDef(l.biome).name.toLowerCase());
}
