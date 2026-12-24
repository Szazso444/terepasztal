import { content, dataName, type ContractTemplate, type ContractRarityDef } from '../data/content';
import { rules, daySeconds, type Rules } from './rules';
import { Rng } from '../engine/rng';
import { LEVELS, type Station } from './stations';
import type { Builder } from './build';
import type { Economy } from './economy';
import { cargoDef } from './cargo';
import type { DeliveryEvent } from './trains';
import { CONTRACT_RARITIES, type ContractRarity } from './save';
import { railAge } from './ages';

export type { ContractTemplate, ContractRarityDef };
export type { ContractRarity };
export type ContractStatus = 'offer' | 'active' | 'done' | 'failed' | 'expired' | 'cancelled';

export interface Contract {
  id: number;
  templateId: string;
  name: string;
  /** multiplier layer over the template: bigger ask, bigger reward */
  rarity: ContractRarity;
  cargo: string;
  amount: number;
  delivered: number;
  originId: number;
  destId: number;
  payout: number;
  /** duration in in-game seconds once accepted */
  duration: number;
  /** absolute game time when the offer disappears / the active contract fails */
  expires: number;
  acceptedAt: number;
  status: ContractStatus;
  /** train working the contract (null: nobody could, or not accepted yet) */
  trainId: number | null;
}

/**
 * What a finished contract paid, in parts (`ContractEvent.parts` of a completion): the offered
 * payout, the bonus for being quick, the bonus for the run of on-time contracts before it, and the
 * length of that run (the streak the bonus came from; the next completion sees one more).
 */
export interface PayoutParts {
  base: number;
  speedBonus: number;
  streakBonus: number;
  /** contracts completed in a row before this one (0 = this one starts a streak) */
  streak: number;
  total: number;
}

export interface ContractEvent {
  kind: 'completed' | 'failed' | 'accepted' | 'offered' | 'cancelled' | 'expired';
  contract: Contract;
  /** on 'completed': how the money was made up */
  parts?: PayoutParts;
  /** on 'failed' and 'cancelled': the streak this ended (0 when there was none) */
  lostStreak?: number;
}

/** What a new offer becomes by the player's policy for its rarity: taken, dropped, or left to ask. */
export type OfferPolicy = 'accept' | 'prompt' | 'deny';

/**
 * Apply a policy to a new offer. This is the one place the rule lives: an offer is never accepted
 * automatically when the money does not cover missing it and every contract already taken (those
 * misses would end the game), nor while the land is full; it stays on the board to be answered by
 * the player.
 * Returns what became of it.
 */
export function answerOffer(
  board: ContractBoard,
  c: Contract,
  policy: OfferPolicy,
  now: number,
): 'accepted' | 'declined' | 'asked' {
  if (policy === 'deny') {
    board.decline(c);
    return 'declined';
  }
  if (policy === 'accept' && board.allFinesCovered(c) && board.accept(c, now)) return 'accepted';
  return 'asked';
}

/** What each age up to the last rail age adds to a contract's amount, and to its pay. */
export const AMOUNT_PER_AGE = 0.25;
export const PAY_PER_AGE = 0.15;

const contractData = content.contracts;
const TEMPLATES: ContractTemplate[] = contractData.templates;
const RARITIES: ContractRarityDef[] = contractData.rarities;
/**
 * A contract's name as the player reads it. A contract keeps the name the data gives its template,
 * in English whatever the language on screen; the save holds that one.
 */
export function contractTitle(name: string): string {
  return TEMPLATES.find((t) => dataName(t) === name)?.name ?? name;
}

/** Numbers behind a rarity (Common when the data lacks it). */
export function rarityDef(id: ContractRarity): ContractRarityDef {
  return (
    RARITIES.find((r) => r.id === id) ??
    RARITIES[0] ?? {
      id: 'common',
      name: 'Common',
      weight: 1,
      rewardMul: 1,
      amountMul: 1,
      deadlineMul: 1,
    }
  );
}

/**
 * Contracts the player's land supports: the most open offers, and the most active contracts. The
 * start land alone gives `contractOfferCount`; each chunk owned beyond it adds
 * `contractOffersPerChunk`, rounded down; `contractOfferMax` caps the sum.
 */
