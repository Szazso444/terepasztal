import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../../engine/atlas';
import { emptyMap } from '../../world/mapgen';
import { Terrain } from '../../world/tiles';
import { CAST_FOOT, POOL_SIZE, ShadePainter } from './shade';
import { Undergrowth } from './undergrowth';

const POOL = [100, 60, 30, 16, 0.5, 0.6, 0.7, 0.6, -1];

describe('the pools of shade in the painted ground', () => {
  it('darken the ground inside them, nothing outside, and the same from two pictures', () => {
    const paint = (left: number) => {
      const p = new ShadePainter();
      p.begin(POOL, { left, top: 0, width: 200, height: 120, scale: 1 });
      return (x: number, y: number) => {
        const c = [100, 100, 100];
        p.lay(y * 200 + x - left, c, 1, 0);
        return c;
      };
    };
    const a = paint(0),
      b = paint(40);
    for (const c of a(100, 60)) expect(c).toBeLessThan(90);
    expect(a(135, 60)).toEqual([100, 100, 100]);
    expect(a(100, 80)).toEqual([100, 100, 100]);
    for (let x = 60; x < 150; x += 7) expect(a(x, 58)).toEqual(b(x, 58));
  });

  it('keep each its own colour on one chunk, in whatever order they come, and fade into another', () => {
    const wood = [70, 60, 30, 16, 0.4, 0.45, 0.5, 0.68, 2],
      meadow = [110, 62, 30, 16, 0.7, 0.8, 0.6, 0.54, -1],
      far = [160, 30, 20, 10, 0.7, 0.8, 0.6, 0.54, -1],
      at = { left: 0, top: 0, width: 200, height: 120, scale: 1 },
      paint = (...pools: number[][]) => {
        const p = new ShadePainter();
        p.begin(pools.flat(), at);
        return (x: number, y: number) => {
          const c = [100, 100, 100];
          p.lay(y * 200 + x, c, 1, 0);
          return c;
        };
      },
      all = paint(wood, meadow, far),
      alone = paint(far),
      woodAlone = paint(wood);
    all(160, 30).forEach((v, c) => expect(v).toBeCloseTo(alone(160, 30)[c], 4));
    all(50, 60).forEach((v, c) => expect(v).toBeCloseTo(woodAlone(50, 60)[c], 4));
    for (const other of [paint(far, meadow, wood), paint(meadow, wood, far)])
      for (let y = 10; y < 80; y += 3)
        for (let x = 35; x < 185; x += 3) expect(other(x, y)).toEqual(all(x, y));
    // no line where the one meets the other: no pixel is far from the one before it
    for (let y = 48; y < 76; y++)
      for (let x = 41; x < 145; x++)
        all(x, y).forEach((v, c) => expect(Math.abs(v - all(x - 1, y)[c])).toBeLessThan(9));
  });

  it('begin a cast shade at the foot of its trunk and keep it inside its own measure', () => {
    const [cx, cy, rx, ry] = [100, 60, 40, 18],
      p = new ShadePainter();
    p.begin([cx, cy, rx, -ry, 0.5, 0.6, 0.7, 0.8, -1], {
      ...{ left: 0, top: 0, width: 200, height: 120, scale: 1 },
    });
    const at = (x: number, y: number) => {
      const c = [100, 100, 100];
      p.lay(Math.round(y) * 200 + Math.round(x), c, 1, 0);
      return c[0];
    };
    const foot = [cx + CAST_FOOT[0] * rx, cy + CAST_FOOT[1] * ry];
    // dark from the foot to the crown's middle with no gap, nothing on the light's side
    for (let t = 0.05; t <= 1; t += 0.05)
      expect(at(foot[0] + (cx - foot[0]) * t, foot[1] + (cy - foot[1]) * t)).toBeLessThan(80);
    // no edge of the pool's own square is seen: toward it the shade is gone
    for (let y = 40; y < 80; y++) expect(at(cx + rx - 2, y)).toBeGreaterThan(97);
    for (let y = 40; y < 80; y++) {
      expect(at(foot[0] - 5, y)).toBe(100);
      expect(at(cx + rx, y)).toBeCloseTo(100, 1);
    }
  });

  it('take no shade from a tree of which only the leaves are told', () => {
    const p = new ShadePainter(),
      at = { left: 0, top: 0, width: 200, height: 120, scale: 1 },
      leaves = [100, 60, 30, 16, 0, 0, 0, 0, 3];
    p.begin(leaves, at);
    expect(p.any).toBe(false);
    p.begin([...leaves, ...POOL], at);
    const both = [100, 100, 100],
      alone = [100, 100, 100];
    p.lay(60 * 200 + 100, both, 1, 0);
    p.begin(POOL, at);
    p.lay(60 * 200 + 100, alone, 1, 0);
    expect(both).toEqual(alone);
  });

  it('forget the last picture, and cost nothing on one without', () => {
    const p = new ShadePainter(),
      at = { left: 0, top: 0, width: 200, height: 120, scale: 1 };
    p.begin(POOL, at);
    expect(p.any).toBe(true);
    p.begin(undefined, at);
    expect(p.any).toBe(false);
    p.begin([1000, ...POOL.slice(1)], at);
    const c = [100, 100, 100];
    p.lay(60 * 200 + 100, c, 1, 0);
    expect(c).toEqual([100, 100, 100]);
  });
});

describe('whose pools they are', () => {
  it('gives a chunk those of its own trees and of the next one, and asks for new paint when one goes', () => {
    const atlas = {
        has: () => true,
        get: () => ({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }),
      } as unknown as AtlasRegistry,
      objects = new Container(),
      asked: string[] = [],
      under = new Undergrowth(
        atlas,
        emptyMap(7, 40, 40, Terrain.Grass),
        new Container(),
        objects,
        (x, y) => asked.push(`${x},${y}`),
      ),
      tree = new Sprite(Texture.WHITE);
    objects.addChild(tree);
    tree.scale.set(40);
    under.add(tree, 'props/oak_1', 14, 12);
    expect(under.pools(8, 8, 8, 8)?.length).toBe(POOL_SIZE);
    expect(under.pools(16, 8, 8, 8)?.length).toBe(POOL_SIZE);
    expect(under.pools(24, 24, 8, 8)).toBeUndefined();
    const frames = () => {
      for (let n = 0; n < 40; n++) under.update();
    };
    frames();
    asked.length = 0;
    frames();
    expect(asked).toEqual([]);
    tree.visible = false;
    frames();
    expect(asked).toContain('8,8');
    expect(under.pools(8, 8, 8, 8)).toBeUndefined();
  });
});
