import { Matrix } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import birds from '../../public/assets/land_birds.json';
import { Biome, Terrain } from '../world/tiles';
import { SOARERS, birdMatrix, soarAt, soarerAt, wingAt } from './soaring';
import type { Land } from './wildlifeRules';

const land = (terrain: number, biome: number): Land => ({
  w: 1,
  h: 1,
  seed: 5,
  originX: 0,
  originY: 0,
  terrain: new Uint8Array([terrain]),
  biome: new Uint8Array([biome]),
});

describe('the birds that circle over the land', () => {
  it('has a picture for every bird of the table, and a share that is one', () => {
    for (const { share, birds: list } of Object.values(SOARERS)) {
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThanOrEqual(1);
      for (const b of list) {
        expect(birds.frames).toHaveProperty([`land_birds/${b.bird}`]);
        expect(b.count[0]).toBeLessThanOrEqual(b.count[1]);
      }
    }
  });

  it('gives each land its own: vultures to the mesa, never by night, owls only then', () => {
    const seen = (terrain: number, biome: number, night: boolean) =>
      new Set(
        Array.from(
          { length: 100 },
          (_, k) => soarerAt(land(terrain, biome), 0, 0, k / 100, night)?.bird,
        ),
      );
    expect(seen(Terrain.Sand, Biome.Mesa, false)).toContain('vulture');
    expect([...seen(Terrain.Sand, Biome.Mesa, true)]).toEqual([undefined]);
    expect(seen(Terrain.Grass, Biome.Plains, false)).not.toContain('vulture');
    expect(seen(Terrain.Forest, Biome.Forest, false)).not.toContain('owl');
    expect(seen(Terrain.Forest, Biome.Forest, true)).toContain('owl');
    // rock has the mountains' birds in any land but the red one
    expect(seen(Terrain.Rock, Biome.Plains, false)).toContain('eagle');
    expect(soarerAt(land(Terrain.Grass, Biome.Plains), 4, 0, 0, false)).toBeNull();
  });

  it('flies head first: the top of the picture points where the bird is going', () => {
    const m = new Matrix();
    for (const [vx, vy] of [
      [1, 0],
      [0, 1],
      [-0.4, 0.3],
      [0.2, -0.6],
    ]) {
      birdMatrix(vx, vy, 0.5, 1, 0, 0, m);
      const up = m.apply({ x: 0, y: -1 });
      expect(up.x * vy - up.y * vx).toBeCloseTo(0, 6);
      expect(up.x * vx + up.y * vy).toBeGreaterThan(0);
      // a picture, not its mirror image
      expect(m.a * m.d - m.b * m.c).toBeGreaterThan(0);
    }
  });

  it('goes on without a jump and stays near its place', () => {
    const a = { x: 0, y: 0 },
      b = { x: 0, y: 0 };
    for (const { birds: list } of Object.values(SOARERS))
      for (const s of list)
        for (let t = 0; t < 60; t += 1.7) {
          soarAt(s, 77, 1, t, a);
          soarAt(s, 77, 1, t + 1 / 60, b);
          expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan((s.speed * 2.5) / 60);
          expect(Math.hypot(a.x, a.y)).toBeLessThan(s.radius * 2.5);
          const wing = wingAt(s, 0.3, t);
          expect(wing.span).toBeGreaterThan(0.7);
          expect(wing.span).toBeLessThanOrEqual(1);
        }
  });
});
