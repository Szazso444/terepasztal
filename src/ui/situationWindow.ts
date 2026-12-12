import { sfx } from '../engine/audio';
import { STR } from '../strings';
import { btn, el } from './dom';
import { banner, cardButton, chipSpans, iconSpan, progressTrack } from './eventPopup';
import type { EventIconId } from './eventIcons';
import type { Screen } from './modal';
import type { SituationResult, SituationRow } from './situationView';
import type { SituationDef } from '../data/content';

export interface SituationWindowParts {
  /** the running situations as they stand now, in the order they started */
  rows: () => SituationRow[];
  def: (id: string) => SituationDef | undefined;
  /** switch to an approach, paying for it; false when it was refused */
  switchTo: (uid: number, approachId: string) => boolean;
  /** close the window and look at the place */
  goThere: (uid: number) => void;
  /** open this window */
  open: () => void;
}

/** The results kept for the window's list; they last for the session. */
const RESULTS = 5;
/** The picture of a situation's chip. */
const CHIP_ICON: Readonly<Record<string, EventIconId>> = {
  snowdrift: 'snow',
  flood: 'water',
  depot_strike: 'crew',
};

/**
 * The window of the running situations: for each its picture, progress with the stages, what it
 * does to the game, and the approaches, any of which the player may switch to. The last results
 * stand under them. `chips` is the row under the alert bar, one per running situation with its
 * progress as a ring and the days left; a click opens the window. The clock runs on behind it.
 */
export class SituationWindow implements Screen {
  readonly id = 'situations';
  readonly frameSize = 'M';
  readonly title = STR.situations.title;
  readonly root = el('div', { class: 'sit-window' });
  readonly chips = el('div', { id: 'situation-chips' });
  private results: SituationResult[] = [];
  private drawn = '';
  /** the part of each situation, by uid, that moves with the clock */
  private live = new Map<number, HTMLElement>();
  /** the chips by uid, kept while their situation runs */
  private drawnChips = new Map<number, HTMLButtonElement>();

  constructor(private readonly d: SituationWindowParts) {}

  /** A situation ended: the newest result first. */
  addResult(r: SituationResult) {
    this.results = [r, ...this.results].slice(0, RESULTS);
  }

  onOpen() {
    this.drawn = '';
    this.refresh();
  }
  refresh() {
    const rows = this.d.rows();
    // the buttons are built again only when what they say changes, so a click is never lost to a
    // redraw; the progress and the outlook, which move all the time, are put in beside them
    const key = JSON.stringify([
      rows.map((r) => [r.uid, r.title, r.because, r.approaches]),
      this.results,
    ]);
    if (key !== this.drawn) {
      this.drawn = key;
      this.build(rows);
    }
    for (const r of rows) this.live.get(r.uid)?.replaceChildren(...this.facts(r));
  }

  private build(rows: readonly SituationRow[]) {
    this.live.clear();
    this.root.replaceChildren(
      ...(rows.length
        ? rows.map((r) => this.row(r))
        : [el('div', { class: 'sit-none dim', text: STR.situations.empty })]),
      ...(this.results.length
        ? [
            el('div', { class: 'sit-head', text: STR.situations.lastResults }),
            ...this.results.map((r) =>
              el(
                'div',
                { class: 'sit-result' },
                el(
                  'span',
                  { class: `ev-chip ${r.tone}` },
                  iconSpan(r.tone === 'good' ? 'check' : 'cross', 'ev-ic'),
                  r.text,
                ),
                ...chipSpans(r.chips),
              ),
            ),
          ]
        : []),
    );
  }

  /** The chips under the alert bar; the game calls it as it refreshes the alerts. */
  updateChips() {
    const rows = this.d.rows();
    for (const [uid, b] of this.drawnChips)
      if (!rows.some((r) => r.uid === uid)) {
        b.remove();
        this.drawnChips.delete(uid);
      }
    for (const r of rows) {
      let b = this.drawnChips.get(r.uid);
      if (!b) {
        b = this.chip(r);
        this.drawnChips.set(r.uid, b);
        this.chips.append(b);
      }
      b.className = `sit-chip ${r.outlook.tone}`;
      b.title = STR.situations.chip(r.title, r.left);
      b.style.setProperty('--done', `${Math.floor(r.progress)}%`);
      b.lastElementChild!.textContent = r.left;
    }
  }

  private chip(r: SituationRow): HTMLButtonElement {
    const b = el(
      'button',
      { type: 'button' },
      iconSpan(CHIP_ICON[r.id] ?? 'flag', 'sit-ring'),
      el('b'),
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx('ui.click');
      this.d.open();
    });
    return b;
  }

  /** The progress with its stages, the day, the outlook and what the situation does. */
  private facts(r: SituationRow): HTMLElement[] {
    const def = this.d.def(r.id);
    return [
      ...(def ? [progressTrack(def, r.progress, r.stagesDone)] : []),
      el(
        'div',
        { class: 'sit-line' },
        el('span', { class: 'ev-chip' }, iconSpan('clock', 'ev-ic'), r.day),
        el(
          'span',
          { class: `ev-chip ${r.outlook.tone}` },
          iconSpan('flag', 'ev-ic'),
          r.outlook.text,
        ),
        ...chipSpans(r.held),
      ),
    ];
  }

  private row(r: SituationRow): HTMLElement {
    const live = el('div');
    this.live.set(r.uid, live);
    return el(
      'section',
      { class: 'sit-row' },
      el(
        'div',
        { class: 'sit-top' },
        banner(r.id),
        el(
          'div',
          { class: 'sit-facts' },
          el(
            'div',
            { class: 'sit-line' },
            el('b', { class: 'amber', text: r.title }),
            r.because ? el('span', { class: 'dim', text: r.because }) : null,
            el('span', { class: 'sit-gap' }),
            btn(STR.situations.goThere, () => this.d.goThere(r.uid)),
          ),
          live,
        ),
      ),
      el(
        'div',
        { class: 'sit-cards' },
        ...r.approaches.map((c) => {
          const b = cardButton(
            c,
            () => {
              if (c.chosen || !this.d.switchTo(r.uid, c.id)) return;
              sfx('ui.click');
              this.refresh();
              this.updateChips();
            },
            c.chosen ? iconSpan('check', 'sit-on') : null,
          );
          b.classList.toggle('chosen', c.chosen);
          b.setAttribute('aria-pressed', String(c.chosen));
          if (c.chosen) b.title = STR.situations.chosen;
          return b;
        }),
      ),
    );
  }
}
