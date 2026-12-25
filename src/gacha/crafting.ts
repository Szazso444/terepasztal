import {
  content,
  dataName,
  type Cost,
  type CraftKind,
  type CraftRarity,
  type CraftingConfig,
  type LocoDef,
  type VehicleSize,
} from '../data/content';
import type { Rng } from '../engine/rng';
import { LOCOS, WAGONS, isRetired, itemDef, itemKind, obtainable, type Item } from './items';
import type { Inventory } from './inventory';
import type { Economy } from '../sim/economy';
import { SHOWN_AGES, isHiddenAge } from '../sim/ages';
import { CLASS_LINE, classOf } from '../sim/compat';
import { MAX_LOCOS, MAX_WAGONS } from '../sim/fleet';
import { rules } from '../sim/rules';
import type { TrainGoal } from '../sim/trainGoal';
import { lineAge } from '../world/track';
import { scaleCost, type ResourceStore } from '../sim/stores';

export type { CraftKind };
export const CRAFT_CONFIG: CraftingConfig = content.crafting;
/** ages a recipe can belong to: 0 steam to 5 hyper, a hidden age left out */
export const CRAFT_TIERS = ([0, 1, 2, 3, 4, 5] as const).filter((t) => !isHiddenAge(t));
export type CraftTier = (typeof CRAFT_TIERS)[number];
const LOCO_TYPES: LocoDef['type'][] = ['steam', 'diesel', 'electric'];

/** Age of a model: locomotives by traction type unless they say, wagons by their tier field. */
export function craftTier(defId: string): number {
  if (itemKind(defId) === 'loco') {
    const def = itemDef(defId) as LocoDef;
    return def.tier ?? LOCO_TYPES.indexOf(def.type);
  }
  return WAGONS.find((w) => w.id === defId)?.tier ?? 0;
}
export function craftSize(defId: string): VehicleSize {
  // half-tile narrow stock is priced like small stock
  const s = itemDef(defId).size ?? 'small';
  return s === 'tiny' ? 'small' : s;
}
export function craftRarity(defId: string): CraftRarity {
  return itemDef(defId).rarity;
}
/** Resource ids any crafting table can charge or refund, in table order. */
export function craftResources(): string[] {
  const out: string[] = [];
  const push = (c: Cost) => {
    for (const k of Object.keys(c)) if (!out.includes(k)) out.push(k);
  };
  for (const kind of Object.values(CRAFT_CONFIG.instanceCost))
    for (const c of Object.values(kind)) push(c);
  push(CRAFT_CONFIG.ownedRefund);
  return out;
}
/**
 * Whether the line a model runs on can be laid in age `tier` (`CLASS_LINE`, `lineAge`). The age
 * lock is `rules.lineAgeLocks`; Narrow Gauge also needs `rules.narrowUnlocked`.
 */
export function lineOpen(defId: string, tier: number): boolean {
  const line = CLASS_LINE[classOf(itemDef(defId))];
  if (line === 'narrow' && !rules.narrowUnlocked) return false;
  return !rules.lineAgeLocks || lineAge(line) <= tier;
}
/**
 * The simplest wagon of each kind for Branch Line. Their recipes come with the first standard depot
 * (`Crafting.learnBasics`), so an engine of the new gauge is never left without a wagon to pull.
 */
export const BASIC_WAGONS = ['water_cart', 'wood_hopper', 'flatbed', 'wooden_coach'] as const;
/** Named consists a player keeps at most. */
export const MAX_SAVED = 12;
/** Why no card can be drawn (`Crafting.drawOff`); `noneUseful`: no new model that can run now. */
export type DrawOff = 'pending' | 'locked' | 'noPool' | 'noneUseful' | 'funds';

/** A goal's yard as a save may hold it: a station the game knows and a sensible number of it. */
function isYard(v: unknown): v is { defId: string; count: number } {
  if (!v || typeof v !== 'object') return false;
  const { defId, count: n } = v as Record<string, unknown>;
  return (
    content.stations.defs.some((d) => d.id === defId) &&
    typeof n === 'number' &&
    n >= 1 &&
    n <= 1000
  );
}

/**
 * A goal as a save may hold it: unknown and retired models are dropped, the consist is cut to what
 * a train can have, and a goal with no vehicle left is null. `replaces` is a train of the game in
 * play: a goal keeps it, a saved consist is read without (`keepReplaces`).
 */
