/**
 * Rock in the steps of the sand desert. Where a step runs through stone (`stoneAt`, slipface.ts) the
 * desert's painted sandstone (`land_desert/crag_*`, `ledge_mound`) stands in it: pieces of many sizes,
 * one over the other along the crest's line, their backs in the higher ground and their feet sunk in the
 * sand below, low where a run begins and ends and higher in its middle, with gaps where sand has run
 * down between. Rubble lies before them. Where the step turns away from the camera only a lit lip of
 * stone is seen, and a little shade on the ground beyond it.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more. Everything is a function of the seed, the position and the levels a few tiles round.
 */
import { hash2 } from '../../engine/rng';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { slipOf, type TerrainRelief } from '../terrainRelief';
import type { StoneSheet } from './laid';
import { stoneAt } from './slipface';

type RGB = readonly [number, number, number];
const COLD: RGB = [0.82, 0.87, 0.96],
  LIP: RGB = [255, 238, 200],
  LIP_COLD: RGB = [246, 238, 222],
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
 * The parts of a body of rock, which overlap: world px from its middle along the rim, how large each is,
 * and how much of its height the upper sand has buried.
 */
const PARTS = [
  [0, 1, 0.12],
  [25, 0.8, 0.3],
  [-27, 0.7, 0.26],
  [47, 0.5, 0.2],
  [-46, 0.26, 0],
] as const;

