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
import { TRACK_CLASSES, TrackGraph, type TrackClass, type TrackItem } from '../world/track';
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
    // four levels, a standard deck, are ten px: one row
    levelPx: 2.5,
  };
  let pointer: Tile = { x: 0, y: 0 };
  // a place so many px below the pointer is over the tile that many rows of ten further on
  const b = new BuildController(input as never, builder, world as never, (at) =>
    at ? { x: pointer.x, y: pointer.y + Math.round((at.y - input.mouseY) / 10) } : pointer,
  );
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
  /** A press and a release on one tile. */
  const click = (x: number, y: number) => {
    frame({ x, y }, { press: true });
    frame({ x, y }, { release: true });
  };
  return { b, builder, frame, drag, click, status, tips };
}

const straight = (cls: TrackClass): TrackItem => ({ kind: 'straight', cls });

describe('Ground, Bridge and Tunnel', () => {
  it('goes with the straight of every line, B going round, and is kept per line', () => {
    const h = harness();
    const key = () => h.frame({ x: 5, y: 5 }, { key: 'KeyB' });
    for (const cls of TRACK_CLASSES) {
      h.b.setTool({ kind: 'track', item: straight(cls) });
      expect(h.b.way, cls).toBe('ground');
      key();
      expect(h.b.way).toBe('over');
      key();
      expect(h.b.way).toBe('under');
      expect(h.b.below).toBe(true);
      key();
      expect(h.b.way).toBe('ground');
    }
    h.b.setTool({ kind: 'track', item: straight('branch') });
    key();
    h.b.setTool({ kind: 'track', item: { kind: 'curve', cls: 'branch' } });
    expect(h.b.wayChoice.offered).toBeNull();
    h.b.setTool({ kind: 'track', item: straight('main') });
    expect(h.b.way).toBe('ground');
    h.b.setTool({ kind: 'none' });
    h.b.setTool({ kind: 'track', item: straight('branch') });
    expect(h.b.way).toBe('over');
  });

  it('gives Demolish its Tunnel switch alone, off again with another tool', () => {
    const h = harness();
    h.b.setTool({ kind: 'remove' });
    expect(h.b.wayChoice).toEqual({ offered: 'demolish', way: 'ground' });
    h.frame({ x: 5, y: 5 }, { key: 'KeyB' });
    expect(h.b.below).toBe(true);
    h.b.setTool({ kind: 'none' });
    h.b.setTool({ kind: 'remove' });
    expect(h.b.below).toBe(false);
  });

  it('goes the same three ways in the level editor, and Demolish takes what runs below', () => {
    const h = harness();
    h.b.editor = {} as never;
    h.b.setTool({ kind: 'track', item: TUBE });
    h.frame({ x: 5, y: 5 }, { key: 'KeyB' });
    expect(h.b.wayChoice).toEqual({ offered: 'line', way: 'over' });
    h.b.setWay('under');
    h.frame({ x: 10, y: ROW }, { press: true });
    h.frame({ x: 29, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: true });
    h.frame({ x: 29, y: ROW }, { release: true });
    expect(h.builder.bores).toHaveLength(1);
    h.b.setTool({ kind: 'remove' });
    h.b.setWay('under');
    expect(h.b.below).toBe(true);
  });

  it('shows the planned stretch while dragged and builds it on release', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setWay('under');
    h.frame({ x: 10, y: ROW }, { press: true });
    h.frame({ x: 16, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: false, reason: STR.build.boreShort(6) });
    h.frame({ x: 29, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: true, tiles: 20, off: 8 });
    expect(h.builder.bores).toHaveLength(0);
    h.frame({ x: 29, y: ROW }, { release: true });
    expect(h.builder.bores).toHaveLength(1);
    expect(h.b.borePreview).toBeNull();
  });

  it('says why a stretch is refused, and builds nothing', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setWay('under');
    h.drag(10, 17);
    expect(h.tips).toEqual([STR.build.boreShort(5)]);
    expect(h.builder.track.pieces.size).toBe(0);
  });

  it('lays ordinary track on the ground', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.drag(10, 22);
    expect(h.builder.bores).toHaveLength(0);
    expect(h.builder.track.get(16, ROW)?.cls).toBe('hyperloop');
  });

  it('lets Demolish take a stretch by a ramp, and by any tile only while on', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setWay('under');
    h.drag(10, 29);
    h.b.setTool({ kind: 'remove' });
    h.b.setWay('ground');
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(1);
    h.b.setWay('under');
    h.frame({ x: 19, y: ROW });
    expect(h.b.boreTargeted).toBe(h.builder.bores[0]);
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(0);
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setWay('under');
    h.drag(10, 29);
    h.b.setTool({ kind: 'remove' });
    h.frame({ x: 11, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(0);
  });

  it('keeps a stretch with a train in it, and the tool in hand', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: TUBE });
    h.b.setWay('under');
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
    h.b.setWay('under');
    h.drag(10, 29);
    h.b.setTool({ kind: 'none' });
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.b.selectedBore).toBeNull();
    h.frame({ x: 11, y: ROW }, { click: 0 });
    expect(h.b.selectedBore).toBe(h.builder.bores[0]);
  });
});

