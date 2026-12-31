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
import type { LandscapeMap } from '../landscapeModel';
import { onWall, scatterFor } from '../scatter';
import { paintedWater, surfaceNoise } from '../terrainMaterials';
import { swells } from './ground';
import { bankPlants } from './bankPlants';
import { rockiness } from './outcrop';
import { DESERT_PLACES } from './places/desert';
import { FOREST_PLACES } from './places/forest';
import { MESA_PLACES } from './places/mesa';
import { edgeOf, onLand, parcelAt } from './meadows';
import { PLAINS_PLACES } from './places/plains';
import { STONE_PLACES } from './places/stone';
import { SWAMP_PLACES } from './places/swamp';
import { TAIGA_PLACES } from './places/taiga';
import { beforeHut, inWell, marshPicture, rockBehind, wetAt } from './wells';

/** What a table's rules are told of a tile. */
export interface PlaceSpot {
  /** the world's seed, and the tile in it */
  seed: number;
  wx: number;
  wy: number;
  /** the ground's form as ground.ts has it: -1 in a hollow, 1 on a rise, and its three swells */
  form: number;
  big: number;
  mid: number;
  small: number;
  /** how many of the eight tiles round it are wood, stone (rock or mountain) and water */
  wood: number;
  stone: number;
  water: number;
  /** and how many of them have a tree of the map's own on open ground */
  trees: number;
  /** how much of the land within three tiles is wood, 0 to 1 */
  grove: number;
  /** no wood stands close before it, on the camera's side, that would hide a place */
  open: boolean;
  /** its climate goes on for three tiles on every side, so its ground is all its own */
  deep: boolean;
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
  /** it is ground (a trodden patch) and lies under everything */
  flat?: boolean;
  /**
   * of a `plan`: the feet, in world tiles, of the pieces beside it in a row (a hedge). Where one of
   * them gives way this one is the end, and smaller
   */
  row?: readonly (readonly [number, number])[];
  /** it stands only between its neighbours: with one of them gone this is put there instead, or nothing */
  tied?: string;
  /** of a `plan`: it stands only where the map's own things have the place of each of these */
  unless?: readonly (readonly [number, number])[];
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
  /** its first so many pieces belong together: it stands only where all of them have room */
  whole?: number;
}
/** What a biome's table gives. */
export interface PlaceBook {
  /** no two places stand closer than this many tiles (2 to 9) */
  apart: number;
  /** the share of the spots so found that stay empty, so that they are no lattice */
  empty: number;
  /** where one may stand at all; asked before the spots are chosen, so none is lost to a tile without room */
  room?: (s: PlaceSpot) => boolean;
  places: readonly Place[];
  /** clear tiles that its places and its plan leave round whatever is built or laid; none when left out */
  clear?: number;
  /** neighbouring stretches of country never draw the same place */
  varied?: boolean;
  drifts: readonly Drift[];
  /**
   * What the biome sets out by a plan of its own (hedges round a parcel): the pieces whose feet are on
   * world tile (wx, wy), in world tiles. They come before the drifts and after the places.
   */
  plan?: (seed: number, wx: number, wy: number) => readonly PlacePiece[];
  /** every picture `plan` uses */
  planned?: readonly string[];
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
const UPRIGHT = /^land_swamp\/(alder|willow_grey)/;
/** What is tall and broad enough to hide a track behind it. */
const HIDES = /^land_swamp\/(hut|alder|cypress|deadtree|willow|nest)/;
/** What lies low: a plant or a stone of a drift; behind rails it lies on the ground (riverBankView.ts). */
export const LOW_LAND: ReadonlySet<string> = new Set(
  Object.values(PLACE_BOOKS)
    .flatMap((b) => [...b.drifts.flatMap((d) => d.of), ...(b.planned ?? [])])
    .filter((id) => !UPRIGHT.test(id)),
);

/** What stands out from far off: drawn in the far view too (riverBankView.ts). */
export const FAR_LAND = /^land_plains\/(hedge|lime|willow|tree_young|fold)/;

/** Every picture a table uses. */
export const LAND_PICTURES: ReadonlySet<string> = new Set([
  ...Object.values(PLACE_BOOKS).flatMap((b) => b.drifts.flatMap((d) => d.of)),
  'land_under/uncut',
  ...Object.values(PLACE_BOOKS).flatMap((b) => b.places.flatMap((p) => p.pieces.map((q) => q.id))),
]);

/** Half the footing of a piece, tiles. */
const WIDE =
    /hut|cart|haystack|wreck|shelter|wall_|log_s|outcrop|ledge|crag|shelf|fallen|boulders|mossy|adit|fold|slab|old_snow|derrick|beehives|seat|fire$|sandstone_|kiln|spring|woodcutter|giant|hollow|oak_old|tree_young|(props|land_forest)\/(tree|birch|apple|oak|beech|maple)/,
  roomOf = (id: string) => (WIDE.test(id) ? 0.27 : LOW_LAND.has(id) ? 0.1 : 0.17);
/** What people made has one way round and one size. */
const MADE =
  /^(dressing|structures)\/|\/(rail_|gate_|post|log_trough)|summit|stone_hut|adit|fold|trail_mark|isle\/(hut|shelter|fire|signpost|wreck)/;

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
  onLand(map);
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

/** The tiles before one whose trees reach up over it on the screen. */
const BEFORE = [
  [1, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
  [3, 2],
  [2, 3],
  [3, 3],
] as const;
function spotOf(map: GameMap, x: number, y: number): PlaceSpot {
  const wx = x + map.originX,
    wy = y + map.originY,
    s = { ...swells(wx, wy), seed: map.seed, wx, wy, wood: 0, stone: 0, water: 0, trees: 0 },
    level = levelAt(map, x, y);
  let bank = false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!(dx || dy) || !inside(map, x + dx, y + dy)) continue;
      const t = map.terrain[(y + dy) * map.w + x + dx] as Terrain;
      if (t === Terrain.Forest) s.wood++;
      else if (t === Terrain.Rock || t === Terrain.Mountain) s.stone++;
      else if (t === Terrain.Water) s.water++;
      if (
        t === Terrain.Grass &&
        map.props.get((y + dy) * map.w + x + dx)?.some((p) => isTree(p.kind))
      )
        s.trees++;
      if (levelAt(map, x + dx, y + dy) !== level) bank = true;
    }
  let trees = 0;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++)
      if (inside(map, x + dx, y + dy) && map.terrain[(y + dy) * map.w + x + dx] === Terrain.Forest)
        trees++;
  const open = !BEFORE.some(
    ([dx, dy]) =>
      inside(map, x + dx, y + dy) && map.terrain[(y + dy) * map.w + x + dx] === Terrain.Forest,
  );
  const own = climateAtIndex(map, y * map.w + x),
    deep = [-3, 3].every(
      (d) =>
        inside(map, x + d, y) &&
        inside(map, x, y + d) &&
        climateAtIndex(map, y * map.w + x + d) === own &&
        climateAtIndex(map, (y + d) * map.w + x) === own,
    );
  return {
    ...s,
    open,
    deep,
    grove: trees / 48,
    level,
    bank,
  };
}