export function contractLimit(land: number, r: Rules = rules): number {
  const extra = Math.max(0, land - 1) * r.contractOffersPerChunk;
  // a hair over the product, so ten chunks at 0.1 count the whole offer they make
  const n = r.contractOfferCount + Math.floor(extra + 1e-9);
  return Math.max(1, Math.min(r.contractOfferMax, n));
}

/**
 * What an offer may ask of the station it names (see `daysNeeded`). An offer is feasible when the
 * origin can really make what it asks within the deadline, and a modest train can carry it there.
 * The first contracts of a game are fed by one level-1 farm making a few units a day, so an ask
 * sized by the template alone (52 wheat in 2.6 days) could never be met.
 */
/** The share of the origin's supply an offer may ask for: the rest is margin for a slow load, a closed day, a season turning. */
export const SUPPLY_MARGIN = 0.6;
/** The least an offer asks, units: a weaker source stretches the deadline instead (up to `MAX_STRETCH_DAYS`). */
export const MIN_OFFER_AMOUNT = 8;
/** The most days a deadline is stretched past the template's to fit a weak source. A rush order is never stretched. */
export const MAX_STRETCH_DAYS = 5;
/** A modest train: two small wagons, a slow engine, a long stop at each end. */
export const MODEST_TRAIN = { load: 30, tilesPerSecond: 0.5, dwellSeconds: 40 } as const;
/** The share of the deadline that carrying the goods may take. */
export const HAUL_MARGIN = 0.6;

/**
 * What an origin station makes of a cargo a game day, at its level, ground and season right now,
 * counted at the `staple` pace: the harvest of building materials runs faster so that trains can
 * be built, and asks, deadlines and payouts stay at the size the contract templates are priced for.
 */
export function outputPerDay(from: Station): number {
  const pace = from.def.staple
    ? 1
    : LEVELS.staple[from.level - 1] / LEVELS.production[from.level - 1];
  return (
    (from.productionPerWeek * pace * from.productionMul) /
    7 /
    Math.max(1, from.producedCargo().length)
  );
}
/**
 * Days of its own output an origin that draws on the shared stock counts as holding. On Easy a
 * producer's goods go straight into the stock every station and the player share (start goods
 * included), so what `Station.stored` reads there is the whole pile, not the farm's: 300 wheat the
 * game started with made the first offer 120 wheat for 12,580. The offer counts the stock only as
 * far as the origin could have made it itself in this many days.
 */
export const SHARED_STOCK_DAYS = 1;
/** What the origin holds of the cargo, as the board counts it (see `SHARED_STOCK_DAYS`). */
export function onHand(from: Station, cargo: string): number {
  const held = from.stored(cargo);
  return from.outlet?.key === 'global'
    ? Math.min(held, outputPerDay(from) * SHARED_STOCK_DAYS)
    : held;
}
/** Units of the cargo the origin can have by `days` from now: what stands there and what it makes. */
export function supplyWithin(from: Station, cargo: string, days: number): number {
  return onHand(from, cargo) + outputPerDay(from) * days;
}
/** Game days a modest train needs to carry `amount` over `dist` tiles, with the margin. */
export function haulDays(amount: number, dist: number): number {
  const trips = Math.ceil(amount / MODEST_TRAIN.load);
  const perTrip = (2 * dist) / MODEST_TRAIN.tilesPerSecond + MODEST_TRAIN.dwellSeconds;
  return (trips * perTrip) / daySeconds() / HAUL_MARGIN;
}
/** The shortest deadline, in game days, at which an ask of `amount` is feasible; Infinity for none. */
export function daysNeeded(from: Station, cargo: string, amount: number, dist: number): number {
  const rate = outputPerDay(from);
  const short = amount / SUPPLY_MARGIN - onHand(from, cargo);
  const forSupply = short <= 0 ? 0 : rate > 0 ? short / rate : Infinity;
  return Math.max(forSupply, haulDays(amount, dist));
}
/** Tiles between two stations as the board counts them. */
const tiles = (a: Station, b: Station) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
/** The shortest deadline any rarity gives a rush order: the least ask must fit even that. */
const TIGHTEST_RARITY = Math.min(1, ...RARITIES.map((r) => r.deadlineMul));
/** The deadline of the least ask a template makes, game days, at its tightest rarity. */
const leastDays = (tpl: ContractTemplate, p: { from: Station; to: Station }) =>
  (tpl.baseDays + tiles(p.from, p.to) * tpl.daysPerTile + MIN_OFFER_AMOUNT / 60) *
  (tpl.rarityDeadline ? TIGHTEST_RARITY : 1) *
  rules.deadlineMul;
