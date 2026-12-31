/**
 * Small painted pictures laid into the ground itself: the heaps of sand at a plant's foot and what
 * lies or grows beside it (sandUnder.ts, handed over with the pools of shade by undergrowth.ts), and
 * the stones and the dry grass the desert is strewn with, which are set out here. None of it ever
 * moves, so the painter lays it down once with the chunk it is on and it costs a frame nothing.
 */
import { hash2 } from '../../engine/rng';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';
import { surfaceNoise } from '../terrainMaterials';
import { BED, desertAt, newSpot, onSlipFace, rillAt } from './desertLand';
import { oasesIn, toOasis } from './oases';
import { POOL_SIZE } from './shade';

/** An atlas as the painter reads it: a picture and where each piece is in it. */
export interface StoneSheet {
  data: Uint8ClampedArray;
  width: number;
  /** texels to a world pixel */
  resolution: number;
  frames: Readonly<
    Record<string, { x: number; y: number; w: number; h: number; ax: number; ay: number }>
  >;
}

/** What may be laid, by its place in the list: a list of pools has numbers only. */
export const LAID = [
  ...['heap_0', 'heap_1', 'heap_2', 'desert_grass_small', 'desert_grass', 'thornbush'],
  ...['dark_stones', 'dark_boulders', 'carved_rock', 'branch'],
  ...['ledge_mound', 'rubble', 'slabs'],
] as const;
export type LaidId = (typeof LAID)[number];
/** A picture in a list of pools (shade.ts): where, how large (below 0: mirrored), which, its tint; LAID_MARK for its cover. */
export const LAID_MARK = -1;
export const laidEntry = (
  x: number,
  y: number,
  sx: number,
  sy: number,
  id: LaidId,
  tint: number,
) => [x, y, sx, sy, LAID.indexOf(id), tint, 0, LAID_MARK];

interface Item {
  id: LaidId;
  /** its foot, world px, and its size against the painted one */
  x: number;
  y: number;
  sx: number;
  sy: number;
  tint: number;
}
type Area = Record<'x' | 'y' | 'w' | 'h', number>;
type Picture = Record<'left' | 'top' | 'width' | 'height' | 'scale', number>;

/** Under a step only what has fallen: the rock itself comes out of it (crags.ts). */
const FALLEN: readonly LaidId[] = ['dark_boulders', 'dark_stones'];
const STONES: readonly LaidId[] = ['dark_boulders', 'carved_rock', 'dark_boulders', 'dark_stones'],
  SHRUBS: readonly LaidId[] = ['thornbush', 'thornbush', 'desert_grass'],
  DRY: readonly LaidId[] = ['desert_grass', 'thornbush', 'desert_grass', 'desert_grass_small'];

/** Winter takes the warmth out of them. */
const COLD = 0xd8d0c8,
  COLD_STONE = 0xbcc8dc,
  /** and the sun bleaches the grass to straw */
  DRIED = 0xffe2ac,
  /** dead wood is as brown as it is grey */
  WEATHERED = 0xd2b48e;
/** World px a heap of sand is wide at size 1, and its colours to the lee and to the wind. */
const HEAP = 58,
  HEAP_SHADE = [214, 164, 106],
  HEAP_LIT = [252, 220, 156],
  HEAP_COLD_SHADE = [186, 162, 132],
  HEAP_COLD_LIT = [240, 224, 192];
