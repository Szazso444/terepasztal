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
  APART = 6,
  /** and of what there is several of */
  LOOSE = 4,
  /** and of what belongs to a place, and how far from it it looks for room */
  CLOSE = 3,
  BESIDE = 4;

/** One piece, by its picture and its foot from the middle, in tiles (as places.ts has it). */
export interface SitePiece {
  id: string;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  odds?: number;
  /** tiles it lies over besides its own, from the middle: built on one of them, it goes */
  over?: readonly (readonly [number, number])[];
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
  /** only up on a table */
  high?: true;
  /** it looks for the widest open floor of its square and keeps it */
  open?: true;
  /** with `open`: some seven tiles from the place of this name; else close by it, and only there */
  by?: string;
  /** and on the side of that one, where the square has it too */
  toward?: string;
  /** so many of them to a square, each the next of its family */
  many?: number;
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
/**
 * The mines on the map's tiles from (x0, y0) up to (x1, y1), for whoever draws the cliffs: tile (x, y)
 * lies at the foot of the wall the mine is cut into, on its side toward -y, or toward -x if `turned`. The
 * mine's picture (`land_mesa/adit_x`, `adit_y`) is the opening alone, a timber frame 23 world px wide and
 * as high with its dark mouth: the wall runs on behind it, and no rubble lies on its tile.
 */
export function minesIn(
  map: GameMap,
  sites: readonly Site[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const out: { x: number; y: number; turned: boolean }[] = [];
  for (let y = Math.max(0, y0); y < Math.min(map.h, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(map.w, x1); x++)
      for (const { piece } of siteAt(map, sites, x, y) ?? [])
        if (/\/adit_/.test(piece.id)) out.push({ x, y, turned: piece.id.endsWith('_y') });
  return out;
}
/** The tiles with something that has to give way, or may come back, when (x, y) is built on or cleared. */
export function tiedTo(map: GameMap, sites: readonly Site[], x: number, y: number) {
  return inMesa(map, x, y) ? (squareAt(map, sites, x, y).ties.get(y * map.w + x) ?? NONE) : NONE;
}
/** What faces another way against a wall that does. */
const TURNED: Readonly<Record<string, string>> = {
  'land_mesa/adit_x': 'land_mesa/adit_y',
  'land_mesa/ore_cart': 'land_mesa/ore_cart_turned',
};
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
    chosen: [number, number, number?][] = [],
    roll = (k: number) => hash2(cx * 7 + k, cy * 7 - k * 3, map.seed + 3331 + k),
    away = (x: number, y: number, r = APART) =>
      chosen.every(
        ([a, b, room = 0]) => Math.max(Math.abs(a - x), Math.abs(b - y)) >= Math.max(r, room),
      ),
    turn = (q: number) => ((cx + cy + q) & 1) === 0,
    named = new Map<string, readonly [number, number]>(),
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
  /** How far from (x, y) the bare floor reaches, 0 to 1: to the next wall, growth, water or place. */
  const openness = (x: number, y: number) => {
    const level = levelAt(map, x, y);
    for (let r = 1; r <= 8; r++)
      for (let d = -r; d <= r; d++)
        for (const [a, b] of [
          [d, -r],
          [d, r],
          [-r, d],
          [r, d],
        ]) {
          const nx = x + a,
            ny = y + b;
          if (
            !inMesa(map, nx, ny) ||
            levelAt(map, nx, ny) !== level ||
            lushAt(map, nx, ny) > 0.3 ||
            map.terrain[ny * map.w + nx] !== Terrain.Sand ||
            chosen.some(([p, q]) => p === nx && q === ny)
          )
            return (r - 1) / 8;
        }
    return 1;
  };
  const lay = (site: Site, q: number, n: number) => {
    // the line needs the longest stretch: it comes second, after what needs a wall
    if (q === 1 && !n && turn(1) && roll(1) < LINE_ODDS) line();
    // every kind stands in every other square alone, but a mine, which seldom finds a cliff, and what
    // there is several of
    if (
      (!site.wall && !site.many && !(site.by && !site.open) && !turn(q)) ||
      roll(10 + q + n * 40) >= site.odds
    )
      return;
    let best: { x: number; y: number; turned: boolean } | null = null,
      most = -Infinity;
    const host = site.by && !site.open ? named.get(site.by) : null;
    if (site.by && !site.open && !host) return;
    const family = [site.pieces, ...(site.or ?? [])],
      pieces =
        family[
          (((cx + 2 * cy + n + Math.floor(hash2(q, 1, map.seed) * 8)) % family.length) +
            family.length) %
            family.length
        ];
    for (const [x, y] of tiles) {
      let r = hash2((x + map.originX) * 3 + q, (y + map.originY) * 3 - q, map.seed + 3347);
      if (site.open) {
        const at = site.by && named.get(site.by);
        r = r * 0.12 + Math.min(0.5, openness(x, y));
        if (at) r -= 0.05 * Math.abs(Math.max(Math.abs(at[0] - x), Math.abs(at[1] - y)) - 7);
      }
      if (host) {
        const far = Math.max(Math.abs(host[0] - x), Math.abs(host[1] - y));
        if (far < CLOSE || far > BESIDE + 2) continue;
        r = r * 0.3 - 0.1 * Math.abs(far - BESIDE);
        const next = site.toward && named.get(site.toward);
        if (next) r -= 0.12 * Math.max(Math.abs(next[0] - x), Math.abs(next[1] - y));
        // the room round an open place is for the likes of it
        if (chosen.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) < CLOSE)) continue;
      }
      if (r <= most || (!host && !away(x, y, site.many ? LOOSE : APART))) continue;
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
        if ((site.low && level > 0) || (site.high && !level)) continue;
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
    chosen.push([x, y, site.open ? 5 : 0]);
    named.set(site.name, [x, y]);
    pieces.forEach((p, k) => {
      if (roll(100 + q * 20 + k) >= (p.odds ?? 1)) return;
      put(x, y, {
        piece: turned ? { ...p, id: TURNED[p.id] ?? p.id, x: p.y, y: p.x } : p,
        // a mine goes as one with the ground its track runs over
        ...(site.wall && {
          needs: [1, 2].map((d) => (turned ? y * map.w + x + d : (y + d) * map.w + x)),
        }),
        ...(p.over && { needs: p.over.map(([a, b]) => (y + b) * map.w + x + a) }),
      });
    });
  };
  sites.forEach((site, q) => {
    for (let n = 0; n < (site.many ?? 1); n++) lay(site, q, n);
  });
  return out;
}
