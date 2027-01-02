/**
 * How many mipmap levels of each painted chunk's base picture the graphics card holds, as plain
 * functions (`groundDetail.ts` does the work). Level 0 is the whole picture and each level after it
 * a quarter of the texels. The card reads the levels from the one that suits the zoom upward, so a
 * chunk kept from that level looks the same as one kept whole.
 *
 * Every chunk keeps level 1 and coarser where the whole map's fits the budget, so up to zoom 0.5
 * nothing has to come back. On a bigger map the chunks with ground levels in them keep level 1
 * before the flat ones, the steeper first: steep ones (`STEEP`) as far as `RELIEF` over the budget
 * reaches, before anything is brought ahead of time, and the rest within the budget. The others
 * farthest from the view keep level 2. Level 0 is brought back for the chunks in and round a
 * closer view.
 */

/**
 * What all base pictures together may take on the card (bytes), unless the view and its edge take
 * more by themselves.
 */
export const BUDGET = 320 * 1024 * 1024;
/**
 * What may be held on top of the budget while the camera is zoomed out, for the level a zoom-in
 * will read. Close-view copies are made only at closer zooms, but are kept on zooming out until
 * their chunk is painted again, so after a close view they are on the card beside this.
 */
export const AHEAD = 128 * 1024 * 1024;
/** The level difference from which a picture's relief is steep: its level 1 has room of its own. */
export const STEEP = 3;
/**
 * How far over the budget a plan may go on a big map (`isBig`): the steep pictures to keep level 1,
 * then the view of a resting camera a level finer than read. No more of it is taken than they need.
 * With less, some generated maps have steep pictures at level 2.
 */
export const RELIEF = 196 * 1024 * 1024;
/**
 * How far over the budget the pictures of a big map with relief may be held at every zoom: past what a plan takes,
 * the room keeps pictures that are no longer planned, so that going back costs nothing.
 */
export const SPARE = 256 * 1024 * 1024;
/**
 * The screen pixels a world pixel up to which that may be held: the field step after 0.5 is still
 * one step from the far side, and stepping back and forth keeps what was brought.
 */
const AHEAD_UP_TO = 0.75;
/** How much closer the next zoom step in is, at the least (the far view's steps are the closest). */
const NEXT_STEP_IN = 1.36;
/**
 * The coarsest level a chunk is ever cut to: down to here both sides of a picture halve without a
 * remainder, so a cut picture is sampled where a whole one is.
 */
export const COARSEST = 2;
/** The reach past the view that is wanted before the rest, in screen pixels. */
const EDGE_MARGIN = 128;
/** How far ahead of the camera's movement detail is asked for (seconds). */
const LEAD_S = 0.3;
/** How far ahead a picture counts as about to be on screen (seconds). */
const SOON_S = 0.1;
/** Taken off the rank of what is on screen or about to be. */
const FIRST = 1e9;
/** How much wider the view of the next zoom step out is. */
const STEP_OUT = 1.5;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A picture and its place in the world; one texel is one world pixel. */
export interface Picture {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The difference between the highest and the lowest ground level in it (`levelSpan`); 0 flat. */
  relief?: number;
}

/**
 * The difference between the highest and the lowest of `levels` (a map `mapW` tiles wide and `mapH`
 * high) over the tiles of a chunk and the next row and column, whose step down to it it draws.
 */
export function levelSpan(
  levels: Uint8Array,
  mapW: number,
  mapH: number,
  { x, y, w, h }: Rect,
): number {
  let low = 255,
    high = 0;
  for (let j = y; j <= Math.min(mapH - 1, y + h); j++)
    for (let i = x; i <= Math.min(mapW - 1, x + w); i++) {
      const level = levels[j * mapW + i];
      if (level < low) low = level;
      if (level > high) high = level;
    }
  return Math.max(0, high - low);
}

