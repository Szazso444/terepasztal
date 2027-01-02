import type { MoneyChange, MoneySource } from '../sim/economy';

/**
 * What the player is told of money: the gains and spends of a moment, merged into bursts. A train
 * that empties a wagon credits its fare a tick at a time, and a drag of track spends a piece at a
 * time; heard and seen one by one that is a rattle and a smear of numbers. The feed holds each
 * kind of change at one place until it has been quiet for `QUIET_S` (or `MAX_HOLD_S` has passed)
 * and hands it out once, as the sum of what was really credited. The sound and the floating number
 * both read the same burst, so they always agree with each other and with the money counter.
 * Plain data in, plain data out, so it is tested under Node.
 */

/** A group closes this long after its last change... */
export const QUIET_S = 0.35;
/** ...and at the latest this long after its first, so a steady trickle still shows. */
export const MAX_HOLD_S = 1.2;
/** Sources that are an event in themselves, told at once and never merged with a neighbour. */
const AT_ONCE: ReadonlySet<MoneySource> = new Set(['contract', 'event', 'landmark', 'elevator']);
/** A spend is shown from this much, so the price of a signal is not an alarm and a bridge is. */
export const SPEND_SHOWN_MIN = 250;

export interface MoneyBurst {
  /** the sum of the changes in it, above 0 */
  amount: number;
  /** what the money was: a source, or `spend` */
  source: MoneySource | 'spend';
  /** tile coordinates, for a change that had a place in the world */
  at?: { x: number; y: number };
}

interface Group extends MoneyBurst {
  first: number;
  last: number;
}

/** The key two changes share when they belong in the same burst. */
function keyOf(e: MoneyChange): string {
  const where = e.at ? `${Math.round(e.at.x)},${Math.round(e.at.y)}` : 'hud';
  return `${e.source}@${where}`;
}

export class MoneyFeed {
  private groups = new Map<string, Group>();
  private seq = 0;

  /** Note a change that has just been made, `now` seconds on any steady clock. */
  add(e: MoneyChange, now: number): void {
    if (!(e.amount > 0) || e.source === 'refund') return;
    const key = AT_ONCE.has(e.source as MoneySource) ? `${keyOf(e)}#${this.seq++}` : keyOf(e);
    const g = this.groups.get(key);
    if (g) {
      g.amount += e.amount;
      g.last = now;
    } else
      this.groups.set(key, {
        amount: e.amount,
        source: e.source,
        at: e.at ? { x: e.at.x, y: e.at.y } : undefined,
        first: now,
        last: now,
      });
  }

  /** The bursts that are over by `now`, oldest first; they leave the feed. */
  due(now: number): MoneyBurst[] {
    const out: Group[] = [];
    for (const [key, g] of this.groups) {
      const atOnce = key.includes('#');
      if (atOnce || now - g.last >= QUIET_S || now - g.first >= MAX_HOLD_S) {
        out.push(g);
        this.groups.delete(key);
      }
    }
    return out
      .sort((a, b) => a.first - b.first)
      .map(({ amount, source, at }) => ({ amount, source, at }));
  }

  /** Whether anything waits to be told. */
  get pending(): boolean {
    return this.groups.size > 0;
  }
}

/** Whether a spend of this size is shown at all. */
export function spendIsShown(amount: number): boolean {
  return amount >= SPEND_SHOWN_MIN;
}
