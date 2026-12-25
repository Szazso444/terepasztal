/**
 * What gathers on the open land: drifts of plants and small places. A drift is a stretch where one
 * kind stands close, thick in its heart and thin at its rim, with quiet ground between two of them.
 * A place is a group set out as one: haystacks and a cart, a shepherd's hut with its fire, a fallen
 * tree among ferns.
 *
 * Which there are, where and how far apart stands in a table per biome (`places/<biome>.ts`); this
 * file lays them out. All of it is a function of the seed, the position and the terrain, so a map
 * that grows moves nothing, and it is picture only. What stands gives way to whatever is built, laid
 * or paved: a piece belongs to the tile its foot is on and goes with it. riverBankView.ts draws them
 * as it draws the stones of a bank.
 */
import { BIOME_DEFS } from '../../sim/biomes';
import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import {
  Biome,
  Terrain,
  climateAtIndex,
  type GameMap,
  type PropInstance,
  type PropKind,
} from '../../world/tiles';
import { isTree } from '../assetScale';
import type { BankContext } from '../riverBank';
import type { IslePiece } from '../isle';
import { onWall } from '../scatter';
import { surfaceNoise } from '../terrainMaterials';
import { swells } from './ground';
import { rockiness } from './outcrop';
import { DESERT_PLACES } from './places/desert';
import { FOREST_PLACES } from './places/forest';
import { MESA_PLACES } from './places/mesa';
import { PLAINS_PLACES } from './places/plains';
import { STONE_PLACES } from './places/stone';
import { SWAMP_PLACES } from './places/swamp';
import { TAIGA_PLACES } from './places/taiga';

/** What a table's rules are told of a tile. */
export interface PlaceSpot {
  /** the ground's form as ground.ts has it: -1 in a hollow, 1 on a rise, and its three swells */
  form: number;
  big: number;
  mid: number;
  small: number;
  /** how many of the eight tiles round it are wood, stone (rock or mountain) and water */
  wood: number;
  stone: number;
  water: number;
  /** its level, and whether a tile beside it lies on another */
  level: number;
  bank: boolean;
}

/** Plants (or stones) of a few kinds that stand together. */
export interface Drift {
  /** pictures, `<atlas group>/<name>`: a stretch has one of them, and a few strays of the next */
  of: readonly string[];
  /** all of them mixed instead of one kind to a stretch */
  mixed?: boolean;
  /** tiles across a stretch and the gap to the next */
  across: number;
  /** the share of the land that lies in a stretch, about: 0.1 is one tile in ten */
  land: number;
  /** pieces tried on a tile in the heart of one, up to 8; about half of them fall in a clump and stand */
  thick: number;
  /** where it may be, 0 to 1; everywhere when left out */
  where?: (s: PlaceSpot) => number;
  /** sizes against the picture's, from and to */
  size?: readonly [number, number];
}

/** One piece of a place, by its picture and where its foot is from the middle, in tiles. */
export interface PlacePiece {
  id: string;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  /** how often it is there, 1 when left out */
  odds?: number;
}
export interface Place {
  /** its name, for tests and reports */
  name: string;
  /** how often it is chosen against the others that fit */
  weight: number;
  /** it may stand on the edge of a level: a post, a cairn, an animal */
  edge?: boolean;
  /** whether it fits a tile */
  fits: (s: PlaceSpot) => boolean;
  pieces: readonly PlacePiece[];
}
/** What a biome's table gives. */
export interface PlaceBook {
  /** no two places stand closer than this many tiles (2 to 9) */
  apart: number;
  /** the share of the spots so found that stay empty, so that they are no lattice */
  empty: number;
  places: readonly Place[];
  drifts: readonly Drift[];
}

/** The tables by the climate of the tile; high ground has its own whatever the climate. */
const BOOKS: Readonly<Record<number, PlaceBook | undefined>> = {
  [Biome.Plains]: PLAINS_PLACES,
  [Biome.Forest]: FOREST_PLACES,
  [Biome.Desert]: DESERT_PLACES,
  [Biome.Taiga]: TAIGA_PLACES,
  [Biome.Swamp]: SWAMP_PLACES,
  [Biome.Mesa]: MESA_PLACES,
};
/** Every table, by name. */
export const PLACE_BOOKS: Readonly<Record<string, PlaceBook>> = {
  plains: PLAINS_PLACES,
  forest: FOREST_PLACES,
  desert: DESERT_PLACES,
  taiga: TAIGA_PLACES,
  swamp: SWAMP_PLACES,
  stone: STONE_PLACES,
  mesa: MESA_PLACES,
};
/** The level from which the high country's table holds on a hill. */
const HIGH = 4;

