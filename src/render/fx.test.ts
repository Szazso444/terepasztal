import { describe, expect, it, vi } from 'vitest';
import {
  Container,
  Rectangle,
  Sprite,
  Texture,
  TextureSource,
  type Graphics,
  type Polygon,
} from 'pixi.js';
import type { AtlasRegistry } from '../engine/atlas';
import { depthKey, Dir, tileToWorld } from '../engine/iso';
import { Rng } from '../engine/rng';
import { Station, STATION_DEFS, stationSpan, type StationDef } from '../sim/stations';
import type { Train } from '../sim/trains';
import { lineDepth } from './lineDepth';
import {
  BEAM,
  DayNight,
  Fog,
  Glows,
  GroundLights,
  insideAt,
  lanternDoor,
  Smoke,
  surfaceVersions,
} from './fx';
import { Slices } from './slices';

const ATLAS = {
  get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5 }),
} as unknown as AtlasRegistry;

/** The ground lights as they were before #555: everything worked out again every frame. */
class EveryFrame {
  private pool = new Map<string, Sprite>();
  constructor(
    private readonly layer: Container,
    private readonly surface: (x: number, y: number) => { x: number; y: number },
    private readonly inBounds: (x: number, y: number) => boolean,
  ) {}
  private get(key: string) {
    let s = this.pool.get(key);
    if (!s) {
      s = new Sprite(Texture.EMPTY);
      this.layer.addChild(s);
      this.pool.set(key, s);
    }
    return s;
  }
  update(stations: Station[], trains: Train[], night: number) {
    const seen = new Set<string>();
    if (night > 0.02) {
      const R = 2;
      for (const st of stations)
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            const d = Math.abs(dx) + Math.abs(dy);
            if (d > R) continue;
            const x = st.x + dx;
            const y = st.y + dy;
            if (!this.inBounds(x, y)) continue;
            const key = `${x},${y}`;
            const s = this.get(key);
            const p = this.surface(x, y);
            s.position.set(p.x, p.y);
            const a = night * (1 - d / (R + 1)) * (0.55 + st.level * 0.08);
            s.alpha = seen.has(key) ? Math.min(1, s.alpha + a * 0.5) : a;
            s.visible = true;
            seen.add(key);
          }
      for (const t of trains) {
        const pose = t.poses[0];
        if (!pose) continue;
        const dir = pose.heading + (t.reversed ? Math.PI : 0);
        const x = Math.floor(pose.x + Math.cos(dir) * 1.1 + 0.5);
        const y = Math.floor(pose.y + Math.sin(dir) * 1.1 + 0.5);
        if (!this.inBounds(x, y)) continue;
        const key = `${x},${y}`;
        const s = this.get(key);
        const p = this.surface(x, y);
        s.position.set(p.x, p.y);
        s.alpha = seen.has(key) ? Math.min(1, s.alpha + 0.4 * night) : 0.75 * night;
        s.visible = true;
        seen.add(key);
      }
    }
    for (const [key, s] of this.pool)
      if (!seen.has(key)) {
        s.destroy();
        this.pool.delete(key);
      }
  }
}

/** What a layer shows: each light's place, brightness and visibility, in a stable order. */
function shown(layer: Container) {
  return layer.children
    .filter((s) => !s.destroyed)
    .map((s) => `${s.x},${s.y},${s.alpha},${s.visible}`)
    .sort();
}

const W = 40,
  H = 30;
const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;

