/**
 * The great rocks of the hills and mountains: painted crags (`land_stone/crag_*`) that stand on the
 * edge of a level as a tree would, the foot on the lower ground and the back in the bank. They come in
 * groups: on a mountain two to four overlap into one mass with bushes and a tree among them, then the
 * bank is open turf for a stretch; on a green hill one group stands in a wide view. Fallen stones lie at
 * the foot, a stray boulder a little way off.
 *
 * Picture only: no level changes and nothing is blocked. They give way to whatever is built, laid or
 * paved where they stand, behind them or right before them. All of it is a function of the seed, the
 * position and the levels, so a map that grows moves nothing.
 */
import { hash2 } from '../../engine/rng';
import { BIOME_DEFS } from '../../sim/biomes';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import { surfaceNoise } from '../terrainMaterials';
import { DEFAULT_RELIEF } from '../terrainRelief';
import type { BankContext } from '../riverBank';
import { crestOut, stoneAt } from './slipface';
import { neighbour, stepsOf, type Step, type StepAt } from './contour';

/** The width of each as painted, world px. */
const WIDE: Readonly<Record<string, number>> = {
  crag_left: 72,
  crag_right: 72,
  crag_cleft: 58,
  crag_run_r: 76,
  crag_run_l: 76,
  crag_table: 74,
  crag_leaning: 58,
  crag_pine: 66,
  crag_boulders: 50,
};
/** What can be the heart of a group; two groups side by side begin at different ones. */
const HEARTS = ['crag_right', 'crag_cleft', 'crag_left', 'crag_pine', 'crag_table'],
  /** the same of sandstone, in the sand desert (assets/source/land-desert) */
  SAND_HEARTS = ['crag_left', 'crag_cleft', 'crag_leaning'];

/** Tiles between the hearts of two groups: among mountains, on low stony ground, on green hills. */
const APART = { mountain: 2, stony: 4, green: 8, sand: 3 };
/** Rock gathers in stretches some tiles wide: where this noise is lower the banks are open turf. */
const GATHER = { mountain: 0.34, stony: 0.4, green: 0.4, sand: 0.36 };
/** How far from its heart a piece of a group may stand, tiles. */
export const CRAG_REACH = 5;
/** How far from what is built a crag may have to give way, tiles. */
export const CRAG_CLEARS = 4;
/** The level from which the high country's plants grow among them. */
const HIGH = 4;

const DRY: ReadonlySet<number> = new Set([
  Terrain.Grass,
  Terrain.Hill,
  Terrain.Rock,
  Terrain.Mountain,
  Terrain.Forest,
]);

const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;

const steps = new WeakMap<Uint8Array, StepAt>();
function stepAtOf(map: GameMap) {
  let at = steps.get(map.terrain);
  if (!at) {
    // kept by the plane of the terrain: a grown map has a new one
    const { w, h } = map;
    steps.set(map.terrain, (at = stepsOf(w, h, (x, y) => levelAt(map, x, y))));
  }
  return at;
}

const arid = (map: GameMap, i: number) =>
  climateAtIndex(map, i) === Biome.Desert &&
  (map.terrain[i] === Terrain.Sand || DRY.has(map.terrain[i]));
/** Whether a crag may stand on the step: dry ground on both sides, no red country, and sand only in the desert. */
function holds(map: GameMap, s: Step) {
  const both = [s.y * map.w + s.x, (s.y + s.axis) * map.w + s.x + 1 - s.axis];
  if (both.every((i) => arid(map, i))) return true;
  for (const i of both) {
    const climate = climateAtIndex(map, i);
    if (!DRY.has(map.terrain[i]) || climate === Biome.Mesa || climate === Biome.Desert)
      return false;
    if (map.biome[i] === Biome.Beach) return false;
  }
  return true;
}
/** Whether higher ground lies right behind the tile, for a rock's back. */
const backed = (map: GameMap, x: number, y: number) => {
  const level = levelAt(map, x, y);
  return [
    [1, 0],
    [0, 1],
    [1, 1],
  ].some(([dx, dy]) => inside(map, x - dx, y - dy) && levelAt(map, x - dx, y - dy) > level);
};
type Land = keyof typeof APART;
function landOf(map: GameMap, s: Step): Land {
  const i = s.y * map.w + s.x;
  if (climateAtIndex(map, i) === Biome.Desert) return 'sand';
  const stony =
      map.terrain[i] === Terrain.Mountain ||
      map.terrain[i] === Terrain.Rock ||
      map.biome[i] === Biome.Mountain,
    tall = s.hi - s.lo > 1 || s.hi >= HIGH + 1;
  return stony ? (tall ? 'mountain' : 'stony') : tall ? 'stony' : 'green';
}

