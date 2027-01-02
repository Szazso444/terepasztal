/**
 * Which wood grows where: stretches of some fifteen tiles of oak, birch, beech or a mixed wood. The
 * ground (forest.ts), what grows on it (places/forest.ts) and the pictures of the map's own trees
 * (`woodland`) all ask here, so a birch wood has its light grass and a beech wood its copper leaves.
 * A function of the world's position alone, and picture only: the map's trees stay what they are.
 */
import { hash2 } from '../../engine/rng';
import {
  Biome,
  Terrain,
  climateAtIndex,
  type GameMap,
  type PropInstance,
  type PropKind,
} from '../../world/tiles';
import type { Season } from '../../sim/weather';
import { TREE_SCALE } from '../assetScale';
import { levelAt } from '../../world/elevation';
import { surfaceNoise } from '../terrainMaterials';
import type { IslePiece } from '../isle';

export type Wood = 'oak' | 'birch' | 'beech' | 'mixed';

/** The draws of the places of the flowers, of the thickets and of what gathers in a clearing. */
const FLOWERS = 3697,
  THICKETS = 4308,
  HEARTS = 4724;
/** Tiles across a stretch of birch and of beech. */
const BIRCH_ACROSS = 15,
  BEECH_ACROSS = 18;
const spread = (n: number) => Math.max(-1, Math.min(1, (n - 0.5) * 3.4));

/** How far into a birch and into a beech wood a point of the world lies: above 0 it is in one, to 1. */
export function woodsAt(wx: number, wy: number) {
  const bend = (surfaceNoise(wx / 5, wy / 5, 3319) - 0.5) * 0.3,
    birch = spread(surfaceNoise(wx / BIRCH_ACROSS + bend, wy / BIRCH_ACROSS - bend, 3301)) - 0.24,
    beech = spread(surfaceNoise(wx / BEECH_ACROSS - bend, wy / BEECH_ACROSS + bend, 3307)) - 0.22;
  // where both would grow the birch has the ground
  return { birch, beech: Math.min(beech, -birch * 1.5) };
}
/**
 * Patches of something: 1 in the middle of one to 0 at its edge, somewhere in every square of `apart`
 * tiles, some twice `least` tiles wide and more, and bare ground between.
 */
function patchAt(wx: number, wy: number, apart: number, least: number, seed: number) {
  let most = 0;
  const cx = Math.round(wx / apart),
    cy = Math.round(wy / apart);
  // the squares that meet at the nearest corner
  for (let y = cy - 1; y <= cy; y++)
    for (let x = cx - 1; x <= cx; x++) {
      const at = (k: number) => hash2(x * 5 + k, y * 5 - k, seed),
        dx = wx - (x + 0.05 + 0.9 * at(0)) * apart,
        dy = wy - (y + 0.05 + 0.9 * at(1)) * apart;
      most = Math.max(most, 1 - Math.hypot(dx, dy) / (least + 0.8 * at(2)));
    }
  return Math.min(1, most * 1.7);
}
/** The drifts of white flowers on a forest country's open ground: few, and each of an uneven form, with arms and bays. */
export const flowersAt = (wx: number, wy: number) => {
  const ragged =
    1.3 * (surfaceNoise(wx / 1.6 + 5, wy / 1.6 - 3, 3701) - 0.5) +
    0.8 * (surfaceNoise(wx / 0.7 - 9, wy / 0.7 + 4, 3703) - 0.5);
  return Math.max(0, Math.min(1, patchAt(wx, wy, 8, 1.5, FLOWERS) * 1.15 + ragged - 0.15));
};
/** Where the open ground of a forest country is rich, 1, and where it is calm grass, 0: stretches of some six tiles. */
export const richAt = (wx: number, wy: number) => {
  const t = Math.max(
    0,
    Math.min(1, (surfaceNoise(wx / 4.6 + 31, wy / 4.6 - 17, 3767) - 0.47) / 0.13),
  );
  return t * t * (3 - 2 * t);
};
/** The thickets that grow over the steps of its ground: each covers all the lines of one that lie close. */
export const thicketAt = (wx: number, wy: number) => patchAt(wx, wy, 5, 1.5, THICKETS);
/** Where in a clearing its plants gather, so that the grass round them is calm. */
export const heartAt = (wx: number, wy: number) => patchAt(wx, wy, 9, 1.1, HEARTS);
export function woodAt(wx: number, wy: number): Wood {
  const { birch, beech } = woodsAt(wx, wy);
  if (birch > 0) return 'birch';
  if (beech > 0) return 'beech';
  return surfaceNoise(wx / 12 + 3.7, wy / 12 + 8.1, 3313) > 0.47 ? 'oak' : 'mixed';
}

