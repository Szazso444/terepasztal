import { content, type StationDef } from '../data/content';
import { doorsOf, squareDoor, type Door } from '../sim/doors';
import type { DoorReach, DressingSite, SiteKind } from './dressingRules';
import {
  CIVIC_RADIUS,
  NEIGHBOUR_RADIUS,
  civicStage,
  yardStage,
  type YardStage,
} from './dressingStage';

/** The station kinds that are dressed, by def id. */
const STATION_KIND: Readonly<Record<string, SiteKind>> = {
  farm: 'farm',
  lumber: 'lumber',
  quarry: 'quarry',
  station: 'station',
  warehouse: 'warehouse',
  town: 'town',
  depot: 'depot',
  narrow_depot: 'depot',
  maglev_depot: 'depot',
};

/** The decor that is a house. */
const HOUSE_DECOR = 'townhouse';

/** What the sites are read from: the builder's stations and decor, as far as is needed here. */
export interface SiteSource {
  stations: Iterable<{ x: number; y: number; rot: number; w: number; h: number; def: StationDef }>;
  decor: Iterable<{ id: string; x: number; y: number; rot: number }>;
  /** the house on a tile as the town holds it, where there is one */
  house?(x: number, y: number): { level: number; residents: number; progress: number } | undefined;
  /** whether rails lie on a tile; none if not said */
  rail?(x: number, y: number): boolean;
}

const reach = (d: Door | undefined): DoorReach | null =>
  d ? { reach: d.reach, side: d.side } : null;

/**
 * The places the dressing goes round: farms, lumber camps, quarries, stations, warehouses, depots,
 * towns and town houses, each with its footprint and the outside of its doors. The key is the kind and the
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
    const doors = doorsOf(s.def, s.x, s.y, s.rot),
      // a town's square lies before the hall's steps, where no train stops
      square =
        kind === 'town' &&
        squareDoor(s.def, s.x, s.y, s.rot, (x, y) => src.rail?.(x, y) ?? false).kind === 'platform';
    out.push({
      key: key(kind, s.x, s.y),
      kind,
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      street: reach(doors.find((d) => d.kind === (square ? 'platform' : 'street'))),
      platform: square ? null : reach(doors.find((d) => d.kind === 'platform')),
    });
  }
  const house = content.decor.find((d) => d.id === HOUSE_DECOR),
    homes: { x: number; y: number; stage: YardStage }[] = [];
  if (house) {
    const all = [...src.decor].filter((d) => d.id === HOUSE_DECOR);
    for (const d of all) {
      const doors = doorsOf(house, d.x, d.y, d.rot),
        state = src.house?.(d.x, d.y),
        neighbours = all.filter(
          (o) => o !== d && Math.max(Math.abs(o.x - d.x), Math.abs(o.y - d.y)) <= NEIGHBOUR_RADIUS,
        ).length,
        stage = state
          ? yardStage({
              level: state.level,
              residents: state.residents,
              neighbours,
              finished: state.progress >= 1,
            })
          : 1;
      homes.push({ x: d.x, y: d.y, stage });
      out.push({
        key: key('house', d.x, d.y),
        kind: 'house',
        x: d.x,
        y: d.y,
        w: 1,
        h: 1,
        street: reach(doors.find((o) => o.kind === 'street')),
        platform: null,
        stage,
      });
    }
  }
  // a town hall's and a station's forecourt grows with the houses round it
  for (const s of out)
    if (s.kind === 'town' || s.kind === 'station')
      s.stage = civicStage(
        homes
          .filter(
            (h) =>
              h.x >= s.x - CIVIC_RADIUS &&
              h.x < s.x + s.w + CIVIC_RADIUS &&
              h.y >= s.y - CIVIC_RADIUS &&
              h.y < s.y + s.h + CIVIC_RADIUS,
          )
          .map((h) => h.stage),
      );
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
