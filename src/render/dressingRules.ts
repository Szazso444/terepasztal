import { hash2 } from '../engine/rng';
import { Dir, DIR_DX, DIR_DY, depthKey, rotateDir } from '../engine/iso';
import { Terrain, type GameMap } from '../world/tiles';
import { levelAt } from '../world/elevation';
import { isTree } from './assetScale';
import { clearedByPaving, onWall, scatterFor } from './scatter';
import {
  CROPS,
  FLOWER_BEDS,
  GARDEN_CROPS,
  GOODS,
  HAY,
  ORCHARD,
  SHADOW_WIDTH,
  SHRUBS,
  STREET_TREES,
  alongAxis,
  dressingKey,
  segmentStep,
  type Family,
} from './dressingKit';
import type { YardStage } from './dressingStage';

/*
 * Where the terrain dressing goes. Everything here is pure: a piece is decided from the world seed,
 * a place's position and its rotation, and what the map holds, never from the camera, the time or
 * what the player has done since (a piece that a player's work covers is hidden by the renderer,
 * `dynamicBlock`, and comes back if the work goes). Positions are hashed in world coordinates
 * (tile plus the map's origin), so a map that grows does not move a yard.
 */

/** A tile: integer coordinates, the tile's centre is at (x, y). */
export interface Tile {
  x: number;
  y: number;
}

export type SiteKind =
  'farm' | 'lumber' | 'quarry' | 'station' | 'warehouse' | 'depot' | 'town' | 'house';

/** A door's outside: the tile across the side it faces and the side. */
export interface DoorReach {
  reach: Tile;
  side: Dir;
}

/** A place that is dressed: what `dressingSites` lists from the game. */
export interface DressingSite {
  /** stable: the kind and the corner in world coordinates */
  key: string;
  kind: SiteKind;
  /** footprint corner (lowest x and y) and span */
  x: number;
  y: number;
  w: number;
  h: number;
  street: DoorReach | null;
  platform: DoorReach | null;
  /** how developed it is (dressingStage.ts): houses, town halls and stations; 1 if not said */
  stage?: YardStage;
}

/** Why a tile cannot carry dressing. */
export type BlockKind =
  | 'offmap'
  | 'unrevealed'
  | 'water'
  | 'cliff'
  | 'slope'
  | 'forest'
  | 'terrain'
  | 'deposit'
  | 'oil'
  | 'prop'
  | 'scatter'
  | 'track'
  | 'road'
  | 'building'
  | 'landmark'
  | 'paved'
  | 'site';

export const BLOCK_KINDS: readonly BlockKind[] = [
  'offmap',
  'unrevealed',
  'water',
  'cliff',
  'slope',
  'forest',
  'terrain',
  'deposit',
  'oil',
  'prop',
  'scatter',
  'track',
  'road',
  'building',
  'landmark',
  'paved',
  'site',
];

/** What the renderer knows beyond the map planes: each answers for one tile. */
export interface DynamicEnv {
  /** the tile's region is revealed and drawn */
  revealed?(x: number, y: number): boolean;
  track?(x: number, y: number): boolean;
  road?(x: number, y: number): boolean;
  /** a station, a building or placed decor stands on it (its footprint included) */
  occupied?(x: number, y: number): boolean;
  landmark?(x: number, y: number): boolean;
  /** paved town ground */
  city?(x: number, y: number): boolean;
  /** a build site or anything else reserved */
  reserved?(x: number, y: number): boolean;
}

export interface TileEnv extends DynamicEnv {
  map: GameMap;
}

export interface BlockOptions {
  /** the level the piece's place stands at; a tile at another level is a slope */
  level?: number;
  /** `grass` (yards, crops, runs) or `any` open ground: grass, sand or bare rock */
  ground?: 'grass' | 'any';
  /** forest floor and its trees are no bar: a lumber camp's clearing */
  woods?: boolean;
  /** what paving hides (flowers, bushes, stones) is no bar: a square is laid over it */
  laid?: boolean;
  /**
   * Whether the scatter the renderer grows (flowers, bushes) takes the tile (default). A flat piece
   * lies under that scatter's pictures, which would stand through it; a fence or a single goes
   * with them, sorted by depth.
   */
  scatter?: boolean;
}

const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;

/** Ground too steep for rails: an exposed hill face (as the scatter reads it). */
function steepAt(map: GameMap, x: number, y: number) {
  const here = levelAt(map, x, y),
    around = [
      levelAt(map, x + 1, y),
      levelAt(map, x - 1, y),
      levelAt(map, x, y + 1),
      levelAt(map, x, y - 1),
    ];
  return around.some((l) => l > here) && around.some((l) => l < here);
}

/** What the map itself says against dressing on a tile: terrain, slope, deposits, props, scatter. */
export function staticBlock(
  map: GameMap,
  x: number,
  y: number,
  o: BlockOptions = {},
): BlockKind | null {
  if (!inside(map, x, y)) return 'offmap';
  const i = y * map.w + x,
    t = map.terrain[i] as Terrain;
  if (t === Terrain.Water) return 'water';
  if (t === Terrain.Forest && !o.woods) return 'forest';
  if (t === Terrain.Hill || t === Terrain.Mountain || t === Terrain.Ice) return 'cliff';
  if (
    t !== Terrain.Grass &&
    t !== Terrain.Forest &&
    (o.ground !== 'any' || (t !== Terrain.Sand && t !== Terrain.Rock))
  )
    return 'terrain';
  if (onWall(map, x, y)) return 'cliff';
  if (o.level !== undefined && levelAt(map, x, y) !== o.level) return 'slope';
  for (const p of map.props.get(i) ?? []) {
    if (p.kind === 'coal') return 'deposit';
    if (p.kind === 'oil') return 'oil';
    if (isTree(p.kind)) {
      if (o.woods) continue;
      return 'forest';
    }
    if (o.laid && clearedByPaving(p.kind)) continue;
    return 'prop';
  }
  if (o.scatter === false) return null;
  const scattered = scatterFor(map, x, y, {
    occupied: () => false,
    city: () => false,
    steep: (xx, yy) => steepAt(map, xx, yy),
  });
  if (scattered.length) return 'scatter';
  return null;
}

/** What has been built or drawn on a tile since: it takes the tile and the dressing gives way. */
export function dynamicBlock(env: DynamicEnv, x: number, y: number): BlockKind | null {
  if (env.revealed && !env.revealed(x, y)) return 'unrevealed';
  if (env.track?.(x, y)) return 'track';
  if (env.road?.(x, y)) return 'road';
  if (env.occupied?.(x, y)) return 'building';
  if (env.landmark?.(x, y)) return 'landmark';
  if (env.city?.(x, y)) return 'paved';
  if (env.reserved?.(x, y)) return 'site';
  return null;
}

/**
 * The one predicate: may dressing stand on tile (x, y)? The kind that forbids it, or null. Planning
 * asks `staticBlock` alone (a plan does not depend on the player's work); the renderer asks
 * `dynamicBlock` and the level on top of it every time it draws a piece.
 */
export function tileBlock(env: TileEnv, x: number, y: number, o: BlockOptions = {}) {
  return staticBlock(env.map, x, y, o) ?? dynamicBlock(env, x, y);
}

/**
 * Whether a piece shows now: every tile it needs is free of what has been built since, and still at
 * the level it was planned for. The one rule by which dressing gives way to the player's work.
 */
export function showable(map: GameMap, env: DynamicEnv, p: Piece) {
  // a path runs on under the rails, as a level crossing does; everything else gives way to them
  const sees = /\/path_(?!patch)/.test(p.frame) ? { ...env, track: undefined } : env;
  // a town's own paving is ground to a yard, not work that takes the tile
  const over = p.paved ? { ...sees, city: undefined } : sees;
  // a yard's fence or wall stands along a lane: only a road on both its sides takes its line
  const lane = p.paved && p.axis && !p.tiles.every((t) => env.road?.(t.x, t.y));
  const last = lane ? { ...over, road: undefined } : over;
  return p.tiles.every((t) => !dynamicBlock(last, t.x, t.y) && levelAt(map, t.x, t.y) === p.level);
}

/** One drawn piece. */
export interface Piece {
  /** unique and stable: the place, the role and a number */
  id: string;
  /** the full frame key */
  frame: string;
  /** `ground` pieces lie flat under the track and everything that stands; `object` ones stand */
  layer: 'ground' | 'object';
  /** where its anchor lies, in tile coordinates */
  tx: number;
  ty: number;
  /** every tile that must be free for it to show; it yields if any is not */
  tiles: Tile[];
  /** the level of the ground it stands on */
  level: number;
  /** the axis of a straight run piece */
  axis?: 'x' | 'y';
  /** a telegraph wire: no picture, but lines between two poles `span` tiles apart, middle at (tx, ty) */
  wire?: { axis: 'x' | 'y'; span: number };
  depth: number;
  /** width of the contact shadow it throws, world px */
  shadow?: number;
  site: string;
  /** the stages of its place it shows at (both included); at every one if not said */
  from?: YardStage;
  to?: YardStage;
  /** flat paving people walk on: it takes its tile from no other piece and no path */
  walk?: boolean;
  /** it may stand on the town's paving */
  paved?: boolean;
}

/** What planning reads. */
export interface PlanEnv {
  map: GameMap;
  /** tiles under the dressed places' own buildings ("x,y") */
  footprints?: ReadonlySet<string>;
  /** tiles another place has already put a flat piece or a single thing on */
  claimed?: ReadonlySet<string>;
  /** tiles that stay open for the way in and out: each door's outside, and the tile beyond it */
  reserved?: ReadonlySet<string>;
  /** the lines between two tiles another place's run (fence, hedge, wall) already stands on */
  lines?: ReadonlySet<string>;
  /** whether a rail lies on the tile now (the player's work): paths keep off it */
  track?(x: number, y: number): boolean;
  /** the axis a path must run along to cross the rail on this tile like a level crossing, or null */
  crossAxis?(x: number, y: number): 'x' | 'y' | null;
  /** whether a road lies on the tile now (the player's work): lanes get a verge */
  road?(x: number, y: number): boolean;
}

const ring = (n: number) => Math.round(n);

