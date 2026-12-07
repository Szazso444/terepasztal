/** The part of a `beforeunload` event the guard touches. */
export interface LeaveEvent {
  preventDefault(): void;
  returnValue?: unknown;
}

/**
 * What the save on close came to: stored, refused (storage full, a broken number), or `'skipped'`
 * when nothing was to be written (autosave off, not in play, a reload into a stored save).
 */
export type LeaveSave = boolean | 'skipped';

/**
 * Leaving the page: the browser asks "Leave site?" only when the save on close was refused, since a
 * toast pushed while the page closes is never seen. A stored or skipped save leaves silently.
 * Returns whether the player is asked.
 */
export function onLeave(event: LeaveEvent, trySave: () => LeaveSave): boolean {
  if (trySave() !== false) return false;
  event.preventDefault();
  // older browsers read the prompt from returnValue
  event.returnValue = '';
  return true;
}
