import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import { Container, Graphics, Sprite, Texture, type Matrix, type Mesh } from 'pixi.js';
import { CouplingSprites } from './couplingSprites';
import { ENGINE_NIGHT_SHARE, NIGHT_SHARE, CAB_LIGHT, TrainRenderer } from './trainRenderer';
import { layerPortals, type TunnelPortals } from './tunnelPortals';
import { SwingSprite } from './swingSprite';
import { HyperTubes } from './hyperTube';
import { layerSpans, SpanView } from './spanView';
import { layerBores, type BoreView } from './boreView';
import { TUBE_FLOOR_PX } from '../art/tubeArt';
import { spriteFacing } from './spriteFacing';
import { facingOf, residualRotation } from '../sim/body';
import { AtmosphereTint, shareOf } from './atmosphere';
import type { Ground } from './slope';
import { Dir, ELEV_PX, tileToWorld } from '../engine/iso';
import { straightStretch } from '../testing/bores';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import type { LocoDef, WagonDef } from '../data/content';
import type { Train } from '../sim/trains';
import type { VehicleTextures } from '../engine/vehicleTextures';
import { Polyline, poseVehicle, vehicleSpec, type BodyFields, type VehiclePose } from '../sim/body';

/** A diesel on two trucks of its own, whose frames turn its wheels. */
const DIESEL = {
  id: 'dsl',
  type: 'diesel',
  body: 'box',
  paint: 'iron',
  size: 'medium',
  gear: {
    parts: [
      {
        part: 'body',
        from: 0,
        to: 1,
        trucks: [
          [0.2, 0.3],
          [0.7, 0.8],
        ],
      },
    ],
  },
  lengthTiles: 2,
  spriteGear: true,
  truckSprites: { body: [0, 1] },
  truckOffsets: { 'body-t0': 0.25, 'body-t1': 0 },
  wheels: {
    'body-t0': { phases: 4, cycle: 0.1, integrated: true },
    'body-t1': { phases: 4, cycle: 0.1, integrated: true },
  },
  spriteFacings: 192,
} as unknown as LocoDef;

/** A steam engine and tender on fixed axles, the engine's coupled wheels a layer of their own. */
const STEAM = {
  id: 'stm',
  type: 'steam',
  body: 'box',
  paint: 'iron',
  size: 'medium',
  gear: {
    parts: [
      { part: 'tender', from: 0, to: 0.35, rigid: [0.1, 0.25] },
      { part: 'engine', from: 0.4, to: 1, rigid: [0.5, 0.8] },
    ],
  },
  lengthTiles: 2,
  spriteGear: true,
  wheels: { engine: { phases: 4, cycle: 0.1, layer: 'engine-w' } },
  spriteFacings: 192,
} as unknown as LocoDef;

const PLAIN_WAGON = {
  id: 'wgn',
  body: 'flat',
  paint: 'iron',
  size: 'medium',
  carries: 'bulk',
} as unknown as WagonDef;

/** An atlas whose every frame has a texture of its own; it answers `want` as the test says. */
function modelAtlas(has: (key: string) => boolean = (k) => !k.includes('_lit_')) {
  const frames = new Map<string, FrameInfo>(),
    keys = new Map<Texture, string>(),
    state = { ready: true, wanted: [] as string[], sweeps: 0 };
  const atlas = {
    has,
    get(key: string) {
      let fr = frames.get(key);
      if (!fr) {
        fr = { texture: new Texture(), anchorX: 0.5, anchorY: 0.75, w: 64, h: 48 } as FrameInfo;
        frames.set(key, fr);
        keys.set(fr.texture, key);
      }
      return fr;
    },
    want(stem: string) {
      state.wanted.push(stem);
      return state.ready;
    },
    sweep() {
      state.sweeps++;
    },
  };
  return {
    atlas: atlas as unknown as AtlasRegistry,
    keyOf: (s: Container) => keyOf(keys, s),
    state,
  };
}
function keyOf(keys: Map<Texture, string>, s: Container) {
  return keys.get((s as SwingSprite).texture) ?? '';
}

/** Move a pose over the ground, in tiles. */
function shiftPose(p: VehiclePose, dx: number, dy: number) {
  for (const s of p.segments) {
    s.x += dx;
    s.y += dy;
  }
}
/** A train of `defs` nose to tail on a straight rail heading `theta`, the first `locos` engines. */
function trainOf(defs: (BodyFields & { id: string })[], locos: number, theta = 0.3) {
  const cos = Math.cos(theta),
    sin = Math.sin(theta),
    rail = new Polyline([
      { x: -20 * cos, y: -20 * sin },
      { x: 20 * cos, y: 20 * sin },
    ]),
    specs = defs.map((d) => vehicleSpec(d));
  let at = 20;
  const poses: VehiclePose[] = specs.map((spec) => {
    const pose = poseVehicle(rail, at + spec.L / 2, spec);
    at -= spec.L + 0.2;
    return pose;
  });
  return {
    id: 1,
    locos: defs.slice(0, locos).map((def) => ({ def })),
    wagons: defs.slice(locos).map((def) => ({ def, cargo: null, amount: 0 })),
    reversed: false,
    distance: 100,
    vehicleSpecs: specs,
    vehiclePoses: poses,
    prevVehiclePoses: poses,
  } as unknown as Train & { distance: number };
}

