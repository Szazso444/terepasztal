import { TILE_H, TILE_W } from '../engine/iso';
import { hash2 } from '../engine/rng';
import { Biome, isArid, Terrain } from '../world/tiles';
import type { GroundSpecies } from '../art/wildlife';

/**
 * Where wild animals live, when they take fright and how birds fly: the parts of the wildlife that
 * need no sprites. Homes come from the world seed and the ground alone, in world tiles, so the same
 * world has the same animals and a map that grows moves none of them.
 */

/** A home is looked for once in every square of this many tiles. */
export const HOME_CELL = 15;
/** The share of squares that try for a group. */
const HOME_SHARE = 0.62;

export type GroupKind =
  | 'reindeer'
  | 'elk'
  | 'bear'
  | 'deer'
  | 'boar'
  | 'fox'
  | 'hare'
  | 'chamois'
  | 'heron'
  | 'stork'
  | 'frogs'
  | 'ducks';
/** The animals of the cold country, painted in one stance with four steps (tools/land-sprites.mjs). */
export type Painted = 'elk' | 'reindeer' | 'bear';
export type Member = Painted | GroundSpecies | 'heron' | 'stork' | 'frog' | 'drake' | 'duck';

/**
 * The animals painted in one stance (tools/land-sprites.mjs forest, taiga), looking left; null for one that is
 * in the picture of its mother. Without the picture they are drawn as the others are.
 */
export const PAINTED: Readonly<Partial<Record<Member, string | null>>> = {
  elk: 'land_taiga/elk',
  // two of them to a picture, once in a herd: the others stand alone (`ALONE`)
  reindeer: 'land_taiga/reindeer',
  bear: 'land_taiga/bear',
  stag: 'land_forest/stag',
  hind: 'land_forest/doe',
  fawn: null,
  boar: 'land_forest/boars',
  piglet: null,
};

/** The picture of every one but the first, and how much their sizes differ. */
export const ALONE: Readonly<Partial<Record<Member, string>>> = {
  reindeer: 'land_taiga/reindeer_one',
};

/** The generated ground, in the map's own tiles. */
export interface Land {
  w: number;
  h: number;
  seed: number;
  originX: number;
  originY: number;
  terrain: Uint8Array;
  biome?: Uint8Array;
}

/** Terrain at a tile of the map, -1 off it. */
export function groundAt(land: Land, x: number, y: number) {
  return x < 0 || y < 0 || x >= land.w || y >= land.h ? -1 : land.terrain[y * land.w + x];
}
export function biomeOf(land: Land, x: number, y: number) {
  return x < 0 || y < 0 || x >= land.w || y >= land.h || !land.biome
    ? Biome.Plains
    : land.biome[y * land.w + x];
}

/** How many levels the ground may rise or fall in a tile where they stand: past it, it is rock face. */
export const WALK_SLOPE = 1.4;

/** Whether a member of a group may walk (a duck: swim) on tile (x, y), by the ground alone. */
export function walkable(land: Land, kind: GroupKind, x: number, y: number) {
  const t = groundAt(land, x, y);
  if (kind === 'ducks') return t === Terrain.Water;
  if (t === Terrain.Grass || t === Terrain.Forest || t === Terrain.Sand || t === Terrain.Hill)
    return true;
  return kind === 'chamois' && t === Terrain.Rock;
}

function near(land: Land, x: number, y: number, r: number, terrain: number) {
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) if (groundAt(land, x + dx, y + dy) === terrain) return true;
  return false;
}

/** Who lives in the cold country, in its woods and on its open ground. */
const COLD: Readonly<Record<'wood' | 'open', GroupKind[]>> = {
  wood: ['elk', 'elk', 'bear'],
  open: ['reindeer', 'reindeer', 'reindeer', 'elk', 'elk', 'bear', 'fox', 'hare'],
};
/** Who could live on tile (x, y); an entry that appears twice is twice as likely. */
export function habitatsAt(land: Land, x: number, y: number): GroupKind[] {
  const t = groundAt(land, x, y),
    b = biomeOf(land, x, y);
  if (t < 0 || isArid(b)) return [];
  if (t === Terrain.Water)
    return (b === Biome.Lake || b === Biome.Swamp) &&
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].every(([dx, dy]) => groundAt(land, x + dx, y + dy) === Terrain.Water)
      ? ['ducks']
      : [];
  if (b === Biome.Taiga && t !== Terrain.Rock) return COLD[t === Terrain.Forest ? 'wood' : 'open'];
  if (t === Terrain.Hill || t === Terrain.Rock)
    return near(land, x, y, 3, Terrain.Rock) || b === Biome.Mountain ? ['chamois'] : ['fox'];
  if (t === Terrain.Forest)
    return near(land, x, y, 1, Terrain.Grass) ? ['boar', 'boar', 'deer'] : [];
  if (t !== Terrain.Grass) return [];
  if (b === Biome.Swamp) return ['frogs', 'frogs', 'heron', 'stork'];
  // a forest country is the game's own: deer and boar out on its open ground too
  if (b === Biome.Forest)
    return near(land, x, y, 4, Terrain.Forest)
      ? ['deer', 'deer', 'deer', 'boar', 'boar', 'fox']
      : ['deer', 'boar', 'hare'];
  const out: GroupKind[] = [];
  if (near(land, x, y, 2, Terrain.Water)) out.push('heron', 'stork', 'stork');
  if (near(land, x, y, 3, Terrain.Forest)) out.push('deer', 'deer', 'deer', 'deer', 'fox', 'hare');
  else out.push('hare', 'hare', 'fox', 'deer', 'stork');
  return out;
}