/** The places whose pieces may stand on the town's paving. */
const PAVED_KINDS: ReadonlySet<SiteKind> = new Set([
  'house',
  'town',
  'station',
  'warehouse',
  'depot',
]);

class Ctx {
  readonly wx: number;
  readonly wy: number;
  readonly level: number;
  readonly out: Piece[] = [];
  /** the way the street door faces; a place without one faces away from its platform, else south */
  readonly front: Dir;
  /** the tile outside the street door */
  readonly reach: Tile | null;
  /** the stages the pieces made meanwhile show at */
  span: readonly [YardStage, YardStage] | undefined;
  /** tiles this place has taken with a flat piece or a single thing */
  readonly taken = new Set<string>();
  /** the run (by number) standing on each line between two tiles */
  readonly ownLines = new Map<string, number>();
  private runs = 0;
  private n = 0;
  /** the ground is laid with stone: wild flowers and the like on it are no bar */
  laid = false;
  constructor(
    readonly env: PlanEnv,
    readonly site: DressingSite,
  ) {
    this.wx = site.x + env.map.originX;
    this.wy = site.y + env.map.originY;
    this.level = levelAt(env.map, site.x, site.y);
    this.front =
      site.street?.side ?? (site.platform ? (((site.platform.side + 2) % 4) as Dir) : Dir.S);
    this.reach = site.street?.reach ?? null;
  }
  /** a stable number 0..1 for this place and salt */
  r(salt: number) {
    return hash2(this.wx + salt * 7919, this.wy - salt * 104729, this.env.map.seed + 4801);
  }
  pick<T>(list: readonly T[], salt: number): T {
    return list[Math.min(list.length - 1, Math.floor(this.r(salt) * list.length))];
  }
  /** shuffled copy, stable */
  shuffle<T>(list: readonly T[], salt: number): T[] {
    return list
      .map((v, k) => ({ v, k: this.r(salt * 131 + k + 1) }))
      .sort((a, b) => a.k - b.k)
      .map((e) => e.v);
  }
  /** ground a piece may stand on, unless a dressed place's building is on it */
  ok(x: number, y: number, ground: 'grass' | 'any' = 'grass', scatter = true) {
    if (this.env.footprints?.has(`${x},${y}`)) return false;
    return (
      staticBlock(this.env.map, x, y, {
        level: this.level,
        ground,
        scatter,
        laid: this.laid,
      }) === null
    );
  }
  /** a tile beside a run's line: trees and rocks there are no bar, a fence passes them */
  beside(x: number, y: number) {
    if (this.env.footprints?.has(`${x},${y}`)) return false;
    const block = staticBlock(this.env.map, x, y, {
      level: this.level,
      ground: 'any',
      scatter: false,
      woods: true,
    });
    return block === null || block === 'prop';
  }
  /** a tile no other place or earlier piece of this one has taken, and `ok` */
  clear(x: number, y: number, ground: 'grass' | 'any' = 'grass', scatter = true) {
    const k = `${x},${y}`;
    return !this.env.claimed?.has(k) && !this.taken.has(k) && this.ok(x, y, ground, scatter);
  }
  /** a tile a patch or a single thing may take: `clear`, and not a door's way in or out */
  free(x: number, y: number, ground: 'grass' | 'any' = 'grass', scatter = true) {
    if (this.env.reserved?.has(`${x},${y}`)) return false;
    if (this.reach && x === this.reach.x && y === this.reach.y) return false;
    if (this.env.road?.(x, y)) return false;
    return this.clear(x, y, ground, scatter);
  }
  add(p: Omit<Piece, 'id' | 'level' | 'site'>, role: string) {
    const piece: Piece = {
      ...p,
      id: `${this.site.key}|${role}|${this.n++}`,
      level: this.level,
      site: this.site.key,
    };
    if (this.span) [piece.from, piece.to] = this.span;
    if (PAVED_KINDS.has(this.site.kind)) piece.paved = true;
    this.out.push(piece);
    if (takes(piece)) for (const t of piece.tiles) this.taken.add(`${t.x},${t.y}`);
  }
  covered(x: number, y: number) {
    const s = this.site;
    return x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
  }
  /** The next run's number: one run may stand on a line in several segments, two may not. */
  nextRun() {
    return ++this.runs;
  }
  /** The side's length along the footprint, in tiles. */
  ext(side: Dir) {
    return side === Dir.N || side === Dir.S ? this.site.w : this.site.h;
  }
  /**
   * The tile `out` tiles beyond the footprint on `side`, `lat` along that side from its low end:
   * -1 and the side's length are the corner tiles.
   */
  at(side: Dir, lat: number, out = 1): Tile {
    const s = this.site;
    return side === Dir.N
      ? { x: s.x + lat, y: s.y - out }
      : side === Dir.S
        ? { x: s.x + lat, y: s.y + s.h - 1 + out }
        : side === Dir.W
          ? { x: s.x - out, y: s.y + lat }
          : { x: s.x + s.w - 1 + out, y: s.y + lat };
  }
  /**
   * A tile on one of the two sides beside the door's, by where it lies against the door: the
   * `front` and `back` end of the side, its `mid`dle, or the corner tile past either end.
   */
  along(side: Dir, where: 'front' | 'mid' | 'back' | 'frontCorner' | 'backCorner'): Tile {
    const e = this.ext(side),
      // +1 where the index along the side grows towards the door's side
      toFront = side === Dir.E || side === Dir.W ? DIR_DY[this.front] : DIR_DX[this.front],
      lat = {
        front: toFront > 0 ? e - 1 : 0,
        back: toFront > 0 ? 0 : e - 1,
        mid: (e - 1) >> 1,
        frontCorner: toFront > 0 ? e : -1,
        backCorner: toFront > 0 ? -1 : e,
      }[where];
    return this.at(side, lat);
  }
  /** The side opposite the door. */
  get back(): Dir {
    return ((this.front + 2) % 4) as Dir;
  }
  /** Tiles along the back, from its middle towards `towards` (one of the sides beside the door). */
  behind(towards: Dir, count: number, out = 1): Tile[] {
    const back = this.back,
      low = back === Dir.N || back === Dir.S ? Dir.W : Dir.N,
      step = towards === low ? -1 : 1,
      mid = (this.ext(back) - 1) >> 1;
    return Array.from({ length: count }, (_, i) => this.at(back, mid + step * i, out));
  }
  /** The two sides beside the door's, the first being the one this place's yard favours. */
  sides(): [Dir, Dir] {
    const l = rotateDir(this.front, 3),
      r = rotateDir(this.front, 1);
    return this.r(42) < 0.5 ? [l, r] : [r, l];
  }
}

/** A run along an axis: its end posts' ground line, tile coordinates. */
interface Edge {
  axis: 'x' | 'y';
  /** the half-integer coordinate of the line (y for an x run, x for a y run) */
  fixed: number;
  from: number;
  to: number;
}

/**
 * The segments of a run of `family` along `edge`, the first starting at `edge.from`: `n` whole
 * segments at the family's step, so neighbours share their end posts, with no gap and no overlap.
 * `skip(k, n, midpoint)` leaves a slot out (a gateway). `centre` splits the leftover evenly at both
 * ends. A segment needs both tiles it stands between.
 */
function run(
  c: Ctx,
  family: Family,
  edge: Edge,
  role: string,
  opts: {
    skip?: (k: number, n: number, mid: number) => boolean;
    gate?: (k: number, n: number) => boolean;
    /** which ends of the run stand free: a hedge rounds them off */
    ends?: 'low' | 'high';
    /** which end the first segment starts at; the leftover goes to the other, or half to each */
    anchor?: 'from' | 'to' | 'centre';
    /** the run it replaces at another stage, whose lines it may stand on */
    runNo?: number;
  } = {},
) {
  const step = segmentStep(family),
    n = Math.floor((edge.to - edge.from) / step + 1e-9),
    left = edge.to - edge.from - n * step,
    base = edge.from + (opts.anchor === 'to' ? left : opts.anchor === 'centre' ? left / 2 : 0),
    pieces: Piece[] = [],
    runNo = opts.runNo ?? c.nextRun();
  for (let k = 0; k < n; k++) {
    const mid = base + (k + 0.5) * step;
    if (opts.skip?.(k, n, mid)) continue;
    const along = ring(mid),
      tiles: Tile[] =
        edge.axis === 'x'
          ? [
              { x: along, y: edge.fixed - 0.5 },
              { x: along, y: edge.fixed + 0.5 },
            ]
          : [
              { x: edge.fixed - 0.5, y: along },
              { x: edge.fixed + 0.5, y: along },
            ];
    if (tiles.some((t) => !c.beside(t.x, t.y))) continue;
    // the way out of a street door stays open, and a line holds one run: another place's, or an
    // earlier one of this place's, stands there already
    if (c.reach && tiles.some((t) => t.x === c.reach!.x && t.y === c.reach!.y)) continue;
    const line = lineKey(tiles[0], tiles[1]),
      held = c.ownLines.get(line);
    if (c.env.lines?.has(line) || (held !== undefined && held !== runNo)) continue;
    c.ownLines.set(line, runNo);
    const gate = opts.gate?.(k, n),
      rounded =
        family === 'hedge' &&
        ((opts.ends === 'low' && k === 0) || (opts.ends === 'high' && k === n - 1));
    const tx = edge.axis === 'x' ? mid : edge.fixed,
      ty = edge.axis === 'x' ? edge.fixed : mid;
    c.add(
      {
        frame: dressingKey(
          gate
            ? edge.axis === 'x'
              ? 'fence_gate'
              : 'fence_gate_B'
            : rounded
              ? `hedge_end_${edge.axis}${opts.ends === 'low' ? 'm' : 'p'}`
              : `${family}_${edge.axis === 'x' ? 'A' : 'B'}`,
        ),
        layer: 'object',
        tx,
        ty,
        tiles,
        axis: edge.axis,
        depth: depthKey(tx, ty, 9),
      },
      role,
    );
    pieces.push(c.out[c.out.length - 1]);
  }
  return pieces;
}

/** A standing single at a tile with a little jitter. */
function stand(c: Ctx, name: string, t: Tile, salt: number, role: string, jitter = 0.14) {
  const tx = t.x + (c.r(salt) - 0.5) * 2 * jitter,
    ty = t.y + (c.r(salt + 50) - 0.5) * 2 * jitter;
  c.add(
    {
      frame: dressingKey(name),
      layer: 'object',
      tx,
      ty,
      tiles: [t],
      depth: depthKey(tx, ty, 10),
      shadow: SHADOW_WIDTH[name],
    },
    role,
  );
}

