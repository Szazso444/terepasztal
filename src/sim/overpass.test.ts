// Every line that passes over another has room, or the builder refuses: the audit of each pair on
// each ground, and random building held to the one rule (src/world/clearance.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dir } from '../engine/iso';
import { NO_LEVEL, levelAt } from '../world/elevation';
import { Terrain } from '../world/tiles';
import { railLevel, railProfile, type RailBed } from '../world/railProfile';
import { TRACK_ITEMS, TrackGraph, type TrackClass, type TrackItem } from '../world/track';
import { clearance, OVERPASS_LEVELS, type UpperLine } from '../world/clearance';
import { SEEDS, forAll } from '../testing/property';
import { simWorld, station, type SimWorld } from '../testing/simWorld';
import { STR } from '../strings';
import { rules, DEFAULT_RULES } from './rules';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 48;
/** The upper line runs along this row, the lower down this column. */
const ROW = 20;
const COL = 20;
const RAILS: TrackClass[] = ['narrow', 'branch', 'main', 'trunk'];
const UPPERS: UpperLine[] = ['maglev', 'hyperloop'];
const straight = (cls: TrackClass): TrackItem => ({ kind: 'straight', cls });
const crossing = (cls: TrackClass, cls2: TrackClass): TrackItem => ({
  kind: 'crossing',
  cls,
  cls2,
});

/** Flat grass, everything open and free. */
function world(): SimWorld {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.builder.free = true;
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  return w;
}
/** The ground of every tile `at` picks stands `level` high. */
function ground(w: SimWorld, level: number, at: (x: number, y: number) => boolean) {
  for (let y = 2; y < SIZE - 2; y++)
    for (let x = 2; x < SIZE - 2; x++) if (at(x, y)) w.map.groundLevel![y * SIZE + x] = level;
}
function put(w: SimWorld, x: number, y: number, item: TrackItem, rot: number) {
  const c = w.builder.checkTrack(x, y, item, rot);
  if (!c.ok || !w.builder.placeTrack(x, y, item, rot))
    throw new Error(`${item.kind} ${item.cls} at ${x},${y}: ${c.reason}`);
}
function run(w: SimWorld, cls: TrackClass, x: number, from: number, to: number) {
  for (let y = from; y <= to; y++) put(w, x, y, straight(cls), 0);
}
function along(w: SimWorld, cls: TrackClass, y: number, from: number, to: number) {
  for (let x = from; x <= to; x++) if (x !== COL) put(w, x, y, straight(cls), 1);
}
/** A lower line down COL, the upper one along ROW, and the verdict on the piece where they meet. */
function cross(upper: UpperLine, lower: TrackClass, w = world()) {
  run(w, lower, COL, 8, 32);
  along(w, upper, ROW, 8, 32);
  const check = w.builder.checkTrack(COL, ROW, crossing(upper, lower), 1);
  if (check.ok) put(w, COL, ROW, crossing(upper, lower), 1);
  return { w, check };
}
function beds(w: SimWorld): Map<number, RailBed> {
  return railProfile(
    w.map,
    w.track,
    (x, y) => !!w.builder.bridgeAt(x, y),
    w.builder.underground,
    (x, y) => w.builder.bridgeAt(x, y)?.deck,
    w.builder.overpasses(),
  );
}
/** The room on the overpass at (x, y): the upper line's bed against the lower line's. */
function room(w: SimWorld, all: Map<number, RailBed>, x: number, y: number) {
  const piece = w.track.get(x, y)!,
    bed = all.get(y * SIZE + x),
    upperAlongX = piece.links[0][0] === Dir.E || piece.links[0][0] === Dir.W,
    of = (alongX: boolean) => {
      const one = bed && ((bed.axis === 'x') === alongX ? bed : bed.cross);
      return one ? railLevel(one, alongX ? x : y) : levelAt(w.map, x, y);
    };
  return clearance(piece.cls as UpperLine, of(upperAlongX), piece.cls2!, of(!upperAlongX));
}

