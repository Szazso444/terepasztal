/**
 * Money and the current age (steam / diesel / electric / nuclear / magnetic / hyper), reached
 * through goals.
 */
import { LAST_AGE, goalsMet, nextAge, type AgeSnapshot } from './ages';
import { STR } from '../strings';
import { MoneyLedger, inKind, outKind, type MoneyOut } from './moneyLedger';

/** Where money came from: the sound and the floater of a gain follow it. `refund` is money handed back (never a reward). */
export type MoneySource =
  | 'sale'
  | 'contract'
  | 'fare'
  | 'elevator'
  | 'event'
  | 'landmark'
  | 'trade'
  | 'town'
  | 'salvage'
  | 'refund';

/** One change of the player's money, as it was made. */
export interface MoneyChange {
  /** the amount that was really added to (or, for a spend, taken from) the money, above 0 */
  amount: number;
  source: MoneySource | 'spend';
  /** tile coordinates it happened at (a train, a station), when it has a place in the world */
  at?: { x: number; y: number };
}

export class Economy {
  money = 25000;
  /**
   * How the money moved over the last game week, by kind, for the top bar's net a day. Kept in
   * memory only: the game sets its clock and restarts it with each new game and each load.
   */
  readonly ledger = new MoneyLedger();
  /** money taken in over the whole game (contracts, spot sales, fares); one of the age goals */
  earned = 0;
  /**
   * index of the current age: 0 steam, 1 diesel, 2 electric, 3 nuclear, 4 magnetic, 5 hyper
   * (`AGE_DEFS`). Never drops. Contracts read it through `railAge`, which stops at electric. Only
   * the shown ages are entered (`nextAge`); a save that already stands in a hidden one keeps it.
   */
  tier = 0;
  /**
   * Left over from a high-speed rail quest that is no longer in the game: nothing sets or reads it.
   * It stays in the save so an older save round-trips unchanged.
   */
  hsUnlocked = false;
  /**
   * The goals of the next age are met and it waits for the player (`enterNextAge`). Worked out
   * from the goals by `checkAge`, so it is never saved: a load finds it again at its first check.
   */
  ageReady = false;
  /** the first `checkAge` since the economy was made or loaded: it finds what stands and says nothing */
  private looked = false;
  onAgeUp: ((tier: number) => void) | null = null;
  /** Money has reached 0 in a charge: the game is over. Fires once, and only from `charge`. */
  onBankrupt: (() => void) | null = null;
  /** `onBankrupt` has fired. Not saved: a game that loads at 0 money goes on. */
  bankrupt = false;
  /** the next age became ready: `tier` is its index */
  onAgeReady: ((tier: number) => void) | null = null;
  /** Money was credited: the game plays the coin sound and shows the number from here. */
  onGain: ((e: MoneyChange) => void) | null = null;
  /** Money was spent or charged (a purchase, a fine): the game shows it quietly from here. */
  onSpend: ((e: MoneyChange) => void) | null = null;
  onMessage: ((msg: string, kind: 'info' | 'warn' | 'good') => void) | null = null;

  /** Strictly more than `v`: a spend never takes the last of the money, so no click ends the game. */
  canAfford(v: number) {
    return this.money > v;
  }
  /**
   * Pay `v`. `kind` says what for, and is what the ledger books it under: construction by
   * default, which the net a day leaves out.
   */
  spend(v: number, kind: MoneyOut = 'build'): boolean {
    if (!this.canAfford(v)) {
      this.onMessage?.(STR.build.funds, 'warn');
      return false;
    }
    this.money -= v;
    if (v > 0) {
      this.ledger.record(outKind(kind), v);
      this.onSpend?.({ amount: v, source: 'spend' });
    }
    return true;
  }
  /**
   * Take money with no check: what is bought because it ran out, and a fine, are paid for, below
   * zero too. A charge that leaves 0 or less is bankruptcy.
   */
  charge(v: number, kind: MoneyOut = 'fine') {
    this.money -= v;
    if (v > 0) {
      this.ledger.record(outKind(kind), v);
      this.onSpend?.({ amount: v, source: 'spend' });
    }
    if (v > 0 && this.money <= 0 && !this.bankrupt) {
      this.bankrupt = true;
      this.onBankrupt?.();
    }
  }
  /**
   * Take money in. Every credit that counts as earned goes through here, so `onGain` is the one
   * place the coin sound and the floating number hang from: it fires only when the money rose.
   */
  earn(v: number, source: MoneySource = 'sale', at?: { x: number; y: number }) {
    this.money += v;
    if (v > 0) {
      this.earned += v;
      this.ledger.record(inKind(source), v);
      this.onGain?.({ amount: v, source, at });
    }
  }
  /** Money handed back (a demolished piece, an undo): never earned, and it makes no coin sound. */
  refund(v: number) {
    this.money += v;
    if (v > 0) {
      this.ledger.record(inKind('refund'), v);
      this.onGain?.({ amount: v, source: 'refund' });
    }
  }
  /**
   * @deprecated Reputation is gone; ages are reached through goals. Kept as a no-op so callers
   * written against the old economy keep compiling until they are updated.
   */
  addReputation(_v: number) {
    void _v;
  }
  /**
   * Whether the next age is ready (called once per in-game hour, and at once after an age begins).
   * The age does not begin by itself: the player enters it (`enterNextAge`). Once ready it stays
   * ready until then, and `onAgeReady` says so once, when it becomes ready, except at the first
   * check after a load, which only finds what the goals say. Ages that are ready in a row come
   * one at a time: the next is looked at after the player enters this one.
   */
  checkAge(s: AgeSnapshot) {
    const first = !this.looked;
    this.looked = true;
    const next = nextAge(this.tier);
    if (this.ageReady || next === null || !goalsMet(next, s)) return;
    this.ageReady = true;
    if (!first) this.onAgeReady?.(next);
  }
  /** Enter the age that is ready; false, changing nothing, when none is. */
  enterNextAge(): boolean {
    const next = nextAge(this.tier);
    if (!this.ageReady || next === null) return false;
    this.enterAge(next);
    return true;
  }
  /** Jump straight to an age (level start blocks); fires the unlock hook for each age passed. */
  setAge(tier: number) {
    const target = Math.max(0, Math.min(LAST_AGE, Math.floor(tier)));
    while (this.tier < target) {
      const next = nextAge(this.tier);
      this.enterAge(next !== null && next <= target ? next : target);
    }
  }
  private enterAge(tier: number) {
    this.tier = tier;
    // the age that was ready is this one; the next is found by the next check
    this.ageReady = false;
    this.onAgeUp?.(tier);
  }
  toJSON() {
    return {
      money: this.money,
      earned: this.earned,
      tier: this.tier,
      hsUnlocked: this.hsUnlocked,
    };
  }
  load(j: Partial<ReturnType<Economy['toJSON']>>) {
    this.money = j.money ?? this.money;
    this.earned = j.earned ?? 0;
    this.tier = Math.max(0, Math.min(LAST_AGE, j.tier ?? 0));
    this.hsUnlocked = j.hsUnlocked ?? false;
    // being ready follows from the goals: the first check after the load works it out again
    this.ageReady = false;
    this.looked = false;
  }
}
