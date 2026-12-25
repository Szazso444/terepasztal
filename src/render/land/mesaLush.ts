/**
 * Where anything grows in the red country: at the foot of a wall, along water and a dry wash, and in
 * the hollows that hold the rain a while. Everywhere else the ground is bare.
 */
import { levelAt } from '../../world/elevation';
import { mesaSeed, washAt } from '../../world/mesa';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import { surfaceNoise } from '../terrainMaterials';
import { swells } from './ground';

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
export const inMesa = (map: GameMap, x: number, y: number) =>
  inside(map, x, y) && climateAtIndex(map, y * map.w + x) === Biome.Mesa;

/** How far off a wall, water and a wash are felt, tiles, and how much at each. */
const FOOT = [1, 0.9, 0.42],
  SHORE = [0.7, 0.34, 0],
  WASH = [0.7, 0.25];

/** Whether the dry wash of the red country runs through tile (x, y) (world/mesa.ts). */
export function inWash(map: GameMap, x: number, y: number) {
  return (
    inMesa(map, x, y) &&
    levelAt(map, x, y) === 0 &&
    washAt(x + map.originX, y + map.originY, mesaSeed(map.seed))
  );
}

/** Whether a wash runs beside tile (x, y), which is none itself. */
export function washBeside(map: GameMap, x: number, y: number) {
  if (!inMesa(map, x, y) || inWash(map, x, y)) return false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if (inWash(map, x + dx, y + dy)) return true;
  return false;
}

/** Which way a wall stands behind tile (x, y) that shows its face to the eye: two levels or more up. */
export function wallsBehind(map: GameMap, x: number, y: number, far = 1) {
  const level = levelAt(map, x, y),
    up = (dx: number, dy: number) =>
      inside(map, x + dx, y + dy) && levelAt(map, x + dx, y + dy) - level > 1;
  return { x: up(-far, 0), y: up(0, -far) };
}

/**
 * Tile (x, y) lies at the foot of such a wall and on no edge of its own: things may stand on its near
 * half, clear of the rock.
 */
export function atFoot(map: GameMap, x: number, y: number) {
  if (!inMesa(map, x, y) || map.terrain[y * map.w + x] !== Terrain.Sand) return false;
  const level = levelAt(map, x, y),
    back = wallsBehind(map, x, y),
    same = (dx: number, dy: number) =>
      inside(map, x + dx, y + dy) && levelAt(map, x + dx, y + dy) === level;
  return (
    (back.x || back.y) &&
    same(1, 0) &&
    same(0, 1) &&
    (back.x || same(-1, 0)) &&
    (back.y || same(0, -1))
  );
}

const known = new WeakMap<Uint8Array, Float32Array>();
/** How much grows on tile (x, y) of the red country, 0 to 1. */
export function lushAt(map: GameMap, x: number, y: number) {
  let list = known.get(map.terrain);
  if (!list) known.set(map.terrain, (list = new Float32Array(map.w * map.h).fill(-1)));
  const i = y * map.w + x;
  return list[i] < 0 ? (list[i] = reckon(map, x, y)) : list[i];
}
function reckon(map: GameMap, x: number, y: number) {
  if (!inMesa(map, x, y) || inWash(map, x, y)) return 0;
  const wx = x + map.originX,
    wy = y + map.originY,
    level = levelAt(map, x, y);
  let much = 0.75 * unit((-swells(wx, wy).form - 0.45) / 0.35);
  FOOT.forEach((k, r) => {
    const back = wallsBehind(map, x, y, r + 1);
    if (back.x || back.y) much = Math.max(much, k);
  });
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const r = Math.max(Math.abs(dx), Math.abs(dy));
      if (!r || !inside(map, x + dx, y + dy)) continue;
      if (map.terrain[(y + dy) * map.w + x + dx] === Terrain.Water)
        much = Math.max(much, SHORE[r - 1]);
      else if (r < 3 && level === 0 && inWash(map, x + dx, y + dy))
        much = Math.max(much, WASH[r - 1]);
    }
  // it breaks off and begins again: no belt runs on without a gap
  const gaps = unit(
    (surfaceNoise(wx / 5.2, wy / 5.2, map.seed + 3301) * 0.7 +
      surfaceNoise(wx / 2.1, wy / 2.1, map.seed + 3307) * 0.3 -
      0.505) /
      0.13,
  );
  return much * gaps * (level > 0 ? 0.8 : 1);
}
