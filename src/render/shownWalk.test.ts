import { describe, expect, it } from 'vitest';
import {
  Container,
  Graphics,
  Rectangle,
  RenderLayer,
  Sprite,
  Texture,
  TextureSource,
  updateRenderGroupTransforms,
  type InstructionSet,
  type Renderer,
} from 'pixi.js';
import { Rng } from '../engine/rng';
import { ChunkCull } from './chunkCull';
import { keepOrderIncrementally, markAll } from './incrementalSort';
import { ShownWalk } from './shownWalk';

const SOURCE = new TextureSource({ width: 256, height: 256 });
const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) });

const SCREEN = { width: 640, height: 360 };

type Collects = (set: InstructionSet, renderer: Renderer, layer: null) => void;
const proto = Container.prototype as unknown as {
  collectRenderables: Collects;
  collectRenderablesSimple?: Collects;
};
const walked = (c: Container) => c as unknown as typeof proto;

/** A renderer that only writes down what the collect walk asks of it, in order. */
function recorder() {
  const log: string[] = [];
  const pipes = new Proxy(
    {},
    {
      get: (_, pipe: string) => ({
        addRenderable: (r: Container) => log.push(`${pipe} ${r.label}`),
        updateRenderable: () => undefined,
        addRenderGroup: (g: { root: Container }) => log.push(`group ${g.root.label}`),
        push: (_effect: unknown, c: Container) => log.push(`${pipe} push ${c.label}`),
        pop: (_effect: unknown, c: Container) => log.push(`${pipe} pop ${c.label}`),
        pushBlendMode: () => undefined,
        popBlendMode: () => undefined,
      }),
    },
  );
  return { log, renderer: { renderPipes: pipes } as unknown as Renderer };
}

/** A stage, which the camera moves, and one culled layer on it. */
function world(sortable: boolean) {
  const stage = new Container({ isRenderGroup: true }),
    root = stage.addChild(new Container()),
    layer = root.addChild(new Container({ label: 'layer', sortableChildren: sortable }));
  return { stage, root, layer, cull: new ChunkCull(layer) };
}
type World = ReturnType<typeof world>;

/** What a render does up to the draw list: cull, then Pixi's transform pass. */
function prepare({ stage, cull }: World) {
  cull.update(SCREEN.width, SCREEN.height);
  stage.renderGroup!.structureDidChange = true;
  updateRenderGroupTransforms(stage.renderGroup!);
}

/** The draw list of the layer by the walk installed on it, and by Pixi's own on the same state. */
function both(w: World) {
  prepare(w);
  const layer = walked(w.layer),
    mine = recorder(),
    theirs = recorder();
  layer.collectRenderables({} as InstructionSet, mine.renderer, null);
  const own = layer.collectRenderablesSimple!;
  layer.collectRenderablesSimple = proto.collectRenderablesSimple;
  layer.collectRenderables({} as InstructionSet, theirs.renderer, null);
  layer.collectRenderablesSimple = own;
  return { mine: mine.log, theirs: theirs.log };
}

/** Fail unless the two walks agree; returns the list they made. */
function same(w: World) {
  const { mine, theirs } = both(w);
  expect(mine).toEqual(theirs);
  return mine;
}

let made = 0;

function sprite(x = 0, y = 0) {
  const s = new Sprite({ texture, cullable: true, x, y });
  s.label = `s${made++}`;
  return s;
}

/** A child of one of the kinds the world's layers hold. */
function thing(rng: Rng): Container {
  const kind = rng.int(0, 9);
  let c: Container;
  if (kind === 0) {
    c = new Graphics().rect(0, 0, 20, 20).fill(0xffffff);
    c.cullable = true;
  } else if (kind === 1) {
    // a nested container, as a bogie or a yard stands
    c = new Container({ cullable: true, sortableChildren: rng.chance(0.5) });
    for (let i = rng.int(1, 3); i > 0; i--) {
      const kid = c.addChild(sprite(rng.range(0, 30), rng.range(0, 30)));
      kid.zIndex = rng.int(0, 3);
    }
  } else if (kind === 2) c = new Container({ isRenderGroup: true, cullable: true });
  else c = sprite();
  if (!c.label) c.label = `c${made++}`;
  if (kind === 2) c.addChild(sprite());
  if (rng.chance(0.05)) c.cullable = false;
  place(rng, c);
  return c;
}

