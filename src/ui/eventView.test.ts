import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT, type EventEffect } from '../data/content';
import { HU } from '../data/strings.hu';
import { ageScale } from '../sim/events';
import { ENGLISH } from '../strings';
import { choiceLabel, choiceToast, outcomeLine } from './eventView';
import { fmtDecimal, fmtMoney } from './numberFormat';

const EVENTS = DEFAULT_CONTENT.events.events;

/** The numbers an effect carries, as the line prints them. */
function numbersOf(e: EventEffect, scale: number): string[] {
  const days = e.days ?? 0;
  switch (e.kind) {
    case 'money':
      return [fmtMoney(Math.abs(Math.round((e.amount ?? 0) * scale)))];
    case 'trainSpeed':
    case 'townPassengers':
    case 'stationRate':
      return [fmtDecimal(e.mul ?? 1), fmtDecimal(days)];
    case 'contractPayout':
      return [String(Math.abs(Math.round(((e.mul ?? 1) - 1) * 100)))];
    case 'contractTime':
      return [fmtDecimal(Math.abs(days))];
    case 'offerContract':
      return [String(Math.round(((e.payoutMul ?? 1) - 1) * 100))];
    case 'note':
      return [];
  }
}

describe('outcomeLine', () => {
  for (const tier of [0, 3]) {
    const scale = ageScale(tier);
    for (const ev of EVENTS)
      for (const c of ev.choices)
        it(`${ev.id}/${c.id} names every number at age ${tier}`, () => {
          const line = outcomeLine(c, scale);
          const nums = c.effects.flatMap((e) => numbersOf(e, scale));
          if (!nums.length) expect(line).toBe(ENGLISH.events.outcome.nothing);
          else {
            expect(line).not.toBe(ENGLISH.events.outcome.nothing);
            for (const n of nums) expect(line).toContain(n);
          }
        });
  }

  it('a choice with no effects reads as nothing changes', () => {
    expect(outcomeLine({ id: 'x', effects: [] }, 1)).toBe(ENGLISH.events.outcome.nothing);
  });
});

describe('event texts', () => {
  for (const [name, table] of [
    ['English', ENGLISH],
    ['Hungarian', HU],
  ] as const) {
    it(`${name} has a title, a situation and a label for every choice`, () => {
      const byId = table.events.byId as Record<
        string,
        { title: string; situation: string; choices: Record<string, string> }
      >;
      for (const ev of EVENTS) {
        const t = byId[ev.id];
        expect(t, ev.id).toBeDefined();
        expect(t.title.trim(), `${ev.id} title`).not.toBe('');
        expect(t.situation.trim(), `${ev.id} situation`).not.toBe('');
        for (const c of ev.choices)
          expect(t.choices[c.id]?.trim(), `${ev.id}/${c.id} label`).toBeTruthy();
      }
    });
    it(`${name} has no text for an event that does not exist`, () => {
      const ids = new Set(EVENTS.map((e) => e.id));
      for (const id of Object.keys(table.events.byId)) expect(ids.has(id), id).toBe(true);
    });
  }
});

describe('choiceToast', () => {
  const scale = ageScale(2);
  for (const ev of EVENTS)
    for (const c of ev.choices)
      it(`${ev.id}/${c.id} names the choice and what it did`, () => {
        const toast = choiceToast(ev, c.id, scale);
        expect(toast).toContain(choiceLabel(ev.id, c.id));
        expect(toast).toContain(outcomeLine(c, scale));
      });
});