/** What is known of a map's places by tile: the place whose middle it is, or null. */
const known = new WeakMap<Uint8Array, Map<number, readonly IslePiece[] | null>>();

/** The rank of tile (x, y) among those that could hold a place; below 0 it cannot. */
function rankAt(map: GameMap, x: number, y: number) {
  const book = bookAt(map, x, y);
  if (!book?.places.length) return -1;
  const s = spotOf(map, x, y);
  if (book.room && !book.room(s)) return -1;
  const roll = hash2(x + map.originX, y + map.originY, map.seed + 3011);
  // high ground is mostly edges: what level spots it has come first there, then the edges
  return book === STONE_PLACES && !s.bank ? 1 + roll : roll;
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
/** What of the marsh has plants gathered at its foot, and which. */
const SEATED = /^land_swamp\/(alder|cypress|deadtree|willow|nest|stump|log_|boat)/;
const AT_FOOT = ['sedge_small', 'iris', 'sedge', 'marigold', 'cattail', 'sedge_small', 'marigold'];
/** The plants at the foot of `p`, most of them on the camera's side. */
function seated(p: IslePiece, roll: (n: number) => number): IslePiece[] {
  if (!SEATED.test(p.id)) return [];
  const out: IslePiece[] = [],
    wide = 0.3 * (p.scale ?? 1);
  [
    [1, 0.15],
    [0.1, 1.05],
    [0.75, 0.75],
    [-0.75, 0.6],
    [0.55, -0.7],
  ].forEach(([a, b], n) => {
    if (roll(n) > 0.68) return;
    const r = roll(n + 5);
    out.push({
      id: `land_swamp/${AT_FOOT[Math.floor(r * AT_FOOT.length)]}`,
      x: p.x + a * wide + (((r * 13) % 1) - 0.5) * 0.12,
      y: p.y + b * wide + (((r * 29) % 1) - 0.5) * 0.12,
      foam: false,
      scale: 0.6 + 0.4 * ((r * 41) % 1),
      ...((r * 7) % 1 < 0.5 && { flip: true }),
    });
  });
  return out;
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
  const fit = book.places.filter((p) => (p.edge || !s.bank) && p.fits(s) && hasRoom(map, x, y, p));
  // in a `varied` table two places side by side are never drawn alike: the draw steps on by a fifth
  // from one stretch of five tiles to the next
  const step = (v: number) => Math.floor(v / 5),
    draw = book.varied
      ? ((((step(x + map.originX) + 2 * step(y + map.originY)) * 0.2 + 0.1) % 1) + 1) % 1
      : roll(2);
  let r = draw * fit.reduce((sum, p) => sum + p.weight, 0);
  const place = fit.find((p) => (r -= p.weight) < 0);
  if (!place) return null;
  const laid = place.pieces
    .filter((_, k) => roll(10 + k) < (place.pieces[k].odds ?? 1))
    .map((p) => ({
      id: p.id,
      x: x + p.x,
      y: y + p.y,
      foam: false,
      ...(p.scale && { scale: p.scale }),
      ...(p.flip && { flip: true }),
      ...(p.flat && { flat: true }),
    }));
  return laid.flatMap((p, k) => [p, ...seated(p, (n) => roll(60 + k * 9 + n))]);
}

/** Whether tile (x, y) lies before a place, toward the camera, near enough for a tree on it to hide it. */
export const hidesPlace = (map: GameMap, x: number, y: number) =>
  BEFORE.some(([dx, dy]) => inside(map, x - dx, y - dy) && !!placeAt(map, x - dx, y - dy));

const GREEN = new Set<number>([Biome.Plains, Biome.Forest, Biome.Taiga, Biome.Swamp]);
/** Tiles from green land within which nothing of the open desert stands. */
const EDGE = 3;
/** Whether tile (x, y) lies on the strip where the desert and green land meet. */
export function dryEdge(map: GameMap, x: number, y: number) {
  for (let dy = -EDGE; dy <= EDGE; dy++)
    for (let dx = -EDGE; dx <= EDGE; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      const i = (y + dy) * map.w + x + dx,
        t = map.terrain[i];
      if ((t === Terrain.Grass || t === Terrain.Forest) && GREEN.has(climateAtIndex(map, i)))
        return true;
    }
  return false;
}
/** What belongs to the open desert, and what stands on that strip in its place. */
const DESERTS =
  /cactus|acacia|agave|^(?!land_swamp).*deadtree|^(?!land_(swamp|taiga|forest)).*(dead_|snag)/;
const edged = (p: IslePiece): IslePiece =>
  DESERTS.test(p.id) ? { ...p, id: 'isle/dunegrass_tuft', scale: 0.8 } : p;

/** What people use, and how far round it, in tiles, the ground is worn. */
const WORN: readonly [RegExp, number][] = [
  [/kiln|\/hut/, 1.15],
  [/woodcutter|spring|log_stack/, 0.95],
  [/woodpile|bench|high_seat|sledge|handcart/, 0.7],
];
/**
 * For the ground's painter: what has worn it, by the tile a place is the middle of. It has the
 * tiles' levels apart from the map, in `levels`.
 */
export function wornBy(map: LandscapeMap, levels?: Uint8Array) {
  const land = {
    ...map,
    props: new Map(),
    ...(levels && { generatedLevel: levels }),
  } as unknown as GameMap;
  return (x: number, y: number) => {
    if (climateAtIndex(land, y * land.w + x) !== Biome.Forest) return [];
    return (placeAt(land, x, y) ?? []).flatMap((p) => {
      const r = WORN.find(([of]) => of.test(p.id))?.[1];
      return r ? [{ x: p.x, y: p.y, r }] : [];
    });
  };
}

/** Per map, whether a place has its middle near a tile: 0 not yet asked, 1 no, 2 yes. */
const settled = new WeakMap<Uint8Array, Uint8Array>();
/** Whether a place lies within three tiles of tile (x, y): wild animals keep off. */
export function placeNear(map: GameMap, x: number, y: number) {
  if (!inside(map, x, y)) return false;
  let list = settled.get(map.terrain);
  if (!list) settled.set(map.terrain, (list = new Uint8Array(map.w * map.h)));
  const i = y * map.w + x;
  if (!list[i]) {
    list[i] = 1;
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++)
        if (inside(map, x + dx, y + dy) && placeAt(map, x + dx, y + dy)) list[i] = 2;
  }
  return list[i] === 2;
}

