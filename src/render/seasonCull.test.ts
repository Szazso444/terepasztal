import { describe, expect, it } from 'vitest';
import { Container, Rectangle, Sprite, Texture, TextureSource, type Mesh } from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { Rng } from '../engine/rng';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { WorldRenderer } from './worldRenderer';

const SOURCE = new TextureSource({ width: 1024, height: 1024 });
const FRAME: FrameInfo = {
  image: undefined as never,
  texture: new Texture({ source: SOURCE, frame: new Rectangle(0, 0, 64, 32) }),
  anchorX: 0.5,
  anchorY: 0.5,
  w: 64,
  h: 32,
};
const ATLAS = { has: () => true, get: () => FRAME } as unknown as AtlasRegistry;

/** What the tests reach into. */
interface Inside {
  trackSprites: Map<number, Sprite>;
  trackMeshes: Map<number, Mesh>;
  decks: Map<number, Sprite>;
  shedSprites: Map<number, Sprite>;
  groundSprites: Sprite[];
  groundBlocks: Map<Container, number[]>;
  structureLines: Map<string, { sprites: Sprite[] }>;
  owedTrack: Map<Container, number>;
  staleGround: Set<Container>;
  followLines(): void;
  tintShownGround(): void;
  refreshDeck(x: number, y: number): void;
}
const inside = (w: WorldRenderer) => w as unknown as Inside;

const SIDE = 64;

/** A world of 64 x 64 tiles, all revealed, with water in it and rails that can climb. */
function world() {
  const map = emptyMap(1, SIDE, SIDE);
  for (let x = 0; x < SIDE; x++) map.terrain[20 * SIDE + x] = Terrain.Water;
  const w = new WorldRenderer(ATLAS, map, new RegionState(map, 99));
  // no paint workers start under Node: as if they ran, so that a sloped rail is a mesh
  Object.defineProperty(w.landscape, 'failed', { get: () => false });
  return w;
}

function render(w: WorldRenderer, x: number, y: number, zoom: number) {
  w.root.position.set(x, y);
  w.root.scale.set(zoom);
  w.root.onRender!({ screen: new Rectangle(0, 0, 800, 600) } as never);
}

/** A change made alike to both worlds: each draws the same numbers. */
function edit(rng: Rng, w: WorldRenderer) {
  const x = rng.int(0, 39),
    y = rng.int(0, 39),
    colour = () => rng.pick([0xffffff, 0x808080, 0xc0ffc0, rng.int(0, 0xffffff)]),
    op = rng.int(0, 11);
  if (op <= 1)
    w.setTrack(x, y, rng.chance(0.15) ? null : `track/straight_regular_${rng.int(0, 1)}`);
  else if (op === 2) w.setTrackNight(rng.range(0, 1));
  else if (op === 3) w.setTrackTint(x, y, colour());
  else if (op === 4) w.setSeasonTint(colour(), colour(), 0);
  else if (op === 5) {
    const beds = new Map<number, { axis: 'x' | 'y'; flat: boolean; spans: never[] }>();
    for (let i = 0; i < 400; i++)
      if (rng.chance(0.2))
        beds.set((i % 20) * SIDE + Math.floor(i / 20), {
          axis: 'y',
          flat: false,
          spans: [{ from: 0, to: 63, a: 0, b: rng.int(0, 2) }] as never,
        });
    w.setRailBeds(beds);
  } else if (op === 6)
    w.setStructureLine(
      `station:${rng.int(0, 3)}`,
      [
        { x, y },
        { x: x + 1, y },
      ],
      x,
      y,
    );
  else if (op === 7) w.wearChanged([{ x, y }]);
  else if (op === 8)
    w.setShedRails(
      [{ x, y }],
      rng.chance(0.3) ? [] : [{ x, y, frame: 'track/straight_regular_0' } as never],
    );
  else if (op === 9)
    w.previewTrack(rng.chance(0.3) ? [] : [{ x, y, frame: 'track/straight_regular_1' }], colour());
  // the painted landscape comes over the ground, or goes
  else if (op === 10) w.ground.visible = rng.chance(0.4);
  else w.setTrackNight(rng.range(0, 1));
}

describe('a night step over the track and a season over the ground', () => {
  it('tint every drawn piece as a world that writes them all does', () => {
    let compared = 0,
      behind = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const mine = world(),
        all = world(),
        rngs = [new Rng(seed), new Rng(seed)],
        camera = new Rng(seed + 500);
      const both = (f: (rng: Rng, w: WorldRenderer) => void) => {
        f(rngs[0], mine);
        f(rngs[1], all);
      };
      both((rng, w) => {
        for (let i = 0; i < 500; i++)
          w.setTrack(rng.int(0, 39), rng.int(0, 39), 'track/straight_regular_0');
      });
      let at = { x: 400, y: 0, zoom: 1 };
      render(mine, at.x, at.y, at.zoom);
      for (let frame = 0; frame < 120; frame++) {
        if (camera.chance(0.3))
          at = {
            x: camera.range(-900, 1700),
            y: camera.range(-1800, 300),
            zoom: camera.pick([0.5, 1, 2]),
          };
        for (let k = camera.int(0, 3); k > 0; k--) both(edit);
        // as `animate` does, each frame
        for (const w of [mine, all]) {
          inside(w).followLines();
          if (w.ground.visible) inside(w).tintShownGround();
        }
        render(mine, at.x, at.y, at.zoom);
        const a = inside(mine),
          b = inside(all);
        const same = (p: Container & { tint: unknown }, q: typeof p, what: string) => {
          if (p.culled) {
            if (p.tint !== q.tint) behind++;
            return;
          }
          compared++;
          if (p.tint !== q.tint)
            expect([seed, frame, what, p.tint]).toEqual([seed, frame, what, q.tint]);
        };
        for (const key of ['trackSprites', 'trackMeshes', 'decks', 'shedSprites'] as const)
          for (const [i, s] of a[key]) same(s, b[key].get(i)!, `${key} ${i}`);
        for (const [id, line] of a.structureLines)
          line.sprites.forEach((s, k) => same(s, b.structureLines.get(id)!.sprites[k], id));
        if (mine.ground.visible)
          for (const [block, tiles] of a.groundBlocks)
            if (!block.culled)
              for (const i of tiles) {
                compared++;
                const p = a.groundSprites[i].tint,
                  q = b.groundSprites[i].tint;
                if (p !== q) expect([seed, frame, i, p]).toEqual([seed, frame, i, q]);
              }
      }
    }
    // the runs do draw, and do leave culled pieces behind
    expect(compared).toBeGreaterThan(50000);
    expect(behind).toBeGreaterThan(5000);
  });

  it('write no culled piece at a night step, and no ground that is not drawn', () => {
    const w = world(),
      a = inside(w);
    for (let x = 0; x < 40; x++) w.setTrack(x, 10, 'track/straight_regular_0');
    render(w, 400, 0, 2);
    const hidden = [...a.trackSprites.values()].filter((s) => s.culled),
      before = hidden.map((s) => s.tint);
    expect(hidden.length).toBeGreaterThan(10);
    w.setTrackNight(1);
    expect(hidden.map((s) => s.tint)).toEqual(before);
    expect(a.owedTrack.size).toBe(hidden.length);
    w.ground.visible = false;
    const ground = a.groundSprites.map((s) => s.tint);
    w.setSeasonTint(0x80a040, 0xffffff, 0);
    expect(a.groundSprites.map((s) => s.tint)).toEqual(ground);
    expect(a.staleGround.size).toBe(a.groundBlocks.size);
  });
});