const own = (...names: string[]) => names.map((name) => `land_forest/${name}`);
// three of the oaks and five of the beeches are for a wood's rim (`LONE`)
const OAK = own('oak_r', 'oak_s', 'oak_t', 'oak_h', 'oak_l', 'oak_m', 'oak_n', 'oak_o'),
  BEECH = own(
    ...['beech_q', 'beech_r', 'beech_s', 'beech_t', 'beech_u'],
    ...['beech_y', 'beech_l', 'beech_m', 'beech_n', 'beech_o', 'beech_p'],
  ),
  /**
   * Trees in the light of an open field: deep in a wood their many bright leaves run together, and their
   * pale trunks shine through the crowns before them.
   */
  LONE: ReadonlySet<string> = new Set([...OAK.slice(0, 3), ...BEECH.slice(0, 5)]),
  BIRCH = own('birch_w', 'birch_tall', 'birch_x'),
  MAPLE = own('maple_w', 'maple_x');
/**
 * Painted at the size they stand at: two texels to a pixel at the sharp scale, so each leaf is as sharp as the
 * grass beside it. They are drawn at no other size and no other width.
 */
export const NATIVE =
  /^land_forest\/(oak_[hklmnorst]|beech_[klmnopqrstuxyz]|birch_[wxy]|maple_[twxyz]|birch_(tall|side)|beech_glade|\w+_king)$/;
/** Young trees, each of another height than the next ones in the list: tiles beside each other never have the same. */
const YOUNG = own('beech_x', 'maple_z', 'beech_y', 'birch_y', 'maple_t', 'maple_y'),
  BESIDE = own('shrub_hazel_b', 'shrub_bramble', 'shrub_haw', 'shrub_hazel');
/**
 * Young tree `id`, sown at (px, py) of tile (x, y), and what came up with it. Under a wood it stands alone. Out in
 * the open a single one looks like a pin in the ground: half of them are not there, and each of the others has a
 * second one of another height beside it and a bush at its foot. Null where there is none.
 */