describe('each pair on flat ground', () => {
  it.each(UPPERS)('%s over each rail line: there is room, and neither waits', (upper) => {
    for (const lower of RAILS) {
      const { w, check } = cross(upper, lower);
      expect(check.reason, lower).toBeUndefined();
      expect(w.track.overpass(COL, ROW), lower).toBe(true);
      expect(room(w, beds(w), COL, ROW), lower).toBeGreaterThan(0);
    }
  });

  it('the tube over a guideway on the ground: there is room', () => {
    const { w, check } = cross('hyperloop', 'maglev');
    expect(check.ok).toBe(true);
    expect(w.track.overpass(COL, ROW)).toBe(true);
    expect(room(w, beds(w), COL, ROW)).toBeGreaterThan(0);
  });

  it('a guideway over a guideway: the one laid later rises, and neither waits', () => {
    const { w, check } = cross('maglev', 'maglev');
    expect(check.reason).toBeUndefined();
    expect(w.track.overpass(COL, ROW)).toBe(true);
    expect(room(w, beds(w), COL, ROW)).toBeGreaterThan(0);
  });

  it('a tube over a tube rises two levels, and goes on as a crossing piece', () => {
    const { w, check } = cross('hyperloop', 'hyperloop');
    expect(check.reason).toBeUndefined();
    expect(railLevel(beds(w).get(ROW * SIZE + COL)!, COL)).toBe(2);
    expect(room(w, beds(w), COL, ROW)).toBeGreaterThan(0);
  });

  it('a road: under the tube on the level, under a guideway that rises a level', () => {
    for (const roadFirst of [true, false]) {
      const w = world();
      if (roadFirst) expect(w.builder.placeRoad(COL, ROW)).toBe(true);
      along(w, 'maglev', ROW, 8, COL - 1);
      put(w, COL, ROW, straight('maglev'), 1);
      along(w, 'maglev', ROW, COL + 1, 32);
      if (!roadFirst) expect(w.builder.placeRoad(COL, ROW)).toBe(true);
      expect(w.builder.roads.isCrossing(COL, ROW)).toBe(false);
      expect(railLevel(beds(w).get(ROW * SIZE + COL)!, COL), `${roadFirst}`).toBe(1);
    }
    const w = world();
    expect(w.builder.placeRoad(10, 10)).toBe(true);
    expect(w.builder.checkTrack(10, 10, straight('hyperloop'), 1).ok).toBe(true);
  });

  it('water: both stand in it without a bridge, and pass over a bridge with rails', () => {
    const w = world();
    w.map.terrain[10 * SIZE + 10] = Terrain.Water;
    for (const upper of UPPERS)
      expect(w.builder.checkTrack(10, 10, straight(upper), 1).reason, upper).toBeUndefined();
    w.map.terrain[ROW * SIZE + COL] = Terrain.Water;
    expect(w.builder.placeBuilding(COL, ROW, 'bridge_stone')).not.toBeNull();
    expect(w.builder.checkTrack(COL, ROW, straight('maglev'), 1).reason).toBeUndefined();
    const { check } = cross('maglev', 'branch', w);
    expect(check.reason).toBeUndefined();
    expect(room(w, beds(w), COL, ROW)).toBeGreaterThan(0);
  });

  it('water: curves and switches of the guideway stand in it too', () => {
    for (const kind of ['curve', 'switch'] as const)
      for (let rot = 0; rot < 4; rot++) {
        const w = world();
        for (let y = 4; y < 24; y++)
          for (let x = 4; x < 24; x++) w.map.terrain[y * SIZE + x] = Terrain.Water;
        const check = w.builder.checkTrack(12, 12, { kind, cls: 'maglev' }, rot);
        expect(check.reason, `${kind} ${rot}`).toBeUndefined();
        expect(w.builder.checkTrack(12, 12, { kind, cls: 'branch' }, rot).reason).toBe(
          STR.build.needBridge,
        );
      }
  });

  it('a house: neither line goes through one', () => {
    const w = world();
    expect(w.builder.placeDecor(10, 10, 'townhouse', 0)).toBeTruthy();
    for (const cls of UPPERS)
      expect(w.builder.checkTrack(10, 10, straight(cls), 1).reason).toBe(STR.build.occupied);
  });

  it('poles: none under a line that passes overhead; wires clear a raised guideway', () => {
    for (const upper of UPPERS) {
      const { w } = cross(upper, 'branch');
      expect(w.builder.canPlaceDecor(COL, ROW, 'power_line'), upper).toBe(STR.build.poleUnder);
      // a span over the line two tiles off the crossing, between poles on level ground
      expect(w.builder.placeDecor(COL + 2, ROW - 1, 'power_line', 0), upper).toBeTruthy();
      expect(w.builder.canPlaceDecor(COL + 2, ROW + 1, 'power_line'), upper).toBeNull();
    }
  });

  it('wires: wooden poles beside a crossing clear the raised guideway on any slope', () => {
    // neighbours differ by one level, and a pole's span is two tiles
    const w = world();
    for (let y = ROW - 2; y <= ROW + 2; y++) ground(w, 2 - Math.abs(y - ROW), (_x, at) => at === y);
    expect(cross('maglev', 'branch', w).check.reason).toBeUndefined();
    expect(w.builder.placeDecor(COL + 1, ROW - 1, 'power_line', 0)).toBeTruthy();
    expect(w.builder.canPlaceDecor(COL + 1, ROW + 1, 'power_line')).toBeNull();
  });

  it('wires: a long pylon span from low ground is refused across a guideway raised on a hill', () => {
    const span = (level: number) => {
      // the guideway runs `level` high, the ground falls a level a tile on both sides
      const w = world();
      for (let y = ROW - 4; y <= ROW + 4; y++)
        ground(
          w,
          Math.max(0, Math.min(level, level + 1 - Math.abs(y - ROW))),
          (_x, at) => at === y,
        );
      expect(cross('maglev', 'branch', w).check.reason).toBeUndefined();
      expect(w.builder.placeDecor(COL + 1, ROW - 4, 'pylon', 0)).toBeTruthy();
      return w.builder.canPlaceDecor(COL + 1, ROW + 4, 'pylon');
    };
    expect(span(0)).toBeNull();
    expect(span(2)).toBe(STR.build.wiresTooLow);
  });
});

