// The level editor's bridges and tunnels: built as in play, saved with the level, loaded again
// whole or not at all, undone and redone, and left alone by the terrain brush.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { locoDef } from '../gacha/items';
import { Dir } from '../engine/iso';
import { Commands } from '../sim/commands';
import { Train } from '../sim/trains';
import { isOff } from '../world/below';
import { findPath } from '../world/pathfinding';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { STR } from '../strings';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { planBore } from '../ui/borePlan';
import type { WorldRenderer } from '../render/worldRenderer';
import {
  EDITOR_DRAFT_KEY,
  isLevel,
  levelFromMap,
  loadLevelStretches,
  type LevelData,
} from '../world/level';
import { NO_LEVEL } from '../world/elevation';
import { Terrain } from '../world/tiles';
import { boreColumns, TRACK_CLASSES, type TrackClass } from '../world/track';
import { Editor } from './editor';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => Object.assign(rules, DEFAULT_RULES));

const SIZE = 64,
  ROW = 20;
const drawn = { retile: () => {}, setFlattened: () => {} } as unknown as WorldRenderer;

function editorWorld() {
  const w = simWorld({ terrain: 'grass', size: SIZE });
  w.map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL);
  w.builder.free = true;
  w.economy.tier = 5;
  w.regions.unlocked.forEach((_, i) => w.regions.own(i));
  rules.narrowUnlocked = 1;
  const commands = new Commands(w);
  const editor = new Editor(w.map, w.builder, drawn, levelFromMap(w.map, 'test'));
  editor.follow(commands);
  return { ...w, editor, commands };
}
/** A drag as the editor's Bridge or Tunnel lays it: straight along ROW, or with one turn. */
function lay(w: SimWorld, cls: TrackClass, way: 'over' | 'under', turn = false) {
  const trail = Array.from({ length: turn ? 24 : 34 }, (_, i) => ({ x: 10 + i, y: ROW }));
  if (turn) {
    const corner = trail.at(-1)!;
    for (let i = 1; i <= 20; i++) trail.push({ x: corner.x, y: ROW + i });
  }
  const plan = planBore(w.builder, trail, cls, way);
  return { plan, built: () => w.builder.placeBore(plan.path, plan.cls, plan.way) };
}
/** A level's stretches laid into a fresh world, as the game lays them. */
function load(level: LevelData) {
  const w = editorWorld();
  loadLevelStretches(w, level);
  return w;
}
const overFile = (e: Editor): LevelData => JSON.parse(JSON.stringify(e.collect())) as LevelData;

describe('a stretch in a level', () => {
  it.each(
    TRACK_CLASSES.flatMap((c) => [
      [c, 'over' as const],
      [c, 'under' as const],
    ]),
  )('of %s %s comes back whole from the file, and from the editor’s draft', (cls, way) => {
    for (const turn of [false, true]) {
      // the tube runs straight only
      if (turn && cls === 'hyperloop') continue;
      const w = editorWorld(),
        { plan, built } = lay(w, cls, way, turn);
      expect(plan.reason, `turn ${turn}`).toBeUndefined();
      expect(built()).toBe(true);
      const file = overFile(w.editor);
      expect(isLevel(file)).toBe(true);
      expect(file.bores).toEqual(w.builder.boresToJSON());
      // its pieces are no track of the level's: an older build reads the rest and passes these by
      expect(file.track).toEqual([]);
      const again = load(file);
      expect(again.builder.boresToJSON()).toEqual(w.builder.boresToJSON());
      expect(overFile(again.editor).bores).toEqual(file.bores);
      const store = new Map<string, string>();
      vi.stubGlobal('sessionStorage', {
        setItem: (k: string, v: string) => store.set(k, v),
      });
      w.editor.saveDraft();
      expect((JSON.parse(store.get(EDITOR_DRAFT_KEY)!) as LevelData).bores).toEqual(file.bores);
      vi.unstubAllGlobals();
    }
  });

  it('of a bridge over a bridge keeps its tier', () => {
    const w = editorWorld();
    expect(lay(w, 'branch', 'over').built()).toBe(true);
    const across = Array.from({ length: 40 }, (_, i) => ({ x: 27, y: i + 1 }));
    const plan = planBore(w.builder, across, 'branch', 'over');
    expect(plan.reason).toBeUndefined();
    expect(w.builder.placeBore(plan.path, plan.cls, plan.way)).toBe(true);
    expect(w.builder.bores.map((b) => b.tier ?? 1)).toEqual([1, 2]);
    expect(load(overFile(w.editor)).builder.boresToJSON()).toEqual(w.builder.boresToJSON());
  });

  it('is absent from an older level, which loads as before', () => {
    const w = editorWorld();
    const file = overFile(w.editor);
    delete file.bores;
    expect(isLevel(file)).toBe(true);
    expect(load(file).builder.bores).toEqual([]);
  });

  it('that is damaged in the file is left out whole, the sound one kept', () => {
    const w = editorWorld();
    expect(lay(w, 'main', 'under').built()).toBe(true);
    const good = overFile(w.editor).bores![0];
    const bad = [
      { ...good, path: good.path.filter((_, i) => i !== 9) },
      { ...good, way: 'sideways' },
      { ...good, way: 'over', rise: 'high' },
      { ...good, tier: 7 },
      { ...good, cls: 'canal' },
      { ...good, path: good.path.map((p, i) => (i === 9 ? [p[0], p[1] + 3, p[2], p[3]] : p)) },
      null,
    ];
    for (const b of bad) {
      const again = load({ ...overFile(w.editor), bores: [b] as LevelData['bores'] });
      expect(again.builder.bores, JSON.stringify(b)?.slice(0, 60)).toEqual([]);
      expect([...again.track.tiles()]).toEqual([]);
    }
    const mixed = load({ ...overFile(w.editor), bores: [bad[0], good] as LevelData['bores'] });
    expect(mixed.builder.bores).toHaveLength(1);
  });
});

