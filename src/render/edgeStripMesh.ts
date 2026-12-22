import { tileToWorld } from '../engine/iso';
import { EDGE_STRIP_TILES, edgeTile, inEdgeStrip, type EdgeStrip } from '../world/edgeStrip';
import { Terrain } from '../world/tiles';
import { surfaceNoise } from './terrainMaterials';
import { DEFAULT_RELIEF } from './terrainRelief';

/**
 * The shape of the edge strip (src/world/edgeStrip.ts), as arithmetic only: no Pixi here, so it runs
 * in the worker that builds the strip. The surface runs through the corners of the tiles, each at
 * the height the painted ground has there, so a mountain reads as a mountain and not as a stack of
 * boxes. A corner on water is at the water's level, so water lies flat.
 *
 * Each tile draws its back two sides, so every side is drawn once. What is hidden is worked out in
 * each block by itself: a block further back is painted over by the fills of a block before it when
 * both show, and when that block does not show, nothing of it may hide anything. The page gets
 * `StripMesh`es, flat arrays that cross from the worker without a copy, and only draws them
 * (edgeStripView.ts).
 *
 * The layer before the map rises over the map's own ground on screen, and every map tile has to stay
 * in sight. So its fills are cut along the map's outline at level 0 and only what lies past it stays
 * solid; over the map the lines alone go on. No fill is left there to paint over the blocks behind,
 * so what shows over the map is worked out over the whole layer, not block by block.
 */

/** The colour past the strip: a deep sea teal, the page's own background (game.ts), never black. */
export const VOID_RGB = [0x0b, 0x1b, 0x2a];
/** Whether the strip's tiles show their sides: they do not, the edge is a soft skirt, not a grid. */
export const GRID = false;
/**
 * The fill of the strip, near the map: a shade over the page's own #0a0a0c. Ground and water share
 * it. Apart (ground 14 22 36, water 10 2c 46) they drew the shapes of the map's own tiles, ghosts
 * a few levels brighter or darker than the dark round them, far out in the sea.
 */
const FILL = [0x12, 0x27, 0x3e];
/** What every fill fades to, tile by tile: the page's background. */
const FADED = VOID_RGB;
// the sides are only hinted, a shade above the fill: a white grid read as an editor
const GROUND_LINE = 0x2c313b;
const WATER_LINE = 0x2a557a;
/** The alpha of a tile's sides right beside the map. */
const LINE_ALPHA = 0.5;
/** Of that, what a line keeps over the map: its ground is lighter than the dark past the edge. */
export const OVER_MAP_ALPHA = 0.8;
/** World pixels per level, as the painted ground has it. */
const STEP = DEFAULT_RELIEF.step;
/** Width in world pixels of the columns hidden lines are worked out in: a quarter of a tile side. */
const COLUMN = 8;
/** How far under what stands in front (world pixels) a line still shows: its own tile's edge. */
const SLACK = 0.5;
/** The least a piece of a cut fill is worth drawing, in square pixels. */
const MIN_PIECE = 0.25;

/** A point on screen, in world pixels. */
type Point = readonly [number, number];
/** A shape on screen, its corners in order. */
type Shape = readonly Point[];

/** One tile of the strip, ready to draw. */
export interface StripTile {
  x: number;
  y: number;
  water: boolean;
  /** tiles past the map, 1 right beside it to EDGE_STRIP_TILES */
  past: number;
  /** the way it lies from the map: the axis it is farthest past, both where it is as far past */
  away: readonly [number, number];
  /** before the map on screen (past a lower edge only): drawn over it */
  front: boolean;
  /** its corners on screen: towards -x-y, +x-y, +x+y and -x+y, so top, right, bottom and left */
  corners: [Point, Point, Point, Point];
  /** the same four where the sea over it is drawn (`seaPoint`): what its surface fills */
  sea: [Point, Point, Point, Point];
  /** whether the side towards +x, and the one towards +y, faces the map: a wall stands on it */
  wallX: boolean;
  wallY: boolean;
  /** the lines to draw for it, each as x0, y0, x1, y1: what shows of its sides past the map */
  lines: number[];
  /** those of its lines that lie over the map's ground on screen (the layer before the map) */
  over: number[];
  /** what stays filled of its surface: all of it, but for what lies over the map's ground */
  surface: Band[];
}

