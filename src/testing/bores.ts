/** A stretch below for tests: a straight one, as data and laid on a graph without any rule. */
import { DIR_DX, DIR_DY, Dir } from '../engine/iso';
import type { Bore, BorePiece } from '../world/below';
import { rampLength, STANDARD_RISE } from '../world/clearance';
import type { TrackClass, TrackGraph } from '../world/track';

/**
 * A straight bore of `length` pieces whose first ramp tile is (x, y), running towards `d`. `wet`
 * marks the pieces that went under water, by index.
 */
export function straightBore(
  x: number,
  y: number,
  d: Dir,
  length = 15,
  cls: TrackClass = 'hyperloop',
  wet: (i: number) => boolean = () => false,
): Bore {
  const rot = d === Dir.E || d === Dir.W ? 1 : 0;
  const path = Array.from({ length }, (_, i): BorePiece => [
    x + DIR_DX[d] * i,
    y + DIR_DY[d] * i,
    rot,
    'straight',
  ]);
  return { cls, way: 'under', path, wet: path.map((_, i) => wet(i)) };
}

/** What `straightStretch` may be told beside where it runs. */
export interface StretchOptions {
  cls?: TrackClass;
  way?: 'over' | 'under';
  tier?: 1 | 2;
  /** a bridge's levels over its feet */
  rise?: number;
  /** tiles of each ramp; the class's own at its rise when left out */
  ramp?: number;
  /** pieces off the ground */
  high?: number;
}

/**
 * A straight stretch of any line, either way, whose first ramp tile is (x, y), running towards `d`:
 * data only, so that no rule of building is asked.
 */
export function straightStretch(x: number, y: number, d: Dir, o: StretchOptions = {}): Bore {
  const { cls = 'branch', way = 'over', high = 3 } = o,
    rise = o.rise ?? STANDARD_RISE,
    ramp = o.ramp ?? rampLength(cls, rise),
    base = straightBore(x, y, d, ramp * 2 + high, cls);
  return {
    ...base,
    way,
    ramp,
    ...(way === 'over' && { rise }),
    ...(o.tier !== undefined && { tier: o.tier }),
  };
}

/** Lay such a bore on `track` and hand it back. */
export function layStraightBore(track: TrackGraph, ...args: Parameters<typeof straightBore>): Bore {
  const bore = straightBore(...args);
  track.layBore(bore);
  return bore;
}
