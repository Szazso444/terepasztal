import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONTENT,
  EVENT_EFFECT_KINDS,
  SITUATION_EFFECT_KINDS,
  type EventEffect,
  type SituationEffect,
} from '../data/content';
import { HU } from '../data/strings.hu';
import { ageScale } from '../sim/events';
import { ENGLISH } from '../strings';
import { EVENT_ICON_IDS } from './eventIcons';
import {
  effectChip,
  effectChips,
  effectTone,
  outcomeLine,
  situationOutcomeLine,
} from './eventView';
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

describe('effectTone', () => {
  const e = (
    kind: EventEffect['kind'] | SituationEffect['kind'],
    more: Partial<SituationEffect> = {},
  ) => ({ kind, ...more }) as SituationEffect;
  it('money and progress follow the sign', () => {
    for (const kind of ['money', 'progress'] as const) {
      expect(effectTone(e(kind, { amount: 5 }))).toBe('good');
      expect(effectTone(e(kind, { amount: -5 }))).toBe('bad');
      expect(effectTone(e(kind, { amount: 0 }))).toBe('neutral');
    }
  });
  it('a factor follows its side of 1', () => {
    for (const kind of [
      'trainSpeed',
      'townPassengers',
      'stationRate',
      'contractPayout',
      'lineSlow',
    ] as const) {
      expect(effectTone(e(kind, { mul: 1.2 })), kind).toBe('good');
      expect(effectTone(e(kind, { mul: 0.8 })), kind).toBe('bad');
      expect(effectTone(e(kind, { mul: 1 })), kind).toBe('neutral');
    }
  });
  it('every kind has a tone: green for a gain, red for a loss, grey for a note', () => {
    const kinds = new Set<string>([...EVENT_EFFECT_KINDS, ...SITUATION_EFFECT_KINDS]);
    const gain: Partial<SituationEffect> = { amount: 5, mul: 1.2, days: 1, payoutMul: 1.3 };
    const loss: Partial<SituationEffect> = { amount: -5, mul: 0.8, days: -1 };
    for (const kind of kinds) {
      const k = kind as SituationEffect['kind'];
      const tones = [effectTone(e(k, gain)), effectTone(e(k, loss)), effectTone(e(k))];
      for (const t of tones) expect(['good', 'bad', 'neutral'], kind).toContain(t);
      if (kind === 'note') expect(tones, kind).toEqual(['neutral', 'neutral', 'neutral']);
      else if (kind !== 'setWeather' && kind !== 'offerContract') {
        expect(tones[0], kind).toBe('good');
        expect(tones[1], kind).toBe('bad');
      }
    }
  });
  it('the rest', () => {
    expect(effectTone(e('contractTime', { days: 1 }))).toBe('good');
    expect(effectTone(e('contractTime', { days: -1 }))).toBe('bad');
    expect(effectTone(e('offerContract', { payoutMul: 1.3 }))).toBe('good');
    expect(effectTone(e('setWeather', { weather: 'rain' }))).toBe('neutral');
    expect(effectTone(e('note'))).toBe('neutral');
  });
});

describe('situation outcome lines', () => {
  it('print the numbers of the new kinds', () => {
    const lineSlow = effectChip({ kind: 'lineSlow', mul: 0.25, days: 2 }, 1);
    expect(lineSlow).toMatchObject({ icon: 'line', tone: 'bad' });
    expect(lineSlow?.text).toContain('0.25');
    expect(lineSlow?.text).toContain('2');
    const weather = effectChip({ kind: 'setWeather', weather: 'fog', intensity: 0.5, days: 2 }, 1);
    expect(weather).toMatchObject({ icon: 'fog', tone: 'neutral' });
    const up = effectChip({ kind: 'progress', amount: 12 }, 1);
    expect(up).toMatchObject({ icon: 'flag', tone: 'good' });
    expect(up?.text).toContain('12');
    expect(effectChip({ kind: 'progress', amount: -4 }, 1)?.tone).toBe('bad');
  });
  it('every choice of every situation reads, and a free one says nothing changes', () => {
    for (const s of DEFAULT_CONTENT.situations.situations)
      for (const stage of s.stages)
        for (const c of stage.choices) {
          const line = situationOutcomeLine(c, 1);
          expect(line.trim(), `${s.id}/${c.id}`).not.toBe('');
          if (!c.effects.length) expect(line).toBe(ENGLISH.situations.nothing);
        }
  });
  it('every icon a chip names exists', () => {
    for (const s of DEFAULT_CONTENT.situations.situations)
      for (const list of [
        s.while,
        s.clear,
        s.fail,
        ...s.stages.flatMap((g) => g.choices.map((c) => c.effects)),
      ])
        for (const chip of effectChips(list, 1)) expect(EVENT_ICON_IDS).toContain(chip.icon);
  });
});

describe('situation texts', () => {
  const SITUATIONS = DEFAULT_CONTENT.situations.situations;
  for (const [name, table] of [
    ['English', ENGLISH],
    ['Hungarian', HU],
  ] as const) {
    it(`${name} has strings for every situation, approach, stage and choice`, () => {
      const byId = table.situations.byId as unknown as Record<string, SituationTexts>;
      for (const s of SITUATIONS) {
        const t = byId[s.id];
        expect(t, s.id).toBeDefined();
        expect(t.title.trim(), `${s.id} title`).not.toBe('');
        expect(t.text(String(s.deadlineDays)), `${s.id} text`).toContain(String(s.deadlineDays));
        expect(t.clear.trim()).not.toBe('');
        expect(t.fail.trim()).not.toBe('');
        for (const a of s.approaches)
          expect(t.approaches[a.id]?.trim(), `${s.id}/${a.id}`).toBeTruthy();
        expect(t.stages.length, `${s.id} stages`).toBe(s.stages.length);
        for (const st of t.stages) {
          expect(st.title.trim()).not.toBe('');
          expect(st.text.trim()).not.toBe('');
        }
        for (const g of s.stages)
          for (const c of g.choices)
            expect(t.choices[c.id]?.trim(), `${s.id}/${c.id}`).toBeTruthy();
      }
    });
    it(`${name} has no text for a situation that does not exist`, () => {
      const ids = new Set(SITUATIONS.map((s) => s.id));
      for (const id of Object.keys(table.situations.byId)) expect(ids.has(id), id).toBe(true);
    });
    it(`${name} never says a choice costs no money`, () => {
      expect(JSON.stringify(table.situations.byId).toLowerCase()).not.toContain('costs no money');
    });
  }
});

interface SituationTexts {
  title: string;
  text: (days: string) => string;
  approaches: Record<string, string>;
  stages: { title: string; text: string }[];
  choices: Record<string, string>;
  clear: string;
  fail: string;
}

describe('a deadline moved by one day', () => {
  it('reads as one day either way', () => {
    expect(ENGLISH.events.outcome.deadline('-1', -1)).toBe('Deadline -1 day');
    expect(ENGLISH.events.outcome.deadline('+1', 1)).toBe('Deadline +1 day');
    expect(ENGLISH.events.outcome.deadline('+2', 2)).toBe('Deadline +2 days');
  });
});
