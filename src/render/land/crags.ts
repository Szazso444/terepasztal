/**
 * The great rocks of the hills and mountains: painted crags (`land_stone/crag_*`). On stony land they
 * stand in the steps themselves (`stepRock`): the foot on the lower tread, the top about level with the
 * upper one, in a few masses with open treads between, one of them the greatest. On green hills one
 * group stands at the edge of a level in a wide view, with bushes and a tree among it.
 *
 * Picture only: no level changes and nothing is blocked. They give way to whatever is built, laid or
 * paved where they stand, behind them or right before them, and leave a stream room for its bed. All of
 * it is a function of the seed, the position and the levels. A map that grows moves none of them, but for
 * those within some tiles of its old edge.
 */
import { hash2 } from '../../engine/rng';
import { BIOME_DEFS } from '../../sim/biomes';
import { levelAt } from '../../world/elevation';
import { Biome, Terrain, climateAtIndex, type GameMap } from '../../world/tiles';
import type { IslePiece } from '../isle';
import { surfaceNoise } from '../terrainMaterials';
import { DEFAULT_RELIEF } from '../terrainRelief';
import type { BankContext } from '../riverBank';
import { HillForm, rockAt, waveAt } from './treads';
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
  crag_slant: 88,
  crag_low: 98,
  crag_long: 106,
  crag_steep: 70,
  face_down_a: 108,
  face_down_b: 104,
  face_down_c: 98,
  face_up_a: 108,
  face_up_b: 104,
  face_up_c: 98,
  face_steep_down: 86,
  face_steep_up: 80,
  face_flat_a: 106,
  face_flat_b: 104,
  sunk_crag_run_l: 72,
  sunk_crag_run_r: 68,
  sunk_crag_table: 74,
  sunk_crag_left: 70,
};
/** What can be the heart of a group; two groups side by side begin at different ones. */
const HEARTS = ['crag_right', 'crag_cleft', 'crag_left', 'crag_pine', 'crag_table'];

/** Tiles between the hearts of two groups: among mountains, on low stony ground, on green hills. */
const APART = { mountain: 2, stony: 4, green: 8 };
/** Rock gathers in stretches some tiles wide: where this noise is lower the banks are open turf. */
const GATHER = { mountain: 0.34, stony: 0.4, green: 0.4 };
/** How much of the banks of stony land is rock: where `stoniness` is over this. Lower is more. */
const STONE_FROM = 0.75,
  /** what stoniness begins at on a mountain */
  BASE = 0.6;
/** World px each picture's top stands over its foot, as painted. */
const HIGH_AS: Readonly<Record<string, number>> = {
  crag_left: 43,
  crag_right: 42,
  crag_cleft: 39,
  crag_run_r: 44,
  crag_run_l: 44,
  crag_table: 39,
  crag_leaning: 30,
  crag_pine: 37,
  crag_slant: 34,
  crag_low: 26,
  crag_long: 31,
  crag_steep: 45,
};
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

const unit = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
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

