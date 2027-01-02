/**
 * Rock in the steps of the sand desert, and the lines of their crests. Where a step runs through stone
 * (`stoneAt`, slipface.ts) the desert's painted sandstone is the bedrock of it: a row of pieces that overlap
 * into one low cliff, its top level with the upper ground, whose sand lies over its back edge, and its foot
 * in the sand below. A piece stands only where all of it finds room: none is ever cut. The step itself,
 * its face, its lip and its shade, is sandEdge.ts.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more. Everything is a function of the seed, the world's position and the levels a few tiles
 * round, and does not ask which chunk is painted.
 */
import { hash2 } from '../../engine/rng';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { reliefHeight, slipOf, surfaceAlongRay, type TerrainRelief } from '../terrainRelief';
import type { StoneSheet } from './laid';
import { SandEdge, type Edge } from './sandEdge';
import { stoneAt } from './slipface';

type RGB = readonly [number, number, number];
const COLD: RGB = [0.76, 0.86, 1.06],
  SHADE: RGB = [112, 72, 44];

/** What the body of a wall is made of, by the way it looks: to the left, to the front, to the right. */
const PIECES = {
    lit: ['crag_run_l', 'crag_left', 'crag_leaning', 'crag_cleft'],
    front: ['crag_left', 'crag_cleft', 'crag_run_r', 'crag_leaning'],
    shaded: ['crag_run_r', 'crag_cleft', 'crag_leaning', 'crag_left'],
  },
  SMALL = ['ledge_mound', 'crag_boulders', 'dark_boulders'],
  RUBBLE = ['dark_stones', 'dark_boulders', 'rubble', 'dark_stones'];
/**
 * The parts of a body of rock, which overlap into one cliff: world px from its middle along the rim, and how
 * large each is.
 */
const PARTS = [
  [0, 1],
  [25, 0.9],
  [-26, 0.84],
  [48, 0.72],
  [-46, 0.6],
  [66, 0.44],
] as const;
/** World px the largest is wide. */
const LARGE = 42;

/** Points a tile the crest's line is worked out by, and columns of it to a world px. */
const GRID = 6,
  FINE = 2;