describe('on a slope, a bridge, beside a tunnel', () => {
  it.each(UPPERS)('%s over a rail line on a slope along either line keeps its room', (upper) => {
    for (const slope of [
      (x: number) => x >= COL + 3,
      (_x: number, y: number) => y >= ROW + 3,
      (x: number) => x <= COL - 2,
    ]) {
      const w = world();
      ground(w, 1, slope);
      const { check } = cross(upper, 'branch', w);
      expect(check.reason).toBeUndefined();
      expect(room(w, beds(w), COL, ROW)).toBeGreaterThan(0);
    }
  });

  it('a bridge raised under a line that passes over it takes the line up with it', () => {
    for (const upper of UPPERS) {
      const w = world();
      w.map.terrain[ROW * SIZE + COL] = Terrain.Water;
      expect(w.builder.placeBuilding(COL, ROW, 'bridge_stone')).not.toBeNull();
      expect(cross(upper, 'branch', w).check.reason).toBeUndefined();
      expect(w.builder.raiseSpan(COL, ROW), upper).toBe(true);
      expect(room(w, beds(w), COL, ROW), upper).toBeGreaterThan(0);
    }
  });

  it('over a raised bridge the line rises by its hump alone, up to the middle and down', () => {
    for (const upper of UPPERS) {
      const w = world();
      w.map.terrain[ROW * SIZE + COL] = Terrain.Water;
      expect(w.builder.placeBuilding(COL, ROW, 'bridge_stone')).not.toBeNull();
      run(w, 'branch', COL, 8, 32);
      expect(w.builder.raiseSpan(COL, ROW)).toBe(true);
      expect(w.builder.raiseSpan(COL, ROW)).toBe(true);
      // the guideway and the tube stand in the water themselves
      along(w, upper, ROW, 8, 32);
      put(w, COL, ROW, crossing(upper, 'branch'), 1);
      const all = beds(w),
        heights = Array.from({ length: 2 * 12 * 8 + 1 }, (_, i) => {
          const x = COL - 12 + i / 8;
          return railLevel(all.get(ROW * SIZE + Math.round(x))!, x);
        });
      for (let i = 1; i < heights.length; i++)
        if (i <= 96) expect(heights[i], `${upper} up ${i}`).toBeGreaterThanOrEqual(heights[i - 1]);
        else expect(heights[i], `${upper} down ${i}`).toBeLessThanOrEqual(heights[i - 1]);
      expect(room(w, all, COL, ROW), upper).toBeGreaterThan(0);
      // the platform still keeps the ground's shape, for the rails it carries
      expect(all.get(ROW * SIZE + COL)!.bridge, upper).toBe(true);
    }
  });

  it('over a rail line that climbs to a raised bridge nothing passes', () => {
    for (const upper of UPPERS) {
      const w = world();
      w.map.terrain[(ROW + 2) * SIZE + COL] = Terrain.Water;
      expect(w.builder.placeBuilding(COL, ROW + 2, 'bridge_stone')).not.toBeNull();
      run(w, 'branch', COL, 8, 32);
      expect(w.builder.raiseSpan(COL, ROW + 2)).toBe(true);
      expect(w.builder.raiseSpan(COL, ROW + 2)).toBe(true);
      along(w, upper, ROW, 8, 32);
      expect(w.builder.checkTrack(COL, ROW + 1, crossing(upper, 'branch'), 1).ok).toBe(false);
    }
  });

  it('beside a tunnel mouth: the tube passes, the guideway has no room to come down', () => {
    for (const upper of UPPERS) {
      const w = world();
      w.builder.underground.cut(COL + 3, ROW, 0);
      run(w, 'branch', COL, 8, 32);
      along(w, upper, ROW, 8, 32);
      const check = w.builder.checkTrack(COL, ROW, crossing(upper, 'branch'), 1);
      expect(check.ok, `${upper} ${check.reason}`).toBe(upper === 'hyperloop');
      if (upper === 'maglev') expect(check.reason).toBe(STR.build.rampIntoCutting);
    }
  });
});

