/**
 * Which kind of bank the steps of each land are: the one table for all of them. Whoever paints a bank, lays
 * its blades or sets plants on it asks here, and a land takes another kind by its line in `BANKS`.
 */
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import type { LandscapeMap } from '../landscapeModel';

export type BankKind =
  /** a lip of turf with blades, a lit crest and a shade at its foot (bank.ts, verdure.ts) */
  | 'lip'
  /** a broad light and a broad shade along a line that wanders, cushions on it (bank.ts) */
  | 'soft'
  /** a slope of turf with a face: shoulder, face and foot */
  | 'lawn'
  /** the same along the line of the hill's own form, where level follows level */
  | 'hill'
  /** a slip face of sand with a crest */
  | 'sand'
  /** a wall of rock in beds (mesaRock.ts) */
  | 'rock';

/** The kind of a step by itself, and of steps that follow each other closely. */
interface Banks {
  alone: BankKind;
  close: BankKind;
}
const all = (kind: BankKind): Banks => ({ alone: kind, close: kind });
const LIP = all('lip');
/** By climate. */
export const BANKS: Readonly<Record<number, Banks>> = {
  // (`hill` is painted as a lip until the hills' own form is there)
  [Biome.Plains]: { alone: 'lawn', close: 'hill' },
  [Biome.Forest]: all('lawn'),
  [Biome.Taiga]: all('soft'),
  [Biome.Swamp]: all('lip'),
  [Biome.Mountain]: all('lip'),
  [Biome.Desert]: all('lip'),
  [Biome.Mesa]: all('rock'),
  [Biome.Beach]: all('lip'),
};
/** Of stony high ground, whatever its climate but the sandy and the red one; none: by the climate there too. */
export const STONY_BANKS: Banks | null = null;
const OWN_STONE: ReadonlySet<number> = new Set([Biome.Desert, Biome.Mesa]);

/** Tiles over which `closeSteps` looks down a slope, to each side, and the levels it has to fall. */
const LOOK = 2,
  FALLS = 1.7;
/** Whether the steps about tile `i` follow each other closely: two or more within about four tiles down the slope. */
export function closeSteps(levels: ArrayLike<number>, w: number, h: number, i: number) {
  const x = i % w,
    y = (i - x) / w,
    at = (a: number, b: number) =>
      levels[Math.max(0, Math.min(h - 1, y + b)) * w + Math.max(0, Math.min(w - 1, x + a))];
  return Math.hypot(at(LOOK, 0) - at(-LOOK, 0), at(0, LOOK) - at(0, -LOOK)) > FALLS;
}

type Land = Pick<LandscapeMap, 'w' | 'h' | 'terrain' | 'biome' | 'climate'>;
/** The kind of bank tile `i` has; `levels` are those of the map's tiles. */
export function bankKindAt(map: Land, i: number, levels?: ArrayLike<number> | null): BankKind {
  const climate = climateAtIndex(map, i),
    t = map.terrain[i],
    stony = (t === Terrain.Rock || t === Terrain.Mountain) && !OWN_STONE.has(climate),
    { alone, close } = (stony && STONY_BANKS) || BANKS[climate] || LIP;
  return alone !== close && levels && closeSteps(levels, map.w, map.h, i) ? close : alone;
}

/** The kinds whose step is a slope with a face, and those whose line wanders in wide waves. */
const SLOPES: ReadonlySet<BankKind> = new Set<BankKind>(['lawn', 'hill']),
  WANDERS: ReadonlySet<BankKind> = new Set<BankKind>(['soft', 'lawn']);
/** The kind of the step between two tiles of kinds `a` and `b`. */
export function stepKind(a: BankKind, b: BankKind): BankKind {
  if (a === b) return a;
  if (SLOPES.has(a) && SLOPES.has(b)) return 'lawn';
  // where a slope meets another land it runs out as a soft bank
  return WANDERS.has(a) || WANDERS.has(b) ? 'soft' : 'lip';
}

/** How much of the ground at map point (x, y) has banks of `kind`, by the four tiles round it. */
export function bankShare(
  map: Land,
  kind: BankKind,
  x: number,
  y: number,
  levels?: ArrayLike<number> | null,
) {
  const x0 = Math.max(0, Math.min(map.w - 2, Math.floor(x))),
    y0 = Math.max(0, Math.min(map.h - 2, Math.floor(y))),
    k = y0 * map.w + x0,
    is = (i: number) => (bankKindAt(map, i, levels) === kind ? 1 : 0),
    a = is(k),
    b = is(k + 1),
    c = is(k + map.w),
    d = is(k + map.w + 1);
  if (a === b && b === c && c === d) return a;
  const u = Math.max(0, Math.min(1, x - x0)),
    v = Math.max(0, Math.min(1, y - y0));
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
