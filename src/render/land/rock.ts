/**
 * The bare rock of steep ground: painted blocks with broad facets, the same as lie about on high
 * land. Each stands whole on the wall, from the back to the front, so a cliff's edge is the outline
 * of its blocks and its form is real; large ones where the wall is tall, small ones on a low bank,
 * and broken stone at its foot. Nothing casts a shadow.
 *
 * What is a wall is the painter's to say (landscape.worker.ts); this lays the blocks of a chunk out
 * before its pixels are painted, in the plane of the picture, so none is stretched over a slope.
 */
import { hash2 } from '../../engine/rng';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';

/** The sheet of blocks (tools/rock-blocks.mjs): cells a side in texels, and how many. */
const SIDE = 128,
  ROW = 4,
  CELLS = 8;
/** The width and height the sheet has. */
export const ROCK_SHEET = [SIDE * ROW, (SIDE * CELLS) / ROW] as const;
/** The painted blocks by cell; the long heaps run along a wall that looks to the light, or away. */
const CRAG = 0,
  GROUP = 1,
  HEAP_LIT = 2,
  HEAP_TURNED = 3,
  SLAB = 4,
  MOSSY = 5,
  STONES = 6,
  SCREE = 7;

/** A block at one size: four bytes of colour a texel, and which of them are its flat top. */
interface Stamp {
  w: number;
  h: number;
  /** its foot */
  ax: number;
  ay: number;
  px: Uint8Array;
  top: Uint8Array;
}
/** World px a block is wide, in steps; and how much taller than painted it may be. */
const SIZES = [9, 12, 15, 19, 24, 30, 38, 48, 60] as const,
  STRETCH = [0.88, 1, 1.18] as const;

/** The colour the painted rock is brought to: the grey-cream of the boulders on the land. */
const WARM = [0.98, 0.965, 0.955];

/** Cell `cell` of the sheet, `wide` x `wide * stretch` texels: each texel the mean of its source. */
function shrink(sheet: Uint8ClampedArray, cell: number, w: number, h: number): Stamp {
  const x0 = (cell % ROW) * SIDE,
    y0 = Math.floor(cell / ROW) * SIDE,
    px = new Uint8Array(w * h * 4),
    top = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u0 = Math.floor((x * SIDE) / w),
        u1 = Math.max(u0 + 1, Math.floor(((x + 1) * SIDE) / w)),
        v0 = Math.floor((y * SIDE) / h),
        v1 = Math.max(v0 + 1, Math.floor(((y + 1) * SIDE) / h));
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let v = v0; v < v1; v++)
        for (let u = u0; u < u1; u++) {
          const k = ((y0 + v) * SIDE * ROW + x0 + u) * 4,
            c = sheet[k + 3];
          r += sheet[k] * c;
          g += sheet[k + 1] * c;
          b += sheet[k + 2] * c;
          a += c;
        }
      if (!a) continue;
      const o = (y * w + x) * 4;
      px[o] = Math.min(255, (r / a) * WARM[0]);
      px[o + 1] = (g / a) * WARM[1];
      px[o + 2] = (b / a) * WARM[2];
      const cover = a / ((u1 - u0) * (v1 - v0));
      // its edge is crisp
      px[o + 3] = Math.max(0, Math.min(255, (cover - 128) * 2.2 + 128));
      if (0.3 * px[o] + 0.59 * px[o + 1] + 0.11 * px[o + 2] > 176) top[y * w + x] = 1;
    }
  return { w, h, ax: w >> 1, ay: h - Math.max(1, Math.round(h * 0.06)), px, top };
}

/** What the painter says of the ground a block would stand on. */
export interface Wall {
  /** how much it is wall, 0 to 1 */
  much: number;
  /** levels the wall climbs hereabouts */
  tall: number;
  /** the side it looks to: 1 to the light, -1 away from it */
  face: number;
  /** how close under a wall it lies, 0 to 1: broken stone gathers there */
  under: number;
  /** world px the wall goes on up behind it: no stone stands far over a crest */
  rise: number;
  /** the levels it lies above the lowland */
  high: number;
}