export function company(
  s: { wx: number; wy: number; wood: number; grove: number },
  id: string,
  k: number,
  px: number,
  py: number,
  x: number,
  y: number,
  roll: (k: number) => number,
): IslePiece[] | null {
  const tree = (id: string, x: number, y: number): IslePiece => ({
      id,
      x,
      y,
      foam: false,
      scale: 1,
    }),
    of = (n: number) => YOUNG[(((s.wx + 2 * s.wy + n) % 6) + 6) % 6],
    small = id.endsWith('maple_z');
  // (the sapling of a hem stays a sapling)
  if (s.wood || s.grove > 0.3) return [tree(small ? id : of(k), px, py)];
  // none in the calm of a meadow
  if (roll(6) < 0.5 || richAt(s.wx, s.wy) < 0.5) return null;
  const near = (v: number, at: number) => Math.max(at - 0.2, Math.min(at + 0.2, v)),
    ax = near(px, x),
    ay = near(py, y),
    m = roll(5) < 0.5 ? 1 : -1,
    far = 0.2 + 0.08 * roll(4);
  return [
    tree(of(k), ax, ay),
    tree(of(k + 1), ax + far * m, ay - 0.18 * m),
    {
      ...tree(BESIDE[Math.floor(roll(1) * BESIDE.length)], ax - 0.25 * m, ay + 0.26 * m),
      scale: 0.6 + 0.35 * roll(4),
      flip: m < 0,
    },
  ];
}
/** What each wood grows, by its share: all of it painted by one hand, each tree in several shapes. */
const GROWS: Record<Wood, readonly [number, readonly string[]][]> = {
  oak: [
    [0.8, OAK],
    [0.9, BEECH],
    [1, MAPLE],
  ],
  birch: [
    [0.84, BIRCH],
    [0.94, MAPLE],
    [1, OAK],
  ],
  beech: [
    [0.82, BEECH],
    [0.92, OAK],
    [1, BIRCH],
  ],
  mixed: [
    [0.36, OAK],
    [0.64, BEECH],
    [0.86, BIRCH],
    [1, MAPLE],
  ],
};
/** The same trees as they stand behind others, in their shade. */
const SHADED: Readonly<Record<string, readonly string[]>> = {
  oak: own('oak_k'),
  beech: own('beech_k'),
  birch: own('birch_x'),
};
/** The old trees that rise over a wood. */
const OLD: Readonly<Record<string, string>> = {
  oak: 'land_forest/oak_king',
  beech: 'land_forest/beech_king',
};
/** The scale they are drawn at: half a world px to two texels. */
const NATIVE_SCALE = 1;
const SHRUBS = own('shrub_hazel', 'shrub_haw', 'shrub_hazel_b', 'shrub_bramble');
const TREES: ReadonlySet<PropKind> = new Set<PropKind>([
  ...(['oak', 'tree', 'birch', 'pine', 'beech', 'maple', 'poplar'] as const),
]);
/** Every painted picture of its own a wood shows for something of the map's. */
export const WOOD_TREES = [
  ...new Set([
    ...Object.values(GROWS).flatMap((l) => l.flatMap(([, names]) => names)),
    ...Object.values(SHADED).flat(),
    ...Object.values(OLD),
    ...SHRUBS,
    ...own('moss_stones'),
  ]),
];

/** How something of the map's own looks in a wood: its kind and picture, its size and build, turned about or not. */
export interface Grown {
  kind: string;
  key: string;
  size: number;
  flip: boolean;
  /** how much wider than high it stands, against its picture */
  wide: number;
}
/** How much of the light each kind takes, of red, green and blue, and how the light of a season falls into a wood. */
const KIND_TONE: Readonly<Record<string, readonly [number, number, number]>> = {
    oak: [1, 1, 0.94],
    beech: [0.97, 0.97, 0.9],
  },
  /** how much darker the last tree of a wood is than the first, and how much bluer */
  DEPTH: Readonly<Record<Season, readonly [dark: number, blue: number]>> = {
    spring: [0.28, 0.17],
    summer: [0.3, 0.2],
    // the crowns' own colours tell them apart then, and a blue light would make mud of gold
    autumn: [0.26, 0.04],
    winter: [0.13, 0],
  };
/**
 * How far back in its wood the tree `p` on tile (x, y) stands, 0 to 1: behind others as the camera sees it,
 * and to the right of others, which the light has passed through first. Beside each other two are never alike.
 */
export function shadeIn(map: GameMap, x: number, y: number, p: PropInstance) {
  const wood = (dx: number, dy: number) =>
      x + dx >= 0 &&
      y + dy >= 0 &&
      x + dx < map.w &&
      y + dy < map.h &&
      map.terrain[(y + dy) * map.w + x + dx] === Terrain.Forest
        ? 1
        : 0,
    wx = x + map.originX,
    wy = y + map.originY;
  return Math.max(
    0,
    Math.min(
      1,
      0.24 * wood(1, 1) +
        0.16 * wood(2, 2) +
        0.16 * wood(-1, 1) +
        0.1 * wood(-2, 2) +
        // along a row they step from lighter to darker and back
        0.24 * ((wx + wy) & 1) +
        0.2 * (hash2(wx * 3 + (p.ox > 0 ? 1 : 0), wy * 3, 3343) - 0.5),
    ),
  );
}
/** How far round a wood it is asked what country this is, tiles, and the share of the forest's light it has abroad. */
const OVER = 8,
  ABROAD = 1 / 3;
