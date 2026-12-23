import type { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  CAP,
  CouplingSprites,
  TEXELS,
  ironAt,
  linkPixels,
  placeBar,
  type Placement,
} from './couplingSprites';

const fresh = (): Placement => ({ x: 0, y: 0, rotation: 0, length: 0 });

describe('coupling placement', () => {
  it('a link covers its segment and reaches the cap past each end', () => {
    const p = placeBar(fresh(), 1, 2, 4, 6, 0.65);
    expect(p.length).toBeCloseTo(5 + 1.3);
    // the far end of the placed link is the segment's end plus the cap along the heading
    const ex = p.x + Math.cos(p.rotation) * p.length,
      ey = p.y + Math.sin(p.rotation) * p.length;
    expect(ex).toBeCloseTo(4 + 0.65 * 0.6);
    expect(ey).toBeCloseTo(6 + 0.65 * 0.8);
  });

  it('a zero-length segment is finite', () => {
    const p = placeBar(fresh(), 3, 3, 3, 3, 0.65);
    expect(Number.isFinite(p.x + p.y + p.rotation)).toBe(true);
  });

  it('is one sprite, placed again without a new one', () => {
    const c = new CouplingSprites(),
      [link] = c.children as Sprite[];
    expect(c.children).toHaveLength(1);
    c.set(6, 8);
    c.set(7, 1);
    expect(c.children).toEqual([link]);
    expect(link.width).toBeCloseTo(Math.hypot(7, 1) + 2 * CAP);
    expect(link.height).toBeCloseTo(TEXELS.across / TEXELS.perPx);
  });

  it('shows a drawbar as a bar, and a coupling after it in the same container as a coupling', () => {
    const c = new CouplingSprites(),
      [link] = c.children as Sprite[],
      screw = link.texture;
    c.set(7, 1, 'bar');
    expect(link.texture).not.toBe(screw);
    c.set(7, 1);
    expect(link.texture).toBe(screw);
  });

  it('keeps its lit side up whichever way it runs', () => {
    const c = new CouplingSprites(),
      [link] = c.children as Sprite[];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + 0.05;
      c.set(9 * Math.cos(a), 9 * Math.sin(a));
      // where the picture's top edge points on the screen
      expect(-Math.cos(link.rotation) * link.scale.y, `heading ${k}`).toBeLessThan(0);
    }
  });
});

describe('a link’s picture', () => {
  const alpha = (data: Uint8Array, i: number, j: number) => data[(j * TEXELS.along + i) * 4 + 3];

  it('is iron from end to end, with soft edges and nothing at the border it is cut from', () => {
    for (const kind of ['screw', 'bar'] as const) {
      const data = linkPixels(kind),
        middle = TEXELS.across / 2;
      let soft = 0;
      for (let j = 0; j < TEXELS.across; j++)
        for (let i = 0; i < TEXELS.along; i++) {
          const a = alpha(data, i, j);
          if (a > 0 && a < 255) soft++;
          if (!j || j === TEXELS.across - 1) expect(a).toBe(0);
        }
      expect(soft).toBeGreaterThan(80);
      // the coupling hangs together: at every place along it there is iron somewhere
      for (let i = 6; i < TEXELS.along - 6; i++)
        expect(
          Math.max(...Array.from({ length: TEXELS.across }, (_, j) => alpha(data, i, j))),
          `${kind} ${i}`,
        ).toBeGreaterThan(200);
      expect(alpha(data, TEXELS.along / 2, middle)).toBe(255);
    }
  });

  it('is lighter above than below', () => {
    const data = linkPixels('bar'),
      row = (j: number) => data[(j * TEXELS.along + TEXELS.along / 2) * 4];
    expect(row(9)).toBeGreaterThan(row(14) + 40);
  });

  it('has open shackles: the ground shows through them', () => {
    expect(ironAt('screw', 18, 0)).toBeGreaterThan(0);
    expect(ironAt('bar', 18, 0)).toBeLessThan(0);
  });
});