const spot = newSpot();
const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/** Tiles from one group to the next, at the most one to a square of the land. */
const OUTCROP = 7;
/** Groups of the open sand: tiles from the middle, which, and how large. What grows stands in the lee, at the right. */
const GROUPS: readonly (readonly (readonly [number, number, LaidId, number])[])[] = [
  // a low outcrop and its debris
  [
    [0, 0, 'ledge_mound', 1.25],
    [1, -1, 'desert_grass', 0.95],
    [1, 0, 'rubble', 0.72],
    [0, 1, 'dark_stones', 0.8],
    [-1, 1, 'slabs', 0.7],
  ],
  // a dead trunk that has gathered thorn
  [
    [0, 0, 'branch', 1.15],
    [1, 0, 'thornbush', 1],
    [1, -1, 'desert_grass_small', 1.1],
    [0, 1, 'dark_stones', 0.7],
  ],
  // slabs of a bed laid bare
  [
    [0, 0, 'slabs', 1.15],
    [1, 0, 'slabs', 0.7],
    [1, -1, 'carved_rock', 0.8],
    [0, -1, 'desert_grass', 0.85],
    [-1, 0, 'dark_stones', 0.7],
  ],
];
/** Whether the ground about tile (x, y) is wide and level enough for a dune to be painted there (desert.ts). */
function roomy(levels: Uint8Array | undefined, w: number, h: number, x: number, y: number) {
  if (!levels) return true;
  let same = 0,
    all = 0;
  for (let b = Math.max(0, y - 4); b <= Math.min(h - 1, y + 4); b++)
    for (let a = Math.max(0, x - 4); a <= Math.min(w - 1, x + 4); a++) {
      all++;
      if (levels[b * w + a] === levels[y * w + x]) same++;
    }
  return same > all * 0.85;
}
/** Whether no steep side of a dune, nor the sand that has slid from it, is near: they stay clean. */
function offDunes(wx: number, wy: number, way: number) {
  for (let q = 0; q < 24; q++) {
    const far = 0.6 * (1 + Math.floor(q / 8));
    if (onSlipFace(wx + far * Math.cos(q * 0.785), wy + far * Math.sin(q * 0.785), way))
      return false;
  }
  return !onSlipFace(wx, wy, way);
}
/** What of a group lies on world tile (wx, wy). */
function outcropAt(wx: number, wy: number, seed: number) {
  const i = Math.floor(wx / OUTCROP),
    j = Math.floor(wy / OUTCROP),
    roll = (n: number) => hash2(i * 3 + n, j * 3 - n * 5, seed + 4640);
  if (roll(1) > 0.72) return null;
  const list = GROUPS[(((i + 2 * j) % 3) + 3) % 3],
    dx = wx - i * OUTCROP - 1 - Math.floor(roll(2) * 5),
    dy = wy - j * OUTCROP - 1 - Math.floor(roll(3) * 5),
    n = list.findIndex((l) => l[0] === dx && l[1] === dy);
  if (n < 0) return null;
  const [, , id, large] = list[n];
  return {
    ...{ id, dx, dy },
    large: large * (0.9 + 0.2 * roll(10 + n)),
    px: (roll(20 + n) - 0.5) * 0.24 - dx * 0.3,
    py: (roll(30 + n) - 0.5) * 0.24 - dy * 0.3,
    mirror: roll(40 + n) < 0.5,
  };
}

/**
 * What lies strewn on tile (x, y) of the desert: a group of stones or of dry plants, a larger one and
 * a few small ones close by it. They gather under the steps of the land, on stony ground and along a
 * wadi, and the dunes stay empty.
 */
export function strewnOn(
  map: LandscapeMap,
  levels: Uint8Array | undefined,
  x: number,
  y: number,
  step: number,
): Omit<Item, 'tint'>[] {
  const { w, h } = map;
  if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return [];
  const k = y * w + x;
  if (climateAtIndex(map, k) !== Biome.Desert) return [];
  const t = map.terrain[k];
  // a mountain in it has turf and stones of its own
  if (t === Terrain.Water || t === Terrain.Ice || t === Terrain.Mountain) return [];
  if (map.biome[k] === Biome.Mountain) return [];
  let below = false,
    edge = false;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const n = Math.max(0, Math.min(h - 1, y + dy)) * w + Math.max(0, Math.min(w - 1, x + dx));
      // by the water it is green, and other pictures stand there
      if (map.terrain[n] === Terrain.Water) return [];
      if (Math.abs(dx) + Math.abs(dy) !== 1 || !levels) continue;
      if (levels[n] !== levels[k]) edge = true;
      // a step that is seen: the hill lies behind
      if (levels[n] > levels[k] && dx + dy < 0) below = true;
    }
  const wx = x + map.originX,
    wy = y + map.originY,
    way = toOasis(oasesIn(map, x, y, x, y, 4), x, y);
  if (way < 2.6) return [];
  const d = desertAt(wx, wy, way, spot),
    roll = (n: number) => hash2(wx * 3 + n, wy * 3 - n * 5, map.seed + 4603 + n),
    thick = (seed: number) => unit((surfaceNoise(wx / 3.4, wy / 3.4, seed) - 0.42) / 0.16),
    banks = d.bed * unit(1 - Math.abs(Math.abs(d.wadi) - 0.8) / 0.7),
    empty = 1 - 0.9 * unit(d.dunes * 2),
    out: Omit<Item, 'tint'>[] = [];
  const group = (q: number, from: readonly LaidId[], small: LaidId, large: number) => {
    // on a tile with a bank on it they keep to its middle, which is level
    const free = edge ? 0.14 : 0.42,
      cx = x + (roll(q) - 0.5) * 2 * free,
      cy = y + (roll(q + 1) - 0.5) * 2 * free,
      many = 2 + Math.floor(roll(q + 2) * 4);
    for (let i = 0; i < many; i++) {
      const turn = roll(q + 3 + i) * 6.28,
        far = i ? (0.1 + 0.2 * roll(q + 10 + i)) * (edge ? 0.7 : 1) : 0,
        px = cx + Math.cos(turn) * far,
        py = cy + Math.sin(turn) * far,
        bx = px + map.originX,
        by = py + map.originY;
      if (onSlipFace(bx, by, way)) continue;
      const own = desertAt(bx, by, way, spot);
      if (own.bed > 0.1 && Math.abs(own.wadi) < BED * 1.2) continue;
      const size = (i ? 0.3 + 0.35 * roll(q + 17 + i) : 0.6 + 0.4 * roll(q + 17)) * large;
      out.push({
        id: i ? small : from[Math.floor(roll(q + 24) * from.length)],
        x: (px - py) * 32,
        y: (px + py) * 16 - (levels?.[k] ?? 0) * step,
        sx: roll(q + 30 + i) < 0.5 ? -size : size,
        sy: size,
      });
    }
  };
  // a layered rock, blocks that have come down or half-buried slabs: singly, and seldom
  const found = d.pan < 0 ? outcropAt(wx, wy, map.seed) : null,
    // the whole group stands or none of it, as its middle says
    outcrop =
      found &&
      (offDunes(wx - found.dx, wy - found.dy, way) ||
        !roomy(levels, w, h, x - found.dx, y - found.dy))
        ? found
        : null;
  if (outcrop && !edge) {
    const { id, large, px, py, mirror } = outcrop;
    out.push({
      ...{ id, x: (x + px - y - py) * 32, y: (x + px + y + py) * 16 - (levels?.[k] ?? 0) * step },
      ...{ sx: mirror ? -large : large, sy: large },
    });
    return out;
  }
  // they come in belts some tiles long, and between them the sand lies empty
  const stony = unit(d.stony * 0.8 + 0.25),
    rill = !edge && d.dunes < 0.95 && rillAt(wx, wy) < 0.55 ? 1 : 0,
    belt = Math.max(
      banks,
      rill,
      unit((surfaceNoise(wx / 5.2 - 3, wy / 5.2 + 6, 4619) - 0.56) / 0.1),
    );
  if (roll(1) < (below ? 0.32 : 0.42 * stony * unit((thick(4611) - 0.3) * 1.6)) * empty)
    group(40, below ? FALLEN : STONES, 'dark_stones', below ? 0.66 : 0.82);
  if (roll(2) < (below ? 0.2 : 0.015 + 0.75 * belt) * (rill ? 1 : empty))
    group(90, rill ? SHRUBS : DRY, 'desert_grass_small', rill ? 1.15 : 0.95);
  return out;
}

