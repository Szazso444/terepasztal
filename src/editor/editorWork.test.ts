// The editor's work is not lost by the way: painting and filling are steps to take back, another
// level or a fill asks first, and a removal in a free game says nothing of a refund.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Commands } from '../sim/commands';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { STR } from '../strings';
import { simWorld, station } from '../testing/simWorld';
import { removedTip } from '../ui/historyControls';
import type { WorldRenderer } from '../render/worldRenderer';
import { NO_LEVEL } from '../world/elevation';
import { levelFromMap, packBytes } from '../world/level';
import { Terrain } from '../world/tiles';
import { fillAsked, importOver } from './asks';
import { Editor } from './editor';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 32;
const drawn = {
  retile: () => {},
  setFlattened: () => {},
  isFlattened: () => false,
} as unknown as WorldRenderer;

function editorWorld() {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  w.builder.free = true;
  w.economy.tier = 5;
  w.regions.unlocked.forEach((_, i) => w.regions.own(i));
  const commands = new Commands(w);
  const editor = new Editor(w.map, w.builder, drawn, levelFromMap(w.map, 'test'));
  editor.follow(commands);
  editor.brushSize = 2;
  return { ...w, editor, commands };
}
type World = ReturnType<typeof editorWorld>;

/** A list told apart from the order its things went in. */
const sorted = (list: readonly unknown[]) => list.map((v) => JSON.stringify(v)).sort();
/** Everything a stroke or a fill may change. */
function stands(w: World) {
  const { map, builder } = w;
  return JSON.stringify({
    terrain: packBytes(map.terrain),
    variant: packBytes(map.variant),
    biome: packBytes(map.biome),
    // a plane that sets no level is no plane at all
    level: map.groundLevel?.some((v) => v !== NO_LEVEL) ? packBytes(map.groundLevel) : null,
    props: [...map.props].filter(([, p]) => p.length).sort((a, b) => a[0] - b[0]),
    under: Object.values(builder.underground.toJSON()).map((v) => sorted(v as unknown[])),
    edits: sorted([...builder.terrainEdits]),
    track: [...w.track.tiles()].map((t) => [t.x, t.y, t.piece.kind, t.piece.cls]).sort(),
    roads: sorted(builder.roads.list()),
    stations: sorted(builder.stations.map((s) => [s.def.id, s.x, s.y])),
    decor: sorted([...builder.decor.values()].map((d) => [d.id, d.x, d.y])),
    bores: builder.boresToJSON(),
  });
}
/** Track, a road, a house, a station and a dug tile around (10, 10). */
function build(w: World) {
  const b = w.builder;
  for (let x = 6; x <= 16; x++)
    expect(b.placeTrack(x, 10, { kind: 'straight', cls: 'branch' }, 1)).toBe(true);
  expect(b.placeRoad(10, 11)).toBe(true);
  expect(b.placeDecor(11, 11, 'townhouse', 0)).toBeTruthy();
  station(w, 'warehouse', 9, 9);
  b.underground.dig(12, 12, 1);
  w.map.groundLevel![10 * SIZE + 5] = 1;
}
const drag = (w: World, terrain: Terrain) => {
  for (let x = 8; x <= 13; x++) w.editor.paint(x, 10, terrain);
  w.editor.endStroke();
};

describe('a brush stroke', () => {
  it('is one step, from press to release, taken back and done again whole', () => {
    const w = editorWorld();
    w.commands.act(() => build(w));
    const before = stands(w);
    w.editor.dirty = false;
    drag(w, Terrain.Water);
    const after = stands(w);
    expect(after).not.toBe(before);
    expect(w.editor.dirty).toBe(true);
    expect(w.commands.history.undoLabel).toBe(STR.history.painted);
    expect(w.commands.history.undo()).toEqual({ ok: true });
    expect(stands(w)).toBe(before);
    expect(w.commands.history.redo()).toEqual({ ok: true });
    expect(stands(w)).toBe(after);
    // and the step under it is still there
    w.commands.history.undo();
    w.commands.history.undo();
    expect(w.track.get(8, 10)).toBeUndefined();
  });

  it('is a step of its own at each press, and none where nothing changes', () => {
    const w = editorWorld(),
      plain = stands(w);
    drag(w, Terrain.Sand);
    const one = stands(w);
    drag(w, Terrain.Water);
    drag(w, Terrain.Water);
    w.commands.history.undo();
    expect(stands(w)).toBe(one);
    w.commands.history.undo();
    expect(stands(w)).toBe(plain);
    expect(w.commands.history.canUndo).toBe(false);
  });
});

describe('filling the map', () => {
  it('is one step too', () => {
    const w = editorWorld();
    w.commands.act(() => build(w));
    const before = stands(w);
    w.editor.fillAll(Terrain.Sand);
    expect(w.builder.stations).toEqual([]);
    const after = stands(w);
    expect(w.commands.history.undo()).toEqual({ ok: true });
    expect(stands(w)).toBe(before);
    expect(w.commands.history.redo()).toEqual({ ok: true });
    expect(stands(w)).toBe(after);
  });

  it('asks first where something is built or painted, and not on a bare map', async () => {
    for (const [work, asked] of [
      [() => {}, 0],
      [(w: World) => void build(w), 1],
      [(w: World) => void (w.map.terrain[40] = Terrain.Water), 1],
    ] as const)
      for (const answer of [false, true]) {
        const w = editorWorld();
        work(w);
        w.editor.dirty = false;
        const before = stands(w),
          confirm = vi.fn(async () => answer);
        await fillAsked(w.editor, { confirm }, Terrain.Sand);
        expect(confirm).toHaveBeenCalledTimes(asked);
        expect(stands(w) === before).toBe(!!asked && !answer);
      }
  });
});

describe('another level imported', () => {
  it('asks first over unsaved work, and opens at once over none', async () => {
    const other = JSON.stringify(levelFromMap(editorWorld().map, 'other'));
    for (const dirty of [false, true])
      for (const answer of [false, true]) {
        const open = vi.fn(),
          confirm = vi.fn(async () => answer);
        expect(importOver({ dirty }, { confirm }, other, open)).toBe(true);
        await new Promise((done) => setTimeout(done));
        expect(confirm).toHaveBeenCalledTimes(dirty ? 1 : 0);
        expect(open).toHaveBeenCalledTimes(!dirty || answer ? 1 : 0);
      }
    const confirm = vi.fn(async () => true);
    for (const text of ['not json', '{}'])
      expect(importOver({ dirty: true }, { confirm }, text, vi.fn())).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('a removal', () => {
  it('says nothing of a refund where building is free', () => {
    const free = removedTip(true, 'Demolished', {}, null);
    expect(free).toBe(STR.history.removedFree('Demolished'));
    expect(free).not.toContain('efund');
    expect(removedTip(false, 'Demolished', {}, null)).toBe(
      STR.history.removed('Demolished', '', null),
    );
  });
});
