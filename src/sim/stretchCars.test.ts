import { describe, expect, it, vi } from 'vitest';
import { content } from '../data/content';
import { seatRigid } from '../render/rigidSeat';
import { LEVEL_TILES, minRise, rampLength, rampShare, stretchShare } from '../world/clearance';
import { lineSpans, railLevel } from '../world/railProfile';
import { TRACK_CLASSES, type TrackClass } from '../world/track';
import { Polyline, poseVehicle, UP_TILE_PX, vehicleSpec, type BodyFields } from './body';
import { classOf, classRunsOn } from './compat';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

// No rigid car leaves the bed of a stretch's ramp further than cars leave the ramps that stand
// today: a rail ramp of one level a tile, and the maglev's hump over a crossing.

/** The bed's height along the line, tiles. */
type Bed = (x: number) => number;
const LINE = new Polyline([
  { x: -60, y: 0 },
  { x: 60, y: 0 },
]);
const floats = (cls: TrackClass) => cls === 'maglev' || cls === 'hyperloop';

/** The farthest any car of `def` lies from the bed, over or under, run from `from` to `to`. */
function gapOf(def: BodyFields, cls: TrackClass, bed: Bed, from: number, to: number) {
  const spec = vehicleSpec(def);
  let worst = 0;
  for (let front = from; front <= to; front += 0.1) {
    const pose = poseVehicle(LINE, front + 60, spec);
    spec.segments.forEach((s, i) => {
      const { x: mid, bogies } = pose.segments[i],
        half = s.L / 2,
        slope = (x: number) => (bed(x + 0.01) - bed(x - 0.01)) / 0.02,
        first = bogies[0]?.drawX ?? mid,
        last = bogies[bogies.length - 1]?.drawX ?? mid;
      // as the renderer lays it: a floating car by `seatRigid`, a wheeled one on its end bogies
      let car: Bed;
      if (floats(cls)) {
        const seat = seatRigid((x) => ({ dz: bed(x), sgx: slope(x), sgy: 0 }), mid, 0, 0, half);
        car = (x) => seat.dz + seat.sgx * (x - mid);
      } else if (Math.abs(last - first) < 1e-3) car = (x) => bed(mid) + slope(mid) * (x - mid);
      else car = (x) => bed(first) + ((bed(last) - bed(first)) / (last - first)) * (x - first);
      for (let d = -half; d <= half; d += 0.1)
        worst = Math.max(worst, Math.abs(car(mid + d) - bed(mid + d)));
    });
  }
  return worst * UP_TILE_PX;
}
/** The worst car of everything that may run on `cls`. */
function worstOn(cls: TrackClass, bed: Bed, from: number, to: number) {
  let worst = { gap: 0, id: '' };
  for (const def of [...content.locomotives, ...content.wagons]) {
    if (!classRunsOn(classOf(def), cls)) continue;
    const gap = gapOf(def, cls, bed, from, to);
    if (gap > worst.gap) worst = { gap, id: def.id };
  }
  return worst;
}
/** A stretch from its foot at 0: a ramp of `n`, `high` tiles level, a ramp down. */
const stretch =
  (rise: number, n: number, high: number, way: 1 | -1): Bed =>
  (x) =>
    way * rise * LEVEL_TILES * stretchShare(x < n + high / 2 ? n - x : x - n - high, n);
function standing(cls: TrackClass) {
  // the pods have no standing ramp of their own: they are held to the maglev's hump
  if (floats(cls)) return worstOn(cls, (x) => 4 * LEVEL_TILES * rampShare(x, 6.5), -12, 14).gap;
  const { spans } = lineSpans([0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 4, 4, 4, 4, 4, 4, 4]);
  const bed: Bed = (x) => railLevel({ axis: 'x', spans, flat: false }, x) * LEVEL_TILES;
  return worstOn(cls, bed, -2, 20).gap;
}
/** Px at 1x the tube's pods may pass the hump's figure by: a tenth of a picture's pixel. */
const SLACK = 0.2;

describe('rigid cars on the ramps of a stretch', () => {
  for (const cls of TRACK_CLASSES)
    it(`lie on a ${cls} ramp no worse than on the standing ones`, () => {
      const bound = standing(cls) + SLACK;
      for (const rise of new Set([minRise(cls), 4, 5, 8])) {
        const n = rampLength(cls, rise);
        for (const way of [1, -1] as const) {
          const { gap, id } = worstOn(cls, stretch(rise, n, 1, way), -2, 2 * n + 8);
          expect(gap, `${id}, rise ${rise}, way ${way}`).toBeLessThanOrEqual(bound);
        }
      }
    }, 60000);
});