/** World px between two places for a block, by round: crags, blocks, scree. */
const ROUNDS = [
  { across: 27, down: 20, seed: 5099 },
  { across: 11.5, down: 8, seed: 5101 },
  { across: 17, down: 8, seed: 5113 },
] as const;

/** A block where it stands. */
interface Stand {
  /** the foot, in the picture's world px */
  X: number;
  Y: number;
  size: number;
  cell: number;
  stretch: number;
  face: number;
  tone: number;
}

/** The blocks of one chunk. */
export class RockPainter {
  private sheet: Uint8ClampedArray | null = null;
  private readonly stamps = new Map<number, Stamp>();
  /** per pixel its colour and cover, and whether it is a flat top */
  private px = new Uint8Array(0);
  private tops = new Uint8Array(0);
  /** whether any block stands on this chunk */
  any = false;
  /** Takes the sheet of painted blocks. Without it no block stands and `ready` is false. */
  take(sheet: Uint8ClampedArray) {
    this.sheet = sheet;
  }
  get ready() {
    return !!this.sheet;
  }
  private readonly list: Stand[] = [];

  /**
   * Lays out the blocks of a picture `width` x `height` with (left, top) at its corner and `scale`
   * pixels to a world pixel. `wallAt` tells of the ground seen at a point of the picture, or null
   * where none can be wall.
   */
  begin(
    map: LandscapeMap,
    picture: { left: number; top: number; width: number; height: number; scale: number },
    wallAt: (sx: number, sy: number) => Wall | null,
  ) {
    const { left, top, width, height, scale } = picture,
      // the world's own screen plane, so that every chunk and a grown map have the same blocks
      shiftX = (map.originX - map.originY) * 32,
      shiftY = (map.originX + map.originY) * 16,
      { list } = this,
      out = 44;
    list.length = 0;
    ROUNDS.forEach(({ across, down, seed }, round) => {
      const i1 = Math.ceil((left + shiftX + width / scale + out) / across),
        j1 = Math.ceil((top + shiftY + height / scale + 100) / down);
      for (let j = Math.floor((top + shiftY - 8) / down); j <= j1; j++)
        for (let i = Math.floor((left + shiftX - out) / across); i <= i1; i++) {
          const X = (i + (j & 1 ? 0.5 : 0) + (hash2(i, j, seed) - 0.5) * 0.8) * across,
            Y = (j + (hash2(i, j, seed + 1) - 0.5) * 0.8) * down,
            wall = wallAt(X - shiftX, Y - shiftY);
          if (!wall) continue;
          const roll = hash2(i, j, seed + 2),
            pick = hash2(i, j, seed + 3);
          let size: number, cell: number;
          if (round === 2) {
            if (roll > wall.under * (1 - wall.much)) continue;
            cell = pick < 0.5 ? SCREE : STONES;
            size = 1 + Math.floor(hash2(i, j, seed + 5) * 3);
          } else {
            if (wall.much < 0.1 + 0.4 * roll) continue;
            const kind = hash2(i, j, seed + 5),
              heap = wall.face > 0 ? HEAP_LIT : HEAP_TURNED;
            if (round === 0) {
              // crags stand on tall walls alone, the broadest where the wall swells
              if (wall.tall < 2.4) continue;
              const swell = surfaceNoise(X / 120, Y / 120, 5131);
              if (swell < 0.36) continue;
              const broad = swell > 0.48 && wall.tall > 3.4;
              size = broad && pick < 0.35 ? 8 : broad && pick < 0.75 ? 7 : pick < 0.8 ? 6 : 5;
              cell = kind < 0.5 ? CRAG : kind < 0.8 ? heap : SLAB;
            } else {
              // few small ones on a tall wall: they fill the clefts between its crags
              if (wall.tall > 3 && hash2(i, j, seed + 7) < 0.4) continue;
              size = Math.min(wall.tall > 1.6 ? 5 : 4, 1 + Math.floor(pick * 5));
              cell =
                kind < 0.34
                  ? CRAG
                  : kind < 0.56
                    ? GROUP
                    : kind < 0.82
                      ? heap
                      : kind < 0.94
                        ? SLAB
                        : MOSSY;
            }
            while (size > 1 && SIZES[size] * 0.85 > wall.rise + 9) size--;
          }
          list.push({
            ...{ X: X - shiftX, Y: Y - shiftY, size, face: wall.face },
            stretch: Math.floor(hash2(i, j, seed + 4) * STRETCH.length),
            cell,
            tone: 0.9 + 0.2 * hash2(i, j, seed + 6),
          });
        }
    });
    this.any = list.length > 0;
    if (!this.any) return;
    const size = width * height;
    if (this.tops.length < size) {
      this.px = new Uint8Array(size * 4);
      this.tops = new Uint8Array(size);
    } else {
      this.px.fill(0, 0, size * 4);
      this.tops.fill(0, 0, size);
    }
    list.sort((a, b) => a.Y - b.Y || a.X - b.X);
    const { px, tops } = this;
    for (const s of list) {
      const stamp = this.stampOf(s.cell, s.size, s.stretch, scale),
        x0 = Math.round((s.X - left) * scale) - stamp.ax,
        y0 = Math.round((s.Y - top) * scale) - stamp.ay,
        side = s.face > 0 ? LIT : TURNED,
        much = Math.abs(s.face),
        light = side.map((v) => (1 + v * much) * s.tone),
        x1 = Math.min(stamp.w, width - x0);
      for (let y = Math.max(0, -y0); y < stamp.h && y + y0 < height; y++)
        for (let x = Math.max(0, -x0); x < x1; x++) {
          const k = (y * stamp.w + x) * 4,
            a = stamp.px[k + 3];
          if (!a) continue;
          const p = (y + y0) * width + x + x0,
            o = p * 4,
            t = a / 255;
          for (let c = 0; c < 3; c++)
            px[o + c] +=
              (Math.min(236, stamp.px[k + c] * light[c]) - px[o + c]) * (px[o + 3] ? t : 1);
          px[o + 3] = Math.max(px[o + 3], a);
          tops[p] = stamp.top[y * stamp.w + x];
        }
    }
  }

