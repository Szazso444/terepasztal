/**
 * Rocks in the sea and beds of reed in the lakes: dark stones in groups of several sizes with bare
 * shore between them, their trail going on under water out from the shore, a skerry off the coast
 * now and then, more of them by stone and at the mouths of rivers; along a lake reeds in beds that
 * follow the shore, with lilies on the open side. The pictures are the atlas group `searocks`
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

/** Tiles along a side of a cell of the world; each has at most one group of rocks, one bed of reeds. */
const CELL = 4;
/** The farthest a piece lies from its cell, in tiles. */
const SPILL = 3;
const cells = new WeakMap<Shore, Map<number, BankPiece[]>>();

/** The stones that lie wholly below the water: boats sail over them. */
export const SUNKEN: ReadonlySet<string> = new Set([
  'sunk_wide',
  'sunk_loose',
  'sunk_slab',
  'sunk_x',
]);
/** The stones a wave can break on with a burst of spray, and how high, 1 the highest. */
export const SPRAYED: Readonly<Record<string, number>> = {
  crag: 1,
  stack: 1,
  ridge_x: 0.9,
  ridge_y: 0.9,
  knot: 0.75,
  lean: 0.7,
  block: 0.65,
};
/** Half of what a stone takes of the shore, in tiles: how near another may stand. */
const ROOM: Readonly<Record<string, number>> = {
  crag: 0.4,
  ridge_x: 0.36,
  ridge_y: 0.36,
  stack: 0.3,
  knot: 0.28,
  lean: 0.24,
  block: 0.2,
  stub: 0.12,
};
const SMALL = ['knot', 'lean', 'block', 'block', 'stub', 'stub'],
  BELOW = ['sunk_wide', 'sunk_loose', 'sunk_slab', 'sunk_x'],
  LILIES = ['lilies_white', 'lilies_yellow'];
/** Of the cells with a shore, those with rocks on it: by itself, on sand, by stone, by a mouth. */
const SHARE = 0.4,
  ON_SAND = -0.06,
  BY_STONE = 0.5,
  BY_MOUTH = 0.4;