/** The undercarriage of the first vehicle: its bogies are the sprites in it. */
const trucksOf = (layer: Container) => layer.children.find((c) => c.sortableChildren)!;

describe('TrainRenderer told where the view is', () => {
  /** A train with its vehicles' centres, whose bodies must not be read unless `posed`. */
  const unposed = () => {
    const train = trainOf([DIESEL], 1) as unknown as Record<string, unknown>;
    train.poses = [{ x: 3, y: 4, heading: 0 }];
    for (const key of ['vehiclePoses', 'prevVehiclePoses'])
      Object.defineProperty(train, key, {
        get: () => {
          throw new Error(`${key} read`);
        },
      });
    return train as unknown as Train;
  };

  it('neither draws nor poses a train out of view, and still asks for its pages', () => {
    const { atlas } = modelAtlas(),
      layer = new Container(),
      wanted: string[] = [],
      seen: unknown[] = [],
      renderer = new TrainRenderer(atlas, layer);
    atlas.want = (stem) => wanted.push(stem!) > 0;
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: (...at: unknown[]) => (seen.push(at), false),
    } as unknown as VehicleTextures;
    renderer.update([unposed()], 1);
    expect(layer.children).toHaveLength(0);
    expect(wanted).toEqual(['rolling/loco_dsl']);
    expect(seen).toEqual([[3, 4, undefined, 'rolling/loco_dsl', false]]);
  });

  it('takes a train with a vehicle in view as it takes any train', () => {
    const { atlas } = modelAtlas(),
      renderer = new TrainRenderer(atlas, new Container());
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: () => true,
    } as unknown as VehicleTextures;
    expect(() => renderer.update([unposed()], 1)).toThrow(/vehiclePoses read/i);
  });
});

describe('a train that leaves the view and comes back', () => {
  function world() {
    const train = trainOf([DIESEL], 1) as Train & { distance: number };
    (train as unknown as Record<string, unknown>).poses = [{ x: 0, y: 0, heading: 0 }];
    const { atlas, keyOf } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer),
      view = { inView: true, asked: [] as boolean[] };
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: (_x: number, _y: number, _v: number, _stem: string, shown: boolean) => {
        view.asked.push(shown);
        return view.inView;
      },
    } as unknown as VehicleTextures;
    const phase = () => /_w(\d)_/.exec(keyOf(trucksOf(layer).children[0]))![1];
    return { train, layer, renderer, view, phase };
  }
  const drawn = (layer: Container) => layer.children.filter((c) => c.renderable).length;

  it('keeps its sprites and its wheels’ turn, only not rendered meanwhile', () => {
    const { train, layer, renderer, view, phase } = world();
    renderer.update([train], 1);
    for (let i = 0; i < 3; i++) {
      train.distance += 0.02;
      renderer.update([train], 1);
    }
    const sprites = [...layer.children],
      turned = phase();
    expect(turned).not.toBe('0');
    view.inView = false;
    renderer.update([train], 1);
    expect(drawn(layer)).toBe(0);
    view.inView = true;
    train.distance += 50;
    renderer.update([train], 1);
    expect(layer.children).toEqual(sprites);
    expect(drawn(layer)).toBe(sprites.length);
    // no rush of turning for the track run meanwhile
    expect(phase()).toBe(turned);
    // a train that is drawn is asked about as such, one out of view is not
    expect(view.asked.slice(-3)).toEqual([true, true, false]);
  });

  it('still counts for the trees while out of view, and not once it is gone', () => {
    const { train, renderer, view } = world();
    view.inView = false;
    renderer.update([train], 1);
    const at = tileToWorld(0, 0);
    expect([...renderer.positions()]).toEqual([{ x: at.x, y: at.y }]);
    renderer.hideAt = () => true;
    expect([...renderer.positions()]).toEqual([]);
    renderer.hideAt = null;
    renderer.update([], 1);
    expect([...renderer.positions()]).toEqual([]);
  });

  it('keeps a pod out of view at its height in the tube, and asks the tube nothing of it', () => {
    const train = trainOf([{ ...DIESEL, class: 'submarine' } as LocoDef], 1),
      layer = new Container(),
      tubes = new HyperTubes(layer),
      ridden: number[] = [],
      view = { inView: true };
    tubes.ride = (_x, _y, _angle, _half, own) => (ridden.push(own), own);
    const renderer = new TrainRenderer(modelAtlas().atlas, layer);
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: () => view.inView,
    } as unknown as VehicleTextures;
    (train as unknown as Record<string, unknown>).poses = [{ x: 0, y: 0, heading: 0 }];
    renderer.update([train], 1);
    const rides = ridden.length;
    expect(rides).toBeGreaterThan(0);
    view.inView = false;
    renderer.update([train], 1);
    expect(ridden).toHaveLength(rides);
    const at = tileToWorld(0, 0);
    expect([...renderer.positions()]).toEqual([{ x: at.x, y: at.y - TUBE_FLOOR_PX }]);
    view.inView = true;
    renderer.update([train], 1);
    expect(ridden.length).toBeGreaterThan(rides);
  });
});