/** A piece of a tile's surface: how far past the map's edge it lies, in tiles, and its corners. */
export interface Band {
  dist: number;
  shape: Shape;
}

/**
 * The level of the surface at tile corner (`cx`, `cy`), the corner of tile (cx, cy) towards -x-y:
 * the lowest water touching it, else the mean of the tiles round it. Where four tiles meet, that
 * mean is the painted ground's height on its soft slopes (terrainRelief.ts). It stays within a level
 * of the highest of them, or a lone peak, whose corners all hold the mean with lower ground, would
 * read low.
 */
export function cornerLevel(strip: EdgeStrip, cx: number, cy: number): number {
  const W = EDGE_STRIP_TILES;
  let sum = 0,
    n = 0,
    top = 0,
    water = Infinity;
  for (let y = cy - 1; y <= cy; y++)
    for (let x = cx - 1; x <= cx; x++) {
      if (x < -W || y < -W || x >= strip.w + W || y >= strip.h + W) continue;
      const t = edgeTile(strip, x, y);
      if (t.terrain === Terrain.Water) water = Math.min(water, t.level);
      sum += t.level;
      top = Math.max(top, t.level);
      n++;
    }
  return water !== Infinity ? water : Math.max(sum / n, top - 1);
}

/** Where tile corner (`cx`, `cy`) stands on screen. */
function cornerPoint(strip: EdgeStrip, cx: number, cy: number): Point {
  const p = tileToWorld(cx - 0.5, cy - 0.5);
  return [p.x, p.y - cornerLevel(strip, cx, cy) * STEP];
}

/** Tiles along an edge from the corner it shares with the layer behind, over which it comes down. */
const DESCENT = 6;
/** Tiles the sea's bands wander in towards the map and out from it, at most. */
const WANDER_IN = 1.4,
  WANDER_OUT = 3.4;
/** Tiles past the edge at which they wander the most; from there it dies away to the last tile. */
const WANDER_FULL = 4;

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * How far out the water `past` tiles from an edge of the map is drawn beyond where it lies, `along`
 * tiles down that edge (`edge` tells the four apart). The shallows round the map are broad here and
 * narrow there, so the light water beside the land is no ruled band. Nothing moves at the edge
 * itself, nor at the strip's end, and the order of what lies further out is kept.
 */
export function seaWander(past: number, along: number, edge: number): number {
  if (past <= 0 || past >= EDGE_STRIP_TILES) return 0;
  const n =
      0.65 * surfaceNoise(along * 0.075, edge * 5.7, 977) +
      0.35 * surfaceNoise(along * 0.23, edge * 9.1, 983),
    reach = ease((n - 0.25) / 0.5) * (WANDER_IN + WANDER_OUT) - WANDER_IN;
  return (
    reach *
    (past < WANDER_FULL
      ? ease(past / WANDER_FULL)
      : 1 - ease((past - WANDER_FULL) / (EDGE_STRIP_TILES - WANDER_FULL)))
  );
}

/**
 * Where the sea at tile corner (`cx`, `cy`) is drawn. It lies flat before the map: raised with the
 * ground that would go on there, its dark far water stood right against the foot of a cliff on the
 * map's edge. Behind the map it meets the edge at the ground's own height, and the two layers meet
 * at the map's left and right corners.
 */
function seaPoint(strip: EdgeStrip, cx: number, cy: number, front: boolean): Point {
  const { w, h } = strip,
    dx = cx < 0 ? -1 : cx > w ? 1 : 0,
    dy = cy < 0 ? -1 : cy > h ? 1 : 0,
    x = cx - 0.5 + dx * seaWander(dx < 0 ? -cx : cx - w, cy, dx < 0 ? 1 : 2),
    y = cy - 0.5 + dy * seaWander(dy < 0 ? -cy : cy - h, cx, dy < 0 ? 3 : 4),
    p = tileToWorld(x, y),
    stands = front ? 1 - ease(Math.min(cx, cy) / DESCENT) : 1;
  return [p.x, p.y - (stands > 0 ? cornerLevel(strip, cx, cy) * STEP * stands : 0)];
}

/**
 * The highest thing drawn so far in each column of the screen. The ground is a height field seen
 * from one fixed side, so a thing further back shows just where it rises over all that stands in
 * front of it. Tiles go in from the front to the back.
 */
