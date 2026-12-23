/**
 * What a newly sent train brought, told once. The caller names the train (`watch`) when it is sent
 * out and asks after each simulation step (`update`). The figures are the train's own trip books
 * (`Train.trip`, `lastTrip`), which its deliveries write, so no delivery event changes meaning.
 * Not saved: a train watched before a reload is not reported.
 */
import { levelMul } from '../gacha/items';
import { daySeconds } from './rules';
import type { Fleet } from './fleet';
import type { Train, TripStats } from './trains';

export interface TrainReward {
  trainId: number;
  /** units of each good set down: in a store, at a contract, or passengers who paid */
  units: Record<string, number>;
  /** money taken: fares and finished contracts */
  money: number;
  /**
   * What the fleet brought a day, in money (goods at their base price, plus fares): the other
   * trains' last rounds when this one was sent out, and the same with this one's first run added.
   */
  perDayBefore: number;
  perDayAfter: number;
  /** the name of the train it took the place of; `perDayBefore` counts what that one brought */
  replaced?: string;
}

/** A train taken out of service for the one now watched. */
export interface Replaced {
  name: string;
  /** what it brought a day, in money: `broughtPerDay` */
  perDay: number;
}

/**
 * What a train's last round brought a day, in money; a round shorter than a day counts as a day, as
 * a new train's first does. A train with no closed round is measured over the one it is on.
 */
export function broughtPerDay(t: Pick<Train, 'trip' | 'lastTrip'>, now: number): number {
  const trip = t.lastTrip ?? t.trip;
  const span = (t.lastTrip ? trip.endedAt : now) - trip.startedAt;
  return (trip.worth + trip.income) / Math.max(1, span / daySeconds());
}

interface Watch {
  sentAt: number;
  perDayBefore: number;
  /** what the other trains brought a day: before it and after it alike */
  others: number;
  replaced?: string;
  /** the rounds closed since it was sent out */
  rounds: TripStats[];
  seen: TripStats | null;
  /** what it had set down at the last look, and when that last grew */
  set: number;
  setAt: number;
}

/** Seconds without anything more set down after which an unloading counts as over. */
const SETTLED = 4;
/** The share of the room a load has to fill before a first round is told of. */
const A_LOAD = 0.25;

export class TrainRewards {
  private watching = new Map<number, Watch>();
  private told = new Set<number>();

  constructor(private readonly fleet: Pick<Fleet, 'trains' | 'byId'>) {}

  /** Follow a train just sent out; a train already reported is not followed again. */
  watch(train: Pick<Train, 'id' | 'lastTrip'>, now: number, replaced?: Replaced) {
    if (this.told.has(train.id) || this.watching.has(train.id)) return;
    let others = 0;
    for (const t of this.fleet.trains) {
      const trip = t.lastTrip;
      if (t.id === train.id || !trip) continue;
      const days = (trip.endedAt - trip.startedAt) / daySeconds();
      if (days > 0) others += (trip.worth + trip.income) / days;
    }
    this.watching.set(train.id, {
      sentAt: now,
      perDayBefore: others + (replaced?.perDay ?? 0),
      others,
      ...(replaced ? { replaced: replaced.name } : {}),
      rounds: [],
      seen: train.lastTrip,
      set: 0,
      setAt: now,
    });
  }

  /**
   * The rewards that have come due: told once the load is worth telling, a full round trip or half
   * of what the train can carry set down, and its unloading is over. A train that left service is
   * dropped untold.
   */
  update(now: number): TrainReward[] {
    const out: TrainReward[] = [];
    for (const [id, w] of this.watching) {
      const t = this.fleet.byId(id);
      if (!t) {
        this.watching.delete(id);
        continue;
      }
      if (t.lastTrip && t.lastTrip !== w.seen) w.rounds.push((w.seen = t.lastTrip));
      const units: Record<string, number> = {};
      let money = 0;
      let value = 0;
      for (const trip of [...w.rounds, t.trip]) {
        for (const [good, n] of Object.entries(trip.delivered))
          units[good] = (units[good] ?? 0) + n;
        money += trip.income + trip.paid;
        value += trip.worth + trip.income;
      }
      // a splash from the loading gauge is nothing to tell: a whole unit, or money
      const set = Object.values(units).reduce((a, n) => a + n, 0);
      const brought = money >= 1 || set >= 1;
      const room = t.wagons.reduce((a, c) => a + c.def.capacity * levelMul(c.level), 0);
      if (set !== w.set) {
        w.set = set;
        w.setAt = now;
      }
      const worthTelling =
        w.rounds.length > 1 ||
        (w.rounds.length > 0 && set >= room * A_LOAD) ||
        (room > 0 && set >= room / 2);
      // a first load still being set down is waited for; after a round it has all arrived, and a
      // train standing to load again must not hold the news back
      const unloading = (w.rounds.length === 0 && t.state === 'loading') || now - w.setAt < SETTLED;
      if (!brought || !worthTelling || unloading) continue;
      // a quick first trip is not a day's work: less than a day counts as one
      const days = Math.max(1, (now - w.sentAt) / daySeconds());
      out.push({
        trainId: id,
        units,
        money,
        perDayBefore: w.perDayBefore,
        perDayAfter: w.others + value / days,
        ...(w.replaced === undefined ? {} : { replaced: w.replaced }),
      });
      this.watching.delete(id);
      this.told.add(id);
    }
    return out;
  }
}