/**
 * How much of the light of a forest country falls in the wood on tile (x, y): all of it there, a third in a wood of
 * another country (or a patch of forest in it), which would be a dark patch beside its light meadows, and over the
 * border from one to the other within some four tiles.
 */
export function depthAt(map: GameMap, x: number, y: number) {
  let all = 0,
    own = 0;
  for (let b = y - OVER; b <= y + OVER; b += 4)
    for (let a = x - OVER; a <= x + OVER; a += 4) {
      if (a < 0 || b < 0 || a >= map.w || b >= map.h) continue;
      if (map.terrain[b * map.w + a] === Terrain.Water) continue;
      all++;
      if (climateAtIndex(map, b * map.w + a) === Biome.Forest) own++;
    }
  const t = Math.max(0, Math.min(1, (own / Math.max(1, all) - 0.5) / 0.22));
  return ABROAD + (1 - ABROAD) * t * t * (3 - 2 * t);
}
/** Whether the wood on tile (x, y) has less than half of the forest's light. */
const isAbroad = (map: GameMap, x: number, y: number) => depthAt(map, x, y) < 0.5;
/** The tint of a tree of a wood, `shade` (`shadeIn` by `depthAt`) of the way back in it. */
export function woodTint(kind: string, shade: number, season: Season) {
  const own = KIND_TONE[kind],
    [dark, blue] = DEPTH[season],
    // a birch lets the light through
    k = own ? shade : 0.5 * shade,
    light = 1 - dark * k,
    green = season === 'summer' || season === 'spring';
  return [1 - blue * k, 1 - 0.25 * blue * k, 1]
    .map((v, c) => Math.round(255 * Math.min(1, light * v * (own && green ? own[c] : 1))))
    .reduce((sum, v) => sum * 256 + v, 0);
}
/** Whether (wx, wy) is the one tile of its nine where a tree may be that wants room: two such are never side by side. */
const aloneIn = (wx: number, wy: number) => {
  const at = Math.floor(4 * hash2(Math.floor(wx / 3), Math.floor(wy / 3), 3347));
  return ((wx % 3) + 3) % 3 === (at & 1) && ((wy % 3) + 3) % 3 === at >> 1;
};
/**
 * What tree, bush or boulder `p` on world tile (wx, wy) of a forest country looks like: one of its
 * wood's. `behind` says that wood stands before it on the camera's side, `deep` how much of the
 * land round it is wood: the rim is low, and within some crowns rise over the others. `abroad` is a wood in another
 * country, lighter: no old trees with their broad shade stand there, and none of the dark ones. Anything else keeps its own.
 */