describe('GroundLights', () => {
  it('lights exactly what the every-frame pass lit, frame after frame', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const rng = new Rng(seed);
      // a surface that rises in places; an edit raises a tile and moves the version on
      const raised = new Map<number, number>();
      let version = 0;
      const surface = (x: number, y: number) => ({
        x: (x - y) * 32,
        y: (x + y) * 16 - (raised.get(y * W + x) ?? 0),
      });
      const ours = new Container(),
        theirs = new Container();
      surfaceVersions.set(ours, () => version);
      const lights = new GroundLights(ATLAS, ours, surface, inBounds),
        reference = new EveryFrame(theirs, surface, inBounds);
      const stations: Station[] = [];
      const trains: Train[] = [];
      let night = 1;
      for (let frame = 0; frame < 300; frame++) {
        const op = rng.next();
        if (op < 0.06)
          stations.push({ x: rng.int(-1, W), y: rng.int(-1, H), level: rng.int(0, 3) } as Station);
        else if (op < 0.08 && stations.length) stations.splice(rng.int(0, stations.length - 1), 1);
        else if (op < 0.1 && stations.length) stations[rng.int(0, stations.length - 1)].level++;
        else if (op < 0.15)
          trains.push({
            poses: rng.chance(0.9)
              ? [{ x: rng.range(0, W), y: rng.range(0, H), heading: rng.range(-4, 4) }]
              : [],
            reversed: rng.chance(0.5),
          } as unknown as Train);
        else if (op < 0.17 && trains.length) trains.splice(rng.int(0, trains.length - 1), 1);
        else if (op < 0.2) night = rng.chance(0.3) ? rng.range(0, 0.05) : rng.range(0, 1);
        else if (op < 0.23) {
          raised.set(rng.int(0, W * H - 1), rng.int(1, 30));
          version++;
        }
        // trains run on every frame, some only a little, some on to the next tile
        for (const t of trains) {
          const p = t.poses[0];
          if (p && rng.chance(0.5)) {
            (p as { x: number }).x += rng.range(-0.6, 0.6);
            (p as { y: number }).y += rng.range(-0.6, 0.6);
          }
        }
        lights.update(stations, trains, night);
        reference.update(stations, trains, night);
        expect(shown(ours)).toEqual(shown(theirs));
      }
    }
  });

  it('does no work in a frame where nothing changed', () => {
    let calls = 0;
    const layer = new Container();
    const lights = new GroundLights(
      ATLAS,
      layer,
      (x, y) => {
        calls++;
        return { x, y };
      },
      (x, y) => {
        calls++;
        return inBounds(x, y);
      },
    );
    const stations = [{ x: 5, y: 5, level: 1 } as Station, { x: 6, y: 5, level: 0 } as Station];
    const trains = [{ poses: [{ x: 10, y: 10, heading: 0 }], reversed: false } as unknown as Train];
    lights.update(stations, trains, 1);
    expect(calls).toBeGreaterThan(0);
    const before = shown(layer);
    calls = 0;
    for (let i = 0; i < 10; i++) lights.update(stations, trains, 1);
    expect(calls).toBe(0);
    expect(shown(layer)).toEqual(before);
    // a train moving within its tile changes nothing either
    (trains[0].poses[0] as { x: number }).x += 0.2;
    lights.update(stations, trains, 1);
    expect(calls).toBe(0);
    // moving on to the next tile lights that one and only touches the tiles concerned
    (trains[0].poses[0] as { x: number }).x += 1;
    lights.update(stations, trains, 1);
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThan(10);
  });

  it('moves the lights when the surface under them changes', () => {
    let lift = 0,
      version = 0;
    const layer = new Container();
    surfaceVersions.set(layer, () => version);
    const lights = new GroundLights(ATLAS, layer, (x, y) => ({ x, y: y - lift }), inBounds);
    const stations = [{ x: 5, y: 5, level: 0 } as Station];
    lights.update(stations, [], 1);
    const at = layer.children.map((s) => s.y);
    lift = 7;
    lights.update(stations, [], 1);
    expect(layer.children.map((s) => s.y)).toEqual(at);
    version++;
    lights.update(stations, [], 1);
    expect(layer.children.map((s) => s.y)).toEqual(at.map((y) => y - 7));
  });

  it('puts every light out by day', () => {
    const layer = new Container();
    const lights = new GroundLights(ATLAS, layer, (x, y) => ({ x, y }), inBounds);
    const stations = [{ x: 5, y: 5, level: 0 } as Station];
    lights.update(stations, [], 1);
    expect(layer.children.length).toBe(13);
    lights.update(stations, [], 0);
    expect(layer.children.length).toBe(0);
    lights.update(stations, [], 1);
    expect(layer.children.length).toBe(13);
  });

  it('lights the tile a fixed way ahead of an engine, past the nose of a rendered model', () => {
    const lit = (def: object) => {
      const layer = new Container();
      new GroundLights(ATLAS, layer, (x, y) => ({ x, y }), inBounds).update(
        [],
        [
          {
            poses: [{ x: 10, y: 10, heading: 0 }],
            reversed: false,
            locos: [{ def }],
            vehicleSpecs: [{ L: 4 }],
          } as unknown as Train,
        ],
        1,
      );
      return layer.children.map((s) => [s.x, s.y]);
    };
    expect(lit({})).toEqual([[11, 10]]);
    expect(lit({ spriteGear: true })).toEqual([[13, 10]]);
  });
});