/** The step a group could have its heart on, on tile (x, y): the taller of its two. */
function heartOf(map: GameMap, x: number, y: number): Step | null {
  const at = stepAtOf(map),
    list = ([1, 0] as const)
      .map((axis) => at(x, y, axis))
      .filter((s): s is Step => !!s && holds(map, s))
      .sort((p, q) => q.hi - q.lo - (p.hi - p.lo));
  // a step of the sand that runs through stone has its rock painted into it (sandWalls.ts)
  const s = list[0];
  if (s && landOf(map, s) === 'sand' && stoneAt(s.x + map.originX, s.y + map.originY) > 0)
    return null;
  return s ?? null;
}

/** Whether rock breaks out in the stretch round the step. */
const gathers = (map: GameMap, s: Step) =>
  surfaceNoise((s.x + map.originX) / 5.5, (s.y + map.originY) / 5.5, map.seed + 5417) >
    GATHER[landOf(map, s)] &&
  // in the sand it comes out where the crest stands forward: the face lies about it
  (landOf(map, s) !== 'sand' ||
    crestOut(s.x + map.originX + (s.axis ? 0 : 0.5), s.y + map.originY + (s.axis ? 0.5 : 0)) >
      -0.12);

/** Whether a step of the sand runs dead straight for some tiles to both sides: rock has to break it there. */
function ruled(map: GameMap, s: Step) {
  if (landOf(map, s) !== 'sand') return false;
  const at = stepAtOf(map);
  for (const k of [-3, -2, -1, 1, 2, 3]) {
    const x = s.x + (s.axis ? k : 0),
      y = s.y + (s.axis ? 0 : k),
      q = inside(map, x, y) ? at(x, y, s.axis) : null;
    if (!q || q.hi !== s.hi || q.lo !== s.lo) return false;
  }
  return true;
}

const ranks = new WeakMap<Uint8Array, Float32Array>();
/** The rank of tile (x, y) among those that could be the heart of a group; below 0 it cannot. */
function rankOf(map: GameMap, x: number, y: number) {
  let list = ranks.get(map.terrain);
  if (!list) ranks.set(map.terrain, (list = new Float32Array(map.w * map.h).fill(NaN)));
  const i = y * map.w + x;
  if (Number.isNaN(list[i])) {
    const s = heartOf(map, x, y),
      long = s && ruled(map, s);
    list[i] =
      !s || !(long || gathers(map, s))
        ? -1
        : (long ? 1 : 0) +
          hash2(x + map.originX, y + map.originY, map.seed + 5411) +
          // the tall steps come first
          0.25 * Math.min(3, s.hi - s.lo);
  }
  return list[i];
}

const known = new WeakMap<Uint8Array, Map<number, readonly IslePiece[] | null>>();
/** The group whose heart is on tile (x, y), wherever its pieces stand, or null. */
export function cragsAt(map: GameMap, x: number, y: number): readonly IslePiece[] | null {
  let list = known.get(map.terrain);
  if (!list) known.set(map.terrain, (list = new Map()));
  const i = y * map.w + x;
  let group = list.get(i);
  if (group === undefined) list.set(i, (group = layOut(map, x, y)));
  return group;
}

