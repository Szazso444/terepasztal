/**
 * Where the toasts stand while a screen is open. They must cover neither the screen's head (title,
 * close button) nor the body the player is reading, so they go where there is free room: outside
 * the screen's frame under or over it, else in the free stretch of its footer beside the buttons,
 * and only as the last resort over the body's lower edge.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type ToastSpot =
  /** outside the frame: `edge` is the window edge the stack is anchored to, `offset` its gap */
  | { kind: 'below' | 'above'; offset: number }
  /** inside the footer, between its buttons: the newest toast only */
  | { kind: 'foot'; offset: number; left: number; width: number }
  /** nothing free: over the body's lower edge, above the footer (the old placing) */
  | { kind: 'body'; offset: number };

const GAP = 8;
/** the narrowest a toast reads at (style.css `#toasts` min-width) */
export const TOAST_MIN_W = 240;

/** The widest horizontal gap in `within` that no obstacle takes, as [left, right]. */
export function widestGap(within: Box, obstacles: readonly Box[]): [number, number] {
  const taken = obstacles
    .filter((o) => o.right > within.left && o.left < within.right)
    .sort((a, b) => a.left - b.left);
  let best: [number, number] = [within.left, within.left];
  let at = within.left;
  for (const o of taken) {
    if (o.left - at > best[1] - best[0]) best = [at, o.left];
    at = Math.max(at, o.right);
  }
  if (within.right - at > best[1] - best[0]) best = [at, within.right];
  return best;
}

/**
 * `need` is the height the stack takes; `obstacles` what stands in the footer (buttons, notes).
 * Returns the offset from the window's bottom (`below`, `foot`, `body`) or top (`above`).
 */
export function toastSpot(
  win: { w: number; h: number },
  frame: Box,
  foot: Box | null,
  obstacles: readonly Box[],
  need: number,
): ToastSpot {
  if (win.h - frame.bottom >= need + 2 * GAP) return { kind: 'below', offset: GAP };
  if (frame.top >= need + 2 * GAP) return { kind: 'above', offset: GAP };
  if (foot) {
    const [l, r] = widestGap(foot, obstacles);
    const w = r - l - 2 * GAP;
    if (w >= TOAST_MIN_W)
      return { kind: 'foot', offset: Math.max(0, win.h - foot.bottom), left: l + GAP, width: w };
  }
  const footH = foot ? foot.bottom - foot.top : 0;
  return { kind: 'body', offset: Math.max(GAP, win.h - frame.bottom + footH + GAP) };
}
