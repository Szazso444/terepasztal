/** A stretch below for tests: a straight one, as data and laid on a graph without any rule. */
import { DIR_DX, DIR_DY, Dir } from '../engine/iso';
import type { Bore, BorePiece } from '../world/below';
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
  return { cls, path, wet: path.map((_, i) => wet(i)) };
}

/** Lay such a bore on `track` and hand it back. */
export function layStraightBore(track: TrackGraph, ...args: Parameters<typeof straightBore>): Bore {
  const bore = straightBore(...args);
  track.layBore(bore);
  return bore;
}
