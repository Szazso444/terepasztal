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
import type { LandscapeMap } from '../landscapeModel';
import type { BankContext } from '../riverBank';
import type { IslePiece } from '../isle';
import { hollowAt } from '../mesaRock';
import { onWall } from '../scatter';
import { surfaceNoise } from '../terrainMaterials';
import { treeStands } from '../treeGround';
import { swells } from './ground';
import { atFoot, inMesa, inWash, lushAt, wallsBehind, washBeside } from './mesaLush';
import { TURNS, mesaPicture } from './mesaProps';
import { siteAt, tiedTo, type Site } from './mesaSites';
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
  /** the foot of a wall: two tiles off toward -x (toward -y) the land stands higher */
  wallX: boolean;
  wallY: boolean;
  /** the bed of a dry wash, and a tile beside one */
  wash: boolean;
  rim: boolean;
  /** how much grows there in the red country, 0 to 1 (mesaLush.ts); 0 elsewhere */
  lush: number;
  /** how deep it lies in a sandy hollow of one of its tables, 0 to 1 (mesaRock.ts) */
  hollow: number;
}

/** Plants (or stones) of a few kinds that stand together. */
export interface Drift {
  /** pictures, `<atlas group>/<name>`: a stretch has one of them, and a few strays of the next */
  of: readonly string[];
  /**
   * no gaps within a stretch, and the kinds go round from tile to tile, so that no two neighbours are
   * the same picture
   */
  apart?: true;
  /** with `apart`: they stand in clumps all the same */
  clumped?: true;
  /** and how high the noise of the clumps must stand there, 0 to 1: the higher, the fewer and the denser */
  clump?: number;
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
  /** whether it fits a tile */
  fits: (s: PlaceSpot) => boolean;
  pieces: readonly PlacePiece[];
  /** its first so many pieces belong together: it stands only where all of them have room */
  whole?: number;
}
/** What a biome's table gives. */
export interface PlaceBook {
  /** no two places stand closer than this many tiles (2 to 9) */
  apart: number;
  /** the share of the spots so found that stay empty, so that they are no lattice */
  empty: number;
  places: readonly Place[];
  /** places set out a square of country at a time instead (mesaSites.ts) */
  sites?: readonly Site[];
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

/** What stands tall in a drift. */
const UPRIGHT = /saguaro|juniper|rockfall|red_boulders/;
/** What the map sets there that is as tall. */
const BROAD_LOW = /^land_mesa\/(prickly|pear|barrel|agave|yucca|sage|ocotillo)/;
const TALL: ReadonlySet<PropKind> = new Set<PropKind>(['cactus', 'deadtree']);
/** Whether something tall at (x, y) stands before or behind `o` in the picture, so that one covers the other. */
const crosses = (o: { x: number; y: number }, x: number, y: number) =>
  Math.abs(o.x - o.y - x + y) < 0.6 && Math.abs(o.x + o.y - x - y) < 3;
/** What lies low: a plant or a stone of a drift; behind rails it lies on the ground (riverBankView.ts). */
export const LOW_LAND: ReadonlySet<string> = new Set(
  Object.values(PLACE_BOOKS)
    .flatMap((b) => b.drifts.flatMap((d) => d.of))
    .filter((id) => !UPRIGHT.test(id)),
);

/** Every picture a table uses. */
export const LAND_PICTURES: ReadonlySet<string> = new Set([
  ...Object.values(PLACE_BOOKS).flatMap((b) => b.drifts.flatMap((d) => d.of)),
  ...Object.values(PLACE_BOOKS).flatMap((b) => b.places.flatMap((p) => p.pieces.map((q) => q.id))),
  ...MESA_PLACES.sites!.flatMap((p) => [p.pieces, ...(p.or ?? [])].flat().map((q) => q.id)),
]);

/** Half the footing of a piece, tiles. */
const WIDE =
    /hut|cart|haystack|wreck|shelter|wall_|log_s|outcrop|ledge|crag|shelf|fallen|boulders|mossy|derrick|beehives|seat|fire$|sandstone_|hoodoos|rockfall|rock_arch|rock_tower|adit|tilted|camp$|water_tower/,
  roomOf = (id: string) =>
    WIDE.test(id) ? 0.27 : ROOMY.test(id) ? 0.3 : LOW_LAND.has(id) ? 0.1 : 0.17;
/** Plants of the red country that stand each by itself. */
const ROOMY =
  /^land_mesa\/(towers|blocks|sage|prickly|yucca|agave|ocotillo|barrel|pear|juniper|twisted|bleached|saguaro)/;
/** What people made has one way round and one size. */
const MADE = /^(dressing|structures)\/|isle\/(hut|shelter|fire|signpost|wreck)/;

/** Tiles a piece of a place may stand from its middle. */
const REACH = 2;
const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The table of tile (x, y), or none: only open land has one, dry, below the snow and off a wall. */
export function bookAt(map: GameMap, x: number, y: number): PlaceBook | undefined {
  if (!inside(map, x, y)) return;
  const i = y * map.w + x,
    t = map.terrain[i] as Terrain,
    climate: number = climateAtIndex(map, i);
  if (t !== Terrain.Grass && t !== Terrain.Hill && t !== Terrain.Sand) return;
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
  return level >= HIGH && climate !== Biome.Desert && climate !== Biome.Mesa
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
  const wall = (dx: number, dy: number) =>
    inside(map, x + dx, y + dy) && levelAt(map, x + dx, y + dy) - level > 1;
  return {
    ...{ ...s, level, bank, wallX: wall(-2, 0), wallY: wall(0, -2) },
    ...{ wash: inWash(map, x, y), rim: washBeside(map, x, y), lush: lushAt(map, x, y) },
    hollow: level > 0 && inMesa(map, x, y) ? hollowAt(x + map.originX, y + map.originY) : 0,
  };
}

/** What is known of a map's places by tile: the place whose middle it is, or null. */
const known = new WeakMap<Uint8Array, Map<number, readonly IslePiece[] | null>>();

/** The rank of tile (x, y) among those that could hold a place; below 0 it cannot. */
function rankAt(map: GameMap, x: number, y: number) {
  const book = bookAt(map, x, y);
  if (!book?.places.length) return -1;
  return hash2(x + map.originX, y + map.originY, map.seed + 3011);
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
  if (place === undefined && inMesa(map, x, y))
    list.set(
      i,
      (place =
        siteAt(map, MESA_PLACES.sites!, x, y)?.map(({ piece: p, needs }) => ({
          id: p.id,
          x: x + p.x,
          y: y + p.y,
          foam: false,
          ...(p.scale && { scale: p.scale }),
          ...(p.flip && { flip: true }),
          ...(needs && { needs }),
        })) ?? null),
    );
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
  // none on the edge of a level: a hut would hang over it
  if (s.bank || s.wash) return null;
  const fit = book.places.filter((p) => p.fits(s) && hasRoom(map, x, y, p));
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

/** The nearest piece of a place within a few tiles of (x, y) whose picture is one of `what`. */
export function pieceNear(map: GameMap, x: number, y: number, what: RegExp) {
  let best: { x: number; y: number } | null = null,
    least = Infinity;
  for (let dy = -FIND; dy <= FIND; dy++)
    for (let dx = -FIND; dx <= FIND; dx++) {
      if (dx * dx + dy * dy >= least + 4 || !inside(map, x + dx, y + dy)) continue;
      for (const p of placeAt(map, x + dx, y + dy) ?? []) {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < least && what.test(p.id)) {
          least = d;
          best = { x: p.x, y: p.y };
        }
      }
    }
  return best;
}
const FIND = 14;

/** Whether the pieces of place `p` that belong together have room round tile (x, y). */
function hasRoom(map: GameMap, x: number, y: number, p: Place) {
  const level = levelAt(map, x, y);
  return p.pieces.slice(0, p.whole ?? 0).every((q) => {
    const px = x + q.x,
      py = y + q.y,
      tx = Math.round(px),
      ty = Math.round(py);
    if (!bookAt(map, tx, ty) || inWash(map, tx, ty) || levelAt(map, tx, ty) !== level) return false;
    return (map.props.get(ty * map.w + tx) ?? []).every(
      (o) =>
        lonely(map, tx, ty, o) ||
        Math.hypot(tx + o.ox - px, ty + o.oy - py) >= roomOf(q.id) + (isTree(o.kind) ? 0.16 : 0.08),
    );
  });
}

/** What is tall and broad enough to hide a track behind it. */
const HIDES =
  /^land_mesa\/(hoodoo|towers|rock_arch|rockfall|tilted|red_ledge|water_tower|windpump|adit|rock_tower|blocks|wagon|saguaro_stand|twisted|juniper)/;
/** What reaches over a second tile as well (worldRenderer.ts looks two tiles on for it: `HIDE_REACH`). */
const TOWERS = /^land_mesa\/(hoodoo|towers|rock_arch|rock_tower|water_tower|windpump)/;
const BEHIND = [
    [-1, 0],
    [0, -1],
    [-1, -1],
  ] as const,
  FURTHER = [
    [-2, -1],
    [-1, -2],
    [-2, -2],
  ] as const;
/** How many tiles before a building or a track something stands that may have to give way to it. */
export const HIDE_REACH = 2;

const N8 = [-1, 0, 1].flatMap((a) => [-1, 0, 1].map((b) => [a, b] as const));
/**
 * The tile most of a tile off a piece, on the side (a, b); up on a table twice as far to the back, as
 * there it stands before what lies lower behind it.
 */
const reach = (p: { x: number; y: number }, a: number, b: number, level: number) => {
  const far = level > 0 && a <= 0 && b <= 0 ? 1.6 : 0.8;
  return [Math.round(p.x + a * far), Math.round(p.y + b * far)] as const;
};
const OWN = /^land_mesa\//;
const LOOSE = /^land_mesa\/(blocks_|juniper|twisted|tilted)/;
const builtOn = (i: number, w: number, ctx: BankContext) =>
  ctx.occupied(i % w, Math.floor(i / w)) || ctx.paved(i % w, Math.floor(i / w));
/** What is broad, what stands for it beside a track, and snow on the ground. */
const BROAD = /^land_mesa\/(blocks_|juniper|twisted|bleached|sage|prickly|yucca)/,
  TUFTS = ['land_mesa/tuft_b', 'land_mesa/agave_small', 'land_mesa/tuft_e'],
  MAT = /^land_mesa\/(snow|trodden)_/,
  /** What spreads wide over the ground: it keeps off the water with all of itself. */
  WIDELY = /^land_mesa\/(tuft|sage|prickly|yucca|agave|ocotillo|barrel|pear)/;
/** Whether the ground is dry at (x, y) and `r` tiles round it. */
const dry = (map: GameMap, x: number, y: number, r: number) =>
  [
    [0, 0],
    [r, 0],
    [-r, 0],
    [0, r],
    [0, -r],
  ].every(([a, b]) => treeStands(map as LandscapeMap, x + a, y + b));
/** Open red ground right at the water, where the river's own bank has only stones. */
const besideWater = (map: GameMap, x: number, y: number) =>
  inMesa(map, x, y) &&
  map.terrain[y * map.w + x] === Terrain.Sand &&
  !onWall(map, x, y) &&
  N8.some(
    ([dx, dy]) =>
      inside(map, x + dx, y + dy) && map.terrain[(y + dy) * map.w + x + dx] === Terrain.Water,
  );
/** The tiles of the red country whose things are tied to tile (x, y): a wire over it (mesaSites.ts). */
export const tiedToTile = (map: GameMap, x: number, y: number) =>
  tiedTo(map, MESA_PLACES.sites!, x, y);

/** What snow keeps behind, on its right. */
const LEE =
  /^land_mesa\/(blocks|tilted|juniper|twisted|sage|prickly|yucca|hoodoo|towers|rock_|red_ledge|wagon|water)/;
/**
 * The snow in the lee of what stands on tile (x, y), seen in winter alone (seasonCoat.ts). What lies at
 * the walls and on the terraces is in the ground (mesaSnow.ts).
 */
function snowOn(map: GameMap, x: number, y: number, out: IslePiece[]) {
  const roll = (a: number, b: number, k: number) =>
      hash2(Math.round((a + map.originX) * 16), Math.round((b + map.originY) * 16), map.seed + k),
    lay = (id: string, px: number, py: number, scale: number) =>
      out.push({ id: `land_mesa/${id}`, x: px, y: py, foam: false, flat: true, scale });
  for (const p of [...out]) {
    if (p.flat || !LEE.test(p.id) || roll(p.x, p.y, 3401) < 0.25) continue;
    const big = /blocks|tilted|hoodoo|towers|rock_|ledge|wagon|water/.test(p.id) ? 1.35 : 0.85,
      off = 0.13 * big;
    lay(
      `snow_lee_${'abcd'[Math.floor(roll(p.x, p.y, 3403) * 4)]}`,
      Math.min(x + 0.49, p.x + off),
      Math.max(y - 0.49, p.y - off),
      big * (p.scale ?? 1),
    );
  }
}

/** What the drifts and places set on tile (x, y). */
export function placesFor(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  // the foot of the red country's walls and its shores are thick with growth, clear of rock and water
  const foot = atFoot(map, x, y),
    shore = !foot && besideWater(map, x, y),
    book = bookAt(map, x, y) ?? (foot || shore ? MESA_PLACES : undefined);
  if (!book) return [];
  if (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y)) return [];
  const i = y * map.w + x,
    level = levelAt(map, x, y),
    out: IslePiece[] = [],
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
      !(UPRIGHT.test(id) && list.some((o) => UPRIGHT.test(o.id) && crosses(o, px, py))) &&
      props.every((p) => {
        if (lonely(map, x, y, p)) return true;
        return (
          Math.hypot(x + p.ox - px, y + p.oy - py) >= roomOf(id) + (isTree(p.kind) ? 0.16 : 0.08)
        );
      });