/** A flat piece on one tile. */
function lay(c: Ctx, name: string, t: Tile, role: string, walk = false) {
  c.add(
    { frame: dressingKey(name), layer: 'ground', tx: t.x, ty: t.y, tiles: [t], depth: 0, walk },
    role,
  );
}

const SIDES = [Dir.N, Dir.E, Dir.S, Dir.W] as const;

/** The tiles of the footprint's outer ring on side `d`, corners included. */
function sideStrip(s: DressingSite, d: Dir, dist = 1): Tile[] {
  const out: Tile[] = [];
  if (d === Dir.N || d === Dir.S) {
    const y = d === Dir.N ? s.y - dist : s.y + s.h - 1 + dist;
    for (let x = s.x - 1; x <= s.x + s.w; x++) out.push({ x, y });
  } else {
    const x = d === Dir.W ? s.x - dist : s.x + s.w - 1 + dist;
    for (let y = s.y - 1; y <= s.y + s.h; y++) out.push({ x, y });
  }
  return out;
}

/** The tile in the ring that holds the road's end: the street door's reach. */
const sameTile = (a: Tile, b: Tile | undefined) => !!b && a.x === b.x && a.y === b.y;

/** The sides of a site a yard or goods may take, the track side last or never. */
function freeSides(c: Ctx, withStreet: boolean): Dir[] {
  const { street, platform } = c.site,
    perpendicular = SIDES.filter((d) => d !== street?.side && d !== platform?.side);
  const ordered = c.shuffle(perpendicular, 3);
  if (withStreet && street) ordered.push(street.side);
  return ordered;
}

/** A farm: a fenced yard of free grass beside it, crop patches, hay, a trough. */
function farm(c: Ctx) {
  const s = c.site,
    cx = s.x + Math.floor((s.w - 1) / 2),
    cy = s.y + Math.floor((s.h - 1) / 2);
  for (const d of freeSides(c, true)) {
    const [xa, xb, ya, yb] =
      d === Dir.E
        ? [s.x + s.w, s.x + s.w + 2, cy - 1, cy + 1]
        : d === Dir.W
          ? [s.x - 3, s.x - 1, cy - 1, cy + 1]
          : d === Dir.S
            ? [cx - 1, cx + 1, s.y + s.h, s.y + s.h + 2]
            : [cx - 1, cx + 1, s.y - 3, s.y - 1];
    const tiles: Tile[] = [];
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) tiles.push({ x, y });
    if (tiles.some((t) => !c.free(t.x, t.y, 'grass', false))) continue;
    yard(c, d, { xa, xb, ya, yb }, tiles);
    farmThings(c);
    return;
  }
  // no room for a yard: a haystack or two against the building where the ground is free
  const free = c
    .shuffle(
      SIDES.flatMap((d) => sideStrip(s, d)),
      5,
    )
    .filter(
      (t) =>
        !c.covered(t.x, t.y) && c.free(t.x, t.y, 'any', false) && !sameTile(t, s.street?.reach),
    );
  for (let k = 0; k < Math.min(2, free.length); k++)
    stand(c, c.pick(HAY, 10 + k), free[k], 20 + k, 'hay');
}

function yard(
  c: Ctx,
  d: Dir,
  r: { xa: number; xb: number; ya: number; yb: number },
  tiles: Tile[],
) {
  const s = c.site,
    edges: (Edge & { inner: boolean })[] = [
      { axis: 'x', fixed: r.ya - 0.5, from: r.xa - 0.5, to: r.xb + 0.5, inner: d === Dir.S },
      { axis: 'x', fixed: r.yb + 0.5, from: r.xa - 0.5, to: r.xb + 0.5, inner: d === Dir.N },
      { axis: 'y', fixed: r.xa - 0.5, from: r.ya - 0.5, to: r.yb + 0.5, inner: d === Dir.E },
      { axis: 'y', fixed: r.xb + 0.5, from: r.ya - 0.5, to: r.yb + 0.5, inner: d === Dir.W },
    ];
  // the gate goes on one of the three outer edges
  const outer = edges.filter((e) => !e.inner),
    gateEdge = outer[Math.min(outer.length - 1, Math.floor(c.r(30) * outer.length))];
  for (const e of edges) {
    const n = Math.floor((e.to - e.from) / segmentStep('fence') + 1e-9),
      slot = Math.floor(n / 2) - 1 + (c.r(31) < 0.5 ? 0 : 1);
    run(c, 'fence', e, 'fence', {
      // the opening beside the building: its own rows
      skip: (_k, _n, mid) => {
        if (!e.inner) return false;
        const lo = e.axis === 'x' ? s.x : s.y,
          hi = e.axis === 'x' ? s.x + s.w : s.y + s.h;
        return mid > lo - 0.5 && mid < hi - 0.5;
      },
      gate: (k) => e === gateEdge && k === slot,
    });
  }
  // what grows and stands inside: not on the tile the building opens to
  const gateway = tiles.filter((t) => {
    const near =
      d === Dir.E
        ? t.x === r.xa
        : d === Dir.W
          ? t.x === r.xb
          : d === Dir.S
            ? t.y === r.ya
            : t.y === r.yb;
    return !(near && sameRow(d, t, s));
  });
  const order = c.shuffle(gateway, 7),
    crops = 2 + Math.floor(c.r(8) * 3),
    hay = 1 + Math.floor(c.r(9) * 3),
    kinds = c.shuffle(CROPS, 11);
  // the renderer clears the scatter under a flat piece, so any tile of the yard takes a crop
  const used = new Set<Tile>();
  for (let i = 0; i < Math.min(crops, order.length); i++) {
    lay(c, kinds[i % kinds.length], order[i], 'crop');
    used.add(order[i]);
  }
  const rest = order.filter((t) => !used.has(t));
  // sheaves stand on the reaped and the ripe beds
  let k = 0;
  for (const p of c.out.filter((q) => /crop_(wheat|stubble)$/.test(q.frame)))
    stand(c, 'wheat_sheaves', p.tiles[0], 75 + k++, 'sheaves', 0.22);
  for (let i = 0; i < hay && i < rest.length; i++)
    stand(c, c.pick(HAY, 40 + i), rest[i], 60 + i, 'hay');
  if (hay < rest.length && c.r(12) < 0.6) stand(c, 'trough', rest[hay], 70, 'trough');
}

/** Whether tile `t` of a yard lies in the building's rows (the opening's tile). */
function sameRow(d: Dir, t: Tile, s: DressingSite) {
  return d === Dir.E || d === Dir.W ? t.y >= s.y && t.y < s.y + s.h : t.x >= s.x && t.x < s.x + s.w;
}

/** Crates, sacks and barrels at the side away from the track. */
function goods(c: Ctx, n: number, names: readonly string[]) {
  const s = c.site;
  if (!s.street) return;
  const strip = sideStrip(s, s.street.side).filter(
    (t) => !sameTile(t, s.street!.reach) && c.free(t.x, t.y, 'any', false),
  );
  const chosen = c.shuffle(strip, 13).slice(0, n);
  chosen.forEach((t, k) => stand(c, c.pick(names, 80 + k), t, 90 + k, 'goods'));
}

/**
 * The tiles a lumber camp clears of trees: those that would stand in front of it. Only the picture
 * is cleared; the map keeps its trees and they come back with the camp's demolition.
 */
export function clearingOf(s: DressingSite): Tile[] {
  if (s.kind !== 'lumber') return [];
  const near = [...sideStrip(s, Dir.E), ...sideStrip(s, Dir.S)],
    far = [
      ...sideStrip(s, Dir.E, 2).filter((t) => t.y >= s.y),
      ...sideStrip(s, Dir.S, 2).filter((t) => t.x >= s.x),
    ],
    seen = new Map<string, Tile>();
  for (const t of [...near, ...far]) seen.set(`${t.x},${t.y}`, t);
  return [...seen.values()];
}

/**
 * Things set out on free tiles of `pool`, in the order of `list` ([name, the stage it comes at]),
 * no two on neighbouring tiles. What finds no room is left out.
 */
function setOut(
  c: Ctx,
  pool: readonly Tile[],
  list: readonly (readonly [string, YardStage])[],
  role: string,
  /** on grass each stands on a paved spot of its own */
  paving = false,
) {
  const set: Tile[] = [];
  for (const [name, from] of list) {
    const t = pool.find(
      (q) =>
        !c.covered(q.x, q.y) &&
        c.free(q.x, q.y, 'any', false) &&
        set.every((o) => Math.max(Math.abs(o.x - q.x), Math.abs(o.y - q.y)) > 1),
    );
    if (!t) continue;
    set.push(t);
    if (paving && c.ok(t.x, t.y, 'grass', false)) floor(c, 'yard_cobble', t, role, from, 4, true);
    put(c, name, t, role, from);
  }
}

/** Round a farm, out of its fence: a hay cart, hives, a trough, a shepherd's hut, stacks. */
function farmThings(c: Ctx) {
  const s = c.site,
    tiles = c.shuffle(
      freeSides(c, false).flatMap((d) => [...sideStrip(s, d), ...sideStrip(s, d, 2)]),
      71,
    ),
    axis = c.r(72) < 0.5 ? 'x' : 'y',
    all = [
      alongAxis('hay_cart', axis),
      alongAxis('beehives', axis),
      alongAxis('log_trough', axis),
      alongAxis('shepherd_hut', axis),
      'haystack_pole',
      'sheaves_big',
    ];
  setOut(
    c,
    tiles,
    c
      .shuffle(all, 73)
      .slice(0, 3)
      .map((name) => [name, 0] as const),
    'farm',
  );
}

