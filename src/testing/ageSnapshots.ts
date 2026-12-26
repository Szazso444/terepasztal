// Snapshots for the age goals, read from the ages table itself so that no test states a level or a
// target of ages.json. Plain TypeScript with no test framework.

import { goalsOf, type AgeSnapshot } from '../sim/ages';
import houses from '../data/houses.json';

/** The highest house level. */
export const HOUSE_LEVELS = houses.capacity.length;

/** `served` as `Needs.servedByLevel` gives it: `n` residents, all in houses of `level`. */
export function servedAt(level: number, n: number): number[] {
  return Array.from({ length: HOUSE_LEVELS + 1 }, (_, l) => (l <= level ? n : 0));
}

/** A game with nothing done: no depot, nobody, no money, no land. */
export const NOTHING: AgeSnapshot = {
  depots: 0,
  population: 0,
  earned: 0,
  substations: 0,
  wires: 0,
  chunks: 0,
};

/** Every number as high as it goes. */
export const EVERYTHING: AgeSnapshot = {
  depots: 1e9,
  population: 1e9,
  earned: 1e12,
  substations: 1e9,
  wires: 1e9,
  chunks: 1e9,
  served: servedAt(HOUSE_LEVELS, 1e9),
};

/** The one goal entering age `index` asks for, which must be a `served` one. */
export function servedGoal(index: number): { level: number; target: number } {
  const [g, ...more] = goalsOf(index);
  if (!g || more.length || 'anyOf' in g || g.kind !== 'served' || g.level === undefined)
    throw new Error(`age ${index} does not ask for served residents alone`);
  return { level: g.level, target: g.target };
}

/** A game whose served residents meet the goal of age `index`, `delta` more or fewer. */
export function serving(index: number, delta = 0, over: Partial<AgeSnapshot> = {}): AgeSnapshot {
  const { level, target } = servedGoal(index);
  return { ...NOTHING, served: servedAt(level, target + delta), ...over };
}