/** Whether a crag may stand on the step: dry ground on both sides, and no red country and no sand. */
function holds(map: GameMap, s: Step) {
  for (const i of [s.y * map.w + s.x, (s.y + s.axis) * map.w + s.x + 1 - s.axis]) {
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
const stonyLand = (map: GameMap, s: Step) => landOf(map, s) !== 'green';
function landOf(map: GameMap, s: Step): Land {
  const i = s.y * map.w + s.x,
    stony =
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
  return list[0] ?? null;
}

/** Tiles round a step within which nothing is higher, if it is of a summit. */
const SUMMIT = 7;
/** Whether the step goes down from the highest ground about, and that is a hill. */
function summit(map: GameMap, s: Step) {
  if (s.hi < 2) return false;
  for (let y = s.y - SUMMIT; y <= s.y + SUMMIT; y++)
    for (let x = s.x - SUMMIT; x <= s.x + SUMMIT; x++)
      if (inside(map, x, y) && levelAt(map, x, y) > s.hi) return false;
  return true;
}
/** Whether rock breaks out in the stretch round the step. */
const gathers = (map: GameMap, s: Step) =>
  // the summit of a stony hill always has its rock
  (landOf(map, s) === 'stony' && summit(map, s)) ||
  surfaceNoise((s.x + map.originX) / 5.5, (s.y + map.originY) / 5.5, map.seed + 5417) >
    GATHER[landOf(map, s)];

const ranks = new WeakMap<Uint8Array, Float32Array>();
/** The rank of tile (x, y) among those that could be the heart of a group; below 0 it cannot. */
function rankOf(map: GameMap, x: number, y: number) {
  let list = ranks.get(map.terrain);
  if (!list) ranks.set(map.terrain, (list = new Float32Array(map.w * map.h).fill(NaN)));
  const i = y * map.w + x;
  if (Number.isNaN(list[i])) {
    const s = heartOf(map, x, y);
    list[i] =
      !s || !gathers(map, s)
        ? -1
        : hash2(x + map.originX, y + map.originY, map.seed + 5411) +
          // the tall steps come first
          0.25 * Math.min(3, s.hi - s.lo) +
          (landOf(map, s) === 'stony' && summit(map, s) ? 1 : 0);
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
    land: Land = landOf(map, heart),
    apart = APART[land];
  // the banks of stony land have their rock step by step (`stepRock`)
  if (stonyLand(map, heart)) return null;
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
    // one great mass by the top of a stony hill, the others clearly less
    top = land === 'stony' && summit(map, heart),
    size =
      (land !== 'stony' ? 1 : top ? 1.36 : 0.86) *
      (rise > 2 ? 1.12 : rise > 1 ? 1.02 : 0.82) *
      (0.94 + 0.14 * roll(2)),
    first = Math.floor(wx / apart) + 2 * Math.floor(wy / apart) + Math.floor(roll(3) * 2),
    hearts = HEARTS.map(
      (_, k) => HEARTS[(((first + k) % HEARTS.length) + HEARTS.length) % HEARTS.length],
    ),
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
      if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) return false;
      if (levelAt(map, tx, ty) > p.step.lo + (p.nx === 0.5 ? 2 : 0)) return false;
      if (id.startsWith('crag_') && !/boulders/.test(id) && !backed(map, tx, ty)) return false;
      out.push({
        id: id.includes('/') ? id : `land_stone/${id}`,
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
          ? top
            ? 4
            : 1 + Math.floor(2 * roll(4))
          : 1 + Math.floor(2.3 * roll(4));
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
      ['stones', 'blocks', 'scree', 'mossy'][Math.floor(4 * roll(61 + k))],
      -reach[-1] + span * (0.15 + 0.7 * roll(65 + k)),
      0.62 + 0.24 * roll(69 + k),
      0.42 + 0.2 * roll(73 + k),
    );
  // a great mass has an apron of scree, widest under its middle
  if (top || (land === 'mountain' && many > 2))
    for (let k = 0; k < 4; k++)
      stand(
        k % 3 ? 'scree' : 'stones',
        -reach[-1] + span * (0.12 + 0.24 * k + 0.1 * roll(150 + k)),
        0.6 + (k === 1 || k === 2 ? 0.24 : 0.06) + 0.12 * roll(155 + k),
        (k === 1 || k === 2 ? 0.95 : 0.7) + 0.2 * roll(160 + k),
      );
  // and what grows among them: bushes in the gaps and at the ends, a tree behind a shoulder
  const climate = climateAtIndex(map, y * map.w + x),
    high = heart.hi >= HIGH + 1,
    bare = heart.hi >= (BIOME_DEFS[climate]?.snowLevel ?? Infinity) - 0.5,
    green = high ? GREEN_HIGH : (GREEN[climate] ?? GREEN_PLAIN);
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
  if (roll(130) < 0.75) {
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

/** 1 at the heart of a low hill's rock, down to 0 some tiles off: the summit's step nearest the camera. */
function heartNear(
  map: GameMap,
  s: { x: number; y: number },
  out?: { level: number; x: number; y: number },
) {
  let best = -1,
    far = 9;
  for (let y = s.y - 4; y <= s.y + 4; y++)
    for (let x = s.x - 4; x <= s.x + 4; x++)
      for (const axis of [0, 1] as const) {
        const t = inside(map, x, y) ? stepAtOf(map)(x, y, axis) : null;
        if (!t || landOf(map, t) !== 'stony' || !summit(map, t)) continue;
        const rank =
          (x + y) * 0.5 + 1.5 * hash2(x + map.originX, y + map.originY, map.seed + 5459) + 1e3;
        if (rank <= best) continue;
        best = rank;
        far = Math.hypot(x - s.x, y - s.y);
        if (out)
          Object.assign(out, { level: t.hi - 1, x: x + (axis ? 0 : 0.5), y: y + (axis ? 0.5 : 0) });
      }
  return Math.max(0, 1 - far / 4.2);
}
/** Tiles between the great masses of a mountain, and how far one reaches. */
const MASSES = 11,
  MASS_WIDE = 5,
  /** within this of it there is less rock beyond its rim */
  QUIET = 13;
/**
 * 1 in the heart of a mountain's one great mass, down to 0 at its rim and below 0 just past it, so that
 * open treads lie between it and the groups beyond. It is by the highest step for some tiles about.
 */
function massNear(map: GameMap, s: Step) {
  let near = 99;
  for (let y = s.y - QUIET; y <= s.y + QUIET; y++)
    for (let x = s.x - QUIET; x <= s.x + QUIET; x++)
      if (massAt(map, x, y)) near = Math.min(near, Math.hypot(x - s.x, y - s.y));
  return near > QUIET ? 0 : Math.max(-0.6, 1 - near / MASS_WIDE);
}
const masses = new WeakMap<Uint8Array, Map<number, boolean>>();
/** Whether tile (x, y) is the heart of a great mass: none about has a step that ranks higher. */
function massAt(map: GameMap, x: number, y: number) {
  if (!inside(map, x, y)) return false;
  let known = masses.get(map.terrain);
  if (!known) masses.set(map.terrain, (known = new Map()));
  const i = y * map.w + x;
  let is = known.get(i);
  if (is === undefined) {
    const mine = massRank(map, x, y);
    is = mine > 0;
    for (let dy = -MASSES; dy <= MASSES && is; dy++)
      for (let dx = -MASSES; dx <= MASSES; dx++)
        // past the map's edge nothing is known yet: one there would unseat this one later
        if (!inside(map, x + dx, y + dy)) {
          is = false;
          break;
        } else if ((dx || dy) && massRank(map, x + dx, y + dy) > mine) {
          is = false;
          break;
        }
    known.set(i, is);
  }
  return is;
}
/** By height and how much it drops; 0 where the ground could not hold one. */
function massRank(map: GameMap, x: number, y: number) {
  const s = inside(map, x, y) ? heartOf(map, x, y) : null;
  if (!s || landOf(map, s) !== 'mountain') return 0;
  // it needs room round it: not by the stream
  if (!offStream(map, x, y, 150)) return 0;
  return (
    1 + s.hi + 2 * (s.hi - s.lo) + 3 * hash2(x + map.originX, y + map.originY, map.seed + 5461)
  );
}
/** How far a stream's bed and its banks reach from the middle of its tiles, tiles. */
const STREAM = 0.83;
/** Whether a stone `wide` world px across at (px, py) leaves the stream beside it room for its bed. */
function offStream(map: GameMap, px: number, py: number, wide: number) {
  const x0 = Math.round(px),
    y0 = Math.round(py),
    r = STREAM + (wide / 64) * 0.72;
  for (let y = y0 - 3; y <= y0 + 3; y++)
    for (let x = x0 - 3; x <= x0 + 3; x++) {
      if (!inside(map, x, y)) continue;
      const t = map.terrain[y * map.w + x];
      if (t !== Terrain.Water && t !== Terrain.Ice) continue;
      if (Math.hypot(x - px, y - py) < r) return false;
    }
  return true;
}
/**
 * How stony the bank at step `s` is, 0 to about 1: in blobs some tiles wide, more of it high up, at the
 * summit of a low hill and beside a stream that falls.
 */
function stoniness(map: GameMap, s: Step) {
  const wx = s.x + map.originX + (s.axis ? 0 : 0.5),
    wy = s.y + map.originY + (s.axis ? 0.5 : 0),
    level = s.hi;
  let near = 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const x = s.x + dx,
        y = s.y + dy;
      if (!inside(map, x, y)) continue;
      const t = map.terrain[y * map.w + x];
      if (t === Terrain.Water || t === Terrain.Ice)
        near = Math.max(near, 1 - Math.hypot(dx, dy) / 3);
    }
  const noise = (across: number, n: number) =>
    surfaceNoise(wx / across, wy / across, map.seed + n) - 0.5;
  // a low hill has its rock gathered round one place at the front of its top
  if (landOf(map, s) === 'stony')
    return (
      0.9 * noise(3.4, 5451) +
      0.3 * noise(1.2, 5453) +
      0.58 +
      0.1 * Math.min(1, level / 14) +
      0.2 * near +
      0.62 * heartNear(map, s)
    );
  return (
    1.05 * noise(4.2, 5451) +
    0.1 * noise(1.2, 5453) +
    BASE +
    0.1 * Math.min(1, level / 14) +
    0.2 * near +
    0.75 * massNear(map, s)
  );
}
/** Small stones whose foot is under the turf. */
const SUNK = ['sunk_crag', 'sunk_blocks', 'sunk_mossy', 'sunk_slab'];
/** The great pictures in the order two steps side by side take them. */
const FACES = [
  'crag_left',
  'crag_cleft',
  'crag_right',
  'crag_table',
  'crag_leaning',
  'crag_run_r',
  'crag_pine',
  'crag_run_l',
  'crag_slant',
  'crag_low',
  'crag_steep',
  'crag_long',
];
/**
 * The rock of the steps at tile (x, y), on stony land. A crag stands where the ground drops: its foot
 * on the lower tread some way out, its top level with the upper one, so that the hill looks made of
 * it. In the heart of a blob they are great and overlap, toward its rim smaller, and round it small
 * stones lie half sunk in the turf. Between two of them the bank is grass.
 */
function stepRock(map: GameMap, x: number, y: number): readonly IslePiece[] {
  let known = rocks.get(map.terrain);
  if (!known) rocks.set(map.terrain, (known = new Map()));
  const i = y * map.w + x;
  let list = known.get(i);
  if (!list) {
    const stands = standing(map, x, y);
    known.set(i, (list = [...stands, ...jointsOf(map, x, y, stands), ...facesAt(map, x, y)]));
  }
  return list;
}
const stood = new WeakMap<Uint8Array, Map<number, readonly IslePiece[]>>();
/** The rock of tile (x, y) that has its place: none on another's head, and no two on one spot. */
function standing(map: GameMap, x: number, y: number) {
  let known = stood.get(map.terrain);
  if (!known) stood.set(map.terrain, (known = new Map()));
  const i = y * map.w + x;
  let list = known.get(i);
  if (!list)
    known.set(
      i,
      (list = rawRock(map, x, y).filter(
        (p) => !stacked(map, p, lowHill(map, x, y) ? 0 : 12) && !doubled(map, x, y, p),
      )),
    );
  return list;
}
/** Whether a greater crag stands on the spot of crag `p` of tile (x, y): where a step turns, two do. */
function doubled(map: GameMap, x: number, y: number, p: IslePiece) {
  if (!HIGH_AS[nameOf(p)]) return false;
  const size = (q: IslePiece) => HIGH_AS[nameOf(q)] * (q.scale ?? 1) + q.x * 1e-4;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!inside(map, x + dx, y + dy)) continue;
      for (const q of rawRock(map, x + dx, y + dy))
        if (HIGH_AS[nameOf(q)] && q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 0.42)
          if (size(q) > size(p)) return true;
    }
  return false;
}
/** Tiles to a side of the pieces the hill's form is laid out in here. */
const FORM = 16;
const forms = new WeakMap<Uint8Array, { levels: Uint8Array; of: Map<number, HillForm> }>();
/** The hill through the levels about tile (x, y), the one the painter draws (treads.ts). */
function formAt(map: GameMap, x: number, y: number) {
  let all = forms.get(map.terrain);
  if (!all) {
    const levels = new Uint8Array(map.w * map.h);
    for (let k = 0; k < levels.length; k++)
      levels[k] = levelAt(map, k % map.w, Math.floor(k / map.w));
    forms.set(map.terrain, (all = { levels, of: new Map() }));
  }
  const i = Math.floor(x / FORM),
    j = Math.floor(y / FORM),
    key = j * 4096 + i;
  let form = all.of.get(key);
  if (!form) {
    form = new HillForm();
    form.begin(all.levels, map.w, map.h, i * FORM, j * FORM, FORM, FORM);
    all.of.set(key, form);
  }
  return form;
}
/** World px along the picture from rock to rock in a face. */
const ALONG = 38;
/**
 * The faces of rock whose edge lies on tile (x, y): where a strong line of a steep slope is rock
 * (`rockAt`) its face is one long row of joined blocks. Its top is the edge of the upper turf, which
 * hangs over it, and its foot stands on the tread below among what has come off it.
 */
function facesAt(map: GameMap, x: number, y: number): IslePiece[] {
  const out: IslePiece[] = [],
    k = y * map.w + x;
  if (![Terrain.Rock, Terrain.Mountain].includes(map.terrain[k])) return out;
  if (x < 2 || y < 2 || x > map.w - 4 || y > map.h - 4) return out;
  const form = formAt(map, x, y),
    ox = map.originX,
    oy = map.originY,
    high = (px: number, py: number) => {
      form.read(px, py);
      return form.h + waveAt(form, px + ox, py + oy);
    };
  form.read(x, y);
  if (form.gx + form.gy > -0.35) return out;
  const top = { level: -1, x: 0, y: 0 },
    // a low hill has its rock in one run, about the heart of its top and in the bank of that level
    low = form.close < 0.9 ? unit((heartNear(map, { x, y }, top) - 0.04) / 0.26) : 0;
  form.read(x, y);
  const wX = (x + ox - y - oy) * 32,
    // the column `c` of the picture as map points, by (x + y) / 2, and where in it the line of `level`
    // is crossed between two of them
    column = (c: number, level: number) => {
      const across =
        ((c + 0.3 * (hash2(c * 7, level * 13, map.seed + 5471) - 0.5)) * ALONG) / 64 -
        (ox - oy) / 2;
      return (s: number): [number, number] => [s + across, s - across];
    },
    crossed = (
      c: number,
      level: number,
      from: number,
      to: number,
      is?: (p: number[]) => boolean,
    ) => {
      const on = column(c, level);
      let edge = NaN;
      for (let s = from; s < to; s += 0.05)
        if (
          (!is || is(on(s))) &&
          high(...on(s)) >= level + 0.5 &&
          high(...on(s + 0.05)) < level + 0.5
        )
          edge = s + 0.025;
      return edge;
    };
  // the column of the main crag of a low hill: the one nearest its heart that the line of its top crosses
  let main = NaN;
  if (low > 0) {
    const c = Math.round(((top.x + ox - top.y - oy) * 32) / ALONG),
      s = (top.x + top.y) / 2;
    main = [c, c - 1, c + 1, c - 2, c + 2].find((q) => {
      const edge = crossed(q, top.level, s - 1.5, s + 1.5);
      if (Number.isNaN(edge)) return false;
      const [px, py] = column(q, top.level)(edge);
      // (where its tile looks at the camera, as below)
      form.read(Math.round(px), Math.round(py));
      if (form.gx + form.gy > -0.35) return false;
      form.read(px, py);
      return -(form.gx + form.gy) > 0.45 * Math.hypot(form.gx, form.gy);
    })!;
  }
  for (let c = Math.floor((wX - 34) / ALONG); c <= Math.ceil((wX + 34) / ALONG); c++)
    for (let level = Math.floor(form.h) - 3; level <= Math.floor(form.h) + 3; level++) {
      const roll = (n: number) => hash2(c * 7 + n, level * 13 + n * 5, map.seed + 5471),
        on = column(c, level),
        edge = crossed(
          ...([c, level, (x + y) / 2 - 0.75, (x + y) / 2 + 0.75] as const),
          ([px, py]) => Math.round(px) === x && Math.round(py) === y,
        );
      if (Number.isNaN(edge)) continue;
      const [ex, ey] = on(edge);
      high(ex, ey);
      const many = form.close >= 0.9,
        // how far from the main crag of a low hill, in columns; 99 for any other rock of it
        from = !many && low > 0 && level === top.level ? Math.abs(c - main) : 99,
        rock = many
          ? rockAt(level, ex + ox, ey + oy)
          : // beside the three great ones every second place is enough
            from < 2 || (from < 99 && !(from & 1))
            ? low
            : from < 99
              ? 0
              : // a smaller run goes on in the bank below it, to both sides of the main crag
                level === top.level - 1 && low > 0 && (c > main || !(c & 1))
                ? 0.9 * unit((low - 0.3) / 0.2) * +(Math.abs(c - main) > 1 || c > main)
                : 0;
      // the line's own fall in the picture, and the world px from it down to the next one
      const lean = form.gx - form.gy,
        down = -(form.gx + form.gy),
        slant = lean / (2 * down);
      if (rock < 0.3 || down < (many ? 0.8 : 0.45) * Math.hypot(form.gx, form.gy)) continue;
      // here and there the turf comes down through it
      if (many && (rock < 0.98 ? roll(9) < 0.3 : roll(9) < 0.08)) continue;
      const gap = (32 + 9.8 * down) / down,
        // from the line up to the edge of the upper turf (turfSlope.ts)
        raise = many ? 7 : 10,
        want =
          (many
            ? Math.max(13, Math.min(30, 0.86 * gap + 3)) + raise - 3
            : from < 99
              ? ([58, 42][from] ?? 29 + 8 * low)
              : 23) *
          (0.9 + 0.3 * rock * roll(1));
      // down the column to where the face ends
      const seenAt = (at: number) => {
        form.read(...on(at));
        return at * 32 - form.h * STEP_PX;
      };
      let foot = edge;
      high(ex, ey);
      const edgeY = edge * 32 - form.h * STEP_PX - raise;
      while (foot < edge + 1.2 && seenAt(foot) < edgeY + want) foot += 0.03;
      const [px, py] = on(foot),
        tx = Math.round(px),
        ty = Math.round(py),
        kind = Math.abs(slant) < 0.1 ? 'flat' : slant > 0 ? 'down' : 'up',
        // no two beside each other are alike, nor two runs
        pool = HEART[from] ?? RUNS[Math.abs(slant) > 0.36 ? `steep_${kind}` : kind],
        start = Math.floor(pool.length * hash2(level * 31, map.seed, 5473)),
        id = pool[(((c * (level & 1 ? 2 : 1) + start) % pool.length) + pool.length) % pool.length],
        scale = (want / (FACE_HIGH[id] ?? HIGH_AS[id])) * (rock < 0.7 ? 0.8 : 1),
        z = foot * 32 - (edgeY + want);
      if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) continue;
      const climate = climateAtIndex(map, ty * map.w + tx);
      if (climate === Biome.Mesa || climate === Biome.Desert) continue;
      if (!offStream(map, px, py, 40 * scale)) continue;
      // a crag that stands here already is the face
      const taken = [-1, 0, 1].some((dy) =>
        [-1, 0, 1].some((dx) =>
          standing(map, tx + dx, ty + dy).some(
            (q) =>
              HIGH_AS[nameOf(q)] &&
              Math.abs(q.x - q.y - px + py) * 32 < 0.2 * WIDE[nameOf(q)] * (q.scale ?? 1) &&
              Math.abs(q.x + q.y - px - py) < 1,
          ),
        ),
      );
      if (taken) continue;
      const lie = (name: string, a: number, b: number, size: number) =>
        out.push({
          ...{ id: `land_stone/${name}`, x: px + a + b, y: py - a + b, foam: false },
          ...{ scale: size, z },
        });
      lie('apron', 0, 0, 0.3);
      out.push({ id: `land_stone/${id}`, x: px, y: py, foam: false, scale, z });
      if (roll(2) < 0.7)
        lie(roll(3) < 0.5 ? 'blocks' : 'stones', 0.5 * (roll(4) - 0.5), 0.09, 0.4 + 0.3 * roll(5));
      if (roll(6) < 0.5) lie('stones', 0.5 * (roll(7) - 0.5), 0.16, 0.35 + 0.25 * roll(8));
    }
  return out;
}
/** The main crag of a low hill with the pine on it, and those at its sides. */
const HEART: Readonly<Record<number, readonly string[]>> = {
  0: ['crag_pine'],
  1: ['crag_cleft', 'crag_right', 'crag_left'],
};
/** The pieces of a face, by the way its line falls in the picture. */
const RUNS: Readonly<Record<string, readonly string[]>> = {
  down: ['face_down_a', 'crag_run_r', 'face_down_c', 'crag_left', 'face_down_b'],
  up: ['face_up_a', 'crag_run_l', 'face_up_c', 'crag_right', 'face_up_b'],
  flat: ['face_flat_a', 'crag_low', 'crag_leaning', 'face_flat_b', 'crag_table'],
  steep_down: ['face_steep_down', 'crag_run_r', 'face_down_c'],
  steep_up: ['face_steep_up', 'crag_run_l', 'face_up_c'],
};
/** World px the middle of a face's top stands over its foot, as it is drawn. */
const FACE_HIGH: Readonly<Record<string, number>> = {
  face_down_a: 23,
  face_down_b: 17,
  face_down_c: 23,
  face_up_a: 23,
  face_up_b: 17,
  face_up_c: 21,
  face_steep_down: 24,
  face_steep_up: 22,
  face_flat_a: 23,
  face_flat_b: 21,
};
/** World px a level is high in the picture. */
const STEP_PX = DEFAULT_RELIEF.step;

/**
 * What joins the crags of tile (x, y) to those that stand a step on, across the slope to the right and
 * up it: a lower rock between the two, so that they are one outcrop and no row of blocks.
 */
function jointsOf(map: GameMap, x: number, y: number, stands: readonly IslePiece[]): IslePiece[] {
  const out: IslePiece[] = [];
  for (const p of stands) {
    if (!HIGH_AS[nameOf(p)]) continue;
    let best: IslePiece | null = null,
      near = 1.75;
    for (let dy = -2; dy <= 1; dy++)
      for (let dx = -1; dx <= 2; dx++) {
        if (!inside(map, x + dx, y + dy)) continue;
        for (const q of standing(map, x + dx, y + dy)) {
          const far = Math.hypot(q.x - p.x, q.y - p.y);
          // to the right of it in the picture
          if (!HIGH_AS[nameOf(q)] || q.x - q.y < p.x - p.y + 0.5 || far >= near) continue;
          best = q;
          near = far;
        }
      }
    if (!best || near < 0.8) continue;
    const px = (p.x + best.x) / 2 + 0.06,
      py = (p.y + best.y) / 2 + 0.06,
      tx = Math.round(px),
      ty = Math.round(py),
      scale = 0.72 * Math.min(p.scale ?? 1, best.scale ?? 1);
    if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) continue;
    if (!offStream(map, px, py, 70 * scale)) continue;
    // where the ground is as high as at the upper one it would stand on the tread before that
    const own = levelAt(map, tx, ty);
    if (own > levelAt(map, Math.round(best.x), Math.round(best.y))) continue;
    out.push({
      id: `land_stone/sunk_${best.y < p.y - 0.3 && best.x < p.x + 0.5 ? 'crag_run_l' : 'crag_table'}`,
      ...{ x: px, y: py, foam: false, scale },
    });
  }
  return out;
}
const raws = new WeakMap<Uint8Array, Map<number, readonly IslePiece[]>>();
/** The rock of tile (x, y) before what would stand on another is taken away. */
function rawRock(map: GameMap, x: number, y: number) {
  let known = raws.get(map.terrain);
  if (!known) raws.set(map.terrain, (known = new Map()));
  const i = y * map.w + x;
  let list = known.get(i);
  if (!list) known.set(i, (list = layRock(map, x, y)));
  return list;
}
/** Whether tile (x, y) is of a low stony hill, whose rock is one small group about its top. */
function lowHill(map: GameMap, x: number, y: number) {
  const s = heartOf(map, x, y);
  return !!s && landOf(map, s) === 'stony';
}
/** The bare name of a piece's picture. */
const nameOf = (p: IslePiece) => p.id.slice(p.id.indexOf('/') + 1);
/** How near one line two crags stand that are one above the other, of the sum of their widths. */
const LINE = 0.12;
/**
 * Whether crag `p` would stand on the head of one before it, or have one on its own, with no tread
 * between: three of them one on another are a tower and no hillside. The smaller of two goes.
 * `strip` is how much of the tread (world px) has to show; the one group of a low hill stands closer.
 */