function layOut(map: GameMap, x: number, y: number): readonly IslePiece[] | null {
  const mine = rankOf(map, x, y);
  if (mine < 0) return null;
  const heart = heartOf(map, x, y)!,
    land = landOf(map, heart),
    apart = APART[land];
  for (let dy = -apart; dy <= apart; dy++)
    for (let dx = -apart; dx <= apart; dx++) {
      // past the map's edge nothing is known yet: a group there would move this one later
      if (!inside(map, x + dx, y + dy)) return null;
      if ((dx || dy) && rankOf(map, x + dx, y + dy) > mine) return null;
    }
  const wx = x + map.originX,
    wy = y + map.originY,
    roll = (n: number) => hash2(wx * 3 + n * 7, wy * 3 - n * 5, map.seed + 5413 + n);

  // the line of the step to both sides, as a path of points with the way out of the hill at each
  const at = stepAtOf(map),
    path = pathOf(heart, at),
    out: IslePiece[] = [],
    used = new Set<string>(),
    rise = heart.hi - heart.lo,
    sand = land === 'sand',
    from = sand ? SAND_HEARTS : HEARTS,
    size = (sand ? 0.9 : 1) * (rise > 2 ? 1.12 : rise > 1 ? 1.02 : 0.82) * (0.94 + 0.14 * roll(2)),
    first = Math.floor(wx / apart) + 2 * Math.floor(wy / apart) + Math.floor(roll(3) * 2),
    hearts = from.map((_, k) => from[(((first + k) % from.length) + from.length) % from.length]),
    /** the next picture for a rock at the path's place `t`, at the left (-1) or right end or within */
    choose = (t: number, end: number) => {
      const p = path(t);
      if (p && end > 0 && p.axis === 1 && !used.has('crag_run_r')) return 'crag_run_r';
      if (p && end < 0 && p.axis === 0 && !used.has('crag_run_l')) return 'crag_run_l';
      return hearts.find((id) => !used.has(id)) ?? 'crag_leaning';
    },
    stand = (id: string, t: number, o: number, scale: number) => {
      // where the line of the step turns back a mountain's mass goes on straight across its slope
      const p =
        path(t) ??
        (land === 'mountain'
          ? { x: path(0)!.x + t / 2, y: path(0)!.y - t / 2, nx: 0.5, ny: 0.5, step: heart }
          : null);
      if (!p || !holds(map, p.step)) return false;
      const px = p.x + p.nx * o,
        py = p.y + p.ny * o,
        tx = Math.round(px),
        ty = Math.round(py);
      // its foot is on the ground below the step
      if (!inside(map, tx, ty)) return false;
      const foot = ty * map.w + tx;
      if (sand ? !arid(map, foot) : !DRY.has(map.terrain[foot])) return false;
      if (levelAt(map, tx, ty) > p.step.lo + (p.nx === 0.5 ? 2 : 0)) return false;
      if (id.startsWith('crag_') && !/boulders/.test(id) && !backed(map, tx, ty)) return false;
      out.push({
        id: id.includes('/') ? id : `land_${sand ? 'desert' : 'stone'}/${id}`,
        x: px,
        y: py,
        foam: false,
        scale,
      });
      return true;
    },
    many =
      land === 'mountain'
        ? 2 + Math.floor(2.7 * roll(4))
        : land === 'stony'
          ? 1 + Math.floor(2.6 * roll(4))
          : 1 + Math.floor(2.3 * roll(4));
  if (sand) {
    // broken layers of the desert's own rock come out of the face, as high as the step or a little more,
    // seldom with a taller block behind them; what has broken off lies at the foot, larger ones first
    const many = 2 + Math.floor(2 * roll(4)),
      way = roll(5) < 0.5 ? -1 : 1;
    if (roll(6) < 0.5) stand(choose(0, 0), 0.1 * way, 0.1, size * 0.78);
    let far = 0;
    for (let k = 0; k < many; k++) {
      const scale =
          (rise > 1 ? 1.2 : 1) * (k ? 0.95 - 0.1 * k : 1.15) * (0.9 + 0.25 * roll(10 + k)),
        side = k % 2 ? way : -way,
        t = k ? side * (0.62 + 0.24 * roll(20 + k) + (k > 2 ? 0.55 : 0)) : 0;
      if (stand('ledge_mound', t, 0.06 + (k ? 0.3 : 0.12) * roll(30 + k), scale))
        far = Math.max(far, Math.abs(t));
    }
    if (!out.length) return null;
    for (let k = 0; k < 2; k++)
      stand(
        k ? 'dark_boulders' : 'rubble',
        (k ? -way : way) * (0.15 + 0.5 * roll(61 + k)),
        0.62 + 0.14 * roll(69 + k),
        k ? 0.45 + 0.2 * roll(73) : 0.72 + 0.2 * roll(74),
      );
    for (let k = 0; k < 2; k++)
      if (roll(80 + k) < 0.7)
        stand(
          GREEN_SAND.low[Math.floor(roll(100 + k) * GREEN_SAND.low.length)],
          (k ? 1 : -1) * (far + 0.5),
          0.5,
          0.75 + 0.35 * roll(120 + k),
        );
    return out;
  }
  // the heart, then the others to its sides by turns, each lower than the one before it
  const first0 = choose(0, 0);
  used.add(first0);
  if (!stand(first0, 0, 0.36, size)) return null;
  const reach = { [-1]: (WIDE[first0] * size) / 64, [1]: (WIDE[first0] * size) / 64 } as Record<
    number,
    number
  >;
  let side = roll(5) < 0.5 ? -1 : 1;
  for (let k = 1; k < many; k++) {
    const last = k >= many - 2,
      scale = size * (1 - 0.13 * k) * (0.92 + 0.16 * roll(10 + k)),
      guess = reach[side] + 0.3,
      id = choose(side * guess, last ? side : 0),
      half = (WIDE[id] * scale) / 64,
      // they overlap by a third to a half, never the same
      t = side * (reach[side] + half * (0.1 + 0.42 * roll(20 + k)));
    if (stand(id, t, 0.3 + 0.2 * roll(30 + k), scale)) {
      used.add(id);
      reach[side] = Math.abs(t) + half;
    }
    side = roll(40 + k) < 0.75 ? -side : side;
  }
  // a stray by itself, past one end
  if (roll(50) < (land === 'mountain' ? 0.5 : 0.7)) {
    const way = roll(51) < 0.5 ? -1 : 1;
    stand(
      roll(52) < 0.55 ? 'crag_boulders' : 'crag_leaning',
      way * (reach[way] + 0.7 + 0.9 * roll(53)),
      0.42 + 0.3 * roll(54),
      0.58 + 0.2 * roll(55),
    );
  }
  // what has fallen from them lies before the foot
  const fallen = 1 + Math.floor(2.4 * roll(60)),
    span = reach[1] + reach[-1];
  for (let k = 0; k < fallen; k++)
    stand(
      (sand ? SAND_FALLEN : FALLEN)[Math.floor(4 * roll(61 + k))],
      -reach[-1] + span * (0.15 + 0.7 * roll(65 + k)),
      0.62 + 0.24 * roll(69 + k),
      0.42 + 0.2 * roll(73 + k),
    );
  // and what grows among them: bushes in the gaps and at the ends, a tree behind a shoulder
  const climate = climateAtIndex(map, y * map.w + x),
    high = heart.hi >= HIGH + 1,
    bare = !sand && heart.hi >= (BIOME_DEFS[climate]?.snowLevel ?? Infinity) - 0.5,
    green = sand ? GREEN_SAND : high ? GREEN_HIGH : (GREEN[climate] ?? GREEN_PLAIN);
  if (bare) {
    // old snow lies in the lee of them
    for (let k = 0; k < 2; k++)
      if (roll(140 + k) < 0.7)
        stand(
          'old_snow',
          -reach[-1] + span * roll(142 + k),
          0.55 + 0.2 * roll(144 + k),
          0.8 + 0.5 * roll(146 + k),
        );
    return out;
  }
  for (let k = 0; k < 2 + many; k++) {
    if (roll(80 + k) > 0.78) continue;
    const end = k < 2,
      t = end
        ? (k ? 1 : -1) * (reach[k ? 1 : -1] + 0.12)
        : -reach[-1] + span * ((k - 1.5 + roll(90 + k)) / (many + 1));
    stand(
      green.low[Math.floor(roll(100 + k) * green.low.length)],
      t,
      end ? 0.4 : 0.66 + 0.2 * roll(110 + k),
      0.75 + 0.35 * roll(120 + k),
    );
  }
  if (roll(130) < (sand ? 0.3 : 0.75)) {
    const way = roll(131) < 0.5 ? -1 : 1;
    stand(
      green.tall[Math.floor(roll(132) * green.tall.length)],
      way * (reach[way] + 0.05 + 0.3 * roll(133)),
      0.34,
      green.size * (0.85 + 0.3 * roll(134)),
    );
  }
  return out;
}

