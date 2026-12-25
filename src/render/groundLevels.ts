import { wantedArea, type Rect } from '../engine/residency';

/**
 * How many mipmap levels of each painted chunk's base picture the graphics card holds, as plain
 * functions (`groundDetail.ts` does the work). Level 0 is the whole picture and each level after it
 * a quarter of the texels. The card reads the levels from the one that suits the zoom upward, so a
 * chunk kept from that level looks the same as one kept whole.
 */

/** What all base pictures together may take on the card (bytes), on a screen up to SCREEN. */
export const BUDGET = 200 * 1024 * 1024;
/** Screen pixels the budget is for; a larger screen gets as much more, so its view stays whole. */
const SCREEN = 1920 * 1080;
/** The coarsest level a chunk in view is cut to: up to here both sides halve without a remainder. */
export const VIEW_CAP = 2;
/**
 * The level every chunk keeps, never a missing picture: the finest of these that takes no more than
 * its bytes for the whole map, else the last. A small map keeps its pictures finer; a big one
 * leaves the budget to the view and what is coming into it.
 */
const FLOORS = [
  { level: VIEW_CAP, bytes: 48 * 1024 * 1024 },
  { level: 3, bytes: 24 * 1024 * 1024 },
];
const BIG_MAP_FLOOR = 4;
/** The least reach past the view, in screen pixels, that is kept ready for a pan. */
const PAN_MARGIN = 256;
/** The reach past the view that goes before anything else around it, in screen pixels. */
const EDGE_MARGIN = 64;
/** How far ahead of the camera's movement that edge reaches (seconds). */
const LEAD_S = 0.2;
/** How much wider the view of the next zoom step out is. */
const NEXT_STEP_OUT = 1.5;
/** How much of the ground about the view that step may show: it goes out about the pointer. */
const STEP_OUT_REACH = 2;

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
  const fits = FLOORS.find((f) => count * levelBytes(width, height, f.level) <= f.bytes);
  return fits?.level ?? BIG_MAP_FLOOR;
}

const overlaps = (p: Picture, r: Rect) =>
  p.left < r.x + r.w && p.left + p.width > r.x && p.top < r.y + r.h && p.top + p.height > r.y;

const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});

/** The budget on the screen this gaze fills. */
export function budgetFor({ view, scale }: Gaze, budget = BUDGET): number {
  // the view is the screen's pixels over the scale, so this is exact up to rounding
  const pixels = Math.round(view.w * scale) * Math.round(view.h * scale);
  return budget * Math.max(1, pixels / SCREEN);
}

/** A picture's level to be held from, and how soon it is to get there (smaller is sooner). */
export interface Wish {
  level: number;
  rank: number;
}

/**
 * The level each picture is to be held from, never adding up to more than the screen's budget
 * (`budgetFor`), unless the floor alone does. Detail is handed out in turn, nearest the middle of
 * where the view is going first: the view and the edge it is moving into, one level short and then
 * at the level read; the way ahead and, coarser, what the next step out would show; the rest of the
 * map a level above the floor; what that step would read, and the margin of a camera at rest; and,
 * with what is left, the view one level finer for the next step in.
 */
export function planLevels(pictures: readonly Picture[], gaze: Gaze, base = BUDGET): Wish[] {
  const { view, scale, panX, panY } = gaze,
    budget = budgetFor(gaze, base);
  const first = pictures[0];
  if (!first) return [];
  const floor = floorLevel(pictures.length, first.width, first.height),
    wishes: Wish[] = pictures.map(() => ({ level: floor, rank: Infinity }));
  let spent = 0;
  for (const p of pictures) spent += levelBytes(p.width, p.height, floor);
  const lead = {
    x: Math.max(-view.w, Math.min(view.w, panX * LEAD_S)),
    y: Math.max(-view.h, Math.min(view.h, panY * LEAD_S)),
  };
  const edge = grown(
    {
      x: view.x + Math.min(0, lead.x),
      y: view.y + Math.min(0, lead.y),
      w: view.w + Math.abs(lead.x),
      h: view.h + Math.abs(lead.y),
    },
    EDGE_MARGIN / scale,
  );
  const middleX = view.x + view.w / 2 + lead.x,
    middleY = view.y + view.h / 2 + lead.y,
    distance = (p: Picture) =>
      Math.hypot(p.left + p.width / 2 - middleX, p.top + p.height / 2 - middleY);
  const look = { view, zoom: scale, targetZoom: scale, panX, panY },
    near = grown(wantedArea(look), PAN_MARGIN / scale),
    wide = wantedArea({ ...look, targetZoom: scale / STEP_OUT_REACH }),
    next = wantedArea({ ...look, targetZoom: scale / NEXT_STEP_OUT });
  const order = pictures
    .map((p, i) => ({ p, i, d: distance(p) }))
    .filter(({ p }) => overlaps(p, edge) || overlaps(p, near) || overlaps(p, wide))
    .sort((a, b) => a.d - b.d);
  // one level short of what is read: where the budget is tight, everything on screen and coming
  // onto it gets this before any of it gets more, so nothing there is left at the floor
  const rough = (p: Picture) => Math.min(VIEW_CAP, neededLevel(scale, p) + 1);
  type Tier = [Rect, (p: Picture) => number];
  const ahead: Tier = [edge, (p) => neededLevel(scale, p)],
    // cheap: the next step out a level above the floor of a big map, so that a step out never
    // starts from the coarsest
    stepOut: Tier = [next, () => VIEW_CAP + 1],
    margin: Tier = [near, (p) => neededLevel(scale, p)],
    widerRough: Tier = [wide, (p) => Math.min(VIEW_CAP, neededLevel(scale / NEXT_STEP_OUT, p) + 1)],
    widerNeed: Tier = [wide, (p) => neededLevel(scale / NEXT_STEP_OUT, p)],
    moving = panX !== 0 || panY !== 0,
    // with what is left, the view one level finer for the next step in
    stepIn: Tier = [view, (p) => Math.max(0, neededLevel(scale, p) - 1)];
  const tiers: Tier[] = [
    [view, rough],
    [edge, rough],
    [view, (p) => neededLevel(scale, p)],
    // a camera on the move needs the edge sharp first, one at rest may step out next
    moving ? ahead : stepOut,
    moving ? stepOut : ahead,
  ];
  let rank = 0;
  const grant = (p: Picture, i: number, level: number) => {
    const have = wishes[i].level;
    if (level >= have) return;
    const more = levelBytes(p.width, p.height, level) - levelBytes(p.width, p.height, have);
    if (spent + more > budget) return;
    spent += more;
    wishes[i] = { level, rank: Math.min(wishes[i].rank, rank++) };
  };
  const hand = ([area, levelIn]: Tier) => {
    for (const { p, i } of order) if (overlaps(p, area)) grant(p, i, levelIn(p));
  };
  tiers.forEach(hand);
  // what a step out would show and the margin on the way come in two goes, a cheap one first
  if (moving) hand(margin);
  hand(widerRough);
  // (whole pictures for the step out would take what the rest of the map needs; halves do not)
  const cheap = neededLevel(scale / NEXT_STEP_OUT, first) > 0;
  if (cheap) hand(widerNeed);
  // Then the whole map a level above a big map's floor, as far as there is room: a flight out to
  // the far view starts from it, and there it differs by at most a shade from the level read. In
  // the map's own order, so a camera on the move does not change which pictures get it.
  pictures.forEach((p, i) => grant(p, i, VIEW_CAP + 1));
  if (!cheap) hand(widerNeed);
  if (!moving) hand(margin);
  hand(stepIn);
  return wishes;
}
