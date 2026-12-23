import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import { Biome, climateAtIndex, Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';

/**
 * The shore line of still water (the sea and the lakes), as one smooth function of the map. The
 * painter, the bridges, the banks and the water's own drawing all read it here
 * (`paintedWater`, terrainMaterials.ts; `buildField`, field.ts), so they cannot disagree.
 *
 * The water's tiles, blurred over about a tile, give a line that runs on from tile to tile with no
 * corner; world noise in three sizes moves it, so a coast has coves and points. What the blur and
 * the noise would take from a tile is given back round its middle, so the middle of every tile
 * stays what the tile is, however lone it is, and land tiles that meet at a corner alone are one
 * strip and not two points. A river keeps the channel cut to its tiles (waterPaint.ts); only the
 * last one, at the mouth, opens into the line.
 *
 * The beach has a line of its own on its inland side, made the same way from the sand among the
 * land alone.
 *
 * It is worked out on a grid of SHORE_RES points a tile, a block of the map at a time as it is asked
 * for, and read between the points. Draw time only: the terrain plane is untouched.
 */
export const SHORE_RES = 8;
/** Tiles along a side of a block. */
const BLOCK = 8;
/** Points along a side of a block: its own and one more, to read up to its edge. */
const SIDE = BLOCK * SHORE_RES + 1;
/** How far, in tiles, the tiles are blurred (the Gaussian's sigma, over the tile's own width). */
const BLUR = 0.55;
/** Of a tile's worth of the blurred plane, the tiles it stands for beside a straight shore. */
const TO_TILES = (BLUR * Math.sqrt(2 * Math.PI)) / 2;
/** Tiles the noise moves the line at most, by size: a point or a cove, a bend, a ripple. */
const NOISE = [
  { size: 0.24, frequency: 0.17, seed: 2203 },
  { size: 0.17, frequency: 0.46, seed: 2207 },
  { size: 0.07, frequency: 1.35, seed: 2213 },
] as const;
/** What the noise is multiplied by beside stone and ice, whose edge stands where their steps are. */
const STONE_CALM = 0.35;
/** How sure the middle of a tile is of being what the tile is, in tiles from the line. */
export const MIDDLE = 0.32;
/** The same for the ground where two land tiles meet at a corner between two of water. */
const CORNER = 0.14;
/** The reach of what is given back to a corner: short of the middles round it. */
const CORNER_REACH = 0.7;
/** How far the water keeps from the edge toward land that stands higher: its bank lies there. */
const BANK = 0.3;
/** Tiles over which the painter blends the water into the land. */
export const SHORE_EDGE = 0.07;
/** Tiles over which a river's water turns into the still water it runs into, to either side. */
const MOUTH_REACH = 1.6;
/** Tiles of the coast's own sand from the water (Chebyshev): its inland border is the beach's. */
const BEACH_REACH = 3;
/** Tiles over which the beach gives way to the ground behind it. */
const BEACH_EDGE = 0.12;

/** Tiles inland the distance to the water is worked out: further in it stays that. */
export const INLAND_MAX = 5;
/**
 * The green of an island: tiles from the water where it begins, how far noise moves its border by
 * size (tongues over the sand, tufts, blades), and the strip along the water it always leaves bare.
 */
const GREEN_FROM = 0.66,
  GREEN_NOISE = [
    { size: 0.62, frequency: 0.83, seed: 2221 },
    { size: 0.3, frequency: 2.3, seed: 2227 },
    { size: 0.11, frequency: 8.5, seed: 2237 },
  ] as const,
  BARE_STRIP = 0.3,
  GREEN_EDGE = 0.1;
/** What `turf` is where there is none near. */
export const NO_GREEN = -9;
/** How high the turf stands over the sand (world pixels) where the bank is low, and what it rises by. */
const BANK_LOW = 4.5,
  BANK_RISE = 6;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = smooth(x - ix),
    v = smooth(y - iy),
    a = hash2(ix, iy, seed),
    b = hash2(ix + 1, iy, seed),
    c = hash2(ix, iy + 1, seed),
    d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** The three sizes together at a world point, tiles, turned off the tiles' axes. */
function coastNoise(wx: number, wy: number, salt: number) {
  const a = wx * 0.857 + wy * 0.515,
    b = wy * 0.857 - wx * 0.515;
  let sum = 0;
  for (const n of NOISE)
    sum += n.size * (noise(a * n.frequency, b * n.frequency, n.seed + salt) * 2 - 1);
  return sum;
}

/** The error function (Abramowitz and Stegun 7.1.26). */
function erf(x: number) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x)),
    y =
      1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-x * x);
  return x < 0 ? -y : y;
}
/** Tiles to either side the blur reads. */
const TAPS = 2;
/**
 * The weights of the tiles from -TAPS to TAPS round the nearest one, for a point `off` tiles from
 * that tile's middle.
 */
