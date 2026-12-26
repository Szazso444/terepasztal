/** `needsView.ts` as DOM: a row per need with its bar, then the lines under them. */
import type { AtlasRegistry } from '../engine/atlas';
import { STR } from '../strings';
import { el } from './dom';
import { resMark } from './resIcon';
import type { NeedsView } from './needsView';

export function needsBlock(v: NeedsView, atlas: AtlasRegistry | null): HTMLElement {
  const out = el('div', { class: 'nd' });
  for (const r of v.rows) {
    out.append(
      el(
        'div',
        { class: `nd-row ${r.tone}` },
        el('span', { class: 'nd-name' }, atlas ? resMark(atlas, r.cargo) : null, r.name),
        el('span', { class: 'nd-meter' }, el('i', { style: `width:${Math.min(100, r.percent)}%` })),
        el('b', { text: STR.needs.percent(r.percent) }),
      ),
    );
    if (r.facts) out.append(el('div', { class: 'nd-sub', text: r.facts }));
    if (r.warn) out.append(el('div', { class: `nd-sub ${r.tone}`, text: r.warn }));
  }
  if (v.warn) out.append(el('div', { class: 'nd-line red', text: v.warn }));
  if (v.power)
    out.append(el('div', { class: `nd-line ${v.power.ok ? '' : 'red'}`, text: v.power.text }));
  if (v.pays) out.append(el('div', { class: 'nd-line', text: v.pays }));
  if (v.next) out.append(el('div', { class: 'nd-line dim', text: v.next }));
  return out;
}
