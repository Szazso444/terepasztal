import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../engine/audio';
import { Builder } from '../sim/build';
import { rules, DEFAULT_RULES } from '../sim/rules';
import { Economy } from '../sim/economy';
import { storeWith } from '../testing/storeFixtures';
import { RegionState } from '../world/regions';
import { emptyMap } from '../world/mapgen';
import { CLASS_N, TrackGraph } from '../world/track';
import { Terrain } from '../world/tiles';
import { bridgeDrag, bridgePieces } from './bridgeDrag';
import { bridgeGhostTiles, dragDecks, texturedBridge } from './placedPicture';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));
beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  vi.mocked(sfx).mockClear();
});

// The Bridge tool's ghost and the bridge a release places are two descriptions of one thing. The
// invariant: for any stretch a player can drag, the tiles the ghost is drawn from are, one by one,
// the tiles `Game` hands the renderer for the platforms the release lays.

const SIZE = 32;
const POND = { from: 10, to: 14 };

/** Grass with a 5x5 pond at 10..14, and stock for every bridge. */
function world() {
  const map = emptyMap(4242, SIZE, SIZE, Terrain.Grass),
    track = new TrackGraph(SIZE, SIZE),
    { stores, depot: stock } = storeWith({}, { x: SIZE / 2, y: SIZE / 2 }),
    economy = new Economy();
  economy.tier = 2;
  for (let y = POND.from; y <= POND.to; y++)
    for (let x = POND.from; x <= POND.to; x++) map.terrain[y * map.w + x] = Terrain.Water;
  const regions = new RegionState(map);
  for (let i = 0; i < regions.unlocked.length; i++) regions.own(i);
  const builder = new Builder(map, regions, track, economy, stores);
  for (const k of ['wood', 'stone', 'iron']) stock.amounts.set(k, 100000);
  return { builder, track };
}

/** `len` tiles along an axis from (x, y), the way the drag lists them: first the one pressed. */
function stretch(x: number, y: number, len: number, rot: 0 | 1, back: boolean) {
  const tiles = Array.from({ length: len }, (_, i) => ({
    x: x + (rot === 1 ? i : 0),
    y: y + (rot === 0 ? i : 0),
    rot,
  }));
  return back ? tiles.reverse() : tiles;
}

const CASES = [
  // across the pond and out over both banks
  { name: 'over water, east-west', x: 8, y: 12, rot: 1 as const },
  { name: 'over water, north-south', x: 12, y: 8, rot: 0 as const },
  // a viaduct on land, nowhere near water
  { name: 'on land, east-west', x: 20, y: 24, rot: 1 as const },
  { name: 'on land, north-south', x: 24, y: 18, rot: 0 as const },
  // one end in the pond, the rest on the bank
  { name: 'from the bank into the water', x: 13, y: 12, rot: 1 as const },
];

/** The ghost of a drag, and the platforms it is drawn from. */
const ghostOf = (
  w: ReturnType<typeof world>,
  line: ReturnType<typeof stretch>,
  id: string,
  lanes = 1,
) => {
  const tiles = bridgeDrag(w.builder, line, lanes),
    decks = dragDecks(tiles, id);
  return {
    tiles,
    decks,
    ghost: bridgeGhostTiles(w.builder, decks),
    pieces: bridgePieces(tiles, id),
  };
};

describe('the Bridge tool ghost is the bridge the release places', () => {
  for (const id of ['bridge_wood', 'bridge_stone'])
    for (const c of CASES)
      for (const lanes of [1, 2, 4])
        for (const len of [2, 3, 5])
          for (const back of [false, true])
            it(`${id}, ${c.name}, ${len} tiles, ${lanes} tracks${back ? ', dragged backwards' : ''}`, () => {
              const w = world(),
                { tiles, decks, ghost, pieces } = ghostOf(
                  w,
                  stretch(c.x, c.y, len, c.rot, back),
                  id,
                  lanes,
                );
              expect(tiles).toHaveLength(len * lanes);
              expect(w.builder.placeLine(pieces)).toBe(true);
              expect(w.builder.buildings.size).toBe(decks.length);
              decks.forEach((d, i) => {
                const b = w.builder.buildingAt(d.x, d.y);
                expect(b, `platform at ${d.x},${d.y}`).toBeTruthy();
                expect(ghost[i], `tile ${d.x},${d.y}`).toEqual(texturedBridge(w.builder, b!));
              });
              // the rail drawn on the ghost, and on the banks, is the rail the release lays
              for (const t of tiles) {
                const piece = w.track.get(t.x, t.y)!;
                expect(piece.cls, `line at ${t.x},${t.y}`).toBe(t.cls);
                expect(piece.links.some((k) => k.includes(t.rot === 1 ? 1 : 0))).toBe(true);
              }
            });

  it('keeps the line of the track it meets: a narrow gauge track beyond the end narrows the ghost', () => {
    const w = world(),
      line = stretch(20, 24, 3, 1, false);
    for (const x of [18, 19]) w.track.place(x, 24, 'straight', 1, 'narrow');
    const { ghost, decks, pieces } = ghostOf(w, line, 'bridge_wood');
    expect(w.builder.placeLine(pieces)).toBe(true);
    decks.forEach((d, i) =>
      expect(ghost[i]).toEqual(texturedBridge(w.builder, w.builder.buildingAt(d.x, d.y)!)),
    );
    expect(ghost.every((t) => t.narrow)).toBe(true);
  });

  for (const id of ['bridge_wood', 'bridge_stone'])
    for (const at of [
      { name: 'water', x: 12, y: 12 },
      { name: 'land', x: 22, y: 22 },
    ])
      it(`a click's ghost is the bare platform it stands: ${id} on ${at.name}`, () => {
        const w = world(),
          ghost = bridgeGhostTiles(w.builder, [{ x: at.x, y: at.y, defId: id, rail: null }]);
        expect(w.builder.placeBuilding(at.x, at.y, id, 0)).not.toBeNull();
        expect(ghost).toEqual([texturedBridge(w.builder, w.builder.buildingAt(at.x, at.y)!)]);
      });

  it('names the piece on a pad, tile by tile, and none on a straight span', () => {
    const w = world(),
      n = CLASS_N.main,
      square = Array.from({ length: n * n }, (_, i) => ({
        x: 10 + (i % n),
        y: 10 + Math.floor(i / n),
      }));
    for (const at of [...square, { x: 10, y: 10 + n }])
      expect(w.builder.placeBuilding(at.x, at.y, 'bridge_wood', 0)).not.toBeNull();
    w.track.place(10, 10, 'switch', 0, 'main');
    w.track.place(10, 10 + n, 'straight', 0, 'main');
    const pieceAt = (x: number, y: number) =>
      texturedBridge(w.builder, w.builder.buildingAt(x, y)!).piece;
    const members = square.filter(({ x, y }) => w.track.get(x, y));
    expect(members.length).toBeGreaterThan(n);
    for (const { x, y } of members)
      expect(pieceAt(x, y)).toMatchObject({
        kind: 'switch',
        cls: 'main',
        rot: 0,
        member: w.track.get(x, y)!.unit!.member,
      });
    expect(pieceAt(10, 10 + n)).toBeUndefined();
  });

  it('draws a span along the drag, in the material of the tool', () => {
    const w = world();
    for (const rot of [0, 1] as const)
      for (const t of ghostOf(w, stretch(8, 12, 4, rot, false), 'bridge_stone').ghost) {
        expect(t.axis).toBe(rot);
        expect(t.material).toBe('stone');
      }
  });
});