class Horizon {
  private top: Float32Array;
  private first: number;
  constructor(strip: EdgeStrip) {
    const W = EDGE_STRIP_TILES;
    this.first = Math.floor(tileToWorld(-W, strip.h + W).x / COLUMN) - 1;
    const last = Math.ceil(tileToWorld(strip.w + W, -W).x / COLUMN) + 1;
    this.top = new Float32Array(last - this.first);
  }
  /** Forgets all that was drawn. */
  clear() {
    this.top.fill(Infinity);
  }
  /** Calls `each` for the columns line `a` to `b` crosses, with the line's height in each. */
  private walk(a: Point, b: Point, each: (column: number, y: number) => void) {
    const [l, r] = a[0] <= b[0] ? [a, b] : [b, a];
    const from = Math.round(l[0] / COLUMN);
    const to = Math.round(r[0] / COLUMN);
    for (let c = from; c < to; c++)
      each(c, l[1] + ((r[1] - l[1]) * ((c + 0.5) * COLUMN - l[0])) / (r[0] - l[0]));
  }
  raise(a: Point, b: Point) {
    this.walk(a, b, (c, y) => {
      const i = c - this.first;
      if (y < this.top[i]) this.top[i] = y;
    });
  }
  /** Adds what shows of line `a` to `b` to `out`, whole stretches of columns at a time. */
  showing(a: Point, b: Point, out: number[]) {
    const at = (x: number) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    let open: number | null = null;
    const close = (x: number) => {
      if (open !== null) out.push(open, at(open), x, at(x));
      open = null;
    };
    this.walk(a, b, (c, y) => {
      const x = c * COLUMN;
      if (y <= this.top[c - this.first] + SLACK) open ??= x;
      else close(x);
    });
    close(Math.max(a[0], b[0]));
  }
}

/** Which side of the line `a` to `b` a point lies: above 0 on the side the map's outline holds. */
function sideOf(a: Point, b: Point, p: Point) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

/** The map's ground on screen at level 0: its corners, clockwise. */
function mapOutline(w: number, h: number): Point[] {
  return [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ].map(([x, y]) => {
    const p = tileToWorld(x - 0.5, y - 0.5);
    return [p.x, p.y];
  });
}

/** What lies of `shape`, which is convex, on the side of `a` to `b` that `keep` (1 or -1) names. */
function clipped(shape: Shape, a: Point, b: Point, keep: number): Shape {
  const out: Point[] = [];
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length],
      sp = sideOf(a, b, p) * keep,
      sq = sideOf(a, b, q) * keep;
    if (sp >= 0) out.push(p);
    if ((sp > 0 && sq < 0) || (sp < 0 && sq > 0)) {
      const u = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
    }
  });
  return out;
}

/** The size of a shape on screen, in square pixels. */
function areaOf(shape: Shape) {
  let twice = 0;
  shape.forEach((p, i) => {
    const q = shape[(i + 1) % shape.length];
    twice += p[0] * q[1] - q[0] * p[1];
  });
  return Math.abs(twice) / 2;
}

/** What is left of `shape`, which is convex, past the map's outline, in convex pieces. */
function pastOutline(shape: Shape, outline: readonly Point[]): Shape[] {
  const out: Shape[] = [];
  let rest = shape;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    if (rest.length < 3) return;
    const past = clipped(rest, a, b, -1);
    if (past.length >= 3 && areaOf(past) >= MIN_PIECE) out.push(past);
    rest = clipped(rest, a, b, 1);
  });
  return out;
}

/**
 * What stays solid of the surface of a tile before the map: its bands as they are where the whole
 * tile lies past the outline, else what of each does. A band is a narrow slice of the tile, near
 * enough to convex for the cut.
 */
function solidSurface(
  corners: StripTile['corners'],
  bands: Band[],
  outline: readonly Point[],
): Band[] {
  const past = outline.some((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return corners.every((p) => sideOf(a, b, p) <= 0);
  });
  if (past) return bands;
  return bands.flatMap(({ dist, shape }) =>
    pastOutline(shape, outline).map((piece) => ({ dist, shape: piece })),
  );
}

