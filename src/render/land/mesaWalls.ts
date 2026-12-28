/**
 * The cliffs of the red country as they are seen. Every step of the mesa ends in one line, lobed as the
 * ground is (`insideOf`, mesaCliff.ts), and all there is hangs on that line: painted rock
 * (`public/assets/land_mesawall.png`, tools/mesa-walls.mjs), each piece of it straightened to a level
 * rim, is let down from it column by column, so that the pieces bend with the bays and noses and their
 * pale bands run on from one to the next. One ledge lies over all of them, lit along its edge, with its
 * shade below; where the line turns away from the camera the ledge thins to a lip and throws its shadow on
 * the lower ground. Clefts open between some, and rubble lies at the foot.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more, and building there paints the chunk anew. The wall of mesaCliff.ts stays behind them, and
 * shows where something is built at the step.
 *
 * Everything is a function of the seed, the position and the levels a few tiles round.
 */
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';
import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { borderAt, buttressAt, insideOf } from '../mesaCliff';
import { redShare } from '../mesaRock';
import { bendsOf, reliefHeight, wornShare, type TerrainRelief } from '../terrainRelief';

/** A painted picture and where each piece is in it, as an atlas has it. */
export interface PieceSheet {
  data: Uint8ClampedArray;
  width: number;
  /** texels to a world pixel */
  resolution: number;
  frames: Readonly<
    Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>
  >;
}

/** The buttresses by the way they look: to the lower left, to the front, to the lower right. */
export const BUTTRESSES = {
  lit: [
    ...['l_a', 'l_b', 'l_e', 'l_f', 'l_c', 'l_h', 'l_g', 'l_d'],
    ...['l_wide_a', 'l_wide_c', 'l_wide_b'],
  ],
  front: ['f_a', 'f_e', 'f_c', 'l_h', 's_h', 'l_d', 's_wide_a', 'l_wide_b'],
  shaded: [
    ...['s_d', 's_c', 's_f', 'f_e', 's_b', 's_g', 's_e', 's_h'],
    ...['s_wide_a', 's_wide_c', 's_wide_b'],
  ],
};
const BOULDERS = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'],
  PEBBLES = ['stone_a', 'stone_b', 'stone_c'];

/** World px from the rim to the foot of a buttress of size 1. */
const TALL = 39;
/** World px the foot of a wall reaches below the foot of the step, for it leans out and spreads. */
const leanOf = (rise: number) => 7.5 * Math.min(1, rise / 24);
/** Steps the line of a rim is worked out in across a tile, and columns of it to a world px. */
const GRID = 20,
  /** steps of it to a block that is passed over if no rim can run through */
  COARSE = 4,
  FINE = 4;

/** The rim's own ledge: world px of the lit edge over the line, of its face, and of the shade under it. */
const EDGE = 1.1,
  FACE = 3.1,
  SHADE = 4.2,
  /** the lip of a rim that turns away */
  LIP = 1.6;
type RGB = readonly [number, number, number];
const EDGE_LIT: RGB = [255, 206, 154],
  FACE_LIT: RGB = [222, 132, 84],
  FACE_DARK: RGB = [168, 86, 58],
  INK: RGB = [66, 28, 24],
  CRACK: RGB = [122, 58, 38];

