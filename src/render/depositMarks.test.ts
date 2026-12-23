import { afterEach, describe, expect, it, vi } from 'vitest';
import { Graphics, Rectangle, Texture, TextureSource } from 'pixi.js';
import type { AtlasRegistry, FrameInfo } from '../engine/atlas';
import { Dir, ELEV_PX, tileToWorld } from '../engine/iso';
import { emptyMap } from '../world/mapgen';
import { RegionState } from '../world/regions';
import { Terrain } from '../world/tiles';
import { WorldRenderer } from './worldRenderer';

const ANY_FRAME: FrameInfo = {
  image: undefined as never,
  texture: new Texture({
    source: new TextureSource({ width: 64, height: 32 }),
    frame: new Rectangle(0, 0, 64, 32),
  }),
  anchorX: 0.5,
  anchorY: 0.5,
  w: 64,
  h: 32,
};
const ATLAS = { has: () => true, get: () => ANY_FRAME } as unknown as AtlasRegistry;

/** A tile of the start region, and one of a region two rings out, which a new game hides. */
const HOME = { x: 80, y: 80 };
const FAR = { x: 2, y: 2 };

function setup() {
  const map = emptyMap(1, 160, 160);
  for (const t of [HOME, FAR])
    map.props.set(t.y * map.w + t.x, [{ kind: 'oil', variant: 0, ox: 0, oy: 0 }]);
  const regions = new RegionState(map);
  const world = new WorldRenderer(ATLAS, map, regions);
  world.rebuildFog();
  const g = (world as unknown as { depositMarks: Graphics }).depositMarks;
  const poly = vi.spyOn(g, 'poly'),
    clear = vi.spyOn(g, 'clear');
  /** The centres of the diamonds drawn since the last clear. */
  const marks = () => {
    const since = clear.mock.invocationCallOrder.at(-1) ?? 0;
    return poly.mock.calls
      .filter((_, i) => poly.mock.invocationCallOrder[i] > since)
      .map((c) => {
        const p = c[0] as number[];
        return { x: p[0], y: p[1] + 16 };
      });
  };
  return { map, regions, world, clear, marks };
}

describe('deposit marks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leave hidden land unmarked until its region is built, the tool still in hand', () => {
    const { regions, world, marks } = setup();
    world.markDeposits('oil');
    expect(marks()).toEqual([tileToWorld(HOME.x, HOME.y)]);
    regions.own(regions.regionIndex(40, 40));
    world.rebuildFog();
    world.markDeposits('oil');
    expect(marks()).toHaveLength(2);
    expect(marks()).toContainEqual(tileToWorld(FAR.x, FAR.y));
  });

  it('go with a deposit that track clears, and are drawn again only then', () => {
    const { world, clear, marks } = setup();
    world.animate(0);
    world.markDeposits('oil');
    const drawn = clear.mock.calls.length;
    for (let i = 0; i < 5; i++) {
      world.animate(0.2);
      world.markDeposits('oil');
    }
    expect(clear.mock.calls.length).toBe(drawn);
    world.displaceProps(HOME.x, HOME.y, [[Dir.N, Dir.E]]);
    world.markDeposits('oil');
    expect(marks()).toEqual([]);
  });

  it('follow the ground as it is raised and lowered', () => {
    const { map, world, marks } = setup();
    const flat = tileToWorld(HOME.x, HOME.y);
    world.markDeposits('oil');
    for (const [terrain, dz] of [
      [Terrain.Hill, -ELEV_PX],
      [Terrain.Grass, 0],
    ] as const) {
      map.terrain[HOME.y * map.w + HOME.x] = terrain;
      world.retile(HOME.x, HOME.y);
      world.markDeposits('oil');
      expect(marks()).toEqual([{ x: flat.x, y: flat.y + dz }]);
    }
  });
});
