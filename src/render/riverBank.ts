/**
 * What stands along rivers and lake shores: rocks on the waterline and in the shallows, reeds and
 * ferns between them, flowering shrubs a little up the bank, and gaps where the grass runs down to
 * the water (public/assets/loading-1.png). Picture only: decided from the world seed and position,
 * so a map that grows moves nothing, and read off the painter's own waterline (`paintedWater`).
 */
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Biome, isArid, Terrain, type GameMap } from '../world/tiles';
import { onWall } from './scatter';
import { onSea } from './seaRocks';
import { paintedWater, surfaceNoise } from './terrainMaterials';
import { channelsOf, isRiver } from './waterPaint';

export interface BankContext {
  /** Track, a road, a station, a building, a site or placed decor stands on the tile. */
  occupied(x: number, y: number): boolean;
  /** Paved town ground. */
  paved(x: number, y: number): boolean;
  /** A bridge deck crosses the tile. */
  deck(x: number, y: number): boolean;
}

export interface BankPiece {
  /** the piece's name in the `banks` atlas group */
  id: string;
  /** map point of its footing, in tiles */
  x: number;
  y: number;
  /** it stands in water, with a ring of foam */
  foam: boolean;
  /** its size against the picture's; 1 when left out */
  scale?: number;
  /** how much of it shows, of what lies below the water; 1 when left out */
  shows?: number;
  /** its picture is in this atlas group and not in `banks` */
  sheet?: 'searocks';
}

/** Pieces tall enough to hide a train if they stand in front of a deck. */
export const TALL: ReadonlySet<string> = new Set([
  'outcrop',
  'rock_l',
  'run_x5',
  'run_y5',
  'run_x6',
  'run_y6',
  'split',
  'ledge',
  'stones_reed',
  'reed_cattail',
  'reed_grass',
]);

/** Half the footing of a piece in tiles, along both axes: what must be free round its point. */
const reach = (id: string) =>
  id.startsWith('run_') ? 0.36 : /^(reed|fern)/.test(id) ? 0.14 : id === 'rock_s' ? 0.16 : 0.24;

/** Groups of stones, and those with plants between them, which stand on green land only. */
const GROUPS = ['cluster', 'rock_l', 'pair', 'trio', 'slab', 'split', 'pebbles', 'ledge'];
const OVERGROWN = ['stones_flower', 'stones_reed', 'stones_fern'];
const SINGLES = ['rock_s', 'rock_m', 'boulder', 'pebbles'];
/** Blocks at the foot of a bridge: none tall enough to hide what crosses it. */
const FOOTING = ['trio', 'pair', 'cluster', 'boulder', 'rock_m'];
/** What grows on the marsh's own banks: a stand of reeds, and the sedge round it. */
const MARSH_STAND = ['reeds_a', 'reeds_b', 'reeds_d', 'reeds_e', 'cattail_wide', 'reeds_c'].map(
    (id) => `land_swamp/${id}`,
  ),
  MARSH_RIM = ['sedge', 'sedge_small', 'sedge', 'cattail', 'sedge_small', 'iris'].map(
    (id) => `land_swamp/${id}`,
  );
const AFLOAT = ['rock_s', 'rock_s', 'boulder', 'pair', 'slab', 'pebbles'];
const pick = (list: readonly string[], r: number) => list[Math.floor(r * list.length)];

/** Lattice steps per tile the waterline is looked for on. */
const STEPS = 6;
const N8 = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const));

interface ShorePoint {
  x: number;
  y: number;
  /** unit normal toward the land */
  nx: number;
  ny: number;
}

const inside = (map: GameMap, x: number, y: number) => x >= 0 && y >= 0 && x < map.w && y < map.h;
const terrainOf = (map: GameMap, x: number, y: number) =>
  inside(map, x, y) ? (map.terrain[y * map.w + x] as Terrain) : null;

/** Whether tile (x, y) can hold a part of a shore: water, or land beside it. */
function byWater(map: GameMap, x: number, y: number) {
  return N8.some(([dx, dy]) => terrainOf(map, x + dx, y + dy) === Terrain.Water);
}