export class LaidPictures {
  /** the desert's painted pieces; nothing is laid without them */
  sheet: StoneSheet | null = null;
  /** anything on the chunk */
  any = false;
  /** per pixel its colour, by its cover already, and its cover */
  private px = new Uint8ClampedArray(0);

  /** Lays those of `pools` and what is strewn over tiles `area` into `picture`; none where not `free`. */
  begin(
    pools: ArrayLike<number> | undefined,
    map: LandscapeMap,
    levels: Uint8Array | undefined,
    step: number,
    area: Area,
    picture: Picture,
    free: (tile: number) => boolean,
    cold: boolean,
  ) {
    this.any = false;
    if (!this.sheet) return;
    const items: Item[] = [];
    for (let y = area.y - 2; y < area.y + area.h + 2; y++)
      for (let x = area.x - 2; x < area.x + area.w + 2; x++)
        if (x >= 0 && y >= 0 && x < map.w && y < map.h && free(y * map.w + x))
          for (const s of strewnOn(map, levels, x, y, step))
            items.push({
              ...s,
              tint: cold
                ? /dark|carved|ledge|rubble|slabs/.test(s.id)
                  ? COLD_STONE
                  : COLD
                : /grass|thorn/.test(s.id)
                  ? DRIED
                  : s.id === 'branch'
                    ? WEATHERED
                    : 0xffffff,
            });
    if (pools)
      for (let q = 0; q + POOL_SIZE <= pools.length; q += POOL_SIZE)
        if (pools[q + 7] === LAID_MARK)
          items.push({
            id: LAID[pools[q + 4]],
            x: pools[q],
            y: pools[q + 1],
            sx: pools[q + 2],
            sy: pools[q + 3],
            tint: pools[q + 5],
          });
    if (!items.length) return;
    const size = picture.width * picture.height * 4;
    if (this.px.length < size) this.px = new Uint8ClampedArray(size);
    else this.px.fill(0, 0, size);
    // the heaps first, then from the back to the front
    items.sort((a, b) => +b.id.startsWith('heap') - +a.id.startsWith('heap') || a.y - b.y);
    for (const i of items)
      if (i.id.startsWith('heap')) this.bank(i, picture, cold);
      else this.draw(i, picture);
  }

