/** What a town is called by the people living in it. A pure reading of its residents. */
export const TOWN_RANKS = ['hamlet', 'village', 'town', 'city'] as const;
export type TownRank = (typeof TOWN_RANKS)[number];
/** Residents at which each of `TOWN_RANKS` begins. */
export const RANK_RESIDENTS: readonly number[] = [0, 50, 200, 600];

/** The index in `TOWN_RANKS` of a town with this many residents. */
export function townRankIndex(residents: number): number {
  let i = 0;
  while (i + 1 < RANK_RESIDENTS.length && residents >= RANK_RESIDENTS[i + 1]) i++;
  return i;
}

export function townRank(residents: number): TownRank {
  return TOWN_RANKS[townRankIndex(residents)];
}
