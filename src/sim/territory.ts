/**
 * Territories: every tile a harvester uses has one owner. The harvesters claim in the order they
 * were built, each the nearest free tiles of its ground in its square (`harvestBreakdown`). Nothing
 * of it is saved: it follows from the list of stations and the map, so a yard taken down frees its
 * tiles and a neighbour with room takes them.
 */
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { Terrain, inBounds, terrainAt, type GameMap } from '../world/tiles';
import type { Builder } from './build';
import type { Rect } from './chunkHolds';
import { offeredInMode } from './gameMode';
import { STR } from '../strings';
import { rules } from './rules';
import {
  HARVEST_RADIUS,
  HarvestCells,
  STATION_DEFS,
  fullFactor,
  harvestBreakdown,
  harvests,
  oldGroundFactor,
  stationDef,
  territoryCap,
  type HarvestTerrain,
  type Station,
} from './stations';
import { inSupplyMode } from './supply';

/** Under this ground factor a place is not worth a harvester: the game's own advice names none. */
export const POOR_GROUND = 0.4;

const CELLS = new HarvestCells();

export class Territory {
  private readonly owners = new Map<number, Station>();
  /** goes up with every change of the claims */
  version = 0;
  private w = 0;

  ownerAt(x: number, y: number): Station | undefined {
    return x < 0 || x >= this.w ? undefined : this.owners.get(y * this.w + x);
  }
  /** Whether (x, y) belongs to a harvester that does not stand on (sx, sy). */
  takenFrom(sx: number, sy: number) {
    return (x: number, y: number) => {
      const o = this.ownerAt(x, y);
      return !!o && (o.x !== sx || o.y !== sy);
    };
  }
  /** The harvester of this kind in whose square one of these tiles lies. */
  static blocker(
    stations: readonly Station[],
    defId: string,
    tiles: readonly { x: number; y: number }[],
  ): Station | undefined {
    return stations.find(
      (s) =>
        s.def.id === defId &&
        s.def.terrain &&
        tiles.some((t) => Math.max(Math.abs(t.x - s.x), Math.abs(t.y - s.y)) <= HARVEST_RADIUS),
    );
  }
  /** Work the claims out again, and with them every harvester's ground factor. */
  refresh(map: GameMap, stations: readonly Station[]) {
    this.owners.clear();
    this.w = map.w;
    this.version++;
    for (const s of stations) {
      const b = harvestBreakdown(
        map,
        s.x,
        s.y,
        s.def.id,
        1,
        'spring',
        rules,
        CELLS,
        (x, y) => this.owners.has(y * map.w + x),
        s.oldGround ? oldGroundFactor(map, s.x, s.y, s.def.id) : 0,
      );
      s.terrainFactor = b?.factor ?? 1;
      for (let i = 0; i < CELLS.count; i++) this.owners.set(CELLS.y[i] * map.w + CELLS.x[i], s);
    }
  }
}

/** A place worth a harvester: its tile, the ground factor it would have, and whether the land is still to be bought. */
export interface GroundSpot {
  x: number;
  y: number;
  factor: number;
  toBuy: boolean;
}

/** Places named on the player's land, and tiles of way that weigh as much as a full territory. */
const SPOTS = 3;
const FAR = 90;

const TERRAIN_WORD: Partial<Record<Terrain, string>> = {
  [Terrain.Grass]: 'grass',
  [Terrain.Forest]: 'forest',
  [Terrain.Sand]: 'sand',
  [Terrain.Rock]: 'rock',
};

/**
 * The best free ground for a harvester of this kind: up to three places on the player's land, each
 * clear of the others, the best and nearest first, and one on land for sale where that is clearly
 * better. A place may still lack its track: it says where to run it.
 */
