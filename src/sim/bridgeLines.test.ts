import { describe, it, expect, beforeEach, vi } from 'vitest';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph, TRACK_CLASSES, type TrackClass, type TrackItem } from '../world/track';
import { sfx } from '../engine/audio';
import { Builder, type LinePiece } from './build';
import { BUILDING_DEFS, buildingDef } from './buildings';
import { bridgeCarries, bridgesCarrying } from './bridges';
import { Economy } from './economy';
import { rules, DEFAULT_RULES } from './rules';
import { STR } from '../strings';
import { storeWith } from '../testing/storeFixtures';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  vi.mocked(sfx).mockClear();
});

// A Trunk Line runs only on a stone bridge: the bridge's own data says which line is the heaviest
// it carries (`bridge.maxLine`), and the builder, the dragged line and the Upgrade tool all ask it.

const ROW = 8;
const trunk = (kind: 'straight' = 'straight'): TrackItem => ({ kind, cls: 'trunk' });

/** A grass world in the Electric Age, where the Trunk Line is open, with stock for bridges. */
function world() {
  const size = 24;
  const map = emptyMap(4242, size, size, Terrain.Grass),
    track = new TrackGraph(size, size),
    { stores, depot: stock } = storeWith({}, { x: size / 2, y: size / 2 }),
    economy = new Economy();
  economy.tier = 2;
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(map, regions, track, economy, stores);
  for (const k of ['wood', 'stone', 'iron']) stock.amounts.set(k, 10000);
  return { map, track, builder, economy, stock };
}
type World = ReturnType<typeof world>;

/** A platform of `id` at (x, ROW). */
function deck(w: World, x: number, id: string) {
  expect(w.builder.placeBuilding(x, ROW, id), `${id} at ${x}`).not.toBeNull();
}
const ew = (x: number, cls: TrackClass): LinePiece => ({
  kind: 'track',
  x,
  y: ROW,
  item: { kind: 'straight', cls },
  rot: 1,
});
const platform = (x: number, defId: string): LinePiece => ({
  kind: 'platform',
  x,
  y: ROW,
  defId,
});
/** The wooden bridge's message for the Trunk Line. */
const WOOD_REFUSES_TRUNK = STR.build.bridgeLine(STR.toolbar.trackClass.trunk, 'Wooden Bridge', [
  'Stone Bridge',
]);

describe('what a bridge carries', () => {
  it('says in its data the heaviest line it carries: wood stops at the Main Line, stone has no limit', () => {
    expect(buildingDef('bridge_wood').bridge?.maxLine).toBe('main');
    expect(buildingDef('bridge_stone').bridge?.maxLine).toBeUndefined();
  });

  it('carries every line but the Trunk Line on wood, and every line on stone', () => {
    const wood = buildingDef('bridge_wood').bridge;
    const stone = buildingDef('bridge_stone').bridge;
    for (const c of TRACK_CLASSES) {
      expect(bridgeCarries(wood, c), `wood, ${c}`).toBe(c !== 'trunk');
      expect(bridgeCarries(stone, c), `stone, ${c}`).toBe(true);
    }
    expect(bridgesCarrying('trunk').map((b) => b.id)).toEqual(['bridge_stone']);
    expect(bridgesCarrying('main').map((b) => b.id)).toEqual(['bridge_wood', 'bridge_stone']);
  });

  it('limits the standard network only, and carries everything it names no limit for', () => {
    const lightest = { material: 'wood' as const, capacity: 1, maxLine: 'branch' };
    expect(bridgeCarries(lightest, 'branch')).toBe(true);
    expect(bridgeCarries(lightest, 'main')).toBe(false);
    expect(bridgeCarries(lightest, 'trunk')).toBe(false);
    for (const c of ['narrow', 'maglev', 'hyperloop'] as const)
      expect(bridgeCarries(lightest, c), c).toBe(true);
    // a name that is no line limits nothing
    expect(bridgeCarries({ ...lightest, maxLine: 'nowhere' }, 'trunk')).toBe(true);
    expect(bridgeCarries(undefined, 'trunk')).toBe(true);
  });

  it('is what every bridge of the data does', () => {
    for (const b of BUILDING_DEFS.filter((d) => d.bridge))
      for (const c of TRACK_CLASSES)
        expect(bridgeCarries(b.bridge, c), `${b.id}, ${c}`).toBe(
          b.bridge?.maxLine !== 'main' || c !== 'trunk',
        );
  });
});