const FALLEN = ['stones', 'blocks', 'scree', 'mossy'],
  SAND_FALLEN = ['dark_stones', 'dark_boulders', 'dark_stones', 'carved_rock'];

interface Greens {
  low: readonly string[];
  tall: readonly string[];
  /** the trees' size against their picture's */
  size: number;
}
const GREEN_HIGH: Greens = {
    low: ['land_stone/dwarf_pine', 'land_stone/alpine_rose', 'land_stone/pale_grass', 'banks/fern'],
    tall: ['land_stone/stone_pine', 'land_stone/stone_pine', 'land_stone/dead_pine'],
    size: 1.1,
  },
  GREEN_SAND: Greens = {
    low: ['land_desert/thornbush', 'land_desert/desert_grass', 'land_desert/desert_grass_small'],
    tall: ['land_desert/acacia'],
    size: 0.75,
  },
  GREEN_PLAIN: Greens = {
    low: [
      'props/bush_2',
      'banks/thornbush',
      'banks/ferns',
      'banks/shrub_white',
      'banks/grass_tall',
    ],
    tall: ['land_plains/tree_young', 'land_forest/birch_b', 'land_forest/shrub_haw'],
    size: 0.9,
  },
  GREEN: Readonly<Record<number, Greens>> = {
    [Biome.Forest]: {
      low: ['land_forest/bracken', 'land_forest/shrub_hazel', 'banks/ferns', 'props/bush_2'],
      tall: ['land_forest/birch_c', 'land_forest/maple_young', 'land_forest/shrub_haw_b'],
      size: 0.9,
    },
    [Biome.Taiga]: {
      low: ['banks/juniper', 'props/fern_1', 'banks/heather', 'props/bush_2'],
      tall: ['props/spruce_0', 'props/spruce_1', 'props/pine_1'],
      size: 0.8,
    },
  };