describe('TrainRenderer with a rendered model', () => {
  it('shows its own frames at its own number of headings, trucks and wheels included', () => {
    const train = trainOf([DIESEL], 1),
      { atlas, keyOf } = modelAtlas(),
      layer = new Container();
    new TrainRenderer(atlas, layer).update([train], 1);
    const body = layer.children[0],
      heading = spriteFacing(train.vehiclePoses[0].segments[0].angle, 192);
    expect(body).toBeInstanceOf(SwingSprite);
    expect(keyOf(body)).toBe(`rolling/loco_dsl_body_f${heading}`);
    const trucks = trucksOf(layer).children;
    expect(trucks).toHaveLength(2);
    expect(trucks.every((t) => t instanceof SwingSprite)).toBe(true);
    expect(keyOf(trucks[0])).toMatch(/^rolling\/loco_dsl_body-t\d_w0_f\d+$/);
  });

  it('sets a truck back from its pivot by the measured offset', () => {
    const train = trainOf([DIESEL], 1),
      { atlas } = modelAtlas(),
      layer = new Container();
    new TrainRenderer(atlas, layer).update([train], 1);
    const seg = train.vehiclePoses[0].segments[0],
      b = seg.bogies.find((p) => p.truck === 0)!,
      w = tileToWorld(b.drawX - Math.cos(b.angle) * 0.25, b.drawY - Math.sin(b.angle) * 0.25),
      k = seg.bogies.indexOf(b);
    expect(trucksOf(layer).children[k].x).toBeCloseTo(w.x, 0);
    expect(trucksOf(layer).children[k].y).toBeCloseTo(w.y, 0);
  });

  it('turns frames that hold their wheels with the track run, the other way tail first', () => {
    const train = trainOf([DIESEL], 1),
      { atlas, keyOf } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer),
      phase = () => Number(/_w(\d)_/.exec(keyOf(trucksOf(layer).children[0]))![1]);
    renderer.update([train], 1);
    expect(phase()).toBe(0);
    train.distance += 0.03;
    renderer.update([train], 1);
    expect(phase()).toBe(1);
    train.reversed = true;
    train.distance += 0.03;
    renderer.update([train], 1);
    expect(phase()).toBe(0);
  });

  it('turns its wheels on every frame while it runs, not once a sim tick', () => {
    // The sim moves `distance` once a tick, three frames in a row share it, and the bodies glide
    // between the last tick's poses and this one's by `alpha`. The wheels must glide with them: a
    // tick's turn all in its first frame, and none in the two after, shows as wheels that jerk and
    // (held to a third of a cycle a frame) turn at a third of the true rate.
    const train = trainOf([DIESEL], 1),
      { atlas, keyOf } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer),
      phase = () => Number(/_w(\d)_/.exec(keyOf(trucksOf(layer).children[0]))![1]);
    renderer.update([train], 1);
    const seen: number[] = [];
    for (let tick = 0; tick < 4; tick++) {
      train.distance += 0.09; // 0.3 of a cycle (0.1 tiles) a frame, under the cap
      for (const alpha of [0, 1 / 3, 2 / 3]) {
        renderer.update([train], alpha);
        seen.push(phase());
      }
    }
    const moved = seen.slice(1).filter((p, i) => p !== seen[i]).length;
    expect(moved, seen.join()).toBeGreaterThanOrEqual(seen.length - 3);
  });

  it('turns a cargo overlay to the true heading, not to the nearest of its 48 pictures', () => {
    // The overlay is drawn at 48 headings, 7.5° apart, on a body that is drawn at 192. Left at the
    // nearest picture it steps against the body at every heading change; it is turned the rest of
    // the way, as the generated vehicles are.
    const tub = {
      id: 'tub',
      body: 'hopper',
      paint: 'iron',
      size: 'small',
      carries: 'mineral',
      gauge: 'narrow',
      gear: { parts: [{ part: 'body', from: 0, to: 1, rigid: [0.3, 0.7] }] },
      lengthTiles: 0.5,
      spriteGear: true,
      wheels: { body: { phases: 4, cycle: 0.1, layer: 'body-w' } },
      spriteFacings: 192,
    } as unknown as WagonDef;
    for (const theta of [0.3, 0.9, 2.2, 4.0]) {
      const train = trainOf([tub], 0, theta);
      (train.wagons[0] as { cargo: string | null; amount: number }).cargo = 'stone';
      (train.wagons[0] as { amount: number }).amount = 5;
      const { atlas, keyOf } = modelAtlas(),
        layer = new Container();
      new TrainRenderer(atlas, layer).update([train], 1);
      const load = layer.children.find((c) => keyOf(c).startsWith('rolling/load_'))!;
      expect(load, `theta ${theta}`).toBeDefined();
      const angle = train.vehiclePoses[0].segments[0].angle,
        want = residualRotation(angle, facingOf(angle));
      // on level ground the placement is the picture turned by it and nothing else
      expect(load.rotation, `theta ${theta}`).toBeCloseTo(want, 6);
      expect(Math.abs(want)).toBeGreaterThan(0.01);
    }
  });

  it('draws a wheel layer of its own right over the body, hidden where it has no frame', () => {
    const train = trainOf([STEAM], 1),
      seen = { blank: false },
      { atlas, keyOf } = modelAtlas(
        (k) => !k.includes('_lit_') && !(seen.blank && k.includes('-w')),
      ),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer);
    renderer.update([train], 1);
    const sprites = layer.children.filter((c) => c instanceof SwingSprite),
      wheels = sprites.find((c) => keyOf(c).includes('_engine-w_w0_f'))!,
      engine = sprites.find((c) => keyOf(c).includes('_engine_f'))!;
    expect(wheels.visible).toBe(true);
    expect(wheels.zIndex).toBeCloseTo(engine.zIndex + 0.005, 9);
    seen.blank = true;
    renderer.update([train], 1);
    expect(wheels.visible).toBe(false);
  });

  it('pitches as a solid body on a grade: its picture bends, and it stays on the rail', () => {
    const train = trainOf([DIESEL], 1, 0),
      { atlas } = modelAtlas(),
      shown = (ground?: (x: number) => Ground) => {
        const layer = new Container();
        new TrainRenderer(atlas, layer, ground).update([train], 1);
        return layer.children[0] as SwingSprite;
      };
    const level = shown(),
      climbing = shown((x) => ({ dz: -8 * x, sgx: -8, sgy: 0 }));
    // the picture is not sheared or squashed as a whole
    climbing.updateLocalTransform();
    const m: Matrix = climbing.localTransform;
    expect([m.a, m.b, m.c, m.d]).toEqual([1, 0, 0, 1]);
    // level it is the picture as it is; climbing, points of it move by where they are on the body
    expect(level.geometry.positions.length).toBe(8);
    expect(climbing.geometry.positions.length).toBeGreaterThan(8);
    expect(climbing.y - level.y).toBeCloseTo(-8 * train.vehiclePoses[0]!.x, 0);
  });

  it('is drawn once its pages are in, and only its pages are asked for', () => {
    const train = trainOf([STEAM, PLAIN_WAGON], 1),
      { atlas, state } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer);
    state.ready = false;
    renderer.update([train], 1);
    expect(layer.children).toHaveLength(0);
    expect(state.wanted).toEqual(['rolling/loco_stm']);
    expect(state.sweeps).toBe(1);
    state.ready = true;
    renderer.update([train], 1);
    expect(layer.children.length).toBeGreaterThan(0);
    // once the train is gone the sweep still runs: that is what gives the pages back
    renderer.update([], 1);
    expect(state.sweeps).toBe(3);
  });

  it('couples two models, and neither a model to a plain wagon nor two plain wagons', () => {
    const links = (defs: (BodyFields & { id: string })[]) => {
      const { atlas } = modelAtlas(),
        layer = new Container();
      new TrainRenderer(atlas, layer).update([trainOf(defs, 1)], 1);
      return layer.children.filter((c) => c instanceof CouplingSprites).length;
    };
    const model = { ...DIESEL, id: 'two' };
    expect(links([DIESEL, model])).toBe(1);
    // an engine and its tender are coupled too
    expect(links([STEAM])).toBe(1);
    expect(links([DIESEL, PLAIN_WAGON])).toBe(0);
    expect(links([DIESEL, PLAIN_WAGON, PLAIN_WAGON])).toBe(0);
  });

  it('leaves the plain wagon behind it drawn as a plain sprite', () => {
    const train = trainOf([DIESEL, PLAIN_WAGON], 1),
      { atlas, keyOf } = modelAtlas(),
      layer = new Container();
    new TrainRenderer(atlas, layer).update([train], 1);
    // its body comes first, then the sprite of its load
    const plain = layer.children.filter((c) => c instanceof Sprite);
    expect(plain).toHaveLength(2);
    // this atlas has every frame, so the wagon's own model name wins over its single sprite
    expect(keyOf(plain[0])).toMatch(/^rolling\/wagon_wgn_(body_)?f\d+$/);
  });

  it('moves a generated car by what a painted car on the same rail moves, frame by frame', () => {
    // A generated vehicle (no model) used to be placed on whole pixels and a painted one in sixths
    // of a pixel: on a rail the painted cars glided and the generated ones stepped, and on a
    // diagonal their x and y stepped at different frames. One frame's move must be the same for
    // both, to what sixths allow (each coordinate is snapped by at most 1/12 px).
    const tub = {
      id: 'tub',
      body: 'hopper',
      paint: 'iron',
      size: 'small',
      gear: { parts: [{ part: 'body', from: 0, to: 1, rigid: [0.3, 0.7] }] },
      lengthTiles: 0.5,
      spriteGear: true,
      spriteFacings: 192,
    } as unknown as WagonDef;
    const TOL = 1 / 3 + 1e-9;
    for (const theta of [0, 0.3, Math.PI / 4, 1.2, Math.PI / 2, 2.6, 4.1]) {
      const train = trainOf([tub, PLAIN_WAGON], 0, theta),
        { atlas } = modelAtlas(),
        layer = new Container(),
        renderer = new TrainRenderer(atlas, layer),
        painted = () => layer.children.find((c) => c instanceof SwingSprite)!,
        generated = () => layer.children.find((c) => c instanceof Sprite)!;
      renderer.update([train], 1);
      let at = [painted().x, painted().y, generated().x, generated().y];
      let worst = 0;
      for (let k = 0; k < 60; k++) {
        // 0.011 tiles a frame along the rail
        for (const p of train.vehiclePoses)
          shiftPose(p, Math.cos(theta) * 0.011, Math.sin(theta) * 0.011);
        train.prevVehiclePoses = train.vehiclePoses;
        renderer.update([train], 1);
        const now = [painted().x, painted().y, generated().x, generated().y];
        worst = Math.max(
          worst,
          Math.abs(now[0] - at[0] - (now[2] - at[2])),
          Math.abs(now[1] - at[1] - (now[3] - at[3])),
        );
        at = now;
      }
      expect(worst, `heading ${theta}`).toBeLessThanOrEqual(TOL);
    }
  });

  it('darkens the wagons with the houses, more than the black engine ahead of them', () => {
    const night = 0x5b6bad,
      layer = new Container(),
      atmosphere = new AtmosphereTint(layer),
      renderer = new TrainRenderer(modelAtlas().atlas, layer);
    atmosphere.apply(night);
    renderer.update([trainOf([PLAIN_WAGON], 0)], 1);
    const tints = layer.children.filter((c) => c instanceof Sprite).map((c) => c.tint);
    expect(tints).toContain(shareOf(night, NIGHT_SHARE));
    expect(tints).not.toContain(shareOf(night, ENGINE_NIGHT_SHARE));
    expect(NIGHT_SHARE).toBeGreaterThan(ENGINE_NIGHT_SHARE);
  });

  it('shows its body and wheels under the night colour, once, and its windows at their own', () => {
    const night = 0x5b6bad,
      train = trainOf([STEAM], 1),
      lit = modelAtlas(() => true),
      layer = new Container(),
      atmosphere = new AtmosphereTint(layer),
      renderer = new TrainRenderer(lit.atlas, layer);
    atmosphere.apply(night);
    renderer.setWindowNight(1);
    renderer.update([train], 1);
    atmosphere.apply(night);
    renderer.update([train], 1);
    // the sweep has looked at every object and found nothing to multiply again
    for (let k = 0; k < 3; k++) atmosphere.apply(night);
    const sprites = layer.children.filter((c) => c instanceof SwingSprite),
      lights = sprites.filter((c) => c.label === 'emissive'),
      solid = sprites.filter((c) => c.label !== 'emissive');
    expect(solid.length).toBeGreaterThanOrEqual(3);
    // an engine takes only its share of the night, all of it alike
    for (const s of solid) expect(s.tint).toBe(shareOf(night, ENGINE_NIGHT_SHARE));
    expect(lights).toHaveLength(2);
    for (const l of lights) {
      expect(lit.keyOf(l)).toContain('_lit_f');
      // the night leaves them alone: a cab is dimmer than a coach, at any hour
      expect(l.tint).toBe(lit.keyOf(l)?.startsWith('rolling/loco_') ? CAB_LIGHT : 0xffffff);
      expect(l.alpha).toBeCloseTo(0.9, 6);
      expect(l.blendMode).toBe('add');
    }
  });

  it('near a portal its window lights take the mask of the body they light', () => {
    const mask = new Graphics(),
      train = trainOf([STEAM], 1),
      lit = modelAtlas(() => true),
      layer = new Container();
    layerPortals.set(layer, {
      dress: (s: Container) => {
        s.mask = mask;
      },
    } as unknown as TunnelPortals);
    const renderer = new TrainRenderer(lit.atlas, layer);
    renderer.update([train], 1);
    const lights = layer.children.filter((c) => c.label === 'emissive');
    expect(lights.length).toBeGreaterThan(0);
    for (const l of lights) expect(l.mask).toBe(mask);
  });

  /** The depths a coupling and the bodies it joins are drawn at, on a rail heading `theta`. */
  function couplingDepths(defs: (BodyFields & { id: string })[], theta: number) {
    const { atlas } = modelAtlas(),
      layer = new Container();
    new TrainRenderer(atlas, layer).update([trainOf(defs, 1, theta)], 1);
    const link = layer.children.find((c) => c instanceof CouplingSprites)!,
      bodies = layer.children.filter((c) => c instanceof SwingSprite).map((c) => c.zIndex);
    return { link: link.zIndex, far: Math.min(...bodies), near: Math.max(...bodies) };
  }
  /** Down and up the screen, across it both ways (x + y stands still), and between. */
  const HEADINGS = [0, 0.3, Math.PI / 2, 2.2, Math.PI, 4.0, -Math.PI / 4, (3 * Math.PI) / 4];
  const ACROSS = [-Math.PI / 4, (3 * Math.PI) / 4];

  it('draws the drawbar of an engine and its tender under both of them', () => {
    for (const theta of HEADINGS) {
      const d = couplingDepths([STEAM], theta);
      expect(d.link, `heading ${theta}`).toBeLessThan(d.far);
    }
  });

  it('draws the coupling across a gap between cars over the farther one only, never both', () => {
    for (const theta of HEADINGS) {
      const d = couplingDepths([DIESEL, { ...DIESEL, id: 'two' }], theta);
      // side by side across the screen neither body is farther: under both
      if (ACROSS.includes(theta)) expect(d.link, `heading ${theta}`).toBeLessThan(d.far);
      else {
        expect(d.link, `heading ${theta}`).toBeGreaterThan(d.far);
        expect(d.link, `heading ${theta}`).toBeLessThan(d.near);
      }
    }
  });

  it('a coupling takes its depth from a portal last, as a body and a truck do', () => {
    const { atlas } = modelAtlas(),
      layer = new Container();
    layerPortals.set(layer, {
      dress: (s: Container) => {
        s.zIndex = 7777;
      },
    } as unknown as TunnelPortals);
    new TrainRenderer(atlas, layer).update([trainOf([DIESEL, { ...DIESEL, id: 'two' }], 1)], 1);
    const links = layer.children.filter((c) => c instanceof CouplingSprites);
    expect(links).toHaveLength(1);
    expect(links[0].zIndex).toBe(7777);
  });

  it("keeps a coupling's look while its train stands or runs straight on", () => {
    const { atlas } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer),
      defs = [DIESEL, { ...DIESEL, id: 'two' }],
      train = trainOf(defs, 1);
    renderer.update([train], 1);
    const link = layer.children.find((c) => c instanceof CouplingSprites) as CouplingSprites;
    const kids = [...link.children],
      look = () =>
        link.children.map((c) => [c.x, c.y, c.rotation, c.scale.x, c.scale.y].map((v) => v));
    const drawn = look();
    expect(drawn.length).toBe(1);
    // standing still, frame after frame: the same sprites in the same places
    renderer.update([train], 1);
    renderer.update([train], 0.5);
    expect(link.children).toEqual(kids);
    expect(look()).toEqual(drawn);
    expect(link.visible).toBe(true);
    // the same train further on along straight track: the same look, at the new place
    const from = { x: link.x, y: link.y },
      step = tileToWorld(0.5, 0);
    const on = trainOf(defs, 1);
    for (const p of on.vehiclePoses) shiftPose(p, 0.5, 0);
    renderer.update([on], 1);
    expect(link.children).toEqual(kids);
    look().forEach((row, i) => row.forEach((v, j) => expect(v).toBeCloseTo(drawn[i][j], 6)));
    expect(link.x - from.x).toBeCloseTo(step.x, 6);
    expect(link.y - from.y).toBeCloseTo(step.y, 6);
  });

  it('places a coupling again when its shape changes, as a fresh renderer would', () => {
    const { atlas } = modelAtlas(),
      defs = [DIESEL, { ...DIESEL, id: 'two' }],
      linkOf = (layer: Container) =>
        layer.children.find((c) => c instanceof CouplingSprites) as CouplingSprites,
      look = (g: CouplingSprites) => [
        g.x,
        g.y,
        ...g.children.flatMap((c) => [c.x, c.y, c.rotation, c.scale.x, c.scale.y]),
      ];
    const layer = new Container(),
      renderer = new TrainRenderer(atlas, layer);
    renderer.update([trainOf(defs, 1)], 1);
    const before = look(linkOf(layer));
    // the second vehicle swings aside, as on a curve
    const turned = trainOf(defs, 1);
    shiftPose(turned.vehiclePoses[1], 0, 0.1);
    renderer.update([turned], 1);
    const after = look(linkOf(layer));
    expect(after.slice(2)).not.toEqual(before.slice(2));
    const fresh = new Container();
    new TrainRenderer(atlas, fresh).update([turned], 1);
    look(linkOf(fresh)).forEach((v, i) => expect(after[i]).toBeCloseTo(v, 6));
  });

  it('gives back everything it made when the train goes', () => {
    const train = trainOf([STEAM], 1),
      { atlas } = modelAtlas(() => true),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer);
    renderer.update([train], 1);
    expect(layer.children.length).toBeGreaterThan(0);
    renderer.remove(train.id);
    expect(layer.children).toHaveLength(0);
  });

  it('rebuilds when a model takes over the place of a plain vehicle of the same shape', () => {
    const def = { ...DIESEL, spriteGear: false },
      train = trainOf([def], 1),
      { atlas } = modelAtlas(),
      layer = new Container(),
      renderer = new TrainRenderer(atlas, layer);
    renderer.update([train], 1);
    expect(layer.children[0]).toBeInstanceOf(Sprite);
    train.locos[0] = { ...train.locos[0], def: DIESEL };
    Object.assign(train, { vehicleSpecs: [vehicleSpec(DIESEL)] });
    renderer.update([train], 1);
    expect(layer.children[0]).toBeInstanceOf(SwingSprite);
  });
  describe('a vehicle standing off the track', () => {
    // three diesels nose to tail on a rail along +x; the track covers only the tiles from `from` on
    const setup = (trackFrom: number | null) => {
      const train = trainOf([DIESEL, DIESEL, DIESEL], 3, 0),
        { atlas } = modelAtlas(),
        layer = new Container(),
        renderer = new TrainRenderer(atlas, layer);
      if (trackFrom !== null) renderer.trackAt = (x) => x >= trackFrom;
      renderer.update([train], 1);
      const bodies = layer.children.filter((c) => c instanceof SwingSprite),
        cx = train.vehiclePoses.map((p) => Math.round(p.x));
      return { layer, bodies, cx };
    };

    it('hides every sprite of a vehicle whose centre tile has no track, and shows the rest', () => {
      const { cx } = setup(null),
        cut = cx[1];
      expect(cx[0]).toBeGreaterThan(cut);
      expect(cx[2]).toBeLessThan(cut);
      const { layer, bodies } = setup(cut);
      expect(bodies).toHaveLength(3);
      expect(bodies.map((b) => b.visible)).toEqual([true, true, false]);
      // its trucks are not drawn either; the vehicles on track keep theirs
      const trucks = layer.children.filter((c) => c.sortableChildren);
      expect(trucks).toHaveLength(3);
      expect(trucks.map((u) => u.children.some((t) => t.visible))).toEqual([true, true, false]);
    });

    it('draws everything where nothing says which tiles have track', () => {
      const { bodies } = setup(null);
      expect(bodies.every((b) => b.visible)).toBe(true);
    });

    it('shows a vehicle again as soon as its centre is on track', () => {
      const train = trainOf([DIESEL], 1, 0),
        { atlas } = modelAtlas(),
        layer = new Container(),
        renderer = new TrainRenderer(atlas, layer),
        x = Math.round(train.vehiclePoses[0].x);
      renderer.trackAt = (tx) => tx > x;
      renderer.update([train], 1);
      expect(layer.children[0].visible).toBe(false);
      renderer.trackAt = (tx) => tx >= x;
      renderer.update([train], 1);
      expect(layer.children[0].visible).toBe(true);
    });
  });
});

