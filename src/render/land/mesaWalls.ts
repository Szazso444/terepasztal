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
import { insideOf } from '../mesaCliff';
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

/**
 * The buttresses by the way they look (to the lower left, to the front, to the lower right), and by
 * how wide they are: slender, broad, and two or more in one mass.
 */
export const BUTTRESSES = {
  lit: [
    ['l_a', 'l_b', 'l_e', 'l_f'],
    ['l_c', 'l_h', 'l_g', 'l_d'],
    ['l_wide_a', 'l_wide_c', 'l_wide_b'],
  ],
  front: [
    ['f_a', 'f_e'],
    ['f_c', 'l_h', 's_h', 'l_d'],
    ['s_wide_a', 'l_wide_b'],
  ],
  shaded: [
    ['s_d', 's_c', 's_f', 'f_e'],
    ['s_b', 's_g', 's_e', 's_h'],
    ['s_wide_a', 's_wide_c', 's_wide_b'],
  ],
} as const;
/** Half the room each takes along the wall, tiles; they overlap a little. */
const HALF = [0.2, 0.28, 0.54];
const BOULDERS = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'],
  PEBBLES = ['stone_a', 'stone_b', 'stone_c'];

/** World px from the rim to the foot of a buttress of size 1. */
const TALL = 39;
/** World px the foot of a wall reaches below the foot of the step, for it leans out and spreads. */
const leanOf = (rise: number) => 7.5 * Math.min(1, rise / 24);
/** Places a buttress may have along the side of a tile. */
const SLOTS = 5;
/** Turns of the ranking looked ahead. */
const REACH = 3;
/** Steps the line of a rim is worked out in across a tile, and columns of it to a world px. */
const GRID = 10,
  FINE = 4;

/** The rim's own ledge: world px of the lit edge over the line, of its face, and of the shade under it. */
const EDGE = 1.1,
  FACE = 3.1,
  SHADE = 4.2,
  /** the lip of a rim that turns away, and how far its shadow lies on the lower ground */
  LIP = 1.7,
  CAST = 6.5;
type RGB = readonly [number, number, number];
const EDGE_LIT: RGB = [255, 206, 154],
  FACE_LIT: RGB = [222, 132, 84],
  FACE_DARK: RGB = [168, 86, 58],
  INK: RGB = [66, 28, 24];

