import { describe, it, expect, vi } from 'vitest';
import { Economy } from './economy';
import { STR } from '../strings';
import { forAll } from '../testing/property';

describe('Economy.spend', () => {
  it('pays what the money covers, and refuses anything more with one warning in its own words', () => {
    forAll(
      (rng) => {
        const money = [0, rng.int(0, 5000), rng.range(-200, 5000)][rng.int(0, 2)];
        const cost = [money, money + 0.01, rng.range(0, 6000), 0][rng.int(0, 3)];
        return { money, cost };
      },
      ({ money, cost }) => {
        const e = new Economy();
        const posted = vi.fn();
        e.onMessage = posted;
        e.money = money;
        const paid = e.spend(cost);
        // a spend that would take the last of the money is refused: no click may end the game
        expect(paid).toBe(money > cost);
        expect(e.money).toBe(paid ? money - cost : money);
        expect(posted.mock.calls).toEqual(paid ? [] : [[STR.build.funds, 'warn']]);
      },
    );
  });
});

describe('bankruptcy', () => {
  it('goes bankrupt once, when a charge reaches 0', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.money = 10;
    e.charge(10);
    e.charge(5);
    expect(hit).toHaveBeenCalledTimes(1);
    expect(e.bankrupt).toBe(true);
  });
  it('goes bankrupt on a charge that takes the money below 0', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.money = 10;
    e.charge(11);
    expect(hit).toHaveBeenCalledTimes(1);
  });
  it('is not bankrupt while a charge leaves money', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.money = 10;
    e.charge(9.99);
    expect(hit).not.toHaveBeenCalled();
    expect(e.bankrupt).toBe(false);
  });
  it('does not end a game that loads at 0', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.load({ money: 0 });
    e.earn(0);
    expect(hit).not.toHaveBeenCalled();
    expect(e.bankrupt).toBe(false);
  });
  it('does not end a game at 0 for a charge of nothing', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.load({ money: 0 });
    e.charge(0);
    expect(hit).not.toHaveBeenCalled();
  });
  it('refuses a spend that would reach 0, so no click ends the game', () => {
    const e = new Economy();
    const hit = vi.fn();
    e.onBankrupt = hit;
    e.money = 100;
    expect(e.canAfford(100)).toBe(false);
    expect(e.spend(100)).toBe(false);
    expect(e.money).toBe(100);
    expect(e.spend(99)).toBe(true);
    expect(hit).not.toHaveBeenCalled();
  });
  it('does not save the bankrupt flag', () => {
    const e = new Economy();
    e.money = 1;
    e.charge(1);
    expect('bankrupt' in e.toJSON()).toBe(false);
  });
});

describe('what the economy tells of money (the coin sound and the numbers hang from it)', () => {
  type Op =
    | { op: 'earn'; v: number }
    | { op: 'refund'; v: number }
    | { op: 'spend'; v: number }
    | { op: 'charge'; v: number };
  const ops = (rng: import('../engine/rng').Rng): Op[] =>
    Array.from({ length: rng.int(1, 30) }, () => {
      const op = (['earn', 'refund', 'spend', 'charge'] as const)[rng.int(0, 3)];
      return { op, v: [0, rng.range(0, 50), rng.range(0, 5000)][rng.int(0, 2)] };
    });

  it('announces a gain exactly when the money rose, by exactly that much', () => {
    forAll(ops, (list) => {
      const e = new Economy();
      e.money = 10000;
      let gained = 0;
      let spent = 0;
      e.onGain = (c) => (gained += c.amount);
      e.onSpend = (c) => (spent += c.amount);
      const before = e.money;
      for (const o of list) {
        if (o.op === 'earn') e.earn(o.v);
        else if (o.op === 'refund') e.refund(o.v);
        else if (o.op === 'spend') e.spend(o.v);
        else e.charge(o.v);
      }
      // what was announced is the whole of what the money did, nothing more and nothing less
      expect(e.money).toBeCloseTo(before + gained - spent, 6);
    });
  });

  it('says nothing for a credit of nothing, and counts a refund as no earnings', () => {
    const e = new Economy();
    const told = vi.fn();
    e.onGain = told;
    e.earn(0);
    e.refund(0);
    expect(told).not.toHaveBeenCalled();
    e.refund(120);
    expect(e.earned).toBe(0);
    expect(e.money).toBe(25120);
    expect(told).toHaveBeenCalledWith({ amount: 120, source: 'refund' });
    e.earn(48, 'sale');
    expect(e.earned).toBe(48);
    expect(told).toHaveBeenLastCalledWith({ amount: 48, source: 'sale', at: undefined });
  });

  it('keeps the place a gain happened at, for the floater and the pan of the sound', () => {
    const e = new Economy();
    const told = vi.fn();
    e.onGain = told;
    e.earn(1136, 'contract', { x: 12, y: 7 });
    expect(told).toHaveBeenCalledWith({ amount: 1136, source: 'contract', at: { x: 12, y: 7 } });
  });
});
