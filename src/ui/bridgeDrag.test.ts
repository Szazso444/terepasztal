import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Builder, type LinePiece } from '../sim/build';
import { Economy } from '../sim/economy';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { storeWith } from '../testing/storeFixtures';
import { NO_LEVEL } from '../world/elevation';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { TrackGraph, type TrackClass } from '../world/track';
import { bridgeDrag, bridgePieces, foldCheck, withBridges } from './bridgeDrag';
import { lineTiles } from './dragPath';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

const SIZE = 32;
/** Rows of a map, `~` water, `#` ground one level up, `.` grass; the rest of the map is grass. */
function world(rows: string[] = [], held = 100000) {
  const map = emptyMap(4242, SIZE, SIZE, Terrain.Grass),
    track = new TrackGraph(SIZE, SIZE),
    { stores, depot: stock } = storeWith({}, { x: SIZE / 2, y: SIZE / 2 }),
    economy = new Economy();
  economy.tier = 5;
  const levels = (map.groundLevel = new Uint8Array(SIZE * SIZE).fill(NO_LEVEL));
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '~') map.terrain[y * SIZE + x] = Terrain.Water;
      if (c === '#') levels[y * SIZE + x] = 1;
    }),
  );
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(map, regions, track, economy, stores);
  for (const k of ['wood', 'stone', 'iron', 'steel', 'concrete']) stock.amounts.set(k, held);
  return { map, builder, track, stock };
}
/** The decks of a drag, a row of `=` (platform) and `-` (rail on the ground) for each lane. */
const picture = (w: ReturnType<typeof world>, a: number[], b: number[], lanes = 1) => {
  const line = lineTiles({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }),
    tiles = bridgeDrag(w.builder, line, lanes);
  return Array.from({ length: lanes }, (_, k) =>
    tiles
      .slice(k * line.length, (k + 1) * line.length)
      .map((t) => (t.deck ? '=' : t.cls ? '-' : '.'))
      .join(''),
  );
};

describe('which tiles of a drag are bridge', () => {
  it('goes from the first water to the last, with rail on the banks', () => {
    const w = world(['..........', '...~~~~...']);
    expect(picture(w, [0, 1], [9, 1])).toEqual(['---====---']);
    expect(picture(w, [9, 1], [0, 1])).toEqual(['---====---']);
  });
  it('runs on over one tile of land, not over two', () => {
    const w = world(['.~~.~~.....', '.~~..~~....']);
    expect(picture(w, [0, 0], [7, 0])).toEqual(['-=====--']);
    expect(picture(w, [0, 1], [7, 1])).toEqual(['-==--==-']);
  });
  it('spans a valley lower than both its ends', () => {
    const w = world(['##......##', '##..~~..##']);
    expect(picture(w, [0, 0], [9, 0])).toEqual(['--======--']);
    expect(picture(w, [0, 1], [9, 1])).toEqual(['--======--']);
    // a line that ends in the valley climbs down to it on the ground
    expect(picture(w, [0, 1], [7, 1])).toEqual(['----==--']);
  });
  it('is a viaduct all along where it meets neither water nor a dip', () => {
    expect(picture(world(), [4, 4], [9, 4])).toEqual(['======']);
  });
  it('gives every track of a wide bridge the same length', () => {
    const w = world(['...~~~~...', '..~~~~....', '....~~~~..']);
    expect(picture(w, [0, 0], [9, 0], 3)).toEqual(['--======--', '--======--', '--======--']);
  });
});