describe('laying track on a platform', () => {
  it('refuses a Trunk Line piece on a wooden bridge, and says what it needs', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    const c = w.builder.checkTrack(10, ROW, trunk(), 1);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(WOOD_REFUSES_TRUNK);
    expect(c.reason).toContain(STR.toolbar.trackClass.trunk);
    expect(w.builder.placeTrack(10, ROW, trunk(), 1)).toBe(false);
    expect(w.track.has(10, ROW)).toBe(false);
  });

  it('lays a Trunk Line piece on a stone bridge', () => {
    const w = world();
    deck(w, 10, 'bridge_stone');
    expect(w.builder.checkTrack(10, ROW, trunk(), 1).ok).toBe(true);
    expect(w.builder.placeTrack(10, ROW, trunk(), 1)).toBe(true);
    expect(w.track.get(10, ROW)?.cls).toBe('trunk');
  });

  it('lays every other line on a wooden bridge, as it always did', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    for (const cls of ['narrow', 'branch', 'main'] as const) {
      const item: TrackItem = { kind: 'straight', cls };
      expect(w.builder.checkTrack(10, ROW, item, 1).ok, cls).toBe(true);
    }
  });

  it('leaves the same piece on open ground alone', () => {
    const w = world();
    expect(w.builder.checkTrack(10, ROW, trunk(), 1).ok).toBe(true);
  });

  it('refuses a crossing of which one line is the Trunk Line', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    const crossing: TrackItem = { kind: 'crossing', cls: 'branch', cls2: 'trunk' };
    expect(w.builder.checkTrack(10, ROW, crossing, 0).reason).toBe(WOOD_REFUSES_TRUNK);
  });

  it('judges a dragged bridge as a whole: a Trunk Line over wooden platforms is refused', () => {
    const w = world();
    const line = [10, 11, 12].flatMap((x) => [platform(x, 'bridge_wood'), ew(x, 'trunk')]);
    const c = w.builder.checkLine(line);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(WOOD_REFUSES_TRUNK);
    // at the first piece of rail, with the platform before it judged as standing
    expect(c.at).toBe(1);
    expect(w.builder.placeLine(line)).toBe(false);
    expect(w.builder.buildings.size).toBe(0);
    expect(w.track.pieces.size).toBe(0);
  });

  it('lays a dragged Trunk Line bridge of stone, and a Main Line one of wood', () => {
    const w = world();
    const stone = [10, 11, 12].flatMap((x) => [platform(x, 'bridge_stone'), ew(x, 'trunk')]);
    expect(w.builder.checkLine(stone).ok).toBe(true);
    expect(w.builder.placeLine(stone)).toBe(true);
    const wood = [14, 15].flatMap((x) => [platform(x, 'bridge_wood'), ew(x, 'main')]);
    expect(w.builder.placeLine(wood)).toBe(true);
  });
});

