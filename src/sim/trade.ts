import { CARGO, cargoDef } from './cargo';
import { rules, weekSeconds } from './rules';
import { MARKET_DAY_SELL_MUL, hasResearch, isMarketDay } from './researchEffects';
import { hash2 } from '../engine/rng';
import type { ResourceStore, StoreRegistry } from './stores';
import type { Economy } from './economy';

/** Spot market multipliers on the base price (buying dear, selling cheap). */
export const BUY_MUL = 1.6;
/** Bulk Buying (research): the share of the price the player still pays. */
const bulk = () => (hasResearch('bulk_buying') ? 0.8 : 1);
export const SELL_MUL = 0.6;
/** Standing deals get a little better rate than one-off spot trades. */
export const DEAL_BONUS = 0.9;
/** Fuels whose market price drifts: a slow random walk, one step per week, within ±40 %. */
export const DRIFTING = ['oil', 'diesel', 'crude'];
const DRIFT_MIN = 0.6;
export const DRIFT_MAX = 1.4;
const DRIFT_STEP = 0.12;
/** What the population needs: always bought when it runs out, whatever `TradeDesk.autoBuy` holds. */
export const ALWAYS_BOUGHT = ['food'];
/** A climb this close to nothing is dropped. */
const SHORT_MUL_GONE = 1.001;
/** Game seconds `TradeDesk.spending` adds up: a game minute. */
const SPENDING_WINDOW = 60;

export interface TradeDeal {
  resource: string;
  /** units bought (positive) or sold (negative) per cycle */
  perCycle: number;
}
export interface TradeSettlement {
  resource: string;
  units: number;
  money: number;
}

/** What the desk asks of the stores: the store a key names, the selected one. */
export type DeskStores = Pick<StoreRegistry, 'byKey' | 'selected'>;

/**
 * Standing trade deals, settled once per cycle with one store: buy so much of a resource per
 * cycle, or sell so much. A deal settles what is affordable, on hand and under the cap at the
 * time; the rest is skipped. Also keeps the fuel price walk every market price is multiplied with,
 * and sells what ran out (`buyShort`), which pushes the good's price up until it is no longer bought.
 */
export class TradeDesk {
  deals = new Map<string, number>();
  /** goods the player has bought when they run out, for works and trains alike; food needs none */
  autoBuy = new Set<string>();
  /** how far buying has pushed each good's price up; a good at 1 is not here */
  private short = new Map<string, number>();
  /** goods bought since the last tick: their price does not slide back; not saved */
  private boughtSince = new Set<string>();
  /** what `buyShort` took, by the game second, oldest first, for `spending`; not saved */
  private spent: { at: number; money: Map<string, number> }[] = [];
  /** game time of the last tick; null at the first after a new game or a load, when none passed */
  private lastTick: number | null = null;
  /**
   * The key of the store the deals settle with (the one selected when they were set); null, or a
   * store since gone, settles with the store selected at the time.
   */
  storeKey: string | null = null;
  /** game time of the next settlement */
  nextAt = 0;
  /** current fuel price multiplier (oil, diesel, crude) */
  fuelMul = 1;
  /** Week the walk last stepped; the saved field name is retained for compatibility. */
  private driftDay = 0;
  /** seeds the walk; the game sets it to the world seed */
  seed = 0;
  onSettled: ((s: TradeSettlement[]) => void) | null = null;
  /** where the calendar day is read from; the sim step sets it */
  dayOf: () => number = () => 1;

