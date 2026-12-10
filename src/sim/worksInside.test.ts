import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { Builder } from './build';
import { BUILDING_DEFS, standsInside } from './buildings';
import { Economy } from './economy';
import { rules, DEFAULT_RULES } from './rules';
import { storeWith } from '../testing/storeFixtures';
import { STR } from '../strings';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

// Works inside a mountain (the author, 2026-12-09): with the Drill on, a works low enough for a
// floor's ceiling stands in a dug room; a tall one does not, and none stands over a tunnel.

const SIZE = 32;
/** A ridge four levels high across columns 14 to 17, with a tunnel dug through it along row 10. */
function mountain() {
  const map = emptyMap(4242, SIZE, SIZE, Terrain.Grass),
    track = new TrackGraph(SIZE, SIZE),
    { stores, depot } = storeWith({}, { x: 16, y: 16 }),
    economy = new Economy();
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const plane = new Uint8Array(SIZE * SIZE);
  for (let y = 1; y < SIZE - 1; y++) for (let x = 14; x <= 17; x++) plane[y * SIZE + x] = 4;
  map.generatedLevel = plane;
  economy.tier = 2;
  economy.money = 1_000_000;
  for (const k of ['wood', 'stone', 'iron', 'coal', 'steel', 'copper']) depot.amounts.set(k, 5000);
  const builder = new Builder(map, regions, track, economy, stores);
  expect(builder.dig([13, 14, 15, 16, 17, 18].map((x) => ({ x, y: 10 })))).toBe(true);
  return { map, builder, under: builder.underground };
}
const LOW = BUILDING_DEFS.map((d) => d.id).filter(standsInside);

describe('works inside a mountain', () => {
  it('some works are marked low enough, and the tall ones are not', () => {
    expect(LOW).toContain('kiln');
    expect(LOW).toContain('grinder');
    expect(LOW).not.toContain('windmill');
    expect(LOW).not.toContain('power_plant');
  });
  it('a low works stands in a dug room with the Drill on', () => {
    const w = mountain();
    expect(w.under.isDug(15, 10)).toBe(true);
    w.builder.insideMode = true;
    const c = w.builder.checkBuilding(15, 10, 'kiln');
    expect(c.ok, c.reason).toBe(true);
    expect(w.builder.placeBuilding(15, 10, 'kiln')).toBeTruthy();
    expect(w.builder.buildingAt(15, 10)?.id).toBe('kiln');
  });
  it('a tall works is refused there, with its reason', () => {
    const w = mountain();
    w.builder.insideMode = true;
    const c = w.builder.checkBuilding(15, 10, 'windmill');
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(STR.build.tooTallInside);
  });
  it('with the Drill off nothing stands over a tunnel, low or not', () => {
    const w = mountain();
    const c = w.builder.checkBuilding(15, 10, 'kiln');
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(STR.build.overTunnel);
  });
  it('with the Drill on a works needs a room: undug ground refuses', () => {
    const w = mountain();
    w.builder.insideMode = true;
    const c = w.builder.checkBuilding(15, 20, 'kiln');
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(STR.build.roomNotDug);
    expect(w.builder.checkBuilding(5, 5, 'kiln').reason).toBe(STR.build.roomNotDug);
  });
  it('rail and a works do not share a room tile, and the room is not back-filled under a works', () => {
    const w = mountain();
    w.builder.insideMode = true;
    expect(w.builder.placeBuilding(15, 10, 'kiln')).toBeTruthy();
    expect(w.builder.checkTrack(15, 10, { kind: 'straight', cls: 'branch' }, 1).ok).toBe(false);
    expect(w.builder.fillRefund(15, 10)).toBeNull();
    expect(w.builder.fillDug(15, 10)).toBe(false);
    expect(w.builder.removeBuilding(15, 10)).toBe(true);
    expect(w.builder.fillRefund(15, 10)).not.toBeNull();
  });
});
