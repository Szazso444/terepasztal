import { describe, expect, it } from 'vitest';
import {
  Container,
  Graphics,
  MeshSimple,
  Rectangle,
  RenderGroup,
  Sprite,
  Texture,
  TextureSource,
  ViewContainer,
  updateRenderGroupTransforms,
  type InstructionSet,
  type Renderer,
} from 'pixi.js';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { Rng } from '../engine/rng';
import { ChunkCull } from './chunkCull';
import { canSignal, unheard } from './cullSignals';

const SOURCE = new TextureSource({ width: 512, height: 512 });
const TEXTURES = [
  [64, 32],
  [40, 90],
  [200, 160],
  [8, 8],
].map(([w, h]) => new Texture({ source: SOURCE, frame: new Rectangle(0, 0, w, h) }));
const SCREEN = { width: 640, height: 360 };

/** A stage, a root the camera moves and two culled layers; `signals` false reads every child. */
function world(signals: boolean) {
  const stage = new Container({ isRenderGroup: true }),
    root = stage.addChild(new Container()),
    layers = [
      root.addChild(new Container({ sortableChildren: true })),
      root.addChild(new Container()),
    ],
    culls = layers.map((l) => new ChunkCull(l));
  if (!signals) for (const c of culls) (c as unknown as { signals: boolean }).signals = false;
  return { stage, root, layers, culls };
}
type World = ReturnType<typeof world>;

function sprite(rng: Rng) {
  const s = new Sprite({ texture: rng.pick(TEXTURES), cullable: true });
  s.position.set(rng.range(-20, 20), rng.range(-20, 20));
  return s;
}

/** A child of one of the kinds a layer holds. */
function thing(rng: Rng): Container {
  const kind = rng.int(0, 11);
  let c: Container;
  if (kind === 0) {
    c = new Graphics().rect(0, 0, 20, 20).fill(0xffffff);
    c.cullable = true;
  } else if (kind === 1) {
    c = new MeshSimple({
      texture: TEXTURES[0],
      vertices: new Float32Array([0, 0, 30, 0, 30, 20]),
      indices: new Uint32Array([0, 1, 2]),
      uvs: new Float32Array(6),
    });
    c.cullable = true;
  } else if (kind <= 4) {
    c = new Container({ cullable: true, isRenderGroup: kind === 4 && rng.chance(0.4) });
    const mid = c.addChild(new Container());
    mid.addChild(sprite(rng));
    c.addChild(sprite(rng));
    // a block of ground: told by its area, not by what it holds
    if (rng.chance(0.4)) c.cullArea = new Rectangle(-30, -30, 90, 90);
  } else if (kind === 5) c = new Container({ cullable: true });
  else c = sprite(rng);
  if (rng.chance(0.04)) c.cullable = false;
  c.position.set(rng.range(-2000, 2000), rng.range(-1200, 1200));
  c.zIndex = rng.int(0, 9);
  return c;
}

/** `c` or something under it. */
function within(rng: Rng, c: Container): Container {
  while (c.children.length && rng.chance(0.6)) c = rng.pick(c.children);
  return c;
}

/** A change to one container: its place, its look, or its picture. */
const LOOKS: ((rng: Rng, c: Container) => void)[] = [
  (rng, c) => c.position.set(rng.range(-2000, 2000), rng.range(-1200, 1200)),
  (rng, c) => c.position.set(c.x + rng.range(-60, 60), c.y),
  (rng, c) => c.scale.set(rng.range(0.5, 3)),
  (rng, c) => (c.rotation = rng.range(-2, 2)),
  (rng, c) => (c.alpha = rng.pick([0, 0.5, 1])),
  (rng, c) => (c.tint = rng.pick([0xffffff, 0x8090ff])),
  (_, c) => (c.visible = !c.visible),
  (rng, c) => {
    if (c instanceof Sprite) c.texture = rng.pick(TEXTURES);
    else if (c instanceof Graphics) c.clear().rect(0, 0, rng.range(5, 300), 20).fill(0xffffff);
    else if (c instanceof MeshSimple) {
      c.vertices = new Float32Array([0, 0, rng.range(10, 300), 0, 30, 20]);
    } else c.position.y += 1;
  },
  (rng, c) => {
    if (c instanceof Sprite) c.anchor.set(rng.range(0, 1), rng.range(0, 1));
    else c.pivot.set(rng.range(-30, 30), 0);
  },
];