export interface Home {
  kind: GroupKind;
  /** the tile, in world tiles */
  x: number;
  y: number;
  /** what the group is made from */
  seed: number;
}

/**
 * The home in square (cx, cy) of world tiles, or null. The candidates are a fixed list; the first
 * one with something that could live there wins, and one whose surroundings are not yet on the map
 * ends the search, so land bought later cannot move a home that was already there.
 */
export function homeOf(land: Land, cx: number, cy: number): Home | null {
  const seed = land.seed | 0;
  if (hash2(cx, cy, seed ^ 0x5117) > HOME_SHARE) return null;
  for (let i = 0; i < 8; i++) {
    const wx = cx * HOME_CELL + Math.floor(hash2(cx, cy, seed + 31 + i * 7) * HOME_CELL),
      wy = cy * HOME_CELL + Math.floor(hash2(cx, cy, seed + 577 + i * 11) * HOME_CELL),
      x = wx - land.originX,
      y = wy - land.originY;
    if (x < 3 || y < 3 || x >= land.w - 3 || y >= land.h - 3) return null;
    const kinds = habitatsAt(land, x, y);
    if (!kinds.length) continue;
    const kind = kinds[Math.floor(hash2(wx, wy, seed + 9) * kinds.length)];
    return { kind, x: wx, y: wy, seed: Math.floor(hash2(wx, wy, seed + 13) * 1e9) };
  }
  return null;
}

/** The animals of a group. */
export function membersOf(kind: GroupKind, seed: number): Member[] {
  const roll = (i: number, n: number) => Math.floor(hash2(seed, i, 71) * n),
    many = (who: Member, n: number) => Array.from({ length: n }, () => who);
  switch (kind) {
    case 'reindeer':
      return many('reindeer', 3 + roll(1, 2));
    case 'elk':
      return many('elk', 1 + roll(1, 2));
    case 'bear':
      return ['bear'];
    case 'deer':
      return [
        ...many('stag', roll(1, 4) ? 1 : 0),
        ...many('hind', 2 + roll(2, 2)),
        ...many('fawn', roll(3, 3)),
      ];
    case 'boar':
      return [...many('boar', 1 + roll(1, 2)), ...many('piglet', 1 + roll(2, 3))];
    case 'fox':
      return ['fox'];
    case 'hare':
      return many('hare', 1 + roll(1, 2));
    case 'chamois':
      return many('chamois', 3 + roll(1, 3));
    case 'heron':
      return ['heron'];
    case 'stork':
      return many('stork', 1 + roll(1, 2));
    case 'frogs':
      return many('frog', 3 + roll(1, 2));
    case 'ducks':
      return Array.from({ length: 3 + roll(1, 3) }, (_, i): Member => (i % 2 ? 'duck' : 'drake'));
  }
}

/** An animal's length on screen, world px. */
export const BODY_PX: Record<Member, number> = {
  elk: 27,
  reindeer: 32,
  bear: 23,
  stag: 22,
  hind: 20,
  fawn: 13,
  boar: 19,
  piglet: 11,
  fox: 17,
  hare: 10,
  chamois: 17,
  heron: 12,
  stork: 12,
  frog: 6,
  drake: 12,
  duck: 12,
};

/**
 * Whether `a` with its feet at tile point (ax, ay) and `b` at (bx, by) stand clear of each other:
 * a body length, the mean of the two, between their feet on screen.
 */
export function apart(a: Member, ax: number, ay: number, b: Member, bx: number, by: number) {
  const dx = ax - bx,
    dy = ay - by;
  return (
    Math.hypot((dx - dy) * (TILE_W / 2), (dx + dy) * (TILE_H / 2)) >= (BODY_PX[a] + BODY_PX[b]) / 2
  );
}

/** A train this near (tiles) sends a group off. */
export const FRIGHT_RADIUS = 4.5;

/**
 * What a group is doing: at its food, head up, running for cover, out of sight, or walking back.
 */
export type Mood = 'graze' | 'alert' | 'flee' | 'hidden' | 'return';

export interface Facts {
  /** seconds in this mood */
  time: number;
  /** something is near or has just been built */
  threatened: boolean;
  /** every member is where it was going */
  arrived: boolean;
  /** seconds since anything last threatened */
  calm: number;
  /** how long this group stays wary */
  patience: number;
}

