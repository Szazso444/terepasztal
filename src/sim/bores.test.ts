import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { BELOW, type BorePiece } from '../world/below';
import { findPath } from '../world/pathfinding';
import { Terrain } from '../world/tiles';
import { pieceCost, type TrackClass, type TrackItem } from '../world/track';
import { boreRampTuples } from './build';
import { rampLength } from '../world/clearance';
import { Commands } from './commands';
import { expandSave } from './expand';
import { DEFAULT_RULES, rules } from './rules';
import { migrate, SAVE_VERSION, type SaveGame } from './save';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const ROW = 20;
const GOODS = { wood: 400, stone: 400, iron: 480, electronics: 100 };
const RAIL: TrackItem = { kind: 'straight', cls: 'branch' };
const TUBE: TrackItem = { kind: 'straight', cls: 'hyperloop' };

/** A grass map owned whole, in the last age, with a depot full of goods near the bores. */
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  const depot = station(w, 'depot', 20, ROW - 6);
  w.builder.free = false;
  const stock = w.stores.byKey(`st:${depot.id}`)!;
  for (const [id, n] of Object.entries(GOODS)) stock.amounts.set(id, n);
  return { ...w, depot, stock };
}
/** The pieces of a straight stretch from (x, y) eastwards. */
const path = (x: number, y: number, n: number, d: Dir = Dir.E) => straightBore(x, y, d, n).path;
const water = (w: SimWorld, x: number, y: number) =>
  (w.map.terrain[y * w.map.w + x] = Terrain.Water);
const held = (w: ReturnType<typeof world>) =>
  Object.fromEntries(Object.keys(GOODS).map((id) => [id, w.stock.amounts.get(id)]));

