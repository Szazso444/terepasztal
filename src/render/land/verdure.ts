/**
 * What grows on the turf banks between two levels, as strokes. A bank that is seen has tufts of lit
 * grass along its lip, darker tufts all over its face, and taller ones at its
 * foot; of a bank that falls away from the camera one sees the crest, tufts before the ground behind
 * it. Every blade stands on its foot and ends in a point. Where the ground is no grass (litter, heath,
 * gravel) the bank stays that ground: a few leaves or crumbs of it catch the light on the lip. They
 * are laid into the plane of the picture before the chunk's pixels are painted, in the colour of what
 * grows there, so they cost a frame nothing. The light under them is bank.ts, the rock that stands on
 * the banks outcrop.ts.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { reliefHeight, type TerrainRelief } from '../terrainRelief';
import { bladeOf, LAWN_BANKS, lawnRise, SOFT_BANKS, strayAt } from './bank';

type Point = [number, number];

/** What a bank's grass grows on. */
const TURFED: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
  Terrain.Forest,
]);

/** What is drawn at one depth: how near the camera its foot is. */
interface Item {
  depth: number;
  draw: () => void;
}
/** Points along a tile's side at which the bank's surface is read, and across it. */
const ALONG = 7,
  ACROSS = 14;
/** Tufts along a tile's side: on the face, on a lip and on a far crest. */
const FACE = 20,
  LIP = 10,
  // how light the blades are, hundredths of the ground: of a lip, of a far crest and of a face
  LIT = [148, 134, 156, 122, 140],
  FAR = [144, 130, 116, 138, 98],
  SIDE = [92, 80, 72, 86, 66],
  LOW = [118, 108, 124, 96],
  // and those in the gaps between them
  GAP = 54,
  // and the most cushions along a side of a soft bank
  CUSHIONS = 6,
  // and the most tufts along one of a lawn
  HANGING = 8;
/**
 * The outline of a blade that stands at (X, Y), `high` world px high and `wide` at its foot: it
 * narrows all the way up to its point, which leans out by `lean`.
 */
export function bladeAt(X: number, Y: number, high: number, lean: number, wide: number): Point[] {
  return [
    [X - wide / 2, Y],
    [X + wide / 2, Y],
    [X + lean * 0.36 + wide * 0.34, Y - high * 0.55],
    [X + lean, Y - high],
    [X + lean * 0.36 - wide * 0.34, Y - high * 0.55],
  ];
}
/** What grows at a map point: the mean colour of it, false where nothing is known. */
export type Grown = (x: number, y: number, out: number[]) => boolean;
/** A point of a bank: where in the picture, world px, and on the map. */
type Place = [X: number, Y: number, x: number, y: number];
const mean = [0, 0, 0];
/** How much of a colour is grass, 0 to 1: litter, heath and gravel are none. */
export function grassOf([r, g, b]: readonly number[]) {
  const high = Math.max(r, g, b, 1),
    unit = (t: number) => Math.max(0, Math.min(1, t));
  return unit((g - r) / high / 0.1 + 2) * unit(((high - Math.min(r, g, b)) / high - 0.1) / 0.1);
}
const stray: [number, number] = [0, 0],
  own = [0, 0, 0];
const between = (p: Place, q: Place, u: number) =>
  p.map((v, i) => v + (q[i] - v) * u) as unknown as Place;
/** The banks' green on one chunk. */
export class Verdure {
  /** whether any is on the chunk */
  any = false;
  /** per pixel: how light the blade there is, in hundredths of the ground, and how much it covers */
  private shade = new Uint8Array(0);
  private cover = new Uint8Array(0);
  /** and its colour before that light, three numbers a pixel; all 0 where it is the ground's */
  private hue = new Uint8Array(0);
  private grown: Grown | null = null;
  private readonly ink: [number, number, number] = [0, 0, 0];
  private width = 0;
  private height = 0;
  private scale = 1;
  /** the picture's corner in world px */
  private left = 0;
  private top = 0;
  private readonly items: Item[] = [];