/** An engine standing at (5, 5) heading along x; `def` says what its model says. */
function engine(def: object) {
  return {
    id: 1,
    poses: [{ x: 5, y: 5, heading: 0 }],
    reversed: false,
    hasSteam: true,
    state: 'moving',
    speed: 1000,
    locos: [{ def }],
    vehiclePoses: [{ segments: [{ part: 'body', x: 5, y: 5, angle: 0, mirror: false }] }],
  } as unknown as Train;
}
/** A station of `def` with its corner at (10, 20), turned to `rot`. */
function stationOf(def: StationDef, rot: number) {
  const st = new Station(def.id, 10, 20, 'Halt', 1);
  st.rot = rot;
  return st;
}
const RAIL_LIFT = (x: number, y: number) => -(x + y);

describe('Glows', () => {
  it("sets a rendered model's lamps where it says, on the rail under them", () => {
    const layer = new Container();
    new Glows(ATLAS, layer, (x, y) => ({ x, y }), RAIL_LIFT).update(
      [],
      [engine({ lamps: [{ part: 'body', along: 0.5, across: 0.1, up: 6 }] })],
      1,
    );
    const w = tileToWorld(5.5, 4.9);
    // the lamp, the beam it throws on the rails ahead in four lengths, and the cone between the two
    expect(layer.children).toHaveLength(6);
    const cone = layer.children[5],
      mouth = cone.toGlobal({ x: 0, y: 0 });
    expect(mouth.x).toBeCloseTo(layer.children[0].x, 4);
    expect(mouth.y).toBeCloseTo(layer.children[0].y, 4);
    expect(layer.children[0].x).toBe(Math.round(w.x));
    expect(layer.children[0].y).toBe(Math.round(w.y - 6 - 10.4));
    // a disc of 64 texels, 6 world px across
    expect(layer.children[0].scale.x).toBe(6 / 64);
    // from the nose, on the rail there, half a tile ahead of an engine without a measured length
    const beam = layer.children[1],
      nose = tileToWorld(5.5, 5);
    expect(beam.x).toBeCloseTo(nose.x, 6);
    expect(beam.y).toBeCloseTo(nose.y - 10.5, 6);
    // and it reaches its length along the heading
    const end = layer.children[4].toGlobal({ x: 32, y: 0 }),
      far = tileToWorld(5.5 + BEAM.long, 5);
    expect(end.x).toBeCloseTo(far.x, 4);
    expect(end.y).toBeCloseTo(far.y - 10.5 - BEAM.long, 4);
  });

  it('hides them with the train behind what stands before it, and lays the beam under both', () => {
    const layer = new Container();
    new Glows(ATLAS, layer, (x, y) => ({ x, y })).update([], [engine({})], 1);
    const [lamp, ...rest] = layer.children,
      cone = rest.pop()!;
    // over the engine's body, under a house on the next tile towards the camera
    expect(lamp.zIndex).toBeGreaterThan(depthKey(5.36, 5, 15));
    expect(lamp.zIndex).toBeLessThan(depthKey(5, 6, 20));
    expect(cone.zIndex).toBeGreaterThan(lamp.zIndex);
    rest.forEach((part, k) => {
      const x = 5.5 + (BEAM.long * (k + 1)) / 4;
      // over a line high over the ground there, under all that stands on its tile
      expect(part.zIndex).toBeGreaterThan(lineDepth(Math.round(x), 5) + 1);
      expect(part.zIndex).toBeLessThan(depthKey(Math.round(x), 5, -60));
    });
    // the night's colour over the layer leaves lights as they are
    expect(layer.children.every((c) => c.label === 'emissive')).toBe(true);
  });

  it("hangs a station's lantern over the door that shows, never on its roof", () => {
    for (const def of STATION_DEFS.filter((d) => !d.depot))
      for (let rot = 0; rot < 4; rot++) {
        const st = stationOf(def, rot),
          layer = new Container();
        new Glows(ATLAS, layer, tileToWorld).update([st], [], 1);
        const what = `${def.id} turned ${rot}`,
          door = lanternDoor(st),
          [lantern] = layer.children;
        // the harbour turned to the far side shows no door, and its jetty has lamps of its own
        if (!door) {
          expect(what).toBe('harbour turned 2');
          expect(layer.children).toHaveLength(0);
          continue;
        }
        expect([Dir.E, Dir.S], what).toContain(door.side);
        // outside the footprint, on the screen between the door's tile and the one before it
        const a = tileToWorld(door.tile.x, door.tile.y),
          b = tileToWorld(door.reach.x, door.reach.y);
        expect((lantern.x - a.x) / (b.x - a.x), what).toBeGreaterThan(0.5);
        expect((lantern.x - a.x) / (b.x - a.x), what).toBeLessThan(0.7);
      }
  });

  it("lays each part of a station's lantern over the wall behind it, under what stands before", () => {
    const glow = new Texture({
        source: new TextureSource({ width: 256, height: 256 }),
        frame: new Rectangle(0, 0, 128, 128),
        orig: new Rectangle(0, 0, 64, 64),
      }),
      wall = new Texture({
        source: new TextureSource({ width: 512, height: 512 }),
        frame: new Rectangle(0, 0, 400, 200),
        orig: new Rectangle(0, 0, 400, 200),
      }),
      atlas = {
        get: () => ({ texture: glow, anchorX: 0.5, anchorY: 0.5 }),
      } as unknown as AtlasRegistry;
    for (const def of STATION_DEFS.filter((d) => !d.depot))
      for (let rot = 0; rot < 4; rot++) {
        const st = stationOf(def, rot),
          door = lanternDoor(st);
        if (!door) continue;
        const layer = new Container(),
          slices = new Slices(layer),
          { w, h } = stationSpan(def, rot),
          house = layer.addChild(new Sprite(wall)),
          front = tileToWorld(st.x + w - 1, st.y + h - 1);
        house.anchor.set(0.5, 1);
        house.position.set(front.x, front.y + 16);
        house.zIndex = depthKey(st.x + w - 1, st.y + h - 1, 20);
        slices.set(house, { x0: st.x, y0: st.y, x1: st.x + w, y1: st.y + h });
        new Glows(atlas, layer, tileToWorld).update([st], [], 1);
        slices.follow();
        const lantern = layer.children.find((c) => c !== house && c.blendMode === 'add') as Sprite,
          drawn = (s: Sprite) => (slices.of(s).length ? slices.of(s) : [s]),
          // the part of a picture in one column of the screen
          partAt = (s: Sprite, x: number) =>
            drawn(s).find((p) => p.getBounds().minX <= x && p.getBounds().maxX > x)!,
          what = `${def.id} turned ${rot}`;
        for (const x of [lantern.x - 20, lantern.x, lantern.x + 20])
          expect(partAt(lantern, x).zIndex, what).toBeGreaterThan(partAt(house, x).zIndex);
        expect(partAt(lantern, lantern.x).zIndex, what).toBeLessThan(
          depthKey(door.reach.x, door.reach.y, -60),
        );
      }
  });

  it('gives a depot no lantern', () => {
    for (const def of STATION_DEFS.filter((d) => d.depot)) {
      const layer = new Container();
      new Glows(ATLAS, layer, tileToWorld).update([stationOf(def, 0)], [], 1);
      expect(layer.children, def.id).toHaveLength(0);
    }
  });

  it("keeps any other engine's lamp ahead of its middle, level without a rail height", () => {
    const layer = new Container();
    new Glows(ATLAS, layer, (x, y) => ({ x, y })).update([], [engine({})], 1);
    const w = tileToWorld(5.36, 5);
    expect(layer.children[0].x).toBe(Math.round(w.x));
    expect(layer.children[0].y).toBe(Math.round(w.y) - 8);
    expect(layer.children[0].scale.x).toBe((1.5 * 6) / 64);
  });
});

