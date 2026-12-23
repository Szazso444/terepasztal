import { describe, expect, it, vi } from 'vitest';
import { AGE_ORDER, STR } from '../strings';
import { LAST_AGE, SHOWN_AGES, isHiddenAge } from '../sim/ages';
import { shownStartAge, startAges } from './editorPanel';

// the panel plays sounds through the buttons it is made of; these tests read only its lists
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

describe('the level editor: the start age', () => {
  it('is picked by name, every shown age in order, none by a number, no hidden age', () => {
    const ages = startAges();
    expect(ages.map((a) => a.tier)).toEqual([...SHOWN_AGES]);
    expect(ages.map((a) => a.name)).toEqual(SHOWN_AGES.map((t) => STR.ages.name[AGE_ORDER[t]]));
    for (const a of ages) expect(isHiddenAge(a.tier), a.name).toBe(false);
    expect(STR.editor.startTier).not.toMatch(/\d/);
  });

  it('shows a tier outside the ages as the nearest age, and a good one as it is', () => {
    expect(shownStartAge(0)).toBe(0);
    expect(shownStartAge(2)).toBe(2);
    expect(shownStartAge(4)).toBe(4);
    // a level file that starts in a hidden age shows as the shown age before it
    expect(shownStartAge(3)).toBe(2);
    expect(shownStartAge(LAST_AGE)).toBe(4);
    expect(shownStartAge(99)).toBe(4);
    expect(shownStartAge(-2)).toBe(0);
    expect(shownStartAge(Number.NaN)).toBe(0);
  });
});
