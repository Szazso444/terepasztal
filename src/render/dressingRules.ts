import { hash2 } from '../engine/rng';
import { Dir, DIR_DX, DIR_DY, depthKey, rotateDir } from '../engine/iso';
import { Terrain, type GameMap } from '../world/tiles';
import { levelAt } from '../world/elevation';
import { isTree } from './assetScale';
import { onWall, scatterFor } from './scatter';
import {
  CROPS,
  FLOWER_BEDS,
  GARDEN_CROPS,
  GOODS,
  HAY,
  ORCHARD,
  SHADOW_WIDTH,
  alongAxis,
  dressingKey,
  segmentStep,
  type Family,
} from './dressingKit';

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

export type SiteKind = 'farm' | 'lumber' | 'quarry' | 'station' | 'warehouse' | 'town' | 'house';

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
  return p.tiles.every((t) => !dynamicBlock(sees, t.x, t.y) && levelAt(map, t.x, t.y) === p.level);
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
  depth: number;
  /** width of the contact shadow it throws, world px */
  shadow?: number;
  site: string;
  /** which yard composition of its place it belongs to (houses and towns) */
  yard?: YardKind;
}

/**
 * The yard compositions a house or a town may get: a bed, a hedged bed, a walled corner, rows of
 * beds, a haystack in a fence, a woodpile, a small paddock, sheaves, a front garden either side of
 * the path from the door, a well, an orchard row, flower beds, an apiary, a washing line, a handcart
 * with goods, a scarecrow in its plot, a compost heap with a barrow, or nothing. Each is oriented
 * to the door (`Ctx.front`) and is chosen from the seed and the place (`yardOf`), among those the
 * free ground has room for.
 */
export const YARD_KINDS = [
  'plot',
  'hedged_plot',
  'walled_corner',
  'bean_rows',
  'haystack_fence',
  'woodpile',
  'paddock',
  'sheaves',
  'front_garden',
  'well_yard',
  'orchard',
  'flower_beds',
  'apiary',
  'washing',
  'cart_yard',
  'scarecrow_plot',
  'compost',
  'bare',
] as const;
export type YardKind = (typeof YARD_KINDS)[number];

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
}

const ring = (n: number) => Math.round(n);

