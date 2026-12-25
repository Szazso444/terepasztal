/**
 * What stands and lies on islands and on beaches. An island is a small place: stones that go down
 * into the water on its weather side, groups of palms and shrubs on its green, dune grass where the
 * sand begins, wrack and shells at the reach of the tide, and one spot where people have been: a
 * fisherman's hut, a boat pulled up, a fire, an old wreck. A beach of the mainland has the same
 * without the palms, and its spots lie further apart.
 *
 * Decided from the world seed, the position and the terrain alone, so nothing moves when the map
 * grows; read off the painter's own shore line and green (water/shore.ts). Picture only, and it
 * gives way: a tile that is built on, paved or laid with track or a road takes nothing. The pictures
 * are in the atlas group `isle` (tools/isle-sprites.mjs); riverBankView.ts draws them.
 */
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Biome, climateAtIndex, Terrain, type GameMap } from '../world/tiles';
import type { BankContext, BankPiece } from './riverBank';
import { onWall } from './scatter';
import { SUNKEN } from './seaRocks';
import { surfaceNoise } from './terrainMaterials';
import { shoreOf, type Shore } from './water/shore';

export interface IslePiece extends BankPiece {
  /** it lies flat: drawn on the ground, under all that stands */
  flat?: boolean;
  /** drawn the other way round; only for a piece whose light does not show it */
  flip?: boolean;
  /** the shadow alone, of a palm the map itself has here */
  shadow?: boolean;
  /** tiles that must be clear besides its own, by their number on the map: a wire over them */
  needs?: readonly number[];
}

/** Half the footing of a piece in tiles, for its distance from others. */
const ROOM: Readonly<Record<string, number>> = {
  'isle/hut': 0.42,
  'isle/shelter': 0.38,
  'isle/wreck': 0.34,
  'isle/boat': 0.27,
  'isle/boat_over': 0.26,
  'isle/nets': 0.2,
  'isle/fire': 0.24,
  'isle/pots': 0.2,
  'isle/signpost': 0.1,
  'isle/trunk': 0.2,
  'isle/palm_grove': 0.24,
  'isle/banana': 0.18,
  'isle/thicket': 0.19,
  'isle/bougainvillea': 0.18,
  'isle/dunegrass_wide': 0.18,
  'isle/morning_glory': 0.18,
  'isle/reef_x': 0.34,
  'isle/reef_y': 0.34,
  'isle/shelf': 0.34,
  'isle/crag': 0.32,
  'isle/mossy': 0.3,
  'isle/skerry': 0.3,
  'isle/boulders': 0.26,
};
const roomOf = (id: string) => ROOM[id] ?? 0.13;

/** What lies flat on the ground. */
const FLAT: ReadonlySet<string> = new Set([
  'isle/seaweed',
  'isle/shells',
  'isle/pebbles',
  'isle/sticks',
  'isle/coconuts',
  'isle/morning_glory',
]);
/** What may be drawn the other way round. */
const TURNS: ReadonlySet<string> = new Set([
  ...FLAT,
  'isle/dunegrass_wide',
  'isle/dunegrass_tuft',
  'isle/thicket',
  'isle/seagrape',
  'isle/hibiscus',
  'isle/bougainvillea',
  'isle/sunflowers',
  'isle/crab',
  'isle/terns',
  'isle/skerry',
]);
/** What comes in sizes: plants and stones; what people made has one. */
const SIZED =
  /palm|almond|banana|thicket|grape|hibiscus|bougain|dunegrass|reef|crag|shelf|boulders|leaning|skerry|twins|mossy/;
/** What stands out from far off: drawn in the far view too (riverBankView.ts). */
export const FAR_ISLE =
  /^isle\/(palm|almond|banana|hut|shelter|wreck|reef|crag|shelf|boulders|leaning|skerry|twins|mossy)/;
