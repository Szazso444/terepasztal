import { describe, expect, it } from 'vitest';
import { BED_SLIM, slimRows } from './trackMaterials';

describe('thinner beds (the pick of 2026-12-12)', () => {
  it('thins Narrow Gauge most, Branch a little, and leaves Main and Trunk as painted', () => {
    expect(BED_SLIM.narrow).toEqual([0.72, 0.8]);
    expect(BED_SLIM.branch).toEqual([0.86, 0.9]);
    expect(BED_SLIM.main).toBeUndefined();
    expect(BED_SLIM.trunk).toBeUndefined();
  });

  it('cuts rows out of the middle and keeps both edges of the painting whole', () => {
    const rows = slimRows(97, 0.72, [5, 89]);
    expect(rows.height).toBe(70);
    expect(rows.top + rows.bottom).toBe(70);
    expect(rows.top).toBe(35);
    // the soft fades above row 5 and below row 89 (7 rows) are still there
    expect(rows.solid).toEqual([5, 62]);
    expect(rows.height - 1 - rows.solid![1]).toBe(97 - 1 - 89);
  });

  it('leaves a bed alone at full width and never cuts it away whole', () => {
    expect(slimRows(97, 1, [5, 89])).toMatchObject({ height: 97, solid: [5, 89] });
    expect(slimRows(97, 0).height).toBe(2);
  });
});