/** What lies low: a plant or a stone of a drift; behind rails it lies on the ground (riverBankView.ts). */
export const LOW_LAND: ReadonlySet<string> = new Set(
  Object.values(PLACE_BOOKS).flatMap((b) => b.drifts.flatMap((d) => d.of)),
);

/** Every picture a table uses. */
export const LAND_PICTURES: ReadonlySet<string> = new Set([
  ...LOW_LAND,
  ...Object.values(PLACE_BOOKS).flatMap((b) => b.places.flatMap((p) => p.pieces.map((q) => q.id))),
]);

/** Half the footing of a piece, tiles. */
const WIDE =
    /hut|cart|haystack|wreck|shelter|wall_|log_s|outcrop|ledge|crag|shelf|fallen|boulders|mossy|adit|spring|fold|slab|crag|old_snow|derrick|beehives|seat|fire$|sandstone_/,
  roomOf = (id: string) => (WIDE.test(id) ? 0.27 : LOW_LAND.has(id) ? 0.1 : 0.17);
/** What people made has one way round and one size. */
const MADE =
  /^(dressing|structures)\/|summit|stone_hut|adit|fold|trail_mark|isle\/(hut|shelter|fire|signpost|wreck)/;

/** Tiles a piece of a place may stand from its middle. */
const REACH = 2;
/** What a plant may stand on. */
const OPEN_LAND: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
]);
const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The table of tile (x, y), or none: only open land has one, dry, below the snow and off a wall. */
export function bookAt(map: GameMap, x: number, y: number): PlaceBook | undefined {
  if (!inside(map, x, y)) return;
  const i = y * map.w + x,
    t = map.terrain[i] as Terrain,
    climate: number = climateAtIndex(map, i);
  const rock = t === Terrain.Rock || t === Terrain.Mountain;
  if (t !== Terrain.Grass && t !== Terrain.Hill && t !== Terrain.Sand && !rock) return;
  if (map.biome[i] === Biome.Beach) return;
  const level = levelAt(map, x, y);
  if (level >= (BIOME_DEFS[climate]?.snowLevel ?? Infinity) - 0.5) return;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      const n = map.terrain[(y + dy) * map.w + x + dx] as Terrain;
      // a bank has plants of its own (riverBank.ts)
      if (n === Terrain.Water || n === Terrain.Ice) return;
    }
  if (onWall(map, x, y)) return;
  return (map.biome[i] === Biome.Mountain || level >= HIGH) &&
    climate !== Biome.Desert &&
    climate !== Biome.Mesa
    ? STONE_PLACES
    : BOOKS[climate];
}

function spotOf(map: GameMap, x: number, y: number): PlaceSpot {
  const s = { ...swells(x + map.originX, y + map.originY), wood: 0, stone: 0, water: 0 },
    level = levelAt(map, x, y);
  let bank = false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!(dx || dy) || !inside(map, x + dx, y + dy)) continue;
      const t = map.terrain[(y + dy) * map.w + x + dx] as Terrain;
      if (t === Terrain.Forest) s.wood++;
      else if (t === Terrain.Rock || t === Terrain.Mountain) s.stone++;
      else if (t === Terrain.Water) s.water++;
      if (levelAt(map, x + dx, y + dy) !== level) bank = true;
    }
  return { ...s, level, bank };
}

/** What is known of a map's places by tile: the place whose middle it is, or null. */
const known = new WeakMap<Uint8Array, Map<number, readonly IslePiece[] | null>>();

/** The rank of tile (x, y) among those that could hold a place; below 0 it cannot. */
function rankAt(map: GameMap, x: number, y: number) {
  const book = bookAt(map, x, y);
  if (!book?.places.length) return -1;
  const roll = hash2(x + map.originX, y + map.originY, map.seed + 3011);
  // high ground is mostly edges: what level spots it has come first there, then the edges
  return book === STONE_PLACES && !spotOf(map, x, y).bank ? 1 + roll : roll;
}
const ranks = new WeakMap<Uint8Array, Float32Array>();
function rankOf(map: GameMap, x: number, y: number) {
  let list = ranks.get(map.terrain);
  if (!list) ranks.set(map.terrain, (list = new Float32Array(map.w * map.h).fill(NaN)));
  const i = y * map.w + x;
  return Number.isNaN(list[i]) ? (list[i] = rankAt(map, x, y)) : list[i];
}