/** The stones a wave breaks on with a burst of spray, and how high (as SPRAYED, seaRocks.ts). */
export const ISLE_SPRAYED: Readonly<Record<string, number>> = {
  'isle/crag': 1,
  'isle/reef_x': 0.9,
  'isle/reef_y': 0.9,
  'isle/leaning': 0.75,
  'isle/boulders': 0.7,
  'isle/shelf': 0.6,
};
/** Low plants and finds: behind rails they lie on the ground (riverBankView.ts). */
export const LOW_ISLE: ReadonlySet<string> = new Set([
  ...[...TURNS].filter((id) => id !== 'isle/skerry'),
  'isle/trunk',
  'banks/dunegrass',
  'banks/seakale',
  'banks/driftwood',
  'banks/rocks_weed',
  'banks/fern',
  'banks/rock_s',
  'banks/pebbles',
]);

type Odds = readonly (readonly [string, number])[];
/** On an island's green. */
const GREEN: Odds = [
    ['isle/thicket', 5],
    ['isle/seagrape', 3],
    ['isle/hibiscus', 3],
    ['isle/bougainvillea', 1.6],
    ['isle/dunegrass_tuft', 3],
    ['banks/fern', 2.4],
    ['isle/palm_young', 1.6],
    ['isle/banana', 1.2],
    ['isle/sunflowers', 1],
    ['isle/mossy', 0.7],
    ['banks/boulder_moss', 1],
  ],
  /** where its sand turns green, and on its dry sand */
  VERGE: Odds = [
    ['isle/dunegrass_wide', 3],
    ['isle/dunegrass_tuft', 4],
    ['isle/morning_glory', 2.2],
    ['isle/sunflowers', 1.6],
    ['isle/seagrape', 1],
    ['isle/coconuts', 1],
    ['isle/shells', 1],
    ['isle/sticks', 1],
  ],
  /** along the reach of the tide */
  STRAND: Odds = [
    ['isle/seaweed', 3],
    ['isle/shells', 3],
    ['isle/pebbles', 2.6],
    ['isle/sticks', 1.6],
    ['isle/coconuts', 1],
    ['isle/trunk', 0.8],
    ['isle/crab', 0.8],
    ['isle/terns', 0.8],
  ],
  /** the same two on the mainland's beaches */
  BEACH_VERGE: Odds = [
    ['isle/dunegrass_wide', 4],
    ['isle/dunegrass_tuft', 5],
    ['banks/dunegrass', 3],
    ['banks/seakale', 1],
    ['isle/sticks', 1],
    ['isle/shells', 0.6],
  ],
  BEACH_STRAND: Odds = [
    ['isle/seaweed', 3],
    ['isle/shells', 2],
    ['isle/pebbles', 3],
    ['isle/sticks', 1.4],
    ['isle/trunk', 0.8],
    ['banks/driftwood', 0.8],
    ['banks/rocks_weed', 1],
    ['isle/terns', 0.7],
    ['isle/crab', 0.3],
  ];
/** The share of the points of a tile (SIDE x SIDE) that take something, by what grows there. */
const IN_GREEN = 0.4,
  ON_VERGE = 0.26,
  ON_STRAND = 0.17,
  BEACH_VERGE_SHARE = 0.4,
  BEACH_STRAND_SHARE = 0.1,
  SIDE = 4;

/** The stones on the weather side: large groups, then what stands alone. */
const REEFS = ['reef', 'reef', 'shelf', 'boulders', 'crag', 'leaning', 'mossy'] as const,
  STONES = ['isle/twins', 'isle/leaning', 'isle/skerry', 'isle/boulders'] as const;
/** The score (the weather, and clumps with gaps between them) from which either stands. */
const REEF = 0.5,
  STONE = 0.3;

/** Tiles between two spots where people have been, on islands and on the mainland's beaches. */
const SPOT_REACH = 4,
  BEACH_SPOT_REACH = 6;
/** Tiles off the water a boat is pulled up. */
const LANDED = 0.3;

const N8 = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const));

/** One of `odds` by its share, for a draw 0..1. */
function draw(odds: Odds, r: number) {
  let all = 0;
  for (const [, w] of odds) all += w;
  r *= all;
  for (const [id, w] of odds) {
    if (r < w) return id;
    r -= w;
  }
  return odds[0][0];
}