describe('where a train out of view stands among the trees', () => {
  /** A layer with a bridge (levels 1 and up) and a bore (below the ground), as the views give them. */
  function stretches() {
    const layer = new Container();
    const lift = (level: number) => ({ dz: -30 * level, sgx: 0, sgy: 0 });
    let on = 0,
      under = false;
    layerSpans.set(layer, {
      begin: () => {},
      end: () => {},
      enter: (_x: number, _y: number, level: number) => (on = Math.max(0, level)),
      leave: () => (on = 0),
      ground: () => (on ? lift(on) : null),
      get riding() {
        return on > 0;
      },
      ride: () => null,
      under: () => true,
    } as unknown as SpanView);
    layerBores.set(layer, {
      begin: () => {},
      end: () => {},
      enter: (_x: number, _y: number, level: number) => (under = level < 0),
      leave: () => (under = false),
      ground: () => (under ? lift(-1) : null),
      get within() {
        return under;
      },
      on: () => undefined,
      dress: (s: Sprite) => {
        if (under) s.visible = false;
      },
    } as unknown as BoreView);
    return layer;
  }

  /** The same one-car train drawn, then left out of view: what it yields either way. */
  function both({ level = 0, pod = false, maglev = false, noGroundTrack = false }) {
    const def = { ...DIESEL, ...(pod && { class: 'submarine' }) } as LocoDef;
    const train = trainOf([def], 1, 0) as unknown as Train;
    const seg = train.vehiclePoses[0].segments[0];
    Object.assign(train, {
      poses: [{ x: seg.x, y: seg.y, heading: 0 }],
      levelAt: () => level,
      locoDef: maglev ? { gauge: 'maglev' } : undefined,
    });
    const view = { inView: true };
    const renderer: TrainRenderer = new TrainRenderer(
      modelAtlas().atlas,
      stretches(),
      (_x, _y, axis) => ({ dz: renderer.onGuideway && axis ? -17 : -4, sgx: 0, sgy: 0 }),
    );
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: () => view.inView,
    } as unknown as VehicleTextures;
    if (noGroundTrack) renderer.trackAt = () => false;
    const stand = () => [...renderer.positions()].map(({ x, y }) => [x, y]);
    renderer.update([train], 1);
    const drawn = stand();
    view.inView = false;
    renderer.update([train], 1);
    return { drawn, off: stand(), guideway: renderer.onGuideway, ground: seg };
  }

  it.each([
    ['on the ground', {}, -4],
    ['on a bridge', { level: 1 }, -30],
    [
      'on a bridge over a bridge, its column without ground track',
      { level: 2, noGroundTrack: true },
      -60,
    ],
    ['on a guideway', { maglev: true }, -17],
    ['in a tube', { pod: true }, -4 - TUBE_FLOOR_PX],
  ] as const)('is where it is drawn %s', (_, how, dz) => {
    const { drawn, off, ground } = both(how);
    expect(drawn).toHaveLength(1);
    expect(off).toHaveLength(1);
    expect(off[0][0]).toBeCloseTo(drawn[0][0], 6);
    expect(off[0][1]).toBeCloseTo(drawn[0][1], 6);
    expect(off[0][1]).toBeCloseTo(tileToWorld(ground.x, ground.y).y + dz, 0);
  });

  it.each([
    ['in a bore', { level: -1 }],
    ['off the track on the ground', { noGroundTrack: true }],
  ] as const)('is nowhere %s, drawn or not', (_, how) => {
    const { drawn, off } = both(how);
    expect([drawn, off]).toEqual([[], []]);
  });
});

