/**
 * How many mipmap levels of each painted chunk's base picture the graphics card holds, as plain
 * functions (`groundDetail.ts` does the work). Level 0 is the whole picture and each level after it
 * a quarter of the texels. The card reads the levels from the one that suits the zoom upward, so a
 * chunk kept from that level looks the same as one kept whole.
 *
 * Every chunk keeps level 1 and coarser where the whole map's fits the budget, so up to zoom 0.5
 * nothing has to come back; on a bigger map the chunks farthest from the view keep level 2. Level 0
 * is brought back for the chunks in and round a closer view.
 */

/**
 * What all base pictures together may take on the card (bytes), unless the view and its edge take
 * more by themselves.
 */
export const BUDGET = 320 * 1024 * 1024;
/**
 * What may be held on top of the budget while the camera is zoomed out, for the level a zoom-in
 * will read. Close-view copies, which only closer zooms make, are not there then, so the most the
 * card holds does not rise.
 */
export const AHEAD = 128 * 1024 * 1024;
/**
 * The screen pixels a world pixel up to which that may be held: the field step after 0.5 is still
 * one step from the far side, and stepping back and forth keeps what was brought.
 */
const AHEAD_UP_TO = 0.75;
/** The pan a sharp screen's ring is made for: the keyboard's, in CSS pixels a second (game.ts). */
const PAN_PX = 900;
/** How long such a pan may run before anything on screen is two levels short (seconds). */
const PAN_S = 2;
/**
 * Restores a second the ring counts on to help it: under one a frame at sixty frames, as the view
 * takes some of them.
 */
const RESTORES_S = 45;
/** The least the ring reaches past the view's edge, in world pixels: one chunk. */
const RING_LEAST = 512;
/** How far a pan is to outrun the restores before there is a ring. */
const OUTRUN = 1.5;
/** How close past the view's edge a picture at the coarsest level is restored first (world px). */
const NEAR = 2048;
/** World pixels a chunk has to itself: what a pan uncovers of this much brings one onto screen. */
const CHUNK_AREA = 65536;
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
  /** screen pixels a CSS pixel; 1 when not given */
  resolution?: number;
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

/**
 * What the card may hold for this gaze: the budget, and zoomed out the room for a zoom-in. A screen
 * of more pixels does not raise it: its view and the edge of it take what they take (`planLevels`),
 * and only the room past them is bounded.
 */
export function limitFor(gaze: Gaze, budget = BUDGET): number {
  return budget + (gaze.scale <= AHEAD_UP_TO ? AHEAD : 0);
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
  /** wanted before any finer level while it is at the coarsest: a sharp screen's view and ring */
  coarseFirst?: boolean;
}

/**
 * The level each picture is to be held from. The view, its edge, and where a zoom under way ends
 * are held as they are read whatever that takes; past them the pictures add up to no more than
 * the budget, save for the view of a resting camera a level finer than read (`limitFor`). Detail is handed out in turn, nearest the middle
 * of where the view is going first: where a zoom under way ends; the view; what is coming onto it,
 * one level short and then at the level read; what the next step out would show, and more round the
 * view; level 1 for every picture; and, in a view that reads level 0, level 0 as far round it as
 * there is room. Where level 1 of the whole map fits in half the budget, every picture keeps it.
 */
export function planLevels(pictures: readonly Picture[], gaze: Gaze, budget = BUDGET): Wish[] {
  const { view, scale, panX, panY, target } = gaze;
  let whole = 0;
  for (const p of pictures) whole += levelBytes(p.width, p.height, 1);
  // half the budget is what a view at level 0 leaves for the rest of the map
  const floor = whole <= budget / 2 ? 1 : COARSEST,
    wishes: Wish[] = pictures.map(() => ({ level: floor, rank: Infinity, now: floor }));
  let spent = 0;
  for (const p of pictures) spent += levelBytes(p.width, p.height, floor);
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
  const hand = (area: Rect | null, levelOf: (p: Picture) => number, cap = budget) => {
    for (const { p, i } of order) {
      if (area && !overlaps(p, area)) continue;
      const level = levelOf(p),
        have = wishes[i].level;
      if (level >= have) continue;
      const more = levelBytes(p.width, p.height, level) - levelBytes(p.width, p.height, have);
      if (spent + more > cap) continue;
      spent += more;
      wishes[i] = { ...wishes[i], level, rank: Math.min(wishes[i].rank, rank++) };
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
  // A screen of more pixels reads level 0 where the budget has nothing left past the view, and a
  // pan would bring level 2 onto it faster than it can be restored. Round such a view level 1 is
  // held whatever it takes, as far as a keyboard's pan outruns the restores.
  const resolution = gaze.resolution ?? 1;
  if (resolution > 1 && pictures.length && read(pictures[0]) === 0) {
    const speed = (PAN_PX * resolution) / scale,
      supply = (side: number) => (RESTORES_S * CHUNK_AREA) / side;
    // close views uncover too little a second to need it
    if (speed > OUTRUN * Math.min(supply(view.w), supply(view.h))) {
      const reach = (side: number) => Math.max(RING_LEAST, speed - supply(side)) * PAN_S,
        dx = reach(view.h),
        dy = reach(view.w);
      const ring = { x: edge.x - dx, y: edge.y - dy, w: edge.w + 2 * dx, h: edge.h + 2 * dy };
      hand(ring, () => 1, Infinity);
      // What the ring has left just past the screen is restored before the view is made finer
      // (a zoom under way brings its own view first).
      if (!target) {
        const close = {
          x: edge.x - NEAR,
          y: edge.y - NEAR,
          w: edge.w + 2 * NEAR,
          h: edge.h + 2 * NEAR,
        };
        pictures.forEach((p, i) => {
          if (overlaps(p, close) && wishes[i].level < COARSEST) wishes[i].coarseFirst = true;
        });
      }
    }
  }
  for (const wish of wishes) wish.now = wish.level;
  hand(out, (p) => neededLevel(scale / STEP_OUT, p));
  hand(out, rough);
  hand(out, read);
  // a camera at rest, one step from a finer level, has the view brought that level ahead of the
  // zoom-in: any part of it, as the zoom goes toward the pointer
  const next = (p: Picture) => neededLevel(scale * NEXT_STEP_IN, p);
  let most = budget;
  if (!target && !panX && !panY && pictures.length && next(pictures[0]) < read(pictures[0])) {
    if (next(pictures[0]) === 0) most = limitFor(gaze, budget);
    hand(view, next, most);
  }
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