/** A point of the line of the steps: where, the way out of the hill, and the step it is of. */
interface Spot {
  x: number;
  y: number;
  nx: number;
  ny: number;
  axis: 0 | 1;
  step: Step;
}
/**
 * The line of the steps through `heart`, by the distance along it on the screen in tiles of 32 world px,
 * from the picture's left (below 0) to its right.
 */
function pathOf(heart: Step, at: StepAt): (t: number) => Spot | null {
  const middle = (s: Step) => (s.axis ? [s.x, s.y + 0.5] : [s.x + 0.5, s.y]),
    right = (s: Step) => middle(s)[0] - middle(s)[1],
    list: Step[] = [heart];
  for (const way of [-1, 1] as const) {
    let s = heart,
      from: Step | null = null;
    for (let n = 0; n < CRAG_REACH; n++) {
      const on = ([-1, 1] as const)
        .map((w) => neighbour(s, w, at))
        .filter((q): q is Step => !!q)
        .find((q) =>
          from ? q !== from && !same(q, from) : Math.sign(right(q) - right(heart)) === way,
        );
      if (!on) break;
      from = s;
      s = on;
      if (way < 0) list.unshift(s);
      else list.push(s);
    }
  }
  const h = list.indexOf(heart);
  return (t) => {
    // by how far right of the heart it is; the line may turn back, and ends there
    let k = h,
      far = right(heart) + t;
    const way = t < 0 ? -1 : 1;
    while (list[k + way] && (far - right(list[k + way])) * way >= 0) {
      if ((right(list[k + way]) - right(list[k])) * way <= 0) return null;
      k += way;
    }
    const s = list[k],
      on = list[k + way],
      [ax, ay] = middle(s);
    let x = ax,
      y = ay;
    if (on && (right(on) - right(s)) * way > 0) {
      const f = (far - right(s)) / (right(on) - right(s)),
        [bx, by] = middle(on);
      x += (bx - ax) * f;
      y += (by - ay) * f;
    } else {
      far -= right(s);
      if (Math.abs(far) > 0.6) return null;
      if (s.axis) x += far;
      else y -= far;
    }
    return { x, y, nx: s.axis ? 0 : 1, ny: s.axis ? 1 : 0, axis: s.axis, step: s };
  };
}
const same = (p: Step, q: Step) => p.x === q.x && p.y === q.y && p.axis === q.axis;