/** One piece in the picture. */
interface Item {
  depth: number;
  order: number;
  id: string;
  /** world px of the anchor on the picture, and the size across and down */
  X: number;
  Y: number;
  wide: number;
  tall: number;
  /** height of the ground its foot stands on, and of the rim, world px */
  lo: number;
  hi: number;
  /** the columns of the rim it hangs from, from `first` on; none: it lies on the ground as it is */
  rim?: readonly number[];
  first?: number;
  /** how deep the clefts to its left and right are, 0 to 1, and how much the one on its left stands before it */
  left?: number;
  right?: number;
  under?: number;
  /** it is the plain face behind the others: only right under its rim, and darker */
  face?: boolean;
  /** how much of it is sunk in the ground */
  sunk?: number;
  /** nothing stands before it and it is this chunk's: where it covers, the ground need not be asked */
  sure?: boolean;
}
/** The rims' lines by columns of the picture, `FINE` to a world px: for each what lies there. */
class Rims {
  private readonly heads = new Map<number, number>();
  /**
   * Next in the column, Y in world px, the way it faces (nx + ny), its light (ny - nx), height, lower
   * ground, depth, strength, how much taller a column of a line is than the line is thick, whether the
   * step is a wall (1) or a single low one (0), how much of the step's height is left there, which
   * buttress it is, and how far from the cleft beside that one, tiles.
   */
  readonly at: number[] = [];
  static readonly PER = 13;
  add(c: number, ...of: Line) {
    this.at.push(this.heads.get(c) ?? -1, ...of);
    this.heads.set(c, this.at.length - Rims.PER);
  }
  columns() {
    return this.heads;
  }
}
/** What `Rims` keeps of one column of a line. */
type Line = [
  ...[number, number, number, number, number, number],
  ...[number, number, number, number, number, number],
];
interface Crack {
  X: number;
  Y: number;
  hi: number;
  depth: number;
  /** the way in on the map, and its length in tiles */
  nx: number;
  ny: number;
  long: number;
  seed: number;
}
interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class MesaWalls {
  /** whether any stands on the chunk */
  any = false;
  sheet: PieceSheet | null = null;
  /** the mines (`minesIn`, mesaSites.ts), whose opening is set before the wall */
  mines: readonly { x: number; y: number; turned: boolean }[] = [];
  private worked: { X: number; Y: number }[] = [];
  /** per pixel: colour, and how much of it covers */
  private px = new Uint8Array(0);
  /** per pixel: the depth (map x + y) of its rim, and the heights its foot and its rim stand at */
  private near = new Float32Array(0);
  private foot = new Float32Array(0);
  private rim = new Float32Array(0);
  private certain = new Uint8Array(0);
  /** per pixel: the rim's ledge, colour times cover and cover, its depth and its height */
  private ledge = new Float32Array(0);
  private ledgeAt = new Float32Array(0);
  private rims = new Rims();
  /** cracks that run from a cleft into the top: from where on the picture, which way, how far */
  private readonly cracks: Crack[] = [];
  /** the rims' lines by cells, as `Rims.add` takes them: they stay as long as the land does */
  private readonly lines = new Map<number, number[]>();
  private drawn: number[] = NOTHING;
  private map!: LandscapeMap;
  private relief!: TerrainRelief;
  private free!: (tile: number) => boolean;
  private area = { x: 0, y: 0, w: 0, h: 0 };

  /**
   * Lays the walls of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world px. `free` says whether a tile may carry them.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: Picture,
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    if (!relief.mesa || !relief.tiles || !this.sheet) return;
    if (this.relief !== relief) this.lines.clear();
    this.map = map;
    this.relief = relief;
    this.free = free;
    this.area = area;
    // a mine built over is gone, and the wall closes again
    this.worked = this.mines
      .filter(({ x, y, turned }) => {
        if (x < area.x - 8 || y < area.y - 8 || x > area.x + area.w + 8 || y > area.y + area.h + 8)
          return false;
        const [dx, dy] = turned ? [1, 0] : [0, 1];
        return [0, 1, 2].every((n) => free((y + dy * n) * map.w + x + dx * n));
      })
      .map(({ x, y, turned }) => ({
        X: (x - y + (turned ? -0.5 : 0.5)) * 32,
        Y: (x + y - 0.5) * 16,
      }));
    this.rims = new Rims();
    const items: Item[] = [],
      // a wall stands before what lies up to its own height behind it
      far = 3,
      nearer = 3;
    for (let y = area.y - far - 2; y < area.y + area.h + nearer + 2; y++)
      for (let x = area.x - far - 2; x < area.x + area.w + nearer + 2; x++) this.line(x, y);
    if (!this.rims.at.length) return;
    this.cracks.length = 0;
    this.pieces(items);
    this.any = true;
    const size = picture.width * picture.height;
    if (this.near.length < size) {
      this.px = new Uint8Array(size * 4);
      this.near = new Float32Array(size);
      this.foot = new Float32Array(size);
      this.rim = new Float32Array(size);
      this.certain = new Uint8Array(size);
      this.ledge = new Float32Array(size * 4);
      this.ledgeAt = new Float32Array(size * 2);
    } else {
      this.px.fill(0, 0, size * 4);
      this.near.fill(0, 0, size);
      this.certain.fill(0, 0, size);
      this.ledge.fill(0, 0, size * 4);
      this.ledgeAt.fill(0, 0, size * 2);
    }
    items.sort((a, b) => a.depth - b.depth || a.order - b.order || a.X - b.X);
    for (const i of items) this.draw(i, picture);
    this.lay(picture);
    for (const c of this.cracks) this.crack(c, picture);
  }

  /** How far inside the rock of level `l` map point (x, y) lies. */
  private inside(l: number, x: number, y: number) {
    const { map, relief } = this,
      { w } = map,
      t = relief.tiles!,
      i = Math.floor(x),
      j = Math.floor(y),
      k = j * w + i,
      u = x - i,
      v = y - j,
      wx = x + map.originX,
      wy = y + map.originY,
      bends = bendsOf(relief, w, map.h);
    return insideOf(
      ...([l, t[k], t[k + 1], t[k + w], t[k + w + 1], u, v, wx, wy] as const),
      ...([
        bends.tall(k, u, v) === 1 ? 0 : wornShare(relief, k, w, u, v, wx, wy),
        bends,
        k,
      ] as const),
    );
  }

  private readonly field = new Float32Array((GRID + 1) ** 2);
  /** Enters the lines of the rims between the four tiles from (i, j) by columns. */
  private line(i: number, j: number) {
    const { w } = this.map,
      k = j * w + i;
    // where something is built the step is the plain one
    if (!(this.free(k) && this.free(k + 1) && this.free(k + w) && this.free(k + w + 1))) return;
    let own = this.lines.get(k);
    if (!own) {
      this.drawn = [];
      this.trace(i, j);
      this.lines.set(k, (own = this.drawn));
    }
    for (let n = 0; n < own.length; n += Rims.PER)
      this.rims.add(
        ...([own[n], own[n + 1], own[n + 2], own[n + 3], own[n + 4]] as const),
        ...([own[n + 5], own[n + 6], own[n + 7], own[n + 8], own[n + 9], own[n + 10]] as const),
        ...([own[n + 11], own[n + 12]] as const),
      );
  }
  private trace(i: number, j: number) {
    const { map, relief, field } = this,
      { w, h } = map;
    if (i < 1 || j < 1 || i >= w - 2 || j >= h - 2) return;
    const t = relief.tiles!,
      m = relief.mesa!,
      k = j * w + i,
      four = [t[k], t[k + 1], t[k + w], t[k + w + 1]],
      low = Math.min(...four);
    if (Math.max(...four) === low || !(m[k] || m[k + 1] || m[k + w] || m[k + w + 1])) return;
    const { step } = relief.style,
      // where another land begins the rim runs out
      own = m[k] && m[k + 1] && m[k + w] && m[k + w + 1] ? 1 : 0,
      levels = [...new Set(four)].sort((a, b) => a - b),
      bends = bendsOf(relief, w, h),
      N = GRID + 1;
    for (let n = 1; n < levels.length; n++) {
      const l = levels[n],
        lo = levels[n - 1] * step,
        hi = l * step;
      for (let b = 0; b < N; b++)
        for (let a = 0; a < N; a++) {
          // the far sides of the cell are read from within it
          const x = i + Math.min(a / GRID, 0.99999),
            y = j + Math.min(b / GRID, 0.99999);
          // the rock's edge is never so steep that it crosses a block far from its corners' values
          if (a % COARSE || b % COARSE) {
            field[b * N + a] = NaN;
            continue;
          }
          field[b * N + a] = this.inside(l, x, y);
        }
      const worn = wornShare(relief, k, w, 0.5, 0.5, i + 0.5 + map.originX, j + 0.5 + map.originY),
        strong = 1 - 0.85 * worn;
      for (let q = 0; q < GRID; q += COARSE)
        for (let p = 0; p < GRID; p += COARSE) {
          const o = q * N + p,
            far = COARSE * N,
            c = [field[o], field[o + COARSE], field[o + far], field[o + far + COARSE]];
          if (Math.min(...c) > 0.42 || Math.max(...c) < -0.42) continue;
          for (let b = q; b <= q + COARSE; b++)
            for (let a = p; a <= p + COARSE; a++)
              if (Number.isNaN(field[b * N + a]))
                field[b * N + a] = this.inside(
                  l,
                  i + Math.min(a / GRID, 0.99999),
                  j + Math.min(b / GRID, 0.99999),
                );
        }
      for (let b = 0; b < GRID; b++)
        for (let a = 0; a < GRID; a++) {
          const o = b * N + a,
            // two triangles to a square: no doubt how a line runs through
            c = [o, o + 1, o + N + 1, o + N].map((q) => field[q]);
          if (Number.isNaN(c[0] + c[1] + c[2] + c[3])) continue;
          if (
            (c[0] > 0 ? 1 : 0) + (c[1] > 0 ? 1 : 0) + (c[2] > 0 ? 1 : 0) + (c[3] > 0 ? 1 : 0) in
            EVEN
          )
            continue;
          for (const tri of TRIANGLES) {
            const ends: number[] = [];
            for (let e = 0; e < 3; e++) {
              const p = tri[e],
                q = tri[(e + 1) % 3];
              if (c[p] > 0 === c[q] > 0) continue;
              const f = c[p] / (c[p] - c[q]);
              ends.push(
                i + (a + CORNER[p][0] + (CORNER[q][0] - CORNER[p][0]) * f) / GRID,
                j + (b + CORNER[p][1] + (CORNER[q][1] - CORNER[p][1]) * f) / GRID,
              );
            }
            if (ends.length < 4) continue;
            // out of the rock: against the way the field grows, averaged over the square
            const gx = c[1] + c[2] - c[0] - c[3],
              gy = c[3] + c[2] - c[0] - c[1],
              g = Math.hypot(gx, gy) || 1;
            const nx = -gx / g,
              ny = -gy / g,
              mx = (ends[0] + ends[2]) / 2,
              my = (ends[1] + ends[3]) / 2;
            let red = 1,
              top = hi,
              left = 1;
            if (!own) {
              // it sinks into the other land's ground, whose bank is no wall
              red = unit((redShare(relief, w, h, mx, my) - 0.3) / 0.5);
              if (red <= 0) continue;
              top = reliefHeight(map, relief, mx - nx * 0.06, my - ny * 0.06);
              left = (top - reliefHeight(map, relief, mx + nx * 0.1, my + ny * 0.1)) / (hi - lo);
              left = Math.min(1, Math.max(0, left));
              red *= unit((left - 0.15) / 0.3);
              if (red <= 0) continue;
            }
            const wall = bends.tall(k, mx - i, my - j);
            this.inside(l, mx, my);
            const { id, edge } = buttressAt(borderAt.x, borderAt.y, borderAt.round);
            this.enter(ends, nx, ny, [hi, lo, strong * red, wall, left, id, edge], top);
          }
        }
    }
  }
  private enter(
    e: number[],
    nx: number,
    ny: number,
    [hi, lo, a, wall, left, id, edge]: number[],
    top: number,
  ) {
    let X0 = (e[0] - e[1]) * 32 * FINE,
      Y0 = (e[0] + e[1]) * 16,
      X1 = (e[2] - e[3]) * 32 * FINE,
      Y1 = (e[2] + e[3]) * 16;
    if (X0 > X1) [X0, Y0, X1, Y1] = [X1, Y1, X0, Y0];
    const steep = Math.min(
      1 + Math.abs(Y1 - Y0) / EDGE,
      Math.hypot(1, ((Y1 - Y0) * FINE) / (X1 - X0 || 1)),
    );
    // columns by their middle: each belongs to one stretch of the line alone
    for (let c = Math.ceil(X0 - 0.5); c + 0.5 < X1; c++) {
      const Y = Y0 + ((Y1 - Y0) * (c + 0.5 - X0)) / (X1 - X0);
      this.drawn.push(c, Y - top, nx + ny, ny - nx, hi, lo, Y / 16, a, steep, wall, left, id, edge);
    }
  }

  /** Whether a mine opens in the wall at `X` of the picture, over ground line `Y` (without its height). */
  private mined(X: number, Y: number) {
    return this.worked.some((m) => Math.abs(m.X - X) < 22 && Math.abs(m.Y - Y) < 30);
  }
  /** Whether tile (x, y) is of the chunk, and no higher ground, water or edge of the map lies before it. */
  private open(low: number, x: number, y: number) {
    const { area, map, relief } = this,
      { w, h } = map;
    if (x < area.x || y < area.y || x >= area.x + area.w || y >= area.y + area.h) return false;
    const lo = Math.round(low / relief.style.step);
    for (let b = y; b <= y + 3; b++)
      for (let a = x; a <= x + 3; a++) {
        if (a >= w - 1 || b >= h - 1) return false;
        const k = b * w + a;
        if (map.terrain[k] === Terrain.Water || !relief.mesa![k]) return false;
        // the table it is the rim of goes on beside it, but not before it
        if (relief.tiles![k] > lo && (a > x && b > y ? true : a !== x && b !== y)) return false;
      }
    return true;
  }

  /** How wide each piece is at its rim, texels: from, to. */
  private readonly rimOf = new Map<string, readonly [number, number]>();
  private rimWidth(id: string) {
    let own = this.rimOf.get(id);
    if (own) return own;
    const { data, width, frames } = this.sheet!,
      f = frames[id];
    let from = f.w,
      to = 0;
    for (let y = 6; y < 14; y++)
      for (let x = 0; x < f.w; x++)
        if (data[((f.y + y) * width + f.x + x) * 4 + 3] > 128) {
          from = Math.min(from, x);
          to = Math.max(to, x + 1);
        }
    this.rimOf.set(id, (own = [from, to]));
    return own;
  }

  /** Finds the buttresses along the rims, and hangs a piece on each and rubble before it. */
  private pieces(items: Item[]) {
    const { at } = this.rims,
      open = new Map<string, number[]>(),
      columns = [...this.rims.columns().keys()].sort((a, b) => a - b),
      done: { first: number; list: number[] }[] = [];
    // a buttress is a run of columns of one name whose line does not leap
    for (const c of columns)
      for (let k = this.rims.columns().get(c)!; k >= 0; k = at[k]) {
        if (at[k + 2] <= 0 || at[k + 7] < 0.3) continue;
        const name = `${at[k + 11]} ${at[k + 4]}`,
          runs = open.get(name) ?? open.set(name, []).get(name)!;
        let run = -1;
        for (const n of runs) {
          const { first, list } = done[n],
            last = list[list.length - 1];
          if (first + list.length === c && Math.abs(at[last + 1] - at[k + 1]) < 3) run = n;
        }
        if (run < 0) {
          runs.push(done.length);
          done.push({ first: c, list: [k] });
        } else done[run].list.push(k);
      }
    for (const { first, list } of done) {
      // the great nose of a corner is wider than any one piece
      const rise = at[list[0] + 4] - at[list[0] + 5],
        most = ((54 * (rise + leanOf(rise))) / TALL) * FINE,
        parts = Math.ceil(list.length / most);
      for (let n = 0; n < parts; n++) {
        const from = Math.round((n * list.length) / parts),
          to = Math.round(((n + 1) * list.length) / parts);
        this.hang(first + from, list.slice(from, to), items, n > 0, n < parts - 1);
      }
    }
  }
  private hang(
    first: number,
    list: number[],
    items: Item[],
    /** whether the same buttress goes on to its left and right: no cleft lies there */
    onLeft: boolean,
    onRight: boolean,
  ) {
    const { at } = this.rims,
      wide = list.length / FINE;
    let side = 0,
      d = 0;
    for (const k of list) {
      side += at[k + 3];
      d += at[k + 6];
    }
    side /= list.length;
    d /= list.length;
    const k = list[list.length >> 1],
      { map } = this,
      [hi, lo, wall] = [at[k + 4], at[k + 5], at[k + 9]],
      rise = hi - lo,
      tall = (rise + leanOf(rise)) / TALL,
      // the same whatever part of the world is in the map
      X = (first + list.length / 2) / FINE,
      wx = Math.round((d / 2 + X / 64 + map.originX) * 24),
      wy = Math.round((d / 2 - X / 64 + map.originY) * 24),
      roll = (q: number) => hash2(wx + q * 311, wy - q * 173, map.seed + 5503),
      kind = side > 0.42 ? 'lit' : side < -0.42 ? 'shaded' : 'front';
    // the piece that is as wide as the buttress, or nearly
    let id = '',
      least = Infinity;
    BUTTRESSES[kind].forEach((name, n) => {
      const [a, b] = this.rimWidth(name),
        off = Math.abs(Math.log((((b - a) / this.sheet!.resolution) * tall) / wide));
      if (off + 0.5 * roll(40 + n) < least) {
        least = off + 0.5 * roll(40 + n);
        id = name;
      }
    });
    const [a, b] = this.rimWidth(id),
      f = this.sheet!.frames[id],
      { resolution } = this.sheet!,
      // its rim fills the buttress and closes into the clefts
      across = Math.max(0.62 * tall, Math.min(1.5 * tall, ((wide + 2) * resolution) / (b - a))),
      end = (n: number) => {
        const m = n < 0 ? list[0] : list[list.length - 1],
          c = n < 0 ? first - 1 : first + list.length;
        let next = -1;
        for (let q = this.rims.columns().get(c) ?? -1; q >= 0; q = at[q])
          if (at[q + 4] === hi && Math.abs(at[q + 1] - at[m + 1]) < 9) next = q;
        const pair = hash2(
          Math.min(at[m + 11], next < 0 ? 0 : at[next + 11]),
          Math.max(at[m + 11], next < 0 ? 0 : at[next + 11]),
          5505,
        );
        return next < 0
          ? { deep: 0.35, over: 0 }
          : { deep: 0.08 + 0.92 * pair ** 1.4, over: unit((at[next + 6] - at[m + 6]) / 0.12) };
      },
      [left, right] = [end(-1), end(1)],
      mx = d / 2 + X / 64,
      my = d / 2 - X / 64,
      [nx, ny] = [at[k + 2] - side, at[k + 2] + side].map((v) => v / 2);
    items.push({
      ...{ depth: d, order: 1, id, X: X - (((a + b) / 2 - f.ax) / resolution) * across },
      ...{ Y: 0, wide: across, tall, lo, hi, rim: list, first },
      ...{ left: onLeft ? 0.12 : left.deep, right: onRight ? 0.12 : right.deep, under: left.over },
      sure: this.open(lo, Math.round(mx - nx * 0.3), Math.round(my - ny * 0.3)),
    });
    // one deep cleft in a few goes on as a crack in the top
    if (wall > 0.5 && !onRight && right.deep > 0.4 && roll(90) < 0.3 && nx + ny > 0.3) {
      const m = list[list.length - 1],
        l = Math.hypot(nx, ny) || 1;
      this.cracks.push({
        ...{ X: (first + list.length) / FINE, Y: at[m + 1], hi, depth: at[m + 6] },
        ...{ nx: -nx / l, ny: -ny / l, long: 0.45 + 0.75 * roll(91), seed: wx * 7 + wy },
      });
    }
    // pieces lean, and leave bare wedges beside them: an unbroken face stands behind them all
    const behind = kind === 'shaded' ? 's_wide_a' : 'l_wide_a',
      g = this.sheet!.frames[behind],
      [from, to] = this.rimWidth(behind),
      room = to - from - 70,
      size = Math.max(tall, (wide * resolution) / room);
    items.push({
      ...{
        depth: d - 0.6,
        order: 0,
        id: behind,
        X: X - (((from + to) / 2 - g.ax) / resolution) * size,
      },
      ...{ Y: 0, wide: size, tall, lo, hi, rim: list, first, face: true },
    });
    if (at[k + 7] < 0.6) return;
    // what has come down: a skirt of rubble all along, and blocks half sunk in it here and there
    const lay = (q: number, name: string, down: number, size: number, sunk: number) => {
        const c = Math.min(list.length - 1, Math.floor(roll(q) * list.length)),
          m = list[c],
          X = (first + c + 0.5) / FINE;
        // before a mine's opening it was cleared away
        if (this.mined(X, at[m + 6] * 16)) return;
        items.push({
          ...{ depth: at[m + 6] + down / 16 + 0.15, order: 3, id: name, X },
          Y: at[m + 1] + rise * at[m + 10] + down,
          ...{ wide: size * (roll(q + 1) < 0.5 ? 1 : 0.86), tall: size, lo, hi: lo, sunk },
        });
      },
      boulder = (q: number) => BOULDERS[Math.floor(roll(q) * BOULDERS.length)],
      pebble = (q: number) => PEBBLES[Math.floor(roll(q) * PEBBLES.length)],
      much = wall > 0.5 ? 1 : 0.35;
    // a third to a half as high as the wall
    if (rise > 15 && roll(1) < Math.min(0.34, wide / 60))
      lay(2, 'boulder_a', 4.5 + 3 * roll(4), (rise / 30) * (0.95 + 0.5 * roll(5)), 0.24);
    const many = Math.max(1, Math.round(wide / 9));
    for (let n = 0; n < many; n++) {
      const q = 50 + n * 20;
      if (roll(q) < 0.6 * much)
        lay(q + 1, boulder(q + 3), 3 + 3 * roll(q + 4), 0.45 + 0.4 * roll(q + 5), 0.22);
      if (roll(q + 6) < 0.8 * much)
        lay(q + 7, boulder(q + 9), 5 + 4 * roll(q + 10), 0.22 + 0.22 * roll(q + 11), 0.12);
      if (roll(q + 12) < 0.85 * much)
        lay(q + 13, pebble(q + 15), 7 + 6 * roll(q + 16), 0.55 + 0.45 * roll(q + 17), 0);
    }
  }

  private draw(item: Item, pic: Picture) {
    const { id, X, Y, wide, tall, depth, lo, hi, rim, first = 0, sure, sunk = 0 } = item;
    const { data, width: sheetWide, resolution, frames } = this.sheet!,
      f = frames[id];
    if (!f) return;
    const { px, near } = this,
      { at } = this.rims,
      // texels to a pixel of the picture
      across = resolution / (pic.scale * wide),
      down = resolution / (pic.scale * tall),
      x0 = (X - pic.left) * pic.scale - f.ax / across,
      i0 = Math.max(0, Math.floor(x0)),
      i1 = Math.min(pic.width - 1, Math.ceil(x0 + f.w / across));
    for (let i = i0; i <= i1; i++) {
      let top = Y,
        d = depth,
        show = 1,
        deep = down,
        // px from the clefts at either side of it
        fromLeft = 99,
        fromRight = 99;
      if (rim) {
        // it hangs from its rim column by column, and what its foot spreads beyond that from its ends
        const X = (pic.left + (i + 0.5) / pic.scale) * FINE - first,
          k = rim[Math.max(0, Math.min(rim.length - 1, Math.floor(X)))],
          wall = at[k + 9];
        fromLeft = X / FINE;
        fromRight = (rim.length - X) / FINE;
        if (item.face && (fromLeft < 0 || fromRight < 0)) continue;
        top = at[k + 1];
        d = at[k + 6];
        // a low step's rock is gone before its rim turns away, and where the red country ends
        show = (wall + (1 - wall) * unit((at[k + 2] - 0.1) / 0.45)) * unit(at[k + 7] / 0.6);
        if (show < 0.02) continue;
        deep = down / Math.max(0.3, at[k + 10]);
      } else if (sunk) top += (f.ay - f.h * (1 - sunk)) / deep / pic.scale;
      const u0 = Math.max(0, (i - x0) * across),
        u1 = Math.min(f.w, (i + 1 - x0) * across),
        y0 = (top - pic.top) * pic.scale - f.ay / deep,
        j0 = Math.max(0, Math.floor(y0)),
        j1 = Math.min(pic.height - 1, Math.ceil(y0 + f.h / deep));
      if (u1 <= u0) continue;
      for (let j = j0; j <= j1; j++) {
        // the texels under the pixel, each for as much of it as it fills; the ledge closes the top
        const v0 = Math.max(0, (j - y0) * deep),
          v1 = Math.min(f.h, (j + 1 - y0) * deep);
        if (v1 <= v0) continue;
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let v = Math.floor(v0); v < v1; v++) {
          const part = Math.min(v1, v + 1) - Math.max(v0, v);
          for (let u = Math.floor(u0); u < u1; u++) {
            const k = ((f.y + v) * sheetWide + f.x + u) * 4,
              o = data[k + 3] * part * (Math.min(u1, u + 1) - Math.max(u0, u));
            if (!o) continue;
            r += data[k] * o;
            g += data[k + 1] * o;
            b += data[k + 2] * o;
            a += o;
          }
        }
        if (!a) continue;
        const p = j * pic.width + i,
          o = p * 4,
          cover =
            Math.min(1, a / (across * (rim && j === j0 ? v1 - v0 : deep) * 255)) *
            show *
            (sunk ? 1 - unit((v0 / f.h - 1 + sunk + 0.05) / 0.05) : 1),
          light =
            (item.face ? 0.66 : rim ? this.lightOf(item, fromLeft, fromRight, v0 / f.h) : 1) / a,
          was = px[o + 3] / 255,
          whole = cover + was * (1 - cover);
        px[o] = (r * light * cover + px[o] * was * (1 - cover)) / whole;
        px[o + 1] = (g * light * cover + px[o + 1] * was * (1 - cover)) / whole;
        px[o + 2] = (b * light * cover + px[o + 2] * was * (1 - cover)) / whole;
        px[o + 3] = Math.round(255 * Math.min(1, whole));
        this.certain[p] =
          px[o + 3] < 255 || j <= y0 + 1
            ? 0
            : cover > 0.98
              ? sure
                ? 1
                : 0
              : this.certain[p] && sure
                ? 1
                : 0;
        if (cover > 0.3 || !near[p]) {
          near[p] = Math.max(near[p], d);
          this.foot[p] = lo;
          this.rim[p] = hi;
        }
      }
    }
  }

  /**
   * The light on a buttress `left` and `right` px from the clefts beside it, `t` of the way down: round,
   * with the sun at its left, dark into the clefts, and in the shade of one that stands before it.
   */
  private lightOf(i: Item, left: number, right: number, t: number) {
    // the cleft follows the leaning side of the rock and is lost in the rubble at its foot
    const lean = 5 * t * t + 0.7 * Math.sin(t * 14 + i.X);
    left += lean;
    right += lean;
    if (left < 0 || right < 0) return 1;
    const wide = left + right,
      open = (0.5 + 1.3 * t) * (1 - unit((t - 0.4) / 0.34)),
      dark = Math.max(
        i.left! * (1 - unit(left / (0.7 + 2.4 * i.left! * open))),
        i.right! * (1 - unit(right / (0.7 + 2 * i.right! * open))),
      ),
      cast = 0.4 * i.under! * (1 - unit(left / 7)) * (1 - unit((t - 0.55) / 0.25)),
      round = 0.05 - 0.2 * unit((left / wide - 0.55) / 0.45) * Math.min(1, wide / 12);
    return (1 + round) * (1 - 0.72 * dark) * (1 - cast);
  }

  /** Draws a crack from a cleft into the top: it bends in short straight runs, tapers and may fork once. */
  private crack({ X, Y, hi, depth, nx, ny, long, seed }: Crack, pic: Picture, fork = true) {
    let x = X,
      y = Y,
      turn = 0,
      gone = 0;
    for (let n = 0; gone < long; n++) {
      const run = 0.1 + 0.14 * hash2(seed, n, 5531);
      turn += (hash2(seed, n, 5533) - 0.5) * 1.5 - turn * 0.5;
      const a = nx * Math.cos(turn) - ny * Math.sin(turn),
        b = nx * Math.sin(turn) + ny * Math.cos(turn),
        dx = (a - b) * 32 * run,
        dy = (a + b) * 16 * run,
        steps = Math.ceil(Math.hypot(dx, dy) * pic.scale * 2);
      for (let s = 0; s < steps; s++) {
        const t = s / steps,
          thin = 1 - (gone + run * t) / long;
        this.dot(x + dx * t, y + dy * t, 0.25 + 0.75 * thin, hi, depth, pic);
      }
      x += dx;
      y += dy;
      gone += run;
      if (fork && n === 1 && hash2(seed, 9, 5535) < 0.5)
        this.crack(
          {
            ...{ X: x, Y: y, hi, depth, seed: seed + 31, long: (long - gone) * 0.6 },
            ...{ nx: a * 0.6 - b * 0.8, ny: a * 0.8 + b * 0.6 },
          },
          pic,
          false,
        );
    }
  }
  /** A dot of a crack, `wide` world px across, soft by coverage, with a lit side below it. */
  private dot(X: number, Y: number, wide: number, hi: number, depth: number, pic: Picture) {
    const { ledge, ledgeAt } = this,
      x = (X - pic.left) * pic.scale - 0.5,
      y = (Y - pic.top) * pic.scale - 0.5,
      i = Math.floor(x),
      j = Math.floor(y);
    for (let q = 0; q < 2; q++)
      for (let p = 0; p < 2; p++) {
        const c = i + p,
          r = j + q;
        if (c < 0 || r < 0 || c >= pic.width || r >= pic.height) continue;
        const o = (r * pic.width + c) * 4,
          near = (p ? x - i : 1 - x + i) * (q ? y - j : 1 - y + j),
          cover = Math.max(0, Math.min(0.75, near * wide * 1.2) - ledge[o + 3]);
        if (cover <= 0) continue;
        for (let n = 0; n < 3; n++) ledge[o + n] += CRACK[n] * cover;
        ledge[o + 3] += cover;
        ledgeAt[o / 2] = Math.max(ledgeAt[o / 2], depth);
        ledgeAt[o / 2 + 1] = hi;
      }
  }

  /** Lays the ledge of every rim into the picture, by its columns. */
  private lay(pic: Picture) {
    const { ledge, ledgeAt } = this,
      { at } = this.rims,
      { scale } = pic;
    for (const [c, head] of this.rims.columns()) {
      const X = (c + 0.5) / FINE,
        i = Math.floor((X - pic.left) * scale);
      if (i < 0 || i >= pic.width) continue;
      // how much of the pixel this column is
      const part = scale / FINE;
      for (let k = head; k >= 0; k = at[k]) {
        const f = unit((at[k + 2] + 0.3) / 0.6),
          side = at[k + 3],
          d = at[k + 6],
          hi = at[k + 4],
          wall = at[k + 9],
          left = at[k + 10],
          // a low step has a thin soft ledge, and none where it turns away
          strong = at[k + 7] * part * (wall + (1 - wall) * unit((at[k + 2] - 0.1) / 0.45)),
          steep = at[k + 8],
          mx = d / 2 + X / 64 + this.map.originX,
          my = d / 2 - X / 64 + this.map.originY,
          edge = at[k + 12],
          own = hash2(at[k + 11], 3, 5521),
          // thick on one buttress and thin on the next, gone in the clefts and here and there altogether
          thick =
            (f * (own < 0.16 ? 0 : 0.25 + 1.25 * own) * unit((edge - 0.015) / 0.09) +
              (1 - f) * (0.7 + 0.5 * surfaceNoise(mx * 1.9, my * 1.9, 5525))) *
            (0.5 + 0.5 * wall) *
            (0.4 + 0.6 * left),
          bright =
            0.15 +
            0.85 *
              hash2(at[k + 11], 4, 5523) *
              unit((surfaceNoise(mx * 1.3 + 7, my * 1.3, 5523) - 0.3) / 0.25),
          // a corner has come off beside a cleft
          chip =
            f *
            wall *
            (hash2(at[k + 11], side > 0 ? 7 : 8, 5527) < 0.4 ? 1 : 0) *
            unit((edge - 0.03) / 0.02) *
            (1 - unit((edge - 0.1) / 0.03)),
          cleft = f * wall * (1 - unit(edge / 0.07)),
          Y = at[k + 1],
          face = LIP * Math.min(4, steep) * (1 - f) * thick + FACE * f * thick,
          y0 = (Y - pic.top) * scale,
          lit = 0.5 + 0.5 * Math.max(-1, Math.min(1, side)),
          put = (from: number, to: number, r: number, g: number, b: number, a: number, end = a) => {
            const v0 = y0 + from * scale,
              v1 = y0 + to * scale;
            for (let j = Math.max(0, Math.floor(v0)); j < Math.min(pic.height, v1); j++) {
              const t = (j + 0.5 - v0) / (v1 - v0),
                cover =
                  (Math.min(j + 1, v1) - Math.max(j, v0)) * strong * (a + (end - a) * unit(t)),
                p = j * pic.width + i,
                o = p * 4;
              if (cover <= 0) continue;
              ledge[o] += r * cover;
              ledge[o + 1] += g * cover;
              ledge[o + 2] += b * cover;
              ledge[o + 3] += cover;
              if (!ledgeAt[p * 2] || ledgeAt[p * 2] < d) {
                ledgeAt[p * 2] = d;
                ledgeAt[p * 2 + 1] = hi;
              }
            }
          };
        if (f < 1) {
          // turned away: a drawn line, and the lip in the light
          put(
            -EDGE * steep * 0.8,
            0,
            INK[0],
            INK[1],
            INK[2],
            // as a pen that is pressed and let go
            (0.35 + 0.45 * unit(-at[k + 2] / 0.5)) *
              (1 - f) *
              wall *
              (0.12 + 0.88 * unit((surfaceNoise(mx * 0.9, my * 0.9 + 3, 5529) - 0.34) / 0.26)),
          );
        }
        if (strong <= 0) continue;
        // neither on a rim that runs straight up the picture
        if (chip > 0.05 && steep < 2.2) put(0, FACE * 1.5, INK[0], INK[1], INK[2], 0.5 * chip, 0.1);
        if (cleft > 0.05 && steep < 3.5) put(0, 6, INK[0], INK[1], INK[2], 0.6 * cleft, 0);
        const edgeOf = (n: number) => FACE_LIT[n] + 14 + (EDGE_LIT[n] - FACE_LIT[n] - 14) * bright;
        if (f > 0)
          put(-EDGE * steep * f, 0, edgeOf(0), edgeOf(1), edgeOf(2), 0.9 * f * (1 - 0.8 * cleft));
        const m = f * (1 - lit),
          tone = (n: number) =>
            f * (FACE_LIT[n] + (FACE_DARK[n] - FACE_LIT[n]) * (1 - lit)) + (1 - f) * EDGE_LIT[n];
        if (face < 0.15) continue;
        put(0, face, tone(0), tone(1), tone(2), 0.96 - 0.1 * m);
        put(face, face + 0.7, INK[0], INK[1], INK[2], (0.25 + 0.5 * f) * (0.35 + 0.65 * wall));
        if (f > 0) {
          const under = face + 0.7;
          put(under, under + SHADE * (0.6 + 0.4 * thick), INK[0], INK[1], INK[2], 0.6 * f, 0);
        }
      }
    }
  }
  /** Gives the colour at pixel `p` where only the wall can show there, whatever ground is behind it. */
  only(p: number, color: number[]) {
    if (!this.any || !this.certain[p]) return false;
    for (let c = 0; c < 3; c++) color[c] = this.px[p * 4 + c];
    this.edge(p, color, 1);
    return true;
  }
  private edge(p: number, color: number[], share: number) {
    const a = Math.min(1, this.ledge[p * 4 + 3]);
    if (a <= 0) return 0;
    const k = (a / this.ledge[p * 4 + 3]) * share;
    for (let c = 0; c < 3; c++) color[c] = color[c] * (1 - a * share) + this.ledge[p * 4 + c] * k;
    return a * share;
  }

  /**
   * Lays the wall at pixel `p` over `color`, unless the ground there, at map depth `depth` (x + y) and
   * height `z`, lies nearer the camera than the wall's foot. Returns how much of it covers.
   */
  over(p: number, depth: number, z: number, color: number[], share: number) {
    let all = 0;
    const a = this.px[p * 4 + 3];
    if (
      a &&
      z >= this.foot[p] - 2 &&
      // the ground of the top ends at the rim, and nothing of the wall stands up before it
      (z < this.rim[p] - 1 || this.rim[p] === this.foot[p]) &&
      // a block on the ground is hidden by any higher ground before it
      depth <= this.near[p] + (z < this.foot[p] + 6 ? 2.7 : this.rim[p] === this.foot[p] ? 0.1 : 1)
    ) {
      all = (a / 255) * share;
      for (let c = 0; c < 3; c++) color[c] += (this.px[p * 4 + c] - color[c]) * all;
    }
    // higher ground nearer than the rim hides its ledge
    if (
      this.ledge[p * 4 + 3] > 0 &&
      !(z > this.ledgeAt[p * 2 + 1] + 2 && depth > this.ledgeAt[p * 2])
    )
      all = Math.max(all, this.edge(p, color, share));
    return all;
  }
  /** Whether a wall or the ledge of one is at pixel `p`. */
  covers(p: number, width: number) {
    const { ledge } = this;
    return (
      this.px[p * 4 + 3] > 100 ||
      ledge[p * 4 + 3] > 0 ||
      ledge[(p + width) * 4 + 3] > 0 ||
      ledge[(p + 2 * width) * 4 + 3] > 0 ||
      ledge[p * 4 + 7] > 0 ||
      ledge[p * 4 + 11] > 0 ||
      ledge[p * 4 - 1] > 0 ||
      ledge[p * 4 - 5] > 0
    );
  }
}
const NOTHING: number[] = [],
  CORNER = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const,
  TRIANGLES = [
    [0, 1, 2],
    [0, 2, 3],
  ] as const,
  /** all four corners inside, or none */
  EVEN: Readonly<Record<number, true>> = { 0: true, 4: true };