/** Is map point (x, y) painted as water? Off the map nothing is. */
export function wetAt(map: GameMap, x: number, y: number, ctx: Pick<BankContext, 'paved'>) {
  const tx = Math.round(x),
    ty = Math.round(y);
  return inside(map, tx, ty) && paintedWater(map, x, y, ctx.paved(tx, ty)) >= 0.5;
}

/** The points of the painted waterline that lie on tile (x, y). */
export function shorePoints(map: GameMap, x: number, y: number, ctx: BankContext): ShorePoint[] {
  const at = (i: number) => -0.5 + (i + 0.5) / STEPS;
  const wet: boolean[] = [];
  for (let j = -1; j <= STEPS; j++)
    for (let i = -1; i <= STEPS; i++) wet.push(wetAt(map, x + at(i), y + at(j), ctx));
  const read = (i: number, j: number) => wet[(j + 1) * (STEPS + 2) + i + 1];
  const out: ShorePoint[] = [];
  for (let j = 0; j < STEPS; j++)
    for (let i = 0; i < STEPS; i++) {
      const here = read(i, j);
      for (const [di, dj] of [
        [1, 0],
        [0, 1],
      ]) {
        if (read(i + di, j + dj) === here) continue;
        const px = at(i) + di / STEPS / 2,
          py = at(j) + dj / STEPS / 2;
        if (Math.abs(px) >= 0.5 || Math.abs(py) >= 0.5) continue;
        // toward the land: away from the water of the lattice round the crossing
        let nx = 0,
          ny = 0;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++)
            if (read(i + a, j + b)) {
              nx -= a;
              ny -= b;
            }
        const len = Math.hypot(nx, ny);
        if (len) out.push({ x: x + px, y: y + py, nx: nx / len, ny: ny / len });
      }
    }
  return out;
}

/** The climate and ground of a bank, read on its land side. */
function groundOf(map: GameMap, p: ShorePoint) {
  const x = Math.max(0, Math.min(map.w - 1, Math.round(p.x + p.nx * 0.45))),
    y = Math.max(0, Math.min(map.h - 1, Math.round(p.y + p.ny * 0.45))),
    i = y * map.w + x;
  const biome = (map.climate?.[i] ?? map.biome[i]) as Biome,
    terrain = map.terrain[i] as Terrain;
  return { biome, terrain };
}

/** The outer side of a river's bend: two legs round a corner, and the point away from it. */
function outerBend(legs: number, a: number, b: number) {
  if (![3, 6, 9, 12].includes(legs)) return false;
  const cx = legs & 2 ? 0.5 : -0.5,
    cy = legs & 4 ? 0.5 : -0.5;
  return Math.hypot(a - cx, b - cy) > 0.5;
}

/**
 * How rocky a shore is at world point (x, y), 0 to 1: heaps a few tiles long, the biggest stones in
 * their middle, and long stretches of bare bank between them. A quicker field alone set a stone
 * every tile or two, and a river seen from far off wore them as a string of beads.
 */
export function rockiness(x: number, y: number, seed: number): number {
  const slow = surfaceNoise(x * 0.21, y * 0.21, seed + 2113),
    quick = surfaceNoise(x * 0.62, y * 0.62, seed + 2111);
  return 0.49 + (0.68 * slow + 0.32 * quick - 0.5) * 1.55;
}

/**
 * The outer corners at the feet of the bridges just behind tile (x, y), on the camera's side: where
 * the last pillar of a deck stands and its line runs on over land. A bridge has blocks of stone
 * lying there, as in the loading pictures.
 */
export function bridgeFeet(x: number, y: number, ctx: Pick<BankContext, 'deck' | 'occupied'>) {
  const out: { x: number; y: number }[] = [];
  for (const s of [-1, 1]) {
    const ends = (bx: number, by: number, dx: number, dy: number) =>
      ctx.deck(bx, by) && !ctx.deck(bx + dx, by + dy) && ctx.occupied(bx + dx, by + dy);
    if (ends(x, y - 1, s, 0)) out.push({ x: x + s * 0.27, y: y - 0.24 });
    if (ends(x - 1, y, 0, s)) out.push({ x: x - 0.24, y: y + s * 0.27 });
  }
  return out;
}

