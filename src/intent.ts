import type { SupplyMode } from './sim/supply';
import type { GameMode } from './sim/gameMode';

/**
 * Boot intents. Menus store what the next page load should do (start a new map, play or edit a
 * level, continue) and reload; `main.ts` consumes the intent once.
 */
export type Intent =
  | { action: 'continue'; keepSpeed?: boolean; land?: LandBought }
  | { action: 'menu' }
  | { action: 'new'; seed: number; supply?: SupplyMode; mode?: GameMode }
  | { action: 'play'; levelId: string; testing?: boolean }
  | { action: 'edit'; levelId: string | null; seed?: number; blank?: boolean; size?: number }
  /** The rare-landmark review scene (#549). Dev server only: `main.ts` drops it from production builds. */
  | { action: 'landmarkScene' };

/**
 * The chunk a purchase grew the world for, by its region column and row and the number of region
 * columns the world had then: growth adds rings, so the same chunk sits `(columns now - from) / 2`
 * regions further in. The new page frames it and celebrates (`Game.celebrateLand`).
 */
export interface LandBought {
  rx: number;
  ry: number;
  from: number;
}

export const INTENT_KEY = 'terepasztal.intent';
export const TESTING_KEY = 'terepasztal.testing';

export function takeIntent(): Intent | null {
  try {
    const raw = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    return raw ? (JSON.parse(raw) as Intent) : null;
  } catch {
    return null;
  }
}
export function setIntentAndReload(i: Intent) {
  try {
    sessionStorage.setItem(INTENT_KEY, JSON.stringify(i));
  } catch {
    /* ignore */
  }
  location.hash = '';
  location.reload();
}
/** Level id currently being play-tested from the editor, if any. */
export function testingLevel(): string | null {
  try {
    return sessionStorage.getItem(TESTING_KEY);
  } catch {
    return null;
  }
}
export function setTestingLevel(id: string | null) {
  try {
    if (id) sessionStorage.setItem(TESTING_KEY, id);
    else sessionStorage.removeItem(TESTING_KEY);
  } catch {
    /* ignore */
  }
}
