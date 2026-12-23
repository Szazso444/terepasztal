/**
 * What the player's money did over the last game week, by kind: the figure beside the funds in the
 * top bar and the rows of its tooltip. The goods' flows in `stores.ts` are kept the same way, in
 * quarter-day buckets, and the daily rate reads the same window (at most seven game days, or the
 * days there have been in a younger game).
 *
 * It lives in memory and is not saved: a save holds the money, not how it moved, so after a load
 * the figure starts again and shows from the first full game day, exactly as the goods' rates do.
 *
 * DOM-free, so Node tests read it.
 */
import { daySeconds, weekSeconds } from './rules';

/** Where money went out, as the player would name it. Construction is kept out of the net. */
export type MoneyOut = 'build' | 'purchase' | 'upkeep' | 'fine' | 'event';

/** The kinds the ledger keeps: money in, money out, and what construction gave back. */
export type LedgerKind =
  | 'sales'
  | 'contracts'
  | 'fares'
  | 'town'
  | 'gains'
  | 'purchases'
  | 'upkeep'
  | 'fines'
  | 'losses'
  | 'build'
  | 'unbuild';

/** The kinds that raise the net, and those that lower it. Construction is in neither. */
export const MONEY_IN: readonly LedgerKind[] = ['sales', 'contracts', 'fares', 'town', 'gains'];
export const MONEY_OUT: readonly LedgerKind[] = ['purchases', 'upkeep', 'fines', 'losses'];

/** How a spend of a kind is booked. */
export function outKind(k: MoneyOut): LedgerKind {
  switch (k) {
    case 'build':
      return 'build';
    case 'purchase':
      return 'purchases';
    case 'upkeep':
      return 'upkeep';
    case 'fine':
      return 'fines';
    case 'event':
      return 'losses';
  }
}

/** How a gain is booked, by the source the economy names. A refund is construction handed back. */
export function inKind(source: string): LedgerKind {
  switch (source) {
    case 'sale':
    case 'trade':
    case 'salvage':
      return 'sales';
    case 'contract':
      return 'contracts';
    case 'fare':
      return 'fares';
    case 'town':
      return 'town';
    case 'refund':
      return 'unbuild';
    default:
      return 'gains';
  }
}

/** The window as a reader sees it. */
export interface MoneyWindow {
  /** money taken in and paid out over the window, by kind (each at least 0) */
  by: Record<LedgerKind, number>;
  /** game days the figures cover: 0 before the ledger starts, at most 7 */
  days: number;
}

const BUCKETS_PER_WEEK = 28;
const KINDS: readonly LedgerKind[] = [...MONEY_IN, ...MONEY_OUT, 'build', 'unbuild'];

const empty = (): Record<LedgerKind, number> =>
  Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<LedgerKind, number>;

export class MoneyLedger {
  private buckets: ({ at: number } & Record<LedgerKind, number>)[] = [];
  /** the game time the ledger began at: a new game, or the load that made it */
  private since = 0;
  private started = false;

  /** `now` is the game clock's time, in game seconds */
  constructor(private now: () => number = () => 0) {}

  /** Where the game clock is read from. */
  setClock(now: () => number) {
    this.now = now;
  }

  private bucketAt(t: number) {
    return Math.floor(t / (weekSeconds() / BUCKETS_PER_WEEK));
  }

  /** Begin keeping the record from now. Money moved before it is not counted. */
  restart() {
    this.buckets = [];
    this.since = this.now();
    this.started = true;
  }

  record(kind: LedgerKind, amount: number) {
    if (!(amount > 0)) return;
    if (!this.started) this.restart();
    const at = this.bucketAt(this.now());
    let b = this.buckets[this.buckets.length - 1];
    if (!b || b.at !== at) {
      b = { at, ...empty() };
      this.buckets.push(b);
    }
    b[kind] += amount;
    while (this.buckets.length && this.buckets[0].at <= at - BUCKETS_PER_WEEK) this.buckets.shift();
  }

  window(): MoneyWindow {
    const by = empty();
    if (!this.started) return { by, days: 0 };
    const now = this.bucketAt(this.now());
    for (const b of this.buckets)
      if (b.at > now - BUCKETS_PER_WEEK) for (const k of KINDS) by[k] += b[k];
    const days = Math.max(0, Math.min(7, (this.now() - this.since) / daySeconds()));
    return { by, days };
  }
}

/** Construction, net of what it gave back, never below 0. */
export function builtNet(w: Pick<MoneyWindow, 'by'>): number {
  return Math.max(0, w.by.build - w.by.unbuild);
}

/** Money in less money out over the window, construction left out; per game day, null while too short. */
export function netMoneyPerDay(w: MoneyWindow, minDays: number): number | null {
  if (w.days < minDays) return null;
  let net = 0;
  for (const k of MONEY_IN) net += w.by[k];
  for (const k of MONEY_OUT) net -= w.by[k];
  return net / w.days;
}
