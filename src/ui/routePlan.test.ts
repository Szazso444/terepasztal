import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { Builder } from '../sim/build';
import { Economy } from '../sim/economy';
import { rules, DEFAULT_RULES } from '../sim/rules';
import { storeWith } from '../testing/storeFixtures';
import { layRoute, planRoute } from './routePlan';
import { levelAt } from '../world/elevation';
import { STR } from '../strings';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const RES = ['wood', 'stone', 'iron'];
function world(size = 32, held = 5000) {
  const map = emptyMap(4242, size, size, Terrain.Grass),
    track = new TrackGraph(size, size),
    { stores, depot: stock } = storeWith({}, { x: size / 2, y: size / 2 }),
    economy = new Economy();
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(map, regions, track, economy, stores);
  for (const k of RES) stock.amounts.set(k, held);
  const ground = (x: number, y: number, t: Terrain) => (map.terrain[y * size + x] = t);
  return { map, track, builder, stock, ground };
}
const river = (w: ReturnType<typeof world>, x0: number, x1: number, size = 32) => {
  for (let y = 0; y < size; y++) for (let x = x0; x <= x1; x++) w.ground(x, y, Terrain.Water);
};

describe('a route with two clicks, laid', () => {
  it('lays a straight line between two tiles, whole and paid once', () => {
    const w = world();
    const r = planRoute(w.builder, { x: 4, y: 10 }, { x: 12, y: 10 }, 'branch', 0)!;
    expect(r.check.ok).toBe(true);
    expect(r.pieces).toHaveLength(9);
    expect(w.builder.placeLine(r.pieces)).toBe(true);
    for (let x = 4; x <= 12; x++) expect(w.track.has(x, 10)).toBe(true);
  });
  it('turns with the line own curve and still lays', () => {
    const w = world();
    const r = planRoute(w.builder, { x: 4, y: 4 }, { x: 20, y: 18 }, 'branch', 0)!;
    expect(r.check.ok).toBe(true);
    expect(r.pieces.filter((p) => p.kind === 'track' && p.item.kind === 'curve')).toHaveLength(1);
    expect(w.builder.placeLine(r.pieces)).toBe(true);
    expect(w.track.has(4, 4)).toBe(true);
    expect(w.track.has(20, 18)).toBe(true);
  });
  it('bridges a river by itself: a platform under every rail on the water', () => {
    const w = world();
    river(w, 14, 16);
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 24, y: 10 }, 'branch', 0)!;
    expect(r.check.ok, r.check.reason).toBe(true);
    expect(r.decks).toHaveLength(3);
    expect(w.builder.placeLine(r.pieces)).toBe(true);
    for (let x = 14; x <= 16; x++) {
      expect(w.builder.bridgeAt(x, 10)).toBeTruthy();
      expect(w.track.has(x, 10)).toBe(true);
    }
  });
  it('goes round a pond', () => {
    const w = world();
    for (let y = 9; y <= 11; y++) for (let x = 12; x <= 14; x++) w.ground(x, y, Terrain.Water);
    const r = planRoute(w.builder, { x: 4, y: 10 }, { x: 22, y: 10 }, 'narrow', 0)!;
    expect(r.check.ok, r.check.reason).toBe(true);
    expect(r.decks).toHaveLength(0);
  });
  it('goes round rock', () => {
    const w = world();
    for (let y = 6; y <= 14; y++) w.ground(12, y, Terrain.Rock);
    const r = planRoute(w.builder, { x: 4, y: 10 }, { x: 22, y: 10 }, 'narrow', 0)!;
    expect(r.check.ok, r.check.reason).toBe(true);
    expect(r.path.some((t) => t.x === 12 && t.y >= 6 && t.y <= 14)).toBe(false);
  });
  it('one tile clicked twice is one straight at the tool turn', () => {
    const w = world();
    const r = planRoute(w.builder, { x: 5, y: 5 }, { x: 5, y: 5 }, 'branch', 1)!;
    expect(r.pieces).toEqual([
      { kind: 'track', x: 5, y: 5, item: { kind: 'straight', cls: 'branch' }, rot: 1 },
    ]);
  });
  it('sets off from the open end of a line that stands and lays nothing on it', () => {
    const w = world();
    const first = planRoute(w.builder, { x: 4, y: 10 }, { x: 8, y: 10 }, 'branch', 0)!;
    w.builder.placeLine(first.pieces);
    const r = planRoute(w.builder, { x: 8, y: 10 }, { x: 14, y: 10 }, 'branch', 0)!;
    expect(r.check.ok, r.check.reason).toBe(true);
    expect(r.pieces.some((p) => p.x === 8 && p.y === 10)).toBe(false);
    expect(r.pieces).toHaveLength(6);
    // the open end points east: a goal to the west has no way out of it
    expect(r.path[1]).toEqual({ x: 9, y: 10 });
  });
  it('has no route out of the middle of a line', () => {
    const w = world();
    const first = planRoute(w.builder, { x: 4, y: 10 }, { x: 10, y: 10 }, 'branch', 0)!;
    w.builder.placeLine(first.pieces);
    expect(planRoute(w.builder, { x: 7, y: 10 }, { x: 7, y: 20 }, 'branch', 0)).toBeNull();
  });
  it('a route set off from a depot gate never runs back through the depot', () => {
    for (const goal of [
      { dx: 6, dy: 0 },
      { dx: 0, dy: 4 },
      { dx: 3, dy: -5 },
    ]) {
      const w = world();
      const depot = w.builder.placeStation(9, 10, 'narrow_depot', 0);
      expect(depot).not.toBeNull();
      const gate = depot!.gateTiles().find((g) => g.x > 10)!;
      w.builder.placeLine([
        { kind: 'track', x: gate.x, y: gate.y, item: { kind: 'straight', cls: 'narrow' }, rot: 1 },
      ]);
      expect(w.builder.track.has(gate.x, gate.y)).toBe(true);
      const r = planRoute(
        w.builder,
        gate,
        { x: gate.x + goal.dx, y: gate.y + goal.dy },
        'narrow',
        0,
      )!;
      expect(r, JSON.stringify(goal)).not.toBeNull();
      // no tile of the route is a tile of the depot, and it leaves by the open side
      for (const p of r.path)
        expect(w.builder.stationAt(p.x, p.y), `${p.x},${p.y}`).toBeUndefined();
      expect(r.path[1].x).toBeGreaterThan(gate.x);
      expect(layRoute(w.builder, r)).toBe('laid');
    }
  });
  it('a route the stock cannot pay is refused whole, with its price', () => {
    const w = world(32, 2);
    const r = planRoute(w.builder, { x: 4, y: 10 }, { x: 20, y: 10 }, 'branch', 0)!;
    expect(r.check.ok).toBe(false);
    expect(r.check.at).toBeUndefined();
    expect(w.builder.placeLine(r.pieces)).toBe(false);
    expect(w.track.has(4, 10)).toBe(false);
  });
});

