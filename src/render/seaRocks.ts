/**
 * Rocks in the sea and beds of reed in the lakes: few, large reefs with bare shore between them.
 * Each has one great rock, lesser ones to a side, flat and tilted slabs the waves go over, cobbles
 * up to the beach, and about every foot loose stones on the bottom that grow fewer, smaller and
 * deeper the farther out they lie. More of them by stone and at the mouths of rivers, and a skerry
 * off the coast now and then. Along a lake reeds in beds that follow the shore, tall behind and low
 * before, with lilies on the open side. The pictures are the atlas group `searocks`
 * (tools/searock-sprites.mjs); riverBankView.ts draws them with the pieces of the banks.
 *
 * Picture only, decided from the world seed and position a cell of the world at a time.
 */
import { hash2 } from '../engine/rng';
import { levelAt } from '../world/elevation';
import { Biome, Terrain, type GameMap } from '../world/tiles';
import type { BankContext, BankPiece } from './riverBank';
import { surfaceNoise } from './terrainMaterials';
import { shoreOf, type Shore } from './water/shore';
import { waterLifeFor } from './waterLife';

/** Tiles along a side of a cell of the world; each has at most one reef, one bed of reeds. */
const CELL = 4;
/** The farthest a piece lies from its cell, in tiles. */
const SPILL = 3;
const cells = new WeakMap<Shore, Map<number, BankPiece[]>>();

/** The stones a wave can break on with a burst of spray, and how high, 1 the highest. */
export const SPRAYED: Readonly<Record<string, number>> = {
  massif: 1,
  crag: 1,
  stack: 0.95,
  ridge_x: 0.85,
  ridge_y: 0.85,
  fallen_y: 0.85,
  slabs_x: 0.7,
  knot: 0.75,
  lean: 0.7,
  block: 0.65,
};
/** Half of what a stone takes of the shore, in tiles: how near another may stand. */
const ROOM: Readonly<Record<string, number>> = {
  massif: 0.4,
  crag: 0.38,
  ridge_x: 0.36,
  ridge_y: 0.36,
  slabs_x: 0.36,
  fallen_y: 0.34,
  stack: 0.3,
  knot: 0.26,
  lean: 0.24,
  block: 0.2,
  stub: 0.12,
  table: 0.3,
  ledges: 0.28,
  wedge: 0.22,
  weedy: 0.26,
  cobbles: 0.22,
};
/** The low ones, awash: drawn in the water, with the foam over them. */
const LOW = ['table', 'ledges', 'wedge', 'weedy', 'cobbles'],
  BESIDE = ['fallen_y', 'slabs_x', 'knot', 'lean', 'stub', 'block'],
  LILIES = ['lilies_white', 'lilies_yellow'];
/** How many single stones there are, `bit_0` the largest (tools/searock-sprites.mjs). */
const BITS = 16;
/** Of the cells with a shore, those with rocks on it: by itself, on sand, by stone, by a mouth. */
const SHARE = 0.26,
  ON_SAND = -0.04,
  BY_STONE = 0.45,
  BY_MOUTH = 0.3;
/** Of the cells off the shore, those with a skerry, and those with only sunken stones. */
const SKERRY = 0.1,
  SUNK = 0.14;

const N8 = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const));