export function bestGround(builder: Builder, defId: string): GroundSpot[] {
  const def = stationDef(defId);
  const want = def.terrain;
  if (!want) return [];
  const { map, regions, territory } = builder;
  const { w, h } = map;
  // how much free ground lies up and left of each tile, so that a square is four reads
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      if (harvests(want, terrainAt(map, x, y)) && !territory.ownerAt(x, y)) row++;
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  const inSquare = (x: number, y: number) => {
    const x0 = Math.max(0, x - HARVEST_RADIUS);
    const y0 = Math.max(0, y - HARVEST_RADIUS);
    const x1 = Math.min(w, x + HARVEST_RADIUS + 1);
    const y1 = Math.min(h, y + HARVEST_RADIUS + 1);
    const at = (a: number, b: number) => sum[b * (w + 1) + a];
    return at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0);
  };
  const cap = territoryCap(defId);
  const full = fullFactor(defId);
  const depots = builder.depots();
  const same = builder.stations.filter((s) => s.def.id === defId);
  const clear = (x: number, y: number, of: readonly { x: number; y: number }[]) =>
    of.every((s) => Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) > HARVEST_RADIUS);
  const found: (GroundSpot & { score: number })[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // its own tile feeds no station
      const here = harvests(want, terrainAt(map, x, y)) && !territory.ownerAt(x, y);
      const n = inSquare(x, y) - Number(here);
      if (!n) continue;
      const own = regions.isTileUnlocked(x, y);
      if (!own && !regions.isRevealed(regions.regionIndex(x, y))) continue;
      const word = TERRAIN_WORD[terrainAt(map, x, y)];
      if (!word || (def.standOn && !(def.standOn as readonly string[]).includes(word))) continue;
      if (
        (def.needsWater || def.jetty) &&
        !DIRS.some(
          (d) =>
            inBounds(map, x + DIR_DX[d], y + DIR_DY[d]) &&
            terrainAt(map, x + DIR_DX[d], y + DIR_DY[d]) === Terrain.Water,
        )
      )
        continue;
      const factor = (Math.min(n, cap) / cap) * full;
      let far = depots.length ? Infinity : 0;
      for (const d of depots) far = Math.min(far, Math.abs(d.x - x) + Math.abs(d.y - y));
      found.push({ x, y, factor, toBuy: !own, score: factor / full - far / FAR });
    }
  found.sort((a, b) => b.score - a.score);
  const out: GroundSpot[] = [];
  // a place may lack its track, its price and nothing else
  const stands = (x: number, y: number) =>
    builder.openGround(x, y) &&
    [0, 1, 2, 3].some((rot) => {
      const c = builder.checkStation(x, y, defId, rot);
      const bare = c.reason === STR.build.needTrack && !builder.siteRefusal(def, x, y, rot);
      return c.ok || bare || Object.keys(c.cost).length > 0;
    });
  const pick = (toBuy: boolean, most: number, least: number) => {
    for (const { x, y, factor, toBuy: buy } of found) {
      if (most <= 0) return;
      if (buy !== toBuy || factor < least || !clear(x, y, same) || !clear(x, y, out)) continue;
      if (!buy && !stands(x, y)) continue;
      out.push({ x, y, factor, toBuy: buy });
      most--;
    }
  };
  pick(false, SPOTS, POOR_GROUND / 2);
  const best = Math.max(0, ...out.map((s) => s.factor));
  if (best < 1) pick(true, 1, Math.max(0.5, best * 1.3));
  return out;
}

/** The free tiles of each harvested ground in a rectangle, by the good made of it; the most first. */
export function freeGround(builder: Builder, rect: Rect): { good: string; tiles: number }[] {
  const goods = new Map<HarvestTerrain, string>();
  for (const d of STATION_DEFS)
    // grass is everywhere and water is told beside this: neither is why land is bought
    if (d.terrain && d.terrain !== 'grass' && d.terrain !== 'water' && !goods.has(d.terrain))
      if (inSupplyMode(d) && offeredInMode(d)) goods.set(d.terrain, d.produces[0].cargo);
  const { map, territory } = builder;
  return [...goods]
    .map(([want, good]) => {
      let tiles = 0;
      for (let y = Math.max(0, rect.y); y < Math.min(map.h, rect.y + rect.h); y++)
        for (let x = Math.max(0, rect.x); x < Math.min(map.w, rect.x + rect.w); x++)
          if (harvests(want, terrainAt(map, x, y)) && !territory.ownerAt(x, y)) tiles++;
      return { good, tiles };
    })
    .filter((g) => g.tiles > 0)
    .sort((a, b) => b.tiles - a.tiles);
}

/** The builder as the map's territory layer reads it; the good places are worked out when asked anew. */
export function groundSource(builder: Builder) {
  const bestKey = () =>
    [builder.territory.version, builder.regions.ownedCount(), builder.track.version].join();
  return {
    stations: builder.stations,
    territory: builder.territory,
    harvestAt: builder.harvestAt.bind(builder),
    bestKey,
    best: (defId: string) => knownGround(builder, defId),
  };
}

const known = new WeakMap<Builder, Map<string, { key: string; spots: GroundSpot[] }>>();
/** `bestGround`, worked out again only when stations, land or track changed. */
export function knownGround(builder: Builder, defId: string): readonly GroundSpot[] {
  let of = known.get(builder);
  if (!of) known.set(builder, (of = new Map()));
  const key = [
    builder.territory.version,
    builder.regions.ownedCount(),
    builder.track.version,
  ].join();
  const was = of.get(defId);
  if (was?.key === key) return was.spots;
  const spots = bestGround(builder, defId);
  of.set(defId, { key, spots });
  return spots;
}
/** Ground factor under which land for sale with clearly better ground is the better way on. */
const LEAN_GROUND = 0.9;
/** The place on land for sale to buy for: the player's own ground for this kind is lean or gone. */
export function landWorth(builder: Builder, defId: string): GroundSpot | null {
  if (!stationDef(defId).terrain || !builder.territory) return null;
  const spots = knownGround(builder, defId);
  if (spots.some((s) => !s.toBuy && s.factor >= LEAN_GROUND)) return null;
  return spots.find((s) => s.toBuy) ?? null;
}
/** Whether the player's land still has ground worth a harvester of this kind; true for any other. */
export function hasGround(builder: Builder, defId: string): boolean {
  // a screen's stand-in for a builder knows no ground
  if (!stationDef(defId).terrain || !builder.territory) return true;
  return knownGround(builder, defId).some((s) => !s.toBuy && s.factor >= POOR_GROUND);
}
