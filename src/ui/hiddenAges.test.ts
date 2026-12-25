import { describe, expect, it, vi } from 'vitest';
import { HU } from '../data/strings.hu';
import {
  AGE_DEFS,
  LAST_AGE,
  LAST_SHOWN_AGE,
  SHOWN_AGES,
  ageStatus,
  isHiddenAge,
  levelAge,
  type AgeSnapshot,
} from '../sim/ages';
import { levelCap } from '../sim/levels';
import { ENGLISH } from '../strings';
import { ageNews } from './ageNews';
import { ageTip, eraView } from './ageTooltip';
import { ageUpText } from './ageUpText';
import { shownStartAge, startAges } from './editorPanel';

// the hiding machinery, tried with the Hyper Age hidden
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  return { default: real.map((a) => (a.id === 'hyper' ? { ...a, hidden: true } : a)) };
});

const NONE: AgeSnapshot = {
  depots: 0,
  population: 0,
  earned: 0,
  substations: 0,
  wires: 0,
  chunks: 0,
};
const hidden = AGE_DEFS.flatMap((a, i) => (a.hidden ? [i] : []));

/** Every string a table holds, with the path it sits at; functions are called with plain arguments. */
function strings(v: unknown, path = ''): [string, string][] {
  if (typeof v === 'string') return [[path, v]];
  if (typeof v === 'function') {
    try {
      const out = (v as (...a: unknown[]) => unknown)(1, 1, 1);
      return typeof out === 'string' ? [[path, out]] : [];
    } catch {
      return [];
    }
  }
  if (Array.isArray(v)) return v.flatMap((x, i) => strings(x, `${path}[${i}]`));
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => strings(x, path ? `${path}.${k}` : k));
  return [];
}

describe('the hidden ages are named nowhere', () => {
  it('is Hyper alone, and the age list the player sees has five', () => {
    expect(hidden.map((i) => AGE_DEFS[i].id)).toEqual(['hyper']);
    expect(startAges().map((a) => a.tier)).toEqual([0, 1, 2, 3, 4]);
  });

  it('is not in the era strip, whatever age the game stands in', () => {
    for (let tier = 0; tier <= LAST_AGE; tier++) {
      const view = eraView(ageStatus(tier, NONE, true), tier);
      expect(isHiddenAge(AGE_DEFS.findIndex((a) => a.id === view.id)), `at ${tier}`).toBe(false);
      if (view.ready)
        expect(isHiddenAge(AGE_DEFS.findIndex((a) => a.id === view.ready!.id))).toBe(false);
    }
  });

  it('has no card in the age tooltip and no toast, from any age', () => {
    for (let tier = 0; tier <= LAST_AGE; tier++) {
      const text = JSON.stringify(ageTip(ageStatus(tier, NONE, true)));
      for (const h of hidden) {
        expect(text, `tooltip at ${tier}`).not.toContain(`"age":"${AGE_DEFS[h].id}"`);
        expect(text, `tooltip at ${tier}`).not.toContain(ENGLISH.ages.name[AGE_DEFS[h].id]);
      }
    }
    for (const i of SHOWN_AGES.slice(1))
      for (const h of hidden) expect(ageUpText(i)).not.toContain(ENGLISH.ages.name[AGE_DEFS[h].id]);
  });

  it('is in no text of the game outside the table that names the ages, English and Hungarian', () => {
    for (const [lang, table] of [
      ['en', ENGLISH],
      ['hu', HU as unknown as typeof ENGLISH],
    ] as const) {
      const names = hidden.map((h) => table.ages.name[AGE_DEFS[h].id]).filter(Boolean);
      expect(names.length, lang).toBe(hidden.length);
      for (const [path, s] of strings(table)) {
        // the tables that key a text by age id keep the hidden ones for the day they come back
        if (/^ages\.(name|short)\b|filterShort|\bnuclear\b|\bhyper\b/.test(path)) continue;
        for (const n of names) expect(s, `${lang} ${path}`).not.toContain(n);
        // `Nuclear` / `Hyper` on their own ("Nuclear", "Hiper"): the short names
        for (const h of hidden) {
          const short = table.ages.short[AGE_DEFS[h].id];
          if (short) expect(s, `${lang} ${path}`).not.toMatch(new RegExp(`\\b${short}\\b(?!loop)`));
        }
      }
    }
  });
});

describe('what a hidden age would unlock opens in a shown one', () => {
  it('is a level cap and nothing else, and the shown age that follows opens it', () => {
    for (const h of hidden) {
      const n = ageNews(h);
      for (const [kind, list] of Object.entries(n))
        if (Array.isArray(list)) expect(list, `${n.id} ${kind}`).toEqual([]);
      // the last shown age reaches at least the level the hidden one opened
      for (let first = 0; first <= 2; first++)
        expect(levelCap(first, LAST_SHOWN_AGE), `${n.id} first ${first}`).toBeGreaterThanOrEqual(
          levelCap(first, h),
        );
      expect(levelAge(LAST_SHOWN_AGE)).toBeGreaterThanOrEqual(h);
    }
    expect(ageNews(LAST_SHOWN_AGE).level).toBe(levelCap(0, LAST_AGE));
  });
});

describe('with the last age hidden', () => {
  it('keeps the last shown age the end of the list', () => {
    expect([shownStartAge(LAST_AGE), shownStartAge(99)]).toEqual([4, 4]);
    const ages = ageStatus(1, NONE);
    const last = ages.findIndex((a) => a.id === 'magnetic');
    expect(eraView(ages, last).percent).toBeUndefined();
    expect(eraView(ages, LAST_AGE).id).toBe('magnetic');
    // Magnetic opens the hidden age's building level with its own
    expect(ageNews(4).level).toBe(6);
    expect(ageNews(5).lines).toEqual([]);
  });
});