describe('which line a drag lays', () => {
  const classes = (w: ReturnType<typeof world>, lanes: number) =>
    bridgeDrag(w.builder, lineTiles({ x: 2, y: 4 }, { x: 8, y: 4 }), lanes)
      .filter((_, i) => i % 7 === 3)
      .map((t) => t.cls);
  it('each track takes the line it meets, the others that of the nearest', () => {
    const w = world();
    w.track.place(1, 4, 'straight', 1, 'main');
    w.track.place(9, 7, 'straight', 1, 'narrow');
    expect(classes(w, 4)).toEqual(['main', 'main', 'narrow', 'narrow']);
  });
  it('a track that only passes the end crosswise is not met', () => {
    const w = world();
    w.track.place(1, 4, 'straight', 0, 'main');
    expect(classes(w, 1)).toEqual(['branch']);
  });
  it('a bridge laid beside another carries the same line', () => {
    const w = world(['', '', '', '', '...~~~', '...~~~']);
    for (const x of [3, 4, 5]) {
      expect(w.builder.placeBuilding(x, 5, 'bridge_wood')).not.toBeNull();
      w.track.place(x, 5, 'straight', 1, 'main');
    }
    expect(classes(w, 1)).toEqual(['main']);
  });
  it('leaves the track it starts from and ends on as it is', () => {
    const w = world(['', '', '', '', '...~~~']);
    w.track.place(2, 4, 'straight', 1, 'main');
    w.track.place(8, 4, 'straight', 1, 'main');
    expect(picture(w, [2, 4], [8, 4])).toEqual(['.===--.']);
    const tiles = bridgeDrag(w.builder, lineTiles({ x: 2, y: 4 }, { x: 8, y: 4 }));
    expect(w.builder.placeLine(bridgePieces(tiles, 'bridge_wood'))).toBe(true);
    for (let x = 2; x < 8; x++) expect(w.track.connected(x, 4, 1), `joined at ${x}`).toBe(true);
  });
});

describe('the bridge a line of track brings', () => {
  const run = (y: number, x0: number, x1: number, cls: TrackClass = 'main') =>
    lineTiles({ x: x0, y }, { x: x1, y }).map((t): Extract<LinePiece, { kind: 'track' }> => ({
      kind: 'track',
      x: t.x,
      y: t.y,
      item: { kind: 'straight', cls },
      rot: t.rot,
    }));
  it('is of the first kind that carries the line', () => {
    const w = world(['..~~~..']);
    const kinds = (cls: TrackClass) =>
      withBridges(w.builder, run(0, 0, 6, cls)).decks.map((d) => d.defId);
    expect(kinds('main')).toEqual(['bridge_wood', 'bridge_wood', 'bridge_wood']);
    expect(kinds('trunk')).toEqual(['bridge_stone', 'bridge_stone', 'bridge_stone']);
  });
  it('is of the kind it lies beside or goes on from, all of it, where that carries the line', () => {
    const w = world(['..~~~~..', '..~~~~..']);
    expect(w.builder.placeBuilding(5, 1, 'bridge_stone')).not.toBeNull();
    const { decks } = withBridges(w.builder, run(0, 0, 7));
    expect(decks.map((d) => d.defId)).toEqual(Array(4).fill('bridge_stone'));
    const v = world(['..~~~~..', '..~~~~..']);
    expect(v.builder.placeBuilding(5, 1, 'bridge_wood')).not.toBeNull();
    // wood carries no trunk line: the new bridge is stone although wood stands beside it
    expect(withBridges(v.builder, run(0, 0, 7, 'trunk')).decks[0].defId).toBe('bridge_stone');
  });
  it('adds nothing on land or where a platform stands', () => {
    const w = world(['..~~~..']);
    expect(withBridges(w.builder, run(3, 0, 6)).pieces).toHaveLength(7);
    expect(w.builder.placeBuilding(3, 0, 'bridge_wood')).not.toBeNull();
    expect(withBridges(w.builder, run(0, 0, 6)).decks.map((d) => d.x)).toEqual([2, 4]);
  });
  it('is paid and judged with the piece on it', () => {
    const w = world(['..~~~..']),
      track = run(0, 0, 6),
      line = withBridges(w.builder, track),
      whole = w.builder.checkLine(line.pieces),
      told = foldCheck(whole, line.owner, track.length);
    expect(told.steps).toHaveLength(7);
    const sum: Record<string, number> = {};
    for (const s of told.steps)
      for (const [k, v] of Object.entries(s.cost)) sum[k] = (sum[k] ?? 0) + v;
    expect(sum).toEqual(whole.cost);
    expect(told.steps[3].cost.wood).toBeGreaterThan(told.steps[0].cost.wood ?? 0);
    // a refusal points at the piece of track, not at the longer list
    w.track.place(5, 0, 'straight', 0, 'narrow');
    const bad = withBridges(w.builder, track),
      why = foldCheck(w.builder.checkLine(bad.pieces), bad.owner, track.length);
    expect(why.ok).toBe(false);
    expect(why.steps[why.at!].ok).toBe(false);
    expect(track[why.at!].x).toBeGreaterThanOrEqual(4);
  });
});
