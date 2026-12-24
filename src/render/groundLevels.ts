import { wantedArea, type Rect } from '../engine/residency';

/**
 * How many mipmap levels of each painted chunk's base picture the graphics card holds, as plain
 * functions (`groundDetail.ts` does the work). Level 0 is the whole picture and each level after it
 * a quarter of the texels. The card reads the levels from the one that suits the zoom upward, so a
 * chunk kept from that level looks the same as one kept whole.
 */

/** What all base pictures together may take on the card (bytes). */
export const BUDGET = 200 * 1024 * 1024;
/** The coarsest level a chunk in view is cut to: up to here both sides halve without a remainder. */
export const VIEW_CAP = 2;
/** The level every chunk keeps: never a missing picture. */
const FLOOR = 3;
/** What the floor may take when it is one level finer, as on a small map. */
const SMALL_MAP_BYTES = 48 * 1024 * 1024;
/** The least reach past the view, in screen pixels, that is kept ready for a pan. */
const PAN_MARGIN = 256;
/** How much wider the view of the next zoom step out is. */
const NEXT_STEP_OUT = 1.5;

/** A picture and its place in the world; one texel is one world pixel. */
export interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What the camera asks of the ground this frame. */
export interface Gaze {
  view: Rect;
  /** screen pixels a world pixel */
  scale: number;
  /** how fast the middle of the view moves, world pixels a second */
  panX: number;
  panY: number;
}

/** Bytes of a picture's levels from `level` to the last, four a texel. */
export function levelBytes(width: number, height: number, level: number): number {
  let bytes = 0;
  for (let l = level; ; l++) {
    const w = Math.max(1, width >> l),
      h = Math.max(1, height >> l);
    bytes += w * h * 4;
    if (w === 1 && h === 1) return bytes;
  }
}

/**
 * The finest level the card reads of a picture drawn at `scale`: the floor of log2 of its texels a
 * screen pixel. Where the picture does not cover whole pixels, its corners are rounded to them and
 * it may be drawn up to a pixel larger than the zoom says.
 */
export function neededLevel(scale: number, { width, height }: Picture): number {
  const whole = Number.isInteger(width * scale) && Number.isInteger(height * scale),
    drawn = whole ? scale : scale + 1 / Math.min(width, height);
  return Math.max(0, Math.min(VIEW_CAP, Math.floor(Math.log2(1 / drawn) + 1e-9) || 0));
}

/** The level every one of `count` pictures of this size keeps. */
export function floorLevel(count: number, width: number, height: number): number {
  return count * levelBytes(width, height, VIEW_CAP) <= SMALL_MAP_BYTES ? VIEW_CAP : FLOOR;
}

const overlaps = (p: Picture, r: Rect) =>
  p.left < r.x + r.w && p.left + p.width > r.x && p.top < r.y + r.h && p.top + p.height > r.y;

const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});

/** A picture's level to be held from, and how soon it is to get there (smaller is sooner). */
export interface Wish {
  level: number;
  rank: number;
}

/**
 * The level each picture is to be held from, never adding up to more than `budget` (unless the
 * floor alone does). Detail is handed out in turn, nearest the middle of the view first: the view
 * at the level it reads; a margin round it and the way the camera moves; what the next step out
 * would show; and, with what is left, the view one level finer for the next step in.
 */
export function planLevels(
  pictures: readonly Picture[],
  { view, scale, panX, panY }: Gaze,
  budget = BUDGET,
): Wish[] {
  const first = pictures[0];
  if (!first) return [];
  const floor = floorLevel(pictures.length, first.width, first.height),
    wishes: Wish[] = pictures.map(() => ({ level: floor, rank: Infinity }));
  let spent = 0;
  for (const p of pictures) spent += levelBytes(p.width, p.height, floor);
  const middleX = view.x + view.w / 2,
    middleY = view.y + view.h / 2,
    distance = (p: Picture) =>
      Math.hypot(p.left + p.width / 2 - middleX, p.top + p.height / 2 - middleY);
  const look = { view, zoom: scale, targetZoom: scale, panX, panY },
    near = grown(wantedArea(look), PAN_MARGIN / scale),
    wide = wantedArea({ ...look, targetZoom: scale / NEXT_STEP_OUT });
  const order = pictures
    .map((p, i) => ({ p, i, d: distance(p) }))
    .filter(({ p }) => overlaps(p, near) || overlaps(p, wide))
    .sort((a, b) => a.d - b.d);
  const tiers: [Rect, (p: Picture) => number][] = [
    [view, (p) => neededLevel(scale, p)],
    [near, (p) => neededLevel(scale, p)],
    [wide, (p) => neededLevel(scale / NEXT_STEP_OUT, p)],
    [view, (p) => Math.max(0, neededLevel(scale, p) - 1)],
  ];
  let rank = 0;
  for (const [area, levelIn] of tiers)
    for (const { p, i } of order) {
      if (!overlaps(p, area)) continue;
      const level = levelIn(p),
        have = wishes[i].level;
      if (level >= have) continue;
      const more = levelBytes(p.width, p.height, level) - levelBytes(p.width, p.height, have);
      if (spent + more > budget) continue;
      spent += more;
      wishes[i] = { level, rank: Math.min(wishes[i].rank, rank++) };
    }
  return wishes;
}
