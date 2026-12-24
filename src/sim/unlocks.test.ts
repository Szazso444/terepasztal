import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { craftTier } from '../gacha/crafting';
import { STR } from '../strings';
import { TRACK_ITEMS, itemAge } from '../world/track';
import { AGE_COUNT, LAST_AGE, SHOWN_AGES, ageDef } from './ages';
import { MAX_LEVEL, levelCap } from './levels';
import { DEFAULT_RULES, rules } from './rules';
import {
  conditionsOf,
  inGame,
  isOpen,
  levelKey,
  lockReason,
  openLevel,
  opensIn,
  trackKey,
  unlockKeys,
  type UnlockKey,
} from './unlocks';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
});

describe('the table of unlocks', () => {
  it('knows an age of the game for everything there is, and opens it from that age on', () => {
    for (const key of unlockKeys()) {
      const age = opensIn(key);
      expect(age, key).toBeGreaterThanOrEqual(0);
      expect(age, key).toBeLessThanOrEqual(LAST_AGE);
      expect(conditionsOf(key), key).toContainEqual({ kind: 'age', age });
      for (let tier = 0; tier < AGE_COUNT; tier++) {
        // a thing of a hidden age opens in none until the age is shown
        const open = inGame(key) && tier >= age;
        expect(isOpen(key, { tier }), `${key} in age ${tier}`).toBe(open);
        expect(lockReason(key, { tier }) === null, `${key} in age ${tier}`).toBe(open);
      }
    }
  });

  it('names the age a closed thing waits for', () => {
    expect(lockReason('line:trunk', { tier: 0 })).toBe(STR.build.tierLocked(2));
    expect(lockReason('works:oil_derrick', { tier: 0 })).toBe(STR.build.tierLocked(1));
  });

  it('gives a vehicle the age its recipe is drawn in', () => {
    for (const key of unlockKeys()) {
      const [kind, id] = key.split(':');
      if (kind === 'loco' || kind === 'wagon') expect(opensIn(key), key).toBe(craftTier(id));
    }
  });

  it('gives a track piece the later of its two lines', () => {
    for (const item of TRACK_ITEMS)
      expect(opensIn(trackKey(item)), JSON.stringify(item)).toBe(itemAge(item));
  });

  it('opens every line and the Drill at once when the tuning lifts the age locks', () => {
    rules.lineAgeLocks = 0;
    for (const key of unlockKeys())
      if (key.startsWith('line:') || key === 'tool:drill') expect(opensIn(key), key).toBe(0);
  });

  it('opens the levels of a building as the level cap says, in hidden ages too', () => {
    const kinds = [
      ['house', 0],
      ['station:farm', 0],
      ['works:refinery', 1],
      ['works:wire_mill', 2],
    ] as const;
    for (const [of, first] of kinds)
      for (let tier = first; tier < AGE_COUNT; tier++) {
        expect(openLevel(of, { tier }), `${of} in age ${tier}`).toBe(levelCap(first, tier));
        for (let level = 2; level <= MAX_LEVEL; level++) {
          const reason = lockReason(levelKey(of, level), { tier });
          expect(reason === null).toBe(level <= levelCap(first, tier));
          // the reason names an age the player sees, or says the building is at its top
          if (reason && reason !== STR.station.maxed)
            expect(
              SHOWN_AGES.some((i) => reason.includes(STR.ages.name[ageDef(i).id])),
              reason,
            ).toBe(true);
        }
      }
  });

  it('refuses a name nothing has', () => {
    expect(() => opensIn('works:no_such_works' as UnlockKey)).toThrow(/no_such_works/);
  });

  it('is the only place of the simulation that weighs an age against the player’s', () => {
    // a second place would keep a later condition (a research) out: ask `isOpen` or `lockReason`
    const dir = new URL('./', import.meta.url);
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f.endsWith('.test.ts') || f === 'unlocks.ts') continue;
      const text = readFileSync(new URL(f, dir), 'utf8');
      expect(/\.tier\s*[<>]=?\s*this\.(builder\.)?economy\.tier/.test(text), f).toBe(false);
      expect(/\blevelCap\([^)]*economy/.test(text), f).toBe(false);
    }
  });
});