function stacked(map: GameMap, p: IslePiece, strip: number) {
  const high = HIGH_AS[nameOf(p)];
  if (!high) return false;
  const at = (q: IslePiece) => ({
      X: (q.x - q.y) * 32,
      Y: (q.x + q.y) * 16 - levelAt(map, Math.round(q.x), Math.round(q.y)) * STEP,
      wide: WIDE[nameOf(q)] * (q.scale ?? 1),
      high: HIGH_AS[nameOf(q)] * (q.scale ?? 1),
    }),
    own = at(p),
    x0 = Math.round(p.x),
    y0 = Math.round(p.y),
    level = levelAt(map, x0, y0);
  for (let y = y0 - 4; y <= y0 + 4; y++)
    for (let x = x0 - 4; x <= x0 + 4; x++) {
      if (!inside(map, x, y)) continue;
      for (const q of rawRock(map, x, y)) {
        if (!HIGH_AS[nameOf(q)] || (q.x === p.x && q.y === p.y)) continue;
        if (levelAt(map, Math.round(q.x), Math.round(q.y)) === level) continue;
        const other = at(q);
        if (Math.abs(other.X - own.X) > LINE * (own.wide + other.wide)) continue;
        const [back, front] = other.Y < own.Y ? [other, own] : [own, other];
        // the front one's top against the back one's foot, with a strip of the tread to be seen
        if (front.Y - front.high > back.Y + strip) continue;
        if (own.wide < other.wide || (own.wide === other.wide && own.X < other.X)) return true;
      }
    }
  return false;
}
/** What grows on the edge of a step. */
const GROWN = ['pale_grass', 'dwarf_pine', 'alpine_rose', 'pale_grass'];
/** Low rocks with their feet deep in the turf: long ones that slant both ways, a flat one and a broken one. */
const OUTCROPS = ['sunk_crag_run_l', 'sunk_crag_run_r', 'sunk_crag_table', 'sunk_crag_left'];
/** Whether a crag stands in step `s` of stony land: 0 none, 1 a lesser, 2 a great one. */
function standsAt(map: GameMap, s: Step) {
  // (the rock of a low hill is one run in its bank: `facesAt`)
  if (landOf(map, s) === 'stony') return 0;
  const over = stoniness(map, s) - STONE_FROM;
  if (over <= 0) return 0;
  const great = over > 0.13,
    // neighbours in one step join into a mass; by itself no crag stands
    joins = ([-1, 1] as const).some((way) => {
      const to = neighbour(s, way, stepAtOf(map));
      return !!to && holds(map, to) && stoniness(map, to) > STONE_FROM;
    });
  if (!joins) return 0;
  const wx = s.x + map.originX,
    wy = s.y + map.originY,
    roll = hash2(wx * 2 + s.axis + 26, wy * 2 - 18, map.seed + 5459);
  return roll > (great ? 0.95 : 0.84) ? 0 : great ? 2 : 1;
}
/** How many steps along the line from `s` the next crag stands, up to 3, and to which side; 0 for none. */
function beside(map: GameMap, s: Step): [number, -1 | 1] {
  for (let far = 1; far <= 3; far++)
    for (const way of [-1, 1] as const) {
      let q: Step | null = s;
      for (let n = 0; n < far && q; n++) q = neighbour(q, way, stepAtOf(map));
      // where many steps run into each other the line is lost: straight on, a level up or down
      const x = s.x + (s.axis ? way * far : 0),
        y = s.y - (s.axis ? 0 : way * far),
        on = inside(map, x, y) ? stepAtOf(map)(x, y, s.axis) : null;
      if (!q && on && Math.abs(on.lo - s.lo) <= 1) q = on;
      if (q && holds(map, q) && landOf(map, q) !== 'green' && standsAt(map, q)) return [far, way];
    }
  return [0, 1];
}
/** Whether a crag stands a step or two up the slope from `s`. */
const rockAbove = (map: GameMap, s: Step) =>
  [0, 1, 2].some((n) => {
    const x = s.x - (s.axis ? 0 : n),
      y = s.y - (s.axis ? n : 0),
      q = inside(map, x, y) ? stepAtOf(map)(x, y, s.axis) : null;
    return !!q && landOf(map, q) !== 'green' && holds(map, q) && standsAt(map, q) > 0;
  });
