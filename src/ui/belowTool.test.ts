import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sprite } from 'pixi.js';
import { Builder } from '../sim/build';
import { Economy } from '../sim/economy';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { STR } from '../strings';
import { storeWith } from '../testing/storeFixtures';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph, type TrackItem } from '../world/track';
import { BuildController } from './buildController';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const W = 64,
  ROW = 20;
type Tile = { x: number; y: number };
const TUBE: TrackItem = { kind: 'straight', cls: 'hyperloop' };

/** A controller over flat grass with a builder that pays nothing; the renderer faked down. */
function harness() {
  const map = emptyMap(7, W, W, Terrain.Grass);
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const { stores } = storeWith({ iron: 500 }, { x: 24, y: 24 });
  const builder = new Builder(map, regions, new TrackGraph(W, W), new Economy(), stores);
  builder.free = true;
  const pressed = new Set<string>();
  const input = {
    wasPressed: (k: string) => pressed.has(k),
    keys: new Set<string>(),
    clicks: [] as { button: number }[],
    buttons: new Set<number>(),
    buttonPressed: new Set<number>(),
    buttonReleased: new Set<number>(),
    mouseX: 0,
    mouseY: 0,
    overTips: false,
    mouseInside: true,
  };
  const world = {
    atlas: { has: () => false },
    makeOverlaySprite: () => new Sprite(),
    setSpriteFrame: () => {},
    surfacePoint: (x: number, y: number) => ({ x, y }),
    floorPoint: (x: number, y: number) => ({ x, y }),
    root: { x: 0, y: 0, scale: { x: 1, y: 1 } },
    setGlass: () => {},
  };
  let pointer: Tile = { x: 0, y: 0 };
  const b = new BuildController(input as never, builder, world as never, () => pointer);
  const status: string[] = [],
    tips: string[] = [];
  b.onStatus = (t) => status.push(t);
  b.onTip = (t) => tips.push(t);
  const frame = (
    t: Tile,
    f: { press?: boolean; release?: boolean; click?: number; key?: string } = {},
  ) => {
    pointer = t;
    if (f.press) {
      input.buttons.add(0);
      input.buttonPressed.add(0);
    }
    if (f.release) {
      input.buttons.delete(0);
      input.buttonReleased.add(0);
    }
    if (f.click !== undefined) input.clicks.push({ button: f.click });
    if (f.key) pressed.add(f.key);
    b.update(true);
    pressed.clear();
    input.buttonPressed.clear();
    input.buttonReleased.clear();
    input.clicks.length = 0;
  };
  const drag = (x0: number, x1: number) => {
    frame({ x: x0, y: ROW }, { press: true });
    frame({ x: x1, y: ROW });
    frame({ x: x1, y: ROW }, { release: true });
  };
  return { b, builder, frame, drag, status, tips };
}

describe('the Below switch', () => {
  it('is offered with a tube or guideway straight and with Demolish, and goes off with them', () => {
    const h = harness();
    const key = () => h.frame({ x: 5, y: 5 }, { key: 'KeyB' });
    h.b.setTool({ kind: 'track', item: { kind: 'straight', cls: 'branch' } });
    key();
    expect(h.b.below).toBe(false);
    h.b.setTool({ kind: 'track', item: TUBE });
    key();
    expect(h.b.below).toBe(true);
    h.b.setTool({ kind: 'remove' });
    expect(h.b.below).toBe(true);
    h.b.setTool({ kind: 'none' });
    expect(h.b.below).toBe(false);
    h.b.setTool({ kind: 'track', item: TUBE });
    expect(h.b.below).toBe(false);
  });

  it('is not offered in the level editor, whose file holds no stretch below', () => {
    const h = harness();
    h.b.editor = {} as never;
    h.b.setTool({ kind: 'track', item: TUBE });
    h.frame({ x: 5, y: 5 }, { key: 'KeyB' });
    expect(h.b.offersBelow).toBe(false);
    expect(h.b.below).toBe(false);
    h.b.setTool({ kind: 'remove' });
    h.b.setBelow(true);
    expect(h.b.below).toBe(false);
  });

  it('shows the planned stretch while dragged and builds it on release', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.frame({ x: 10, y: ROW }, { press: true });
    h.frame({ x: 16, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: false, reason: STR.build.boreShort(6) });
    h.frame({ x: 29, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: true, tiles: 20, below: 8 });
    expect(h.builder.bores).toHaveLength(0);
    h.frame({ x: 29, y: ROW }, { release: true });
    expect(h.builder.bores).toHaveLength(1);
    expect(h.b.borePreview).toBeNull();
  });

  it('says why a stretch is refused, and builds nothing', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.drag(10, 17);
    expect(h.tips).toEqual([STR.build.boreShort(5)]);
    expect(h.builder.track.pieces.size).toBe(0);
  });

  it('lays ordinary track with Below off', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.drag(10, 22);
    expect(h.builder.bores).toHaveLength(0);
    expect(h.builder.track.get(16, ROW)?.cls).toBe('hyperloop');
  });

  it('lets Demolish take a stretch by a ramp, and by any tile only while on', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.drag(10, 29);
    h.b.setTool({ kind: 'remove' });
    h.b.setBelow(false);
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(1);
    h.b.setBelow(true);
    h.frame({ x: 19, y: ROW });
    expect(h.b.boreTargeted).toBe(h.builder.bores[0]);
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(0);
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.drag(10, 29);
    h.b.setTool({ kind: 'remove' });
    h.frame({ x: 11, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(0);
  });

  it('keeps a stretch with a train in it, and the tool in hand', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.drag(10, 29);
    h.builder.busy = (x) => x === 19;
    h.b.setTool({ kind: 'remove' });
    h.frame({ x: 11, y: ROW }, { click: 2 });
    expect(h.builder.bores).toHaveLength(1);
    expect(h.tips).toContain(STR.build.boreTrain);
    expect(h.b.tool.kind).toBe('remove');
  });

  it('picks a stretch by a click on its ramps with no tool in hand', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setBelow(true);
    h.drag(10, 29);
    h.b.setTool({ kind: 'none' });
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.b.selectedBore).toBeNull();
    h.frame({ x: 11, y: ROW }, { click: 0 });
    expect(h.b.selectedBore).toBe(h.builder.bores[0]);
  });
});