/** Columns a crest's line may be missing and still go on. */
const GAP = 26;
/** What says which stretches of a crest have no rock. */
const BARE = 5497;
/** What says where the middles of the rocks lie. */
const PLACES = 5560;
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
  /** the season's tint of the ground, which the rock in it takes too (winter has its own) */
  tint = 0xffffff;
  private px = new Float32Array(0);
  /** per pixel: how deep the ground may lie that still shows it, and the heights it lies between */
  private at = new Float32Array(0);
  /** the steps themselves */
  readonly edge = new SandEdge();
  /** their lines by cell, as `lines` */
  private readonly edges = new Map<number, Edge[]>();
  /** the rocks laid last, from the back to the front */
  pieces: readonly Piece[] = [];
  /** the world's column of the picture's own */
  private shift = 0;
  private readonly fits = new Map<string, boolean>();
  /** the crests' lines by cell, as long as the land stays: column, then a `Column` by its order */
  private readonly lines = new Map<number, readonly (readonly [number, Column])[]>();
  private map!: LandscapeMap;
  private relief: TerrainRelief | null = null;
  /** the same land without the small dunes, which have no step about them */
  private flat!: TerrainRelief;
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
      this.edges.clear();
      this.fits.clear();
      this.flat = { ...relief, tiles: relief.moundless ?? relief.tiles };
    }
    this.map = map;
    this.relief = relief;
    this.cold = cold;
    this.shift = (map.originX - map.originY) * 32;
    const columns = new Map<number, Column[]>(),
      edges: Edge[] = [],
      { w, h } = map;
    for (let y = Math.max(1, area.y - 5); y < Math.min(h - 2, area.y + area.h + 5); y++)
      for (let x = Math.max(1, area.x - 5); x < Math.min(w - 2, area.x + area.w + 5); x++) {
        const k = y * w + x;
        let own = this.lines.get(k);
        if (!own) this.lines.set(k, (own = this.trace(x, y)));
        if (!own.length) continue;
        // (a step marks little more than a tile about it)
        if (x > area.x - 4 && y > area.y - 4 && x < area.x + area.w + 3 && y < area.y + area.h + 3)
          edges.push(...this.edges.get(k)!);
        const open = free(k) && free(k + 1) && free(k + w) && free(k + w + 1);
        for (const [c, column] of own) {
          column.free = open;
          const list = columns.get(c);
          if (list) list.push(column);
          else columns.set(c, [column]);
        }
      }
    this.edge.any = false;
    if (!columns.size) return;
    this.edge.begin(edges, (e) => this.about(e), pic, map.originX, map.originY, cold);
    this.any = true;
    const size = pic.width * pic.height;
    if (this.px.length < size * 4) {
      this.px = new Float32Array(size * 4);
      this.at = new Float32Array(size * 3);
    } else {
      this.px.fill(0, 0, size * 4);
      this.at.fill(0, 0, size * 3);
    }
    const back = (r: { list: readonly Column[] }) => r.list[r.list.length >> 1].d,
      runs = this.runs(columns, true),
      pieces: Piece[] = [];
    runs.sort((a, b) => back(a) - back(b) || a.first - b.first);
    if (this.sheet) {
      this.data = this.sheet.data;
      for (const r of runs) this.wall(r.first, r.list, pieces);
      pieces.sort((a, b) => a.d - b.d || a.X - b.X || a.size - b.size);
      this.pieces = pieces;
    }
    for (const p of pieces) this.lay(p, pic);
  }
  /** The pieces of crests in the cells about `e`. */
  private about(e: Edge) {
    const { w, h } = this.map,
      i = Math.floor((e.ax + e.bx) / 2),
      j = Math.floor((e.ay + e.by) / 2),
      out: Edge[] = [];
    for (let y = Math.max(1, j - 1); y <= Math.min(h - 3, j + 1); y++)
      for (let x = Math.max(1, i - 1); x <= Math.min(w - 3, i + 1); x++) {
        const k = y * w + x;
        if (!this.lines.has(k)) this.lines.set(k, this.trace(x, y));
        out.push(...(this.edges.get(k) ?? NONE));
      }
    return out;
  }

  private readonly field = new Float32Array((GRID + 1) ** 2);
  /** The lines of the crests of stone between the four tiles from (i, j), by columns. */
  private trace(i: number, j: number): [number, Column][] {
    const { map, field } = this,
      relief = this.relief!,
      { w, h } = map,
      t = relief.moundless ?? relief.tiles!,
      k = j * w + i,
      four = [t[k], t[k + 1], t[k + w], t[k + w + 1]],
      low = Math.min(...four),
      high = Math.max(...four),
      out: [number, Column][] = [],
      edges: Edge[] = [];
    this.edges.set(k, edges);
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
      N = GRID + 1,
      mine = [sandy![k], sandy![k + 1], sandy![k + w], sandy![k + w + 1]].map((v) => (v ? 1 : 0));
    // the crest is where the ground leaves its level
    const levelAt = (x: number, y: number) => reliefHeight(map, this.flat, x, y) / step;
    for (let b = 0; b < N; b++)
      for (let a = 0; a < N; a++)
        field[b * N + a] = levelAt(i + Math.min(a / GRID, 0.9999), j + Math.min(b / GRID, 0.9999));
    const slip = slipOf(relief, w, h, i + 0.5, j + 0.5);
    for (let l = from + 1; l <= to; l++) {
      const line = l - 0.03;
      let weak = 0;
      if (slip)
        for (let n = 0; n < slip.count; n++)
          if (!slip.sides[n].mound && slip.sides[n].level === l) weak = slip.sides[n].weak;
      for (let b = 0; b < GRID; b++)
        for (let a = 0; a < GRID; a++) {
          const o = b * N + a,
            c = [field[o], field[o + 1], field[o + N + 1], field[o + N]].map((v) => v - line);
          if (Math.min(...c) > 0 || Math.max(...c) <= 0) continue;
          for (const tri of TRIANGLES) {
            const ends: number[] = [];
            for (let e = 0; e < 3; e++) {
              const p = tri[e],
                q = tri[(e + 1) % 3];
              if (c[p] > 0 === c[q] > 0) continue;
              // (the ground is level on its one side, so the place is found by halves)
              let from = 0,
                to = 1;
              for (let n = 0; n < 6; n++) {
                const t = (from + to) / 2,
                  up =
                    levelAt(
                      i + (a + CORNER[p][0] + (CORNER[q][0] - CORNER[p][0]) * t) / GRID,
                      j + (b + CORNER[p][1] + (CORNER[q][1] - CORNER[p][1]) * t) / GRID,
                    ) > line;
                if (up === c[p] > 0) from = t;
                else to = t;
              }
              const f = (from + to) / 2;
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
            const falls = this.falls((ends[0] + ends[2]) / 2, (ends[1] + ends[3]) / 2, nx, ny, l);
            if (falls <= 0) continue;
            const u = (ends[0] + ends[2]) / 2 - i,
              v = (ends[1] + ends[3]) / 2 - j,
              own =
                (mine[0] * (1 - u) + mine[1] * u) * (1 - v) + (mine[2] * (1 - u) + mine[3] * u) * v;
            edges.push({
              ...{ ax: ends[0], ay: ends[1], bx: ends[2], by: ends[3], nx, ny },
              ...{ hi: l * step, lo: (l - 1) * step, stone, own: own * falls },
            });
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
                  ...{ hi: l * step, lo: (l - 1) * step, stone, weak, free: true },
                },
              ]);
            }
          }
        }
    }
    return out;
  }

  /**
   * How much the ground falls from level `l` at (x, y) of a crest's line toward (nx, ny), 0 to 1: a fold in it
   * is no step, and where a step ends in level ground it runs out.
   */
  private falls(x: number, y: number, nx: number, ny: number, l: number) {
    const { map } = this,
      relief = this.flat,
      { step } = relief.style,
      at = (d: number) => reliefHeight(map, relief, x + nx * d, y + ny * d) / step,
      low = Math.min(at(0.3), at(0.5));
    return unit((at(-0.12) - l + 0.85) / 0.35) * unit((l - 0.35 - low) / 0.35);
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
        whole = 0.86 + 0.3 * roll(3);
      // here and there the crest is bare for a long way
      if (hash2(n, Math.round(list[0].hi), this.map.seed + BARE) < 0.3) continue;
      PARTS.forEach(([off, part], q) => {
        const X = middle + way * off * whole,
          c = at(X);
        if (!c || c.stone < 0.25 || (q > 3 && roll(4 + q) < 0.3)) return;
        const names = PIECES[c.side > 0.4 ? 'lit' : c.side < -0.4 ? 'shaded' : 'front'],
          from = part < 0.5 ? SMALL : names,
          id = from[Math.floor(roll(8 + q) * from.length)];
        this.stand(
          ...([id, X, LARGE * part * whole, roll(14 + q) < 0.5 && !id.includes('run_')] as const),
          ...([0.1 + 0.1 * roll(20 + q), at, out] as const),
        );
      });
      for (let q = 0; q < 7; q++) this.rubble(n, q, middle + (roll(27 + q) - 0.5) * 122, at, out);
    }
  }
  private roll(n: number, q: number, { hi }: Column) {
    return hash2(n * 71 + q, Math.round(hi) + q * 3, this.map.seed + 5601 + q);
  }
  /**
   * Stands piece `id`, `wide` world px across, in the crest at `X`, or as near and as large as all of it finds
   * room: the crest runs on over its whole width, and no ground stands before it.
   */
  private stand(
    id: string,
    X: number,
    wide: number,
    flip: boolean,
    sunk: number,
    at: (X: number) => Column | undefined,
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
        if (high < 15) continue;
        const l = at(x - w * 0.32)!,
          m = at(x + w * 0.32)!,
          lean = Math.max(-0.5, Math.min(0.5, ((m.Y - l.Y) / (w * 0.64)) * 0.8)),
          p: Piece = {
            ...{
              id,
              X: x,
              Y: c.Y - 2 + high * (1 - sunk),
              size: (w * this.sheet!.resolution) / f.w,
            },
            ...{ flip, sunk, lean, d: c.d + 0.3, lo: c.lo, hi: c.hi },
            ...{ back, from },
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
    const roll = (k: number) => this.roll(n, 36 + q * 5 + k, c),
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
        for (let n = 0; n < 3; n++)
          tone[n] =
            (got[n] / got[3]) * (this.cold ? COLD[n] : ((this.tint >> (16 - n * 8)) & 255) / 255);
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
  /**
   * Lays the rock at pixel `p` over `color`, unless the ground there, at map depth `depth`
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
const NONE: readonly Edge[] = [],
  got = [0, 0, 0, 0],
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