/** Objects in the ring round a site, off the track side and the street door's tile. */
function ringObjects(c: Ctx, names: readonly string[], n: number, role: string) {
  const s = c.site,
    skip = s.platform?.side,
    cleared = new Set(clearingOf(s).map((t) => `${t.x},${t.y}`)),
    tiles: Tile[] = [];
  for (const d of SIDES) if (d !== skip) tiles.push(...sideStrip(s, d));
  const seen = new Set<string>(),
    pool = tiles.filter((t) => {
      const key = `${t.x},${t.y}`;
      if (seen.has(key)) return false;
      seen.add(key);
      if (c.covered(t.x, t.y) || sameTile(t, s.street?.reach)) return false;
      if (c.env.footprints?.has(key) || c.env.claimed?.has(key) || c.env.reserved?.has(key))
        return false;
      const woods = cleared.has(key);
      return (
        staticBlock(c.env.map, t.x, t.y, {
          level: c.level,
          ground: 'any',
          scatter: false,
          woods,
        }) === null
      );
    });
  // each thing once before any comes twice
  const order = c.shuffle(names, 19);
  c.shuffle(pool, 17)
    .slice(0, n)
    .forEach((t, k) => stand(c, order[k % order.length], t, 110 + k, role));
}

/** A thing placed within tile `t`: `f` tiles towards the door's side, `o` towards `side`. */
function put(
  c: Ctx,
  name: string,
  t: Tile,
  role: string,
  from: YardStage,
  o: { to?: YardStage; f?: number; o?: number; side?: Dir } = {},
) {
  const side = o.side ?? c.front,
    tx = t.x + DIR_DX[c.front] * (o.f ?? 0) + DIR_DX[side] * (o.o ?? 0),
    ty = t.y + DIR_DY[c.front] * (o.f ?? 0) + DIR_DY[side] * (o.o ?? 0);
  c.span = [from, o.to ?? 4];
  c.add(
    {
      frame: dressingKey(name),
      layer: 'object',
      tx,
      ty,
      tiles: [t],
      depth: depthKey(tx, ty, 10),
      shadow: SHADOW_WIDTH[name],
    },
    role,
  );
  c.span = undefined;
}

/** A flat piece on tile `t` over a span of stages. */
function floor(
  c: Ctx,
  name: string,
  t: Tile,
  role: string,
  from: YardStage,
  to: YardStage = 4,
  walk = false,
) {
  c.span = [from, to];
  lay(c, name, t, role, walk);
  c.span = undefined;
}

/** The axis of the lines that run across the door's way (the front and back edges). */
const acrossDoor = (c: Ctx) => (c.front === Dir.N || c.front === Dir.S ? 'x' : 'y');

/**
 * One line of a plot's edge through its stages: picket fence, then a dry stone wall with its
 * pillars, then (but at the back, where the wall stays) a clipped hedge. A `gate` line has its
 * opening by the house.
 */
function enclose(c: Ctx, e: Edge, from: YardStage, kind: 'side' | 'front' | 'back') {
  const runNo = c.nextRun(),
    gate = kind === 'front' ? (k: number) => k === 0 : undefined,
    part = (family: Family, a: YardStage, b: YardStage) => {
      c.span = [a, b];
      const pieces = run(c, family, e, family, {
        runNo,
        anchor: 'centre',
        // a picket line has a wooden gate, a wall or a hedge a plain gap
        ...(family === 'picket' ? { gate } : { skip: gate }),
      });
      c.span = undefined;
      return pieces;
    };
  part('picket', from, 2);
  part('wall', from > 3 ? from : 3, kind === 'back' ? 4 : 3);
  if (kind !== 'back') part('hedge', 4, 4);
}

/** A pillar where two walls of a plot's back corner meet. */
function pillar(c: Ctx, t: Tile, side: Dir) {
  const tx = t.x + (DIR_DX[side] + DIR_DX[c.back]) * 0.5,
    ty = t.y + (DIR_DY[side] + DIR_DY[c.back]) * 0.5;
  c.span = [3, 4];
  c.add(
    {
      frame: dressingKey('wall_pillar'),
      layer: 'object',
      tx,
      ty,
      tiles: [t],
      depth: depthKey(tx, ty, 9) + 0.5,
      shadow: SHADOW_WIDTH.wall_pillar,
    },
    'pillar',
  );
  c.span = undefined;
}

/** What may stand in the working side of a garden, one to a house. */
const ACCENTS = [
  'shed',
  'shed',
  'yard_well',
  'yard_well',
  'yard_rain_barrel',
  'yard_skeps',
  'yard_handcart',
];

/**
 * A house's plot. Every spot is decided here for all stages at once, so a stage only adds to or
 * replaces what stood on the same spot, and no neighbour's share moves when a house grows: the
 * garden side (`a`), the working side (`b`), the back, the two back corners and the doorstep.
 */
function plot(c: Ctx) {
  const sides = c.sides(),
    roomy = (d: Dir) => {
      const t = c.along(d, 'mid');
      return c.free(t.x, t.y, 'grass', false);
    },
    // the garden goes where there is room for it: a neighbour may hold the favoured side
    [a, b] = !roomy(sides[0]) && roomy(sides[1]) ? [sides[1], sides[0]] : sides,
    ta = c.along(a, 'mid'),
    tb = c.along(b, 'mid'),
    tk = c.behind(a, 1)[0],
    ca = c.along(a, 'backCorner'),
    cb = c.along(b, 'backCorner'),
    free = (t: Tile) => c.free(t.x, t.y, 'grass', false),
    garden = free(ta),
    work = free(tb),
    orchard = free(tk),
    cornerA = free(ca),
    cornerB = free(cb),
    across = acrossDoor(c),
    picked = c.pick(ACCENTS, 24),
    accent = picked === 'yard_handcart' ? alongAxis(picked, across) : picked;

  if (garden) {
    floor(c, 'path_patch', ta, 'bed', 0, 0);
    floor(c, c.pick(GARDEN_CROPS, 21), ta, 'bed', 1, 1);
    floor(c, c.pick(FLOWER_BEDS, 22), ta, 'bed', 2);
    const bloom = c.pick(SHRUBS, 23);
    put(c, bloom, ta, 'shrub', 3, { f: -0.3, o: 0.3, side: a });
    put(c, bloom, ta, 'shrub', 3, { f: 0.04, o: 0.38, side: a });
    put(c, 'gate_lamp', ta, 'lamp', 3, { f: 0.44, o: -0.4, side: a });
    put(c, alongAxis('planter', across), ta, 'planter', 4, { f: 0.4, o: 0.04, side: a });
    put(c, 'lamp_post', ta, 'streetlamp', 4, { f: 0.42, o: 0.42, side: a });
    enclose(c, edgeOf(ta, a), 1, 'side');
    enclose(c, edgeOf(ta, c.back), 1, 'back');
    enclose(c, edgeOf(ta, c.front), 1, 'front');
    pillar(c, ta, a);
    // with no room for a working side the garden holds the wood pile and the shed or well
    if (!work) {
      put(c, 'woodpile', ta, 'woodpile', 1, { f: 0.04, o: -0.4, side: a });
      put(c, accent, ta, 'accent', 2, { f: -0.3, o: -0.24, side: a });
    }
  }
  if (work) {
    floor(c, 'yard_cobble', tb, 'cobble', 4, 4, true);
    put(c, 'woodpile', tb, 'woodpile', 1, { f: -0.3, o: 0.16, side: b });
    put(c, accent, tb, 'accent', 2, { f: 0.02, o: -0.04, side: b });
    put(c, alongAxis('bench', across), tb, 'bench', 4, { f: 0.38, o: 0.06, side: b });
    enclose(c, edgeOf(tb, b), 2, 'side');
    enclose(c, edgeOf(tb, c.back), 2, 'back');
    enclose(c, edgeOf(tb, c.front), 2, 'front');
    pillar(c, tb, b);
  }
  // a town plot is cobbled behind the house as well
  if (orchard) floor(c, 'yard_cobble', tk, 'backCobble', 4, 4, true);
  if (cornerA) floor(c, 'yard_cobble', ca, 'sideCobble', 4, 4, true);
  if (orchard) put(c, c.pick(ORCHARD, 25), tk, 'tree', 2, { f: -0.05 });
  if (cornerA) {
    if (c.r(26) < 0.22) put(c, alongAxis('yard_washing', across), ca, 'washing', 2);
    else {
      const crop = c.pick(CROPS, 27),
        before = c.out.length;
      floor(c, crop, ca, 'bed', 2);
      if (c.out.length > before && c.r(29) < 1 / 3) put(c, 'yard_scarecrow', ca, 'scarecrow', 2);
    }
  }
  if (cornerB) {
    const heap = ['yard_compost', 'hay_bales', alongAxis('yard_barrow', across)];
    put(c, c.pick(heap, 28), cb, 'compost', 2, { to: 3, f: 0.1 });
    floor(c, 'yard_cobble', cb, 'cornerCobble', 4, 4, true);
    put(c, 'tub_geranium', cb, 'compost', 4, { f: 0.1 });
  }
  // the paving before the door, over the path there
  if (c.reach) {
    const tx = c.site.x + DIR_DX[c.front] * 0.6,
      ty = c.site.y + DIR_DY[c.front] * 0.6;
    c.span = [3, 4];
    c.add(
      {
        frame: dressingKey('doorstep'),
        layer: 'ground',
        tx,
        ty,
        tiles: [c.reach],
        depth: 0,
        walk: true,
      },
      'doorstep',
    );
    c.span = undefined;
  }
}

/**
 * The forecourt of a town hall or a station: paving before the street door that widens with the
 * town, lamps at its ends, then benches and planters, then trees, topiary and, at a town hall, a
 * fountain. The way from the door stays open. Beside it a town hall gets a market and a small park,
 * a station what travellers need.
 */
