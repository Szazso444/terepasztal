import { describe, expect, it } from 'vitest';
import boats from '../../public/assets/boats.json';
import { levelAt } from '../world/elevation';
import { generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import type { BankContext } from './riverBank';
import {
  BERTH,
  BOATS,
  BOAT_HEADINGS,
  headingOf,
  planVoyages,
  voyageAt,
  type Vessel,
} from './sailing';
import { WATER_LIFE, waterLifeFor } from './waterLife';
import { isRiver } from './waterPaint';

const open: BankContext = { occupied: () => false, paved: () => false, deck: () => false };

function fleet(map: GameMap) {
  const vessels: Vessel[] = [],
    still = new Set<number>();
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++)
      for (const p of waterLifeFor(map, x, y, open))
        if (BOATS[p.id]) vessels.push(p);
        else still.add(y * map.w + x);
  return { vessels, still };
}
/** The tiles a hull of `half` length touches along the whole course. */
function* hull(points: readonly { x: number; y: number }[], half: number) {
  for (const p of points)
    for (let k = 0; k < 16; k++)
      yield [
        Math.round(p.x + half * Math.cos((k * Math.PI) / 8)),
        Math.round(p.y + half * Math.sin((k * Math.PI) / 8)),
      ] as const;
}

describe('the boats that sail', () => {
  const maps = [4242, 7, 91, 31337].map((seed) => generateMap(seed, { w: 128, h: 128 }));
  const plans = maps.map((map) => {
    const { vessels, still } = fleet(map);
    return { map, vessels, still, voyages: planVoyages(map, vessels, still, () => true) };
  });

  it('are some of the boats, not all, and the same ones each time', () => {
    let sail = 0,
      all = 0;
    for (const { map, vessels, still, voyages } of plans) {
      sail += voyages.size;
      all += vessels.length;
      expect(planVoyages(map, vessels, still, () => true)).toEqual(voyages);
    }
    expect(sail).toBeGreaterThan(all * 0.25);
    expect(sail).toBeLessThan(all);
  });

  it('keep to open still water at one level, clear of everything that lies in it', () => {
    for (const { map, vessels, still, voyages } of plans)
      for (const [n, v] of voyages) {
        const { x, y, id } = vessels[n],
          level = levelAt(map, Math.round(x), Math.round(y));
        for (const [tx, ty] of hull(v.points, BOATS[id].half)) {
          const i = ty * map.w + tx;
          expect(map.terrain[i]).toBe(Terrain.Water);
          expect(isRiver(map, i)).toBe(false);
          expect(levelAt(map, tx, ty)).toBe(level);
          expect(still.has(i)).toBe(false);
        }
      }
  });

  it('never meet: no two courses share water', () => {
    for (const { map, vessels, voyages } of plans) {
      const owner = new Map<number, number>();
      for (const [n, v] of voyages)
        for (const [tx, ty] of hull(v.points, BOATS[vessels[n].id].half)) {
          const i = ty * map.w + tx;
          expect(owner.get(i) ?? n).toBe(n);
          owner.set(i, n);
        }
    }
  });

  it('give way to a bridge or a line laid over their course', () => {
    for (const { map, vessels, still, voyages } of plans)
      for (const [n, v] of [...voyages].slice(0, 6)) {
        const mid = v.points[Math.floor(v.points.length / 2)],
          bx = Math.round(mid.x);
        // a bridge along the whole column
        const after = planVoyages(map, vessels, still, (x) => x !== bx).get(n);
        if (!after) continue;
        for (const [tx] of hull(after.points, BOATS[vessels[n].id].half + BERTH * 0.9))
          expect(tx).not.toBe(bx);
      }
  });

  it('sail round in one piece, at an even pace, facing where they go', () => {
    for (const { voyages } of plans)
      for (const v of voyages.values()) {
        const step = 0.05;
        let last = voyageAt(v, v.start);
        for (let d = step; d <= v.length + step; d += step) {
          const at = voyageAt(v, v.start + d),
            moved = Math.hypot(at.x - last.x, at.y - last.y);
          expect(moved).toBeGreaterThan(step * 0.8);
          expect(moved).toBeLessThan(step * 1.2);
          const off = Math.atan2(at.y - last.y, at.x - last.x) - at.angle;
          expect(Math.cos(off)).toBeGreaterThan(0.85);
          last = at;
        }
        const [a, b] = [voyageAt(v, 0), voyageAt(v, v.length)];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6);
      }
  });

  it('have a picture at every heading', () => {
    expect(headingOf(0)).toBe(0);
    expect(headingOf(Math.PI / 2)).toBe(BOAT_HEADINGS / 4);
    expect(headingOf(-Math.PI / 2)).toBe((BOAT_HEADINGS * 3) / 4);
    expect(headingOf(2 * Math.PI - 0.01)).toBe(0);
    for (const id of Object.keys(BOATS)) {
      expect(WATER_LIFE).toContain(id);
      for (let k = 0; k < BOAT_HEADINGS; k++)
        for (const suffix of ['', '_foam'])
          expect(boats.frames).toHaveProperty([`boats/${id}_${k}${suffix}`]);
    }
  });
});