/** What reaches over a second tile as well (worldRenderer.ts looks two tiles on for it: `HIDE_REACH`). */
const TOWERS = /^land_swamp\/(hut|alder|cypress|deadtree)/;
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

/** Whether the pieces of place `p` that belong together have room round tile (x, y). */
function hasRoom(map: GameMap, x: number, y: number, p: Place) {
  const level = levelAt(map, x, y);
  return p.pieces.slice(0, p.whole ?? 0).every((q) => {
    const px = x + q.x,
      py = y + q.y,
      tx = Math.round(px),
      ty = Math.round(py);
    if (!bookAt(map, tx, ty) || levelAt(map, tx, ty) !== level) return false;
    return (map.props.get(ty * map.w + tx) ?? []).every(
      (o) =>
        lonely(map, tx, ty, o) ||
        Math.hypot(tx + o.ox - px, ty + o.oy - py) >= roomOf(q.id) + (isTree(o.kind) ? 0.16 : 0.08),
    );
  });
}

/** Whether a tree of the map's own stands so near (px, py) that the two would be one tangle. */
function byTree(map: GameMap, px: number, py: number, apart: number, tall: boolean) {
  const x = Math.round(px),
    y = Math.round(py);
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      for (const p of map.props.get((y + dy) * map.w + x + dx) ?? [])
        if (
          (p.kind === 'deadtree' ? !tall : isTree(p.kind)) &&
          Math.hypot(x + dx + p.ox - px, y + dy + p.oy - py) < apart
        )
          return true;
    }
  return false;
}
/** The marsh's own things keep clear of the trees of the map: the tall ones farther than the low. */
const FLOATING = /^land_swamp\/(duckweed|frog)/,
  /** what would stand before a step of rock behind it */
  SCREENS = /^land_swamp\/(alder|cypress|deadtree|willow|nest|reeds|cattail_wide)/;
