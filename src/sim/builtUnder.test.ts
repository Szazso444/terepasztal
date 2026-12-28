import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { straightBore } from '../testing/bores';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { rampLength, rampTiles } from '../world/clearance';
import { overpassAhead } from '../render/overpassGhost';
import { humpTiles } from '../world/overpass';
import { railLevel, railProfile, type RailBed } from '../world/railProfile';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { Commands } from './commands';
import { layGround, planGround } from './groundPlan';
import { DEFAULT_RULES, rules } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const ROW = 20,
  AT = 30;
function world() {
  const w = simWorld({ terrain: 'grass', size: 64 });
  for (let i = 0; i < w.regions.unlocked.length; i++) w.regions.own(i);
  w.economy.tier = 5;
  w.builder.free = true;
  return w;
}
const guideway = (w: SimWorld, from = 10, to = 50) => {
  for (let x = from; x <= to; x++)
    expect(w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'maglev' }, 1)).toBe(true);
};
/** The tiles of each ramp of the hump over (AT, ROW). */
const ramps = (w: SimWorld) => {
  for (const [k, hump] of w.builder.overpasses().humps)
    if (Math.floor(k / 2) === ROW * w.map.w + AT) return humpTiles(hump);
};
const road = (w: SimWorld) => {
  for (let y = ROW - 5; y <= ROW + 5; y++) if (y !== ROW) w.builder.placeRoad(AT, y);
  expect(w.builder.placeRoad(AT, ROW)).toBe(true);
};

describe('a road built under a standing guideway', () => {
  it('lifts it on the ramps of a bridge, and keeps them in a save and through undo', () => {
    const w = world();
    guideway(w);
    road(w);
    expect(ramps(w)).toBe(rampLength('maglev', 1));
    const copy = new TrackGraph(w.map.w, w.map.h);
    for (const t of JSON.parse(JSON.stringify(w.track.tuples()))) copy.placeTuple(t);
    expect(copy.get(AT, ROW)?.eased).toBe(true);
    w.builder.removeRoad(AT, ROW);
    w.builder.free = false;
    const commands = new Commands(w);
    const stations = w.builder.stations.length;
    w.builder.free = true;
    w.builder.placeStation(12, ROW - 6, 'depot', 0);
    w.builder.free = false;
    const stock = w.stores.byKey(`st:${w.builder.stations[stations].id}`)!;
    for (const id of ['wood', 'stone', 'iron']) stock.amounts.set(id, 500);
    w.track.ease(AT, ROW, false);
    commands.act(() => w.builder.placeRoad(AT, ROW));
    expect(w.track.get(AT, ROW)?.eased).toBe(true);
    expect(commands.history.undo()).toEqual({ ok: true });
    expect(w.track.get(AT, ROW)?.eased).toBeUndefined();
  });

  it('does the same for a platform over water and the road on it', () => {
    const w = world();
    w.map.terrain[ROW * w.map.w + AT] = Terrain.Water;
    guideway(w);
    expect(w.builder.placeBuilding(AT, ROW, 'bridge_wood', 0)).toBeTruthy();
    expect(w.track.get(AT, ROW)?.eased).toBe(true);
    road(w);
    expect(ramps(w)).toBe(rampLength('maglev', 1));
  });

  it('keeps the short hump where the longer ramps have no room', () => {
    const w = world(),
      short = rampTiles(1);
    guideway(w, AT - short, AT + short);
    // the line turns right where the longer ramp would go on
    expect(w.builder.placeTrack(AT + short + 1, ROW, { kind: 'curve', cls: 'maglev' }, 2)).toBe(
      true,
    );
    road(w);
    expect(ramps(w)).toBe(short);
    expect(w.builder.overpasses().decks.size).toBe(1);
  });

  it('leaves a hump of an older save as it was', () => {
    const w = world();
    guideway(w);
    // as a save from before has it: the road stands under an unmarked piece
    w.builder.setRoad(AT, ROW, true);
    expect(ramps(w)).toBe(rampTiles(1));
  });
});