/** The pieces standing on tile (x, y). */
export function bankFor(map: GameMap, x: number, y: number, ctx: BankContext): BankPiece[] {
  if (!inside(map, x, y) || !byWater(map, x, y)) return [];
  const i = y * map.w + x,
    terrain = map.terrain[i] as Terrain;
  if (terrain === Terrain.Ice || map.biome[i] === Biome.Ocean) return [];
  if (ctx.occupied(x, y) || ctx.paved(x, y) || ctx.deck(x, y) || onWall(map, x, y)) return [];
  if (map.props.get(i)?.some((p) => p.kind === 'wheat' || p.kind === 'coal' || p.kind === 'oil'))
    return [];
  const channels = channelsOf(map, 1);
  if (channels.falls.has(i)) return [];
  const points = shorePoints(map, x, y, ctx),
    feet = bridgeFeet(x, y, ctx);
  if (!points.length && !feet.length) return [];

  const wx = x + map.originX,
    wy = y + map.originY;
  const roll = (px: number, py: number, k: number) =>
    hash2(
      Math.round((px + map.originX) * 48),
      Math.round((py + map.originY) * 48),
      map.seed + 2101 + k,
    );
  // decks near: more stones beside a bridge, and only low ones in front of it
  let nearDeck = false;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      if (inside(map, x + dx, y + dy) && ctx.deck(x + dx, y + dy)) nearDeck = true;
  /** Whether a deck stands just behind the tile of (px, py), so a tall thing there would hide it. */
  const frontOfDeck = (px: number, py: number) => {
    const tx = Math.round(px),
      ty = Math.round(py);
    return [
      [-1, 0],
      [0, -1],
      [-1, -1],
    ].some(([dx, dy]) => inside(map, tx + dx, ty + dy) && ctx.deck(tx + dx, ty + dy));
  };
  let nearRock = false;
  for (const [dx, dy] of N8) {
    const t = terrainOf(map, x + dx, y + dy);
    if (t === Terrain.Rock || t === Terrain.Mountain) nearRock = true;
  }
  const river = isRiver(map, i),
    // dark rocks stand in the sea (seaRocks.ts), not the pale stones of the rivers
    sea = onSea(map, x, y);

  const open = (px: number, py: number) => {
    const tx = Math.round(px),
      ty = Math.round(py);
    return inside(map, tx, ty) && !ctx.occupied(tx, ty) && !ctx.paved(tx, ty) && !ctx.deck(tx, ty);
  };
  /** Whether the whole footing round (px, py), `rx` by `ry` either way, is free level ground. */
  const clear = (px: number, py: number, rx = 0, ry = rx) =>
    [-rx, rx].every((a) => [-ry, ry].every((b) => open(px + a, py + b))) &&
    levelAt(map, Math.round(px), Math.round(py)) === levelAt(map, x, y);

  const out: (BankPiece & { gap: number })[] = [];
  const free = (px: number, py: number, gap: number) =>
    out.every((o) => Math.hypot(o.x - px, o.y - py) >= (o.gap + gap) / 2);
  const add = (id: string, px: number, py: number, gap: number, foam: boolean) => {
    if ((TALL.has(id) || id.startsWith('shrub') || MARSH_STAND.includes(id)) && frontOfDeck(px, py))
      return false;
    const r = reach(id);
    const [rx, ry] = id.startsWith('run_x')
      ? [r, 0.18]
      : id.startsWith('run_y')
        ? [0.18, r]
        : [r, r];
    if (!clear(px, py, rx, ry) || !free(px, py, gap)) return false;
    out.push({ id, x: px, y: py, gap, foam });
    return true;
  };

  // the blocks at the foot of a bridge's end: pale ones on a river, a few low ones on sand
  for (const f of feet) {
    // on the bank only: in the water the pier stands alone
    if (wetAt(map, f.x, f.y, ctx) || wetAt(map, f.x + 0.13, f.y + 0.13, ctx)) continue;
    const sand = terrain === Terrain.Sand || map.biome[i] === Biome.Beach,
      list = sand ? FOOTING : [...FOOTING, 'stones_fern', 'stones_flower'];
    add(pick(list, roll(f.x, f.y, 8)), f.x, f.y, 0.5, false);
    if (sand || terrain === Terrain.Rock) continue;
    // and what grows beside them: reeds by the water, ferns further up the bank
    let grown = 0;
    for (const [dx, dy] of [
      [0.36, 0.02],
      [-0.36, 0.02],
      [0.02, 0.36],
      [0.02, -0.36],
      [0.3, 0.3],
    ]) {
      const [px, py] = [f.x + dx, f.y + dy];
      if (grown > 1 || Math.round(px) !== x || Math.round(py) !== y || wetAt(map, px, py, ctx))
        continue;
      const shore = [-0.22, 0.22].some(
          (d) => wetAt(map, px + d, py, ctx) || wetAt(map, px, py + d, ctx),
        ),
        q = roll(px, py, 9);
      if (add(shore ? (q < 0.55 ? 'reed_grass' : 'reed_cattail') : 'fern', px, py, 0.3, false))
        grown++;
    }
  }
  // the points in an order of their own, so what stands does not start from one corner
  const order = [...points].sort((a, b) => roll(a.x, a.y, 0) - roll(b.x, b.y, 0));
  let stones = 0,
    plants = 0,
    shrubs = 0;
  for (const p of order) {
    const { biome, terrain: ground } = groundOf(map, p);
    const desert = isArid(biome),
      sand = desert || ground === Terrain.Sand || biome === Biome.Beach,
      taiga = biome === Biome.Taiga,
      swamp = biome === Biome.Swamp;
    const PX = p.x + map.originX,
      PY = p.y + map.originY;
    let rock = rockiness(PX, PY, map.seed);
    if (nearRock) rock += 0.14;
    if (nearDeck) rock += 0.05;
    if (river && outerBend(channels.legs[i], p.x - x, p.y - y)) rock += 0.12;
    if (sand) rock -= 0.26;
    if (swamp) rock -= 0.12;
    if (taiga) rock -= 0.05;
    const green = surfaceNoise(PX * 0.85, PY * 0.85, map.seed + 2117);
    const r = roll(p.x, p.y, 1);
    // the ground just below a stone on screen: a ring of foam belongs on water only
    const foamAt = (px: number, py: number) =>
      wetAt(map, px + 0.13, py + 0.13, ctx) && wetAt(map, px, py, ctx);
    // a shore along y (land to its east or west) takes the runs along y
    const axis = Math.abs(p.nx) >= Math.abs(p.ny) ? 'y' : 'x';

    if (!sea && rock > 0.55 && stones < 2) {
      const off = -0.04,
        px = p.x + p.nx * off,
        py = p.y + p.ny * off;
      // a run lies only along a straight piece of shore
      const straight = [-0.36, 0.36].every((s) => {
        const qx = p.x + (axis === 'x' ? s : 0),
          qy = p.y + (axis === 'y' ? s : 0);
        return (
          clear(qx, qy) &&
          wetAt(map, qx - p.nx * 0.2, qy - p.ny * 0.2, ctx) &&
          !wetAt(map, qx + p.nx * 0.2, qy + p.ny * 0.2, ctx)
        );
      });
      const v = roll(p.x, p.y, 6),
        foam = foamAt(px, py);
      let id: string, gap: number;
      if (rock > 0.68 && straight && r < 0.2) {
        // loose lines of stones, now and then a row of blocks
        id = `run_${axis}${r < 0.07 ? (v < 0.7 ? 6 : 5) : v < 0.75 ? 4 : 3}`;
        gap = 0.85;
      } else if (!sand && (nearRock ? rock > 0.61 && r > 0.72 : rock > 0.68 && r > 0.9)) {
        id = v < 0.5 ? 'outcrop' : 'ledge';
        gap = 0.7;
      } else if (rock > 0.61) {
        const grown = !foam && !sand && !taiga && v < 0.45;
        id = grown ? pick(OVERGROWN, v / 0.45) : pick(GROUPS, r);
        gap = 0.55;
      } else {
        id = pick(SINGLES, v);
        gap = 0.45;
      }
      if (sand && r > 0.5) id = v < 0.5 ? 'rock_s' : 'pebbles';
      if (add(id, px, py, gap, foam)) stones++;
    }
    // a stone or two out in the shallows
    if (!sea && rock > 0.56 && !sand && roll(p.x, p.y, 2) < 0.1) {
      const d = 0.2 + roll(p.x, p.y, 3) * 0.1,
        px = p.x - p.nx * d,
        py = p.y - p.ny * d;
      const afloat = [
        [0, 0],
        [0.13, 0.13],
        [-0.12, 0],
        [0, -0.12],
      ].every(([a, b]) => wetAt(map, px + a, py + b, ctx));
      const id = pick(AFLOAT, r);
      if (afloat) add(id, px, py, 0.6, true);
    }
    if (desert || (sand && !swamp)) continue;
    if (swamp) {
      // the marsh comes down to the water in stands, sedge running back from them, with gaps between
      const stand = surfaceNoise(PX * 0.36, PY * 0.36, map.seed + 2119);
      // and in the gaps a tuft here and there, so that no bank is a ruled line
      if (plants < 7 && (stand > (sand ? 0.6 : 0.5) || (!sand && roll(p.x, p.y, 8) < 0.14))) {
        const q = roll(p.x, p.y, 4),
          back = 0.02 + 0.5 * roll(p.x, p.y, 5) ** 1.3,
          // up a bank that runs up the screen reeds would stand on each other's heads, as a post
          upright = Math.abs(p.nx - p.ny) > 1.15,
          tall = stand > 0.6 && back < 0.4 && q < (upright ? 0.12 : 0.6) && shrubs < 3,
          list = tall ? MARSH_STAND : MARSH_RIM,
          i = Math.round(p.y + p.ny * back) * map.w + Math.round(p.x + p.nx * back);
        if (
          // not over into the next country
          (map.climate?.[i] ?? map.biome[i]) === Biome.Swamp &&
          add(
            pick(list, tall ? (q / 0.12) % 1 : (q * 7) % 1),
            p.x + p.nx * back,
            p.y + p.ny * back,
            tall ? 0.24 : 0.2,
            false,
          )
        ) {
          plants++;
          if (tall) shrubs++;
        }
      }
      continue;
    }
    // reeds and ferns at the water's edge
    if (green > (taiga ? 0.62 : 0.47) && plants < 3) {
      const q = roll(p.x, p.y, 4),
        id = q < 0.3 ? 'reed_grass' : q < (taiga ? 0.6 : 0.72) ? 'reed_cattail' : 'fern',
        d = id === 'fern' ? 0.14 : 0.04;
      if (add(id, p.x + p.nx * d, p.y + p.ny * d, 0.36, false)) plants++;
    }
    // flowering shrubs a little up the bank
    if (!taiga && shrubs < 1 && green < 0.56 && roll(p.x, p.y, 5) < 0.2) {
      const px = p.x + p.nx * 0.34,
        py = p.y + p.ny * 0.34;
      const id = hash2(wx, wy, map.seed + 2131) < 0.5 ? 'shrub_white' : ('shrub_pink' as const);
      if (!wetAt(map, px, py, ctx) && add(id, px, py, 0.5, false)) shrubs++;
    }
  }
  return out.map(({ id, x: px, y: py, foam }) => ({
    id,
    x: px,
    y: py,
    foam,
    // no two groups of stones of one size
    ...(/^(reed|fern|shrub)/.test(id) ? {} : { scale: 0.72 + 0.42 * roll(px, py, 7) }),
  }));
}