function weights(off: number, out: Float64Array, at: number) {
  let sum = 0;
  const s = BLUR * Math.SQRT2;
  for (let k = -TAPS; k <= TAPS; k++) {
    const d = off - k,
      w = erf((d + 0.5) / s) - erf((d - 0.5) / s);
    out[at + k + TAPS] = w;
    sum += w;
  }
  for (let k = 0; k <= 2 * TAPS; k++) out[at + k] /= sum;
}
const STRIDE = 2 * TAPS + 1;
/** For each point of a tile, the weights of the tiles round it. */
const PHASES = new Float64Array(SHORE_RES * STRIDE);
for (let p = 0; p < SHORE_RES; p++) weights((p + 0.5) / SHORE_RES - 0.5, PHASES, p * STRIDE);
const CENTRE = new Float64Array(STRIDE);
weights(0, CENTRE, 0);

/** The tiles round the one a block is working on, and their blur at each of its points. */
const plane = (n: number) => ({
  water: new Float64Array(n),
  land: new Float64Array(n),
  sand: new Float64Array(n),
});
const ROUND = plane(STRIDE * STRIDE),
  SPREAD = plane(SHORE_RES * SHORE_RES);
const ROWS = new Float64Array(STRIDE);
/** The blur of a tile and those round it, `from`, at the first `cols` by `rows` points of it. */
function spread(from: Float64Array, to: Float64Array, cols: number, rows: number) {
  for (let i = 0; i < cols; i++) {
    for (let b = 0; b < STRIDE; b++) {
      let sum = 0;
      for (let a = 0; a < STRIDE; a++) sum += PHASES[i * STRIDE + a] * from[b * STRIDE + a];
      ROWS[b] = sum;
    }
    for (let j = 0; j < rows; j++) {
      let sum = 0;
      for (let b = 0; b < STRIDE; b++) sum += PHASES[j * STRIDE + b] * ROWS[b];
      to[j * SHORE_RES + i] = sum;
    }
  }
}

/** What is given back round a middle, `d` tiles off along one axis: 1 on it, 0 from a tile on. */
const give = (d: number) => (d >= 1 || d <= -1 ? 0 : (1 - d * d) ** 2);

/** What a tile is to the shore. */
const LAND = 0,
  STILL = 1,
  /** a river's tile beside still water: it opens into it */
  MOUTH = 2,
  RIVER = 3;

/** A block's points: the shore line, the beach's line and the rivers' share (null: none near). */
interface Block {
  /** null: the block is all `side` */
  line: Float32Array | null;
  side: number;
  beach: Float32Array | null;
  river: Float32Array | null;
}

export class Shore {
  /** LAND, STILL, MOUTH or RIVER, by tile */
  readonly kind: Uint8Array;
  /** 1 on still water of a lake, 2 on that of the sea, 0 elsewhere */
  readonly body: Uint8Array;
  /** 1 on a lake's own sand, 2 on the sea's, 0 elsewhere */
  readonly sand: Uint8Array;
  /** tiles from the middle of each land tile to that of the nearest water, up to INLAND_MAX */
  readonly inland: Float32Array;
  /** 1 on the land of the sea's own climate: an island's, sand and all */
  readonly isle: Uint8Array;
  /** the same, and 1 on water */
  private readonly isleOrWater: Uint8Array;
  /** 0 on land that ends on a beach without turf: desert, stone and ice; 1 elsewhere */
  private readonly turfy: Uint8Array;
  /** 1 on still water beside higher land */
  private readonly banked: Uint8Array;
  /** 1 within a tile of stone or ice */
  private readonly stony: Uint8Array;
  /** what each tile gives back to its middle, for the shore and the beach; NaN: not asked yet */
  private readonly own: Float32Array;
  private readonly ownBeach: Float32Array;
  private readonly blocks: (Block | undefined)[];
  private readonly across: number;
  readonly any: boolean;
  /** the terrain it was made of */
  private readonly seen: Uint8Array;