function forecourt(c: Ctx) {
  const s = c.site,
    side = s.street?.side ?? c.front,
    across = side === Dir.N || side === Dir.S ? 'x' : 'y',
    near = sideStrip(s, side),
    far = sideStrip(s, side, 2),
    flanks = SIDES.filter((d) => d !== side && d !== s.platform?.side && d !== (side + 2) % 4);
  c.laid = true;
  for (const [strip, from] of [
    [near, 1],
    [far, 3],
  ] as const)
    for (const t of strip)
      if (c.clear(t.x, t.y, 'any', false)) floor(c, 'yard_cobble', t, 'cobble', from, 4, true);
  const open = (t: Tile) => c.free(t.x, t.y, 'any', false) && !c.env.track?.(t.x, t.y),
    used = new Set<string>(),
    place = (strip: readonly Tile[], k: number, name: string, from: YardStage, f = 0) => {
      const t = strip[k];
      if (!t || used.has(`${t.x},${t.y}`) || !open(t)) return false;
      used.add(`${t.x},${t.y}`);
      put(c, name, t, 'civic', from, { f });
      return true;
    },
    /** a lamp that has a second lantern once the town is grown */
    lamp = (k: number) => {
      const t = near[k];
      if (!t || used.has(`${t.x},${t.y}`) || !open(t)) return;
      used.add(`${t.x},${t.y}`);
      put(c, 'lamp_post', t, 'civic', 1, { to: 2 });
      put(c, 'lamp_double', t, 'civic', 3);
    };
  const last = near.length - 1;
  lamp(0);
  lamp(last);
  place(near, 1, alongAxis('bench', across), 2);
  place(near, last - 1, alongAxis('planter', across), 2);
  // the fountain stands beside the way from the door, or past it, straight before the door
  if (s.kind === 'town' && !place(far, Math.floor(far.length / 2) + 1, 'fountain', 3, 0.1)) {
    const row = sideStrip(s, side, 3),
      way = s.street?.reach;
    place(
      row,
      row.findIndex((t) => !!way && (across === 'x' ? t.x === way.x : t.y === way.y)),
      'fountain',
      3,
    );
  }
  place(far, 0, c.pick(STREET_TREES, 31), 2);
  place(far, far.length - 1, c.pick(STREET_TREES, 32), 3);
  place(far, 1, alongAxis('bench', across), 3);
  place(far, far.length - 2, 'tub_geranium', 4);
  for (const [n, d] of flanks.entries()) {
    const strip = sideStrip(s, d);
    place(strip, 1, 'topiary', 2);
    place(strip, strip.length - 2, c.pick(STREET_TREES, 33 + n), 3);
    place(strip, 2, alongAxis('planter', d === Dir.N || d === Dir.S ? 'x' : 'y'), 4);
  }
  if (s.kind === 'town') {
    // the market: a paved row beyond the forecourt with its stalls
    const market = sideStrip(s, side, 3);
    for (const t of market)
      if (c.clear(t.x, t.y, 'any', false)) floor(c, 'yard_cobble', t, 'market', 3, 4, true);
    const stalls = c.shuffle(['stall_fruit', 'stall_bread', 'stall_flowers'], 35);
    let k = 0;
    for (const [n, name] of stalls.entries())
      while (k < market.length && !place(market, k++, alongAxis(name, across), n ? 4 : 3));
  }
  // the park lies to the left and right of the forecourt, never past the building's track side
  const reach = s.kind === 'town' ? 4 : 3,
    width = c.ext(side),
    park = Array.from({ length: reach - 1 }, (_, k) => k + 2)
      .flatMap((k) => [-k, width - 1 + k].map((lat) => ({ k, lat })))
      .flatMap(({ k, lat }) =>
        Array.from({ length: reach + 1 }, (_, out) => ({
          t: c.at(side, lat, out),
          far: k + out * 0.6 + c.r(300 + (lat + 8) * 8 + out) * 1.2,
        })),
      )
      .filter((q) => !c.env.track?.(q.t.x, q.t.y))
      .sort((a, b) => a.far - b.far)
      .map((q) => q.t),
    way = c.r(37) < 0.5 ? 'x' : 'y';
  setOut(
    c,
    park,
    s.kind === 'town'
      ? [
          ['street_pump', 1],
          [c.r(39) < 0.5 ? 'flower_round' : alongAxis('rose_bed', way), 2],
          ['statue', 3],
          ['bandstand', 3],
          // no two squares alike
          ...c.shuffle<readonly [string, YardStage]>(
            [
              [alongAxis('box_hedge', way), 4],
              ['memorial', 4],
              ['cafe_table', 4],
              ['drinking_fountain', 3],
              [alongAxis('organ', way), 3],
              [alongAxis('flower_cart', way), 4],
              ['phone_box', 4],
            ],
            38,
          ),
        ]
      : [
          ['post_clock', 1],
          [alongAxis(c.r(39) < 0.5 ? 'bike_rack' : 'horse_trough', way), 2],
          ...c.shuffle<readonly [string, YardStage]>(
            [
              ['poster_column', 3],
              ['kiosk', 3],
              ['cafe_table', 4],
              ['letter_box', 2],
              [alongAxis('news_stand', way), 3],
              [alongAxis('tram_shelter', way), 3],
              [alongAxis('cab', way), 3],
              ['phone_box', 4],
            ],
            38,
          ),
        ],
    'civic',
    true,
  );
}

/**
 * A warehouse's or a depot's yard: at the depot what the line is kept up with (sleepers, rails, coal,
 * tools), at the warehouse a crane and what waits for a train.
 */
function worksYard(c: Ctx) {
  const s = c.site,
    skip = s.platform?.side,
    tiles = SIDES.filter((d) => d !== skip).flatMap((d) => sideStrip(s, d)),
    // nothing on the track's side, its corners included
    seen = new Set<string>(
      skip === undefined ? [] : sideStrip(s, skip).map((t) => `${t.x},${t.y}`),
    ),
    pool = c.shuffle(tiles, 13).filter((t) => {
      const k = `${t.x},${t.y}`;
      if (seen.has(k) || c.covered(t.x, t.y) || !c.free(t.x, t.y, 'any', false)) return false;
      seen.add(k);
      return true;
    });
  const axis = c.r(61) < 0.5 ? 'x' : 'y',
    other = axis === 'x' ? 'y' : 'x',
    list =
      s.kind === 'depot'
        ? [
            alongAxis('coal_bunker', axis),
            alongAxis('sleepers', axis),
            alongAxis('tool_chests', other),
            ...c.shuffle(
              [
                alongAxis('rail_pile', other),
                alongAxis('track_hut', axis),
                alongAxis('flywheel', other),
                alongAxis('rail_trolley', axis),
                'water_tank',
                'ballast_heap',
                'oil_drums',
              ],
              62,
            ),
          ]
        : [
            c.r(64) < 0.5 ? 'hand_crane' : alongAxis('derrick', axis),
            ...c.shuffle(
              [
                alongAxis('timber_logs', axis),
                alongAxis('timber_planks', other),
                alongAxis('barrel_heap', axis),
                alongAxis('girders', other),
                alongAxis('loading_ramp', other),
                'sack_heap',
                'brick_pallet',
                'crate_stack',
                c.pick(GOODS, 63),
              ],
              62,
            ),
          ];
  pool.slice(0, 6).forEach((t, k) => stand(c, list[k], t, 90 + k, 'goods', 0.08));
}

/** The edge of tile `t` on side `d`, as a run's line. */
function edgeOf(t: Tile, d: Dir): Edge {
  return d === Dir.N
    ? { axis: 'x', fixed: t.y - 0.5, from: t.x - 0.5, to: t.x + 0.5 }
    : d === Dir.S
      ? { axis: 'x', fixed: t.y + 0.5, from: t.x - 0.5, to: t.x + 0.5 }
      : d === Dir.W
        ? { axis: 'y', fixed: t.x - 0.5, from: t.y - 0.5, to: t.y + 0.5 }
        : { axis: 'y', fixed: t.x + 0.5, from: t.y - 0.5, to: t.y + 0.5 };
}

/** Every piece a place can ever have, at all its stages, decided from the seed and the place. */
function layoutSite(env: PlanEnv, site: DressingSite): Piece[] {
  const c = new Ctx(env, site);
  switch (site.kind) {
    case 'farm':
      farm(c);
      break;
    case 'station':
      goods(c, 2 + Math.floor(c.r(1) * 2), ['crate', 'sacks', 'barrels']);
      forecourt(c);
      break;
    case 'warehouse':
    case 'depot':
      worksYard(c);
      break;
    case 'lumber':
      ringObjects(
        c,
        [
          'woodpile',
          'log_stack_A',
          'log_stack_B',
          'board_stack_A',
          'board_stack_B',
          'sawdust',
        ].concat('log_sledge_A', 'log_sledge_B'),
        3 + (c.r(2) < 0.5 ? 1 : 0),
        'woodpile',
      );
      break;
    case 'quarry':
      ringObjects(
        c,
        ['rocks_large', 'rocks_small', 'stone_blocks', 'grindstone_A', 'grindstone_B'].concat(
          'stone_blocks',
          'workbench_A',
          'workbench_B',
          'mine_tub_A',
          'mine_tub_B',
          'ore_heap',
        ),
        5,
        'rocks',
      );
      break;
    case 'town':
      forecourt(c);
      break;
    case 'house':
      plot(c);
      break;
  }
  return c.out;
}

/** The pieces of a layout that its place shows at its stage. */
export function atStage(pieces: readonly Piece[], stage: YardStage = 1) {
  return pieces.filter((p) => stage >= (p.from ?? 0) && stage <= (p.to ?? 4));
}

/** A bed: soil or flowers, unlike paving and trodden earth. */
const isBed = (p: Piece) => p.layer === 'ground' && !p.walk && !p.frame.endsWith('path_patch');

/**
 * What every place shows at its stage. A tile holds a bed or paving, never both: where a bed lies,
 * of this place or another, the paving leaves the tile out, and two places never pave one tile.
 */
export function shownAll(
  layout: ReadonlyMap<string, readonly Piece[]>,
  sites: readonly DressingSite[],
) {
  const plans = new Map(sites.map((s) => [s.key, atStage(layout.get(s.key)!, s.stage)]));
  const at = (p: Piece) => `${p.tiles[0].x},${p.tiles[0].y}`,
    beds = new Set<string>(),
    paved = new Map<string, string>();
  for (const pieces of plans.values()) for (const p of pieces) if (isBed(p)) beds.add(at(p));
  for (const key of [...plans.keys()].sort())
    plans.set(
      key,
      plans.get(key)!.filter((p) => {
        if (p.layer !== 'ground' || !p.walk) return true;
        const k = at(p);
        if (beds.has(k) || (paved.get(k) ?? key) !== key) return false;
        paved.set(k, key);
        return true;
      }),
    );
  return plans;
}

/** The pieces one place shows. */
export function planSite(env: PlanEnv, site: DressingSite): Piece[] {
  return shownAll(new Map([[site.key, layoutSite(env, site)]]), [site]).get(site.key)!;
}