function place(rng: Rng, c: Container) {
  c.position.set(rng.range(-2500, 2500), rng.range(-1500, 1500));
}

/** Depths of a few values only, so that ties are the common case. */
const depth = (rng: Rng) => rng.int(-4, 12) / 2;

const EDITS: ((rng: Rng, w: World, kids: Container[], one: Container) => void)[] = [
  (rng, _, __, one) => place(rng, one),
  (rng, _, __, one) => (one.zIndex = depth(rng)),
  (rng, _, __, one) => (one.zIndex = depth(rng)),
  (_, __, ___, one) => (one.visible = !one.visible),
  (_, __, ___, one) => (one.renderable = !one.renderable),
  // culled set by someone else
  (_, __, ___, one) => (one.culled = !one.culled),
  (rng, w) => {
    const c = w.layer.addChild(thing(rng));
    if (rng.chance(0.7)) c.zIndex = depth(rng);
  },
  (rng, w, kids) => w.layer.addChildAt(thing(rng), rng.int(0, kids.length)),
  (_, w, __, one) => w.layer.addChild(one),
  (rng, w, kids, one) => w.layer.addChildAt(one, rng.int(0, kids.length - 1)),
  (rng, w, kids, one) => w.layer.setChildIndex(one, rng.int(0, kids.length - 1)),
  (rng, w, kids, one) => w.layer.swapChildren(one, rng.pick(kids)),
  (_, w, __, one) => w.layer.removeChild(one),
  (_, __, ___, one) => one.destroy(),
  // out and in again between two walks, a little elsewhere
  (rng, w, _, one) => {
    w.layer.removeChild(one);
    w.layer.addChild(thing(rng));
    w.layer.addChild(one);
  },
  // to another layer and back
  (_, w, __, one) => {
    const away = new ChunkCull(new Container()).layer;
    away.addChild(one);
    w.layer.addChild(one);
  },
];

/** The rarer edits, that change much of the layer at once. */
const BULK: ((rng: Rng, w: World) => void)[] = [
  (rng, w) => {
    const n = w.layer.children.length,
      from = rng.int(0, n - 1);
    w.layer.removeChildren(from, Math.min(n, from + rng.int(1, 60)));
  },
  (rng, w) => {
    for (let i = rng.int(10, 60); i > 0; i--)
      w.layer.addChildAt(thing(rng), rng.int(0, w.layer.children.length));
  },
  // `children` reordered by hand
  (rng, w) => {
    const kids = w.layer.children,
      from = rng.int(0, kids.length - 1),
      part = kids.splice(from, rng.int(1, 80)).reverse();
    kids.splice(rng.int(0, kids.length), 0, ...part);
    w.layer.sortDirty = w.layer.sortableChildren;
    markAll(w.layer);
  },
  (rng, w) => {
    for (const c of w.layer.children) if (rng.chance(0.5)) c.zIndex = depth(rng);
  },
];

function run(seed: number, sortable: boolean, kept: boolean) {
  const rng = new Rng(seed),
    w = world(sortable);
  if (kept) keepOrderIncrementally(w.layer);
  for (let i = 0; i < 300; i++) w.layer.addChild(thing(rng)).zIndex = depth(rng);
  let listed = 0,
    skipped = 0;
  for (let frame = 0; frame < 150; frame++) {
    if (rng.chance(0.2)) w.root.position.set(rng.range(-2000, 2500), rng.range(-1200, 1700));
    for (let k = rng.int(0, 25); k > 0; k--) {
      const kids = w.layer.children;
      if (kids.length < 20) w.layer.addChild(thing(rng));
      else rng.pick(EDITS)(rng, w, kids, rng.pick(kids));
    }
    if (rng.chance(0.08) && w.layer.children.length > 100) rng.pick(BULK)(rng, w);
    if (rng.chance(0.1)) w.layer.visible = !w.layer.visible;
    w.layer.visible ||= rng.chance(0.7);
    listed += same(w).length;
    skipped += w.layer.children.filter((c) => c.culled).length;
  }
  // the runs do draw, and do cull
  expect(listed).toBeGreaterThan(1000);
  expect(skipped).toBeGreaterThan(1000);
}

