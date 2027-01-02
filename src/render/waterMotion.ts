import { Container, Graphics, MeshSimple, Texture, TilingSprite } from 'pixi.js';
import { DIR_DX, DIR_DY, HALF_H, HALF_W, tileToWorld, type Dir } from '../engine/iso';
import { hash2 } from '../engine/rng';
import type { GameMap } from '../world/tiles';
import { Terrain } from '../world/tiles';
import { Headwater, headwaterAt, waterfallAt } from '../world/waterfalls';
import { FALL_FACE, coursePoint, plumb } from './hillStream';
import { landscapeNoise } from './landscapeModel';
import { channelsOf } from './waterPaint';
import { StreakBatch } from './streakMesh';
import { paintedWater } from './terrainMaterials';
import { FallMesh, SPREAD, type FallPiece } from './fallMesh';
import { BANDS, FoamMesh, paintedTexture } from './waterFoam';

/**
 * Moving water over the painted ground, the art demo's Animated water (the author's decision of
 * 2026-10-12, #365; "the water animation is very good", 2026-10-16). Still water carries two layers
 * of ripples drifting downwind at their own pace, so patches of glints come and go; rivers carry streaks that run
 * downstream along their channel, fine ones over broad faint ones; falls carry white streaks and
 * flecks of foam; a headwater rings out. All of it follows the clock, so nothing loops or jumps.
 *
 * The wind moves the still water (the Swell of the demo at its Gentle strength, the author's
 * default): fine crests and long swells lie across it and travel downwind, dark patches of gusts run
 * over them, and on the shores it blows toward each wave breaks into a line of foam that runs up and
 * draws back, leaving wet sand behind it. The crests and gusts lie on the ground plane, turned to the
 * wind, so the GPU moves them and a change of wind needs no new picture. The swells lie on a mesh over
 * the view whose picture follows their travel along the wind: they fall behind in the shallows, so
 * they bunch up and turn to meet the shore they run at, and everywhere, in the smallest lake too,
 * they run downwind and never out from the middle. In a hard wind white caps form and fade, and rain rings the water. In a
 * calm only the ripples show.
 *
 * Where the water has a shader (water/shader.ts) it draws all of the still water but the caps and
 * the rain; what stands here for it is for a machine without one (`layered`).
 *
 * The streaks are drawn by alpha bucket, a path a bucket, so a screen of river is a few draws.
 */

/** Tiles a second a river's streak runs (the demo's FLOW_V). */
const FLOW = 0.42;
/** Seconds between redraws of the streaks. */
const REFRESH = 1 / 30;
/** Past this many river tiles in view each carries fewer streaks. */
const BUSY_TILES = 500;
/** Alpha buckets of a kind of streak. */
const BUCKETS = 8;
const STREAK = 0xe4f3ee;
const FOAM = 0xe0ddd2;

/** Which way water enters tile (x, y): the fullest river running into it, or -1. */
export function inflow(map: GameMap, x: number, y: number): number {
  let best = -1;
  let flow = -1;
  for (let d = 0; d < 4; d++) {
    const nx = x - DIR_DX[d as Dir];
    const ny = y - DIR_DY[d as Dir];
    if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
    const n = ny * map.w + nx;
    if (map.flowDir?.[n] === d + 1 && map.flow![n] > flow) {
      best = d;
      flow = map.flow![n];
    }
  }
  return best;
}

/**
 * The point `u` (0 to 1) of a river's way through its tile, from the tile's middle: in by side
 * `from` (the Dir the water is travelling as it enters; -1 straight on) and out along `to`.
 */
export function channelPoint(from: number, to: number, u: number, out: number[]) {
  const ox = DIR_DX[to as Dir] / 2;
  const oy = DIR_DY[to as Dir] / 2;
  const ix = from < 0 ? -ox : -DIR_DX[from as Dir] / 2;
  const iy = from < 0 ? -oy : -DIR_DY[from as Dir] / 2;
  const v = 1 - u;
  out[0] = v * v * ix + u * u * ox;
  out[1] = v * v * iy + u * u * oy;
}

/** A tile of ripples, the game's own short curved strokes in loose clusters. Null under Node. */
export function rippleTexture(): Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 384;
  const x = c.getContext('2d');
  if (!x) return null;
  x.scale(2, 2);
  x.lineCap = 'round';
  const clusters: number[][] = [];
  for (let k = 0; k < 14; k++)
    clusters.push([hash2(k, 1, 7) * 384, hash2(k, 2, 7) * 192, 0.4 + 0.6 * hash2(k, 3, 7)]);
  for (let k = 0; k < 150; k++) {
    const q = clusters[k % clusters.length];
    const px = q[0] + (hash2(k, 4, 7) - 0.5) * 70;
    const py = q[1] + (hash2(k, 5, 7) - 0.5) * 34;
    const l = 4 + hash2(k, 6, 7) * 8;
    const a = (0.18 + hash2(k, 8, 7) * 0.3) * q[2];
    x.strokeStyle = `rgba(214,236,228,${a.toFixed(2)})`;
    x.lineWidth = 0.8 + hash2(k, 9, 7) * 0.4;
    for (const ox of [-384, 0, 384])
      for (const oy of [-192, 0, 192]) {
        x.beginPath();
        x.moveTo(px + ox, py + oy);
        x.quadraticCurveTo(px + ox + l / 2, py + oy + 0.9, px + ox + l, py + oy - 0.2);
        x.stroke();
      }
  }
  return Texture.from(c);
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** The corner each side of a tile starts at, going round it clockwise. */
const CORNER_X = [-0.5, 0.5, 0.5, -0.5];
const CORNER_Y = [-0.5, -0.5, 0.5, 0.5];
/** Ground px a tile side spans on the ground plane. */
const TILE_GROUND = 32 * Math.SQRT2;
/** Ground px between two swell crests in the picture: 1.12 tiles, the Gentle swell in a breeze. */
const SWELL_PERIOD = 64;
const SWELL_ROWS = 4;

/** Fine crests along x, lit, with their trough just downwind: ripples of the wind. */
export function crestTexture(): Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d');
  if (!x) return null;
  x.lineCap = 'round';
  const strokes: number[][] = [];
  for (let k = 0; k < 420; k++) {
    const cx = hash2(k % 16, 1, 21) * 1024;
    const cy = hash2(k % 16, 2, 21) * 512;
    const near = hash2(k, 3, 21) < 0.75;
    const px = near ? cx + (hash2(k, 4, 21) - 0.5) * 220 : hash2(k, 4, 21) * 1024;
    const py = near ? cy + (hash2(k, 5, 21) - 0.5) * 140 : hash2(k, 5, 21) * 512;
    const l = 5 + hash2(k, 6, 21) * 8;
    strokes.push([px, py, l, (0.2 + 0.3 * hash2(k, 7, 21)) * (near ? 0.8 : 0.5)]);
  }
  for (const dark of [true, false]) {
    x.lineWidth = dark ? 1 : 0.8;
    for (const [px, py, l, a] of strokes) {
      x.strokeStyle = dark
        ? `rgba(14,46,60,${(a * 0.62).toFixed(3)})`
        : `rgba(212,238,232,${a.toFixed(3)})`;
      const oy = dark ? 1.6 : 0;
      for (const qx of [-1024, 0, 1024])
        for (const qy of [-512, 0, 512]) {
          x.beginPath();
          x.moveTo(px + qx - l / 2, py + qy + oy);
          x.quadraticCurveTo(px + qx, py + qy + oy + l * 0.2, px + qx + l / 2, py + qy + oy);
          x.stroke();
        }
    }
  }
  return Texture.from(c);
}

