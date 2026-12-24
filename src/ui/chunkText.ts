import { chipToken } from '../sim/chipToken';
import { STR } from '../strings';
import { holdsNames, type ChunkHolds } from '../sim/chunkHolds';

/** A chunk's make-up in a sentence or two: its biomes and its water; empty when it has none to tell. */
export function holdsLine(h: ChunkHolds): string {
  const O = STR.overview;
  // more water than not: whatever the dry rest is, the chunk is not land
  if (h.water > 50 && h.water < 100) return O.holdsMostlyWater(h.water);
  const names = holdsNames(h);
  if (!names.length) return h.water > 0 ? O.holdsOnlyWater : '';
  const land = O.holdsLand(names.length > 1 ? O.holdsAnd(names[0], names[1]) : names[0]);
  // a sliver of water is not worth a word
  return h.water >= 10 ? `${land} ${O.holdsWater(h.water)}` : land;
}

/** The free ground a harvester could claim there: the good's icon and the tiles, for each. */
export function freeGroundLine(ground: readonly { good: string; tiles: number }[]): string {
  if (!ground.length) return '';
  const chips = ground.map((g) => chipToken({ id: g.good, amount: String(g.tiles), short: false }));
  return `${STR.overview.freeGround} ${chips.join(' ')}`;
}
