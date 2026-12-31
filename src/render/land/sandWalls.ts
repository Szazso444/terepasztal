/**
 * The edge of a step of the sand desert as it is seen. All of it hangs on the line of the crest, which is
 * worked out by columns of the picture:
 *
 *  - The slope (`slide`): a face in shade whose foot wanders, darkest right under the crest, so that the
 *    step can always be told.
 *  - Tongues of sand (`tongue`) that have run down it and out over the lower ground, in groups: narrow at
 *    the crest, a fan at the foot, one side in the light and one in shade. None runs under a rock.
 *  - Rock (`body`): where a step runs through stone (`stoneAt`, slipface.ts) the desert's painted sandstone
 *    stands in it, a few pieces of many sizes one over the other, the upper sand over their backs and
 *    their feet in the sand below. A piece stands only where all of it finds room: none is ever cut.
 *  - Where the step turns away from the camera, a lit lip and a little shade on the ground beyond it.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more. Everything is a function of the seed, the world's position and the levels a few tiles
 * round, and does not ask which chunk is painted.
 */
import { hash2 } from '../../engine/rng';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { slipOf, surfaceAlongRay, type TerrainRelief } from '../terrainRelief';
import type { StoneSheet } from './laid';
import { faceTone, stoneAt } from './slipface';

type RGB = readonly [number, number, number];
const COLD: RGB = [0.76, 0.86, 1.06],
  LIP: RGB = [255, 238, 200],
  LIP_COLD: RGB = [246, 238, 222],
  SHADE: RGB = [112, 72, 44],
  TONGUE_LIT: RGB = [255, 224, 164];

/** What the body of a wall is made of, by the way it looks: to the left, to the front, to the right. */
const PIECES = {
    lit: ['crag_run_l', 'crag_left', 'crag_leaning', 'crag_cleft'],
    front: ['crag_left', 'crag_cleft', 'crag_run_r', 'crag_leaning'],
    shaded: ['crag_run_r', 'crag_cleft', 'crag_leaning', 'crag_left'],
  },
  SMALL = ['ledge_mound', 'crag_boulders', 'dark_boulders'],
  RUBBLE = ['dark_stones', 'dark_boulders', 'rubble', 'dark_stones'];
/**
 * The parts of a body of rock, which overlap: world px from its middle along the rim, how large each is,
 * and how much of its height the upper sand has buried.
 */
const PARTS = [
  [0, 1, 0.12],
  [20, 0.74, 0.28],
  [-22, 0.56, 0.24],
  [37, 0.44, 0.18],
  [-37, 0.24, 0],
] as const;

/** Points a tile the crest's line is worked out by, and columns of it to a world px. */
const GRID = 8,
  FINE = 2;
/** Columns a crest's line may be missing and still go on. */
const GAP = 26;
/** What says which stretches of a crest have no rock. */
const BARE = 5497;
/** What says where the middles of the rocks lie. */
const PLACES = 5560;
/** World px from one place for a tongue of sand to the next. */
const TONGUES = 13;
/** Columns to either side over which it is told how a crest looks. */
const BROAD = 22;
/** World px from one body of rock to the next, on the average: sand has run down between them. */
const PITCH = 138;

