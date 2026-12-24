// The line run from a depot to good ground for a harvester (`planGroundLine`, src/sim/gateLine.ts):
// it ends beside the place it names, the builder accepts it, and ground no line can get to is left.

import { beforeEach, describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { DIRS, DIR_DX, DIR_DY } from '../engine/iso';
import { line, simWorld, station, type SimWorld } from '../testing/simWorld';
import { TERRAIN_NAMES, Terrain } from '../world/tiles';
import { LAST_AGE } from './ages';
import { content } from '../data/content';
import { outward, planGroundLine, type LineStart } from './gateLine';
import { DEFAULT_RULES, rules } from './rules';
import { resetStationIds, type Station } from './stations';
import { DEFAULT_SUPPLY, setSupplyMode } from './supply';
import { POOR_GROUND } from './territory';

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetStationIds(1);
});

const SIZE = 64;

/** A depot in the middle of open grass, every chunk owned and a stock that pays for anything. */
function game(): { w: SimWorld; depot: Station; starts: LineStart[] } {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = LAST_AGE;
  w.economy.money = 1e9;
  rules.buildReach = 1000;
  const depot = station(w, 'depot', 32, 32);
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const c of content.cargo) stock.amounts.set(c.id, 1e9);
  const starts = depot.gateTiles().flatMap((gate) => [{ ...gate, d: outward(depot, gate)!, gate }]);
  return { w, depot, starts };
}

function paint(w: SimWorld, x0: number, y0: number, x1: number, y1: number, t: Terrain) {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) w.map.terrain[y * SIZE + x] = t;
}

/** The tiles joined to a start's way by open ground, four ways, with no thought of curves. */
function openFrom(w: SimWorld, s: LineStart): Set<string> {
  const seen = new Set<string>();
  const queue = [{ x: s.x + DIR_DX[s.d], y: s.y + DIR_DY[s.d] }];
  for (const { x, y } of queue) {
    if (seen.has(`${x},${y}`) || !w.builder.openGround(x, y)) continue;
    seen.add(`${x},${y}`);
    for (const d of DIRS) queue.push({ x: x + DIR_DX[d], y: y + DIR_DY[d] });
  }
  return seen;
}

/** Everything a plan promises, read back from the builder; the plan is laid to do so. */
function expectLine(
  w: SimWorld,
  starts: readonly LineStart[],
  plan: NonNullable<ReturnType<typeof planGroundLine>>,
  length: number,
  defId: string,
  label: string,
) {
  const { at, gate, pieces } = plan;
  const from = starts.find((s) => s.gate.x === gate.x && s.gate.y === gate.y)!;
  expect(from, `${label}: out of one of the starts`).toBeDefined();
  expect(w.builder.openGround(at.x, at.y), `${label}: the place is open`).toBe(true);
  expect(
    w.builder.harvestFactor(at.x, at.y, defId),
    `${label}: good ground`,
  ).toBeGreaterThanOrEqual(POOR_GROUND);
  const open = openFrom(w, from);
  expect(
    DIRS.some((d) => open.has(`${at.x + DIR_DX[d]},${at.y + DIR_DY[d]}`)),
    `${label}: not walled off`,
  ).toBe(true);
  expect(pieces.length, `${label}: room for the train`).toBeGreaterThanOrEqual(
    Math.min(4, Math.ceil(length) + 1),
  );
  expect(
    pieces.map((p) => `${p.x},${p.y}`),
    `${label}: nothing on the place itself`,
  ).not.toContain(`${at.x},${at.y}`);
  const check = w.builder.checkLine(pieces);
  expect(check.at, `${label}: ${check.reason}`).toBeUndefined();
  expect([check.ok, plan.affordable], `${label}: paid for`).toEqual([true, true]);
  expect(w.builder.placeLine(pieces), `${label}: laid`).toBe(true);
  // the rails run unbroken from the gate to a tile beside the place
  const reached = w.track.reach([gate.y * SIZE + gate.x]);
  expect(
    DIRS.some((d) => reached.has((at.y + DIR_DY[d]) * SIZE + at.x + DIR_DX[d])),
    `${label}: the line reaches the place`,
  ).toBe(true);
  const stands = [0, 1, 2, 3].map((rot) => w.builder.checkStation(at.x, at.y, defId, rot));
  expect(
    stands.some((c) => c.ok),
    `${label}: the yard stands there: ${stands[0].reason}`,
  ).toBe(true);
}

