/**
 * Where the water freezes. The weather keeps one number for the whole world, the frost (weather.ts):
 * 0 in a thaw to 1 in the depth of winter. Here every tile of water has the frost it needs to close,
 * from what makes water freeze sooner or later:
 *
 * - its climate: the taiga freezes first and thaws last, plains and forests need a real winter, a
 *   swamp is mild, and in the desert water never freezes; a tarn high up is colder than a lake below;
 * - its size: a pond closes in the first cold night, a lake from its shores inward, the middle of a
 *   large one last or not at all;
 * - its salt: the sea freezes on a cold coast only, as a shelf along the shore;
 * - its current: a river takes ice at its banks and closes late, a large one hardly ever, and by a
 *   waterfall it stays open.
 *
 * Decided from the map alone, so nothing of it is saved. The renderer draws the ice from the same
 * numbers (src/render/water/ice.ts), and a harbour in the ice lands less (`iceMul`).
 */
import type { StationDef } from '../data/content';
import { levelAt } from '../world/elevation';
import { Biome, climateAtIndex, Terrain, type GameMap } from '../world/tiles';
import { waterfallAt } from '../world/waterfalls';
import { FAIRWAY, jettyTiles } from './harbour';

/** Steps of a tile's number to a frost of 1. */
export const ICE_STEPS = 200;
/** The number of a tile that never freezes, and of dry land. */
export const NEVER = 255;
/** Frost past the need at which a tile's ice holds: a boat no longer gets through it. */
export const ICE_HOLDS = 0.06;
/** And at which it bears people. */
export const ICE_BEARS = 0.16;

/** How cold a climate is beside the frost: 1 as it is, 0 never cold enough. By `Biome`. */
const COLD: Readonly<Partial<Record<Biome, number>>> = {
  [Biome.Plains]: 1,
  [Biome.Forest]: 1,
  [Biome.Desert]: 0,
  [Biome.Mesa]: 0,
  [Biome.Taiga]: 1.6,
  [Biome.Swamp]: 0.8,
  [Biome.Mountain]: 1.35,
};
/** Colder by this for every level the water stands over the sea. */
const COLD_A_LEVEL = 0.07;
/** The coldest coasts alone freeze: the salt. */
const SEA_COLD = 1.3;
/** Tiles of still water up to which it is a pond. */
const POND = 36;
/** The need at the shore, and more for every tile out from it. */
const POND_NEED = [0.1, 0.05],
  LAKE_NEED = [0.16, 0.085],
  SEA_NEED = [0.4, 0.11];
/** The number of the open sea, out of reach of any frost, and how often the sea's are evened out. */
const OPEN_SEA = 1.27,
  SEA_EVEN = 6;
/** A river's need: a brook's, and more for every doubling of what it carries. */
const RIVER_NEED = [0.4, 0.055],
  BROOK_FLOW = 150;

const wet = (map: GameMap, i: number) => map.terrain[i] === Terrain.Water;
const flows = (map: GameMap, i: number) => wet(map, i) && !!map.flowDir?.[i];

/** For every tile the distance to the nearest of `from`, and which one it is, in two sweeps. */
export function nearest(w: number, h: number, from: (i: number) => boolean) {
  const d = new Float32Array(w * h).fill(Infinity),
    at = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++)
    if (from(i)) {
      d[i] = 0;
      at[i] = i;
    }
  const sweep = (x: number, y: number, s: number) => {
    const i = y * w + x;
    for (const [dx, dy, l] of [
      [-s, 0, 1],
      [0, -s, 1],
      [-s, -s, Math.SQRT2],
      [s, -s, Math.SQRT2],
    ]) {
      const u = x + dx,
        v = y + dy;
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const n = v * w + u;
      if (d[n] + l < d[i]) {
        d[i] = d[n] + l;
        at[i] = at[n];
      }
    }
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sweep(x, y, 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) sweep(x, y, -1);
  return { d, at };
}

/** The still waters of the map: which one a tile belongs to (-1 none), their sizes, and the seas. */
function waters(map: GameMap) {
  const { w, h } = map,
    of = new Int32Array(w * h).fill(-1),
    size: number[] = [],
    sea: boolean[] = [],
    stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (of[s] >= 0 || !wet(map, s) || flows(map, s)) continue;
    const id = size.push(0) - 1;
    sea.push(false);
    of[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!,
        x = i % w;
      size[id]++;
      if (map.biome[i] === Biome.Ocean) sea[id] = true;
      for (const n of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (n >= 0 && n < w * h && of[n] < 0 && wet(map, n) && !flows(map, n)) {
          of[n] = id;
          stack.push(n);
        }
    }
  }
  return { of, size, sea };
}

