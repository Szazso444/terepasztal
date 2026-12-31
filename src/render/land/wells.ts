/**
 * The water under what people and animals built in the marsh: a hut, its landing, a plank walk, a
 * boat and a nest stand in a pool, wherever the ground's own form would have put one. The list is worked out
 * from the places (places.ts) on the main thread and handed to the painter with the map.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex, type GameMap, type PropInstance } from '../../world/tiles';
import { levelAt } from '../../world/elevation';
import { isTree } from '../assetScale';
import { swells, wellOf } from './ground';
import { placeAt } from './places';
import { depth, wellDepth } from './swamp';

/** What has a pool of its own, and half its width in tiles. */
const WELLS: Readonly<Record<string, number>> = {
  'land_swamp/hut': 0.95,
  'land_swamp/walk_x': 0.72,
  'land_swamp/walk_y': 0.72,
  'land_swamp/boat': 0.85,
  'land_swamp/nest': 1.15,
};

const known = new WeakMap<Uint8Array, Float32Array>();
/** Every such pool of the map: world x, world y and half its width, one after the other. */
export function wellsOf(map: GameMap): Float32Array {
  const have = known.get(map.terrain);
  if (have) return have;
  const out: number[] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      const i = y * map.w + x;
      if (map.terrain[i] !== Terrain.Grass || climateAtIndex(map, i) !== Biome.Swamp) continue;
      for (const p of placeAt(map, x, y) ?? [])
        if (WELLS[p.id]) out.push(p.x + map.originX, p.y + map.originY, WELLS[p.id]);
    }
  const list = Float32Array.from(out);
  known.set(map.terrain, list);
  return list;
}

/** Whether map point (x, y) lies in the pool under something people or animals built. */
export const inWell = (map: GameMap, x: number, y: number) =>
  wellOf(wellsOf(map), x + map.originX, y + map.originY) > 0.05;

/** The huts of the map, by the feet of them. */
const huts = new WeakMap<Uint8Array, { x: number; y: number }[]>();
/** Whether map point (x, y) lies before a hut of the marsh, where a tree of the wood would hide it. */
export function beforeHut(map: GameMap, x: number, y: number) {
  let list = huts.get(map.terrain);
  if (!list) {
    list = [];
    for (let ty = 0; ty < map.h; ty++)
      for (let tx = 0; tx < map.w; tx++)
        if (climateAtIndex(map, ty * map.w + tx) === Biome.Swamp)
          for (const p of placeAt(map, tx, ty) ?? [])
            if (p.id === 'land_swamp/hut') list.push({ x: p.x, y: p.y });
    huts.set(map.terrain, list);
  }
  return list.some(
    (h) => x + y - h.x - h.y > -0.7 && Math.max(Math.abs(x - h.x), Math.abs(y - h.y)) < HUT_CLEAR,
  );
}
/** Tiles before a hut without a tall tree. */
const HUT_CLEAR = 2.4;

/** How deep the marsh's own water is at map point (x, y), as the painter has it; below 0 it is land. */
export function marshDepth(map: GameMap, x: number, y: number) {
  const tx = Math.round(x),
    ty = Math.round(y),
    i = ty * map.w + tx;
  if (tx < 1 || ty < 1 || tx >= map.w - 1 || ty >= map.h - 1) return -1;
  if (map.terrain[i] !== Terrain.Grass || climateAtIndex(map, i) !== Biome.Swamp) return -1;
  for (const j of [i - 1, i + 1, i - map.w, i + map.w])
    if (map.terrain[j] === Terrain.Water || map.terrain[j] === Terrain.Sand) return -1;
  const wx = x + map.originX,
    wy = y + map.originY;
  return Math.max(depth(swells(wx, wy), wx, wy), wellDepth(wellOf(wellsOf(map), wx, wy), wx, wy));
}
/** Whether map point (x, y) lies in it. */
export const wetAt = (map: GameMap, x: number, y: number) => marshDepth(map, x, y) > 0.04;
/** Whether there is water on every side of map point (x, y) too, `r` tiles out: what lies on it has room. */
export function wetRound(map: GameMap, x: number, y: number, r: number) {
  if (!wetAt(map, x, y)) return false;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    if (!wetAt(map, x + Math.cos(a) * r, y + Math.sin(a) * r)) return false;
  }
  return true;
}

/** Whether what has its foot at map point (x, y) stands in it, and not on a bank beside it. */
export const wetFooted = (map: GameMap, x: number, y: number) => wetRound(map, x, y, 0.12);

const at = (id: string) => `land_swamp/${id}`;
const TALL = /^land_swamp\/(hut|alder|cypress|nest)/;
/** What the map's own reeds and dead trees are in the marsh, by the draw of their place. */
const REEDS = [
    ...['reeds_a', 'sedge', 'cattail', 'iris', 'reeds_c', 'sedge_small', 'reeds_e', 'marigold'],
    ...['reeds_d', 'cattail_wide', 'sedge', 'iris'],
  ].map(at),
  SNAGS = ['deadtree_moss', 'stump_fungi', 'log_rotten', 'roots'].map(at);
/** What hides no rock behind it. */
const LOW = ['sedge', 'iris', 'sedge_small', 'marigold'].map(at);
/** Whether the land steps up just behind tile (x, y): a tall thing here would stand before that rock. */
export function rockBehind(map: GameMap, x: number, y: number) {
  const level = levelAt(map, x, y);
  for (let dy = -2; dy <= 0; dy++)
    for (let dx = -2; dx <= 0; dx++)
      if (x + dx >= 0 && y + dy >= 0 && levelAt(map, x + dx, y + dy) > level) return true;
  return false;
}
/** The picture of what the map set on tile (x, y), where that is in the marsh, or null. */
export function marshPicture(map: GameMap, x: number, y: number, p: PropInstance) {
  if (p.kind !== 'reeds' && p.kind !== 'deadtree') return null;
  if (climateAtIndex(map, y * map.w + x) !== Biome.Swamp) return null;
  const px = x + p.ox,
    py = y + p.oy,
    r = hash2(
      Math.round((px + map.originX) * 16),
      Math.round((py + map.originY) * 16),
      map.seed + 3137,
    );
  // under the crown of a living tree a dead one would be one tangle with it
  let shaded = false;
  for (let dy = -1; dy <= 1 && !shaded; dy++)
    for (let dx = -1; dx <= 1 && !shaded; dx++)
      shaded = !!map.props
        .get((y + dy) * map.w + x + dx)
        ?.some(
          (o) =>
            o !== p && isTree(o.kind) && Math.hypot(x + dx + o.ox - px, y + dy + o.oy - py) < 1.3,
        );
  // and so would one beside a tree of a place
  for (let dy = -2; dy <= 2 && !shaded; dy++)
    for (let dx = -2; dx <= 2 && !shaded; dx++) {
      const [tx, ty] = [x + dx, y + dy];
      if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
      shaded = !!placeAt(map, tx, ty)?.some(
        (o) => TALL.test(o.id) && Math.hypot(o.x - px, o.y - py) < 0.95,
      );
    }
  const list = rockBehind(map, x, y) ? LOW : p.kind === 'reeds' || shaded ? REEDS : SNAGS;
  return { key: list[Math.floor(r * list.length)], scale: 0.8 + 0.35 * ((r * 11) % 1) };
}