  /**
   * Lays the green of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world pixel. `free` says whether a tile may carry any:
   * nothing is laid where something is built. `grown` tells what grows at a map point.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    free: (tile: number) => boolean,
    grown: Grown | null = null,
  ) {
    this.any = false;
    this.grown = grown;
    const levels = relief.tiles;
    if (!levels) return;
    this.width = picture.width;
    this.height = picture.height;
    this.scale = picture.scale;
    this.left = picture.left;
    this.top = picture.top;
    this.items.length = 0;
    const { w, h } = map;
    // the green of a bank stands before what lies up to its own height behind it
    for (let y = Math.max(0, area.y - 2); y < Math.min(h - 1, area.y + area.h + 3); y++)
      for (let x = Math.max(0, area.x - 2); x < Math.min(w - 1, area.x + area.w + 3); x++)
        for (const axis of [0, 1] as const) this.verdure(map, relief, x, y, axis, free);
    if (!this.items.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.shade.length < size) {
      this.shade = new Uint8Array(size);
      this.cover = new Uint8Array(size);
      this.hue = new Uint8Array(size * 3);
    } else this.cover.fill(0, 0, size);
    this.items.sort((a, b) => a.depth - b.depth);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /** The bank of turf between tile (x, y) and the next one along x (`axis` 0) or y. */
  private verdure(
    map: LandscapeMap,
    relief: TerrainRelief,
    x: number,
    y: number,
    axis: 0 | 1,
    free: (tile: number) => boolean,
  ) {
    const k = y * map.w + x,
      n = axis ? k + map.w : k + 1,
      levels = relief.tiles!;
    if (levels[k] === levels[n] || !free(k) || !free(n)) return;
    for (const i of [k, n]) {
      const climate = climateAtIndex(map, i);
      if (!TURFED.has(map.terrain[i]) || climate === Biome.Desert || climate === Biome.Mesa) return;
    }
    if (LAWN_BANKS.has(climateAtIndex(map, k)) && LAWN_BANKS.has(climateAtIndex(map, n))) {
      this.items.push({
        depth: x + y,
        draw: () => this.lawn(map, relief, x, y, axis, levels[k] > levels[n]),
      });
      return;
    }
    this.items.push({
      depth: x + y,
      draw: () =>
        this.bank(
          ...([map, relief, x, y, axis, levels[k], levels[n]] as const),
          SOFT_BANKS.has(climateAtIndex(map, k)) || SOFT_BANKS.has(climateAtIndex(map, n)),
        ),
    });
  }

