import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtMoney } from './numberFormat';

describe('a duration as the game prints it', () => {
  it('is in days from a day up, and hours and minutes under it', () => {
    // a day is 240 s in the default rules
    expect(fmtDuration(240 * 4.1)).toBe('4.1d');
    expect(fmtDuration(240)).toBe('1.0d');
    expect(fmtDuration(240 * 0.5)).toBe('12h 00m');
    expect(fmtDuration(0)).toBe('0h 00m');
  });
});

describe('money as the panels print it', () => {
  it('puts the sign of a debt before the whole amount, not inside it', () => {
    expect(fmtMoney(-123456)).toBe('-$123,456');
    expect(fmtMoney(123456)).toBe('$123,456');
    expect(fmtMoney(-0.4)).toBe('$0');
  });
});

describe('counts with their plural', () => {
  it('says one stop and two stops', async () => {
    const { STR } = await import('../strings');
    expect(STR.depot.stopCount(1)).toBe('1 stop');
    expect(STR.depot.stopCount(9)).toBe('9 stops');
  });
});