const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
/** 1 for an island's open land, 2 for a beach of the mainland, 0 for any other tile. */
function coastAt(map: GameMap, x: number, y: number): 0 | 1 | 2 {
  if (!inside(map, x, y)) return 0;
  const i = y * map.w + x,
    t = map.terrain[i] as Terrain;
  if (t !== Terrain.Sand && t !== Terrain.Grass) return 0;
  if (climateAtIndex(map, i) === Biome.Ocean) return 1;
  return t === Terrain.Sand && map.biome[i] === Biome.Beach ? 2 : 0;
}
/** Whether tile (x, y) is an island's own: its stones are placed here, not by riverBank.ts. */
export const onIsle = (map: GameMap, x: number, y: number) => coastAt(map, x, y) === 1;

/** Toward the sea from (x, y): against the climb of the distance to it. */
function seaward(shore: Shore, x: number, y: number) {
  const d = 0.35,
    at = (a: number, b: number) => shore.inlandAt(a, b) - shore.line(a, b) * 0.7,
    gx = at(x - d, y) - at(x + d, y),
    gy = at(x, y - d) - at(x, y + d),
    l = Math.hypot(gx, gy);
  return l > 1e-4 ? { x: gx / l, y: gy / l } : { x: 0.7, y: 0.7 };
}
/** The way the weather comes from: one for the whole world, from the half the camera looks at. */
function weatherOf(map: GameMap) {
  const a = Math.PI / 4 + (hash2(17, 5, map.seed + 2401) - 0.5) * 2.4;
  return { x: Math.cos(a), y: Math.sin(a) };
}

/** Does tile (x, y) have the spot of its surroundings: the first of all within `reach` tiles? */
function hasSpot(map: GameMap, shore: Shore, x: number, y: number, coast: 1 | 2) {
  const reach = coast === 1 ? SPOT_REACH : BEACH_SPOT_REACH,
    // the inside of an island before its rim
    rank = (tx: number, ty: number) =>
      Math.min(2, shore.inland[ty * map.w + tx]) * (coast === 1 ? 0.5 : 0) +
      hash2(tx + map.originX, ty + map.originY, map.seed + 2411),
    mine = rank(x, y);
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      // past the map's edge nothing is known yet: a spot there would move this one later
      if (!inside(map, x + dx, y + dy)) return false;
      if ((dx || dy) && coastAt(map, x + dx, y + dy) === coast && rank(x + dx, y + dy) > mine)
        return false;
    }
  return true;
}

/** The pieces of the spot at tile (x, y), wherever round it they stand. */
function spotAt(map: GameMap, shore: Shore, x: number, y: number, coast: 1 | 2): IslePiece[] {
  const roll = (k: number) =>
      hash2((x + map.originX) * 3 + k, (y + map.originY) * 3 - k, map.seed + 2417 + k),
    out: IslePiece[] = [],
    put = (id: string, px: number, py: number, least = 0.24) => {
      if (-shore.line(px, py) < least) return false;
      if (out.some((o) => Math.hypot(o.x - px, o.y - py) < roomOf(o.id) + roomOf(id))) return false;
      out.push({ id, x: px, y: py, foam: false });
      return true;
    };
  // the nearest landing, one the camera looks at if it can be
  let best = Infinity,
    to = { x: 0.7, y: 0.7, u: 0.6 };
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2,
      dx = Math.cos(a),
      dy = Math.sin(a);
    for (let u = 0; u < 3; u += 0.1)
      if (-shore.line(x + dx * u, y + dy * u) < LANDED) {
        const cost = u - 0.45 * (dx + dy);
        if (cost < best) {
          best = cost;
          to = { x: dx, y: dy, u: Math.max(0, u - 0.05) };
        }
        break;
      }
  }
  const side = roll(1) < 0.5 ? 1 : -1,
    // along the shore from the spot, and toward it
    at = (along: number, out0: number) =>
      [x - to.y * along * side + to.x * out0, y + to.x * along * side + to.y * out0] as const,
    room = shore.inland[y * map.w + x] >= (coast === 1 ? 1.9 : 1.4),
    kind = roll(2),
    boat = roll(3) < 0.6 ? 'isle/boat' : 'isle/boat_over';
  if (room && kind < (coast === 1 ? 0.62 : 0.3)) {
    put('isle/hut', ...at(0, -0.1));
    put(boat, ...at(0.35, to.u));
    put('isle/nets', ...at(0.72, 0.1));
    put('isle/pots', ...at(-0.62, 0.12));
    put('isle/fire', ...at(-0.55, 0.62));
    put('isle/signpost', ...at(-0.2, Math.max(0.5, to.u - 0.1)));
  } else if (room && kind < (coast === 1 ? 0.85 : 0.35)) {
    put('isle/shelter', ...at(0, 0));
    put(boat, ...at(-0.4, to.u));
    put('isle/fire', ...at(0.62, 0.2));
    put('isle/signpost', ...at(0.4, 0.55));
  } else if (kind < 0.6) {
    put('isle/boat', ...at(0, to.u));
    put('isle/fire', ...at(0.55, to.u - 0.35));
    put('isle/pots', ...at(-0.5, to.u - 0.3));
  } else if (kind < (coast === 1 ? 0.88 : 0.95)) {
    put('isle/boat_over', ...at(0, to.u - 0.05));
    put('isle/nets', ...at(0.52, to.u - 0.2));
    put('isle/pots', ...at(-0.45, to.u - 0.15));
  } else {
    put('isle/wreck', ...at(0, to.u + 0.12), 0.08);
    put('isle/signpost', ...at(0.5, to.u - 0.4));
    put('isle/trunk', ...at(-0.6, to.u - 0.1));
  }
  return out;
}

