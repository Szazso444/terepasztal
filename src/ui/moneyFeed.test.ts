import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_HOLD_S, MoneyFeed, QUIET_S, SPEND_SHOWN_MIN, spendIsShown } from './moneyFeed';
import type { MoneyChange } from '../sim/economy';
import { forAll } from '../testing/property';

const gain = (amount: number, at?: { x: number; y: number }): MoneyChange => ({
  amount,
  source: 'fare',
  at,
});

describe('the money feed', () => {
  it('hands out every credit exactly once, in sums, whatever the timing', () => {
    forAll(
      (rng) =>
        Array.from({ length: rng.int(1, 60) }, () => ({
          dt: rng.range(0, 0.5),
          amount: rng.int(1, 3000),
          source: (['fare', 'sale', 'contract', 'trade', 'spend', 'refund'] as const)[
            rng.int(0, 5)
          ],
          x: rng.int(0, 2),
        })),
      (list) => {
        const feed = new MoneyFeed();
        let now = 0;
        const added = { gain: 0, spend: 0 };
        const told = { gain: 0, spend: 0 };
        const take = () => {
          for (const b of feed.due(now)) {
            expect(b.amount).toBeGreaterThan(0);
            expect(b.source).not.toBe('refund');
            told[b.source === 'spend' ? 'spend' : 'gain'] += b.amount;
          }
        };
        for (const c of list) {
          now += c.dt;
          feed.add({ amount: c.amount, source: c.source, at: { x: c.x, y: 0 } }, now);
          if (c.source !== 'refund') added[c.source === 'spend' ? 'spend' : 'gain'] += c.amount;
          take();
        }
        now += MAX_HOLD_S + 1;
        take();
        expect(feed.pending).toBe(false);
        expect(told).toEqual(added);
      },
    );
  });

  it('merges the fare a tick at a time into one burst, told once the trickle goes quiet', () => {
    const feed = new MoneyFeed();
    for (let i = 0; i < 10; i++) feed.add(gain(5, { x: 4.2, y: 9.1 }), i * 0.05);
    expect(feed.due(0.45 + QUIET_S - 0.01)).toEqual([]);
    expect(feed.due(0.45 + QUIET_S)).toEqual([
      { amount: 50, source: 'fare', at: { x: 4.2, y: 9.1 } },
    ]);
    expect(feed.due(99)).toEqual([]);
  });

  it('tells a steady trickle at the latest after the hold, so it never waits for ever', () => {
    const feed = new MoneyFeed();
    for (let t = 0; t < MAX_HOLD_S; t += 0.1) feed.add(gain(1, { x: 1, y: 1 }), t);
    expect(feed.due(MAX_HOLD_S).length).toBe(1);
  });

  it('keeps two places and two kinds of money apart', () => {
    const feed = new MoneyFeed();
    feed.add(gain(10, { x: 1, y: 1 }), 0);
    feed.add(gain(20, { x: 9, y: 9 }), 0);
    feed.add({ amount: 30, source: 'sale' }, 0);
    expect(feed.due(1).map((b) => b.amount)).toEqual([10, 20, 30]);
  });

  it('tells a contract payout at once and never folds it into another', () => {
    const feed = new MoneyFeed();
    feed.add({ amount: 1136, source: 'contract', at: { x: 3, y: 3 } }, 5);
    feed.add({ amount: 900, source: 'contract', at: { x: 3, y: 3 } }, 5);
    expect(feed.due(5).map((b) => b.amount)).toEqual([1136, 900]);
  });

  it('shows a spend only from the threshold, so a signal is not an alarm', () => {
    expect(spendIsShown(SPEND_SHOWN_MIN - 1)).toBe(false);
    expect(spendIsShown(SPEND_SHOWN_MIN)).toBe(true);
  });
});

describe('only money makes the coin sound', () => {
  it('names the coin only in game.ts, at the burst of credited money, and nowhere in the sim', () => {
    const dir = join(__dirname, '..', 'sim');
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts') && !n.includes('.test.')))
      expect(readFileSync(join(dir, f), 'utf8'), f).not.toContain("'cash.earn'");
    const game = readFileSync(join(__dirname, '..', 'game.ts'), 'utf8');
    expect(game.match(/'cash\.earn'/g)?.length).toBe(1);
  });
});