describe('two and three lines', () => {
  it('a guideway stays up over two rail lines close together', () => {
    const { w } = cross('maglev', 'branch');
    run(w, 'main', COL + 5, 8, ROW - 1);
    run(w, 'main', COL + 5, ROW + 1, 32);
    put(w, COL + 5, ROW, crossing('maglev', 'main'), 1);
    const all = beds(w);
    for (let x = COL; x <= COL + 5; x++)
      expect(railLevel(all.get(ROW * SIZE + x)!, x), `${x}`).toBe(OVERPASS_LEVELS);
    for (const x of [COL, COL + 5]) expect(room(w, all, x, ROW)).toBeGreaterThan(0);
  });

  it('the tube crosses a guideway wherever it runs, its ramps and hump included', () => {
    for (let d = 1; d <= 9; d++) {
      const { w } = cross('maglev', 'branch');
      run(w, 'hyperloop', COL + d, 8, ROW - 1);
      const check = w.builder.checkTrack(COL + d, ROW, crossing('hyperloop', 'maglev'), 0);
      expect(check.reason, `${d} off`).toBeUndefined();
      put(w, COL + d, ROW, crossing('hyperloop', 'maglev'), 0);
      const all = beds(w);
      for (const x of [COL, COL + d])
        expect(room(w, all, x, ROW), `${d} off, ${x}`).toBeGreaterThan(0);
    }
  });

  it('a guideway rises under a tube that crosses it already, and the tube with it', () => {
    const w = world();
    run(w, 'hyperloop', COL + 4, 8, ROW - 1);
    along(w, 'maglev', ROW, 8, 32);
    put(w, COL + 4, ROW, crossing('hyperloop', 'maglev'), 0);
    run(w, 'branch', COL, 8, ROW - 1);
    put(w, COL, ROW, crossing('maglev', 'branch'), 1);
    const all = beds(w);
    for (const x of [COL, COL + 4]) expect(room(w, all, x, ROW)).toBeGreaterThan(0);
  });
});