/** A flat piece or a single thing takes its tile; a run or a pillar stands between two. */
const takes = (p: Piece) => !p.walk && (p.layer === 'ground' || p.tiles.length === 1);

/**
 * Every place's pieces, planned in key order so that none goes under another place's building, on
 * a tile or a line an earlier place has taken, or across a door's way in and out.
 */
export function layoutAll(env: PlanEnv, sites: readonly DressingSite[]) {
  const footprints = new Set<string>(),
    claimed = new Set<string>(),
    reserved = new Set<string>(),
    lines = new Set<string>(),
    plans = new Map<string, Piece[]>();
  for (const s of sites) {
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) footprints.add(`${x},${y}`);
    // a door's outside, the tile beyond it and the two beside that: no yard, goods or crop closes
    // them, so the way out always has a tile to leave by, whatever the neighbours' yards take
    for (const door of [s.street, s.platform])
      if (door) {
        reserved.add(`${door.reach.x},${door.reach.y}`);
        // a door on a lane has its way out: the gardens across the lane keep their room
        if (env.road?.(door.reach.x, door.reach.y)) continue;
        const bx = door.reach.x + DIR_DX[door.side],
          by = door.reach.y + DIR_DY[door.side];
        reserved.add(`${bx},${by}`);
        for (const turn of [1, 3] as const) {
          const d = rotateDir(door.side, turn);
          reserved.add(`${bx + DIR_DX[d]},${by + DIR_DY[d]}`);
        }
      }
  }
  for (const s of [...sites].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const pieces = layoutSite(
      { map: env.map, footprints, claimed, reserved, lines, road: env.road, track: env.track },
      s,
    );
    plans.set(s.key, pieces);
    for (const p of pieces.filter(takes)) for (const t of p.tiles) claimed.add(`${t.x},${t.y}`);
    for (const p of pieces) if (p.axis) lines.add(lineKey(p.tiles[0], p.tiles[1]));
  }
  return plans;
}

/** Each place's shown pieces: its layout at its stage. A stage never moves a tile's owner. */
export function planAll(env: PlanEnv, sites: readonly DressingSite[]) {
  return shownAll(layoutAll(env, sites), sites);
}

/** The line between two neighbouring tiles. */
const lineKey = (a: Tile, b: Tile) =>
  a.x < b.x || a.y < b.y ? `${a.x},${a.y}|${b.x},${b.y}` : `${b.x},${b.y}|${a.x},${a.y}`;

/** Path pictures by the arms of a tile, one bit per `Dir` (N 1, E 2, S 4, W 8). */
const PATH_BY_ARMS: readonly (string | null)[] = [
  null,
  'path_end_n',
  'path_end_e',
  'path_bend_right',
  'path_end_s',
  'path_B',
  'path_bend_low',
  'path_T_e',
  'path_end_w',
  'path_bend_high',
  'path_A',
  'path_T_n',
  'path_bend_left',
  'path_T_w',
  'path_T_s',
  'path_cross',
];

/** The picture of a path tile with these arms. */
export function pathFrame(arms: readonly Dir[]): string | null {
  return PATH_BY_ARMS[arms.reduce((m, d) => m | (1 << d), 0)];
}

/** How far apart two doors may be (tiles, along the grid) to be joined, and a route's length. */
const MAX_DOORS = 10;
const MAX_ROUTE = 14;
/**
 * Route costs: a new tile, a tile already worn (routes merge into one), a corner, a tile within one
 * tile of a rail, a rail crossed. A corner costs more than a step, so a route bends only as often
 * as the ground makes it, and it keeps clear of a rail where it can.
 */
const STEP = 20,
  WORN = 10,
  TURN = 28,
  NEAR = 18,
  CROSS = 22;
/**
 * The most path tiles in a row that may lie within one tile of a rail. A rail tile a path crosses
 * is passed without counting, so a straight crossing of one track costs two.
 */
export const MAX_ALONG_RAIL = 3;

const dirBetween = (a: Tile, b: Tile): Dir =>
  b.x > a.x ? Dir.E : b.x < a.x ? Dir.W : b.y > a.y ? Dir.S : Dir.N;
const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;

/** Whether a rail lies in the eight tiles round (x, y), the tile's own not counted. */
function nearRail(rail: (x: number, y: number) => boolean, x: number, y: number) {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && rail(x + dx, y + dy)) return true;
  return false;
}

/**
 * The most path tiles in a row within one tile of a rail, over every walk along the net (`net`:
 * tile "x,y" to its arm bits). A rail tile on the way passes without counting. Stops counting past
 * `MAX_ALONG_RAIL`: the answer is then one more than the limit at least.
 */
export function railChain(
  net: ReadonlyMap<string, number>,
  rail: (x: number, y: number) => boolean,
) {
  const at = (k: string) => k.split(',').map(Number) as [number, number],
    onRail = (k: string) => rail(...at(k)),
    counted = (k: string) => !onRail(k) && nearRail(rail, ...at(k)),
    live = (k: string) => onRail(k) || nearRail(rail, ...at(k));
  let best = 0;
  const walk = (k: string, seen: Set<string>, n: number) => {
    n += counted(k) ? 1 : 0;
    best = Math.max(best, n);
    if (n > MAX_ALONG_RAIL) return;
    seen.add(k);
    const [x, y] = at(k),
      arms = net.get(k) ?? 0;
    for (const d of SIDES) {
      const next = `${x + DIR_DX[d]},${y + DIR_DY[d]}`;
      if (arms & (1 << d) && net.has(next) && !seen.has(next) && live(next)) walk(next, seen, n);
    }
    seen.delete(k);
  };
  for (const k of net.keys()) if (live(k)) walk(k, new Set(), 0);
  return best;
}

/** How far past the places a road is followed (tiles): one that leaves them comes back as another. */
const ROAD_ROUND = MAX_DOORS + 6;

/** The road tiles round the places ("x,y"), each to the name of the road it hangs together with. */
function roadNets(env: PlanEnv, sites: readonly DressingSite[]) {
  const out = new Map<string, string>(),
    { road, map } = env;
  if (!road || !sites.length) return out;
  const tiles = new Set<string>();
  for (const s of sites) {
    if (!s.street) continue;
    const { x, y } = s.street.reach;
    for (let ty = Math.max(0, y - ROAD_ROUND); ty <= Math.min(map.h - 1, y + ROAD_ROUND); ty++)
      for (let tx = Math.max(0, x - ROAD_ROUND); tx <= Math.min(map.w - 1, x + ROAD_ROUND); tx++)
        if (road(tx, ty)) tiles.add(`${tx},${ty}`);
  }
  for (const k of tiles) {
    if (out.has(k)) continue;
    const name = `~road ${k}`,
      queue = [k];
    out.set(k, name);
    for (const t of queue) {
      const [x, y] = t.split(',').map(Number);
      for (const d of SIDES) {
        const next = `${x + DIR_DX[d]},${y + DIR_DY[d]}`;
        if (!tiles.has(next) || out.has(next)) continue;
        out.set(next, name);
        queue.push(next);
      }
    }
  }
  return out;
}

/** What a route may and may not do over the ground (`planPaths`). */
interface Way {
  open(x: number, y: number): boolean;
  worn(x: number, y: number): boolean;
  walled(a: Tile, b: Tile): boolean;
  /** a rail lies on the tile; a route crosses it straight on, or not at all */
  rail?(x: number, y: number): boolean;
  /** the tile is within one tile of a rail */
  near?(x: number, y: number): boolean;
  /** a path along `axis` may cross the rail on the tile */
  crossing?(x: number, y: number, axis: 'x' | 'y'): boolean;
  /** the tile is a road the route may end at */
  road?(x: number, y: number): boolean;
}

/**
 * The cheapest route from `from` to `to` over open ground (bucket queue, fixed tie order), starting
 * out the way the door it leaves faces (`heading`: a first turn costs a bend). It may
 * not run more than `MAX_ALONG_RAIL` tiles in a row within one tile of a rail, and crosses a rail
 * only on a straight line, entering and leaving the rail tile in one direction. With no `to` it ends
 * at the first road (`way.road`): the road's tile is the last of the route.
 */
function route(from: Tile, to: Tile | null, way: Way, heading: Dir | -1 = -1): Tile[] | null {
  interface Node {
    x: number;
    y: number;
    dir: Dir | -1;
    len: number;
    /** path tiles in a row so far that lie within one tile of a rail */
    run: number;
    prev: Node | null;
  }
  const isRail = (x: number, y: number) => !!way.rail?.(x, y),
    isNear = (x: number, y: number) => !!way.near?.(x, y);
  if (!way.open(from.x, from.y) || isRail(from.x, from.y)) return null;
  if (to && (!way.open(to.x, to.y) || isRail(to.x, to.y))) return null;
  const buckets: Node[][] = [
      [
        {
          x: from.x,
          y: from.y,
          dir: heading,
          len: 1,
          run: isNear(from.x, from.y) ? 1 : 0,
          prev: null,
        },
      ],
    ],
    done = new Set<string>();
  for (let cost = 0; cost < buckets.length; cost++)
    for (const n of buckets[cost] ?? []) {
      const key = `${n.x},${n.y},${n.dir},${n.run}`;
      if (done.has(key)) continue;
      done.add(key);
      if (to ? n.x === to.x && n.y === to.y : way.road!(n.x, n.y)) {
        const out: Tile[] = [];
        for (let k: Node | null = n; k; k = k.prev) out.push({ x: k.x, y: k.y });
        return out.reverse();
      }
      if (n.len >= MAX_ROUTE) continue;
      const here = isRail(n.x, n.y);
      for (const d of SIDES) {
        if (n.dir !== -1 && d === opposite(n.dir)) continue;
        // out of a crossing straight on
        if (here && d !== n.dir) continue;
        const x = n.x + DIR_DX[d],
          y = n.y + DIR_DY[d],
          end = !to && way.road!(x, y);
        if ((!end && !way.open(x, y)) || way.walled(n, { x, y })) continue;
        const rail = isRail(x, y);
        if (
          rail &&
          (n.dir !== d ||
            (way.crossing && !way.crossing(x, y, d === Dir.E || d === Dir.W ? 'x' : 'y')))
        )
          continue;
        const counted = !rail && isNear(x, y),
          run = rail ? n.run : counted ? n.run + 1 : 0;
        if (run > MAX_ALONG_RAIL) continue;
        const next =
          cost +
          (way.worn(x, y) ? WORN : STEP) +
          (counted ? NEAR : 0) +
          (rail ? CROSS : 0) +
          (n.dir !== -1 && d !== n.dir ? TURN : 0);
        (buckets[next] ??= []).push({ x, y, dir: d, len: n.len + 1, run, prev: n });
      }
    }
  return null;
}

