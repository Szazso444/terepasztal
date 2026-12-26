/**
 * The cliffs of the red country as they are seen: painted buttresses
 * (`public/assets/land_mesawall.png`, tools/mesa-walls.mjs) set side by side along every step of two
 * levels or more that looks to the camera, and here and there along a low one. They overlap, so that the joint of two falls into the dark
 * cleft painted at the side of the nearer one; they are of different width and size, stand a little
 * forward or back, and turn round a corner by the way each of them looks. Their rim is the rim of the
 * table land. Fallen boulders lie at the foot and, one by one, on the worn low steps.
 *
 * They are laid into the plane of the picture before the chunk's pixels are painted, so a frame costs
 * nothing more, and building there paints the chunk anew. The wall of mesaCliff.ts stays behind them:
 * it shows where two of them leave a gap, and where a line runs through the step none stands.
 *
 * Everything is a function of the seed, the position and the levels a few tiles round.
 */
import { hash2 } from '../../engine/rng';
import { Terrain } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { FORM, OVER, insideOf } from '../mesaCliff';
import { bendsOf, wornShare, type TerrainRelief } from '../terrainRelief';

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
  front: [['f_a', 'f_e'], ['f_c', 'l_h', 's_h', 'l_d'], ['f_wide']],
  shaded: [
    ['s_d', 's_c', 's_f', 'f_e'],
    ['s_b', 's_g', 's_e', 's_h'],
    ['s_wide_a', 's_wide_c', 's_wide_b'],
  ],
} as const;
/** Half the room each takes along the wall, tiles; they overlap a little. */
const HALF = [0.22, 0.3, 0.56],
  HALF_CORNER = 0.72,
  /** a great buttress that stands out from the wall, and a notch where the wall falls back */
  HALF_GREAT = 0.4,
  HALF_NOTCH = 0.27;
/** How large each is against the step, from and to: slender ones are slighter, a great one towers. */
const SIZES = [
    [0.84, 0.98],
    [0.95, 1.08],
    [1, 1.12],
  ] as const,
  GREAT = [1.24, 1.4] as const;
const BOULDERS = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d'],
  PEBBLES = ['stone_a', 'stone_b', 'stone_c'];