/**
 * Long crests along x, a row every SWELL_PERIOD ground px, in stretches that come and go: each lit
 * on its windward face and shaded in its lee, with a fine top line. Rows differ, and the picture
 * wraps both ways.
 */
export function swellTexture() {
  const W = 1024;
  const H = SWELL_PERIOD * SWELL_ROWS;
  const TAU = Math.PI * 2;
  return paintedTexture(W, H, (x, y, out) => {
    const row = Math.floor(y / SWELL_PERIOD);
    const u = (x / W) * TAU;
    // a crest wanders along its length: no swell is ruled
    const d =
      y -
      (row + 0.5) * SWELL_PERIOD +
      3.4 * Math.sin(u * (5 + row) + row * 1.7) +
      1.8 * Math.sin(u * (13 + 2 * row) + row * 3.1);
    const n =
      0.5 +
      0.3 * Math.sin(u * (3 + row) + row * 2.1) +
      0.2 * Math.sin(u * (7 + 2 * row) + row * 4.3 + 1.1 * Math.sin(u * 2 + row));
    const run = smooth((n - 0.42) / 0.45);
    const lit = run * 0.2 * smooth((d + 24) / 20) * smooth((3 - d) / 7);
    const line = run * run * 0.22 * Math.max(0, 1 - Math.abs(d + 0.5) / 1.4);
    const dark = run * 0.2 * smooth((d + 1) / 5) * smooth((14 - d) / 8);
    const a = Math.min(1, lit + line + dark * (1 - lit));
    const light = lit + line;
    const k = a > 0 ? light / (light + dark || 1) : 0;
    out[0] = 8 + (160 - 8) * k;
    out[1] = 36 + (212 - 36) * k;
    out[2] = 50 + (210 - 50) * k;
    out[3] = 255 * a;
  });
}

/** Soft dark patches for the gusts, wrapping both ways. */
export function gustTexture() {
  const S = 512;
  const TAU = Math.PI * 2;
  return paintedTexture(S, S, (x, y, out) => {
    const u = (x / S) * TAU;
    const v = (y / S) * TAU;
    const g =
      0.5 +
      0.27 * Math.sin(2 * v + 1.3 * Math.sin(u + 1)) +
      0.13 * Math.sin(3 * v + 1.7 + 0.9 * Math.sin(2 * u)) +
      0.1 * Math.sin(u + v);
    out[0] = 10;
    out[1] = 34;
    out[2] = 46;
    out[3] = 255 * smooth((g - 0.45) / 0.5);
  });
}

/** How the swash of a wave stands `u` waves after it broke (the demo's swashAt). */
const swash = [0, 0, 0, 0];
function swashAt(u: number, ua: number) {
  swash[0] = swash[1] = swash[2] = swash[3] = 0;
  if (u < -ua || u >= 1.3) return;
  if (u < 0) {
    const q = (u + ua) / ua;
    swash[0] = -(1 - q);
    swash[1] = smooth(q / 0.45) * (0.45 + 0.55 * q);
    return;
  }
  swash[3] = u < 0.3 ? 1 - (1 - u / 0.3) * (1 - u / 0.3) : 1 - smooth((u - 0.42) / 0.88);
  if (u < 0.3) {
    const q = u / 0.3;
    swash[0] = swash[2] = 1 - (1 - q) * (1 - q);
    swash[1] = 1;
  } else if (u < 0.82) {
    const q = (u - 0.3) / 0.52;
    swash[0] = swash[2] = 1 - smooth(q);
    swash[1] = 1 - smooth(Math.min(1, q * 1.3));
  }
}
/** Samples of a tile's edge of shore. */
const EDGE_SAMPLES = 5;
/** The widest gap between the ends of two edges, in tiles, that a wave runs on over. */
const JOIN = 0.8;
/** How far the foam of a wave reaches back on the water and forward over the sand, in tiles. */
const TAIL = 0.26;
const LIP = 0.09;
/** How far upwind open water counts, in tiles. */
const FETCH = 7;
/** The widest view, in world px, that still draws the shore's waves. */
const SHORE_VIEW = 2600;
/** Tile distance from land past which water is deep: swells there run as a plain train. */
const DEEP = 6;
/** The swell's wavelength in tiles: the picture's period, SWELL_PERIOD ground px. */
const SWELL_TILES = SWELL_PERIOD / TILE_GROUND;
/** The wind strength from which white caps form. */
const CAPS_FROM = 0.45;
/**
 * How long water `depth` tiles from land takes to cross a tile, deep water 1. Shallow water is
 * slower, as the shallow-water wave speed has it.
 */
export function slowness(depth: number): number {
  return 1 / Math.sqrt(Math.tanh(Math.max(0.4, depth) / 1.5));
}
/** The most a tile of shallows holds a swell back, in tiles: under 1/sqrt(2), see `shallowLag`. */
const MAX_LAG = 0.6;
/**
 * How far, in tiles, a swell in water `depth` tiles from land has fallen behind one in deep water:
 * 0 from DEEP on, growing toward the shore at `slowness`. A tile holds it back by MAX_LAG at the
 * most, so the lag climbs by less than a tile a tile whichever way the shore lies, and a swell's
 * place along the wind plus its lag still rises downwind everywhere: its fronts bend toward a
 * shore, but none ever runs against the wind.
 */
export function shallowLag(depth: number): number {
  let lag = 0;
  for (let d = Math.max(0, depth); d < DEEP; d++) lag += Math.min(MAX_LAG, slowness(d + 0.5) - 1);
  return lag;
}
const LAG = Float32Array.from({ length: DEEP + 1 }, (_, d) => shallowLag(d));
/** How far each tile lies from land, in steps along the sides, up to DEEP. */
function depthOf(map: Pick<GameMap, 'w' | 'h' | 'terrain'>) {
  const { w, h, terrain } = map;
  const depth = new Uint8Array(w * h).fill(DEEP);
  let edge: number[] = [];
  for (let i = 0; i < w * h; i++)
    if (terrain[i] !== Terrain.Water) {
      depth[i] = 0;
      edge.push(i);
    }
  for (let d = 1; d < DEEP && edge.length; d++) {
    const out: number[] = [];
    for (const i of edge)
      for (const n of [i - 1, i + 1, i - w, i + w])
        if (n >= 0 && n < w * h && depth[n] === DEEP) {
          depth[n] = d;
          out.push(n);
        }
    edge = out;
  }
  return depth;
}
/** How far a swell has fallen behind on each tile of `map` (`shallowLag`), for the water's shader. */
export function lagsOf(map: Pick<GameMap, 'w' | 'h' | 'terrain'>): (i: number) => number {
  const depth = depthOf(map);
  return (i) => LAG[depth[i]];
}

/** The wind as the water reads it (`WindState`). */
export type WaterWind = { strength: number; tile: { x: number; y: number } };
const CALM: WaterWind = { strength: 0, tile: { x: 1, y: 0 } };

/** Each ripple layer: px a second downwind and across the wind, its alpha and horizontal tile scale. */
const DRIFTS = [
  [2.4, 0.5, 0.9, 0.5],
  [1.3, -0.6, 0.65, -0.5],
];

/**
 * A list of numbers that empties without freeing its storage, so a frame refills it with no
 * allocation: the streaks of one alpha bucket, in segments of 4 or quads of 8.
 */