describe('the Upgrade tool on a platform', () => {
  it('refuses a Main Line piece on a wooden bridge the way the Trunk Line was refused', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    expect(w.builder.placeTrack(10, ROW, { kind: 'straight', cls: 'main' }, 1)).toBe(true);
    const c = w.builder.checkReclass([{ x: 10, y: ROW }], 'up');
    expect(c.ok).toBe(false);
    expect(c.reason).toBe(WOOD_REFUSES_TRUNK);
    expect(w.builder.reclassTrack([{ x: 10, y: ROW }], 'up')).toBe(false);
    expect(w.track.get(10, ROW)?.cls).toBe('main');
    // the piece stays red for the stroke
    expect(c.left).toEqual([{ x: 10, y: ROW }]);
  });

  it('upgrades a Main Line piece on a stone bridge, and a Branch Line piece on a wooden one', () => {
    const w = world();
    deck(w, 10, 'bridge_stone');
    deck(w, 12, 'bridge_wood');
    expect(w.builder.placeTrack(10, ROW, { kind: 'straight', cls: 'main' }, 1)).toBe(true);
    expect(w.builder.placeTrack(12, ROW, { kind: 'straight', cls: 'branch' }, 1)).toBe(true);
    expect(w.builder.reclassTrack([{ x: 10, y: ROW }], 'up')).toBe(true);
    expect(w.track.get(10, ROW)?.cls).toBe('trunk');
    expect(w.builder.reclassTrack([{ x: 12, y: ROW }], 'up')).toBe(true);
    expect(w.track.get(12, ROW)?.cls).toBe('main');
  });

  it('keeps a Trunk Line already standing on a wooden bridge, and lets it be lowered', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    // as an older save holds it: track that was laid before the rule
    w.track.place(10, ROW, 'straight', 1, 'trunk');
    expect(w.track.get(10, ROW)?.cls).toBe('trunk');
    // standing already: a dragged line over it is not refused for it
    expect(w.builder.checkLine([ew(10, 'trunk')]).ok).toBe(true);
    // nothing converts it up, and downgrading is free
    expect(w.builder.checkReclass([{ x: 10, y: ROW }], 'up').ok).toBe(false);
    const down = w.builder.checkReclass([{ x: 10, y: ROW }], 'down');
    expect(down.ok).toBe(true);
    expect(w.builder.reclassTrack([{ x: 10, y: ROW }], 'down')).toBe(true);
    expect(w.track.get(10, ROW)?.cls).toBe('main');
    // and once lowered it cannot go back up on that bridge
    expect(w.builder.checkReclass([{ x: 10, y: ROW }], 'up').reason).toBe(WOOD_REFUSES_TRUNK);
  });

  it('one platform placed by itself takes the place of a weaker one, of no other', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    expect(w.builder.placeBuilding(10, ROW, 'bridge_wood')).toBeNull();
    expect(w.builder.placeBuilding(10, ROW, 'bridge_stone')).not.toBeNull();
    expect(w.builder.buildingAt(10, ROW)?.id).toBe('bridge_stone');
    expect(w.builder.placeBuilding(10, ROW, 'bridge_wood')).toBeNull();
    expect(w.builder.buildingAt(10, ROW)?.id).toBe('bridge_stone');
  });

  it('a line of stone platforms over a wooden bridge rebuilds it, rail and height kept', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    w.builder.buildingAt(10, ROW)!.deck = 2;
    w.track.place(10, ROW, 'straight', 1, 'main');
    const stone = { kind: 'platform', x: 10, y: ROW, defId: 'bridge_stone' } as const;
    // the rail of a heavier line is judged on the bridge as rebuilt
    expect(w.builder.checkLine([stone]).ok).toBe(true);
    expect(w.builder.placeLine([stone])).toBe(true);
    expect(w.builder.buildingAt(10, ROW)).toMatchObject({ id: 'bridge_stone', deck: 2 });
    expect(w.track.get(10, ROW)?.cls).toBe('main');
    expect(w.builder.checkReclass([{ x: 10, y: ROW }], 'up').ok).toBe(true);
    // the weaker bridge never takes the stronger one's place
    const wood = { ...stone, defId: 'bridge_wood' };
    expect(w.builder.checkLine([wood]).steps[0]).toMatchObject({ ok: true, skip: true });
    expect(w.builder.placeLine([wood])).toBe(true);
    expect(w.builder.buildingAt(10, ROW)?.id).toBe('bridge_stone');
  });
});

describe('strengthening a bridge', () => {
  it('strengthens every platform that is connected, for the price of all of them', () => {
    const w = world();
    for (const x of [10, 11, 12, 15]) deck(w, x, 'bridge_wood');
    const b = w.builder.bridgeAt(11, ROW)!,
      one = w.builder.canUpgradeBuilding(b).cost,
      all = w.builder.bridgeUpgrade(b);
    expect(all.platforms.map((p) => p.x).sort()).toEqual([10, 11, 12]);
    expect(Object.keys(one).length).toBeGreaterThan(0);
    for (const [k, v] of Object.entries(one)) expect(all.cost[k], k).toBe(v * 3);
    expect(w.builder.upgradeBridge(b)).toBe(true);
    expect([10, 11, 12, 15].map((x) => !!w.builder.bridgeAt(x, ROW)!.work)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('strengthens none of it when the stock is short of the whole', () => {
    const w = world();
    for (const x of [10, 11, 12]) deck(w, x, 'bridge_wood');
    const b = w.builder.bridgeAt(11, ROW)!,
      one = w.builder.canUpgradeBuilding(b).cost,
      k = Object.keys(one)[0];
    w.stock.amounts.set(k, one[k] * 2);
    expect(w.builder.canUpgradeBuilding(b).ok).toBe(true);
    expect(w.builder.bridgeUpgrade(b).ok).toBe(false);
    expect(w.builder.upgradeBridge(b)).toBe(false);
    expect([10, 11, 12].some((x) => w.builder.bridgeAt(x, ROW)!.work)).toBe(false);
  });
});

describe('the rule in both languages', () => {
  it('names the line, the bridge and the bridge it needs', () => {
    expect(WOOD_REFUSES_TRUNK).toContain('Trunk Line');
    expect(WOOD_REFUSES_TRUNK).toContain('Wooden Bridge');
    expect(WOOD_REFUSES_TRUNK).toContain('Stone Bridge');
    // with no bridge that carries it, it still says no
    expect(STR.build.bridgeLine('Trunk Line', 'Wooden Bridge', [])).not.toContain('needs');
  });

  it('refuses the piece turned either way', () => {
    const w = world();
    deck(w, 10, 'bridge_wood');
    for (const rot of [0, 1])
      expect(w.builder.checkTrack(10, ROW, trunk(), rot).reason, `rot ${rot}`).toBe(
        WOOD_REFUSES_TRUNK,
      );
  });
});
