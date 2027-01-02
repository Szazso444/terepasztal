/**
 * The overhead line as geometry: where the contact and carrier wires run, and where the masts
 * stand. The wires follow the track graph's own lines, so the contact wire lies over the centre
 * line the trains run on, through curves, switches, crossings, slopes and bridges. Free of Pixi.
 */
import { DIR_DX, DIR_DY, DIRS, tileToWorld, type Vec2 } from '../engine/iso';
import { MAST, MAST_END, MAST_TURNS, STAY_ANCHOR } from '../art/electric';
import { UP_TILE_PX } from '../sim/body';
import type { SupplyKind } from '../sim/catenary';
import { linkPoints } from '../world/trackGeom';
import { LOWER_TOPS, WIRE_UNDER_DECK } from '../world/clearance';
import { levelOf, surfaceY } from '../world/below';
import type { TrackGraph } from '../world/track';

/** One tile of track, metres. */
export const TILE_M = 6.24;
/** World px one metre of height covers. */
export const M_PX = UP_TILE_PX / TILE_M;
/** Heights over the rail head, metres: the contact wire, the carrier at a mast and midway, a mast. */
export const WIRE_M: number = MAST.contact;
export const CARRIER_M: number = MAST.carrier;
/** The carrier hangs this far lower midway than at its supports. */
export const CARRIER_MID_M = CARRIER_M - 0.8;
export const MAST_M: number = MAST.height;
/** How far out from an end post's middle its insulators hold the wires, tiles. */
const END_TIE = MAST_END.reach / TILE_M;
/**
 * How far past the end of the track the end mast stands, tiles: clear of what overhangs there, or
 * else beside the last tile, this far out and back.
 */
const END_OUT = 1.25,
  /** how far past a track's end the longest vehicle standing there reaches, */
  OVERHANG = 1.2,
  END_SIDE = 0.45,
  END_BACK = 0.1,
  /** how far past the mast its stay's block lies, */
  END_STAY = 0.45;
/** The feeder lies on an insulator this far over a mast's top. */
export const FEEDER_M = MAST_M + 0.35;
/** No two masts nearer than this, tiles, or in one screen column within this many world px. */
export const APART = 0.5,
  COLUMN_PX = 12;
/** A pole line's wire passes no nearer a mast's foot than this on the screen, world px. */
const WIRE_CLEAR_PX = 10;
/** A mast keeps this far to the side of a tall pole on the screen, world px. */
export const POLE_CLEAR_PX = 40;
/** A mast's foot from the centre line of its track, tiles. */
export const MAST_REACH = MAST.reach / TILE_M;
/** No mast stands closer than this to any track's centre line, tiles. */
const CLEAR = 0.42;
/** Supports closer than this along different runs share one mast, tiles. */
const SHARE = 0.7;
/** How far past a mast's foot the tile behind it is looked at, tiles: a post stands on the edge. */
const BEHIND = 0.25;
/** How a mast with both sides taken is moved along its span, tiles, nearest first. */
const MOVES = [0, 0.5, -0.5, 1, -1, 1.5, -1.5];
/**
 * The height the wire comes down to in a tunnel, under the crown of a portal's arch (34 px), and
 * the tiles of open line it takes to come down.
 */
export const TUNNEL_WIRE_M = 4.9;
const RAMP = 2.5;
/**
 * Under a line that passes over the railway, a tube or a raised guideway, the carrier is brought
 * down to this far over the contact wire, as under a low road bridge: whole within `BROUGHT` tiles of
 * the crossing's middle, and let up again by `LET_UP`.
 */
export const CARRIER_LOW_M = 0.3;
const BROUGHT = 0.6,
  LET_UP = 1.5;
/** A stay's block: how far out from the mast, away from the track, and past the end, tiles. */
const STAY_OUT = 0.22,
  STAY_PAST = 0.3,
  /** its block stands at least this far to the side of the mast on the screen, world px */
  STAY_SHOWS = 9;
/** The turn between two mast pictures, radians. */
const MAST_STEP = (Math.PI * 2) / MAST_TURNS;
/** Sample step along a wire, tiles. */
const STEP = 0.125;
/**
 * A wire into a shed comes down over its last span and ends on the gable, above the arch and under
 * the roof's edge: the contact wire's height there, metres, and how far inside the footprint the
 * painted wall stands, tiles. A long shed is the lower one.
 */
export const SHED_WALL = { m: 5.5, inset: 0.2 };
export const LONG_SHED_WALL = { m: 4.9, inset: 0.08 };
/** The carrier's height on the wall, over the contact wire. */
export const WALL_CARRIER_M = 0.45;
/** On a curve the carrier hangs nearly taut, so that it bows as the contact wire under it does. */
const CURVE_SAG = 0.15;
/**
 * Both wires bend only where a mast holds them. On a curve they are straight chords from mast to
 * mast, no longer than `CHORD` and never further than `CHORD_OFF` from the centre line, so that
 * the pantograph's bow, 0.8 m to each side, stays under the contact wire. Tiles.
 */
export const CHORD = 1.3,
  CHORD_OFF = 0.12;
/** Two supports on a curve share a mast only when they are all but one point, tiles. */
const SAME = 0.3;
/** The most a wire turns at one support, radians. */
export const MAX_TURN = (50 * Math.PI) / 180;
/** A curve this near a run's end or the next curve has no support of its own there, tiles. */
const STUB = 0.7;
/** Droppers stand this far apart or nearly, tiles, and no nearer a switch than `AT_SWITCH`. */
const DROPPER = 0.6,
  AT_SWITCH = 0.5;

/** The kinds that hang a wire; a third rail lies beside the track. */
export type WireKind = Exclude<SupplyKind, 'third_rail'>;

export interface OverheadSource {
  track: TrackGraph;
  /** every wired tile */
  wired: Iterable<{ x: number; y: number; kind: SupplyKind }>;
  live(x: number, y: number): boolean;
  /**
   * screen y offset of the rail head at a tile position, world px (negative is up), on `level`: 0
   * the ground and the ramps of the stretches, -1 below it, 1 and 2 the bridges (`levelOf`)
   */
  rail(x: number, y: number, level?: number): number;
  /** how a stretch holds the line on `level` there; undefined off one */
  stretch?(x: number, y: number, level: number): StretchHold | undefined;
  /**
   * the lowest bridge over the line of `level`: how high over its rail the underside is, tiles, and
   * the depth the bridge is drawn at; undefined where none passes
   */
  under?(x: number, y: number, level: number): { room: number; body: number } | undefined;
  /** inside a mountain: the wire hangs there without masts */
  tunnel(x: number, y: number): boolean;
  /** what holds a tile against a mast: 'hard' is a station, a works, a house, decor or a road */
  ground(tx: number, ty: number): 'hard' | 'water' | null;
  /** may a mast's foot stand just there; anywhere, when it is not told */
  stands?(foot: Vec2): boolean;
  /** an engine shed stands over the tile (true: `SHED_WALL`): the wire ends on its wall */
  shed?(x: number, y: number): boolean | typeof SHED_WALL;
  /** tall poles of the power network that cross the railway, tiles: masts keep off them */
  poles?: readonly Vec2[];
  /** the wooden pole line's wires on the screen, world px: no mast stands its foot under one */
  wires?: readonly (readonly Vec2[])[];
  /** the depth what hangs at a tile position stays under, for a building that stands before it */
  cap?(x: number, y: number): number;
  /** the depth it is drawn over, for a building that stands behind it (`standsBehind`) */
  floor?(x: number, y: number): number;
}

/** What a line on a stretch has to hold its wire by. */
export interface StretchHold {
  /** half the width between the parapets of a bridge, on which its masts stand, tiles */
  deck?: number;
  /** how deep the ramp of a tunnel lies there, tiles: a mast stands beside no deep one */
  sunk?: number;
  /** the depths of the bridge there: of its bed, over which its far masts are drawn, and its front */
  body?: number;
  front?: number;
}

/**
 * Does the building on `tiles` stand behind what is on tile (x, y)? It does when the tile is past
 * it towards the camera along y, or past it along x beside its own rows. A wire there is drawn over
 * the whole of it, however far forward the building's own depth puts it.
 */