/**
 * Worn paths between neighbouring places: each place joins its street door to the nearest door it
 * is not yet joined to, over free flat ground. Routes share tiles where they can, and a tile's
 * picture follows from the arms that meet on it (bends, junctions, ends). A door no path reaches
 * gets a patch of trodden ground.
 *
 * The rails the player has laid (`env.track`) shape the net: no run of more than `MAX_ALONG_RAIL`
 * tiles lies within one tile of a rail, whether one route makes it or two meeting ones, and a rail
 * is crossed only straight on (and, where the game says which way a level crossing lies,
 * square to it). A door that cannot be joined that way ends in a patch.
 *
 * A road (`env.road`) is part of the net already: the places on one road are joined by it, no path
 * lies on it or beside another way to the same place, and a place off it may join by a path that
 * ends at the road.
 */
export function planPaths(
  env: PlanEnv,
  sites: readonly DressingSite[],
  plans?: ReadonlyMap<string, readonly Piece[]>,
): Piece[] {
  // a path goes round what the places have planned, and through a fence only at its gate
  const claimed = new Set<string>(),
    fences = new Set<string>();
  for (const p of [...(plans?.values() ?? [])].flat())
    if (takes(p)) for (const t of p.tiles) claimed.add(`${t.x},${t.y}`);
    else if (p.axis && !p.frame.includes('fence_gate')) fences.add(lineKey(p.tiles[0], p.tiles[1]));
  const at = (s: DressingSite) => new Ctx({ map: env.map, claimed }, s),
    walled = (a: Tile, b: Tile) => fences.has(lineKey(a, b)),
    levelIs = (x: number, y: number, level: number) => levelAt(env.map, x, y) === level,
    rail = env.track ? (x: number, y: number) => !!env.track!(x, y) : undefined,
    near = rail && ((x: number, y: number) => !rail(x, y) && nearRail(rail, x, y)),
    crossing =
      env.crossAxis && ((x: number, y: number, axis: 'x' | 'y') => env.crossAxis!(x, y) === axis);
  const foot = new Set<string>(),
    sorted = [...sites].sort((a, b) => (a.key < b.key ? -1 : 1));
  for (const s of sorted)
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) foot.add(`${x},${y}`);

  /** tile -> arm bits, and the level and place of the route that wore it first */
  const worn = new Map<string, { t: Tile; arms: number; level: number; site: string }>(),
    group = new Map<string, string>();
  const root = (k: string): string => {
    const up = group.get(k);
    return up === undefined ? k : root(up);
  };

  // the roads as they hang together: each has a group of its own, with every door that is on it
  const roads = roadNets(env, sorted);
  for (const s of sorted) {
    const net = s.street && roads.get(`${s.street.reach.x},${s.street.reach.y}`);
    if (net) group.set(root(s.key), root(net));
  }

  for (const a of sorted) {
    if (!a.street) continue;
    const c = at(a),
      open = (x: number, y: number) =>
        !foot.has(`${x},${y}`) &&
        !env.road?.(x, y) &&
        c.clear(x, y, 'any', false) &&
        (worn.get(`${x},${y}`)?.level ?? c.level) === c.level;
    // street doors only: a platform door faces the rails
    const far = (t: Tile) => Math.abs(t.x - a.street!.reach.x) + Math.abs(t.y - a.street!.reach.y),
      targets: { key: string; door: DressingSite['street']; dist: number }[] = sorted
        .filter((b) => b !== a && b.street && root(b.key) !== root(a.key))
        .map((b) => ({ key: b.key, door: b.street, dist: far(b.street!.reach) }));
    // the nearest road that does not lead here yet, at its nearest tile
    let road: { key: string; dist: number } | null = null;
    for (const [k, net] of roads) {
      if (root(net) === root(a.key)) continue;
      const [x, y] = k.split(',').map(Number),
        dist = far({ x, y });
      if (!road || dist < road.dist) road = { key: net, dist };
    }
    if (road) targets.push({ ...road, door: null });
    const reachable = targets
      .filter((t) => t.dist <= MAX_DOORS)
      // of a door and a road as far, the road
      .sort((p, q) => p.dist - q.dist || (p.key < q.key ? -1 : 1));
    for (const t of reachable) {
      const tiles = route(
        a.street.reach,
        t.door?.reach ?? null,
        {
          open,
          worn: (x, y) => worn.has(`${x},${y}`),
          walled,
          rail,
          near,
          crossing,
          road: (x, y) => {
            const net = roads.get(`${x},${y}`);
            // not on to a level crossing, nor up or down to it
            return !!net && root(net) !== root(a.key) && !rail?.(x, y) && levelIs(x, y, c.level);
          },
        },
        a.street.side,
      );
      if (!tiles) continue;
      /** the arms the route puts on each of its tiles; a road at its end has its own */
      const marks: [Tile, Dir][] = [[tiles[0], opposite(a.street.side)]],
        last = tiles.length - 1;
      if (t.door) marks.push([tiles[last], opposite(t.door.side)]);
      for (let k = 1; k <= last; k++) {
        marks.push([tiles[k - 1], dirBetween(tiles[k - 1], tiles[k])]);
        if (k < last || t.door) marks.push([tiles[k], dirBetween(tiles[k], tiles[k - 1])]);
      }
      const joined = t.door ? t.key : roads.get(`${tiles[last].x},${tiles[last].y}`)!;
      if (rail) {
        // two routes meeting must not make a run along a rail either
        const trial = new Map<string, number>();
        for (const [k, w] of worn) trial.set(k, w.arms);
        for (const [tile, d] of marks) {
          const k = `${tile.x},${tile.y}`;
          trial.set(k, (trial.get(k) ?? 0) | (1 << d));
        }
        if (railChain(trial, rail) > MAX_ALONG_RAIL) continue;
      }
      for (const [tile, d] of marks) {
        const k = `${tile.x},${tile.y}`;
        let w = worn.get(k);
        if (!w) worn.set(k, (w = { t: tile, arms: 0, level: c.level, site: a.key }));
        w.arms |= 1 << d;
      }
      group.set(root(a.key), root(joined));
      break;
    }
  }

  const out: Piece[] = [];
  const flat = (frame: string, t: Tile, level: number, site: string, role: string) =>
    out.push({
      id: `${role}|${t.x + env.map.originX},${t.y + env.map.originY}`,
      frame: dressingKey(frame),
      layer: 'ground',
      tx: t.x,
      ty: t.y,
      tiles: [t],
      level,
      depth: 0,
      site,
    });
  for (const w of worn.values()) flat(PATH_BY_ARMS[w.arms]!, w.t, w.level, w.site, 'path');
  for (const s of sorted) {
    if (!s.street) continue;
    const t = s.street.reach,
      c = at(s);
    if (worn.has(`${t.x},${t.y}`) || foot.has(`${t.x},${t.y}`) || env.road?.(t.x, t.y)) continue;
    if (c.clear(t.x, t.y, 'any', false)) flat('path_patch', t, c.level, s.key, 'patch');
  }
  return out;
}

/**
 * The path tiles that lie on a rail, with the axis the path runs along there ("x,y" to `x` or `y`):
 * where the renderer lays a level crossing's deck over the rail.
 */
export function pathCrossings(path: readonly Piece[], rail: (x: number, y: number) => boolean) {
  const out = new Map<string, 'x' | 'y'>();
  for (const p of path) {
    if (!/\/path_[AB]$/.test(p.frame)) continue;
    const t = p.tiles[0];
    if (rail(t.x, t.y)) out.set(`${t.x},${t.y}`, p.frame.endsWith('_A') ? 'x' : 'y');
  }
  return out;
}

/**
 * The road tiles a path ends at ("x,y"), each with the sides it comes from (bits as `Dir`): the road
 * runs an arm to it there, as it does to a street door.
 */
export function pathJoins(path: readonly Piece[], road: (x: number, y: number) => boolean) {
  const out = new Map<string, number>();
  for (const p of path) {
    const arms = PATH_BY_ARMS.findIndex((f) => f !== null && p.frame === dressingKey(f)),
      { x, y } = p.tiles[0];
    for (const d of SIDES) {
      const nx = x + DIR_DX[d],
        ny = y + DIR_DY[d];
      if (arms > 0 && arms & (1 << d) && road(nx, ny))
        out.set(`${nx},${ny}`, (out.get(`${nx},${ny}`) ?? 0) | (1 << opposite(d)));
    }
  }
  return out;
}

/** The tile chunk (8 x 8) a piece belongs to. */
export const CHUNK = 8;
export const chunkOf = (p: Piece) => ({
  cx: Math.floor(ring(p.tx) / CHUNK),
  cy: Math.floor(ring(p.ty) / CHUNK),
});

/** How far from a house a lane still gets its verge (tiles). */
const VERGE_REACH = 3;

/**
 * The verges of the lanes between the houses: on the free tiles beside a road near a house of stage
 * 2 or more, now and then a street tree or a flowering shrub, and from stage 3 a stretch of dry
 * stone wall along the lane. Decided by each tile alone, from the seed.
 */