/** The spots' pieces by map; the terrain plane is the key, as it is for the shores. */
const spots = new WeakMap<Shore, Map<number, IslePiece[]>>();
/** The pieces of every spot that may reach tile (x, y). */
function spotsNear(map: GameMap, shore: Shore, x: number, y: number) {
  let known = spots.get(shore);
  if (!known) spots.set(shore, (known = new Map()));
  const out: IslePiece[] = [];
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const tx = x + dx,
        ty = y + dy,
        coast = coastAt(map, tx, ty);
      if (!coast) continue;
      const k = ty * map.w + tx;
      let list = known.get(k);
      if (!list) {
        list = hasSpot(map, shore, tx, ty, coast) ? spotAt(map, shore, tx, ty, coast) : [];
        known.set(k, list);
      }
      out.push(...list);
    }
  return out;
}

/** Whether a stone or plant of the bank (riverBank.ts) leaves the spots on the beach free. */
export function clearOfSpots(map: GameMap, p: { x: number; y: number }, room = 0.2) {
  return spotsNear(map, shoreOf(map), Math.round(p.x), Math.round(p.y)).every(
    (o) => Math.hypot(o.x - p.x, o.y - p.y) >= roomOf(o.id) + room,
  );
}

/** How far from a spot's pieces a rock of the sea keeps: a boat has to come in. */
const SEA_ROOM = 0.7;
/** Tiles round an island in which the sea has no rocks but the island's. */
const OWN_ROCKS = 2;
/** Whether a rock of the sea (seaRocks.ts) would stand by an island or a spot, which have their own. */
export function hasOwnRocks(map: GameMap, p: BankPiece) {
  if (!p.foam && !SUNKEN.has(p.id)) return false;
  const x = Math.round(p.x),
    y = Math.round(p.y);
  for (let dy = -OWN_ROCKS; dy <= OWN_ROCKS; dy++)
    for (let dx = -OWN_ROCKS; dx <= OWN_ROCKS; dx++) if (onIsle(map, x + dx, y + dy)) return true;
  return !clearOfSpots(map, p, SEA_ROOM);
}

/** The palm drawn for one the map has at (x, y): it leans out over the water it stands by. */
export function palmAt(map: GameMap, x: number, y: number) {
  const shore = shoreOf(map),
    r = hash2(
      Math.round((x + map.originX) * 16),
      Math.round((y + map.originY) * 16),
      map.seed + 2423,
    );
  if (shore.inlandAt(x, y) > 0.95)
    return r < 0.5 ? 'palm_tall' : r < 0.75 ? 'palm_left' : 'palm_right';
  const to = seaward(shore, x, y),
    across = to.x - to.y;
  if (Math.abs(across) < 0.35) return r < 0.5 ? 'palm_tall' : r < 0.75 ? 'palm_left' : 'palm_right';
  if (across > 0) return 'palm_right';
  return r < 0.4 ? 'palm_low' : 'palm_left';
}