describe('a bridge in hand', () => {
  it('is one stretch for the whole drag, shown as it is dragged and built on release', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: straight('branch') });
    h.b.setWay('over');
    h.frame({ x: 10, y: ROW }, { press: true });
    h.frame({ x: 16, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: false, reason: STR.build.bridgeShort(4) });
    h.frame({ x: 29, y: ROW });
    expect(h.b.borePreview).toMatchObject({ ok: true, way: 'over', tiles: 20, off: 10 });
    h.frame({ x: 29, y: ROW }, { release: true });
    expect(h.builder.bores[0]).toMatchObject({ way: 'over', cls: 'branch' });
  });

  it('is picked and taken down on its deck, where the pointer is on it', () => {
    const h = harness();
    h.b.setTool({ kind: 'track', item: straight('branch') });
    h.b.setWay('over');
    h.drag(10, 29);
    // a line on the ground under the deck: the pointer a row lower is on it, not on the deck
    h.b.setTool({ kind: 'none' });
    h.frame({ x: 19, y: ROW - 1 }, { click: 0 });
    expect(h.b.selectedBore).toBe(h.builder.bores[0]);
    h.frame({ x: 19, y: ROW - 1 });
    expect(h.status.at(-1)).toBe(STR.build.bridgeSelected(STR.toolbar.trackClass.branch, 20));
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.b.selectedBore).toBeNull();
    h.b.setTool({ kind: 'remove' });
    h.frame({ x: 19, y: ROW }, { click: 0 });
    expect(h.builder.bores).toHaveLength(1);
    h.frame({ x: 19, y: ROW - 1 });
    expect(h.b.boreTargeted).toBe(h.builder.bores[0]);
    h.frame({ x: 19, y: ROW - 1 }, { click: 0 });
    expect(h.builder.bores).toHaveLength(0);
  });
});

