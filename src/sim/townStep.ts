/**
 * The next thing a town asks for, beside the train the player saves up for: what founds it, what its
 * people go short of, or a home more once every home is full. Ages open by residents whose needs are
 * met, so there is always a step toward the next age while materials gather. Data only, no text.
 */
import type { Decor } from './build';
import { gameMode } from './gameMode';
import { HOUSE_ID, type House } from './houses';
import type { Town, TownMembers } from './towns';

/** The Warehouse that founds a town where goods wait in stores of their own. */
export const WAREHOUSE_ID = 'warehouse';
/** Homes this full are full: the last places take long to fill. */
export const FULL_SHARE = 0.9;

export type TownStep = { town: string; founded: boolean } & (
  | { kind: 'house' | 'warehouse' }
  /** the goods its homes go without, the one most homes lack first */
  | { kind: 'supply'; goods: string[] }
);

export interface TownStepDeps {
  towns: { readonly towns: readonly Town[]; members(t: Town): TownMembers };
  houses: {
    at(x: number, y: number): House | undefined;
    capacity(h: House): number;
    finished(h: House): boolean;
    needs: { lacks(h: House): string[] };
  };
}

/** The step of the first town that has one: an unfounded town before one that grows. */
export function townStep(d: TownStepDeps): TownStep | null {
  let grow: TownStep | null = null;
  for (const t of d.towns.towns) {
    const m = d.towns.members(t);
    const wants = gameMode() !== 'easy' && m.warehouses === 0;
    if (m.houses === 0) return { kind: 'house', town: t.name, founded: false };
    if (wants) return { kind: 'warehouse', town: t.name, founded: false };
    grow ??= growStep(d, t, m.decor);
  }
  return grow;
}

function growStep(d: TownStepDeps, t: Town, decor: readonly Decor[]): TownStep | null {
  const homes = decor.filter((x) => x.id === HOUSE_ID).flatMap((x) => d.houses.at(x.x, x.y) ?? []);
  const lack = new Map<string, number>();
  let room = 0;
  let people = 0;
  for (const h of homes) {
    // a home still going up, or closed for its next level, will take people soon
    if (!d.houses.finished(h) || h.work) return null;
    room += d.houses.capacity(h);
    people += h.residents;
    for (const g of d.houses.needs.lacks(h)) lack.set(g, (lack.get(g) ?? 0) + 1);
  }
  if (lack.size) {
    const goods = [...lack].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    return { kind: 'supply', town: t.name, founded: true, goods };
  }
  return people >= room * FULL_SHARE ? { kind: 'house', town: t.name, founded: true } : null;
}