export function planVerges(
  env: PlanEnv,
  sites: readonly DressingSite[],
  layout: ReadonlyMap<string, readonly Piece[]>,
): Piece[] {
  const road = env.road;
  if (!road) return [];
  const taken = new Set<string>();
  for (const p of [...layout.values()].flat()) for (const t of p.tiles) taken.add(`${t.x},${t.y}`);
  for (const s of sites) {
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) taken.add(`${x},${y}`);
    for (const door of [s.street, s.platform])
      if (door) taken.add(`${door.reach.x},${door.reach.y}`);
  }
  /** road tile -> the highest stage of a house near it */
  const lanes = new Map<string, { t: Tile; stage: number }>();
  for (const s of sites) {
    if (s.kind !== 'house' || (s.stage ?? 1) < 2) continue;
    for (let y = s.y - VERGE_REACH; y <= s.y + VERGE_REACH; y++)
      for (let x = s.x - VERGE_REACH; x <= s.x + VERGE_REACH; x++) {
        if (!inside(env.map, x, y) || !road(x, y)) continue;
        const k = `${x},${y}`,
          was = lanes.get(k);
        lanes.set(k, { t: { x, y }, stage: Math.max(was?.stage ?? 0, s.stage!) });
      }
  }
  const out: Piece[] = [];
  for (const [, lane] of [...lanes].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
    for (const d of SIDES) {
      const t = { x: lane.t.x + DIR_DX[d], y: lane.t.y + DIR_DY[d] },
        k = `${t.x},${t.y}`;
      if (taken.has(k) || !inside(env.map, t.x, t.y) || road(t.x, t.y)) continue;
      const level = levelAt(env.map, t.x, t.y);
      if (level !== levelAt(env.map, lane.t.x, lane.t.y)) continue;
      if (staticBlock(env.map, t.x, t.y, { level, scatter: false }) !== null) continue;
      taken.add(k);
      const wx = t.x + env.map.originX,
        wy = t.y + env.map.originY,
        r = hash2(wx, wy, env.map.seed + 911),
        piece = (name: string, tx: number, ty: number, n: number) =>
          out.push({
            id: `verge|${wx},${wy}|${n}`,
            frame: dressingKey(name),
            layer: 'object',
            tx,
            ty,
            tiles: [t],
            level,
            depth: depthKey(tx, ty, 9),
            shadow: SHADOW_WIDTH[name],
            site: 'verge',
            paved: true,
          });
      if (r < 0.3) {
        // in a grown town street trees stand in their guards
        const which = Math.floor(hash2(wx, wy, env.map.seed + 912) * STREET_TREES.length),
          name = lane.stage >= 4 && r < 0.18 ? 'tree_guard' : STREET_TREES[which];
        piece(name, t.x + DIR_DX[d] * 0.12, t.y + DIR_DY[d] * 0.12, 0);
      } else if (r < 0.62 && lane.stage >= 3) {
        // a stretch of wall along the lane, just off the road
        const along = d === Dir.N || d === Dir.S ? 'x' : 'y',
          step = segmentStep('wall');
        // now and then an old stretch, fallen in the middle
        if (r > 0.52 && r < 0.585 && lane.stage >= 4)
          piece(alongAxis('railing', along), t.x - DIR_DX[d] * 0.4, t.y - DIR_DY[d] * 0.4, 0);
        else if (r > 0.57)
          piece(alongAxis('wall_gap', along), t.x - DIR_DX[d] * 0.4, t.y - DIR_DY[d] * 0.4, 0);
        else
          for (const [n, at] of [-0.5, 0.5].entries())
            piece(
              `wall_${along === 'x' ? 'A' : 'B'}`,
              t.x - DIR_DX[d] * 0.4 + (along === 'x' ? at * step : 0),
              t.y - DIR_DY[d] * 0.4 + (along === 'y' ? at * step : 0),
              n,
            );
      } else if (r < 0.74) {
        const which = Math.floor(hash2(wx, wy, env.map.seed + 913) * SHRUBS.length);
        piece(SHRUBS[which], t.x + DIR_DX[d] * 0.2, t.y + DIR_DY[d] * 0.2, 0);
      } else if (r < 0.8 && lane.stage >= 3) {
        const side = d % 2 ? 'y' : 'x',
          street = ['poster_column', 'street_pump', 'letter_box', 'phone_box', 'hydrant'].concat(
            alongAxis('bike_rack', side),
            alongAxis('news_stand', side),
          ),
          which = Math.floor(hash2(wx, wy, env.map.seed + 914) * street.length);
        piece(street[which], t.x + DIR_DX[d] * 0.12, t.y + DIR_DY[d] * 0.12, 0);
      } else if (r < 0.88 && lane.stage >= 4) {
        // parked beside the lane, along it
        const parked = ['car_black', 'car_green', 'van', 'cab'],
          which = Math.floor(hash2(wx, wy, env.map.seed + 915) * parked.length);
        piece(
          alongAxis(parked[which], d % 2 ? 'y' : 'x'),
          t.x - DIR_DX[d] * 0.2,
          t.y - DIR_DY[d] * 0.2,
          0,
        );
      }
    }
  return out;
}

/** How far from its place a thing of the countryside is looked for (tiles). */
const COUNTRY_REACH = 8;
/** The least distance between two of one kind (tiles). */
const COUNTRY_APART = 9;

/**
 * What stands out in the country round the places: a boat and a jetty on the shore, a high seat, a
 * fallen trunk and a camp at the edge of the woods, a signpost where lanes meet, a shrine beside a
 * lane. Each place looks for one of each near it, on the tile the seed likes best, so the
 * countryside fills as the player settles it; `also` are the pieces that already stand.
 */
export function planCountry(
  env: PlanEnv,
  sites: readonly DressingSite[],
  also: Iterable<readonly Piece[]>,
): Piece[] {
  const { map, road } = env,
    taken = new Set<string>();
  for (const pieces of also)
    for (const p of pieces) for (const t of p.tiles) taken.add(`${t.x},${t.y}`);
  for (const s of sites)
    for (let y = s.y - 1; y <= s.y + s.h; y++)
      for (let x = s.x - 1; x <= s.x + s.w; x++) taken.add(`${x},${y}`);
  const terrain = (x: number, y: number) =>
      inside(map, x, y) ? (map.terrain[y * map.w + x] as Terrain) : null,
    open = (t: Tile, d: Dir) => ({ x: t.x + DIR_DX[d], y: t.y + DIR_DY[d] }),
    roads = (t: Tile) => SIDES.filter((d) => road?.(open(t, d).x, open(t, d).y)),
    /** the side of the tile on which open water lies, two tiles of it at the tile's own level */
    shore = (t: Tile) =>
      SIDES.find((d) =>
        [1, 2].every((n) => {
          const x = t.x + DIR_DX[d] * n,
            y = t.y + DIR_DY[d] * n;
          return terrain(x, y) === Terrain.Water && levelAt(map, x, y) === levelAt(map, t.x, t.y);
        }),
      ),
    woods = (t: Tile) =>
      SIDES.some((d) => terrain(open(t, d).x, open(t, d).y) === Terrain.Forest) || undefined,
    /** the side of a lane where three or more ways meet, beside the tile or across its corner */
    junction = (t: Tile) => {
      const near = roads(t);
      return near.find((d) =>
        [open(t, d), ...near.filter((e) => (e + d) % 2).map((e) => open(open(t, d), e))].some(
          (q) => road?.(q.x, q.y) && roads(q).length > 2,
        ),
      );
    },
    across = (d: Dir) => (d === Dir.E || d === Dir.W ? 'x' : 'y'),
    kinds: {
      name(t: Tile, d: Dir): string;
      /** the side it looks to, or undefined where it cannot stand */
      fits(t: Tile): Dir | undefined;
      /** how far towards that side it stands from the tile's middle */
      off: number;
    }[] = [
      { name: (_, d) => alongAxis('jetty', across(d)), fits: shore, off: 0.86 },
      {
        name: (_, d) => alongAxis('rowing_boat', across(d) === 'x' ? 'y' : 'x'),
        fits: shore,
        off: 0.34,
      },
      { name: () => 'high_seat', fits: (t) => woods(t) && Dir.N, off: 0 },
      { name: () => alongAxis('fallen_tree', 'x'), fits: (t) => woods(t) && Dir.N, off: 0 },
      { name: () => alongAxis('fallen_tree', 'y'), fits: (t) => woods(t) && Dir.N, off: 0 },
      { name: () => 'campfire', fits: (t) => woods(t) && Dir.N, off: 0 },
      {
        name: () => 'signpost',
        fits: junction,
        off: 0.1,
      },
      {
        name: () => 'shrine',
        fits: (t) => (roads(t).length === 1 ? roads(t)[0] : undefined),
        off: 0,
      },
    ],
    stood: Tile[][] = kinds.map(() => []),
    out: Piece[] = [];
  const far = (a: Tile, b: Tile) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  for (const s of [...sites].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const best: ({ t: Tile; d: Dir; r: number } | null)[] = kinds.map(() => null),
      wanted = kinds.map((_, k) => stood[k].every((o) => far(o, s) > COUNTRY_REACH));
    if (!wanted.some(Boolean)) continue;
    for (let y = s.y - COUNTRY_REACH; y < s.y + s.h + COUNTRY_REACH; y++)
      for (let x = s.x - COUNTRY_REACH; x < s.x + s.w + COUNTRY_REACH; x++) {
        const t = { x, y };
        if (!inside(map, x, y) || taken.has(`${x},${y}`) || road?.(x, y)) continue;
        if (staticBlock(map, x, y, { ground: 'any', scatter: false }) !== null) continue;
        kinds.forEach((kind, k) => {
          if (!wanted[k]) return;
          const r = hash2(x + map.originX, y + map.originY, map.seed + 931 + k);
          if (r >= (best[k]?.r ?? 1)) return;
          if (stood[k].some((o) => far(o, t) < COUNTRY_APART)) return;
          const d = kind.fits(t);
          if (d !== undefined) best[k] = { t, d, r };
        });
      }
    best.forEach((b, k) => {
      if (!b || taken.has(`${b.t.x},${b.t.y}`)) return;
      const { t, d } = b,
        name = kinds[k].name(t, d),
        tx = t.x + DIR_DX[d] * kinds[k].off,
        ty = t.y + DIR_DY[d] * kinds[k].off,
        wx = t.x + map.originX,
        wy = t.y + map.originY,
        // a jetty needs the water it stands in as well
        tiles = kinds[k].off > 0.5 ? [t, open(t, d)] : [t];
      for (const q of tiles) taken.add(`${q.x},${q.y}`);
      stood[k].push(t);
      out.push({
        id: `country|${wx},${wy}|${k}`,
        frame: dressingKey(name),
        layer: 'object',
        tx,
        ty,
        tiles,
        level: levelAt(map, t.x, t.y),
        depth: depthKey(tx, ty, 9),
        shadow: SHADOW_WIDTH[name],
        site: 'country',
      });
    });
  }
  return out;
}