describe('unsaved work', () => {
  it('is marked by building, demolishing, undo and redo, and by nothing else', () => {
    const w = editorWorld(),
      { editor, commands, builder } = w;
    expect(editor.dirty).toBe(false);
    const marks = (what: string, act: () => unknown) => {
      editor.dirty = false;
      act();
      expect(editor.dirty, what).toBe(true);
    };
    const rail = () => builder.placeTrack(10, 40, { kind: 'straight', cls: 'branch' }, 1);
    marks('building', () => commands.act(rail));
    marks('undo', () => commands.history.undo());
    marks('redo', () => commands.history.redo());
    marks('demolishing', () => commands.act(() => builder.removeTrack(10, 40)));
    marks('a stretch', () => commands.act(lay(w, 'branch', 'over').built));
    // a refused piece and an undo with nothing left change nothing
    editor.dirty = false;
    commands.act(() => builder.removeTrack(2, 2));
    while (commands.history.canUndo) commands.history.undo();
    editor.dirty = false;
    expect(commands.history.undo().ok).toBe(false);
    expect(editor.dirty).toBe(false);
  });
});

describe('a level played', () => {
  it('runs a train over its bridge', () => {
    const w = editorWorld(),
      { built } = lay(w, 'branch', 'over');
    expect(built()).toBe(true);
    for (const [from, to] of [
      [2, 9],
      [44, 56],
    ])
      for (let x = from; x <= to; x++)
        expect(w.builder.placeTrack(x, ROW, { kind: 'straight', cls: 'branch' }, 1)).toBe(true);
    const file = overFile(w.editor),
      played = load(file);
    for (const [x, y, kind, rot, cls, cls2] of file.track)
      played.track.place(x, y, kind, rot, cls, cls2);
    const t = new Train([{ uid: 1, def: locoDef('f7'), level: 0 }], 'f7', 1);
    expect(t.spawnAt(played.track, 6, ROW, Dir.W)).toBe(true);
    t.oil = t.coal = t.water = 1e6;
    const path = findPath(played.track, { x: 6, y: ROW, in: Dir.W }, (x) => x === 54)!;
    expect(path.some((s) => isOff(s.y))).toBe(true);
    const own = t as unknown as {
      setPath(p: typeof path, m: unknown, g: unknown, b: unknown): void;
      trackVersion: number;
    };
    own.setPath(path, played.map, played.track, played.builder);
    own.trackVersion = played.track.version;
    t.state = 'moving';
    played.fleet.trains.push(t);
    let over = false;
    for (let tick = 0; tick < 3000 && (t.headTile?.x ?? 0) < 50; tick++) {
      played.fleet.tick(0.05, tick / 20);
      over ||= isOff(t.headTile?.y ?? 0);
    }
    expect(over).toBe(true);
    expect(t.headTile!.x).toBeGreaterThanOrEqual(50);
  });
});

describe('the editor', () => {
  it.each(['over', 'under'] as const)(
    'undoes and redoes a stretch it built and took down (%s)',
    (way) => {
      const w = editorWorld(),
        { built } = lay(w, 'maglev', way);
      expect(w.commands.act(built)).toBe(true);
      const whole = w.builder.boresToJSON();
      expect(w.commands.history.undo()).toEqual({ ok: true });
      expect(w.builder.bores).toEqual([]);
      expect(w.commands.history.redo()).toEqual({ ok: true });
      expect(w.builder.boresToJSON()).toEqual(whole);
      const [x, y] = whole[0].path[0];
      expect(w.commands.act(() => w.builder.removeTrack(x, y))).toBe(true);
      expect(w.builder.bores).toEqual([]);
      expect(w.commands.history.undo()).toEqual({ ok: true });
      expect(w.builder.boresToJSON()).toEqual(whole);
    },
  );

  it.each(['over', 'under'] as const)(
    'paints no ground under a stretch, or beside it (%s)',
    (way) => {
      const w = editorWorld(),
        { built } = lay(w, 'branch', way);
      expect(built()).toBe(true);
      const stands = JSON.stringify([w.builder.boresToJSON(), [...w.map.terrain]]);
      for (const { x, y } of w.builder.bores.flatMap((b) => boreColumns(b).flat()))
        for (const terrain of [Terrain.Water, Terrain.Mountain, Terrain.Hill]) {
          expect(w.editor.paintRefusal(x, y, terrain)).toBe(STR.editor.stretchHolds);
          w.editor.paint(x, y, terrain);
        }
      // a hill right beside a ramp would tilt the ground under it
      w.editor.brushSize = 1;
      const [x, y] = w.builder.bores[0].path[1];
      expect(w.editor.paintRefusal(x, y + 1, Terrain.Hill)).toBe(STR.editor.stretchHolds);
      w.editor.paint(x, y + 1, Terrain.Hill);
      expect(JSON.stringify([w.builder.boresToJSON(), [...w.map.terrain]])).toBe(stands);
      // ground well away is painted as ever
      expect(w.editor.paintRefusal(20, ROW + 20, Terrain.Water)).toBeNull();
      w.editor.paint(20, ROW + 20, Terrain.Water);
      expect(w.map.terrain[(ROW + 20) * SIZE + 20]).toBe(Terrain.Water);
      // and a map filled anew keeps nothing
      w.editor.fillAll(Terrain.Grass);
      expect(w.builder.bores).toEqual([]);
      expect([...w.track.tiles()]).toEqual([]);
    },
  );
});