const CROWN =
  /^(props\/(oak|tree|beech|birch|maple|spruce|pine)|land_forest\/(oak|beech|birch|maple|hollow))/;
const misplaced = (map: GameMap, id: string, px: number, py: number) =>
  (CROWN.test(id) && beforeHut(map, px, py)) ||
  // nothing of the next country grows in the pool under a hut
  (!id.startsWith('land_swamp/') && inWell(map, px, py)) ||
  (FLOATING.test(id) && !wetAt(map, px, py)) ||
  (SCREENS.test(id) && rockBehind(map, Math.round(px), Math.round(py)));
const tangled = (map: GameMap, id: string, px: number, py: number) =>
  id.startsWith('land_swamp/') &&
  byTree(
    map,
    px,
    py,
    /hut/.test(id) ? 0.6 : HIDES.test(id) || /stump|log_|roots/.test(id) ? 0.95 : 0.4,
    HIDES.test(id),
  );
/** The grass a plough leaves round a field, with stalks of grain gone astray in it. */
const BALK = 'land_under/uncut',
  /** what else comes up in it, now and then */
  BALK_OTHER = ['banks/poppies', 'land_plains/grass_silver', 'land_plains/yarrow'] as readonly (
    string | undefined
  )[];
const grain = (map: GameMap, x: number, y: number) =>
  inside(map, x, y) && !!map.props.get(y * map.w + x)?.some((p) => p.kind === 'wheat');
/**
 * What hides the steps of a grain field's tiles and the bare ground under its edge: uncut grass along
 * every side of tile (x, y) that ends the field, standing before it on the camera's sides.
 */