function cellPieces(map: GameMap, shore: Shore, cx: number, cy: number): BankPiece[] {
  const out: (BankPiece & { room: number })[] = [],
    { w, h, terrain } = map,
    roll = (k: number) => hash2(cx * 7 + k * 3, cy * 5 - k, map.seed + 3301 + k),
    tile = (x: number, y: number) => {
      const tx = Math.round(x),
        ty = Math.round(y);
      return tx < 0 || ty < 0 || tx >= w || ty >= h ? -1 : ty * w + tx;
    },
    still = (x: number, y: number) => {
      const i = tile(x, y);
      return i >= 0 && terrain[i] === Terrain.Water ? shore.body[i] : 0;
    },
    /** toward the water */
    outward = (x: number, y: number) => {
      const e = 0.18,
        gx = shore.line(x + e, y) - shore.line(x - e, y),
        gy = shore.line(x, y + e) - shore.line(x, y - e),
        l = Math.hypot(gx, gy);
      return l > 1e-4 ? { x: gx / l, y: gy / l } : null;
    },
    put = (id: string, x: number, y: number, scale: number, sheet?: 'searocks', sunk?: number) => {
      const room = (ROOM[id] ?? 0) * scale;
      if (room && out.some((o) => o.room && Math.hypot(o.x - x, o.y - y) < (o.room + room) * 0.85))
        return;
      const line = shore.line(x, y),
        // on the sand it is dry, and lies there like any other
        deep = sunk ?? (LOW.includes(id) && line > 0.06 && still(x, y) ? 0.02 : undefined);
      out.push({
        id,
        x,
        y,
        foam: id in ROOM && line > 0.02 && still(x, y) > 0,
        room,
        scale,
        ...(sheet && { sheet }),
        ...(deep !== undefined && { deep }),
        // the loose stones are few pictures: half of them turned over
        ...(sunk !== undefined && { flip: hash2(Math.round(x * 97), Math.round(y * 89), 5) < 0.5 }),
      });
    };
  const x0 = cx * CELL - map.originX - 0.5,
    y0 = cy * CELL - map.originY - 0.5;
  let at: { x: number; y: number; body: number } | null = null,
    off: { x: number; y: number } | null = null;
  for (let k = 0; k < 14 && !at; k++) {
    const x = x0 + roll(20 + k) * CELL,
      y = y0 + roll(40 + k) * CELL,
      body = still(x, y);
    if (!body) continue;
    const line = shore.line(x, y);
    if (line > 0.06 && line < 0.5 && shore.river(x, y) < 0.3) at = { x, y, body };
    else if (line > 0.9 && body === 2) off ??= { x, y };
  }
  if (at) {
    const out01 = outward(at.x, at.y);
    if (!out01) return [];
    const along = { x: -out01.y, y: out01.x },
      axis = Math.abs(along.x) > Math.abs(along.y) ? 'x' : 'y',
      inland = tile(at.x - out01.x * 0.9, at.y - out01.y * 0.9);
    let stone = false;
    for (const [dx, dy] of N8) {
      const i = tile(at.x + dx, at.y + dy);
      if (i >= 0 && (terrain[i] === Terrain.Rock || terrain[i] === Terrain.Mountain)) stone = true;
    }
    if (at.body === 2) {
      const mouth =
          Math.max(
            shore.river(at.x + along.x, at.y + along.y),
            shore.river(at.x - along.x, at.y - along.y),
          ) > 0.05,
        sand = inland >= 0 && terrain[inland] === Terrain.Sand,
        share =
          SHARE +
          (surfaceNoise(cx * 0.8, cy * 0.8, map.seed + 3307) - 0.5) * 0.9 +
          (stone ? BY_STONE : 0) +
          (mouth ? BY_MOUTH : 0) +
          (sand ? ON_SAND : 0);
      if (roll(1) < share) reef(at.x, at.y, out01, axis, stone || mouth ? 1 : roll(2));
      else if (roll(3) < 0.14) {
        // a lone low stone with a few about it
        put(roll(4) < 0.5 ? 'weedy' : 'ledges', at.x, at.y, 0.6 + 0.25 * roll(5), 'searocks');
        scatter(at.x, at.y, 5, 0.3, out01, 230);
      }
    } else reeds(at.x, at.y, inland);
  } else if (off) {
    const r = roll(7);
    let near = false;
    for (let a = 0; a < 8 && !near; a++)
      for (let n = 1; n <= 5 && !near; n++) {
        const i = tile(
          off.x + Math.cos((a * Math.PI) / 4) * n,
          off.y + Math.sin((a * Math.PI) / 4) * n,
        );
        near = i >= 0 && terrain[i] !== Terrain.Water;
      }
    if (near && r < SKERRY) skerry(off.x, off.y);
    else if (near && r < SKERRY + SUNK) scatter(off.x, off.y, 9, 0.1, null, 230);
  }

  /**
   * Loose stones on the bottom about a rock at (x, y) that itself takes `from` tiles: close in they
   * are large and near the top, farther out ever smaller, fewer and deeper. Most lie toward `to`.
   */
  function scatter(
    x: number,
    y: number,
    count: number,
    from: number,
    to: { x: number; y: number } | null,
    salt: number,
  ) {
    for (let k = 0; k < count; k++) {
      const u = (k + 0.7 * roll(salt + k)) / count,
        far = from * 0.75 + 1.15 * u ** 1.5,
        a =
          (to ? Math.atan2(to.y, to.x) : 0) +
          (roll(salt + 30 + k) - 0.5) * (to ? 4.2 - 1.6 * u : 6.283),
        size = (1 - u) * 0.75 + 0.35 * roll(salt + 60 + k),
        bit = Math.max(0, Math.min(BITS - 1, Math.floor((1 - size) * BITS)));
      put(
        `bit_${bit}`,
        x + Math.cos(a) * far,
        y + Math.sin(a) * far,
        1.25 + 0.5 * roll(salt + 90 + k),
        'searocks',
        Math.min(0.85, 0.12 + 0.5 * u + 0.1 * roll(salt + 120 + k)),
      );
    }
  }

  /** A reef at the shore: one great rock, lesser ones to a side, low ones before, cobbles behind. */
  function reef(x: number, y: number, to: { x: number; y: number }, axis: string, size: number) {
    const r = roll(9),
      big = size > 0.4,
      slabs = axis === 'x' ? 'slabs_x' : 'fallen_y',
      great = big
        ? r < 0.3
          ? 'massif'
          : r < 0.5
            ? 'crag'
            : r < 0.68
              ? slabs
              : r < 0.86
                ? `ridge_${axis}`
                : 'stack'
        : r < 0.3
          ? 'knot'
          : r < 0.8
            ? slabs
            : 'lean',
      along = { x: -to.y, y: to.x },
      side = roll(10) < 0.5 ? 1 : -1,
      own = big ? 1 + 0.3 * roll(11) : 0.72 + 0.2 * roll(11),
      place = (s: number, o: number) =>
        [x + along.x * s + to.x * o, y + along.y * s + to.y * o] as const;
    put(great, ...place(0, 0.12), own, 'searocks');
    scatter(...place(0, 0.12), big ? 13 : 8, 0.36 * own, to, 230);
    let end = 0.42 * own;
    const more = big ? 1 + Math.floor(roll(12) * 3) : Math.floor(roll(12) * 2);
    for (let k = 0; k < more; k++) {
      // each lesser than the one before it and close by, so they press the water between them
      const id = BESIDE[Math.floor(roll(80 + k) * BESIDE.length)],
        scale = (0.86 - 0.16 * k) * (0.85 + 0.3 * roll(85 + k)),
        s = side * (end + ROOM[id] * scale * 0.9),
        o = -0.05 + 0.4 * roll(75 + k);
      put(id, ...place(s, o), scale, 'searocks');
      scatter(...place(s, o), 5, 0.24 * scale, to, 360 + k * 7);
      end += ROOM[id] * scale * 1.75;
    }
    // slabs the waves go over, on both sides and out in front
    for (let k = 0; k < (big ? 3 : 1); k++) {
      const s = k ? side * (end * (k - 1) + 0.25 * roll(90 + k)) : -side * (0.5 * own + 0.12),
        o = k ? 0.5 + 0.35 * roll(93 + k) : 0.12 + 0.2 * roll(93);
      put(
        LOW[Math.floor(roll(96 + k) * LOW.length)],
        ...place(s, o),
        0.7 + 0.35 * roll(99 + k),
        'searocks',
      );
    }
    // cobbles between the rock and the beach
    for (let k = 0; k < 2; k++)
      if (roll(110 + k) < (big ? 0.85 : 0.5))
        put(
          'cobbles',
          ...place((k ? side : -side) * (0.3 + 0.45 * roll(112 + k)), -0.12 - 0.24 * roll(114 + k)),
          0.55 + 0.3 * roll(116 + k),
          'searocks',
        );
  }
  function skerry(x: number, y: number) {
    const r = roll(13);
    put(
      r < 0.45 ? 'massif' : r < 0.7 ? 'crag' : r < 0.85 ? 'slabs_x' : 'stack',
      x,
      y,
      0.85 + 0.3 * roll(14),
      'searocks',
    );
    scatter(x, y, 16, 0.4, null, 230);
    for (let k = 0; k < 3; k++) {
      const a = roll(100 + k) * 6.283,
        d = 0.62 + 0.25 * roll(103 + k);
      put(
        k ? LOW[Math.floor(roll(106 + k) * LOW.length)] : 'lean',
        x + Math.cos(a) * d,
        y + Math.sin(a) * d,
        0.7 + 0.3 * roll(109 + k),
        'searocks',
      );
    }
  }
  /** A bed of reeds along a lake's shore, lilies before it. */
  function reeds(x: number, y: number, inland: number) {
    const climate = inland < 0 ? Biome.Plains : (map.climate?.[inland] ?? map.biome[inland]),
      dry = climate === Biome.Desert,
      cold = climate === Biome.Taiga;
    if (roll(1) > (dry ? 0.5 : cold ? 0.45 : 0.85)) return;
    let px = x,
      py = y,
      side = 1;
    const length = 4 + Math.floor(roll(2) * 7);
    for (let k = 0; k < length; k++) {
      const to = outward(px, py);
      if (!to) return;
      // back to a hand's breadth off the shore line
      const from = shore.line(px, py) - 0.13;
      px -= to.x * from;
      py -= to.y * from;
      const line = shore.line(px, py);
      if (still(px, py) !== 1 || line < 0.02 || line > 0.4) break;
      const along = { x: -to.y, y: to.x },
        axis = Math.abs(along.x) > Math.abs(along.y) ? 'x' : 'y',
        end = k === 0 || k === length - 1,
        r = roll(120 + k),
        id = end
          ? r < 0.6
            ? 'marsh_low'
            : 'rushes'
          : r < 0.62
            ? `reeds_${axis}`
            : r < 0.8
              ? 'marsh_tall'
              : 'reeds_round',
        o = 0.08 * roll(130 + k);
      put(id, px + to.x * o, py + to.y * o, 0.8 + 0.25 * roll(140 + k), 'searocks');
      if (!end && roll(150 + k) < 0.4)
        put('rushes', px + to.x * 0.3, py + to.y * 0.3, 0.8 + 0.3 * roll(160 + k), 'searocks');
      if (!dry && k % 2 && roll(170 + k) < 0.7)
        put(
          LILIES[roll(180) < 0.6 ? 0 : 1],
          px + to.x * (0.55 + 0.2 * roll(190 + k)),
          py + to.y * (0.55 + 0.2 * roll(190 + k)),
          0.8 + 0.25 * roll(200 + k),
        );
      const step = 0.4 + 0.08 * roll(210 + k);
      if (k === 0 && roll(3) < 0.5) side = -1;
      px += along.x * step * side;
      py += along.y * step * side;
    }
  }

  // what is drawn stands in still water, clear of a river's channel
  return out
    .filter((p) => {
      const i = tile(p.x, p.y);
      if (i < 0 || shore.river(p.x, p.y) > 0.45) return false;
      const line = shore.line(p.x, p.y);
      // the cobbles alone may lie on the beach
      if (p.id === 'cobbles' && terrain[i] === Terrain.Sand) return line > -0.4;
      if (!still(p.x, p.y)) return false;
      if (p.id.startsWith('bit')) return line > 0.12;
      return line > (p.id.startsWith('lilies') ? 0.35 : 0.02);
    })
    .map(({ room: _, ...p }) => p);
}

