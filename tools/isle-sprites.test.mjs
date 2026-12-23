import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { castOf, run, SHEETS, underOf } from './isle-sprites.mjs';

const blank = (width, height) => {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return png;
};

describe('the isle atlas', () => {
  // slow because all four sheets are cut and packed again: about 5 s alone
  it('is what the painted sheets give, every piece with a picture of its own', () => {
    const { same, items } = run({ check: true });
    expect(same).toBe(true);
    const keys = items.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const { pieces } of SHEETS)
      for (const p of pieces) {
        expect(keys).toContain(`isle/${p.id}`);
        expect(keys.includes(`isle/${p.id}_under`)).toBe(p.kind === 'rock');
        expect(keys.includes(`isle/${p.id}_shade`)).toBe(p.kind !== 'small');
      }
  }, 60_000);
});

describe('what is drawn round a piece', () => {
  // a post: 6 texels wide, 60 high, standing at (43, 90)
  const post = blank(86, 100);
  for (let y = 30; y < 90; y++)
    for (let x = 40; x < 46; x++) post.data.set([200, 180, 160, 255], (y * 86 + x) * 4);

  it('is a shadow that starts at its foot and falls right and down, away from the sun', () => {
    const { png, ax, ay } = castOf(post, 43, 89);
    expect(png.width - ax).toBeGreaterThan(20);
    expect(ax).toBeLessThan(12);
    expect(png.height - ay).toBeGreaterThan(10);
    const at = (x, y) => png.data[(Math.round(ay + y) * png.width + Math.round(ax + x)) * 4 + 3];
    expect(at(2, 1)).toBeGreaterThan(40);
    expect(at(20, 10)).toBeGreaterThan(20);
  });

  it('is a foot under water that lies in front of it, not behind', () => {
    const { png, ay } = underOf(post, 43, 89);
    let low = 0,
      high = 0;
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < png.width; x++) {
        const a = png.data[(y * png.width + x) * 4 + 3];
        if (y > ay) low += a;
        else if (y < ay - 30) high += a;
      }
    expect(low).toBeGreaterThan(0);
    expect(high).toBe(0);
  });
});
