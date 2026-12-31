/**
 * What the finished research changes, as the simulation reads it. The registry
 * (`src/sim/research.ts`) writes it; every rule a card changes asks `hasResearch` where the rule is
 * applied, so a card's effect stands beside the number it changes and nowhere else. One game runs at
 * a time, so this is module state like `gameMode`; a new game and a load set it again.
 */

import { CLIMB_SPEED } from '../world/railProfile';

/** Every card with an effect; `src/data/research.json` lists the same ids (research.test.ts). */
export const RESEARCH_IDS = [
  /** rain, snow and fog slow no train */
  'ballast',
  /** track gives back all its materials when it is removed or replaced */
  'salvaged_rail',
  /** Narrow Gauge costs on any ground what it costs on grass */
  'forest_trail',
  /** steam engines use half the water */
  'feedwater_heater',
  /** steam engines fill up with wood where the store has no coal */
  'wood_firing',
  /** steam engines carry twice the coal and water */
  'big_tender',
  /** one day a week the people and the market pay more */
  'market_day',
  /** harvesters make as much in winter as in spring */
  'winter_crops',
  /** homes need no more heating in winter than in autumn */
  'tiled_stove',
  /** bridges carry half as much again, and nothing slows down on them */
  'braced_bridges',
  /** track wears only under trains, not with time */
  'treated_sleepers',
  /** freight is loaded and unloaded twice as fast */
  'loading_cranes',
  /** steam engines fill up with the diesel engines' fuel where the store has no coal */
  'oil_firing',
  /** a double-headed train pulls with the full effort of all its engines */
  'multiple_control',
  /** climbs slow a train half as much */
  'hill_gearing',
  /** goods a full store has no room for are sold at the market price */
  'overflow_sales',
  /** stations and works stay open while they are upgraded */
  'open_during_works',
  /** fares grow twice as fast with the distance */
  'distance_fares',
  /** trains wait half as long for full wagons */
  'timetables',
  /** trains wear the track half as much */
  'rail_grinding',
  /** electric engines use a third less power */
  'regenerative_braking',
  /** battery carts hold twice the power */
  'high_capacity_cells',
  /** upgrades take half the time */
  'prefab_parts',
  /** the market sells to the player a fifth cheaper */
  'bulk_buying',
  /** hill ground slows no train */
  'deep_cuttings',
  /** atomic engines use half the fuel rods */
  'lean_rods',
  /** homes use half the power */
  'saver_lamps',
  /** curves slow no train */
  'banked_curves',
  /** trains pick up speed half as fast again */
  'quick_start',
  /** new residents come twice as fast */
  'welcome_office',
] as const;
export type ResearchId = (typeof RESEARCH_IDS)[number];

/** The three fields research runs in, side by side. */
export const RESEARCH_FIELDS = ['track', 'machine', 'town'] as const;
export type ResearchField = (typeof RESEARCH_FIELDS)[number];

/** What one round of the repeatable research of a field adds. */
export const REPEAT_STEP = 0.02;

let done: ReadonlySet<string> = new Set();
let rounds: Readonly<Record<ResearchField, number>> = { track: 0, machine: 0, town: 0 };

export function setResearchEffects(
  ids: Iterable<string> = [],
  repeats: Readonly<Record<ResearchField, number>> = { track: 0, machine: 0, town: 0 },
) {
  done = new Set(ids);
  rounds = { ...repeats };
}
/** Is the card researched in the running game? */
export function hasResearch(id: ResearchId): boolean {
  return done.has(id);
}
/** What residents pay on a market day, against any other day. */
export const MARKET_DAY_PAY_MUL = 1.5;
/** What the market pays for goods on a market day, against any other day. */
export const MARKET_DAY_SELL_MUL = 1.25;
/** Is `day` (`GameClock.day`) a market day? Never without the card. */
export function isMarketDay(day: number): boolean {
  return hasResearch('market_day') && day % 7 === 6;
}
/**
 * The factor the repeatable research of a field has reached: 1 with none. `track` multiplies the
 * loading rate, `machine` what engines burn (it falls), `town` what residents pay.
 */
export function researchMul(field: ResearchField): number {
  return 1 + (field === 'machine' ? -1 : 1) * REPEAT_STEP * rounds[field];
}
/** A climbing train's speed factor: Hill Gearing halves what a climb takes off (the panel too). */
export function climbSpeedFactor(): number {
  return hasResearch('hill_gearing') ? 1 - (1 - CLIMB_SPEED) / 2 : CLIMB_SPEED;
}
