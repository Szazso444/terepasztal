/** The Council tab of a Townhouse's panel: `councilView.ts` as DOM. */
import { RESERVES } from '../sim/council';
import { STR } from '../strings';
import type { CouncilLine, CouncilView } from './councilView';
import { btn, el } from './dom';
import { note, sectionHeader, segmented } from './kit';
import { withIcons } from './resIcon';

export interface CouncilActions {
  buy(): void;
  setOn(on: boolean): void;
  setReserve(reserve: number): void;
}

const TONE: Record<CouncilLine['tone'], string> = { ok: 'cyan', warn: 'amber', dim: 'dim' };

export function councilTab(v: CouncilView, act: CouncilActions): HTMLElement[] {
  const T = STR.council;
  const out: HTMLElement[] = [
    sectionHeader(v.title ?? T.tab, `${v.rank} · ${v.residents} ${STR.town.people}`),
    note(v.does, 'tp-note'),
  ];
  if (v.on !== null) {
    out.push(
      el(
        'div',
        { class: 'tp-line' },
        el('span', { text: v.on ? T.governing : T.switchedOff }),
        btn(v.on ? T.switchOff : T.switchOn, () => act.setOn(!v.on), 'small'),
      ),
    );
    if (v.line)
      out.push(
        sectionHeader(T.state),
        // the tone goes on the span: `.tp-note` sets its own dim colour
        el(
          'div',
          { class: 'tp-note' },
          el('span', { class: TONE[v.line.tone] }, ...withIcons(v.line.text)),
        ),
      );
    out.push(
      sectionHeader(T.doing),
      ...(v.works.length ? v.works : [T.nothing]).map((w) => note(w, 'tp-note')),
      sectionHeader(T.reserve),
      el(
        'div',
        { class: 'tp-note' },
        segmented({
          options: RESERVES.map((r) => ({ id: String(r), label: String(r) })),
          value: String(v.reserve),
          onChange: (id) => act.setReserve(Number(id)),
          cls: 'wide small',
        }),
      ),
      note(T.reserveHint, 'tp-note'),
    );
  }
  const n = v.next;
  if (!n) return [...out, note(T.highest, 'tp-note')];
  // the accent colour would hide that the button is shut
  const buy = btn(n.button, () => act.buy(), n.enabled ? 'accent' : '');
  buy.disabled = !n.enabled;
  // with no council the header already offers the first level: its price is all that is left to say
  if (v.on !== null) out.push(sectionHeader(T.next, n.name), note(n.does, 'tp-note'));
  else out.push(sectionHeader(n.name), note(n.does, 'tp-note'));
  out.push(
    el(
      'div',
      { class: 'tp-line' },
      el('span', { text: T.price }),
      el('b', {}, ...withIcons(n.price)),
    ),
    el('div', { class: 'tp-note' }, buy),
  );
  if (n.reason)
    out.push(
      el('div', { class: 'tp-note' }, el('span', { class: 'amber' }, ...withIcons(n.reason))),
    );
  return out;
}
