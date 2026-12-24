import type { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  CAP,
  CouplingSprites,
  TEXELS,
  ironAt,
  linkPixels,
  placeBar,
  rows,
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
    // the picture's far end lies the cap past the second point, on the screen as asked
    const len = Math.hypot(7, 1);
    link.updateLocalTransform();
    expect(link.localTransform.apply({ x: TEXELS.along, y: 0 }).x).toBeCloseTo(7 + (CAP * 7) / len);
    expect(link.localTransform.apply({ x: TEXELS.along, y: 0 }).y).toBeCloseTo(1 + CAP / len);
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

  it('stands upright whichever way it runs: what hangs, hangs', () => {
    const c = new CouplingSprites(),
      [link] = c.children as Sprite[];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + 0.05;
      c.set(9 * Math.cos(a), 9 * Math.sin(a), 'gangway');
      link.updateLocalTransform();
      const down = link.localTransform.apply({ x: 0, y: 8 }),
        here = link.localTransform.apply({ x: 0, y: 0 });
      expect(down.y - here.y, `heading ${k}`).toBeGreaterThan(0);
      // sheared, not turned, but where the link runs all but up and down the screen
      if (Math.abs(Math.cos(a)) > 0.5) expect(down.x).toBeCloseTo(here.x, 6);
    }
  });
});

describe('a link’s picture', () => {
  const alpha = (data: Uint8Array, i: number, j: number) => data[(j * TEXELS.along + i) * 4 + 3];

  it('is iron from end to end, with soft edges and nothing at the top and bottom it is cut at', () => {
    for (const kind of ['screw', 'bar', 'gangway'] as const) {
      const data = linkPixels(kind),
        { high, rail } = rows(kind);
      expect(data).toHaveLength(TEXELS.along * high * 4);
      let soft = 0;
      for (let j = 0; j < high; j++)
        for (let i = 0; i < TEXELS.along; i++) {
          const a = alpha(data, i, j);
          if (a > 0 && a < 255) soft++;
          if (!j || j === high - 1) expect(a).toBe(0);
        }
      expect(soft).toBeGreaterThan(80);
      // the coupling hangs together: at every place along it there is iron on its row
      for (let i = 6; i < TEXELS.along - 6; i++)
        expect(
          Math.max(...Array.from({ length: 16 }, (_, j) => alpha(data, i, rail - 8 + j))),
          `${kind} ${i}`,
        ).toBeGreaterThan(200);
      expect(alpha(data, TEXELS.along / 2, rail)).toBe(255);
    }
  });

  it('hangs a hose under a coupling and none under a drawbar, and bellows over a gangway', () => {
    const middle = TEXELS.along / 2,
      below = (kind: 'screw' | 'bar') => alpha(linkPixels(kind), middle, rows(kind).rail + 19);
    expect(below('screw')).toBe(255);
    expect(below('bar')).toBe(0);
    expect(alpha(linkPixels('gangway'), middle, rows('gangway').rail - 50)).toBe(255);
  });

  it('is darker than the ballast behind it, lighter above than below', () => {
    const data = linkPixels('bar'),
      red = (j: number) => data[(j * TEXELS.along + TEXELS.along / 2) * 4];
    for (let j = 0; j < TEXELS.across; j++) expect(red(j)).toBeLessThan(170);
    expect(red(rows('bar').rail - 3)).toBeGreaterThan(red(rows('bar').rail + 2) + 25);
  });

  it('has open shackles: the ground shows through them', () => {
    expect(ironAt('screw', 18, 0)).toBeGreaterThan(0);
    expect(ironAt('bar', 18, 0)).toBeLessThan(0);
  });
});