class Bucket {
  data = new Float64Array(64);
  n = 0;
  private room(extra: number) {
    if (this.n + extra <= this.data.length) return;
    const next = new Float64Array(Math.max(this.data.length * 2, this.n + extra));
    next.set(this.data);
    this.data = next;
  }
  push3(a: number, b: number, c: number) {
    this.room(3);
    const d = this.data;
    d[this.n++] = a;
    d[this.n++] = b;
    d[this.n++] = c;
  }
  push4(a: number, b: number, c: number, e: number) {
    this.room(4);
    const d = this.data;
    d[this.n++] = a;
    d[this.n++] = b;
    d[this.n++] = c;
    d[this.n++] = e;
  }
  push8(a: number, b: number, c: number, e: number, f: number, g: number, h: number, i: number) {
    this.room(8);
    const d = this.data;
    d[this.n++] = a;
    d[this.n++] = b;
    d[this.n++] = c;
    d[this.n++] = e;
    d[this.n++] = f;
    d[this.n++] = g;
    d[this.n++] = h;
    d[this.n++] = i;
  }
}

/** The draws of a refresh in order: colour, line width (0 for filled quads) and top alpha. */
const PASSES = [
  { color: 0x7a5428, width: 0, top: 0.3 },
  { color: 0xb0dad4, width: 0, top: 0.3 },
  { color: STREAK, width: 1.9, top: 0.4 },
  { color: STREAK, width: 0.7, top: 0.4 },
  { color: FOAM, width: 1.1, top: 0.85 },
] as const;

/** One alpha bucket of one pass: its geometry and the mesh showing it, updated in place. */
class StreakPart {
  readonly batch = new StreakBatch();
  readonly mesh: MeshSimple;
  constructor(color: number, alpha: number) {
    const b = this.batch;
    this.mesh = new MeshSimple({
      texture: Texture.WHITE,
      vertices: b.positions,
      uvs: b.uvs,
      indices: b.indices,
    });
    this.mesh.tint = color;
    this.mesh.alpha = alpha;
    // refresh() uploads, at the refresh rate and only what changed
    this.mesh.autoUpdate = false;
    this.mesh.visible = false;
  }
  /** Hands the filled batch to the GPU buffers. */
  commit() {
    const b = this.batch;
    b.finish();
    const geo = this.mesh.geometry;
    const pos = geo.getBuffer('aPosition');
    if (b.grew) {
      b.grew = false;
      pos.data = b.positions;
      geo.getBuffer('aUV').data = b.uvs;
      geo.indexBuffer.data = b.indices;
    } else if (b.touched) {
      pos.update(b.vertices * 8);
      geo.indexBuffer.update(b.touched * 4);
    }
    this.mesh.visible = b.indexCount > 0;
  }
}

const buckets = (): Bucket[] => Array.from({ length: BUCKETS }, () => new Bucket());

type View = { x: number; y: number; w: number; h: number };
/** The rows of tiles in a view (`viewTileRows`). */
type Rows = { y0: number; y1: number; x0(y: number): number; x1(y: number): number };

export class WaterMotion {
  readonly root = new Container();
  private strokes = new Graphics();
  /** The streak meshes, by pass then alpha bucket; bucket 0 is invisible and has none. */
  private parts: StreakPart[][] = [];
  private ripples = new Container();
  private mask = new Graphics();
  private layers: TilingSprite[] = [];
  private masked = -1;
  private since = REFRESH;
  private fine = buckets();
  private broad = buckets();
  private falling = buckets();
  private point = [0, 0];
  /** Every bucketed list a frame fills, to empty them together; and scratch the draw reuses. */
  private lists: Bucket[][] = [];
  private inView: number[] = [];
  private rings = [new Bucket(), new Bucket(), new Bucket(), new Bucket()];
  private quad = [0, 0, 0, 0, 0, 0, 0, 0];
  /** The reach of a ribbon's two ends, wet then film, and the wave's size and run. */
  private ribbonK = new Float64Array(6);
  /** The river tile being laid: clock, elevation, then its x, y, world x, y, inflow, outflow. */
  private tile = new Float64Array(8);
  /** The end of the last piece of a hill stream's streak, world px. */
  private runs = [0, 0];
  private plainStroke = { color: 0, width: 0, alpha: 0 };
  private plainFill = { color: 0, alpha: 0 };
  /** The ground plane the wind's layers lie on, and those layers. */
  private plane = new Container();
  private crests: TilingSprite | null = null;
  private swell: Texture | null = null;
  /** The swells' mesh over the view, the block of tiles it covers, and each vertex's tile. */
  private mesh: MeshSimple | null = null;
  private block = { x0: 0, y0: 0, x1: -1, y1: -1, step: 0 };
  private meshTiles = new Int32Array(0);
  private depth = new Uint8Array(0);
  /** The view's middle, in tiles, and how far along and across the wind the swell's picture is there. */
  private swellMid = { x: 0, y: 0, along: 0, across: 0 };
  /** How far each ripple layer has drifted, in px. */
  private drifted = DRIFTS.map(() => ({ x: 0, y: 0 }));
  private gusts: TilingSprite | null = null;
  private crestAt = 0;
  private gustAt = 0;
  /** The shore: its samples in tile units, their way up the shore, and the sample after each. */
  private shore = {
    n: 0,
    x: new Float32Array(0),
    y: new Float32Array(0),
    nx: new Float32Array(0),
    ny: new Float32Array(0),
    z: new Float32Array(0),
    next: new Int32Array(0),
    /** the way along the shore to the sample, tiles, where its chain of samples began at 0 */
    run: new Float32Array(0),
    energy: new Float32Array(0),
  };
  /** the sample before each on the shore, or -1 */
  private before = new Int32Array(0);
  private energyFor = -1;
  /** The first sample of each shore edge, by `tile * 4 + side`. */
  private edges = new Map<number, number>();
  private wet = buckets();
  private film = buckets();
  /** the lace of the breaking waves and the white caps */
  private readonly foam: FoamMesh;
  /** the water of the falls, and the strips each lies on, by tile */
  private readonly falls: FallMesh;
  private readonly strips = new Map<number, FallPiece[]>();
  /**
   * Whether the ripples, crests, swells and gusts and the waves on the shores are drawn here; not
   * where the water has a shader of its own, which draws them (water/surface.ts, water/surf.ts).
   */
  layered = true;

  constructor(
    private readonly map: GameMap,
    private readonly elevation: (x: number, y: number) => number,
    private readonly built: (x: number, y: number) => boolean,
  ) {
    const texture = rippleTexture();
    if (texture) {
      this.layers = [0, 1].map(() => new TilingSprite({ texture, width: 16, height: 16 }));
      this.ripples.addChild(...this.layers);
      this.addWindLayers();
      this.ripples.addChild(this.mask);
      this.ripples.mask = this.mask;
    }
    this.root.addChild(this.ripples, this.strokes);
    for (const pass of PASSES) {
      const row: StreakPart[] = [];
      for (let a = 0; a < BUCKETS; a++) {
        const part = new StreakPart(pass.color, (a / BUCKETS) * pass.top);
        row.push(part);
        if (a > 0) this.root.addChild(part.mesh);
      }
      this.parts.push(row);
    }
    // the foam lies over the streaks
    this.foam = new FoamMesh(this.root);
    this.falls = new FallMesh(this.root);
    this.root.visible = false;
    this.lists = [this.fine, this.broad, this.falling, this.wet, this.film];
  }

  /** The wind's layers, on a plane turned and squashed as the tiles are. */
  private addWindLayers() {
    const crests = crestTexture();
    this.swell = swellTexture();
    if (this.swell) this.swell.source.addressMode = 'repeat';
    const gusts = gustTexture();
    if (!crests || !gusts) return;
    const { w, h } = this.map;
    const side = (w + h + 8) * TILE_GROUND;
    const make = (texture: Texture) => {
      const s = new TilingSprite({ texture, width: side, height: side });
      s.anchor.set(0.5);
      s.position.set((w * TILE_GROUND) / 2, (h * TILE_GROUND) / 2);
      return s;
    };
    this.gusts = make(gusts);
    this.gusts.tileScale.set(2);
    this.crests = make(crests);
    this.plane.addChild(this.gusts, this.crests);
    this.plane.rotation = Math.PI / 4;
    const squash = new Container();
    squash.scale.set(1, 0.5);
    squash.addChild(this.plane);
    this.ripples.addChild(squash);
  }

