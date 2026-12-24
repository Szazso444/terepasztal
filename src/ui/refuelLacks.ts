import type { ResourceStore } from '../sim/stores';
import { dieselFuelId } from '../sim/supply';
import type { Train } from '../sim/trains';

/** An emergency delivery costs twice what goes into the tanks (`Fleet.emergencyRefuel`). */
const MARKUP = 2;

/** What the trains' suppliers lack to fill every tank, by good; empty when the stocks cover it. */
export function refuelLacks(
  trains: readonly Train[],
  supplierOf: (t: Train) => ResourceStore | null,
): Record<string, number> {
  const needs = new Map<ResourceStore | null, Map<string, number>>();
  for (const t of trains) {
    const store = supplierOf(t);
    const need = needs.get(store) ?? new Map<string, number>();
    needs.set(store, need);
    for (const [good, room] of [
      ['coal', t.coalCap - t.coal],
      [dieselFuelId(), t.oilCap - t.oil],
      ['water', t.waterCap - t.water],
    ] as const)
      if (room > 1e-6) need.set(good, (need.get(good) ?? 0) + room * MARKUP);
  }
  const lacks: Record<string, number> = {};
  for (const [store, need] of needs)
    for (const [good, n] of need) {
      const short = Math.ceil(n - (store?.get(good) ?? 0));
      if (short > 0) lacks[good] = (lacks[good] ?? 0) + short;
    }
  return lacks;
}
