import { describe, expect, it } from 'vitest';
import { depotFirst } from './depotGoal';

describe('depotFirst', () => {
  it('names the depot of the gauge exactly when none stands', () => {
    expect(depotFirst([{ kind: 'depot', gauge: 'regular' }])).toBe('First → Depot');
    expect(depotFirst([{ kind: 'depot', gauge: 'narrow' }])).toBe('First → Narrow Depot');
    expect(depotFirst([{ kind: 'mixed' }])).toBeNull();
  });
});