/** The sea rocks, reeds and pads that stand on tile (x, y), and the cobbles on a beach. */
export function seaRocksFor(map: GameMap, x: number, y: number, ctx: BankContext): BankPiece[] {
  const i = y * map.w + x;
  if (x < 0 || y < 0 || x >= map.w || y >= map.h) return [];
  const water = map.terrain[i] === Terrain.Water;
  if (!water && map.terrain[i] !== Terrain.Sand) return [];
  if (map.flowDir?.[i] || ctx.paved(x, y) || ctx.occupied(x, y) || ctx.deck(x, y)) return [];
  const shore = shoreOf(map);
  let made = cells.get(shore);
  if (!made) cells.set(shore, (made = new Map()));
  const wx = x + map.originX,
    wy = y + map.originY,
    out: BankPiece[] = [];
  for (let cy = Math.floor((wy - SPILL) / CELL); cy <= Math.floor((wy + SPILL) / CELL); cy++)
    for (let cx = Math.floor((wx - SPILL) / CELL); cx <= Math.floor((wx + SPILL) / CELL); cx++) {
      const key = cy * 65536 + cx;
      let list = made.get(key);
      if (!list) made.set(key, (list = cellPieces(map, shore, cx, cy)));
      for (const p of list) if (Math.round(p.x) === x && Math.round(p.y) === y) out.push(p);
    }
  if (!out.length || !water) return out;
  // nothing before or beside a bridge, a jetty or a quay, nor in the foam of a fall
  const level = levelAt(map, x, y);
  for (const [dx, dy] of N8) {
    const u = x + dx,
      v = y + dy;
    if (u < 0 || v < 0 || u >= map.w || v >= map.h) continue;
    if (ctx.deck(u, v)) return [];
    if (map.terrain[v * map.w + u] !== Terrain.Water) continue;
    if (ctx.occupied(u, v) || levelAt(map, u, v) !== level) return [];
  }
  // a boat at anchor, a buoy and a lighthouse have their water to themselves
  if (water && out.some((p) => p.foam))
    for (const [dx, dy] of N8)
      if (waterLifeFor(map, x + dx, y + dy, ctx).some((p) => p.foam))
        return out.filter((p) => !p.foam);
  return out;
}

