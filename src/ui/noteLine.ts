import { el } from './dom';
import type { TrainNote } from './trainNote';

/** The note as a line: its words, and under them a thin bar of how full the wagons are. */
export function noteLine(n: TrainNote, cls: string): HTMLElement {
  const line = el('div', { class: `${cls} ${n.tone}` }, el('span', { text: n.text }));
  if (n.fill !== null)
    line.append(
      el('span', { class: 'note-bar' }, el('i', { style: `width:${Math.round(n.fill * 100)}%` })),
    );
  return line;
}
