import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../engine/atlas';
import { tileToWorld } from '../engine/iso';
import type { GameMap } from '../world/tiles';
import { AmbientLife, MAX_ANIMALS, MAX_BIRDS, lotOf } from './ambientLife';

describe('ambient life', () => {
  it('is derived from the structure and its salt alone, the same on every run', () => {
    for (const id of ['s1', 'farm-7', 'x'.repeat(40)])
      for (let salt = 0; salt < 20; salt++) {
        const a = lotOf(id, salt);
        expect(a).toBe(lotOf(id, salt));
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(1);
      }
    expect(lotOf('a', 1)).not.toBe(lotOf('b', 1));
  });

  it('keeps its counts small', () => {
    expect(MAX_BIRDS).toBeLessThanOrEqual(14);
    expect(MAX_ANIMALS).toBeLessThanOrEqual(40);
  });

  it('never stands an animal on track, a road, water or off the map, on any seed', () => {
    const atlas = {
      has: () => true,
      get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 1, w: 14, h: 10 }),
    } as unknown as AtlasRegistry;
    for (let seed = 1; seed <= 12; seed++) {
      const W = 40,
        terrain = new Uint8Array(W * W),
        blocked = new Set<number>(),
        row = 8 + ((seed * 7) % 20),
        col = 5 + ((seed * 11) % 30),
        river = ((seed * 3) % 30) + 4;
      // a line of track, a road and a river, each somewhere else on each seed
      for (let i = 0; i < W; i++) {
        blocked.add(row * W + i);
        blocked.add(i * W + col);
        terrain[river * W + i] = 3;
      }
      const map = { w: W, h: W, seed, terrain } as unknown as GameMap;
      const life = new AmbientLife(atlas, new Container(), map, (x, y) => blocked.has(y * W + x));
      let animals = 0;
      for (let f = 0; f < 40; f++) {
        const id = `farm-${seed}-${f}`,
          at = tileToWorld(3 + ((f * 7 + seed) % 34), 3 + ((f * 5 + seed * 2) % 34)),
          body = new Sprite(Texture.EMPTY);
        body.position.set(at.x, at.y);
        life.place(id, body, 'structures/farm_1');
        for (const [x, y] of life.grazerTiles(id)) {
          animals++;
          expect(x >= 0 && y >= 0 && x < W && y < W).toBe(true);
          expect(blocked.has(y * W + x), id).toBe(false);
          expect(terrain[y * W + x], id).not.toBe(3);
        }
      }
      expect(animals).toBeGreaterThan(0);
    }
  });
});