/** A place on the edge of a step. */
interface Slot {
  /** where on the map the rim runs there, and the way out */
  x: number;
  y: number;
  nx: number;
  ny: number;
  lo: number;
  hi: number;
  rank: number;
  /** how wide a buttress it takes (0 to 2), and half its room in tiles */
  mass: 0 | 1 | 2;
  half: number;
  /** how close fillers stand, against a tall step */
  slim: number;
  kind: keyof typeof BUTTRESSES;
  /** the tiles above and below the step */
  above: number;
  below: number;
  /** whether a buttress stands there, by how many turns were looked ahead */
  stands: (boolean | undefined)[];
}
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
  /** it hangs from the rim's line; else it lies on the ground as it is */
  hung?: boolean;
  /** a cleft: how far it slants, world px */
  cleft?: number;
  /** nothing stands before it and it is this chunk's: where it covers, the ground need not be asked */
  sure?: boolean;
}
/** The rims' lines by columns of the picture, `FINE` to a world px: for each what lies there. */
class Rims {
  private readonly heads = new Map<number, number>();
  /**
   * Next in the column, Y in world px, the way it faces (nx + ny), its light (ny - nx), height, lower
   * ground, depth, strength, how much taller a column of a line is than the line is thick, whether the
   * step is a wall (1) or a single low one (0), and how much of the step's height is left there.
   */
  readonly at: number[] = [];
  static readonly PER = 11;
  add(c: number, ...of: Line) {
    this.at.push(this.heads.get(c) ?? -1, ...of);
    this.heads.set(c, this.at.length - Rims.PER);
  }
  columns() {
    return this.heads;
  }
  /** The line of the front rim of height `hi` in column `c` nearest to `Y`, or -1. */
  near(c: number, Y: number, hi: number, within: number) {
    let best = -1,
      least = within;
    for (let k = this.heads.get(c) ?? -1; k >= 0; k = this.at[k]) {
      if (this.at[k + 4] !== hi || this.at[k + 2] <= 0) continue;
      const d = Math.abs(this.at[k + 1] - Y);
      if (d < least) {
        least = d;
        best = k;
      }
    }
    return best;
  }
}
/** What `Rims` keeps of one column of a line. */
type Line = [
  ...[number, number, number, number, number],
  ...[number, number, number, number, number],
];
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
  /** per pixel: the shadow of a rim that turns away, and the height it falls from */
  private cast = new Float32Array(0);
  private readonly slots = new Map<number, Slot[]>();
  private rims = new Rims();
  /** where a block of the ledge has fallen: place on the picture and half its width, world px */
  private readonly gaps: { X: number; Y: number; hi: number; half: number }[] = [];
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
    this.slots.clear();
    this.gaps.length = 0;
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
    for (let y = area.y - far; y < area.y + area.h + nearer; y++)
      for (let x = area.x - far; x < area.x + area.w + nearer; x++) this.on(x, y, items);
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
      this.cast = new Float32Array(size * 2);
    } else {
      this.px.fill(0, 0, size * 4);
      this.near.fill(0, 0, size);
      this.certain.fill(0, 0, size);
      this.ledge.fill(0, 0, size * 4);
      this.ledgeAt.fill(0, 0, size * 2);
      this.cast.fill(0, 0, size * 2);
    }
    this.back(picture);
    items.sort((a, b) => a.depth - b.depth || a.order - b.order || a.X - b.X);
    for (const i of items)
      if (i.cleft !== undefined) this.split(i, picture);
      else this.draw(i, picture);
    this.lay(picture);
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
          field[b * N + a] = this.inside(l, x, y);
        }
      const worn = wornShare(relief, k, w, 0.5, 0.5, i + 0.5 + map.originX, j + 0.5 + map.originY),
        strong = 1 - 0.85 * worn;
      for (let b = 0; b < GRID; b++)
        for (let a = 0; a < GRID; a++) {
          const o = b * N + a,
            // two triangles to a square: no doubt how a line runs through
            c = [o, o + 1, o + N + 1, o + N].map((q) => field[q]);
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
            this.enter(ends, nx, ny, [hi, lo, strong * red, wall, left], top);
          }
        }
    }
  }
  private enter(
    e: number[],
    nx: number,
    ny: number,
    [hi, lo, a, wall, left]: [number, number, number, number, number],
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
      this.drawn.push(c, Y - top, nx + ny, ny - nx, hi, lo, Y / 16, a, steep, wall, left);
    }
  }

  /** Whether a mine opens in the wall at `X` of the picture, over ground line `Y` (without its height). */
  private mined(X: number, Y: number) {
    return this.worked.some((m) => Math.abs(m.X - X) < 20 && Math.abs(m.Y - Y) < 30);
  }
  /** The places along the two sides of tile (x, y) that look to the camera. */
  private slotsOf(x: number, y: number): readonly Slot[] {
    const { map, relief } = this,
      { w, h } = map;
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return NONE;
    const k = y * w + x;
    let list = this.slots.get(k);
    if (list) return list;
    this.slots.set(k, (list = []));
    const tiles = relief.tiles!,
      { step } = relief.style;
    for (const axis of [0, 1] as const) {
      const n = axis ? k + w : k + 1;
      const low = tiles[k] - tiles[n] === 1;
      if (tiles[k] <= tiles[n] || !relief.mesa![k] || !relief.mesa![n]) continue;
      if (!this.free(k) || !this.free(n)) continue;
      const plane = bendsOf(relief, w, h).of(tiles[n] + 1);
      for (let s = 0; s < SLOTS; s++) {
        const wx = x + map.originX,
          wy = y + map.originY,
          roll = (q: number) =>
            hash2(wx * 8 + axis * 4 + s + q * 977, wy * 8 - q * 331, map.seed + 5501),
          t = (s + 0.5 + 0.5 * (roll(1) - 0.5)) / SLOTS - 0.5,
          mx = axis ? x + t : x + 0.5,
          my = axis ? y + 0.5 : y + t,
          i = Math.floor(mx),
          j = Math.floor(my),
          u = mx - i,
          v = my - j,
          // the way the wall looks on the whole, whatever its lobes do
          mid = (px: number, py: number) => plane[py * w + px] ?? 0,
          gx = (mid(i - 1, j) - mid(i + 1, j)) * (1 - u) + (mid(i, j) - mid(i + 2, j)) * u,
          gy = (mid(i, j - 1) - mid(i, j + 1)) * (1 - v) + (mid(i, j) - mid(i, j + 2)) * v,
          g = Math.hypot(gx, gy) || 1,
          ax = gx / g,
          ay = gy / g;
        // a low step is a worn slope but for a stretch here and there
        if (low && wornShare(relief, j * w + i, w, u, v, mx + map.originX, my + map.originY) > 0.3)
          continue;
        const out = this.rimAt(mx, my, ax, ay, tiles[k]),
          px = mx + ax * out,
          py = my + ay * out,
          // and the way it looks right there
          e = 0.09,
          dx = this.inside(tiles[k], px - e, py) - this.inside(tiles[k], px + e, py),
          dy = this.inside(tiles[k], px, py - e) - this.inside(tiles[k], px, py + e),
          d = Math.hypot(dx, dy) || 1,
          nx = dx / d,
          ny = dy / d,
          side = ny - nx,
          kind = side > 0.42 ? 'lit' : side < -0.42 ? 'shaded' : 'front',
          own = roll(2),
          // along a low step they are small, so they are the broad ones
          mass = own > (low ? 0.5 : 0.76) ? 2 : low || own > 0.46 ? 1 : 0;
        list.push({
          ...{ x: px, y: py, nx, ny, kind, mass },
          half: HALF[mass] * (low ? 0.5 : 1),
          slim: low ? 0.55 : 1,
          lo: tiles[n] * step,
          hi: tiles[k] * step,
          // the great ones take their places first
          rank: mass + roll(3),
          above: k,
          below: n,
          stands: [],
        });
      }
    }
    return list;
  }

  /** How far along (nx, ny) from map point (x, y) the rock of level `l` ends, tiles. */
  private rimAt(x: number, y: number, nx: number, ny: number, l: number) {
    let lo = 0.44,
      hi = 0.44;
    while (lo > -0.6 && this.inside(l, x + nx * lo, y + ny * lo) <= 0) {
      hi = lo;
      lo -= 0.08;
    }
    for (let n = 0; n < 3 && hi > lo; n++) {
      const m = (lo + hi) / 2;
      if (this.inside(l, x + nx * m, y + ny * m) > 0) lo = m;
      else hi = m;
    }
    return lo;
  }

  /** The places round (x, y) in reach. */
  private *round(p: Slot, tx: number, ty: number) {
    const far = Math.ceil(p.half + HALF[2]);
    for (let y = ty - far; y <= ty + far; y++)
      for (let x = tx - far; x <= tx + far; x++)
        for (const s of this.slotsOf(x, y))
          if (s !== p && s.hi === p.hi && Math.hypot(s.x - p.x, s.y - p.y) < p.half + s.half)
            yield s;
  }
  /**
   * Whether a buttress stands at `p`: those of higher rank take their places first. After `deep` turns
   * the ranks decide alone, so that nothing far off has a say.
   */
  private stands(p: Slot, tx: number, ty: number, deep: number): boolean {
    const known = p.stands[deep];
    if (known !== undefined) return known;
    let yes = true;
    const { w } = this.map;
    for (const s of this.round(p, tx, ty))
      if (
        s.rank > p.rank &&
        (deep <= 0 || this.stands(s, s.above % w, Math.floor(s.above / w), deep - 1))
      ) {
        yes = false;
        break;
      }
    return (p.stands[deep] = yes);
  }

  /** Whether tile (x, y) is of the chunk, and no higher ground, water or edge of the map lies before it. */
  private open(p: Slot, x: number, y: number) {
    const { area, map, relief } = this,
      { w, h } = map;
    if (x < area.x || y < area.y || x >= area.x + area.w || y >= area.y + area.h) return false;
    const lo = Math.round(p.lo / relief.style.step);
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

  /** What has its foot by tile (x, y). */
  private on(x: number, y: number, items: Item[]) {
    const { map, relief } = this,
      { w } = map;
    for (const p of this.slotsOf(x, y)) {
      // one that turns away is only the ledge
      if (p.nx + p.ny < 0.12) continue;
      const stands = this.stands(p, x, y, REACH),
        wx = Math.round((p.x + map.originX) * 64),
        wy = Math.round((p.y + map.originY) * 64),
        roll = (q: number) => hash2(wx + q * 311, wy - q * 173, map.seed + 5503),
        // every place that is not taken has a slender one behind the others: no gap is left
        mass = stands ? p.mass : p.slim < 1 ? 1 : 0,
        list = BUTTRESSES[p.kind][mass],
        rise = p.hi - p.lo,
        tall = (rise + leanOf(rise)) / TALL,
        depth = p.x + p.y - (stands ? 0 : 0.35),
        X = (p.x - p.y) * 32,
        Y = (p.x + p.y) * 16 - p.hi,
        // by turns along the wall, so that no two side by side are the same
        turn = Math.floor((p.kind === 'shaded' ? wy : wx) / 40) + Math.floor(roll(1) * 2) * 3;
      items.push({
        ...{ depth, order: 1, X, Y, tall, lo: p.lo, hi: p.hi, hung: true },
        // as wide as it looks from here
        wide: tall * (0.94 + 0.24 * roll(2)) * Math.max(0.4, Math.min(1.15, p.nx + p.ny)),
        sure: this.open(p, x, y),
        id: list[((turn % list.length) + list.length) % list.length],
      });
      // a low step has no more than that
      // nor has the wall over a mine's opening: what fell there was cleared away
      if (rise < 15 || this.mined((p.x - p.y) * 32, (p.x + p.y) * 16)) continue;
      const lay = (q: number, id: string, o: number, along: number, size: number) => {
        const bx = p.x + p.nx * o + along * p.ny,
          by = p.y + p.ny * o - along * p.nx;
        items.push({
          ...{ depth: bx + by + 0.2, order: 3, id, X: (bx - by) * 32, Y: (bx + by) * 16 - p.lo },
          ...{ wide: size * (roll(q) < 0.5 ? 1 : 0.88), tall: size, lo: p.lo, hi: p.lo },
        });
      };
      const boulder = (q: number) => BOULDERS[Math.floor(roll(q) * BOULDERS.length)],
        pebble = (q: number) => PEBBLES[Math.floor(roll(q) * PEBBLES.length)];
      if (stands && roll(8) < 0.3) {
        // one in two is a wide one with rubble in its mouth
        const broad = roll(11) < 0.5 && rise > 24;
        items.push({
          ...{ depth: depth + 0.4, order: 2, X: X + (roll(9) - 0.5) * 8, Y, tall },
          ...{ wide: broad ? 2.6 + 1.6 * roll(12) : 0.9 + 0.7 * roll(12), id: '' },
          ...{ lo: p.lo, hi: p.hi, cleft: (roll(10) - 0.5) * (broad ? 7 : 11) },
        });
        if (broad) {
          lay(13, boulder(14), 0.2, 0.02, 0.42 + 0.2 * roll(15));
          lay(16, pebble(17), 0.3, -0.08, 0.9);
        }
      } else if (stands && p.nx + p.ny > 0.7 && roll(18) < 0.16) {
        const half = 2.6 + 2.6 * roll(19);
        this.gaps.push({ X, Y, hi: p.hi, half });
        lay(32, boulder(33), 0.34 + 0.12 * roll(34), 0, 0.5 + 0.35 * roll(35));
      }
      // what has come down lies as a slope along most of the foot, the large ones against the wall
      if (roll(20) < 0.4)
        lay(
          21,
          boulder(22),
          0.24 + 0.14 * roll(23),
          0.3 * roll(24) - 0.15,
          0.4 + 0.8 * roll(25) ** 2,
        );
      if (roll(26) < 0.55)
        lay(27, boulder(28), 0.34 + 0.16 * roll(29), 0.3 * roll(30) - 0.15, 0.2 + 0.22 * roll(31));
      if (roll(36) < 0.6)
        lay(37, pebble(38), 0.4 + 0.24 * roll(39), 0.3 * roll(40) - 0.15, 0.6 + 0.5 * roll(41));
    }
    // on a worn step of one level a stone or two
    if (x < 1 || y < 1 || x >= w - 1 || y >= map.h - 1) return;
    const k = y * w + x,
      tiles = relief.tiles!;
    if (!relief.mesa![k] || !this.free(k)) return;
    const roll = (q: number) =>
      hash2(x + map.originX + q * 37, y + map.originY - q * 91, map.seed + 5507);
    for (const axis of [0, 1] as const) {
      const n = axis ? k + w : k + 1;
      if (tiles[k] - tiles[n] !== 1 || !relief.mesa![n] || !this.free(n)) continue;
      for (let s = 0; s < 3; s++) {
        if (roll(axis * 20 + s) > (s ? 0.3 : 0.24)) continue;
        const t = roll(axis * 20 + s + 3) - 0.5,
          o = 0.5 + 0.12 + 0.2 * roll(axis * 20 + s + 6),
          bx = axis ? x + t : x + o,
          by = axis ? y + o : y + t,
          big = s === 0,
          size = big ? 0.45 + 0.4 * roll(axis * 20 + 12) : 0.7 + 0.4 * roll(axis * 20 + s + 12),
          lo = tiles[n] * relief.style.step;
        items.push({
          depth: bx + by,
          order: 3,
          id: big
            ? BOULDERS[Math.floor(roll(axis * 20 + 9) * BOULDERS.length)]
            : PEBBLES[Math.floor(roll(axis * 20 + s + 9) * PEBBLES.length)],
          ...{ X: (bx - by) * 32, Y: (bx + by) * 16 - lo, wide: size, tall: size, lo, hi: lo },
        });
      }
    }
  }

  /** Hangs an unbroken face from every rim that looks this way, so that no gap is left between pieces. */
  private back(pic: Picture) {
    const { at } = this.rims,
      { frames, resolution } = this.sheet!,
      some: number[] = [];
    for (const [c, head] of this.rims.columns()) {
      const X = (c + 0.5) / FINE,
        i = Math.floor((X - pic.left) * pic.scale);
      // one column of the line to each of the picture
      if (i < 0 || i >= pic.width || c !== Math.floor((pic.left + (i + 0.5) / pic.scale) * FINE))
        continue;
      some.length = 0;
      for (let k = head; k >= 0; k = at[k]) if (at[k + 2] > 0 && at[k + 7] > 0.5) some.push(k);
      some.sort((a, b) => at[a + 6] - at[b + 6]);
      for (const k of some) {
        const d = at[k + 6];
        const id = at[k + 3] < -0.3 ? 's_wide_a' : 'l_wide_a',
          f = frames[id];
        if (!f) continue;
        const [hi, lo] = [at[k + 4], at[k + 5]],
          tall = (hi - lo + leanOf(hi - lo)) / TALL,
          span = ((f.w - 8) / resolution) * tall,
          // in step with the map, whatever the picture's corner is
          run = X + (this.map.originX - this.map.originY) * 32,
          own = (Math.floor(run / span) + 0.5) * span - run + X;
        this.draw(
          {
            ...{
              id,
              X: own - ((f.w / 2 - f.ax) / resolution) * tall,
              Y: at[k + 1],
              wide: tall,
              tall,
            },
            ...{ depth: d, order: 0, lo, hi, hung: true },
          },
          pic,
          i,
        );
      }
    }
  }

  private draw(
    { id, X, Y, wide, tall, depth, lo, hi, hung, sure }: Item,
    pic: Picture,
    /** the one column to draw, if not all */
    one = -1,
  ) {
    const { data, width: sheetWide, resolution, frames } = this.sheet!,
      f = frames[id];
    if (!f) return;
    const { px, near, rims } = this,
      // texels to a pixel of the picture
      across = resolution / (pic.scale * wide),
      down = resolution / (pic.scale * tall),
      x0 = (X - pic.left) * pic.scale - f.ax / across,
      i0 = one < 0 ? Math.max(0, Math.floor(x0)) : one,
      i1 = one < 0 ? Math.min(pic.width - 1, Math.ceil(x0 + f.w / across)) : one;
    for (let i = i0; i <= i1; i++) {
      let top = Y,
        d = depth,
        // where the wall ends its rubble thins out beside it
        thin = 1,
        show = 1,
        deep = down;
      if (hung) {
        // it hangs from the rim in this very column; past the end of the line there is no wall
        const c = Math.floor((pic.left + (i + 0.5) / pic.scale) * FINE),
          k = rims.near(c, Y, hi, 17);
        if (k < 0) continue;
        top = rims.at[k + 1];
        d = rims.at[k + 6];
        const wall = rims.at[k + 9];
        // a low step's rock is gone before its rim turns away, and where the red country ends
        show =
          (wall + (1 - wall) * unit((rims.at[k + 2] - 0.1) / 0.45)) * unit(rims.at[k + 7] / 0.6);
        if (show < 0.02) continue;
        deep = down / Math.max(0.3, rims.at[k + 10]);
        for (let n = 1; n < 4 && thin === 1; n++)
          if (rims.near(c - n * 6, top, hi, 17) < 0 || rims.near(c + n * 6, top, hi, 17) < 0)
            thin = (n - 1) / 3;
      }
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
          foot = hung && thin < 1 ? unit((v0 / resolution) * tall - (hi - lo) + 1) : 0,
          cover =
            Math.min(1, a / (across * (hung && j === j0 ? v1 - v0 : deep) * 255)) *
            (1 - foot * (1 - thin)) *
            show,
          was = px[o + 3] / 255,
          whole = cover + was * (1 - cover);
        px[o] = ((r / a) * cover + px[o] * was * (1 - cover)) / whole;
        px[o + 1] = ((g / a) * cover + px[o + 1] * was * (1 - cover)) / whole;
        px[o + 2] = ((b / a) * cover + px[o + 2] * was * (1 - cover)) / whole;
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
   * Opens a cleft: it closes under the ledge, widens to the foot and leans to one side. Its sunny side is
   * dark, the other takes some light, and a wide one is the shade of rock more than a black line.
   */
  private split({ X, Y, hi, lo, cleft, wide }: Item, pic: Picture) {
    const { px, rims } = this,
      k = rims.near(Math.floor(X * FINE), Y, hi, 11);
    if (k < 0) return;
    const top = rims.at[k + 1] + FACE * 0.6,
      long = hi - lo + 3 - FACE * 0.6;
    for (let j = Math.max(0, Math.round((top - pic.top) * pic.scale)); j < pic.height; j++) {
      const y = (j + 0.5) / pic.scale + pic.top - top,
        t = y / long;
      if (t >= 1) break;
      const middle = X + cleft! * t + 1.1 * Math.sin(t * 7 + X) + 0.6 * Math.sin(t * 17 + X * 3),
        half = (0.4 + wide * t ** 0.8) * (0.85 + 0.25 * Math.sin(t * 11 + X * 5)),
        a = (middle - half - pic.left) * pic.scale,
        b = (middle + half - pic.left) * pic.scale,
        // rubble and sand fill its lower end
        end = 1 - unit((t - 0.72) / 0.28);
      for (let i = Math.max(0, Math.floor(a)); i < Math.min(pic.width, b); i++) {
        const cover = Math.min(1, Math.min(i + 1, b) - Math.max(i, a)),
          o = (j * pic.width + i) * 4;
        if (cover <= 0 || !px[o + 3]) continue;
        const across = (i + 0.5 - a) / (b - a),
          deep =
            cover * end * (0.86 - 0.42 * unit((across - 0.35) / 0.65) * Math.min(1, wide / 2.4));
        for (let c = 0; c < 3; c++) px[o + c] += (INK[c] - px[o + c]) * deep;
      }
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
          away = at[k + 7] * part * (1 - f) * (0.55 + 0.45 * wall),
          steep = at[k + 8],
          mx = d / 2 + X / 64 + this.map.originX,
          my = d / 2 - X / 64 + this.map.originY,
          // it is thick here and thin there, and the light catches it by stretches
          thick =
            (0.5 + unit((surfaceNoise(mx * 1.9, my * 1.9, 5521) - 0.28) / 0.44)) *
            (0.5 + 0.5 * wall) *
            (0.4 + 0.6 * left),
          bright = 0.3 + 0.7 * unit((surfaceNoise(mx * 1.3 + 7, my * 1.3, 5523) - 0.36) / 0.2),
          gap = this.gapAt(X, at[k + 1], hi),
          // chipped: a block missing here, one standing out there
          chip = this.chip(mx, my, hi) * wall,
          Y = at[k + 1] + chip * (0.9 - 0.4 * f),
          face = (LIP * steep * (1 - f) + FACE * f) * thick - 0.4 * chip,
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
          // turned away: its shadow on the lower ground, a drawn line, the lip in the light
          const far = CAST * (1 - f) * (0.3 + 0.7 * unit(0.5 - 0.7 * side)) * (0.4 + 0.6 * wall),
            edge = EDGE * steep,
            v0 = y0 - (edge + far) * scale,
            v1 = y0 - edge * 0.5 * scale;
          for (let j = Math.max(0, Math.floor(v0)); j < Math.min(pic.height, v1); j++) {
            const p = j * pic.width + i;
            this.cast[p * 2] += (Math.min(j + 1, v1) - Math.max(j, v0)) * away * 0.42;
            this.cast[p * 2 + 1] = Math.max(this.cast[p * 2 + 1], hi);
          }
          put(
            -edge * 0.8,
            0,
            INK[0],
            INK[1],
            INK[2],
            (0.35 + 0.45 * unit(-at[k + 2] / 0.5)) * (1 - f) * wall,
          );
        }
        if (strong <= 0) continue;
        if (gap > 0) {
          // a block has gone: the dark of its bed, and no lit line
          put(0, FACE * 1.7 * gap, INK[0], INK[1], INK[2], 0.62, 0.2);
          continue;
        }
        const edgeOf = (n: number) => FACE_LIT[n] + 14 + (EDGE_LIT[n] - FACE_LIT[n] - 14) * bright;
        if (f > 0) put(-EDGE * steep * f, 0, edgeOf(0), edgeOf(1), edgeOf(2), 0.92 * f);
        const m = f * (1 - lit),
          tone = (n: number) =>
            f * (FACE_LIT[n] + (FACE_DARK[n] - FACE_LIT[n]) * (1 - lit)) + (1 - f) * EDGE_LIT[n];
        put(0, face, tone(0), tone(1), tone(2), 0.96 - 0.1 * m);
        put(face, face + 0.7, INK[0], INK[1], INK[2], (0.25 + 0.5 * f) * (0.35 + 0.65 * wall));
        if (f > 0) {
          const under = face + 0.7;
          put(under, under + SHADE * (0.6 + 0.4 * thick), INK[0], INK[1], INK[2], 0.6 * f, 0);
        }
      }
    }
  }
  /** How much of the ledge is missing in column `X` of the rim at `Y`, 0 to 1. */
  private gapAt(X: number, Y: number, hi: number) {
    for (const g of this.gaps)
      if (g.hi === hi && Math.abs(X - g.X) < g.half && Math.abs(Y - g.Y) < g.half + 4)
        return Math.min(1, (g.half - Math.abs(X - g.X)) / 1.2);
    return 0;
  }
  /** How far a block of the ledge has come down (above 0) or stands up, by its place on the map. */
  private chip(x: number, y: number, hi: number) {
    const i = Math.floor(x * 3.1),
      j = Math.floor(y * 3.1),
      n = hash2(i, j, 5511 + hi);
    return n > 0.82 ? 1 : n < 0.14 ? -0.7 : 0;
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
    const dark = this.cast[p * 2];
    // only lower ground lies in the shadow
    if (dark > 0 && z < this.cast[p * 2 + 1] - 4)
      for (let c = 0; c < 3; c++) color[c] += (INK[c] - color[c]) * Math.min(0.42, dark) * share;
    const a = this.px[p * 4 + 3];
    if (
      a &&
      z >= this.foot[p] - 2 &&
      // the ground of the top ends at the rim, and nothing of the wall stands up before it
      (z < this.rim[p] - 1 || this.rim[p] === this.foot[p]) &&
      depth <= this.near[p] + (z < this.foot[p] + 6 ? 2.7 : 1)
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
const NONE: readonly Slot[] = [],
  NOTHING: number[] = [],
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
