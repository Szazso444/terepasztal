/**
 * The stones of a stream in high ground, and the young trees along it: at each step one or two on either side of its lip and at its
 * foot, so the water goes over between them, and small ones that break the edge of a level reach.
 * They stand on the stream's own tile, beside its water, where nothing can be built. Picture only, a
 * function of the seed and the position.
 */
import { hash2 } from '../engine/rng';
import { Biome, climateAtIndex, type GameMap } from '../world/tiles';
import { fallDrop } from '../world/waterfalls';
import { coursePoint } from './hillStream';
import type { BankPiece } from './riverBank';
import { channelsOf, iceAt, isRiver, riverAt, type RiverPoint } from './waterPaint';

/** The hills' own rock, and the pale stone of dry country, with the size each is used at. */
const GREY: readonly (readonly [string, number])[] = [
    ['land_stone/blocks', 0.46],
    ['land_stone/crag', 0.36],
    ['land_stone/crag', 0.3],
    ['land_stone/slab', 0.3],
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

const river: RiverPoint = { water: 0, still: 0, bank: 0 };
/** The rubble along the ice of tile (x, y): the hills' rock, broken small, where it borders on land. */
export function iceStones(map: GameMap, x: number, y: number): BankPiece[] {
  const i = y * map.w + x,
    channels = channelsOf(map, 1),
    wx = x + map.originX,
    wy = y + map.originY,
    out: BankPiece[] = [];
  for (let d = 0; d < 4; d++) {
    const nx = x + dirX(d),
      ny = y + dirY(d);
    if (channels.legs[i] & (1 << d) || nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
    hollow(out, x, y, d, (k) => hash2(wx * 9 + d * 3 + k, wy * 9 - k * 7, map.seed + 5569));
    for (let n = 0; n < 4; n++) {
      const roll = (k: number) => hash2(wx * 5 + d + k * 11, wy * 5 + n - k * 7, map.seed + 5563);
      if (roll(0) < 0.36) continue;
      const t = (n - 1.5) * 0.25 + 0.14 * (roll(1) - 0.5),
        put = (o: number) =>
          [x + dirX(d) * o - dirY(d) * t, y + dirY(d) * o + dirX(d) * t] as const;
      // right against the ice, whose edge wanders
      let o = 0.46;
      while (o > 0.2 && iceAt(channels, map, i, ...put(o)) < 0.3) o -= 0.03;
      const [px, py] = put(Math.min(0.47, o + 0.06)),
        [id, size] = RIM[Math.floor(roll(2) * RIM.length)];
      out.push({ id, x: px, y: py, foam: false, scale: size * (0.7 + 0.6 * roll(3)) });
      // grass comes up between them, and one has rolled out on the ice
      if (roll(4) < 0.55) {
        const [gx, gy] = put(Math.min(0.49, o + 0.09)),
          side = 0.1 * (roll(5) < 0.5 ? -1 : 1);
        out.push({
          id: GROWS[Math.floor(roll(6) * GROWS.length)],
          x: gx - dirY(d) * side,
          y: gy + dirX(d) * side,
          foam: false,
          scale: 0.4 + 0.3 * roll(7),
        });
      }
      if (roll(8) < 0.3 && o > 0.3) {
        const [ix, iy] = put(o - 0.06 - 0.1 * roll(9));
        out.push({
          id: roll(10) < 0.5 ? 'land_stone/stones' : 'land_stone/crag',
          x: ix,
          y: iy,
          foam: false,
          scale: roll(10) < 0.5 ? 0.26 : 0.15,
        });
      }
    }
  }
  return out;
}
const GROWS = ['land_stone/pale_grass', 'land_stone/moss_flowers', 'land_stone/pale_grass'];

/** The great rocks a glacier lies between: behind it tall, before it low. */
const BACKS = ['crag_run_r', 'crag_cleft', 'crag_run_l', 'crag_left'],
  FRONTS = ['crag_boulders', 'crag_leaning'];
/** A rock of the hollow at side `d` of the ice tile, with what is left of the winter's snow in its lee. */
function hollow(out: BankPiece[], x: number, y: number, d: number, roll: (k: number) => number) {
  const back = d === 0 || d === 3;
  if (roll(0) > (back ? 0.8 : 0.45)) return;
  const list = back ? BACKS : FRONTS,
    t = 0.5 * (roll(1) - 0.5),
    at = (o: number, a: number) => ({
      x: x + dirX(d) * o - dirY(d) * a,
      y: y + dirY(d) * o + dirX(d) * a,
      foam: false,
    });
  out.push({
    id: `land_stone/${list[Math.floor(roll(2) * list.length)]}`,
    ...at(0.47, t),
    scale: (back ? 0.46 : 0.36) + 0.16 * roll(3),
  });
  if (roll(4) < 0.55) {
    // most of it under the rock, its edge eaten away, with grit on it
    const side = t + (roll(5) < 0.5 ? -0.2 : 0.2);
    out.push({
      id: 'land_stone/old_snow',
      ...at(0.47, side),
      flat: true,
      flip: roll(6) < 0.5,
      scale: 0.26 + 0.12 * roll(7),
    });
    out.push({ id: 'land_stone/stones', ...at(0.48, side + 0.04), scale: 0.2 });
    out.push({ id: 'land_stone/stones', ...at(0.44, side - 0.08), scale: 0.16 });
  }
}
const RIM: readonly (readonly [string, number])[] = [
  ['land_stone/crag', 0.34],
  ['land_stone/slab', 0.32],
  ['land_stone/stones', 0.4],
  ['land_stone/crag', 0.24],
  ['land_stone/blocks', 0.36],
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
      const [id, size] = list[Math.floor(roll(n) * list.length)];
      // beside the water as it is painted, whose edge wanders on the wide ones
      let q = course.half[i] + off;
      for (; q <= 0.47; q += 0.03) {
        coursePoint(from, to, s, side * q, at);
        riverAt(channels, map, i, x + at[0], y + at[1], river);
        if (river.line! < 0.02) break;
      }
      if (q > 0.47) return;
      out.push({
        id,
        x: x + at[0],
        y: y + at[1],
        foam: false,
        scale: size * (0.65 + 0.6 * roll(n + 1)),
      });
    },
    big = dry ? DRY : GREY,
    small = dry ? DRY_SMALL : SMALL;
  for (const side of [-1, 1]) {
    const k = side > 0 ? 40 : 0;
    // at the lip, where it goes over
    if (leaves && roll(k) < 0.72 + 0.23 * high)
      put(big, k + 2, 0.68 + 0.12 * roll(k + 1), side, 0.05);
    // at the foot of the fall before it
    if (lands && roll(k + 5) < 0.45 + 0.3 * high)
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

/** The tiles right behind one, as the view has it, that a tree on it would hide. */
const BEHIND = [
  [-1, 0],
  [0, -1],
  [-1, -1],
  [-2, -1],
  [-1, -2],
] as const;
/** How high the young trees before a stream are, world px: a small one and a tall one. */
export const YOUNG = [20, 28] as const;
/**
 * The most a tree with its foot at (`ox`, `oy`) of tile (x, y) may rise, world px: a tree that would
 * hide a stream coming down a hill behind it is drawn as a young one, so the water shows and so does what
 * stands on the tile. Infinity anywhere else.
 */
export function treeHeight(map: GameMap, x: number, y: number, ox: number, oy: number) {
  const { high } = channelsOf(map, 1).course;
  if (
    !BEHIND.some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && high[(y + dy) * map.w + x + dx] > 0.1)
  )
    return Infinity;
  const r = hash2(
    Math.round((x + map.originX + ox) * 16),
    Math.round((y + map.originY + oy) * 16),
    map.seed + 5557,
  );
  return YOUNG[0] + (YOUNG[1] - YOUNG[0]) * r;
}
