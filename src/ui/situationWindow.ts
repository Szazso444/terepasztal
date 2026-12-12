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
  private drawnChips = '';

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
    // the bar moves by whole points, so a running clock does not build the window again each time
    const key = JSON.stringify([
      rows.map((r) => ({ ...r, daysLeft: 0, progress: Math.floor(r.progress) })),
      this.results,
    ]);
    if (key === this.drawn) return;
    this.drawn = key;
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
    const key = JSON.stringify(
      rows.map((r) => [r.uid, r.left, Math.floor(r.progress), r.outlook.tone]),
    );
    if (key === this.drawnChips) return;
    this.drawnChips = key;
    this.chips.replaceChildren(...rows.map((r) => this.chip(r)));
  }

  private chip(r: SituationRow): HTMLElement {
    const b = el(
      'button',
      {
        class: `sit-chip ${r.outlook.tone}`,
        type: 'button',
        title: STR.situations.chip(r.title, r.left),
        style: `--done:${Math.floor(r.progress)}%`,
      },
      iconSpan(CHIP_ICON[r.id] ?? 'flag', 'sit-ring'),
      el('b', { text: r.left }),
    );
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx('ui.click');
      this.d.open();
    });
    return b;
  }

  private row(r: SituationRow): HTMLElement {
    const def = this.d.def(r.id);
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
          def ? progressTrack(def, r.progress, r.stagesDone) : null,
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
