/**
 * The build moment: a short scene over the Depot when vehicles were built. Their ghosts fill with
 * colour one after another under steam and sparks. Any click or key skips it. The length is
 * `momentMs` (depotView.ts).
 */
import type { AtlasRegistry } from '../engine/atlas';
import { sfx } from '../engine/audio';
import { itemDef } from '../gacha/items';
import { el } from './dom';
import { vehicleArt } from './economyParts';
import { spriteSlot } from './kit';

export interface Moment {
  atlas: AtlasRegistry;
  /** what was built, one entry per vehicle */
  models: readonly string[];
  ms: number;
  /** reduced motion: a still picture */
  still: boolean;
}

/** The player asks for less motion. */
export function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Show the scene over `host`; `done` is called once, when it ends or is skipped. */
export function playBuildMoment(host: HTMLElement, m: Moment, done: () => void) {
  const names = [...new Set(m.models)].map((id) => itemDef(id).name);
  const step = (m.ms * 0.55) / Math.max(1, m.models.length);
  const root = el(
    'div',
    { class: `dp-moment ${m.still ? 'still' : ''}`.trim() },
    el(
      'div',
      { class: 'dp-moment-cars' },
      ...m.models.map((id, i) => {
        const art = spriteSlot(vehicleArt(m.atlas, id));
        const car = el('div', { class: 'dp-moment-car' }, art, el('i'), el('i'), el('i'));
        car.style.animationDelay = `${Math.round(i * step)}ms`;
        return car;
      }),
    ),
    el('div', { class: 'dp-moment-name', text: names.join(' · ') }),
  );
  root.style.setProperty?.('--moment', `${m.ms}ms`);
  let over = false;
  const skip = (e: Event) => {
    // the press that skips does nothing else: not in the game, not under the scene
    e.preventDefault();
    e.stopPropagation();
    finish();
  };
  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    globalThis.removeEventListener?.('keydown', skip, true);
    root.remove();
    done();
  };
  const timer = setTimeout(finish, m.ms);
  root.addEventListener('click', skip);
  globalThis.addEventListener?.('keydown', skip, true);
  host.append(root);
  sfx('gacha.reveal');
}
