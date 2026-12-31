// What one frame of a late game costs, counted rather than timed. A whole world renderer over a
// 352 x 352 map with every region revealed, woods, towns and lines: per frame the children whose
// draw call is made, those measured, those given a tint and those the transform pass computes are
// held to a small factor of what is on the screen. Each gain has its own unit test (chunkCull,
// shownWalk, passSkip, atmosphereCull, lazyGround); this one fails when the renderer stops using
// one of them, such as a layer left out of `cullByChunk`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Container,
  Rectangle,
  Sprite,
  Texture,
  TextureSource,
  updateRenderGroupTransforms,
  type InstructionSet,
  type Renderer,
  type RenderGroup,
} from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { tileToWorld } from '../engine/iso';
import { Rng } from '../engine/rng';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { WorldRenderer } from './worldRenderer';

const SIDE = 352;
const SCREEN = new Rectangle(0, 0, 1920, 1080);
/** The camera's zoom: the field step a late town is mostly watched at. */
const ZOOM = 1;

const SOURCE = new TextureSource({ width: 1024, height: 1024 });
const FRAME: FrameInfo = {
  image: undefined as never,
  texture: new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) }),
  anchorX: 0.5,
  anchorY: 0.8,
  w: 64,
  h: 32,
};
const ATLAS = { has: () => true, get: () => FRAME } as unknown as AtlasRegistry;

/** What is counted over one frame. */
const count = { drawn: 0, computed: 0, tinted: 0, measured: 0 };
type Proto = Record<string, (...args: never[]) => unknown>;
const proto = Container.prototype as unknown as Proto;
const saved = {
  collect: proto.collectRenderables,
  local: proto.updateLocalTransform,
  tint: Object.getOwnPropertyDescriptor(Container.prototype, 'tint')!,
};

/** Counts every draw call, local transform and tint written on any container. */
function spy() {
  proto.collectRenderables = function (this: unknown, ...args: never[]) {
    count.drawn++;
    return saved.collect.apply(this, args);
  };
  proto.updateLocalTransform = function (this: unknown, ...args: never[]) {
    count.computed++;
    return saved.local.apply(this, args);
  };
  Object.defineProperty(Container.prototype, 'tint', {
    ...saved.tint,
    set(this: Container, value: number) {
      count.tinted++;
      saved.tint.set!.call(this, value);
    },
  });
}
function unspy() {
  proto.collectRenderables = saved.collect;
  proto.updateLocalTransform = saved.local;
  Object.defineProperty(Container.prototype, 'tint', saved.tint);
}

/** A renderer as far as the draw list asks anything of it. */
const pipe = new Proxy({}, { get: () => () => undefined });
const RENDERER = {
  screen: SCREEN,
  renderPipes: new Proxy({}, { get: () => pipe }),
} as unknown as Renderer;

function late() {
  const map = emptyMap(3, SIDE, SIDE);
  const rng = new Rng(5);
  for (let i = 0; i < SIDE * SIDE; i++)
    if (rng.chance(0.12))
      map.props.set(i, [{ kind: rng.chance(0.7) ? 'oak' : 'bush', variant: 0, ox: 0, oy: 0 }]);
  const w = new WorldRenderer(ATLAS, map, new RegionState(map, 99));
  // the painted landscape lies over the ground, as in a browser: no paint workers run under Node
  Object.defineProperty(w.landscape, 'failed', { get: () => false });
  for (const state of ['active', 'ready'])
    Object.defineProperty(w.landscape, state, { get: () => true });
  w.landscape.covers = () => true;
  // the first `animate` then takes the tile sprites away
  w.waterLife = 0;
  // a line every twelfth row, and a town every 32 tiles
  for (let y = 6; y < SIDE; y += 12)
    for (let x = 4; x < SIDE - 4; x++) w.setTrack(x, y, 'track/straight_main_0');
  for (let ty = 10; ty < SIDE - 10; ty += 32)
    for (let tx = 10; tx < SIDE - 10; tx += 32)
      for (let k = 0; k < 12; k++)
        w.setStructure(
          `b:${tx}:${ty}:${k}`,
          tx + (k % 4) * 2,
          ty + Math.floor(k / 4) * 2,
          'fx/warn',
        );
  const stage = new Container({ isRenderGroup: true });
  stage.addChild(w.root);
  return { w, stage };
}

let world: ReturnType<typeof late>;
/** Where the camera looks, in world px. */
let eye = tileToWorld(SIDE / 2, SIDE / 2);

/** One frame as the game and Pixi run it, with what it cost. */
function frame(change: () => void = () => undefined) {
  const { w, stage } = world;
  for (const k of Object.keys(count) as (keyof typeof count)[]) count[k] = 0;
  change();
  w.animate(1 / 60);
  w.root.position.set(SCREEN.width / 2 - eye.x * ZOOM, SCREEN.height / 2 - eye.y * ZOOM);
  w.root.scale.set(ZOOM);
  const before = count.computed;
  w.root.onRender!(RENDERER);
  count.measured = count.computed - before;
  count.computed = 0;
  const groups = (g: RenderGroup) => {
    g.structureDidChange = true;
    g.renderGroupChildren.forEach(groups);
  };
  groups(stage.renderGroup!);
  updateRenderGroupTransforms(stage.renderGroup!, true);
  // the stage is a render group, which only lists itself: the walk starts at the world's root
  w.root.collectRenderables({} as InstructionSet, RENDERER, null as never);
  return { ...count };
}

