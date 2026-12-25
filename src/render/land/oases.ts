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

interface Known {
  /** the land as it was made: what the player digs moves no oasis */
  land: Parameters<typeof levelAt>[0];
  fits: Map<number, boolean>;
  is: Map<number, boolean>;
}
const known = new WeakMap<Uint8Array, Known>();
function knownOf(map: LandscapeMap) {
  let k = known.get(map.terrain);
  if (!k) {
    k = { land: { ...map, groundLevel: undefined }, fits: new Map(), is: new Map() };
    known.set(map.terrain, k);
  }
  return k;
}
const desert = (map: LandscapeMap, i: number) => climateAtIndex(map, i) === Biome.Desert;

function fitsAt(map: LandscapeMap, k: Known, x: number, y: number) {
  const i = y * map.w + x;
  let fits = k.fits.get(i);
  if (fits !== undefined) return fits;
  // it lies between the dunes, not among them
  fits = desert(map, i) && desertAt(x + map.originX, y + map.originY, 9, spot).dunes < 0.35;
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
  k.fits.set(i, fits);
  return fits;
}
const rank = (map: LandscapeMap, x: number, y: number) =>
  hash2(x + map.originX, y + map.originY, map.seed + 4111);

/** Whether tile (x, y) of the map is the middle of an oasis. */
export function isOasis(map: LandscapeMap, x: number, y: number): boolean {
  const far = APART + ROUND;
  if (x < far || y < far || x >= map.w - far || y >= map.h - far) return false;
  const i = y * map.w + x;
  if (!desert(map, i)) return false;
  const k = knownOf(map);
  let is = k.is.get(i);
  if (is !== undefined) return is;
  is = fitsAt(map, k, x, y);
  const mine = is ? rank(map, x, y) : 0;
  for (let dy = -APART; dy <= APART && is; dy++)
    for (let dx = -APART; dx <= APART && is; dx++)
      if ((dx || dy) && rank(map, x + dx, y + dy) > mine && fitsAt(map, k, x + dx, y + dy))
        is = false;
  k.is.set(i, is);
  return is;
}

/** Which of two kinds the oasis on tile (x, y) is: 0 or 1. */
export const kindOfOasis = (map: LandscapeMap, x: number, y: number) =>
  hash2(x + map.originX, y + map.originY, map.seed + 4119) < 0.5 ? 0 : 1;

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
  for (let y = Math.floor(y0 - reach); y <= y1 + reach; y++)
    for (let x = Math.floor(x0 - reach); x <= x1 + reach; x++)
      if (isOasis(map, x, y)) out.push([x, y]);
  return out;
}
/** Tiles from (x, y) to the nearest of `oases`, 9 when none is near. */
export function toOasis(oases: readonly (readonly [number, number])[], x: number, y: number) {
  let best = 9;
  for (const [ox, oy] of oases) best = Math.min(best, Math.hypot(x - ox, y - oy));
  return best;
}