/** The pieces on tile (x, y), those of the water beside an island too. */
export function isleFor(map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] {
  if (!inside(map, x, y)) return [];
  const i = y * map.w + x,
    coast = coastAt(map, x, y),
    water = map.terrain[i] === Terrain.Water;
  if (!coast && !(water && N8.some(([dx, dy]) => onIsle(map, x + dx, y + dy)))) return [];
  if (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y) || onWall(map, x, y)) return [];
  const shore = shoreOf(map),
    out: IslePiece[] = [],
    wx = x + map.originX,
    wy = y + map.originY,
    roll = (k: number) => hash2(wx * 7 + k, wy * 7 - k * 3, map.seed + 2437 + k),
    /** the ground under the whole footing is free, and as high as here */
    free = (px: number, py: number, r: number) =>
      [-r, r].every((a) =>
        [-r, r].every((b) => {
          const tx = Math.round(px + a),
            ty = Math.round(py + b);
          return (
            inside(map, tx, ty) &&
            !ctx.occupied(tx, ty) &&
            !ctx.paved(tx, ty) &&
            !ctx.deck(tx, ty) &&
            levelAt(map, tx, ty) === levelAt(map, x, y)
          );
        }),
      ),
    mine = (px: number, py: number) => Math.round(px) === x && Math.round(py) === y;

  // the spot where people have been comes first; the rest keeps clear of it
  const near = spotsNear(map, shore, x, y);
  for (const p of near)
    if (mine(p.x, p.y) && free(p.x, p.y, Math.min(0.3, roomOf(p.id)))) out.push(p);
  const taken: IslePiece[] = [...near];
  for (const p of map.props.get(i) ?? [])
    if (p.kind === 'palm') {
      const at = { x: x + p.ox, y: y + p.oy };
      out.push({ id: `isle/${palmAt(map, at.x, at.y)}`, ...at, foam: false, shadow: true });
      taken.push(out[out.length - 1]);
    }
  const clear = (id: string, px: number, py: number, tight = 1) =>
    taken.every((o) => Math.hypot(o.x - px, o.y - py) >= (roomOf(o.id) + roomOf(id)) * tight) &&
    // nothing that stands hides what is behind it: a hut or a boat from further off than a fire
    (FLAT.has(id) ||
      near.every((o) => {
        const dx = px - o.x,
          dy = py - o.y,
          far = /hut|shelter/.test(o.id) || (/boat|wreck/.test(o.id) && !LOW_ISLE.has(id));
        return !(
          dx + dy > 0 &&
          dx + dy < (far ? 1.35 : 1) &&
          Math.abs(dx - dy) < (far ? 0.72 : 0.5)
        );
      }));
  const add = (id: string, px: number, py: number, foam: boolean, r: number, tight = 1) => {
    if (!mine(px, py) || !clear(id, px, py, tight) || !free(px, py, Math.min(0.24, roomOf(id))))
      return false;
    const piece: IslePiece = { id, x: px, y: py, foam };
    if (FLAT.has(id)) piece.flat = true;
    if (TURNS.has(id) && r < 0.5) piece.flip = true;
    if (SIZED.test(id)) piece.scale = 0.78 + 0.36 * ((r * 7.3) % 1);
    out.push(piece);
    taken.push(piece);
    return true;
  };

  if (coast !== 2) stones(map, shore, x, y, roll, add);
  if (!coast) return out;

  // one palm or group of them to a tile, in stands with open ground between
  const stand = surfaceNoise(wx * 0.55, wy * 0.55, map.seed + 2441);
  if (coast === 1 && !map.props.get(i)?.length && roll(1) < 0.2 + (stand - 0.4) * 2.2)
    for (let k = 0; k < 4; k++) {
      const px = x + (roll(10 + k) - 0.5) * 0.8,
        py = y + (roll(20 + k) - 0.5) * 0.8;
      if (-shore.line(px, py) < 0.26) continue;
      const v = roll(30),
        deep = shore.green(px, py) > 0.8 && shore.inlandAt(px, py) > 0.7,
        id = !deep
          ? palmAt(map, px, py)
          : v < 0.34
            ? 'palm_grove'
            : v < 0.6
              ? 'palm_pair'
              : v < 0.78
                ? 'almond'
                : palmAt(map, px, py);
      if (add(`isle/${id}`, px, py, false, 1)) break;
    }

  // the small things, point by point over the tile; a beach's grass in patches with bare sand between
  const patch = Math.max(
    0,
    Math.min(1, (surfaceNoise(wx * 0.7 + 9.1, wy * 0.7, map.seed + 2467) - 0.42) * 6),
  );
  for (let b = 0; b < SIDE; b++)
    for (let a = 0; a < SIDE; a++) {
      const k = 40 + (b * SIDE + a) * 5,
        px = x - 0.5 + (a + 0.5 + (roll(k) - 0.5) * 0.9) / SIDE,
        py = y - 0.5 + (b + 0.5 + (roll(k + 1) - 0.5) * 0.9) / SIDE,
        off = -shore.line(px, py);
      if (off < 0.13 || (coast === 2 && shore.beach(px, py) < 0.4)) continue;
      const r = roll(k + 2),
        green = coast === 1 ? Math.max(shore.green(px, py), 1 - shore.beach(px, py)) : 0,
        // like stands by like: the draw wanders slowly over the ground
        like =
          (surfaceNoise(wx * 0.9 + a * 0.2, wy * 0.9 + b * 0.2, map.seed + 2447) * 1.7 +
            roll(k + 3) * 0.55) %
          1;
      if (green > 0.6) {
        if (r < IN_GREEN) add(draw(GREEN, like), px, py, false, roll(k + 4), 0.85);
      } else if (off > 0.36) {
        if (r < (coast === 1 ? ON_VERGE : 0.03 + BEACH_VERGE_SHARE * patch))
          add(draw(coast === 1 ? VERGE : BEACH_VERGE, like), px, py, false, roll(k + 4), 0.75);
      } else if (r < (coast === 1 ? ON_STRAND : BEACH_STRAND_SHARE)) {
        const id = draw(coast === 1 ? STRAND : BEACH_STRAND, roll(k + 3));
        // a trunk's length stays on the sand
        if (id !== 'isle/trunk' || off > 0.24) add(id, px, py, false, roll(k + 4));
      }
    }
  return out;
}

