import { sfx } from '../engine/audio';
import type { AtlasRegistry } from '../engine/atlas';
import { cargoName } from '../sim/cargo';
import type { Commands } from '../sim/commands';
import type { Research } from '../sim/research';
import type { Station } from '../sim/stations';
import { STR } from '../strings';
import { el } from './dom';
import { formRow, meterPercent, note, page, sectionHeader, toggleSwitch, well } from './kit';
import type { Screen } from './modal';
import { resIcon } from './resIcon';
import { researchView, type FieldView, type ResearchView } from './researchView';

/** The Research screen: three fields side by side, `researchView.ts` as DOM. */
export class ResearchScreen implements Screen {
  readonly id = 'research';
  readonly icon = 'flask' as const;
  readonly formKeys = true;
  readonly frameClass = 'rs-frame';
  readonly root = page();
  /** what is drawn: the page is built again only when it changes, so a press is not lost */
  private drawn = '';

  constructor(
    private readonly research: Research,
    private readonly stations: () => readonly Station[],
    private readonly commands: Commands,
    private readonly atlas: AtlasRegistry,
    /** where the Laboratory stands in the build bar */
    private readonly where: () => string,
  ) {}

  get title() {
    return STR.research.title;
  }
  onOpen() {
    this.drawn = '';
    this.refresh();
    this.root.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  refresh() {
    const v = researchView(this.research, this.stations());
    const where = this.where();
    const key = JSON.stringify([v, where]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.draw(v, where);
  }

  private draw(v: ResearchView, where: string) {
    const T = STR.research;
    // the control the keyboard stands on, to give it back after the redraw
    const at = this.root.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key
      : undefined;
    const line = v.lab === 'none' ? T.noLab(where) : v.lab === 'far' ? T.farLab : null;
    this.root.replaceChildren(
      // the tone goes on the span: `.k-p` sets its own dim colour
      ...(line
        ? [el('p', { class: 'k-p rs-lab' }, el('span', { class: 'amber', text: line }))]
        : []),
      el('div', { class: 'rs-cols' }, ...v.fields.map((f) => this.field(f))),
    );
    if (at === undefined) return;
    const same = this.root.querySelector<HTMLElement>(`[data-key="${at}"]`);
    // a picked card is gone: the keyboard stays in its field
    const near = this.root.querySelector<HTMLElement>(`[data-field="${at.split(':')[1]}"] button`);
    const to = same?.matches('button') ? same : (same?.querySelector('button') ?? near);
    to?.focus({ preventScroll: true });
  }

  /** An amount of a good: its icon and the number. */
  private amount(cargo: string, text: string) {
    return el('span', { class: 'rs-amount' }, resIcon(this.atlas, cargo), el('b', { text }));
  }

  private field(f: FieldView): HTMLElement {
    const T = STR.research;
    const parts: HTMLElement[] = [];
    const w = f.work;
    if (w) {
      const toggle = toggleSwitch(
        T.takeOf(f.title),
        () => w.on,
        (on) => {
          this.commands.setResearchOn(f.field, on);
          this.refresh();
        },
      );
      parts.push(
        el('p', { class: 'rs-name', text: w.name }),
        note(w.effect),
        el(
          'div',
          { class: `rs-progress${w.on ? '' : ' off'}` },
          el(
            'div',
            { class: 'rs-got' },
            this.amount(w.cargo, `${w.got} / ${w.need}`),
            el('span', { class: 'dim', text: cargoName(w.cargo) }),
          ),
          el('div', { class: 'k-bar' }, el('i', { style: `width:${meterPercent(w.share)}%` })),
        ),
        el(
          'div',
          { 'data-key': `on:${f.field}` },
          formRow(T.take, toggle, w.on ? undefined : T.offHint),
        ),
      );
    }
    if (f.price) {
      parts.push(
        el(
          'div',
          { class: 'rs-price' },
          el('span', { class: 'amber', text: T.pickOne }),
          el('span', { class: 'dim', text: T.each }),
          this.amount(f.price.cargo, String(f.price.amount)),
        ),
      );
      for (const c of f.offer) {
        const b = el(
          'button',
          { type: 'button', class: 'btn rs-pick', 'data-key': `pick:${f.field}:${c.id}` },
          el('b', { text: c.name }),
          el('span', { text: c.effect }),
        );
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          sfx('ui.click');
          // a press of the mouse leaves no focus behind, so Space stays the game's pause
          if (e.detail) b.blur();
          this.commands.pickResearch(f.field, c.id);
          this.refresh();
        });
        parts.push(b);
      }
    }
    if (f.empty) parts.push(note(T.nothingLeft));
    if (f.done.length)
      parts.push(
        sectionHeader(T.finished, String(f.done.length)),
        el(
          'ul',
          { class: 'rs-done' },
          ...f.done.map((c) =>
            el(
              'li',
              { tabindex: '0', title: c.effect, 'aria-label': `${c.name}: ${c.effect}` },
              c.name,
            ),
          ),
        ),
      );
    const out = well({ title: f.title, cls: 'rs-field' }, ...parts);
    out.dataset.field = f.field;
    return out;
  }
}