  // the places first: the drifts keep clear of them
  const near: IslePiece[] = [],
    // and nothing tall of theirs covers a cactus of the map's own
    tall: { x: number; y: number }[] = [];
  for (let dy = -REACH; dy <= REACH; dy++)
    for (let dx = -REACH; dx <= REACH; dx++)
      if (inside(map, x + dx, y + dy)) {
        near.push(...(placeAt(map, x + dx, y + dy) ?? []));
        for (const p of inMesa(map, x, y) ? (map.props.get((y + dy) * map.w + x + dx) ?? []) : [])
          if (TALL.has(p.kind) && !lonely(map, x + dx, y + dy, p))
            tall.push({ x: x + dx + p.ox, y: y + dy + p.oy });
      }
  const s = spotOf(map, x, y);
  // what is built or laid on a tile just behind would be hidden by something tall here
  const built = (list: readonly (readonly [number, number])[]) =>
      list.some(([dx, dy]) => ctx.occupied(x + dx, y + dy)),
    behind = built(BEHIND),
    hides = (id: string) => (behind && HIDES.test(id)) || (TOWERS.test(id) && built(FURTHER));
  for (const p of near)
    // a wash that runs carries off what stands in it
    if (
      Math.round(p.x) === x &&
      Math.round(p.y) === y &&
      !s.wash &&
      // the red country's things stay in it
      !(OWN.test(p.id) && !inMesa(map, x, y)) &&
      !hides(p.id) &&
      // a loose group is broader than its tile: none of it lies over a track
      !(LOOSE.test(p.id) && N8.some(([a, b]) => ctx.occupied(...reach(p, a, b, level)))) &&
      !p.needs?.some((n) => builtOn(n, map.w, ctx)) &&
      free(p.x, p.y, foot ? 0.02 : Math.min(0.24, roomOf(p.id))) &&
      (p.needs || clear(p.id, p.x, p.y, []))
    )
      out.push(MAT.test(p.id) ? { ...p, flat: true } : p);
  // the shadow of what the map set there, where the land has a picture of its own for it
  for (const p of props) {
    const own = lonely(map, x, y, p) ? null : mesaPicture(map, x, y, p);
    if (own)
      out.push({
        id: own.key,
        x: x + p.ox,
        y: y + p.oy,
        foam: false,
        shadow: true,
        scale: own.scale,
      });
  }
  // a broad thicket would lie over what is built beside it: a tuft stands there instead
  const crowded = N8.some(([dx, dy]) => ctx.occupied(x + dx, y + dy));
  if (book === MESA_PLACES) snowOn(map, x, y, out);
  // a tile the map itself has something on takes the pieces of a place, and no drift
  if (props.some((p) => !lonely(map, x, y, p))) return out;

