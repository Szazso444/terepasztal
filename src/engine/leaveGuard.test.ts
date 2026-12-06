import { describe, expect, it, vi } from 'vitest';
import { onLeave } from './leaveGuard';

function stubEvent() {
  return { preventDefault: vi.fn(), returnValue: undefined as unknown };
}

describe('onLeave', () => {
  it('asks when the save was refused', () => {
    const e = stubEvent();
    expect(onLeave(e, () => false)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(e.returnValue).toBe('');
  });
  it('stays silent when the save was stored', () => {
    const e = stubEvent();
    expect(onLeave(e, () => true)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(e.returnValue).toBeUndefined();
  });
  it('stays silent when there was nothing to save', () => {
    const e = stubEvent();
    expect(onLeave(e, () => 'skipped')).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(e.returnValue).toBeUndefined();
  });
});