/** Points a tile the crest's line is worked out by, and columns of it to a world px. */
const GRID = 12,
  FINE = 2;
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
  /** per pixel: the depth of its rim, the heights of its foot and its rim */
  private at = new Float32Array(0);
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
    if (!relief.sandy || !relief.tiles || !this.sheet) return;
    if (this.relief !== relief || this.map !== map) this.lines.clear();
    this.map = map;
    this.relief = relief;
    this.cold = cold;
    const columns = new Map<number, Column[]>(),
      { w, h } = map;
    for (let y = Math.max(1, area.y - 4); y < Math.min(h - 2, area.y + area.h + 4); y++)
      for (let x = Math.max(1, area.x - 4); x < Math.min(w - 2, area.x + area.w + 4); x++) {
        const k = y * w + x;
        if (!(free(k) && free(k + 1) && free(k + w) && free(k + w + 1))) continue;
        let own = this.lines.get(k);
        if (!own) this.lines.set(k, (own = this.trace(x, y)));
        for (const [c, column] of own) {
          const list = columns.get(c);
          if (list) list.push(column);
          else columns.set(c, [column]);
        }
      }
    if (!columns.size) return;
    this.data = this.sheet.data;
    this.any = true;
    const size = pic.width * pic.height;
    if (this.px.length < size * 4) {
      this.px = new Float32Array(size * 4);
      this.at = new Float32Array(size * 3);
    } else {
      this.px.fill(0, 0, size * 4);
      this.at.fill(0, 0, size * 3);
    }
    const runs = this.runs(columns);
    const back = (r: { list: readonly Column[] }) => r.list[r.list.length >> 1].d;
    runs.sort((a, b) => back(a) - back(b) || a.first - b.first);
    // (a scrap of a line is where two of them meet)
    for (const r of runs) if (r.list.length > 16) this.lip(r.first, r.list, pic);
    for (const r of runs) this.wall(r.first, r.list, pic);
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
      out: [number, Column][] = [];
    if (low === high) return out;
    const { sandy } = relief;
    if (!(sandy![k] && sandy![k + 1] && sandy![k + w] && sandy![k + w + 1])) return out;
    if (stoneAt(i + 0.5 + map.originX, j + 0.5 + map.originY, 2) <= 0.02) {
      const ends = [0, 1, 2, 3].map((q) =>
        stoneAt(i + (q & 1) + map.originX, j + (q >> 1) + map.originY, 2),
      );
      if (Math.max(...ends) <= 0) return out;
    }
    const { step } = relief.style,
      N = GRID + 1;
    for (let l = low + 1; l <= high; l++) {
      // tiles inside the crest of level `l`, below 0 outside
      for (let b = 0; b < N; b++)
        for (let a = 0; a < N; a++) {
          const x = i + Math.min(a / GRID, 0.9999),
            y = j + Math.min(b / GRID, 0.9999),
            slip = slipOf(relief, w, h, x, y);
          // (where no face of this level is told of, none of its crest is)
          let own = NaN;
          if (slip)
            for (let n = 0; n < slip.count; n++) {
              const s = slip.sides[n];
              if (!s.mound && s.level === l) own = (s.t - 1) * s.wide;
            }
          field[b * N + a] = own;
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
              stone = stoneAt(
                (ends[0] + ends[2]) / 2 + map.originX,
                (ends[1] + ends[3]) / 2 + map.originY,
                l,
              );
            if (stone <= 0) continue;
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
                  ...{ hi: l * step, lo: (l - 1) * step, stone },
                },
              ]);
            }
          }
        }
    }
    return out;
  }

  /** The columns that hang together, from left to right. */
  private runs(columns: ReadonlyMap<number, Column[]>) {
    const open: { first: number; list: Column[] }[] = [];
    for (const c of [...columns.keys()].sort((a, b) => a - b))
      for (const own of columns.get(c)!) {
        const run = open.find(({ first, list }) => {
          const last = list[list.length - 1];
          return (
            first + list.length === c &&
            last.hi === own.hi &&
            Math.abs(last.Y - own.Y) < 2.5 &&
            // where the line turns back at a corner another begins
            last.front > 0 === own.front > 0
          );
        });
        if (run) run.list.push(own);
        else open.push({ first: c, list: [own] });
      }
    return open;
  }

  /** The wall along the run `list`: its bodies are set out by the world's columns, so they stay whatever part is painted. */
  private wall(first: number, list: readonly Column[], pic: Picture) {
    const from = first / FINE,
      to = (first + list.length) / FINE,
      at = (X: number): Column | undefined => list[Math.floor(X * FINE - first)];
    for (let n = Math.floor(from / PITCH) - 1; n * PITCH < to + PITCH; n++) {
      const roll = (q: number) => this.roll(n, q, list[0]),
        middle = PITCH * (n + 0.5 + 0.45 * (roll(0) - 0.5)),
        way = roll(1) < 0.5 ? 1 : -1,
        // one in some is a landmark that stands over the rim
        tall = roll(2) < 0.09,
        whole = 0.86 + 0.3 * roll(3),
        parts: (() => void)[] = [];
      PARTS.forEach(([off, part, buried], q) => {
        const X = middle + way * off * whole,
          c = at(X);
        if (!c || c.front < 0.12 || c.stone < 0.25 || (q > 2 && roll(4 + q) < 0.25)) return;
        const names = PIECES[c.side > 0.4 ? 'lit' : c.side < -0.4 ? 'shaded' : 'front'],
          from = part < 0.4 ? SMALL : names,
          id = from[Math.floor(roll(8 + q) * from.length)],
          f = this.sheet!.frames[id];
        if (!f) return;
        const size = ((52 * part * whole * this.sheet!.resolution) / f.w) * (tall && !q ? 1.2 : 1),
          high = (f.h / this.sheet!.resolution) * size;
        parts.unshift(() =>
          this.lay(
            f,
            ...([X, c.Y + high * (tall && !q ? 0.66 : 0.86 - buried), size] as const),
            ...([
              roll(12 + q) < 0.5 && !id.includes('run_'),
              0.1 + 0.1 * roll(17 + q),
              c,
              pic,
            ] as const),
            tall && !q ? undefined : at,
          ),
        );
      });
      // the largest last, before the others
      for (const draw of parts) draw();
      for (let q = 0; q < 6; q++) this.rubble(n, q, middle + (roll(23 + q) - 0.5) * 110, at, pic);
    }
  }
  private roll(n: number, q: number, { hi }: Column) {
    return hash2(n * 41 + q, Math.round(hi) + q * 3, this.map.seed + 5601 + q);
  }
  private rubble(
    n: number,
    q: number,
    X: number,
    at: (X: number) => Column | undefined,
    pic: Picture,
  ) {
    const c = at(X);
    if (!c || c.front < 0.2 || c.stone < 0.3) return;
    const roll = (k: number) => this.roll(n, 30 + q * 5 + k, c),
      f = this.sheet!.frames[RUBBLE[Math.floor(roll(1) * RUBBLE.length)]];
    if (!f || roll(0) < 0.3) return;
    const down = 7 + 9 * roll(2);
    this.lay(
      f,
      ...([X, c.Y + c.hi - c.lo + 5 + down, 0.36 + 0.34 * roll(3), roll(4) < 0.5, 0.12] as const),
      { ...c, d: c.d + down / 16, hi: c.lo },
      pic,
    );
  }
  /** Lays frame `f` with its foot at (X, Y), `sunk` of it in the sand, its shade to the right. */
  private lay(
    f: StoneSheet['frames'][string],
    X: number,
    Y: number,
    size: number,
    flip: boolean,
    sunk: number,
    c: Column,
    pic: Picture,
    /** the crest over it: the piece follows it, and the upper sand lies over its back edge */
    rim?: (X: number) => Column | undefined,
  ) {
    const s = this.sheet!.resolution / size,
      wide = f.w / s,
      high = f.h / s,
      x0 = X - wide / 2,
      y0 = Y - high * (1 - sunk),
      r = (0.5 * s) / pic.scale,
      depth = c.d + 0.3;
    // the shade it throws on the sand, flat and away from the sun
    const [a, b] = [wide * 0.5, high * 0.17];
    for (
      let j = Math.max(0, Math.floor((Y - b * 2 - pic.top) * pic.scale));
      j < Math.min(pic.height, (Y + b * 1.6 - pic.top) * pic.scale);
      j++
    )
      for (
        let i = Math.max(0, Math.floor((X - a - pic.left) * pic.scale));
        i < Math.min(pic.width, (X + a * 1.9 - pic.left) * pic.scale);
        i++
      ) {
        const u = (pic.left + (i + 0.5) / pic.scale - X - a * 0.42) / (a * 1.3),
          v = (pic.top + (j + 0.5) / pic.scale - Y + b * 0.5) / b,
          far = Math.hypot(u, v);
        if (far < 1)
          this.put(j * pic.width + i, SHADE, 0.36 * unit((1 - far) / 0.6), depth, c.lo, c.hi);
      }
    // how the rim falls along it
    const l = rim?.(X - wide * 0.32),
      m = rim?.(X + wide * 0.32),
      lean = l && m ? Math.max(-0.5, Math.min(0.5, ((m.Y - l.Y) / (wide * 0.64)) * 0.4)) : 0,
      reach = Math.abs(lean) * wide * 0.5;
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
          bent = lean * (at - X),
          v = (pic.top + (j + 0.5) / pic.scale - y0 - bent) * s;
        this.read(f, f.x + (flip ? f.w - across : across), r, v, r);
        if (got[3] <= 0.02) continue;
        // the sand lies up its foot in a line that swings
        const y = pic.top + (j + 0.5) / pic.scale,
          sand = Y + bent - 5 * surfaceNoise(at / 7, c.d + size, 5607) - 0.5,
          over = rim?.(at),
          // and over its back in another
          // (past the end of the rim there is only the upper ground)
          back = over
            ? over.Y - 3.4 * surfaceNoise(at / 5 + 7, c.d, 5609) + 0.6
            : rim
              ? Infinity
              : -Infinity,
          a = got[3] * unit((sand - y) / 1.6 + 0.5) * unit((y - back) / 1.4 + 0.5);
        if (a <= 0) continue;
        for (let n = 0; n < 3; n++) tone[n] = (got[n] / got[3]) * (this.cold ? COLD[n] : 1);
        this.put(j * pic.width + i, tone, a, depth, c.lo, c.hi + high * 0.4);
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
    if (a <= 0) return;
    const { px, at } = this,
      o = p * 4;
    for (let c = 0; c < 3; c++) px[o + c] = px[o + c] * (1 - a) + color[c] * a;
    px[o + 3] = px[o + 3] * (1 - a) + a;
    if (a > 0.3 || !at[p * 3]) {
      at[p * 3] = Math.max(at[p * 3], d);
      at[p * 3 + 1] = lo;
      at[p * 3 + 2] = hi;
    }
  }
  /** The lit lip of a step that turns away, and the shade it throws on the lower ground beyond. */
  private lip(first: number, list: readonly Column[], pic: Picture) {
    for (let n = 0; n < list.length; n++) {
      const c = list[n],
        X = (first + n + 0.5) / FINE,
        i = Math.floor((X - pic.left) * pic.scale),
        away = unit((0.1 - c.front) / 0.4);
      if (i < 0 || i >= pic.width || away <= 0) continue;
      const worn = unit((surfaceNoise(X / 6 + 9, c.d * 0.8 + c.hi, 5615) - 0.42) / 0.2),
        part = (pic.scale / FINE) * unit(c.stone * 1.6) * away,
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
      band(-6, -0.4, SHADE, 0, 0.12 + 0.14 * worn);
      band(-0.4, 0.5 + 0.5 * worn, this.cold ? LIP_COLD : LIP, 0.5 * worn);
    }
  }

  /**
   * Lays the wall at pixel `p` over `color`, unless the ground there, at map depth `depth` (x + y) and
   * height `z`, lies nearer the camera than the wall's foot.
   */
  over(p: number, depth: number, z: number, color: number[], share: number) {
    const a = this.px[p * 4 + 3];
    if (a <= 0) return;
    const { at, px } = this,
      [d, lo, hi] = [at[p * 3], at[p * 3 + 1], at[p * 3 + 2]];
    if (z < lo - 2 || z > hi + 2 || depth > d + (z < lo + 6 ? 1.6 : 0.6)) return;
    for (let c = 0; c < 3; c++) color[c] = color[c] * (1 - a * share) + px[p * 4 + c] * share;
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