/** The frost every tile's water needs to close, in `ICE_STEPS`; `NEVER` where it does not. */
export function iceNeeds(map: GameMap): Uint8Array {
  const { w, h } = map,
    out = new Uint8Array(w * h).fill(NEVER),
    shore = nearest(w, h, (i) => !wet(map, i)),
    /** the sea's needs, before they are evened out */
    salt = new Map<number, number>(),
    falls = nearest(w, h, (i) => waterfallAt(map, i % w, Math.floor(i / w)) !== null),
    still = waters(map);
  for (let i = 0; i < w * h; i++) {
    if (!wet(map, i)) continue;
    const id = still.of[i],
      sea = id >= 0 && still.sea[id];
    if (sea) salt.set(i, OPEN_SEA);
    // the sea has no climate of its own, and a level's map none at all: the nearest land's
    let climate = climateAtIndex(map, i);
    if (COLD[climate] === undefined && shore.at[i] >= 0) climate = climateAtIndex(map, shore.at[i]);
    const cold =
      (COLD[climate] ?? 1) &&
      (COLD[climate] ?? 1) + COLD_A_LEVEL * levelAt(map, i % w, Math.floor(i / w));
    if (!cold || falls.d[i] < 1.5) continue;
    let need: number;
    if (flows(map, i)) {
      const carries = Math.max(1, (map.flow?.[i] ?? 1) / BROOK_FLOW);
      need = RIVER_NEED[0] + RIVER_NEED[1] * Math.log2(carries);
      if (falls.d[i] < 3) need += 0.3;
    } else {
      const [near, more] = sea ? SEA_NEED : still.size[id] <= POND ? POND_NEED : LAKE_NEED;
      if (sea && cold < SEA_COLD) continue;
      need = near + more * Math.max(0, shore.d[i] - 1);
    }
    if (sea) salt.set(i, Math.min(OPEN_SEA, need / cold));
    else out[i] = Math.min(NEVER - 1, Math.round((need / cold) * ICE_STEPS));
  }
  // where a cold coast ends the ice thins out over a few tiles and does not stop at a line
  if ([...salt.values()].some((need) => need < OPEN_SEA)) {
    let from = salt;
    for (let pass = 0; pass < SEA_EVEN; pass++) {
      const to = new Map<number, number>();
      for (const [i, own] of from) {
        const x = i % w;
        let sum = own * 2,
          n = 2;
        for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          const need = from.get(k);
          if (need === undefined) continue;
          sum += need;
          n++;
        }
        to.set(i, sum / n);
      }
      from = to;
    }
    for (const [i, need] of from)
      if (need < OPEN_SEA - 0.02) out[i] = Math.min(NEVER - 1, Math.round(need * ICE_STEPS));
  }
  return out;
}

const kept = new WeakMap<Uint8Array, { w: number; needs: Uint8Array }>();
/** `iceNeeds`, kept with the terrain until `iceMoved`. */
export function iceOf(map: GameMap): Uint8Array {
  let k = kept.get(map.terrain);
  if (!k || k.w !== map.w) kept.set(map.terrain, (k = { w: map.w, needs: iceNeeds(map) }));
  return k.needs;
}
/** Water was dug or filled in. */
export function iceMoved(map: GameMap) {
  kept.delete(map.terrain);
}

/** Whether the water of tile (x, y) is closed by ice that holds. Dry land and off the map: no. */
export function icedAt(map: GameMap, frost: number, x: number, y: number): boolean {
  if (frost <= 0 || x < 0 || y < 0 || x >= map.w || y >= map.h) return false;
  const need = iceOf(map)[y * map.w + x];
  return need !== NEVER && frost > need / ICE_STEPS + ICE_HOLDS;
}

/** What a harbour in the ice still lands, fishing through holes, and with a tug that breaks a way. */
export const ICED_MUL = 0.35,
  TUG_MUL = 0.8;
/** The level from which a harbour keeps a tug that breaks the ice. */
export const TUG_LEVEL = 2;
/** The share of a harbour's water, by its jetty and on its way out, that is closed. */
export function harbourIce(
  map: GameMap,
  frost: number,
  s: { def: StationDef; x: number; y: number; rot: number },
): number {
  if (!s.def.jetty || frost <= 0) return 0;
  const water = jettyTiles(s.def, s.x, s.y, s.rot, FAIRWAY);
  return water.filter((t) => icedAt(map, frost, t.x, t.y)).length / Math.max(1, water.length);
}
/** What the ice leaves of a station's output with `closed` of its water shut: 1 with none. */
export const iceMul = (closed: number, level: number) =>
  1 - closed * (1 - (level >= TUG_LEVEL ? TUG_MUL : ICED_MUL));
/** The share of its water from which a harbour is frozen in. */
export const FROZEN_IN = 0.5;