  const wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 7 + k, wy * 7 - k * 3, map.seed + 3041 + k),
    taken = [...near];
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
    const back = foot ? wallsBehind(map, x, y) : null,
      flat = MAT.test(d.of[0]);
    for (let k = 0; k < Math.ceil(d.thick); k++) {
      const at = 20 + q * 40 + k * 7;
      if (roll(at) >= (deep * d.thick) / Math.ceil(d.thick)) continue;
      const stray = d.mixed ? Math.floor(roll(at + 1) * d.of.length) : roll(at + 1) < 0.1 ? 1 : 0,
        // one further on each tile to the right and two on the next row: neighbours always differ
        turn = d.apart ? wx + 2 * wy + 4 * k + q : kind + stray,
        px = x + (back?.x ? roll(at + 2) * 0.42 : (roll(at + 2) - 0.5) * 0.92),
        py = y + (back?.y ? roll(at + 3) * 0.42 : (roll(at + 3) - 0.5) * 0.92);
      let id = d.of[((turn % d.of.length) + d.of.length) % d.of.length];
      if (crowded && BROAD.test(id)) id = TUFTS[Math.floor(roll(at + 1) * TUFTS.length)];
      // they stand in clumps within the stretch, not each as far from the next
      if (
        (!d.apart || d.clumped) &&
        surfaceNoise((px + map.originX) / 1.25, (py + map.originY) / 1.25, own + 3) <
          (d.clump ?? 0.46)
      )
        continue;
      if (hides(id) || (!flat && !clear(id, px, py, taken)) || !free(px, py, foot ? 0.02 : 0.08))
        continue;
      if (UPRIGHT.test(id) && tall.some((o) => crosses(o, px, py))) continue;
      // a low cactus or shrub right behind or before a tall one would seem to grow on it
      if (
        BROAD_LOW.test(id) &&
        [...tall, ...taken.filter((o) => UPRIGHT.test(o.id))].some((o) => crosses(o, px, py))
      )
        continue;
      if (shore && !dry(map, px, py, WIDELY.test(id) ? 0.36 : 0.06)) continue;
      const [lo, hi] = d.size ?? [0.8, 1.15],
        piece: IslePiece = { id, x: px, y: py, foam: false, scale: lo + (hi - lo) * roll(at + 4) };
      if (
        !MADE.test(id) &&
        !STONY.test(id) &&
        (TURNS.test(id) || !id.startsWith('land_mesa/')) &&
        roll(at + 5) < 0.5
      )
        piece.flip = true;
      if (flat) piece.flat = true;
      else taken.push(piece);
      out.push(piece);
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
const STONY = /rock|boulder|stone|cairn|slab|pair|trio|cluster|outcrop|split|cactus_\d|props\//;

/** The small things the map itself strews over open land, which the drifts take the place of. */
const STREWN: ReadonlySet<PropKind> = new Set<PropKind>([
  ...(['stump', 'log', 'fern', 'mushrooms', 'heather', 'dryshrub', 'flowers', 'bush'] as const),
]);
/** And in the red country these. */
const RED: ReadonlySet<PropKind> = new Set<PropKind>(['cactus', 'boulder', 'deadtree']);
/** The share of them that shows, all in the same stretches. */
const KEPT = 0.3;
/**
 * Whether a small thing of the map's own on open land is not drawn: they lie evenly over the whole
 * country, so only those in some stretches show. The prop itself stays as it is.
 */
export function lonely(map: GameMap, x: number, y: number, p: PropInstance) {
  // in the red country what the map strews shows only where something grows, and nothing of it in a
  // wash or on its rim, where the next flood would take it
  if (inMesa(map, x, y))
    return (
      (STREWN.has(p.kind) || RED.has(p.kind)) &&
      map.terrain[y * map.w + x] !== Terrain.Forest &&
      (lushAt(map, x, y) < (p.kind === 'boulder' ? 0.12 : 0.3) ||
        (p.kind === 'cactus' && besideWater(map, x, y)) ||
        inWash(map, x, y) ||
        washBeside(map, x, y))
    );
  if (!STREWN.has(p.kind) || map.terrain[y * map.w + x] === Terrain.Forest) return false;
  const wx = x + map.originX,
    wy = y + map.originY,
    n = surfaceNoise(wx / 7 + 3.3, wy / 7 - 8.7, map.seed + 3037);
  return hash2(wx, wy, map.seed + 3039) > KEPT * 2.6 * unit((n - 0.46) / 0.16);
}
