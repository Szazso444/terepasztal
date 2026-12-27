import { describe, expect, it } from 'vitest';
import {
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
  TextureSource,
  updateRenderGroupTransforms,
  updateTransformAndChildren,
  type RenderGroup,
} from 'pixi.js';
import { Rng } from '../engine/rng';
import { ChunkCull } from './chunkCull';
import { canSkipPass, probe, type Passed } from './passSkip';

const SOURCE = new TextureSource({ width: 256, height: 256 });
const texture = new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) });
const SCREEN = { width: 640, height: 360 };

/** A stage, a root the camera moves, and two layers; `culled` with a ChunkCull on each. */
function world(culled: boolean) {
  const stage = new Container({ isRenderGroup: true }),
    root = stage.addChild(new Container()),
    layers = [
      root.addChild(new Container({ sortableChildren: true })),
      root.addChild(new Container()),
    ];
  return { stage, root, layers, culls: culled ? layers.map((l) => new ChunkCull(l)) : [] };
}
type World = ReturnType<typeof world>;

/** Pixi's transform pass over the stage and every render group under it. */
function pass({ stage }: World) {
  const all = (group: RenderGroup) => {
    // nothing is built here: the pass must not look for an instruction set
    group.structureDidChange = true;
    group.renderGroupChildren.forEach(all);
  };
  all(stage.renderGroup!);
  updateRenderGroupTransforms(stage.renderGroup!, true);
}

const cull = (w: World) => w.culls.forEach((c) => c.update(SCREEN.width, SCREEN.height));

function sprite(x = 0, y = 0) {
  return new Sprite({ texture, cullable: true, x, y });
}

/** A child of one of the kinds a layer holds, some with containers two deep. */
function thing(rng: Rng): Container {
  const kind = rng.int(0, 9);
  let c: Container;
  if (kind === 0) {
    c = new Graphics().rect(0, 0, 20, 20).fill(0xffffff);
    c.cullable = true;
  } else if (kind <= 3) {
    c = new Container({ cullable: true, isRenderGroup: kind === 3 });
    const mid = c.addChild(new Container());
    mid.addChild(sprite(rng.range(0, 20), rng.range(0, 20)));
    c.addChild(sprite(rng.range(0, 20), 0));
    if (rng.chance(0.3)) c.cullArea = new Rectangle(-30, -30, 90, 90);
  } else c = sprite();
  if (rng.chance(0.05)) c.cullable = false;
  c.position.set(rng.range(-1500, 1500), rng.range(-900, 900));
  c.zIndex = rng.int(0, 9);
  return c;
}

/** `c` or something under it. */
function within(rng: Rng, c: Container): Container {
  while (c.children.length && rng.chance(0.6)) c = rng.pick(c.children);
  return c;
}

/** A change to how a container looks or stands, made to any of them. */
const LOOKS: ((rng: Rng, c: Container) => void)[] = [
  (rng, c) => c.position.set(rng.range(-1500, 1500), rng.range(-900, 900)),
  (rng, c) => c.position.set(c.x + rng.range(-30, 30), c.y),
  (rng, c) => c.scale.set(rng.range(0.5, 2)),
  (rng, c) => (c.rotation = rng.range(-2, 2)),
  (rng, c) => (c.alpha = rng.pick([0, 0.25, 0.5, 1])),
  (rng, c) => (c.tint = rng.pick([0xffffff, 0x8090ff, 0x404040])),
  (rng, c) => (c.blendMode = rng.pick(['inherit', 'normal', 'add', 'multiply'] as const)),
  (_, c) => (c.visible = !c.visible),
  (_, c) => (c.renderable = !c.renderable),
];

