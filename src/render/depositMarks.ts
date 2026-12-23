import type { GameMap } from '../world/tiles';

/**
 * The tiles a deposit mark stands on: each built one (`isBuilt`) with a prop of `kind`. Every such
 * tile counts, a seep drawn on it or not (`seepShown`), as the building tool reads the map too. A
 * region that is not built is hidden land, whose deposits are not given away.
 */
export function depositTiles(
  map: GameMap,
  kind: string,
  built: (x: number, y: number) => boolean,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const [i, list] of map.props) {
    if (!list.some((p) => p.kind === kind)) continue;
    const x = i % map.w,
      y = Math.floor(i / map.w);
    if (built(x, y)) out.push({ x, y });
  }
  return out;
}
