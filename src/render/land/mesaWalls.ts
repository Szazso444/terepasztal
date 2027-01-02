/**
 * The cliffs of the red country as they are seen. Every step of the mesa ends in one line, lobed as the
 * ground is (`insideOf`, mesaCliff.ts). Here that line is followed along its length and parted into
 * buttresses (`buttressAt`), and painted rock (`public/assets/land_mesawall.png`, tools/mesa-walls.mjs) is
 * laid on the standing face below it as cloth on a body: measured along the line and down from it. So
 * where the wall turns from the camera it grows narrow and its bands and its cap run round with it, and
 * nothing of it is painted over the top or beyond the line's last point. Rubble lies at the foot.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more, and building there paints the chunk anew. The wall of mesaRock.ts stays behind them, and
 * shows where something is built at the step.
 *
 * Everything is a function of the seed, the position and the levels a few tiles round.
 */
import { bareTo, RimField } from './mesaField';
import { toned } from '../mesaRock';
import { hash2 } from '../../engine/rng';
import { surfaceNoise } from '../terrainMaterials';
import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { borderAt, buttressAt, insideOf, inward } from '../mesaCliff';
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

/** The painted rock by the way it looks: to the lower left, in the light, and to the lower right. */
export const BUTTRESSES = {
  lit: ['l_a', 'l_b', 'l_c', 'l_d', 'l_e', 'l_f', 'l_g', 'l_h', 'f_c'],
  shaded: ['s_a', 's_b', 's_c', 's_d', 's_e', 's_f', 's_g', 's_h', 'f_e'],
  /** two and more in one */
  wideLit: ['l_wide_a', 'l_wide_b', 'l_wide_c'],
  wideShaded: ['s_wide_a', 's_wide_b', 's_wide_c'],
};
const BOULDERS = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'],
  PEBBLES = ['stone_a', 'stone_b', 'stone_c'];

/** World px from the rim to the foot of a piece of size 1. */
const TALL = 39;
/** Tiles the foot of a wall stands out before its rim. */
const LEAN = 0.32;
/** World px the foot of a wall may spread beyond the last point of its rim. */
export const SPREAD = 10;
/** Columns of a rim to a world px. */
const FINE = 4;
/** Steps the line of a rim is worked out in across a tile. */
const GRID = 20,
  /** steps of it to a block that is passed over if no rim can run through */
  COARSE = 4;
/** No buttress is narrower than this along its rim, tiles. */
export const LEAST = 0.55;
/** How far the plain rock of a rim goes on inside a higher wall, tiles. */
const AWAY = 0.45;
/** Bands a stretch of wall is drawn in from its rim to its foot. */
const BANDS = 6,
  /** and how far under the top's edge it begins, world px */
  UNDER = 1.6;

type RGB = readonly [number, number, number];
const STRAW: readonly RGB[] = [
  [214, 178, 104],
  [178, 138, 78],
  [234, 204, 132],
  [150, 122, 70],
];
const EDGE_LIT: RGB = [250, 198, 146],
  EDGE_DULL: RGB = [226, 152, 102],
  FACE_LIT: RGB = [230, 148, 98],
  FACE_DARK: RGB = [180, 98, 68],
  INK: RGB = [66, 28, 24],
  /** a cleft that runs on into the top */
  CLEFT: RGB = [122, 60, 40],
  /** and the darkest any rock of a wall gets */
  DEEP: RGB = [84, 38, 28],
  /** the plain rock of a wall that turns from the eye */
  TURN: RGB = [168, 88, 58],
  SNOW: RGB = [232, 233, 236];

