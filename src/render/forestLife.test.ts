import { describe, expect, it } from 'vitest';
import { puffAt } from './forestLife';

describe('the smoke of a kiln', () => {
  it('climbs, spreads and is thin at both ends of its life', () => {
    for (let k = 0; k < 9; k++)
      for (let t = 0; t < 20; t += 0.1) {
        const p = puffAt(k, t, 0.4, 0.5);
        expect(p.alpha).toBeGreaterThanOrEqual(0);
        expect(p.alpha).toBeLessThan(0.51);
        // a puff that begins again is not seen to jump
        if (Math.abs(puffAt(k, t + 0.1, 0.4, 0.5).up - p.up) > 5)
          expect(p.alpha).toBeLessThan(0.05);
      }
  });
});
