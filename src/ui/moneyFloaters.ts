import { el } from './dom';
import { toUi } from './uiScale';

/** How long a number stays on screen, ms (the CSS animation runs the same). */
export const FLOATER_MS = 1700;
/** A contract payout stays longer: it is the biggest reward moment. */
export const FLOATER_BIG_MS = 2800;
/** The most numbers on screen at once: a newer one pushes the oldest off. */
const MOST = 3;

/**
 * The number that leaves the money counter: "+$1,136" in green, a calm "-$2,400" in red. It
 * stands just above the counter, over the game's title at the top left (nothing that can be
 * pressed, and clear of the goal line and the panels under the resource bar), and drifts a little
 * up while it fades (`pointer-events: none`). Under reduced motion it does not move. It lives in
 * `#ui-root`, so it grows with the rest of the interface on a large window.
 */
export class MoneyFloaters {
  private live: HTMLElement[] = [];

  /** Show `text` at the left edge of `anchor` (the counter's box), one line above it. */
  show(text: string, tone: 'gain' | 'spend', anchor: DOMRect, big = false) {
    while (this.live.length >= MOST) this.live.shift()?.remove();
    const node = el('div', { class: `money-floater ${tone}${big ? ' big' : ''}`, text });
    // the big one is wider: it starts at the screen's edge so it ends before the Menu button
    // the anchor counts in the window's pixels, `style` inside the zoomed root in the interface's
    node.style.left = big ? '6px' : `${Math.round(toUi(anchor.left))}px`;
    node.style.top = `${Math.round(toUi(anchor.top) - 22)}px`;
    (document.getElementById('ui-root') ?? document.body).append(node);
    this.live.push(node);
    window.setTimeout(
      () => {
        node.remove();
        this.live = this.live.filter((n) => n !== node);
      },
      big ? FLOATER_BIG_MS : FLOATER_MS,
    );
  }
}
