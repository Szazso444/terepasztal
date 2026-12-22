/**
 * Where a town's council may build by itself: a house plot, or a stretch of street. Both keep the
 * same promise to the player, who did not place what appears: never on or beside the rails, never
 * in front of a door, never closing a way across the land, and nothing is demolished. Ties are
 * broken by the map seed, so one seed grows one town.
 */
import { unbuildable, type Builder } from './build';
import { doorsOf, squareDoor, type PlaceDef } from './doors';
import { roadCost } from './roads';
import type { Station } from './stations';
import type { Town, TownRegistry } from './towns';
import { rules } from './rules';
import { content, type Cost } from '../data/content';
import { hash2 } from '../engine/rng';
import { DIRS, DIR_DX, DIR_DY, Dir } from '../engine/iso';
import { inBounds, terrainAt, Terrain } from '../world/tiles';

/** The most road tiles one street job lays. */
export const STREET_LENGTH = 3;

const HOUSE = 'townhouse';
/** The eight tiles round a tile, going round, the four sides at the even places. */
const RING: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

export interface Plot {
  x: number;
  y: number;
  rot: number;
  /** Chebyshev distance from the town hall */
  dist: number;
  /** its door is on a road, or beside one (the town lays that one tile) */
  street: boolean;
  score: number;
}

export interface Street {
  tiles: { x: number; y: number }[];
  cost: Cost;
}

const key = (b: Builder, x: number, y: number) => y * b.map.w + x;

/** Land a way can run over: ground that could be built on, with nothing standing on it. */
function open(b: Builder, x: number, y: number): boolean {
  return (
    inBounds(b.map, x, y) &&
    !unbuildable(terrainAt(b.map, x, y)) &&
    !b.decorAt(x, y) &&
    !b.buildingAt(x, y) &&
    !b.stationAt(x, y) &&
    !b.landmarks?.occupies(x, y)
  );
}

/**
 * Whether taking (x, y) leaves every way round it standing: its open sides are all joined to each
 * other through the ring of eight tiles round it. Then any way across the tile goes round it.
 */
export function keepsWaysOpen(b: Builder, x: number, y: number): boolean {
  const free = RING.map(([dx, dy]) => open(b, x + dx, y + dy));
  if (free.every(Boolean)) return true;
  let runs = 0;
  const start = free.indexOf(false);
  let holdsSide = false;
  for (let n = 1; n <= RING.length; n++) {
    const i = (start + n) % RING.length;
    if (free[i]) holdsSide ||= i % 2 === 0;
    else {
      if (holdsSide) runs++;
      holdsSide = false;
    }
  }
  return runs <= 1;
}

function railNear(b: Builder, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if (b.track.has(x + dx, y + dy)) return true;
  return false;
}

/** A plot keeps one tile clear of the rails, the stations (their room for trains) and the works. */
function clearOf(b: Builder, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if (
        b.track.has(x + dx, y + dy) ||
        b.stationAt(x + dx, y + dy) ||
        b.buildingAt(x + dx, y + dy)
      )
        return false;
  return true;
}

/** The tiles outside every door there is, of both kinds, which stay free. */
function doorFronts(b: Builder): Set<number> {
  const out = new Set<number>();
  for (const p of b.doorPlaces())
    for (const d of doorsOf(p.def, p.x, p.y, p.rot)) out.add(key(b, d.reach.x, d.reach.y));
  return out;
}

/** What no house of the town may take: the ground outside the doors, and the town's square. */
function keptFree(b: Builder, hall: Station): Set<number> {
  const out = doorFronts(b);
  for (const { x, y } of hallSquare(hall, (tx, ty) => b.track.has(tx, ty)))
    if (inBounds(b.map, x, y)) out.add(key(b, x, y));
  return out;
}

function houseDef(): PlaceDef {
  return content.decor.find((d) => d.id === HOUSE)!;
}

const chebyshev = (a: { x: number; y: number }, x: number, y: number) =>
  Math.max(Math.abs(a.x - x), Math.abs(a.y - y));

const roadBeside = (b: Builder, x: number, y: number) =>
  DIRS.some((d) => b.roads.has(x + DIR_DX[d], y + DIR_DY[d]));