/** The stretch of the line `a` to `b` inside `outline`, as parts of it from 0 to 1; null if none. */
function insideStretch(a: Point, b: Point, outline: readonly Point[]): [number, number] | null {
  let from = 0,
    to = 1;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length],
      sa = sideOf(p, q, a),
      sb = sideOf(p, q, b);
    if (sa <= 0 && sb <= 0) to = -1;
    else if (sa < 0) from = Math.max(from, sa / (sa - sb));
    else if (sb < 0) to = Math.min(to, sa / (sa - sb));
  });
  return from < to ? [from, to] : null;
}

/**
 * Sorts `lines` by the outline: the stretches inside it go to `inside` when given, those outside to
 * `outside` when given.
 */
function sortLines(
  lines: readonly number[],
  outline: readonly Point[],
  inside: number[] | null,
  outside: number[] | null,
) {
  for (let i = 0; i < lines.length; i += 4) {
    const a: Point = [lines[i], lines[i + 1]],
      b: Point = [lines[i + 2], lines[i + 3]],
      at = (u: number) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u],
      stretch = insideStretch(a, b, outline);
    if (!stretch) {
      outside?.push(...a, ...b);
      continue;
    }
    const [from, to] = stretch;
    inside?.push(...at(from), ...at(to));
    if (from > 0) outside?.push(...a, ...at(from));
    if (to < 1) outside?.push(...at(to), ...b);
  }
}

/** Works out what shows of the sides of `tiles`, one block's, in order from the back to the front. */
function hideLines(horizon: Horizon, tiles: StripTile[]) {
  horizon.clear();
  for (let i = tiles.length - 1; i >= 0; i--) {
    const t = tiles[i];
    const [top, right, bottom, left] = t.corners;
    // a side with no tile before it, as the map is, is this tile's to draw too; the tile's own
    // surface lies behind that side, so it is not in the way
    if (t.wallX) horizon.showing(bottom, right, t.lines);
    if (t.wallY) horizon.showing(left, bottom, t.lines);
    horizon.raise(left, top);
    horizon.raise(top, right);
    horizon.raise(left, bottom);
    horizon.raise(bottom, right);
    horizon.showing(left, top, t.lines);
    horizon.showing(top, right, t.lines);
  }
}

/** The tiles past one edge region, of one layer, from the back to the front. */
export interface StripBlock {
  /** the region of the map the tiles lie past */
  region: number;
  /** the layer: before the map on screen, over it, or behind it */
  front: boolean;
  tiles: StripTile[];
}

/** The block a tile past the map belongs to: the region nearest it, and the layer it is drawn in. */
export function blockOfTile(
  x: number,
  y: number,
  w: number,
  h: number,
  regionOf: (x: number, y: number) => number,
) {
  return {
    region: regionOf(Math.max(0, Math.min(w - 1, x)), Math.max(0, Math.min(h - 1, y))),
    front: x >= 0 && y >= 0,
  };
}

/** Which way tile (x, y), past a map of w x h, lies from it: along the axis it is farthest past. */
function awayFrom(x: number, y: number, w: number, h: number): readonly [number, number] {
  const px = Math.max(-x, x - (w - 1)),
    py = Math.max(-y, y - (h - 1));
  return [px >= py ? (x < 0 ? -1 : 1) : 0, py >= px ? (y < 0 ? -1 : 1) : 0];
}

/** Tiles from the map within which the strip's colour changes fast. */
const BANDED_TILES = 5;
/** The bands such a tile is cut into along the edge, each about four world pixels wide. */
export const BANDS = 8;
/** The bands of a tile farther out, where the fade is slow. */
const FAR_BANDS = 2;
/** How many bands a tile `past` tiles from the map is cut into. */
export const bandsFor = (past: number) => (past <= BANDED_TILES ? BANDS : FAR_BANDS);

/**
 * A tile cut into bands along the map's edge, from the edge outwards: along the axis it lies away
 * from the map, and at the map's corner, where it lies away along both, in an L round that corner.
 */
