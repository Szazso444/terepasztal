// The game hands the renderer the towns' paving and doors on a timer (`setCity`), and the call does
// only what changed since the last one. A twin of each world runs the refresh that redid everything
// on every call: after any run of edits the two must hold, and have painted, the same.
import { describe, expect, it, vi } from 'vitest';
import { Rectangle, Texture, TextureSource, type Sprite } from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { Dir, DIR_DX, DIR_DY } from '../engine/iso';
import { Rng } from '../engine/rng';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Biome, Terrain } from '../world/tiles';
import { doorstepChanges, pavingDoorsteps, type PavingDoor } from './townPaving';
import { WorldRenderer } from './worldRenderer';

const SIDE = 24;
const SOURCE = new TextureSource({ width: 1024, height: 1024 });

/** An atlas with a frame of its own for every name, so a sprite tells which it shows. */
const FRAMES = new Map<string, FrameInfo>();
const NAMES = new Map<Texture, string>();
const ATLAS = {
  has: () => true,
  get: (name: string) => {
    let f = FRAMES.get(name);
    if (!f) {
      const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 64) });
      f = { image: undefined as never, texture, anchorX: 0.5, anchorY: 0.8, w: 64, h: 64 };
      FRAMES.set(name, f);
      NAMES.set(texture, name);
    }
    return f;
  },
} as unknown as AtlasRegistry;

const FEET = Array.from({ length: 41 }, (_, i) => i - 20).map((x) => ({
  x,
  y: 10 - Math.abs(x) / 2,
  right: x > 0,
}));
// a farm's yard is sand or earth by its ground, a station's ends in a kerb, a depot covers more
const BUILDINGS = [
  'structures/townhouse_s1',
  'structures/station_1',
  'structures/depot_r0',
  'structures/farm_1',
];

/** The renderer's insides the reference refresh and the snapshot read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Inside = any;

function world() {
  const map = emptyMap(5, SIDE, SIDE);
  const rng = new Rng(11);
  for (let k = 0; k < SIDE * SIDE; k++)
    if (rng.chance(0.08))
      map.props.set(k, [{ kind: rng.pick(['bush', 'oak'] as const), variant: 0, ox: 0, oy: 0 }]);
  const roads = new Set<number>();
  const w = new WorldRenderer(ATLAS, map, new RegionState(map, 99));
  const r = w as Inside;
  Object.defineProperty(w.landscape, 'failed', { get: () => false });
  const painted = {
    repaint: new Set<number>(),
    city: [] as unknown[],
    yards: [] as unknown,
    roads: [] as unknown,
  };
  Object.assign(w.landscape, {
    setCity: (tiles: Set<number>, steps: number[]) =>
      (painted.city = [[...tiles].sort((a, b) => a - b), [...steps]]),
    setYards: (yards: unknown) => (painted.yards = yards),
    setRoads: (codes: unknown) => (painted.roads = codes),
    repaint: (x: number, y: number) => painted.repaint.add(y * SIDE + x),
  });
  const grown = new Map<Texture, string>();
  const weeds = vi.fn((items: unknown[], ground: string, season: string) => {
    if (!items.length || ground === 'none') return null;
    const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 6, 3) });
    grown.set(texture, JSON.stringify([items, ground, season]));
    return { texture, anchorX: 0.5, anchorY: 0.5 };
  });
  r.surfaces = {
    picture: (_key: string, f: FrameInfo) => f.texture,
    window: () => Texture.EMPTY,
    groundFit: () => ({ foot: null, shadow: null, feet: FEET }),
    weeds,
    faded: () => Texture.EMPTY,
    destroy: () => {},
  };
  w.roadAt = (x, y) => roads.has(y * SIDE + x);
  return { w, r, map, roads, painted, grown, weeds };
}
type World = ReturnType<typeof world>;

/** `setCity` as it was before it skipped anything: every yard and every road code each time. */
function fullRefresh(r: Inside, tiles: Set<number>, doors: readonly PavingDoor[]) {
  const { w, h } = r.map;
  const changed = new Set([...r.city, ...tiles]);
  const old = r.city;
  const oldSteps = r.doorsteps,
    steps = pavingDoorsteps(doors, (k) => tiles.has(k), w, h);
  r.city = tiles;
  r.doorsteps = steps;
  r.landscape.setCity(tiles, steps);
  for (const k of changed)
    if (old.has(k) !== tiles.has(k)) {
      r.refreshGround(k % w, Math.floor(k / w));
      r.refreshScatter(k % w, Math.floor(k / w), 0);
      r.showProps(k);
      r.wheat.near(k % w, Math.floor(k / w));
    }
  for (const k of doorstepChanges(oldSteps, steps, w, h)) r.refreshGround(k % w, Math.floor(k / w));
  for (const fit of r.groundFits.values()) r.growWeeds(fit);
  r.doorsByTile = new Map();
  r.doorsByReach = new Map();
  for (const d of doors) {
    const k = d.tile.y * w + d.tile.x,
      at = r.doorsByTile.get(k);
    if (at) at.push(d);
    else r.doorsByTile.set(k, [d]);
    const rx = d.tile.x + DIR_DX[d.side],
      ry = d.tile.y + DIR_DY[d.side];
    if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue;
    const to = r.doorsByReach.get(ry * w + rx);
    if (to) to.push(d);
    else r.doorsByReach.set(ry * w + rx, [d]);
  }
  for (const f of r.footings.values()) delete f.read;
  r.refreshYards(() => true);
  r.updateRoads(r.roads);
}