/** The stones of an island's shore on tile (x, y): groups on the weather side, some out in the water. */
function stones(
  map: GameMap,
  shore: Shore,
  x: number,
  y: number,
  roll: (k: number) => number,
  add: (id: string, x: number, y: number, foam: boolean, r: number) => boolean,
) {
  const weather = weatherOf(map),
    /** wet right in front of the point, where its foot shows under the water */
    wet = (px: number, py: number) =>
      shore.line(px + 0.16, py + 0.16) > 0.02 && shore.line(px + 0.3, py + 0.3) > 0.06;
  // now a pile of them, now one, now a gap: not a wall along the shore
  const most = [0, 0, 1, 1, 2][Math.floor(roll(199) * 5)];
  let placed = 0;
  for (let n = 0; n < 12 && placed < most; n++) {
    const px = x + (roll(200 + n * 3) - 0.5) * 0.96,
      py = y + (roll(201 + n * 3) - 0.5) * 0.96,
      line = shore.line(px, py);
    if (line < -0.12 || line > 0.62) continue;
    const to = seaward(shore, px, py),
      clump = surfaceNoise((px + map.originX) * 0.62, (py + map.originY) * 0.62, map.seed + 2459),
      score = 0.42 * (to.x * weather.x + to.y * weather.y) + 2.1 * (clump - 0.42),
      r = roll(202 + n * 3),
      foam = wet(px, py);
    if (line > 0.26) {
      // a few low ones stand further out
      if (score > REEF && r < 0.22 && foam && add('isle/skerry', px, py, true, r)) placed++;
      continue;
    }
    if (score > REEF) {
      const kind = REEFS[Math.floor(r * REEFS.length)],
        id =
          kind === 'reef'
            ? `isle/reef_${Math.abs(to.x) > Math.abs(to.y) ? 'y' : 'x'}`
            : `isle/${kind}`;
      if (add(id, px, py, foam, r)) placed++;
    } else if (score > STONE && r < 0.5) {
      if (add(STONES[Math.floor(r * 2 * STONES.length)], px, py, foam, r)) placed++;
    }
  }
}
