import type { RailBed } from '../world/railProfile';

/**
 * What lies on the ground on a tile where the guideway stands off it (`RailBed.raised`): the railway
 * it passes over, or the bed its own line would have there. Any other bed is its own.
 */
export function bedBelow(bed: RailBed): RailBed {
  if (!bed.raised) return bed;
  if (bed.cross) return bed.cross;
  const { axis, spans, bridge } = bed;
  return { axis, spans, bridge, flat: spans.every((s) => s.a === s.b && s.a === spans[0].a) };
}
