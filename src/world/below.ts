/**
 * The levels off the ground: one below it (tunnels) and two above (bridges, the second a bridge
 * over a bridge). A level's tile over or under (x, y) is (x, y + offset) in the same `TrackGraph`,
 * so whatever keys a tile by its coordinates tells the levels apart by itself. A row off the
 * ground has no terrain or level of its own: ask those of the column, `surfaceY(y)`.
 *
 * A stretch is one thing: `ramp` straight ramp tiles on the ground, a mouth, the pieces off the
 * ground, a mouth and `ramp` ramp tiles again (`TrackGraph.layBore`). It is built, removed, undone
 * and saved whole (`Stretch`).
 */
import type { TrackClass, TrackKind } from './track';

/** How far down the rows of the level below lie. No map is this tall. */
export const BELOW = 4096;
/** The rows of bridge tier 1 lie this far down, those of tier 2 twice as far. */
export const ABOVE = 8192;
/** The most bridges over one another. */
export const MAX_TIER = 2;

/** 0 the ground, -1 below it, 1 and 2 the bridge tiers. */
export function levelOf(y: number): number {
  const band = Math.floor((y + BELOW / 2) / BELOW);
  return band <= 0 ? 0 : band === 1 ? -1 : band / 2;
}
/** What is added to a row of the map to reach the same column on `level`. */
export const offsetOf = (level: number) => (level < 0 ? BELOW : ABOVE * level);
/** Is row `y` a row of the level below the ground? */
export const isBelow = (y: number) => levelOf(y) < 0;
/** Is row `y` a row of a bridge tier? */
export const isAbove = (y: number) => levelOf(y) > 0;
/** Is row `y` off the ground, one way or the other? */
export const isOff = (y: number) => y >= BELOW / 2;
/** The row of the map that `y` lies on, over or under. */
export const surfaceY = (y: number) => y - offsetOf(levelOf(y));

/** Straight tiles of one ramp of a stretch that says nothing else (`Stretch.ramp`). */
export const BORE_RAMP = 6;
/**
 * How far the bed of each line comes down over a ramp of a tunnel, in tiles of height: what runs
 * on it is under the ground then, with a roof over it. For the pictures only: the rules know no
 * height below.
 */
export const BORE_DROP = { maglev: 1.2, hyperloop: 1.7 } as const;

/** One piece of a stretch: its anchor on the map (the column, never a row off it), turn, kind. */
export type BorePiece = [x: number, y: number, rot: number, kind: TrackKind];

/** A bridge or a tunnel, whole, as it is built, removed and saved. */
export interface Stretch {
  cls: TrackClass;
  /** from one end to the other: ramp, the pieces off the ground, ramp */
  path: BorePiece[];
  /** per piece of `path`, whether it went over water when it was built: what it was paid by */
  wet: boolean[];
  /** a tunnel or a bridge */
  way: 'over' | 'under';
  /** a bridge's deck over its ramps' feet, in terrain levels */
  rise?: number;
  /** a bridge's tier: 2 is a bridge over a bridge; missing: 1 */
  tier?: 1 | 2;
  /** tiles of each ramp; missing: `BORE_RAMP` */
  ramp?: number;
  /** per piece of `path`, what is left of its health; written where one has lost any */
  health?: number[];
}
export type Bore = Stretch;

/** The bridge tier or -1 a stretch runs on between its ramps. */
export const levelOfStretch = (s: Pick<Stretch, 'way' | 'tier'>) =>
  s.way === 'under' ? -1 : (s.tier ?? 1);
/** Tiles of each ramp of a stretch. */
export const rampOf = (s: Pick<Stretch, 'ramp'>) => s.ramp ?? BORE_RAMP;
/** Is piece `i` of a stretch of `n` pieces one of a ramp of `ramp` tiles? */
export const onRampOf = (i: number, n: number, ramp: number = BORE_RAMP) =>
  i < ramp || i >= n - ramp;
