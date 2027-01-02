import { describe, expect, it } from 'vitest';
import { froth, strand } from './fallMesh';

describe('the picture of falling water', () => {
  it('goes on into itself along the water, so it can slide without a seam', () => {
    for (const of of [strand, froth])
      for (let t = 0; t <= 1; t += 0.05) expect(of(0, t)).toBeCloseTo(of(1, t), 6);
  });
  it('has both white and gaps between', () => {
    for (const of of [strand, froth]) {
      let white = 0,
        clear = 0;
      for (let u = 0; u < 1; u += 0.02) {
        for (let t = 0.15; t < 0.86; t += 0.02) {
          if (of(u, t) > 0.6) white++;
          if (of(u, t) < 0.1) clear++;
        }
      }
      expect(white).toBeGreaterThan(200);
      expect(clear).toBeGreaterThan(200);
    }
  });
});
