import { el } from './dom';

/** How long a number stays on screen, ms (the CSS animation runs the same). */
export const FLOATER_MS = 1700;
/** The most numbers on screen at once: a newer one pushes the oldest off. */
const MOST = 3;

/**
 * The number that leaves the money counter: "+$1,136" in green, a calm "-$2,400" in red. It starts
 * on the line between the top bar and what is under it, beside the counter, and drifts a little
 * down while it fades, over nothing that can be pressed (`pointer-events: none`; the goal line
 * under it is a sentence, and its button is at the far end). Under reduced motion it does not move.
 */
export class MoneyFloaters {
  private live: HTMLElement[] = [];

  /** Show `text` at the left edge and bottom of `anchor` (the counter's box). */
  show(text: string, tone: 'gain' | 'spend', anchor: DOMRect) {
    while (this.live.length >= MOST) this.live.shift()?.remove();
    const node = el('div', { class: `money-floater ${tone}`, text });
    node.style.left = `${Math.round(anchor.left)}px`;
    node.style.top = `${Math.round(anchor.bottom - 2)}px`;
    document.body.append(node);
    this.live.push(node);
    window.setTimeout(() => {
      node.remove();
      this.live = this.live.filter((n) => n !== node);
    }, FLOATER_MS);
  }
}