/** Make every question about the ground throw when it is asked of a row below. */
function guard(w: SimWorld) {
  const size = w.map.w * w.map.h;
  w.map.terrain = new Proxy(w.map.terrain, {
    get(t, p) {
      if (typeof p === 'string' && /^\d+$/.test(p) && Number(p) >= size)
        throw new Error(`terrain asked at ${p}`);
      const v = Reflect.get(t, p);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  const above = (name: string, y: number) => {
    if (y >= w.map.h) throw new Error(`${name} asked of row ${y}`);
  };
  w.builder.groundCheck = (_x, y) => (above('groundCheck', y), true);
  w.builder.underSea = (_x, y) => (above('underSea', y), false);
  const dug = w.builder.underground.isDug.bind(w.builder.underground);
  w.builder.underground.isDug = (x, y) => (above('isDug', y), dug(x, y));
}

describe('building a line below', () => {
  it('takes two ramps and a tile below, and says how many are missing', () => {
    const w = world();
    expect(w.builder.checkBore(path(10, ROW, 9), 'hyperloop').reason).toBe(STR.build.boreShort(4));
    expect(w.builder.checkBore(path(10, ROW, 13), 'hyperloop').ok).toBe(true);
    expect(w.builder.checkBore(path(10, ROW, 13), 'branch').reason).toBeUndefined();
  });

  it('costs twice a tile under the ground, three times under water', () => {
    const w = world();
    water(w, 17, ROW);
    water(w, 18, ROW);
    const c = w.builder.checkBore(path(10, ROW, 15), 'hyperloop');
    expect(c.wet.filter(Boolean)).toHaveLength(2);
    const one = pieceCost('straight', 'hyperloop');
    const grass = w.builder.terrainMul(10, ROW, { cls: 'hyperloop' });
    for (const [id, n] of Object.entries(one))
      expect(c.cost[id]).toBe(Math.ceil(n * (12 * 2 * grass + 1 * 2 + 2 * 3)));
  });

  it('passes under what stands, leaves the surface as it was, and takes turns with nothing', () => {
    const w = world();
    for (let y = ROW - 2; y <= ROW + 2; y++)
      expect(w.builder.placeTrack(18, y, RAIL, 0)).toBe(true);
    expect(w.builder.placeRoad(19, ROW)).toBe(true);
    w.builder.free = true;
    expect(w.builder.checkBuilding(27, ROW, 'windmill').reason).toBeUndefined();
    expect(w.builder.placeBuilding(27, ROW, 'windmill')).not.toBeNull();
    w.builder.free = false;
    for (let x = 22; x <= 23; x++) water(w, x, ROW);
    guard(w);
    const before = () => [w.track.tuples(), w.builder.roads.toJSON(), w.builder.buildings.size];
    const was = before();
    expect(w.builder.checkBore(path(10, ROW, 24), 'hyperloop').reason).toBeUndefined();
    expect(w.builder.placeBore(path(10, ROW, 24), 'hyperloop')).toBe(true);
    expect(before()).toEqual(was);
    const through = findPath(w.track, { x: 10, y: ROW, in: Dir.W }, (x) => x === 33)!;
    expect(through).toHaveLength(24);
    expect(through.filter((s) => s.y === ROW + BELOW)).toHaveLength(12);
    expect(w.track.get(18, ROW)!.cls).toBe('branch');
    expect(w.track.connected(18, ROW, Dir.N)).toBe(true);
  });

  it('keeps everything else off its ramps, and another line off its columns', () => {
    const w = world();
    expect(w.builder.placeBore(path(10, ROW, 16), 'hyperloop')).toBe(true);
    expect(w.builder.checkTrack(11, ROW, RAIL, 0).reason).toBe(STR.build.boreRamp);
    expect(w.builder.checkTrack(11, ROW, TUBE, 1).reason).toBe(STR.build.boreRamp);
    expect(w.builder.checkRoad(11, ROW).reason).toBe(STR.build.boreRamp);
    expect(w.builder.canPlaceDecor(11, ROW, 'signal')).toBe(STR.build.boreRamp);
    expect(w.builder.checkSupply(11, ROW, 'catenary').reason).toBe(STR.build.tubeNoWire);
    expect(w.builder.checkStation(11, ROW + 1, 'station', 0).reason).toBe(STR.build.boreRamp);
    expect(w.builder.holdsLevel(11, ROW + 1)).toBe(true);
    // over the line below the ground is as free as ever
    expect(w.builder.checkTrack(17, ROW, RAIL, 0).ok).toBe(true);
    expect(w.builder.checkRoad(17, ROW).ok).toBe(true);
    // a second line crossing it below, or diving where it lies
    expect(w.builder.checkBore(path(17, ROW - 8, 17, Dir.S), 'maglev').reason).toBe(
      STR.build.boreCross,
    );
    expect(w.builder.checkBore(path(17, ROW, 13), 'hyperloop').reason).toBe(
      STR.build.boreRampInWay(STR.build.boreHere),
    );
    // and the Drill
    expect(w.builder.reshapeGround([{ x: 17, y: ROW }], 1)).toBe(true);
    const dig = w.builder.checkDig([ROW - 1, ROW, ROW + 1].map((y) => ({ x: 17, y })));
    expect(dig.ok).toBe(false);
    expect(dig.reason).toBe(STR.build.boreHere);
  });

  it('refuses a tile the Drill made', () => {
    const w = world();
    w.builder.underground.cut(17, ROW);
    expect(w.builder.checkBore(path(10, ROW, 15), 'hyperloop').reason).toBe(STR.build.inCutting);
  });

  it('joins the surface line at its end, and no other gauge', () => {
    const w = world();
    expect(w.builder.placeTrack(9, ROW, TUBE, 1)).toBe(true);
    expect(w.builder.checkBore(path(10, ROW, 2 * rampLength('maglev') + 1), 'maglev').reason).toBe(
      STR.build.gaugeBreak,
    );
    expect(w.builder.placeBore(path(10, ROW, 13), 'hyperloop')).toBe(true);
    expect(w.track.connected(9, ROW, Dir.E)).toBe(true);
    expect(w.builder.placeTrack(23, ROW, TUBE, 1)).toBe(true);
    expect(w.track.connected(22, ROW, Dir.E)).toBe(true);
  });

  it('lets the guideway turn once below, never the tube', () => {
    const w = world();
    const r = rampLength('maglev'),
      /** the column the curve starts on */
      c = 9 + r + 1;
    const long: BorePiece[] = [
      ...path(9, ROW, r + 1),
      [c, ROW, 2, 'curve'],
      [c + 4, ROW + 5, 0, 'straight'],
      ...straightBore(c + 4, ROW + 6, Dir.S, r).path,
    ];
    expect(w.builder.checkBore(long, 'hyperloop').reason).toBe(STR.build.boreShape);
    expect(w.builder.checkBore(long, 'maglev').reason).toBeUndefined();
    guard(w);
    expect(w.builder.placeBore(long, 'maglev')).toBe(true);
    const through = findPath(w.track, { x: 9, y: ROW, in: Dir.W }, (x, y) => y === ROW + 5 + r);
    expect(through?.at(-1)).toMatchObject({ x: c + 4, y: ROW + 5 + r });
    expect(w.builder.removeBore(c + 2, ROW + 2)).toBe(true);
    expect([...w.track.pieces.values()].some((p) => p.cls === 'maglev')).toBe(false);
  });

  it('is taken up whole from any tile of it, for the share track gives back', () => {
    const w = world();
    water(w, 17, ROW);
    const full = held(w);
    expect(w.builder.placeBore(path(10, ROW, 15), 'hyperloop')).toBe(true);
    const paid = held(w);
    w.map.terrain[ROW * w.map.w + 17] = Terrain.Grass;
    expect(w.builder.removeTrack(12, ROW)).toBe(true);
    expect(w.track.pieces.size).toBe(0);
    expect(w.builder.bores).toEqual([]);
    // by what was paid: fourteen tiles under the ground, one under water
    const one = pieceCost('straight', 'hyperloop');
    for (const [id, n] of Object.entries(one)) {
      const back = Math.floor(n * (14 * 2 + 3) * rules.refundRate);
      expect(held(w)[id]! - paid[id]!, id).toBe(back);
      expect(held(w)[id]!).toBeLessThanOrEqual(full[id]!);
    }
  });

  it('is undone and redone whole, with what it cost', () => {
    const w = world();
    const commands = new Commands(w);
    const state = () => ({
      pieces: [...w.track.pieces].map(([k, p]) => [k, p.cls, p.bore, p.mouth]).sort(),
      bores: w.builder.boresToJSON(),
      goods: held(w),
      money: w.economy.money,
    });
    const empty = state();
    commands.act(() => w.builder.placeBore(path(10, ROW, 15), 'hyperloop'));
    const built = state();
    expect(commands.history.undoLabel).toBe(
      STR.history.builtTiles(15, STR.history.tunnelOf(STR.toolbar.trackClass.hyperloop)),
    );
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(state()).toEqual(empty);
    expect(commands.history.redo()).toEqual({ ok: true });
    expect(state()).toEqual(built);
    commands.act(() => w.builder.removeTrack(14, ROW));
    expect(w.builder.bores).toHaveLength(0);
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(state()).toEqual(built);
  });
});

describe('a saved line below', () => {
  function saved() {
    const w = world();
    water(w, 17, ROW);
    w.builder.placeBore(path(10, ROW, 15), 'hyperloop');
    return { w, bores: w.builder.boresToJSON() };
  }

  it('loads as it stood, and is no part of the plain track list', () => {
    const { w, bores } = saved();
    expect(w.track.tuples()).toEqual([]);
    const back = world();
    back.builder.loadBores(JSON.parse(JSON.stringify(bores)));
    expect(back.builder.boresToJSON()).toEqual(bores);
    expect([...back.track.pieces]).toEqual([...w.track.pieces]);
    expect(boreRampTuples(bores)).toHaveLength(12);
  });

  it('leaves out what is no stretch or finds its place taken', () => {
    const { bores } = saved();
    const back = world();
    back.builder.loadBores([...bores, ...bores, null, { cls: 'branch', path: [], wet: [] }]);
    expect(back.builder.bores).toHaveLength(1);
  });

  it('moves with the map when it grows', () => {
    const { bores } = saved();
    const save = {
      world: { kind: 'generated', seed: 1, params: { w: 64, h: 64 } },
      track: [],
      stations: [],
      trains: [],
      camera: { x: 0, y: 0 },
      bores,
    } as unknown as SaveGame;
    expect(expandSave(save).bores![0].path[0]).toEqual([42, ROW + 32, 1, 'straight']);
    expect(expandSave(save).bores![0].wet).toEqual(bores[0].wet);
  });

  it('is empty in a save from before', () => {
    const old = { version: SAVE_VERSION - 1, track: [], trains: [] } as unknown as SaveGame;
    expect(migrate(old)?.bores).toEqual([]);
  });

  it('knows the line class of each', () => {
    const cls: TrackClass = saved().bores[0].cls;
    expect(cls).toBe('hyperloop');
  });
});
