import type { EventChoiceDef, EventDef, EventEffect } from '../data/content';
import { STR } from '../strings';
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