/** A world with a ridge four levels high across columns 14 to 17, too steep for rail to climb. */
function ridged(tier = 2) {
  const w = world();
  const plane = new Uint8Array(32 * 32);
  for (let y = 1; y < 31; y++) for (let x = 14; x <= 17; x++) plane[y * 32 + x] = 4;
  w.map.generatedLevel = plane;
  w.map.groundLevel = undefined;
  // the ground as the game judges it: rail lies on the flat and climbs nothing here
  w.builder.groundCheck = (x, y) => levelAt(w.map, x, y) === 0;
  w.builder.economy.tier = tier;
  w.builder.economy.money = 1_000_000;
  return w;
}

describe('a route digs its own tunnel', () => {
  it('through a ridge the rail cannot climb: dug, portals at both ends, rail inside', () => {
    const w = ridged();
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 26, y: 10 }, 'branch', 0)!;
    expect(r.check.ok, r.check.reason).toBe(true);
    expect(r.tunnels).toHaveLength(1);
    expect(r.tunnels[0].tiles.map((t) => t.x)).toEqual([14, 15, 16, 17]);
    expect(r.check.cost.money).toBeGreaterThan(0);
    expect(layRoute(w.builder, r)).toBe('laid');
    for (let x = 6; x <= 26; x++) expect(w.track.has(x, 10), `rail at ${x}`).toBe(true);
    for (let x = 14; x <= 17; x++) expect(w.builder.underground.isDug(x, 10)).toBe(true);
    expect(w.builder.underground.portals()).toHaveLength(2);
    // the ground stands as it stood
    expect(levelAt(w.map, 15, 10)).toBe(4);
    expect(levelAt(w.map, 13, 10)).toBe(0);
    expect(w.builder.insideMode).toBe(false);
  });
  it('goes round the ridge before the Drill has its age', () => {
    const w = ridged(0);
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 26, y: 10 }, 'branch', 0);
    expect(r?.tunnels ?? []).toHaveLength(0);
  });
  it('a tunnel the purse cannot pay is shown with its price and lays nothing', () => {
    const w = ridged();
    w.builder.economy.money = 0;
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 26, y: 10 }, 'branch', 0)!;
    expect(r.check.ok).toBe(false);
    expect(r.check.reason).toBe(STR.build.funds);
    expect(layRoute(w.builder, r)).toBe('none');
    expect(w.track.pieces.size).toBe(0);
    expect(w.builder.underground.portals()).toHaveLength(0);
  });
  it('two tunnels the purse pays one at a time but not together: refused whole, nothing dug', () => {
    const w = ridged();
    // a second ridge, both across the whole map, so the route digs twice
    for (let y = 0; y < 32; y++)
      for (const x of [14, 15, 16, 17, 22, 23, 24]) w.map.generatedLevel![y * 32 + x] = 4;
    const rich = planRoute(w.builder, { x: 6, y: 10 }, { x: 29, y: 10 }, 'branch', 0)!;
    expect(rich.check.ok, rich.check.reason).toBe(true);
    expect(rich.tunnels).toHaveLength(2);
    const digs = rich.tunnels.map(
      (t) => w.builder.checkRouteTunnel(t.tiles, 'branch').dig.cost.money ?? 0,
    );
    expect(Math.min(...digs)).toBeGreaterThan(0);
    // enough for the dearer dig alone, short of both
    w.builder.economy.money = Math.max(...digs);
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 29, y: 10 }, 'branch', 0)!;
    expect(r.check.ok).toBe(false);
    expect(r.check.reason).toBe(STR.build.funds);
    expect(layRoute(w.builder, r)).toBe('none');
    expect(w.builder.economy.money).toBe(Math.max(...digs));
    expect(w.builder.underground.portals()).toHaveLength(0);
    expect(w.track.pieces.size).toBe(0);
  });
  it('a laid route takes exactly its quoted money from the purse', () => {
    const w = ridged();
    const before = w.builder.economy.money;
    const r = planRoute(w.builder, { x: 6, y: 10 }, { x: 26, y: 10 }, 'branch', 0)!;
    expect(layRoute(w.builder, r)).toBe('laid');
    expect(before - w.builder.economy.money).toBe(r.check.cost.money ?? 0);
  });
});
