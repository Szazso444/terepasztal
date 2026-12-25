import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: () => {}, sound: {} }));

import { content, type Recipe } from '../data/content';
import { HU_NAMES } from '../data/names.hu';
import { simWorld } from '../testing/simWorld';
import { isHiddenAge } from './ages';
import {
  buildingAltIn,
  buildingFromJSON,
  buildingRecipe,
  buildingToJSON,
  givesPower,
  switchRecipe,
  type Building,
} from './buildings';
import { Commands } from './commands';
import { inGame, isOpen, lockReason, opensIn, unlockKeys } from './unlocks';
import { inSupplyMode, setSupplyMode, SUPPLY_MODES, type SupplyMode } from './supply';
import { resetRules } from './rules';

// the hiding machinery, tried with the Hyper Age hidden
vi.mock('../data/ages.json', async (original) => {
  const real = (await original<{ default: { id: string }[] }>()).default;
  return { default: real.map((a) => (a.id === 'hyper' ? { ...a, hidden: true } : a)) };
});

afterEach(() => {
  resetRules();
  setSupplyMode('simple');
});

const def = (id: string) => content.buildings.find((d) => d.id === id)!;
const block = (id: string, level = 1, recipe?: string) => ({ id, level, recipe });

/** Every recipe a chain runs: the first of each of its works and every switch it offers. */
function chainRecipes(mode: SupplyMode): { at: string; recipe: Recipe }[] {
  setSupplyMode(mode);
  return content.buildings.filter(inSupplyMode).flatMap((d) => [
    { at: d.id, recipe: buildingRecipe(block(d.id)) },
    ...(d.switches ?? []).flatMap((sw) => {
      const recipe = switchRecipe(sw);
      return recipe ? [{ at: `${d.id}:${sw.id}`, recipe }] : [];
    }),
  ]);
}
/** The goods some station or works of the chain makes, by any recipe. */
function made(mode: SupplyMode): Set<string> {
  const recipes = chainRecipes(mode);
  return new Set([
    ...content.stations.defs.filter(inSupplyMode).flatMap((s) => s.produces.map((p) => p.cargo)),
    ...recipes.flatMap((r) => Object.keys(r.recipe.out)),
  ]);
}

describe('the recipes of a chain', () => {
  it.each(SUPPLY_MODES)('take and give only goods of the %s chain, each of them made', (mode) => {
    const recipes = chainRecipes(mode);
    const goods = new Set(content.cargo.filter(inSupplyMode).map((c) => c.id));
    const makers = made(mode);
    for (const { at, recipe } of recipes) {
      for (const k of Object.keys(recipe.in)) {
        if (k !== 'power') expect(goods, `${at} takes ${k}`).toContain(k);
        expect(makers, `${at} takes ${k}`).toContain(k);
      }
      for (const k of Object.keys(recipe.out))
        if (k !== 'power') expect(goods, `${at} gives ${k}`).toContain(k);
    }
  });

  it.each(SUPPLY_MODES)('make every good of a shown age in the %s chain', (mode) => {
    const makers = made(mode);
    for (const c of content.cargo.filter(inSupplyMode))
      // the full chain's engines burn diesel: nothing there makes oil
      if (c.class !== 'people' && !isHiddenAge(c.tier) && !(mode === 'full' && c.id === 'oil'))
        expect(makers, c.id).toContain(c.id);
  });

  it('runs the simple chain on its own recipe where a works has one', () => {
    setSupplyMode('simple');
    expect(buildingRecipe(block('plastics_works')).in).toEqual({ oil: 1, coal: 3 });
    setSupplyMode('full');
    expect(buildingRecipe(block('plastics_works')).in).toEqual({ crude: 1, coal: 3 });
  });

  it('lets a power plant fall back on oil only where oil is made', () => {
    setSupplyMode('simple');
    expect(buildingAltIn(block('power_plant'))).toEqual(def('power_plant').altIn);
    // the alternative belongs to the first recipe
    expect(buildingAltIn(block('power_plant', 1, 'crude'))).toBeNull();
    setSupplyMode('full');
    expect(buildingAltIn(block('power_plant'))).toBeNull();
  });

  it('names every works and good in Hungarian', () => {
    for (const d of content.buildings) expect(HU_NAMES.buildings, d.id).toHaveProperty(d.id);
    for (const c of content.cargo) expect(HU_NAMES.cargo, c.id).toHaveProperty(c.id);
  });
});

