import type { RailBed } from '../world/railProfile';

/**
 * What lies on the ground on a tile where a line stands off it (`RailBed.raised`): the line it
 * passes over, or, where that is up as well or there is none, the bed its own would have there. Any
 * other bed is its own.
 */
export function bedBelow(bed: RailBed): RailBed {
  if (!bed.raised) return bed;
  if (bed.cross && !bed.cross.raised) return bed.cross;
  const { axis, spans, bridge } = bed;
  return { axis, spans, bridge, flat: spans.every((s) => s.a === s.b && s.a === spans[0].a) };
}

/** The bed of the line that runs along `axis` on a tile whose bed is `tile`, off the ground or not. */
export function bedAlong(tile: RailBed | undefined, axis: 'x' | 'y'): RailBed | undefined {
  return tile?.axis === axis ? tile : tile?.cross?.axis === axis ? tile.cross : undefined;
}
