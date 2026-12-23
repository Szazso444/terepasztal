/**
 * What lies on the shore beside a harbour (src/sim/harbour.ts): a slip that runs down into the
 * water with a boat on it, one pulled up on the sand, one keel up on trestles, lobster pots and a
 * net. The pictures are in the `boats` atlas group (tools/asset-pipeline/harbour/yard.py).
 * harbourView.ts draws them.
 *
 * Picture only: each lies on whole tiles that are clear, and goes when something is built there.
 */
import type { Harbour } from '../sim/harbour';
import { levelAt } from '../world/elevation';
import { Terrain, type GameMap } from '../world/tiles';
import { at } from './harbourBoats';
import { shoreOf } from './water/shore';

export interface YardPiece {
  id: 'slip' | 'beached' | 'upturned' | 'pots';
  /** its middle on the ground, in map tiles, and the turn it is drawn at */
  x: number;
  y: number;
  rot: number;
  /** the tiles it lies on */
  tiles: { x: number; y: number }[];
}

const away = ([far, side]: readonly [number, number]) => Math.hypot(far - 0.4, Math.abs(side) - 1);

/** How far a slip's middle lies inland of the shore line, and how far it reaches either way. */
const SLIP = { inland: 0.14, half: 0.62, side: 0.24 };
/** The quay's own half length, and how close to its end a piece may come. */
const SLIP_SIDES = [1.5, -1.5, 1.75, -1.75, 2.5, -2.5];
/** Where the others are looked for, the places nearest to the quay first: tiles out and to a side. */
const SPOTS = Array.from({ length: 9 * 26 }, (_, k) => {
  const far = -0.1 + 0.25 * (k % 9),
    side = 1.55 + 0.25 * Math.floor(k / 18);
  return [far, Math.floor(k / 9) % 2 ? side : -side] as const;
}).sort((a, b) => away(a) - away(b));
/** The room each needs round it, and from the others. */
const OTHERS = [
  { id: 'beached', room: 0.36, apart: 0.62 },
  { id: 'pots', room: 0.3, apart: 0.55 },
  { id: 'upturned', room: 0.36, apart: 0.62 },
] as const;
/** The furthest rails run along the front of the house: nothing lies on their side of this. */
const FRONT = -0.46;

export function yardOf(
  map: GameMap,
  h: Harbour,
  clear: (x: number, y: number) => boolean,
  free: (x: number, y: number, r: number) => boolean = () => true,
): YardPiece[] {
  const shore = shoreOf(map),
    out: YardPiece[] = [],
    level = levelAt(map, h.x, h.y);
  /** the tiles of a box about (far, side), or null where one is not clear ground at this level */
  const lies = (far: number, side: number, deep: number, wide: number, wet: boolean) => {
    const tiles: { x: number; y: number }[] = [];
    if (far - deep < FRONT) return null;
    for (const f of [-deep, 0, deep])
      for (const s of [-wide, 0, wide]) {
        const p = at(h, far + f, side + s),
          x = Math.round(p.x),
          y = Math.round(p.y);
        if (x < 1 || y < 1 || x >= map.w - 1 || y >= map.h - 1) return null;
        if (tiles.some((t) => t.x === x && t.y === y)) continue;
        if (levelAt(map, x, y) !== level || !clear(x, y)) return null;
        if (!wet && map.terrain[y * map.w + x] === Terrain.Water) return null;
        tiles.push({ x, y });
      }
    return tiles;
  };
  const line = (far: number, side: number) => {
    const p = at(h, far, side);
    return shore.line(p.x, p.y);
  };

  slip: for (const side of SLIP_SIDES)
    for (let far = 0.2; far < 1.4; far += 0.05) {
      // the shore line runs across it here, with water before it and land behind
      if (line(far, side) < 0 || line(far - 0.05, side) >= 0) continue;
      const middle = far - SLIP.inland,
        tiles = lies(middle, side, SLIP.half, SLIP.side, true);
      if (
        !tiles ||
        ![-0.4, 0, 0.4, 0.8].every((f) => {
          const p = at(h, middle + f, side);
          return free(p.x, p.y, 0.26);
        }) ||
        line(far + 0.45, side) < 0.1 ||
        line(far - 0.35, side) > -0.1 ||
        Math.abs(line(far, side - SLIP.side)) > 0.2 ||
        Math.abs(line(far, side + SLIP.side)) > 0.2
      )
        continue;
      out.push({ id: 'slip', ...at(h, middle, side), rot: h.rot, tiles });
      break slip;
    }
  const room = (far: number, side: number, r: number) => {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (line(far + Math.cos(a) * r, side + Math.sin(a) * r) > -0.06) return false;
    }
    return true;
  };
  for (const { id, room: r, apart } of OTHERS)
    for (const [far, side] of SPOTS) {
      const p = at(h, far, side);
      if (
        out.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < apart + (o.id === 'slip' ? 0.35 : 0.2))
      )
        continue;
      if (shore.beach(p.x, p.y) < 0.6 || !room(far, side, r)) continue;
      const tiles = lies(far, side, 0.25, 0.25, false);
      if (!tiles || !free(p.x, p.y, r)) continue;
      out.push({ id, ...p, rot: h.rot, tiles });
      break;
    }
  return out;
}