/** How far the square before a town hall's street door reaches (tiles). */
const SQUARE_DEPTH = 3;

/**
 * The square of a town: the ground before its hall's door (`squareDoor`), a tile wider than the hall on
 * either side, and a second tile in front of the two sides that face the camera, where a tall house
 * would hide the hall. The council builds nothing on it, and a crowded town has it paved.
 */
export function hallSquare(
  hall: Station,
  rail: (x: number, y: number) => boolean,
): { x: number; y: number }[] {
  const { x: x0, y: y0, w, h } = hall;
  const { side } = squareDoor(hall.def, x0, y0, hall.rot, rail);
  const out: { x: number; y: number }[] = [];
  for (let y = y0 - SQUARE_DEPTH; y < y0 + h + SQUARE_DEPTH; y++)
    for (let x = x0 - SQUARE_DEPTH; x < x0 + w + SQUARE_DEPTH; x++) {
      // tiles out from the footprint, past each edge
      const past = {
        [Dir.N]: y0 - y,
        [Dir.S]: y - y0 - h + 1,
        [Dir.W]: x0 - x,
        [Dir.E]: x - x0 - w + 1,
      };
      const along = (d: Dir) =>
        d === Dir.N || d === Dir.S
          ? Math.max(past[Dir.W], past[Dir.E])
          : Math.max(past[Dir.N], past[Dir.S]);
      const before = (d: Dir, depth: number) => past[d] >= 1 && past[d] <= depth && along(d) <= 1;
      if (before(side, SQUARE_DEPTH) || before(Dir.S, 2) || before(Dir.E, 2)) out.push({ x, y });
    }
  return out;
}

/** The land of a town: every tile it is the nearest Townhouse of, within reach. */
function* townTiles(b: Builder, towns: TownRegistry, t: Town, radius: number) {
  const hall = towns.station(t);
  if (!hall) return;
  for (let y = hall.y - radius; y <= hall.y + radius; y++)
    for (let x = hall.x - radius; x <= hall.x + radius; x++)
      if (inBounds(b.map, x, y) && towns.townAt(x, y)?.id === t.id) yield { x, y };
}

/** Whether a house may go on (x, y), its door and its score aside. */
function freePlot(b: Builder, x: number, y: number, fronts: Set<number>): boolean {
  const ground = terrainAt(b.map, x, y);
  return (
    (ground === Terrain.Grass || ground === Terrain.Sand) &&
    b.regions.isTileUnlocked(x, y) &&
    !b.canPlaceDecor(x, y, HOUSE) &&
    !b.hasDeposit(x, y, 'coal') &&
    !b.hasDeposit(x, y, 'oil') &&
    clearOf(b, x, y) &&
    !fronts.has(key(b, x, y)) &&
    keepsWaysOpen(b, x, y)
  );
}

/** The best plot of a town for one more house, its door turned to the street where there is one. */
export function findPlot(
  b: Builder,
  towns: TownRegistry,
  t: Town,
  radius: number,
  seed: number,
): Plot | null {
  const hall = towns.station(t);
  if (!hall) return null;
  const def = houseDef();
  const fronts = keptFree(b, hall);
  let best: Plot | null = null;
  for (const { x, y } of townTiles(b, towns, t, radius)) {
    if (!freePlot(b, x, y, fronts)) continue;
    // the door: onto a road, else beside one, else onto the open side nearest the town hall
    let door: { rot: number; rank: number; dist: number } | null = null;
    for (let rot = 0; rot < 4; rot++) {
      const { reach } = doorsOf(def, x, y, rot).find((d) => d.kind === 'street')!;
      const on = b.roads.has(reach.x, reach.y);
      if (!on && (!open(b, reach.x, reach.y) || b.track.has(reach.x, reach.y))) continue;
      const rank = on
        ? 2
        : roadBeside(b, reach.x, reach.y) && !b.roadRefusal(reach.x, reach.y)
          ? 1
          : 0;
      const dist = chebyshev(hall, reach.x, reach.y);
      if (!door || rank > door.rank || (rank === door.rank && dist < door.dist))
        door = { rot, rank, dist };
    }
    if (!door) continue;
    let houses = 0;
    for (const [dx, dy] of RING) {
      const d = b.decorAt(x + dx, y + dy);
      if (d?.id === HOUSE) houses++;
    }
    const dist = chebyshev(hall, x, y);
    const score =
      -0.35 * dist +
      door.rank +
      0.7 * Math.min(3, houses) +
      1.2 * hash2(x * 31 + t.id, y * 17 + 3, seed);
    if (!best || score > best.score)
      best = { x, y, rot: door.rot, dist, street: door.rank > 0, score };
  }
  return best;
}

