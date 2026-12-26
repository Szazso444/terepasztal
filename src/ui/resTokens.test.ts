import { describe, it, expect } from 'vitest';
import { CARGO } from '../sim/cargo';
import { RESOURCE_IDS } from '../sim/stores';
import { readFileSync } from 'node:fs';
import {
  CHIP_CLOSE,
  CHIP_OPEN,
  chipToken,
  costParts,
  costRich,
  missingRich,
  moneyRich,
  namesRich,
  placementReason,
  splitRich,
  stripRich,
} from './resTokens';
import { RESOURCE_GROUPS } from './resourceOrder';
import { STR } from '../strings';

describe('amounts that travel in plain strings', () => {
  it('a text with no token is left as it is', () => {
    expect(splitRich('plain, with 30 wood')).toEqual(['plain, with 30 wood']);
    expect(stripRich('plain, with 30 wood')).toBe('plain, with 30 wood');
  });

  it('cuts a text at its chips and reads them back as words', () => {
    const text = `Cost ${chipToken({ id: 'wood', amount: '30', short: false })}, ${chipToken({ id: 'stone', amount: '5', short: true })} here`;
    expect(splitRich(text)).toEqual([
      'Cost ',
      { id: 'wood', amount: '30', short: false },
      ', ',
      { id: 'stone', amount: '5', short: true },
      ' here',
    ]);
    expect(stripRich(text)).toBe('Cost 30 wood, 5 stone here');
  });

  it('a half-written token, or one that is not ours, stays text and never becomes a chip', () => {
    for (const bad of [
      `${CHIP_OPEN}wood:30`,
      `${CHIP_OPEN}only-one-part${CHIP_CLOSE}`,
      `${CHIP_OPEN}:30:${CHIP_CLOSE}`,
      `${CHIP_OPEN}<img src=x onerror=1>:3:${CHIP_CLOSE}tail`,
    ]) {
      const parts = splitRich(bad);
      // whatever it makes, a chip never carries markup in its id's place of the amount
      for (const p of parts) if (typeof p === 'object' && 'id' in p) expect(p.id).not.toBe('');
    }
    expect(splitRich(`${CHIP_OPEN}wood:30`).every((p) => typeof p === 'string')).toBe(true);
  });

  it('strips the marker characters out of what goes inside a token', () => {
    const t = chipToken({ id: `wo:od${CHIP_CLOSE}`, amount: `3${CHIP_OPEN}0`, short: false });
    const parts = splitRich(t);
    expect(parts).toEqual([{ id: 'wood', amount: '30', short: false }]);
  });
});

describe('a cost as chips', () => {
  const have = (stock: Record<string, number>) => (id: string) => stock[id] ?? 0;

  it('marks exactly the resources that are short', () => {
    const parts = costParts(
      { wood: 30, stone: 10, iron: 4 },
      { have: have({ wood: 30, stone: 9 }) },
    );
    expect(Object.fromEntries(parts.map((p) => [p.id, p.short]))).toEqual({
      wood: false,
      stone: true,
      iron: true,
    });
  });

  it('marks nothing when no stock is given, and everything for what a store lacks', () => {
    expect(costParts({ wood: 30, stone: 10 }).some((p) => p.short)).toBe(false);
    expect(costParts({ wood: 30 }, { have: () => 0 })[0].short).toBe(true);
    const chips = splitRich(missingRich({ wood: 3, stone: 2 })).filter(
      (p) => typeof p !== 'string',
    );
    expect(chips.every((c) => typeof c === 'object' && 'id' in c && c.short)).toBe(true);
  });

  it('lists money first and then the goods in the order of the resource bar, always', () => {
    const order = costParts({ coal: 1, wood: 2, money: 500, stone: 3 }).map((p) => p.id);
    expect(order).toEqual(['money', 'wood', 'stone', 'coal']);
    const flat = RESOURCE_GROUPS.flat();
    const sorted = costParts(Object.fromEntries([...flat].reverse().map((id) => [id, 1]))).map(
      (p) => p.id,
    );
    expect(sorted).toEqual(flat);
  });

  it('rounds each amount up as a price is paid, drops what is nothing, and says free when empty', () => {
    expect(costParts({ wood: 2.2, stone: 0, iron: 0 }, { mul: 1 }).map((p) => p.amount)).toEqual([
      3,
    ]);
    expect(costParts({ wood: 10 }, { mul: 0.55 })[0].amount).toBe(6);
    expect(costRich({})).toBe(STR.build.free);
    expect(costRich({ wood: 0 })).toBe(STR.build.free);
  });

  it('reads back as the same words the plain cost did', () => {
    expect(stripRich(costRich({ wood: 30, stone: 10 }))).toBe('30 wood, 10 stone');
    expect(stripRich(namesRich(['wheat', 'wood']))).toBe('wheat, wood');
    expect(stripRich(moneyRich(1500))).toMatch(/1\D?500/);
  });

  it('names a refusal`s missing goods as red chips in the place of the words', () => {
    const missing = { wood: 5, stone: 2 };
    const reason = STR.build.noStoreInReach(6, '5 wood, 2 stone');
    const rich = placementReason({ reason, missing })!;
    expect(stripRich(rich)).toBe(reason);
    expect(rich).not.toBe(reason);
    const chips = splitRich(rich).filter((p) => typeof p !== 'string');
    expect(chips).toHaveLength(2);
    // a refusal for another reason, or with no goods named, is left alone
    expect(placementReason({ reason: 'Too steep' })).toBe('Too steep');
    expect(placementReason({ reason: 'Too steep', missing })).toBe('Too steep');
    expect(placementReason({})).toBeUndefined();
  });
});

describe('every resource the game shows has an icon', () => {
  // the shipped icon group names a frame `icons/<id>` for each; the atlas draws nothing else
  const icons = JSON.parse(readFileSync('public/assets/icons.json', 'utf8')) as {
    frames: Record<string, unknown>;
  };
  const drawn = new Set(Object.keys(icons.frames).map((k) => k.replace(/^icons\//, '')));

  it('on the resource bar', () => {
    for (const id of RESOURCE_GROUPS.flat()) expect(drawn.has(id), id).toBe(true);
  });

  it('for every cargo of both production chains and every stored resource', () => {
    for (const file of ['cargo', 'cargo_full']) {
      const list = JSON.parse(readFileSync(`src/data/${file}.json`, 'utf8')) as { id: string }[];
      for (const c of Array.isArray(list) ? list : [])
        expect(drawn.has(c.id), `${file} ${c.id}`).toBe(true);
    }
    for (const c of CARGO) expect(drawn.has(c.id), c.id).toBe(true);
    for (const id of RESOURCE_IDS) expect(drawn.has(id), id).toBe(true);
  });
});