/** What the camera asks of the ground this frame. */
export interface Gaze {
  view: Rect;
  /** screen pixels a world pixel */
  scale: number;
  /** how fast the middle of the view moves, world pixels a second */
  panX: number;
  panY: number;
  /** where a zoom under way ends */
  target?: { view: Rect; scale: number };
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
  return Math.max(0, Math.min(COARSEST, Math.floor(Math.log2(1 / drawn) + 1e-9) || 0));
}

export const overlaps = (p: Picture, r: Rect) =>
  p.left < r.x + r.w && p.left + p.width > r.x && p.top < r.y + r.h && p.top + p.height > r.y;

/** `r` made `by` times as wide and high about its middle. */
const scaled = ({ x, y, w, h }: Rect, by: number): Rect => ({
  x: x - (w * (by - 1)) / 2,
  y: y - (h * (by - 1)) / 2,
  w: w * by,
  h: h * by,
});

/** Is level 1 of every picture too much to keep: more than the half a view at level 0 leaves? */
export function isBig(pictures: readonly Picture[], budget = BUDGET): boolean {
  let whole = 0;
  for (const p of pictures) whole += levelBytes(p.width, p.height, 1);
  return whole > budget / 2;
}

/**
 * What the card may hold for this gaze: the budget, and zoomed out the room for a zoom-in; on a big
 * map with relief (`hilly`) `budget + SPARE` at every zoom. A screen of more pixels does not raise it: its view and the
 * edge of it take what they take (`planLevels`), and only the room past them is bounded.
 */
export function limitFor(gaze: Gaze, budget = BUDGET, hilly = false): number {
  return budget + (hilly ? SPARE : gaze.scale <= AHEAD_UP_TO ? AHEAD : 0);
}

/** A picture's level to be held from, and how soon it is to get there (smaller is sooner). */
export interface Wish {
  level: number;
  rank: number;
  /**
   * The level wanted for what is on screen or coming onto it. A finer `level` is brought ahead of
   * time, when nothing wanted waits.
   */
  now: number;
}

/**
 * The level each picture is to be held from. The view, its edge, and where a zoom under way ends
 * are held as they are read whatever that takes; past them the pictures add up to no more than
 * the budget, save on a big map (`isBig`) and for the view of a resting camera a level finer than
 * read (`limitFor`). Detail is handed out in turn, nearest the middle of where the view is going
 * first: where a zoom under way ends; the view; what is coming onto it, one level short and then at
 * the level read; what the next step out would show, and more round the view; the view of a resting
 * camera a level finer; level 1 for every picture; and, in a view that reads level 0, level 0 as
 * far round it as there is room. Where level 1 of the whole map fits in half the budget, every
 * picture keeps it. On a big map the steep pictures (`STEEP`) have level 1 before the resting
 * camera's finer view, the steeper first, and the two of them may take the plan to
 * `budget + RELIEF`; the other pictures with relief come before the flat ones, within the budget.
 */