/** The pieces of the place whose middle is tile (x, y), wherever they stand, or null. */
export function placeAt(map: GameMap, x: number, y: number): readonly IslePiece[] | null {
  let list = known.get(map.terrain);
  if (!list) known.set(map.terrain, (list = new Map()));
  const i = y * map.w + x;
  let place = list.get(i);
  if (place === undefined) list.set(i, (place = layOut(map, x, y)));
  return place;
}
function layOut(map: GameMap, x: number, y: number): readonly IslePiece[] | null {
  const mine = rankOf(map, x, y);
  if (mine < 0) return null;
  const book = bookAt(map, x, y)!,
    { apart } = book;
  for (let dy = -apart; dy <= apart; dy++)
    for (let dx = -apart; dx <= apart; dx++) {
      // past the map's edge nothing is known yet: a place there would move this one later
      if (!inside(map, x + dx, y + dy)) return null;
      if ((dx || dy) && rankOf(map, x + dx, y + dy) > mine) return null;
    }
  const roll = (k: number) =>
    hash2((x + map.originX) * 3 + k, (y + map.originY) * 3 - k, map.seed + 3023 + k);
  if (roll(1) < book.empty) return null;
  const s = spotOf(map, x, y);
  // none on the edge of a level, where a hut would hang over it, but for what needs no room
  const fit = book.places.filter((p) => (p.edge || !s.bank) && p.fits(s));
  let r = roll(2) * fit.reduce((sum, p) => sum + p.weight, 0);
  const place = fit.find((p) => (r -= p.weight) < 0);
  if (!place) return null;
  return place.pieces
    .filter((_, k) => roll(10 + k) < (place.pieces[k].odds ?? 1))
    .map((p) => ({
      id: p.id,
      x: x + p.x,
      y: y + p.y,
      foam: false,
      ...(p.scale && { scale: p.scale }),
      ...(p.flip && { flip: true }),
    }));
}

/** What grows at the foot of a cliff and along its top, by the climate; the high country's own up high. */
const CLIFF_GREEN: Readonly<Record<number, readonly string[]>> = {
    [Biome.Taiga]: ['banks/juniper', 'props/fern_1', 'banks/heather', 'props/bush_2'],
  },
  CLIFF_PLAIN = [
    'banks/thornbush',
    'banks/grass_tall',
    'banks/ferns',
    'props/bush_2',
    'banks/shrub_white',
  ],
  CLIFF_HIGH = [
    'land_stone/dwarf_pine',
    'land_stone/alpine_rose',
    'banks/fern',
    'land_stone/pale_grass',
  ];
/** The plants of tile (x, y) beside a cliff (outcrop.ts): they stand clear of the rock itself. */
function cliffPlants(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [],
    level = levelAt(map, x, y),
    climate = climateAtIndex(map, y * map.w + x),
    wx = x + map.originX,
    wy = y + map.originY,
    list = level >= HIGH ? CLIFF_HIGH : (CLIFF_GREEN[climate] ?? CLIFF_PLAIN);
  // nothing grows in the snow
  if (level >= (BIOME_DEFS[climate]?.snowLevel ?? Infinity) - 1.5) return out;
  for (const axis of [0, 1] as const)
    for (const below of [true, false]) {
      // the step above this tile, and the one before it
      const sx = x - (below && !axis ? 1 : 0),
        sy = y - (below && axis ? 1 : 0);
      if (!inside(map, sx, sy) || !inside(map, sx + 1 - axis, sy + axis)) continue;
      const rise = levelAt(map, sx, sy) - levelAt(map, sx + 1 - axis, sy + axis);
      if (rise < 1 || rockiness(map, rise, { x: sx, y: sy, axis }) <= 0) continue;
      const roll = (n: number) =>
          hash2(wx * 5 + axis * 2 + n, wy * 5 + (below ? 1 : 0) - n, map.seed + 3091 + n),
        many =
          (below ? (rise > 1 ? 0.95 : 0.55) : rise > 1 ? 0.6 : 0.3) * (level >= HIGH ? 0.6 : 1);
      for (let i = 0; i < 2; i++) {
        if (roll(i) > many * (i ? 0.55 : 1)) continue;
        const t = (roll(2 + i) - 0.5) * 0.8,
          o = below ? -0.27 + 0.2 * roll(4 + i) : 0.06 + 0.12 * roll(4 + i);
        out.push({
          id: list[Math.floor(roll(6 + i) ** 1.4 * list.length)],
          x: x + (axis ? t : o),
          y: y + (axis ? o : t),
          foam: false,
          scale: 0.75 + 0.4 * roll(8 + i),
          ...(roll(10 + i) < 0.5 && { flip: true }),
        });
      }
    }
  return out;
}

