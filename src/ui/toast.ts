import { withAgeIcons } from './ageIcon';
import { el } from './dom';
import { chipSpans } from './eventPopup';
import type { EffectChip } from './eventView';

/** Transient messages stacked above the toolbar. */
export class Toasts {
  readonly root = el('div', { id: 'toasts' });
  /** `chips` are what it did, as icons with their numbers on a line of their own */
  push(
    msg: string,
    kind: 'info' | 'warn' | 'good' = 'info',
    chips: readonly EffectChip[] = [],
    /** a button on the toast: the one toast that takes the pointer, and stays long enough to reach */
    action?: { label: string; run: () => void },
  ) {
    const t = el(
      'div',
      { class: `panel toast ${kind}` },
      ...withAgeIcons(msg),
      chips.length ? el('div', { class: 'ev-chips' }, ...chipSpans(chips)) : null,
    );
    if (action) {
      const b = el('button', { class: 'btn small toast-act', type: 'button', text: action.label });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        t.remove();
        action.run();
      });
      t.append(b);
    }
    this.root.append(t);
    // one with effects to read stays a little longer; one with a button, long enough to reach it
    const stay = action ? 14000 : chips.length ? 4600 : 2600;
    setTimeout(() => t.classList.add('fade'), stay);
    setTimeout(() => t.remove(), stay + 600);
    while (this.root.children.length > 5) this.root.firstChild?.remove();
  }
}