  private bank(
    map: LandscapeMap,
    relief: TerrainRelief,
    x: number,
    y: number,
    axis: 0 | 1,
    here: number,
    next: number,
    /** a bank of low dark ground: cushions here and there on its edge, no fringe of grass */
    soft: boolean,
  ) {
    const { step } = relief.style,
      wx = x + map.originX,
      wy = y + map.originY,
      roll = (q: number) => hash2(wx * 2 + axis + q * 127, wy + q * 19, map.seed + 5319),
      high = Math.abs(here - next) * step,
      near = here > next,
      at = (t: number, o: number): Point => (axis ? [x + t, y + 0.5 + o] : [x + 0.5 + o, y + t]),
      // the lines along the bank: its lip, its foot, and those its face is read by
      parts = near ? [0.93, 0.05, 0.86, 0.66, 0.46, 0.26, 0.06] : [0];
    const z: number[] = [],
      lines = Array.from({ length: ALONG }, (_, a) => {
        const t = a / (ALONG - 1) - 0.5;
        for (let i = 0; i <= ACROSS; i++) {
          const [px, py] = at(t, i / ACROSS - 0.5);
          z[i] = reliefHeight(map, relief, px, py);
        }
        if (!near) {
          // the crest is where the picture of the surface, folding back over itself, turns down again
          const up = (i: number) => z[i] - (i / ACROSS) * 16;
          let foot = 0;
          for (let i = 1; i < ACROSS; i++)
            if (z[i] < z[0] + 0.5 * high && up(i) < up(foot)) foot = i;
          let best = foot;
          for (let i = foot + 1; i <= ACROSS; i++) if (up(i) > up(best)) best = i;
          return best > foot ? [this.place(at(t, best / ACROSS - 0.5), z[best])] : null;
        }
        // toward a corner the bank has not all of its height on this line
        const out: Place[] = [],
          low = z[ACROSS],
          has = z[0] - low;
        if (has < 0.3 * high) return null;
        for (const part of parts) {
          const want = low + part * has;
          let i = 1;
          while (i <= ACROSS && z[i] > want) i++;
          if (i > ACROSS || z[i - 1] < want) return null;
          const p = at(t, (i - (want - z[i]) / Math.max(1e-6, z[i - 1] - z[i])) / ACROSS - 0.5);
          strayAt(p[0] + map.originX, p[1] + map.originY, 0.7, stray, soft ? 1 : 0);
          out.push(this.place([p[0] - stray[0], p[1] - stray[1]], want));
        }
        return out;
      }),
      /** The point `f` of the way along line `part`; none where the bank turns a corner before it. */
      point = (part: number, f: number): Place | null => {
        const a = Math.min(ALONG - 2, Math.floor(f * (ALONG - 1))),
          p = lines[a]?.[part],
          q = lines[a + 1]?.[part],
          u = f * (ALONG - 1) - a;
        return p && q ? between(p, q, u) : null;
      };
    if (soft) {
      for (let q = 0; q < CUSHIONS; q++) {
        const f = (q + roll(100 + q)) / CUSHIONS,
          p = point(0, f);
        if (!p) continue;
        const [ex, ey] = at(f - 0.5, 0),
          // they lie in groups, and for long stretches there is none
          thick =
            surfaceNoise((ex + map.originX) / 1.7, (ey + map.originY) / 1.7, 5331) -
            0.5 +
            0.22 * (roll(200 + q) - 0.5);
        if (thick < 0.03) continue;
        const X = p[0] + (roll(300 + q) - 0.5) * 8,
          Y = p[1] + (roll(400 + q) - (near ? 0.35 : 0.1)) * 9;
        // nor over a stone
        if (this.look(p) < 0 || Math.max(...mean) - Math.min(...mean) < 0.12 * Math.max(...mean))
          continue;
        const own = (i: number) => roll(1000 + q * 60 + i);
        if (roll(500 + q) < 0.2) this.tuft(X, Y + 1, 2.5 + 2 * own(38), 4, LOW, 1, own);
        else this.cushion(X, Y, (2 + 5 * own(50) ** 1.6) * (0.7 + 1.6 * thick), own);
      }
      return;
    }
    // the face: tufts all over it, the farther first, and never at one spacing
    const face: { p: Place; q: number }[] = [];
    for (let q = 0; near && q < FACE; q++) {
      const down = ((q * 0.618 + 0.4 * roll(q)) % 1) * 4,
        k = Math.min(3, Math.floor(down)),
        f = (q + roll(100 + q)) / FACE,
        a = point(2 + k, f),
        b = point(3 + k, f);
      if (a && b) face.push({ p: between(a, b, down - k), q });
    }
    face.sort((a, b) => a.p[1] - b.p[1]);
    for (const { p, q } of face)
      if (this.look(p) > 0.5)
        this.tuft(p[0], p[1] + 1.5, 2.6 + 3 * roll(200 + q) ** 2, 5, SIDE, 1, (i) =>
          roll(300 + q * 40 + i),
        );
    if (near) {
      for (let q = 0; q < 3; q++) {
        const p = roll(q * 20 + 7) < 0.55 && point(1, (q + roll(4 + q * 20)) / 3);
        if (p && this.look(p) > 0.5)
          this.tuft(p[0], p[1] + 2, 5 + 3 * roll(16 + q * 20), 8, FAR, 1, (i) =>
            roll(1200 + q * 40 + i),
          );
      }
    }
    // the lip
    for (let q = 0; q < LIP; q++) {
      const f = (q + 0.1 + 0.8 * roll(6000 + q)) / LIP,
        p = point(0, f);
      if (!p) continue;
      const [ex, ey] = at(f - 0.5, 0),
        // more of it here and less there, and never none
        thick = surfaceNoise((ex + map.originX) * 1.5, (ey + map.originY) * 1.5, 5321),
        much = 0.66 + 0.46 * Math.max(0, Math.min(1, (thick - 0.25) * 2)),
        own = (i: number) => roll(7000 + q * 40 + i);
      const grass = this.look(p);
      if (grass > 0.5) {
        const high = (3 + 4.5 * own(38) ** 1.6) * (0.7 + 0.4 * much);
        this.tuft(p[0], p[1] + 1.4, high, 5 + Math.floor(5 * own(39)), near ? LIT : FAR, much, own);
      } else if (grass >= 0) this.crumbs(p[0], p[1], much, own);
    }
  }