  constructor(private readonly map: LandscapeMap) {
    this.seen = map.terrain.slice();
    const { w, h, terrain, flowDir } = map,
      n = w * h;
    this.kind = new Uint8Array(n);
    this.body = new Uint8Array(n);
    this.sand = new Uint8Array(n);
    this.inland = new Float32Array(n);
    this.isle = new Uint8Array(n);
    this.isleOrWater = new Uint8Array(n);
    this.turfy = new Uint8Array(n);
    this.banked = new Uint8Array(n);
    this.stony = new Uint8Array(n);
    this.own = new Float32Array(n).fill(NaN);
    this.ownBeach = new Float32Array(n).fill(NaN);
    this.across = Math.ceil(w / BLOCK);
    this.blocks = new Array(this.across * Math.ceil(h / BLOCK));
    let any = false;
    for (let i = 0; i < n; i++)
      if (terrain[i] === Terrain.Water) {
        this.kind[i] = flowDir?.[i] ? RIVER : STILL;
        any ||= !flowDir?.[i];
      }
    this.any = any;
    if (!any) return;
    this.fillBodies();
    this.fillInland();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x,
          t = terrain[i];
        if (t === Terrain.Rock || t === Terrain.Mountain || t === Terrain.Ice)
          this.round(x, y, 1, (k) => (this.stony[k] = 1));
        if (this.kind[i] === RIVER)
          this.sides(x, y, (k) => {
            if (this.kind[k] === STILL) this.kind[i] = MOUTH;
          });
        if (this.kind[i] !== STILL && this.kind[i] !== MOUTH) continue;
        const level = levelAt(map, x, y);
        this.round(x, y, 1, (k, nx, ny) => {
          if (this.kind[k] === LAND && levelAt(map, nx, ny) > level) this.banked[i] = 1;
        });
        if (this.kind[i] !== STILL) continue;
        // the sand of the water's own shore; a desert is sand everywhere and has no beach
        this.round(x, y, BEACH_REACH, (k) => {
          if (terrain[k] === Terrain.Sand && map.biome[k] !== Biome.Desert)
            this.sand[k] = Math.max(this.sand[k], this.body[i]);
        });
      }
  }

  /** `inland` and `isle`: two sweeps over the map, each tile from those beside it. */
  private fillInland() {
    const { map, inland, isle } = this,
      { w, h, terrain } = map;
    for (let i = 0; i < w * h; i++) {
      const land = terrain[i] !== Terrain.Water;
      inland[i] = land ? INLAND_MAX : 0;
      const climate = climateAtIndex(map, i),
        t = terrain[i];
      isle[i] = land && climate === Biome.Ocean ? 1 : 0;
      this.isleOrWater[i] = land ? isle[i] : 1;
      const green = t === Terrain.Grass || t === Terrain.Forest || t === Terrain.Hill;
      this.turfy[i] = !land || t === Terrain.Sand || (green && climate !== Biome.Desert) ? 1 : 0;
    }
    const from = (i: number, x: number, y: number, step: number) => {
      if (x >= 0 && y >= 0 && x < w && y < h)
        inland[i] = Math.min(inland[i], inland[y * w + x] + step);
    };
    for (const back of [1, -1])
      for (let k = 0; k < w * h; k++) {
        const i = back > 0 ? k : w * h - 1 - k,
          x = i % w,
          y = Math.floor(i / w);
        from(i, x - back, y, 1);
        from(i, x, y - back, 1);
        from(i, x - back, y - back, Math.SQRT2);
        from(i, x + back, y - back, Math.SQRT2);
      }
  }

  /** Whether an edit of tile (x, y) can have moved a shore: its terrain is another, or it is one. */
  moved(x: number, y: number) {
    const i = this.index(x, y);
    if (this.map.terrain[i] !== this.seen[i]) return true;
    return this.any && this.nearest(x, y, isStill) >= 0;
  }

  /** Each body of still water is the sea if the generator made any of it ocean, else a lake. */
  private fillBodies() {
    const { w, h, biome } = this.map,
      { kind, body } = this,
      list: number[] = [];
    for (let s = 0; s < w * h; s++) {
      if (kind[s] !== STILL || body[s]) continue;
      list.length = 0;
      list.push(s);
      body[s] = 1;
      let sea = false;
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        sea ||= biome[i] === Biome.Ocean;
        this.sides(i % w, Math.floor(i / w), (n) => {
          if (kind[n] !== STILL || body[n]) return;
          body[n] = 1;
          list.push(n);
        });
      }
      if (sea) for (const i of list) body[i] = 2;
    }
  }

  private round(x: number, y: number, r: number, f: (k: number, x: number, y: number) => void) {
    const { w, h } = this.map;
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++)
      for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) f(v * w + u, u, v);
  }
  private sides(x: number, y: number, f: (k: number) => void) {
    const { w, h } = this.map;
    if (x > 0) f(y * w + x - 1);
    if (y > 0) f(y * w + x - w);
    if (x < w - 1) f(y * w + x + 1);
    if (y < h - 1) f(y * w + x + w);
  }
  private index(x: number, y: number) {
    const { w, h } = this.map;
    return (y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x);
  }

  /** The noise at map point (x, y), less beside stone; `salt` 0 for the shore, 50 for the beach. */
  private wander(x: number, y: number, salt: number) {
    const { map, stony } = this,
      ix = Math.floor(x),
      iy = Math.floor(y),
      u = x - ix,
      v = y - iy,
      s =
        (stony[this.index(ix, iy)] * (1 - u) + stony[this.index(ix + 1, iy)] * u) * (1 - v) +
        (stony[this.index(ix, iy + 1)] * (1 - u) + stony[this.index(ix + 1, iy + 1)] * u) * v;
    return coastNoise(x + map.originX, y + map.originY, salt) * (1 - (1 - STONE_CALM) * s);
  }

  /** The blurred water at the middle of tile (tx, ty): -1 land to 1 water. */
  private blurred(tx: number, ty: number) {
    let sum = 0;
    for (let b = -TAPS; b <= TAPS; b++)
      for (let a = -TAPS; a <= TAPS; a++) {
        const k = this.kind[this.index(tx + a, ty + b)];
        sum += CENTRE[a + TAPS] * CENTRE[b + TAPS] * (k === STILL || k === MOUTH ? 1 : -1);
      }
    return sum;
  }
  /** The sand's share of the land round the middle of a tile, -1 to 1; 0 where there is no land. */
  private blurredSand(tx: number, ty: number) {
    let sum = 0,
      land = 0;
    for (let b = -TAPS; b <= TAPS; b++)
      for (let a = -TAPS; a <= TAPS; a++) {
        const i = this.index(tx + a, ty + b);
        if (this.kind[i] !== LAND) continue;
        const k = CENTRE[a + TAPS] * CENTRE[b + TAPS];
        land += k;
        sum += this.sand[i] ? k : -k;
      }
    return land > 1e-6 ? sum / land : 0;
  }

  /** What tile (x, y) needs given back so that its middle is what it is: positive for water. */
  private owed(x: number, y: number) {
    const i = this.index(x, y),
      k = this.kind[i];
    if (k === RIVER) return 0;
    const known = this.own[i];
    if (!Number.isNaN(known)) return known;
    const { w, h } = this.map,
      tx = Math.max(0, Math.min(w - 1, x)),
      ty = Math.max(0, Math.min(h - 1, y)),
      f = this.blurred(tx, ty) * TO_TILES + this.wander(tx, ty, 0),
      s = k === LAND ? -1 : 1;
    return (this.own[i] = s * Math.max(0, MIDDLE - s * f));
  }
  private owedBeach(x: number, y: number) {
    const i = this.index(x, y);
    if (this.kind[i] !== LAND) return 0;
    const known = this.ownBeach[i];
    if (!Number.isNaN(known)) return known;
    const { w, h } = this.map,
      tx = Math.max(0, Math.min(w - 1, x)),
      ty = Math.max(0, Math.min(h - 1, y)),
      f = this.blurredSand(tx, ty) * TO_TILES + this.wander(tx, ty, 50),
      s = this.sand[i] ? 1 : -1;
    return (this.ownBeach[i] = s * Math.max(0, MIDDLE - s * f));
  }

  /** The block at (bx, by), worked out on its first reading. */
  private block(bx: number, by: number): Block {
    const at = by * this.across + bx,
      known = this.blocks[at];
    if (known) return known;
    const x0 = bx * BLOCK,
      y0 = by * BLOCK;
    // what the tiles the block can read hold: nothing but land, or water, needs no points
    let water = 0,
      land = 0,
      sand = 0,
      rivers = 0;
    const m = TAPS + 1;
    for (let y = y0 - m; y <= y0 + BLOCK + m; y++)
      for (let x = x0 - m; x <= x0 + BLOCK + m; x++) {
        const i = this.index(x, y),
          k = this.kind[i];
        if (k === STILL || k === MOUTH) water++;
        else land++;
        if (k === RIVER || k === MOUTH) rivers++;
        if (this.sand[i]) sand++;
      }
    const made: Block = {
      line: water && land ? new Float32Array(SIDE * SIDE) : null,
      side: water ? 1 : -1,
      beach: sand ? new Float32Array(SIDE * SIDE) : null,
      river: rivers && water ? new Float32Array(SIDE * SIDE) : null,
    };
    this.blocks[at] = made;
    const { line, beach, river } = made;
    if (!line && !beach && !river) return made;
    // tile by tile: the tiles round it are read once, then blurred along x and along y. The last
    // row and column of points are the next tiles' first ones.
    for (let ty = y0; ty <= y0 + BLOCK; ty++)
      for (let tx = x0; tx <= x0 + BLOCK; tx++) {
        const cols = tx === x0 + BLOCK ? 1 : SHORE_RES,
          rows = ty === y0 + BLOCK ? 1 : SHORE_RES;
        let wet = 0;
        for (let b = 0; b < STRIDE; b++)
          for (let a = 0; a < STRIDE; a++) {
            const i = this.index(tx + a - TAPS, ty + b - TAPS),
              k = this.kind[i],
              still = k === STILL || k === MOUTH;
            if (still) wet++;
            ROUND.water[b * STRIDE + a] = still ? 1 : -1;
            ROUND.land[b * STRIDE + a] = k === LAND ? 1 : 0;
            ROUND.sand[b * STRIDE + a] = k !== LAND ? 0 : this.sand[i] ? 1 : -1;
          }
        // nothing but land or water within reach: the noise has nothing to move
        const even = wet === 0 || wet === STRIDE * STRIDE;
        if (line && !even) spread(ROUND.water, SPREAD.water, cols, rows);
        if (beach) {
          spread(ROUND.land, SPREAD.land, cols, rows);
          spread(ROUND.sand, SPREAD.sand, cols, rows);
        }
        for (let j = 0; j < rows; j++)
          for (let i = 0; i < cols; i++) {
            const k = ((ty - y0) * SHORE_RES + j) * SIDE + (tx - x0) * SHORE_RES + i,
              x = tx - 0.5 + (i + 0.5) / SHORE_RES,
              y = ty - 0.5 + (j + 0.5) / SHORE_RES,
              p = j * SHORE_RES + i;
            if (line) line[k] = even ? (wet ? 1 : -1) : this.lineAt(tx, ty, SPREAD.water[p], x, y);
            if (beach)
              beach[k] =
                SPREAD.land[p] > 1e-6
                  ? this.beachAt(SPREAD.sand[p] / SPREAD.land[p], x, y)
                  : this.beachAt(0, x, y);
            if (river) river[k] = this.riversAt(tx, ty, x, y);
          }
      }
    return made;
  }

  /** The line at a point of tile (tx, ty) where the blurred water is `b`. */
  private lineAt(tx: number, ty: number, b: number, x: number, y: number) {
    if (b > 0.9999 || b < -0.9999) return b;
    let f = b * TO_TILES + this.wander(x, y, 0);
    const ix = Math.floor(x),
      iy = Math.floor(y);
    for (let v = iy; v <= iy + 1; v++)
      for (let u = ix; u <= ix + 1; u++) {
        const o = this.owed(u, v);
        if (o) f += o * give(x - u) * give(y - v);
      }
    f = this.joined(f, x, y, ix, iy);
    if (this.banked[this.index(tx, ty)]) f = Math.min(f, this.offBank(tx, ty, x, y) - BANK);
    return f;
  }
  /** `f` where the four middles round the point are two of land and two of water, corner to corner. */
  private joined(f: number, x: number, y: number, ix: number, iy: number) {
    const a = this.kind[this.index(ix, iy)],
      b = this.kind[this.index(ix + 1, iy)],
      c = this.kind[this.index(ix, iy + 1)],
      d = this.kind[this.index(ix + 1, iy + 1)],
      first = a === LAND && d === LAND && b === STILL && c === STILL,
      second = b === LAND && c === LAND && a === STILL && d === STILL;
    if (!first && !second) return f;
    const r = ((x - ix - 0.5) ** 2 + (y - iy - 0.5) ** 2) / CORNER_REACH ** 2;
    if (r >= 1) return f;
    const s = (1 - r) ** 2;
    return f + (Math.min(f, -CORNER) - f) * Math.min(1, 1.6 * s);
  }
  /** How far the point of water tile (tx, ty) is from the nearest land about it that stands higher. */
  private offBank(tx: number, ty: number, x: number, y: number) {
    const { map } = this,
      level = levelAt(map, tx, ty);
    let near = 9;
    this.round(tx, ty, 1, (k, nx, ny) => {
      if (this.kind[k] !== LAND || levelAt(map, nx, ny) <= level) return;
      const dx = Math.max(0, Math.abs(x - nx) - 0.5),
        dy = Math.max(0, Math.abs(y - ny) - 0.5);
      near = Math.min(near, Math.hypot(dx, dy));
    });
    return near;
  }

  /** The beach's line at a point where the sand is `b` of the land round it, -1 to 1. */
  private beachAt(b: number, x: number, y: number) {
    let f = b * TO_TILES + this.wander(x, y, 50);
    const ix = Math.floor(x),
      iy = Math.floor(y);
    for (let v = iy; v <= iy + 1; v++)
      for (let u = ix; u <= ix + 1; u++) {
        const o = this.owedBeach(u, v);
        if (o) f += o * give(x - u) * give(y - v);
      }
    return f;
  }

  /** The rivers' share of the water within MOUTH_REACH of a point of tile (tx, ty). */
  private riversAt(tx: number, ty: number, x: number, y: number) {
    let river = 0,
      all = 0;
    for (let v = ty - TAPS; v <= ty + TAPS; v++)
      for (let u = tx - TAPS; u <= tx + TAPS; u++) {
        const k = this.kind[this.index(u, v)];
        if (k === LAND) continue;
        const w =
          Math.max(0, MOUTH_REACH - Math.abs(u - x)) * Math.max(0, MOUTH_REACH - Math.abs(v - y));
        all += w;
        if (k !== STILL) river += w;
      }
    return all > 1e-6 ? river / all : 0;
  }

  private read(points: 'line' | 'beach' | 'river', x: number, y: number, none: number) {
    const { w, h } = this.map,
      gx = Math.max(0, Math.min(w * SHORE_RES - 1.001, (x + 0.5) * SHORE_RES - 0.5)),
      gy = Math.max(0, Math.min(h * SHORE_RES - 1.001, (y + 0.5) * SHORE_RES - 0.5)),
      ix = Math.floor(gx),
      iy = Math.floor(gy),
      bx = Math.floor(ix / (BLOCK * SHORE_RES)),
      by = Math.floor(iy / (BLOCK * SHORE_RES)),
      b = this.block(bx, by),
      p = b[points];
    if (!p) return points === 'line' ? b.side : none;
    const u = gx - ix,
      v = gy - iy,
      k = (iy - by * BLOCK * SHORE_RES) * SIDE + ix - bx * BLOCK * SHORE_RES;
    return (
      (p[k] * (1 - u) + p[k + 1] * u) * (1 - v) + (p[k + SIDE] * (1 - u) + p[k + SIDE + 1] * u) * v
    );
  }

  /**
   * The still water's side of map point (x, y): positive in it, negative off it, 0 on its shore
   * line, and near the line about the distance from it in tiles.
   */
  line(x: number, y: number) {
    return this.any ? this.read('line', x, y, -1) : -1;
  }
  /** The share of still water painted at (x, y), 0 to 1, with the line `sink` tiles further out. */
  share(x: number, y: number, sink = 0) {
    return this.any ? smooth((this.line(x, y) - sink) / SHORE_EDGE + 0.5) : 0;
  }
  /**
   * The share of the beach in the land at (x, y), 0 to 1, its border moved `fray` tiles; 0 where no
   * sand of a shore is near.
   */
  beach(x: number, y: number, fray = 0) {
    return this.any ? smooth((this.read('beach', x, y, -9) + fray) / BEACH_EDGE + 0.5) : 0;
  }
  /** About how many tiles (x, y) lies inland of the water, 0 at a shore, smooth from tile to tile. */
  inlandAt(x: number, y: number) {
    return Math.max(0, this.spline(this.inland, x, y) - 0.5);
  }
  /**
   * How far (x, y) lies inside the green of an island, in tiles: below 0 on its sand, far below off
   * the islands. The green covers the island's inside, comes over the sand in tongues and leaves a
   * bare strip along the water. Beside ground that is no island's it draws back in a line of its own.
   */
  private isleGreen(x: number, y: number) {
    let tile = this.index(Math.round(x), Math.round(y));
    if (this.kind[tile] !== LAND) tile = this.nearest(x, y, isLand);
    if (tile < 0) return NO_GREEN;
    const near = this.spline(this.isleOrWater, x, y);
    if (near < 0.3) return NO_GREEN;
    const bare = -this.line(x, y) - BARE_STRIP;
    if (bare < -0.4) return NO_GREEN;
    const wx = x + this.map.originX,
      wy = y + this.map.originY;
    let broad = this.inlandAt(x, y) - GREEN_FROM,
      fine = 0;
    for (const n of GREEN_NOISE) {
      const d = n.size * (noise(wx * n.frequency, wy * n.frequency, n.seed) * 2 - 1);
      if (n === GREEN_NOISE[0]) broad += d;
      else fine += d;
    }
    // the small waves move the border: they make no spots of green out on the sand, nor cross the strip
    const most = Math.min(broad, bare, (near - 0.62) * 1.6);
    return Math.min(bare + 0.04, most + fine * smooth((most + 0.32) / 0.3) * 0.7);
  }
  /**
   * How far (x, y) lies inside the turf that ends on a beach, in tiles: an island's green, and the
   * meadow or the wood behind any beach. Below 0 on the sand. The painter draws it as a low bank
   * (beachPaint.ts); NO_GREEN where the ground behind the sand has no turf.
   */
  turf(x: number, y: number) {
    if (!this.any) return NO_GREEN;
    const isle = this.isleGreen(x, y),
      sand = this.read('beach', x, y, -9);
    if (sand < -1.6) return Math.max(isle, NO_GREEN);
    const wx = x + this.map.originX,
      wy = y + this.map.originY,
      fray =
        (noise(wx * 1.1, wy * 1.1, 2239) - 0.5) * 0.44 +
        (noise(wx * 3.1, wy * 3.1, 2243) - 0.5) * 0.26 +
        (noise(wx * 9, wy * 9, 2251) - 0.5) * 0.12;
    return Math.max(
      isle,
      Math.min(-sand, -this.line(x, y) - 0.12, (this.spline(this.turfy, x, y) - 0.62) * 1.7) + fray,
    );
  }
  /** The share of ground that ends on a beach in turf at (x, y), 0 to 1, soft over a tile. */
  turfShare(x: number, y: number) {
    return smooth((this.spline(this.turfy, x, y) - 0.4) / 0.25);
  }
  /** The land behind the beach nearest to (x, y), as a tile, or -1: sand alone is near. */
  behind(x: number, y: number) {
    return this.nearest(x, y, (k, i) => k === LAND && !this.sand[i]);
  }
  /** The share of green on an island's sand at (x, y), 0 to 1. */
  green(x: number, y: number) {
    return this.any ? smooth(this.isleGreen(x, y) / GREEN_EDGE + 0.5) : 0;
  }
  /**
   * How high the turf stands over the sand before it at (x, y), in world pixels: on an island all
   * over, behind a beach only near its edge. A drawing alone: the ground is level.
   */
  bankAt(x: number, y: number, turf = this.turf(x, y)) {
    if (turf < -0.4) return 0;
    const wx = x + this.map.originX,
      wy = y + this.map.originY,
      high = BANK_LOW + BANK_RISE * smooth(noise(wx * 0.47, wy * 0.47, 2267) * 1.6 - 0.3),
      isle = this.isle[this.index(Math.round(x), Math.round(y))];
    return isle ? high : high * 0.85 * (1 - smooth((turf - 0.35) / 1.1));
  }
  /** `plane` at (x, y), smooth from tile to tile: a quadratic spline over the nine tiles round it. */
  private spline(plane: Uint8Array | Float32Array, x: number, y: number) {
    const tx = Math.round(x),
      ty = Math.round(y),
      u = x - tx,
      v = y - ty;
    let sum = 0;
    for (let b = -1; b <= 1; b++) {
      const wy = b ? 0.5 * (0.5 + b * v) ** 2 : 0.75 - v * v;
      for (let a = -1; a <= 1; a++)
        sum +=
          wy * (a ? 0.5 * (0.5 + a * u) ** 2 : 0.75 - u * u) * plane[this.index(tx + a, ty + b)];
    }
    return sum;
  }
  /** The beach's own line at (x, y): tiles inside it, below 0 inland of it, -9 where none is near. */
  beachLine(x: number, y: number) {
    return this.any ? this.read('beach', x, y, -9) : -9;
  }
  /** How much of the water round (x, y) is a river's, 0 to 1, over about a tile. */
  river(x: number, y: number) {
    return this.any ? this.read('river', x, y, 0) : 0;
  }

  /** The tile nearest to (x, y) among the nine round it that `wants` takes, or -1. */
  nearest(x: number, y: number, wants: (kind: number, tile: number) => boolean) {
    const { w, h } = this.map,
      cx = Math.round(x),
      cy = Math.round(y);
    let best = -1,
      near = Infinity;
    for (let v = Math.max(0, cy - 1); v <= Math.min(h - 1, cy + 1); v++)
      for (let u = Math.max(0, cx - 1); u <= Math.min(w - 1, cx + 1); u++) {
        const d = (u - x) ** 2 + (v - y) ** 2;
        if (d >= near || !wants(this.kind[v * w + u], v * w + u)) continue;
        near = d;
        best = v * w + u;
      }
    return best;
  }
}
/** The kinds `Shore.nearest` is asked for. */
export const isStill = (kind: number) => kind === STILL;
export const isLand = (kind: number) => kind === LAND;

const shores = new WeakMap<Uint8Array, Shore>();
let lastTerrain: Uint8Array | null = null,
  lastShore: Shore | null = null;
/** The shores of `map`, kept with its terrain plane until `forgetShore`. */
export function shoreOf(map: LandscapeMap): Shore {
  if (map.terrain === lastTerrain && lastShore) return lastShore;
  let shore = shores.get(map.terrain);
  if (!shore) shores.set(map.terrain, (shore = new Shore(map)));
  lastTerrain = map.terrain;
  lastShore = shore;
  return shore;
}
/**
 * Tile (x, y) of the terrain plane was edited in place. Where that can move a shore, the shores are
 * worked out again when they are next asked for, and the answer is true.
 */
export function editedShore(map: LandscapeMap, x: number, y: number): boolean {
  const known = shores.get(map.terrain);
  if (!known?.moved(x, y)) return false;
  shores.delete(map.terrain);
  if (map.terrain === lastTerrain) lastTerrain = lastShore = null;
  return true;
}