/**
 * The next stretch of street: a straight run of up to `STREET_LENGTH` tiles going on from a road
 * of the town, or from a door of the town (the town hall's among them) when it has none. No tile of it is on or beside
 * the rails, on a platform, or beside another road, and it has to open plots beside it.
 */
export function findStreet(
  b: Builder,
  towns: TownRegistry,
  t: Town,
  radius: number,
  seed: number,
): Street | null {
  const hall = towns.station(t);
  if (!hall) return null;
  const platforms = new Set<number>();
  for (const s of b.stations)
    for (const g of s.def.depot ? s.gateTiles() : b.platformTiles(s))
      platforms.add(key(b, g.x, g.y));
  const fronts = keptFree(b, hall);
  const fits = (x: number, y: number) =>
    inBounds(b.map, x, y) &&
    towns.townAt(x, y)?.id === t.id &&
    b.regions.isTileUnlocked(x, y) &&
    !b.roadRefusal(x, y) &&
    !b.bridgeAt(x, y) &&
    !platforms.has(key(b, x, y)) &&
    !railNear(b, x, y);

  const starts: { x: number; y: number }[] = [];
  for (const p of townTiles(b, towns, t, radius)) if (b.roads.has(p.x, p.y)) starts.push(p);
  const first = !starts.length;
  // the town hall's door, and where that one is shut the other doors of the town
  if (first)
    for (const p of b.doorPlaces()) {
      if (towns.townAt(p.x, p.y)?.id !== t.id) continue;
      const door = doorsOf(p.def, p.x, p.y, p.rot).find((d) => d.kind === 'street');
      if (door) starts.push(door.reach);
    }
  if (first)
    starts.push(squareDoor(hall.def, hall.x, hall.y, hall.rot, (x, y) => b.track.has(x, y)).reach);

  let best: { tiles: { x: number; y: number }[]; score: number } | null = null;
  for (const from of starts)
    for (const d of DIRS) {
      const tiles: { x: number; y: number }[] = [];
      let prev = from;
      // with no road yet the door's own tile is the first one laid
      let next = first ? from : { x: from.x + DIR_DX[d], y: from.y + DIR_DY[d] };
      while (tiles.length < STREET_LENGTH && fits(next.x, next.y)) {
        const { x, y } = next;
        const joins = DIRS.some((e) => {
          const nx = x + DIR_DX[e];
          const ny = y + DIR_DY[e];
          return b.roads.has(nx, ny) && !(nx === prev.x && ny === prev.y);
        });
        if (joins) break;
        tiles.push(next);
        prev = next;
        next = { x: x + DIR_DX[d], y: y + DIR_DY[d] };
      }
      if (!tiles.length) continue;
      const laid = new Set(tiles.map((p) => key(b, p.x, p.y)));
      const plots = new Set<number>();
      for (const p of tiles)
        for (const e of DIRS) {
          const x = p.x + DIR_DX[e];
          const y = p.y + DIR_DY[e];
          if (
            !laid.has(key(b, x, y)) &&
            inBounds(b.map, x, y) &&
            towns.townAt(x, y)?.id === t.id &&
            freePlot(b, x, y, fronts)
          )
            plots.add(key(b, x, y));
        }
      if (!plots.size) continue;
      const end = tiles[tiles.length - 1];
      const score =
        plots.size -
        0.5 * chebyshev(hall, end.x, end.y) +
        hash2(end.x * 7 + t.id, end.y * 13, seed);
      if (!best || score > best.score) best = { tiles, score };
    }
  if (!best) return null;
  const cost: Cost = {};
  for (const [k, v] of Object.entries(roadCost()))
    cost[k] = Math.ceil(v * rules.buildCostMul) * best.tiles.length;
  return { tiles: best.tiles, cost };
}
