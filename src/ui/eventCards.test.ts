import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../data/content';
import { choiceCost } from '../sim/events';
import { approachCost, stageChoiceCost } from '../sim/situations';
import { STR } from '../strings';
import { approachCards, CARD_ICON_KEYS, cardOfKey, eventCards, stageCards } from './eventCards';
import { EVENT_ICON_IDS } from './eventIcons';
import { fmtMoney } from './numberFormat';

const EVENTS = DEFAULT_CONTENT.events.events;
const SITUATIONS = DEFAULT_CONTENT.situations.situations;
const yes = () => true;
/** pays nothing: only what is free can be picked */
const broke = (cost: number) => cost === 0;
const TIERS = [0, 2];

describe('the cards of a pop-up', () => {
  it('every card of the shipped content has a label, a picture of its own and something to say', () => {
    const keys: string[] = [];
    for (const tier of TIERS) {
      for (const d of EVENTS) for (const c of eventCards(d, tier, yes)) check(d.id, c);
      for (const d of SITUATIONS) {
        for (const c of approachCards(d, tier, yes)) check(d.id, c);
        d.stages.forEach((_, i) => {
          for (const c of stageCards(d, i, tier, yes)) check(d.id, c);
        });
      }
    }
    function check(owner: string, c: ReturnType<typeof eventCards>[number]) {
      const name = `${owner}/${c.id}`;
      keys.push(name);
      expect(c.label.trim(), name).not.toBe('');
      expect(c.label, name).not.toBe(c.id);
      expect(EVENT_ICON_IDS, name).toContain(c.icon);
      expect(c.chips.length, name).toBeGreaterThan(0);
      for (const chip of c.chips) expect(chip.text.trim(), name).not.toBe('');
    }
    expect([...new Set(keys)].sort()).toEqual([...CARD_ICON_KEYS].sort());
  });

  it('a card that cannot be paid names its price; a free one stays open at no money', () => {
    for (const tier of TIERS) {
      const pairs = [
        ...EVENTS.flatMap((d) =>
          eventCards(d, tier, broke).map((c, i) => [c, choiceCost(d.choices[i], tier)] as const),
        ),
        ...SITUATIONS.flatMap((d) =>
          d.stages.flatMap((s, n) =>
            stageCards(d, n, tier, broke).map(
              (c, i) => [c, stageChoiceCost(s.choices[i], tier)] as const,
            ),
          ),
        ),
      ];
      for (const [c, cost] of pairs)
        if (cost) expect(c.reason, c.id).toContain(fmtMoney(cost));
        else expect(c.reason, c.id).toBeNull();
      for (const d of [...EVENTS.map((e) => eventCards(e, tier, broke))])
        expect(d.some((c) => c.reason === null)).toBe(true);
    }
  });

  it('an approach shows its price only when it has one, and its days at that pace', () => {
    for (const d of SITUATIONS)
      approachCards(d, 1, yes).forEach((c, i) => {
        const cost = approachCost(d.approaches[i], 1);
        expect(c.chips.some((x) => x.icon === 'coin')).toBe(cost > 0);
        const days = Math.round(1000 / d.approaches[i].perDay) / 10;
        expect(c.chips.find((x) => x.icon === 'clock')?.text).toContain(String(days));
      });
  });

  it('an approach of a later age says it is not yet open, even with the money', () => {
    const d = SITUATIONS[0];
    const later = { ...d, approaches: d.approaches.map((a) => ({ ...a, minAge: 2 })) };
    for (const c of approachCards(later, 1, yes))
      expect(c.reason).toBe(STR.situations.reasons.tooEarly);
    for (const c of approachCards(later, 2, yes)) expect(c.reason).toBeNull();
  });

  it('a stage the situation does not have gives no cards', () => {
    expect(stageCards(SITUATIONS[0], 99, 0, yes)).toEqual([]);
  });
});

describe('the key of a card', () => {
  it('a digit picks by place, one past the cards picks none, other keys are not its own', () => {
    expect(cardOfKey('Digit1', 2)).toBe(0);
    expect(cardOfKey('Numpad2', 2)).toBe(1);
    expect(cardOfKey('Digit3', 2)).toBe(-1);
    expect(cardOfKey('Digit0', 2)).toBe(-1);
    for (const k of ['KeyF', 'Space', 'Escape', 'F1', 'Digit12'])
      expect(cardOfKey(k, 2)).toBeNull();
  });
});
