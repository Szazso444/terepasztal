import { describe, it, expect } from 'vitest';
import { debugRule } from './debugAccess';

describe('who may reach the console handle, the cheat row and the debug panel', () => {
  it('is the dev server or an address with #debug, and nothing else', () => {
    expect(debugRule(true, false)).toBe(true);
    expect(debugRule(false, true)).toBe(true);
    expect(debugRule(true, true)).toBe(true);
    expect(debugRule(false, false)).toBe(false);
  });
});