/** Sprites and other things on the screen, and all that are alive. */
function census() {
  let shown = 0,
    alive = 0;
  const walk = (c: Container, seen: boolean) => {
    alive++;
    const on = seen && c.visible && !c.culled;
    if (on && c instanceof Sprite) shown++;
    for (const child of c.children) walk(child, on);
  };
  walk(world.stage, true);
  return { shown, alive };
}

/**
 * The budgets, all in one place. `shown` is the sprites on the screen in the frame (637 to 653 here,
 * of 105 842 objects alive), so each budget is a few times it: the containers that hold them, what
 * has just left the view and what a chunk on the edge adds come on top. A gain undone costs tens of
 * thousands. The values beside each are those of the scene as written.
 */
const BUDGET = {
  /** Draw calls (`collectRenderables`): 1 800 to 1 825. */
  drawn: (shown: number) => shown * 4 + 500,
  /** Children ChunkCull measures with nothing changed (those with children and no cull area): 45. */
  measuredAtRest: 100,
  /** Local transforms in the transform pass: 0 at rest, 1 880 in a pan. */
  computedAtRest: 100,
  /** Tints written in a frame where the colour stands: 0. */
  tintedAtRest: 100,
  computed: (shown: number) => shown * 4 + 1000,
  /** Tints written at a step of the hour's colour: 958. */
  tinted: (shown: number) => shown * 2 + 500,
  /** A season turn changes pictures too: 4 543 tints written and 4 588 children measured. */
  turned: (shown: number) => shown * 10,
  /** Objects alive a tile of the map: 0.85, and 1.85 with a ground sprite on every tile. */
  alivePerTile: 1.1,
};

const HINT = {
  drawn:
    'draw calls: see shownWalk.ts and the layers given to cullByChunk in worldRenderer.ts (a layer left out is walked and culled by nothing)',
  measured:
    'children measured by ChunkCull with nothing changed: a change counter is bumped every frame, or a child has children and no cullArea',
  computed:
    'local transforms in the transform pass: see passSkip.ts (canSkipPass), ChunkCull.passOver and the layers given to cullByChunk',
  tinted:
    'tints written: see AtmosphereTint.follow, ChunkCull.onShown and uncoverTrack in worldRenderer.ts',
  alive:
    'objects alive: see showTile in worldRenderer.ts (no ground sprite under the painted landscape)',
};

beforeAll(() => {
  spy();
  world = late();
  // the first frames measure everything once
  for (let i = 0; i < 3; i++) frame();
}, 120_000);
afterAll(unspy);

describe('a frame of a late game costs what it shows', () => {
  // walks of some 30 000 to 60 000 objects each: under 2 s alone
  const slow = { timeout: 40_000 };

  it('is a late scene: much on the screen, far more off it', slow, () => {
    const { shown, alive } = census();
    expect(shown).toBeGreaterThan(300);
    expect(alive).toBeGreaterThan(shown * 8);
    expect(alive / (SIDE * SIDE), HINT.alive).toBeLessThan(BUDGET.alivePerTile);
  });

  it('has no big layer that Pixi culls child by child', () => {
    // one of them left out of `cullByChunk` is measured, walked and transformed in full
    for (const layer of world.w.root.children)
      if (layer.children.length > 50)
        expect(
          layer.cullableChildren,
          `a layer of ${layer.children.length} children is not in cullByChunk (worldRenderer.ts)`,
        ).toBe(false);
  });

  it('at rest draws what is shown, and measures and computes next to nothing', slow, () => {
    frame();
    const cost = frame(),
      { shown } = census();
    expect(cost.drawn, HINT.drawn).toBeLessThan(BUDGET.drawn(shown));
    expect(cost.measured, HINT.measured).toBeLessThan(BUDGET.measuredAtRest);
    expect(cost.computed, HINT.computed).toBeLessThan(BUDGET.computedAtRest);
    expect(cost.tinted, HINT.tinted).toBeLessThan(BUDGET.tintedAtRest);
  });

  it('panning draws, computes and tints by what is shown', slow, () => {
    for (let i = 0; i < 20; i++) {
      eye = { x: eye.x + 24, y: eye.y + 8 };
      const cost = frame(),
        { shown } = census();
      expect(cost.drawn, HINT.drawn).toBeLessThan(BUDGET.drawn(shown));
      expect(cost.measured, HINT.measured).toBeLessThan(BUDGET.measuredAtRest);
      expect(cost.computed, HINT.computed).toBeLessThan(BUDGET.computed(shown));
      expect(cost.tinted, HINT.tinted).toBeLessThan(BUDGET.tinted(shown));
    }
  });

  it('at dusk tints by what is shown', slow, () => {
    for (const colour of [0xd0c0b0, 0x9a8aa8, 0x5c6bad]) {
      const cost = frame(() => world.w.setAtmosphereTint(colour)),
        { shown } = census();
      expect(cost.tinted, HINT.tinted).toBeLessThan(BUDGET.tinted(shown));
      expect(cost.drawn, HINT.drawn).toBeLessThan(BUDGET.drawn(shown));
    }
  });

  it('at a season turn writes and measures by what is shown, and then nothing', slow, () => {
    const turn = frame(() => world.w.setSeasonTint(0xd8e0ff, 0xc8d0e8, 0.8)),
      { shown } = census();
    expect(turn.tinted, HINT.tinted).toBeLessThan(BUDGET.turned(shown));
    expect(turn.measured, HINT.measured).toBeLessThan(BUDGET.turned(shown));
    const next = frame();
    expect(next.drawn, HINT.drawn).toBeLessThan(BUDGET.drawn(shown));
    expect(next.tinted, HINT.tinted).toBeLessThan(BUDGET.tintedAtRest);
    expect(next.measured, HINT.measured).toBeLessThan(BUDGET.measuredAtRest);
  });
});