export function sanitizeGoal(raw: unknown, keepReplaces = true): TrainGoal | null {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw as Record<string, unknown>;
  const models = (list: unknown, defs: { id: string }[], max: number): string[] =>
    (Array.isArray(list) ? list : [])
      .filter(
        (id): id is string =>
          typeof id === 'string' && defs.some((d) => d.id === id) && !isRetired(id),
      )
      .slice(0, max);
  const locos = models(j.locos, LOCOS, MAX_LOCOS);
  const wagons = models(j.wagons, WAGONS, MAX_WAGONS);
  if (!locos.length && !wagons.length) return null;
  return {
    locos,
    wagons,
    depotId: typeof j.depotId === 'number' && Number.isInteger(j.depotId) ? j.depotId : null,
    ...(typeof j.name === 'string' && j.name ? { name: j.name } : {}),
    ...(keepReplaces && typeof j.replaces === 'number' && Number.isInteger(j.replaces)
      ? { replaces: j.replaces }
      : {}),
    ...(keepReplaces && isYard(j.yard)
      ? { yard: { defId: j.yard.defId, count: Math.floor(j.yard.count) } }
      : {}),
  };
}
/** A counter a save holds: a whole number of 0 or more, else `fallback`. */
function count(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
}

/** Every model of a kind and age a recipe can still be drawn for (retired models are left out). */
export function craftPool(kind: CraftKind, tier: number): string[] {
  const defs = kind === 'loco' ? LOCOS : WAGONS;
  return obtainable(defs.map((d) => d.id)).filter((id) => craftTier(id) === tier);
}

export interface CraftStats {
  unlocks: number;
  crafts: number;
  failures: number;
}
/** A paid draw whose card has not been chosen yet (kept across a reload so the money is not lost). */
export interface PendingDraw {
  kind: CraftKind;
  tier: number;
  cards: string[];
}
export type ChooseResult =
  { defId: string; owned: false } | { defId: string; owned: true; refund: Cost };
export type CraftResult =
  { ok: true; item: Item; cost: Cost } | { ok: false; refund: Cost; cost: Cost };

/**
 * Recipes and building. Step one: pay money for a draw of a few recipe cards of one kind and age
 * and keep one. Step two: spend the resources of a store (the one the player has selected) on an
 * instance of a known recipe; rarer models fail more often and give part of the materials back to
 * that store.
 */
export class Crafting {
  /** model ids the player can build */
  recipes = new Set<string>();
  stats: CraftStats = { unlocks: 0, crafts: 0, failures: 0 };
  pending: PendingDraw | null = null;
  /** draws that cost nothing: one for each age entered, used before money */
  freeDraws = 0;
  /** the train the player is putting together (src/sim/trainGoal.ts) */
  goal: TrainGoal | null = null;
  /** named consists, at most `MAX_SAVED` */
  saved: TrainGoal[] = [];
  /** build moments shown so far: the UI counts them to shorten the later ones */
  moments = 0;
  /** the depot screen stays open after a train is sent out */
  keepDepotOpen = false;
  /** the engine model built last, so that it is not the next one offered */
  lastEngine: string | null = null;

  constructor(
    readonly rng: Rng,
    readonly inventory: Inventory,
    readonly economy: Economy,
  ) {}

  /** Learn the basic wagons not known yet (a standard depot stands); returns the ones learned. */
  learnBasics(): string[] {
    const fresh = BASIC_WAGONS.filter((id) => !this.recipes.has(id) && !isRetired(id));
    for (const id of fresh) this.recipes.add(id);
    return fresh;
  }
  knows(defId: string) {
    return this.recipes.has(defId);
  }
  /** known recipes, locomotives first, rarest first */
  known(): string[] {
    const order: CraftRarity[] = ['L', 'SSR', 'SR', 'R', 'N'];
    return [...this.recipes].sort((a, b) => {
      const ka = itemKind(a) === 'loco' ? 0 : 1;
      const kb = itemKind(b) === 'loco' ? 0 : 1;
      if (ka !== kb) return ka - kb;
      const ra = order.indexOf(craftRarity(a));
      const rb = order.indexOf(craftRarity(b));
      return (
        ra - rb ||
        craftTier(a) - craftTier(b) ||
        dataName(itemDef(a)).localeCompare(dataName(itemDef(b)))
      );
    });
  }

