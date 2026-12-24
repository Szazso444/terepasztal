import { describe, expect, it } from 'vitest';
import { goalMarks, type GoalMarkSource } from './goalMarks';

const source = (over: Partial<GoalMarkSource>): GoalMarkSource => ({
  good: 'iron',
  kind: 'works',
  id: 1,
  cx: 2,
  cy: 3,
  w: 2,
  h: 2,
  standing: false,
  ...over,
});

describe('goalMarks', () => {
  it('gives one mark a place, its goods side by side, each once', () => {
    const marks = goalMarks([
      source({}),
      source({}),
      source({ good: 'wood', standing: true }),
      source({ kind: 'station' }),
    ]);
    expect(marks.map((m) => m.key)).toEqual(['works:1', 'station:1']);
    expect(marks[0].goods).toEqual([
      { good: 'iron', standing: false },
      { good: 'wood', standing: true },
    ]);
  });
});
