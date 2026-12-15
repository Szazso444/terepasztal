import { describe, expect, it } from 'vitest';
import { noteTurnsLeft } from './cursorNote';

describe('the note beside the cursor', () => {
  it('stands on the right while it fits there', () => {
    expect(noteTurnsLeft(400, 300, 1600)).toBe(false);
    expect(noteTurnsLeft(1286, 300, 1600)).toBe(false);
  });
  it('turns left where the right edge would cut it', () => {
    expect(noteTurnsLeft(1287, 300, 1600)).toBe(true);
    expect(noteTurnsLeft(1599, 300, 1600)).toBe(true);
  });
  it('stays on the right in a view too narrow for either side', () => {
    expect(noteTurnsLeft(200, 300, 360)).toBe(false);
  });
});