describe('a bridge under a train that was out of view', () => {
  /** A canvas that draws nothing and writes down what was asked of it. */
  let asked: string[] = [];
  beforeAll(() => {
    const note = (name: PropertyKey, args: unknown[]) =>
      asked.push(`${String(name)} ${args.filter((a) => typeof a === 'number').join()}`);
    const inner: unknown = new Proxy(() => undefined, {
      get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : inner),
      set: () => true,
      apply: () => inner,
    });
    const context = new Proxy(
      {},
      {
        get:
          (_, k) =>
          (...args: unknown[]) => (note(k, args), inner),
        set: () => true,
      },
    );
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => context }),
    });
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal('DOMMatrix', class {});
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const ROW = 40;
  /** A long viaduct stood in a layer of its own, and what it draws there. */
  function viaduct() {
    // every picture is what was asked of its canvas
    const painted = new Map<Texture, string>();
    vi.spyOn(Texture, 'from').mockImplementation(() => {
      const texture = new Texture();
      painted.set(texture, asked.splice(0).join(';'));
      return texture;
    });
    const layer = new Container(),
      stone = {} as CanvasImageSource,
      spans = new SpanView({
        objects: layer,
        shade: new Container(),
        levelAt: () => 0,
        levelPx: () => ELEV_PX,
        water: () => false,
        under: () => 'open',
        lines: () => [],
        tint: () => 0xffffff,
        stone: () => ({ top: stone, wall: stone, trim: stone }),
        track: () => null,
      }),
      bore = straightStretch(0, 0, Dir.E, { cls: 'main', rise: 4, tier: 1, high: 16 });
    for (const p of bore.path) {
      p[0] += 28;
      p[1] += ROW;
    }
    asked = [];
    spans.sync([bore]);
    const list = () =>
      layer.children
        .filter((c) => painted.has((c as Mesh).texture))
        .map((c) => [c.x, c.y, c.zIndex, c.visible, painted.get((c as Mesh).texture)])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return { layer, spans, painted, list };
  }

  /** What a long viaduct draws, after a train has run along it from tile 34 to tile 45. */
  function drawnList(away: boolean) {
    const { layer, list } = viaduct();
    const train = trainOf([DIESEL], 1, 0) as unknown as Train,
      view = { inView: true },
      renderer = new TrainRenderer(modelAtlas().atlas, layer);
    renderer.textures = {
      begin: () => {},
      end: () => {},
      usable: () => true,
      see: () => view.inView,
    } as unknown as VehicleTextures;
    Object.assign(train, { levelAt: () => 1 });
    const bodies = train.vehiclePoses;
    let at = 0;
    const move = (x: number) => {
      for (const p of bodies) {
        shiftPose(p, x - at, at ? 0 : ROW);
        for (const s of p.segments)
          for (const b of s.bogies) Object.assign(b, { drawX: b.drawX + x - at });
      }
      at = x;
      Object.assign(train, { poses: [{ x, y: ROW, heading: 0 }] });
      renderer.update([train], 1);
    };
    view.inView = !away;
    for (let x = 34; x <= 45; x++) move(x);
    view.inView = true;
    move(45);
    return list();
  }

  it('is left as before the first train after a hundred have crossed', () => {
    const { layer, spans, painted, list } = viaduct(),
      before = { children: layer.children.length, list: list() };
    const cross = () => {
      for (let x = 30; x <= 56; x++) {
        spans.begin();
        spans.enter(x, ROW, 1);
        spans.ride(x, ROW, 1, 0);
        spans.leave();
        spans.end();
      }
      // gone: the pieces it was on are joined again
      spans.begin();
      spans.end();
    };
    cross();
    const pictures = painted.size;
    for (let i = 1; i < 100; i++) cross();
    expect(layer.children.length).toBe(before.children);
    expect(list()).toEqual(before.list);
    // the pictures of the pieces taken apart are kept for the next, not painted anew
    expect(painted.size).toBe(pictures);
  });

  it('is drawn as under a train that was never out of view', () => {
    const never = drawnList(false),
      back = drawnList(true);
    expect(never.length).toBeGreaterThan(10);
    expect(back).toEqual(never);
  });
});
