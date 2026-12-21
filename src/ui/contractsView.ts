import { STR } from '../strings';
import type { PayoutParts } from '../sim/contracts';
import { moneyRich } from './resTokens';

/**
 * What the Contracts screen decides, apart from drawing it: the tabs and their counts, which
 * contracts a tab lists and in what order, what a card says about time and delivery, and the words
 * an empty tab shows. DOM-free, so it runs under Node.
 */
export type ContractTab = 'offers' | 'active' | 'history' | 'settings';

/** The last contracts the Recent tab keeps. */
export const HISTORY_LIMIT = 12;

/** Under this share of its deadline an active contract is running out of time. */
export const LOW_TIME = 0.25;

/** The finished contracts Recent lists: the last `limit` of them, the newest first. */
export function recentContracts<T extends { status: string }>(
  all: readonly T[],
  limit = HISTORY_LIMIT,
): T[] {
  return all
    .filter((c) => c.status === 'done' || c.status === 'failed' || c.status === 'cancelled')
    .slice(-limit)
    .reverse();
}

/** The active contracts, the one that runs out first on top; the list given stays as it is. */
export function activeByDeadline<T extends { expires: number }>(active: readonly T[]): T[] {
  return [...active].sort((p, q) => p.expires - q.expires);
}

/** Is an active contract's time nearly up? `remaining` is its share of the deadline left. */
export function timeIsLow(remaining: number): boolean {
  return remaining < LOW_TIME;
}

/** How much of an order has arrived, 0 to 1. */
export function deliveredShare(c: { delivered: number; amount: number }): number {
  return c.amount > 0 ? Math.min(1, Math.max(0, c.delivered / c.amount)) : 0;
}

/** A missed or cancelled contract pays nothing: its payout is shown struck through. */
export function payoutLost(status: string): boolean {
  return status === 'failed' || status === 'cancelled';
}

export interface TabCounts {
  offers: number;
  active: number;
  history: number;
}

/** The tabs in order: the ones with cards with their number, then Settings, which has none. */
export function contractTabs(
  counts: TabCounts,
  labels: Record<ContractTab, string>,
): { id: ContractTab; label: string; count?: number }[] {
  return [
    ...(['offers', 'active', 'history'] as const).map((id) => ({
      id,
      label: labels[id],
      count: counts[id],
    })),
    { id: 'settings', label: labels.settings },
  ];
}

/** The tab that exists: a value that is none leaves the screen where it was. */
export function pickTab(id: string, current: ContractTab): ContractTab {
  return id === 'offers' || id === 'active' || id === 'history' || id === 'settings' ? id : current;
}

/**
 * The tab the screen stands on when it comes back: where it was left, but Settings is gone to, not
 * stayed on, so the next C opens on the offers.
 */
export function tabOnReturn(tab: ContractTab): ContractTab {
  return tab === 'settings' ? 'offers' : tab;
}

export type EmptyKind = 'noOffers' | 'needStations' | 'noActive' | 'noHistory';

/**
 * Which empty text a tab with no cards shows. Offers say why nothing is on the board: no pair of
 * stations makes a contract yet, or the next ones simply have not come.
 */
export function emptyKind(tab: Exclude<ContractTab, 'settings'>, canGenerate: boolean): EmptyKind {
  if (tab === 'offers') return canGenerate ? 'noOffers' : 'needStations';
  return tab === 'active' ? 'noActive' : 'noHistory';
}

/** The tone of a finished contract's status chip: delivered is good, missed is bad. */
export function statusTone(status: string): 'good' | 'bad' | 'dim' {
  if (status === 'done') return 'good';
  return status === 'failed' ? 'bad' : 'dim';
}

/** What the per-rarity offer policies add up to: every rarity one way, or a mix. */
export type AutoState = 'accept' | 'prompt' | 'mixed';

/**
 * The Auto-accept switch's truth from the policy of each rarity. On means every rarity takes
 * its offers, off every rarity leaves them; Auto-deny anywhere, or any other mix, is its own state:
 * the switch cannot say that, and flipping it would replace each choice.
 */
export function autoState(policies: readonly string[]): AutoState {
  if (!policies.length) return 'prompt';
  if (policies.every((p) => p === 'accept')) return 'accept';
  return policies.every((p) => p === 'prompt') ? 'prompt' : 'mixed';
}

/** The tab a contract is listed under, null for one no tab lists (an offer that has expired). */
export function tabOfStatus(status: string): ContractTab | null {
  if (status === 'offer') return 'offers';
  if (status === 'active') return 'active';
  return status === 'done' || status === 'failed' || status === 'cancelled' ? 'history' : null;
}
// ---------------------------------------------------------------- what pays, and what a miss costs

/** A share as the whole percent the player reads ("15"); no sign, no mark. */
export function sharePercent(share: number): string {
  return String(Math.round(share * 100));
}

/**
 * What a finished contract paid, in one line: "Paid 2,380: 1,900 + 380 quick + 100 streak" (every
 * amount a money chip), or only the total when no bonus applied.
 */
export function paidLine(
  p: Pick<PayoutParts, 'base' | 'speedBonus' | 'streakBonus' | 'total'>,
): string {
  const S = STR.contracts;
  const extras = [
    p.speedBonus > 0 ? S.bonusQuick(moneyRich(p.speedBonus)) : '',
    p.streakBonus > 0 ? S.bonusStreak(moneyRich(p.streakBonus)) : '',
  ].filter(Boolean);
  return extras.length
    ? S.paidParts(moneyRich(p.total), moneyRich(p.base), extras.join(' + '))
    : S.paid(moneyRich(p.total));
}

/** The streak the next contract will get, "Streak x3: next contract +15%"; empty below 1. */
export function streakNextLine(streak: number, nextShare: number): string {
  return streak >= 1 ? STR.contracts.streakNext(streak, sharePercent(nextShare)) : '';
}

/** "Streak x4 lost" for a run that a failure or a cancellation ended; empty when there was none. */
export function streakLostLine(lost: number | undefined): string {
  return lost && lost >= 1 ? STR.contracts.streakLost(lost) : '';
}

/**
 * An offer's line about the fine for a missed deadline: its amount, or, when the money does not
 * cover it, the warning that missing it would end the game (`risk`). Null where the fine is nothing.
 */
export function fineLine(fine: number, covered: boolean): { text: string; risk: boolean } | null {
  if (fine <= 0) return null;
  return covered
    ? { text: STR.contracts.fineIf(moneyRich(fine)), risk: false }
    : { text: STR.contracts.fineRisk(moneyRich(fine, true)), risk: true };
}

/**
 * An offer's one short line of what being quick, and the streak so far, would add on top of its
 * payout; empty when neither adds anything.
 */
export function offerBonusLine(b: { quick: number; streak: number }, streakNow: number): string {
  const S = STR.contracts;
  return [
    b.quick > 0 ? S.quickOffer(moneyRich(b.quick)) : '',
    b.streak > 0 ? S.streakOffer(streakNow, moneyRich(b.streak)) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The quick-delivery line of an active contract while its window is open; empty once it has passed. */
export function quickOpenLine(
  w: { left: number; bonus: number } | null,
  span: (s: number) => string,
): string {
  return w ? STR.contracts.quickOpen(moneyRich(w.bonus), span(w.left)) : '';
}

/** What a completed contract paid: the parts the event carries, else the offered payout alone. */
export function paidOf(c: { payout: number }, parts?: PayoutParts): PayoutParts {
  return parts ?? { base: c.payout, speedBonus: 0, streakBonus: 0, streak: 0, total: c.payout };
}
