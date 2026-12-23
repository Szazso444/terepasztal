/**
 * Works beside a depot (`rules.depotWorksReach`): what a works on a tile would run from, and the
 * words for it. Only Normal with the rule on has anything to say. DOM-free.
 */
import { gameMode } from '../sim/gameMode';
import { rules } from '../sim/rules';
import { STR } from '../strings';

interface Sites {
  stations: readonly { x: number; y: number; def: { depot?: boolean } }[];
  stores: { worksSupplier(x: number, y: number): unknown; global: unknown };
}

/** Tiles a depot's stock reaches works from; 0 while the rule says nothing. */
export function depotReach(): number {
  return gameMode() === 'normal' ? Math.max(0, rules.depotWorksReach) : 0;
}

/** The depot nearest a tile, whose reach is shown while a works is placed. */
export function nearestDepot(sites: Pick<Sites, 'stations'>, x: number, y: number) {
  const far = (s: { x: number; y: number }) => Math.max(Math.abs(s.x - x), Math.abs(s.y - y));
  return sites.stations.filter((s) => s.def.depot).sort((a, b) => far(a) - far(b))[0] ?? null;
}

export function worksSiteWords(
  sites: Pick<Sites, 'stores'>,
  x: number,
  y: number,
): { text: string; warn: boolean } | null {
  const reach = depotReach();
  if (!reach) return null;
  const from = sites.stores.worksSupplier(x, y);
  if (from === sites.stores.global) return { text: STR.supply.worksStock, warn: false };
  if (from) return { text: STR.supply.worksApart(reach), warn: true };
  return { text: STR.supply.worksNowhere(rules.buildReach, reach), warn: true };
}
