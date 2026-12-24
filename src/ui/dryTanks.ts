import { locoDef } from '../gacha/items';
import type { ResourceStore } from '../sim/stores';
import { dieselFuelId } from '../sim/supply';

/** Below this a store holds none of a fuel. */
const NONE = 0.1;

/**
 * The fuels these engines burn that none of the stores can put into their tanks: it holds none and,
 * with no money (`canBuy`), buys none. A train sent out so stands at the first stretch.
 */
export function dryTanks(
  locos: readonly string[],
  stores: readonly (ResourceStore | null | undefined)[],
  canBuy: boolean,
): string[] {
  const needs = new Set<string>();
  for (const id of locos) {
    const type = locoDef(id).type;
    if (type === 'steam') needs.add('coal').add('water');
    if (type === 'diesel') needs.add(dieselFuelId());
  }
  return [...needs].filter(
    (good) => !stores.some((s) => s && (s.get(good) >= NONE || (canBuy && !!s.buys?.(good)))),
  );
}