/** Of the cells off the shore, those with a skerry, and those with only sunken stones. */
const SKERRY = 0.13,
  SUNK = 0.3;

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
    put = (id: string, x: number, y: number, scale: number, sheet?: 'searocks') => {
      const room = (ROOM[id] ?? 0) * scale;
      if (room && out.some((o) => o.room && Math.hypot(o.x - x, o.y - y) < (o.room + room) * 0.85))
        return false;
      const stone = id in ROOM;
      out.push({ id, x, y, foam: stone, room, scale, ...(sheet && { sheet }) });
      return true;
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
      if (roll(1) < share) group(at.x, at.y, out01, axis, stone || mouth ? 1 : roll(2));
      else if (roll(3) < 0.45) {
        // a lone stone or two, small
        put('stub', at.x, at.y, 0.7 + 0.5 * roll(4), 'searocks');
        if (roll(5) < 0.5)
          put(
            'stub',
            at.x + along.x * 0.35,
            at.y + along.y * 0.35,
            0.6 + 0.3 * roll(6),
            'searocks',
          );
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
    else if (near && r < SKERRY + SUNK)
      for (let k = 0; k < 1 + roll(8) * 2; k++)
        put(
          BELOW[Math.floor(roll(60 + k) * BELOW.length)],
          off.x + (roll(63 + k) - 0.5) * 2,
          off.y + (roll(66 + k) - 0.5) * 2,
          0.75 + 0.4 * roll(69 + k),
          'searocks',
        );
  }

  /** Rocks at the shore: the great one, smaller ones about it, sunken ones out from it. */
  function group(x: number, y: number, to: { x: number; y: number }, axis: string, size: number) {
    const r = roll(9),
      great =
        size > 0.45
          ? r < 0.34
            ? 'crag'
            : r < 0.72
              ? `ridge_${axis}`
              : r < 0.84
                ? 'stack'
                : 'knot'
          : r < 0.5
            ? 'knot'
            : r < 0.8
              ? 'lean'
              : 'block',
      along = { x: -to.y, y: to.x },
      side = roll(10) < 0.5 ? 1 : -1;
    put(great, x + to.x * 0.1, y + to.y * 0.1, 0.86 + 0.22 * roll(11), 'searocks');
    const more = 2 + Math.floor(roll(12) * (size > 0.45 ? 4 : 2));
    for (let k = 0; k < more; k++) {
      // most on one side of the great one, so the group has a head and a tail
      const s = (k % 3 === 2 ? -side : side) * (0.5 + 0.27 * k + 0.2 * roll(70 + k)),
        o = 0.05 + 0.5 * roll(75 + k),
        id = SMALL[Math.min(SMALL.length - 1, Math.floor(roll(80 + k) * 4 + k * 0.7))];
      put(
        id,
        x + along.x * s + to.x * o,
        y + along.y * s + to.y * o,
        0.7 + 0.35 * roll(85 + k),
        'searocks',
      );
    }
    for (let k = 0; k < (size > 0.45 ? 3 : 2); k++) {
      const o = 0.75 + 0.55 * k + 0.3 * roll(90 + k),
        s = (roll(93 + k) - 0.5) * 1.5 + side * 0.3;
      put(
        BELOW[Math.floor(roll(96 + k) * BELOW.length)],
        x + along.x * s + to.x * o,
        y + along.y * s + to.y * o,
        1.05 - 0.16 * k,
        'searocks',
      );
    }
  }
  function skerry(x: number, y: number) {
    const r = roll(13);
    put(
      r < 0.4 ? 'crag' : r < 0.6 ? 'stack' : r < 0.8 ? 'ridge_x' : 'ridge_y',
      x,
      y,
      0.8 + 0.2 * roll(14),
      'searocks',
    );
    for (let k = 0; k < 3; k++) {
      const a = roll(100 + k) * 6.283,
        d = 0.55 + 0.35 * roll(103 + k);
      put(
        SMALL[2 + Math.floor(roll(106 + k) * 4)],
        x + Math.cos(a) * d,
        y + Math.sin(a) * d,
        0.7 + 0.4 * roll(109 + k),
        'searocks',
      );
      const b = roll(112 + k) * 6.283,
        e = 0.8 + 0.5 * roll(115 + k);
      put(BELOW[k], x + Math.cos(b) * e, y + Math.sin(b) * e, 1, 'searocks');
    }
  }
  /** A bed of reeds along a lake's shore, lilies before it. */
  function reeds(x: number, y: number, inland: number) {
    const climate = inland < 0 ? Biome.Plains : (map.climate?.[inland] ?? map.biome[inland]),
      dry = climate === Biome.Desert,
      cold = climate === Biome.Taiga;
    if (roll(1) > (dry ? 0.45 : cold ? 0.4 : 0.72)) return;
    let px = x,
      py = y,
      side = 1;
    const length = 3 + Math.floor(roll(2) * 6);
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
        id = end ? (r < 0.5 ? 'rushes' : 'reeds_round') : r < 0.8 ? `reeds_${axis}` : 'reeds_round',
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

  // what is drawn stands in still water of its own level, clear of a river's channel
  return out
    .filter((p) => {
      const i = tile(p.x, p.y);
      if (i < 0 || !still(p.x, p.y) || shore.river(p.x, p.y) > 0.45) return false;
      const line = shore.line(p.x, p.y);
      if (SUNKEN.has(p.id)) return line > 0.45;
      return line > (p.id.startsWith('lilies') ? 0.35 : 0.02);
    })
    .map(({ room: _, ...p }) =>
      SUNKEN.has(p.id) ? { ...p, shows: showing(shore, map, p.x, p.y) } : p,
    );
}

/** How much of a stone below the water shows: less the farther out, where it lies deeper. */
function showing(shore: Shore, map: GameMap, x: number, y: number) {
  let far = Math.max(0, shore.line(x, y));
  if (far > 0.8) {
    far = 4;
    for (let v = Math.round(y) - 3; v <= y + 3; v++)
      for (let u = Math.round(x) - 3; u <= x + 3; u++)
        if (u >= 0 && v >= 0 && u < map.w && v < map.h)
          if (map.terrain[v * map.w + u] !== Terrain.Water)
            far = Math.min(far, Math.hypot(u - x, v - y) - 0.5);
  }
  return Math.max(0.3, 0.95 - 0.2 * far);
}

/** The sea rocks, reeds and pads that stand on tile (x, y). */
export function seaRocksFor(map: GameMap, x: number, y: number, ctx: BankContext): BankPiece[] {
  const i = y * map.w + x;
  if (x < 0 || y < 0 || x >= map.w || y >= map.h || map.terrain[i] !== Terrain.Water) return [];
  if (map.flowDir?.[i] || ctx.occupied(x, y) || ctx.deck(x, y)) return [];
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
  if (!out.length) return out;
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
  if (out.some((p) => p.foam))
    for (const [dx, dy] of N8)
      if (waterLifeFor(map, x + dx, y + dy, ctx).some((p) => p.foam))
        return out.filter((p) => !p.foam);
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
