import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { Builder, type LinePiece } from './build';
import { Economy } from './economy';
import { DEFAULT_RULES, rules } from './rules';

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
  const { stores } = storeWith({ wood: 500, stone: 500, iron: 500 }, { x: SIZE - 1, y: SIZE - 1 });
  const builder = new Builder(map, regions, new TrackGraph(SIZE, SIZE), economy, stores);
  builder.insideMode = true;
  return { economy, builder, under: builder.underground };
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
});