/** A change between frames, made alike to both worlds: each draws the same numbers. */
function edit(rng: Rng, w: World) {
  const li = rng.int(0, 1),
    layer = w.layers[li],
    kids = layer.children;
  if (kids.length < 20) {
    layer.addChild(thing(rng));
    return;
  }
  const one = rng.pick(kids),
    op = rng.int(0, 16);
  if (op <= 5) rng.pick(LOOKS)(rng, within(rng, one));
  else if (op === 6) layer.addChild(thing(rng));
  else if (op === 7) {
    layer.removeChild(one);
    // what ChunkCull does for one that leaves it
    one.culled = false;
    const to = rng.int(0, 3);
    if (to < 2) layer.addChildAt(one, rng.int(0, layer.children.length));
    else if (to === 2) w.layers[1 - li].addChild(one);
    else if (one.children.length === 0) w.root.addChild(one);
  } else if (op === 8) one.destroy({ children: true });
  else if (op === 9) layer.addChildAt(one, rng.int(0, kids.length - 1));
  else if (op === 10) one.zIndex = rng.int(0, 9);
  else if (op === 11) one.visible = true;
  else if (op === 12) {
    const inner = within(rng, one);
    if (inner.children.length && rng.chance(0.5)) inner.removeChildAt(0);
    else if (inner !== one) inner.parent!.addChild(sprite(rng.range(0, 40), rng.range(0, 40)));
  } else if (op === 13) one.cullable = !one.cullable;
  // the layer, or all
  else if (op === 14) rng.pick(LOOKS.slice(4, 8))(rng, layer);
  else if (op === 15) rng.pick(LOOKS.slice(4, 8))(rng, w.root);
  else layer.position.set(rng.range(-40, 40), rng.range(-40, 40));
}

/**
 * `culled` set by something other than the cull, on a layer it looks at (a hidden one it does not),
 * just before it runs: what `ChunkCull` can answer for.
 */
function meddle(rng: Rng, w: World) {
  const layer = rng.pick(w.layers);
  if (!layer.visible || !w.root.visible || !layer.children.length) return;
  const one = rng.pick(layer.children);
  one.culled = !one.culled;
}

/** A change made after the cull and before the pass, as a later `onRender` might. */
function lateEdit(rng: Rng, w: World) {
  const kids = rng.pick(w.layers).children;
  if (rng.chance(0.15)) w.root.position.set(rng.range(-900, 900), rng.range(-500, 500));
  else if (kids.length) rng.pick(LOOKS.slice(0, 7))(rng, within(rng, rng.pick(kids)));
}

/** Fail unless every object shown in either world is computed the same in both, to the bit. */
function sameShown(mine: Container, plain: Container, path: string): number {
  const a = mine as Container & { globalDisplayStatus: number },
    b = plain as typeof a;
  let shown = 0;
  if (a.globalDisplayStatus === 7 || b.globalDisplayStatus === 7) {
    const of = (c: typeof a) => {
      const t = c.relativeGroupTransform;
      return [t.a, t.b, t.c, t.d, t.tx, t.ty, c.groupColorAlpha, c.groupBlendMode];
    };
    const x = of(a),
      y = of(b);
    if (a.globalDisplayStatus !== b.globalDisplayStatus || x.some((v, i) => !Object.is(v, y[i])))
      expect([path, a.globalDisplayStatus, ...x]).toEqual([path, b.globalDisplayStatus, ...y]);
    shown = 1;
  }
  expect(mine.children.length).toBe(plain.children.length);
  mine.children.forEach((c, i) => (shown += sameShown(c, plain.children[i], `${path}.${i}`)));
  return shown;
}