/** A rush order is never stretched: only an origin that can meet it in its own time will do. */
const templateFits = (tpl: ContractTemplate, p: { from: Station; to: Station; cargo: string }) =>
  daysNeeded(p.from, p.cargo, MIN_OFFER_AMOUNT, tiles(p.from, p.to)) <=
  leastDays(tpl, p) + (tpl.rarityDeadline ? 0 : MAX_STRETCH_DAYS);
/**
 * Whether an offer could be made for the pair at all: its origin meets the least ask within the
 * longest stretch of the gentlest template. A producer on bare ground (a tenth of a unit a day)
 * never is, and the board does not offer what cannot be done.
 */
export function pairIsOfferable(from: Station, to: Station, cargo: string): boolean {
  return daysNeeded(from, cargo, MIN_OFFER_AMOUNT, tiles(from, to)) <= MAX_STRETCH_DAYS + 1;
}
/** Whether a contract's ask fits its origin and its deadline, as it stands (what the generator keeps). */
export function isFeasible(c: Contract, from: Station, to: Station): boolean {
  const days = c.duration / daySeconds();
  const dist = Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
  return daysNeeded(from, c.cargo, c.amount, dist) <= days + 1e-9;
}

/** How often, in game days, the board looks for an empty offer slot it could fill. */
export const FILL_CHECK_DAYS = 0.25;

/** Generates offers, tracks active contracts and applies deliveries. */
export class ContractBoard {
  contracts: Contract[] = [];
  private nextId = 1;
  private nextRefresh = 0;
  /** When an empty offer slot is next looked at (not saved: a loaded board looks at once). */
  private nextFill = 0;
  /** `streak`: contracts completed in a row since the last failure or cancellation (saved) */
  stats = { completed: 0, failed: 0, streak: 0 };
  /** the game time of the last tick (saved), for a delivery that does not say when it was */
  private lastNow = 0;
  onEvent: ((e: ContractEvent) => void) | null = null;

  constructor(
    readonly rng: Rng,
    readonly builder: Builder,
    readonly economy: Economy,
  ) {}

  get offers() {
    return this.contracts.filter((c) => c.status === 'offer');
  }
  get active() {
    return this.contracts.filter((c) => c.status === 'active');
  }
  byId(id: number) {
    return this.contracts.find((c) => c.id === id);
  }
  /** Open offers, and active contracts, the land the player owns now supports (`contractLimit`). */
  limit() {
    return contractLimit(this.builder.regions.landCount());
  }
  /** True when the player holds as many active contracts as their land supports, or more. */
  activeFull() {
    return this.active.length >= this.limit();
  }

  /** Every valid (origin, destination, cargo) triple given current stations. */
  pairs(): { from: Station; to: Station; cargo: string }[] {
    const out: { from: Station; to: Station; cargo: string }[] = [];
    for (const from of this.builder.stations) {
      if (from.def.contracts === false || !this.builder.platformTiles(from).length) continue;
      for (const cargo of from.producedCargo())
        for (const to of this.builder.stations) {
          if (
            to === from ||
            to.def.contracts === false ||
            !to.accepts(cargo) ||
            !this.builder.platformTiles(to).length
          )
            continue;
          out.push({ from, to, cargo });
        }
    }
    return out;
  }

  /** The pairs an offer could be made for: those whose origin can meet even the least ask in time. */
  private offerable(): { from: Station; to: Station; cargo: string }[] {
    return this.pairs().filter((p) => pairIsOfferable(p.from, p.to, p.cargo));
  }

  canGenerate() {
    return this.offerable().length > 0;
  }

  /** Weighted rarity roll; a rarity at its open-offer cap (Legendary: one at a time) is skipped. */
  private rollRarity(): ContractRarityDef {
    const open = this.offers;
    const pool = RARITIES.filter(
      (r) =>
        CONTRACT_RARITIES.includes(r.id as ContractRarity) &&
        (r.maxOpen === undefined || open.filter((o) => o.rarity === r.id).length < r.maxOpen),
    );
    const totalW = pool.reduce((a, r) => a + r.weight, 0);
    let x = this.rng.next() * totalW;
    for (const r of pool) {
      x -= r.weight;
      if (x <= 0) return r;
    }
    return pool[0] ?? rarityDef('common');
  }