  /**
   * The edge of a lawn's step (land/bank.ts) between tile (x, y) and the next one: grass on its crest, in
   * groups, long here and short there, some of its blades bent down over the shade below.
   */
  private lawn(
    map: LandscapeMap,
    relief: TerrainRelief,
    x: number,
    y: number,
    axis: 0 | 1,
    near: boolean,
  ) {
    const wx = x + map.originX,
      wy = y + map.originY,
      roll = (q: number) => hash2(wx * 2 + axis + q * 127, wy + q * 19, map.seed + 5337),
      height = (px: number, py: number) => reliefHeight(map, relief, px, py),
      at = (t: number, o: number): Point => (axis ? [x + t, y + 0.5 + o] : [x + 0.5 + o, y + t]),
      rise = (t: number, o: number) => lawnRise(map, relief, height, ...at(t, near ? o : -o));
    for (let q = 0; q < HANGING; q++) {
      const t = (q + roll(100 + q)) / HANGING - 0.5,
        [ex, ey] = at(t, 0),
        thick =
          surfaceNoise((ex + map.originX) * 0.9, (ey + map.originY) * 0.9, 5339) -
          0.47 +
          0.34 * (roll(200 + q) - 0.5);
      if (thick < 0) continue;
      // down from the upper level to where the line is
      let o = -0.8,
        was = 1;
      for (; o <= 0.8; o += 0.08) {
        const r = rise(t, o) || was;
        if (was >= 0.5 && r < 0.5 && was - r < 0.6) {
          o -= (0.08 * (0.5 - r)) / (was - r);
          break;
        }
        was = r;
      }
      if (o > 0.8) continue;
      const [px, py] = at(t, near ? o : -o),
        p = this.place([px, py], height(px, py));
      if (this.look(p) <= 0.5) continue;
      const own = (i: number) => roll(1000 + q * 60 + i),
        // a large one now and then among small ones, off the line by as much as it is wide
        long = (1.6 + 4.6 * own(38) ** 2.4) * (0.75 + Math.min(0.6, thick * 1.6)),
        light = 0.25 + 0.5 * own(56);
      this.tuft(
        p[0] + (own(57) - 0.5) * 5,
        p[1] + 1 + (own(58) - 0.5) * 2.4,
        ...([long, 3 + Math.floor(6 * own(39)), near ? LIT : FAR, light, own] as const),
      );
      for (let i = 0; near && i < 3; i++)
        this.blade(
          bladeAt(
            p[0] + (own(40 + i) - 0.5) * 6,
            p[1] + 0.4,
            -(1.2 + 2 * own(44 + i)),
            (own(48 + i) - 0.3) * 2.6,
            0.9,
          ),
          Math.round(100 + (LIT[Math.floor(LIT.length * own(52 + i))] - 100) * light),
        );
    }
  }