describe('Inside a mountain', () => {
  it('a lamp does not shine, and shines again out in the open', () => {
    const layer = new Container();
    let dug = true;
    insideAt.set(layer, () => dug);
    const glows = new Glows(ATLAS, layer, (x, y) => ({ x, y }));
    glows.update([], [engine({})], 1);
    expect(layer.children[0].visible).toBe(false);
    dug = false;
    glows.update([], [engine({})], 1);
    expect(layer.children[0].visible).toBe(true);
  });
  it('an engine leaves no smoke', () => {
    const layer = new Container();
    insideAt.set(layer, () => true);
    new Smoke(ATLAS, layer).update([engine({})], 0.001, true);
    expect(layer.children).toHaveLength(0);
  });
  it('a train lights no ground over it', () => {
    const layer = new Container();
    insideAt.set(layer, () => true);
    new GroundLights(
      ATLAS,
      layer,
      (x, y) => ({ x, y }),
      () => true,
    ).update([], [engine({})], 1);
    expect(layer.children.filter((c) => c.visible)).toHaveLength(0);
  });
});

describe('Smoke', () => {
  const puff = (smoke: Smoke, t: Train) => smoke.update([t], 0.001, true);

  it('leaves a rendered model at its chimney', () => {
    const layer = new Container();
    puff(
      new Smoke(ATLAS, layer, RAIL_LIFT),
      engine({ smoke: [{ part: 'body', along: 0.5, up: 20 }] }),
    );
    const w = tileToWorld(5.5, 5);
    expect(layer.children[0].x).toBeCloseTo(w.x, 0);
    expect(layer.children[0].y).toBeCloseTo(w.y - 20 - 10.5, 0);
  });

  it('stands over its train and behind what stands before it', () => {
    const layer = new Container();
    puff(new Smoke(ATLAS, layer), engine({}));
    const z = layer.children[0].zIndex;
    expect(z).toBeGreaterThan(depthKey(5.24, 5, 15));
    expect(z).toBeLessThan(depthKey(5.24, 6, 15));
    expect(layer.children[0].label).toBe('emissive');
  });

  it('drifts downwind, and a diesel leaves a thinner puff than steam', () => {
    type Wind = { strength: number; dir: { x: number; y: number } };
    const born = (train: Train, wind?: Wind) => {
      const layer = new Container();
      const smoke = new Smoke(ATLAS, layer);
      smoke.update([train], 0.01, true, wind);
      return { smoke, puff: layer.children[0] };
    };
    // a second of drift, on steam: its puff lives longer than that whatever life it draws. A
    // diesel's can be gone within the second, so of the diesel only its first moment is read.
    const drift = (wind?: Wind) => {
      const { smoke, puff } = born(engine({}), wind);
      const x0 = puff.x;
      for (let i = 0; i < 60; i++) smoke.update([], 1 / 60, true, wind);
      return puff.x - x0;
    };
    expect(drift({ strength: 1, dir: { x: 1, y: 0 } })).toBeGreaterThan(drift() + 5);
    const diesel = { ...engine({}), hasSteam: false, hasDiesel: true } as unknown as Train;
    expect(born(diesel).puff.alpha).toBeLessThan(born(engine({})).puff.alpha);
  });

  it('lays the puffs of one long frame along the way the chimney went in it', () => {
    const layer = new Container(),
      smoke = new Smoke(ATLAS, layer),
      t = { ...engine({}), speed: 1 } as unknown as Train,
      from = tileToWorld(5.24, 5).x,
      to = tileToWorld(6.24, 5).x;
    smoke.update([t], 0.001, true);
    t.poses[0].x = 6;
    smoke.update([t], 1, true);
    const xs = layer.children.slice(1).map((c) => c.x);
    expect(xs.length).toBeGreaterThan(4);
    // a puff drifts a few pixels within its first second
    expect(Math.min(...xs)).toBeLessThan(from + (to - from) * 0.4);
    expect(Math.max(...xs)).toBeGreaterThan(from + (to - from) * 0.7);
  });

  it('rises thinly from a steam engine that stands with its fire lit, and from no other', () => {
    const count = (part: object) => {
      const layer = new Container(),
        smoke = new Smoke(ATLAS, layer),
        t = { ...engine({}), ...part } as unknown as Train;
      for (let i = 0; i < 60; i++) smoke.update([t], 1 / 60, true);
      return layer.children.length;
    };
    const stands = { state: 'loading', speed: 0 },
      running = count({ speed: 1 });
    expect(count({ ...stands, coal: 5 })).toBeGreaterThan(0);
    expect(count({ ...stands, coal: 5 })).toBeLessThan(running / 2);
    expect(count({ ...stands, coal: 0 })).toBe(0);
    expect(count({ ...stands, hasSteam: false, hasDiesel: true })).toBe(0);
  });

  it('takes the colour of the hour, as it lies over the night', () => {
    const layer = new Container(),
      smoke = new Smoke(ATLAS, layer),
      sum = () => {
        const c = (layer.children[0] as Sprite).tint;
        return (c >> 16) + ((c >> 8) & 255) + (c & 255);
      };
    smoke.update([engine({})], 0.001, true);
    const day = sum();
    smoke.update([], 0.001, true, undefined, 0x6e80bf);
    expect(sum()).toBeLessThan(day * 0.7);
    smoke.update([], 0.001, true);
    expect(sum()).toBe(day);
  });

  it('stays within its bounds however many trains there are and however long a frame', () => {
    const layer = new Container(),
      smoke = new Smoke(ATLAS, layer),
      many = Array.from({ length: 300 }, (_, id) => ({ ...engine({}), id }) as unknown as Train);
    for (let i = 0; i < 40; i++) smoke.update(many, 0.5, true);
    expect(layer.children.length).toBeLessThanOrEqual(720);
    for (let i = 0; i < 20; i++) smoke.update([], 0.5, true);
    expect(layer.children).toHaveLength(0);
  });

  it('puts few pictures into the layer once an engine smokes steadily, and leaves none behind', () => {
    const layer = new Container(),
      smoke = new Smoke(ATLAS, layer),
      t = { ...engine({}), speed: 3 } as unknown as Train;
    let moves = 0;
    layer.on('childAdded', () => moves++).on('childRemoved', () => moves++);
    for (let i = 0; i < 600; i++) smoke.update([t], 1 / 60, true);
    const alive = layer.children.filter((c) => c.visible).length;
    expect(alive).toBeGreaterThan(5);
    moves = 0;
    for (let i = 0; i < 1200; i++) smoke.update([t], 1 / 60, true);
    // without the kept pictures it is two for every puff, some ten a second
    expect(moves).toBeLessThan(20);
    for (let i = 0; i < 20; i++) smoke.update([], 0.5, true);
    expect(layer.children).toHaveLength(0);
  });

  /** Fast steam trains far apart on the screen, so that a puff tells whose it is. */
  const fleet = (size: number) =>
    Array.from(
      { length: size },
      (_, id) =>
        ({
          ...engine({}),
          id,
          speed: 3,
          poses: [{ x: 5 + 40 * id, y: 5, heading: 0 }],
        }) as unknown as Train,
    );
  /** The puffs born for each train in the two seconds after its smoke has had six to build up. */
  const born = (trains: Train[]) => {
    const rng = new Rng(1);
    const random = vi.spyOn(Math, 'random').mockImplementation(() => rng.next());
    const layer = new Container(),
      smoke = new Smoke(ATLAS, layer),
      births = vi.spyOn(smoke as unknown as { puff(n: number, x: number): unknown }, 'puff'),
      counts = trains.map(() => 0),
      xs = trains.map((t) => tileToWorld(t.poses[0].x, t.poses[0].y).x);
    for (let frame = 0; frame < 480; frame++) {
      births.mockClear();
      smoke.update(trains, 1 / 60, true);
      for (const [, at] of births.mock.calls)
        if (frame >= 360) counts[xs.findIndex((x) => Math.abs(at - x) < 200)]++;
    }
    random.mockRestore();
    return { counts, alive: layer.children.filter((c) => c.visible).length };
  };

  it('shares the puffs round the trains when there are more than it may keep', () => {
    const { counts, alive } = born(fleet(20));
    expect(alive).toBeGreaterThan(650);
    expect(Math.min(...counts)).toBeGreaterThan(Math.max(...counts) * 0.7);
  });

  it('gives each train what it would have alone while there is room for all', () => {
    const [alone] = born(fleet(1)).counts;
    expect(alone).toBeGreaterThan(20);
    expect(born(fleet(5)).counts).toEqual(Array(5).fill(alone));
  });

  it('leaves any other engine ahead of its middle', () => {
    const layer = new Container();
    puff(new Smoke(ATLAS, layer), engine({}));
    const w = tileToWorld(5.24, 5);
    expect(layer.children[0].x).toBeCloseTo(w.x, 0);
    expect(layer.children[0].y).toBeCloseTo(w.y - 30, 0);
  });
});

