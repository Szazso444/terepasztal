import { describe, it, expect } from 'vitest';
import type { WindowFlow } from '../sim/stores';
import {
  EVEN_BELOW,
  MIN_DAYS,
  MINUS,
  barNetText,
  netPerDay,
  netText,
  netTone,
  perDay,
} from './netRate';
import { rateRows } from './tooltipContent';
import { blockText } from './tooltipDoc';

const flow = (o: Partial<WindowFlow> = {}): WindowFlow => ({
  produced: 0,
  consumed: 0,
  trainsIn: 0,
  trainsOut: 0,
  built: 0,
  builtToday: 0,
  days: 4,
  ...o,
});

describe('the net a day beside a stock', () => {
  it('is made and delivered less used and taken away, over the days there were', () => {
    expect(netPerDay(flow({ produced: 40, trainsIn: 8, consumed: 12, trainsOut: 4 }))).toBe(8);
    expect(netPerDay(flow({ produced: 4, days: 2 }))).toBe(2);
  });

  it('leaves construction out, whatever it took', () => {
    expect(netPerDay(flow({ produced: 20, built: 5000, builtToday: 5000 }))).toBe(5);
    expect(netPerDay(flow({ built: 5000 }))).toBe(0);
  });

  it('is not known before the first full game day', () => {
    expect(netPerDay(flow({ produced: 50, days: MIN_DAYS - 0.01 }))).toBeNull();
    expect(netPerDay(flow({ produced: 50, days: MIN_DAYS }))).toBe(50);
    expect(netPerDay(undefined)).toBeNull();
    expect(perDay(10, { days: 0 })).toBeNull();
  });

  it('is green when it gains, red when it drains, even at nothing, and silent when unknown', () => {
    expect(netTone(3)).toBe('good');
    expect(netTone(-3)).toBe('bad');
    expect(netTone(0)).toBe('even');
    expect(netTone(EVEN_BELOW / 2)).toBe('even');
    expect(netTone(-EVEN_BELOW / 2)).toBe('even');
    expect(netTone(null)).toBe('unknown');
    expect(netTone(Number.NaN)).toBe('unknown');
  });

  it('is printed with its sign: a plus, the minus sign, a bare 0, and nothing when unknown', () => {
    expect(netText(12)).toBe('+12');
    expect(netText(-5)).toBe(`${MINUS}5`);
    expect(netText(0)).toBe('0');
    expect(netText(null)).toBe('');
    // under 10 it keeps a decimal, and a rate that would print as 0.0 is even
    expect(netText(0.4)).toMatch(/^\+0[.,]4$/);
    expect(netText(-2.5)).toMatch(new RegExp(`^${MINUS}2[.,]5$`));
    expect(netText(0.06)).toMatch(/^\+0[.,]1$/);
    expect(netText(0.049)).toBe('0');
    expect(netText(5)).toBe('+5');
    expect(netText(2.04)).toBe('+2');
  });

  it('the bar prints nothing for an even net, and the same as netText for the rest', () => {
    for (const n of [0, 0.049, -0.049, EVEN_BELOW / 2]) expect(barNetText(n), String(n)).toBe('');
    expect(barNetText(null)).toBe('');
    for (const n of [-40, -0.2, 0.2, 9.99, 40]) expect(barNetText(n), String(n)).toBe(netText(n));
    // the tooltip row still says 0
    expect(netText(0)).toBe('0');
  });

  it('the sign and the colour agree', () => {
    for (const n of [-40, -9.99, -0.2, 0, 0.2, 9.99, 40]) {
      const t = netText(n);
      const tone = netTone(n);
      expect(t.startsWith('+'), String(n)).toBe(tone === 'good');
      expect(t.startsWith(MINUS), String(n)).toBe(tone === 'bad');
    }
  });
});

describe('the resource tooltip rates', () => {
  it('says there is no rate yet before the first game day', () => {
    const rows = rateRows(flow({ days: 0.4, produced: 9 }));
    expect(rows).toHaveLength(1);
    expect(blockText(rows[0])).toContain('first game day');
  });

  it('lists net, what makes it up, and what building took today apart from it', () => {
    const rows = rateRows(flow({ produced: 40, consumed: 8, built: 100, builtToday: 60 }));
    const lines = rows.map(blockText);
    expect(lines[0]).toMatch(/^Net \/ day: \+8$/);
    expect(lines.some((l) => l.startsWith('Made / day: +10'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Used / day: \u22122'))).toBe(true);
    expect(lines.some((l) => l === 'Spent on building today: 60')).toBe(true);
    // the net row is green for a gain, red for a drain
    expect(rows[0].kind === 'row' && rows[0].tone).toBe('good');
    // what comes in is green with a plus, what goes out red with a minus: they add up to the net
    expect(rows[1].kind === 'row' && rows[1].tone).toBe('good');
    expect(rows[2].kind === 'row' && rows[2].tone).toBe('bad');
    const drain = rateRows(flow({ consumed: 8 }));
    expect(drain[0].kind === 'row' && drain[0].tone).toBe('bad');
  });
});