  generate(now: number, force = false): Contract | null {
    const pairs = this.offerable();
    if (!pairs.length) return null;
    // the ages after electric bring no contracts of their own: they ask and pay as electric does
    const tier = railAge(this.economy.tier);
    // a template is drawn only among those some pair can meet (a rush order needs an origin that
    // meets it in its own time); with every template open this is the draw it always was
    const templates = TEMPLATES.filter(
      (t) => t.minTier <= tier && pairs.some((p) => templateFits(t, p)),
    );
    if (!templates.length) return null;
    const totalW = templates.reduce((a, t) => a + t.weight, 0);
    let r = this.rng.next() * totalW;
    let tpl = templates[0];
    for (const t of templates) {
      r -= t.weight;
      if (r <= 0) {
        tpl = t;
        break;
      }
    }
    const stretch = tpl.rarityDeadline ? 0 : MAX_STRETCH_DAYS;
    const viable = pairs.filter((p) => templateFits(tpl, p));
    // avoid duplicating an identical open offer unless forced
    const pair = this.rng.pick(viable);
    if (
      !force &&
      this.offers.some(
        (o) =>
          o.originId === pair.from.id &&
          o.destId === pair.to.id &&
          o.cargo === pair.cargo &&
          o.templateId === tpl.id,
      )
    )
      return null;
    const rar = this.rollRarity();
    const scale = 1 + tier * AMOUNT_PER_AGE;
    const asked = Math.round(this.rng.int(tpl.amount[0], tpl.amount[1]) * scale * rar.amountMul);
    const dist = tiles(pair.from, pair.to);
    // the template's deadline for an amount, in game days, tuning included
    const daysFor = (a: number) =>
      (tpl.baseDays + dist * tpl.daysPerTile + a / 60) *
      (tpl.rarityDeadline ? rar.deadlineMul : 1) *
      rules.deadlineMul;
    // what the origin can make and a modest train carry: a weak source gets a longer deadline (a
    // rush order none), then a smaller ask; a source that cannot meet even the least ask gets no offer
    let amount = asked;
    while (
      amount > MIN_OFFER_AMOUNT &&
      daysNeeded(pair.from, pair.cargo, amount, dist) > daysFor(amount) + stretch
    )
      amount--;
    const needed = daysNeeded(pair.from, pair.cargo, amount, dist);
    if (needed > daysFor(amount) + stretch) return null;
    const durationDays = Math.max(daysFor(amount), needed);
    const price = cargoDef(pair.cargo).price;
    const payout = Math.round(
      rules.payoutMul *
        amount *
        price *
        tpl.payoutMul *
        (1 + dist / 80) *
        (1 + tier * PAY_PER_AGE) *
        rar.rewardMul,
    );
    const c: Contract = {
      id: this.nextId++,
      templateId: tpl.id,
      name: dataName(tpl),
      rarity: rar.id as ContractRarity,
      cargo: pair.cargo,
      amount,
      delivered: 0,
      originId: pair.from.id,
      destId: pair.to.id,
      payout,
      duration: durationDays * daySeconds(),
      expires: now + contractData.offerLifetimeDays * daySeconds(),
      acceptedAt: 0,
      status: 'offer',
      trainId: null,
    };
    this.contracts.push(c);
    this.onEvent?.({ kind: 'offered', contract: c });
    return c;
  }

  /** Take an offer on. Refused (false) for anything but an offer, or while `activeFull()`. */
  accept(c: Contract, now: number) {
    if (c.status !== 'offer' || this.activeFull()) return false;
    c.status = 'active';
    c.acceptedAt = now;
    this.lastNow = Math.max(this.lastNow, now);
    c.expires = now + c.duration;
    this.onEvent?.({ kind: 'accepted', contract: c });
    return true;
  }

  /** Drop an offer; costs nothing before acceptance. */
  decline(c: Contract) {
    if (c.status !== 'offer') return;
    c.status = 'expired';
  }

