/**
 * Where the desert has an oasis: a tile with level dry sand all round it, and the luckiest of all
 * such tiles for `APART` tiles about. The ground (ground.ts) paints its water and its green, and
 * places.ts sets its palms and its well there. Read off the map alone, so both agree, and off what
 * is known of it: near the map's edge there is none, so one never moves when the map grows.
 */
import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { desertAt, newSpot } from './desertLand';

const spot = newSpot();

/** No two oases are nearer than this, tiles; the land round one that has to be dry; and level. */
const APART = 8,
  ROUND = 3,
  LEVEL = 2;

/** The draw above which the generator sets a tree on the desert's open ground (world/mapgen.ts). */
const TREES = 0.965;

interface Known {
  /** the land as it was made: what the player digs moves no oasis */
  land: Parameters<typeof levelAt>[0];
  fits: Map<number, boolean>;
}
const desert = (map: LandscapeMap, i: number) => climateAtIndex(map, i) === Biome.Desert;

function fitsAt(map: LandscapeMap, k: Known, x: number, y: number) {
  const i = y * map.w + x;
  let fits = k.fits.get(i);
  if (fits !== undefined) return fits;
  // it lies between the dunes, not among them
  fits = desert(map, i) && desertAt(x + map.originX, y + map.originY, 9, spot).dunes < 0.5;
  if (fits) {
    const level = levelAt(k.land, x, y);
    for (let dy = -ROUND; dy <= ROUND && fits; dy++)
      for (let dx = -ROUND; dx <= ROUND && fits; dx++) {
        const j = (y + dy) * map.w + x + dx,
          t = map.terrain[j] as Terrain;
        fits =
          desert(map, j) &&
          (t === Terrain.Sand || t === Terrain.Grass || t === Terrain.Hill) &&
          (Math.max(Math.abs(dx), Math.abs(dy)) > LEVEL ||
            levelAt(k.land, x + dx, y + dy) === level);
      }
  }
  // no tree of the map's own stands where its water would be, nor before it
  for (let dy = -1; dy <= LEVEL && fits; dy++)
    for (let dx = -1; dx <= LEVEL && fits; dx++)
      fits = hash2(x + dx + map.originX, y + dy + map.originY, map.seed + 5) <= TREES;
  k.fits.set(i, fits);
  return fits;
}
const rank = (map: LandscapeMap, x: number, y: number) =>
  hash2(x + map.originX, y + map.originY, map.seed + 4111);

/** Whether tile (x, y) of the map is the middle of an oasis, worked out. */
function chosen(map: LandscapeMap, k: Known, x: number, y: number): boolean {
  const mine = rank(map, x, y);
  if (!fitsAt(map, k, x, y)) return false;
  for (let dy = -APART; dy <= APART; dy++)
    for (let dx = -APART; dx <= APART; dx++)
      if ((dx || dy) && rank(map, x + dx, y + dy) > mine && fitsAt(map, k, x + dx, y + dy))
        return false;
  return true;
}
/**
 * The tiles that are the middle of an oasis. They are found once for a map and kept, whatever is
 * built or dug on it; the paint workers, which do not know the generated levels, are handed the
 * list with the map (landscape.ts).
 */
export function oasesOf(map: LandscapeMap): readonly number[] {
  if (map.oases) return map.oases;
  const known = lists.get(map.terrain);
  if (known) return known;
  const k: Known = { land: { ...map, groundLevel: undefined }, fits: new Map() },
    far = APART + ROUND,
    out: number[] = [];
  for (let y = far; y < map.h - far; y++)
    for (let x = far; x < map.w - far; x++)
      if (desert(map, y * map.w + x) && chosen(map, k, x, y)) out.push(y * map.w + x);
  lists.set(map.terrain, out);
  return out;
}
const lists = new WeakMap<Uint8Array, readonly number[]>();

/** Whether tile (x, y) of the map is the middle of an oasis. */
export const isOasis = (map: LandscapeMap, x: number, y: number) =>
  x >= 0 && x < map.w && oasesOf(map).includes(y * map.w + x);

/** Which of two kinds the oasis on tile (x, y) is, 0 or 1: they change from one stretch of the land to the next. */
export const kindOfOasis = (map: LandscapeMap, y: number) => Math.floor((y + map.originY) / 8) & 1;

/** The middles of the oases within `reach` tiles of the map's rectangle, `[x, y]` each. */
export function oasesIn(
  map: LandscapeMap,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  reach = 5,
): [number, number][] {
  const out: [number, number][] = [];
  for (const i of oasesOf(map)) {
    const x = i % map.w,
      y = Math.floor(i / map.w);
    if (x >= x0 - reach && x <= x1 + reach && y >= y0 - reach && y <= y1 + reach) out.push([x, y]);
  }
  return out;
}
/** Tiles from (x, y) to the nearest of `oases`, 9 when none is near. */
export function toOasis(oases: readonly (readonly [number, number])[], x: number, y: number) {
  let best = 9;
  for (const [ox, oy] of oases) best = Math.min(best, Math.hypot(x - ox, y - oy));
  return best;
}
