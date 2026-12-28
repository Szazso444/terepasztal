import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { Builder, type LinePiece } from './build';
import { SUPPLY_DEFS } from './catenary';
import { Economy } from './economy';
import { DEFAULT_RULES, rules } from './rules';
import { STR } from '../strings';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/**
 * A line laid with the Drill on digs its own way (#818): one drag through a hill digs the cover,
 * cuts the foot, sets the portals and lays the rail, and runs out over open ground.
 */
const SIZE = 24,
  Y = 12;

/** Grass with a ridge across x 8..14 that peaks at level 4, flat elsewhere; stock and money. */
function world(money = 1_000_000) {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass),
    regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const plane = new Uint8Array(SIZE * SIZE);
  for (let y = 1; y < SIZE - 1; y++)
    for (let x = 8; x <= 14; x++) plane[y * SIZE + x] = Math.max(0, 4 - Math.abs(x - 11));
  map.generatedLevel = plane;
  map.groundLevel = undefined;
  const economy = new Economy();
  economy.money = money;
  const { stores, depot } = storeWith(
    { wood: 500, stone: 500, iron: 500, electronics: 500 },
    { x: SIZE - 1, y: SIZE - 1 },
  );
  const builder = new Builder(map, regions, new TrackGraph(SIZE, SIZE), economy, stores);
  builder.insideMode = true;
  return { economy, builder, depot, under: builder.underground };
}
const line = (x0: number, x1: number, y = Y): LinePiece[] =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => ({
    kind: 'track',
    x: x0 + i,
    y,
    item: { kind: 'straight', cls: 'narrow' },
    rot: 1,
  }));

describe('a line laid with the Drill on', () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES, { lineAgeLocks: 0, buildReach: 999, narrowUnlocked: true });
  });
  afterEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });

  it('digs through the hill, sets both portals and lays every piece', () => {
    const { builder, under, economy } = world();
    const pieces = line(4, 18);
    const check = builder.checkDrillLine(pieces);
    expect(check.ok).toBe(true);
    expect(check.dig?.dig.length).toBeGreaterThan(0);
    expect(check.dig?.portals).toHaveLength(2);
    expect(check.cost.money).toBeGreaterThan(0);
    expect(builder.placeDrillLine(pieces)).toBe('laid');
    for (const p of pieces) expect(builder.track.get(p.x, p.y)?.kind).toBe('straight');
    expect(under.isDug(11, Y)).toBe(true);
    expect(under.portals()).toHaveLength(2);
    expect(economy.money).toBe(1_000_000 - (check.cost.money ?? 0));
  });

  it('runs on open ground as any line does, with nothing to dig', () => {
    const { builder, under, economy } = world();
    const pieces = line(2, 6);
    const check = builder.checkDrillLine(pieces);
    expect(check.ok).toBe(true);
    expect(check.dig).toBeNull();
    expect(builder.placeDrillLine(pieces)).toBe('laid');
    expect(under.portals()).toHaveLength(0);
    expect(economy.money).toBe(1_000_000);
  });

  it('lays nothing and digs nothing when the dig cannot be paid', () => {
    const { builder, under, economy } = world(10);
    const pieces = line(4, 18);
    const check = builder.checkDrillLine(pieces);
    expect(check.ok).toBe(false);
    expect(builder.placeDrillLine(pieces)).toBe('none');
    expect(builder.track.pieces.size).toBe(0);
    expect(under.isDug(11, Y)).toBe(false);
    expect(economy.money).toBe(10);
  });

  it('with the Drill off the same line goes over the top and digs nothing', () => {
    const { builder, under } = world();
    builder.insideMode = false;
    expect(builder.placeLine(line(4, 18))).toBe(true);
    expect(under.isDug(11, Y)).toBe(false);
  });

  /** `pieces` with catenary strung on the tile at `x`. */
  const wiredAt = (pieces: LinePiece[], x: number): LinePiece[] =>
    pieces.map((p) =>
      p.kind === 'track' && p.x === x
        ? { ...p, wires: [{ x, y: p.y, supply: 'catenary' as const }] }
        : p,
    );
  const wireCost = () => SUPPLY_DEFS.catenary.cost;

  it('prices the wire of a dug straight with its rail, and pays it', () => {
    const bare = world();
    bare.economy.tier = 2;
    const without = bare.builder.checkDrillLine(line(4, 18));

    const { builder, economy, depot } = world();
    economy.tier = 2;
    const pieces = wiredAt(line(4, 18), 11);
    const check = builder.checkDrillLine(pieces);
    expect(check.ok).toBe(true);
    for (const [k, v] of Object.entries(wireCost()))
      expect((check.cost[k] ?? 0) - (without.cost[k] ?? 0)).toBeCloseTo(v * rules.buildCostMul);
    const iron = depot.amounts.get('iron')!;
    expect(builder.placeDrillLine(pieces)).toBe('laid');
    expect(iron - depot.amounts.get('iron')!).toBeCloseTo(check.cost.iron!);
  });

  it('refuses a wire whose supply its age has not opened, dug straight or not', () => {
    const { builder } = world();
    for (const x of [11, 5]) {
      const check = builder.checkDrillLine(wiredAt(line(4, 18), x));
      expect(check).toMatchObject({ ok: false, reason: STR.build.tierLocked(2), at: x - 4 });
    }
    expect(builder.checkLine(wiredAt(line(2, 6), 4))).toMatchObject({
      ok: false,
      reason: STR.build.tierLocked(2),
      at: 2,
    });
  });

  it('refuses a wire in the tube', () => {
    const { builder, economy } = world();
    economy.tier = 5;
    builder.insideMode = false;
    const tube = line(2, 6).map((p): LinePiece =>
      p.kind === 'track' ? { ...p, item: { kind: 'straight', cls: 'hyperloop' } } : p,
    );
    expect(builder.checkLine(tube).ok).toBe(true);
    expect(builder.checkLine(wiredAt(tube, 4))).toMatchObject({
      ok: false,
      reason: STR.build.tubeNoWire,
      at: 2,
    });
  });
});
