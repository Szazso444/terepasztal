import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGE_DEFS } from '../sim/ages';
import { buildingRate, type Building } from '../sim/buildings';
import { DEFAULT_RULES, rules } from '../sim/rules';
import { setSupplyMode } from '../sim/supply';
import { depotWith } from '../testing/storeFixtures';
import { simWorld } from '../testing/simWorld';
import { ageNews } from './ageNews';
import { ageUpText } from './ageUpText';
import { buildCatalog } from './buildBar';
import { opensNextLevel, recipeRows, recipeWords } from './recipeView';
import { makersOf } from './resourceOrder';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode('full');
});

/** A kiln placed the way the editor places one, at `level`, in a game of the age `tier`. */
function kiln(level: number, tier: number) {
  const w = simWorld({ terrain: 'grass', size: 32 });
  w.economy.setAge(tier);
  depotWith(w, {}, { x: 4, y: 10 });
  w.builder.free = true;
  const b = w.builder.placeBuilding(10, 10, 'kiln') as Building;
  w.builder.free = false;
  b.level = level;
  return { w, b };
}

const electric = AGE_DEFS.findIndex((a) => a.id === 'electric');

describe('the picker of a works with a switch', () => {
  it('has the first recipe and the switch, a week at its level, the first running', () => {
    const { w, b } = kiln(3, electric);
    const rows = recipeRows(b, w.builder.buildingSwitches(b));
    const rate = buildingRate(b);
    expect(rows.map((r) => [r.id, r.running, r.reason])).toEqual([
      [null, true, null],
      ['power', false, null],
    ]);
    expect(rows[0].in).toEqual({ wood: 2 * rate });
    expect(rows[1].out).toEqual({ power: rate });
  });

  it('marks the pick as running, and gives a closed one its reason', () => {
    const { w, b } = kiln(3, electric);
    expect(w.builder.setRecipe(b, 'power').ok).toBe(true);
    expect(recipeRows(b, w.builder.buildingSwitches(b)).map((r) => r.running)).toEqual([
      false,
      true,
    ]);
    const low = kiln(1, electric);
    const closed = recipeRows(low.b, low.w.builder.buildingSwitches(low.b))[1];
    expect(closed.reason).toBeTruthy();
  });

  it('is empty for a works with one recipe', () => {
    const { w, b } = kiln(1, 0);
    b.id = 'grinder';
    expect(recipeRows(b, w.builder.buildingSwitches(b))).toEqual([]);
  });

  it('says what the next level opens, only on the level before', () => {
    expect(opensNextLevel(kiln(2, electric).b).map((s) => recipeWords(s.recipe))).toEqual([
      'wood → power',
    ]);
    expect(opensNextLevel(kiln(1, electric).b)).toEqual([]);
    expect(opensNextLevel(kiln(3, electric).b)).toEqual([]);
  });
});

describe('a recipe switch elsewhere on screen', () => {
  it('is on the card of the works in the build bar', () => {
    const items = buildCatalog(() => true).flatMap((c) => c.items);
    const card = items.find((i) => i.key === 'building:kiln')!.recipe!;
    expect(card.switches).toEqual([
      { id: 'power', fromLevel: 3, recipe: { in: { wood: 2 }, out: { power: 1 } } },
    ]);
  });

  it('makes its works a maker of the good, from the age it can run it', () => {
    const ref = makersOf('power').find((r) => r.id === 'kiln')!;
    expect(ref.tier).toBe(electric);
  });

  it('is news of the age whose level opens it, and of no other', () => {
    const perAge = AGE_DEFS.map((_, i) => ageNews(i).recipes.map((r) => r.works.id));
    expect(perAge.flatMap((ids, i) => (ids.includes('kiln') ? [i] : []))).toEqual([electric]);
    expect(ageUpText(electric)).toContain("a works' panel");
  });
});
