/**
 * What the Research screen, the Laboratory's panel, the alert and the toast say, as plain data read
 * from the simulation: DOM-free, so Node tests read it. `researchScreen.ts` and `buildingPanel.ts`
 * draw it. Every rule (price, reach, what waits) is `Research`'s own.
 */
import type { Building } from '../sim/buildings';
import { REPEAT, Research, RESEARCH, researchCard, type Offer } from '../sim/research';
import { REPEAT_STEP, RESEARCH_FIELDS, type ResearchField } from '../sim/researchEffects';
import type { Station } from '../sim/stations';
import { STR } from '../strings';

export interface CardLine {
  id: Offer;
  name: string;
  effect: string;
}
/** The card a field is at work on. `got` is in whole units, `share` how full, of 1. */
export interface WorkView extends CardLine {
  cargo: string;
  got: number;
  need: number;
  share: number;
  on: boolean;
}
export interface FieldView {
  field: ResearchField;
  title: string;
  work: WorkView | null;
  /** the cards to pick from; empty while one is at work */
  offer: CardLine[];
  /** what any card of the offer asks for */
  price: { cargo: string; amount: number } | null;
  /** neither a card at work nor one to pick */
  empty: boolean;
  /** the finished cards, the repeats last as one line */
  done: CardLine[];
}
/** `none`: no finished Laboratory; `far`: no station is near one. */
export type LabState = 'none' | 'far' | 'ok';
export interface ResearchView {
  lab: LabState;
  fields: FieldView[];
}

/** A card's name and what it does; the repeatable research says what one round adds. */
export function cardLine(field: ResearchField, id: Offer, rounds = 1): CardLine {
  if (id !== REPEAT) return { id, ...STR.research.cards[id] };
  const r = STR.research.repeat[field];
  return { id, name: r.name, effect: r.effect(Math.round(REPEAT_STEP * 100 * rounds)) };
}

function fieldView(research: Research, field: ResearchField): FieldView {
  const f = research.fields[field];
  const work: WorkView | null = f.card
    ? {
        ...cardLine(field, f.card),
        cargo: f.cargo,
        got: Math.floor(f.got),
        need: Math.ceil(f.need),
        share: f.need > 0 ? Math.min(1, f.got / f.need) : 0,
        on: f.on,
      }
    : null;
  const offer = f.card ? [] : f.offer.map((id) => cardLine(field, id));
  const done = research.done
    .filter((id) => researchCard(id)?.field === field)
    .map((id) => cardLine(field, id as Offer));
  if (f.repeats > 0) {
    const r = cardLine(field, REPEAT, f.repeats);
    done.push({ ...r, name: STR.research.rounds(r.name, f.repeats) });
  }
  return {
    field,
    title: STR.research.fields[field],
    work,
    offer,
    price: offer.length ? research.price(field) : null,
    empty: !work && !offer.length,
    done,
  };
}

export function labState(research: Research, stations: readonly Station[]): LabState {
  if (!research.laboratories().length) return 'none';
  return stations.some((s) => research.reaches(s)) ? 'ok' : 'far';
}

export function researchView(research: Research, stations: readonly Station[]): ResearchView {
  return {
    lab: labState(research, stations),
    fields: RESEARCH_FIELDS.map((f) => fieldView(research, f)),
  };
}

/** What one field still asks for, as the Laboratory's panel lists it. */
export type FieldMiss =
  | { field: ResearchField; state: 'work' | 'off'; name: string; cargo: string; missing: number }
  | { field: ResearchField; state: 'waiting' | 'empty' };

export interface LabView {
  fields: FieldMiss[];
  /** the stations this Laboratory takes goods from, by name */
  stations: string[];
}

/**
 * One Laboratory: what the fields still miss, and the stations near enough to it. The reach is
 * asked of a registry that sees this building alone, so the rule stays the simulation's.
 */
export function labView(
  research: Research,
  building: Building,
  stations: readonly Station[],
): LabView {
  const alone = new Research({
    seed: () => 0,
    tier: () => 0,
    residents: () => 0,
    buildings: () => [building],
  });
  return {
    fields: RESEARCH_FIELDS.map((field): FieldMiss => {
      const f = research.fields[field];
      if (!f.card) return { field, state: f.offer.length ? 'waiting' : 'empty' };
      return {
        field,
        state: f.on ? 'work' : 'off',
        name: cardLine(field, f.card).name,
        cargo: f.cargo,
        missing: Math.ceil(f.need - f.got),
      };
    }),
    stations: stations.filter((s) => alone.reaches(s)).map((s) => s.name),
  };
}

/**
 * Whether the alert "research waits for a choice" stands: a field has cards to pick from, and the
 * map has a finished Laboratory, so that a new game does not start with it.
 */
export function researchWaits(research: Research): boolean {
  return research.waiting().length > 0 && research.laboratories().length > 0;
}

/** The toast of a finished card. */
export function researchDoneLine(e: { field: ResearchField; card: Offer }): string {
  const c = cardLine(e.field, e.card);
  return STR.research.doneToast(c.name, c.effect);
}

/** How far a Laboratory reaches, in tiles. */
export const LAB_REACH = RESEARCH.reach;