/** The loose stones on the bottom about a rock of an island (isle.ts), as the reefs here have them. */
export function looseStones(map: GameMap, rock: BankPiece, ctx: BankContext): BankPiece[] {
  const shore = shoreOf(map),
    out: BankPiece[] = [],
    roll = (k: number) =>
      hash2(
        Math.round((rock.x + map.originX) * 24) + k * 5,
        Math.round((rock.y + map.originY) * 24) - k,
        map.seed + 3361 + k,
      ),
    count = 9;
  for (let k = 0; k < count; k++) {
    const u = (k + 0.7 * roll(k)) / count,
      far = 0.3 + 1.0 * u ** 1.4,
      a = roll(20 + k) * Math.PI * 2,
      x = rock.x + Math.cos(a) * far,
      y = rock.y + Math.sin(a) * far,
      tx = Math.round(x),
      ty = Math.round(y);
    if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) continue;
    if (!shore.body[ty * map.w + tx] || shore.line(x, y) < 0.12) continue;
    if (ctx.occupied(tx, ty) || ctx.deck(tx, ty)) continue;
    const size = (1 - u) * 0.75 + 0.35 * roll(40 + k);
    out.push({
      id: `bit_${Math.max(0, Math.min(BITS - 1, Math.floor((1 - size) * BITS)))}`,
      x,
      y,
      foam: false,
      sheet: 'searocks',
      scale: 1.2 + 0.5 * roll(60 + k),
      flip: roll(80 + k) < 0.5,
      deep: 0.12 + 0.5 * u + 0.1 * roll(100 + k),
    });
  }
  return out;
}

/** Whether tile (x, y) has a shore of the sea beside it, where the sea rocks stand in for the banks'. */
export function onSea(map: GameMap, x: number, y: number): boolean {
  const { body } = shoreOf(map);
  return N8.some(([dx, dy]) => {
    const u = x + dx,
      v = y + dy;
    return u >= 0 && v >= 0 && u < map.w && v < map.h && body[v * map.w + u] === 2;
  });
}
