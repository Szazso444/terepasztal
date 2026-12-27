import { describe, expect, it } from 'vitest';
import {
  Container,
  Rectangle,
  Sprite,
  Texture,
  TextureSource,
  updateRenderGroupTransforms,
} from 'pixi.js';
import { ChunkCull, cullByChunk } from './chunkCull';
import type { Passed } from './passSkip';

const texture = new Texture({
  source: new TextureSource({ width: 256, height: 256 }),
  frame: new Rectangle(0, 0, 64, 32),
});
const sprite = (x = 100, y = 100) =>
  new Sprite({ texture, cullable: true, x, y }) as Sprite & Passed;

/** A stage, a root the camera moves, a culled layer of two blocks of sprites, and its culling. */
function world() {
  const stage = new Container({ isRenderGroup: true }),
    root = stage.addChild(new Container()),
    layer = root.addChild(new Container()) as Container & Passed,
    block = layer.addChild(new Container({ cullable: true })),
    inner = block.addChild(sprite()),
    near = layer.addChild(sprite()),
    far = layer.addChild(sprite(5000)),
    cull = new ChunkCull(layer);
  const frame = () => {
    cull.update(640, 360);
    stage.renderGroup!.structureDidChange = true;
    updateRenderGroupTransforms(stage.renderGroup!);
  };
  frame();
  frame();
  return { stage, root, layer, block, inner, near, far, cull, frame };
}
const at = (c: Container) => c.relativeGroupTransform.tx;

describe('a hidden layer while the camera moves', () => {
  it('is left out whole: nothing in it is written or computed', () => {
    const { root, layer, inner, near, far, frame } = world();
    layer.visible = false;
    frame();
    const ticks = [near.updateTick, far.updateTick, inner.updateTick];
    for (let x = 1; x < 5; x++) {
      root.x = -x;
      frame();
    }
    expect([near.updateTick, far.updateTick, inner.updateTick]).toEqual(ticks);
    expect(at(near)).toBe(100);
    expect(near.globalDisplayStatus).toBeLessThan(7);
  });

  it('is computed in the frame it is shown, with what was done to it while hidden', () => {
    const { root, layer, inner, near, far, frame } = world();
    root.x = -10;
    frame();
    layer.visible = false;
    frame();
    root.x = -20;
    root.tint = 0x336699;
    root.alpha = 0.5;
    frame();
    near.x = 120;
    const added = layer.addChild(sprite(130));
    near.parent!.removeChild(far);
    root.x = -30;
    frame();
    layer.visible = true;
    frame();
    expect([at(near), at(added), at(inner)]).toEqual([90, 100, 70]);
    for (const c of [near, added, inner]) {
      expect(c.globalDisplayStatus).toBe(7);
      expect(c.groupColorAlpha).toBe((root as unknown as Sprite & Passed).groupColorAlpha);
    }
  });

  it('is computed where something above it hid it, and left out from then on', () => {
    const { root, near, frame } = world(),
      outer = root.parent!;
    root.visible = false;
    frame();
    expect(near.globalDisplayStatus).toBeLessThan(7);
    const tick = near.updateTick;
    root.x = -10;
    frame();
    expect(near.updateTick).toBe(tick);
    root.visible = true;
    frame();
    expect([at(near), near.globalDisplayStatus]).toEqual([90, 7]);
    expect(outer).toBeDefined();
  });

  it('is still computed while it is only clear to the eye', () => {
    const { root, layer, near, frame } = world();
    layer.alpha = 0;
    frame();
    root.x = -10;
    frame();
    expect(at(near)).toBe(90);
  });

  it('is culled by its root as it renders, a hidden root too', () => {
    const root = new Container(),
      layer = root.addChild(new Container()),
      far = layer.addChild(sprite(9000));
    cullByChunk(root, [layer]);
    const render = () => root.onRender!({ screen: new Rectangle(0, 0, 640, 360) } as never);
    root.visible = false;
    render();
    expect(far.culled).toBe(false);
    root.visible = true;
    render();
    expect(far.culled).toBe(true);
  });
});
