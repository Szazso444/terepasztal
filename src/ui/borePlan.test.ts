import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { buildSave, migrate } from '../sim/save';
import { Terrain } from '../world/tiles';
import { goesBelow, planBore, wayTiles } from './borePlan';
import { BORE_RAMP } from '../world/below';
import { extendTrail, settleTrail } from './dragPath';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const ROW = 20;
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  w.builder.free = true;
  return w;
}
type Tile = { x: number; y: number };
/** The trail a drag through `stops` leaves. */
function drag(...stops: Tile[]) {
  let trail = [stops[0]];
  for (const to of stops.slice(1)) trail = extendTrail(trail, to) as Tile[];
  return settleTrail(trail);
}
const row = (x0: number, x1: number, y = ROW) => drag({ x: x0, y }, { x: x1, y });

describe('the drag with Below on', () => {
  it('goes with the straights of the tube and the guideway alone', () => {
    expect(goesBelow({ kind: 'straight', cls: 'hyperloop' })).toBe(true);
    expect(goesBelow({ kind: 'straight', cls: 'maglev' })).toBe(true);
    expect(goesBelow({ kind: 'curve', cls: 'maglev' })).toBe(false);
    expect(goesBelow({ kind: 'straight', cls: 'branch' })).toBe(false);
  });

  it('plans ramps at both ends and the rest below', () => {
    const w = world();
    const plan = planBore(w.builder, row(10, 29), 'hyperloop');
    expect(plan).toMatchObject({ ok: true, tiles: 20, below: 8 });
    expect(plan.path[0]).toEqual([10, ROW, 1, 'straight']);
    expect(w.track.pieces.size).toBe(0);
    expect(w.builder.placeBore(plan.path, plan.cls)).toBe(true);
  });

  it('counts the tiles along the way, the same for all of it and for what is below', () => {
    const ramps = 2 * BORE_RAMP;
    const straight = () => row(10, 40);
    const turned = () => drag({ x: 8, y: 30 }, { x: 24, y: 30 }, { x: 24, y: 46 });
    for (const [cls, way] of [
      ['hyperloop', straight()],
      ['maglev', straight()],
      ['maglev', turned()],
    ] as const) {
      const plan = planBore(world().builder, way, cls);
      expect(plan.reason).toBeUndefined();
      expect(plan.tiles).toBe(way.length);
      expect(plan.below).toBeLessThanOrEqual(plan.tiles);
      expect(plan.tiles - plan.below).toBe(ramps);
      expect(wayTiles(cls, plan.path)).toBe(plan.tiles);
    }
    // the tube takes no turn, and a stretch too short has nothing below
    expect(planBore(world().builder, turned(), 'hyperloop').below).toBe(0);
    expect(planBore(world().builder, row(10, 17), 'maglev').below).toBe(0);
  });

  it('says how many tiles are missing', () => {
    const plan = planBore(world().builder, row(10, 17), 'hyperloop');
    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe(STR.build.boreShort(5));
  });

  it('names what refuses and where', () => {
    const w = world();
    w.map.terrain[ROW * w.map.w + 12] = Terrain.Water;
    expect(planBore(w.builder, row(10, 29), 'hyperloop')).toMatchObject({
      reason: STR.build.boreRampWater,
      at: { x: 12, y: ROW },
    });
    // the tube takes no turn
    const bent = drag({ x: 10, y: 30 }, { x: 24, y: 30 }, { x: 24, y: 44 });
    expect(planBore(w.builder, bent, 'hyperloop').reason).toBe(STR.build.lineRefused.noCurves);
  });

  it('turns the guideway once below', () => {
    const w = world();
    const bent = drag({ x: 8, y: 30 }, { x: 24, y: 30 }, { x: 24, y: 46 });
    const plan = planBore(w.builder, bent, 'maglev');
    expect(plan.reason).toBeUndefined();
    expect(plan.path.some((p) => p[3] === 'curve')).toBe(true);
    expect(w.builder.placeBore(plan.path, plan.cls)).toBe(true);
  });

  it('joins the line it starts or ends on', () => {
    const w = world();
    const straight = { kind: 'straight', cls: 'hyperloop' } as const;
    for (const x of [8, 9, 10, 30, 31])
      expect(w.builder.placeTrack(x, ROW, straight, 1)).toBe(true);
    const plan = planBore(w.builder, row(10, 30), 'hyperloop');
    expect(plan).toMatchObject({ ok: true, tiles: 19 });
    expect(plan.path[0][0]).toBe(11);
    expect(w.builder.placeBore(plan.path, plan.cls)).toBe(true);
    expect(w.track.reach([w.track.key(8, ROW)]).size).toBe(24);
    // and a stretch goes on from a stretch's own ramp end
    expect(planBore(w.builder, row(29, 45), 'hyperloop').ok).toBe(false);
  });

  it('comes back through a save', () => {
    const w = world();
    const plan = planBore(w.builder, row(10, 29), 'hyperloop');
    w.builder.placeBore(plan.path, plan.cls);
    const saved = JSON.parse(
      JSON.stringify(
        buildSave({ track: w.track.tuples(), trains: [], bores: w.builder.boresToJSON() } as never),
      ),
    );
    const back = world();
    back.builder.loadBores(migrate(saved)!.bores);
    expect(back.builder.boresToJSON()).toEqual(w.builder.boresToJSON());
  });
});
