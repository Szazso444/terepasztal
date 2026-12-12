import type {
  EventChoiceDef,
  EventDef,
  EventEffect,
  SituationChoiceDef,
  SituationEffect,
} from '../data/content';
import { STR } from '../strings';
import type { EventIconId } from './eventIcons';
import { fmtDecimal, fmtMoney } from './numberFormat';

/**
 * What the event pop-up says, as plain text: DOM-free so Node tests can read it. Money is scaled
 * the way `events.ts` pays it (`ageScale(tier)`, rounded).
 */
export interface EventTexts {
  title: string;
  situation: string;
  /** the label of each choice, by choice id */
  choices: Readonly<Record<string, string>>;
}

/** What a situation's pop-ups and window say. */
export interface SituationTexts {
  title: string;
  text: (days: string) => string;
  approaches: Readonly<Record<string, string>>;
  stages: readonly { title: string; text: string }[];
  choices: Readonly<Record<string, string>>;
  clear: string;
  fail: string;
}
/** The texts of a situation id; undefined for an id with none. */
export function situationTexts(id: string): SituationTexts | undefined {
  const all = STR.situations.byId as unknown as Readonly<Record<string, SituationTexts>>;
  return Object.hasOwn(all, id) ? all[id] : undefined;
}

/** Title, situation and choice labels of an event id; undefined for an id with no text. */
export function eventTexts(id: string): EventTexts | undefined {
  return (STR.events.byId as Readonly<Record<string, EventTexts>>)[id];
}
export function eventTitle(id: string): string {
  return eventTexts(id)?.title ?? STR.events.title;
}
export function choiceLabel(eventId: string, choiceId: string): string {
  return eventTexts(eventId)?.choices[choiceId] ?? choiceId;
}
/**
 * The toast after a choice: the event, the choice and what it did, so the player sees the outcome
 * without the tooltip. A choice that does nothing says so.
 */
export function choiceToast(def: EventDef, choiceId: string, scale: number): string {
  const choice = def.choices.find((c) => c.id === choiceId);
  const label = choiceLabel(def.id, choiceId);
  if (!choice) return STR.events.chosen(eventTitle(def.id), label);
  return STR.events.chosenOutcome(eventTitle(def.id), label, outcomeLine(choice, scale));
}

const signed = (v: number) => `${v > 0 ? '+' : ''}${fmtDecimal(v)}`;
/** A multiplier as a signed percent change: 1.35 is +35, 0.85 is -15. */
const percent = (mul: number) => signed(Math.round((mul - 1) * 100));

function effectLine(e: EventEffect, scale: number): string | null {
  const O = STR.events.outcome;
  const days = e.days ?? 0;
  const span = O.span(fmtDecimal(days), days);
  const mul = fmtDecimal(e.mul ?? 1);
  switch (e.kind) {
    case 'money': {
      const amount = Math.round((e.amount ?? 0) * scale);
      if (amount === 0) return null;
      return amount < 0 ? O.pay(fmtMoney(-amount)) : O.gain(fmtMoney(amount));
    }
    case 'trainSpeed':
      return O.trains(mul, span);
    case 'townPassengers':
      return O.town(mul, span);
    case 'stationRate':
      return O.station(mul, span);
    case 'contractPayout':
      return O.contractPay(percent(e.mul ?? 1));
    case 'contractTime':
      return O.deadline(signed(days), days);
    case 'offerContract':
      return O.bonusOffer(String(Math.round(((e.payoutMul ?? 1) - 1) * 100)));
    case 'note':
      return null;
  }
}

/** The one line a choice's button explains itself with, from what its effects do. */
export function outcomeLine(choice: EventChoiceDef, scale: number): string {
  const parts = choice.effects.map((e) => effectLine(e, scale)).filter((s): s is string => !!s);
  return parts.length ? parts.join(STR.events.outcome.join) : STR.events.outcome.nothing;
}
export function eventOutcomes(def: EventDef, scale: number): Record<string, string> {
  return Object.fromEntries(def.choices.map((c) => [c.id, outcomeLine(c, scale)]));
}

export type EffectTone = 'good' | 'bad' | 'neutral';
type AnyEffect = EventEffect | SituationEffect;

