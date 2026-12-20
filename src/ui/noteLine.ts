import { el } from './dom';
import { setRich } from './resIcon';
import type { TrainNote } from './trainNote';

/** The note as a line: its words, and under them a thin bar of how full the wagons are. */
export function noteLine(n: TrainNote, cls: string): HTMLElement {
  const words = el('span');
  setRich(words, n.text);
  const line = el('div', { class: `${cls} ${n.tone}` }, words);
  if (n.fill !== null)
    line.append(
      el('span', { class: 'note-bar' }, el('i', { style: `width:${Math.round(n.fill * 100)}%` })),
    );
  return line;
}