/** World px from the rim to the foot of a buttress of size 1. */
const TALL = 39;
/** World px its foot reaches below the foot of the step, for it leans out and spreads. */
const LEAN = 7.5;
/** Places a buttress may have along the side of a tile. */
const SLOTS = 5;
/** Turns of the ranking looked ahead. */
const REACH = 3;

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
  /** one of the few that stand well out, or that are missing */
  odd: '' | 'great' | 'notch';
  /** whether boulders lie heaped at its foot */
  heap: boolean;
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
  /** world px of the anchor on the picture, and the size */
  X: number;
  Y: number;
  size: number;
  /** height of the ground its foot stands on, and of the rim, world px */
  lo: number;
  hi: number;
  /** it lies back in a notch: no cap, and little light comes there */
  dark?: boolean;
  /** nothing stands before it and it is this chunk's: where it covers, the ground need not be asked */
  sure?: boolean;
  /** the part of its width that is drawn, from its anchor: all of it when left out */
  from?: number;
  to?: number;
  /** px down for each px to the right that it is drawn askew, its uprights staying upright */
  lean: number;
}

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class MesaWalls {
  /** whether any stands on the chunk */
  any = false;
  sheet: PieceSheet | null = null;
  /** per pixel: colour, and how much of it covers */
  private px = new Uint8Array(0);
  /** per pixel: the depth (map x + y) of its rim */
  private near = new Float32Array(0);
  /** and the height its foot stands at, world px: it hides nothing lower */
  private foot = new Float32Array(0);
  private rim = new Float32Array(0);
  private certain = new Uint8Array(0);
  private readonly slots = new Map<number, Slot[]>();
  private map!: LandscapeMap;
  private relief!: TerrainRelief;
  private free!: (tile: number) => boolean;

  /**
   * Lays the walls of map rectangle (x, y, w, h) into a picture `width` x `height` with (left, top) at
   * its corner and `scale` pixels to a world px. `free` says whether a tile may carry them.
   */
  begin(
    map: LandscapeMap,
    relief: TerrainRelief,
    area: { x: number; y: number; w: number; h: number },
    picture: { left: number; top: number; width: number; height: number; scale: number },
    free: (tile: number) => boolean,
  ) {
    this.any = false;
    if (!relief.mesa || !relief.tiles || !this.sheet) return;
    this.map = map;
    this.relief = relief;
    this.free = free;
    this.area = area;
    this.slots.clear();
    const items: Item[] = [],
      // a wall stands before what lies up to its own height behind it
      far = 3,
      nearer = 3;
    for (let y = area.y - far; y < area.y + area.h + nearer; y++)
      for (let x = area.x - far; x < area.x + area.w + nearer; x++) this.on(x, y, items);
    if (!items.length) return;
    this.any = true;
    const size = picture.width * picture.height;
    if (this.near.length < size) {
      this.px = new Uint8Array(size * 4);
      this.near = new Float32Array(size);
      this.foot = new Float32Array(size);
      this.rim = new Float32Array(size);
      this.certain = new Uint8Array(size);
      this.shown = new Uint8Array(size);
    } else {
      this.px.fill(0, 0, size * 4);
      this.near.fill(0, 0, size);
      this.shown.fill(0, 0, size);
      this.certain.fill(0, 0, size);
    }
    items.sort((a, b) => a.depth - b.depth || a.order - b.order || a.X - b.X);
    for (const i of items) this.draw(i, picture);
  }

  /** The places along the two sides of tile (x, y) that look to the camera. */
  private slotsOf(x: number, y: number): readonly Slot[] {
    const { map, relief } = this,
      { w, h } = map;
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return NONE;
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
          t = (s + 0.5 + 0.7 * (roll(1) - 0.5)) / SLOTS - 0.5,
          // the wall swings round its corners as mesaCliff.ts has it
          mx = axis ? x + t : x + 0.5,
          my = axis ? y + 0.5 : y + t,
          i = Math.floor(mx),
          j = Math.floor(my),
          u = mx - i,
          v = my - j,
          mid = (px: number, py: number) => plane[py * w + px] ?? 0,
          gx = (mid(i - 1, j) - mid(i + 1, j)) * (1 - u) + (mid(i, j) - mid(i + 2, j)) * u,
          gy = (mid(i, j - 1) - mid(i, j + 1)) * (1 - v) + (mid(i, j) - mid(i, j + 2)) * v,
          g = Math.hypot(gx, gy) || 1,
          nx = gx / g,
          ny = gy / g,
          kind = ny - nx > 0.42 ? 'lit' : ny - nx < -0.42 ? 'shaded' : 'front',
          own = roll(2),
          // along a low step they are small, so they are the broad ones
          mass = own > (low ? 0.5 : 0.78) ? 2 : low || own > 0.5 ? 1 : 0,
          lot = roll(6),
          odd = low ? '' : lot < 0.1 ? 'great' : lot > 0.965 ? 'notch' : '',
          // some stand forward, some back
          out =
            this.rimAt(mx, my, nx, ny, tiles[k]) -
            OVER +
            (odd === 'great'
              ? 0.17 + 0.1 * roll(4)
              : odd === 'notch'
                ? -0.2
                : (roll(4) - 0.6) * 0.12);
        // a low step is a worn slope but for a stretch here and there
        if (low && wornShare(relief, j * w + i, w, u, v, mx + map.originX, my + map.originY) > 0.3)
          continue;
        list.push({
          x: mx + nx * out,
          y: my + ny * out,
          nx,
          ny,
          kind,
          mass,
          odd,
          heap: !low && roll(7) < 0.045,
          half:
            odd === 'great'
              ? HALF_GREAT
              : odd === 'notch'
                ? HALF_NOTCH
                : (mass === 2 && kind === 'front' ? HALF_CORNER : HALF[mass]) * (low ? 0.5 : 1),
          slim: low ? 0.55 : 1,
          lo: tiles[n] * step,
          hi: tiles[k] * step,
          // the great ones take their places first
          rank: (odd === 'notch' ? 4 : odd ? 3 : mass) + roll(3),
          above: k,
          below: n,
          stands: [],
        });
      }
    }
    return list;
  }

  /**
   * How far along (nx, ny) from map point (x, y) the top of the rock of level `l` ends, tiles: there the
   * ground of the table land breaks off, and there the painted rims stand.
   */
  private rimAt(x: number, y: number, nx: number, ny: number, l: number) {
    const { map, relief } = this,
      { w, h } = map,
      t = relief.tiles!,
      bends = bendsOf(relief, w, h),
      inside = (o: number) => {
        const px = x + nx * o,
          py = y + ny * o,
          i = Math.floor(px),
          j = Math.floor(py),
          k = j * w + i;
        return (
          insideOf(
            ...([l, t[k], t[k + 1], t[k + w], t[k + w + 1], px - i, py - j] as const),
            ...([px + map.originX, py + map.originY, 0, bends, k] as const),
          ) +
            FORM.layers[5] >
          0
        );
      };
    let lo = 0.48,
      hi = 0.48;
    while (lo > -0.6 && !inside(lo)) {
      hi = lo;
      lo -= 0.08;
    }
    for (let n = 0; n < 3 && hi > lo; n++) {
      const m = (lo + hi) / 2;
      if (inside(m)) lo = m;
      else hi = m;
    }
    return lo;
  }

  /** The places round (x, y) in reach. */
  private *round(p: Slot, tx: number, ty: number) {
    const far = Math.ceil(p.half + HALF_CORNER);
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

  /** Whether a slender one stands at `p` behind the others: where they leave a gap. */
  private fills(p: Slot, tx: number, ty: number) {
    const w = this.map.w,
      open = (q: Slot, qx: number, qy: number) => {
        if (this.stands(q, qx, qy, REACH)) return false;
        for (const s of this.round(q, qx, qy))
          if (
            Math.hypot(s.x - q.x, s.y - q.y) < s.half * (s.odd === 'notch' ? 1.05 : 0.72) &&
            this.stands(s, s.above % w, Math.floor(s.above / w), REACH)
          )
            return false;
        return true;
      };
    if (!open(p, tx, ty)) return false;
    for (const s of this.round(p, tx, ty))
      if (
        Math.hypot(s.x - p.x, s.y - p.y) < 0.21 * p.slim &&
        s.rank > p.rank &&
        open(s, s.above % w, Math.floor(s.above / w))
      )
        return false;
    return true;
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
  private area = { x: 0, y: 0, w: 0, h: 0 };

  /** What has its foot by tile (x, y). */
  private on(x: number, y: number, items: Item[]) {
    const { map, relief } = this,
      { w } = map;
    for (const p of this.slotsOf(x, y)) {
      const stands = this.stands(p, x, y, REACH);
      if (!stands && !this.fills(p, x, y)) continue;
      const wx = Math.round((p.x + map.originX) * 64),
        wy = Math.round((p.y + map.originY) * 64),
        roll = (q: number) => hash2(wx + q * 311, wy - q * 173, map.seed + 5503),
        notch = stands && p.odd === 'notch',
        great = stands && p.odd === 'great',
        mass = great ? 1 : notch ? 0 : stands ? p.mass : p.slim < 1 ? 1 : 0,
        list = BUTTRESSES[p.kind][mass],
        rise = p.hi - p.lo,
        [least, most] = great ? GREAT : SIZES[mass],
        size = ((rise + LEAN) / TALL) * (least + (most - least) * roll(2)),
        // the wall's own way across the picture: a broad piece follows it, a slender one keeps its shape
        slope = (0.5 * (p.ny - p.nx)) / Math.max(1, p.ny + p.nx),
        // round a side of the form only the half that looks to the camera is seen
        edgeOn = p.ny + p.nx < 0.6 && p.kind !== 'front',
        // a filler stands behind its neighbours
        depth = p.x + p.y - (stands ? 0 : 0.2) + (great ? 0.15 : 0),
        X = (p.x - p.y) * 32,
        Y = (p.x + p.y) * 16 - p.hi - (great ? 2 : 0);
      // by turns along the wall, so that no two side by side are the same
      const turn = Math.floor((p.kind === 'shaded' ? wy : wx) / 40) + Math.floor(roll(1) * 2) * 3;
      items.push({
        ...{
          depth,
          order: 1,
          X,
          Y,
          size,
          lo: p.lo,
          hi: p.hi,
          sure: !notch && this.open(p, x, y),
          from: edgeOn && p.kind === 'shaded' ? -0.12 : -1,
          to: edgeOn && p.kind === 'lit' ? 0.12 : 1,
          lean: p.kind === 'front' ? 0 : slope * [0.2, 0.35, 0.72][mass],
          dark: notch,
        },
        id: list[((turn % list.length) + list.length) % list.length],
      });
      // what has come down lies heaped in a few places, and the foot between them is bare
      const lie = p.heap ? 7 : stands && roll(3) < 0.07 ? 1 : 0;
      for (let q = 0; q < lie; q++) {
        const at = 10 + q * 5,
          // the large ones against the wall, the small ones further out
          big = 1 - q / 7,
          o = 0.4 + 0.42 * (1 - big) * roll(at) + 0.08 * roll(at + 1),
          along = (roll(at + 2) - 0.5) * (lie > 1 ? 1.5 : 0.5),
          bx = p.x + p.nx * o + along * p.ny,
          by = p.y + p.ny * o - along * p.nx;
        items.push({
          depth: bx + by + 0.2,
          order: 2,
          id: BOULDERS[Math.floor(roll(at + 3) * BOULDERS.length)],
          X: (bx - by) * 32,
          Y: (bx + by) * 16 - p.lo,
          size:
            (0.45 + (lie > 1 ? 0.85 * big : 0.3) * (0.7 + 0.5 * roll(at + 4))) * unit(rise / 24),
          lo: p.lo,
          hi: p.lo,
          lean: 0,
        });
      }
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
          big = s === 0;
        items.push({
          depth: bx + by,
          order: 2,
          id: big
            ? BOULDERS[Math.floor(roll(axis * 20 + 9) * BOULDERS.length)]
            : PEBBLES[Math.floor(roll(axis * 20 + s + 9) * PEBBLES.length)],
          X: (bx - by) * 32,
          Y: (bx + by) * 16 - tiles[n] * relief.style.step,
          size: big ? 0.45 + 0.4 * roll(axis * 20 + 12) : 0.7 + 0.4 * roll(axis * 20 + s + 12),
          lo: tiles[n] * relief.style.step,
          hi: tiles[n] * relief.style.step,
          lean: 0,
        });
      }
    }
  }

  private draw(
    { id, X, Y, size, depth, lo, hi, lean, from = -1, to = 1, sure, dark }: Item,
    pic: { left: number; top: number; width: number; height: number; scale: number },
  ) {
    const { data, width: wide, resolution, frames } = this.sheet!,
      f = frames[id];
    if (!f) return;
    const { px, near } = this,
      // texels to a pixel of the picture
      per = resolution / (pic.scale * size),
      x0 = (X - pic.left) * pic.scale - f.ax / per,
      y0 = (Y - pic.top) * pic.scale - f.ay / per,
      i0 = Math.max(0, Math.floor(x0)),
      i1 = Math.min(pic.width - 1, Math.ceil(x0 + f.w / per)),
      off = Math.abs(lean) * (Math.max(f.ax, f.w - f.ax) / per),
      j0 = Math.max(0, Math.floor(y0 - off)),
      j1 = Math.min(pic.height - 1, Math.ceil(y0 + f.h / per + off));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        // the texels under the pixel, each for as much of it as it fills
        const u0 = Math.max(0, f.ax + from * f.w, (i - x0) * per),
          u1 = Math.min(f.w, f.ax + to * f.w, (i + 1 - x0) * per),
          down = lean * ((i + 0.5 - x0) * per - f.ax),
          v0 = Math.max(dark ? f.ay : 0, (j - y0) * per - down),
          v1 = Math.min(f.h, (j + 1 - y0) * per - down);
        if (u1 <= u0 || v1 <= v0) continue;
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let v = Math.floor(v0); v < v1; v++) {
          const tall = Math.min(v1, v + 1) - Math.max(v0, v);
          for (let u = Math.floor(u0); u < u1; u++) {
            const k = ((f.y + v) * wide + f.x + u) * 4,
              o = data[k + 3] * tall * (Math.min(u1, u + 1) - Math.max(u0, u));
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
          cover = a / (per * per * 255),
          was = px[o + 3] / 255,
          whole = cover + was * (1 - cover);
        for (let c = 0; c < 3; c++) {
          const own = ((c === 0 ? r : c === 1 ? g : b) / a) * (dark ? DIM[c] : 1);
          px[o + c] = (own * cover + px[o + c] * was * (1 - cover)) / whole;
        }
        px[o + 3] = Math.round(255 * Math.min(1, whole));
        // the cap runs out over the ground of the top: there both are asked
        this.certain[p] =
          px[o + 3] < 255 ? 0 : cover > 0.98 ? (sure ? 1 : 0) : this.certain[p] && sure ? 1 : 0;
        if (cover > 0.3 || !near[p]) {
          near[p] = Math.max(near[p], depth);
          this.foot[p] = lo;
          // over a notch the ground of the top goes on: marked by a height below 0
          this.rim[p] = dark ? -hi : hi;
        }
      }
  }

  /** Gives the colour at pixel `p` where only the wall can show there, whatever ground is behind it. */
  only(p: number, color: number[]) {
    if (!this.any || !this.certain[p]) return false;
    for (let c = 0; c < 3; c++) color[c] = this.px[p * 4 + c];
    this.shown[p] = 1;
    return true;
  }
  /** Whether a wall showed at pixel `p` when it was painted. */
  covers(p: number) {
    return this.shown[p] > 0;
  }
  private shown = new Uint8Array(0);

  /**
   * Lays the wall at pixel `p` over `color`, unless the ground there, at map depth `depth` (x + y) and height `z`,
   * lies nearer the camera than the wall's foot. Returns how much of it covers.
   */
  over(p: number, depth: number, z: number, color: number[], share: number) {
    const a = this.px[p * 4 + 3];
    if (!a || z < this.foot[p] - 2) return 0;
    // it leans out over the ground at its foot, and hides nothing higher that stands before it
    if (this.rim[p] < 0 && z > -this.rim[p] - 1) return 0;
    const before = z < this.foot[p] + 6 ? 2.7 : this.rim[p] > 0 && z > this.rim[p] - 1 ? 0.34 : 1;
    if (depth > this.near[p] + before) return 0;
    const k = (a / 255) * share;
    this.shown[p] = k > 0.4 ? 1 : 0;
    for (let c = 0; c < 3; c++) color[c] += (this.px[p * 4 + c] - color[c]) * k;
    return k;
  }
}
const NONE: readonly Slot[] = [],
  /** what is left of the light in a notch, per channel */
  DIM = [0.5, 0.43, 0.44];
