import { describe, expect, it } from 'vitest';
import { multiplyTint } from './ghostTint';

describe('multiplyTint', () => {
  it('leaves a face as shaded when the ghost is white, and never lightens it', () => {
    for (const shade of [0xffffff, 0xdedad2, 0xaaa49a, 0x123456])
      expect(multiplyTint(shade, 0xffffff)).toBe(shade);
    const lit = multiplyTint(0xdedad2, 0xe8f4ff);
    for (const s of [16, 8, 0]) expect((lit >> s) & 255).toBeLessThanOrEqual((0xdedad2 >> s) & 255);
  });
  it('keeps the order of the faces: a darker face stays darker under any tint', () => {
    for (const tint of [0xe8f4ff, 0xff6a5a]) {
      const top = multiplyTint(0xffffff, tint),
        left = multiplyTint(0xdedad2, tint),
        right = multiplyTint(0xaaa49a, tint);
      expect((top >> 16) & 255).toBeGreaterThanOrEqual((left >> 16) & 255);
      expect((left >> 16) & 255).toBeGreaterThanOrEqual((right >> 16) & 255);
    }
  });
});