/** What a fill of a Graphics holds. */
type Painted = { path: { shapePath: { shapePrimitives: { shape: Polygon }[] } } };

describe('how far the fog and the night reach', () => {
  /** Whether a shape of `clip` covers tile (`x`, `y`). */
  const covers = (clip: Graphics, x: number, y: number) => {
    const p = tileToWorld(x, y);
    return clip.context.instructions.some((step) =>
      (step.data as unknown as Painted).path.shapePath.shapePrimitives.some(({ shape }) =>
        shape.contains(p.x, p.y),
      ),
    );
  };
  const clipOf = (fog: Fog) => (fog as unknown as { clip: Graphics }).clip;

  it('clips fog to the map and its ring, with no strip in view', () => {
    const fog = new Fog(ATLAS);
    fog.setWorld(32, 32, 8);
    const clip = clipOf(fog);
    expect(covers(clip, 16, 16)).toBe(true);
    expect(covers(clip, -8, 16)).toBe(true);
    expect(covers(clip, -9, 16)).toBe(false);
    expect(covers(clip, 39, 16)).toBe(true);
    expect(covers(clip, 40, 16)).toBe(false);
  });

  it('reaches over the strip in view and over no other, so it never lies on the bare page', () => {
    const fog = new Fog(ATLAS);
    // a strip block past the upper edge, beside regions that are hidden
    fog.setWorld(64, 64, 8, [{ x0: 16, y0: -12, x1: 32, y1: 16 }]);
    const clip = clipOf(fog);
    expect(covers(clip, 24, -11)).toBe(true);
    expect(covers(clip, 24, -12)).toBe(true);
    expect(covers(clip, 24, -13)).toBe(false);
    // at the same distance out, beside regions with no block: past the ring, so not there
    expect(covers(clip, 8, -11)).toBe(false);
    expect(covers(clip, 40, -11)).toBe(false);
    // the ring itself stays
    expect(covers(clip, 8, -8)).toBe(true);
  });

  it('forgets the reach it had when given less', () => {
    const fog = new Fog(ATLAS);
    fog.setWorld(64, 64, 8, [{ x0: 16, y0: -12, x1: 32, y1: 16 }]);
    fog.setWorld(64, 64, 8);
    expect(covers(clipOf(fog), 24, -11)).toBe(false);
  });

  it('lays the night over the tiles asked for, out to the last one', () => {
    const night = new DayNight();
    night.setWorld(32, 32, 12);
    night.update(0, true);
    const p = tileToWorld(-12, 16);
    const q = tileToWorld(-13, 16);
    const shape = (night.overlay.context.instructions[0].data as unknown as Painted).path.shapePath
      .shapePrimitives[0].shape;
    expect(shape.contains(p.x, p.y)).toBe(true);
    expect(shape.contains(q.x, q.y)).toBe(false);
  });

  it('is orange on a clear evening and never warm under rain or snow', () => {
    const warmth = (at: number, rain: number) => {
      const light = new DayNight();
      light.setWorld(32, 32, 12);
      light.update(at, true, rain);
      return (light.color >> 16) - (light.color & 0xff);
    };
    // from noon to midnight
    const evening = Array.from({ length: 49 }, (_, i) => 0.5 + i / 100);
    expect(Math.max(...evening.map((at) => warmth(at, 0)))).toBeGreaterThan(40);
    for (const at of evening) expect(warmth(at, 1)).toBeLessThanOrEqual(0);
  });
});

