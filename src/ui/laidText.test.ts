import { describe, expect, it, vi } from 'vitest';
import { STR } from '../strings';
import { pieceName } from './trackGroups';
import { laidText, totalText } from './buildController';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

describe('the status line of a dragged line', () => {
  it('names only what is laid', () => {
    expect(laidText(3, 'straight', 0)).toBe(STR.build.runPieces(3, pieceName('straight')));
    expect(laidText(0, 'straight', 2)).toBe(STR.build.runCurves(2));
    expect(laidText(0, 'straight', 0)).toBe('');
  });
  it('is the price alone where only a crossing is laid', () => {
    expect(totalText(laidText(0, 'straight', 0), '5')).toBe(STR.build.cost('5'));
    expect(totalText('a', '5')).toBe(STR.build.lineTotal('a', '5'));
  });
});
