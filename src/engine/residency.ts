import { TUBE_FLOOR_PX } from '../art/tubeArt';
import { MAX_RISE } from '../world/clearance';
import { MAX_LEVEL } from '../world/elevation';
import { ELEV_PX } from './iso';

/**
 * How much of a vehicle's picture has to be on the graphics card, and what to do about it next: the
 * decisions of `vehicleTextures.ts`, as plain functions.
 *
 * The card reads only the mipmap level that suits the zoom, so a sheet is kept from that level
 * upward. Level 0 is the whole sheet; each level after it holds a quarter of the texels.
 */

/** The level a vehicle keeps when it is out of view: a soft picture, never a missing one. */
export const STANDIN_LEVEL = 3;
/**
 * How much larger than the zoom says a sheet may be drawn and still be read at the level kept: a
 * body pitched on a grade and turned a little off its heading, and a card that works out the level
 * with less than full precision.
 */
export const LEVEL_SLACK = 1.25;
const MB = 1 << 20;
/**
 * The texture bytes the vehicles' sheets may hold before any detail no longer needed is given up,
 * farther out and closer in than `FAR_GROUND_ZOOM`. Under it a sheet once made fine stays so, and
 * looking back costs no load. Everything on the card is to stay under 1 GB: the ground holds up to
 * 448 MiB at that zoom and farther, 320 MiB closer in, and the other pictures about 420 MiB (measured
 * in a late game). What is in view is kept whatever it takes.
 */
export const FAR_GROUND_ZOOM = 0.75;
export function vehicleBudget(zoom: number): number {
  return zoom <= FAR_GROUND_ZOOM ? 128 * MB : 256 * MB;
}

/** The bytes a `width` x `height` sheet holds from `level` up, its mipmaps with it. */
export function sheetBytes(width: number, height: number, level: number): number {
  return (width * height * 4 * 4) / 3 / 4 ** level;
}
/** How far ahead of the camera's and a train's movement detail is asked for (seconds). */
export const LOOKAHEAD_S = 0.75;
/**
 * World pixels a vehicle's picture, its pantograph with it, reaches from the rail under its middle,
 * at most.
 */
export const VEHICLE_REACH = 96;
/**
 * World pixels round the view a train counts as in it: the rise of the highest ground and of the
 * highest line raised over it, the height a pod rides at in its tube, its own picture, and some to
 * spare.
 */
export const VIEW_MARGIN = (MAX_LEVEL + MAX_RISE) * ELEV_PX + TUBE_FLOOR_PX + VEHICLE_REACH + 32;
/** How much further out a train already drawn goes before it counts as out of view. */
export const EDGE_HYSTERESIS = 96;
/** World pixels a train covers on a tile, at most. */
const TILE_PX = 36;

/**
 * The finest mipmap level the card reads from a sheet drawn at `scale` screen pixels a texel, or a
 * finer one; never above the stand-in's. `blended` is a sheet whose levels are mixed between
 * (`mipmapFilter: 'linear'`), which reads the finer of the two round the exact level.
 */
export function levelFor(scale: number, blended: boolean): number {
  const lambda = Math.log2(1 / (scale * LEVEL_SLACK));
  const level = blended ? Math.floor(lambda) : Math.ceil(lambda + 0.5) - 1;
  return Math.max(0, Math.min(STANDIN_LEVEL, level || 0));
}

/**
 * The coarsest level up to `level` that divides a `width` x `height` sheet exactly. A card works out
 * which level to read from the size of the one it holds: where a size was rounded down, the mix of
 * two blended levels comes out a shade different from the whole sheet's.
 */
export function exactLevel(level: number, width: number, height: number): number {
  while (level > 0 && (width % 2 ** level || height % 2 ** level)) level--;
  return level;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Look {
  /** the world rectangle on the screen now */
  view: Rect;
  zoom: number;
  /** the zoom the camera is gliding to */
  targetZoom: number;
  /** how fast the middle of the view moves, world pixels a second */
  panX: number;
  panY: number;
}

/**
 * The world rectangle detail is wanted in: the view, as wide as it is about to be, and reaching
 * ahead of the way it moves, at most one view further.
 */
export function wantedArea({ view, zoom, targetZoom, panX, panY }: Look): Rect {
  const grow = Math.max(1, zoom / targetZoom),
    w = view.w * grow,
    h = view.h * grow,
    x = view.x - (w - view.w) / 2,
    y = view.y - (h - view.h) / 2,
    ax = Math.max(-w, Math.min(w, panX * LOOKAHEAD_S)),
    ay = Math.max(-h, Math.min(h, panY * LOOKAHEAD_S));
  return {
    x: x + Math.min(0, ax),
    y: y + Math.min(0, ay),
    w: w + Math.abs(ax),
    h: h + Math.abs(ay),
  };
}

/** What one place on the map says about a vehicle: whether it is in view, and how far from it. */
export interface Sighting {
  inView: boolean;
  /** world pixels from the middle of the area */
  distance: number;
}

/**
 * Where a vehicle at world (x, y) stands against `area`. `speed` is what its train covers, tiles a
 * second of play: one about to arrive counts as there. `shown` is one that is drawn now.
 */
export function sight(x: number, y: number, speed: number, area: Rect, shown = false): Sighting {
  const reach = VIEW_MARGIN + (shown ? EDGE_HYSTERESIS : 0) + speed * LOOKAHEAD_S * TILE_PX;
  return {
    inView:
      x >= area.x - reach &&
      x <= area.x + area.w + reach &&
      y >= area.y - reach &&
      y <= area.y + area.h + reach,
    distance: Math.hypot(x - area.x - area.w / 2, y - area.y - area.h / 2),
  };
}

/** The sighting that counts when two of a model's vehicles are on the map. */
export function nearer(a: Sighting | undefined, b: Sighting): Sighting {
  if (!a) return b;
  if (a.inView !== b.inView) return a.inView ? a : b;
  return a.distance <= b.distance ? a : b;
}

/**
 * The kinds of work, the most urgent first: a vehicle in view that is not drawn at all, one in view
 * that is soft, one in view in the wrong season, then the same out of view.
 */
export type Work = 'load' | 'refine' | 'redraw';

/** Smaller is sooner. */
export function urgency(work: Work, inView: boolean): number {
  if (inView) return work === 'load' ? 0 : work === 'refine' ? 1 : 2;
  return work === 'load' ? 3 : 4;
}

export interface Candidate {
  work: Work;
  inView: boolean;
  distance: number;
}

/** The work to do next: the most urgent, then the nearest the middle of the view. */
export function nextWork<T extends Candidate>(candidates: Iterable<T>): T | undefined {
  let best: T | undefined;
  for (const c of candidates) {
    if (
      !best ||
      urgency(c.work, c.inView) < urgency(best.work, best.inView) ||
      (urgency(c.work, c.inView) === urgency(best.work, best.inView) && c.distance < best.distance)
    )
      best = c;
  }
  return best;
}