/** A change between frames, made alike to both worlds. */
function edit(rng: Rng, w: World) {
  const li = rng.int(0, 1),
    layer = w.layers[li],
    kids = layer.children;
  if (kids.length < 30) {
    layer.addChild(thing(rng));
    return;
  }
  const one = rng.pick(kids),
    op = rng.int(0, 19);
  if (op <= 6) rng.pick(LOOKS)(rng, within(rng, one));
  // the same one twice: a second change before anything has looked
  else if (op === 7) {
    rng.pick(LOOKS)(rng, one);
    rng.pick(LOOKS)(rng, one);
  } else if (op === 8) layer.addChild(thing(rng));
  else if (op === 9) {
    layer.removeChild(one);
    one.culled = false;
    const to = rng.int(0, 2);
    if (to === 0) layer.addChildAt(one, rng.int(0, layer.children.length));
    else if (to === 1) w.layers[1 - li].addChild(one);
  } else if (op === 10) one.destroy({ children: true });
  else if (op === 11) layer.addChildAt(one, rng.int(0, kids.length - 1));
  else if (op === 12) layer.swapChildren(one, rng.pick(kids));
  else if (op === 13) {
    // what a child holds changes
    const inner = within(rng, one);
    if (inner.children.length && rng.chance(0.5)) {
      if (rng.chance(0.5)) inner.removeChildAt(0);
      else if (inner.children.length > 1) inner.swapChildren(inner.children[0], inner.children[1]);
    } else if (inner.allowChildren) {
      const kid = inner.addChild(sprite(rng));
      kid.x = rng.range(-300, 300);
    }
  } else if (op === 14) {
    one.cullable = !one.cullable;
    one.position.y += 1;
  } else if (op === 15) {
    // a child that holds nothing comes to be a render group, and then to hold something
    if (one.allowChildren && !one.renderGroup && rng.chance(0.3)) one.enableRenderGroup();
    else if (one.renderGroup) one.addChild(sprite(rng)).x = rng.range(-300, 300);
  } else if (op === 16) one.zIndex = rng.int(0, 9);
  else if (op === 17) layer.alpha = rng.pick([0.5, 1]);
  else if (op === 18) layer.position.set(rng.range(-30, 30), 0);
  else rng.pick(LOOKS)(rng, one);
}

/** A change made after the cull and before the pass, as a later `onRender` might. */
function lateEdit(rng: Rng, w: World) {
  const kids = rng.pick(w.layers).children;
  if (kids.length) rng.pick(LOOKS)(rng, within(rng, rng.pick(kids)));
}

function pass({ stage }: World) {
  const all = (group: RenderGroup) => {
    group.structureDidChange = true;
    group.renderGroupChildren.forEach(all);
  };
  all(stage.renderGroup!);
  updateRenderGroupTransforms(stage.renderGroup!, true);
}

const cull = (w: World) => w.culls.forEach((c) => c.update(SCREEN.width, SCREEN.height));

interface Filed {
  byChild: Map<
    Container,
    { minX: number; minY: number; maxX: number; maxY: number; deep: boolean; chunk: object | null }
  >;
  chunks: Map<
    number,
    {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      shown: number | null;
      members: Set<unknown>;
    }
  >;
  measured: number;
}

/** All a cull holds about its layer, by the layer's order. */
function state(w: World, i: number) {
  const c = w.culls[i] as unknown as Filed,
    key = new Map<object, number>();
  for (const [k, chunk] of c.chunks) key.set(chunk, k);
  return {
    children: w.layers[i].children.map((child) => {
      const m = c.byChild.get(child)!;
      return [child.culled, m.minX, m.minY, m.maxX, m.maxY, m.deep, m.chunk && key.get(m.chunk)];
    }),
    chunks: [...c.chunks].map(([k, x]) => [
      k,
      x.minX,
      x.minY,
      x.maxX,
      x.maxY,
      x.shown,
      x.members.size,
    ]),
  };
}

type Collects = (set: InstructionSet, renderer: Renderer, layer: null) => void;

/** The draw list of a layer, and what Pixi computed for every object drawn. */
function drawn(w: World, i: number) {
  const list: unknown[] = [];
  const pipes = new Proxy(
    {},
    {
      get: () => ({
        addRenderable: (r: Container & { groupColorAlpha: number }) => {
          const t = r.relativeGroupTransform;
          list.push([t.a, t.b, t.c, t.d, t.tx, t.ty, r.groupColorAlpha]);
        },
        updateRenderable: () => undefined,
        addRenderGroup: () => list.push('group'),
        pushBlendMode: () => undefined,
        popBlendMode: () => undefined,
      }),
    },
  );
  (w.layers[i] as unknown as { collectRenderables: Collects }).collectRenderables(
    {} as InstructionSet,
    { renderPipes: pipes } as unknown as Renderer,
    null,
  );
  return list;
}