describe('new work at a standing overpass', () => {
  it('leaves its ramps plain: no curve goes in, and a crossing shares the hump', () => {
    const { w } = cross('maglev', 'branch');
    for (let x = COL + 3; x <= 32; x++) w.builder.removeTrack(x, ROW);
    // every curve that would take the line on from the third tile of the ramp
    let tried = 0;
    for (let rot = 0; rot < 4; rot++)
      for (let y = ROW - 4; y <= ROW; y++)
        for (let x = COL - 1; x <= COL + 3; x++) {
          const probe = new TrackGraph(SIZE, SIZE);
          probe.place(x, y, 'curve', rot, 'maglev');
          if (!probe.get(COL + 3, ROW)?.links.some((l) => l.includes(Dir.W))) continue;
          tried++;
          expect(w.builder.checkTrack(x, y, { kind: 'curve', cls: 'maglev' }, rot).ok).toBe(false);
        }
    expect(tried).toBeGreaterThan(0);
    // the line may end in the ramp, and goes on only straight
    expect(w.builder.checkTrack(COL + 3, ROW, straight('maglev'), 1).ok).toBe(true);
    put(w, COL + 3, ROW, crossing('maglev', 'maglev'), 1);
    const all = beds(w);
    for (const x of [COL, COL + 3]) expect(room(w, all, x, ROW)).toBeGreaterThan(0);
  });

  it('no guideway rises where a depot stands on its ramp', () => {
    const w = world();
    station(w, 'maglev_depot', COL + 3, ROW);
    run(w, 'branch', COL, 8, ROW - 1);
    along(w, 'maglev', ROW, 8, 32);
    expect(w.builder.checkTrack(COL, ROW, crossing('maglev', 'branch'), 1).reason).toBe(
      STR.build.noRampRoom(5),
    );
  });

  it('a crossing without room loads, stays on the level and takes its turn', () => {
    const w = world();
    // as a save holds it: a cutting two tiles off leaves no ramp
    w.builder.underground.cut(COL + 2, ROW, 0);
    w.track.place(COL, ROW, 'crossing', 1, 'maglev', 'branch');
    w.track.place(COL - 1, ROW, 'straight', 1, 'maglev');
    for (const x of [COL + 1, COL + 2, COL + 3]) w.track.place(x, ROW, 'straight', 1, 'maglev');
    expect(w.track.overpass(COL, ROW)).toBe(false);
    expect(beds(w).get(ROW * SIZE + COL)!.raised).toBeUndefined();
  });
});