/** What the drifts and places set on tile (x, y). */
export function placesFor(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  return setOn(map, x, y, ctx).map(twinned);
}
function setOn(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  if (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y)) return [];
  const book = bookAt(map, x, y),
    green = OPEN_LAND.has(map.terrain[y * map.w + x]) ? cliffPlants(map, x, y) : [];
  if (map.terrain[y * map.w + x] !== Terrain.Forest && !thinned(map, x, y))
    for (const p of map.props.get(y * map.w + x) ?? []) {
      const stone = stoneOf(map, x, y, p);
      if (stone) green.push({ ...stone, x: x + p.ox, y: y + p.oy, foam: false });
    }
  if (!book) return green;
  const i = y * map.w + x,
    level = levelAt(map, x, y),
    out: IslePiece[] = green,
    props = map.props.get(i) ?? [],
    free = (px: number, py: number, r: number) =>
      [-r, r].every((a) =>
        [-r, r].every((b) => {
          const tx = Math.round(px + a),
            ty = Math.round(py + b);
          return (
            inside(map, tx, ty) &&
            !ctx.occupied(tx, ty) &&
            !ctx.paved(tx, ty) &&
            !ctx.deck(tx, ty) &&
            levelAt(map, tx, ty) === level
          );
        }),
      ),
    clear = (id: string, px: number, py: number, list: readonly IslePiece[]) =>
      list.every(
        (o) => o === undefined || Math.hypot(o.x - px, o.y - py) >= roomOf(o.id) + roomOf(id),
      ) &&
      props.every((p) => {
        if (lonely(map, x, y, p)) return true;
        return (
          Math.hypot(x + p.ox - px, y + p.oy - py) >= roomOf(id) + (isTree(p.kind) ? 0.16 : 0.08)
        );
      });

  // the places first: the drifts keep clear of them
  const near: IslePiece[] = [];
  for (let dy = -REACH; dy <= REACH; dy++)
    for (let dx = -REACH; dx <= REACH; dx++)
      if (inside(map, x + dx, y + dy)) near.push(...(placeAt(map, x + dx, y + dy) ?? []));
  for (const p of near)
    if (Math.round(p.x) === x && Math.round(p.y) === y)
      if (free(p.x, p.y, Math.min(0.24, roomOf(p.id))) && clear(p.id, p.x, p.y, [])) out.push(p);
  // a tile the map itself has something on takes the pieces of a place, and no drift
  if (props.some((p) => !lonely(map, x, y, p))) return out;

  const s = spotOf(map, x, y),
    wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 7 + k, wy * 7 - k * 3, map.seed + 3041 + k),
    taken = [...near, ...green];
  book.drifts.forEach((d, q) => {
    const own = map.seed + 3061 + q * 17,
      n =
        surfaceNoise(wx / d.across + q * 3.7, wy / d.across - q * 5.1, own) * 0.72 +
        surfaceNoise(wx / d.across / 0.37, wy / d.across / 0.37, own + 1) * 0.28,
      deep =
        unit((n - above(d.land)) / 0.09) * (d.where ? Math.max(0, Math.min(1, d.where(s))) : 1);
    if (deep <= 0) return;
    const kind = Math.floor(
      Math.max(
        0,
        Math.min(
          0.999,
          (surfaceNoise(wx / d.across / 1.7 + 9.3, wy / d.across / 1.7 + 4.1, own + 2) - 0.2) / 0.6,
        ),
      ) * d.of.length,
    );
    for (let k = 0; k < Math.ceil(d.thick); k++) {
      const at = 20 + q * 40 + k * 7;
      if (roll(at) >= (deep * d.thick) / Math.ceil(d.thick)) continue;
      const stray = d.mixed ? Math.floor(roll(at + 1) * d.of.length) : roll(at + 1) < 0.1 ? 1 : 0,
        id = d.of[(kind + stray) % d.of.length],
        px = x + (roll(at + 2) - 0.5) * 0.92,
        py = y + (roll(at + 3) - 0.5) * 0.92;
      // they stand in clumps within the stretch, not each as far from the next
      if (surfaceNoise((px + map.originX) / 1.25, (py + map.originY) / 1.25, own + 3) < 0.46)
        continue;
      if (!clear(id, px, py, taken) || !free(px, py, 0.08)) continue;
      const [lo, hi] = d.size ?? [0.8, 1.15],
        piece: IslePiece = { id, x: px, y: py, foam: false, scale: lo + (hi - lo) * roll(at + 4) };
      if (!MADE.test(id) && !STONY.test(id) && roll(at + 5) < 0.5) piece.flip = true;
      out.push(piece);
      taken.push(piece);
    }
  });
  return out;
}
/** The value the drifts' noise is above on a share of the land, measured: share, value. */
const ABOVE = [
  [0, 0.95],
  [0.02, 0.831],
  [0.05, 0.778],
  [0.1, 0.725],
  [0.15, 0.685],
  [0.2, 0.652],
  [0.3, 0.597],
  [0.4, 0.547],
  [0.5, 0.5],
  [1, 0],
] as const;
function above(land: number) {
  let k = 1;
  while (k < ABOVE.length - 1 && ABOVE[k][0] < land) k++;
  const [a, u] = ABOVE[k - 1],
    [b, v] = ABOVE[k];
  return u + ((v - u) * (land - a)) / (b - a);
}
/** Its light shows which way round it is. */
const STONY =
  /rock|crag|blocks|scree|snow|boulder|stone|cairn|slab|pair|trio|cluster|outcrop|split|cactus_\d|props\//;

