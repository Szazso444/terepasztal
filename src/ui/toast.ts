import { withAgeIcons } from './ageIcon';
import { el } from './dom';
import { chipSpans } from './eventPopup';
import type { EffectChip } from './eventView';

/** Transient messages stacked above the toolbar. */
export class Toasts {
  readonly root = el('div', { id: 'toasts' });
  /** `chips` are what it did, as icons with their numbers on a line of their own */
  push(msg: string, kind: 'info' | 'warn' | 'good' = 'info', chips: readonly EffectChip[] = []) {
    const t = el(
      'div',
      { class: `panel toast ${kind}` },
      ...withAgeIcons(msg),
      chips.length ? el('div', { class: 'ev-chips' }, ...chipSpans(chips)) : null,
    );
    this.root.append(t);
    // one with effects to read stays a little longer
    const stay = chips.length ? 4600 : 2600;
    setTimeout(() => t.classList.add('fade'), stay);
    setTimeout(() => t.remove(), stay + 600);
    while (this.root.children.length > 5) this.root.firstChild?.remove();
  }
}
