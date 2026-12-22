import { describe, expect, it } from 'vitest';
import boats from '../../public/assets/boats.json';
import { harboursOf, seaward, type Harbour } from '../sim/harbour';
import { stationDef } from '../sim/stations';
import { DIR_DX, DIR_DY } from '../engine/iso';
import { generateMap } from '../world/mapgen';
import { levelAt } from '../world/elevation';
import { Terrain, type GameMap } from '../world/tiles';
import { BERTHS, JETTY_END, at, moored, outward, planHarbour } from './harbourBoats';
import { BOATS, BOAT_HEADINGS, voyageAt, type Voyage } from './sailing';

const HARBOUR = stationDef('harbour');
const wet = (map: GameMap, x: number, y: number) =>
  x >= 0 && y >= 0 && x < map.w && y < map.h && map.terrain[y * map.w + x] === Terrain.Water;

/** Places on a map where a harbour's quay has land before it and room for its jetty behind it. */
function sites(map: GameMap): Harbour[] {
  const out: Harbour[] = [];
  for (let rot = 0; rot < 4; rot++) {
    const w = rot % 2 ? 1 : 2,
      h = rot % 2 ? 2 : 1,
      dir = seaward(rot);
    for (let y = 2; y < map.h - 3; y += 3)
      for (let x = 2; x < map.w - 3; x += 3) {
        const [harbour] = harboursOf([{ x, y, w, h, rot, def: HARBOUR }]),
          level = levelAt(map, x, y);
        if (wet(map, x, y) || wet(map, x + w - 1, y + h - 1)) continue;
        const room = harbour.water.every(
          (t) =>
            wet(map, t.x, t.y) &&
            wet(map, t.x + DIR_DX[dir], t.y + DIR_DY[dir]) &&
            levelAt(map, t.x, t.y) === level,
        );
        if (room) out.push(harbour);
      }
  }
  return out;
}
const cycleOf = (v: Voyage) => {
  // from one start of a rest to the next: the time at which the boat has gone round once
  let t = 1;
  const pace = (s: number) => outward({ ...v, start: 0 }, v.port!, s).pace;
  while (pace(t) === 0) t += 0.25;
  while (pace(t) !== 0) t += 0.25;
  return t;
};

describe("a harbour's boats", () => {
  const maps = [4242, 7, 91, 31337].map((seed) => generateMap(seed, { w: 128, h: 128 }));
  const plans = maps.flatMap((map) =>
    sites(map).map((harbour) => ({
      map,
      harbour,
      voyages: planHarbour(map, harbour, new Set(), new Set(), () => true),
    })),
  );

  it('sail from most harbours, from every side a harbour can face', () => {
    expect(plans.length).toBeGreaterThan(40);
    const sailing = plans.filter((p) => p.voyages.size > 0);
    expect(sailing.length).toBeGreaterThan(plans.length * 0.5);
    expect(new Set(sailing.map((p) => p.harbour.rot)).size).toBe(4);
  });

  it('lie at the jetty where their round starts and ends, with the bow to the quay', () => {
    for (const { harbour, voyages } of plans) {
      const berths = moored(harbour);
      for (const [n, v] of voyages) {
        for (const far of [0, v.length - 1e-6]) {
          const p = voyageAt(v, far);
          expect(Math.hypot(p.x - berths[n].x, p.y - berths[n].y)).toBeLessThan(0.02);
          expect(Math.cos(p.angle - berths[n].angle)).toBeGreaterThan(0.99);
        }
        expect(outward({ ...v, start: 0 }, v.port!, 0)).toEqual({ far: 0, pace: 0 });
      }
    }
  });

  it('keep to the water at the height of the quay, off the jetty', () => {
    for (const { map, harbour, voyages } of plans) {
      const level = levelAt(map, harbour.x, harbour.y),
        c = at(harbour, 0, 0),
        dir = seaward(harbour.rot);
      for (const v of voyages.values()) {
        const { half } = BOATS[v.id];
        for (const p of v.points) {
          const x = Math.round(p.x),
            y = Math.round(p.y);
          expect(wet(map, x, y) && levelAt(map, x, y) === level, `${p.x},${p.y}`).toBe(true);
          const far = (p.x - c.x) * DIR_DX[dir] + (p.y - c.y) * DIR_DY[dir],
            side = Math.abs((p.x - c.x) * DIR_DY[dir] + (p.y - c.y) * DIR_DX[dir]);
          // a hull is a third as wide as it is long
          if (far < JETTY_END) expect(side).toBeGreaterThan(half / 3 + 0.2);
        }
      }
    }
  });

  it('back out, turn without a jump and come in ahead', () => {
    for (const { voyages } of plans)
      for (const v of voyages.values()) {
        const step = v.length / v.points.length;
        for (let k = 0; k < v.points.length; k++) {
          const p = voyageAt(v, k * step),
            q = voyageAt(v, (k + 0.5) * step),
            r = voyageAt(v, Math.min(v.length - 1e-6, (k + 1) * step)),
            astern = (k + 1) * step < v.port!.astern,
            ahead = k * step > v.port!.astern + step,
            along = (r.x - p.x) * Math.cos(q.angle) + (r.y - p.y) * Math.sin(q.angle);
          if (astern) expect(along).toBeLessThan(0);
          if (ahead) expect(along).toBeGreaterThan(0);
          expect(Math.cos(r.angle - p.angle), `${k} of ${v.points.length}`).toBeGreaterThan(0.6);
        }
      }
  });

  it('rest at the jetty, keep one time and never meet', () => {
    for (const { voyages } of plans) {
      const all = [...voyages.values()];
      if (all.length < 2) continue;
      const [a, b] = all,
        cycle = cycleOf(a);
      expect(cycleOf(b)).toBeCloseTo(cycle, 0);
      for (const v of all) expect(v.port!.rest).toBeGreaterThanOrEqual(14 - 1e-6);
      for (let t = 0; t < cycle; t += 0.5) {
        const [p, q] = all.map((v) => voyageAt(v, outward(v, v.port!, t).far));
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(0.8);
      }
    }
  });

  it('keep off what lies in the water and the water others sail', () => {
    const { map, harbour, voyages } = plans.find((p) => p.voyages.size === 2)!;
    const [v] = voyages.values(),
      far = v.points[Math.floor(v.points.length * 0.6)],
      stone = Math.round(far.y) * map.w + Math.round(far.x);
    for (const [still, taken] of [
      [new Set([stone]), new Set<number>()],
      [new Set<number>(), new Set([stone])],
    ])
      for (const w of planHarbour(map, harbour, still, taken, () => true).values())
        for (const p of w.points) expect(Math.round(p.y) * map.w + Math.round(p.x)).not.toBe(stone);
    // nowhere to go: they stay at the jetty
    expect(planHarbour(map, harbour, new Set(), new Set(), () => false).size).toBe(0);
  });

  it('have a picture for every heading, and the jetty one for every side', () => {
    const { frames } = boats as { frames: Record<string, unknown> };
    for (const { id } of BERTHS)
      for (let k = 0; k < BOAT_HEADINGS; k++) expect(frames[`boats/${id}_${k}`]).toBeDefined();
    for (let r = 0; r < 4; r++) {
      expect(frames[`boats/jetty_water_r${r}`]).toBeDefined();
      for (let n = 0; n < 4; n++) expect(frames[`boats/jetty_r${r}_${n}`]).toBeDefined();
    }
  });
});