describe('a drag along the ground', () => {
  /** A branch line north to south across the column x. */
  const across = (h: ReturnType<typeof harness>, x: number, cls: TrackClass = 'branch') => {
    for (let y = ROW - 6; y <= ROW + 6; y++) h.builder.placeTrack(x, y, straight(cls), 0);
  };

  it('puts a bridge in where a guideway meets a line, and B makes it a tunnel, then goes on', () => {
    const h = harness();
    across(h, 22);
    h.b.setTool({ kind: 'track', item: straight('maglev') });
    h.frame({ x: 8, y: ROW }, { press: true });
    h.frame({ x: 36, y: ROW });
    expect(h.status.at(-1)).toContain(STR.build.autoBridges(1));
    expect(h.status.at(-1)).toContain(STR.build.tunnelInstead);
    expect(h.b.below).toBe(false);
    h.frame({ x: 36, y: ROW }, { key: 'KeyB' });
    expect(h.b.way).toBe('ground');
    expect(h.status.at(-1)).toContain(STR.build.autoTunnels(1));
    expect(h.b.borePreview).toMatchObject({ way: 'under', ok: true });
    expect(h.b.below).toBe(true);
    h.frame({ x: 36, y: ROW }, { key: 'KeyB' });
    expect(h.b.way).toBe('over');
    expect(h.b.borePreview).toMatchObject({ way: 'over', tiles: 29 });
    h.frame({ x: 36, y: ROW }, { release: true });
    expect(h.builder.bores).toHaveLength(1);
    expect(h.builder.bores[0].path).toHaveLength(29);
  });

  it('builds what it showed, the ground and the stretch', () => {
    for (const cross of ['over', 'under'] as const) {
      const h = harness();
      across(h, 22);
      h.b.setTool({ kind: 'track', item: straight('maglev') });
      h.frame({ x: 8, y: ROW }, { press: true });
      h.frame({ x: 36, y: ROW });
      if (cross === 'under') h.frame({ x: 36, y: ROW }, { key: 'KeyB' });
      h.frame({ x: 36, y: ROW }, { release: true });
      expect(h.builder.bores.map((b) => b.way)).toEqual([cross]);
      expect(h.builder.track.get(9, ROW)?.cls).toBe('maglev');
      expect(h.builder.track.get(22, ROW)?.cls).toBe('branch');
    }
  });

  it('leaves a railway across a road on the level, as before', () => {
    const h = harness();
    for (let y = ROW - 6; y <= ROW + 6; y++) h.builder.placeRoad(22, y);
    h.b.setTool({ kind: 'track', item: straight('branch') });
    h.drag(8, 36);
    expect(h.builder.bores).toHaveLength(0);
    expect(h.builder.track.get(22, ROW)?.cls).toBe('branch');
    expect(h.builder.roads.has(22, ROW)).toBe(true);
  });

  it('refuses a guideway with no room for a bridge, naming the tiles: none is laid level', () => {
    const h = harness();
    across(h, 22);
    h.b.setTool({ kind: 'track', item: straight('maglev') });
    const before = h.builder.track.pieces.size;
    h.frame({ x: 18, y: ROW }, { press: true });
    h.frame({ x: 26, y: ROW });
    expect(h.status.at(-1)).toContain(STR.build.atTile(STR.build.rampRoom(8), 22, ROW));
    h.frame({ x: 26, y: ROW }, { release: true });
    expect(h.tips.at(-1)).toBe(STR.build.rampRoom(8));
    expect(h.builder.track.pieces.size).toBe(before);
  });

  it('lays the crossing of two railways, priced, shown and undone with the drag', () => {
    for (const [mine, theirs] of [
      ['branch', 'branch'],
      ['narrow', 'narrow'],
      ['main', 'branch'],
      ['branch', 'narrow'],
    ] as const) {
      const h = harness();
      across(h, 22, theirs);
      h.b.setTool({ kind: 'track', item: straight(mine) });
      h.frame({ x: 18, y: ROW }, { press: true });
      h.frame({ x: 26, y: ROW });
      expect(h.status.at(-1), `${mine} ${theirs}`).toContain(STR.build.autoCrossings(1));
      h.frame({ x: 26, y: ROW }, { release: true });
      expect(h.builder.track.get(22, ROW)?.kind, `${mine} ${theirs}`).toBe('crossing');
      expect(h.builder.bores).toHaveLength(0);
    }
  });

  it('lays by two clicks what a drag along the same path lays', () => {
    const lay = (clicks: boolean) => {
      const h = harness();
      across(h, 22);
      h.b.setTool({ kind: 'track', item: straight('maglev') });
      if (clicks) {
        h.click(8, ROW);
        h.click(36, ROW);
      } else h.drag(8, 36);
      return [h.builder.boresToJSON(), [...h.builder.track.pieces.keys()].sort()];
    };
    expect(lay(true)).toEqual(lay(false));
    expect(lay(true)[0]).toHaveLength(1);
  });
});
