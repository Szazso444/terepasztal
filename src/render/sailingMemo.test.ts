/**
 * A plan that keeps its searches (`SearchMemo`) gives the courses a plan from nothing gives: the
 * latter is the oracle, over maps with harbours and random changes to what the searches read.
 */
import { describe, expect, it } from 'vitest';
import { harboursOf, seaward, type Harbour } from '../sim/harbour';
import { stationDef } from '../sim/stations';
import { DIR_DX, DIR_DY } from '../engine/iso';
import { Rng } from '../engine/rng';
import { generateMap } from '../world/mapgen';
import { Terrain, type GameMap } from '../world/tiles';
import { planHarbour } from './harbourBoats';
import { BOATS, planVoyages, type SearchMemo, type Vessel, type Voyage } from './sailing';
import { waterLifeFor } from './waterLife';

const open = { occupied: () => false, paved: () => false, deck: () => false };
const HARBOUR = stationDef('harbour');

/** A few harbours with water for their jetty. */
function harbours(map: GameMap): Harbour[] {
  const out: Harbour[] = [];
  const wet = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < map.w && y < map.h && map.terrain[y * map.w + x] === Terrain.Water;
  for (let y = 2; y < map.h - 3 && out.length < 8; y += 3)
    for (let x = 2; x < map.w - 3 && out.length < 8; x += 3)
      for (let rot = 0; rot < 4; rot++) {
        const w = rot % 2 ? 1 : 2,
          h = rot % 2 ? 2 : 1,
          dir = seaward(rot),
          [harbour] = harboursOf([{ x, y, w, h, rot, def: HARBOUR }]);
        if (wet(x, y)) continue;
        if (
          harbour.water.every((t) => wet(t.x, t.y) && wet(t.x + DIR_DX[dir], t.y + DIR_DY[dir])) &&
          out.every((o) => Math.abs(o.x - x) + Math.abs(o.y - y) > 12)
        ) {
          out.push(harbour);
          break;
        }
      }
  return out;
}

interface Memos {
  rounds: SearchMemo<Map<number, Voyage>>;
  courses: SearchMemo<Voyage | null>;
}
/** The whole plan as boatView.ts makes it. */
function plan(
  map: GameMap,
  ports: readonly Harbour[],
  vessels: readonly Vessel[],
  still: ReadonlySet<number>,
  clear: (x: number, y: number) => boolean,
  memos?: Memos,
) {
  const taken = new Set<number>(),
    rounds = ports.map((h) => planHarbour(map, h, new Set(), taken, clear, memos?.rounds)),
    kept = new Set(still);
  for (const h of ports) for (const t of h.water) kept.add(t.y * map.w + t.x);
  const courses = planVoyages(map, vessels, kept, clear, taken, memos?.courses);
  return { rounds, courses, taken };
}

describe('a plan that keeps its searches', () => {
  for (const seed of [4242, 7, 91, 31337])
    it(`gives the courses of a plan from nothing as map ${seed} changes`, () => {
      const map = generateMap(seed, { w: 96, h: 96 }),
        rng = new Rng(seed),
        vessels: Vessel[] = [],
        still = new Set<number>(),
        water: number[] = [];
      for (let y = 0; y < map.h; y++)
        for (let x = 0; x < map.w; x++) {
          if (map.terrain[y * map.w + x] === Terrain.Water) water.push(y * map.w + x);
          for (const p of waterLifeFor(map, x, y, open))
            if (BOATS[p.id]) vessels.push(p);
            else still.add(y * map.w + x);
        }
      const all = harbours(map),
        built = new Set<number>(),
        memos: Memos = { rounds: new Map(), courses: new Map() };
      let ports = all,
        boats = [...vessels];
      expect(all.length).toBeGreaterThan(2);
      const near = () => {
        // where it matters: on or beside water, often beside a boat
        const v = vessels.length && rng.chance(0.6) ? rng.pick(vessels) : null;
        return v
          ? Math.round(v.y + rng.range(-5, 5)) * map.w + Math.round(v.x + rng.range(-5, 5))
          : rng.pick(water);
      };
      for (let step = 0; step < 40; step++) {
        const op = rng.next();
        if (op < 0.35) for (let k = rng.int(1, 6); k > 0; k--) built.add(near());
        else if (op < 0.5) for (const i of [...built].slice(0, 4)) built.delete(i);
        else if (op < 0.6) boats = vessels.filter(() => rng.chance(0.9));
        // the order the tiles were built in is the order the boats are listed in
        else if (op < 0.65) boats = [...boats.slice(3), ...boats.slice(0, 3)];
        else if (op < 0.75) ports = all.filter(() => rng.chance(0.7));
        else if (op < 0.85) {
          const i = near();
          if (i >= 0 && i < map.terrain.length)
            map.terrain[i] = map.terrain[i] === Terrain.Water ? Terrain.Grass : Terrain.Water;
        } else if (op < 0.9) still.add(near());
        const clear = (x: number, y: number) => !built.has(y * map.w + x),
          got = plan(map, ports, boats, still, clear, memos),
          want = plan(map, ports, boats, still, clear);
        expect(got).toEqual(want);
      }
    });

  it('searches again only for what a change reaches', () => {
    const map = generateMap(4242, { w: 96, h: 96 }),
      vessels: Vessel[] = [];
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++)
        for (const p of waterLifeFor(map, x, y, open)) if (BOATS[p.id]) vessels.push(p);
    const ports = harbours(map),
      memos: Memos = { rounds: new Map(), courses: new Map() },
      asked: number[] = [];
    let built = -1;
    const clear = (x: number, y: number) => {
      asked.push(y * map.w + x);
      return y * map.w + x !== built;
    };
    const first = plan(map, ports, vessels, new Set(), clear, memos);
    expect(first.courses.size).toBeGreaterThan(3);
    const asks = asked.length;
    asked.length = 0;
    const again = plan(map, ports, vessels, new Set(), clear, memos);
    // nothing changed: every course is the one found before, and no tile more is asked
    for (const [n, v] of again.courses) expect(v).toBe(first.courses.get(n));
    again.rounds.forEach((r, n) => expect(r).toBe(first.rounds[n]));
    expect(asked.length).toBeLessThanOrEqual(asks);
    // a house on a tile one course sails: the courses that never asked about it stay as they were
    const [n, hit] = [...first.courses][first.courses.size - 1];
    built = Math.round(hit.points[0].y + 0) * map.w + Math.round(hit.points[0].x);
    const after = plan(map, ports, vessels, new Set(), clear, memos);
    expect(after.courses.get(n)).not.toBe(hit);
    const same = [...after.courses].filter(([k, v]) => first.courses.get(k) === v);
    expect(same.length).toBeGreaterThan(first.courses.size / 2);
  });
});
