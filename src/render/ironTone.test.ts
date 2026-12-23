import { describe, expect, it } from 'vitest';
import { isStockPage } from './ironTone';

describe('the tone of the rolling stock', () => {
  it('is for the vehicles’ paint, not for their lit windows or for anything else', () => {
    for (const page of [
      'rolling',
      'rolling-shared-2',
      'rolling-loco_j94-1',
      'rolling-wagon_boxcar-2',
    ])
      expect(isStockPage(page), page).toBe(true);
    for (const page of ['rolling-loco_j94-lit-1', 'structures', 'props', 'terrain'])
      expect(isStockPage(page), page).toBe(false);
  });
});
