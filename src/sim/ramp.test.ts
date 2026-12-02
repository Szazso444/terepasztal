import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FLOOR_LEVELS,
  MAX_FLOOR,
  RAMP_LENGTH,
  RAMP_TILES,
  TUNNEL_COVER,
  Underground,
  rampRise,
} from './underground';
import { Builder } from './build';
import { Economy } from './economy';
import { DEFAULT_RULES, rules } from './rules';
import { Dir } from '../engine/iso';
import { STR } from '../strings';
import { storeWith } from '../testing/storeFixtures';
import { levelAt, tileLevels } from '../world/elevation';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph } from '../world/track';
import { railLevel, railProfile } from '../world/railProfile';

// the build rules play a sound when something is dug
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const SIZE = 40;
const MID = 20;
/** the ramps start here and run east along the middle row, to x = FROM + RAMP_LENGTH - 1 */
const FROM = 14;

/** One tall hill on the middle of the map: a level a tile down each side, from `peak`. */
function world(peak = 16) {
  const map = emptyMap(7, SIZE, SIZE, Terrain.Grass),
    regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const plane = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      plane[y * SIZE + x] = Math.max(0, peak - Math.max(Math.abs(x - MID), Math.abs(y - MID)));
  map.groundLevel = plane;
  const economy = new Economy();
  economy.money = 100_000;
  const { stores } = storeWith({}, { x: MID, y: MID });
  const track = new TrackGraph(SIZE, SIZE);
  const builder = new Builder(map, regions, track, economy, stores);
  return { map, economy, track, builder, under: builder.underground };
}
type World = ReturnType<typeof world>;

/** The ramp's run along row `y` from `from`. */
const run = (from = FROM, y = MID) =>
  Array.from({ length: RAMP_LENGTH }, (_, i) => ({ x: from + i, y }));
/** A room at floor `floor` on the first tile of the run, which a ramp starts from. */
function room(w: World, floor: number, from = FROM, y = MID) {
  w.under.dig(from, y, floor * FLOOR_LEVELS);
}
/** Everything a refused ramp must leave alone. */
const snapshot = (w: World) =>
  JSON.stringify([w.under.toJSON(), [...w.map.groundLevel!], w.economy.money, w.map.terrain]);