/** The mood that follows `mood`. */
export function nextMood(mood: Mood, f: Facts): Mood {
  switch (mood) {
    case 'graze':
      return f.threatened ? 'alert' : 'graze';
    case 'alert':
      return f.time < 0.8 ? 'alert' : f.threatened || f.calm < 1.5 ? 'flee' : 'graze';
    case 'flee':
      return f.arrived ? 'hidden' : 'flee';
    case 'hidden':
      return !f.threatened && f.calm >= f.patience ? 'return' : 'hidden';
    case 'return':
      return f.threatened ? 'flee' : f.arrived ? 'graze' : 'return';
  }
}

/** The ground plane is seen at this slant: a step toward the viewer is this much of one across. */
export const SLANT = 0.55;

/** The drawn heading (0 up .. 4 right .. 8 down) and whether to mirror, for a screen velocity. */
export function headingOf(vx: number, vy: number): { h: number; mirror: boolean } {
  return { h: headingIndex(vx, vy), mirror: vx < 0 };
}
export function headingIndex(vx: number, vy: number) {
  const a = Math.atan2(vy / SLANT, Math.abs(vx));
  return Math.round((a + Math.PI / 2) / (Math.PI / 8));
}

/** A place in a V: how far behind the leader and how far out to the side, in ranks. */
export interface Place {
  back: number;
  side: number;
}

/**
 * The places of a V of `n` birds with `left` of them in the left arm: place 0 leads, 1 to `left`
 * run down the left arm, the rest down the right.
 */
export function vPlaces(n: number, left: number): Place[] {
  return Array.from({ length: n }, (_, i) => {
    if (!i) return { back: 0, side: 0 };
    const onLeft = i <= left,
      rank = onLeft ? i : i - left;
    return { back: rank, side: onLeft ? -rank : rank };
  });
}

/** The birds that cross the country, and how: in a V, alone or as two, or as a loose cloud. */
export interface Passage {
  species: 'goose' | 'crane' | 'heron' | 'duck';
  way: 'v' | 'few' | 'cloud';
  /** in a V, how many fly on the leader's left */
  left: number;
  places: Place[];
}
/** The fewest and the most birds in a V. */
export const MIN_V = 5,
  MAX_V = 7;
/** Who sets out next, from `roll` (its draws, 0 to 1). The two arms of a V are never alike. */
export function passageOf(roll: (i: number) => number): Passage {
  const r = roll(0);
  if (r < 0.62) {
    const n = MIN_V + Math.floor(roll(1) * (MAX_V - MIN_V + 1)),
      short = 1 + Math.floor(roll(2) * Math.floor((n - 2) / 2)),
      left = roll(3) < 0.5 ? short : n - 1 - short,
      // somewhere along the longer arm one has fallen back
      gap = 2 + Math.floor(roll(4) * 2),
      longer = left > short ? -1 : 1;
    return {
      ...{ species: r < 0.42 ? 'goose' : 'crane', way: 'v', left },
      places: vPlaces(n, left).map((p) =>
        Math.sign(p.side) === longer && p.back >= gap
          ? { back: p.back + 0.8, side: p.side + longer * 0.6 }
          : p,
      ),
    };
  }
  if (r < 0.82) {
    const places = [{ back: 0, side: 0 }];
    if (roll(1) < 0.5) places.push({ back: 1.3 + roll(2), side: roll(3) < 0.5 ? -1.4 : 1.4 });
    return { species: 'heron', way: 'few', left: 0, places };
  }
  // a cloud: each at a place of its own, none on another
  const places: Place[] = [];
  for (let i = 0; i < 60 && places.length < 6 + Math.floor(roll(1) * 4); i++) {
    const p = { back: roll(10 + i * 2) * 4.6, side: (roll(11 + i * 2) - 0.5) * 4.4 };
    if (places.every((q) => Math.hypot(q.back - p.back, q.side - p.side) > 0.85)) places.push(p);
  }
  return { species: 'duck', way: 'cloud', left: 0, places };
}

/**
 * The leader falls back: the birds of one arm each move up a place and the old leader takes the
 * last one. `order[i]` is the bird in place i; it is changed in place.
 */
export function changeLeader(order: number[], left: number, takeLeft: boolean) {
  const from = takeLeft ? 1 : left + 1,
    to = takeLeft ? left : order.length - 1;
  if (from > to) return;
  const old = order[0];
  order[0] = order[from];
  for (let i = from; i < to; i++) order[i] = order[i + 1];
  order[to] = old;
}

/** How hard the wind leans a flock's course. */
export const WIND_LEAN = 0.9;

/** A flock's course on the screen (unit vector): its own heading, leaned with the wind. */
export function courseOf(
  angle: number,
  wind: { dir: { x: number; y: number }; strength: number },
  out: { x: number; y: number },
) {
  const x = Math.cos(angle) + wind.dir.x * wind.strength * WIND_LEAN,
    y = Math.sin(angle) * SLANT + wind.dir.y * wind.strength * WIND_LEAN * SLANT,
    m = Math.hypot(x, y) || 1;
  out.x = x / m;
  out.y = y / m;
  return out;
}
