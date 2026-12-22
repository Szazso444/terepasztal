/**
 * The sand of a shore as the painter lays it (landscape.worker.ts): one family of colour from the
 * damp strip at the water to pale dry sand inland, low dunes lit from the upper left, fine ripples
 * across the wind, and the green of an island over it with a lit rim and a shadow on the sand.
 * What lies on it in bits (shell, grit, dry weed at the reach of the tide) is `strew`.
 *
 * Read by world position, so a map that grows paints nothing anew. Picture only.
 */
import { hash2 } from '../engine/rng';
import { surfaceNoise } from './terrainMaterials';
import type { Shore } from './water/shore';

/** What dry sand far from the water and damp sand beside it multiply the painted sand by. */
const DRY = [1.03, 1.075, 1.2],
  DAMP = [0.86, 0.835, 0.82];
/** Tiles from the water where the damp ends and where the sand is dry. */
const DAMP_TO = 0.34,
  DRY_FROM = 0.3,
  DRY_TO = 1.1;
/** How much the dunes and the ripples lighten and darken the sand. */
const DUNE = 0.75,
  RIPPLE = 0.045,
  /** ripples a tile */
  RIPPLES = 6.4;
/** Off the point toward the sun and away from it (tiles along x), to read a slope's light. */
const LIT = 0.09;

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The height of the dunes at world point (x, y), 0 to 1: long low backs across the wind. */
const dune = (x: number, y: number) => {
  const a = x * 0.8 + y * 0.6,
    b = y * 0.8 - x * 0.6;
  return surfaceNoise(a * 1.25, b * 0.62, 1601) * 0.7 + surfaceNoise(a * 2.9, b * 1.7, 1607) * 0.3;
};

/** Works the look of sand into `color` at map point (x, y), of which `share` is sand. */
export function paintSand(
  shore: Shore,
  originX: number,
  originY: number,
  x: number,
  y: number,
  color: number[],
  share: number,
) {
  const wx = x + originX,
    wy = y + originY,
    // tiles from the water, below 0 under it
    off = -shore.line(x, y),
    inland = off < 0 ? 0 : shore.inlandAt(x, y),
    wander = surfaceNoise(wx * 1.7, wy * 1.7, 1613) - 0.5,
    damp = 1 - unit((off + wander * 0.16) / DAMP_TO),
    dry = unit((inland + wander * 0.5 - DRY_FROM) / (DRY_TO - DRY_FROM));
  let light = 1;
  if (off > 0) {
    const slope = dune(wx - LIT, wy) - dune(wx + LIT, wy);
    light -= slope * DUNE * (0.35 + 0.65 * dry) * unit(off / 0.4);
  }
  // ripples lie in patches, bend, and are steeper on their lee side
  const patch = unit((surfaceNoise(wx * 0.9, wy * 0.9, 1619) - 0.4) / 0.22);
  if (patch > 0) {
    const t =
        (wx * 0.93 - wy * 0.37) * RIPPLES +
        surfaceNoise(wx * 1.1, wy * 1.1, 1621) * 5 +
        surfaceNoise(wx * 4.2, wy * 4.2, 1627) * 0.7,
      s = t - Math.floor(t);
    light += RIPPLE * patch * (s < 0.7 ? s / 0.35 - 1 : (1 - s) / 0.15 - 1) * (1 - 0.6 * damp);
  }
  for (let c = 0; c < 3; c++) {
    const tone = 1 + (DRY[c] - 1) * dry + (DAMP[c] - 1) * damp,
      // a shaded back of sand keeps its warmth
      lit = light < 1 ? 1 - (1 - light) * (c === 0 ? 0.85 : c === 2 ? 1.1 : 1) : light;
    color[c] *= 1 + (tone * lit - 1) * share;
  }
}

/** What dry grass at the back of a beach multiplies the meadow's by. */
const STRAW = [1.24, 1.07, 0.96];
/** How far (tiles) it grows into the ground behind the sand, and how much of it that covers. */
const VERGE = 0.3,
  VERGE_COVER = 0.72;
/** The share of dry grass between a beach and the ground behind it, where the beach has `bare`. */
export function vergeAt(shore: Shore, wx: number, wy: number, x: number, y: number, bare: number) {
  const reach = VERGE * (0.35 + 1.3 * surfaceNoise(wx * 2.1, wy * 2.1, 1637)),
    ragged = (surfaceNoise(wx * 10, wy * 10, 1641) - 0.5) * 0.3;
  return shore.beach(x, y, reach + ragged) * (1 - bare) * VERGE_COVER;
}
/** Lays the grass colour `grass` over `color` by `share`, straw where `dry`, in darker and lighter tufts. */
export function layGreen(
  color: number[],
  grass: readonly number[],
  share: number,
  dry: number,
  wx: number,
  wy: number,
) {
  const tuft =
    0.86 +
    0.3 * surfaceNoise(wx * 2.2, wy * 2.2, 1643) +
    0.22 * (surfaceNoise(wx * 7, wy * 7, 1647) - 0.5);
  for (let c = 0; c < 3; c++)
    color[c] += (grass[c] * tuft * (FRESH[c] + (STRAW[c] - FRESH[c]) * dry) - color[c]) * share;
}
/** What an island's green multiplies the meadow's by: a little fresher. */
const FRESH = [0.9, 1.02, 0.84];