describe('ramps between floors', () => {
  beforeEach(() => {
    Object.assign(rules, DEFAULT_RULES);
  });

  it('stores the rail at equal steps from one room to the other', () => {
    const w = world();
    room(w, 0);
    expect(w.builder.checkRamp({ x: FROM, y: MID }, Dir.E)).toMatchObject({ ok: true });
    expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E)).toBe(true);
    const beds = run().map((t) => w.under.floorAt(t.x, t.y));
    expect(beds).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
    expect(beds).toEqual(run().map((_, i) => rampRise(i)));
    // a level every second tile, 4 levels in all, and nothing else
    const rises = beds.slice(1).map((b, i) => b! - beds[i]!);
    expect(rises).toEqual([1, 0, 1, 0, 1, 0, 1]);
    // only the tiles between the rooms are off the multiples of a floor
    const odd = beds.map((b) => b! % FLOOR_LEVELS !== 0);
    expect(odd).toEqual([false, true, true, true, true, true, true, false]);
    expect(odd.filter(Boolean)).toHaveLength(RAMP_TILES);
  });

  it('goes down a floor as it goes up', () => {
    const w = world();
    room(w, 1);
    expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E, -1)).toBe(true);
    expect(run().map((t) => w.under.floorAt(t.x, t.y))).toEqual([4, 3, 3, 2, 2, 1, 1, 0]);
  });

  it('runs along either axis, in any direction', () => {
    for (const [dir, dx, dy] of [
      [Dir.E, 1, 0],
      [Dir.W, -1, 0],
      [Dir.S, 0, 1],
      [Dir.N, 0, -1],
    ] as const) {
      const w = world(),
        at = { x: MID - 3 * dx, y: MID - 3 * dy };
      w.under.dig(at.x, at.y, 0);
      expect(w.builder.ramp(at, dir), `dir ${dir}`).toBe(true);
      for (let i = 0; i < RAMP_LENGTH; i++)
        expect(w.under.floorAt(at.x + dx * i, at.y + dy * i), `dir ${dir} tile ${i}`).toBe(
          rampRise(i),
        );
    }
  });

  it('keeps the cover over every tile of a ramp', () => {
    const w = world();
    room(w, 1);
    expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E, 1)).toBe(true);
    for (const t of run())
      expect(levelAt(w.map, t.x, t.y)).toBeGreaterThanOrEqual(
        w.under.floorAt(t.x, t.y)! + TUNNEL_COVER,
      );
  });

  it('charges the price of a dug tile for each tile it digs', () => {
    const w = world();
    room(w, 0);
    const money = w.economy.money,
      c = w.builder.checkRamp({ x: FROM, y: MID }, Dir.E);
    expect(c.dig).toHaveLength(RAMP_LENGTH - 1);
    expect(c.raise).toEqual([]);
    expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E)).toBe(true);
    expect(w.economy.money).toBe(money - rules.drillCost * (RAMP_LENGTH - 1));
    // dug already: nothing to do, nothing to pay
    expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E)).toBe(false);
    expect(w.economy.money).toBe(money - rules.drillCost * (RAMP_LENGTH - 1));
  });

  it('digs only the tiles a room does not hold already', () => {
    const w = world();
    room(w, 0);
    w.under.dig(FROM + RAMP_LENGTH - 1, MID, FLOOR_LEVELS);
    const c = w.builder.checkRamp({ x: FROM, y: MID }, Dir.E);
    expect(c.ok).toBe(true);
    expect(c.dig).toHaveLength(RAMP_TILES);
  });

  describe('refuses whole, moving and charging nothing', () => {
    const refuses = (w: World, why: string | undefined, from = FROM, dir = Dir.E, rise = 1) => {
      const before = snapshot(w),
        c = w.builder.checkRamp({ x: from, y: MID }, dir, rise as 1);
      expect(c.ok).toBe(false);
      if (why !== undefined) expect(c.reason).toBe(why);
      // short of money the plan stays full, for the ghost; every other refusal empties it
      if (why !== STR.build.funds)
        expect([c.dig, c.cut, c.raise, c.portals]).toEqual([[], [], [], []]);
      expect(w.builder.ramp({ x: from, y: MID }, dir, rise as 1)).toBe(false);
      expect(snapshot(w)).toBe(before);
    };

    it('from a tile that is not a room', () => {
      const w = world();
      refuses(w, STR.build.rampStart);
      w.under.dig(FROM, MID, 1);
      refuses(w, STR.build.rampStart);
    });

    it('along a run that is not straight, or not the ramp length', () => {
      const w = world();
      room(w, 0);
      const bent = run().map((t, i) => (i === 5 ? { x: t.x, y: t.y + 1 } : t));
      const args = [w.map, tileLevels(w.map)] as const;
      for (const tiles of [bent, run().slice(0, 5), [...run(), { x: FROM + 8, y: MID }]]) {
        const p = w.under.planRamp(...args, tiles, 1, () => true);
        expect(p).toMatchObject({ ok: false, reason: STR.build.rampStraight, dig: [] });
      }
      expect(w.under.planRamp(...args, [], 1, () => true).ok).toBe(false);
    });

    it('over a tile dug at another level, or cut', () => {
      for (const make of [
        (w: World) => w.under.dig(FROM + 3, MID, FLOOR_LEVELS),
        (w: World) => w.under.dig(FROM + 7, MID, 2 * FLOOR_LEVELS),
        (w: World) => w.under.dig(FROM + 2, MID, 2),
        (w: World) => w.under.cut(FROM + 4, MID),
      ]) {
        const w = world();
        room(w, 0);
        make(w);
        refuses(w, STR.build.digOtherFloor);
      }
    });

    it('beside water', () => {
      const w = world();
      room(w, 0);
      w.map.terrain[(MID + 1) * SIZE + FROM + 4] = Terrain.Water;
      refuses(w, STR.build.digBesideWater);
    });

    it('on the edge of the map', () => {
      const w = world();
      room(w, 0, SIZE - RAMP_LENGTH);
      refuses(w, STR.build.digAtEdge, SIZE - RAMP_LENGTH);
    });

    it('under a surface that is taken', () => {
      const w = world();
      room(w, 0);
      w.track.place(FROM + 4, MID, 'straight', 1, 'branch');
      refuses(w, STR.build.occupied);
    });

    it('where the ground is under bed + 3, above the floor the Drill raises on', () => {
      const w = world(8);
      room(w, 0);
      // a hill of 8: the first tile of the ramp, at bed 1, already needs ground of 4 and has 3
      refuses(w, STR.build.digGroundTooLow(1 + TUNNEL_COVER));
    });

    it('over more than one floor, or off the floors', () => {
      const w = world();
      room(w, 0);
      refuses(w, STR.build.rampRange, FROM, Dir.E, -1);
      refuses(w, STR.build.rampRange, FROM, Dir.E, 2);
      const top = world();
      room(top, MAX_FLOOR);
      refuses(top, STR.build.rampRange);
    });

    it('for want of money', () => {
      const w = world();
      room(w, 0);
      w.economy.money = rules.drillCost * (RAMP_LENGTH - 1) - 1;
      refuses(w, STR.build.funds);
    });
  });

  describe('the rail over a ramp', () => {
    /** a line along the row, flat through a room at each end, over the ramp between */
    function ramped(rise: 1 | -1) {
      const w = world(),
        from = FROM,
        floor = rise === 1 ? 0 : 1;
      for (const x of [from - 2, from - 1]) w.under.dig(x, MID, floor * FLOOR_LEVELS);
      room(w, floor, from);
      expect(w.builder.ramp({ x: from, y: MID }, Dir.E, rise)).toBe(true);
      const end = from + RAMP_LENGTH - 1,
        top = (floor + rise) * FLOOR_LEVELS;
      for (const x of [end + 1, end + 2]) w.under.dig(x, MID, top);
      const track = new TrackGraph(SIZE, SIZE);
      for (let x = from - 2; x <= end + 2; x++) track.place(x, MID, 'straight', 1, 'branch');
      const beds = railProfile(w.map, track, undefined, w.under);
      return { w, beds, from, end, floor: floor * FLOOR_LEVELS, top };
    }

    for (const rise of [1, -1] as const)
      it(`is continuous with both rooms and no steeper than the surface, rising ${rise}`, () => {
        const { beds, from, end, floor, top } = ramped(rise);
        const at = (x: number) => {
          const bed = beds.get(MID * SIZE + Math.round(x))!;
          return railLevel(bed, x);
        };
        // flat in the room tiles outside the run, and at the rooms' own levels at its ends
        expect(at(from - 2)).toBe(floor);
        expect(at(from - 1)).toBe(floor);
        expect(at(from - 0.5)).toBe(floor);
        expect(at(end + 0.5)).toBe(top);
        expect(at(end + 1)).toBe(top);
        expect(at(end + 2)).toBe(top);
        // the rooms' centres are within half a level of their floors
        expect(Math.abs(at(from) - floor)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(at(end) - top)).toBeLessThanOrEqual(0.5);
        // monotone, with a grade of at most one level a tile (the surface's steepest) all along
        let last = at(from - 2);
        for (let x = from - 2; x <= end + 2; x += 0.05) {
          const l = at(x);
          expect(rise * (l - last), `at ${x}`).toBeGreaterThanOrEqual(-1e-9);
          expect(Math.abs(l - last) / 0.05, `at ${x}`).toBeLessThanOrEqual(1 + 1e-9);
          last = l;
        }
        // every tile of the ramp is a dug tile the rail climbs through
        for (let x = from + 1; x < end; x++) {
          const bed = beds.get(MID * SIZE + x)!;
          expect(bed.bridge, `tile ${x}`).toBe(true);
          expect(bed.flat, `tile ${x}`).toBe(false);
        }
      });
  });

  describe('back-fill', () => {
    function dug() {
      const w = world();
      room(w, 0);
      expect(w.builder.ramp({ x: FROM, y: MID }, Dir.E)).toBe(true);
      return w;
    }
    const middle = () => run().slice(1, -1);

    it('knows its ramp from the levels alone, and a room as no ramp', () => {
      const w = dug();
      for (const t of middle())
        expect(w.under.rampAt(t.x, t.y), `tile ${t.x}`).toEqual({
          from: run()[0],
          to: run()[RAMP_LENGTH - 1],
          tiles: middle(),
        });
      expect(w.under.rampAt(run()[0].x, MID)).toBeUndefined();
      expect(w.under.rampAt(run()[RAMP_LENGTH - 1].x, MID)).toBeUndefined();
      expect(w.under.rampAt(2, 2)).toBeUndefined();
    });

    it('tells ramps side by side apart, and a ramp down from a ramp up', () => {
      const w = dug();
      room(w, 0, FROM, MID + 1);
      expect(w.builder.ramp({ x: FROM, y: MID + 1 }, Dir.E)).toBe(true);
      expect(w.under.rampAt(FROM + 3, MID)!.tiles).toEqual(middle());
      expect(w.under.rampAt(FROM + 3, MID + 1)!.tiles).toEqual(run(FROM, MID + 1).slice(1, -1));
      // from the upper room, back down the other way
      const w2 = dug();
      const end = FROM + RAMP_LENGTH - 1;
      expect(w2.builder.ramp({ x: end, y: MID }, Dir.N, -1)).toBe(true);
      expect(w2.under.rampAt(end, MID - 3)!.tiles).toHaveLength(RAMP_TILES);
      expect(w2.under.rampAt(FROM + 3, MID)!.tiles).toEqual(middle());
    });

    it('takes the whole ramp, refunds it, and leaves the rooms', () => {
      const w = dug(),
        money = w.economy.money;
      expect(w.builder.fillRefund(FROM + 3, MID)).toBe(
        rules.drillCost * rules.refundRate * RAMP_TILES,
      );
      expect(w.builder.fillDug(FROM + 3, MID)).toBe(true);
      for (const t of middle()) expect(w.under.isDug(t.x, t.y)).toBe(false);
      expect(w.under.floorAt(FROM, MID)).toBe(0);
      expect(w.under.floorAt(FROM + RAMP_LENGTH - 1, MID)).toBe(FLOOR_LEVELS);
      expect(w.economy.money).toBe(money + rules.drillCost * rules.refundRate * RAMP_TILES);
    });

    it('refuses while any tile of the ramp has track, and changes nothing', () => {
      for (const i of [1, 3, 6]) {
        const w = dug();
        w.track.place(FROM + i, MID, 'straight', 1, 'branch');
        const before = snapshot(w);
        for (const t of middle()) {
          expect(w.builder.fillRefund(t.x, t.y)).toBeNull();
          expect(w.builder.fillDug(t.x, t.y)).toBe(false);
        }
        expect(snapshot(w)).toBe(before);
      }
    });

    it('never leaves a stub of a ramp in the store', () => {
      // whatever ramps are dug, however they meet, a back-fill leaves every other ramp whole
      const w = dug();
      room(w, 0, FROM, MID + 1);
      expect(w.builder.ramp({ x: FROM, y: MID + 1 }, Dir.E)).toBe(true);
      // these cross or overlap ramps that stand, so they refuse, whatever they start from
      for (const [x, y, dir] of [
        [FROM + 3, MID - 3, Dir.S],
        [FROM + 3, MID + 4, Dir.N],
        [FROM - 1, MID, Dir.E],
      ] as const) {
        room(w, 0, x, y);
        w.builder.ramp({ x, y }, dir);
      }
      const owned = (u: Underground) => {
        const odd: string[] = [];
        for (let y = 0; y < SIZE; y++)
          for (let x = 0; x < SIZE; x++) {
            const f = u.floorAt(x, y);
            if (f !== undefined && f % FLOOR_LEVELS) odd.push(`${x},${y}`);
          }
        return odd;
      };
      const wholeRamps = (u: Underground) => {
        const odd = owned(u),
          seen = new Set<string>();
        for (const k of odd) {
          const [x, y] = k.split(',').map(Number),
            r = u.rampAt(x, y);
          expect(r, `tile ${k} belongs to a ramp`).toBeDefined();
          for (const t of r!.tiles) seen.add(`${t.x},${t.y}`);
        }
        expect(seen.size).toBe(odd.length);
      };
      wholeRamps(w.under);
      expect(owned(w.under).length % RAMP_TILES).toBe(0);
      while (owned(w.under).length) {
        const [x, y] = owned(w.under)[0].split(',').map(Number);
        expect(w.builder.fillDug(x, y)).toBe(true);
        wholeRamps(w.under);
      }
    });

    it('refuses a ramp over a tile of another ramp, crossing or overlapping', () => {
      const w = dug();
      const before = snapshot(w);
      // perpendicular, crossing the first at its fourth tile
      room(w, 0, FROM + 3, MID - 3);
      expect(w.builder.checkRamp({ x: FROM + 3, y: MID - 3 }, Dir.S)).toMatchObject({
        ok: false,
        reason: STR.build.digOtherFloor,
      });
      // along the same row, starting inside it, and from its end room back over it
      expect(w.builder.checkRamp({ x: FROM + 2, y: MID }, Dir.E).ok).toBe(false);
      expect(w.builder.checkRamp({ x: FROM + RAMP_LENGTH - 1, y: MID }, Dir.W, -1).ok).toBe(false);
      const after = snapshot(w);
      expect(w.builder.ramp({ x: FROM + 3, y: MID - 3 }, Dir.S)).toBe(false);
      expect(snapshot(w)).toBe(after);
      expect(before).not.toBe(after);
    });

    it('lets two ramps share an end room, and a back-fill of one leaves the other whole', () => {
      const w = dug(),
        end = FROM + RAMP_LENGTH - 1;
      // a second ramp, from a room on the same floor 0, up into the same floor 1 room
      room(w, 0, end, MID + 7);
      expect(w.builder.ramp({ x: end, y: MID + 7 }, Dir.N)).toBe(true);
      const second = w.under.rampAt(end, MID + 4)!;
      expect(second.to).toEqual({ x: end, y: MID });
      expect(w.builder.fillDug(FROM + 3, MID)).toBe(true);
      expect(w.under.floorAt(end, MID)).toBe(FLOOR_LEVELS);
      expect(w.under.rampAt(end, MID + 4)!.tiles).toEqual(second.tiles);
      for (const t of second.tiles) expect(w.under.isDug(t.x, t.y)).toBe(true);
    });
  });

  it('takes straight track only, on a ramp tile', () => {
    const w = world();
    room(w, 0);
    w.builder.ramp({ x: FROM, y: MID }, Dir.E);
    const item = { kind: 'curve', cls: 'branch' } as never;
    expect(w.builder.checkTrack(FROM + 3, MID, item, 0).ok).toBe(false);
  });

  it('is read back from a save as it was', () => {
    const w = world();
    room(w, 0);
    w.builder.ramp({ x: FROM, y: MID }, Dir.E);
    const json = JSON.parse(JSON.stringify(w.under.toJSON())) as unknown;
    const back = Underground.fromJSON(json, SIZE, SIZE);
    expect(back.toJSON()).toEqual(w.under.toJSON());
    expect(back.rampAt(FROM + 4, MID)).toEqual(w.under.rampAt(FROM + 4, MID));
    expect(back.floorAt(FROM + 4, MID)).toBe(2);
  });
});