  // ------------------------------------------------------------------ step 1: recipes
  unlockPrice(kind: CraftKind, tier: number): number {
    const prices = CRAFT_CONFIG.unlockPrice[kind];
    return prices[Math.min(tier, prices.length - 1)] ?? 0;
  }
  /**
   * Recipes of an age are open from that age on: the current age or an earlier one. A recipe of a
   * later age can be neither bought nor built, however it came to be known (a save that already
   * holds one keeps it; it waits, listed and locked, until its age begins).
   */
  ageOpen(tier: number) {
    return tier <= this.economy.tier;
  }
  /** A new model of the pool whose line is open now: what every draw holds at least one of. */
  private useful(defId: string): boolean {
    return !this.recipes.has(defId) && lineOpen(defId, this.economy.tier);
  }
  /**
   * The model of the goal that the next draw of this kind and age is sure to hold: the first one
   * without a recipe that can run now. A player who set their heart on an engine gets its card.
   */
  wished(kind: CraftKind, tier: number): string | null {
    const wanted = kind === 'loco' ? this.goal?.locos : this.goal?.wagons;
    return (
      wanted?.find((id) => craftTier(id) === tier && !isRetired(id) && this.useful(id)) ?? null
    );
  }
  /** Why `draw` would give nothing, or null when it would give cards. */
  drawOff(kind: CraftKind, tier: number): DrawOff | null {
    if (this.pending) return 'pending';
    if (!this.ageOpen(tier)) return 'locked';
    const pool = craftPool(kind, tier);
    if (!pool.length) return 'noPool';
    if (!pool.some((id) => this.useful(id))) return 'noneUseful';
    if (!this.freeDraws && !this.economy.canAfford(this.unlockPrice(kind, tier))) return 'funds';
    return null;
  }
  canDraw(kind: CraftKind, tier: number) {
    return !this.drawOff(kind, tier);
  }
  /** An age has begun (`Economy.onAgeUp`): one free draw; a hidden age gives none. */
  onAgeEntered(tier: number) {
    if (!isHiddenAge(tier)) this.freeDraws++;
  }
  /**
   * Take a draw, with a free one when there is one, else for money. Cards are distinct, weighted
   * by rarity, with already-owned recipes weighted down; at least one is new and runs in this age
   * (`lineOpen`), and
   * `wish`, else the goal's own model without a recipe (`wished`), is sure to be among them; when too few unseen recipes exist the draw fills up with owned ones. Returns
   * null, taking nothing, when `drawOff` names a reason.
   */
  draw(kind: CraftKind, tier: number, wish?: string): PendingDraw | null {
    if (this.drawOff(kind, tier)) return null;
    const sureId =
      wish && craftPool(kind, tier).includes(wish) && this.useful(wish)
        ? wish
        : this.wished(kind, tier);
    if (this.freeDraws) this.freeDraws--;
    else if (!this.economy.spend(this.unlockPrice(kind, tier))) return null;
    const pool = craftPool(kind, tier);
    const cards = this.pickCards(pool, CRAFT_CONFIG.cardsPerDraw);
    if (sureId ? !cards.includes(sureId) : !cards.some((id) => this.useful(id))) {
      const [sure] = this.pickCards(
        pool.filter((id) => (sureId ? id === sureId : this.useful(id))),
        1,
      );
      cards[Math.floor(this.rng.next() * cards.length)] = sure;
    }
    this.pending = { kind, tier, cards };
    return this.pending;
  }
  private pickCards(pool: string[], n: number): string[] {
    const left = [...pool];
    const out: string[] = [];
    while (left.length && out.length < n) {
      const weights = left.map((id) => {
        const w = CRAFT_CONFIG.rarityWeight[craftRarity(id)] ?? 0;
        return this.recipes.has(id) ? w * CRAFT_CONFIG.ownedWeight : w;
      });
      const total = weights.reduce((a, v) => a + v, 0);
      let idx = left.length - 1;
      if (total > 0) {
        let r = this.rng.next() * total;
        for (let i = 0; i < left.length; i++) {
          r -= weights[i];
          if (r < 0) {
            idx = i;
            break;
          }
        }
      } else idx = Math.floor(this.rng.next() * left.length);
      out.push(left[idx]);
      left.splice(idx, 1);
    }
    return out;
  }
  /**
   * Keep one card of the pending draw; the others are gone. An owned recipe refunds materials into
   * `store`.
   */
  choose(defId: string, store: ResourceStore): ChooseResult | null {
    if (!this.pending || !this.pending.cards.includes(defId) || isRetired(defId)) return null;
    this.pending = null;
    if (this.recipes.has(defId)) {
      const refund = { ...CRAFT_CONFIG.ownedRefund };
      store.refund(refund);
      return { defId, owned: true, refund };
    }
    this.recipes.add(defId);
    this.stats.unlocks++;
    return { defId, owned: false };
  }

