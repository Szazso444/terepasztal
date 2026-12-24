/**
 * The atomic engine: it carries its own reactor, so it needs no wire and fills no tank, and lives
 * on fuel rods from the store of its depot. It is an electric engine to everything that only asks
 * how it looks or sounds; whoever asks what it runs on asks here.
 */
import type { LocoDef } from '../data/content';

/** The good a reactor engine burns, `rodsPerWeek` of them a week. */
export const ROD = 'fuel_rod';

export function isAtomic(def: Pick<LocoDef, 'rodsPerWeek'>): boolean {
  return !!def.rodsPerWeek;
}
/** Does the engine take its current from the line (or a battery cart)? */
export function drawsWire(def: Pick<LocoDef, 'type' | 'rodsPerWeek'>): boolean {
  return def.type === 'electric' && !isAtomic(def);
}
/** The engine's kind as `STR.roster.type` names it. */
export function tractionKey(def: Pick<LocoDef, 'type' | 'rodsPerWeek'>): string {
  return isAtomic(def) ? 'atomic' : def.type;
}
