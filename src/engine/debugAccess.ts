/**
 * Who may see the cheat item and the backtick debug panel: the dev server, or any build opened
 * with `#debug` in the address (the owner's way in). Players of a production build never reach
 * them. The address is read when the module loads, as the boot clears the hash, and the answer is
 * kept for the tab's session so a menu reload does not lose it.
 */
const KEY = 'terepasztal.debug';

function opened(): boolean {
  if (typeof location === 'undefined') return false;
  try {
    if (/(^|[#&])debug($|[&=])/.test(location.hash)) sessionStorage.setItem(KEY, '1');
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

const asked = opened();

/**
 * The one rule: a dev server, or a tab opened with `#debug`. Pure, so a test states it for every
 * combination. It decides the cheat row, the debug panel and `window.game`.
 */
export function debugRule(dev: boolean, hashAsked: boolean): boolean {
  return dev || hashAsked;
}

export function debugAccess(): boolean {
  return debugRule(import.meta.env.DEV, asked);
}