describe('what may not bring an overpass down, or go through one', () => {
  it('a switch whose lane would form up into a ramp, whichever is laid first', () => {
    for (const first of [false, true]) {
      const w = world();
      const lane = () =>
        w.builder.checkTrack(COL + 1, ROW - 1, { kind: 'switch', cls: 'maglev' }, 1);
      const sw = () => w.builder.placeTrack(COL + 1, ROW - 1, { kind: 'switch', cls: 'maglev' }, 1);
      run(w, 'branch', COL, 8, 32);
      // the guideway ends east of the crossing, where the switch's lane runs
      if (first) expect(sw()).toBe(true);
      along(w, 'maglev', ROW, 8, COL - 1);
      if (first) {
        for (let x = COL + 1; x <= 32; x++) w.builder.placeTrack(x, ROW, straight('maglev'), 1);
        const check = w.builder.checkTrack(COL, ROW, crossing('maglev', 'branch'), 1);
        expect(check.ok).toBe(false);
      } else {
        put(w, COL, ROW, crossing('maglev', 'branch'), 1);
        expect(lane().reason).toBe(STR.build.intoRamp);
        expect(sw()).toBe(false);
        expect(w.track.overpass(COL, ROW)).toBe(true);
      }
    }
  });

  it('a station: no guideway or tube crosses a line in one or on its platform tiles', () => {
    for (const upper of UPPERS) {
      const w = world();
      station(w, 'maglev_depot', COL - 1, ROW);
      const on = w.builder.checkTrack(COL, ROW, crossing(upper, 'branch'), 1);
      expect(on.reason, upper).toBe(STR.build.crossStation);
    }
  });

  it('a station built beside a standing overpass, its platforms in the ramps', () => {
    const { w } = cross('maglev', 'branch');
    for (let dy = 1; dy <= 2; dy++)
      for (let x = COL + 2; x <= COL + 5; x++) {
        w.builder.placeStation(x, ROW + dy, 'warehouse');
        expect(w.track.overpass(COL, ROW)).toBe(true);
        expect(w.builder.stationForTrackTile(x, ROW)).toBeUndefined();
      }
  });

  it('wires from a Power Plant or a Battery, the works built second or first', () => {
    for (const id of ['substation', 'power_plant']) {
      for (const upper of UPPERS) {
        const { w } = cross(upper, 'branch');
        const at = COL + 2;
        expect(w.builder.placeDecor(at, ROW - 1, 'power_line', 0), upper).toBeTruthy();
        expect(w.builder.checkBuilding(at, ROW + 1, id).reason, `${upper} ${id}`).toBe(
          STR.build.wiresTooLow,
        );
      }
    }
  });

  it('a third line over a crossing is refused for what it is', () => {
    const { w } = cross('maglev', 'branch');
    expect(w.builder.checkTrack(COL, ROW, straight('hyperloop'), 1).reason).toBe(
      STR.build.threeLines,
    );
  });
});

describe('random legal building', () => {
  const ITEMS = TRACK_ITEMS.filter((i) => ['maglev', 'hyperloop', 'branch'].includes(i.cls));
  it('never leaves a line passing over another without room', () => {
    let seen = 0;
    forAll(
      (rng) => ({
        ground: Array.from({ length: rng.int(0, 3) }, () => [rng.int(4, 26), rng.int(4, 26)]),
        water: Array.from({ length: rng.int(0, 3) }, () => [rng.int(4, 26), rng.int(4, 26)]),
        ops: Array.from({ length: rng.int(20, 60) }, () => ({
          x: rng.int(6, 24),
          y: rng.int(6, 24),
          item: rng.pick(ITEMS),
          rot: rng.int(0, 1),
          length: rng.int(1, 14),
          raise: rng.chance(0.15),
        })),
      }),
      (c) => {
        const w = world();
        for (const [gx, gy] of c.ground) ground(w, 1, (x, y) => x >= gx && y >= gy);
        for (const [x, y] of c.water) {
          w.map.terrain[y * SIZE + x] = Terrain.Water;
          w.builder.placeBuilding(x, y, 'bridge_stone');
        }
        for (const o of c.ops) {
          if (o.raise) {
            w.builder.raiseSpan(o.x, o.y);
            continue;
          }
          const straightRun = o.item.kind === 'straight';
          for (let i = 0; i < (straightRun ? o.length : 1); i++)
            w.builder.placeTrack(o.x + (o.rot ? i : 0), o.y + (o.rot ? 0 : i), o.item, o.rot);
        }
        const all = beds(w);
        for (const t of [...w.track.tiles()]) {
          if (!w.track.overpass(t.x, t.y)) continue;
          seen++;
          expect(
            room(w, all, t.x, t.y),
            `${t.x},${t.y} ${JSON.stringify(w.track.get(t.x, t.y))} ${JSON.stringify(all.get(t.y * SIZE + t.x))} at ${levelAt(w.map, t.x, t.y)} ${!!w.builder.bridgeAt(t.x, t.y)}`,
          ).toBeGreaterThan(0);
        }
      },
      { seeds: SEEDS.slice(0, 40) },
    );
    expect(seen).toBeGreaterThan(5);
  }, 60_000);
});
