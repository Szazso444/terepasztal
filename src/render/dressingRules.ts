import { hash2 } from '../engine/rng';
import { Dir, depthKey } from '../engine/iso';
import { Terrain, type GameMap } from '../world/tiles';
import { levelAt } from '../world/elevation';
import { isTree } from './assetScale';
import { onWall, scatterFor } from './scatter';
import {
  CROPS,
  GARDEN_CROPS,
  GOODS,
  HAY,
  SHADOW_WIDTH,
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
  if (t === Terrain.Forest) return 'forest';
  if (t === Terrain.Hill || t === Terrain.Mountain || t === Terrain.Ice) return 'cliff';
  if (t !== Terrain.Grass && (o.ground !== 'any' || (t !== Terrain.Sand && t !== Terrain.Rock)))
    return 'terrain';
  if (onWall(map, x, y)) return 'cliff';
  if (o.level !== undefined && levelAt(map, x, y) !== o.level) return 'slope';
  for (const p of map.props.get(i) ?? []) {
    if (p.kind === 'coal') return 'deposit';
    if (p.kind === 'oil') return 'oil';
    if (isTree(p.kind)) return 'forest';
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
  return p.tiles.every((t) => !dynamicBlock(env, t.x, t.y) && levelAt(map, t.x, t.y) === p.level);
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
}

/** What planning reads. */
export interface PlanEnv {
  map: GameMap;
}

const ring = (n: number) => Math.round(n);

class Ctx {
  readonly wx: number;
  readonly wy: number;
  readonly level: number;
  readonly out: Piece[] = [];
  private n = 0;
  constructor(
    readonly env: PlanEnv,
    readonly site: DressingSite,
  ) {
    this.wx = site.x + env.map.originX;
    this.wy = site.y + env.map.originY;
    this.level = levelAt(env.map, site.x, site.y);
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
  ok(x: number, y: number, ground: 'grass' | 'any' = 'grass', scatter = true) {
    return staticBlock(this.env.map, x, y, { level: this.level, ground, scatter }) === null;
  }
  add(p: Omit<Piece, 'id' | 'level' | 'site'>, role: string) {
    this.out.push({
      ...p,
      id: `${this.site.key}|${role}|${this.n++}`,
      level: this.level,
      site: this.site.key,
    });
  }
  covered(x: number, y: number) {
    const s = this.site;
    return x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h;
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
    /** which end the first segment starts at; the leftover goes to the other, or half to each */
    anchor?: 'from' | 'to' | 'centre';
  } = {},
) {
  const step = segmentStep(family),
    n = Math.floor((edge.to - edge.from) / step + 1e-9),
    left = edge.to - edge.from - n * step,
    base = edge.from + (opts.anchor === 'to' ? left : opts.anchor === 'centre' ? left / 2 : 0),
    pieces: Piece[] = [];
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
    if (tiles.some((t) => !c.ok(t.x, t.y, 'grass', false))) continue;
    const gate = opts.gate?.(k, n) && edge.axis === 'x';
    const tx = edge.axis === 'x' ? mid : edge.fixed,
      ty = edge.axis === 'x' ? edge.fixed : mid;
    c.add(
      {
        frame: dressingKey(gate ? 'fence_gate' : `${family}_${edge.axis === 'x' ? 'A' : 'B'}`),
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
    if (tiles.some((t) => !c.ok(t.x, t.y, 'grass', false))) continue;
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
      (t) => !c.covered(t.x, t.y) && c.ok(t.x, t.y, 'any', false) && !sameTile(t, s.street?.reach),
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
  // the gateway goes on one of the three outer edges; a gate only where its picture exists
  const outer = edges.filter((e) => !e.inner),
    gateEdge = outer[Math.min(outer.length - 1, Math.floor(c.r(30) * outer.length))];
  for (const e of edges) {
    const n = Math.floor((e.to - e.from) / segmentStep('fence') + 1e-9),
      slot = Math.floor(n / 2) - 1 + (c.r(31) < 0.5 ? 0 : 1);
    run(c, 'fence', e, 'fence', {
      skip: (k, _n, mid) => {
        // the opening beside the building: its own rows
        if (e.inner) {
          const lo = e.axis === 'x' ? s.x : s.y,
            hi = e.axis === 'x' ? s.x + s.w : s.y + s.h;
          return mid > lo - 0.5 && mid < hi - 0.5;
        }
        return e === gateEdge && e.axis === 'y' && (k === slot || k === slot + 1);
      },
      gate: (k) => e === gateEdge && e.axis === 'x' && k === slot,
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
  // crops lie under the scatter's pictures, so only on tiles with none; the rest may stand on any
  const strict = order.filter((t) => c.ok(t.x, t.y)),
    used = new Set<Tile>();
  for (let i = 0; i < Math.min(crops, strict.length); i++) {
    lay(c, kinds[i % kinds.length], strict[i], 'crop');
    used.add(strict[i]);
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
    (t) => !sameTile(t, s.street!.reach) && c.ok(t.x, t.y, 'any', false),
  );
  const chosen = c.shuffle(strip, 13).slice(0, n);
  chosen.forEach((t, k) => stand(c, c.pick(names, 80 + k), t, 90 + k, 'goods'));
}

/** Objects in the ring round a site, off the track side and the street door's tile. */
function ringObjects(c: Ctx, names: readonly string[], n: number, role: string) {
  const s = c.site,
    skip = s.platform?.side,
    tiles: Tile[] = [];
  for (const d of SIDES) if (d !== skip) tiles.push(...sideStrip(s, d));
  const seen = new Set<string>(),
    pool = tiles.filter((t) => {
      const key = `${t.x},${t.y}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return !c.covered(t.x, t.y) && !sameTile(t, s.street?.reach) && c.ok(t.x, t.y, 'any', false);
    });
  c.shuffle(pool, 17)
    .slice(0, n)
    .forEach((t, k) => stand(c, c.pick(names, 100 + k), t, 110 + k, role));
}

/** A garden by a house: a small crop patch with a hedge or a dry wall round two of its sides. */
function garden(c: Ctx) {
  const s = c.site;
  const sides = freeSides(c, false);
  for (const d of sides) {
    const cx = s.x + Math.floor((s.w - 1) / 2),
      cy = s.y + Math.floor((s.h - 1) / 2),
      g: Tile =
        d === Dir.E
          ? { x: s.x + s.w, y: cy }
          : d === Dir.W
            ? { x: s.x - 1, y: cy }
            : d === Dir.S
              ? { x: cx, y: s.y + s.h }
              : { x: cx, y: s.y - 1 };
    if (!c.ok(g.x, g.y)) continue;
    lay(c, c.pick(GARDEN_CROPS, 21), g, 'garden');
    const family: Family = c.r(22) < 0.5 ? 'hedge' : 'wall',
      lateral = ((d + (c.r(23) < 0.5 ? 1 : 3)) % 4) as Dir,
      edges = [edgeOf(g, d), edgeOf(g, lateral)],
      step = segmentStep(family),
      ends = new Set<string>();
    for (const e of edges) {
      const other = edges[edges[0] === e ? 1 : 0],
        corner = other.fixed,
        anchor = Math.abs(corner - e.from) <= Math.abs(corner - e.to) ? 'from' : 'to',
        pieces = run(c, family, e, family, { anchor });
      if (family !== 'wall' || !pieces.length) continue;
      // a pillar at each end of a dry wall; the shared corner gets one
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
    return;
  }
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
      goods(c, 1 + Math.floor(c.r(1) * 2), ['crate', 'sacks', 'barrels']);
      break;
    case 'warehouse':
      goods(c, 2 + Math.floor(c.r(1) * 2), GOODS);
      break;
    case 'lumber':
      ringObjects(c, ['woodpile'], 1 + (c.r(2) < 0.4 ? 1 : 0), 'woodpile');
      break;
    case 'quarry':
      ringObjects(c, ['rocks_large', 'rocks_small'], 2, 'rocks');
      break;
    case 'town':
      garden(c);
      break;
    case 'house':
      if (c.r(4) < 0.6) garden(c);
      break;
  }
  return c.out;
}

/** The arms of a path tile and the picture that has exactly them, or null. */
export function pathFrame(a: Dir, b: Dir): string | null {
  const has = (d: Dir) => a === d || b === d;
  if (a === b) return null;
  if (has(Dir.W) && has(Dir.E)) return 'path_A';
  if (has(Dir.N) && has(Dir.S)) return 'path_B';
  if (has(Dir.W) && has(Dir.N)) return 'path_bend_high';
  if (has(Dir.S) && has(Dir.E)) return 'path_bend_low';
  return null;
}

const MAX_PATH = 7;

/** The tiles of the cleanest L (or straight) run from `a` to `b`, or null. */
function lRuns(a: Tile, b: Tile): Tile[][] {
  const along = (p: Tile, q: Tile): Tile[] => {
    const out: Tile[] = [];
    let { x, y } = p;
    out.push({ x, y });
    while (x !== q.x) {
      x += Math.sign(q.x - x);
      out.push({ x, y });
    }
    while (y !== q.y) {
      y += Math.sign(q.y - y);
      out.push({ x, y });
    }
    return out;
  };
  const first = along(a, b),
    // vertical first: swap the axes by walking y before x
    second: Tile[] = (() => {
      const out: Tile[] = [{ x: a.x, y: a.y }];
      let { x, y } = a;
      while (y !== b.y) {
        y += Math.sign(b.y - y);
        out.push({ x, y });
      }
      while (x !== b.x) {
        x += Math.sign(b.x - x);
        out.push({ x, y });
      }
      return out;
    })();
  return a.x === b.x || a.y === b.y ? [first] : [first, second];
}

const dirBetween = (a: Tile, b: Tile): Dir =>
  b.x > a.x ? Dir.E : b.x < a.x ? Dir.W : b.y > a.y ? Dir.S : Dir.N;
const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;

/**
 * Worn paths between neighbouring places: from a street door's tile to the nearest door of another
 * place, as a straight run or one bend over free flat ground, a few tiles at most. No path where no
 * clean run exists. Each place offers one path; a pair is joined once.
 */
export function planPaths(env: PlanEnv, sites: readonly DressingSite[]): Piece[] {
  const taken = new Set<string>(),
    out: Piece[] = [],
    foot = new Set<string>(),
    made = new Set<string>();
  for (const s of sites)
    for (let y = s.y; y < s.y + s.h; y++)
      for (let x = s.x; x < s.x + s.w; x++) foot.add(`${x},${y}`);
  const sorted = [...sites].sort((a, b) => (a.key < b.key ? -1 : 1));
  for (const a of sorted) {
    if (!a.street) continue;
    const c = new Ctx(env, a);
    const targets = sorted
      .filter((b) => b !== a)
      .flatMap((b) =>
        [b.street, b.platform]
          .filter((d): d is DoorReach => !!d)
          .map((d) => ({ site: b, door: d })),
      )
      .map((t) => ({
        ...t,
        dist:
          Math.abs(t.door.reach.x - a.street!.reach.x) +
          Math.abs(t.door.reach.y - a.street!.reach.y),
      }))
      .filter((t) => t.dist <= MAX_PATH)
      .sort((p, q) => p.dist - q.dist || (p.site.key < q.site.key ? -1 : 1));
    for (const t of targets) {
      const pair = [a.key, t.site.key].sort().join('~');
      if (made.has(pair)) break;
      const route = lRuns(a.street.reach, t.door.reach).find((tiles) => {
        if (tiles.some((p) => foot.has(`${p.x},${p.y}`) || taken.has(`${p.x},${p.y}`)))
          return false;
        if (tiles.some((p) => !c.ok(p.x, p.y, 'any'))) return false;
        return frames(tiles, a.street!, t.door) !== null;
      });
      if (!route) continue;
      made.add(pair);
      const names = frames(route, a.street, t.door)!;
      route.forEach((p, k) => {
        taken.add(`${p.x},${p.y}`);
        out.push({
          id: `${a.key}|path|${t.site.key}|${k}`,
          frame: dressingKey(names[k]),
          layer: 'ground',
          tx: p.x,
          ty: p.y,
          tiles: [p],
          level: c.level,
          depth: 0,
          site: a.key,
        });
      });
      break;
    }
  }
  return out;
}

/** The picture of each tile of a route whose two ends open onto the doors' buildings. */
function frames(route: Tile[], from: DoorReach, to: DoorReach): string[] | null {
  const names: string[] = [];
  for (let k = 0; k < route.length; k++) {
    const prev = k === 0 ? opposite(from.side) : dirBetween(route[k], route[k - 1]),
      next = k === route.length - 1 ? opposite(to.side) : dirBetween(route[k], route[k + 1]);
    const name = pathFrame(prev, next);
    if (!name) return null;
    names.push(name);
  }
  return names;
}

/** The tile chunk (8 x 8) a piece belongs to. */
export const CHUNK = 8;
export const chunkOf = (p: Piece) => ({
  cx: Math.floor(ring(p.tx) / CHUNK),
  cy: Math.floor(ring(p.ty) / CHUNK),
});