  private stampOf(cell: number, size: number, stretch: number, scale: number) {
    const key = ((cell * SIZES.length + size) * STRETCH.length + stretch) * 8 + scale;
    let stamp = this.stamps.get(key);
    if (!stamp) {
      const w = Math.round(SIZES[size] * scale);
      stamp = shrink(this.sheet!, cell, w, Math.round(w * STRETCH[stretch]));
      this.stamps.set(key, stamp);
    }
    return stamp;
  }

  /** How much of pixel `p` is rock, 0 to 1. */
  cover(p: number) {
    return this.any ? this.px[p * 4 + 3] / 255 : 0;
  }
  /** Whether it is the flat top of a block, where snow lies. */
  top(p: number) {
    return this.tops[p] > 0;
  }
  /** The rock's colour at pixel `p`; `mass` (-1 to 1) is its broad stain. */
  colour(p: number, mass: number, out: number[]) {
    for (let c = 0; c < 3; c++) out[c] = this.px[p * 4 + c] * (1 + STAIN[c] * mass);
  }
}

/** What a wall makes of red, green and blue that looks to the light, and one that looks away. */
const LIT = [0.04, 0.03, 0],
  TURNED = [-0.17, -0.14, -0.07];
/** What the broad stains of a cliff make of them, one way and the other. */
const STAIN = [0.13, 0.11, 0.07];
/** What the plain rock picture keeps of its light behind the blocks of a wall. */
const DEEP = 0.62;
/** Makes of plain rock in `out` the rock behind blocks, on a wall that looks to the light (1) or not (-1). */
export function rockBehind(face: number, out: number[]) {
  const side = face > 0 ? LIT : TURNED,
    much = Math.min(1, Math.abs(face));
  for (let c = 0; c < 3; c++) out[c] *= DEEP * (1 + side[c] * much);
}