/** A Branch Line bridge along ROW with nine tiles off the ground from x `from`. */
const bridge = (from = 14) =>
  straightBore(from, ROW, Dir.E, 2 * rampLength('branch') + 9, 'branch').path;
const middle = 14 + rampLength('branch') + 4;

describe('what stands in a bridge’s way', () => {
  it('counts a house at the storey that is being built', () => {
    const w = world();
    expect(w.builder.placeDecor(middle, ROW, 'townhouse', 0)).toBeTruthy();
    const house = w.houses.at(middle, ROW)!;
    house.level = 1;
    expect(w.builder.checkBore(bridge(), 'branch', 'over').rise).toBe(4);
    house.work = { to: 6, done: 0, total: 10, need: {}, got: {} } as never;
    const rise = w.builder.checkBore(bridge(), 'branch', 'over').rise;
    house.level = 6;
    delete house.work;
    expect(rise).toBe(w.builder.checkBore(bridge(), 'branch', 'over').rise);
    expect(rise).toBeGreaterThan(4);
  });

  it('names a building too tall for any bridge, at its own tile', () => {
    const w = world();
    expect(w.builder.placeBuilding(middle, ROW, 'plastics_works', 0)).toBeTruthy();
    const c = w.builder.checkBore(bridge(), 'branch', 'over');
    expect(c.reason).toBe(STR.build.tooTall('Plastics Works'));
    expect(c.at).toEqual({ x: middle, y: ROW });
  });

  it('says how high a second bridge would have to go', () => {
    const w = world();
    // a first bridge over a guideway stands five levels up
    for (let y = ROW - 8; y <= ROW + 8; y++)
      expect(w.builder.placeTrack(middle, y, { kind: 'straight', cls: 'maglev' }, 0)).toBe(true);
    const first = straightBore(14 - 4, ROW, Dir.E, 2 * rampLength('branch', 5) + 17, 'branch').path;
    expect(w.builder.checkBore(first, 'branch', 'over').rise).toBe(5);
    expect(w.builder.placeBore(first, 'branch', 'over')).toBe(true);
    const cross = straightBore(middle - 1, ROW - 14, Dir.S, 29, 'branch').path;
    const c = w.builder.checkBore(cross, 'branch', 'over');
    expect(c.reason).toBe(STR.build.levelsNeeded(9, 8));
    expect(c.at).toEqual({ x: middle - 1, y: ROW });
  });

  it('says a station is under a bridge, and a ramp is where a station stands', () => {
    const w = world();
    expect(w.builder.placeBore(bridge(), 'branch', 'over')).toBe(true);
    expect(w.builder.checkStation(middle, ROW, 'depot', 0).reason).toBe(STR.build.underBridge);
    const other = world();
    expect(other.builder.placeStation(15, ROW, 'depot', 0)).toBeTruthy();
    const c = other.builder.checkBore(bridge(), 'branch', 'over');
    expect(c.reason).toContain(STR.build.boreRampInWay(STR.build.stationThere));
  });

  it('says at most two bridges go above each other', () => {
    const w = world();
    expect(w.builder.placeBore(bridge(), 'branch', 'over')).toBe(true);
    const cross = straightBore(middle, ROW - 12, Dir.S, 25, 'branch').path;
    expect(w.builder.placeBore(cross, 'branch', 'over')).toBe(true);
    // a third over the second one's foot, and over the place where both stand
    for (const y of [ROW - 11, ROW]) {
      const third = straightBore(middle - 16, y, Dir.E, 33, 'branch').path;
      const c = w.builder.checkBore(third, 'branch', 'over');
      expect(c.ok, `${y}`).toBe(false);
      expect(c.reason, `${y}`).toBe(STR.build.boreThird);
      expect(c.at, `${y}`).toEqual({ x: middle, y });
    }
  });
});