function run(seed: number) {
  const mine = world(true),
    all = world(false),
    rngs = [new Rng(seed), new Rng(seed)],
    pick = new Rng(seed + 1000);
  const both = (f: (rng: Rng, w: World) => void) => {
    f(rngs[0], mine);
    f(rngs[1], all);
  };
  both((rng, w) => {
    for (let i = 0; i < 160; i++) w.layers[i % 2].addChild(thing(rng));
  });
  let saved = 0,
    told = 0;
  for (let frame = 0; frame < 160; frame++) {
    // the camera stands still in most frames
    if (pick.chance(0.12))
      both((rng, w) => {
        w.root.position.set(rng.range(-1500, 1500), rng.range(-900, 900));
        w.root.scale.set(rng.pick([0.5, 1, 2]));
      });
    for (const i of [0, 1])
      if (pick.chance(0.04)) both((_, w) => (w.layers[i].visible = !w.layers[i].visible));
    if (pick.chance(0.02)) both((_, w) => (w.root.visible = !w.root.visible));
    else if (pick.chance(0.3)) both((_, w) => (w.root.visible = true));
    // the track layer becomes a render group for the x-ray; here it may stop being one too
    if (pick.chance(0.02))
      both((_, w) =>
        w.layers[1].renderGroup
          ? w.layers[1].disableRenderGroup()
          : w.layers[1].enableRenderGroup(),
      );
    for (let k = pick.int(0, 8); k > 0; k--) both(edit);
    const culling = pick.chance(0.92);
    if (culling) {
      cull(mine);
      cull(all);
      mine.culls.forEach((c) => {
        const inner = c as unknown as { heard: boolean; kids: unknown[] };
        if (inner.heard) told++;
        saved += inner.kids.length - c.measured;
      });
      for (const i of [0, 1]) {
        expect([seed, frame, mine.culls[i].measured]).toEqual([seed, frame, all.culls[i].measured]);
        expect([seed, frame, state(mine, i)]).toEqual([seed, frame, state(all, i)]);
      }
      if (pick.chance(0.25)) for (let k = pick.int(1, 5); k > 0; k--) both(lateEdit);
    }
    pass(mine);
    pass(all);
    // now and then a second pass with no cull before it
    if (pick.chance(0.1)) {
      if (pick.chance(0.5)) for (let k = pick.int(1, 4); k > 0; k--) both(lateEdit);
      pass(mine);
      pass(all);
    }
    for (const i of [0, 1])
      if (mine.layers[i].visible && mine.root.visible && !mine.layers[i].renderGroup)
        expect([seed, frame, drawn(mine, i)]).toEqual([seed, frame, drawn(all, i)]);
  }
  return { saved, told };
}