export function woodland(
  wx: number,
  wy: number,
  p: PropInstance,
  behind = false,
  deep = 0.5,
  abroad = false,
): Grown {
  const roll = (k: number) =>
    hash2(Math.round(wx * 7 + p.ox * 50) + k * 13, Math.round(wy * 7 + p.oy * 50) - k * 5, 3323);
  // beside each other they step on through the shapes: no tree has its like next to it but by a rare draw
  const shapeOf = (n: number) => {
    const at = wx + 3 * wy + (p.ox + p.oy > 0 ? 2 : 0) + (roll(1) < 0.2 ? 1 : 0);
    return ((at % n) + n) % n;
  };
  if (TREES.has(p.kind)) {
    const r = roll(0),
      wood = woodAt(wx, wy),
      // deep among oaks no pale trunk stands between their roots
      all =
        wood === 'oak' && deep > 0.7 && r < 0.72
          ? OAK
          : GROWS[wood].find(([share]) => r < share)![1],
      names = deep > 0.7 ? all.filter((n) => !LONE.has(n)) : all,
      name = names[shapeOf(names.length)],
      kind = name.slice(12).split('_')[0],
      // (an old beech has a crown to the ground: two side by side would be one mound of leaves)
      old =
        !abroad &&
        deep > 0.7 &&
        (wood === 'beech' ? aloneIn(wx, wy) && roll(6) < 0.5 : roll(6) < 0.12),
      dark = !abroad && behind && SHADED[kind] && roll(2) < 0.36,
      shown =
        old && OLD[kind] ? OLD[kind] : dark ? SHADED[kind][shapeOf(SHADED[kind].length)] : name;
    if (NATIVE.test(shown))
      return { kind, key: shown, size: NATIVE_SCALE / TREE_SCALE, flip: false, wide: 1 };
    return {
      kind,
      key: shown,
      size: 0.6 + 0.29 * roll(3) + 0.12 * deep + (old ? 0.5 : 0),
      // the light falls on all from one side: only a birch, which is lit through, may stand the other way
      flip: kind === 'birch' && roll(4) < 0.5,
      // two alike that stand a tile or two apart are never of one build
      wide: ((wx + wy) & 1 ? 0.87 : 1.08) + 0.12 * (roll(7) - 0.5),
    };
  }
  const plain = { size: 1, flip: false, wide: 1 };
  if (p.kind === 'bush')
    return {
      ...plain,
      kind: 'bush',
      key: SHRUBS[Math.floor(roll(1) * SHRUBS.length)],
      size: 0.62 + 0.4 * roll(3),
      flip: roll(4) < 0.5,
    };
  if (p.kind === 'boulder')
    return { ...plain, kind: p.kind, key: 'land_forest/moss_stones', size: 0.8 + 0.4 * roll(3) };
  return { ...plain, kind: p.kind, key: `props/${p.kind}_${p.variant}` };
}

/**
 * Whether small thing `p` of the map's on tile (x, y) is left out of the picture: a sawn stump where a
 * wood ends, on either side of its edge. Deer graze there, and one behind a deer sat on its head.
 */
export function atRim(map: GameMap, x: number, y: number, p: PropInstance) {
  if (p.kind !== 'stump') return false;
  const wood = (a: number, b: number) => map.terrain[b * map.w + a] === Terrain.Forest,
    here = wood(x, y);
  for (let b = Math.max(0, y - 1); b <= Math.min(map.h - 1, y + 1); b++)
    for (let a = Math.max(0, x - 1); a <= Math.min(map.w - 1, x + 1); a++)
      if (wood(a, b) !== here) return true;
  return false;
}
/**
 * Whether tree `p` on tile (x, y) is left out of the picture: the third of three in a wood, and deep
 * in it the second too. Its crown would only fill the gap between the others, where the dark of the
 * floor parts them. Here and there a tile stays open, down to the trunks behind it.
 */
export function crowded(map: GameMap, x: number, y: number, p: PropInstance) {
  const i = y * map.w + x,
    list = map.props.get(i);
  if (map.terrain[i] !== Terrain.Forest || !TREES.has(p.kind) || !list) return false;
  if (!woodlandAt(map, x, y, p)) return false;
  const at = list.filter((q) => TREES.has(q.kind)).indexOf(p);
  // a wood in another country is a closed stand, with no openings
  if (isAbroad(map, x, y)) return at > 1;
  return (
    at > 1 ||
    opening(map, x, y) ||
    parted(map, x, y) ||
    (at > 0 && (deepIn(map, x, y) || woodBefore(map, x, y)))
  );
}
/** Tiles from one gap to the next, and how long each is. */
const GAPS = 4,
  LONG = 3;
/**
 * Whether tile (x, y) of a stand of some size is left open so that the trunks and forks behind it show: one in six,
 * never two beside each other and in no line.
 */