describe('the ghost of what is drawn under a guideway', () => {
  const levels = (beds: ReadonlyMap<number, RailBed>, w: SimWorld) =>
    Array.from({ length: 41 }, (_, i) => {
      const bed = beds.get(ROW * w.map.w + 10 + i);
      return bed ? Math.round(railLevel(bed, 10 + i) * 1e6) / 1e6 : 0;
    });
  const standing = (w: SimWorld) =>
    railProfile(
      w.map,
      w.track,
      (x, y) => !!w.builder.bridgeAt(x, y),
      w.builder.underground,
      (x, y) => w.builder.bridgeAt(x, y)?.deck,
      w.builder.overpasses(),
    );

  for (const [name, short] of [
    ['long ramps', false],
    ['the old hump', true],
  ] as const)
    for (const what of ['road', 'platform'] as const)
      it(`is what gets built: a ${what}, ${name}`, () => {
        const w = world(),
          n = rampTiles(1);
        if (what === 'platform') w.map.terrain[ROW * w.map.w + AT] = Terrain.Water;
        guideway(w, short ? AT - n : 10, short ? AT + n : 50);
        if (short)
          expect(w.builder.placeTrack(AT + n + 1, ROW, { kind: 'curve', cls: 'maglev' }, 2)).toBe(
            true,
          );
        // a platform alone lifts nothing: the road on it does
        if (what === 'platform')
          expect(w.builder.placeBuilding(AT, ROW, 'bridge_wood', 0)).toBeTruthy();
        const tile = [{ x: AT, y: ROW }],
          ghost =
            what === 'road'
              ? overpassAhead(w.builder, [], tile)
              : overpassAhead(w.builder, [], tile, [{ ...tile[0], defId: 'bridge_wood' }]);
        // the ghost changed nothing
        expect(w.builder.roads.has(AT, ROW)).toBe(false);
        expect(w.builder.placeRoad(AT, ROW)).toBe(true);
        const built = standing(w);
        expect(ramps(w)).toBe(short ? n : rampLength('maglev', 1));
        expect(levels(ghost, w)).toEqual(levels(built, w));
        expect(Math.max(...levels(ghost, w))).toBeGreaterThan(0);
      });
});

describe('the price of a drag that lays over standing track', () => {
  it('is what the stores end up giving', () => {
    const w = world();
    // a guideway to bridge over, and a railway to cross on the level further on
    for (let y = ROW - 6; y <= ROW + 6; y++) {
      expect(w.builder.placeTrack(24, y, { kind: 'straight', cls: 'maglev' }, 0)).toBe(true);
      expect(w.builder.placeTrack(44, y, { kind: 'straight', cls: 'branch' }, 0)).toBe(true);
    }
    w.builder.placeStation(30, ROW - 8, 'depot', 0);
    const stock = w.stores.byKey(`st:${w.builder.stations[0].id}`)!;
    for (const id of ['wood', 'stone', 'iron', 'electronics']) stock.amounts.set(id, 2000);
    w.builder.free = false;
    const drag = Array.from({ length: 41 }, (_, i) => ({ x: 8 + i, y: ROW }));
    const plan = planGround(w.builder, drag, 'branch');
    expect(plan.reason).toBeUndefined();
    expect(plan.ground.filter((p) => p.kind === 'track' && p.over)).toHaveLength(1);
    const before = new Map(stock.amounts);
    expect(layGround(w.builder, plan)).toBe(true);
    const taken = Object.fromEntries(
      [...before]
        .map(([id, n]) => [id, n - (stock.amounts.get(id) ?? 0)] as const)
        .filter(([, n]) => n),
    );
    expect(plan.cost).toEqual(taken);
  });
});

