/**
 * What the screens show of a works' recipes: the switches this game offers, the rows of the
 * building panel's picker and a recipe in words. DOM-free, so Node tests read it.
 */
import type { BuildingDef, Cost, Recipe } from '../data/content';
import type { SwitchOffer } from '../sim/build';
import {
  buildingAltIn,
  buildingDef,
  buildingLevel,
  buildingRate,
  buildingRecipe,
  switchRecipe,
  worksUpgradeMax,
  type Building,
} from '../sim/buildings';
import { cargoName } from '../sim/cargo';
import { inGame } from '../sim/unlocks';

/** A second recipe of a works, in the running production chain. */
export interface OfferedSwitch {
  id: string;
  fromLevel: number;
  recipe: Recipe;
}

/** The switches of a works that the running chain offers and whose age is in the game. */
export function offeredSwitches(def: BuildingDef): OfferedSwitch[] {
  return (def.switches ?? []).flatMap((sw) => {
    const recipe = switchRecipe(sw);
    return recipe && inGame(`recipe:${def.id}:${sw.id}`)
      ? [{ id: sw.id, fromLevel: sw.fromLevel, recipe }]
      : [];
  });
}

/** A recipe in plain words: "wood → power", several goods joined by commas. */
export function recipeWords(r: Recipe): string {
  const side = (c: Cost) =>
    Object.keys(c)
      .map((id) => cargoName(id).toLowerCase())
      .join(', ');
  const from = side(r.in);
  return from ? `${from} → ${side(r.out)}` : side(r.out);
}

/** The recipes the next level of a placed works opens; none at the last level it can reach. */
export function opensNextLevel(b: Building): OfferedSwitch[] {
  const next = buildingLevel(b) + 1;
  if (next > worksUpgradeMax(b)) return [];
  return offeredSwitches(buildingDef(b.id)).filter((s) => s.fromLevel === next);
}

/** One row of the building panel's picker, its amounts a week at the works' level. */
export interface RecipeRow {
  /** null: the works' first recipe */
  id: string | null;
  in: Cost;
  altIn: Cost | null;
  out: Cost;
  running: boolean;
  /** why it cannot be picked; null when it can */
  reason: string | null;
}

/**
 * The picker of a placed works: its first recipe, then every switch with its reason when it is
 * closed (`Builder.buildingSwitches`). Empty for a works with no switch to offer.
 */
export function recipeRows(b: Building, offers: readonly SwitchOffer[]): RecipeRow[] {
  const shown = offers.filter((o) => inGame(`recipe:${b.id}:${o.id}`));
  if (!shown.length) return [];
  const rate = buildingRate(b);
  const weekly = (c: Cost): Cost =>
    Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v * rate * 10) / 10]));
  // the pick counts only while the works' level offers it (`buildingRecipe`)
  const on = shown.find((o) => o.picked && buildingLevel(b) >= o.fromLevel);
  const plain = { id: b.id, level: b.level };
  const first = buildingRecipe(plain);
  const alt = buildingAltIn(plain);
  return [
    {
      id: null,
      in: weekly(first.in),
      altIn: alt && weekly(alt),
      out: weekly(first.out),
      running: !on,
      reason: null,
    },
    ...shown.map((o) => ({
      id: o.id,
      in: weekly(o.recipe.in),
      altIn: null,
      out: weekly(o.recipe.out),
      running: o === on,
      reason: o.reason,
    })),
  ];
}
