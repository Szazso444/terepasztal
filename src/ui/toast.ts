import { withIcons } from './resIcon';
import { el } from './dom';
import { chipSpans } from './eventPopup';
import type { EffectChip } from './eventView';

/** The most toasts on screen at once: a fourth takes the oldest one away. */
export const TOAST_CAP = 3;

interface Live {
  key: string;
  node: HTMLElement;
  /** what it was pushed with, to say it again in another language (`relabel`) */
  msg: string;
  chips: readonly EffectChip[];
  action?: { label: string; run: () => void };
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
  /** a toast has come up or changed: where the layer stands may depend on it */
  onShow: (() => void) | null = null;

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
    const t = el('div', { class: `panel toast ${kind}` });
    const entry: Live = { key, node: t, msg, chips, action, count: 1, timers: [], badge: null };
    this.fill(entry);
    this.live.push(entry);
    this.root.append(t);
    this.arm(entry, stay);
    this.onShow?.();
    // over the cap the oldest goes, one with a button last: it is the one waiting for the player
    while (this.live.length > TOAST_CAP) {
      this.drop(this.live.find((l) => !l.node.querySelector('.toast-act')) ?? this.live[0]);
    }
  }

  /** The words of a toast: its line, what it did and its button. */
  private fill(entry: Live) {
    const { node, msg, chips, action } = entry;
    node.replaceChildren(
      ...(entry.badge ? [entry.badge] : []),
      ...withIcons(msg),
      ...(chips.length ? [el('div', { class: 'ev-chips' }, ...chipSpans(chips))] : []),
    );
    if (action) {
      const b = el('button', { class: 'btn small toast-act', type: 'button', text: action.label });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.drop(entry);
        action.run();
      });
      node.append(b);
    }
  }

  /**
   * The toasts up now, said again: `say` gives the text in the language now, or null for one that
   * cannot be said again, which goes. A button's label is its own: the one who pushed it says it
   * again (`label`).
   */
  relabel(say: (msg: string) => string | null, label?: (old: string) => string) {
    for (const l of [...this.live]) {
      const msg = say(l.msg);
      if (msg === null) {
        this.drop(l);
        continue;
      }
      l.msg = msg;
      l.key = `${l.node.className.split(' ').pop()}|${msg}|${l.chips.length}|${l.action?.label ?? ''}`;
      if (l.action && label) l.action = { ...l.action, label: label(l.action.label) };
      this.fill(l);
    }
    this.onShow?.();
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