/** Off the point toward the sun (tiles along x) where the green's edge is read. */
const RIM = 0.055;
/** What the green's lit rim and the sand in its shadow are multiplied by. */
const RIM_LIGHT = [1.3, 1.24, 1.08],
  RIM_SHADE = [0.66, 0.68, 0.76];

/**
 * The rim of the green at a point where `green` of the land is green and `sunward` a step toward
 * the light: a lit edge where the sand ends, a shadow on the sand where it begins again.
 */
export function paintRim(color: number[], green: number, sunward: number) {
  const lit = Math.max(0, green - sunward),
    shaded = Math.max(0, sunward - green);
  for (let c = 0; c < 3; c++)
    color[c] *= 1 + (RIM_LIGHT[c] - 1) * lit * green + (RIM_SHADE[c] - 1) * shaded * (1 - green);
}
export const RIM_STEP = RIM;

/** A bit on the sand: its map point, its size in world pixels, its turn and what it is. */
export interface Bit {
  x: number;
  y: number;
  size: number;
  turn: number;
  kind: 'shell' | 'grit' | 'weed' | 'chip';
}
/** Tiles between the points a bit may lie at. */
const STREW = 0.13;
/** How far from the water the tide leaves its line, and how wide that is. */
const WRACK = 0.27,
  WRACK_WIDE = 0.055;

/** The bits on the sand of map rectangle (x, y, w, h). */
export function strew(
  shore: Shore,
  origin: { originX: number; originY: number },
  x: number,
  y: number,
  w: number,
  h: number,
): Bit[] {
  const out: Bit[] = [],
    { originX: ox, originY: oy } = origin;
  for (let j = Math.floor((y + oy) / STREW); j <= Math.ceil((y + h + oy) / STREW); j++)
    for (let i = Math.floor((x + ox) / STREW); i <= Math.ceil((x + w + ox) / STREW); i++) {
      const r = hash2(i, j, 1701);
      if (r > 0.42) continue;
      const wx = (i + hash2(i, j, 1703)) * STREW,
        wy = (j + hash2(i, j, 1705)) * STREW,
        px = wx - ox,
        py = wy - oy,
        off = -shore.line(px, py);
      if (off < 0.05 || shore.beach(px, py) < 0.8 || shore.green(px, py) > 0.3) continue;
      // the tide's line wanders, and breaks off here and there
      const tide = WRACK + (surfaceNoise(wx * 1.3, wy * 1.3, 1709) - 0.5) * 0.22,
        broken = surfaceNoise(wx * 0.8, wy * 0.8, 1711),
        near = Math.abs(off - tide) < WRACK_WIDE && broken > 0.5,
        size = 0.55 + hash2(i, j, 1713) * 0.75,
        turn = (hash2(i, j, 1717) - 0.5) * 1.6;
      if (near)
        out.push({
          x: px,
          y: py,
          size: size * 0.62,
          turn: turn * 0.5,
          kind: r < 0.09 ? 'shell' : 'weed',
        });
      else if (r < 0.075)
        out.push({
          x: px,
          y: py,
          size,
          turn,
          kind: r < 0.022 ? 'shell' : r < 0.032 ? 'chip' : 'grit',
        });
    }
  return out;
}

/** The colour of each kind of bit and of its upper left side. */
const BITS: Readonly<Record<Bit['kind'], readonly [number[], number[]]>> = {
  shell: [
    [214, 186, 160],
    [250, 238, 220],
  ],
  grit: [
    [128, 112, 90],
    [186, 170, 142],
  ],
  weed: [
    [112, 92, 54],
    [146, 124, 76],
  ],
  chip: [
    [140, 118, 94],
    [206, 190, 164],
  ],
};

/** Draws a bit at canvas point (sx, sy); `tinted` puts the season's tint on a colour. */
export function drawBit(
  ctx: OffscreenCanvasRenderingContext2D,
  b: Bit,
  sx: number,
  sy: number,
  tinted: (r: number, g: number, b: number, a: number) => string,
) {
  const long = b.kind === 'weed' ? 2.1 : b.kind === 'chip' ? 2.6 : 1,
    flat = b.kind === 'weed' || b.kind === 'chip' ? 0.38 : 0.62,
    [low, top] = BITS[b.kind],
    oval = (x: number, y: number, k: number) => {
      ctx.beginPath();
      ctx.ellipse(x, y, b.size * long * k, b.size * flat * k, b.turn, 0, Math.PI * 2);
      ctx.fill();
    };
  ctx.fillStyle = tinted(70, 52, 38, 0.34);
  oval(sx + 0.35, sy + 0.4, 1.15);
  ctx.fillStyle = tinted(low[0], low[1], low[2], 0.95);
  oval(sx, sy, 1);
  ctx.fillStyle = tinted(top[0], top[1], top[2], 0.95);
  oval(sx - b.size * 0.22, sy - b.size * 0.2, 0.55);
}