/** What the line of a crest is in one column of the picture. */
interface Column {
  /** its place down the picture, the depth (map x + y), the way it faces the camera and the light */
  Y: number;
  d: number;
  front: number;
  side: number;
  hi: number;
  lo: number;
  /** how much stone there is */
  stone: number;
  /** how near the end of a thin spur it is, where the ground runs out: 0 to 1 */
  weak: number;
  /** whether rock may stand there: nothing is built */
  free: boolean;
}
/** A piece of rock that is laid: its frame, its foot, its size, how it leans, and the ground it stands on. */
interface Piece {
  id: string;
  X: number;
  Y: number;
  size: number;
  flip: boolean;
  sunk: number;
  lean: number;
  d: number;
  lo: number;
  hi: number;
  /** the crest over each world px of it from `from` on; none: it lies free on the ground */
  back: readonly number[] | null;
  from: number;
}
interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class SandWalls {
  /** whether any stands on the chunk */
  any = false;
  sheet: StoneSheet | null = null;
  private px = new Float32Array(0);
  /** per pixel: how deep the ground may lie that still shows it, and the heights it lies between */
  private at = new Float32Array(0);
  /** the same of the sand that has slid */
  private slid = new Float32Array(0);
  private slidAt = new Float32Array(0);
  /** the rocks laid last, from the back to the front */
  pieces: readonly Piece[] = [];
  /** the world's place of the picture's own: columns of it, and rows */
  private shift = 0;
  private down = 0;
  private readonly fits = new Map<string, boolean>();
  /** the crests' lines by cell, as long as the land stays: column, then a `Column` by its order */
  private readonly lines = new Map<number, readonly (readonly [number, Column])[]>();
  private map!: LandscapeMap;
  private relief: TerrainRelief | null = null;
  private data!: Uint8ClampedArray;
  private cold = false;

  /** Lays the walls of map rectangle `area` into `pic`; `free` says whether a tile may carry them. */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    pic: Picture,
    free: (tile: number) => boolean,
    cold: boolean,
  ) {
    this.any = false;
    this.pieces = [];
    if (!relief.sandy || !relief.tiles) return;
    if (this.relief !== relief || this.map !== map) {
      this.lines.clear();
      this.fits.clear();
    }
    this.map = map;
    this.relief = relief;
    this.cold = cold;
    this.shift = (map.originX - map.originY) * 32;
    this.down = map.originX + map.originY;
    const columns = new Map<number, Column[]>(),
      { w, h } = map;
    for (let y = Math.max(1, area.y - 5); y < Math.min(h - 2, area.y + area.h + 5); y++)
      for (let x = Math.max(1, area.x - 5); x < Math.min(w - 2, area.x + area.w + 5); x++) {
        const k = y * w + x;
        let own = this.lines.get(k);
        if (!own) this.lines.set(k, (own = this.trace(x, y)));
        if (!own.length) continue;
        const open = free(k) && free(k + 1) && free(k + w) && free(k + w + 1);
        for (const [c, column] of own) {
          column.free = open;
          const list = columns.get(c);
          if (list) list.push(column);
          else columns.set(c, [column]);
        }
      }
    if (!columns.size) return;
    this.any = true;
    const size = pic.width * pic.height;
    if (this.px.length < size * 4) {
      this.px = new Float32Array(size * 4);
      this.at = new Float32Array(size * 3);
      this.slid = new Float32Array(size * 4);
      this.slidAt = new Float32Array(size * 3);
    } else {
      this.px.fill(0, 0, size * 4);
      this.at.fill(0, 0, size * 3);
      this.slid.fill(0, 0, size * 4);
      this.slidAt.fill(0, 0, size * 3);
    }
    const back = (r: { list: readonly Column[] }) => r.list[r.list.length >> 1].d,
      runs = this.runs(columns, true),
      // (a scrap of a line is a dimple where two of them meet)
      lines = this.runs(columns, false).filter((r) => r.list.length > 16),
      real = new Map<number, Column[]>(),
      pieces: Piece[] = [];
    runs.sort((a, b) => back(a) - back(b) || a.first - b.first);
    if (this.sheet) {
      this.data = this.sheet.data;
      for (const r of runs) this.wall(r.first, r.list, pieces);
      pieces.sort((a, b) => a.d - b.d || a.X - b.X || a.size - b.size);
      this.pieces = pieces;
    }
    // the further ones first: what is nearer lies over them
    lines.sort((a, b) => back(a) - back(b) || a.first - b.first);
    for (const { first, list } of lines)
      list.forEach((own, n) => {
        const at = real.get(first + n);
        if (at) at.push(own);
        else real.set(first + n, [own]);
      });
    // nor is a fold so thin that its two sides lie on each other
    for (const [c, all] of real)
      real.set(
        c,
        all.filter(
          (o) =>
            !all.some(
              (q) => q.hi === o.hi && q.front > 0 !== o.front > 0 && Math.abs(q.Y - o.Y) < 9,
            ),
        ),
      );
    const later: (() => void)[] = [];
    for (const { first, list } of lines) later.push(this.slope(first, list, real, pic));
    // the tongues lie over every slope, their own and the one that begins beside it
    for (const draw of later) draw();
    // (a scrap of a line is where two of them meet)
    for (const r of runs) if (r.list.length > 16) this.lip(r.first, r.list, pic);
    for (const p of pieces) this.lay(p, pic);
  }
  /** The slope under the line of a crest from column `first` on; what it returns lays the tongues of sand on it. */
  private slope(
    first: number,
    list: readonly Column[],
    columns: ReadonlyMap<number, readonly Column[]>,
    pic: Picture,
  ): () => void {
    const looks: number[] = [],
      sides: number[] = [],
      rooms: number[] = [];
    // (how a crest looks is told by a stretch of it, and not by one column)
    let sum = 0,
      turn = 0,
      thin = 0,
      n0 = 0,
      n1 = 0;
    for (let n = 0; n < list.length; n++) {
      for (; n1 < list.length && n1 <= n + BROAD; n1++) {
        sum += list[n1].front;
        turn += list[n1].side;
        thin += list[n1].weak;
      }
      for (; n0 < n - BROAD; n0++) {
        sum -= list[n0].front;
        turn -= list[n0].side;
        thin -= list[n0].weak;
      }
      looks.push(sum / (n1 - n0));
      sides.push(turn / (n1 - n0));
      // it runs no further than the next crest below
      let room = Infinity;
      for (const o of columns.get(first + n) ?? [])
        if (o.Y > list[n].Y + 1) room = Math.min(room, o.Y - list[n].Y);
      rooms.push(room);
      const end = (Math.min(n, list.length - 1 - n) + 0.5) / FINE;
      const own = { ...list[n], weak: Math.max(0, thin / (n1 - n0)) };
      this.slide(first + n, own, looks[n], sides[n], end, room, pic);
    }
    return () => this.tongues(first, list, looks, sides, rooms, pic);
  }
  private tongues(
    first: number,
    list: readonly Column[],
    looks: readonly number[],
    sides: readonly number[],
    rooms: readonly number[],
    pic: Picture,
  ) {
    const from = first / FINE + this.shift,
      to = (first + list.length) / FINE + this.shift;
    for (let k = Math.floor(from / TONGUES); k * TONGUES < to; k++) {
      const high = Math.round(list[0].hi),
        X = TONGUES * (k + 0.15 + 0.7 * hash2(k, high, this.map.seed + 5481)) - this.shift,
        n = Math.floor(X * FINE - first),
        own = list[n];
      if (!own || own.stone > 0.6 || own.weak > 0.3 || looks[n] < 0.22) continue;
      if (Math.min(n, list.length - n) < 14 * FINE) continue;
      const roll = (q: number) => hash2(k * 7 + q, high, this.map.seed + 5483 + q),
        along = X + this.shift,
        d = own.d + this.down,
        // they gather where the crest gives way
        many = unit((surfaceNoise(along / 47 + own.hi, d * 0.06, 5461) - 0.3) / 0.34);
      if (roll(0) > 0.05 + 0.85 * many) continue;
      const size = roll(1) ** 1.6,
        long = (own.hi - own.lo + 5 + 14 * size) * (0.75 + 0.25 * many),
        wide = (7 + 9 * size) * (0.8 + 0.4 * roll(2)),
        lean = Math.max(-1.1, Math.min(1.1, (-0.8 * sides[n]) / (looks[n] + 0.7)));
      const end = X + lean * long;
      let room = Infinity;
      for (
        let q = Math.max(0, Math.floor((Math.min(X, end) - wide) * FINE - first));
        q < Math.min(list.length, (Math.max(X, end) + wide) * FINE - first);
        q++
      )
        room = Math.min(room, rooms[q] + list[q].Y - own.Y);
      if (long > room - 3) continue;
      if (
        this.pieces.some(
          (p) =>
            Math.min(X, end) - wide - 3 < p.X + this.half(p) &&
            Math.max(X, end) + wide + 3 > p.X - this.half(p) &&
            Math.abs(p.Y - own.Y) < 46,
        )
      )
        continue;
      this.tongue(
        first,
        list,
        own,
        X,
        long,
        wide,
        lean,
        0.45 + 0.55 * unit(0.5 - sides[n] * 0.5),
        pic,
      );
    }
  }
  private half(p: Piece) {
    return (this.sheet!.frames[p.id].w * p.size) / this.sheet!.resolution / 2;
  }
  /**
   * One tongue of sand from the crest at `X`, `long` world px down and `wide` to either side at its foot: its left
   * side is in the light, its right one in shade, and it lies a little over the ground, on which its toe
   * throws a thin shade.
   */
  private tongue(
    first: number,
    list: readonly Column[],
    own: Column,
    X: number,
    long: number,
    wide: number,
    lean: number,
    away: number,
    pic: Picture,
  ) {
    const cold = this.cold ? 1 : 0,
      seed = X + this.shift,
      px = 1 / pic.scale,
      x0 = Math.min(X, X + lean * long) - wide - 3,
      x1 = Math.max(X, X + lean * long) + wide + 3,
      // half its width `t` of the way down; its foot is round
      half = (t: number) =>
        t <= 0 || t >= 1
          ? 0
          : (1 + (wide - 1) * t) * (t < 0.8 ? 1 : Math.sqrt(1 - ((t - 0.8) / 0.2) ** 2)),
      depth = own.d + long / 16 + 0.7;
    for (
      let i = Math.max(0, Math.floor((x0 - pic.left) * pic.scale));
      i < Math.min(pic.width, (x1 - pic.left) * pic.scale);
      i++
    ) {
      const at = pic.left + (i + 0.5) * px,
        rim = list[Math.floor(at * FINE - first)],
        top = Math.max(rim ? rim.Y + 1 : own.Y, own.Y);
      for (
        let j = Math.max(0, Math.floor((top - pic.top) * pic.scale));
        j < Math.min(pic.height, (own.Y + long + 3 - pic.top) * pic.scale);
        j++
      ) {
        const y = pic.top + (j + 0.5) * px - own.Y,
          // the foot is ragged: it runs out in lobes
          t = y / (long * (0.78 + 0.44 * surfaceNoise((at + this.shift) / 4.2, seed, 5489))),
          u = at - X - lean * y + 1.6 * (surfaceNoise(seed + y / 6, 3.3, 5485) - 0.5) * t,
          w = half(t) * (0.72 + 0.56 * surfaceNoise(seed + (u > 0 ? 9 : 0), y / 3.6, 5487)),
          cover =
            Math.min(1, Math.max(0, (w - Math.abs(u)) * pic.scale * 0.8 + 0.5)) * (w > 0 ? 1 : 0),
          p = j * pic.width + i,
          o = [depth, own.lo, own.hi] as const;
        // the shade under its toe and its right side
        const v = half(t - 1.3 / long),
          under =
            v > 0 ? Math.min(1, Math.max(0, (v - Math.abs(u - 1.2)) * pic.scale * 0.8 + 0.5)) : 0;
        if (under > 0 && cover < 1) {
          faceTone(0.2 + 0.3 * t, away, cold, tone);
          lay(this.slid, this.slidAt, p, tone, under * 0.4 * unit((t - 0.25) / 0.3), ...o);
        }
        if (cover <= 0) continue;
        const across = u / w,
          // light, body and shade, each a flat tone
          lit = Math.min(1, Math.max(0, (-0.42 - across) * w * pic.scale * 0.5 + 0.5)),
          dim = Math.min(1, Math.max(0, (across - 0.36) * w * pic.scale * 0.5 + 0.5));
        faceTone(Math.min(1, 0.4 + 0.5 * t - 0.17 * dim), away, cold, tone);
        for (let n = 0; n < 3; n++)
          tone[n] += (TONGUE_LIT[n] * (1 - 0.1 * cold) - tone[n]) * (0.34 + 0.2 * t) * lit;
        lay(this.slid, this.slidAt, p, tone, cover * 0.9 * unit((y - 1) / 6), ...o);
      }
    }
  }

  private readonly field = new Float32Array((GRID + 1) ** 2);
  private readonly thin = new Float32Array((GRID + 1) ** 2);
  /** The lines of the crests of stone between the four tiles from (i, j), by columns. */
  private trace(i: number, j: number): [number, Column][] {
    const { map, field, thin } = this,
      relief = this.relief!,
      { w, h } = map,
      t = relief.moundless ?? relief.tiles!,
      k = j * w + i,
      four = [t[k], t[k + 1], t[k + w], t[k + w + 1]],
      low = Math.min(...four),
      high = Math.max(...four),
      out: [number, Column][] = [];
    // the crest swings, and may run through a cell that is all of one level
    if (low === high && !relief.uneven?.[k]) return out;
    let from = low,
      to = high;
    for (let b = -1; b < 3; b++)
      for (let a = -1; a < 3; a++) {
        const v = t[Math.max(0, Math.min(h - 1, j + b)) * w + Math.max(0, Math.min(w - 1, i + a))];
        from = Math.min(from, v);
        to = Math.max(to, v);
      }
    const { sandy } = relief;
    if (!(sandy![k] || sandy![k + 1] || sandy![k + w] || sandy![k + w + 1])) return out;
    const all = sandy![k] && sandy![k + 1] && sandy![k + w] && sandy![k + w + 1];
    const { step } = relief.style,
      N = GRID + 1;
    for (let l = from + 1; l <= to; l++) {
      // tiles inside the crest of level `l`, below 0 outside
      for (let b = 0; b < N; b++)
        for (let a = 0; a < N; a++) {
          const x = i + Math.min(a / GRID, 0.9999),
            y = j + Math.min(b / GRID, 0.9999),
            slip = slipOf(relief, w, h, x, y);
          // (where no face of this level is told of, none of its crest is)
          let own = NaN,
            weak = 0;
          if (slip)
            for (let n = 0; n < slip.count; n++) {
              const s = slip.sides[n];
              if (!s.mound && s.level === l) {
                own = (s.t - 1) * s.wide;
                weak = s.weak;
              }
            }
          field[b * N + a] = own;
          thin[b * N + a] = weak;
        }
      for (let b = 0; b < GRID; b++)
        for (let a = 0; a < GRID; a++) {
          const o = b * N + a,
            c = [field[o], field[o + 1], field[o + N + 1], field[o + N]];
          if (Number.isNaN(c[0] + c[1] + c[2] + c[3])) continue;
          if (Math.min(...c) > 0 || Math.max(...c) <= 0) continue;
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
            const gx = c[1] + c[2] - c[0] - c[3],
              gy = c[3] + c[2] - c[0] - c[1],
              g = Math.hypot(gx, gy) || 1,
              nx = -gx / g,
              ny = -gy / g,
              stone = all
                ? stoneAt(
                    (ends[0] + ends[2]) / 2 + map.originX,
                    (ends[1] + ends[3]) / 2 + map.originY,
                    l,
                  )
                : 0;
            let [X0, D0, X1, D1] = [
              (ends[0] - ends[1]) * 32 * FINE,
              ends[0] + ends[1],
              (ends[2] - ends[3]) * 32 * FINE,
              ends[2] + ends[3],
            ];
            if (X0 > X1) [X0, D0, X1, D1] = [X1, D1, X0, D0];
            for (let n = Math.ceil(X0 - 0.5); n + 0.5 < X1; n++) {
              const d = D0 + ((D1 - D0) * (n + 0.5 - X0)) / (X1 - X0);
              out.push([
                n,
                {
                  ...{ Y: d * 16 - l * step, d, front: nx + ny, side: ny - nx },
                  ...{ hi: l * step, lo: (l - 1) * step, stone, weak: thin[o], free: true },
                },
              ]);
            }
          }
        }
    }
    return out;
  }

  /** The columns that hang together, from left to right. */
  private runs(columns: ReadonlyMap<number, Column[]>, turns: boolean) {
    const open: { first: number; list: Column[] }[] = [];
    for (const c of [...columns.keys()].sort((a, b) => a - b))
      for (const own of columns.get(c)!) {
        const run = open.find(({ first, list }) => {
          const last = list[list.length - 1];
          return (
            first + list.length === c &&
            last.hi === own.hi &&
            Math.abs(last.Y - own.Y) < 4 &&
            // where the line turns back at a corner another begins
            (!turns || last.front > 0 === own.front > 0)
          );
        });
        if (run) run.list.push(own);
        else open.push({ first: c, list: [own] });
      }
    // where the line slips through between two cells the runs are one
    for (let k = 0; k < open.length; k++) {
      const own = open[k];
      for (;;) {
        const last = own.list[own.list.length - 1],
          next = own.first + own.list.length,
          far = (o: (typeof open)[number]) => o.first - next,
          on = open.findIndex(
            (o) =>
              o !== own &&
              far(o) >= 0 &&
              far(o) <= GAP &&
              o.list[0].hi === last.hi &&
              Math.abs(o.list[0].Y - last.Y) < 5 + far(o) * 0.5 &&
              last.front > 0 === o.list[0].front > 0,
          );
        if (on < 0) break;
        const other = open[on],
          to = other.list[0],
          many = far(other);
        for (let n = 1; n <= many; n++) {
          const t = n / (many + 1);
          own.list.push({
            ...last,
            Y: last.Y + (to.Y - last.Y) * t,
            d: last.d + (to.d - last.d) * t,
            free: last.free && to.free,
          });
        }
        own.list.push(...other.list);
        open.splice(on, 1);
        if (on < k) k--;
      }
    }
    return open;
  }

  /**
   * The slope under the crest in column `c` of the picture. `end` world px from there the line ends, and the
   * slope has run out; `looks` and `side` are how far it faces the camera and the sun there, and `room` is how far
   * down the next crest lies.
   */
  private slide(
    c: number,
    own: Column,
    looks: number,
    side: number,
    end: number,
    room: number,
    pic: Picture,
  ) {
    const X = (c + 0.5) / FINE,
      i = Math.floor((X - pic.left) * pic.scale),
      front = unit((looks - 0.02) / 0.4);
    if (i < 0 || i >= pic.width || front <= 0) return;
    const part = (pic.scale / FINE) * front * unit(end / 5),
      out = unit(end / 26),
      along = X + this.shift,
      d = own.d + this.down,
      rise = own.hi - own.lo,
      bow = unit((surfaceNoise(along / 47 + own.hi, d * 0.06, 5461) - 0.28) / 0.4),
      wave = surfaceNoise(along / 13, d * 0.05 + own.hi, 5463),
      reach = Math.min((rise + 3 + 9 * bow + 13 * wave) * (0.45 + 0.55 * out), room + 1),
      // some of it lies loose and light, a clean slip is deep in shade
      steep = unit((surfaceNoise(along / 38 - 7, d * 0.06 + own.hi, 5467) - 0.32) / 0.3),
      away = 0.45 + 0.55 * unit(0.5 - side * 0.5),
      kept = out * (1 - 0.8 * own.weak),
      thick = (0.6 + 0.38 * steep) * (0.7 + 0.3 * away) * (1 - 0.3 * own.stone) * kept,
      y0 = own.Y - 0.5 / pic.scale,
      j1 = Math.min(pic.height, Math.ceil((own.Y + reach - pic.top) * pic.scale));
    for (let j = Math.max(0, Math.floor((y0 - pic.top) * pic.scale)); j < j1; j++) {
      const y = pic.top + (j + 0.5) / pic.scale - own.Y,
        q = Math.max(0, y) / reach,
        // the crest is as sharp as a pixel lets it be, and no stair
        edge = Math.min(1, Math.max(0, y * pic.scale + 0.5)),
        left = 1 - unit((q - 0.55) / 0.45),
        // the shade right under the crest is there whatever lies below it
        contact = 0.72 * (1 - unit((y - 1) / 7)) * (1 - 0.7 * own.weak);
      faceTone(Math.min(1, 0.06 + q * 0.9 + 0.22 * (1 - steep)), away, this.cold ? 1 : 0, tone);
      lay(
        ...([this.slid, this.slidAt, j * pic.width + i, tone] as const),
        ...([
          Math.min(1, part * edge * Math.max(thick * left, contact)),
          own.d + reach / 16 + 0.6,
        ] as const),
        ...([own.lo, own.hi] as const),
      );
    }
  }
  /** Lays the slid sand at pixel `p` over `color`; the rest as for `over`. */
  slideOver(p: number, depth: number, z: number, color: number[], share: number) {
    const a = this.slid[p * 4 + 3] * share;
    if (a <= 0) return;
    const { slid, slidAt } = this;
    // on the slope and on the ground before it, and nowhere else
    if (z < slidAt[p * 3 + 1] - 1 || z > slidAt[p * 3 + 2] + 0.5 || depth > slidAt[p * 3]) return;
    for (let c = 0; c < 3; c++) color[c] = color[c] * (1 - a) + slid[p * 4 + c] * share;
  }

  /** The rocks along the run `list`: they are set out by the world's columns, so they stay whatever part is painted. */
  private wall(first: number, list: readonly Column[], out: Piece[]) {
    const from = first / FINE + this.shift,
      to = (first + list.length) / FINE + this.shift,
      at = (X: number): Column | undefined => list[Math.floor(X * FINE - first)];
    for (let n = Math.floor(from / PITCH) - 1; n * PITCH < to + PITCH; n++) {
      const roll = (q: number) => this.roll(n, q, list[0]),
        middle =
          PITCH * (n + 0.9 * hash2(n, Math.round(list[0].hi), this.map.seed + PLACES)) - this.shift,
        way = roll(1) < 0.5 ? 1 : -1,
        // one in some is a landmark that stands over the rim
        tall = roll(2) < 0.09,
        whole = 0.86 + 0.3 * roll(3);
      // here and there the crest is bare for a long way
      if (hash2(n, Math.round(list[0].hi), this.map.seed + BARE) < 0.3) continue;
      PARTS.forEach(([off, part, buried], q) => {
        const X = middle + way * off * whole,
          c = at(X);
        if (!c || c.stone < 0.25 || (q > 2 && roll(4 + q) < 0.25)) return;
        const names = PIECES[c.side > 0.4 ? 'lit' : c.side < -0.4 ? 'shaded' : 'front'],
          from = part < 0.4 ? SMALL : names,
          id = from[Math.floor(roll(8 + q) * from.length)];
        this.stand(
          ...([id, X, 52 * part * whole * (tall && !q ? 1.2 : 1)] as const),
          ...([
            tall && !q ? 0.66 : 0.86 - buried,
            roll(12 + q) < 0.5 && !id.includes('run_'),
          ] as const),
          ...([0.1 + 0.1 * roll(17 + q), at, tall && !q, out] as const),
        );
      });
      for (let q = 0; q < 7; q++) this.rubble(n, q, middle + (roll(23 + q) - 0.5) * 122, at, out);
    }
  }
  private roll(n: number, q: number, { hi }: Column) {
    return hash2(n * 41 + q, Math.round(hi) + q * 3, this.map.seed + 5601 + q);
  }
  /**
   * Stands piece `id`, `wide` world px across, in the crest at `X`, or as near and as large as all of it finds
   * room: the crest runs on over its whole width, and no ground stands before it.
   */
  private stand(
    id: string,
    X: number,
    wide: number,
    under: number,
    flip: boolean,
    sunk: number,
    at: (X: number) => Column | undefined,
    tall: boolean,
    out: Piece[],
  ) {
    const f = this.sheet!.frames[id];
    if (!f) return;
    for (const size of [1, 0.78, 0.6])
      for (const step of [0, 0.2, -0.2, 0.4, -0.4, 0.7, -0.7]) {
        const w = wide * size,
          x = X + step * w,
          c = at(x);
        if (!c || !c.free || c.front < 0.1 || c.stone < 0.15 || c.weak > 0.75) continue;
        const from = Math.floor(x - w / 2) - 1,
          back: number[] = [];
        let whole = true;
        for (let n = 0; n <= Math.ceil(w) + 2 && whole; n++) {
          const own = at(from + n + 0.5);
          whole = !!own && own.free && own.front > 0.03;
          if (own) back.push(own.Y);
        }
        if (!whole) continue;
        const high = (f.h * w) / f.w;
        // a sliver over the sand is no rock
        if (high * under < 13) continue;
        const l = at(x - w * 0.32)!,
          m = at(x + w * 0.32)!,
          lean = Math.max(-0.5, Math.min(0.5, ((m.Y - l.Y) / (w * 0.64)) * 0.4)),
          p: Piece = {
            ...{ id, X: x, Y: c.Y + high * under, size: (w * this.sheet!.resolution) / f.w },
            ...{ flip, sunk, lean, d: c.d + 0.3, lo: c.lo, hi: c.hi },
            ...{ back: tall ? null : back, from },
          };
        if (!this.seen(p, w, high)) continue;
        out.push(p);
        return;
      }
  }
  private rubble(
    n: number,
    q: number,
    X: number,
    at: (X: number) => Column | undefined,
    out: Piece[],
  ) {
    const c = at(X);
    if (!c || !c.free || c.front < 0.2 || c.stone < 0.3) return;
    const roll = (k: number) => this.roll(n, 30 + q * 5 + k, c),
      id = RUBBLE[Math.floor(roll(1) * RUBBLE.length)],
      f = this.sheet!.frames[id];
    if (!f || roll(0) < 0.3) return;
    const down = 7 + 9 * roll(2),
      size = 0.36 + 0.34 * roll(3),
      w = (f.w / this.sheet!.resolution) * size,
      p: Piece = {
        ...{ id, X, Y: c.Y + c.hi - c.lo + 5 + down, size, flip: roll(4) < 0.5, sunk: 0.12 },
        ...{ lean: 0, d: c.d + down / 16 + 0.3, lo: c.lo, hi: c.lo, back: null, from: 0 },
      };
    if (this.seen(p, w, (f.h * w) / f.w)) out.push(p);
  }
  /** Whether nothing stands before piece `p`, `w` by `h` world px, and it stands on its own ground. */
  private seen(p: Piece, w: number, h: number) {
    const key = `${Math.round(p.X * 4)} ${Math.round(p.Y * 4)} ${Math.round(w * 4)}`;
    let known = this.fits.get(key);
    if (known !== undefined) return known;
    known = true;
    const { map, relief } = this;
    for (let q = 0; q < 15 && known; q++) {
      const X = p.X + ((q % 5) / 4 - 0.5) * w,
        Y = p.Y - h * p.sunk * 0.5 - (Math.floor(q / 5) / 2) * h * (1 - p.sunk),
        bx = X / 64 + Y / 32,
        by = Y / 32 - X / 64,
        z = surfaceAlongRay(map, relief!, bx, by, 4),
        depth = bx + by + z / 16;
      // its foot is on the lower ground, and what is seen about it lies behind it
      if (z > p.lo + 1.5 && depth > p.d + 0.45) known = false;
      if (q < 5 && Math.abs(z - p.lo) > 3 && p.back === null && p.hi === p.lo) known = false;
      if (z < p.lo - 2) known = false;
    }
    this.fits.set(key, known);
    return known;
  }
  /** Lays piece `p` with its foot in the sand, and the shade it throws from there to the right. */
  private lay(p: Piece, pic: Picture) {
    const f = this.sheet!.frames[p.id],
      { X, Y, size, lean, back, from } = p,
      s = this.sheet!.resolution / size,
      wide = f.w / s,
      high = f.h / s,
      x0 = X - wide / 2,
      y0 = Y - high * (1 - p.sunk),
      r = (0.5 * s) / pic.scale,
      // the line the sand lies up to at its foot
      foot = (at: number) =>
        Y + lean * (at - X) - 4.4 * surfaceNoise((at + this.shift) / 7, p.lo + size, 5607) - 0.5;
    // one shade: it begins under the foot and thins out to the lee
    const a = wide * 0.56,
      b = Math.max(1.6, high * 0.15);
    for (
      let i = Math.max(0, Math.floor((X - a - pic.left) * pic.scale));
      i < Math.min(pic.width, (X + a * 1.7 - pic.left) * pic.scale);
      i++
    ) {
      const at = pic.left + (i + 0.5) / pic.scale,
        u = (at - X - a * 0.3) / (a * 1.3),
        line = foot(Math.min(at, X + wide * 0.4)) - 1.2;
      if (u * u >= 1) continue;
      const deep = b * Math.sqrt(1 - u * u);
      for (
        let j = Math.max(0, Math.floor((line - deep - pic.top) * pic.scale));
        j < Math.min(pic.height, (line + deep - pic.top) * pic.scale);
        j++
      ) {
        const v = (pic.top + (j + 0.5) / pic.scale - line) / b,
          far = Math.hypot(u, v);
        if (far < 1)
          this.put(j * pic.width + i, SHADE, 0.42 * unit((1 - far) / 0.75), p.d + 0.5, p.lo, p.hi);
      }
    }
    const reach = Math.abs(lean) * wide * 0.5;
    for (
      let j = Math.max(0, Math.floor((y0 - reach - pic.top) * pic.scale));
      j < Math.min(pic.height, (Y + 2 + reach - pic.top) * pic.scale);
      j++
    )
      for (
        let i = Math.max(0, Math.floor((x0 - pic.left) * pic.scale));
        i < Math.min(pic.width, (x0 + wide - pic.left) * pic.scale + 1);
        i++
      ) {
        const at = pic.left + (i + 0.5) / pic.scale,
          across = (at - x0) * s,
          v = (pic.top + (j + 0.5) / pic.scale - y0 - lean * (at - X)) * s;
        this.read(f, f.x + (p.flip ? f.w - across : across), r, v, r);
        if (got[3] <= 0.02) continue;
        const y = pic.top + (j + 0.5) / pic.scale;
        // the sand lies up its foot, and over its back
        let a = got[3] * unit((foot(at) - y) / 1.6 + 0.5);
        if (back) {
          const rim =
            back[Math.max(0, Math.min(back.length - 1, Math.floor(at - from)))] +
            0.6 -
            3.4 * surfaceNoise((at + this.shift) / 5 + 7, p.lo, 5609);
          a *= unit((y - rim) / 1.4 + 0.5);
        }
        if (a <= 0) continue;
        for (let n = 0; n < 3; n++) tone[n] = (got[n] / got[3]) * (this.cold ? COLD[n] : 1);
        // it was looked at whether it is seen (`seen`): nothing cuts it here
        this.put(j * pic.width + i, tone, a, a > 0.3 ? 1e6 : p.d + 0.5, a > 0.3 ? -9 : p.lo, 1e6);
      }
  }
  /** The mean of a piece about (u, v), `du` and `dv` texels to every side, into `got`: colour times cover, and cover. */
  private read(f: StoneSheet['frames'][string], u: number, du: number, v: number, dv: number) {
    const { data } = this,
      wide = this.sheet!.width;
    got.fill(0);
    let n = 0;
    for (let y = Math.max(0, Math.round(v - dv)); y < Math.max(v - dv + 1, v + dv); y++)
      for (let x = Math.round(u - du); x < Math.max(u - du + 1, u + du); x++) {
        n++;
        if (x < f.x || x >= f.x + f.w || y >= f.h) continue;
        const k = ((f.y + y) * wide + x) * 4,
          a = data[k + 3] / 255;
        for (let c = 0; c < 3; c++) got[c] += data[k + c] * a;
        got[3] += a;
      }
    if (n) for (let c = 0; c < 4; c++) got[c] /= n;
  }
  private put(p: number, color: readonly number[], a: number, d: number, lo: number, hi: number) {
    // where two lie over each other it is seen wherever either of them is
    const { at } = this,
      known = at[p * 3] > 0;
    lay(
      ...([this.px, at, p, color, a, d] as const),
      ...(known
        ? ([Math.min(lo, at[p * 3 + 1]), Math.max(hi, at[p * 3 + 2])] as const)
        : ([lo, hi] as const)),
    );
  }
  /** The lit lip of a step that turns away, and the shade it throws on the lower ground beyond. */
  private lip(first: number, list: readonly Column[], pic: Picture) {
    for (let n = 0; n < list.length; n++) {
      const c = list[n],
        X = (first + n + 0.5) / FINE,
        i = Math.floor((X - pic.left) * pic.scale),
        away = unit((0.1 - c.front) / 0.4);
      if (i < 0 || i >= pic.width || away <= 0) continue;
      const worn = unit(
          (surfaceNoise((X + this.shift) / 60 + 9, (c.d + this.down) * 0.12 + c.hi, 5615) - 0.36) /
            0.3,
        ),
        part = (pic.scale / FINE) * away,
        band = (from: number, to: number, k: RGB, a: number, end = a) => {
          const v0 = (c.Y + from - pic.top) * pic.scale,
            v1 = (c.Y + to - pic.top) * pic.scale;
          for (let j = Math.max(0, Math.floor(v0)); j < Math.min(pic.height, v1); j++) {
            const t = Math.max(0, Math.min(1, (j + 0.5 - v0) / (v1 - v0)));
            this.put(
              j * pic.width + i,
              k,
              Math.min(1, (Math.min(j + 1, v1) - Math.max(j, v0)) * part * (a + (end - a) * t)),
              c.d,
              c.lo,
              c.hi,
            );
          }
        };
      band(-6, -0.4, SHADE, 0, 0.14 + 0.08 * worn);
      band(-0.3, 0.4, this.cold ? LIP_COLD : LIP, 0.24);
    }
  }

  /**
   * Lays the rock and the lips at pixel `p` over `color`, unless the ground there, at map depth `depth`
   * (x + y) and height `z`, lies nearer the camera.
   */
  over(p: number, depth: number, z: number, color: number[], share: number) {
    const a = this.px[p * 4 + 3];
    if (a <= 0) return;
    const { at, px } = this;
    if (z < at[p * 3 + 1] - 2 || z > at[p * 3 + 2] + 2 || depth > at[p * 3]) return;
    for (let c = 0; c < 3; c++) color[c] = color[c] * (1 - a * share) + px[p * 4 + c] * share;
  }
}
/** Lays `color` over pixel `p` of `px`; what covers most says between which heights and how near it is seen. */
function lay(
  px: Float32Array,
  at: Float32Array,
  p: number,
  color: readonly number[],
  a: number,
  d: number,
  lo: number,
  hi: number,
) {
  if (a <= 0) return;
  const o = p * 4;
  for (let c = 0; c < 3; c++) px[o + c] = px[o + c] * (1 - a) + color[c] * a;
  px[o + 3] = px[o + 3] * (1 - a) + a;
  if (a > 0.3 || !at[p * 3]) {
    at[p * 3] = Math.max(at[p * 3], d);
    at[p * 3 + 1] = lo;
    at[p * 3 + 2] = hi;
  }
}
const got = [0, 0, 0, 0],
  tone = [0, 0, 0],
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