/** Whether tile (x, y) is of a spur of `axis`'s own side one tile wide: lower on both sides of it, for two tiles and more. */
function onRib(map: GameMap, x: number, y: number, axis: 0 | 1) {
  if (x < 2 || y < 2 || x > map.w - 3 || y > map.h - 3) return false;
  const level = levelAt(map, x, y),
    a = 1 - axis,
    b = axis,
    thin = (p: number, q: number) =>
      levelAt(map, p, q) === level &&
      levelAt(map, p + a, q + b) < level &&
      levelAt(map, p - a, q - b) < level;
  return thin(x, y) && (thin(x + b, y + a) || thin(x - b, y - a));
}
const rocks = new WeakMap<Uint8Array, Map<number, readonly IslePiece[]>>();
function layRock(map: GameMap, x: number, y: number): readonly IslePiece[] {
  const out: IslePiece[] = [];
  for (const axis of [0, 1] as const) {
    const s = stepAtOf(map)(x, y, axis);
    if (!s || !holds(map, s) || landOf(map, s) === 'green') continue;
    const over = stoniness(map, s) - STONE_FROM;
    const stands = standsAt(map, s),
      [far, way] = stands ? [0, 1] : beside(map, s);
    const rib = !stands && onRib(map, x, y, axis);
    if (over < -0.2 && !far && !rib) continue;
    const wx = x + map.originX,
      wy = y + map.originY,
      roll = (n: number) => hash2(wx * 2 + axis + n * 13, wy * 2 - n * 9, map.seed + 5457 + n),
      rise = s.hi - s.lo,
      put = (id: string, along: number, o: number, scale: number, on = s.lo) => {
        const px = axis ? x + along : x + 0.5 + o,
          py = axis ? y + 0.5 + o : y + along,
          tx = Math.round(px),
          ty = Math.round(py);
        if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) return;
        // on the tread right below (or `on` the one above), not beyond its edge
        if (levelAt(map, tx, ty) !== on) return;
        if (!offStream(map, px, py, (id === 'apron' ? 200 : (WIDE[id] ?? 30)) * scale)) return;
        out.push({ id: `land_stone/${id}`, x: px, y: py, foam: false, scale });
      },
      // the size at which a picture's top is level with the upper tread, a little back from its edge
      fits = (id: string, o: number) => (rise * STEP + 16 * o + 7) / HIGH_AS[id],
      along = (roll(1) - 0.5) * 0.55;
    // a spur one tile wide has rock in its side to the camera, so that it stands up and is no pale stripe:
    // a mass here and a mass there, no kerb, with low growth and fallen stones on the turf between
    if (rib) {
      const run = axis ? wx : wy,
        mass = ((run % 4) + 4) % 4,
        big = mass === Math.floor(4 * hash2(Math.floor(run / 4), axis ? wy : wx, map.seed + 5477));
      if (big) {
        const id = axis
            ? ['face_down_a', 'face_down_c', 'face_flat_a'][Math.floor(3 * roll(120))]
            : ['face_up_a', 'face_up_c', 'face_flat_b'][Math.floor(3 * roll(120))],
          tall = FACE_HIGH[id];
        put('apron', 0, 0.3, 0.34);
        put(
          id,
          0.3 * (roll(121) - 0.5),
          0.34,
          ((rise * STEP + 13) / tall) * (0.95 + 0.25 * roll(122)),
        );
      } else if (roll(123) < 0.6)
        put(
          roll(124) < 0.5 ? 'dwarf_pine' : roll(125) < 0.5 ? 'blocks' : 'sunk_crag',
          0.6 * (roll(126) - 0.5),
          0.12 + 0.3 * roll(127),
          0.55 + 0.3 * roll(128),
        );
      continue;
    }
    // on a low hill the great ones keep to its one group
    const low = landOf(map, s) === 'stony';
    if (stands) {
      const great = stands > 1;
      {
        const id = FACES[(((wx * 2 + wy * 3 + axis * 6) % 12) + 12) % 12],
          // close to the step, which it holds up: its top is the edge of the upper turf
          o = great ? (low ? 0.4 : 0.32) + 0.16 * roll(4) : 0.24 + 0.14 * roll(4),
          swell = great
            ? low
              ? 1.5
              : massNear(map, s) > 0.4
                ? 1.28 + 0.16 * roll(5)
                : 1.08
            : 0.94,
          size = fits(id, o) * swell * (0.94 + 0.12 * roll(6));
        // it stands in bare earth and grit, which run out past both its ends
        put('apron', along, o - 0.04, (WIDE[id] * size * 0.52) / 100);
        put(id, along, o, size);
        // what has come off it lies at its foot
        if (roll(7) < (rise > 1 ? 0.8 : great ? 0.45 : 0.2))
          put(
            roll(8) < 0.6 ? 'scree' : 'blocks',
            along + (roll(9) - 0.5) * 0.7,
            o + 0.34,
            0.34 + 0.22 * roll(10),
          );
      }
    } else {
      // the rock goes on beside it in low outcrops, smaller and smaller, and ends in the turf
      if (far && roll(40) < 1.08 - 0.12 * far) {
        const id =
            far < 2
              ? OUTCROPS[Math.floor(roll(41) * OUTCROPS.length)]
              : far < 3
                ? way > 0
                  ? 'fall_l'
                  : 'fall_r'
                : ['sunk_blocks', 'sunk_slab', 'blocks'][Math.floor(3 * roll(41))],
          size = far < 2 ? 0.42 + 0.14 * roll(42) : far < 3 ? 0.8 + 0.06 * roll(42) : 0.5;
        put(id, (roll(43) - 0.5) * 0.3 - 0.16 * way, 0.14 + 0.12 * roll(44), size);
        if (far < 3)
          put(
            ['sunk_blocks', 'stones', 'sunk_crag'][Math.floor(3 * roll(45))],
            0.42 * (roll(46) < 0.5 ? -1 : 1),
            0.24 + 0.2 * roll(47),
            0.4 + 0.2 * roll(48),
          );
      }
    }
    // here and there scree has run down over the step from the rock above, wider the farther it went
    if (rockAbove(map, s) && roll(50) < 0.14)
      for (let n = 0; n < 9; n++) {
        const down = 0.1 + 2.1 * roll(51 + n) ** 0.8,
          t = (roll(61 + n) - 0.5) * (0.35 + 0.5 * down),
          px = axis ? x + t : x + 0.4 + down,
          py = axis ? y + 0.4 + down : y + t,
          id = roll(71 + n) < 0.7 ? 'stones' : 'blocks';
        if (inside(map, Math.round(px), Math.round(py)) && offStream(map, px, py, 14))
          if (DRY.has(map.terrain[Math.round(py) * map.w + Math.round(px)]))
            out.push({
              ...{ id: `land_stone/${id}`, x: px, y: py, foam: false },
              scale: 0.36 + 0.34 * roll(81 + n),
            });
      }
    // here and there a run of stones or a clump of low pines covers a stretch of two or three steps
    const cover = stands || far ? 1 : roll(110);
    if (cover < 0.15) {
      const pines = cover < 0.05;
      for (let n = 0; n < (pines ? 4 : 13); n++) {
        const down = -0.3 + (pines ? 1.5 : 2.6) * ((n + roll(111 + n)) / (pines ? 4 : 13)),
          t = (roll(125 + n) - 0.5) * (pines ? 0.7 : 0.5 + 0.35 * down),
          px = axis ? x + t : x + 0.5 + down,
          py = axis ? y + 0.5 + down : y + t,
          k = Math.round(py) * map.w + Math.round(px);
        if (!inside(map, Math.round(px), Math.round(py)) || !DRY.has(map.terrain[k])) continue;
        if (!offStream(map, px, py, 14)) continue;
        out.push({
          id: `land_stone/${pines ? 'dwarf_pine' : n % 4 ? 'stones' : 'blocks'}`,
          ...{ x: px, y: py, foam: false },
          scale: pines ? 0.75 + 0.35 * roll(140 + n) : 0.34 + 0.36 * roll(140 + n),
        });
      }
    }
    // stones and low growth sit on its edge, more of them on some steps than on others
    const lined = surfaceNoise(wx / 2.1 + s.hi * 3.1, wy / 2.1, map.seed + 5463) - 0.36;
    for (let n = 0; n < 3; n++)
      if (!stands && roll(90 + n) < (low ? 0.5 : 1.5) * lined)
        put(
          roll(93 + n) < 0.12 * (s.hi < 12 ? 1 : 0.4)
            ? GROWN[Math.floor(roll(96 + n) * GROWN.length)]
            : n % 2
              ? 'sunk_blocks'
              : 'stones',
          (n - 1) * 0.33 + 0.24 * (roll(99 + n) - 0.5),
          -0.34 - 0.08 * roll(102 + n),
          0.4 + 0.3 * roll(105 + n),
          s.hi,
        );
    // small stones half sunk in the grass below the banks, of three sizes, most right by the masses
    const many = low ? 0 : over > -0.02 ? 2 : over > -0.09 ? 1 : 0;
    for (let n = 0; n < many; n++) {
      if (roll(12 + n) > 0.66) continue;
      const size = roll(20 + n);
      put(
        SUNK[Math.floor(SUNK.length * roll(14 + n))],
        (roll(16 + n) - 0.5) * 1.05,
        0.34 + 0.42 * roll(18 + n),
        size < 0.5 ? 0.24 : size < 0.82 ? 0.38 : 0.56,
      );
    }
  }
  return out;
}