/** The land's own stones in place of the map's rocks and boulders, whose stone is another. */
const STONES: Partial<Record<PropKind, readonly string[]>> = {
  rock: ['land_stone/stones', 'land_stone/mossy', 'land_stone/stones'],
  boulder: ['land_stone/blocks', 'land_stone/crag', 'land_stone/mossy'],
};
function stoneOf(map: GameMap, x: number, y: number, p: PropInstance) {
  const list = STONES[p.kind],
    climate = climateAtIndex(map, y * map.w + x);
  if (!list || climate === Biome.Desert || climate === Biome.Mesa) return;
  const roll = hash2(
    Math.round((x + map.originX + p.ox) * 16),
    Math.round((y + map.originY + p.oy) * 16),
    map.seed + 3067,
  );
  return { id: list[Math.floor(roll * list.length)], scale: 0.42 + 0.22 * ((roll * 7) % 1) };
}

/** The same for the river's stones in the tables of the open land: by a river they stay as they are. */
const TWIN: Readonly<Record<string, readonly [string, number]>> = {
  'banks/boulder': ['land_stone/crag', 0.5],
  'banks/pair': ['land_stone/blocks', 0.52],
  'banks/rock_s': ['land_stone/stones', 0.5],
};
function twinned(p: IslePiece): IslePiece {
  const own = TWIN[p.id];
  return own ? { ...p, id: own[0], scale: (p.scale ?? 1) * own[1] } : p;
}

/** The small things the map itself strews over open land, which the drifts take the place of. */
const STREWN: ReadonlySet<PropKind> = new Set<PropKind>([
  ...(['stump', 'log', 'fern', 'mushrooms', 'heather', 'dryshrub', 'flowers', 'bush'] as const),
  ...(['rock', 'boulder'] as const),
]);
/** The share of them that shows, all in the same stretches. */
const KEPT = 0.3;
/**
 * Whether a small thing of the map's own on open land is not drawn: they lie evenly over the whole
 * country, so only those in some stretches show. The prop itself stays as it is.
 */
export function lonely(map: GameMap, x: number, y: number, p: PropInstance) {
  if (!STREWN.has(p.kind) || map.terrain[y * map.w + x] === Terrain.Forest) return false;
  if (stoneOf(map, x, y, p)) return true;
  return thinned(map, x, y);
}
/** Whether the stretch round tile (x, y) keeps the map's own small things to itself. */
function thinned(map: GameMap, x: number, y: number) {
  const wx = x + map.originX,
    wy = y + map.originY,
    n = surfaceNoise(wx / 7 + 3.3, wy / 7 - 8.7, map.seed + 3037);
  return hash2(wx, wy, map.seed + 3039) > KEPT * 2.6 * unit((n - 0.46) / 0.16);
}