describe('leaving culled children out of the transform pass', () => {
  it('computes every shown object as plain Pixi does, to the bit', () => {
    let shown = 0,
      stale = 0,
      whole = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const mine = world(true),
        plain = world(false),
        rngs = [new Rng(seed), new Rng(seed)],
        pick = new Rng(seed + 1000);
      const both = (f: (rng: Rng, w: World) => void) => {
        f(rngs[0], mine);
        f(rngs[1], plain);
      };
      both((rng, w) => {
        for (let i = 0; i < 200; i++) w.layers[i % 2].addChild(thing(rng));
      });
      for (let frame = 0; frame < 150; frame++) {
        // most frames the camera moves
        if (pick.chance(0.6))
          both((rng, w) => {
            w.root.position.set(rng.range(-900, 900), rng.range(-500, 500));
            w.root.scale.set(rng.pick([0.5, 1, 1.5, 3]));
          });
        const culling = pick.chance(0.9);
        // layers, and all of them by the root, are switched off and on, for stretches
        for (const i of [0, 1])
          if (pick.chance(0.12)) both((_, w) => (w.layers[i].visible = !w.layers[i].visible));
        if (pick.chance(0.05)) both((_, w) => (w.root.visible = !w.root.visible));
        else if (pick.chance(0.3)) both((_, w) => (w.root.visible = true));
        for (let k = pick.int(0, 14); k > 0; k--) both(edit);
        if (culling) for (let k = 0; k < 3; k++) both(meddle);
        // the second layer comes to be a render group, as the track does for the x-ray
        if (frame === 90 && seed % 2) both((_, w) => w.layers[1].enableRenderGroup());
        // now and then a pass no cull ran before
        if (culling) {
          cull(mine);
          mine.layers.forEach((layer, i) =>
            layer.children.forEach((c, j) => (plain.layers[i].children[j].culled = c.culled)),
          );
          if (pick.chance(0.4)) for (let k = pick.int(1, 6); k > 0; k--) both(lateEdit);
        }
        pass(mine);
        pass(plain);
        whole += mine.culls.filter((c) => (c as unknown as { leftAll: boolean }).leftAll).length;
        shown += sameShown(mine.stage, plain.stage, `seed ${seed} frame ${frame}`);
        mine.layers.forEach((layer, i) =>
          layer.children.forEach((c, j) => {
            const t = plain.layers[i].children[j].relativeGroupTransform;
            if (c.culled && !c.relativeGroupTransform.equals(t)) stale++;
          }),
        );
      }
    }
    // the runs do show things, and do leave culled ones behind
    expect(shown).toBeGreaterThan(20000);
    expect(stale).toBeGreaterThan(20000);
    // and do leave whole hidden layers behind
    expect(whole).toBeGreaterThan(200);
  });

  /** One layer with a child on the screen and one far to its right. */
  function pair() {
    const w = world(true),
      [layer] = w.layers,
      near = layer.addChild(sprite(100, 100)),
      far = layer.addChild(sprite(5000, 100)) as Sprite & Passed;
    const frame = () => {
      cull(w);
      pass(w);
    };
    frame();
    frame();
    return { ...w, layer, near: near as Sprite & Passed, far, frame };
  }
  /** Where `child` stands by the last pass, along x. */
  const at = (child: Container) => child.relativeGroupTransform.tx;

  it('leaves a culled child behind when the camera moves, and writes no shown one', () => {
    const { root, near, far, culls, stage } = pair();
    root.x = -10;
    culls[0].update(SCREEN.width, SCREEN.height);
    expect(far.updateTick).toBe(stage.renderGroup!.updateTick);
    expect(near.updateTick).not.toBe(stage.renderGroup!.updateTick);
    pass({ stage } as World);
    expect(at(near)).toBe(90);
    expect(at(far)).toBe(5000);
  });

  it('writes nothing while nothing above the layer changes', () => {
    const { near, far, frame } = pair();
    const ticks = [near.updateTick, far.updateTick];
    frame();
    frame();
    expect(far.updateTick).toBe(ticks[1]);
    near.x += 1;
    frame();
    expect(far.updateTick).toBe(ticks[1]);
  });

  it('computes a child in the very frame it comes into view', () => {
    const { root, far, frame } = pair();
    root.x = -10;
    frame();
    // stamped by the scan and uncovered by the same update
    root.x = -4800;
    frame();
    expect(far.culled).toBe(false);
    expect(at(far)).toBe(200);
  });

  it('computes a child that changed after the cull that left it out', () => {
    const { root, far, culls, stage, frame } = pair();
    root.x = -10;
    culls[0].update(SCREEN.width, SCREEN.height);
    far.x = 4000;
    pass({ stage } as World);
    // passed over with a change waiting, so that Pixi will not queue it again by itself
    expect(far.didChange).toBe(true);
    far.x = 200;
    frame();
    expect(at(far)).toBe(190);
  });

  it('queues again a culled child that changed after it was left out', () => {
    const { root, far, culls, stage, frame } = pair();
    root.x = -10;
    culls[0].update(SCREEN.width, SCREEN.height);
    far.alpha = 0.5;
    pass({ stage } as World);
    frame();
    expect(far.culled).toBe(true);
    expect(far.didChange).toBe(false);
    expect(at(far)).toBe(4990);
  });

  it('gives a child the colour and visibility set above it while it was left out', () => {
    const { root, layer, far, frame } = pair();
    layer.alpha = 0.5;
    layer.tint = 0x336699;
    layer.blendMode = 'add';
    frame();
    root.x = -1;
    frame();
    far.x = 300;
    frame();
    expect(far.groupColorAlpha).toBe((layer as unknown as Passed & Sprite).groupColorAlpha);
    expect(far.groupBlendMode).toBe('add');
    expect(far.globalDisplayStatus).toBe(7);
    expect(at(far)).toBe(299);
  });

  it('computes a child unculled by something else between two frames', () => {
    const { root, far, frame } = pair();
    root.x = -10;
    frame();
    far.cullable = false;
    far.culled = false;
    frame();
    expect(at(far)).toBe(4990);
  });

  it('computes a child that left out and came back, or went elsewhere', () => {
    const { root, layer, far, frame } = pair();
    const other = sprite(6000, 0) as Sprite & Passed;
    layer.addChild(other);
    frame();
    root.x = -10;
    frame();
    layer.removeChild(far);
    root.addChild(far);
    layer.removeChild(other);
    layer.addChild(other);
    frame();
    expect(at(far)).toBe(4990);
    expect(other.culled).toBe(true);
    other.x = 100;
    frame();
    expect(at(other)).toBe(90);
  });

  it('computes what moves inside a child left out, once the child is shown', () => {
    const { root, layer, frame } = pair(),
      box = layer.addChild(new Container({ cullable: true, x: 5000 })),
      inner = box.addChild(sprite());
    frame();
    root.x = -10;
    frame();
    inner.x = 7;
    frame();
    box.x = 100;
    frame();
    expect(box.culled).toBe(false);
    expect(at(inner)).toBe(97);
  });

  it('leaves alone a layer that is a render group of its own', () => {
    const { root, layer, far, culls, stage } = pair();
    layer.enableRenderGroup();
    cull({ culls } as World);
    pass({ stage } as World);
    const tick = far.updateTick;
    root.x = -10;
    cull({ culls } as World);
    expect(far.updateTick).toBe(tick);
  });

  it('is on with this Pixi, and off with a pass that takes no heed of the ticks', () => {
    expect(canSkipPass()).toBe(true);
    expect(
      probe((group) => {
        for (const list of Object.values(group.childrenToUpdate))
          for (let i = 0; i < list.index; i++) (list.list[i] as Passed).updateTick = -1;
        for (const list of Object.values(group.childrenToUpdate)) list.index = 0;
      }),
    ).toBe(false);
    expect(
      probe(() => {
        throw new Error('no such pass');
      }),
    ).toBe(false);
  });

  it('rests on the pass as it is written: a change to it fails here', () => {
    const code = (f: unknown) => String(f).replace(/\s+/g, ' ');
    expect(code(updateRenderGroupTransforms)).toMatchInlineSnapshot(
      `"function updateRenderGroupTransforms(renderGroup, updateChildRenderGroups = false) { updateRenderGroupTransform(renderGroup); const childrenToUpdate = renderGroup.childrenToUpdate; const updateTick = renderGroup.updateTick++; for (const j in childrenToUpdate) { const renderGroupDepth = Number(j); const childrenAtDepth = childrenToUpdate[j]; const list = childrenAtDepth.list; const index = childrenAtDepth.index; for (let i = 0; i < index; i++) { const child = list[i]; if (child.parentRenderGroup === renderGroup && child.relativeRenderGroupDepth === renderGroupDepth) { updateTransformAndChildren(child, updateTick, 0); } } clearList(list, index); childrenAtDepth.index = 0; } if (updateChildRenderGroups) { for (let i = 0; i < renderGroup.renderGroupChildren.length; i++) { updateRenderGroupTransforms(renderGroup.renderGroupChildren[i], updateChildRenderGroups); } } }"`,
    );
    expect(code(updateTransformAndChildren)).toMatchInlineSnapshot(
      `"function updateTransformAndChildren(container, updateTick, updateFlags) { if (updateTick === container.updateTick) return; container.updateTick = updateTick; container.didChange = false; const localTransform = container.localTransform; container.updateLocalTransform(); const parent = container.parent; if (parent && !parent.renderGroup) { updateFlags |= container._updateFlags; container.relativeGroupTransform.appendFrom( localTransform, parent.relativeGroupTransform ); if (updateFlags & UPDATE_BLEND_COLOR_VISIBLE) { updateColorBlendVisibility(container, parent, updateFlags); } } else { updateFlags = container._updateFlags; container.relativeGroupTransform.copyFrom(localTransform); if (updateFlags & UPDATE_BLEND_COLOR_VISIBLE) { updateColorBlendVisibility(container, tempContainer, updateFlags); } } if (!container.renderGroup) { const children = container.children; const length = children.length; for (let i = 0; i < length; i++) { updateTransformAndChildren(children[i], updateTick, updateFlags); } const renderGroup = container.parentRenderGroup; const renderable = container; if (renderable.renderPipeId && !renderGroup.structureDidChange) { renderGroup.updateRenderable(renderable); } } }"`,
    );
  });
});