describe('a thing of a hidden age', () => {
  const last = { tier: 99 };

  it('is not in the game and opens in no age', () => {
    for (const key of ['works:luxury_works', 'cargo:luxury'] as const) {
      expect(inGame(key), key).toBe(false);
      expect(isOpen(key, last), key).toBe(false);
      expect(lockReason(key, last), key).toBeTruthy();
    }
    for (const key of ['works:electronics_works', 'works:reactor', 'works:plastics_works'] as const)
      expect(isOpen(key, last), key).toBe(true);
  });

  it('is exactly what waits for a hidden age', () => {
    for (const key of unlockKeys()) expect(isOpen(key, last), key).toBe(!isHiddenAge(opensIn(key)));
  });

  it('opens each recipe with the level it needs', () => {
    expect(opensIn('recipe:kiln:power')).toBe(2);
    expect(opensIn('recipe:ironworks:arc')).toBe(2);
    expect(opensIn('recipe:diesel_refinery:plastics')).toBe(4);
    expect(opensIn('recipe:refinery:plastics')).toBe(4);
    expect(unlockKeys()).toContain('recipe:power_plant:crude');
  });
});

/** A bare world with a kiln at `level` in the middle of it, in the Electric age. */
function kilnWorld(level = 3) {
  const world = simWorld({ terrain: 'grass', size: 40 });
  world.economy.tier = 2;
  const b: Building = { id: 'kiln', x: 20, y: 20, acc: 0, active: false, rate: 0, level };
  world.builder.standBuilding(b);
  return { ...world, b, commands: new Commands(world) };
}

describe('switching a recipe', () => {
  it('offers the switch from its level and takes it back at any time', () => {
    const { builder, commands, b } = kilnWorld(2);
    expect(builder.buildingSwitches(b)).toMatchObject([{ id: 'power', open: false }]);
    expect(commands.setRecipe(b, 'power').ok).toBe(false);
    b.level = 3;
    expect(builder.buildingSwitches(b)).toMatchObject([{ open: true, reason: null }]);
    expect(commands.setRecipe(b, 'power')).toEqual({ ok: true });
    expect(buildingRecipe(b).out).toEqual({ power: 1 });
    expect(commands.setRecipe(b, null)).toEqual({ ok: true });
    expect(buildingRecipe(b).out).toEqual({ coal: 1 });
  });

  it('refuses a recipe the works has not got, and one whose age has not come', () => {
    const { builder, economy, b } = kilnWorld();
    expect(builder.setRecipe(b, 'arc').ok).toBe(false);
    economy.tier = 1;
    expect(builder.setRecipe(b, 'power')).toMatchObject({ ok: false });
    expect(b.recipe).toBeUndefined();
  });

  it('makes a kiln on power power a pole beside it, and stop once switched back', () => {
    const { builder, power, stores, b } = kilnWorld();
    const plants = () => [builder.plantCount(), power.plants, stores.grid.cap('power')];
    const [, , cap] = plants();
    builder.free = true;
    const pole = { x: b.x + 2, y: b.y };
    expect(builder.placeDecor(pole.x, pole.y, 'power_line', 0)).not.toBeNull();
    builder.free = false;
    // the pole has no plant yet; `b.x + 3` is out of the kiln's own reach
    power.rebuild(builder.decor.values(), builder.buildings.values());
    expect(power.isPowered(b.x + 3, b.y)).toBe(false);
    builder.setRecipe(b, 'power');
    expect(givesPower(b)).toBe(true);
    expect(power.isPowered(b.x + 3, b.y)).toBe(true);
    expect(plants()).toEqual([1, 1, cap + 100]);
    builder.setRecipe(b, null);
    expect(power.isPowered(b.x + 3, b.y)).toBe(false);
    expect(plants()).toEqual([0, 0, cap]);
  });

  it('keeps the pick in a save, and drops one the works does not offer', () => {
    const { builder, b } = kilnWorld();
    builder.setRecipe(b, 'power');
    const json = JSON.parse(JSON.stringify(buildingToJSON(b)));
    expect(buildingFromJSON(json).recipe).toBe('power');
    for (const bad of ['gone', null]) {
      json[8] = bad;
      expect(buildingFromJSON(json).recipe).toBeUndefined();
    }
    json[8] = 'power';
    json[4] = 2;
    expect(buildingFromJSON(json).recipe).toBeUndefined();
  });
});
