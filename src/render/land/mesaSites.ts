/**
 * Where the places of the red country stand. The land is laid out in squares of 32 tiles, whole
 * chunks of the world, and a square has at most one of a kind, away from its rim: so no two of a kind
 * stand in one view but by the rarest chance, and a map that grows moves none. Each kind picks the
 * tile of the square that suits it best: a mine only the foot of a wall, a telegraph line only a
 * straight stretch of level floor.
 */
import { hash2 } from '../../engine/rng';
import { levelAt } from '../../world/elevation';
import { Terrain, type GameMap } from '../../world/tiles';
import { atFoot, inMesa, inWash, lushAt, wallsBehind } from './mesaLush';

const SIDE = 32,
  RIM = 3,
  /** tiles from the middle of one place to the next, either axis */
  APART = 6;

/** One piece, by its picture and its foot from the middle, in tiles (as places.ts has it). */
export interface SitePiece {
  id: string;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  odds?: number;
}
export interface Site {
  name: string;
  /** the share of the squares that have one, where it finds room */
  odds: number;
  /** the least and the most that may grow where it stands (mesaLush.ts) */
  lush: readonly [number, number];
  /** its first so many pieces must have room */
  whole: number;
  /** people came by there: only on the floor of the country, not up on a table */
  low?: true;
  /** it stands against a wall, whose face it is set into */
  wall?: true;
  pieces: readonly SitePiece[];
  /** others of its family: a square has one of them, its neighbours another */
  or?: readonly (readonly SitePiece[])[];
}
/** What is laid out on a tile: pieces from its middle, and the tiles each needs clear besides its own. */
export interface Laid {
  piece: SitePiece;
  needs?: readonly number[];
}
interface Square {
  at: Map<number, Laid[]>;
  /** by a tile something may be built on: the tiles whose pieces need it clear */
  ties: Map<number, number[]>;
}

/** The telegraph line: its poles, how far apart (tiles), and the wire to the next. */
const LINES = [
    ['telegraph_up', 'telegraph_far', 'telegraph', 'telegraph_far', 'pole_stub'],
    ['telegraph_up', 'telegraph', 'telegraph_far', 'pole_stub'],
  ],
  STEP = 2.5,
  LINE_ODDS = 0.95;

const squares = new WeakMap<Uint8Array, Map<number, Square>>();
function squareAt(map: GameMap, sites: readonly Site[], x: number, y: number) {
  let list = squares.get(map.terrain);
  if (!list) squares.set(map.terrain, (list = new Map()));
  const cx = Math.floor((x + map.originX) / SIDE),
    cy = Math.floor((y + map.originY) / SIDE),
    key = (cy + 2048) * 4096 + cx + 2048;
  let square = list.get(key);
  if (!square) list.set(key, (square = layOut(map, sites, cx, cy)));
  return square;
}
/** What stands with its middle on tile (x, y), or null. */
export function siteAt(map: GameMap, sites: readonly Site[], x: number, y: number) {
  return inMesa(map, x, y) ? (squareAt(map, sites, x, y).at.get(y * map.w + x) ?? null) : null;
}
/** The tiles with something that has to give way, or may come back, when (x, y) is built on or cleared. */
export function tiedTo(map: GameMap, sites: readonly Site[], x: number, y: number) {
  return inMesa(map, x, y) ? (squareAt(map, sites, x, y).ties.get(y * map.w + x) ?? NONE) : NONE;
}
/** What faces another way against a wall that does. */
const TURNED = /\/(mine|ore_cart)$/;
const NONE: readonly number[] = [];

/** Level dry floor that nothing of the map's own stands on in the way. */
function floor(map: GameMap, x: number, y: number, level: number) {
  if (!inMesa(map, x, y) || map.terrain[y * map.w + x] !== Terrain.Sand) return false;
  if (levelAt(map, x, y) !== level) return false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
      if (map.terrain[ny * map.w + nx] === Terrain.Water || levelAt(map, nx, ny) !== level)
        return false;
      // a wash wears its banks away
      if (inWash(map, nx, ny)) return false;
    }
  return true;
}
/** Whether something of the map's own that takes room stands on the tile. */
const taken = (map: GameMap, x: number, y: number) =>
  !!map.props.get(y * map.w + x)?.some((p) => p.kind === 'deadtree' || p.kind === 'oil');

