import { describe, expect, it } from 'vitest';
import { Terrain } from '../world/tiles';
import { chunkHolds } from './chunkHolds';

describe('chunkHolds water', () => {
  it('is 100 percent only where no tile is dry', () => {
    const terrain = new Uint8Array(1000).fill(Terrain.Water);
    const map = { w: 1000, h: 1, terrain, biome: new Uint8Array(1000) };
    const rect = { x: 0, y: 0, w: 1000, h: 1 };
    expect(chunkHolds(map, rect).water).toBe(100);
    terrain[0] = Terrain.Grass;
    expect(chunkHolds(map, rect).water).toBe(99);
  });
});
