import { describe, expect, it } from 'vitest';
import boats from '../../public/assets/boats.json';
import { DIR_DX, DIR_DY } from '../engine/iso';
import { harboursOf, seaward, type Harbour } from '../sim/harbour';
import { stationDef } from '../sim/stations';
import { generateMap } from '../world/mapgen';
import { levelAt } from '../world/elevation';
import { Terrain, type GameMap } from '../world/tiles';
import { yardOf } from './harbourYard';
import { shoreOf } from './water/shore';

const wet = (map: GameMap, x: number, y: number) => map.terrain[y * map.w + x] === Terrain.Water;
function sites(map: GameMap): Harbour[] {
  const out: Harbour[] = [];
  for (let rot = 0; rot < 4; rot++) {
    const w = rot % 2 ? 1 : 2,
      h = rot % 2 ? 2 : 1,
      dir = seaward(rot);
    for (let y = 5; y < map.h - 5; y += 2)
      for (let x = 5; x < map.w - 5; x += 2) {
        if (wet(map, x, y) || wet(map, x + w - 1, y + h - 1)) continue;
        const [harbour] = harboursOf([{ x, y, w, h, rot, def: stationDef('harbour') }]);
        if (
          harbour.water.every(
            (t) => wet(map, t.x, t.y) && wet(map, t.x + DIR_DX[dir], t.y + DIR_DY[dir]),
          )
        )
          out.push(harbour);
      }
  }
  return out;
}

describe("what lies beside a harbour's house", () => {
  const yards = [4242, 777, 31337].flatMap((seed) => {
    const map = generateMap(seed, { w: 128, h: 128 });
    return sites(map).map((harbour) => ({
      map,
      harbour,
      yard: yardOf(map, harbour, () => true),
    }));
  });

  it('is there at most harbours, with every piece somewhere and each turn drawn', () => {
    expect(yards.length).toBeGreaterThan(40);
    expect(yards.filter((y) => y.yard.length).length).toBeGreaterThan(yards.length / 2);
    const drawn = new Set(yards.flatMap(({ yard }) => yard.map((p) => `${p.id}_r${p.rot}`)));
    expect(new Set([...drawn].map((k) => k.replace(/_r\d$/, ''))).size).toBe(4);
    for (const k of drawn) expect(boats.frames, k).toHaveProperty([`boats/yard_${k}`]);
  });

  it('lies on dry ground at the level of the house, clear of the house and of its rails', () => {
    for (const { map, harbour: h, yard } of yards)
      for (const p of yard) {
        if (p.id !== 'slip') expect(shoreOf(map).line(p.x, p.y), p.id).toBeLessThan(0);
        for (const t of p.tiles) {
          if (p.id !== 'slip') expect(wet(map, t.x, t.y)).toBe(false);
          expect(levelAt(map, t.x, t.y)).toBe(levelAt(map, h.x, h.y));
          expect(t.x >= h.x && t.x < h.x + h.w && t.y >= h.y && t.y < h.y + h.h).toBe(false);
          // the row before the front is where the trains stop
          const out = seaward(h.rot),
            far =
              (t.x - h.x - (h.w - 1) / 2) * DIR_DX[out] + (t.y - h.y - (h.h - 1) / 2) * DIR_DY[out];
          expect(far).toBeGreaterThan(-0.6);
        }
      }
  });

  it('gives way to what is built: no piece on a tile that is not clear', () => {
    for (const { map, harbour, yard } of yards.slice(0, 60)) {
      if (!yard.length) continue;
      const taken = yard[0].tiles[0],
        after = yardOf(map, harbour, (x, y) => x !== taken.x || y !== taken.y);
      for (const p of after)
        expect(p.tiles.some((t) => t.x === taken.x && t.y === taken.y)).toBe(false);
    }
  });
});