  /**
   * Takes the colour of what grows at a place for the strokes to come; how much of it is grass, below 0
   * where nothing is known and so nothing is drawn.
   */
  private look([, , x, y]: Place) {
    const known = !!this.grown?.(x, y, mean);
    for (let c = 0; c < 3; c++) this.ink[c] = known ? Math.max(1, Math.round(mean[c])) : 0;
    return known ? grassOf(mean) : this.grown ? -1 : 1;
  }

  /**
   * `n` blades round (X, Y) that fan out of one foot, the middle ones up to `high` world px: dark ones
   * first, which show in the gaps, then those of `tones`, `much` as strong.
   */
  private tuft(
    X: number,
    Y: number,
    high: number,
    n: number,
    tones: readonly number[],
    much: number,
    roll: (n: number) => number,
  ) {
    const lean = (roll(0) - 0.5) * 2.4,
      wide = 0.62 * n;
    for (const dark of [true, false])
      for (let i = dark ? 1 : 0; i < n; i++) {
        const f = (i + (dark ? 0 : 0.5) + 0.5 * (roll(1 + i) - 0.5)) / n - 0.5,
          tone = tones[Math.floor(tones.length * roll(12 + i))];
        this.blade(
          bladeAt(
            X + f * wide,
            Y + 1.6 * (0.25 - f * f) + 1.3 * (roll(24 + (i % 10)) - 0.5),
            high * (1 - 1.5 * f * f) * (0.6 + 0.55 * roll(23 - i)) * (dark ? 0.8 : 1),
            lean + f * 0.7 * high + (roll(34 - i) - 0.5) * 1.4,
            dark ? 0.8 : 1,
          ),
          dark ? GAP : tone > 100 ? Math.round(100 + (tone - 100) * much) : tone,
        );
      }
  }

  /** A low cushion of what grows at (X, Y), `wide` world px to each side: short stems, lit above, dark at its foot. */
  private cushion(X: number, Y: number, wide: number, roll: (n: number) => number) {
    const n = Math.round(5 + wide * 5);
    for (const dark of [true, false])
      for (let i = 0; i < n; i++) {
        const a = 6.283 * ((i * 0.618 + 0.3 * roll(i % 40)) % 1),
          d = Math.sqrt((i + 0.5) / n),
          x = X + Math.cos(a) * d * wide,
          up = 1 - d * d,
          y = Y + Math.sin(a) * d * wide * 0.42 + (dark ? 0.9 : -0.34 * wide * up);
        this.blade(
          bladeAt(x, y + 0.8, 1.9 + 0.8 * roll((i * 7) % 40), Math.cos(a) * d * 0.9, 1),
          dark
            ? 72
            : Math.round(
                104 + 14 * up - 13 * Math.cos(a - 0.7) * d + 12 * (roll((i * 3 + 5) % 40) - 0.5),
              ),
        );
      }
  }

  /** A few leaves or crumbs of the ground itself on the lip at (X, Y), each with its shade below. */
  private crumbs(X: number, Y: number, much: number, roll: (n: number) => number) {
    for (let i = 0; i < 4; i++) {
      const x = X + (roll(i) - 0.5) * 5,
        y = Y + (roll(5 + i) - 0.5) * 2.6,
        a = 1 + 1.1 * roll(10 + i),
        turn = (roll(15 + i) - 0.5) * 1.6,
        leaf = (dx: number, dy: number): Point[] => [
          [x + dx - a, y + dy - 0.5 * turn * a],
          [x + dx, y + dy - 0.62],
          [x + dx + a, y + dy + 0.5 * turn * a],
          [x + dx, y + dy + 0.62],
        ];
      this.blade(leaf(0.4, 0.9), GAP);
      this.blade(leaf(0, 0), Math.round(100 + (18 + 26 * roll(20 + i)) * much));
    }
  }