class Ctx {
  readonly wx: number;
  readonly wy: number;
  readonly level: number;
  readonly out: Piece[] = [];
  /** the way the street door faces; a place without one faces away from its platform, else south */
  readonly front: Dir;
  /** the tile outside the street door */
  readonly reach: Tile | null;
  /** the yard composition being planned, which the pieces made meanwhile carry */
  yard: YardKind | undefined;
  /** tiles this place has taken with a flat piece or a single thing */
  readonly taken = new Set<string>();
  /** the run (by number) standing on each line between two tiles */
  readonly ownLines = new Map<string, number>();
  private runs = 0;
  private n = 0;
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
    return staticBlock(this.env.map, x, y, { level: this.level, ground, scatter }) === null;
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
    return this.clear(x, y, ground, scatter);
  }
  add(p: Omit<Piece, 'id' | 'level' | 'site'>, role: string) {
    const piece: Piece = {
      ...p,
      id: `${this.site.key}|${role}|${this.n++}`,
      level: this.level,
      site: this.site.key,
    };
    if (this.yard) piece.yard = this.yard;
    this.out.push(piece);
    if (takes(piece)) for (const t of piece.tiles) this.taken.add(`${t.x},${t.y}`);
  }
  covered(x: number, y: number) {
    const s = this.site;
    return x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
  }
  /** Runs `fn`; if it says no, everything it planned is taken back. */
  attempt(fn: () => boolean) {
    const out = this.out.length,
      n = this.n,
      runs = this.runs,
      taken = new Set(this.taken),
      lines = new Map(this.ownLines);
    if (fn()) return true;
    this.out.length = out;
    this.n = n;
    this.runs = runs;
    this.taken.clear();
    for (const k of taken) this.taken.add(k);
    this.ownLines.clear();
    for (const [k, v] of lines) this.ownLines.set(k, v);
    return false;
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
  } = {},
) {
  const step = segmentStep(family),
    n = Math.floor((edge.to - edge.from) / step + 1e-9),
    left = edge.to - edge.from - n * step,
    base = edge.from + (opts.anchor === 'to' ? left : opts.anchor === 'centre' ? left / 2 : 0),
    pieces: Piece[] = [],
    runNo = c.nextRun();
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
function lay(c: Ctx, name: string, t: Tile, role: string) {
  c.add(
    { frame: dressingKey(name), layer: 'ground', tx: t.x, ty: t.y, tiles: [t], depth: 0 },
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
  c.shuffle(pool, 17)
    .slice(0, n)
    .forEach((t, k) => stand(c, c.pick(names, 100 + k), t, 110 + k, role));
}

/** A bed of one of `kinds` on tile `t`, if the ground is free for it. */
function bed(c: Ctx, t: Tile, salt: number, kinds: readonly string[] = GARDEN_CROPS) {
  if (!c.free(t.x, t.y, 'grass', false)) return false;
  lay(c, c.pick(kinds, salt), t, 'bed');
  return true;
}

/** A standing single on tile `t`, if the ground is free for it. */
function thing(
  c: Ctx,
  t: Tile,
  names: readonly string[],
  salt: number,
  role: string,
  ground: 'grass' | 'any' = 'any',
) {
  if (!c.free(t.x, t.y, ground, false)) return false;
  stand(c, c.pick(names, salt), t, salt + 1, role);
  return true;
}

/**
 * Two edges of tile `t` that meet at a corner, `d1` and `d2` perpendicular, run in `family` (a
 * hedge or a dry wall with a pillar at each end): the tile is shut in on those sides.
 */
function corner(c: Ctx, family: Family, t: Tile, d1: Dir, d2: Dir) {
  const edges = [edgeOf(t, d1), edgeOf(t, d2)],
    step = segmentStep(family),
    ends = new Set<string>();
  for (const e of edges) {
    const other = edges[edges[0] === e ? 1 : 0],
      shared = other.fixed,
      anchor = Math.abs(shared - e.from) <= Math.abs(shared - e.to) ? 'from' : 'to',
      pieces = run(c, family, e, family, { anchor, ends: anchor === 'from' ? 'high' : 'low' });
    if (family !== 'wall' || !pieces.length) continue;
    for (const [p, sign] of [
      [pieces[0], -1],
      [pieces[pieces.length - 1], 1],
    ] as const) {
      const tx = p.axis === 'x' ? p.tx + (sign * step) / 2 : p.tx,
        ty = p.axis === 'y' ? p.ty + (sign * step) / 2 : p.ty,
        key = tx.toFixed(2) + ',' + ty.toFixed(2);
      if (ends.has(key)) continue;
      ends.add(key);
      c.add(
        {
          frame: dressingKey('wall_pillar'),
          layer: 'object',
          tx,
          ty,
          tiles: p.tiles,
          depth: depthKey(tx, ty, 9) + 0.5,
          shadow: SHADOW_WIDTH.wall_pillar,
        },
        'pillar',
      );
    }
  }
}

/** One edge along a row of tiles, on the same `side` of each. */
function rowEdge(tiles: readonly Tile[], side: Dir): Edge {
  const a = edgeOf(tiles[0], side),
    b = edgeOf(tiles[tiles.length - 1], side);
  return { ...a, from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
}

/**
 * The yards, each decided against the door: `a` is the side beside the door the place favours, `b`
 * the other; the front is the door's side and the back is opposite it. A composition says no when
 * a tile it needs is taken, and the next is tried (`yardOf`).
 */
const YARDS: Record<Exclude<YardKind, 'bare'>, (c: Ctx, a: Dir, b: Dir) => boolean> = {
  plot(c, a) {
    if (!bed(c, c.along(a, 'mid'), 21)) return false;
    // a second bed behind the first
    if (c.r(41) < 0.6) bed(c, c.along(a, 'backCorner'), 24);
    return true;
  },
  hedged_plot(c, a) {
    const t = c.along(a, 'mid');
    if (!bed(c, t, 21)) return false;
    corner(c, 'hedge', t, a, c.back);
    return true;
  },
  walled_corner(c, a) {
    const t = c.behind(a, 1)[0];
    if (!bed(c, t, 21, CROPS)) return false;
    corner(c, 'wall', t, c.back, a);
    return true;
  },
  bean_rows(c, a) {
    // two or three beds side by side behind the house, a hedge along their far edge
    const row = c.behind(a, 3);
    if (!bed(c, row[0], 21, ['crop_seedlings', 'crop_cabbage']) || !bed(c, row[1], 22))
      return false;
    let n = 2;
    if (c.r(43) < 0.55 && bed(c, row[2], 23, ['crop_seedlings', 'crop_cabbage'])) n = 3;
    run(c, 'hedge', rowEdge(row.slice(0, n), c.back), 'hedge', { anchor: 'centre' });
    return true;
  },
  haystack_fence(c, a) {
    const t = c.along(a, 'back');
    if (!thing(c, t, HAY, 40, 'hay')) return false;
    corner(c, 'fence', t, a, c.back);
    return true;
  },
  woodpile(c, a) {
    if (!thing(c, c.along(a, 'back'), ['woodpile'], 60, 'woodpile')) return false;
    thing(c, c.along(a, 'backCorner'), ['barrels', 'crate', 'sacks'], 62, 'goods');
    return true;
  },
  well_yard(c, a, b) {
    // a well against the wall, a rain barrel on the wall's other side
    if (!thing(c, c.along(a, 'mid'), ['yard_well'], 120, 'well')) return false;
    thing(c, c.along(b, 'mid'), ['yard_rain_barrel'], 122, 'barrel');
    if (c.r(45) < 0.5) thing(c, c.along(a, 'backCorner'), ['crate', 'barrels'], 124, 'goods');
    return true;
  },
  orchard(c, a) {
    // a row of fruit trees behind the house, now and then a second row behind it
    const row = c.behind(a, 3),
      trees = (tiles: Tile[], salt: number) =>
        tiles.filter((t, k) => thing(c, t, ORCHARD, salt + 2 * k, 'tree', 'grass')).length;
    if (trees(row, 130) < 2) return false;
    if (c.r(46) < 0.5) trees(c.behind(a, 3, 2), 140);
    return true;
  },
  flower_beds(c, a, b) {
    // a bed or two of flowers beside the house, a bench of skeps now and then in the other bed's place
    const t = c.along(a, 'mid');
    if (!bed(c, t, 150, FLOWER_BEDS)) return false;
    const second = c.r(47) < 0.5 ? c.along(a, 'backCorner') : c.along(b, 'mid');
    bed(c, second, 152, FLOWER_BEDS);
    return true;
  },
  apiary(c, a) {
    if (!thing(c, c.along(a, 'mid'), ['yard_skeps'], 160, 'skeps')) return false;
    bed(c, c.along(a, 'backCorner'), 162, FLOWER_BEDS);
    if (c.r(48) < 0.5) bed(c, c.behind(a, 1)[0], 164, FLOWER_BEDS);
    return true;
  },
  washing(c, a, b) {
    // a line along the wall: the axis of the tiles the wall runs along
    const axis = a === Dir.N || a === Dir.S ? 'x' : 'y';
    if (!thing(c, c.along(a, 'mid'), [alongAxis('yard_washing', axis)], 170, 'washing'))
      return false;
    thing(c, c.along(a, 'backCorner'), ['yard_rain_barrel', 'crate'], 172, 'goods');
    if (c.r(49) < 0.4) bed(c, c.along(b, 'mid'), 174, ['crop_cabbage', 'crop_seedlings']);
    return true;
  },
  cart_yard(c, a) {
    const axis = a === Dir.N || a === Dir.S ? 'x' : 'y';
    if (!thing(c, c.along(a, 'mid'), [alongAxis('yard_handcart', axis)], 180, 'cart')) return false;
    thing(
      c,
      c.along(a, 'backCorner'),
      ['hay_bales', 'barrels', 'sacks', 'crate_stack'],
      182,
      'goods',
    );
    return true;
  },
  scarecrow_plot(c, a) {
    // a plot with its scarecrow standing in it, and a second bed behind
    const t = c.along(a, 'mid');
    if (!bed(c, t, 190, ['crop_wheat', 'crop_seedlings', 'crop_plough'])) return false;
    stand(c, 'yard_scarecrow', t, 192, 'scarecrow', 0.05);
    if (c.r(50) < 0.6) bed(c, c.along(a, 'backCorner'), 194, ['crop_wheat', 'crop_stubble']);
    return true;
  },
  compost(c, a, b) {
    const axis = a === Dir.N || a === Dir.S ? 'x' : 'y';
    if (!thing(c, c.along(a, 'mid'), ['yard_compost'], 230, 'compost')) return false;
    thing(c, c.along(a, 'backCorner'), [alongAxis('yard_barrow', axis)], 232, 'barrow');
    if (c.r(51) < 0.4) thing(c, c.along(b, 'mid'), ['woodpile'], 234, 'woodpile');
    return true;
  },
  paddock(c, a) {
    // a pen against the house wall, fenced on its other three sides, with a gate on the far one
    const t = c.along(a, 'mid');
    if (!thing(c, t, ['trough'], 70, 'trough')) return false;
    const far = edgeOf(t, a);
    for (const e of [far, edgeOf(t, c.front), edgeOf(t, c.back)])
      run(c, 'fence', e, 'fence', { gate: (k) => e === far && k === 0 });
    return true;
  },
  sheaves(c, a) {
    if (!thing(c, c.along(a, 'mid'), ['wheat_sheaves'], 80, 'sheaves')) return false;
    thing(c, c.along(a, 'backCorner'), ['hay_bales', 'wheat_sheaves'], 84, 'sheaves');
    if (c.r(44) < 0.4) thing(c, c.behind(a, 1)[0], ['hay_bales'], 88, 'sheaves');
    return true;
  },
  front_garden(c, a, b) {
    // a bed either side of the path from the door, hedged on the sides away from it
    const reach = c.reach;
    if (!reach) return false;
    const ahead = { x: reach.x + DIR_DX[c.front], y: reach.y + DIR_DY[c.front] };
    if (!c.clear(ahead.x, ahead.y, 'any', false)) return false;
    const l = c.along(a, 'frontCorner'),
      r = c.along(b, 'frontCorner');
    if (!bed(c, l, 21) || !bed(c, r, 22)) return false;
    corner(c, 'hedge', l, a, c.front);
    corner(c, 'hedge', r, b, c.front);
    return true;
  },
};

/** How often each yard is meant to come up, against the others. */
const YARD_WEIGHT: Record<YardKind, number> = {
  plot: 3,
  hedged_plot: 3,
  walled_corner: 2,
  bean_rows: 2,
  haystack_fence: 2,
  woodpile: 2,
  paddock: 1.5,
  sheaves: 1.5,
  front_garden: 2,
  well_yard: 1.6,
  orchard: 2,
  flower_beds: 2,
  apiary: 1.4,
  washing: 1.6,
  cart_yard: 1.4,
  scarecrow_plot: 1.6,
  compost: 1.4,
  bare: 1.2,
};

/**
 * The yard of a house or a town: the compositions in an order drawn from the place and the seed
 * (the more often a kind is meant to come up, the earlier it tends to be), and the first that the
 * ground has room for. Nothing is drawn per frame; the same place always gets the same yard.
 */
function yardOf(c: Ctx): YardKind {
  const [a, b] = c.sides(),
    order = YARD_KINDS.map((k, i) => ({
      k,
      key: -Math.log(Math.max(c.r(200 + i), 1e-6)) / YARD_WEIGHT[k],
    })).sort((p, q) => p.key - q.key);
  for (const { k } of order) {
    if (k === 'bare') return k;
    c.yard = k;
    if (c.attempt(() => YARDS[k](c, a, b))) return k;
  }
  c.yard = undefined;
  return 'bare';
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

/** The pieces of one place, decided from the seed and the place alone. */
export function planSite(env: PlanEnv, site: DressingSite): Piece[] {
  const c = new Ctx(env, site);
  switch (site.kind) {
    case 'farm':
      farm(c);
      break;
    case 'station':
      goods(c, 2 + Math.floor(c.r(1) * 2), ['crate', 'sacks', 'barrels']);
      break;
    case 'warehouse':
      goods(c, 3 + Math.floor(c.r(1) * 2), GOODS);
      break;
    case 'lumber':
      ringObjects(c, ['woodpile'], 2 + (c.r(2) < 0.5 ? 1 : 0), 'woodpile');
      break;
    case 'quarry':
      ringObjects(c, ['rocks_large', 'rocks_small'], 2, 'rocks');
      break;
    case 'town':
    case 'house':
      yardOf(c);
      break;
  }
  return c.out;
}

/** A flat piece or a single thing takes its tile; a run or a pillar stands between two. */
const takes = (p: Piece) => p.layer === 'ground' || p.tiles.length === 1;

/**
 * Every place's pieces, planned in key order so that none goes under another place's building, on
 * a tile or a line an earlier place has taken, or across a door's way in and out.
 */
export function planAll(env: PlanEnv, sites: readonly DressingSite[]) {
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
        const bx = door.reach.x + DIR_DX[door.side],
          by = door.reach.y + DIR_DY[door.side];
        reserved.add(`${door.reach.x},${door.reach.y}`);
        reserved.add(`${bx},${by}`);
        for (const turn of [1, 3] as const) {
          const d = rotateDir(door.side, turn);
          reserved.add(`${bx + DIR_DX[d]},${by + DIR_DY[d]}`);
        }
      }
  }
  for (const s of [...sites].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const pieces = planSite({ map: env.map, footprints, claimed, reserved, lines }, s);
    plans.set(s.key, pieces);
    for (const p of pieces.filter(takes)) for (const t of p.tiles) claimed.add(`${t.x},${t.y}`);
    for (const p of pieces) if (p.axis) lines.add(lineKey(p.tiles[0], p.tiles[1]));
  }
  return plans;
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
}

/**
 * The cheapest route from `from` to `to` over open ground (bucket queue, fixed tie order), starting
 * out the way the door it leaves faces (`heading`: a first turn costs a bend). It may
 * not run more than `MAX_ALONG_RAIL` tiles in a row within one tile of a rail, and crosses a rail
 * only on a straight line, entering and leaving the rail tile in one direction.
 */
function route(from: Tile, to: Tile, way: Way, heading: Dir | -1 = -1): Tile[] | null {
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
  if (!way.open(from.x, from.y) || !way.open(to.x, to.y)) return null;
  if (isRail(from.x, from.y) || isRail(to.x, to.y)) return null;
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
      if (n.x === to.x && n.y === to.y) {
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
          y = n.y + DIR_DY[d];
        if (!way.open(x, y) || way.walled(n, { x, y })) continue;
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

  for (const a of sorted) {
    if (!a.street) continue;
    const c = at(a),
      open = (x: number, y: number) =>
        !foot.has(`${x},${y}`) &&
        c.clear(x, y, 'any', false) &&
        (worn.get(`${x},${y}`)?.level ?? c.level) === c.level;
    // street doors only: a platform door faces the rails
    const targets = sorted
      .filter((b) => b !== a && b.street && root(b.key) !== root(a.key))
      .map((b) => ({
        site: b,
        door: b.street!,
        dist:
          Math.abs(b.street!.reach.x - a.street!.reach.x) +
          Math.abs(b.street!.reach.y - a.street!.reach.y),
      }))
      .filter((t) => t.dist <= MAX_DOORS)
      .sort((p, q) => p.dist - q.dist || (p.site.key < q.site.key ? -1 : 1));
    for (const t of targets) {
      const tiles = route(
        a.street.reach,
        t.door.reach,
        { open, worn: (x, y) => worn.has(`${x},${y}`), walled, rail, near, crossing },
        a.street.side,
      );
      if (!tiles) continue;
      /** the arms the route puts on each of its tiles */
      const marks: [Tile, Dir][] = [
        [tiles[0], opposite(a.street.side)],
        [tiles[tiles.length - 1], opposite(t.door.side)],
      ];
      for (let k = 1; k < tiles.length; k++) {
        marks.push([tiles[k - 1], dirBetween(tiles[k - 1], tiles[k])]);
        marks.push([tiles[k], dirBetween(tiles[k], tiles[k - 1])]);
      }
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
      group.set(root(a.key), root(t.site.key));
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
    if (s.kind === 'house' || !s.street) continue;
    const t = s.street.reach,
      c = at(s);
    if (worn.has(`${t.x},${t.y}`) || foot.has(`${t.x},${t.y}`)) continue;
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

/** The tile chunk (8 x 8) a piece belongs to. */
export const CHUNK = 8;
export const chunkOf = (p: Piece) => ({
  cx: Math.floor(ring(p.tx) / CHUNK),
  cy: Math.floor(ring(p.ty) / CHUNK),
});