const shownAs = (s: Sprite) => [
  NAMES.get(s.texture) ?? '',
  s.visible,
  s.renderable,
  s.tint,
  s.x,
  s.y,
];
const byKey = <T>(m: Map<number | string, T>) =>
  [...m].sort(([a], [b]) => String(a).localeCompare(String(b)));

function snapshot({ r, painted, grown }: World) {
  return {
    footings: byKey<Inside>(r.footings).map(([id, f]) => [id, f.yard, f.lift]),
    roads: byKey(r.roadCodes),
    doorsAt: byKey<PavingDoor[]>(r.doorsByTile),
    reached: byKey<PavingDoor[]>(r.doorsByReach),
    weeds: byKey<Inside>(r.groundFits).map(([id, f]) => [
      id,
      f.weeds.visible,
      f.weeds.visible && grown.get(f.weeds.texture),
    ]),
    props: byKey<Sprite[]>(r.propSprites).map(([k, list]) => [k, list.map(shownAs)]),
    scatter: byKey<{ s: Sprite }[]>(r.scatterSprites).map(([k, list]) => [
      k,
      list.map(({ s }) => shownAs(s)),
    ]),
    ground: (r.groundSprites as Sprite[]).map(shownAs),
    decks: [...r.decks.keys()].sort(),
    painted: { ...painted, repaint: [...painted.repaint].sort((a, b) => a - b) },
  };
}

/** What the game holds: the buildings with their doors, and the paving. */
interface Model {
  buildings: Map<string, { x: number; y: number; frame: string; door: Dir }>;
  city: Set<number>;
}
const doorsOf = (m: Model): PavingDoor[] =>
  [...m.buildings.values()].map((b) => ({ tile: { x: b.x, y: b.y }, side: b.door }));

/** One random change, made alike to both worlds: each draws the same numbers. */
function edit(rng: Rng, m: Model, worlds: World[]) {
  // a small patch, so the changes meet each other
  const x = rng.int(3, 12),
    y = rng.int(3, 12),
    k = y * SIDE + x,
    op = rng.int(0, 12),
    pick = rng.int(0, 1_000_000),
    ids = [...m.buildings.keys()],
    id = ids.length ? ids[pick % ids.length] : null;
  if (op === 0) {
    const frame = BUILDINGS[pick % BUILDINGS.length];
    m.buildings.set(`b:${k}`, { x, y, frame, door: (pick % 4) as Dir });
    for (const { w } of worlds) w.setStructure(`b:${k}`, x, y, frame);
  } else if (op === 1 && id) {
    m.buildings.delete(id);
    for (const { w } of worlds) w.removeStructure(id);
  } else if (op === 2 && id) {
    const b = m.buildings.get(id)!;
    b.door = ((b.door + 1) % 4) as Dir;
  } else if (op === 3 || op === 4) {
    // a road, told to the renderer or (op 4) not yet
    for (const { w, roads } of worlds) {
      if (!roads.delete(k)) roads.add(k);
      if (op === 3) w.roadChanged(x, y);
    }
  } else if (op === 5) {
    // rails: nothing tells the yards, whose paths stop short of them
    const frame = pick % 3 ? `track/straight_main_${pick % 2}` : null;
    for (const { w } of worlds) w.setTrack(x, y, frame);
  } else if (op === 6) {
    for (let i = 0; i < 1 + (pick % 12); i++) {
      const at = k + (i % 4) + Math.floor(i / 4) * SIDE;
      if (!m.city.delete(at)) m.city.add(at);
    }
  } else if (op === 7) {
    // the ground itself, under a building as often as not, painted or not yet told
    const under = id && pick % 2 ? m.buildings.get(id)! : { x, y },
      k = under.y * SIDE + under.x;
    for (const { w, map } of worlds) {
      map.terrain[k] = pick % 4 < 2 ? Terrain.Sand : Terrain.Grass;
      map.biome[k] = pick % 3 ? Biome.Desert : Biome.Plains;
      if (pick % 5 === 0) w.retile(under.x, under.y);
    }
  } else if (op === 8) {
    const season = (['spring', 'summer', 'autumn', 'winter'] as const)[pick % 4];
    for (const { w } of worlds) w.setFootSeason(season);
  } else if (op === 9) {
    for (const { w } of worlds) w.setRaisedDecks(pick % 3 ? [{ x, y, top: 40 }] : []);
  } else if (op === 10) {
    for (const { w, roads } of worlds)
      w.setRoads([...roads].map((t) => ({ x: t % SIDE, y: Math.floor(t / SIDE) })));
  } else if (op === 11 && id) {
    // a road at the building's door, where a path and an arm run
    const b = m.buildings.get(id)!,
      rx = b.x + DIR_DX[b.door],
      ry = b.y + DIR_DY[b.door];
    for (const { w, roads } of worlds) {
      roads.add(ry * SIDE + rx);
      w.roadChanged(rx, ry);
    }
  }
}

