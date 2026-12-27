/**
 * The one level below the ground, for the tube and the guideway. The tile under (x, y) is
 * (x, y + BELOW) in the same `TrackGraph`, so whatever keys a tile by its coordinates tells the
 * two apart by itself. Nothing below has a height, a terrain or a level of its own: ask those of
 * the column, `surfaceY(y)`.
 *
 * A stretch below (a bore) is one thing: `BORE_RAMP` straight ramp tiles on the surface, a mouth,
 * the line below, a mouth and `BORE_RAMP` ramp tiles again (`TrackGraph.layBore`). Two bores never
 * share a column.
 */
import type { TrackClass, TrackKind } from './track';

/** How far down the rows of the lower level lie. No map is this tall. */
export const BELOW = 4096;
/** Is row `y` a row of the lower level? */
export const isBelow = (y: number) => y >= BELOW / 2;
/** The row of the map that `y` lies on or under. */
export const surfaceY = (y: number) => (isBelow(y) ? y - BELOW : y);

/** Straight tiles of one ramp. */
export const BORE_RAMP = 6;
/**
 * How far the bed of each line comes down over a ramp, in tiles of height: what runs on it is under
 * the ground then, with a roof over it. For the pictures only: the rules know no height below.
 */
export const BORE_DROP = { maglev: 1.2, hyperloop: 1.7 } as const;
/** The fewest pieces a bore has: two ramps and one tile below. */
export const BORE_MIN = BORE_RAMP * 2 + 1;

/** One piece of a bore: its anchor on the map (the column, never a row below), turn and kind. */
export type BorePiece = [x: number, y: number, rot: number, kind: TrackKind];

/** A whole stretch below, as it is built, removed and saved. */
export interface Bore {
  cls: TrackClass;
  /** from one end to the other: ramp, line below, ramp */
  path: BorePiece[];
  /** per piece of `path`, whether it went under water when it was built: what it was paid by */
  wet: boolean[];
}

/** Is piece `i` of a bore of `n` pieces one of a ramp? */
export const onRampOf = (i: number, n: number) => i < BORE_RAMP || i >= n - BORE_RAMP;