/** Counts how often a Graphics is cleared, and what it holds each time it is. */
function spyClear(g: Graphics) {
  const state = { clears: 0 },
    clear = g.clear.bind(g);
  g.clear = () => {
    state.clears++;
    return clear();
  };
  return state;
}
const dump = (g: Graphics) =>
  JSON.stringify(g.context.instructions, (k, v) =>
    k === 'texture' || k === 'uid' ? undefined : v,
  );

describe('Fog haze', () => {
  const wind = { strength: 0, dir: { x: 0, y: 0 } },
    view = { x: 0, y: 0, w: 800, h: 600 };
  it('is drawn once while its size and strength stand still', () => {
    const fog = new Fog(ATLAS),
      spy = spyClear(fog.haze);
    fog.update(0.1, 0.5, view, 800, 600, wind);
    const first = dump(fog.haze);
    for (let i = 0; i < 5; i++) fog.update(0.1, 0.5, view, 800, 600, wind);
    expect(spy.clears).toBe(1);
    expect(dump(fog.haze)).toBe(first);
    expect(fog.haze.visible).toBe(true);
  });
  it('is drawn again when the screen or the strength changes, as a fresh draw would be', () => {
    const fog = new Fog(ATLAS),
      spy = spyClear(fog.haze);
    fog.update(0.1, 0.5, view, 800, 600, wind);
    fog.update(0.1, 0.5, view, 900, 600, wind);
    fog.update(0.1, 0.7, view, 900, 600, wind);
    expect(spy.clears).toBe(3);
    const fresh = new Fog(ATLAS);
    fresh.update(0.1, 0.7, view, 900, 600, wind);
    expect(dump(fog.haze)).toBe(dump(fresh.haze));
  });
  it('is emptied once when the fog goes, and drawn again when it returns', () => {
    const fog = new Fog(ATLAS),
      spy = spyClear(fog.haze);
    fog.update(0.1, 0.5, view, 800, 600, wind);
    for (let i = 0; i < 3; i++) fog.update(0.1, 0, view, 800, 600, wind);
    expect(spy.clears).toBe(2);
    expect(fog.haze.visible).toBe(false);
    expect(fog.haze.context.instructions.length).toBe(0);
    fog.update(0.1, 0.5, view, 800, 600, wind);
    expect(fog.haze.visible).toBe(true);
    expect(fog.haze.context.instructions.length).toBeGreaterThan(0);
  });
});