function bandsOf(
  [top, right, bottom, left]: StripTile['sea'],
  [ax, ay]: StripTile['away'],
  past: number,
): Band[] {
  /** The point `s` of the way out across the tile along x and `t` along y. */
  const at = (s: number, t: number): Point => {
    const u = ax < 0 ? 1 - s : s,
      v = ay < 0 ? 1 - t : t;
    return [
      (top[0] * (1 - u) + right[0] * u) * (1 - v) + (left[0] * (1 - u) + bottom[0] * u) * v,
      (top[1] * (1 - u) + right[1] * u) * (1 - v) + (left[1] * (1 - u) + bottom[1] * u) * v,
    ];
  };
  const count = bandsFor(past);
  const bands: Band[] = [];
  for (let i = 0; i < count; i++) {
    const a = i / count,
      b = (i + 1) / count,
      // the near side of the tile is `past - 1` tiles out
      dist = past - 1 + (i + 0.5) / count;
    if (ax && ay) {
      bands.push({ dist, shape: [at(a, 0), at(b, 0), at(b, b), at(a, a)] });
      bands.push({ dist, shape: [at(0, a), at(a, a), at(b, b), at(0, b)] });
    } else if (ax) bands.push({ dist, shape: [at(a, 0), at(b, 0), at(b, 1), at(a, 1)] });
    else bands.push({ dist, shape: [at(0, a), at(1, a), at(1, b), at(0, b)] });
  }
  return bands;
}

/**
 * The strip's tiles by the region (`regionOf`, of a map tile) they lie past, the nearest there is,
 * in the order they are drawn: from the back to the front, the two layers apart
 * (`StripTile.front`).
 */
export function stripBlocks(
  strip: EdgeStrip,
  regionOf: (x: number, y: number) => number,
): StripBlock[] {
  const { w, h } = strip;
  const W = EDGE_STRIP_TILES;
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  const outline = mapOutline(w, h);
  const tiles: StripTile[] = [];
  for (let y = -W; y < h + W; y++)
    for (let x = -W; x < w + W; x++) {
      if (!inEdgeStrip(x, y, w, h)) continue;
      const front = x >= 0 && y >= 0;
      const corners: StripTile['corners'] = [
        cornerPoint(strip, x, y),
        cornerPoint(strip, x + 1, y),
        cornerPoint(strip, x + 1, y + 1),
        cornerPoint(strip, x, y + 1),
      ];
      const past = Math.max(-x, -y, x - (w - 1), y - (h - 1)),
        away = awayFrom(x, y, w, h),
        sea: StripTile['sea'] = [
          seaPoint(strip, x, y, front),
          seaPoint(strip, x + 1, y, front),
          seaPoint(strip, x + 1, y + 1, front),
          seaPoint(strip, x, y + 1, front),
        ],
        bands = bandsOf(sea, away, past);
      tiles.push({
        x,
        y,
        water: edgeTile(strip, x, y).terrain === Terrain.Water,
        past,
        away,
        front,
        corners,
        sea,
        wallX: !front && inMap(x + 1, y),
        wallY: !front && inMap(x, y + 1),
        lines: [],
        over: [],
        surface: front ? solidSurface(sea, bands, outline) : bands,
      });
    }
  tiles.sort((a, b) => a.x + a.y - (b.x + b.y));
  const blocks = new Map<string, StripBlock>();
  for (const t of tiles) {
    const { region, front } = blockOfTile(t.x, t.y, w, h, regionOf);
    const key = `${front ? 1 : 0},${region}`;
    let block = blocks.get(key);
    if (!block) blocks.set(key, (block = { region, front, tiles: [] }));
    block.tiles.push(t);
  }
  const horizon = new Horizon(strip);
  for (const block of blocks.values()) hideLines(horizon, block.tiles);
  const layer = tiles.filter((t) => t.front);
  const whole = layer.map((t) => ({ ...t, lines: [] }));
  hideLines(horizon, whole);
  layer.forEach((t, i) => {
    const past: number[] = [];
    sortLines(t.lines, outline, null, past);
    sortLines(whole[i].lines, outline, t.over, null);
    t.lines = past;
  });
  // the tiles are in order, so each block is, and the first of a block says where it stands
  const depth = (b: StripBlock) => b.tiles[0].x + b.tiles[0].y;
  return [...blocks.values()].sort((a, b) => depth(a) - depth(b));
}

/** How much of a tile's fill and lines is left `past` tiles from the map. */
export const stripFade = (past: number) => 1 - (past - 1) / EDGE_STRIP_TILES;

/** The sea's own colour beside the map: the strip takes it over near the edge. */
export const SEA_RGB = [0x12, 0x3c, 0x57];

