/**
 * What every screen is, in one table. The clock follows from it and from nothing else:
 *
 * - `decision`: the player commits money or goods, or must answer something. The clock stands and
 *   the header says PAUSED.
 * - `menu`: a menu, or a screen that belongs to one (settings, saved games, the sandbox). It holds
 *   the clock as a menu always did.
 * - `info`: it only shows things. Time runs on, and the header carries a small running clock so it
 *   is always visible that it does.
 *
 * To move a screen from one kind to another, change its line here. DOM-free, so Node tests read it.
 */
export type ScreenKind = 'decision' | 'menu' | 'info';

export const SCREEN_KINDS: Readonly<Record<string, ScreenKind>> = {
  // where money or goods are committed, or a question must be answered
  market: 'decision',
  research: 'decision',
  contracts: 'decision',
  crafting: 'decision',
  depot: 'decision',
  train: 'decision',
  age: 'decision',
  'event-popup': 'decision',
  situations: 'decision',
  'alert-popup': 'decision',
  'wear-alert': 'decision',
  dialog: 'decision',
  bankrupt: 'decision',
  // menus, and the screens reached through them
  title: 'menu',
  pause: 'menu',
  settings: 'menu',
  audio: 'menu',
  saved: 'menu',
  levels: 'menu',
  newgame: 'menu',
  difficulty: 'menu',
  sandbox: 'menu',
  tuning: 'menu',
  content: 'menu',
  credits: 'menu',
  // they show things and change nothing that costs
  guide: 'info',
  signals: 'info',
  roster: 'info',
  inspect: 'info',
  notifications: 'info',
};

/** The kind of a screen by its id; a screen the table does not list is a decision, the safe side. */
export function screenKind(id: string): ScreenKind {
  return Object.hasOwn(SCREEN_KINDS, id) ? SCREEN_KINDS[id] : 'decision';
}

/** Whether a screen stops the game clock while it is open. */
export function holdsClock(id: string): boolean {
  return screenKind(id) !== 'info';
}

/** Whether the clock stands while this stack of screens is open: when any one of them holds it. */
export function stackHoldsClock(ids: readonly string[]): boolean {
  return ids.some(holdsClock);
}
