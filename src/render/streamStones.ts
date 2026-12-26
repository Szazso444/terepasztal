/**
 * The stones of a stream in high ground: at each step one or two on either side of its lip and at its
 * foot, so the water goes over between them, and small ones that break the edge of a level reach.
 * They stand on the stream's own tile, beside its water, where nothing can be built. Picture only, a
 * function of the seed and the position.
 */
import { hash2 } from '../engine/rng';
import { Biome, climateAtIndex, type GameMap } from '../world/tiles';
import { fallDrop } from '../world/waterfalls';
import { coursePoint } from './hillStream';
import type { BankPiece } from './riverBank';
import { channelsOf, isRiver } from './waterPaint';

/** The hills' own rock, and the pale stone of dry country, with the size each is used at. */
const GREY: readonly (readonly [string, number])[] = [
    ['land_stone/blocks', 0.4],
    ['land_stone/crag', 0.36],
    ['land_stone/mossy', 0.42],
    ['land_stone/blocks', 0.34],
  ],
  DRY: readonly (readonly [string, number])[] = [
    ['banks/rock_m', 0.5],
    ['banks/pair', 0.46],
    ['banks/rock_s', 0.6],
    ['banks/cluster', 0.42],
  ],
  SMALL: readonly (readonly [string, number])[] = [
    ['land_stone/stones', 0.36],
    ['land_stone/blocks', 0.24],
    ['land_stone/stones', 0.3],
  ],
  DRY_SMALL: readonly (readonly [string, number])[] = [
    ['banks/rock_s', 0.42],
    ['banks/pebbles', 0.4],
  ];

/** The stones on tile (x, y); null where no hill stream and no fall is on it. */
export function streamStones(map: GameMap, x: number, y: number): BankPiece[] | null {
  const i = y * map.w + x;
  if (!isRiver(map, i)) return null;
  const channels = channelsOf(map, 1),
    { course } = channels,
    high = course.high[i],
    leaves = fallDrop(map.feature?.[i] ?? 0) > 0,
    from = course.from[i],
    to = map.flowDir![i] - 1,
    // the tile above it falls onto this one
    lands =
      from >= 0 &&
      (channels.falls.get(i) ?? []).some(
        (f) => Math.hypot(f.mx - x + dirX(from) / 2, f.my - y + dirY(from) / 2) < 0.01,
      );
  if (!leaves && !lands && high < 0.3) return null;
  const climate = climateAtIndex(map, i),
    dry = climate === Biome.Desert || climate === Biome.Mesa || climate === Biome.Beach,
    wx = x + map.originX,
    wy = y + map.originY,
    roll = (n: number) => hash2(wx * 3 + n * 11, wy * 3 - n * 7, map.seed + 5501 + n),
    out: BankPiece[] = [],
    at = [0, 0],
    put = (
      list: readonly (readonly [string, number])[],
      n: number,
      s: number,
      side: number,
      off: number,
    ) => {
      const [id, size] = list[Math.floor(roll(n) * list.length)],
        q = side * (course.half[i] + off);
      if (Math.abs(q) > 0.47) return;
      coursePoint(from, to, s, q, at);
      out.push({
        id,
        x: x + at[0],
        y: y + at[1],
        foam: false,
        scale: size * (0.8 + 0.4 * roll(n + 1)),
      });
    },
    big = dry ? DRY : GREY,
    small = dry ? DRY_SMALL : SMALL;
  for (const side of [-1, 1]) {
    const k = side > 0 ? 40 : 0;
    // at the lip, where it goes over
    if (leaves && roll(k) < 0.3 + 0.3 * high)
      put(big, k + 2, 0.68 + 0.12 * roll(k + 1), side, 0.05);
    // at the foot of the fall before it
    if (lands && roll(k + 5) < 0.3 + 0.3 * high)
      put(roll(k + 6) < 0.5 ? big : small, k + 7, 0.24 + 0.16 * roll(k + 9), side, 0.06);
    if (high > 0.3 && !lands)
      for (let n = 0; n < 2; n++)
        if (roll(k + 12 + n) < 0.6)
          put(small, k + 15 + 3 * n, 0.08 + 0.4 * n + 0.3 * roll(k + 21 + n), side, 0.02);
  }
  return out;
}
const dirX = (d: number) => (d === 1 ? 1 : d === 3 ? -1 : 0);
const dirY = (d: number) => (d === 2 ? 1 : d === 0 ? -1 : 0);
