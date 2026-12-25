/**
 * Bare rock on the steps of the land. A step that breaks out in rock is a run of painted stones, the
 * land's own (`public/assets/land_stone.png`): crags and blocks as tall as the step and close
 * together, stones that run down into the turf at both ends of the run, rubble and scree at the foot,
 * turf over the lip. They are laid into the plane of the picture before the chunk's pixels are
 * painted, so they cost a frame nothing, and only on the two sides of a hill the camera sees.
 *
 * It changes no height and casts no shadow, and it keeps to its own step: the ground above it and the
 * ledge before it stay in sight, however many steps lie behind each other. Where something is built
 * there is none.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import type { TerrainRelief } from '../terrainRelief';
import { isRiver } from '../waterPaint';

type Point = [number, number];

/** The painted stones: a picture and where each of them is in it, as an atlas has it. */
export interface StoneSheet {
  data: Uint8ClampedArray;
  width: number;
  /** texels to a world pixel */
  resolution: number;
  frames: Readonly<
    Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>
  >;
}

/** The share of the steps, by how many levels they are, that break out in rock: on stony land, else.
 * The noise they are held against has tails, so a share near 0 leaves a few of them. */
const STONY = [0, 0.2, 0.66, 0.86, 0.95],
  GREEN = [0, -0.04, 0.4, 0.86, 1],
  /** of the sand desert: its steps are banks of sand, and rock comes out of them in a few places */
  SAND = [0, 0.12, 0.34, 0.5, 0.6];
/** Tiles across a run of rock and the gap to the next, about. */
const RUN = 7;
/** World px a stone of size 1 is tall over the middle of its foot, and its foot reaches before that. */
const REACHES = 10;
/** How far out from the line between two tiles a stone may reach, in tiles: the ledge beyond is free. */
const FREE = 0.36;

/** What a bank's grass grows on. */
const TURFED: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
  Terrain.Forest,
]);

/** Added to what the ground is multiplied by: it is living turf, whatever the ground there is. */
const LIVE = 128;

/** What is drawn at one depth. */
interface Item {
  /** how near the camera its foot is, and the order among equals */
  depth: number;
  order: number;
  draw: () => void;
}
/** The step between tile (x, y) and the lower one at its right (`axis` 0) or left (1) front side. */
interface Step {
  x: number;
  y: number;
  axis: 0 | 1;
  lo: number;
  hi: number;
}

/** How much a step is rock: above 0 it is. */
export function rockiness(
  map: Pick<
    LandscapeMap,
    'w' | 'h' | 'seed' | 'originX' | 'originY' | 'terrain' | 'biome' | 'climate'
  >,
  rises: number,
  s: Pick<Step, 'x' | 'y' | 'axis'>,
): number {
  const { w } = map,
    k = s.y * w + s.x,
    n = s.axis ? k + w : k + 1;
  let stony = false,
    dry = 0,
    ice = 0;
  for (const i of [k, n]) {
    const t = map.terrain[i],
      climate = climateAtIndex(map, i);
    if (climate === Biome.Desert && t !== Terrain.Ice && t !== Terrain.Water) dry++;
    else if (t === Terrain.Sand) return -1;
    if (t === Terrain.Ice) ice++;
    if (climate === Biome.Mesa) return -1;
    if (t === Terrain.Mountain || map.biome[i] === Biome.Mountain) stony = true;
  }
  // none where the desert ends: the other land's rock is of another stone
  if (dry === 1) return -1;
  const rise = Math.min(4, rises);
  if (rise <= 0 || ice > 1) return -1;
  // what the ice has cut into is bare
  if (ice) return 1;
  const wx = s.x + map.originX + (s.axis ? 0 : 0.5),
    wy = s.y + map.originY + (s.axis ? 0.5 : 0),
    own = map.seed + 5301,
    // value noise keeps to its middle: stretched so that a share of it is a share of the steps
    n1 = 0.5 + 1.9 * (surfaceNoise(wx / RUN, wy / RUN, own) - 0.5);
  return (dry ? SAND : stony ? STONY : GREEN)[rise] - n1;
}

