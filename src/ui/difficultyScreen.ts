import { sfx } from '../engine/audio';
import { STR } from '../strings';
import { DEFAULT_MODE, GAME_MODES, type GameMode } from '../sim/gameMode';
import { el } from './dom';
import { page } from './kit';
import type { Screen } from './modal';

export interface DifficultyActions {
  /** a card was picked: the game starts at once, there is no second confirmation */
  pick(mode: GameMode): void;
}

/** The five stores of the icons: points on a circle of radius 40 in a 100 box. */
const NODES: readonly [number, number][] = [
  [50, 10],
  [88, 38],
  [73.5, 82],
  [26.5, 82],
  [12, 38],
];

/**
 * The mode's icon as SVG markup, drawn in the card's tone; DOM-free so it runs under Node. It
 * draws how goods move: one pool (easy), a hub with a spoke to each store (normal), or every
 * store linked to every other (hard).
 */
export function modeIconSvg(mode: GameMode): string {
  const line = ([x1, y1]: readonly [number, number], [x2, y2]: readonly [number, number]) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const dot = ([x, y]: readonly [number, number], r: number) =>
    `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const hub: [number, number] = [50, 50];
  let inner: string;
  if (mode === 'easy') inner = dot(hub, 20);
  else if (mode === 'normal')
    inner =
      NODES.map((n) => line(hub, n)).join('') + NODES.map((n) => dot(n, 7)).join('') + dot(hub, 14);
  else {
    const links = NODES.flatMap((a, i) => NODES.slice(i + 1).map((b) => line(a, b)));
    inner = links.join('') + NODES.map((n) => dot(n, 7)).join('');
  }
  return `<svg viewBox="0 0 100 100">${inner}</svg>`;
}

/**
 * The picker: three cards, shown over New game once Start is pressed. A click or the keys 1 to 3
 * pick; Back and Esc go back to New game (the frame's own). Normal stands in a frame of its own,
 * marked Recommended, and the three cards keep one size.
 */
export class DifficultyScreen implements Screen {
  readonly id = 'difficulty';
  readonly title = STR.difficulty.title;
  readonly frameSize = 'L';
  readonly frameClass = 'diff';
  readonly formKeys = true;
  readonly root = page();
  private cards = new Map<GameMode, HTMLButtonElement>();

  constructor(private readonly actions: DifficultyActions) {
    this.root.append(
      el('p', { class: 'diff-sub', text: STR.difficulty.subtitle }),
      el(
        'div',
        { class: 'diff-cards', role: 'group', 'aria-label': STR.difficulty.title },
        ...GAME_MODES.map((m) => this.slot(m)),
      ),
    );
    // the keys reach the root from the card that has the focus
    this.root.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const at = Number(e.key) - 1;
      if (Number.isInteger(at) && at >= 0 && at < GAME_MODES.length) {
        e.preventDefault();
        this.pick(GAME_MODES[at]);
      }
    });
  }

  onOpen() {
    this.cards.get(DEFAULT_MODE)?.focus();
  }

  private pick(mode: GameMode) {
    sfx('ui.click');
    this.actions.pick(mode);
  }

  /** a card, with the frame of the recommended one around it */
  private slot(mode: GameMode): HTMLElement {
    const card = this.card(mode);
    this.cards.set(mode, card);
    if (mode !== DEFAULT_MODE) return card;
    return el(
      'div',
      { class: 'diff-reco' },
      el('span', { class: 'diff-reco-label', text: STR.difficulty.recommended }),
      card,
    );
  }

  private card(mode: GameMode): HTMLButtonElement {
    const t = STR.difficulty[mode];
    const plate = el('div', { class: 'diff-plate', 'aria-hidden': 'true' });
    plate.innerHTML = modeIconSvg(mode);
    const b = el(
      'button',
      { type: 'button', class: `diff-card ${mode}`, 'data-mode': mode },
      plate,
      el('div', { class: 'diff-name' }, el('h2', { text: t.name }), el('p', { text: t.tagline })),
      el('p', { class: 'diff-gist', text: t.gist }),
      el('ul', {}, ...t.lines.map((l) => el('li', { text: l }))),
      el('h3', { class: 'diff-changes-title', text: STR.difficulty.changesTitle }),
      el('ul', { class: 'diff-changes' }, ...t.changes.map((l) => el('li', { text: l }))),
      el(
        'dl',
        {},
        el('dt', { text: STR.difficulty.buildFrom }),
        el('dd', { text: t.build }),
        el('dt', { text: STR.difficulty.production }),
        el('dd', { text: t.chain }),
      ),
      // the card is the button; its foot says so
      el('span', { class: 'btn pri diff-pick', text: STR.difficulty.pick }),
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.pick(mode);
    });
    return b;
  }
}