describe('a refresh of the paving and the doors that skips what did not change', () => {
  it('leaves the world as a refresh of everything does, through any run of edits', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = new Rng(seed),
        lazy = world(),
        full = world(),
        model: Model = { buildings: new Map(), city: new Set() };
      for (let step = 0; step < 40; step++) {
        // often nothing, so that refreshes of an unchanged city are among them
        for (let i = rng.int(0, 3); i > 0; i--) edit(rng, model, [lazy, full]);
        const doors = doorsOf(model);
        lazy.painted.repaint.clear();
        full.painted.repaint.clear();
        lazy.w.setCity(new Set(model.city), doors);
        fullRefresh(full.r, new Set(model.city), doorsOf(model));
        expect(snapshot(lazy), `seed ${seed}, step ${step}`).toEqual(snapshot(full));
      }
    }
  }, 120_000);

  it('does none of the work over an unchanged city', () => {
    const { w, r, roads, painted, weeds } = world();
    const model: Model = { buildings: new Map(), city: new Set() };
    for (let i = 0; i < 6; i++) {
      const x = 4 + i * 2;
      model.buildings.set(`b:${i}`, { x, y: 6, frame: BUILDINGS[i % 4], door: Dir.S });
      w.setStructure(`b:${i}`, x, 6, BUILDINGS[i % 4]);
      model.city.add(8 * SIDE + x);
    }
    for (let x = 3; x < 18; x++) roads.add(7 * SIDE + x);
    w.setRoads([...roads].map((t) => ({ x: t % SIDE, y: Math.floor(t / SIDE) })));
    w.setCity(new Set(model.city), doorsOf(model));

    const spies = ['yardOf', 'roadCodeAt', 'refreshGround', 'refreshScatter', 'showProps'].map(
      (name) => [name, vi.spyOn(r, name)] as const,
    );
    const maps = [r.doorsByTile, r.doorsByReach];
    weeds.mockClear();
    painted.repaint.clear();
    w.setCity(new Set(model.city), doorsOf(model));
    for (const [name, spy] of spies) expect(spy, name).not.toHaveBeenCalled();
    expect(weeds).not.toHaveBeenCalled();
    expect(painted.repaint.size).toBe(0);
    expect([r.doorsByTile, r.doorsByReach]).toEqual(maps);
    expect(r.doorsByTile).toBe(maps[0]);

    // one door turned: only its building's yard, and only the road codes it reached and reaches
    const yardOf = spies[0][1],
      codes = spies[1][1];
    model.buildings.get('b:0')!.door = Dir.N;
    w.setCity(new Set(model.city), doorsOf(model));
    expect(yardOf).toHaveBeenCalledTimes(1);
    expect(codes.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('what a refresh still finds changed', () => {
  it('repaints where the doorstep was and is, when a door turns on paving', () => {
    const { w, r } = world();
    const city = new Set([6 * SIDE + 6]);
    w.setCity(new Set(city), [{ tile: { x: 6, y: 6 }, side: Dir.S }]);
    const ground = vi.spyOn(r, 'refreshGround');
    w.setCity(new Set(city), [{ tile: { x: 6, y: 6 }, side: Dir.N }]);
    expect(ground).toHaveBeenCalled();
  });

  it('stops a door path short of a road next door that rails were laid across', () => {
    const { w, r, roads } = world();
    const doors = [{ tile: { x: 6, y: 6 }, side: Dir.S }];
    const openPaths = () =>
      (r.footings.get('b').yard.paths as { open: boolean }[]).filter((p) => p.open).length;
    w.setStructure('b', 6, 6, 'structures/townhouse_s1');
    roads.add(7 * SIDE + 6);
    w.roadChanged(6, 7);
    w.setCity(new Set(), doors);
    expect(openPaths()).toBeGreaterThan(0);
    // laying rails tells no yard: the refresh is what finds the level crossing
    w.setTrack(6, 7, 'track/straight_main_1');
    w.setCity(new Set(), doors);
    expect(openPaths()).toBe(0);
  });
});