function balkAt(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [];
  if (!grain(map, x, y)) return out;
  const wx = x + map.originX,
    wy = y + map.originY;
  [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ].forEach(([dx, dy], side) => {
    if (grain(map, x + dx, y + dy)) return;
    const roll = (k: number) => hash2(wx * 5 + k, wy * 5 - k, map.seed + 3089 + side);
    for (let k = 0; k < 3; k++) {
      const along = (k - 1) * 0.33 + (roll(3 + k) - 0.5) * 0.3,
        ax = x + (dx ? 0 : along),
        ay = y + (dy ? 0 : along),
        // it runs on for a tile or two, thins out and stops: there the grain itself comes to the edge
        n = surfaceNoise((ax + map.originX) / 1.15, (ay + map.originY) / 1.15, map.seed + 3093),
        off = 0.28 + 0.2 * roll(6 + k);
      if (n < 0.44) continue;
      const other = BALK_OTHER[Math.floor(roll(15 + k) * 14)];
      out.push({
        ...{ id: other ?? BALK, foam: false, x: ax + dx * off, y: ay + dy * off },
        scale: (0.36 + 0.8 * (n - 0.44) + 0.3 * roll(9 + k)) * (other ? 1.1 : 1),
        ...(roll(12 + k) < 0.5 && { flip: true }),
        ...(side > 1 && { flat: true }),
      });
    }
  });
  return out;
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

/** Sparse sedge where the marsh ends on sand by tile (x, y), smaller the farther out on it. */
function strandAt(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [],
    wx = x + map.originX,
    wy = y + map.originY;
  if (map.terrain[y * map.w + x] !== Terrain.Grass || !marshNear(map, x, y)) return out;
  [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ].forEach(([dx, dy], side) => {
    if (!inside(map, x + dx, y + dy)) return;
    if (map.terrain[(y + dy) * map.w + x + dx] !== Terrain.Sand) return;
    const roll = (k: number) => hash2(wx * 5 + k, wy * 5 - k, map.seed + 3097 + side);
    for (let k = 0; k < 4; k++) {
      if (roll(k) < 0.3) continue;
      const off = 0.1 + 0.38 * roll(4 + k),
        along = (k - 1.5) * 0.25 + (roll(8 + k) - 0.5) * 0.18;
      out.push({
        id: STRAND[Math.floor(roll(12 + k) * STRAND.length)],
        x: x + dx * off + (dx ? 0 : along),
        y: y + dy * off + (dy ? 0 : along),
        foam: false,
        scale: (0.95 - 0.8 * (off - 0.1)) * (0.75 + 0.4 * roll(16 + k)),
        ...(roll(20 + k) < 0.5 && { flip: true }),
      });
    }
  });
  return out;
}
/** Whether the marsh's ground may reach tile (x, y): some of it lies beside it. */
function marshNear(map: GameMap, x: number, y: number) {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if (
        inside(map, x + dx, y + dy) &&
        climateAtIndex(map, (y + dy) * map.w + x + dx) === Biome.Swamp
      )
        return true;
  return false;
}
const STRAND = ['sedge_small', 'sedge', 'sedge_small', 'cattail'].map((id) => `land_swamp/${id}`);

/** What the drifts and places set on tile (x, y). */
export function placesFor(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  const out = setOn(map, x, y, ctx).map(twinned);
  return out.some((p) => DESERTS.test(p.id)) && dryEdge(map, x, y) ? out.map(edged) : out;
}
/** The bushes of a hedge, whose place a fence takes where they cannot grow. */
const HEDGE = /^land_plains\/hedge_([xy])(_green)?$/;
/** Whether a fence of a parcel runs over tile (x, y): dry open land that is not the grassland's own. */
function fenced(map: GameMap, x: number, y: number) {
  if (!inside(map, x, y) || onWall(map, x, y)) return false;
  const t = map.terrain[y * map.w + x];
  return (t === Terrain.Grass || t === Terrain.Sand) && bookAt(map, x, y) !== PLAINS_PLACES;
}
/**
 * The hedge of a parcel ends at another country or at a bank, but its side does not: a fence of posts
 * and rails goes on over what dry land there is, down to the water. `free` is setOn's.
 */
/** What stands where a fence ends at the water: how far on and to the side, tiles, and its size. */
const ENDS = [
  ['banks/thornbush', 0.1, 0.05, 1.05],
  ['banks/reed_grass', 0.26, -0.12, 1],
  ['banks/reed_cattail', 0.36, 0.1, 0.95],
] as const;
function fenceOn(
  map: GameMap,
  x: number,
  y: number,
  free: (px: number, py: number, r: number) => boolean,
): IslePiece[] {
  const wx = x + map.originX,
    wy = y + map.originY,
    p = parcelAt(map.seed, wx, wy);
  if (!p || !fenced(map, x, y)) return [];
  // of a field that lies on grassland, not of one the desert or a lake has swallowed
  const mx = ((p.x0 + p.x1) >> 1) - map.originX,
    my = ((p.y0 + p.y1) >> 1) - map.originY;
  if (!inside(map, mx, my) || bookAt(map, mx, my) !== PLAINS_PLACES) return [];
  // a bush of the hedge gives way to two lengths of fence, which may fall on the tile beside its own
  const near = [-1, 0, 1].flatMap((dy) =>
    [-1, 0, 1].flatMap((dx) => PLAINS_PLACES.plan?.(map.seed, wx + dx, wy + dy) ?? []),
  );
  return near.flatMap((b) => {
    // a gate opens in a hedge; in the fence that side is closed
    const axis = HEDGE.exec(b.tied ?? b.id)?.[1];
    if (!axis) return [];
    const at = (t: number) =>
        [
          b.x - map.originX + (axis === 'x' ? t : 0),
          b.y - map.originY + (axis === 'y' ? t : 0),
        ] as const,
      // a length stands on land that is the fence's, with both its posts dry
      stands = (t: number) => {
        const [px, py] = at(t);
        return (
          fenced(map, Math.round(px), Math.round(py)) &&
          free(px, py, 0.04) &&
          ![-0.3, -0.1, 0.1, 0.3].some((d) => paintedWater(map, ...at(t + d)) > 0.05)
        );
      };
    return [-0.205, 0.205].flatMap((t) => {
      const [px, py] = at(t);
      if (Math.round(px) !== x || Math.round(py) !== y || !stands(t)) return [];
      const one = { foam: false, scale: 0.84 },
        out: IslePiece[] = [
          { id: axis === 'x' ? 'land_plains/rail_x' : 'land_plains/rail_y', x: px, y: py, ...one },
        ];
      for (const side of [-1, 1]) {
        const [nx, ny] = at(t + side * 0.41);
        // past the corner the next side goes on
        if (stands(t + side * 0.41) || edgeOf(p, nx + map.originX, ny + map.originY) < 0.02)
          continue;
        const [ex, ey] = at(t + side * 0.2);
        if (Math.round(ex) !== x || Math.round(ey) !== y) continue;
        // it ends in a stout post: in the bank, or where the hedge begins, with a bush at it
        const joins = bookAt(map, Math.round(nx), Math.round(ny)) === PLAINS_PLACES;
        // toward the water the last one leans
        out.push({
          ...{
            id: joins ? 'land_plains/post' : 'land_plains/post_lean',
            x: ex,
            y: ey,
            foam: false,
          },
          scale: joins ? 1.3 : 1,
          ...(!joins && side > 0 === (axis === 'y') && { flip: true }),
        });
        if (joins && map.biome[y * map.w + x] !== Biome.Beach)
          out.push({ id: 'land_forest/shrub_haw', x: ex, y: ey - 0.02, foam: false, scale: 0.7 });
        if (joins) continue;
        // and there a thorn bush and reeds close the rest of the way down to the water
        for (const [id, on, aside, scale] of ENDS) {
          const [bx, by] = at(t + side * (0.2 + on)),
            cx = Math.max(x - 0.48, Math.min(x + 0.48, bx + (axis === 'y' ? aside : 0))),
            cy = Math.max(y - 0.48, Math.min(y + 0.48, by + (axis === 'x' ? aside : 0)));
          out.push({ id, x: cx, y: cy, foam: false, scale });
        }
      }
      return out;
    });
  });
}
function setOn(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  if (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y)) return [];
  const book = bookAt(map, x, y),
    green = OPEN_LAND.has(map.terrain[y * map.w + x])
      ? [...cliffPlants(map, x, y), ...bankPlants(map, x, y)]
      : [];
  // on grassland most of the map's stones stay away, as they lie in heaps there
  if (
    map.terrain[y * map.w + x] !== Terrain.Forest &&
    (plainsAt(map, x, y)
      ? hash2(x + map.originX, y + map.originY, map.seed + 3049) < 0.3
      : !thinned(map, x, y))
  )
    for (const p of map.props.get(y * map.w + x) ?? []) {
      const stone = stoneOf(map, x, y, p);
      if (stone) green.push({ ...stone, x: x + p.ox, y: y + p.oy, foam: false });
    }
  green.push(...strandAt(map, x, y));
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
    clear = (id: string, px: number, py: number, list: readonly IslePiece[], under = false) =>
      list.every(
        (o) =>
          o === undefined || o.flat || Math.hypot(o.x - px, o.y - py) >= roomOf(o.id) + roomOf(id),
      ) &&
      (under ||
        props.every((p) => {
          if (lonely(map, x, y, p)) return true;
          return (
            Math.hypot(x + p.ox - px, y + p.oy - py) >= roomOf(id) + (isTree(p.kind) ? 0.16 : 0.08)
          );
        }));

  if (book !== PLAINS_PLACES) green.push(...fenceOn(map, x, y, free));
  if (!book) return green;

  // whether something is built, laid or paved within the table's clear ground round a tile
  const reach = book.clear ?? 0,
    crowded = (tx: number, ty: number) => {
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = tx + dx,
            ny = ty + dy;
          if (!inside(map, nx, ny)) continue;
          if (ctx.occupied(nx, ny) || ctx.paved(nx, ny) || ctx.deck(nx, ny)) return true;
        }
      return false;
    };
  // the places first: the drifts keep clear of them
  const near: IslePiece[] = [];
  for (let dy = -REACH; dy <= REACH; dy++)
    for (let dx = -REACH; dx <= REACH; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      const place = placeAt(map, x + dx, y + dy);
      // a place goes as one: half of it beside a line would tell nothing
      if (place && !(reach && place.some((p) => crowded(Math.round(p.x), Math.round(p.y)))))
        near.push(...place);
    }
  // what is built or laid on a tile just behind would be hidden by something tall here
  const built = (list: readonly (readonly [number, number])[]) =>
      list.some(([dx, dy]) => ctx.occupied(x + dx, y + dy)),
    behind = built(BEHIND),
    hides = (id: string) => (behind && HIDES.test(id)) || (TOWERS.test(id) && built(FURTHER));
  for (const p of near)
    if (
      !hides(p.id) &&
      !tangled(map, p.id, p.x, p.y) &&
      !misplaced(map, p.id, p.x, p.y) &&
      Math.round(p.x) === x &&
      Math.round(p.y) === y
    )
      if (free(p.x, p.y, Math.min(0.24, roomOf(p.id))) && clear(p.id, p.x, p.y, [])) out.push(p);
  const plan = book.plan?.(map.seed, x + map.originX, y + map.originY);
  if (plan?.length && !crowded(x, y)) {
    // where the row of a hedge breaks off: at what is built, at water, at a wood or a bank
    const broken = ([wx, wy]: readonly [number, number]) => {
      const tx = Math.round(wx - map.originX),
        ty = Math.round(wy - map.originY);
      return (
        !inside(map, tx, ty) ||
        (bookAt(map, tx, ty) !== book && !fenced(map, tx, ty)) ||
        levelAt(map, tx, ty) !== level ||
        crowded(tx, ty)
      );
    };
    const gone = ([wx, wy]: readonly [number, number]) =>
        !free(wx - map.originX, wy - map.originY, 0.05),
      underTree = (px: number, py: number) => {
        for (let ty = y - 1; ty <= y + 1; ty++)
          for (let tx = x - 1; tx <= x + 1; tx++)
            if (
              inside(map, tx, ty) &&
              map.props
                .get(ty * map.w + tx)
                ?.some((q) => isTree(q.kind) && Math.hypot(tx + q.ox - px, ty + q.oy - py) < 0.75)
            )
              return true;
        return false;
      };
    // a thing of the map's stands where (wx, wy) is, by the rule `clear` has for a tile's own
    const barred = ([wx, wy]: readonly [number, number]) => {
      const px = wx - map.originX,
        py = wy - map.originY,
        tx = Math.round(px),
        ty = Math.round(py);
      return !!map.props
        .get(ty * map.w + tx)
        ?.some(
          (q) =>
            !lonely(map, tx, ty, q) &&
            Math.hypot(tx + q.ox - px, ty + q.oy - py) < 0.17 + (isTree(q.kind) ? 0.16 : 0.08),
        );
    };
    for (const p of plan) {
      const px = p.x - map.originX,
        py = p.y - map.originY;
      // a hedge grows on under a tree of the map's; the rest gives way to it
      if (!free(px, py, 0.05) || (!p.flat && !clear(p.id, px, py, near, !!p.row))) continue;
      if (p.unless && !p.unless.every(barred)) continue;
      const ends = !!p.row?.some(broken),
        loose = p.tied !== undefined && (ends || !!p.row?.some(gone) || underTree(px, py));
      if (loose && !p.tied) continue;
      const { flip, flat } = p,
        id = loose ? p.tied! : p.id,
        scale = loose ? 1 : (p.scale ?? 1);
      // where the side breaks off, at what is built, at a cliff or at open water, it ends in a bush
      if (ends && HEDGE.test(id))
        out.push({ id: 'land_forest/shrub_haw', x: px, y: py, foam: false, scale: 0.85 });
      out.push({
        id,
        x: px,
        y: py,
        foam: false,
        scale,
        ...(flip && { flip }),
        ...(flat && { flat }),
      });
    }
  }
  // what the marsh shows for a reed or a dead tree of the map's own has its shadow or its reflection
  for (const p of props) {
    const own = lonely(map, x, y, p) ? null : marshPicture(map, x, y, p);
    if (own)
      out.push({
        ...{ id: own.key, x: x + p.ox, y: y + p.oy },
        ...{ foam: false, shadow: true, scale: own.scale },
      });
  }
  for (const p of balkAt(map, x, y)) if (free(p.x, p.y, 0.02)) out.push(p);
  // a tile the map itself has something on takes the pieces of a place, and no drift
  const seen = (list: IslePiece[]) =>
    book === PLAINS_PLACES ? list.filter((p) => !SMALL.test(p.id) || !veiled(map, p)) : list;
  if (props.some((p) => !lonely(map, x, y, p))) return seen(out);

  const s = spotOf(map, x, y),
    wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 7 + k, wy * 7 - k * 3, map.seed + 3041 + k),
    taken = [...near, ...out];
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
      if (hides(id) || tangled(map, id, px, py) || misplaced(map, id, px, py)) continue;
      if (!clear(id, px, py, taken) || !free(px, py, 0.08)) continue;
      // no bush before a hut or a fold
      if (book === PLAINS_PLACES && TALL.test(id) && hidesPlace(map, x, y)) continue;
      const [lo, hi] = d.size ?? [0.8, 1.15],
        piece: IslePiece = { id, x: px, y: py, foam: false, scale: lo + (hi - lo) * roll(at + 4) };
      if (!MADE.test(id) && !STONY.test(id) && roll(at + 5) < 0.5) piece.flip = true;
      out.push(
        piece,
        ...seated(piece, (n) => roll(at + 300 + n)).filter(
          (f) => Math.round(f.x) === x && Math.round(f.y) === y && free(f.x, f.y, 0.08),
        ),
      );
      taken.push(piece);
    }
  });
  return seen(out);
}
const TALL = /shrub|tree|maple|birch|rose|broom/;
/** What is so low that a crown before it hides all but its tip, which then seems to sit on the leaves. */
const SMALL =
  /haystack|hay_rick|thistle|yarrow|buttercups|sage$|grass_|poppies|foxgloves|cornflowers|clover|molehills|daisies/;