const GROUND: Record<string, Terrain> = { lumber: Terrain.Forest, quarry: Terrain.Rock };

describe('the line run to good ground', () => {
  it('reaches the place it names, is accepted, and lets the yard stand there', () => {
    let planned = 0;
    for (let seed = 1; seed <= 30; seed++) {
      resetStationIds(1);
      const { w, starts } = game();
      const rng = new Rng(seed);
      const defId = rng.pick(['lumber', 'quarry']);
      for (let n = rng.int(1, 4); n > 0; n--) {
        const x = rng.int(4, 56);
        const y = rng.int(4, 56);
        paint(w, x, y, x + rng.int(2, 7), y + rng.int(2, 7), GROUND[defId]);
      }
      // ponds in the way
      for (let n = rng.int(0, 12); n > 0; n--) {
        const x = rng.int(4, 56);
        const y = rng.int(4, 56);
        paint(w, x, y, x + rng.int(0, 5), y + rng.int(0, 5), Terrain.Water);
      }
      paint(w, 26, 26, 38, 38, Terrain.Grass);
      const length = rng.int(3, 8);
      const plan = planGroundLine(w.builder, starts, 'branch', length, defId);
      if (!plan) continue;
      planned++;
      expectLine(w, starts, plan, length, defId, `seed ${seed} (${defId}, length ${length})`);
    }
    expect(planned, 'lines were found').toBeGreaterThan(15);
  }, 60_000);

  /** A rich wood ringed by `wall`, too thick for a yard outside to reach a tree across it. */
  function ringed(w: SimWorld, wall: Terrain) {
    paint(w, 38, 18, 60, 46, wall);
    paint(w, 44, 24, 54, 40, Terrain.Forest);
    paint(w, 47, 30, 51, 34, Terrain.Grass);
    expect(w.builder.harvestFactor(49, 32, 'lumber')).toBeGreaterThanOrEqual(POOR_GROUND);
  }

  for (const wall of [Terrain.Water, Terrain.Rock, Terrain.Mountain]) {
    it(`leaves a wood walled off by ${TERRAIN_NAMES[wall]} for one it can get to`, () => {
      const { w, starts } = game();
      ringed(w, wall);
      // a smaller wood in the open, the other way
      paint(w, 10, 29, 14, 35, Terrain.Forest);
      const plan = planGroundLine(w.builder, starts, 'branch', 5, 'lumber');
      expect(plan).not.toBeNull();
      expect(plan!.at.x, 'in the open wood').toBeLessThan(24);
      expectLine(w, starts, plan!, 5, 'lumber', TERRAIN_NAMES[wall]);
    });

    it(`gives no line when the only wood is walled off by ${TERRAIN_NAMES[wall]}`, () => {
      const { w, starts } = game();
      ringed(w, wall);
      expect(planGroundLine(w.builder, starts, 'branch', 5, 'lumber')).toBeNull();
    });
  }

  it('gives none for poor ground, for a station that wants water, or one with no ground', () => {
    const { w, starts } = game();
    paint(w, 10, 29, 10, 30, Terrain.Forest);
    expect(planGroundLine(w.builder, starts, 'branch', 5, 'lumber')).toBeNull();
    paint(w, 10, 29, 14, 35, Terrain.Water);
    for (const id of ['pump', 'harbour', 'warehouse', 'station'])
      expect(planGroundLine(w.builder, starts, 'branch', 5, id), id).toBeNull();
  });

  it('runs on from the open end of rails that are there', () => {
    const { w, depot } = game();
    const gate = depot.gateTiles()[0];
    const d = outward(depot, gate)!;
    const end = gate.x + DIR_DX[d] * 5;
    line(w, gate.x, gate.y, end);
    paint(
      w,
      end + DIR_DX[d] * 8 - 3,
      gate.y + 6,
      end + DIR_DX[d] * 8 + 3,
      gate.y + 12,
      Terrain.Forest,
    );
    const starts = [{ x: end, y: gate.y, d, gate }];
    const plan = planGroundLine(w.builder, starts, 'branch', 0, 'lumber');
    expect(plan).not.toBeNull();
    expectLine(w, starts, plan!, 0, 'lumber', 'from the end');
  });
});