describe('the ghost of a bridge raised under a guideway', () => {
  it('is what raising it builds', () => {
    const w = world();
    w.map.terrain[ROW * w.map.w + AT] = Terrain.Water;
    expect(w.builder.placeBuilding(AT, ROW, 'bridge_wood', 0)).toBeTruthy();
    // a railway north to south on the platform, a guideway over it
    for (let y = ROW - 8; y <= ROW + 8; y++)
      if (y !== ROW)
        expect(w.builder.placeTrack(AT, y, { kind: 'straight', cls: 'branch' }, 0)).toBe(true);
    expect(
      w.builder.placeTrack(AT, ROW, { kind: 'crossing', cls: 'maglev', cls2: 'branch' }, 1),
    ).toBe(true);
    for (let x = 10; x <= 50; x++)
      if (x !== AT)
        expect(w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'maglev' }, 1)).toBe(true);
    const c = w.builder.checkRaise(AT, ROW);
    expect(c.reason).toBeUndefined();
    const tile = [{ x: AT, y: ROW }],
      ghost = overpassAhead(w.builder, [], [], [], tile);
    // looking changed nothing
    expect(w.builder.platformAt(AT, ROW)!.deck).toBeUndefined();
    expect(w.builder.raiseSpan(AT, ROW)).toBe(true);
    const built = railProfile(
      w.map,
      w.track,
      (x, y) => !!w.builder.bridgeAt(x, y),
      w.builder.underground,
      (x, y) => w.builder.bridgeAt(x, y)?.deck,
      w.builder.overpasses(),
    );
    const level = (beds: ReadonlyMap<number, RailBed>, x: number) => {
      const bed = beds.get(ROW * w.map.w + x);
      return bed ? Math.round(railLevel(bed, x) * 1e6) / 1e6 : 0;
    };
    let risen = 0;
    for (const [k] of ghost) {
      const x = k % w.map.w;
      expect(level(ghost, x), `${x}`).toBe(level(built, x));
      risen = Math.max(risen, level(ghost, x));
    }
    expect(risen).toBeGreaterThan(0);
  });
});

describe('raising a bare platform under a standing line', () => {
  const beds = (w: SimWorld) =>
    railProfile(
      w.map,
      w.track,
      (x, y) => !!w.builder.bridgeAt(x, y),
      w.builder.underground,
      (x, y) => w.builder.bridgeAt(x, y)?.deck,
      w.builder.overpasses(),
    );
  const level = (b: ReadonlyMap<number, RailBed>, w: SimWorld, x: number) => {
    const bed = b.get(ROW * w.map.w + x);
    return bed ? Math.round(railLevel(bed, x) * 1e6) / 1e6 : 0;
  };
  for (const cls of ['maglev', 'hyperloop'] as const)
    it(`lifts the ${cls} on the ramps of a bridge, shows it before, and lets it down again`, () => {
      const w = world();
      w.map.terrain[ROW * w.map.w + AT] = Terrain.Water;
      for (let x = 10; x <= 50; x++)
        expect(w.builder.placeTrack(x, ROW, { kind: 'straight', cls }, 1)).toBe(true);
      expect(w.builder.placeBuilding(AT, ROW, 'bridge_stone', 0)).toBeTruthy();
      const flat = Array.from({ length: 41 }, (_, i) => level(beds(w), w, 10 + i));
      expect(w.builder.checkRaise(AT, ROW).reason).toBeUndefined();
      const ghost = overpassAhead(w.builder, [], [], [], [{ x: AT, y: ROW }]);
      expect(w.builder.raiseSpan(AT, ROW)).toBe(true);
      expect(w.builder.platformAt(AT, ROW)!.deck).toBe(1);
      expect(ramps(w)).toBe(rampLength(cls, 1));
      const up = beds(w);
      for (let x = 10; x <= 50; x++)
        expect(level(ghost, w, x) || level(up, w, x)).toBe(level(up, w, x));
      expect(level(ghost, w, AT)).toBe(1);
      expect(level(ghost, w, AT - 2)).toBeGreaterThan(0);
      expect(level(up, w, AT)).toBe(1);
      expect(w.builder.checkLower(AT, ROW).reason).toBeUndefined();
      expect(w.builder.lowerSpan(AT, ROW)).toBe(true);
      expect(Array.from({ length: 41 }, (_, i) => level(beds(w), w, 10 + i))).toEqual(flat);
    });
});
