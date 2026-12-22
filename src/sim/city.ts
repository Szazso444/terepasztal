import type { House } from './houses';
import type { GameMap } from '../world/tiles';
import { Terrain } from '../world/tiles';

/** Side of the neighbourhood a crowd is counted in (tiles). */
const WINDOW = 6;
/** The residents that make one crowded. */
const CROWD = 200;
/** A tile with this many of the eight round it paved is paved too, so no scrap of grass is left. */
const CLOSED = 4;

/** What of a town is paved besides the ground round its houses. */
export interface CityGround {
  streets?: Iterable<{ x: number; y: number }>;
  /** the ground before the town halls (`hallSquare` in townPlots.ts) */
  squares?: Iterable<{ x: number; y: number }>;
}

/**
 * The towns' cosmetic paving. A sliding 6×6 neighbourhood with 200 housed residents is crowded, and
 * in it the setts lie where people walk all day: round every house above a cottage, along the
 * streets, and on the town's square. The rest of the crowded ground keeps its grass, gardens and
 * trees.
 */
export function cityTiles(
  map: GameMap,
  houses: Iterable<House>,
  inTown: (x: number, y: number) => boolean = () => true,
  ground: CityGround = {},
): Set<number> {
  const { w, h } = map,
    stride = w + 1,
    sums = new Float64Array(stride * (h + 1)),
    tall: House[] = [];
  for (const house of houses)
    if (house.progress >= 1 && inTown(house.x, house.y)) {
      sums[(house.y + 1) * stride + house.x + 1] += house.residents;
      if (house.level !== 1) tall.push(house);
    }
  for (let y = 1; y <= h; y++)
    for (let x = 1; x <= w; x++)
      sums[y * stride + x] +=
        sums[y * stride + x - 1] + sums[(y - 1) * stride + x] - sums[(y - 1) * stride + x - 1];
  const crowded = new Uint8Array(w * h);
  for (let y = 0; y + WINDOW <= h; y++)
    for (let x = 0; x + WINDOW <= w; x++) {
      const n =
        sums[(y + WINDOW) * stride + x + WINDOW] -
        sums[y * stride + x + WINDOW] -
        sums[(y + WINDOW) * stride + x] +
        sums[y * stride + x];
      if (n < CROWD) continue;
      for (let dy = 0; dy < WINDOW; dy++)
        crowded.fill(1, (y + dy) * w + x, (y + dy) * w + x + WINDOW);
    }

  const out = new Set<number>();
  const pave = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h || !crowded[y * w + x]) return;
    const t = map.terrain[y * w + x];
    // a list of its own, which today leaves out the terrains where nothing can be built
    // (`unbuildable` in build.ts); a change to that helper does not reach it
    if (t !== Terrain.Water && t !== Terrain.Rock && t !== Terrain.Mountain && t !== Terrain.Ice)
      out.add(y * w + x);
  };
  const ring = (x: number, y: number, act: (x: number, y: number) => void) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) act(x + dx, y + dy);
  };
  for (const house of tall) ring(house.x, house.y, pave);
  for (const t of ground.streets ?? []) if (inTown(t.x, t.y)) pave(t.x, t.y);
  for (const t of ground.squares ?? []) pave(t.x, t.y);

  // once over what the first pass laid, so the paving never creeps on by itself
  const laid = new Set(out),
    beside = new Set<number>();
  for (const k of laid)
    ring(k % w, Math.floor(k / w), (x, y) => {
      if (x >= 0 && y >= 0 && x < w && y < h && !laid.has(y * w + x)) beside.add(y * w + x);
    });
  for (const k of beside) {
    let n = 0;
    ring(k % w, Math.floor(k / w), (x, y) => {
      if (x >= 0 && x < w && laid.has(y * w + x)) n++;
    });
    if (n >= CLOSED) pave(k % w, Math.floor(k / w));
  }
  return out;
}