describe('ShownWalk', () => {
  it('lists what Pixi lists, in its order: a layer in the order it was filled', () => {
    for (let seed = 1; seed <= 6; seed++) run(seed, false, false);
  });

  it('lists what Pixi lists, in its order: a layer Pixi sorts by depth, ties and all', () => {
    for (let seed = 11; seed <= 16; seed++) run(seed, true, false);
  });

  it('lists what Pixi lists, in its order: a layer kept in order incrementally', () => {
    for (let seed = 21; seed <= 26; seed++) run(seed, true, true);
  });

  /** A row of sprites, every tenth on the screen. */
  function row(n: number, sortable = true) {
    const w = world(sortable);
    for (let i = 0; i < n; i++) {
      const s = w.layer.addChild(sprite(i % 10 ? 9000 : 100, 100));
      s.zIndex = i;
    }
    return w;
  }

  it('calls only the children that are not culled', () => {
    const w = row(500),
      calls = new Set<Container>();
    for (const child of w.layer.children) {
      const c = walked(child);
      // an own property after the child joined: the walk still takes it for a plain one
      c.collectRenderables = function (this: Container, ...args) {
        calls.add(this);
        proto.collectRenderables.apply(this, args);
      };
    }
    prepare(w);
    walked(w.layer).collectRenderables({} as InstructionSet, recorder().renderer, null);
    expect(calls.size).toBe(50);
  });

  it('looks up only the children that moved, not those that shifted to make room', () => {
    const w = row(2000);
    keepOrderIncrementally(w.layer);
    const movers = w.layer.children.filter((_, i) => i % 20 === 0);
    const rng = new Rng(5);
    // the first walk has no list to compare with
    same(w);
    expect(w.cull.walk!.looked).toBe(2000);
    same(w);
    expect(w.cull.walk!.looked).toBe(0);
    for (let frame = 0; frame < 20; frame++) {
      for (const m of movers) m.zIndex = rng.range(0, 2000);
      same(w);
      // the movers, and here and there a neighbour passed over in finding one
      expect(w.cull.walk!.looked).toBeLessThanOrEqual(1.5 * movers.length);
    }
  });

  it('finds its place again after a long run of children leaves or joins', () => {
    const w = row(1000, false);
    same(w);
    w.layer.removeChildren(100, 400);
    same(w);
    expect(w.cull.walk!.looked).toBeLessThanOrEqual(20);
    for (let i = 0; i < 300; i++) w.layer.addChildAt(sprite(100, 100), 200);
    same(w);
    expect(w.cull.walk!.looked).toBeLessThanOrEqual(320);
  });

  it('searches no more for long runs of new children', () => {
    const w = row(20000, false);
    same(w);
    // from the back, so that the places before stay as they are
    for (let run = 499; run >= 0; run--)
      for (let i = 0; i < 17; i++) w.layer.addChildAt(sprite(100, 100), run * 40);
    same(w);
    const walk = w.cull.walk!;
    expect(walk.looked).toBeLessThanOrEqual(1.1 * 500 * 17);
    // at most LOOK entries each
    expect(walk.compared).toBeLessThanOrEqual(8 * w.layer.children.length);
  });

  it('gives up searching where children moved far back in many long runs', () => {
    const w = row(20000, false);
    same(w);
    const kids = w.layer.children,
      moved: Container[] = [];
    for (let run = 299; run >= 0; run--) moved.push(...kids.splice(run * 60, 17));
    // behind the rest, each run between children that stay
    moved.forEach((c, i) => kids.splice(10000 + Math.floor(i / 17) * 30, 0, c));
    same(w);
    expect(w.cull.walk!.compared).toBeLessThanOrEqual(12 * kids.length);
  });

  it('draws a child that comes back from hiding where it has moved to meanwhile', () => {
    const w = row(40),
      one = w.layer.children[3] as Sprite;
    expect(same(w)).toHaveLength(4);
    one.position.set(120, 120);
    one.visible = false;
    expect(same(w)).toHaveLength(4);
    one.visible = true;
    expect(same(w)).toContain(`sprite ${one.label}`);
    expect(one.relativeGroupTransform.tx).toBe(120);
  });

  it('keeps the masks and effects of the layer and of its children', () => {
    const w = row(60),
      kids = w.layer.children as Sprite[];
    const mask = w.layer.addChild(new Graphics().rect(0, 0, 50, 50).fill(0xffffff));
    kids[0].mask = mask;
    kids[1].mask = mask;
    w.layer.addEffect({ pipe: 'veil', priority: 0 } as never);
    const list = same(w);
    expect(list[0]).toBe('veil push layer');
    expect(list.at(-1)).toBe('veil pop layer');
    expect(list.filter((l) => l.startsWith('stencilMask push'))).toEqual([
      `stencilMask push ${kids[0].label}`,
    ]);
    kids[0].mask = null;
    same(w);
  });

  it('leaves a child that walks in a way of its own to be called, culled or not', () => {
    const w = row(20),
      odd = sprite(9000, 100);
    let calls = 0;
    walked(odd).collectRenderables = () => calls++;
    w.layer.addChild(odd);
    w.layer.addChild(new RenderLayer());
    same(w);
    expect(odd.culled).toBe(true);
    expect(calls).toBe(2);
  });

  it('holds on to nothing that left a layer no longer drawn', () => {
    const w = row(100);
    same(w);
    for (let i = 0; i < 5000; i++) w.layer.addChild(sprite(100, 100)).destroy();
    const held = w.cull.walk as unknown as { slots: Map<unknown, number>; gone: unknown[] };
    expect(held.gone.length).toBeLessThan(2000);
    expect(held.slots.size).toBeLessThan(2000);
    same(w);
    expect(held.gone).toHaveLength(0);
    expect(held.slots.size).toBe(100);
  });

  it('is installed with this Pixi: a change to the walk it stands in for fails here', () => {
    expect(world(true).cull.walk).toBeInstanceOf(ShownWalk);
    const code = (f: unknown) => String(f).replace(/\s+/g, ' ');
    expect(code(proto.collectRenderablesSimple)).toBe(
      'collectRenderablesSimple(instructionSet, renderer, currentLayer) { ' +
        'const children = this.children; const length = children.length; ' +
        'for (let i = 0; i < length; i++) { ' +
        'children[i].collectRenderables(instructionSet, renderer, currentLayer); } }',
    );
    // a culled child is one that call does nothing for
    expect(code(proto.collectRenderables)).toContain(
      'if (this.parentRenderLayer && this.parentRenderLayer !== currentLayer || ' +
        'this.globalDisplayStatus < 7 || !this.includeInBuild) return;',
    );
  });

  it('leaves the walk to Pixi where its members are not as expected', () => {
    const own = new Container();
    walked(own).collectRenderablesSimple = () => undefined;
    expect(ShownWalk.over(own)).toBeNull();

    const saved = proto.collectRenderablesSimple!;
    delete proto.collectRenderablesSimple;
    try {
      const layer = new Container(),
        cull = new ChunkCull(layer);
      expect(cull.walk).toBeNull();
      layer.addChild(sprite(9000, 0));
      cull.update(SCREEN.width, SCREEN.height);
      expect(layer.children[0].culled).toBe(true);
      expect(Object.hasOwn(layer, 'collectRenderablesSimple')).toBe(false);
    } finally {
      proto.collectRenderablesSimple = saved;
    }
  });
});