const STACK = /haystack|hay_rick/,
  /** as if nothing were built: a stack does not come and go with a line laid by its field */
  BARE = { occupied: () => false, city: () => false, steep: () => false };
/** Whether the crown of a tree of the map's stands before piece `p` on the screen. */
function veiled(map: GameMap, p: IslePiece) {
  const x = Math.round(p.x),
    y = Math.round(p.y),
    stack = STACK.test(p.id);
  for (let dy = -1; dy <= 3; dy++)
    for (let dx = -1; dx <= 3; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      const own = map.props.get((y + dy) * map.w + x + dx) ?? [];
      // a stack is large enough to be looked for behind the picture's own trees too
      for (const t of stack ? [...own, ...scatterFor(map, x + dx, y + dy, BARE)] : own) {
        // near a wood a bush of the picture's is drawn as a tree (woods.ts)
        if (!isTree(t.kind) && !(stack && t.kind === 'bush')) continue;
        const ax = x + dx + t.ox - p.x,
          ay = y + dy + t.oy - p.y,
          up = (ax + ay) * 16;
        if (Math.abs(ax - ay) * 32 < 40 && up > 12 && up < 66) return true;
      }
    }
  return false;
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

/** Whether tile (x, y) is of the grassland's climate. */
const plainsAt = (map: GameMap, x: number, y: number) =>
  climateAtIndex(map, y * map.w + x) === Biome.Plains;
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
  // what the beasts eat or the scythe takes
  if (p.kind === 'flowers' && plainsAt(map, x, y)) {
    onLand(map);
    const field = parcelAt(map.seed, x + map.originX, y + map.originY);
    if (field && field.use !== 'flowers') return true;
  }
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