describe('looking only at the children told of', () => {
  it('culls, files, measures and draws as the scan of all does', () => {
    let saved = 0,
      told = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const r = run(seed);
      saved += r.saved;
      told += r.told;
    }
    // the runs do take the short way, and it is short
    expect(told).toBeGreaterThan(1000);
    expect(saved).toBeGreaterThan(100000);
  }, 60000);

  /** A layer with one sprite on the screen and one far off, standing still. */
  function still() {
    const w = world(true),
      [layer] = w.layers,
      rng = new Rng(1),
      near = layer.addChild(sprite(rng)),
      far = layer.addChild(sprite(rng));
    near.position.set(100, 100);
    far.position.set(5000, 100);
    const frame = () => {
      w.culls[0].update(SCREEN.width, SCREEN.height);
      pass(w);
    };
    frame();
    frame();
    frame();
    return { ...w, layer, near, far, frame, rng };
  }
  const read = (c: Container) => {
    let n = 0;
    const tick = (c as unknown as { _didContainerChangeTick: number })._didContainerChangeTick;
    Object.defineProperty(c, '_didContainerChangeTick', {
      configurable: true,
      get: () => (n++, tick),
    });
    return () => n;
  };

  it('does not read a child that told of nothing', () => {
    const { far, frame } = still(),
      reads = read(far);
    frame();
    frame();
    expect(reads()).toBe(0);
  });

  it('sees the picture of a child never drawn change, again and again', () => {
    const { far, frame } = still();
    far.anchor.set(1, 1);
    for (const texture of [TEXTURES[2], TEXTURES[3], TEXTURES[2]]) {
      far.texture = texture;
      far.position.x = 700;
      frame();
      far.position.x = 5000;
      frame();
    }
    far.position.x = 800;
    frame();
    // the large picture reaches back onto the screen from there
    expect(far.culled).toBe(false);
    far.texture = TEXTURES[3];
    frame();
    expect(far.culled).toBe(true);
  });

  /**
   * The same steps on a world that takes the short way and on its twin that reads every child,
   * `step` by step, both left standing still after the third frame.
   */
  function twins(
    make: (w: World) => Container[],
    ...steps: ((w: World, kids: Container[]) => void)[]
  ) {
    const results = [true, false].map((signals) => {
      const w = world(signals),
        kids = make(w),
        frame = () => {
          cull(w);
          pass(w);
        };
      frame();
      frame();
      frame();
      return steps.map((step) => {
        step(w, kids);
        return state(w, 0);
      });
    });
    expect(results[0]).toEqual(results[1]);
    return results[0];
  }
  const at = (w: World, x: number, y = 100) => {
    const s = w.layers[0].addChild(new Sprite({ texture: TEXTURES[0], cullable: true }));
    s.position.set(x, y);
    return s;
  };
  const step = (w: World) => {
    cull(w);
    pass(w);
  };

  it('looks again at a child changed after the cull that looked at it and before the pass', () => {
    const states = twins(
      (w) => [at(w, 100)],
      (w, [a]) => {
        a.position.x = 120;
        cull(w);
        // no one is told of this one: the child has a change waiting already
        a.position.x = 5000;
        pass(w);
      },
      step,
    );
    expect(states[1].children[0][0]).toBe(true);
  });

  it('files children in the order of the layer, not in the order they were told of', () => {
    // the first leaves a chunk as the second comes to it: in that order the chunk starts afresh
    const states = twins(
      (w) => [at(w, 3000), at(w, 100)],
      (w, [first, second]) => {
        second.position.set(3010, 100);
        first.position.set(100, 100);
        step(w);
      },
    );
    expect(states[0].chunks.length).toBeGreaterThan(0);
  });

  it('keeps looking at an empty child that became a render group and then took a child', () => {
    const states = twins(
      (w) => [w.layers[0].addChild(new Container({ cullable: true, x: 100, y: 100 }))],
      (w, [box]) => {
        box.enableRenderGroup();
        step(w);
      },
      step,
      step,
      (w, [box]) => {
        const kid = box.addChild(new Sprite({ texture: TEXTURES[0] }));
        kid.x = 4000;
        step(w);
      },
      step,
    );
    expect(states.at(-1)!.children[0][0]).toBe(true);
  });

  it('knows a sprite, a graphics and a mesh as told of, and a container with children not', () => {
    expect(canSignal()).toBe(true);
    const rng = new Rng(2);
    for (let i = 0; i < 40; i++) {
      const c = thing(rng);
      expect(unheard(c)).toBe(c.children.length > 0 || !!c.renderGroup);
    }
  });

  it('rests on Pixi writing its counters where it does: a new place fails here', () => {
    const lib = dirname(createRequire(import.meta.url).resolve('pixi.js'));
    const writes: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith('.mjs'))
          for (const line of readFileSync(path, 'utf8').split('\n'))
            if (/_did(Container|View)ChangeTick\s*(\+\+|=[^=])|_didChangeId\s*=/.test(line))
              writes.push(`${path.slice(lib.length + 1).replace(/\\/g, '/')}: ${line.trim()}`);
      }
    };
    walk(lib);
    expect(writes.sort()).toMatchInlineSnapshot(`
      [
        "scene/container/Container.mjs: this._didContainerChangeTick = 0;",
        "scene/container/Container.mjs: this._didContainerChangeTick = value & 4095;",
        "scene/container/Container.mjs: this._didContainerChangeTick++;",
        "scene/container/Container.mjs: this._didViewChangeTick = 0;",
        "scene/container/Container.mjs: this._didViewChangeTick = value >> 12 & 4095;",
        "scene/container/Container.mjs: this._didViewChangeTick++;",
        "scene/container/Container.mjs: this._didViewChangeTick++;",
        "scene/container/container-mixins/childrenHelperMixin.mjs: this._didContainerChangeTick++;",
        "scene/container/container-mixins/childrenHelperMixin.mjs: this._didViewChangeTick++;",
        "scene/view/ViewContainer.mjs: this._didViewChangeTick++;",
      ]
    `);
    const code = (f: unknown) => String(f).replace(/\s+/g, ' ');
    const proto = (c: unknown) => (c as { prototype: Record<string, unknown> }).prototype;
    expect(code(proto(Container)._onUpdate)).toMatchInlineSnapshot(
      `"_onUpdate(point) { if (point) { if (point === this._skew) { this._updateSkew(); } } this._didContainerChangeTick++; if (this.didChange) return; this.didChange = true; if (this.parentRenderGroup) { this.parentRenderGroup.onChildUpdate(this); } }"`,
    );
    expect(code(proto(RenderGroup)?.addChild)).toMatchInlineSnapshot(
      `"addChild(child) { this.structureDidChange = true; child.parentRenderGroup = this; child.updateTick = -1; if (child.parent === this.root) { child.relativeRenderGroupDepth = 1; } else { child.relativeRenderGroupDepth = child.parent.relativeRenderGroupDepth + 1; } child.didChange = true; this.onChildUpdate(child); if (child.renderGroup) { this.addRenderGroupChild(child.renderGroup); return; } if (child._onRender) this.addOnRender(child); const children = child.children; for (let i = 0; i < children.length; i++) { this.addChild(children[i]); } }"`,
    );
    expect(proto(ViewContainer).onViewUpdate).toBeDefined();
  });
});