  // ------------------------------------------------------------------ step 2: instances
  instanceCost(defId: string): Cost {
    const base = CRAFT_CONFIG.instanceCost[itemKind(defId)][craftSize(defId)] ?? {};
    return scaleCost(base, CRAFT_CONFIG.rarityCostMul[craftRarity(defId)] ?? 1);
  }
  failChance(defId: string): number {
    return CRAFT_CONFIG.failChance[craftRarity(defId)] ?? 0;
  }
  canCraft(defId: string, store: ResourceStore) {
    return (
      this.recipes.has(defId) &&
      !isRetired(defId) &&
      this.ageOpen(craftTier(defId)) &&
      store.canAfford(this.instanceCost(defId))
    );
  }
  /**
   * Spend the materials from `store` and roll against the failure chance; a failure gives its
   * share back to the same store. Null when the recipe is unknown, retired or more than the store
   * holds.
   */
  craft(defId: string, store: ResourceStore, now: number): CraftResult | null {
    if (!this.recipes.has(defId) || isRetired(defId) || !this.ageOpen(craftTier(defId)))
      return null;
    const cost = this.instanceCost(defId);
    if (!store.spend(cost)) return null;
    this.stats.crafts++;
    // shipped content never fails a build; an edited table still can
    const risk = this.failChance(defId);
    if (risk > 0 && this.rng.chance(risk)) {
      this.stats.failures++;
      const refund: Cost = {};
      for (const [k, v] of Object.entries(cost))
        refund[k] = Math.floor(v * CRAFT_CONFIG.failRefund);
      store.refund(refund);
      return { ok: false, refund, cost };
    }
    const item = this.inventory.add(defId, now);
    if (item.kind === 'loco') this.lastEngine = defId;
    return { ok: true, item, cost };
  }

  // ------------------------------------------------------------------ persistence
  /**
   * Every model in the inventory becomes a known recipe (saves from before crafting existed). A
   * retired model the player still owns stays in the roster but gets no recipe.
   */
  grantFromInventory() {
    for (const id of this.inventory.ownedDefs()) if (!isRetired(id)) this.recipes.add(id);
  }
  toJSON() {
    return {
      recipes: [...this.recipes],
      stats: { ...this.stats },
      pending: this.pending,
      rng: this.rng.state,
      freeDraws: this.freeDraws,
      goal: this.goal && sanitizeGoal(this.goal),
      saved: this.saved.map((g) => sanitizeGoal(g, false)).filter((g): g is TrainGoal => !!g),
      moments: this.moments,
      keepDepotOpen: this.keepDepotOpen,
      ...(this.lastEngine ? { lastEngine: this.lastEngine } : {}),
    } as {
      recipes: string[];
      stats: CraftStats;
      pending: PendingDraw | null;
      rng: number;
      freeDraws: number;
      goal: TrainGoal | null;
      saved: TrainGoal[];
      moments: number;
      keepDepotOpen: boolean;
      lastEngine?: string;
    };
  }
  /** Call after the economy is loaded: a save without `freeDraws` gets one per age entered. */
  load(j: Partial<ReturnType<Crafting['toJSON']>> | undefined) {
    this.recipes = new Set();
    this.stats = { unlocks: 0, crafts: 0, failures: 0 };
    this.pending = null;
    const entered = SHOWN_AGES.filter((i) => i > 0 && i <= this.economy.tier).length;
    this.freeDraws = count(j?.freeDraws, entered);
    this.goal = sanitizeGoal(j?.goal);
    this.saved = (Array.isArray(j?.saved) ? j.saved : [])
      .map((g) => sanitizeGoal(g, false))
      .filter((g): g is TrainGoal => !!g)
      .slice(0, MAX_SAVED);
    this.moments = count(j?.moments, 0);
    this.keepDepotOpen = j?.keepDepotOpen === true;
    this.lastEngine = typeof j?.lastEngine === 'string' ? j.lastEngine : null;
    if (!j) {
      this.grantFromInventory();
      return;
    }
    // a recipe or drawn card for a model retired since the save was written is dropped here, so
    // the workshop cannot build another one; the copies in the inventory are not touched
    const known = (id: unknown): id is string =>
      typeof id === 'string' &&
      (LOCOS.some((l) => l.id === id) || WAGONS.some((w) => w.id === id)) &&
      !isRetired(id);
    for (const id of j.recipes ?? []) if (known(id)) this.recipes.add(id);
    if (j.stats) this.stats = { ...this.stats, ...j.stats };
    if (j.pending && Array.isArray(j.pending.cards)) {
      const cards = j.pending.cards.filter(known);
      if (cards.length) this.pending = { kind: j.pending.kind, tier: j.pending.tier, cards };
    }
    if (typeof j.rng === 'number') this.rng.state = j.rng;
  }
}
