import { el, btn } from './dom';
import { STR } from '../strings';
import type { Notice } from '../sim/notices';
import { hasGlobalStock } from '../sim/gameMode';
import { withIcons } from './resIcon';
import { namesRich } from './resTokens';
import { RESOURCE_IDS, type ResourceStore, type StoreRegistry } from '../sim/stores';

export interface Tip {
  key: string;
  text: string;
  kind: 'bad' | 'warn' | 'info';
}

/**
 * A tip for each store that is full of a good (the first it is full of): the store the player looks
 * at, or, while the mode has a global stock, that stock and every town store and warehouse, as a
 * full one stops the production feeding it and the player must hear of it.
 */
export function fullStoreTips(stores: StoreRegistry): Tip[] {
  const shown: (ResourceStore | null)[] = hasGlobalStock() ? stores.places() : [stores.selected];
  const tips: Tip[] = [];
  for (const store of shown) {
    if (!store) continue;
    const id = RESOURCE_IDS.find(
      (r) => r !== 'power' && store.cap(r) > 0 && store.get(r) >= store.cap(r) - 1e-6,
    );
    if (id)
      tips.push({
        key: `cap:${store.key}:${id}`,
        kind: 'info',
        text: (store.key === stores.global.key
          ? STR.advisor.tips.capFullStock
          : STR.advisor.tips.capFull)(namesRich([id]), stores.label(store)),
      });
  }
  return tips;
}

/** Top-right helper: turns blockers and idle opportunities into plain instructions. */
export class Advisor {
  readonly root = el('div', { id: 'advisor', class: 'panel' });
  private body = el('div', { class: 'panel-body' });
  private silenceBtn: HTMLButtonElement;
  open = false;
  silenced = false;
  onSilence: ((v: boolean) => void) | null = null;
  /** the number of tips for its menu row, empty for none; `urgent` with a blocker among them */
  onCount: ((count: string, urgent: boolean) => void) | null = null;
  private lastKey = '';

  constructor(silenced: boolean) {
    this.silenced = silenced;
    this.silenceBtn = btn(
      silenced ? STR.advisor.unsilence : STR.advisor.silence,
      () => {
        this.silenced = !this.silenced;
        this.silenceBtn.textContent = this.silenced ? STR.advisor.unsilence : STR.advisor.silence;
        this.onSilence?.(this.silenced);
        this.lastKey = '';
      },
      'small',
    );
    this.root.append(
      el(
        'div',
        { class: 'panel-title' },
        el('span', { class: 'panel-name', text: STR.advisor.title }),
        this.silenceBtn,
        btn('×', () => this.toggle(false), 'panel-x'),
      ),
      this.body,
    );
    this.root.style.display = 'none';
  }
  toggle(v = !this.open) {
    this.open = v;
    this.root.style.display = v ? '' : 'none';
  }
  update(tips: Tip[], notices: Notice[]) {
    const key = tips.map((t) => t.key).join('|') + '#' + notices.map((n) => n.key).join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;
    const urgent = tips.some((t) => t.kind === 'bad');
    this.onCount?.(this.silenced ? '' : tips.length ? String(tips.length) : '', urgent);
    this.body.innerHTML = '';
    if (this.silenced) {
      this.body.append(el('div', { class: 'dim', text: STR.advisor.silencedHint }));
      return;
    }
    if (!tips.length) {
      this.body.append(el('div', { class: 'dim', text: STR.advisor.allGood }));
      return;
    }
    for (const t of tips)
      this.body.append(
        el(
          'div',
          { class: `tip ${t.kind}` },
          el('span', { class: 'dot' }),
          el('span', {}, ...withIcons(t.text)),
        ),
      );
  }
}