  /** Does this resource's price drift? */
  drifts(resource: string) {
    return DRIFTING.includes(resource);
  }
  /** Market price multiplier of a resource: the fuel walk for fuels, times what buying added. */
  priceMul(resource: string) {
    return (this.drifts(resource) ? this.fuelMul : 1) * this.shortMul(resource);
  }
  /** How far buying what ran out has pushed a good's price up (1 for none). */
  shortMul(resource: string) {
    return this.short.get(resource) ?? 1;
  }
  /** Is this good bought when it runs out? Food always, the rest under `autoBuy`. */
  buysShort(resource: string) {
    return ALWAYS_BOUGHT.includes(resource) || this.autoBuy.has(resource);
  }
  /**
   * Buy what ran out at the spot price, with no check of the money, and the good's price climbs up
   * to `rules.shortPriceMax`. Returns the units bought: all of them.
   */
  buyShort(resource: string, units: number, economy: Economy) {
    const money = units * this.spotQuote(resource).buy;
    economy.charge(money, 'purchase');
    const mul = this.shortMul(resource) * (1 + rules.shortPriceRise * units);
    this.short.set(resource, Math.min(rules.shortPriceMax, mul));
    this.boughtSince.add(resource);
    const at = Math.floor(this.lastTick ?? 0);
    let second = this.spent[this.spent.length - 1];
    if (second?.at !== at) {
      second = { at, money: new Map() };
      this.spent.push(second);
    }
    second.money.set(resource, (second.money.get(resource) ?? 0) + money);
    return units;
  }
  /** Money `buyShort` took over the last game minute, per good. */
  spending() {
    const out = new Map<string, number>();
    for (const { money } of this.spent)
      for (const [id, v] of money) out.set(id, (out.get(id) ?? 0) + v);
    return out;
  }
  /** The prices of the goods not bought since the last tick slide back toward normal. */
  private slide(now: number) {
    const dt = this.lastTick === null ? 0 : now - this.lastTick;
    this.lastTick = now;
    const keep = dt > 0 ? Math.exp(-dt / (rules.shortPriceSlide * weekSeconds())) : 1;
    for (const [id, mul] of this.short) {
      if (this.boughtSince.has(id)) continue;
      const left = 1 + (mul - 1) * keep;
      if (left <= SHORT_MUL_GONE) this.short.delete(id);
      else this.short.set(id, left);
    }
    this.boughtSince.clear();
    while (this.spent.length && this.spent[0].at <= now - SPENDING_WINDOW) this.spent.shift();
  }
  /** One-off spot prices per unit, rounded to the cent: what the market shows and trades at. */
  spotQuote(resource: string): { buy: number; sell: number } {
    const price = cargoDef(resource).price;
    const drift = this.priceMul(resource);
    const day = isMarketDay(this.dayOf()) ? MARKET_DAY_SELL_MUL : 1;
    return {
      buy: Math.round(price * BUY_MUL * bulk() * rules.spotPriceMul * drift * 100) / 100,
      sell: Math.round(price * SELL_MUL * rules.spotPriceMul * drift * day * 100) / 100,
    };
  }
  buyPrice(resource: string) {
    return (
      cargoDef(resource).price *
      BUY_MUL *
      bulk() *
      DEAL_BONUS *
      rules.spotPriceMul *
      this.priceMul(resource)
    );
  }
  /** A deal's price a unit; `today` for goods that change hands now, at the price of the day. */
  sellPrice(resource: string, today = false) {
    // a deal settles a week's goods at one moment, so it takes the market day as the one day in
    // seven it is, whichever day it settles on
    const marketDays = today ? +isMarketDay(this.dayOf()) : hasResearch('market_day') ? 1 / 7 : 0;
    const day = 1 + (MARKET_DAY_SELL_MUL - 1) * marketDays;
    return (
      cargoDef(resource).price *
      SELL_MUL *
      (2 - DEAL_BONUS) *
      rules.spotPriceMul *
      this.priceMul(resource) *
      day
    );
  }
  cycleSeconds() {
    return weekSeconds();
  }
  set(resource: string, perCycle: number) {
    if (!perCycle) this.deals.delete(resource);
    else this.deals.set(resource, perCycle);
  }
  get(resource: string) {
    return this.deals.get(resource) ?? 0;
  }
  /** Money in (positive) or out per cycle if every deal settled in full. */
  balancePerCycle() {
    let m = 0;
    for (const [r, n] of this.deals) m += n > 0 ? -n * this.buyPrice(r) : -n * this.sellPrice(r);
    return m;
  }
  /** One step of the fuel price walk per in-game day (deterministic per seed and day). */
  private drift(now: number) {
    const day = Math.floor(now / weekSeconds());
    if (day <= this.driftDay) return;
    // catch up at most a few days at once (a long-idle save should not spin the walk)
    const from = Math.max(this.driftDay, day - 5);
    for (let d = from + 1; d <= day; d++) {
      const step = (hash2(d, 7, this.seed ^ 0x0f1e) - 0.5) * 2 * DRIFT_STEP;
      // a light pull back to 1 keeps the walk wandering around the base price
      this.fuelMul = Math.max(
        DRIFT_MIN,
        Math.min(DRIFT_MAX, this.fuelMul + step + (1 - this.fuelMul) * 0.05),
      );
    }
    this.driftDay = day;
  }
  /** The store the deals settle with now: `storeKey`'s, else the selected one. */
  storeIn(stores: DeskStores): ResourceStore | null {
    const own = this.storeKey !== null ? stores.byKey(this.storeKey) : undefined;
    return own ?? stores.selected;
  }
  tick(now: number, stores: DeskStores, economy: Economy) {
    this.drift(now);
    this.slide(now);
    if (this.nextAt === 0) this.nextAt = now + this.cycleSeconds();
    if (now < this.nextAt) return;
    this.nextAt += this.cycleSeconds();
    const stock = this.storeIn(stores);
    if (!stock) return;
    const out: TradeSettlement[] = [];
    for (const [r, n] of this.deals) {
      if (!CARGO.some((c) => c.id === r)) continue;
      if (n > 0) {
        const room = Math.max(0, stock.cap(r) - stock.get(r));
        const price = this.buyPrice(r);
        let affordable = Math.floor(economy.money / Math.max(0.01, price));
        // the money must stay above 0: paying for the last unit would end the game
        if (affordable * price >= economy.money) affordable--;
        const qty = Math.floor(Math.min(n, room, affordable));
        if (qty <= 0) continue;
        // goods come only for money taken
        if (!economy.spend(qty * price, 'purchase')) continue;
        stock.add(r, qty);
        out.push({ resource: r, units: qty, money: -qty * price });
      } else {
        const qty = Math.floor(Math.min(-n, stock.get(r)));
        if (qty <= 0) continue;
        stock.take(r, qty);
        const money = qty * this.sellPrice(r);
        economy.earn(money, 'trade');
        out.push({ resource: r, units: -qty, money });
      }
    }
    if (out.length) this.onSettled?.(out);
  }
  /**
   * The desk as saved; `storeKey`, `autoBuy` and `short` only once they hold something, so a fresh
   * desk saves as it always has.
   */
  toJSON(): {
    deals: Record<string, number>;
    nextAt: number;
    fuelMul: number;
    driftDay: number;
    storeKey?: string;
    autoBuy?: string[];
    short?: Record<string, number>;
  } {
    return {
      deals: Object.fromEntries(this.deals),
      nextAt: this.nextAt,
      fuelMul: this.fuelMul,
      driftDay: this.driftDay,
      ...(this.storeKey !== null ? { storeKey: this.storeKey } : {}),
      ...(this.autoBuy.size ? { autoBuy: [...this.autoBuy] } : {}),
      ...(this.short.size ? { short: Object.fromEntries(this.short) } : {}),
    };
  }
  load(
    j:
      | {
          deals?: Record<string, number>;
          nextAt?: number;
          fuelMul?: number;
          driftDay?: number;
          /** absent from a desk that settles with the selected store, and from older saves */
          storeKey?: string | null;
          /** both absent while empty, and from older saves */
          autoBuy?: string[];
          short?: Record<string, number>;
        }
      | undefined,
  ) {
    this.deals = new Map(Object.entries(j?.deals ?? {}));
    this.nextAt = j?.nextAt ?? 0;
    this.fuelMul = Math.max(DRIFT_MIN, Math.min(DRIFT_MAX, j?.fuelMul ?? 1));
    this.driftDay = j?.driftDay ?? 0;
    this.storeKey = typeof j?.storeKey === 'string' ? j.storeKey : null;
    const auto = Array.isArray(j?.autoBuy) ? j.autoBuy : [];
    this.autoBuy = new Set(auto.filter((id) => CARGO.some((c) => c.id === id)));
    this.short = new Map(
      Object.entries(j?.short ?? {}).filter(([, mul]) => Number.isFinite(mul) && mul > 1),
    );
    this.boughtSince.clear();
    this.spent = [];
    this.lastTick = null;
  }
}
