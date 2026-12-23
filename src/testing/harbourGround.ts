import type { StationDef } from '../data/content';
import { FAIRWAY, jettyTiles } from '../sim/harbour';
import { Terrain, idx, inBounds, type GameMap } from '../world/tiles';

/**
 * The water a harbour at (x, y) turned to `rot` needs behind it, for its jetty and its boats
 * (src/sim/harbour.ts). Does nothing for a station without a jetty.
 */
export function waterBehind(map: GameMap, def: StationDef, x: number, y: number, rot = 0): void {
  for (const t of jettyTiles(def, x, y, rot, FAIRWAY))
    if (inBounds(map, t.x, t.y)) map.terrain[idx(map, t.x, t.y)] = Terrain.Water;
}