  /**
   * The station a contract lapsed for is back (an undo): it stands as it did, its deadline as it
   * was, in the list again if the list has pruned it.
   */
  revive(c: Contract, status: 'offer' | 'active') {
    c.status = status;
    if (!this.contracts.includes(c)) this.contracts.push(c);
  }

  /**
   * Fee for cancelling an active contract: a share (half) of what missing its deadline would cost,
   * so giving up is never the cheap way out of a failure the player sees coming. Nothing where
   * the fine is nothing (Easy).
   */
  cancelFine(c: Contract) {
    return Math.round(this.failFine(c) * contractData.cancelFineShare);
  }
  /** The share of a payout added for being quick, when finished `elapsed` seconds after accepting. */
  speedBonusShare(c: Contract, elapsed: number) {
    return elapsed <= c.duration * rules.contractSpeedWithin ? rules.contractSpeedBonus : 0;
  }
  /** The share added for a run of `streak` on-time contracts before this one. */
  streakBonusShare(streak: number) {
    return Math.min(rules.contractStreakMax, Math.max(0, streak) * rules.contractStreakStep);
  }
  /** What completing `c` at `now` would pay, as the next completion will settle it. */
  payoutParts(c: Contract, now: number): PayoutParts {
    const streak = this.stats.streak;
    const speedBonus = Math.round(c.payout * this.speedBonusShare(c, now - c.acceptedAt));
    const streakBonus = Math.round(c.payout * this.streakBonusShare(streak));
    return {
      base: c.payout,
      speedBonus,
      streakBonus,
      streak,
      total: c.payout + speedBonus + streakBonus,
    };
  }
  /** Fine for missing the deadline. */
  failFine(c: Contract) {
    return Math.round(c.payout * contractData.failFine * rules.failPenaltyMul);
  }
  /**
   * Whether the money covers the fine for missing `c`'s deadline. It is charged with no check, and
   * a charge that leaves nothing ends the game, so an offer for which this is false is a risk the
   * player must take knowingly (never automatically, see `answerOffer`).
   */
  fineCovered(c: Contract) {
    return this.economy.canAfford(this.failFine(c));
  }
  /**
   * Whether the money covers missing `c` and every active contract too: several fines can be due
   * before any of them pays, and each alone may fit where their sum does not.
   */
  allFinesCovered(c: Contract) {
    const taken = this.active.filter((a) => a !== c).reduce((sum, a) => sum + this.failFine(a), 0);
    return this.economy.canAfford(taken + this.failFine(c));
  }
  /**
   * The quick-delivery window of an active contract: how long it stays open (seconds) and what
   * finishing inside it adds. Null once it has passed, for a contract not active, or when the rule
   * adds nothing.
   */
  speedWindow(c: Contract, now: number): { left: number; bonus: number } | null {
    if (c.status !== 'active') return null;
    // the same comparison `speedBonusShare` makes, so the window is open exactly while the bonus applies
    const left = c.duration * rules.contractSpeedWithin - (now - c.acceptedAt);
    const bonus = Math.round(c.payout * rules.contractSpeedBonus);
    return left >= 0 && bonus > 0 ? { left, bonus } : null;
  }
  /**
   * What an offer would add on top of its payout if it were accepted now and the player is as
   * quick as the rule asks: the quick-delivery bonus and the streak bonus of the run so far.
   */
  offerBonuses(c: Contract): { quick: number; streak: number } {
    return {
      quick: Math.round(c.payout * rules.contractSpeedBonus),
      streak: Math.round(c.payout * this.streakBonusShare(this.stats.streak)),
    };
  }

  /**
   * Can an active contract be given up now: the fine must leave some money, since cancelling is
   * the player's click and no click ends the game.
   */
  canCancel(c: Contract) {
    return c.status === 'active' && this.economy.canAfford(this.cancelFine(c));
  }

  /**
   * Give up an active contract: the cancellation fine is charged, the train is released. False,
   * and nothing changes, when the fine would take the last of the money (`canCancel`).
   */
  cancel(c: Contract) {
    if (!this.canCancel(c)) return false;
    c.status = 'cancelled';
    const lostStreak = this.stats.streak;
    this.stats.streak = 0;
    this.economy.charge(this.cancelFine(c));
    this.onEvent?.({ kind: 'cancelled', contract: c, lostStreak });
    return true;
  }