/** The desert's sandstone by how light the painted stone is, from its joints to its lit tops. */
const SANDSTONE: readonly (readonly [number, number, number, number])[] = [
  [0, 58, 36, 28],
  [60, 112, 70, 44],
  [115, 172, 116, 70],
  [165, 214, 160, 102],
  [215, 246, 212, 152],
  [255, 254, 236, 192],
];
export function sandstone(luma: number): Point3 {
  let q = 1;
  while (q < SANDSTONE.length - 1 && SANDSTONE[q][0] < luma) q++;
  const a = SANDSTONE[q - 1],
    b = SANDSTONE[q],
    t = (luma - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}
type Point3 = [number, number, number];

type StepAt = (x: number, y: number, axis: 0 | 1) => Step | null;
/** The steps a line of steps could go on with at its far (-1) or near (1) end, the likeliest first. */
function onward(s: Step, way: -1 | 1, stepAt: StepAt): Step[] {
  const { x, y, axis } = s,
    list =
      way > 0
        ? [stepAt(x, y, axis ? 0 : 1), axis ? stepAt(x + 1, y, 1) : stepAt(x, y + 1, 0)]
        : axis
          ? [stepAt(x - 1, y + 1, 0), stepAt(x - 1, y, 1)]
          : [stepAt(x + 1, y - 1, 1), stepAt(x, y - 1, 0)];
  return list
    .filter((t): t is Step => !!t && Math.min(t.hi, s.hi) > Math.max(t.lo, s.lo))
    .sort((p, q) => Math.abs(p.hi - s.hi) - Math.abs(q.hi - s.hi));
}
/** The step that goes on from `s`, if both take each other for the next. */
function neighbour(s: Step, way: -1 | 1, stepAt: StepAt): Step | null {
  const to = onward(s, way, stepAt)[0];
  if (!to) return null;
  for (const back of [-1, 1] as const) {
    const from = onward(to, back, stepAt)[0];
    if (from && from.x === s.x && from.y === s.y && from.axis === s.axis) return to;
  }
  return null;
}

/** The rock of one chunk. */
export class Outcrops {
  /** whether any is on the chunk */
  any = false;
  /** the stones it is made of; none is laid without them */
  sheet: StoneSheet | null = null;
  /** per pixel: the rock's colour, and 255 where it is rock */
  private px = new Uint8Array(0);
  /**
   * per pixel: what the turf there is multiplied by, in hundredths (0: the ground is as it was), and
   * LIVE; on rock 1 where it stands before a fall
   */
  private shade = new Uint8Array(0);
  /** per pixel: 1 on a flat top */
  private tops = new Uint8Array(0);
  private width = 0;
  private height = 0;
  private scale = 1;
  /** the picture's corner in world px */
  private left = 0;
  private top = 0;
  private readonly items: Item[] = [];

  /**
   * Lays the rock of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world pixel. `free` says whether a tile may carry rock: nothing
   * is laid where something is built.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    const levels = relief.tiles;
    if (!levels || !this.sheet) return;
    this.width = picture.width;
    this.height = picture.height;
    this.scale = picture.scale;
    this.left = picture.left;
    this.top = picture.top;
    this.items.length = 0;
    const { step } = relief.style,
      { w, h } = map,
      stepAt = (x: number, y: number, axis: 0 | 1): Step | null => {
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return null;
        const k = y * w + x,
          n = axis ? k + w : k + 1;
        if (levels[k] <= levels[n]) return null;
        return { x, y, axis, lo: levels[n] * step, hi: levels[k] * step };
      },
      rocky = (s: Step) => rockiness(map, Math.round((s.hi - s.lo) / step), s) > 0,
      isRock = (s: Step) => {
        const k = s.y * w + s.x;
        if (!free(k) || !free(s.axis ? k + w : k + 1) || !rocky(s)) return false;
        // no stone stands alone on a bank: rock runs over two steps at the least
        return ([-1, 1] as const).some((way) => {
          const to = neighbour(s, way, stepAt);
          return !!to && rocky(to);
        });
      };
    // rock stands before what lies up to its own height behind it
    for (let y = Math.max(0, area.y - 2); y < Math.min(h - 1, area.y + area.h + 3); y++)
      for (let x = Math.max(0, area.x - 2); x < Math.min(w - 1, area.x + area.w + 3); x++)
        for (const axis of [0, 1] as const) {
          const s = stepAt(x, y, axis);
          if (s && isRock(s)) this.lay(map, s, step, stepAt, isRock);
          else this.verdure(map, relief, x, y, axis, free);
        }
    if (!this.items.length) return;
    this.any = true;
    const size = this.width * this.height;
    if (this.tops.length < size) {
      this.px = new Uint8Array(size * 4);
      this.shade = new Uint8Array(size);
      this.tops = new Uint8Array(size);
    } else {
      this.px.fill(0, 0, size * 4);
      this.shade.fill(0, 0, size);
      this.tops.fill(0, 0, size);
    }
    this.items.sort((a, b) => a.depth - b.depth || a.order - b.order);
    for (const i of this.items) i.draw();
    this.items.length = 0;
  }

  /** Lays out the stones of one step, from halfway to the step before it to halfway to the next. */
  private lay(
    map: LandscapeMap,
    s: Step,
    step: number,
    stepAt: StepAt,
    isRock: (s: Step) => boolean,
  ) {
    const { axis } = s,
      rise = Math.round((s.hi - s.lo) / step),
      wx = s.x + map.originX,
      wy = s.y + map.originY,
      own = (n: number) => hash2(wx * 2 + axis + n * 131, wy + n * 17, map.seed + 5313),
      middle: Point = axis ? [s.x, s.y + 0.5] : [s.x + 0.5, s.y],
      ends = ([-1, 1] as const).map((way) => {
        const to = neighbour(s, way, stepAt),
          m: Point | null = to && (to.axis ? [to.x, to.y + 0.5] : [to.x + 0.5, to.y]),
          at: Point = m
            ? [(middle[0] + m[0]) / 2, (middle[1] + m[1]) / 2]
            : axis
              ? [s.x + way * 0.5, middle[1]]
              : [middle[0], s.y + way * 0.5];
        return { at, on: !!to && isRock(to) };
      }),
      right = (p: Point) => p[0] - p[1],
      // from the picture's left to its right
      [l, r] = right(ends[0].at) < right(ends[1].at) ? ends : [ends[1], ends[0]],
      dx = r.at[0] - l.at[0],
      dy = r.at[1] - l.at[1],
      long = Math.hypot(dx, dy) || 1,
      // out of the hill, toward the low ground
      n: Point = [Math.abs(dy) / long, Math.abs(dx) / long],
      // on a ledge one tile deep they are smaller, so that the ledge shows before them
      narrow = [0, 1].some((q) => stepAt(s.x + 1 - axis, s.y + axis, q as 0 | 1)),
      full = ((rise * step + 8) / 27) * (narrow ? 0.82 : 1),
      dry = climateAtIndex(map, s.y * map.w + s.x) === Biome.Desert,
      // it swells and sinks along the run: a few great masses, low broken rock between them
      heft = surfaceNoise((middle[0] + map.originX) / 1.9, (middle[1] + map.originY) / 1.9, 5317),
      bulk =
        (dry ? 0.8 + 0.55 * own(90) : 0.88) +
        (dry ? 0.25 : 0.32) * Math.max(0, Math.min(1, (heft - 0.37) / 0.25)),
      // the sides away from the sun stand in their own shade
      light = axis ? 1.02 : 0.88,
      /** a stone at `t` (-1 at the left end to 1 at the right), `size` of the step's own, its foot `o` further out */
      put = (name: string, t: number, size: number, o: number, order = 1, wet = false) => {
        const e = t < 0 ? l.at : r.at,
          f = Math.abs(t),
          // its top stands a few pixels over the lip at the most: the ground above stays in sight
          big = Math.min(full * size * bulk, (rise * step + (dry ? 21 : 15)) / 30.5),
          out = FREE - (REACHES * big) / 16 + o,
          x = middle[0] + (e[0] - middle[0]) * f + n[0] * out,
          y = middle[1] + (e[1] - middle[1]) * f + n[1] * out,
          [X, Y] = this.on([x, y], s.lo);
        // the nearest foot is before, wherever the middle of the stone is
        this.items.push({
          depth: x + y + (REACHES * big) / 16,
          order,
          draw: () => this.stone(name, X, Y, big, light, wet, dry),
        });
      },
      green = !dry && TURFED.has(map.terrain[s.y * map.w + s.x]),
      lip = (t: number, wide: number, k: number) => {
        if (!green) return;
        const e = t < 0 ? l.at : r.at,
          f = Math.abs(t),
          p: Point = [
            middle[0] + (e[0] - middle[0]) * f - n[0] * 0.3,
            middle[1] + (e[1] - middle[1]) * f - n[1] * 0.3,
          ],
          [X, Y] = this.on(p, s.hi);
        this.items.push({
          depth: p[0] + p[1] + 0.75,
          order: 3,
          draw: () => this.clump(X, Y, wide, (i) => own(1000 + k * 200 + i)),
        });
      };
    // a fall runs down a cut in the rock: a wet crag stands at each side of it, before the water
    const lower = (s.y + axis) * map.w + s.x + 1 - axis;
    if (isRiver(map, s.y * map.w + s.x) && isRiver(map, lower)) {
      put('crag', -1.05, 0.62 + 0.14 * own(1), 0, 1, true);
      put('blocks', 1.05, 0.62 + 0.14 * own(2), 0, 1, true);
      return;
    }
    // the mass of it: a tall stone in the middle, and one over each joint with the next step
    const heavy = (q: number) => (q < 0.62 ? 'crag' : q < 0.88 ? 'blocks' : 'slab');
    // in the desert the sand has buried it there but for a block or two
    if (dry && heft < 0.46) {
      if (own(7) < 0.35) put('stones', own(4) - 0.5, 0.6, 0.08);
      return;
    }
    // where it sinks away the bank is turf, with a small stone at most
    if (heft < 0.37) {
      if (own(7) < 0.4) put(own(3) < 0.5 ? 'mossy' : 'blocks', own(4) - 0.5, 0.5, 0);
      if (own(9) < 0.5) lip(own(10) - 0.5, 3 + 3 * own(11), 0);
      return;
    }
    put(heavy(own(3)), (own(4) - 0.5) * 0.5, 0.96 + 0.2 * own(5), -0.08 * own(6));
    for (const [e, t] of [
      [l, -1],
      [r, 1],
    ] as const) {
      if (!e.on) {
        // the run ends: its stones grow small and scatter into the turf
        put(t < 0 ? 'fall_l' : 'fall_r', t * 0.72, 0.8 + 0.15 * own(8 + t), 0.02, 2);
        continue;
      }
      // a lower one behind closes the gap between them
      put(own(60 + t) < 0.5 ? 'crag' : 'blocks', t * 0.46, 0.66 + 0.14 * own(62 + t), -0.1, 0);
      if (own(12 + t) < (rise > 1 ? 0.92 : 0.7))
        put(
          own(16 + t) < 0.4 ? 'blocks' : 'crag',
          t * (0.66 + 0.3 * own(20 + t)),
          0.7 + 0.24 * own(24 + t),
          0.03 * own(28 + t),
        );
    }
    if (dry) {
      // blown sand lies against its foot and over its ends, and in the gaps between the stones
      for (const [k, t] of [-0.85, -0.3, 0.3, 0.85].entries()) {
        const end = t < 0 ? l : r;
        if (own(70 + k) > (end.on ? 0.6 : 0.95)) continue;
        const f = Math.abs(t),
          out = 0.3 + 0.08 * own(74 + k),
          p: Point = [
            middle[0] + (end.at[0] - middle[0]) * f + n[0] * out,
            middle[1] + (end.at[1] - middle[1]) * f + n[1] * out,
          ],
          [X, Y] = this.on(p, s.lo),
          wide = (5 + 6 * own(78 + k)) * (end.on ? 1 : 1.4);
        this.items.push({
          depth: p[0] + p[1] + 0.12,
          order: 4,
          draw: () => this.drift(X, Y, wide, 2 + 3 * own(82 + k), (i) => own(700 + k * 20 + i)),
        });
      }
    }
    // the rubble at the foot
    if (own(32) < (rise > 1 ? 0.55 : 0.3))
      put('stones', (own(33) - 0.5) * 1.5, 0.5 / (full * bulk), 0.1, 2);
    if (rise > 1 && own(34) < 0.3) put('scree', (own(35) - 0.5) * 1.4, 0.55, 0.06, 2);
    // and the turf over the lip
    for (const [k, t] of [-0.7, 0, 0.7].entries())
      if (own(40 + k) < 0.62) lip(t + 0.3 * (own(44 + k) - 0.5), 3 + 4 * own(48 + k), k);
    for (const k of [0, 1]) {
      if (dry || own(52 + k) > 0.5) continue;
      const t = (own(54 + k) - 0.5) * 1.6,
        e = t < 0 ? l.at : r.at,
        f = Math.abs(t),
        p: Point = [
          middle[0] + (e[0] - middle[0]) * f + n[0] * 0.4,
          middle[1] + (e[1] - middle[1]) * f + n[1] * 0.4,
        ],
        [X, Y] = this.on(p, s.lo);
      this.items.push({
        depth: p[0] + p[1] + 0.1,
        order: 4,
        draw: () => this.grass(X, Y, 4 + 5 * own(56 + k), (i) => own(400 + k * 20 + i)),
      });
    }
  }

  /**
   * What grows on a bank of turf between tile (x, y) and the next one along x (`axis` 0) or y: tall
   * grass at its foot and tussocks on its face, and on a bank that falls away from the camera a few
   * tufts along the crest, which is all of it that is seen. They stand in stretches.
   */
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
      levels = relief.tiles!,
      rise = levels[k] - levels[n];
    if (!rise || !free(k) || !free(n)) return;
    for (const i of [k, n]) {
      const climate = climateAtIndex(map, i);
      if (!TURFED.has(map.terrain[i]) || climate === Biome.Desert || climate === Biome.Mesa) return;
    }
    const { step } = relief.style,
      wx = x + map.originX,
      wy = y + map.originY,
      own = (q: number) => hash2(wx * 2 + axis + q * 127, wy + q * 19, map.seed + 5319),
      thick = surfaceNoise(wx / 1.6, wy / 1.6, 5321),
      lo = Math.min(levels[k], levels[n]) * step,
      hi = Math.max(levels[k], levels[n]) * step,
      near = rise > 0,
      at = (t: number, o: number): Point => (axis ? [x + t, y + 0.5 + o] : [x + 0.5 + o, y + t]);
    for (let q = 0; q < 4; q++) {
      if (own(q) > (thick - 0.3) * 1.9) continue;
      const t = (q + own(4 + q)) / 4 - 0.5,
        // of a near bank most stand at the foot, of a far one all on the crest
        up = near && own(8 + q) < 0.4,
        o = near ? (up ? -0.2 + 0.3 * own(12 + q) : 0.24 + 0.12 * own(12 + q)) : 0.3,
        p = at(t, o),
        [X, Y] = this.on(p, near ? (up ? lo + (hi - lo) * (0.32 - o) * 1.5 : lo) : hi),
        high = (near && !up ? 5 : 3.4) + 3.5 * own(16 + q);
      this.items.push({
        depth: p[0] + p[1] + 0.1,
        order: 4,
        draw: () => this.grass(X, Y, high, (i) => own(400 + q * 20 + i), 0),
      });
    }
  }

  /** The picture's world px of map point (x, y) at height `z`. */
  private on([x, y]: Point, z: number): Point {
    return [(x - y) * 32, (x + y) * 16 - z];
  }

  /** Lays stone `name` with the middle of its foot at world px (X, Y), `size` times as large as painted. */
  private stone(
    name: string,
    X: number,
    Y: number,
    size: number,
    light: number,
    wet: boolean,
    dry: boolean,
  ) {
    const { data, width: sheetWidth, resolution, frames } = this.sheet!,
      f = frames[name];
    if (!f) return;
    const { width, height, scale, left, top, px, shade, tops } = this,
      // texels to a pixel of the picture, and how many of them are averaged each way
      per = resolution / (scale * size),
      many = Math.max(1, Math.round(per)),
      x0 = (X - left) * scale - f.ax / per,
      y0 = (Y - top) * scale - f.ay / per,
      i0 = Math.max(0, Math.ceil(x0)),
      i1 = Math.min(width - 1, Math.floor(x0 + f.w / per)),
      j0 = Math.max(0, Math.ceil(y0)),
      j1 = Math.min(height - 1, Math.floor(y0 + f.h / per)),
      snow = Math.round(1.6 * scale);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        const u0 = Math.round((i + 0.5 - x0) * per - many / 2),
          v0 = Math.round((j + 0.5 - y0) * per - many / 2);
        for (let v = Math.max(0, v0); v < Math.min(f.h, v0 + many); v++)
          for (let u = Math.max(0, u0); u < Math.min(f.w, u0 + many); u++) {
            const k = ((f.y + v) * sheetWidth + f.x + u) * 4,
              o = data[k + 3];
            r += data[k] * o;
            g += data[k + 1] * o;
            b += data[k + 2] * o;
            a += o;
          }
        if (!a) continue;
        const p = j * width + i,
          cover = a / (many * many * 255);
        r /= a;
        g /= a;
        b /= a;
        if (cover < 0.55) {
          // the painted shade round its foot: it darkens what is there
          const k = 1 - 0.75 * cover;
          if (px[p * 4 + 3]) for (let c = 0; c < 3; c++) px[p * 4 + c] *= k;
          else shade[p] = (shade[p] & LIVE) + Math.round((shade[p] % LIVE || 100) * k);
          continue;
        }
        const dim = light * (wet ? 0.8 : 1),
          luma = 0.3 * r + 0.59 * g + 0.11 * b;
        if (dry) [r, g, b] = sandstone(luma);
        px[p * 4] = Math.min(255, r * dim);
        px[p * 4 + 1] = Math.min(255, g * dim);
        px[p * 4 + 2] = Math.min(255, b * dim);
        px[p * 4 + 3] = 255;
        shade[p] = wet ? 1 : 0;
        // (none falls in the desert)
        // snow lies on its pale faces above the middle, and along its upper edge
        const over = Math.round((j - snow + 0.5 - y0) * per);
        tops[p] =
          !dry &&
          ((luma > 158 && v0 < f.ay * 0.8) ||
            over < 0 ||
            data[((f.y + over) * sheetWidth + f.x + Math.max(0, Math.min(f.w - 1, u0))) * 4 + 3] <
              128)
            ? 1
            : 0;
      }
  }

  /** A clump of turf that hangs over an edge: a ragged mat, dark along its underside, with blades. */
  private clump(X: number, Y: number, wide: number, roll: (n: number) => number) {
    const n = 2 + Math.floor(wide / 2.4);
    for (const [down, k] of [
      [1.2, 60],
      [0, 90],
      [-1.1, 104],
    ])
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n - 0.5,
          x = X + (f + (roll(i) - 0.5) * 0.24) * 2 * wide,
          r = (1.2 + 2 * roll(10 + i)) * (1.15 - 1.1 * Math.abs(f)),
          y = Y + (roll(20 + i) - 0.5) * 2.4 + down;
        this.each(
          [0, 1, 2, 3, 4, 5].map((q): Point => {
            const a = (q / 6) * Math.PI * 2;
            return [x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 0.75];
          }),
          (p) => this.ground(p, k + LIVE),
        );
      }
    // blades over it, up from the turf and down over the edge
    const blades = Math.floor(wide * 1.6);
    for (let i = 0; i < blades; i++) {
      const f = (i + roll(30 + i)) / blades - 0.5,
        x = X + f * 2.1 * wide,
        y = Y + (roll(60 + i) - 0.5) * 2.5,
        up = roll(90 + i) < 0.55 ? -1.6 - 2.6 * roll(120 + i) : 1.8 + 2.4 * roll(120 + i);
      this.blade(
        [
          [x - 0.7, y],
          [x + 0.7, y],
          [x + (roll(150 + i) - 0.5) * 2.6, y + up],
        ],
        (up > 0 ? 74 : [84, 112, 122][i % 3]) + LIVE,
      );
    }
  }

  /** Sand blown over the foot of a rock: a low heap with a soft crest, lit from the left. */
  private drift(X: number, Y: number, wide: number, high: number, roll: (n: number) => number) {
    const lean = (roll(0) - 0.5) * 0.8,
      top: Point[] = [],
      foot: Point[] = [];
    for (let q = 0; q <= 10; q++) {
      const f = q / 5 - 1,
        up = Math.max(0, 1 - Math.abs(f - lean * (1 - f * f)) ** 1.6);
      top.push([X + f * wide, Y + f * 0.6 - high * up * (0.85 + 0.3 * roll(1 + q))]);
      foot.unshift([X + f * wide, Y + 2.6 * Math.sqrt(1 - f * f)]);
    }
    this.each([...top, ...foot], (p, x) =>
      this.ground(p, Math.round(107 - 13 * Math.max(0, (x - X) / wide))),
    );
  }

  /** Lays the ground itself over pixel `p`, `k` hundredths as light as it is; `LIVE` more: turf. */
  private ground(p: number, k: number) {
    this.px[p * 4 + 3] = 0;
    this.shade[p] = k;
    this.tops[p] = 0;
  }

  /** A tuft of tall grass. */
  private grass(X: number, Y: number, high: number, roll: (n: number) => number, live = LIVE) {
    const n = 7 + Math.floor(roll(0) * 5);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5,
        x = X + f * 6.5,
        h = high * (1 - 1.1 * f * f) * (0.7 + 0.5 * roll(1 + i));
      this.blade(
        [
          [x - 0.75, Y + 0.6],
          [x + 0.75, Y + 0.6],
          [x + f * 9 + (roll(12 + (i % 12)) - 0.5) * 2, Y - h],
        ],
        [74, 96, 122, 108][i % 4] + live,
      );
    }
  }

  /** Lays turf over a small outline, `k` hundredths as light as the ground is. */
  private blade(points: readonly Point[], k: number) {
    this.each(points, (p) => this.ground(p, k));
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
  private each(points: readonly Point[], of: (p: number, X: number, Y: number) => void) {
    const { width, height, scale, left, top } = this,
      ys = points.map((p) => p[1]),
      j0 = Math.max(0, Math.ceil((Math.min(...ys) - top) * scale - 0.5)),
      j1 = Math.min(height - 1, Math.ceil((Math.max(...ys) - top) * scale - 0.5) - 1);
    if (j1 < j0) return;
    this.spans(points, j0, j1);
    for (let j = j0; j <= j1; j++) {
      const y = top + (j + 0.5) / scale,
        i1 = Math.min(width - 1, Math.ceil((this.to[j - j0] - left) * scale - 0.5) - 1);
      for (let i = Math.max(0, Math.ceil((this.from[j - j0] - left) * scale - 0.5)); i <= i1; i++)
        of(j * width + i, left + (i + 0.5) / scale, y);
    }
  }

  /** Whether pixel `p` is rock. */
  rock(p: number) {
    return this.any && this.px[p * 4 + 3] > 0;
  }
  /** Whether it is a rock that stands before a fall's water. */
  before(p: number) {
    return this.rock(p) && this.shade[p] === 1;
  }
  /** Whether it is a flat top, where snow lies. */
  flat(p: number) {
    return this.any && this.tops[p] > 0;
  }
  /** What the turf at pixel `p` is multiplied by, on and before the rock; 0 where the ground is as it was. */
  turf(p: number) {
    return this.any ? (this.shade[p] % LIVE) / 100 : 0;
  }
  /** Whether it is turf that grows on the rock, on stony ground too. */
  green(p: number) {
    return this.any && this.shade[p] > LIVE;
  }
  colour(p: number, out: number[]) {
    for (let c = 0; c < 3; c++) out[c] = this.px[p * 4 + c];
  }
}
