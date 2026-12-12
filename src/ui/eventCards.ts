import type {
  EventDef,
  SituationApproachDef,
  SituationChoiceDef,
  SituationDef,
} from '../data/content';
import { ageScale, choiceCost } from '../sim/events';
import { approachCost, stageChoiceCost } from '../sim/situations';
import { STR } from '../strings';
import type { EventIconId } from './eventIcons';
import { choiceLabel, effectChips, situationTexts, type EffectChip } from './eventView';
import { fmtDecimal, fmtMoney } from './numberFormat';

/**
 * The cards of the event pop-up as plain data: one per choice of a quick event, approach of a
 * situation or choice of its stage. DOM-free, so Node tests read it; `eventPopup.ts` draws them.
 */
export interface ChoiceCard {
  id: string;
  label: string;
  icon: EventIconId;
  /** what it does, in order; never empty: a card that does nothing says so */
  chips: EffectChip[];
  /** why it cannot be picked now, or null */
  reason: string | null;
}

/** A card's own picture: what the player does. The choice's first effect is the fallback. */
const CARD_ICONS: Readonly<Record<string, EventIconId>> = {
  'festival/extra': 'train',
  'festival/skip': 'clock',
  'storm_line/slow': 'speedDown',
  'storm_line/run': 'train',
  'rush_order/rush': 'speedUp',
  'rush_order/standard': 'contract',
  'halt_request/special': 'train',
  'halt_request/decline': 'cross',
  'fog_morning/wait': 'clock',
  'fog_morning/press': 'train',
  'farmers_market/shift': 'crew',
  'farmers_market/decline': 'cross',
  'late_contract/grant': 'check',
  'late_contract/hold': 'clock',
  'inspector/fast': 'coin',
  'inspector/wait': 'clock',
  'scrap_buyer/sell': 'coin',
  'scrap_buyer/keep': 'tools',
  'snow_day/run': 'train',
  'snow_day/close': 'clock',
  'snowdrift/shovel': 'shovel',
  'snowdrift/salt': 'snow',
  'snowdrift/plow': 'train',
  'snowdrift/spare_crew': 'crew',
  'snowdrift/shift_by_hand': 'shovel',
  'snowdrift/locals_help': 'town',
  'snowdrift/keep_pace': 'clock',
  'flood/pumps': 'water',
  'flood/sandbags': 'tools',
  'flood/detour': 'line',
  'flood/volunteers': 'crew',
  'flood/wait_and_see': 'clock',
  'flood/clear_debris': 'tools',
  'flood/let_it_pass': 'water',
  'depot_strike/talks': 'crew',
  'depot_strike/raise': 'coin',
  'depot_strike/temp_crew': 'tools',
  'depot_strike/meet_reps': 'crew',
  'depot_strike/stand_firm': 'flag',
  'depot_strike/offer_bonus': 'coin',
  'depot_strike/wait_them_out': 'clock',
};
/** The cards with a picture of their own, for the test that holds them to the content. */
export const CARD_ICON_KEYS: readonly string[] = Object.keys(CARD_ICONS);

const iconOf = (owner: string, id: string, chips: readonly EffectChip[]): EventIconId => {
  const key = `${owner}/${id}`;
  return Object.hasOwn(CARD_ICONS, key) ? CARD_ICONS[key] : (chips[0]?.icon ?? 'check');
};
const reasonOf = (cost: number, canPay: (cost: number) => boolean) =>
  canPay(cost) ? null : STR.situations.reasons.notEnoughMoney(fmtMoney(cost));
const orNothing = (chips: EffectChip[]): EffectChip[] =>
  chips.length ? chips : [{ icon: 'check', tone: 'neutral', text: STR.situations.nothing }];

/** The choices of a quick event, in this age's money. */
export function eventCards(
  def: EventDef,
  tier: number,
  canPay: (cost: number) => boolean,
): ChoiceCard[] {
  return def.choices.map((c) => {
    const chips = effectChips(c.effects, ageScale(tier));
    return {
      id: c.id,
      label: choiceLabel(def.id, c.id),
      icon: iconOf(def.id, c.id, chips),
      chips: orNothing(chips),
      reason: reasonOf(choiceCost(c, tier), canPay),
    };
  });
}

/**
 * The approaches of a situation: its price, how long it takes at that pace, and what it holds
 * while it is the chosen one. One without a price, or in `paid` already, shows none.
 */
export function approachCards(
  def: SituationDef,
  tier: number,
  canPay: (cost: number) => boolean,
  paid: readonly string[] = [],
): ChoiceCard[] {
  return def.approaches.map((a: SituationApproachDef) => {
    const cost = paid.includes(a.id) ? 0 : approachCost(a, tier);
    const held = effectChips(a.effects ?? [], ageScale(tier));
    const pace: EffectChip = {
      icon: 'clock',
      tone: 'neutral',
      text: STR.situations.pace(fmtDecimal(Math.round(1000 / a.perDay) / 10)),
    };
    const price: EffectChip[] = cost
      ? [{ icon: 'coin', tone: 'bad', text: STR.events.outcome.pay(fmtMoney(cost)) }]
      : [];
    return {
      id: a.id,
      label: situationTexts(def.id)?.approaches[a.id] ?? a.id,
      icon: iconOf(def.id, a.id, held),
      chips: [...price, pace, ...held],
      reason: tier < (a.minAge ?? 0) ? STR.situations.reasons.tooEarly : reasonOf(cost, canPay),
    };
  });
}

/** The choices of a situation's stage (0 for the first). */
export function stageCards(
  def: SituationDef,
  stage: number,
  tier: number,
  canPay: (cost: number) => boolean,
): ChoiceCard[] {
  return (def.stages[stage]?.choices ?? []).map((c: SituationChoiceDef) => {
    const chips = effectChips(c.effects, ageScale(tier));
    return {
      id: c.id,
      label: situationTexts(def.id)?.choices[c.id] ?? c.id,
      icon: iconOf(def.id, c.id, chips),
      chips: orNothing(chips),
      reason: reasonOf(stageChoiceCost(c, tier), canPay),
    };
  });
}

/**
 * The card a key press picks: `Digit1` or `Numpad1` is the first. -1 for a digit with no card,
 * null for any other key, which is not the pop-up's.
 */
export function cardOfKey(code: string, count: number): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (!m) return null;
  const i = Number(m[1]) - 1;
  return i >= 0 && i < count ? i : -1;
}