/** A stretch of a rim within a cell, from left to right as the wall is seen from below. */
interface Stretch {
  from: number;
  to: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  hi: number;
  lo: number;
  /** height of the ground of the top at it, and the share of the step that is left there */
  top: number;
  left: number;
  strong: number;
  /** a wall (1) or a single low step (0) */
  wall: number;
  id: number;
  broad: boolean;
  edge: number;
  /** how deep the cleft beside it is, 0 to 1 */
  pair: number;
  /** how squarely the wall looks at the eye there on the whole, whatever its buttresses do: up to 1.41 */
  looks: number;
}
/** A point of a rim. */
export interface RimPoint extends Omit<Stretch, 'from' | 'to' | 'ax' | 'ay' | 'bx' | 'by'> {
  x: number;
  y: number;
  /** the way out, looked at over a little of the line */
  nx: number;
  ny: number;
  /** tiles along the line from the beginning of its buttress */
  s: number;
}
/** A buttress: the points of its rim and its length in tiles. */
export interface Buttress {
  points: RimPoint[];
  long: number;
  broad: boolean;
  id: number;
  /** how deep the cleft at its end is, 0 to 1; the next begins there */
  deep: number;
  /** and at its beginning */
  before: number;
  /** the line of the rim itself has its first, its last point here */
  joined: readonly [boolean, boolean];
  begins: boolean;
  ends: boolean;
}
/** A block on the ground. */
interface Block {
  depth: number;
  id: string;
  X: number;
  Y: number;
  wide: number;
  tall: number;
  lo: number;
  /** how much of it is sunk in the ground */
  sunk: number;
  /** drawn the other way round */
  flip?: boolean;
}
interface Crack {
  X: number;
  Y: number;
  hi: number;
  depth: number;
  /** the way in on the map, and its length in tiles */
  nx: number;
  ny: number;
  long: number;
  /** and how wide it gapes at the rim, world px */
  wide: number;
  seed: number;
}
/** A column of the picture on a rim. */
interface Column {
  p: RimPoint;
  depth: number;
  Y: number;
}
/** A painted buttress and where it hangs. */
interface Hung {
  id: string;
  hi: number;
  lo: number;
  sure: boolean;
  tall: number;
  across: number;
  shift: number;
  /** texels its bands hang lower in the middle than at its clefts, world px */
  bow: number;
  /** how far it stands before its like, tiles */
  before: number;
  /** how far its bands are lost in one tone, 0 to 1 */
  plain: number;
  light: number;
  left: number;
  right: number;
  b: Buttress;
  first: number;
  list: (Column | undefined)[];
  from: number;
  to: number;
}
/** What is known of a pixel of rock beside its colour. */
interface Spot {
  /** world px below the rim, and as a share of the wall */
  v: number;
  t: number;
  cap: number;
  depth: number;
  cover: number;
  hi: number;
  lo: number;
  along: number;
  shaded: number;
  sure: boolean;
}
interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}
/** What a stretch of wall is painted with. */
interface Cloth {
  id: string;
  /** size of the picture down the wall */
  tall: number;
  /** its light */
  light: number;
  /** how far its bands are lost in one tone, 0 to 1 */
  plain: number;
  /** how far it stands back, tiles */
  back: number;
  /** how dark its two ends are */
  left: number;
  right: number;
  hi: number;
  lo: number;
  sure: boolean;
}
/** A corner of what is drawn: place in pixels, along and down the cloth, depth, cap in world px, cover. */
type Knot = [
  x: number,
  y: number,
  u: number,
  v: number,
  depth: number,
  cap: number,
  cover: number,
  wx: number,
];

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class MesaWalls {
  /** whether any stands on the chunk */
  any = false;
  sheet: PieceSheet | null = null;
  /** how much snow the season lays, 0 to 1 */
  snow = 0;
  /** the mines (`minesIn`, mesaSites.ts), each with an opening before the wall: nothing that fell lies there */
  mines: readonly { x: number; y: number; turned: boolean }[] = [];
  private worked: { X: number; Y: number }[] = [];
  /** per pixel: colour, and how much of it covers */
  private px = new Uint8Array(0);
  /** per pixel: the depth (map x + y) of the wall there, and the heights its foot and its rim stand at */
  private near = new Float32Array(0);
  private foot = new Float32Array(0);
  private rim = new Float32Array(0);
  private certain = new Uint8Array(0);
  /** per pixel: the lines along the rims, colour times cover and cover, their depth and their height */
  private ledge = new Float32Array(0);
  private ledgeAt = new Float32Array(0);
  /** the plain rock of each buttress, laid when all that hangs before it is */
  private readonly cloths: [RimPoint[], number, Cloth, Buttress][] = [];
  /** cracks that run from a cleft into the top */
  private readonly cracks: Crack[] = [];
  /** the rims' lines by cells: they stay as long as the land does */
  private readonly lines = new Map<number, Stretch[]>();
  /** how far each point of the chunk lies from the rims, for the ground's shade and light */
  readonly rimField = new RimField();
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
    this.rimField.clear();
    if (!relief.mesa || !relief.tiles) return;
    const rims = this.rims(map, relief, area, free);
    this.rimField.fill(rims, area, relief.style.step);
    if (!rims.length || !this.sheet) return;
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
    this.cracks.length = 0;
    this.cloths.length = 0;
    const blocks: Block[] = [];
    for (const b of rims) {
      this.wall(b, picture);
      this.rubble(b, blocks);
    }
    // the plain rock behind them is worked out only where they left it to be seen
    for (const [points, long, cloth, b] of this.cloths) {
      this.now = b;
      this.stretch(this.carried(b, points), -AWAY, long + AWAY, picture, cloth);
    }
    blocks.sort((a, b) => a.depth - b.depth || a.X - b.X);
    for (const b of blocks) this.block(b, picture);
    for (const b of rims) this.edges(b, picture);
    blocks.length = 0;
    for (const b of rims) this.heads(b, blocks);
    for (const b of rims) this.crest(b, blocks);
    blocks.sort((a, b) => a.depth - b.depth || a.X - b.X);
    for (const b of blocks) this.block(b, picture, true);
    for (const c of this.cracks) this.crack(c, picture);
    for (const b of rims) this.growth(b, picture);
  }

  /** The buttresses along every rim of map rectangle `area` and what may stand before or behind it. */
  rims(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    free: (tile: number) => boolean,
  ) {
    if (this.relief !== relief) this.lines.clear();
    this.map = map;
    this.relief = relief;
    this.free = free;
    this.area = area;
    // a mine built over is gone, and rubble may lie there again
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
    // a wall stands before what lies up to its own height behind it; the longest buttress is to be whole
    const beyond = 6,
      levels = new Map<number, Stretch[]>(),
      out: Buttress[] = [];
    for (let y = area.y - beyond; y < area.y + area.h + beyond; y++)
      for (let x = area.x - beyond; x < area.x + area.w + beyond; x++)
        for (const s of this.line(x, y))
          (levels.get(s.hi) ?? levels.set(s.hi, []).get(s.hi)!).push(s);
    for (const list of levels.values())
      for (const chain of this.chains(list)) this.part(chain.list, chain.closed, out);
    return out;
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
    const worn = bends.tall(k, u, v) === 1 ? 0 : wornShare(relief, k, w, u, v, wx, wy);
    // prettier-ignore
    return insideOf(l, t[k], t[k + 1], t[k + w], t[k + w + 1], u, v, wx, wy, worn, bends, k);
  }

  private readonly field = new Float32Array((GRID + 1) ** 2);
  /** The stretches of rims between the four tiles from (i, j). */
  private line(i: number, j: number): readonly Stretch[] {
    const { w, h } = this.map,
      k = j * w + i;
    if (i < 1 || j < 1 || i >= w - 2 || j >= h - 2) return NOTHING;
    // where something is built the step is the plain one
    if (!(this.free(k) && this.free(k + 1) && this.free(k + w) && this.free(k + w + 1)))
      return NOTHING;
    let own = this.lines.get(k);
    if (!own) this.lines.set(k, (own = this.trace(i, j)));
    return own;
  }
  private trace(i: number, j: number) {
    const out: Stretch[] = [];
    const { map, relief, field } = this,
      { w, h } = map;
    const t = relief.tiles!,
      m = relief.mesa!,
      k = j * w + i,
      four = [t[k], t[k + 1], t[k + w], t[k + w + 1]],
      low = Math.min(...four);
    if (Math.max(...four) === low || !(m[k] || m[k + 1] || m[k + w] || m[k + w + 1])) return out;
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
            c0 = field[o],
            c1 = field[o + 1],
            c2 = field[o + N + 1],
            c3 = field[o + N];
          if (Number.isNaN(c0 + c1 + c2 + c3)) continue;
          // all of it rock, or none
          if (c0 > 0 === c1 > 0 && c1 > 0 === c2 > 0 && c2 > 0 === c3 > 0) continue;
          // two triangles to a square: no doubt how a line runs through
          const c = [c0, c1, c2, c3];
          for (const tri of TRIANGLES) {
            const ends: number[] = [],
              names: number[] = [];
            for (let e = 0; e < 3; e++) {
              // each side is read from its first corner, so that its two triangles find one point
              const [p, q] = SIDES[tri[e] * 4 + tri[(e + 1) % 3]];
              if (c[p] > 0 === c[q] > 0) continue;
              const f = c[p] / (c[p] - c[q]),
                dx = CORNER[q][0] - CORNER[p][0],
                dy = CORNER[q][1] - CORNER[p][1];
              ends.push(
                i + (a + CORNER[p][0] + dx * f) / GRID,
                j + (b + CORNER[p][1] + dy * f) / GRID,
              );
              names.push(
                ((j * GRID + b + CORNER[p][1]) * (w * GRID + 1) + i * GRID + a + CORNER[p][0]) * 3 +
                  (dx && dy ? 2 : dy ? 1 : 0),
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
              red = unit((redShare(relief, w, h, mx, my) - 0.1) / 0.2);
              if (red <= 0) continue;
              top = reliefHeight(map, relief, mx - nx * 0.06, my - ny * 0.06);
              left =
                (top -
                  Math.min(
                    reliefHeight(map, relief, mx + nx * 0.1, my + ny * 0.1),
                    reliefHeight(map, relief, mx + nx * 0.4, my + ny * 0.4),
                  )) /
                (hi - lo);
              left = Math.min(1, Math.max(0, left));
              red *= unit((left - 0.15) / 0.3);
              if (red <= 0) continue;
            }
            this.inside(l, mx, my);
            const looks = -(inward.x + inward.y),
              { id, edge, broad, pair } = buttressAt(borderAt.x, borderAt.y, borderAt.round),
              // a corner of the triangle that is rock
              rock = tri.find((q) => c[q] > 0)!,
              outX = mx - i - (a + CORNER[rock][0]) / GRID,
              outY = my - j - (b + CORNER[rock][1]) / GRID,
              // from left to right as it is seen from below: the way out lies to its right hand
              turn = (ends[2] - ends[0]) * outY - (ends[3] - ends[1]) * outX > 0;
            out.push({
              from: names[turn ? 0 : 1],
              to: names[turn ? 1 : 0],
              ...(turn
                ? { ax: ends[0], ay: ends[1], bx: ends[2], by: ends[3] }
                : { ax: ends[2], ay: ends[3], bx: ends[0], by: ends[1] }),
              ...{ hi, lo, top, left, strong: strong * red, id, broad, edge, pair, looks },
              wall: bends.tall(k, mx - i, my - j),
            });
          }
        }
    }
    return out;
  }

  /** Joins stretches end to end. */
  private chains(list: Stretch[]) {
    const from = new Map<number, Stretch>(),
      ends = new Set<number>(),
      used = new Set<Stretch>(),
      out: { list: Stretch[]; closed: boolean }[] = [];
    for (const s of list) {
      from.set(s.from, s);
      ends.add(s.to);
    }
    const follow = (first: Stretch) => {
      const chain: Stretch[] = [];
      let s: Stretch | undefined = first;
      while (s && !used.has(s)) {
        used.add(s);
        chain.push(s);
        s = from.get(s.to);
      }
      out.push({ list: chain, closed: s === first && chain.length > 2 });
    };
    for (const s of list) if (!ends.has(s.from)) follow(s);
    for (const s of list) if (!used.has(s)) follow(s);
    return out;
  }

  /** Parts a rim into its buttresses. */
  private part(chain: Stretch[], closed: boolean, out: Buttress[]) {
    const n = chain.length;
    if (closed) {
      // a ring begins where its longest buttress does, whatever cell it was found from
      let k = 0,
        most = -1;
      for (let i = 0; i < n; i++) {
        if (chain[i].id === chain[(i + n - 1) % n].id) continue;
        let q = 0;
        while (q < n && chain[(i + q) % n].id === chain[i].id) q++;
        if (q > most || (q === most && chain[i].from < chain[k].from)) {
          most = q;
          k = i;
        }
      }
      if (most < 0) k = chain.reduce((b, s, i) => (s.from < chain[b].from ? i : b), 0);
      chain = [...chain.slice(k), ...chain.slice(0, k)];
    }
    const size = (s: Stretch) => Math.hypot(s.bx - s.ax, s.by - s.ay);
    // a scrap left beside the line where another land begins carries no wall of its own
    if (!closed && chain.reduce((long, s) => long + size(s), 0) < LEAST) return;
    const runs: { from: number; to: number; long: number }[] = [];
    for (let i = 0; i < n; i++) {
      const last = runs[runs.length - 1];
      // (where another step joins it below, the wall has another height)
      if (last && chain[last.from].id === chain[i].id && chain[last.from].lo === chain[i].lo) {
        last.to = i + 1;
        last.long += size(chain[i]);
      } else runs.push({ from: i, to: i + 1, long: size(chain[i]) });
    }
    // what is too narrow goes to the longer of its neighbours, the narrowest first
    // (but never to one that stands on other ground: its foot would end in the air)
    const joins = (k: number) =>
      k > 0 && k < runs.length && chain[runs[k - 1].from].lo === chain[runs[k].from].lo;
    for (;;) {
      let k = -1;
      runs.forEach((r, i) => {
        if (r.long < LEAST && (joins(i) || joins(i + 1)) && (k < 0 || r.long < runs[k].long)) k = i;
      });
      if (k < 0) break;
      const before = joins(k) ? runs[k - 1].long : -1,
        after = joins(k + 1) ? runs[k + 1].long : -1,
        first = before >= after ? k - 1 : k;
      runs.splice(first, 2, {
        from: runs[first].from,
        to: runs[first + 1].to,
        long: runs[first].long + runs[first + 1].long,
      });
    }
    // the way out, over a stretch of the line to either side
    const nx = new Float64Array(n),
      ny = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let x = 0,
        y = 0;
      for (const way of [-1, 1]) {
        let far = 0;
        for (let q = way < 0 ? i : i + 1; far < 0.1; q += way) {
          const at = closed ? (q + n) % n : q;
          if (at < 0 || at >= n) break;
          x += -(chain[at].by - chain[at].ay);
          y += chain[at].bx - chain[at].ax;
          far += size(chain[at]) + 1e-6;
        }
      }
      const g = Math.hypot(x, y) || 1;
      nx[i] = x / g;
      ny[i] = y / g;
    }
    const depthOf = (r?: { from: number }) => {
      if (!r || (r.from === 0 && !closed)) return 0;
      const a = chain[(r.from + n - 1) % n],
        b = chain[r.from];
      // as deep as the notch it bites into the top (mesaCliff.ts)
      return a.id === b.id ? 0 : b.pair > 0.8 ? 1 : b.pair > 0.34 ? 0.68 : 0.3;
    };
    runs.forEach((r, q) => {
      const points: RimPoint[] = [];
      let s = 0;
      const put = (st: Stretch, x: number, y: number, i: number) => {
        const { hi, lo, top, left, strong, wall, id, broad, edge, pair, looks } = st;
        points.push({
          ...{ x, y, nx: nx[i], ny: ny[i], s, hi, lo, top, left, strong, wall, id, broad, edge },
          ...{ pair, looks },
        });
      };
      for (let i = r.from; i < r.to; i++) {
        put(chain[i], chain[i].ax, chain[i].ay, i);
        s += size(chain[i]);
      }
      const end = chain[r.to - 1],
        next = r.to < n ? r.to : closed ? 0 : n - 1;
      put(end, end.bx, end.by, next);
      const middle = chain[(r.from + r.to) >> 1];
      out.push({
        ...{ points, long: s, broad: s > 0.95, id: middle.id },
        // where the line itself begins or ends in low ground; where it meets a higher wall it is whole
        begins: !closed && q === 0 && Math.min(chain[0].wall, chain[0].strong) < 0.95,
        ends:
          !closed &&
          q === runs.length - 1 &&
          Math.min(chain[n - 1].wall, chain[n - 1].strong) < 0.95,
        // where a rim runs into a higher wall
        joined: [!closed && q === 0, !closed && q === runs.length - 1],
        before: depthOf(r),
        deep: depthOf(runs[q + 1] ?? (closed ? runs[0] : undefined)),
      });
    });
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

  /**
   * Per piece and row, from where to where it is painted, texels: a stretch of wall takes the whole of it,
   * so that the piece's own leaning sides close into the clefts.
   */
  private readonly spans = new Map<string, Int16Array>();
  private spanOf(id: string) {
    let own = this.spans.get(id);
    if (own) return own;
    const { data, width, frames } = this.sheet!,
      f = frames[id];
    own = new Int16Array(f.h * 2);
    for (let y = 0; y < f.h; y++) {
      let from = f.w,
        to = 0;
      for (let x = 0; x < f.w; x++)
        if (data[((f.y + y) * width + f.x + x) * 4 + 3] > 200) {
          from = Math.min(from, x);
          to = Math.max(to, x);
        }
      // below its foot a piece ends unevenly: the wall goes on as wide as it was
      if (to - from < 12) {
        from = y ? own[y * 2 - 2] : 0;
        to = y ? own[y * 2 - 1] : f.w - 1;
      }
      own[y * 2] = from;
      own[y * 2 + 1] = to;
    }
    this.spans.set(id, own);
    return own;
  }

  /** The picture that is about as wide as `long` tiles of wall, of those in `list`. */
  private pick(list: readonly string[], long: number, tall: number, roll: number) {
    let best = list[0],
      least = Infinity;
    list.forEach((id, n) => {
      const span = this.spanOf(id),
        wide = ((span[41] - span[40]) / this.sheet!.resolution) * tall,
        // half the length of the wall lies across the picture
        off =
          Math.abs(Math.log(wide / (long * 34))) + 0.7 * hash2(Math.floor(roll * 4096), n, 5543);
      if (off < least) {
        least = off;
        best = id;
      }
    });
    return best;
  }
  private rollOf(p: RimPoint) {
    const { map } = this,
      wx = Math.round((p.x + map.originX) * 24),
      wy = Math.round((p.y + map.originY) * 24);
    return (q: number) => hash2(wx + q * 311, wy - q * 173, map.seed + 5503);
  }

  /**
   * Paints the wall below a buttress's rim. Cloth lies on all of it: it shows in the turns, dark and without
   * bands. Where the wall looks at the eye a painted buttress stands before it at its own proportions.
   */
  private wall(b: Buttress, pic: Picture) {
    const { points, long } = b,
      mid = points[points.length >> 1];
    if (!points.some((p) => p.nx + p.ny > 0)) return;
    const { hi, lo } = mid,
      rise = hi - lo,
      roll = this.rollOf(mid),
      side = mid.ny - mid.nx,
      sure = this.open(lo, Math.round(mid.x - mid.nx * 0.3), Math.round(mid.y - mid.ny * 0.3)),
      columns = this.columnsOf(b),
      wide = columns ? columns.list.filter((q) => q).length / FINE : 0,
      looks = points.reduce((n, p) => n + p.looks, 0) / points.length,
      hangs = !!columns && wide > 2.5,
      // how much of it is a turn: there the pieces are slender, darker, and their bands are lost in part
      turn = Math.max(1 - unit((looks - 0.3) / 0.4), 1 - unit((wide / (long * 32) - 0.25) / 0.25));
    this.cloths.push([
      points,
      long,
      {
        ...{ tall: (rise + 1) / TALL, hi, lo, sure },
        id: this.pick(side > 0 ? BUTTRESSES.lit : BUTTRESSES.shaded, long, rise / TALL, roll(2)),
        light: hangs ? 0.62 : side > 0 ? 0.8 : 0.66,
        plain: hangs ? 0.3 : 0.6,
        back: hangs ? 0.4 : 0.02,
        left: b.before,
        right: b.deep,
      },
      b,
    ]);
    if (hangs) this.hang(b, columns, side, turn, roll, sure, pic);
  }

  /** The rim of a buttress by columns of the picture, `FINE` to a world px: the point nearest the eye in each. */
  private columnsOf({ points }: Buttress) {
    let first = Infinity,
      last = -Infinity;
    for (const p of points) {
      const c = (p.x - p.y) * 32 * FINE;
      first = Math.min(first, c);
      last = Math.max(last, c);
    }
    first = Math.ceil(first - 0.5);
    last = Math.floor(last - 0.5);
    if (last < first) return null;
    const list: (Column | undefined)[] = Array.from({ length: last - first + 1 });
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i],
        b = points[i + 1],
        from = (a.x - a.y) * 32 * FINE,
        to = (b.x - b.y) * 32 * FINE;
      if (to <= from) continue;
      for (let c = Math.ceil(from - 0.5); c + 0.5 < to; c++) {
        const p = between(a, b, (c + 0.5 - from) / (to - from)),
          depth = p.x + p.y,
          was = list[c - first];
        if (!was || was.depth < depth) list[c - first] = { p, depth, Y: depth * 16 - p.top };
      }
    }
    // a column in which the wall does not look at the eye stays empty; none is kept at either end, for the
    // foot spreads from the last one seen
    const from = list.findIndex((q) => q);
    if (from < 0) return null;
    let to = list.length;
    while (!list[to - 1]) to--;
    return { first: first + from, list: list.slice(from, to) };
  }

  /** Hangs painted buttresses from the rim, as many as it is wide. */
  private hang(
    b: Buttress,
    { first, list }: { first: number; list: (Column | undefined)[] },
    side: number,
    turn: number,
    roll: (q: number) => number,
    sure: boolean,
    pic: Picture,
  ) {
    const { hi, lo } = b.points[b.points.length >> 1],
      { resolution } = this.sheet!,
      rise = hi - lo,
      tall = (rise + 7.5 * Math.min(1, rise / 24)) / TALL,
      kind = side > 0.42 ? 'lit' : side < -0.42 ? 'shaded' : roll(1) < 0.5 ? 'lit' : 'shaded',
      wide = list.length / FINE,
      // one column to a buttress, hung over its whole width; only a very great one is two
      all = BUTTRESSES[kind],
      most = 84 * tall,
      cuts = [0];
    for (let n = 1, parts = Math.ceil(wide / most); n < parts; n++)
      cuts.push(Math.round(((n + 0.24 * (roll(14 + n) - 0.5)) / parts) * list.length));
    cuts.push(list.length);
    const parts = cuts.length - 1;
    for (let n = 0; n < parts; n++) {
      const from = cuts[n],
        to = cuts[n + 1],
        own = (to - from) / FINE,
        chief = b.broad && turn < 0.4;
      let id = all[0],
        least = Infinity;
      all.forEach((name, q) => {
        const span = this.spanOf(name),
          natural = ((span[41] - span[40]) / resolution) * tall,
          off = Math.abs(Math.log(natural / (own + 1.2))) + 0.22 * roll(20 + n * 40 + q);
        if (off < least) {
          least = off;
          id = name;
        }
      });
      const span = this.spanOf(id),
        natural = ((span[41] - span[40]) / resolution) * tall,
        cut = (n: number) => (n === 0 ? b.before : n === parts ? b.deep : 0.15);
      this.piece(
        {
          ...{ id, hi, lo, sure, b, first, list, from, to },
          // a great one comes forward: its foot stands lower on the picture and further out
          tall: chief ? tall * 1.18 : tall,
          across: tall * Math.max(0.85 - 0.3 * turn, Math.min(2.1, (own + 1.2) / natural)),
          plain: 0.3 * turn,
          before: (chief ? 0.14 : 0) + 0.05 * roll(60 + n),
          // its bands lie a little higher or lower than the next one's
          // and those of one that stands forward clearly so
          shift: ((roll(5 + n) - 0.5) * 4 + (chief ? 4.5 : 0)) * (1 - turn),
          // and they bow round it, as one sees them from above
          bow: Math.min(5, own * 0.085) * (1 - turn),
          light: (0.94 + 0.12 * roll(12 + n)) * (1 - 0.14 * turn),
          // on a steep side wall every joint is a cleft, or two pieces would meet in a ruled line
          left: Math.max(cut(n), b.begins && n === 0 ? 0 : 0.62 * turn),
          right: Math.max(cut(n + 1), b.ends && n === parts - 1 ? 0 : 0.62 * turn),
        },
        pic,
      );
    }
  }
  /** Draws one painted buttress from columns `from` to `to` of a rim; its foot spreads beyond them. */
  private piece(h: Hung, pic: Picture) {
    const { list, first, from, to, tall, across, hi, lo, b } = h,
      { scale } = pic,
      { data, width, resolution, frames } = this.sheet!,
      f = frames[h.id],
      span = this.spanOf(h.id),
      middle = (span[40] + span[41] + 1) / 2,
      X0 = (first + (from + to) / 2) / FINE,
      rise = hi - lo,
      // texels to a pixel, and px from the middle of its rim to either end of the picture
      step = resolution / (scale * across),
      down = resolution / (scale * tall),
      i0 = Math.max(0, Math.floor((X0 - (middle * across) / resolution - pic.left) * scale)),
      i1 = Math.min(
        pic.width - 1,
        Math.ceil((X0 + ((f.w - middle) * across) / resolution - pic.left) * scale),
      ),
      foot = (f.h / resolution) * tall,
      ends = [list.find((q) => q), list.reduce((a, q) => q ?? a)];
    for (let i = i0; i <= i1; i++) {
      const X = pic.left + (i + 0.5) / scale,
        c = X * FINE - first,
        // within the rim the wall goes on under the next buttress; past the rim's end it only leans
        at = c < 0 ? ends[0] : c >= list.length ? ends[1] : list[Math.floor(c)],
        out = Math.max(from - c, c - to, 0) / FINE,
        beyond = Math.max(-c, c - list.length, 0) / FINE,
        p = at?.p;
      if (!at || !p) continue;
      const cap = this.capAt(p) * (out ? 0 : 1),
        show =
          (p.wall + (1 - p.wall) * unit((p.nx + p.ny - 0.1) / 0.45)) *
          unit(p.strong / 0.6) *
          // a wall rises out of the ground where its line begins
          (b.begins ? unit(p.s / 0.5) : 1) *
          (b.ends ? unit((b.long - p.s) / 0.5) : 1),
        // from its left cleft to its right one, -1 to 1
        round = Math.max(-1, Math.min(1, (2 * (c - from)) / (to - from) - 1)),
        bow = h.bow * resolution * (1 - round * round),
        // past the rim's end the whole of its foot is drawn in to where it may lie, or it would end cut off
        side = c < 0 ? -1 : 1,
        kept = (X - X0) * side - beyond,
        rest = (((side < 0 ? middle : f.w - middle) * across) / resolution - kept) / (SPREAD - 0.5),
        u0 =
          (kept + beyond * (beyond ? Math.max(1, rest) : 1)) * side * (resolution / across) +
          middle -
          step / 2,
        u1 = u0 + step;
      if (show < 0.02 || u1 <= 0 || u0 >= f.w || beyond > SPREAD) continue;
      const y0 = (at.Y - UNDER - pic.top) * scale,
        j0 = Math.max(0, Math.ceil(y0 - 0.5)),
        j1 = Math.min(pic.height - 1, Math.floor((at.Y + foot * p.left - pic.top) * scale));
      for (let j = j0; j <= j1; j++) {
        const v = ((j + 0.5) / scale + pic.top - at.Y) / Math.max(0.3, p.left),
          t = v / rise;
        // what spreads past the rim's last point does so below its upper third, widest at the foot,
        // and hardly where the wall runs out
        if (beyond > 0 && beyond > SPREAD * p.left * unit((t - 0.33) / 0.67)) continue;
        // rows: its bands moved a little, its rim and its foot not
        const row =
            (v / tall) * resolution +
            f.ay +
            (h.shift - bow) * unit(t / 0.3) * unit((0.95 - t) / 0.35),
          v0 = Math.max(0, row - down / 2),
          v1 = Math.min(f.h, row + down / 2);
        if (v1 <= v0) {
          if (v >= 0) break;
        }
        let r = 0,
          g = 0,
          bl = 0,
          a = 0;
        const top = Math.min(f.h - 1, Math.max(2, v0)),
          end = Math.max(top + 0.01, v1);
        for (let y = Math.floor(top); y < end; y++) {
          const part = Math.min(end, y + 1) - Math.max(top, y);
          for (let x = Math.max(0, Math.floor(u0)); x < Math.min(f.w, u1); x++) {
            const k = ((f.y + y) * width + f.x + x) * 4,
              o = data[k + 3] * part * (Math.min(u1, x + 1) - Math.max(u0, x));
            r += data[k] * o;
            g += data[k + 1] * o;
            bl += data[k + 2] * o;
            a += o;
          }
        }
        if (!a) continue;
        const cover = Math.min(1, a / (255 * step * (end - top))) * show,
          o = j * pic.width + i,
          // before its own ground by its lean, behind the next one where it reaches under that
          depth =
            at.depth +
            0.28 * Math.max(0, Math.min(1, t)) ** 1.7 +
            // of two whose feet meet one is wholly before the other
            h.before -
            (out ? (0.09 + 0.012 * out) * (1 - unit((t - 0.3) / 0.3)) : 0);
        if (this.near[o] > depth && this.px[o * 4 + 3] > 200) continue;
        const light =
          h.light * this.lightOf(h, (c - from) / FINE, (to - c) / FINE, Math.max(0, t), X0);
        const own = (n: number, c: number) => ((n / a) * (1 - h.plain) + TURN[c] * h.plain) * light;
        this.lay(o, own(r, 0), own(g, 1), own(bl, 2), {
          ...{ v, t, cap, depth, cover, hi, lo, along: X },
          shaded: kindOf(h.id),
          sure: h.sure && !out && v > 1.5 && t < 0.95 && !this.topped(o, hi, pic),
        });
      }
    }
  }
  /**
   * The light on a buttress `left` and `right` px from the clefts beside it, `t` of the way down: round,
   * with the sun at its left, dark into the clefts.
   */
  private lightOf(h: Hung, left: number, right: number, t: number, seed: number) {
    // the cleft follows the leaning side of the rock and is lost in the rubble at its foot
    const lean = 5 * t * t + 0.7 * Math.sin(t * 14 + seed),
      beyond = left < 0 || right < 0 ? 0.3 : 1;
    left += lean;
    right += lean;
    if (left < 0 || right < 0) return 1;
    const wide = left + right,
      open = (0.5 + 1.3 * t) * (1 - unit((t - 0.5) / 0.34)),
      // a crease is a thread, a gully a wide dark
      gape = (k: number) => 0.7 + (1.6 * k + 3.4 * k ** 3) * open * Math.min(1.3, wide / 26),
      dark = Math.max(
        h.left * (1 - unit(left / gape(h.left))),
        h.right * (1 - unit(right / gape(h.right))),
      ),
      // it is a column: bright a third of the way from its left, its right flank in the shade
      q = left / wide,
      much = Math.min(1, wide / 18),
      round = much * (0.12 * unit(q / 0.18) - 0.06 - 0.36 * unit((q - 0.42) / 0.5));
    // where the wall turns away the clefts close up, and a dark one is but a thread
    return (1 + round) * (1 - 0.76 * dark * beyond * (1 - 1.1 * h.plain));
  }

  /**
   * How thick the cap over the wall is at `p`, world px: one line along all its buttresses, thicker here and
   * thinner there, which takes no step where one column ends and the next begins.
   */
  private capAt(p: RimPoint) {
    const wx = p.x + this.map.originX,
      wy = p.y + this.map.originY,
      slow = surfaceNoise(wx * 0.8, wy * 0.8, 5521),
      fine = surfaceNoise(wx * 2.6, wy * 2.6, 5525) - 0.5;
    return (1.3 + 4.4 * unit((slow - 0.28) / 0.5) + 1.3 * fine) * (0.5 + 0.5 * p.wall);
  }
  /** The points of a rim for its plain rock: where it runs into a higher wall that goes on behind it, or a wedge would stay bare. */
  private carried({ joined, begins, ends }: Buttress, points: RimPoint[]) {
    const n = points.length,
      on = (from: RimPoint, to: RimPoint, s: number): RimPoint => {
        const k = AWAY / (Math.hypot(to.x - from.x, to.y - from.y) || 1);
        return { ...to, s, x: to.x + (to.x - from.x) * k, y: to.y + (to.y - from.y) * k };
      };
    if (n < 2 || (!(joined[0] && !begins) && !(joined[1] && !ends))) return points;
    const list = [...points];
    if (joined[1] && !ends)
      list.push(on(points[Math.max(0, n - 5)], points[n - 1], points[n - 1].s + AWAY));
    if (joined[0] && !begins) list.unshift(on(points[Math.min(4, n - 1)], points[0], -AWAY));
    return list;
  }
  /** Draws a buttress from `from` to `to` tiles along its rim, painted with one cloth. */
  private stretch(points: RimPoint[], from: number, to: number, pic: Picture, cloth: Cloth) {
    const { scale } = pic,
      f = this.sheet!.frames[cloth.id];
    if (!f || to - from < 1e-6) return;
    const b = this.now!,
      rise = cloth.hi - cloth.lo,
      end = rise + 2.5,
      column = (p: RimPoint): Knot[] => {
        const u = Math.max(0, Math.min(1, (p.s - from) / (to - from))),
          face = p.nx + p.ny,
          cover =
            (p.wall + (1 - p.wall) * unit((face - 0.1) / 0.45)) *
            unit(p.strong / 0.6) *
            (b.begins ? unit(p.s / 0.5) : 1) *
            (b.ends ? unit((b.long - p.s) / 0.5) : 1),
          cap = this.capAt(p),
          // it leans out toward the eye alone, so that nothing stands beyond the rim's last point
          lean = LEAN * unit(face / 0.9) * Math.min(1, rise / 24);
        return Array.from({ length: BANDS + 1 }, (_, n) => {
          // it begins under the edge of the top, which hides what is too much
          const v = -UNDER + ((end + UNDER) * n) / BANDS,
            o = lean * Math.max(0, Math.min(1, v / rise)) ** 1.7,
            // straight at the eye
            x = p.x + o * 0.71,
            y = p.y + o * 0.71;
          return [
            ((x - y) * 32 - pic.left) * scale,
            ((x + y) * 16 - p.top + v * p.left - pic.top) * scale,
            u,
            v,
            x + y - cloth.back,
            cap,
            cover,
            (p.x - p.y + this.map.originX - this.map.originY) * 32 + p.s,
          ];
        });
      };
    let was: Knot[] | null = null,
      seen = false;
    for (let i = 0; i + 1 < points.length; i++) {
      let a = points[i],
        c = points[i + 1];
      if (c.s <= from || a.s >= to) continue;
      // cut at the ends of the cloth
      if (a.s < from) a = between(a, c, (from - a.s) / (c.s - a.s));
      if (c.s > to) c = between(a, c, (to - a.s) / (c.s - a.s));
      // what looks away is behind the top
      const shows = (a.x - a.y - c.x + c.y) * -1 > 0;
      if (!shows) {
        seen = false;
        continue;
      }
      const one = seen && was ? was : column(a),
        two = column(c);
      for (let n = 0; n < BANDS; n++) {
        this.facet(one[n], two[n], two[n + 1], cloth, pic);
        this.facet(one[n], two[n + 1], one[n + 1], cloth, pic);
      }
      was = two;
      seen = true;
    }
  }
  /** the buttress that is being drawn */
  private now: Buttress | null = null;

  /** Fills a triangle with cloth. */
  private facet(a: Knot, b: Knot, c: Knot, cloth: Cloth, pic: Picture) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9 || a[6] + b[6] + c[6] <= 0) return;
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)),
      y1 = Math.min(pic.height - 1, Math.ceil(Math.max(a[1], b[1], c[1]) - 0.5) - 1),
      x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)),
      x1 = Math.min(pic.width - 1, Math.ceil(Math.max(a[0], b[0], c[0]) - 0.5) - 1);
    if (x1 < x0 || y1 < y0) return;
    const bx = (c[1] - a[1]) / area,
      by = -(c[0] - a[0]) / area,
      cx = -(b[1] - a[1]) / area,
      cy = (b[0] - a[0]) / area,
      EPS = -1e-7;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const dx = i + 0.5 - a[0],
          dy = j + 0.5 - a[1],
          q = dx * bx + dy * by,
          r = dx * cx + dy * cy,
          p = 1 - q - r;
        if (p < EPS || q < EPS || r < EPS) continue;
        const o = j * pic.width + i,
          depth = a[4] * p + b[4] * q + c[4] * r;
        if (this.near[o] > depth && this.px[o * 4 + 3] > 200) continue;
        const cover = a[6] * p + b[6] * q + c[6] * r;
        if (cover < 0.02) continue;
        this.paint(
          o,
          a[2] * p + b[2] * q + c[2] * r,
          a[3] * p + b[3] * q + c[3] * r,
          a[5] * p + b[5] * q + c[5] * r,
          a[7] * p + b[7] * q + c[7] * r,
          depth,
          cover,
          cloth,
          pic,
        );
      }
  }
  /** Whether ground as high as `hi` may show at pixel `o`: then the top it is the rim of hides the wall. */
  private topped(o: number, hi: number, { left, top, width, scale }: Picture) {
    const X = left + ((o % width) + 0.5) / scale,
      Y = top + (Math.floor(o / width) + 0.5) / scale + hi,
      i = Math.floor(Y / 32 + X / 64),
      j = Math.floor(Y / 32 - X / 64),
      { w, h } = this.map,
      { tiles, style } = this.relief,
      k = j * w + i;
    if (i < 0 || j < 0 || i + 1 >= w || j + 1 >= h) return true;
    const l = Math.max(tiles![k], tiles![k + 1], tiles![k + w], tiles![k + w + 1]);
    return l * style.step >= hi - 0.5;
  }
  /** One pixel of wall: `u` along the cloth, `v` world px below the rim. */
  private paint(
    o: number,
    u: number,
    v: number,
    cap: number,
    along: number,
    depth: number,
    cover: number,
    cloth: Cloth,
    pic: Picture,
  ) {
    const { scale } = pic;
    const { data, width, resolution, frames } = this.sheet!,
      f = frames[cloth.id],
      span = this.spanOf(cloth.id),
      rise = cloth.hi - cloth.lo,
      row = Math.min(f.h - 2, Math.max(1, (v / cloth.tall) * resolution + f.ay)),
      y = Math.floor(row),
      l = span[y * 2] + 1.5,
      x = l + u * (span[y * 2 + 1] - 1.5 - l),
      // the texels under the pixel
      wide = resolution / (scale * cloth.tall),
      n = wide > 1.6 ? 3 : 2,
      gap = (wide > 1.6 ? wide / 3 : wide / 2) || 1;
    let red = 0,
      green = 0,
      blue = 0,
      sum = 0;
    for (let q = 0; q < n; q++)
      for (let p = 0; p < n; p++) {
        const tx = Math.max(0, Math.min(f.w - 1, Math.floor(x + (p - (n - 1) / 2) * gap))),
          ty = Math.max(0, Math.min(f.h - 1, Math.floor(row + (q - (n - 1) / 2) * gap))),
          k = ((f.y + ty) * width + f.x + tx) * 4,
          a = data[k + 3];
        red += data[k] * a;
        green += data[k + 1] * a;
        blue += data[k + 2] * a;
        sum += a;
      }
    if (!sum) return;
    const t = v / rise,
      // its foot runs out into the debris, along no line
      runs = 1 - unit((v - rise * (0.86 + 0.2 * surfaceNoise(along * 0.16, 3.7, 5577))) / 2.5),
      open = 0.4 + 0.6 * t,
      dark = Math.max(
        cloth.left * (1 - unit(u / (0.02 + 0.2 * cloth.left * open))),
        cloth.right * (1 - unit((1 - u) / (0.02 + 0.2 * cloth.right * open))),
      ),
      light = cloth.light * (1 - (cloth.plain < 0.5 ? 0.35 : 0.7) * dark),
      own = (n: number, c: number) =>
        ((n / sum) * (1 - cloth.plain) + TURN[c] * cloth.plain) * light;
    if (runs <= 0) return;
    this.lay(o, own(red, 0), own(green, 1), own(blue, 2), {
      ...{ v, t, cap, along, depth, cover: cover * runs, hi: cloth.hi, lo: cloth.lo },
      shaded: 1,
      sure: cloth.sure && v > 1.5 && runs === 1 && !this.topped(o, cloth.hi, pic),
    });
  }
  /** Lays a pixel of rock down, with its cap, the shade under that, and the season's snow. */
  private lay(o: number, r: number, g: number, b: number, q: Spot) {
    rock[0] = r;
    rock[1] = g;
    rock[2] = b;
    const { v, t, cap, cover, depth } = q,
      under = v - cap;
    if (under < 0) {
      tint(q.shaded ? FACE_DARK : FACE_LIT, 0.62);
      if (under > -0.6) tint(INK, 0.28 * Math.min(1, cap / 2));
    } else tint(INK, (0.2 + 0.4 * Math.min(1, cap / 1.5)) * (1 - unit(under / 4.4)));
    // a cleft is rock in the shade and no hole: its dark is a deep red-brown
    for (let n = 0; n < 3; n++)
      if (rock[n] < DEEP[n] * 1.5) rock[n] = DEEP[n] + (rock[n] * rock[n]) / (4.5 * DEEP[n]);
    if (this.snow > 0) {
      // thin and in short pieces, on the cap and on the shoulders over the foot
      const top = v,
        lies =
          surfaceNoise(q.along * 0.2, v * 0.35, 5551) +
          (top < 2.4
            ? 0.2 - 0.05 * Math.max(0, top)
            : t > 0.6
              ? 0.1 * unit((0.8 - t) / 0.1) - 0.17
              : -1);
      tint(SNOW, 0.75 * this.snow * unit((lies - 0.5) / 0.12));
    }
    const k = o * 4,
      had = this.px[k + 3] / 255,
      // what lies further back goes under the soft edge that is there already
      under2 = this.near[o] > depth && had > 0,
      share = under2 ? cover * (1 - had) : cover,
      was = under2 ? had : had * (1 - cover),
      whole = share + was;
    for (let n = 0; n < 3; n++)
      this.px[k + n] = (Math.min(255, rock[n]) * share + this.px[k + n] * was) / whole;
    this.px[k + 3] = 255 * Math.min(1, whole);
    // the pixel stands where that stands which covers most of it
    if (under2 ? had < 0.5 && share > had : cover > 0.5 || !this.near[o]) {
      this.near[o] = depth;
      this.foot[o] = q.lo;
      this.rim[o] = q.hi;
    }
    this.certain[o] = q.sure && (cover > 0.98 || this.certain[o]) ? 1 : 0;
  }

  /** What has come down from a buttress: bare ground here, a few stones there, a great fan now and then. */
  private rubble({ points, long, deep }: Buttress, blocks: Block[]) {
    const mid = points[points.length >> 1],
      rise = mid.hi - mid.lo;
    if (rise < 15 || mid.strong < 0.6) return;
    const roll = this.rollOf(mid),
      wx = mid.x + this.map.originX,
      wy = mid.y + this.map.originY,
      much = surfaceNoise(wx * 0.42 + 3, wy * 0.42, 5553),
      wide = long * 24,
      // the skirt is low before a great buttress, so that it stands clear
      great = long > 1.4 ? 0.6 : 1,
      size0 = (rise / 30) * great,
      lay = (q: number, s: number, down: number, most: number, sunk: number, id: string) => {
        const p = points.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a)),
          face = p.nx + p.ny,
          X = (p.x - p.y) * 32;
        if (face < 0.12 || this.mined(X, (p.x + p.y) * 16)) return;
        // what lies before a wall on a narrow step leaves the step to be seen, and its rim free
        const room = this.rimField.at(
          Math.round(p.lo / this.relief.style.step),
          p.x + 0.2 + down / 32,
          p.y + 0.2 + down / 32,
        );
        if (room < 0.28) return;
        const size = most * (room < 0.75 ? 0.6 : 1);
        const depth = p.x + p.y + 0.2 + down / 16;
        blocks.push({
          ...{ depth, id, X, Y: (p.x + p.y) * 16 - p.lo + down, lo: p.lo, sunk },
          ...{ wide: size * (0.8 + 0.5 * roll(q + 1)), tall: size * (0.75 + 0.4 * roll(q + 15)) },
        });
      },
      boulder = (q: number) => BOULDERS[Math.floor(roll(q) * BOULDERS.length)],
      pebble = (q: number) => PEBBLES[Math.floor(roll(q) * PEBBLES.length)],
      end = points[points.length - 1];
    // a deep cleft bites on into the top: a hand's breadth, or a long way
    const far = roll(90);
    if (deep > 0.5 && far > 0.55 && end.wall > 0.5 && end.nx + end.ny > 0.3) {
      this.cracks.push({
        ...{ X: (end.x - end.y) * 32, Y: (end.x + end.y) * 16 - end.top, hi: end.hi },
        ...{ depth: end.x + end.y, nx: -end.nx, ny: -end.ny },
        long: (far < 0.85 ? 0.16 : 0.34) * (0.8 + 0.5 * roll(91)),
        ...{ wide: 0.7 + 1.1 * deep * roll(93), seed: Math.round(roll(92) * 65536) },
      });
    }
    // a short stretch lies bare here and there
    if (much < 0.33) return;
    // a skirt of rubble all along, blocks half sunk in it, some of them half as high as the wall
    if (roll(1) < Math.min(0.24, (wide / 90) * great))
      lay(
        2,
        long * roll(3),
        4 + 5 * roll(4),
        size0 * (0.7 + 0.7 * roll(5)),
        0.2 + 0.3 * roll(6),
        'boulder_a',
      );
    const many = Math.max(1, Math.round(wide / 8));
    for (let n = 0; n < many; n++) {
      const q = 50 + n * 20;
      if (roll(q) < 0.6 * great)
        lay(
          q + 1,
          long * roll(q + 2),
          3 + 3 * roll(q + 4),
          0.45 + 0.4 * roll(q + 5),
          0.22,
          boulder(q + 3),
        );
      if (roll(q + 6) < 0.8)
        lay(
          q + 7,
          long * roll(q + 8),
          5 + 4 * roll(q + 10),
          0.22 + 0.22 * roll(q + 11),
          0.12,
          boulder(q + 9),
        );
      if (roll(q + 12) < 0.85)
        lay(
          q + 13,
          long * roll(q + 14),
          7 + 6 * roll(q + 16),
          0.55 + 0.45 * roll(q + 17),
          0,
          pebble(q + 15),
        );
    }
    // and now and then a fan runs out from it
    if (much > 0.58 && long > 0.5 && roll(6) < 0.5) {
      const heart = long * (0.3 + 0.4 * roll(7));
      for (let n = 0; n < 9; n++) {
        const q = 400 + n * 10,
          t = n / 9;
        lay(
          ...([
            q,
            Math.max(0, Math.min(long, heart + (roll(q + 4) - 0.5) * (0.3 + 0.7 * t))),
          ] as const),
          ...([5 + 13 * t * (0.6 + 0.6 * roll(q + 5)), 0.3 + 0.5 * (1 - t) * roll(q + 6)] as const),
          ...([0.12, t > 0.6 ? pebble(q + 7) : boulder(q + 7)] as const),
        );
      }
    }
  }
  private block(
    { depth, id, X, Y, wide, tall, lo, sunk, flip }: Block,
    pic: Picture,
    crest = false,
  ) {
    const { data, width: sheetWide, resolution, frames } = this.sheet!,
      f = frames[id];
    if (!f) return;
    const { px, near } = this,
      across = resolution / (pic.scale * wide),
      down = resolution / (pic.scale * tall),
      x0 = (X - pic.left) * pic.scale - f.w / 2 / across,
      y0 = (Y - pic.top) * pic.scale - (f.h * (1 - sunk)) / down;
    for (let j = Math.max(0, Math.floor(y0)); j < Math.min(pic.height, y0 + f.h / down); j++) {
      const v0 = Math.max(0, (j - y0) * down),
        v1 = Math.min(f.h, (j + 1 - y0) * down),
        down0 = v0 / f.h - 1 + sunk;
      if (v1 <= v0 || down0 > 0.06) continue;
      for (let i = Math.max(0, Math.floor(x0)); i < Math.min(pic.width, x0 + f.w / across); i++) {
        const a0 = Math.max(0, (i - x0) * across),
          a1 = Math.min(f.w, (i + 1 - x0) * across),
          u0 = flip ? f.w - a1 : a0,
          u1 = flip ? f.w - a0 : a1;
        if (u1 <= u0) continue;
        // it goes into the sand along an uneven line, higher at its sides
        const aside = (2 * u0) / f.w - 1,
          kept =
            sunk > 0
              ? 1 -
                unit(
                  (down0 +
                    0.5 * sunk * aside * aside +
                    0.3 * Math.min(0.3, sunk) * (surfaceNoise(X + u0 * 0.11, Y, 5627) - 0.5) +
                    0.06) /
                    0.1,
                )
              : 1;
        if (kept <= 0) continue;
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let v = Math.floor(v0); v < v1; v++) {
          const part = Math.min(v1, v + 1) - Math.max(v0, v);
          for (let u = Math.floor(u0); u < u1; u++) {
            const k = ((f.y + v) * sheetWide + f.x + u) * 4,
              o = data[k + 3] * part * (Math.min(u1, u + 1) - Math.max(u0, u));
            r += data[k] * o;
            g += data[k + 1] * o;
            b += data[k + 2] * o;
            a += o;
          }
        }
        if (!a) continue;
        if (flip) {
          // the sun stays at the left
          const k = 1.06 - 0.24 * unit((a0 / f.w - 0.35) / 0.5);
          r *= k;
          g *= k;
          b *= k;
        }
        if (this.snow > 0) {
          // on the faces of a stone that look up, which the light picks out
          const lies =
            surfaceNoise(
              (X + (i - x0) / pic.scale) * 0.16,
              (Y + (j - y0) / pic.scale) * 0.24,
              5553,
            ) +
            0.12 * (1 - v0 / f.h);
          const white =
            0.7 *
            this.snow *
            unit((r / a - 205) / 25) *
            unit((g / a - 120) / 20) *
            unit((lies - 0.42) / 0.14);
          r += (SNOW[0] * a - r) * white;
          g += (SNOW[1] * a - g) * white;
          b += (SNOW[2] * a - b) * white;
        }
        const p = j * pic.width + i,
          o = p * 4,
          cover = Math.min(1, a / (across * down * 255)) * kept;
        if (near[p] > depth + 0.05 && px[o + 3] > 200) continue;
        const was = (px[o + 3] / 255) * (1 - cover),
          whole = cover + was;
        px[o] = ((r / a) * cover + px[o] * was) / whole;
        px[o + 1] = ((g / a) * cover + px[o + 1] * was) / whole;
        px[o + 2] = ((b / a) * cover + px[o + 2] * was) / whole;
        px[o + 3] = Math.round(255 * Math.min(1, whole));
        // it lies on the crust of its rim
        if (crest) for (let n = 0; n < 4; n++) this.ledge[o + n] *= 1 - cover;
        if (cover > 0.3 || !near[p]) {
          // over a wall it is part of what stands there
          if (near[p]) near[p] = Math.max(near[p], depth);
          else {
            near[p] = depth;
            this.foot[p] = this.rim[p] = lo;
          }
          this.certain[p] = this.certain[p] && cover > 0.98 ? 1 : 0;
        }
      }
    }
  }

  /** Draws the line where a top ends: lit where it meets the light, a pen's line where it turns away. */
  private edges(b: Buttress, pic: Picture) {
    const { points } = b;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i],
        c = points[i + 1],
        X = (a.x - a.y) * 32;
      const face = (a.nx + a.ny) * 0.707,
        side = a.ny - a.nx,
        wx = a.x + this.map.originX,
        wy = a.y + this.map.originY,
        strong = a.strong * (a.wall + (1 - a.wall) * unit((face + 0.9) / 0.4)),
        // read from the field, where a short jog of the rim does not count
        away =
          this.rimField.at(Math.round(a.hi / this.relief.style.step), a.x, a.y) < 1
            ? unit((0.22 - this.rimField.face) / 0.4)
            : 0,
        // the light comes from the upper left, and catches the edge by stretches
        meets = unit((side * 0.7 - face + 0.25) / 0.9),
        from: [number, number] = [X, (a.x + a.y) * 16 - a.top],
        to: [number, number] = [(c.x - c.y) * 32, (c.x + c.y) * 16 - c.top],
        at = [a.hi, a.x + a.y] as const;
      if (strong <= 0.02) continue;
      if (away > 0.02) {
        // where the wall falls away from the eye the top ends against lower ground: one smooth line lies
        // over the pixels' own stair, in the colour of what ends there, bedrock or sand
        const bare = unit(bareTo(wx, wy) / 0.12),
          tone = [238 + 8 * bare, 168 + 18 * bare, 115 + 20 * bare];
        toned(tone, a.hi / this.relief.style.step, 1);
        this.stroke(
          ...([from, to, 1.9, [tone[0], tone[1], tone[2]]] as const),
          ...([
            strong * Math.min(1, away * 1.5) * unit((strong - 0.2) / 0.3),
            0.15,
            at,
            pic,
          ] as const),
        );
      }
      if (away > 0.02) {
        // and its dark side shows as a line past it, pressed here and lifted there
        const press = unit((surfaceNoise(wx * 2.2, wy * 2.2, 5661) - 0.3) / 0.3);
        this.stroke(
          ...([from, to, 0.7 + 0.7 * press, INK] as const),
          ...([strong * away * (0.25 + 0.45 * press), -0.95, at, pic] as const),
        );
      }
      if (away < 0.98)
        // one even line over the pixels' own stair, lighter where the sun meets it
        this.stroke(
          ...([from, to, 1.1, meets > 0.5 ? EDGE_LIT : EDGE_DULL] as const),
          ...([strong * (1 - away) * (0.55 + 0.35 * meets), 0.25, at, pic] as const),
        );
    }
  }
  /** A line from `a` to `b`, `wide` world px, moved `off` px into the top, soft by coverage. */
  private stroke(
    [ax, ay]: readonly [number, number],
    [bx, by]: readonly [number, number],
    wide: number,
    tone: RGB,
    strong: number,
    off: number,
    [hi, depth]: readonly [number, number],
    pic: Picture,
  ) {
    const { ledge, ledgeAt } = this,
      { scale } = pic,
      // into the top is to the left of the way along
      long = Math.hypot(bx - ax, by - ay) || 1,
      ox = ((by - ay) / long) * off,
      oy = (-(bx - ax) / long) * off,
      x0 = (ax + ox - pic.left) * scale,
      y0 = (ay + oy - pic.top) * scale,
      dx = (bx - ax) * scale,
      dy = (by - ay) * scale,
      l = dx * dx + dy * dy || 1,
      half = (wide * scale) / 2,
      reach = half + 1;
    for (
      let j = Math.max(0, Math.floor(Math.min(y0, y0 + dy) - reach));
      j <= Math.min(pic.height - 1, Math.max(y0, y0 + dy) + reach);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(Math.min(x0, x0 + dx) - reach));
        i <= Math.min(pic.width - 1, Math.max(x0, x0 + dx) + reach);
        i++
      ) {
        const x = i + 0.5 - x0,
          y = j + 0.5 - y0,
          t = Math.max(0, Math.min(1, (x * dx + y * dy) / l)),
          cover =
            strong *
            Math.min(1, half * 2) *
            Math.max(0, Math.min(1, half + 0.5 - Math.hypot(x - dx * t, y - dy * t))),
          p = j * pic.width + i,
          o = p * 4;
        // the strongest of what crosses a pixel, so that joints and turns leave no knots
        if (cover <= ledge[o + 3] || (ledgeAt[p * 2] > depth + 0.4 && ledge[o + 3] > 0.2)) continue;
        ledge[o] = tone[0] * cover;
        ledge[o + 1] = tone[1] * cover;
        ledge[o + 2] = tone[2] * cover;
        ledge[o + 3] = cover;
        ledgeAt[p * 2] = depth;
        ledgeAt[p * 2 + 1] = hi;
      }
  }

  /** Draws a crack from a cleft into the top: it bends in short straight runs, tapers and may fork once. */
  private crack({ X, Y, hi, depth, nx, ny, long, wide, seed }: Crack, pic: Picture) {
    const parts = Math.max(3, Math.ceil(long / 0.07)),
      at = [hi, depth] as const;
    let x = X,
      y = Y,
      turn = 0;
    for (let n = 0; n < parts; n++) {
      // it runs straight a little way and breaks off to one side
      if (n % 3 === 0) turn = (hash2(seed, n, 5533) - 0.5) * 1.3;
      const a = nx * Math.cos(turn) - ny * Math.sin(turn),
        b = nx * Math.sin(turn) + ny * Math.cos(turn),
        run = long / parts,
        to: [number, number] = [x + (a - b) * 32 * run, y + (a + b) * 16 * run],
        // it closes quickly at first, then runs out as a hair
        gape = wide * (1 - n / parts) ** 1.6 + 0.35;
      this.stroke([x, y], to, gape, CLEFT, 0.7 * (1 - 0.8 * (n / parts) ** 1.5), 0, at, pic);
      // its right side meets the light
      this.stroke([x, y], to, 0.8, EDGE_LIT, 0.5 * (1 - n / parts), gape / 2 + 0.4, at, pic);
      x = to[0];
      y = to[1];
    }
  }
  /** A tuft of dry grass whose foot stands at (X, Y) of the picture. */
  private tuft(
    X: number,
    Y: number,
    size: number,
    seed: number,
    at: readonly [number, number],
    pic: Picture,
  ) {
    const many = 5 + Math.floor(5 * hash2(seed, 0, 5581));
    for (let n = 0; n < many; n++) {
      const lean = (n / (many - 1) - 0.5) * 2 + 0.5 * (hash2(seed, n, 5583) - 0.5),
        high = size * (1 - 0.35 * Math.abs(lean)) * (0.75 + 0.5 * hash2(seed, n, 5585)),
        x = X + lean * 1.3,
        mid: [number, number] = [x + lean * high * 0.22, Y - high * 0.6],
        tone = STRAW[Math.floor(hash2(seed, n, 5587) * STRAW.length)];
      this.stroke([x, Y], mid, 0.85, tone, 0.97, 0, at, pic);
      this.stroke(mid, [x + lean * high * 0.62, Y - high], 0.55, tone, 0.96, 0, at, pic);
    }
  }
  /**
   * The rock of a wall that falls away from the eye, as far as it stands over the edge of its top: groups of
   * heads, a broad one with lesser ones against it, each sunk in the next, and notched bare edge between.
   */
  private heads({ points, long, id }: Buttress, out: Block[]) {
    let at = 0;
    for (let n = 0; n * 0.2 < long; n++) {
      const roll = (q: number) => hash2(id * 7 + q, n, 5641),
        s = (n + 0.7 * roll(0)) * 0.2;
      while (at < points.length - 2 && points[at + 1].s < s) at++;
      const p = points[at];
      if (p.strong < 0.5) continue;
      const away = unit((0.34 - (p.nx + p.ny) * 0.707) / 0.4),
        wx = p.x + this.map.originX,
        wy = p.y + this.map.originY,
        group = unit((surfaceNoise(wx * 0.55 + 7, wy * 0.55, 5643) - 0.5) / 0.12);
      if (roll(3) > away * (0.03 + 0.66 * group)) continue;
      const tall = Math.min(1, (p.hi - p.lo) / 28),
        broad = roll(1) ** 2.4,
        // flat slabs, lumps, and a head that stands up now and then
        wide = (0.38 + 1.15 * broad) * (0.55 + 0.45 * tall),
        high = wide * (0.5 + 0.42 * roll(2)) * (roll(4) < 0.14 ? 1.5 : 1),
        sunk = 0.14 + 0.34 * roll(5),
        // on the edge, or a good way in on the top
        inn = roll(9) < 0.3 ? 0.25 + 0.75 * roll(6) : -0.05 + 0.13 * roll(6),
        x = p.x - p.nx * inn,
        y = p.y - p.ny * inn;
      if (!this.free(Math.round(y) * this.map.w + Math.round(x))) continue;
      out.push({
        ...{ depth: x + y, X: (x - y) * 32, Y: (x + y) * 16 - p.top + 1.5, lo: p.hi, sunk },
        id: wide > 0.6 ? BOULDERS[Math.floor(roll(7) * 4)] : BOULDERS[1 + Math.floor(roll(7) * 3)],
        ...{ wide: wide * (wide > 0.6 ? 0.85 : 1), tall: high, flip: roll(8) < 0.5 },
      });
    }
  }
  /**
   * Blocks that have broken off a rim over a wall that falls away from the eye: a heap here and there, one
   * great block and what came off it, some half buried further in, some fallen to the ground below.
   */
  private crest({ points, long, id }: Buttress, blocks: Block[]) {
    for (let n = 0; n * 0.5 < long; n++) {
      const s = (n + hash2(id, n, 5601)) * 0.5,
        p = points.find((q) => q.s >= s);
      if (!p || p.strong < 0.5 || hash2(id, n, 5605) > 0.42) continue;
      const wx = p.x + this.map.originX,
        wy = p.y + this.map.originY;
      // long stretches have none
      if (surfaceNoise(wx * 0.55, wy * 0.55, 5603) < 0.5) continue;
      if (hash2(id, n, 5606) > unit((0.22 - (p.nx + p.ny) * 0.707) / 0.4)) continue;
      const many = 1 + Math.floor(5.5 * hash2(id, n, 5607) ** 1.6),
        great = 0.55 + 0.9 * hash2(id, n, 5608);
      for (let k = 0; k < many; k++) {
        const seed = id * 131 + n * 17 + k,
          size = k ? great * (0.18 + 0.45 * hash2(seed, 1, 5609)) : great,
          along = k ? (hash2(seed, 2, 5609) - 0.5) * 0.9 : 0,
          fell = k > 0 && hash2(seed, 3, 5609) < 0.3,
          inn = fell
            ? // clear of what the wall hides
              -(0.033 * (p.hi - p.lo) + 0.1 + 0.4 * hash2(seed, 4, 5609))
            : k
              ? -0.02 + 0.85 * hash2(seed, 4, 5609) ** 2
              : 0.06 + 0.3 * hash2(seed, 4, 5609) ** 2,
          x = p.x - p.nx * inn - p.ny * along,
          y = p.y - p.ny * inn + p.nx * along,
          level = (fell ? p.lo : p.hi) / this.relief.style.step,
          ids = size > 0.5 ? BOULDERS.slice(1) : [...PEBBLES, ...BOULDERS.slice(1)];
        if (
          this.relief.tiles![Math.round(y) * this.map.w + Math.round(x)] !== Math.round(level) ||
          !this.free(Math.round(y) * this.map.w + Math.round(x)) ||
          (!fell && this.rimField.at(Math.round(level), x, y) < -0.04)
        )
          continue;
        blocks.push({
          ...{
            depth: x + y,
            X: (x - y) * 32,
            Y: (x + y) * 16 - level * this.relief.style.step + 1.2,
          },
          ...{
            lo: fell ? p.lo : p.hi,
            sunk: 0.1 + 0.28 * hash2(seed, 5, 5609) * (inn > 0.15 ? 1 : 0.4),
          },
          id: ids[Math.floor(hash2(seed, 6, 5609) * ids.length)],
          wide: size * (0.85 + 0.4 * hash2(seed, 7, 5609)),
          tall: size * (0.8 + 0.3 * hash2(seed, 8, 5609)),
        });
      }
    }
  }
  /** Dry grass and a loose stone here and there along the rim of a top. */
  private growth(b: Buttress, pic: Picture) {
    const { points, long, id } = b;
    for (let n = 0; n * 0.3 < long; n++) {
      if (hash2(id, n, 5591) > 0.3) continue;
      const s = (n + hash2(id, n, 5593)) * 0.3,
        p = points.find((q) => q.s >= s);
      if (!p || p.strong < 0.5) continue;
      const wx = p.x + this.map.originX,
        wy = p.y + this.map.originY;
      // in company, with bare stretches between
      if (surfaceNoise(wx * 0.5, wy * 0.5, 5595) < 0.48) continue;
      for (let k = 0; k < 3; k++) {
        const seed = id * 31 + n * 7 + k;
        if (k && hash2(seed, 1, 5597) < 0.45) continue;
        const inn = 0.1 + 0.3 * hash2(seed, 2, 5597),
          along = (hash2(seed, 3, 5597) - 0.5) * 0.4,
          x = p.x - p.nx * inn - p.ny * along,
          y = p.y - p.ny * inn + p.nx * along;
        if (!this.free(Math.round(y) * this.map.w + Math.round(x))) continue;
        if (this.rimField.at(Math.round(p.hi / this.relief.style.step), x, y) < 0.05) continue;
        const at = [p.hi, x + y] as const;
        this.tuft(
          (x - y) * 32,
          (x + y) * 16 - p.top,
          3.5 + 3.5 * hash2(seed, 4, 5597),
          seed,
          at,
          pic,
        );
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
      // (a block on a rim also hides the lower ground behind it)
      (z >= this.foot[p] - 2 || (this.rim[p] === this.foot[p] && depth < this.near[p])) &&
      // the ground of the top ends at the rim, and nothing of the wall stands up before it
      (z < this.rim[p] - 0.05 || this.rim[p] === this.foot[p]) &&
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
/** The colour of the pixel that is being laid down. */
const rock = [0, 0, 0];
function tint(c: RGB, a: number) {
  for (let n = 0; n < 3; n++) rock[n] += (c[n] - rock[n]) * a;
}
const kindOf = (id: string) => (id[0] === 's' ? 1 : 0);
/** The point `t` of the way from `a` to `b`. */
function between(a: RimPoint, b: RimPoint, t: number): RimPoint {
  const mix = (p: number, q: number) => p + (q - p) * t;
  return {
    ...a,
    ...{ x: mix(a.x, b.x), y: mix(a.y, b.y), s: mix(a.s, b.s) },
    ...{ nx: mix(a.nx, b.nx), ny: mix(a.ny, b.ny), top: mix(a.top, b.top) },
  };
}
const NOTHING: Stretch[] = [],
  /** the sides of a square and its diagonal, each always from the same end */
  SIDES: Readonly<Record<number, readonly [number, number]>> = {
    ...{ 1: [0, 1], 4: [0, 1], 6: [1, 2], 9: [1, 2], 11: [3, 2], 14: [3, 2] },
    ...{ 3: [0, 3], 12: [0, 3], 2: [0, 2], 8: [0, 2] },
  },
  CORNER = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ] as const,
  TRIANGLES = [
    [0, 1, 2],
    [0, 2, 3],
  ] as const;