export function standsBehind(
  tiles: readonly { x: number; y: number }[],
  x: number,
  y: number,
): boolean {
  let x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const t of tiles) {
    x1 = Math.max(x1, t.x);
    y0 = Math.min(y0, t.y);
    y1 = Math.max(y1, t.y);
  }
  return y > y1 || (x > x1 && y >= y0);
}

/** A point of a wire: its tile position, and where the contact wire is drawn. */
export interface WirePoint {
  x: number;
  y: number;
  sx: number;
  sy: number;
}

/** The wire over one way through one tile. */
export interface WirePiece {
  key: string;
  /** the tile */
  x: number;
  y: number;
  kind: WireKind;
  live: boolean;
  /** the level its line is on, and whether that is a stretch's, a ramp too */
  level?: number;
  held?: boolean;
  tunnel: boolean;
  contact: WirePoint[];
  /** the carrier wire in screen space; empty in a tunnel */
  carrier: Vec2[];
  /** droppers between the two, each [top, bottom] in screen space */
  droppers: [Vec2, Vec2][];
  /** per point of each wire: 0 at a support to 1 in mid-span */
  contactShade: number[];
  carrierShade: number[];
  cap?: number;
  floor?: number;
}

export interface MastPlan {
  key: string;
  /** where it stands, and the point of the wire it holds, tiles */
  foot: Vec2;
  over: Vec2;
  /** screen position of its foot */
  base: Vec2;
  /** the direction from the foot to the wire, radians from tile +x toward +y, and how far */
  toTrack: number;
  reach: number;
  /** the bracket and what hangs from it, screen polylines */
  arm: Vec2[][];
  /** the post beyond the end of the track that both wires run straight to: no bracket */
  end?: boolean;
  /** at a line's end: the stay to the ground, and the block it is made fast to */
  anchor: boolean;
  stay: { from: Vec2; to: Vec2; foot: Vec2; at: Vec2 } | null;
  cap?: number;
  /** it holds a wire that comes down to a tunnel */
  low: boolean;
  /** behind its track, seen from the camera */
  far: boolean;
  hv: boolean;
  live: boolean;
  level?: number;
  held?: boolean;
  floor?: number;
}

/** Where the two wires of a line end on the insulators of its last mast. */
export interface WireEnd {
  key: string;
  /** screen points: the contact wire's end and the carrier's */
  contact: Vec2;
  carrier: Vec2;
  /** the point under them, and the mast's foot, tiles */
  at: Vec2;
  foot: Vec2;
  live: boolean;
  cap?: number;
}

/** A feeder wire strung from mast to mast (high voltage). */
export interface Feeder {
  key: string;
  points: Vec2[];
  /** middle of the span, tiles: its depth */
  mid: Vec2;
  /** the feet of the two masts it is strung between, tiles */
  feet: [Vec2, Vec2];
  live: boolean;
}

/** Where the two wires end on a shed's wall. */
export interface WallAnchor {
  key: string;
  /** the point of the line on the wall, tiles, and the way from it out to the line */
  at: Vec2;
  out: Vec2;
  /** screen points: where the contact wire and the carrier end */
  contact: Vec2;
  carrier: Vec2;
  /** and the points a short way out, where their insulators stand */
  contactOut: Vec2;
  carrierOut: Vec2;
  live: boolean;
  cap?: number;
}

export interface OverheadPlan {
  wires: WirePiece[];
  masts: MastPlan[];
  feeders: Feeder[];
  anchors?: WallAnchor[];
  ends?: WireEnd[];
}

/** The lines last told of a piece, and what of it they were told from. */
const linesOf = new WeakMap<object, { was: string; links: unknown; lines: Vec2[][] }>();

/** Ends of lines nearer than this are one point, tiles. */
const JOIN = 0.05;