/** The most tiles of a level that stands up by itself and is a knoll. */
const KNOLL = 4;
/** A few tiles that stand up by themselves on stony land: low rock and what grows round it, and no wedge of turf. */
function knollAt(map: GameMap, x: number, y: number): IslePiece[] {
  const level = levelAt(map, x, y);
  if (level < 1 || !DRY.has(map.terrain[y * map.w + x])) return [];
  // on stony land, though its own ground may be the grass of a hill
  const stony = [-1, 1].some((d) =>
    [y * map.w + x + d, (y + d) * map.w + x].some((k) =>
      [Terrain.Rock, Terrain.Mountain].includes(map.terrain[k]),
    ),
  );
  if (!stony) return [];
  // all of the level that hangs together, given up when it is more than a knoll
  const all = [[x, y]];
  for (let n = 0; n < all.length; n++)
    for (const [a, b] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      const nx = all[n][0] + a,
        ny = all[n][1] + b;
      if (!inside(map, nx, ny)) return [];
      if (levelAt(map, nx, ny) < level || all.some(([p, q]) => p === nx && q === ny)) continue;
      all.push([nx, ny]);
      if (all.length > KNOLL) return [];
    }
  // it is asked at each of them: the nearest to the camera has the rock
  const front = all.reduce((p, q) => (q[0] + q[1] + q[0] / 99 > p[0] + p[1] + p[0] / 99 ? q : p));
  if (front[0] !== x || front[1] !== y) return [];
  const roll = (n: number) =>
      hash2(x + map.originX + n * 17, y + map.originY - n * 5, map.seed + 5467),
    at = (id: string, a: number, b: number, scale: number): IslePiece => ({
      ...{ id: `land_stone/${id}`, x: x + a, y: y + b, foam: false },
      scale,
    });
  return [
    at('apron', 0.1, 0.1, 0.3),
    at(roll(1) < 0.5 ? 'sunk_crag_table' : 'sunk_crag_run_l', 0.12, 0.08, 0.56 + 0.1 * roll(2)),
    at('dwarf_pine', -0.3, 0.12, 0.8),
    at('blocks', 0.34, 0.3, 0.5),
    at('stones', 0.05, 0.42, 0.55),
  ];
}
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
      if (roll(0) < 0.5) continue;
      // beside the bed, its foot by the foot of the step
      const l = side * (1.32 + 0.3 * roll(1)),
        o = 0.5 + 0.1 + 0.3 * roll(2),
        px = x + (axis ? l : o),
        py = y + (axis ? o : l),
        tx = Math.round(px),
        ty = Math.round(py);
      if (!inside(map, tx, ty) || !DRY.has(map.terrain[ty * map.w + tx])) continue;
      if (!backed(map, tx, ty)) continue;
      const climate = climateAtIndex(map, ty * map.w + tx);
      if (climate === Biome.Mesa || climate === Biome.Desert) continue;
      const k = wx + 2 * wy + (side > 0 ? 2 : 0) + axis,
        id = WALLS[((k % WALLS.length) + WALLS.length) % WALLS.length],
        scale = (((s.hi - s.lo) * STEP + 16 * (o - 0.5) + 9) / 40) * (0.95 + 0.3 * roll(3));
      if (!offStream(map, px, py, WIDE[id] * scale)) continue;
      out.push({ id: `land_stone/${id}`, x: px, y: py, foam: false, scale });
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
  if (DEFAULT_RELIEF.crags && DRY.has(map.terrain[i]))
    for (let dy = -CRAG_REACH; dy <= CRAG_REACH; dy++)
      for (let dx = -CRAG_REACH; dx <= CRAG_REACH; dx++) {
        if (!inside(map, x + dx, y + dy)) continue;
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2) {
          take(wallsAt(map, x + dx, y + dy));
          take(stepRock(map, x + dx, y + dy));
        }
        take(cragsAt(map, x + dx, y + dy));
      }
  if (DEFAULT_RELIEF.crags) take(knollAt(map, x, y));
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