  /** Fraction of the deadline remaining (1 = just accepted). */
  remaining(c: Contract, now: number) {
    if (c.status !== 'active') return 0;
    return Math.max(0, Math.min(1, (c.expires - now) / c.duration));
  }

  tick(now: number) {
    this.lastNow = now;
    // An empty offer slot is filled within a day of a pair being there to fill it with, so the first
    // contract does not wait for the long refresh below. Nothing is drawn while there is no pair.
    if (now >= this.nextFill) {
      this.nextFill = now + FILL_CHECK_DAYS * daySeconds();
      if (this.offers.length < this.limit() && this.canGenerate()) this.generate(now);
    }
    if (now >= this.nextRefresh) {
      this.nextRefresh = now + rules.contractRefreshDays * daySeconds();
      const want = this.limit();
      // a skipped duplicate or an offer taken at once costs a try: five to spare
      let tries = 0;
      while (this.offers.length < want && tries++ < want + 5) this.generate(now);
    }
    for (const c of this.contracts) {
      if (c.status === 'offer' && now >= c.expires) c.status = 'expired';
      else if (c.status === 'active' && now >= c.expires) this.fail(c);
      else if (
        (c.status === 'offer' || c.status === 'active') &&
        (!this.builder.stationById(c.originId) || !this.builder.stationById(c.destId))
      ) {
        // an endpoint was demolished: the contract lapses without a fine
        c.status = 'expired';
        this.onEvent?.({ kind: 'expired', contract: c });
      }
    }
    // prune old history
    if (this.contracts.length > 80)
      this.contracts = this.contracts
        .filter((c) => c.status === 'offer' || c.status === 'active')
        .concat(
          this.contracts.filter((c) => c.status !== 'offer' && c.status !== 'active').slice(-30),
        );
  }

  private fail(c: Contract) {
    c.status = 'failed';
    this.stats.failed++;
    const lostStreak = this.stats.streak;
    this.stats.streak = 0;
    this.economy.charge(this.failFine(c));
    this.onEvent?.({ kind: 'failed', contract: c, lostStreak });
  }

  /** Apply a delivery to matching active contracts (earliest deadline first). Returns units credited. */
  onDelivery(e: DeliveryEvent, now: number = this.lastNow): number {
    let left = e.amount;
    const matches = this.active
      .filter((c) => c.cargo === e.cargo && c.destId === e.station.id && c.originId === e.origin)
      .sort((a, b) => a.expires - b.expires);
    for (const c of matches) {
      if (left <= 0) break;
      const need = c.amount - c.delivered;
      const n = Math.min(need, left);
      c.delivered += n;
      left -= n;
      if (c.delivered >= c.amount - 1e-6) {
        e.paid = (e.paid ?? 0) + this.complete(c, now);
      }
    }
    return e.amount - left;
  }

  /** Settle a finished contract: pay base, speed and streak, extend the streak. Returns the total. */
  private complete(c: Contract, now: number) {
    c.status = 'done';
    c.delivered = c.amount;
    const parts = this.payoutParts(c, now);
    this.stats.completed++;
    this.stats.streak++;
    const dest = this.builder.stationById(c.destId);
    this.economy.earn(parts.total, 'contract', dest ? { x: dest.x, y: dest.y } : undefined);
    this.onEvent?.({ kind: 'completed', contract: c, parts });
    return parts.total;
  }

  toJSON() {
    return {
      contracts: this.contracts,
      nextId: this.nextId,
      nextRefresh: this.nextRefresh,
      stats: this.stats,
      now: this.lastNow,
      /** offer generator state; a save without it stays on the stream seeded from the map */
      rng: this.rng.state,
    };
  }
  load(
    j: Omit<ReturnType<ContractBoard['toJSON']>, 'rng' | 'now'> & { rng?: unknown; now?: number },
  ) {
    this.contracts = j.contracts.map((c) => ({
      ...c,
      rarity: CONTRACT_RARITIES.includes(c.rarity) ? c.rarity : 'common',
      trainId: c.trainId ?? null,
    }));
    this.nextId = j.nextId;
    this.nextRefresh = j.nextRefresh;
    this.stats = { ...j.stats, streak: j.stats.streak ?? 0 };
    this.lastNow = typeof j.now === 'number' ? j.now : 0;
    if (typeof j.rng === 'number') this.rng.state = j.rng;
  }
}
