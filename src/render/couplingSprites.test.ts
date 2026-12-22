import { Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  BAR,
  CouplingSprites,
  HEAD_PX,
  placeBar,
  placeHead,
  type Placement,
} from './couplingSprites';

const fresh = (): Placement => ({ x: 0, y: 0, rotation: 0, length: 0 });

describe('coupling placement', () => {
  it('a bar covers its segment and reaches the cap past each end', () => {
    const p = placeBar(fresh(), 1, 2, 4, 6, 0.65);
    expect(p.length).toBeCloseTo(5 + 1.3);
    // the far end of the placed bar is the segment's end plus the cap along the heading
    const ex = p.x + Math.cos(p.rotation) * p.length,
      ey = p.y + Math.sin(p.rotation) * p.length;
    expect(ex).toBeCloseTo(4 + 0.65 * 0.6);
    expect(ey).toBeCloseTo(6 + 0.65 * 0.8);
  });

  it('a head is at most HEAD_PX long and starts at the face', () => {
    const long = placeHead(fresh(), 0, 0, 10, 0);
    expect(long).toMatchObject({ x: 0, y: 0, rotation: 0 });
    expect(long.length).toBe(HEAD_PX);
    expect(placeHead(fresh(), 0, 0, 0.5, 0).length).toBeCloseTo(0.5);
  });

  it('a zero-length segment is finite', () => {
    const p = placeBar(fresh(), 3, 3, 3, 3, 0.65);
    expect(Number.isFinite(p.x + p.y + p.rotation)).toBe(true);
    expect(placeHead(fresh(), 3, 3, 3, 3).length).toBe(0);
  });

  it('places four sprites without making new ones', () => {
    const c = new CouplingSprites();
    expect(c.children).toHaveLength(4);
    const kids = [...c.children];
    c.set(6, 8, 0, 0, 6, 8);
    c.set(7, 1, 0, 0, 7, 1);
    expect(c.children).toEqual(kids);
    const bar = c.children[0] as Sprite;
    expect(bar.scale.x * Texture.WHITE.width).toBeCloseTo(Math.hypot(7, 1) + BAR.width);
    expect(bar.scale.y * Texture.WHITE.height).toBeCloseTo(BAR.width);
  });

  it('a drawbar shows no heads, and a coupling after it in the same container does', () => {
    const c = new CouplingSprites(),
      heads = () => c.children.slice(2).map((h) => h.visible);
    c.set(7, 1, -1, 0, 8, 1, false);
    expect(heads()).toEqual([false, false]);
    c.set(7, 1, -1, 0, 8, 1);
    expect(heads()).toEqual([true, true]);
  });
});