  /**
   * The waterline of the still water's shores, sampled along each tile edge where water meets land:
   * the point where the painter's water gives way, found along the edge's normal.
   */
  private rebuildShore() {
    const { map } = this;
    const { w, h, terrain } = map;
    const xs: number[] = [];
    const ys: number[] = [];
    const nxs: number[] = [];
    const nys: number[] = [];
    const zs: number[] = [];
    const next: number[] = [];
    this.edges.clear();
    const land = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < w && y < h && terrain[y * w + x] !== Terrain.Water;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (terrain[i] !== Terrain.Water || map.flowDir?.[i] || !this.built(x, y)) continue;
        for (let d = 0; d < 4; d++) {
          const dx = DIR_DX[d as Dir];
          const dy = DIR_DY[d as Dir];
          if (!land(x + dx, y + dy)) continue;
          this.edges.set(i * 4 + d, xs.length);
          for (let k = 0; k < EDGE_SAMPLES; k++) {
            const along = (k + 0.5) / EDGE_SAMPLES - 0.5;
            const bx = x - dy * along;
            const by = y + dx * along;
            let lo = 0;
            let hi = 1;
            for (let s = 0; s < 5; s++) {
              const mid = (lo + hi) / 2;
              if (paintedWater(map, bx + dx * mid, by + dy * mid) >= 0.5) lo = mid;
              else hi = mid;
            }
            const px = bx + dx * lo;
            const py = by + dy * lo;
            xs.push(px);
            ys.push(py);
            nxs.push(dx);
            nys.push(dy);
            zs.push(this.elevation(px, py));
            next.push(k + 1 < EDGE_SAMPLES ? xs.length : -1);
          }
        }
      }
    const shore = {
      n: xs.length,
      x: Float32Array.from(xs),
      y: Float32Array.from(ys),
      nx: Float32Array.from(nxs),
      ny: Float32Array.from(nys),
      z: Float32Array.from(zs),
      next: Int32Array.from(next),
      run: new Float32Array(xs.length),
      energy: new Float32Array(xs.length),
    };
    this.shore = shore;
    this.joinShore();
    this.energyFor = -1;
  }

  /**
   * Joins the samples of neighbouring edges where the shore runs on, so a wave runs along it in one
   * line, and rounds the line: the tiles' corners do not show in the foam.
   */
  private joinShore() {
    const { shore, map } = this;
    const { n, x, y, nx, ny, next, run } = shore;
    const starts = new Map<number, number>();
    const corner = (cx: number, cy: number) =>
      Math.round(cy * 2 + 1) * (map.w * 2 + 5) + cx * 2 + 1;
    const ways = new Map<number, number>();
    for (const [key, first] of this.edges) {
      const i = key >> 2;
      const tx = i % map.w;
      const ty = Math.floor(i / map.w);
      const dx = DIR_DX[(key & 3) as Dir];
      const dy = DIR_DY[(key & 3) as Dir];
      starts.set(corner(tx + (dx + dy) / 2, ty + (dy - dx) / 2), first);
      ways.set(first + EDGE_SAMPLES - 1, corner(tx + (dx - dy) / 2, ty + (dy + dx) / 2));
    }
    const prev = new Int32Array(n).fill(-1);
    for (const [last, at] of ways) {
      const to = starts.get(at);
      if (to !== undefined && Math.hypot(x[to] - x[last], y[to] - y[last]) < JOIN) next[last] = to;
    }
    for (let a = 0; a < n; a++) if (next[a] >= 0) prev[next[a]] = a;
    for (const v of [x, y, nx, ny, x, y, nx, ny]) {
      const was = v.slice();
      for (let a = 0; a < n; a++) {
        const p = prev[a] < 0 ? a : prev[a];
        const q = next[a] < 0 ? a : next[a];
        v[a] = (was[p] + 2 * was[a] + was[q]) / 4;
      }
    }
    for (let a = 0; a < n; a++) {
      const l = Math.hypot(nx[a], ny[a]) || 1;
      nx[a] /= l;
      ny[a] /= l;
    }
    // how far along each chain a sample lies; a chain that closes on itself starts anywhere
    const seen = new Uint8Array(n);
    const follow = (a: number) => {
      for (let at = 0, b = a; ;) {
        seen[b] = 1;
        run[b] = at;
        const c = next[b];
        if (c < 0 || seen[c]) return;
        at += Math.hypot(x[c] - x[b], y[c] - y[b]);
        b = c;
      }
    };
    for (let a = 0; a < n; a++) if (prev[a] < 0) follow(a);
    for (let a = 0; a < n; a++) if (!seen[a]) follow(a);
    this.before = prev;
  }

  /**
   * Moves the swell `run` tiles downwind. Its place is kept at the middle of the view and carried
   * along as the view moves, so when the wind turns the crests turn about the middle of the screen
   * instead of sweeping across it from a far corner of the map.
   */
  private runSwell(view: View, wind: WaterWind, run: number) {
    const m = this.swellMid;
    const wx = view.x + view.w / 2;
    const wy = view.y + view.h / 2;
    const x = wx / 64 + wy / 32;
    const y = wy / 32 - wx / 64;
    m.along += (x - m.x) * wind.tile.x + (y - m.y) * wind.tile.y - run;
    m.across += (y - m.y) * wind.tile.x - (x - m.x) * wind.tile.y;
    m.x = x;
    m.y = y;
  }

  /** The block of tiles under `view`, a vertex every few tiles as it widens. */
  private swellMesh(view: View) {
    const { map, block } = this;
    const { w, h } = map;
    const sx = (p: number, q: number) => p / 64 + q / 32;
    const sy = (p: number, q: number) => q / 32 - p / 64;
    const pad = 4;
    const xs = [sx(view.x, view.y), sx(view.x + view.w, view.y), sx(view.x, view.y + view.h)];
    xs.push(sx(view.x + view.w, view.y + view.h));
    const ys = [sy(view.x, view.y), sy(view.x + view.w, view.y), sy(view.x, view.y + view.h)];
    ys.push(sy(view.x + view.w, view.y + view.h));
    const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad);
    const x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)) + pad);
    const y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad);
    const y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)) + pad);
    // a view wholly off the map holds no tile: the block already built stays
    if (x1 < x0 || y1 < y0) return;
    const step = x1 - x0 > 110 ? 3 : x1 - x0 > 60 ? 2 : 1;
    const inside =
      block.step === step &&
      x0 >= block.x0 &&
      y0 >= block.y0 &&
      x1 <= block.x1 &&
      y1 <= block.y1 &&
      block.x1 - block.x0 < 2.2 * (x1 - x0 + 1);
    if (inside) return;
    const bx0 = Math.max(0, x0 - 12);
    const by0 = Math.max(0, y0 - 12);
    const bx1 = Math.min(w - 1, x1 + 12);
    const by1 = Math.min(h - 1, y1 + 12);
    this.block = { x0: bx0, y0: by0, x1: bx1, y1: by1, step };
    const cols = Math.ceil((bx1 - bx0) / step) + 1;
    const rows = Math.ceil((by1 - by0) / step) + 1;
    const vertices = new Float32Array(cols * rows * 2);
    const uvs = new Float32Array(cols * rows * 2);
    const tiles = new Int32Array(cols * rows);
    const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = Math.min(w - 1, bx0 + c * step);
        const y = Math.min(h - 1, by0 + r * step);
        const k = r * cols + c;
        const p = tileToWorld(x, y);
        vertices[k * 2] = p.x;
        vertices[k * 2 + 1] = p.y;
        tiles[k] = y * w + x;
      }
    for (let r = 0, o = 0; r < rows - 1; r++)
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        indices[o++] = a;
        indices[o++] = a + 1;
        indices[o++] = a + cols;
        indices[o++] = a + 1;
        indices[o++] = a + cols + 1;
        indices[o++] = a + cols;
      }
    this.meshTiles = tiles;
    this.mesh?.destroy();
    this.mesh = new MeshSimple({ texture: this.swell!, vertices, uvs, indices });
    this.ripples.addChild(this.mesh);
    this.ripples.setChildIndex(this.mask, this.ripples.children.length - 1);
  }

  /** Lays the swells' picture along the wind, held back in the shallows. */
  private moveSwell(alpha: number, wind: WaterWind) {
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.alpha = alpha;
    const uvs = mesh.geometry.uvs;
    const { meshTiles, depth, swellMid: m } = this;
    const { x: tx, y: ty } = wind.tile;
    const w = this.map.w;
    const rows = SWELL_TILES * SWELL_ROWS;
    const across = TILE_GROUND / 1024;
    for (let k = 0; k < meshTiles.length; k++) {
      const i = meshTiles[k];
      const x = (i % w) - m.x;
      const y = Math.floor(i / w) - m.y;
      uvs[k * 2] = (m.across - ty * x + tx * y) * across;
      uvs[k * 2 + 1] = (m.along + tx * x + ty * y + LAG[depth[i]]) / rows;
    }
    mesh.geometry.getBuffer('aUV').update();
  }

  /** How hard the waves reach each sample in this wind: the way it faces, and the water upwind. */
  private shoreEnergy(wind: WaterWind) {
    const bucket = Math.round((Math.atan2(wind.tile.y, wind.tile.x) / (Math.PI * 2)) * 32);
    if (bucket === this.energyFor) return;
    this.energyFor = bucket;
    const { shore, map } = this;
    const { w, h, terrain } = map;
    for (let p = 0; p < shore.n; p++) {
      const facing = shore.nx[p] * wind.tile.x + shore.ny[p] * wind.tile.y;
      if (facing <= 0.05) {
        shore.energy[p] = 0;
        continue;
      }
      let open = 0;
      for (let k = 1; k <= FETCH; k++) {
        const x = Math.round(shore.x[p] - wind.tile.x * k);
        const y = Math.round(shore.y[p] - wind.tile.y * k);
        if (x < 0 || y < 0 || x >= w || y >= h || terrain[y * w + x] !== Terrain.Water) break;
        open++;
      }
      shore.energy[p] = facing * (open / FETCH);
    }
    // where the shore turns out of the wind the waves die away along it
    for (let round = 0; round < 3; round++) {
      const was = shore.energy.slice();
      for (let p = 0; p < shore.n; p++) {
        const a = this.before[p] < 0 ? p : this.before[p];
        const b = shore.next[p] < 0 ? p : shore.next[p];
        shore.energy[p] = (was[a] + 2 * was[p] + was[b]) / 4;
      }
    }
  }

  /**
   * A ribbon of a wave's run between shore samples `a` and `b` into one bucket of `out`: the wet
   * sand (`film` 0) or the film of water (1), their reach in `swash` as drawShore left it. The
   * floats travel in fields, not arguments, so a call boxes none of them.
   */
  private ribbon(out: Bucket[], a: number, b: number, film: number) {
    const { shore, quad: q, ribbonK: k } = this;
    const ka = k[film * 2];
    const kb = k[film * 2 + 1];
    const big = k[4];
    const R = k[5];
    if (ka * big * R < 0.004 && kb * big * R < 0.004) return;
    const bucket = Math.min(BUCKETS - 1, Math.round(0.5 * BUCKETS));
    let x = shore.x[a] + shore.nx[a] * 0;
    let y = shore.y[a] + shore.ny[a] * 0;
    q[0] = (x - y) * 32;
    q[1] = (x + y) * 16 + shore.z[a];
    x = shore.x[b] + shore.nx[b] * 0;
    y = shore.y[b] + shore.ny[b] * 0;
    q[2] = (x - y) * 32;
    q[3] = (x + y) * 16 + shore.z[b];
    x = shore.x[b] + shore.nx[b] * (kb * big * R);
    y = shore.y[b] + shore.ny[b] * (kb * big * R);
    q[4] = (x - y) * 32;
    q[5] = (x + y) * 16 + shore.z[b];
    x = shore.x[a] + shore.nx[a] * (ka * big * R);
    y = shore.y[a] + shore.ny[a] * (ka * big * R);
    q[6] = (x - y) * 32;
    q[7] = (x + y) * 16 + shore.z[a];
    out[bucket].push8(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7]);
  }

  /** The waves breaking on the shores in view, the demo's drawShore at its Swell and Gentle. */
  private drawShore(clock: number, view: View, wind: WaterWind) {
    const { shore, wet, film, foam } = this;
    const s = wind.strength;
    if (s < 0.05 || !shore.n || view.w > SHORE_VIEW) return;
    this.shoreEnergy(wind);
    const lam = 1.3 + 1.1 * s;
    const T = 3.4 + 1.2 * s;
    const ph = clock / T;
    const R0 = 0.06 + 0.2 * s;
    const B0 = 0.16 + 0.22 * s;
    const ua = 0.32;
    const seed = this.map.seed;
    const tox = wind.tile.x;
    const toy = wind.tile.y;
    const q = this.quad;
    for (let a = 0; a < shore.n; a++) {
      const b = shore.next[a];
      if (b < 0) continue;
      const e = shore.energy[a];
      if (e < 0.02) continue;
      const wx = (shore.x[a] - shore.y[a]) * 32;
      const wy = (shore.x[a] + shore.y[a]) * 16;
      if (wx < view.x - 40 || wx > view.x + view.w + 40 || wy < view.y - 40) continue;
      if (wy > view.y + view.h + 40) continue;
      const along = shore.x[a] * -toy + shore.y[a] * tox;
      const way = shore.x[a] * tox + shore.y[a] * toy;
      const psa = way / lam - ph + 0.05 * (2 * landscapeNoise(along * 0.7, clock * 0.09, seed) - 1);
      const way2 = shore.x[b] * tox + shore.y[b] * toy;
      const psb =
        way2 / lam - ph + 0.05 * (2 * landscapeNoise(along * 0.7, clock * 0.09, seed) - 1);
      const R = R0 * e ** 0.6;
      const B = B0 * Math.sqrt(e);
      const fk = smooth(e / 0.22);
      for (let m = Math.floor(psa - 1.3) + 1; m <= Math.floor(psa + ua); m++) {
        const big = 0.8 + 0.4 * hash2(m, a >> 4, 61);
        swashAt(psa - m, ua);
        const a0 = swash[0];
        const a1 = swash[1];
        const aWet = swash[3];
        const aFilm = swash[2];
        swashAt(psb - m, ua);
        const b0 = swash[0];
        const bWet = swash[3];
        const bFilm = swash[2];
        const rk = this.ribbonK;
        rk[0] = aWet;
        rk[1] = bWet;
        rk[2] = aFilm;
        rk[3] = bFilm;
        rk[4] = big;
        rk[5] = R;
        this.ribbon(wet, a, b, 0);
        this.ribbon(film, a, b, 1);
        const lace = smooth((landscapeNoise(along * 2.1 + m * 13.7, m * 5.31, seed) - 0.2) / 0.42);
        const fo = a1 * fk * lace;
        if (fo < 0.05) continue;
        const band = Math.min(BANDS, Math.round(fo * BANDS));
        if (band < 1) continue;
        const offA = a0 >= 0 ? a0 * R * big : a0 * B;
        const offB = b0 >= 0 ? b0 * R * big : b0 * B;
        // round from the tail at `a`: tail at `b`, then the lip at `b` and `a`
        for (let c = 0; c < 4; c++) {
          const at = c === 0 || c === 3 ? a : b;
          const off = (at === a ? offA : offB) + (c < 2 ? -TAIL : LIP);
          const px = shore.x[at] + shore.nx[at] * off;
          const py = shore.y[at] + shore.ny[at] * off;
          q[c * 2] = (px - py) * 32;
          q[c * 2 + 1] = (px + py) * 16 + shore.z[at];
        }
        const from = shore.run[a] + m * 0.37;
        const step = Math.hypot(shore.x[b] - shore.x[a], shore.y[b] - shore.y[a]);
        foam.edge(q, from, from + step, band);
      }
    }
  }

  /** The water's shader cannot be had: its layers are drawn here from the next frame on. */
  drawLayers() {
    this.layered = true;
    this.masked = -1;
  }
  /** An edit moved a shore: it is sampled again on the next frame. */
  shoreMoved() {
    this.masked = -1;
    this.strips.clear();
  }

  /** The still water ripples may show on, out to the painted waterline on its shores. */
  private rebuildMask(tiles: number) {
    this.masked = tiles;
    const { map, mask } = this;
    const { w, h, terrain } = map;
    mask.clear();
    const water = (i: number) => terrain[i] === Terrain.Water;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!water(i) || map.flowDir?.[i] || !this.built(x, y)) continue;
        const poly: number[] = [];
        for (let d = 0; d < 4; d++) {
          const first = this.edges.get(i * 4 + d);
          if (first === undefined) {
            const p = tileToWorld(x + CORNER_X[d], y + CORNER_Y[d]);
            poly.push(p.x, p.y);
          } else
            for (let k = 0; k < EDGE_SAMPLES; k++) {
              const p = tileToWorld(this.shore.x[first + k], this.shore.y[first + k]);
              poly.push(p.x, p.y);
            }
        }
        mask.poly(poly);
      }
    mask.fill(0xffffff);
  }

  /** The river of tile (x, y) is closed by ice down to its middle: nothing runs there to be seen. */
  iced: (x: number, y: number) => boolean = () => false;

  /** One frame: `view` null hides it all. `tiles` counts the built tiles, for the mask. */
  update(
    dt: number,
    clock: number,
    view: View | null,
    rows: () => Rows,
    tiles: number,
    wind: WaterWind = CALM,
    rain = 0,
  ) {
    this.root.visible = view !== null;
    if (!view) return;
    if (tiles !== this.masked) {
      this.depth = depthOf(this.map);
      if (this.layered) this.rebuildShore();
      if (this.layered && this.layers.length) this.rebuildMask(tiles);
      this.masked = tiles;
    }
    this.ripples.visible = this.layered;
    if (this.layered) this.driftLayers(dt, clock, view, wind);
    this.since += dt;
    if (this.since < REFRESH) return;
    this.since = 0;
    this.drawStreaks(clock, view, rows(), wind, rain);
  }

  /** Moves the wind's layers and the ripples. */
  private driftLayers(dt: number, clock: number, view: View, wind: WaterWind) {
    const blown = smooth(wind.strength / 0.2);
    if (this.crests && this.gusts) {
      const s = wind.strength;
      const turn = Math.atan2(-wind.tile.x, wind.tile.y);
      this.crests.rotation = turn;
      this.gusts.rotation = turn;
      // a tile downwind every so many seconds, the crests slower than the swell's crests, the
      // gusts' bands fastest; each keeps its own place as the wind changes
      this.crestAt += dt * (0.08 + 0.14 * s) * TILE_GROUND;
      this.runSwell(view, wind, dt * ((1.3 + 1.1 * s) / (3.4 + 1.2 * s)));
      this.gustAt += dt * (40 + 200 * s) * 0.7;
      this.crests.tilePosition.y = this.crestAt;
      this.gusts.tilePosition.y = this.gustAt;
      this.crests.alpha = blown * (0.5 + 0.3 * s);
      if (this.swell) {
        this.swellMesh(view);
        this.moveSwell(blown * (0.4 + 0.3 * s), wind);
      }
      this.gusts.alpha = blown * (0.05 + 0.06 * s);
    }
    if (this.layers.length) {
      // the wind on the screen: even in a calm the glints drift the one way
      const wx = wind.tile.x - wind.tile.y;
      const wy = wind.tile.x + wind.tile.y;
      const len = Math.hypot(wx, wy) || 1;
      const dirX = wx / len;
      const dirY = wy / len;
      for (let k = 0; k < this.layers.length; k++) {
        const l = this.layers[k];
        const drift = DRIFTS[k];
        const alpha = drift[2];
        const at = this.drifted[k];
        at.x += dt * (drift[0] * dirX - drift[1] * dirY);
        at.y += dt * (drift[0] * dirY + drift[1] * dirX) * 0.5;
        const sx = drift[3];
        l.position.set(view.x, view.y);
        l.setSize(view.w, view.h);
        l.alpha = alpha * (1 - 0.8 * blown);
        l.tileScale.set(sx, 0.5);
        l.tilePosition.set(
          -view.x + at.x,
          -view.y + at.y + 1.5 * Math.sin(clock * 0.45 + alpha * 5),
        );
      }
    }
  }

  private drawStreaks(clock: number, view: View, rows: Rows, wind: WaterWind, rain: number) {
    const { map, strokes: g, fine, broad, falling, wet, film, foam, lists } = this;
    for (let l = 0; l < lists.length; l++) {
      const list = lists[l];
      for (let k = 0; k < list.length; k++) list[k].n = 0;
    }
    g.clear();
    foam.begin();
    this.falls.begin();
    if (this.layered) this.drawShore(clock, view, wind);
    this.drawCaps(clock, view, rows, wind);
    foam.end();
    // the water's shader has rings of its own (water/sky.ts)
    if (this.layered) this.rainRings(clock, view, rain);
    const { w, flowDir } = map;
    const inView = this.inView;
    inView.length = 0;
    for (let y = rows.y0; y <= rows.y1; y++)
      for (let x = rows.x0(y), x1 = rows.x1(y); x <= x1; x++) {
        const side = flowDir?.[y * w + x];
        if (
          side &&
          map.terrain[y * w + x] === Terrain.Water &&
          this.built(x, y) &&
          !this.iced(x, y)
        )
          inView.push(x, y);
      }
    const busy = inView.length / 2 > BUSY_TILES;
    const margin = 24;
    for (let k = 0; k < inView.length; k += 2) {
      const x = inView[k];
      const y = inView[k + 1];
      // tileToWorld(x, y), without the object
      const cx = (x - y) * HALF_W;
      const cy = (x + y) * HALF_H;
      if (
        cx < view.x - margin ||
        cx > view.x + view.w + margin ||
        cy < view.y - margin ||
        cy > view.y + view.h + margin + 60
      )
        continue;
      const i = y * w + x;
      const to = flowDir![i] - 1;
      const from = inflow(map, x, y);
      const z = this.elevation(x, y);
      const wx = x + map.originX;
      const wy = y + map.originY;
      const count = busy ? 2 : 6;
      const t = this.tile;
      t[0] = clock;
      t[1] = z;
      t[2] = x;
      t[3] = y;
      t[4] = wx;
      t[5] = wy;
      t[6] = from;
      t[7] = to;
      if (waterfallAt(map, x, y) || channelsOf(map, 1).course.high[i] > 0.02) {
        this.runStreaks(x, y, clock, busy ? 3 : 7);
        if (to === 1 || to === 2) this.runFall(x, y, clock);
      } else {
        for (let s = 0; s < (busy ? 1 : 2); s++) this.lay(broad, 96 + s * 5, true);
        for (let s = 0; s < count; s++) this.lay(fine, 131 + s * 5, false);
      }
      // (the melt of a glacier comes out of its gate, not up from the ground)
      if (headwaterAt(map, x, y) === Headwater.Spring)
        this.spring(cx, cy + z, clock, hash2(wx, wy, 94));
    }
    this.fill(0, wet);
    this.fill(1, film);
    this.fill(2, broad);
    this.fill(3, fine);
    this.fill(4, falling);
    this.falls.end();
  }

  /**
   * One streak of the river tile in `this.tile` into its alpha bucket of `out`, if it shows: a broad
   * one or a fine one. The tile's floats are fields, so a call boxes none of them.
   */
  private lay(out: Bucket[], seed: number, broad: boolean) {
    const point = this.point;
    const t = this.tile;
    const clock = t[0];
    const z = t[1];
    const x = t[2];
    const y = t[3];
    const wx = t[4];
    const wy = t[5];
    const from = t[6];
    const to = t[7];
    const half = broad ? 0.08 : 0.135;
    const base = broad ? 0.1 : 0.3;
    const len = broad ? 0.28 : 0.14;
    const pace = 0.7 + 0.6 * hash2(wx, wy, seed);
    const r = (clock * FLOW * pace + hash2(wx, wy, seed + 1)) % 1;
    const u = r * (1 - len);
    const fade = Math.sin(r * Math.PI);
    const a = Math.min(BUCKETS - 1, Math.floor((base * fade * BUCKETS) / 0.4));
    if (a < 1) return;
    const across = (hash2(wx, wy, seed + 2) - 0.5) * half * 2;
    channelPoint(from, to, u, point);
    const ax = point[0];
    const ay = point[1];
    channelPoint(from, to, u + len, point);
    const dx = point[0] - ax;
    const dy = point[1] - ay;
    const n = Math.hypot(dx, dy) || 1;
    const px = (-dy / n) * across;
    const py = (dx / n) * across;
    // tileToWorld of each end, without the objects
    const p0 = x + ax + px;
    const p1 = y + ay + py;
    const q0 = x + point[0] + px;
    const q1 = y + point[1] + py;
    out[a].push4(
      (p0 - p1) * HALF_W,
      (p0 + p1) * HALF_H + z,
      (q0 - q1) * HALF_W,
      (q0 + q1) * HALF_H + z,
    );
  }

  /** Writes each bucket of `lists` into pass `pass`'s mesh for that alpha: lines, or quads. */
  private fill(pass: number, lists: Bucket[]) {
    const width = PASSES[pass].width;
    const row = this.parts[pass];
    for (let a = 1; a < lists.length; a++) {
      const b = lists[a];
      const part = row[a];
      const batch = part.batch;
      batch.reset();
      const d = b.data;
      if (width > 0)
        for (let k = 0; k < b.n; k += 4) batch.segment(d[k], d[k + 1], d[k + 2], d[k + 3], width);
      else
        for (let k = 0; k < b.n; k += 8)
          batch.quad(d[k], d[k + 1], d[k + 2], d[k + 3], d[k + 4], d[k + 5], d[k + 6], d[k + 7]);
      part.commit();
    }
  }

  /** White caps out on open water in a hard wind: each forms, drifts downwind and fades. */
  private drawCaps(clock: number, view: View, rows: Rows, wind: WaterWind) {
    const s = wind.strength;
    if (s < CAPS_FROM || view.w > SHORE_VIEW) return;
    const { map, foam, depth, quad: q } = this;
    const { w, terrain } = map;
    const tox = wind.tile.x;
    const toy = wind.tile.y;
    const odds = (s - CAPS_FROM) * 0.55;
    for (let y = rows.y0; y <= rows.y1; y++)
      for (let x = rows.x0(y), x1 = rows.x1(y); x <= x1; x++) {
        const i = y * w + x;
        if (terrain[i] !== Terrain.Water || depth[i] < 2 || map.flowDir?.[i]) continue;
        const wx = x + map.originX;
        const wy = y + map.originY;
        const period = 2.4 + 1.8 * hash2(wx, wy, 73);
        const c = clock / period + hash2(wx, wy, 74);
        const m = Math.floor(c);
        const f = c - m;
        if (f > 0.5 || hash2(wx + m, wy, 75) > odds) continue;
        const a = smooth(f / 0.07) * (1 - smooth((f - 0.1) / 0.4));
        const band = Math.round(a * BANDS * 0.7);
        if (band < 1) continue;
        const along = hash2(wx, wy + m, 76) - 0.5 + 0.05 + 0.22 * f;
        const side = hash2(wx + 1, wy + m, 77) - 0.5;
        const px = x + tox * along - toy * side;
        const py = y + toy * along + tox * side;
        const l = 0.13 + 0.1 * hash2(wx, wy + m, 78) + 0.04 * s;
        const deep = l * 0.8;
        // the crest lies across the wind and leans downwind; round from its back
        for (let c = 0; c < 4; c++) {
          const side = c === 0 || c === 3 ? l : -l;
          const down = c < 2 ? -deep : deep * 0.6;
          const cx = px + toy * side + tox * down;
          const cy = py - tox * side + toy * down;
          q[c * 2] = (cx - cy) * HALF_W;
          q[c * 2 + 1] = (cx + cy) * HALF_H;
        }
        foam.cap(q, hash2(wx, wy + m, 79), band);
      }
  }

  /** Rain on the water: rings that open and fade at places picked afresh for each drop. */
  private rainRings(clock: number, view: View, rain: number) {
    if (rain < 0.05) return;
    const { map, strokes: g } = this;
    const count = Math.min(300, Math.round(7.5e-4 * view.w * view.h * rain));
    const rings = this.rings;
    for (let q = 0; q < rings.length; q++) rings[q].n = 0;
    for (let i = 0; i < count; i++) {
      const period = 0.9 + 0.6 * hash2(i, 3, 501);
      const ph = clock / period + hash2(i, 4, 502);
      const c = Math.floor(ph);
      const u = ph - c;
      const x = view.x + hash2(i, c, 503) * view.w;
      const y = view.y + hash2(i, c, 504) * view.h;
      const tx = x / 64 + y / 32;
      const ty = y / 32 - x / 64;
      if (tx < 0 || ty < 0 || tx > map.w - 1 || ty > map.h - 1) continue;
      if (paintedWater(map, tx, ty) < 0.9) continue;
      const fade = (1 - u) * (1 - u) * (0.6 + 0.4 * hash2(i, c, 505));
      rings[Math.min(3, Math.floor(fade * 4))].push3(x, y, 3.4 * (0.3 + 0.7 * Math.sqrt(u)));
    }
    const style = this.plainStroke;
    for (let q = 0; q < rings.length; q++) {
      const list = rings[q];
      if (!list.n) continue;
      const d = list.data;
      for (let k = 0; k < list.n; k += 3) g.ellipse(d[k], d[k + 1], d[k + 2], d[k + 2] / 2);
      style.color = 0xe4eff3;
      style.width = 0.6;
      style.alpha = 0.1 + 0.11 * q;
      g.stroke(style);
    }
  }

  /** The falling water and its foam, of a fall that faces the view. */
  private runFall(x: number, y: number, clock: number) {
    const { map } = this;
    if (!waterfallAt(map, x, y)) return;
    const i = y * map.w + x;
    let strips = this.strips.get(i);
    if (!strips) this.strips.set(i, (strips = this.stripsOf(x, y)));
    this.falls.run(strips, clock, hash2(x + map.originX, y + map.originY, 103));
  }
  /** Where the fall of tile (x, y) goes over, falls, lands and runs on, in pieces across it. */
  private stripsOf(x: number, y: number): FallPiece[] {
    const { map } = this,
      { course } = channelsOf(map, 1),
      i = y * map.w + x,
      to = map.flowDir![i] - 1,
      dx = DIR_DX[to as Dir],
      dy = DIR_DY[to as Dir],
      n = i + dx + dy * map.w,
      on = (map.flowDir![n] ?? 0) - 1,
      p = [0, 0],
      room = (course.half[i] + course.half[n]) / 2 - 0.035,
      /** The point `side` (0 left, 1 right) across the water `go` tiles past the step, world px. */
      spot = (go: number, side: number, straight: boolean, out: Float32Array, k: number) => {
        const q = (2 * side - 1) * room;
        if (go < 0) coursePoint(course.from[i], to, 1 + go, q, p);
        else {
          coursePoint(to, straight || on < 0 ? to : on, go, q, p);
          p[0] += dx;
          p[1] += dy;
        }
        const ex = x + p[0],
          ey = y + p[1];
        out[k] = (ex - ey) * HALF_W;
        out[k + 1] = (ex + ey) * HALF_H + this.elevation(ex, ey);
      },
      [lip, lands] = FALL_FACE,
      most = SPREAD - 1,
      // in widths of the stream, from the side the strands go to
      over = (go: number) => {
        const shift = plumb(go, dx, dy) / (2 * room);
        return Math.max(0, Math.min(most, dx > 0 ? most - shift : -shift));
      },
      out: FallPiece[] = [],
      strip = (
        from: number,
        till: number,
        foam: boolean,
        shows: readonly number[],
        columns: readonly (readonly [number, number, number])[],
      ) => {
        for (const [left, right, share] of columns)
          shows.forEach((strength, k) => {
            const g0 = from + ((till - from) * k) / shows.length,
              g1 = from + ((till - from) * (k + 1)) / shows.length,
              corners = new Float32Array(8);
            // round from the left at the top: along the water, then across it
            spot(g0, left, !foam, corners, 0);
            spot(g1, left, !foam, corners, 2);
            spot(g1, right, !foam, corners, 4);
            spot(g0, right, !foam, corners, 6);
            out.push({
              corners,
              from: g0,
              to: g1,
              foam,
              strength: strength * share,
              over: over(g0) + left,
              overTo: over(g1) + left,
              wide: right - left,
            });
          });
      };
    // each breadth of it breaks at a height of its own, later in the middle, where the lip is round
    const wx = x + map.originX,
      wy = y + map.originY;
    for (let k = 0; k < 7; k++) {
      const left = k / 7,
        mid = 2 * left + 1 / 7 - 1,
        late = 0.05 * (1 - mid * mid) + 0.07 * (hash2(wx * 7 + k, wy, 1217) - 0.5),
        side = k === 0 || k === 6 ? 0.6 : 1;
      strip(
        lip + late - 0.02,
        lands + 0.03,
        false,
        [0.12, 0.3, 0.55, 0.8, 1, 1, 1, 1, 0.75, 0.5, 0.25],
        [[left, left + 1 / 7, side]],
      );
    }
    strip(lands - 0.06, lands + 0.32, true, [0.4, 0.8, 1, 0.9, 0.7, 0.5, 0.3, 0.15], [[0, 1, 1]]);
    return out;
  }

  /**
   * The streaks of a hill's stream or a fall from tile (x, y): each runs a whole tile's way down the
   * course from its own place on this tile on into the next, over the step between them and round the
   * bend, so nothing begins or ends at an edge (hillStream.ts). A fall that faces the view has water of
   * its own (runFall) and none of these; toward one that falls away they whiten.
   */
  private runStreaks(x: number, y: number, clock: number, count: number) {
    const { map, point, runs } = this,
      { course } = channelsOf(map, 1),
      i = y * map.w + x,
      wx = x + map.originX,
      wy = y + map.originY,
      to = map.flowDir![i] - 1,
      nx = x + DIR_DX[to as Dir],
      ny = y + DIR_DY[to as Dir],
      n = ny * map.w + nx,
      on =
        nx >= 0 && ny >= 0 && nx < map.w && ny < map.h && map.terrain[n] === Terrain.Water
          ? (map.flowDir![n] ?? 0) - 1
          : -1,
      wide = course.half[i],
      then = on < 0 ? wide : course.half[n],
      from = course.from[i],
      // the steps on its way: before this tile, after it, and after the next
      before = from >= 0 && !!waterfallAt(map, x - DIR_DX[from as Dir], y - DIR_DY[from as Dir]),
      after = !!waterfallAt(map, x, y),
      next = on >= 0 && !!waterfallAt(map, nx, ny),
      /** How far a step over side `d` turns what falls over it, `far` tiles past its middle. */
      turned = (d: number, far: number) =>
        d === 1 || d === 2 ? plumb(far, DIR_DX[d as Dir], DIR_DY[d as Dir]) : 0;
    for (let k = 0; k < count; k++) {
      const seed = hash2(wx * 5 + k, wy, 97),
        r = (clock * (0.6 + 0.3 * seed) + seed * 9) % 1,
        s = hash2(wx, wy * 5 + k, 99) + r,
        side = (hash2(wx + k, wy - k, 98) - 0.5) * 2;
      const mid = s + 0.07,
        // the step the streak is at, and how far past its middle
        step =
          mid < 0.62 && before ? from : mid > 1.62 && next ? on : after && mid > 0.62 ? to : -1,
        past = step < 0 ? 0 : step === from && mid < 0.62 ? mid : mid > 1.62 ? mid - 2 : mid - 1,
        away = step === 0 || step === 3;
      if (step >= 0 && past > -0.26 && past < (away ? 0.5 : 0.36)) {
        // over the brink of a step that falls away nothing is seen
        if (!away || past > -0.1) continue;
      }
      const fade = Math.sin(r * Math.PI),
        brink = away && past > -0.45,
        out = brink ? this.falling : this.fine,
        bucket = Math.min(BUCKETS - 1, Math.floor(fade * (brink ? 0.6 : 0.55) * BUCKETS));
      if (bucket < 1) continue;
      for (let e = 0; e < 3; e++) {
        const at = s + e * 0.07,
          room = wide + (then - wide) * Math.min(1, at / 2) - 0.05,
          aside =
            (before ? turned(from, at) : 0) +
            (after ? turned(to, at - 1) : 0) +
            (next ? turned(on, at - 2) : 0),
          q = Math.max(-room, Math.min(room, side * room + aside));
        if (at < 1 || on < 0) coursePoint(at < 1 ? from : to, to, at, q, point);
        else {
          coursePoint(to, on, Math.min(1, at - 1), q, point);
          point[0] += nx - x;
          point[1] += ny - y;
        }
        const ex = x + point[0],
          ey = y + point[1],
          // tileToWorld, without the object
          sx = (ex - ey) * HALF_W,
          sy = (ex + ey) * HALF_H + this.elevation(ex, ey);
        if (e) out[bucket].push4(runs[0], runs[1], sx, sy);
        runs[0] = sx;
        runs[1] = sy;
      }
    }
  }

  private spring(px: number, py: number, clock: number, h: number) {
    const g = this.strokes;
    const t = (clock * 1.2 + h * 5) % 1;
    const ring = this.plainStroke;
    ring.color = 0xcde2e0;
    ring.width = 0.7;
    ring.alpha = 0.45 * (1 - t);
    g.ellipse(px, py, 2 + t * 7, 1 + t * 3.5).stroke(ring);
    const dot = this.plainFill;
    dot.color = FOAM;
    dot.alpha = 0.85;
    g.circle(px, py, 0.9).fill(dot);
  }
}