export function planLevels(pictures: readonly Picture[], gaze: Gaze, budget = BUDGET): Wish[] {
  const { view, scale, panX, panY, target } = gaze;
  const floor = isBig(pictures, budget) ? COARSEST : 1,
    wishes: Wish[] = pictures.map(() => ({ level: floor, rank: Infinity, now: floor }));
  // the pictures are nearly all of one size, and the passes ask for the same few over and over
  let width = 0,
    height = 0,
    sizes: number[] = [];
  const size = (p: Picture, level: number) => {
    if (p.width !== width || p.height !== height) {
      ({ width, height } = p);
      sizes = [];
    }
    return (sizes[level] ??= levelBytes(width, height, level));
  };
  let spent = 0;
  for (const p of pictures) spent += size(p, floor);
  const lead = {
    x: Math.max(-view.w, Math.min(view.w, panX * LEAD_S)),
    y: Math.max(-view.h, Math.min(view.h, panY * LEAD_S)),
  };
  // the view and the ground it moves over in the next moment
  const way = {
      x: view.x + Math.min(0, lead.x),
      y: view.y + Math.min(0, lead.y),
      w: view.w + Math.abs(lead.x),
      h: view.h + Math.abs(lead.y),
    },
    margin = EDGE_MARGIN / scale,
    edge = {
      x: way.x - margin,
      y: way.y - margin,
      w: way.w + 2 * margin,
      h: way.h + 2 * margin,
    },
    out = scaled(way, STEP_OUT);
  const middleX = view.x + view.w / 2 + lead.x,
    middleY = view.y + view.h / 2 + lead.y,
    order = pictures
      .map((p, i) => ({
        p,
        i,
        d: Math.hypot(p.left + p.width / 2 - middleX, p.top + p.height / 2 - middleY),
      }))
      .sort((a, b) => a.d - b.d);
  let rank = 0;
  const hand = (area: Rect | null, levelOf: (p: Picture) => number, cap = budget, from = order) => {
    for (const { p, i } of from) {
      if (area && !overlaps(p, area)) continue;
      const level = levelOf(p),
        have = wishes[i].level;
      if (level >= have) continue;
      const more = size(p, level) - size(p, have);
      if (spent + more > cap) continue;
      spent += more;
      wishes[i] = { level, rank: Math.min(wishes[i].rank, rank++), now: wishes[i].now };
    }
  };
  const read = (p: Picture) => neededLevel(scale, p);
  const rough = (p: Picture) => Math.min(COARSEST, read(p) + 1);
  // on screen, or where a zoom under way ends: whatever it takes. So does what a camera that is
  // not zooming is coming onto; a zoom moves over it too briefly.
  const coming = target ? budget : Infinity;
  if (target) hand(target.view, (p) => neededLevel(target.scale, p), Infinity);
  hand(view, read, Infinity);
  hand(edge, rough, coming);
  hand(edge, read, coming);
  for (const wish of wishes) wish.now = wish.level;
  hand(out, (p) => neededLevel(scale / STEP_OUT, p));
  hand(out, rough);
  hand(out, read);
  const next = (p: Picture) => neededLevel(scale * NEXT_STEP_IN, p);
  const resting = !target && !panX && !panY && pictures.length > 0;
  const ahead = resting && next(pictures[0]) < read(pictures[0]);
  const most = ahead && next(pictures[0]) === 0 ? limitFor(gaze, budget) : budget;
  // where level 1 of the whole map does not fit, steep ground has it before anything brought ahead
  // of time: two levels short, a cliff cannot be told from the ground under it
  const steps: (typeof order)[] = [];
  if (floor === COARSEST)
    for (const one of order) if (one.p.relief) (steps[one.p.relief] ??= []).push(one);
  for (let d = steps.length - 1; d >= STEEP; d--)
    if (steps[d]) hand(null, () => 1, budget + RELIEF, steps[d]);
  // a camera at rest, one step from a finer level, has the view brought that level ahead of the
  // zoom-in: any part of it, as the zoom goes toward the pointer
  if (ahead) hand(view, next, steps.length && most > budget ? budget + RELIEF : most);
  // the rest of the ground with levels in it comes before the flat, within the budget
  for (let d = Math.min(steps.length, STEEP) - 1; d > 0; d--)
    if (steps[d]) hand(null, () => 1, most, steps[d]);
  hand(null, () => 1, most);
  // level 0 round a view that reads it, so that a pan finds it there
  if (pictures.length && read(pictures[0]) === 0) hand(null, () => 0);
  // what is on screen, or will be before an unpacked copy could arrive, is restored first
  const soon = scaled(
    { ...view, x: view.x + panX * SOON_S, y: view.y + panY * SOON_S },
    1 + EDGE_MARGIN / 2 / (view.w * scale),
  );
  pictures.forEach((p, i) => {
    if (overlaps(p, soon) || overlaps(p, view)) wishes[i].rank -= FIRST;
  });
  return wishes;
}