/** How a stream or the ice goes down between rocks: what stands at the sides of its steps. */
const WALLS = ['crag_cleft', 'crag_left', 'crag_leaning', 'crag_right', 'crag_table'];
/** The crags at both sides of the step on tile (x, y) that water falls or ice breaks over. */
function wallsAt(map: GameMap, x: number, y: number): IslePiece[] {
  const t = map.terrain[y * map.w + x],
    out: IslePiece[] = [];
  if (t !== Terrain.Water && t !== Terrain.Ice) return out;
  for (const axis of [0, 1] as const) {
    const s = stepAtOf(map)(x, y, axis);
    if (!s || map.terrain[(y + axis) * map.w + x + 1 - axis] !== t) continue;
    for (const side of [-1, 1]) {
      const wx = x + map.originX,
        wy = y + map.originY,
        roll = (n: number) => hash2(wx * 2 + axis + n * 11, wy * 2 + side - n * 7, map.seed + 5431);
      if (roll(0) < 0.22) continue;
      // beside the bed, its foot by the foot of the step
      const l = side * (0.94 + 0.16 * roll(1)),
        o = 0.5 + 0.1 + 0.3 * roll(2),
        px = x + (axis ? l : o),
        py = y + (axis ? o : l),
        tx = Math.round(px),
        ty = Math.round(py);
      if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) continue;
      if (!backed(map, tx, ty)) continue;
      const climate = climateAtIndex(map, ty * map.w + tx);
      if (climate === Biome.Mesa || climate === Biome.Desert) continue;
      const k = wx + 2 * wy + (side > 0 ? 2 : 0) + axis;
      out.push({
        id: `land_stone/${WALLS[((k % WALLS.length) + WALLS.length) % WALLS.length]}`,
        x: px,
        y: py,
        foam: false,
        scale: (s.hi - s.lo > 1 ? 0.74 : 0.6) + 0.2 * roll(3),
      });
    }
  }
  return out;
}

const footed = new WeakMap<Uint8Array, Map<number, readonly IslePiece[]>>();
const NONE: readonly IslePiece[] = [];
/** What of the groups round it has its foot on tile (x, y), if nothing were built. */
function onTile(map: GameMap, x: number, y: number): readonly IslePiece[] {
  let tiles = footed.get(map.terrain);
  if (!tiles) footed.set(map.terrain, (tiles = new Map()));
  const i = y * map.w + x,
    was = tiles.get(i);
  if (was) return was;
  const out: IslePiece[] = [],
    take = (list: readonly IslePiece[] | null) => {
      for (const p of list ?? NONE) if (Math.round(p.x) === x && Math.round(p.y) === y) out.push(p);
    };
  if (DEFAULT_RELIEF.crags && (DRY.has(map.terrain[i]) || arid(map, i)))
    for (let dy = -CRAG_REACH; dy <= CRAG_REACH; dy++)
      for (let dx = -CRAG_REACH; dx <= CRAG_REACH; dx++) {
        if (!inside(map, x + dx, y + dy)) continue;
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) take(wallsAt(map, x + dx, y + dy));
        take(cragsAt(map, x + dx, y + dy));
      }
  tiles.set(i, out.length ? out : NONE);
  return out;
}

/** What of the groups round it has its foot on tile (x, y), and has room. */
export const cragsFor = (map: GameMap, x: number, y: number, ctx: BankContext): IslePiece[] =>
  onTile(map, x, y).filter((p) => room(map, p, ctx));

/** Whether a crag or what belongs to it has its foot on the tile where nothing is built. */
export const cragsNear = (map: GameMap, x: number, y: number) => onTile(map, x, y).length > 0;

/** Whether nothing is built, laid or paved that piece `p` would stand on, hide, or press against. */
function room(map: GameMap, p: IslePiece, ctx: BankContext) {
  const wide = (WIDE[p.id.slice(p.id.indexOf('/') + 1)] ?? 0) * (p.scale ?? 1),
    taken = (x: number, y: number) =>
      inside(map, x, y) && (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y)),
    x0 = Math.round(p.x),
    y0 = Math.round(p.y);
  if (taken(x0, y0)) return false;
  if (!wide) return true;
  const level = levelAt(map, x0, y0),
    X = (p.x - p.y) * 32,
    Y = (p.x + p.y) * 16 - level * STEP;
  for (let y = y0 - CRAG_CLEARS; y <= y0 + 2; y++)
    for (let x = x0 - CRAG_CLEARS; x <= x0 + 2; x++) {
      if (!taken(x, y)) continue;
      const dx = Math.abs((x - y) * 32 - X),
        dy = (x + y) * 16 - levelAt(map, x, y) * STEP - Y;
      // the picture reaches this far up over what lies behind, and a tile before it stays clear
      if (dx < wide / 2 + 24 && dy > -0.75 * wide - 8 && dy < 34) return false;
    }
  return true;
}
/** World px a level is high, about (terrainRelief.ts). */
const STEP = 10;