const parted = (map: GameMap, x: number, y: number) => {
  const wx = x + map.originX,
    wy = y + map.originY;
  return (
    woodRound(map, x, y) >= 6 &&
    (wy & 1) === 0 &&
    ((wx % 3) + 3) % 3 === (hash2(Math.floor(wx / 3), wy, 3361) < 0.5 ? 0 : 1)
  );
};
/**
 * Where tree `p` of a wood stands on tile (x, y), from its middle, tiles. The map sets them about the middle of
 * every tile, and a stand of them shows its rows from above: each is moved by its own draw, and within a tile that
 * has a step beside it, or a line, it stays where it was.
 */
export function footOf(map: GameMap, x: number, y: number, p: PropInstance) {
  const i = y * map.w + x;
  if (
    map.terrain[i] !== Terrain.Forest ||
    Math.max(Math.abs(p.ox), Math.abs(p.oy)) > 0.37 ||
    !TREES.has(p.kind) ||
    !woodlandAt(map, x, y, p)
  )
    return { ox: p.ox, oy: p.oy };
  const level = levelAt(map, x, y);
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    const a = x + dx,
      b = y + dy;
    if (a < 0 || b < 0 || a >= map.w || b >= map.h || levelAt(map, a, b) !== level)
      return { ox: p.ox, oy: p.oy };
  }
  const roll = (k: number) =>
      hash2((x + map.originX) * 11 + k, (y + map.originY) * 11 + Math.round(p.ox * 90), 3359 + k),
    moved = (v: number, k: number) =>
      Math.max(-0.46, Math.min(0.46, v * 0.6 + (roll(k) - 0.5) * 0.8));
  return { ox: moved(p.ox, 1), oy: moved(p.oy, 2) };
}
/** With wood on every side of it, or on all but one. */
const deepIn = (map: GameMap, x: number, y: number) => woodRound(map, x, y) >= 8;
/**
 * Whether tile (x, y), deep in a wood, is one of those left open: there the light comes down to the
 * floor. Every square of `GAPS` tiles has one gap, `LONG` tiles toward the camera, as the crowns
 * before a single tile would close over it.
 */
function opening(map: GameMap, x: number, y: number) {
  const wx = x + map.originX,
    wy = y + map.originY,
    cx = Math.floor(wx / GAPS),
    cy = Math.floor(wy / GAPS),
    at = (k: number) => Math.floor(hash2(cx * 3 + k, cy * 3 - k, 3331) * (GAPS - LONG + 1)),
    along = wx - cx * GAPS - at(0);
  return along >= 0 && along < LONG && wy - cy * GAPS - at(1) === along && deepIn(map, x, y);
}
/** Whether wood stands right before tile (x, y), toward the camera: its crowns hide most of what is on it. */
const woodBefore = (map: GameMap, x: number, y: number) =>
  x + 1 < map.w && map.terrain[(y + 1) * map.w + x + 1] === Terrain.Forest;
/** How many of the nine tiles round tile (x, y), its own with them, are wood. */
function woodRound(map: GameMap, x: number, y: number) {
  let wood = 0;
  for (let b = Math.max(0, y - 1); b <= Math.min(map.h - 1, y + 1); b++)
    for (let a = Math.max(0, x - 1); a <= Math.min(map.w - 1, x + 1); a++)
      if (map.terrain[b * map.w + a] === Terrain.Forest) wood++;
  return wood;
}
/** The countries whose woods are these. A forest country has them on its open ground too. */
const WOODED: ReadonlySet<number> = new Set([Biome.Plains, Biome.Mountain, Biome.Ocean]);
/** What `p` on map tile (x, y) looks like in a wood, or null where the map's own picture stays. */
export function woodlandAt(map: GameMap, x: number, y: number, p: PropInstance): Grown | null {
  const i = y * map.w + x,
    climate: number = climateAtIndex(map, i);
  if (climate !== Biome.Forest && !(map.terrain[i] === Terrain.Forest && WOODED.has(climate)))
    return null;
  const behind = x + 1 < map.w && map.terrain[i + map.w + 1] === Terrain.Forest;
  return woodland(
    ...([x + map.originX, y + map.originY, p, behind] as const),
    woodRound(map, x, y) / 9,
    isAbroad(map, x, y),
  );
}
