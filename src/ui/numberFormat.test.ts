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

describe('a contract\'s days, said one way', () => {
  const VALUES = [0, 0.02, 0.3, 0.97, 1, 1.4, 1.5, 2.4, 10.9, 11, 27.9];

  it('is "about 11 days" for 10.9, and rounds a day and an hour the same wherever it is shown', async () => {
    const { fmtDaysAbout, fmtSpanAbout } = await import('./numberFormat');
    const { daySeconds } = await import('../sim/rules');
    expect(fmtDaysAbout(10.9)).toBe('about 11 days');
    expect(fmtDaysAbout(27.9)).toBe('about 28 days');
    expect(fmtDaysAbout(1.4)).toBe('about 1 day');
    expect(fmtDaysAbout(0.25)).toBe('about 6 hours');
    expect(fmtDaysAbout(0.01)).toBe('under an hour');
    // seconds and days are one text for one value
    for (const v of VALUES) expect(fmtSpanAbout(v * daySeconds()), String(v)).toBe(fmtDaysAbout(v));
  });

  it('never prints a fraction, in either language', async () => {
    const { vi } = await import('vitest');
    for (const language of ['en', 'hu']) {
      vi.resetModules();
      vi.stubGlobal('localStorage', {
        getItem: () => JSON.stringify({ language }),
        setItem: () => undefined,
        removeItem: () => undefined,
      });
      const { fmtDaysAbout } = await import('./numberFormat');
      for (const v of VALUES) {
        const text = fmtDaysAbout(v);
        expect(text, `${language} ${v}`).not.toMatch(/\d[.,]\d/);
        expect(text, `${language} ${v}`).toBe(fmtDaysAbout(v));
      }
      if (language === 'hu') expect(fmtDaysAbout(10.9)).toBe('körülbelül 11 nap');
      vi.unstubAllGlobals();
    }
  });
});