function layOut(map: GameMap, sites: readonly Site[], cx: number, cy: number): Square {
  const out: Square = { at: new Map(), ties: new Map() },
    x0 = cx * SIDE - map.originX,
    y0 = cy * SIDE - map.originY,
    chosen: [number, number][] = [],
    roll = (k: number) => hash2(cx * 7 + k, cy * 7 - k * 3, map.seed + 3331 + k),
    away = (x: number, y: number, r = APART) =>
      chosen.every(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) >= r),
    turn = (q: number) => ((cx + cy + q) & 1) === 0,
    tiles: [number, number][] = [];
  for (let y = y0 + RIM; y < y0 + SIDE - RIM; y++)
    for (let x = x0 + RIM; x < x0 + SIDE - RIM; x++) if (inMesa(map, x, y)) tiles.push([x, y]);
  if (!tiles.length) return out;
  const put = (x: number, y: number, laid: Laid) => {
    const i = y * map.w + x;
    (out.at.get(i) ?? out.at.set(i, []).get(i)!).push(laid);
    for (const n of laid.needs ?? []) (out.ties.get(n) ?? out.ties.set(n, []).get(n)!).push(i);
  };
  /** The longest line that finds a stretch for itself. */
  const line = () => LINES.some(lineOf);
  const lineOf = (poles: readonly string[]) => {
    let best: { x: number; y: number; turned: boolean } | null = null,
      least = Infinity;
    for (const [x, y] of tiles)
      for (const turned of [false, true]) {
        const r = hash2(x + map.originX, y + map.originY, map.seed + (turned ? 3343 : 3341));
        if (r >= least) continue;
        const fits = poles.every((_, k) => {
          const a = x + (turned ? k * STEP : 0),
            b = y + (turned ? 0 : k * STEP),
            tx = Math.round(a),
            ty = Math.round(b);
          return (
            tx < x0 + SIDE - 1 &&
            ty < y0 + SIDE - 1 &&
            floor(map, tx, ty, 0) &&
            !taken(map, tx, ty) &&
            away(tx, ty, 4) &&
            // the land between two poles is as level
            levelAt(map, Math.round(a + (turned ? 1 : 0)), Math.round(b + (turned ? 0 : 1))) === 0
          );
        });
        if (!fits) continue;
        least = r;
        best = { x, y, turned };
      }
    if (!best) return false;
    const { x, y, turned } = best,
      flip = turned ? { flip: true } : {},
      foot = (k: number) => [x + (turned ? k * STEP : 0), y + (turned ? 0 : k * STEP)] as const;
    poles.forEach((id, k) => {
      const [a, b] = foot(k),
        tx = Math.round(a),
        ty = Math.round(b),
        dx = a - tx,
        dy = b - ty;
      chosen.push([tx, ty]);
      put(tx, ty, { piece: { id: `land_mesa/${id}`, x: dx, y: dy, ...flip } });
      // the last one broke off, and its wire is gone
      if (k >= poles.length - 2) return;
      const needs: number[] = [];
      for (let t = 1; t <= 3; t++) {
        const [c, d] = foot(k + Math.min(1, t / 2.5));
        const n = Math.round(d) * map.w + Math.round(c);
        if (n !== ty * map.w + tx && !needs.includes(n)) needs.push(n);
      }
      put(tx, ty, { piece: { id: 'land_mesa/wire', x: dx, y: dy, ...flip }, needs });
    });
    return true;
  };
  sites.forEach((site, q) => {
    // the line needs the longest stretch: it comes second, after what needs a wall
    if (q === 1 && turn(1) && roll(1) < LINE_ODDS) line();
    // every kind stands in every other square alone, but a mine, which seldom finds a cliff
    if ((!site.wall && !turn(q)) || roll(10 + q) >= site.odds) return;
    let best: { x: number; y: number; turned: boolean } | null = null,
      most = -Infinity;
    const family = [site.pieces, ...(site.or ?? [])],
      pieces =
        family[
          (((cx + 2 * cy + Math.floor(hash2(q, 1, map.seed) * 8)) % family.length) +
            family.length) %
            family.length
        ];
    for (const [x, y] of tiles) {
      const r = hash2((x + map.originX) * 3 + q, (y + map.originY) * 3 - q, map.seed + 3347);
      if (r <= most || !away(x, y)) continue;
      const level = levelAt(map, x, y);
      let turned = false;
      if (site.wall) {
        const back = wallsBehind(map, x, y);
        if (back.x === back.y || !atFoot(map, x, y)) continue;
        turned = back.x;
        // the wall runs on to both sides, and the floor lies open before it
        const even = [-1, 1].every((d) => {
            const w = turned ? wallsBehind(map, x, y + d) : wallsBehind(map, x + d, y);
            return turned ? w.x : w.y;
          }),
          open = [1, 2].every((d) =>
            turned
              ? floor(map, x + d, y, level) || d === 1
              : floor(map, x, y + d, level) || d === 1,
          );
        // the side in the light is the better one
        if (!even || !open || (turned && r > 0.5)) continue;
      } else {
        if (site.low && level > 0) continue;
        const lush = lushAt(map, x, y);
        if (lush < site.lush[0] || lush > site.lush[1] || !floor(map, x, y, level)) continue;
      }
      if (
        !pieces.slice(0, site.whole).every((p) => {
          const tx = Math.round(x + (turned ? p.y : p.x)),
            ty = Math.round(y + (turned ? p.x : p.y));
          return (
            inMesa(map, tx, ty) &&
            !taken(map, tx, ty) &&
            levelAt(map, tx, ty) === level &&
            (site.wall || floor(map, tx, ty, level))
          );
        })
      )
        continue;
      most = r;
      best = { x, y, turned };
    }
    if (!best) return;
    const { x, y, turned } = best;
    chosen.push([x, y]);
    pieces.forEach((p, k) => {
      if (roll(100 + q * 20 + k) >= (p.odds ?? 1)) return;
      put(x, y, {
        piece: turned ? { ...p, x: p.y, y: p.x, flip: TURNED.test(p.id) } : p,
      });
    });
  });
  return out;
}
