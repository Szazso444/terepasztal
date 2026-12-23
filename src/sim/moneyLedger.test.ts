import { describe, expect, it } from 'vitest';
import { Economy } from './economy';
import { MoneyLedger, builtNet, netMoneyPerDay } from './moneyLedger';
import { daySeconds } from './rules';
import { moneyRows } from '../ui/tooltipContent';
import { blockText } from '../ui/tooltipDoc';

/** an economy whose ledger reads a clock the test moves, started now */
function rig() {
  let t = 0;
  const eco = new Economy();
  eco.ledger.setClock(() => t);
  eco.ledger.restart();
  return { eco, at: (days: number) => (t = days * daySeconds()) };
}

describe('the money ledger', () => {
  it('shows nothing before the first full game day', () => {
    const { eco, at } = rig();
    eco.earn(500, 'sale');
    at(0.5);
    expect(netMoneyPerDay(eco.ledger.window(), 1)).toBeNull();
    at(1);
    expect(netMoneyPerDay(eco.ledger.window(), 1)).toBe(500);
  });

  it('is money in less money out, per game day', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.earn(900, 'sale');
    eco.earn(300, 'contract');
    eco.charge(200, 'upkeep');
    eco.charge(100); // a fine
    at(2);
    expect(netMoneyPerDay(eco.ledger.window(), 1)).toBe((900 + 300 - 200 - 100) / 2);
  });

  it('keeps construction out of the net and shows it apart, less what demolition handed back', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.spend(1000); // building, by default
    eco.refund(400);
    eco.earn(600, 'sale');
    at(1);
    const w = eco.ledger.window();
    expect(netMoneyPerDay(w, 1)).toBe(600);
    expect(builtNet(w)).toBe(600);
  });

  it('books each kind under its own row', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.earn(10, 'sale');
    eco.earn(20, 'trade');
    eco.earn(30, 'contract');
    eco.earn(40, 'fare');
    eco.earn(50, 'event');
    eco.spend(1, 'purchase');
    eco.spend(2, 'event');
    eco.charge(4, 'fine');
    eco.charge(8, 'upkeep');
    at(1);
    const { by } = eco.ledger.window();
    expect(by.sales).toBe(30);
    expect(by.contracts).toBe(30);
    expect(by.fares).toBe(40);
    expect(by.gains).toBe(50);
    expect(by.purchases).toBe(1);
    expect(by.losses).toBe(2);
    expect(by.fines).toBe(4);
    expect(by.upkeep).toBe(8);
    expect(by.build).toBe(0);
  });

  it('forgets what is older than the week, and divides by the days there are', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.earn(7000, 'sale');
    at(9);
    eco.earn(70, 'sale');
    const w = eco.ledger.window();
    expect(w.days).toBe(7);
    expect(w.by.sales).toBe(70);
  });

  it('does not book a refused spend or a zero', () => {
    const { eco, at } = rig();
    eco.money = 5;
    expect(eco.spend(100, 'purchase')).toBe(false);
    eco.earn(0, 'sale');
    at(1);
    const { by } = eco.ledger.window();
    expect(Object.values(by).every((v) => v === 0)).toBe(true);
  });

  it('starts again on restart, as after a load', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.earn(500, 'sale');
    at(3);
    eco.ledger.restart();
    expect(eco.ledger.window().days).toBe(0);
    expect(netMoneyPerDay(eco.ledger.window(), 1)).toBeNull();
  });

  it('is not part of the save', () => {
    const { eco } = rig();
    eco.earn(500, 'sale');
    expect(Object.keys(eco.toJSON())).toEqual(['money', 'earned', 'tier', 'hsUnlocked']);
  });

  it('reads on a bare ledger without a clock', () => {
    expect(new MoneyLedger().window().days).toBe(0);
  });
});

describe('the funds tooltip rows', () => {
  it('say the net first, then each kind, then building apart', () => {
    const { eco, at } = rig();
    at(0.1);
    eco.earn(800, 'sale');
    eco.charge(200, 'upkeep');
    eco.spend(300);
    at(1);
    const lines = moneyRows(eco.ledger.window()).map(blockText);
    expect(lines[0]).toContain('+600');
    // money in reads with a plus, money out with a minus, so the rows add up to the net above
    expect(lines.some((l) => l.endsWith(': +800'))).toBe(true);
    expect(lines.some((l) => l.endsWith(': \u2212200'))).toBe(true);
    // building is no part of the net: plain, unsigned
    expect(lines.some((l) => l.endsWith(': 300'))).toBe(true);
  });

  it('wait for the first game day', () => {
    const { eco } = rig();
    expect(moneyRows(eco.ledger.window()).map(blockText)).toHaveLength(1);
  });
});