  /** Map point (x, y) at height `z`. */
  private place([x, y]: Point, z: number): Place {
    return [(x - y) * 32, (x + y) * 16 - z, x, y];
  }

  /** Lays a blade `k` hundredths as light as the ground over pixel `p`, as far as `much` of it is covered. */
  private ground(p: number, k: number, much: number) {
    const was = (this.cover[p] / 255) * (1 - much),
      now = much + was,
      under = this.shade[p];
    this.shade[p] = Math.round((k * much + under * was) / now);
    this.cover[p] = Math.round(now * 255);
    for (let c = 0; c < 3; c++) {
      const q = p * 3 + c;
      this.hue[q] =
        was > 0 ? Math.round((this.ink[c] * much + this.hue[q] * was) / now) : this.ink[c];
    }
  }

  /** Lays turf over a small outline, `k` hundredths as light as the ground is. */
  private blade(points: readonly Point[], k: number) {
    this.each(points, (p, much) => this.ground(p, k, much));
  }

  /** The left and right end of an outline in every row, from the last `spans` asked for. */
  private from = new Float64Array(0);
  private to = new Float64Array(0);
  private spans(points: readonly Point[], j0: number, j1: number) {
    if (this.from.length <= j1 - j0) {
      this.from = new Float64Array(j1 - j0 + 64);
      this.to = new Float64Array(j1 - j0 + 64);
    }
    const { from, to } = this;
    for (let j = j0; j <= j1; j++) {
      const y = this.top + (j + 0.5) / this.scale;
      let a = Infinity,
        b = -Infinity;
      for (let i = 0, q = points.length - 1; i < points.length; q = i++) {
        const [ax, ay] = points[i],
          [bx, by] = points[q];
        if (ay > y === by > y) continue;
        const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
        if (x < a) a = x;
        if (x > b) b = x;
      }
      from[j - j0] = a;
      to[j - j0] = b;
    }
  }

  /** Every pixel of an outline. */
  private each(points: readonly Point[], of: (p: number, much: number) => void) {
    const { width, height, scale, left, top } = this,
      ys = points.map((p) => p[1]),
      j0 = Math.max(0, Math.ceil((Math.min(...ys) - top) * scale - 0.5)),
      j1 = Math.min(height - 1, Math.ceil((Math.max(...ys) - top) * scale - 0.5) - 1);
    if (j1 < j0) return;
    this.spans(points, j0, j1);
    for (let j = j0; j <= j1; j++) {
      // a pixel is covered as far as the outline reaches into it, so a thin blade has no stairs
      const a = (this.from[j - j0] - left) * scale,
        b = (this.to[j - j0] - left) * scale,
        i1 = Math.min(width - 1, Math.ceil(b) - 1);
      for (let i = Math.max(0, Math.floor(a)); i <= i1; i++) {
        const much = Math.min(b, i + 1) - Math.max(a, i);
        if (much > 0.02) of(j * width + i, much);
      }
    }
  }

  /** The colour of what stands at pixel `p` before any light, into `out`; false where it is the ground's own. */
  colour(p: number, out: number[]) {
    if (!this.hue[p * 3 + 1]) return false;
    for (let c = 0; c < 3; c++) out[c] = this.hue[p * 3 + c];
    return true;
  }
  /** How much of pixel `p` blades cover, 0 to 1. */
  turf(p: number) {
    return this.any ? this.cover[p] / 255 : 0;
  }
  /**
   * Lays what grows at pixel `p` over `color`, as much of it as `share` says; `ground` is the colour of
   * the turf there before a bank's light.
   */
  lay(p: number, color: number[], ground: readonly number[], share: number) {
    const a = (this.cover[p] / 255) * share;
    bladeOf(ground, this.shade[p] / 100, own);
    for (let c = 0; c < 3; c++) color[c] += (own[c] - color[c]) * a;
  }
}