const sign = (v: number): EffectTone => (v > 0 ? 'good' : v < 0 ? 'bad' : 'neutral');
/**
 * Whether an effect helps the player: money or progress above 0, a factor above 1 (speed, output,
 * pay, line speed), a deadline shift above 0 and a bonus offer are good; the reverse is bad; a
 * note is neutral. `setWeather` is neutral: the weather is the scene, and the harm a flood does
 * is its own `lineSlow`, which has a tone of its own. One function, so a label cannot disagree
 * with its colour.
 */
export function effectTone(effect: AnyEffect): EffectTone {
  switch (effect.kind) {
    case 'money':
    case 'progress':
      return sign(effect.amount ?? 0);
    case 'trainSpeed':
    case 'townPassengers':
    case 'stationRate':
    case 'contractPayout':
    case 'lineSlow':
      return sign((effect.mul ?? 1) - 1);
    case 'contractTime':
      return sign(effect.days ?? 0);
    case 'offerContract':
      return 'good';
    case 'setWeather':
    case 'note':
      return 'neutral';
  }
}

/** One effect as a chip: the icon, its tone and the text, for a card or a toast. */
export interface EffectChip {
  icon: EventIconId;
  tone: EffectTone;
  text: string;
}

/** A timed effect's length after its text, or nothing for a held one. */
const spanOf = (e: AnyEffect) => (e.days ? STR.situations.outcome.span(fmtDecimal(e.days)) : '');

/** The chip of an effect of either kind; null for a note and for a zero payment. */
export function effectChip(e: AnyEffect, scale: number): EffectChip | null {
  const tone = effectTone(e);
  const O = STR.situations.outcome;
  switch (e.kind) {
    case 'money': {
      const amount = Math.round((e.amount ?? 0) * scale);
      if (amount === 0) return null;
      const text =
        amount < 0
          ? STR.events.outcome.pay(fmtMoney(-amount))
          : STR.events.outcome.gain(fmtMoney(amount));
      return { icon: 'coin', tone, text };
    }
    case 'trainSpeed':
      return {
        icon: (e.mul ?? 1) < 1 ? 'speedDown' : 'speedUp',
        tone,
        text: O.trains(fmtDecimal(e.mul ?? 1), spanOf(e)),
      };
    case 'lineSlow':
      return { icon: 'line', tone, text: O.lineSlow(fmtDecimal(e.mul ?? 1), spanOf(e)) };
    case 'setWeather': {
      const kind = O.weather[e.weather ?? 'rain'];
      return {
        icon: e.weather === 'fog' ? 'fog' : 'rain',
        tone,
        text: O.setWeather(kind, spanOf(e)),
      };
    }
    case 'progress':
      return { icon: 'flag', tone, text: O.progress(signed(e.amount ?? 0)) };
    case 'townPassengers':
      return {
        icon: 'town',
        tone,
        text: O.town(fmtDecimal(e.mul ?? 1), spanOf(e)),
      };
    case 'offerContract':
      return {
        icon: 'contract',
        tone,
        text: STR.events.outcome.bonusOffer(String(Math.round(((e.payoutMul ?? 1) - 1) * 100))),
      };
    case 'stationRate':
      return {
        icon: 'train',
        tone,
        text: O.station(fmtDecimal(e.mul ?? 1), spanOf(e)),
      };
    case 'contractPayout':
      return { icon: 'contract', tone, text: STR.events.outcome.contractPay(percent(e.mul ?? 1)) };
    case 'contractTime':
      return {
        icon: 'clock',
        tone,
        text: STR.events.outcome.deadline(signed(e.days ?? 0), e.days ?? 0),
      };
    case 'note':
      return null;
  }
}

/** The chips of a situation's choice or end; empty when it changes nothing. */
export function effectChips(effects: readonly AnyEffect[], scale: number): EffectChip[] {
  return effects.map((e) => effectChip(e, scale)).filter((c): c is EffectChip => !!c);
}

/** A situation choice's outcome line, like `outcomeLine` for the quick events. */
export function situationOutcomeLine(choice: SituationChoiceDef, scale: number): string {
  const chips = effectChips(choice.effects, scale);
  return chips.length
    ? chips.map((c) => c.text).join(STR.events.outcome.join)
    : STR.situations.nothing;
}
