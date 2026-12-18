import { withAgeIcons } from './ageIcon';
import { el } from './dom';
import { chipSpans } from './eventPopup';
import type { EffectChip } from './eventView';

/** The most toasts on screen at once: a fourth takes the oldest one away. */
export const TOAST_CAP = 3;

interface Live {
  key: string;
  node: HTMLElement;
  count: number;
  timers: ReturnType<typeof setTimeout>[];
  badge: HTMLElement | null;
}

/**
 * Transient messages stacked above the toolbar, newest at the bottom, nearest the bar they stand
 * over (over an open screen they stand at the top instead; style.css). The same message again
 * while it is still up is not a second toast: it gets a count and stays on a little longer.
 */
export class Toasts {
  readonly root = el('div', { id: 'toasts' });
  private live: Live[] = [];

  /** `chips` are what it did, as icons with their numbers on a line of their own */
  push(
    msg: string,
    kind: 'info' | 'warn' | 'good' = 'info',
    chips: readonly EffectChip[] = [],
    /** a button on the toast: the one toast that takes the pointer, and stays long enough to reach */
    action?: { label: string; run: () => void },
  ) {
    // one with effects to read stays a little longer; one with a button, long enough to reach it
    const stay = action ? 14000 : chips.length ? 4600 : 2600;
    const key = `${kind}|${msg}|${chips.length}|${action?.label ?? ''}`;
    const again = action ? undefined : this.live.find((l) => l.key === key);
    if (again) {
      again.count++;
      if (!again.badge) {
        again.badge = el('b', { class: 'toast-count' });
        again.node.prepend(again.badge);
      }
      again.badge.textContent = `×${again.count}`;
      again.node.classList.remove('fade');
      this.arm(again, stay);
      return;
    }
    const t = el(
      'div',
      { class: `panel toast ${kind}` },
      ...withAgeIcons(msg),
      chips.length ? el('div', { class: 'ev-chips' }, ...chipSpans(chips)) : null,
    );
    const entry: Live = { key, node: t, count: 1, timers: [], badge: null };
    if (action) {
      const b = el('button', { class: 'btn small toast-act', type: 'button', text: action.label });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.drop(entry);
        action.run();
      });
      t.append(b);
    }
    this.live.push(entry);
    this.root.append(t);
    this.arm(entry, stay);
    // over the cap the oldest goes, one with a button last: it is the one waiting for the player
    while (this.live.length > TOAST_CAP) {
      this.drop(this.live.find((l) => !l.node.querySelector('.toast-act')) ?? this.live[0]);
    }
  }

  private arm(l: Live, stay: number) {
    for (const id of l.timers) clearTimeout(id);
    l.timers = [
      setTimeout(() => l.node.classList.add('fade'), stay),
      setTimeout(() => this.drop(l), stay + 600),
    ];
  }

  private drop(l: Live) {
    for (const id of l.timers) clearTimeout(id);
    l.node.remove();
    this.live = this.live.filter((x) => x !== l);
  }
}