/**
 * The colour of the strip `dist` tiles past the map's edge: the sea's own at the edge, where the
 * map's coast ends in it too (edgeCoast.ts), and from there into its fade. It depends on the
 * distance alone: a tile-sized dither or step reads as a coarse mosaic beside the fine pixel art.
 */
export function stripColor(dist: number) {
  // tiles past as `stripFade` counts them: the middle of the first tile is half a tile out
  const past = Math.max(1, dist + 0.5),
    k = stripFade(past),
    near = Math.max(0, 1 - (past - 1) / 3.2);
  const [r, g, b] = FILL.map((v, i) => {
    const faded = FADED[i] + (v - FADED[i]) * k;
    return Math.round(faded + (SEA_RGB[i] - faded) * near);
  });
  return (r << 16) | (g << 8) | b;
}

/** The surface of a tile with its colours, a band at a time. */
export function tileSurface(t: StripTile): { color: number; shape: Shape }[] {
  return t.surface.map(({ dist, shape }) => ({ color: stripColor(dist), shape }));
}

/** A block as the worker hands it to the page, in the order it is drawn. */
export interface StripMesh {
  region: number;
  front: boolean;
  /** the corners of the shapes to fill, x then y of each: walls and tiles, back to front */
  points: Float32Array;
  /** how many corners each shape has */
  sizes: Uint8Array;
  /** the colour of each shape */
  colors: Uint32Array;
  /** the lines, each as x0, y0, x1, y1 */
  lines: Float32Array;
  /** the runs of lines of one look, three numbers each: where it ends in `lines`, colour, alpha */
  runs: Float32Array;
}

/** The shapes of a tile: its walls down to the ground, whose foot the map covers, and its surface. */
function tileShapes(t: StripTile): { color: number; shape: Shape }[] {
  // a wall stands at the map's edge
  const color = stripColor(0);
  const [, right, bottom, left] = t.corners;
  const ground = (dx: number, dy: number): Point => {
    const p = tileToWorld(t.x + dx, t.y + dy);
    return [p.x, p.y];
  };
  const out: { color: number; shape: Shape }[] = [];
  if (t.wallX) out.push({ color, shape: [right, bottom, ground(0.5, 0.5), ground(0.5, -0.5)] });
  if (t.wallY) out.push({ color, shape: [left, bottom, ground(0.5, 0.5), ground(-0.5, 0.5)] });
  out.push(...tileSurface(t));
  return out;
}

/** The lines of a block, in runs of one colour and fade: one path to each when drawn. */
function lineRuns(tiles: StripTile[]) {
  const lines: number[] = [];
  const runs: number[] = [];
  if (!GRID) return { lines, runs };
  for (const over of [false, true])
    for (const water of [false, true])
      for (let past = 1; past <= EDGE_STRIP_TILES; past++) {
        const from = lines.length;
        for (const t of tiles)
          if (t.past === past && t.water === water)
            for (const v of over ? t.over : t.lines) lines.push(v);
        if (lines.length > from)
          runs.push(
            lines.length,
            water ? WATER_LINE : GROUND_LINE,
            LINE_ALPHA * stripFade(past) * (over ? OVER_MAP_ALPHA : 1),
          );
      }
  return { lines, runs };
}

/** A block as flat arrays. */
export function stripMesh({ region, front, tiles }: StripBlock): StripMesh {
  const shapes = tiles.flatMap(tileShapes);
  const { lines, runs } = lineRuns(tiles);
  return {
    region,
    front,
    points: Float32Array.from(shapes.flatMap((s) => s.shape.flat())),
    sizes: Uint8Array.from(shapes, (s) => s.shape.length),
    colors: Uint32Array.from(shapes, (s) => s.color),
    lines: Float32Array.from(lines),
    runs: Float32Array.from(runs),
  };
}

/** The strip as its worker answers with it. */
export function stripMeshes(
  strip: EdgeStrip,
  regionOf: (x: number, y: number) => number,
): StripMesh[] {
  return stripBlocks(strip, regionOf).map(stripMesh);
}

/** The buffers of `meshes`, to hand over rather than copy. */
export function meshBuffers(meshes: StripMesh[]): ArrayBuffer[] {
  return meshes.flatMap((m) =>
    [m.points, m.sizes, m.colors, m.lines, m.runs].map((a) => a.buffer as ArrayBuffer),
  );
}
