import { content, type StationDef } from '../data/content';
import { doorsOf, type Door } from '../sim/doors';
import type { DoorReach, DressingSite, SiteKind } from './dressingRules';

/** The station kinds that are dressed, by def id. */
const STATION_KIND: Readonly<Record<string, SiteKind>> = {
  farm: 'farm',
  lumber: 'lumber',
  quarry: 'quarry',
  station: 'station',
  warehouse: 'warehouse',
  town: 'town',
};

/** The decor that is a house. */
const HOUSE_DECOR = 'townhouse';

/** What the sites are read from: the builder's stations and decor, as far as is needed here. */
export interface SiteSource {
  stations: Iterable<{ x: number; y: number; rot: number; w: number; h: number; def: StationDef }>;
  decor: Iterable<{ id: string; x: number; y: number; rot: number }>;
}

const reach = (d: Door | undefined): DoorReach | null =>
  d ? { reach: d.reach, side: d.side } : null;

/**
 * The places the dressing goes round: farms, lumber camps, quarries, stations, warehouses, towns and
 * town houses, each with its footprint and the outside of its doors. The key is the kind and the
 * corner in world coordinates, so it holds when the map grows.
 */
export function dressingSites(
  src: SiteSource,
  origin: { originX: number; originY: number },
): DressingSite[] {
  const out: DressingSite[] = [],
    key = (kind: string, x: number, y: number) =>
      `${kind}@${x + origin.originX},${y + origin.originY}`;
  for (const s of src.stations) {
    const kind = STATION_KIND[s.def.id];
    if (!kind) continue;
    const doors = doorsOf(s.def, s.x, s.y, s.rot);
    out.push({
      key: key(kind, s.x, s.y),
      kind,
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      street: reach(doors.find((d) => d.kind === 'street')),
      platform: reach(doors.find((d) => d.kind === 'platform')),
    });
  }
  const house = content.decor.find((d) => d.id === HOUSE_DECOR);
  if (house)
    for (const d of src.decor) {
      if (d.id !== HOUSE_DECOR) continue;
      const doors = doorsOf(house, d.x, d.y, d.rot);
      out.push({
        key: key('house', d.x, d.y),
        kind: 'house',
        x: d.x,
        y: d.y,
        w: 1,
        h: 1,
        street: reach(doors.find((o) => o.kind === 'street')),
        platform: null,
      });
    }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