/** The centre lines of the rails on tile (x, y), in tile coordinates, edge to edge. */
export function tileLines(track: TrackGraph, x: number, y: number): Vec2[][] {
  const p = track.get(x, y);
  if (!p) return [];
  const was = `${x},${y},${p.kind},${p.cls},${p.rot},${p.form},${p.unit?.member}`,
    told = linesOf.get(p);
  if (told && told.was === was && told.links === p.links) return told.lines;
  const member = track.memberLinks(x, y);
  const rel = member ? member.map((l) => l.pts) : p.links.map(([a, b]) => linkPoints(a, b, 16));
  const seen = new Set<string>(),
    out: Vec2[][] = [];
  for (const pts of rel) {
    // A two-lane switch has a road that only touches the corner of one of its tiles: a line of no
    // length. It carries no rail. Kept, it would loop on the node the siding's line passes through,
    // break the wire there and make a run of its own with a single support.
    if (arcs(pts)[pts.length - 1] < JOIN) continue;
    const ends = [pts[0], pts[pts.length >> 1], pts[pts.length - 1]].map(
      (q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`,
    );
    const key = ends.join(';'),
      back = [...ends].reverse().join(';');
    if (seen.has(key) || seen.has(back)) continue;
    seen.add(key);
    out.push(
      resample(
        pts.map((q) => ({ x: x + q.x, y: y + q.y })),
        STEP,
      ),
    );
  }
  linesOf.set(p, { was, links: p.links, lines: out });
  return out;
}

/** How far a track's bed reaches from its centre line, tiles. */
const BED = 0.3;

/** Is the tile position (tx, ty) on a track's ballast and sleepers? */
export function onBed(track: TrackGraph, tx: number, ty: number): boolean {
  return tileLines(track, Math.round(tx), Math.round(ty)).some((line) =>
    line.some((q) => Math.hypot(q.x - tx, q.y - ty) < BED),
  );
}

/** Points along a polyline no further apart than `step`, its two ends kept. */
function resample(pts: readonly Vec2[], step: number): Vec2[] {
  const at = arcs(pts),
    length = at[at.length - 1],
    n = Math.max(1, Math.ceil(length / step - 1e-6)),
    out: Vec2[] = [];
  for (let i = 0; i <= n; i++) out.push(pointAt(pts, at, (length * i) / n));
  return out;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The arc up to each point of a line; a line's points are never changed, so it is told once. */
const arcsOf = new WeakMap<readonly Vec2[], number[]>();
function arcs(pts: readonly Vec2[]): number[] {
  let at = arcsOf.get(pts);
  if (at) return at;
  at = [0];
  for (let i = 1; i < pts.length; i++)
    at.push(at[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  arcsOf.set(pts, at);
  return at;
}

/** The first index from `lo` to `hi` that `past` is true of, `hi` when of none; it turns once. */
function firstOf(lo: number, hi: number, past: (i: number) => boolean): number {
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (past(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The span of `supports` that arc `s` is in: the index of the support it ends at. */
function spanAt(supports: readonly number[], s: number): number {
  return firstOf(1, supports.length - 1, (i) => !(supports[i] < s));
}

/** Things by the cell of a grid they lie in, so that only the near ones are asked. */
class Near<T> {
  private readonly cells = new Map<number, T[]>();
  constructor(
    private readonly w: number,
    private readonly h: number,
  ) {}
  private key(cx: number, cy: number) {
    return cy * 65536 + cx;
  }
  put(x: number, y: number, item: T) {
    const key = this.key(Math.floor(x / this.w), Math.floor(y / this.h)),
      list = this.cells.get(key);
    if (list) list.push(item);
    else this.cells.set(key, [item]);
  }
  /** Every item of the cells within `reach` cells of (x, y). */
  each(x: number, y: number, reach: number, see: (item: T) => void) {
    const cx = Math.floor(x / this.w),
      cy = Math.floor(y / this.h);
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
        const list = this.cells.get(this.key(cx + dx, cy + dy));
        if (list) for (const item of list) see(item);
      }
  }
}

function pointAt(pts: readonly Vec2[], at: readonly number[], s: number): Vec2 {
  let i = 1;
  while (i < pts.length - 1 && at[i] < s) i++;
  const span = at[i] - at[i - 1],
    t = span ? Math.min(1, Math.max(0, (s - at[i - 1]) / span)) : 0;
  return {
    x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t,
    y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t,
  };
}

/** One way through one tile, as an edge of the graph the runs are walked in. */
interface Edge {
  x: number;
  y: number;
  index: number;
  kind: WireKind;
  live: boolean;
  level: number;
  pts: Vec2[];
  length: number;
  a: Node;
  b: Node;
  used: boolean;
}
interface Node {
  x: number;
  y: number;
  level: number;
  edges: Edge[];
}
/** A run of wire from a junction or an end to the next: its edges, each the way it is walked. */
interface Run {
  parts: { edge: Edge; back: boolean; from: number }[];
  length: number;
  /** its first and last node */
  ends: [Node, Node];
}

function* edgesOf(source: OverheadSource): Generator<void, { edges: Edge[]; nodes: Node[] }> {
  const cells = new Map<string, Node[]>(),
    nodes: Node[] = [],
    edges: Edge[] = [];
  /** the node at p; lines that meet there end within a hair of each other */
  const node = (p: Vec2, level: number): Node => {
    const cx = Math.floor(p.x * 10),
      cy = Math.floor(p.y * 10);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const n of cells.get(`${cx + dx},${cy + dy}`) ?? [])
          if (n.level === level && Math.hypot(n.x - p.x, n.y - p.y) < JOIN) return n;
    const made = { x: p.x, y: p.y, level, edges: [] };
    const key = `${cx},${cy}`;
    cells.set(key, [...(cells.get(key) ?? []), made]);
    nodes.push(made);
    return made;
  };
  const wired = [...source.wired].sort((p, q) => p.y - q.y || p.x - q.x);
  let done = 0;
  for (const { x, y, kind } of wired) {
    if (++done % PACE === 0) yield;
    if (kind === 'third_rail' || source.shed?.(x, y)) continue;
    const live = source.live(x, y);
    const piece = source.track.get(x, y),
      // a guideway or a tube over a railway takes no wire: only the line it crosses does
      bare = piece?.kind === 'crossing' && (piece.cls === 'maglev' || piece.cls === 'hyperloop');
    const level = levelOf(y),
      down = y - surfaceY(y);
    tileLines(source.track, x, y).forEach((line, index) => {
      if (bare && index === 0) return;
      const pts = down ? onSurface(line, down) : line;
      const at = arcs(pts),
        edge: Edge = {
          x,
          y,
          index,
          kind,
          live,
          level,
          pts,
          length: at[at.length - 1],
          a: node(pts[0], endLevel(source.track, x, y, pts[0])),
          b: node(pts[pts.length - 1], endLevel(source.track, x, y, pts[pts.length - 1])),
          used: false,
        };
      edge.a.edges.push(edge);
      edge.b.edges.push(edge);
      edges.push(edge);
    });
  }
  return { edges, nodes };
}

/** The lines of a tile off the ground on the rows of the map, told once. */
const surfaced = new WeakMap<readonly Vec2[], Vec2[]>();
function onSurface(line: readonly Vec2[], down: number): Vec2[] {
  let out = surfaced.get(line);
  if (!out) surfaced.set(line, (out = line.map((p) => ({ x: p.x, y: p.y - down }))));
  return out;
}
/** The level a line of tile (x, y) ends on at `p`, on the map: at a mouth it is the ground's. */
function endLevel(track: TrackGraph, x: number, y: number, p: Vec2): number {
  const level = levelOf(y);
  if (!level) return 0;
  const row = surfaceY(y),
    d = DIRS.find(
      (d) => Math.abs(x + DIR_DX[d] / 2 - p.x) < 0.05 && Math.abs(row + DIR_DY[d] / 2 - p.y) < 0.05,
    );
  if (d === undefined) return level;
  const next = track.get(x + DIR_DX[d], row + DIR_DY[d]);
  return next?.bore === 'ramp' && next.leads === y - row && !track.get(x + DIR_DX[d], y + DIR_DY[d])
    ? 0
    : level;
}

function walk(start: Node, first: Edge): Run {
  const parts: Run['parts'] = [];
  let node = start,
    edge: Edge | undefined = first,
    length = 0;
  while (edge) {
    edge.used = true;
    const back: boolean = edge.a !== node;
    parts.push({ edge, back, from: length });
    length += edge.length;
    node = back ? edge.a : edge.b;
    edge = node.edges.length === 2 ? node.edges.find((e) => !e.used) : undefined;
  }
  return { parts, length, ends: [start, node] };
}

function* runsOf(source: OverheadSource): Generator<void, Run[]> {
  const { edges, nodes } = yield* edgesOf(source),
    runs: Run[] = [];
  for (const n of nodes)
    if (n.edges.length !== 2) for (const e of n.edges) if (!e.used) runs.push(walk(n, e));
  // what is left closes on itself
  for (const e of edges) if (!e.used) runs.push(walk(e.a, e));
  return runs;
}

/** The position, heading and turning (radians per tile, signed) at arc `s` of a run. */
function onRun(run: Run, s: number) {
  const parts = run.parts,
    part = parts[Math.max(0, firstOf(0, parts.length, (i) => parts[i].from > s + 1e-9) - 1)];
  const { edge, back } = part,
    at = arcs(edge.pts),
    u = Math.min(edge.length, Math.max(0, back ? edge.length - (s - part.from) : s - part.from)),
    p = pointAt(edge.pts, at, u),
    a = pointAt(edge.pts, at, Math.max(0, u - 0.06)),
    b = pointAt(edge.pts, at, Math.min(edge.length, u + 0.06)),
    d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    sign = back ? -1 : 1;
  return { p, tx: (sign * (b.x - a.x)) / d, ty: (sign * (b.y - a.y)) / d, edge };
}

/** How much an edge turns, radians per tile. */
function curvature(edge: Edge): number {
  const p = edge.pts,
    n = p.length,
    a = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x),
    b = Math.atan2(p[n - 1].y - p[n - 2].y, p[n - 1].x - p[n - 2].x);
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) / edge.length;
}

/** The longest span a mast spacing allows on track turning `k` radians per tile, tiles. */
export function spanFor(k: number): number {
  return k < 0.05 ? 3 : Math.min(2.2, Math.max(1, 2.4 - 1.4 * k));
}

/** Whether the run turns at arc `s`. */
function bentAt(run: Run, s: number): boolean {
  return curvedIn(run, s - 0.01, s + 0.01);
}

/** Whether a curved part of the run reaches past arc `from` and starts before arc `to`. */
function curvedIn(run: Run, from: number, to: number): boolean {
  const parts = run.parts;
  for (
    let i = firstOf(0, parts.length, (j) => parts[j].from + parts[j].edge.length > from);
    i < parts.length && parts[i].from < to;
    i++
  )
    if (curvature(parts[i].edge) > 0.05) return true;
  return false;
}

/** How far q lies from the segment a-b. */
function offChord(q: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    u = clamp01(((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(q.x - a.x - dx * u, q.y - a.y - dy * u);
}

/** Is one chord from arc `from` to arc `to` of a run too long or too far from its bend? */
function tooWide(run: Run, from: number, to: number): boolean {
  const a = onRun(run, from).p,
    b = onRun(run, to).p;
  let off = 0;
  for (let s = from + 0.05; s < to; s += 0.05) off = Math.max(off, offChord(onRun(run, s).p, a, b));
  // straight track is its own chord, however long
  return off > 0.005 && (off > CHORD_OFF || Math.hypot(b.x - a.x, b.y - a.y) > CHORD);
}

/**
 * The arcs along a run where the wire is held: its ends, where a curve begins and ends, evenly
 * along each curve as closely as its chords need (a quarter turn at its apex at least), and on
 * straight track no further apart than a span.
 */
function supportsOf(run: Run): number[] {
  const curves: { from: number; to: number; turn: number }[] = [];
  for (const part of run.parts) {
    const k = curvature(part.edge);
    if (k <= 0.05) continue;
    const last = curves[curves.length - 1],
      to = part.from + part.edge.length,
      turn = k * part.edge.length;
    if (last && part.from - last.to < 0.05) {
      last.to = to;
      last.turn += turn;
    } else curves.push({ from: part.from, to, turn });
  }
  const out = [0];
  /** straight track up to arc `to` */
  const straight = (to: number) => {
    const from = out[out.length - 1],
      n = Math.max(1, Math.ceil((to - from) / spanFor(0) - 0.05));
    for (let i = 1; i <= n; i++) out.push(from + ((to - from) * i) / n);
  };
  for (const c of curves) {
    if (c.from - out[out.length - 1] > STUB) straight(c.from);
    const from = out[out.length - 1],
      to = run.length - c.to > STUB ? c.to : run.length,
      at = (i: number, n: number) => from + ((to - from) * i) / n;
    // a quarter turn takes two spans, three masts: the contact wire is drawn as one arc through
    // them, so nothing bends hard and no fence of masts is needed
    let n = c.turn > 1 ? 2 : 1;
    n = Math.max(n, Math.ceil(c.turn / MAX_TURN - 0.01));
    while (n < 12 && [...Array(n).keys()].some((i) => tooWide(run, at(i, n), at(i + 1, n)))) n++;
    for (let i = 1; i <= n; i++) out.push(at(i, n));
  }
  if (run.length - out[out.length - 1] > 1e-6) straight(run.length);
  return out;
}

/** The point at arc `s` on the straight chords between the points the supports hold. */
function onChord(points: readonly Vec2[], supports: readonly number[], s: number): Vec2 {
  const i = spanAt(supports, s),
    span = supports[i] - supports[i - 1],
    u = span ? clamp01((s - supports[i - 1]) / span) : 0,
    a = points[i - 1],
    b = points[i];
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** The point `rail` of a curve, moved as the supports at the two ends of its span hold the wire. */
function bend(
  rail: Vec2,
  a: Vec2,
  b: Vec2,
  supports: readonly number[],
  span: number,
  s: number,
): Vec2 {
  const u = clamp01((s - supports[span - 1]) / (supports[span] - supports[span - 1] || 1));
  return { x: rail.x + a.x + (b.x - a.x) * u, y: rail.y + a.y + (b.y - a.y) * u };
}

/** Parts a run is made longer by, past its ends; their edges are numbered from here. */
const EXTENSION = 8;

/** Lengthen `run` at end `end` by a straight part to `to`. */
function extend(run: Run, end: 0 | 1, to: Vec2) {
  const part = run.parts[end ? run.parts.length - 1 : 0],
    node = run.ends[end],
    pts = resample(end ? [node, to] : [to, node], STEP),
    length = arcs(pts)[pts.length - 1],
    edge: Edge = { ...part.edge, index: EXTENSION + end, pts, length };
  if (length < 1e-6) return;
  if (end) run.parts.push({ edge, back: false, from: run.length });
  else {
    for (const q of run.parts) q.from += length;
    run.parts.unshift({ edge, back: false, from: 0 });
  }
  run.length += length;
}

/** What a line's dead end is made fast to: a shed's wall, or a mast's strain insulators. */
interface Fitting {
  /** where both wires end, tiles */
  tie: Vec2;
  /** the direction out of the line there */
  out: Vec2;
  wall?: typeof SHED_WALL;
  /** the foot of the end mast */
  foot?: Vec2;
}

/**
 * The carrier's height over the rail at arc `s`, metres: it sags between two supports. `taut` is
 * the share of the sag each span keeps, `ends` its height at the run's two ends.
 */
export function carrierAt(
  supports: readonly number[],
  s: number,
  taut: readonly number[] = [],
  ends: readonly [number, number] = [CARRIER_M, CARRIER_M],
): number {
  const i = spanAt(supports, s),
    span = supports[i] - supports[i - 1],
    u = span ? Math.min(1, Math.max(0, (s - supports[i - 1]) / span)) : 0,
    // a short span sags less
    sag = (CARRIER_M - CARRIER_MID_M) * Math.min(1, span / 2) * (taut[i - 1] ?? 1),
    a = i === 1 ? ends[0] : CARRIER_M,
    b = i === supports.length - 1 ? ends[1] : CARRIER_M;
  return a + (b - a) * u - sag * 4 * u * (1 - u);
}

/** The share of its sag each span of a run keeps: little on a curve. */
function tautOf(run: Run, supports: readonly number[]): number[] {
  return supports.slice(1).map((to, i) => {
    const from = supports[i],
      curved = curvedIn(run, from + 0.05, to - 0.05);
    return curved ? CURVE_SAG : 1;
  });
}

/** How far from its supports the wire at arc `s` is, 0 to 1 in mid-span. */
function shadeAt(supports: readonly number[], s: number): number {
  const i = spanAt(supports, s),
    span = supports[i] - supports[i - 1],
    u = span ? Math.min(1, Math.max(0, (s - supports[i - 1]) / span)) : 0;
  return Math.sin(Math.PI * u);
}

/** How many small things the planner does between two places where it can be set aside. */
const PACE = 16;

/** How far the carrier is brought down at `p`, 0 to 1, under what passes over the railway. */
export function broughtDown(track: Pick<TrackGraph, 'overpass'>, p: Vec2): number {
  const reach = Math.ceil(LET_UP),
    tx = Math.round(p.x),
    ty = Math.round(p.y);
  let near = LET_UP;
  for (let y = ty - reach; y <= ty + reach; y++)
    for (let x = tx - reach; x <= tx + reach; x++)
      if (track.overpass(x, y)) near = Math.min(near, Math.hypot(p.x - x, p.y - y));
  const u = clamp01((LET_UP - near) / (LET_UP - BROUGHT));
  return u * u * (3 - 2 * u);
}

const ease = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
const OPEN_LINE = { share: 0, low: 0 };
/** With less than this over the contact wire of open line it is brought down, tiles. */
const UNDER_GAP = 0.08;
/** A bridge this high over the rail, tiles, leaves the wires as they hang on open line. */
const ROOM_ENOUGH = 1.35;
/** A mast this near the middle of a bridge before it, towards the camera, tiles, runs into it. */
const BEFORE_DECK = 1.15;
/** How deep a ramp lies where no mast stands beside it any more, and where its carrier is low. */
const SUNK = 0.3,
  SUNK_LOW = 0.8;
/** How far inside a bridge's parapet a mast's middle stands, tiles. */
const DECK_IN = 0.03;

export function planOverhead(source: OverheadSource): OverheadPlan {
  const steps = planSteps(source);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * `planOverhead` a little at a time: it yields often, a millisecond of work or less apart, so that
 * a big world's plan can be spread over frames. The source must not change in between.
 */
export function* planSteps(source: OverheadSource): Generator<void, OverheadPlan> {
  const runs = yield* runsOf(source),
    wires: WirePiece[] = [],
    screen = (p: Vec2, over: Vec2, m: number, level: number): Vec2 => {
      const w = tileToWorld(p.x, p.y);
      return { x: w.x, y: w.y + source.rail(over.x, over.y, level) - m * M_PX };
    };

  const lines = new Map<number, Vec2[]>(),
    around = new Map<number, Vec2[]>();
  /** every point of rail near (x, y), wired or not */
  const railsNear = (x: number, y: number): Vec2[] => {
    const tx = Math.round(x),
      ty = Math.round(y),
      here = ty * source.track.w + tx;
    let out = around.get(here);
    if (out) return out;
    out = [];
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const key = (ty + dy) * source.track.w + tx + dx;
        let pts = lines.get(key);
        if (!pts) lines.set(key, (pts = tileLines(source.track, tx + dx, ty + dy).flat()));
        out.push(...pts);
      }
    around.set(here, out);
    return out;
  };

  /**
   * Would a mast at `foot`, on the ground, stand up into the picture of a bridge: under it, or so
   * close before it that its head lies over the deck?
   */
  const beforeDeck = (foot: Vec2) => {
    if (!source.under) return false;
    for (let y = Math.round(foot.y) - 1; y <= Math.round(foot.y); y++)
      for (let x = Math.round(foot.x) - 1; x <= Math.round(foot.x); x++) {
        const dx = foot.x - x,
          dy = foot.y - y;
        if (Math.max(dx, dy) < BEFORE_DECK && Math.min(dx, dy) < 0.6)
          if ((source.under(x, y, 0)?.room ?? Infinity) < ROOM_ENOUGH) return true;
      }
    return false;
  };
  /** does the wire of an edge hang under the ground, where no mast holds it */
  const within = (edge: Edge) => edge.level < 0 || (!edge.level && source.tunnel(edge.x, edge.y));

  /** the direction a run's end points in, away from the run */
  const outward = (run: Run, end: 0 | 1): Vec2 => {
    const a = onRun(run, end ? run.length : 0);
    return { x: end ? a.tx : -a.tx, y: end ? a.ty : -a.ty };
  };
  const onRails = (q: Vec2) =>
    railsNear(q.x, q.y).some((r) => Math.hypot(r.x - q.x, r.y - q.y) < CLEAR);
  /** may an end mast stand at `foot`: not on rails, nor on what holds the tile */
  const free = (foot: Vec2) => {
    const tx = Math.round(foot.x),
      ty = Math.round(foot.y);
    return (
      !onRails(foot) &&
      source.ground(tx, ty) !== 'hard' &&
      !source.shed?.(tx, ty) &&
      !beforeDeck(foot)
    );
  };
  /**
   * The end mast of a dead end: past the end of the track on its line, else close behind it, else
   * beside the last tile with its insulators towards the track. With all of them taken it stands
   * past the end all the same: a wire cannot end on nothing.
   */
  const endMast = (node: Vec2, o: Vec2): Fitting => {
    const past = (by: number): Fitting => {
      const foot = { x: node.x + o.x * by, y: node.y + o.y * by };
      return { foot, out: o, tie: { x: foot.x - o.x * END_TIE, y: foot.y - o.y * END_TIE } };
    };
    // a vehicle standing at the end of another track must not reach it either
    const swept = (foot: Vec2) => {
      let hit = false;
      endsNear.each(foot.x, foot.y, 1, (q) => {
        if (hit || Math.hypot(q.node.x - node.x, q.node.y - node.y) < 0.05) return;
        const dx = foot.x - q.node.x,
          dy = foot.y - q.node.y,
          along = dx * q.out.x + dy * q.out.y;
        hit = along > -0.3 && along < OVERHANG && Math.abs(dx * q.out.y - dy * q.out.x) < 0.35;
      });
      return hit;
    };
    if (free(past(END_OUT).foot!) && !swept(past(END_OUT).foot!)) return past(END_OUT);
    // the far side first, where the mast does not stand before the trains
    for (const side of [1, -1].sort((a, b) => a * (o.x - o.y) - b * (o.x - o.y))) {
      const nx = -o.y * side,
        ny = o.x * side,
        foot = {
          x: node.x - o.x * END_BACK + nx * END_SIDE,
          y: node.y - o.y * END_BACK + ny * END_SIDE,
        };
      if (free(foot) && !swept(foot))
        return { foot, out: o, tie: { x: foot.x - nx * END_TIE, y: foot.y - ny * END_TIE } };
    }
    return past(END_OUT);
  };
  const deadEnds = runs.flatMap((run) =>
    ([0, 1] as const)
      .filter((end) => run.ends[end].edges.length === 1)
      .map((end) => ({ node: run.ends[end] as Vec2, out: outward(run, end) })),
  );
  // what a mast at a foot sweeps is within OVERHANG and a little of it
  const endsNear = new Near<(typeof deadEnds)[number]>(2, 2);
  for (const q of deadEnds) endsNear.put(q.node.x, q.node.y, q);
  const fittingsOf = (run: Run) =>
    ([0, 1] as const).map((end): Fitting | null => {
      const node = run.ends[end];
      if (node.edges.length !== 1) return null;
      const o = outward(run, end),
        shed = source.shed?.(Math.round(node.x + o.x * 0.1), Math.round(node.y + o.y * 0.1));
      if (shed) {
        const wall = shed === true ? SHED_WALL : shed;
        return {
          wall,
          out: o,
          tie: { x: node.x + o.x * wall.inset, y: node.y + o.y * wall.inset },
        };
      }
      const { edge } = onRun(run, end ? run.length : 0);
      // inside a mountain the wire has no mast, and none is seen
      if (within(edge)) return null;
      return endMast(node, o);
    });
  const fittings: (Fitting | null)[][] = [];
  for (const run of runs) {
    fittings.push(fittingsOf(run));
    yield;
  }
  // a wire runs straight on into its fitting: the run is lengthened to reach it
  runs.forEach((run, r) => {
    for (const end of [0, 1] as const) {
      const f = fittings[r][end];
      if (f) extend(run, end, f.tie);
    }
  });
  const held: number[][] = [];
  for (const run of runs) {
    held.push(supportsOf(run));
    yield;
  }

  /** the tunnel tiles round each tile, asked once: most have none */
  const tunnels = new Map<number, Vec2[]>(),
    round = (tx: number, ty: number) => {
      const key = ty * source.track.w + tx;
      let list = tunnels.get(key);
      if (!list) {
        const reach = Math.ceil(RAMP);
        list = [];
        for (let y = ty - reach; y <= ty + reach; y++)
          for (let x = tx - reach; x <= tx + reach; x++)
            if (source.tunnel(x, y)) list.push({ x, y });
        tunnels.set(key, list);
      }
      return list;
    };
  /** how much lower than on open line both wires hang at a tile position, metres */
  const dropAt = (p: Vec2, level: number): number => {
    if (level) return 0;
    let near = RAMP;
    for (const t of round(Math.round(p.x), Math.round(p.y))) {
      const ox = Math.max(0, Math.abs(p.x - t.x) - 0.5),
        oy = Math.max(0, Math.abs(p.y - t.y) - 0.5);
      near = Math.min(near, Math.hypot(ox, oy));
    }
    return (WIRE_M - TUNNEL_WIRE_M) * (1 - near / RAMP);
  };

  /** the height of the carrier at `p`, metres, where it would hang at `m` on open line */
  const carried = (p: Vec2, m: number, level: number) => {
    const under = level ? 0 : broughtDown(source.track, p),
      { share, low } = bridged(p, level),
      open = m + (Math.min(m, WIRE_M + CARRIER_LOW_M) - m) * under;
    return open + (Math.min(m, WIRE_M - low + CARRIER_LOW_M) - open) * share;
  };
  /** how much lower than on open line the contact wire hangs under a bridge, metres */
  const lowered = (p: Vec2, level: number) => {
    const { share, low } = bridged(p, level);
    return low * share;
  };
  /**
   * How near `p` is to passing under a bridge, 0 to 1, or to a tunnel's portal, and how far the
   * contact wire comes down for it, metres.
   */
  const bridged = (p: Vec2, level: number) => {
    const hold = source.stretch?.(p.x, p.y, level),
      sunk = hold?.sunk;
    // a ramp has nothing over it: what is near is the high part of its own bridge
    if (!level && hold?.deck !== undefined) return OPEN_LINE;
    if (sunk !== undefined) return { share: ease(sunk / SUNK_LOW), low: 0 };
    if (!source.under) return OPEN_LINE;
    const reach = Math.ceil(LET_UP),
      tx = Math.round(p.x),
      ty = Math.round(p.y);
    let near = LET_UP,
      low = 0;
    for (let y = ty - reach; y <= ty + reach; y++)
      for (let x = tx - reach; x <= tx + reach; x++) {
        const d = Math.hypot(
          Math.max(0, Math.abs(p.x - x) - 0.5),
          Math.max(0, Math.abs(p.y - y) - 0.5),
        );
        if (d >= LET_UP) continue;
        const room = source.under(x, y, level)?.room;
        if (room === undefined || room > ROOM_ENOUGH) continue;
        near = Math.min(near, d);
        if (room < LOWER_TOPS.rail + UNDER_GAP) low = WIRE_M - WIRE_UNDER_DECK * TILE_M;
      }
    return near >= LET_UP ? OPEN_LINE : { share: ease((LET_UP - near) / LET_UP), low };
  };
  /** what holds a tile, for a mast: nothing stands under a tube or a guideway, nor beside it there */
  const clearOf: OverheadSource = {
    ...source,
    stands: (foot) => !beforeDeck(foot),
    ground: (x, y) => {
      const cls = source.track.get(x, y)?.cls;
      return cls === 'hyperloop' || cls === 'maglev' || source.under?.(x, y, 0) !== undefined
        ? 'hard'
        : source.ground(x, y);
    },
  };

  // the other masts and the tall poles by where they are on the screen, and the pole line's wires
  const column = MAST_M * M_PX,
    feet = new Near<{ q: Vec2; o: Vec2 }>(32, Math.max(16, column)),
    poles = new Near<Vec2>(POLE_CLEAR_PX, 2 * column),
    spans = new Near<[Vec2, Vec2]>(64, 64);
  for (const q of source.poles ?? []) {
    const o = tileToWorld(q.x, q.y);
    poles.put(o.x, o.y, o);
  }
  (source.wires ?? []).forEach((line) => {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        // every cell a foot near enough to the segment can be in
        x1 = Math.max(a.x, b.x) + WIRE_CLEAR_PX,
        y1 = Math.max(a.y, b.y) + WIRE_CLEAR_PX;
      for (let cx = Math.floor((Math.min(a.x, b.x) - WIRE_CLEAR_PX) / 64); cx * 64 <= x1; cx++)
        for (let cy = Math.floor((Math.min(a.y, b.y) - WIRE_CLEAR_PX) / 64); cy * 64 <= y1; cy++)
          spans.put(cx * 64, cy * 64, [a, b]);
    }
  });
  /** what a mast at `foot` would be confused with: another mast, or a crossing pole */
  const crowded = (foot: Vec2, weight: number): number => {
    const w = tileToWorld(foot.x, foot.y);
    let cost = 0;
    feet.each(w.x, w.y, 1, ({ q, o }) => {
      // one above the other in a column of the screen they read as one double mast
      if (
        Math.hypot(q.x - foot.x, q.y - foot.y) < APART ||
        (Math.abs(o.x - w.x) < COLUMN_PX && Math.abs(o.y - w.y) < column)
      )
        cost = weight;
    });
    poles.each(w.x, w.y, 1, (o) => {
      // a tall pole and a mast near one column overlap over their whole height
      if (Math.abs(o.x - w.x) < POLE_CLEAR_PX && Math.abs(o.y - w.y) < 2 * column) cost += 12;
    });
    const at = { x: w.x, y: w.y + source.rail(foot.x, foot.y) };
    let under = false;
    spans.each(at.x, at.y, 0, ([a, b]) => {
      under ||= offChord(at, a, b) < WIRE_CLEAR_PX;
    });
    if (under) cost += 12;
    return cost;
  };

  /** the mast that would hold the run at arc `s`, on open line */
  const standAt = (run: Run, s: number) => {
    const { p, tx, ty, edge } = onRun(run, s);
    if (within(edge)) return null;
    const hold = source.stretch?.(p.x, p.y, edge.level);
    if ((hold?.sunk ?? 0) > SUNK) return null;
    if (hold?.deck !== undefined) {
      // it would stand up through a bridge over this one
      if (source.under?.(Math.round(p.x), Math.round(p.y), edge.level)) return null;
      // on a bridge its masts stand within the parapets, on the side away from the camera
      const side = ty - tx > 0 ? 1 : -1,
        out = hold.deck - DECK_IN;
      return {
        foot: { x: p.x - ty * side * out, y: p.y + tx * side * out },
        wet: false,
        cost: 0,
        p,
        tx,
        ty,
        edge,
        s,
        hold,
      };
    }
    const ahead = onRun(run, Math.min(run.length, s + 0.5)),
      behind = onRun(run, Math.max(0, s - 0.5)),
      // positive: the line turns towards the normal (-ty, tx)
      turn = behind.tx * ahead.ty - behind.ty * ahead.tx,
      // at a switch, where two roads' masts meet, keeping apart outweighs the curve's outer side
      weight = run.ends.some((e) => e.edges.length > 2) ? 25 : 10,
      place = mastFoot(clearOf, railsNear(p.x, p.y), p, tx, ty, turn, (f) => crowded(f, weight));
    if (!place) return null;
    let { cost } = place;
    const { foot } = place;
    // where the carrier comes down a mast would need a bracket of its own
    if (broughtDown(source.track, p) > 0.05) cost += 7;
    // a mast before a switch covers it
    switches.each(foot.x, foot.y, 1, (n) => {
      if (Math.hypot(foot.x - n.x, foot.y - n.y) < 1.3 && foot.x + foot.y > n.x + n.y) cost += 6;
    });
    return { ...place, cost, p, tx, ty, edge, s, hold };
  };
  const switches = new Near<Vec2>(2, 2);
  for (const n of new Set(runs.flatMap((run) => run.ends)))
    if (n.edges.length > 2) switches.put(n.x, n.y, n);

  // masts: line ends first, so that a shared support is the anchor
  const wanted: { run: number; i: number; anchor: number; bent: boolean }[] = [];
  runs.forEach((run, r) => {
    held[r].forEach((_, i) => {
      // a fitting holds a dead end: a wall, or the end mast
      if ((i === 0 && fittings[r][0]) || (i === held[r].length - 1 && fittings[r][1])) return;
      const end = i === 0 ? run.ends[0] : i === held[r].length - 1 ? run.ends[1] : null;
      const anchor = end && end.edges.length === 1 ? (i === 0 ? -1 : 1) : 0;
      wanted.push({ run: r, i, anchor, bent: bentAt(run, held[r][i]) });
    });
  });
  wanted.sort((a, b) => Math.abs(b.anchor) - Math.abs(a.anchor) || +b.bent - +a.bent);

  const masts: MastPlan[] = [],
    taken: (Vec2 & { level: number })[] = [],
    standing: (MastPlan | undefined)[][] = held.map(() => []),
    takenNear = new Near<number>(1, 1);
  for (const { run: r, i, anchor, bent } of wanted) {
    yield;
    const run = runs[r],
      list = held[r],
      at0 = onRun(run, list[i]);
    if (within(at0.edge)) continue;
    // where lines meet, all of them are held at one point
    const meet =
        (i === 0 && run.ends[0].edges.length > 2) ||
        (i === list.length - 1 && run.ends[1].edges.length > 2),
      near = bent || meet ? SAME : SHARE;
    // the first mast taken that is this near
    let shared = Infinity;
    takenNear.each(at0.p.x, at0.p.y, 1, (k) => {
      if (
        k < shared &&
        taken[k].level === at0.edge.level &&
        Math.hypot(taken[k].x - at0.p.x, taken[k].y - at0.p.y) < near
      )
        shared = k;
    });
    if (shared < Infinity) {
      standing[r][i] = masts[shared];
      continue;
    }
    // where the span has it, else the best place along the span: dry, clear and well seen
    let found: ReturnType<typeof standAt> = null,
      least = Infinity;
    // a mast that holds a bend stands at it
    // nor does one move off the node where lines meet
    for (const move of bent || meet ? [0] : MOVES) {
      const s = list[i] + move;
      // an end of the line only moves inwards, and no support closes on its neighbour
      if (move < 0 && (i === 0 || s - list[i - 1] < SHARE)) continue;
      if (move > 0 && (i === list.length - 1 || list[i + 1] - s < SHARE)) continue;
      const here = standAt(run, s);
      // a move costs too; water is a last resort: a mast on a bridge stands on its deck
      if (here && here.cost + Math.abs(move) * 3 < least) {
        least = here.cost + Math.abs(move) * 3;
        found = here;
      }
      if (least < 4) break;
    }
    if (!found) continue;
    const { foot, p, tx, ty, edge, s, hold } = found,
      { level } = edge;
    list[i] = s;
    const // beside a sunk ramp it stands on the ground, and reaches down to the wire
      ground = source.rail(p.x, p.y, level),
      rail = ground - (hold?.sunk ?? 0) * UP_TILE_PX,
      drop = dropAt(p, level) + ((hold?.sunk ?? 0) * UP_TILE_PX) / M_PX,
      low = lowered(p, level),
      high = carried(p, CARRIER_M, level),
      at = (q: Vec2, m: number): Vec2 => {
        const w = tileToWorld(q.x, q.y);
        return { x: w.x, y: w.y + rail - m * M_PX };
      },
      arm: Vec2[][] = [
        // the stay from the top of the mast, the bracket, and the arm that holds the contact wire
        [at(foot, MAST_M), at(p, high - drop)],
        [at(foot, CARRIER_M - 0.5 - drop), at(p, high - drop)],
        [at(foot, WIRE_M + 0.3 - drop), at(p, WIRE_M - drop - low)],
        [at(p, high - drop), at(p, WIRE_M - drop - low)],
      ];
    let stay: MastPlan['stay'] = null;
    if (anchor) {
      // out past the line's end and away from the track, down to a block in the ground
      const nx = (foot.x - p.x) / Math.hypot(foot.x - p.x, foot.y - p.y),
        ny = (foot.y - p.y) / Math.hypot(foot.x - p.x, foot.y - p.y),
        places = [
          [STAY_OUT, STAY_PAST],
          [STAY_OUT * 2.2, STAY_PAST],
          [0, STAY_PAST * 1.8],
          [STAY_OUT * 3, 0.1],
        ].map(([out, past]) => ({
          x: foot.x + nx * out + tx * anchor * past,
          y: foot.y + ny * out + ty * anchor * past,
        })),
        // how far to the side of the mast a block shows on the screen, world px
        aside = (q: Vec2) => Math.abs(tileToWorld(q.x - foot.x, q.y - foot.y).x),
        block =
          places.find((q) => aside(q) >= STAY_SHOWS) ??
          places.reduce((a, b) => (aside(b) > aside(a) ? b : a));
      stay = {
        from: at(foot, MAST_M),
        to: at(block, STAY_ANCHOR.at),
        foot: at(block, 0),
        at: block,
      };
    }
    const mast: MastPlan = {
      key: `${p.x.toFixed(2)},${p.y.toFixed(2)}${level ? `@${level}` : ''}`,
      foot,
      over: p,
      base: at(foot, 0),
      toTrack: Math.atan2(p.y - foot.y, p.x - foot.x),
      reach: Math.hypot(p.x - foot.x, p.y - foot.y),
      arm,
      anchor: anchor !== 0,
      stay,
      low: drop > 0.05 || CARRIER_M - high > 0.05,
      cap:
        hold?.deck === undefined ? source.cap?.(Math.round(foot.x), Math.round(foot.y)) : undefined,
      floor: hold?.body === undefined ? undefined : hold.body + 0.6,
      level,
      held: !!hold,
      far: foot.x + foot.y < p.x + p.y - 0.05,
      hv: edge.kind === 'hv_catenary',
      live: edge.live,
    };
    masts.push(mast);
    takenNear.put(p.x, p.y, taken.push({ ...p, level }) - 1);
    const o = tileToWorld(foot.x, foot.y);
    if (!level) feet.put(o.x, o.y, { q: foot, o });
    standing[r][i] = mast;
  }

  // the wires, hung from the supports as the masts left them
  const anchors: WallAnchor[] = [],
    ends: WireEnd[] = [];
  for (const [r, run] of runs.entries()) {
    yield;
    // the points the wires run straight between: a fitting's, a mast's, or a tunnel's track; a
    // support that found no mast holds nothing and is dropped
    const supports: number[] = [],
      points: Vec2[] = [],
      last = held[r].length - 1;
    held[r].forEach((s, i) => {
      const fitting = i === 0 ? fittings[r][0] : i === last ? fittings[r][1] : null,
        { p, edge } = onRun(run, s),
        mast = standing[r][i];
      if (!fitting && !mast && i > 0 && i < last && !within(edge)) return;
      supports.push(s);
      points.push(fitting?.tie ?? mast?.over ?? p);
    });
    /** which spans, by the support each ends at, lie on a curve */
    // not into a switch, where two roads' wires are held to one another
    const plain = !run.ends.some((e) => e.edges.length > 2),
      // nor in a span that runs on past the track to a mast or a wall
      bowed = supports.slice(1).map((to, i) => {
        const from = supports[i],
          past = run.parts.some(
            (p) =>
              p.edge.index >= EXTENSION &&
              p.from < to - 0.05 &&
              p.from + p.edge.length > from + 0.05,
          );
        return plain && !past && curvedIn(run, from + 0.05, to - 0.05);
      });
    /** how far each support holds the wire off the track, where masts share a point */
    const off = supports.map((s, i) => {
      const { p } = onRun(run, s);
      return { x: points[i].x - p.x, y: points[i].y - p.y };
    });
    const [inA, inB] = fittings[r].map((f) => f?.wall),
      // a span that comes down to a wall sags little, to stay over the contact wire
      taut = tautOf(run, supports).map((t, i) =>
        (inA && i === 0) || (inB && i === supports.length - 2) ? Math.min(t, CURVE_SAG) : t,
      ),
      high = [
        inA ? inA.m + WALL_CARRIER_M : CARRIER_M,
        inB ? inB.m + WALL_CARRIER_M : CARRIER_M,
      ] as const,
      /** how much lower than on open line the contact wire hangs at arc `s`, towards a wall */
      lower = (s: number) => {
        let drop = 0;
        for (const [wall, at, from] of [
          [inA, 0, supports[1]],
          [inB, run.length, supports[supports.length - 2]],
        ] as const)
          if (wall && from !== at)
            drop = Math.max(drop, (WIRE_M - wall.m) * clamp01((s - from) / (at - from)));
        return drop;
      },
      // evenly spaced along each span, and none where the two ways of a switch still run together
      hung = supports.slice(1).flatMap((to, i) => {
        const from = supports[i],
          n = Math.max(2, Math.round((to - from) / DROPPER));
        return Array.from({ length: n - 1 }, (_, k) => from + ((to - from) * (k + 1)) / n).filter(
          (d) =>
            (run.ends[0].edges.length < 3 || d > AT_SWITCH) &&
            (run.ends[1].edges.length < 3 || d < run.length - AT_SWITCH),
        );
      });

    for (const end of [0, 1] as const) {
      const f = fittings[r][end];
      if (!f) continue;
      const node = run.ends[end],
        s = end ? run.length : 0,
        { edge } = onRun(run, s),
        screenAt = (q: Vec2, m: number) => screen(q, node, m, edge.level),
        drop = dropAt(node, edge.level);
      if (f.wall) {
        const low = f.wall.m - drop,
          top = low + WALL_CARRIER_M,
          out = { x: f.tie.x - f.out.x * 0.1, y: f.tie.y - f.out.y * 0.1 };
        anchors.push({
          key: `${f.tie.x.toFixed(2)},${f.tie.y.toFixed(2)}`,
          at: f.tie,
          out: { x: -f.out.x, y: -f.out.y },
          contact: screenAt(f.tie, low),
          carrier: screenAt(f.tie, top),
          contactOut: screenAt(out, low),
          carrierOut: screenAt(out, top),
          live: edge.live,
          cap: source.cap?.(edge.x, edge.y),
        });
        continue;
      }
      const foot = f.foot!,
        // the stay pulls against the wires, past the mast
        away = Math.hypot(foot.x - f.tie.x, foot.y - f.tie.y),
        block = {
          x: foot.x + ((foot.x - f.tie.x) / away) * END_STAY,
          y: foot.y + ((foot.y - f.tie.y) / away) * END_STAY,
        },
        key = `${foot.x.toFixed(2)},${foot.y.toFixed(2)}`,
        cap = source.cap?.(Math.round(foot.x), Math.round(foot.y));
      masts.push({
        key,
        foot,
        over: f.tie,
        base: screenAt(foot, 0),
        toTrack: Math.atan2(f.tie.y - foot.y, f.tie.x - foot.x),
        reach: away,
        arm: [],
        anchor: true,
        stay: {
          from: screenAt(foot, MAST_M),
          to: screenAt(block, STAY_ANCHOR.at),
          foot: screenAt(block, 0),
          at: block,
        },
        cap,
        end: true,
        low: false,
        far: foot.x + foot.y < f.tie.x + f.tie.y,
        hv: edge.kind === 'hv_catenary',
        live: edge.live,
      });
      ends.push({
        key,
        contact: screenAt(f.tie, WIRE_M - drop),
        carrier: screenAt(f.tie, CARRIER_M - drop),
        at: f.tie,
        foot,
        live: edge.live,
        cap,
      });
    }

    let pace = 0;
    for (const { edge, back, from } of run.parts) {
      if (++pace % PACE === 0) yield;
      const at = arcs(edge.pts),
        along = (u: number) => from + (back ? edge.length - u : u),
        local = (s: number) => (back ? edge.length - (s - from) : s - from),
        inside = (u: number) => u > 1e-6 && u < edge.length - 1e-6,
        tunnel = within(edge),
        { level: tier } = edge,
        // past a run's end the rail is the one at its end
        level = edge.index >= EXTENSION ? run.ends[edge.index - EXTENSION] : null,
        /** the wires' points over arc `u` of the edge: on the chord, at the rail's height */
        hang = (u: number) => {
          const rail = level ?? pointAt(edge.pts, at, u),
            span = spanAt(supports, along(u)),
            // on a curve the wires follow the track in one arc through their supports
            p = bowed[span - 1]
              ? bend(rail, off[span - 1], off[span], supports, span, along(u))
              : onChord(points, supports, along(u)),
            drop = dropAt(rail, tier),
            low = screen(
              p,
              rail,
              WIRE_M - drop - Math.max(lower(along(u)), lowered(rail, tier)),
              tier,
            );
          return {
            top: screen(
              p,
              rail,
              carried(rail, carrierAt(supports, along(u), taut, high), tier) - drop,
              tier,
            ),
            low,
            wire: { x: p.x, y: p.y, sx: low.x, sy: low.y },
          };
        };
      // the wire breaks at a support, inside the tile too
      const us = [...at];
      for (
        let i = firstOf(0, supports.length, (k) => supports[k] > from);
        i < supports.length && supports[i] < from + edge.length;
        i++
      )
        if (inside(local(supports[i]))) us.push(local(supports[i]));
      us.sort((a, b) => a - b);
      const contact = us.map((u) => hang(u).wire);
      const carrier: Vec2[] = [],
        carrierShade: number[] = [],
        contactShade = us.map((u) => shadeAt(supports, along(u))),
        droppers: [Vec2, Vec2][] = [];
      if (!tunnel) {
        for (const u of us) {
          carrier.push(hang(u).top);
          carrierShade.push(shadeAt(supports, along(u)));
        }
        for (
          let i = firstOf(0, hung.length, (k) => hung[k] > from);
          i < hung.length && hung[i] <= from + edge.length;
          i++
        ) {
          const h = hang(local(hung[i]));
          droppers.push([h.top, h.low]);
        }
      }
      // nothing shows of a wire below the ground
      if (edge.level < 0) continue;
      const middle = pointAt(edge.pts, at, edge.length / 2),
        hold = source.stretch?.(middle.x, middle.y, tier),
        above = source.under?.(edge.x, surfaceY(edge.y), tier)?.body,
        row = surfaceY(edge.y);
      wires.push({
        key: `${edge.x},${edge.y}:${edge.index}`,
        x: edge.x,
        y: row,
        level: tier,
        held: !!hold,
        kind: edge.kind,
        live: edge.live,
        tunnel,
        contact,
        carrier,
        droppers,
        contactShade,
        carrierShade,
        cap:
          above !== undefined
            ? above - 0.5
            : hold?.front === undefined
              ? source.cap?.(edge.x, row)
              : undefined,
        floor: hold?.front === undefined ? source.floor?.(edge.x, row) : hold.front + 0.6,
      });
    }
  }

  // the parts past the runs' ends come after the tiles' own
  const beyondEnd = (w: WirePiece) => +(Number(w.key.slice(w.key.indexOf(':') + 1)) >= EXTENSION);
  wires.sort((a, b) => beyondEnd(a) - beyondEnd(b));

  /** whether another track lies beside the span from a to b */
  const beside = (a: Vec2, b: Vec2) => {
    const mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2,
      d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      tx = (b.x - a.x) / d,
      ty = (b.y - a.y) / d;
    return railsNear(mx, my).some((q) => {
      const side = Math.abs((q.y - my) * tx - (q.x - mx) * ty);
      return side > 0.7 && side < 1.7 && Math.abs((q.x - mx) * tx + (q.y - my) * ty) < 0.4;
    });
  };
  /** whether something passes over the railway between a and b */
  const passed = (a: Vec2, b: Vec2) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4) || 1;
    for (let i = 0; i <= n; i++) {
      const x = Math.round(a.x + ((b.x - a.x) * i) / n),
        y = Math.round(a.y + ((b.y - a.y) * i) / n);
      if (source.track.overpass(x, y) || source.under?.(x, y, 0) !== undefined) return true;
    }
    return false;
  };
  const feeders: Feeder[] = [];
  for (const [r, list] of standing.entries()) {
    for (let i = 1; i < held[r].length; i++) {
      if (i % PACE === 0) yield;
      const a = list[i - 1],
        b = list[i];
      if (!a?.hv || !b?.hv || a === b || a.held || b.held) continue;
      // between lines side by side a feeder reads as a hairline across them
      if (beside(a.over, b.over)) continue;
      // it lies in the ground under a tube or a guideway: at a mast's top it would run into it
      if (passed(a.over, b.over)) continue;
      const from = { x: a.base.x, y: a.base.y - FEEDER_M * M_PX },
        to = { x: b.base.x, y: b.base.y - FEEDER_M * M_PX },
        points: Vec2[] = [];
      for (let k = 0; k <= 8; k++) {
        const u = k / 8;
        points.push({
          x: from.x + (to.x - from.x) * u,
          y: from.y + (to.y - from.y) * u + 0.5 * M_PX * 4 * u * (1 - u),
        });
      }
      feeders.push({
        key: `${a.key}>${b.key}`,
        points,
        mid: { x: (a.foot.x + b.foot.x) / 2, y: (a.foot.y + b.foot.y) / 2 },
        feet: [a.foot, b.foot],
        live: a.live && b.live,
      });
    }
  }
  return { wires, masts, feeders, anchors, ends };
}

/**
 * Where the mast holding the wire at `p` (heading tx, ty) stands: 3 m off the centre line, on the
 * outer side of a curve, never between two tracks, on rail, or on what holds a tile (`ground`); on
 * water only with no dry place. A track with others on both sides is reached from beyond them.
 * Null when every side is taken.
 */
function mastFoot(
  source: OverheadSource,
  rails: readonly Vec2[],
  p: Vec2,
  tx: number,
  ty: number,
  turn: number,
  crowded: (foot: Vec2) => number = () => 0,
): { foot: Vec2; wet: boolean; cost: number } | null {
  let best: { foot: Vec2; wet: boolean; cost: number } | null = null,
    least = Infinity;
  // a bracket reaches over one neighbouring track at the most
  for (let step = 0; step < 2; step++)
    for (const side of [1, -1]) {
      // turned to a heading there is a mast picture for, so that its bracket ends on the wire
      const nearest = Math.round(Math.atan2(-tx * side, ty * side) / MAST_STEP) * MAST_STEP,
        // one that would be seen end-on, a plain bar, stands a picture to either side
        endOn = Math.abs(Math.cos(nearest) - Math.sin(nearest)) < 0.35;
      for (const turned of endOn ? [nearest + MAST_STEP, nearest - MAST_STEP] : [nearest]) {
        const reach = MAST_REACH + step,
          nx = -Math.cos(turned),
          ny = -Math.sin(turned),
          foot = { x: p.x + nx * reach, y: p.y + ny * reach };
        let cost = step * 20,
          clear = true,
          between = false;
        for (const q of rails) {
          const dx = q.x - foot.x,
            dy = q.y - foot.y;
          if (dx * dx + dy * dy < CLEAR * CLEAR) {
            clear = false;
            break;
          }
          const out = dx * nx + dy * ny;
          if (out > 0.2 && out < 1.1 && Math.abs(dx * tx + dy * ty) < 0.4) between = true;
        }
        if (!clear) continue;
        // the foot's own tile, and the one its back stands against
        const on = [foot, { x: foot.x + nx * BEHIND, y: foot.y + ny * BEHIND }].map((q) =>
          source.ground(Math.round(q.x), Math.round(q.y)),
        );
        if (on.includes('hard') || source.stands?.(foot) === false) continue;
        // no bracket over a shed's roof
        if (
          [0.2, 0.4, 0.6, 0.8].some((u) =>
            source.shed?.(Math.round(foot.x - nx * reach * u), Math.round(foot.y - ny * reach * u)),
          )
        )
          continue;
        const wet = on.includes('water');
        if (between) cost += 30;
        if (wet) cost += 50;
        // the inner side of a curve: there the wire's pull would draw off the mast
        if (turn * side > 0.05) cost += 15;
        // of two sides alike, the far one, where the mast does not stand before the trains
        if (nx + ny > 0) cost += 1;
        cost += crowded(foot);
        if (cost < least) {
          least = cost;
          best = { foot, wet, cost };
        }
      }
    }
  return best;
}
