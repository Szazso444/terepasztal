import type { SupplyMode } from './supply';

/**
 * Difficulty of the running game, chosen when a game starts and stored in the save.
 *
 * - `easy`: the simple chains, and one global stock every store draws on.
 * - `normal`: the full chains, and the global stock.
 * - `hard`: the full chains, and goods stay at the store that holds them.
 *
 * Read at use time like `supplyMode`, so every consumer sees the mode of the loaded game.
 */
export type GameMode = 'easy' | 'normal' | 'hard';
export const GAME_MODES: GameMode[] = ['easy', 'normal', 'hard'];
export const DEFAULT_MODE: GameMode = 'normal';

let mode: GameMode = DEFAULT_MODE;

export function gameMode(): GameMode {
  return mode;
}
export function setGameMode(m: GameMode | undefined | null) {
  mode = m === 'easy' || m === 'hard' ? m : DEFAULT_MODE;
}
/** The production chains a mode runs on. */
export function supplyOfMode(m: GameMode): SupplyMode {
  return m === 'easy' ? 'simple' : 'full';
}
/** True when the running mode keeps one global stock for all stores. */
export function hasGlobalStock(): boolean {
  return mode !== 'hard';
}
/**
 * Whether a station def is offered in the running mode: Easy has no warehouse (the stock is
 * everywhere), a Townhouse apart, which keeps no store of its own either.
 */
export function offeredInMode(def: { id?: string; stockpile?: boolean }): boolean {
  return !(mode === 'easy' && def.stockpile && def.id !== 'town');
}