  /**
   * Sand the wind has banked against what stands there: steep and lit on the side it blows from, at the
   * left, and drawn out into a long low tail to the lee.
   */
  private bank(item: Item, { left, top, width, height, scale }: Picture, cold: boolean) {
    const { px } = this,
      [lit, dim] = cold ? [HEAP_COLD_LIT, HEAP_COLD_SHADE] : [HEAP_LIT, HEAP_SHADE],
      half = HEAP * Math.abs(item.sx) * 0.5,
      deep = half * 0.42 * (item.sy / Math.abs(item.sx)),
      own = item.x * 0.13 + item.y * 0.07,
      x0 = Math.max(0, Math.floor((item.x - half * 1.3 - left) * scale)),
      x1 = Math.min(width - 1, Math.ceil((item.x + half * 1.9 - left) * scale)),
      y0 = Math.max(0, Math.floor((item.y - deep * 1.4 - top) * scale)),
      y1 = Math.min(height - 1, Math.ceil((item.y + deep * 1.5 - top) * scale)),
      tint = [item.tint >> 16, (item.tint >> 8) & 255, item.tint & 255];
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const u = (i + 0.5) / scale + left - item.x,
          v = (j + 0.5) / scale + top - item.y,
          p = u / half,
          // the tail lies a little toward the viewer
          q = (v - Math.max(0, u) * 0.12) / deep,
          far =
            Math.hypot(p < 0 ? p / 1.1 : p / 1.45, q) +
            (surfaceNoise(u / 6 + own, v / 3 - own, 4633) - 0.5) * 0.34;
        if (far >= 1) continue;
        const thick = unit((1 - far) / 0.55),
          cover = thick * thick * (3 - 2 * thick) * 0.88,
          // it climbs from the left into the light, and what looks away lies in a soft shade
          light = unit(0.62 - p * 0.42 - q * 0.3),
          k = (j * width + i) * 4;
        this.any = true;
        for (let c = 0; c < 3; c++)
          px[k + c] =
            ((dim[c] + (lit[c] - dim[c]) * light) * tint[c] * cover) / 255 +
            px[k + c] * (1 - cover);
        px[k + 3] = cover * 255 + px[k + 3] * (1 - cover);
      }
  }

  private draw(item: Item, { left, top, width, height, scale }: Picture) {
    const { data, width: across, resolution, frames } = this.sheet!,
      f = frames[item.id];
    if (!f) return;
    const { px } = this,
      flip = item.sx < 0,
      // texels to a pixel of the picture each way, and how many of them are averaged
      pu = resolution / (scale * Math.abs(item.sx)),
      pv = resolution / (scale * item.sy),
      mu = Math.max(1, Math.round(pu)),
      mv = Math.max(1, Math.round(pv)),
      x0 = (item.x - left) * scale - (flip ? f.w - f.ax : f.ax) / pu,
      y0 = (item.y - top) * scale - f.ay / pv,
      i1 = Math.min(width - 1, Math.floor(x0 + f.w / pu)),
      j1 = Math.min(height - 1, Math.floor(y0 + f.h / pv)),
      tint = [item.tint >> 16, (item.tint >> 8) & 255, item.tint & 255];
    for (let j = Math.max(0, Math.ceil(y0)); j <= j1; j++)
      for (let i = Math.max(0, Math.ceil(x0)); i <= i1; i++) {
        const v0 = Math.round((j + 0.5 - y0) * pv - mv / 2);
        let u0 = Math.round((i + 0.5 - x0) * pu - mu / 2);
        if (flip) u0 = f.w - mu - u0;
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let v = Math.max(0, v0); v < Math.min(f.h, v0 + mv); v++)
          for (let u = Math.max(0, u0); u < Math.min(f.w, u0 + mu); u++) {
            const k = ((f.y + v) * across + f.x + u) * 4,
              o = data[k + 3];
            r += data[k] * o;
            g += data[k + 1] * o;
            b += data[k + 2] * o;
            a += o;
          }
        if (!a) continue;
        this.any = true;

        const n = mu * mv * 255,
          k = (j * width + i) * 4,
          rest = 1 - a / n;
        px[k] = (r * tint[0]) / 255 / n + px[k] * rest;
        px[k + 1] = (g * tint[1]) / 255 / n + px[k + 1] * rest;
        px[k + 2] = (b * tint[2]) / 255 / n + px[k + 2] * rest;
        px[k + 3] = (a / n) * 255 + px[k + 3] * rest;
      }
  }

  /** Lays what is at pixel `p` over `color`, as much of it as `share` says. */
  lay(p: number, color: number[], share: number) {
    const a = this.px[p * 4 + 3];
    if (!a) return;
    const rest = 1 - (a / 255) * share;
    for (let c = 0; c < 3; c++) color[c] = color[c] * rest + this.px[p * 4 + c] * share;
  }
}
