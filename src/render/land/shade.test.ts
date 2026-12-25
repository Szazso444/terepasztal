import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../../engine/atlas';
import { emptyMap } from '../../world/mapgen';
import { Terrain } from '../../world/tiles';
import { POOL_SIZE, ShadePainter } from './shade';
import { Undergrowth } from './undergrowth';

const POOL = [100, 60, 30, 16, 0.5, 0.6, 0.7, 0.6];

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
