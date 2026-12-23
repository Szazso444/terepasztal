import { el } from './dom';
import { STR } from '../strings';
import { actionButton, note, page, well, type FootSpec } from './kit';
import type { Screen } from './modal';

/**
 * The one entry for the tools that change the rules of the game rather than play it: Game tuning
 * and the Content editor, each a click further. The title and the pause menu both open it.
 */
export class SandboxScreen implements Screen {
  readonly id = 'sandbox';
  readonly title = STR.menu.sandbox;
  readonly frameSize = 'S';
  readonly icon = 'slider';
  readonly formKeys = true;
  readonly root = page();

  constructor(
    private readonly actions: { tuning(): void; content(): void },
    /** the Content editor holds a stored edit */
    private readonly contentModified: () => boolean,
  ) {}

  onOpen() {
    const entry = (icon: 'slider' | 'list', label: string, hint: string, run: () => void) =>
      el(
        'div',
        { class: 'sb-entry' },
        actionButton(label, run, { icon }),
        el('p', { class: 'k-p sb-hint', text: hint }),
      );
    const content = entry('list', STR.menu.content, STR.menu.contentHint, () =>
      this.actions.content(),
    );
    if (this.contentModified())
      content.firstElementChild?.append(el('small', { class: 'ti-mod', text: STR.menu.modified }));
    this.root.replaceChildren(
      well(
        null,
        note(STR.menu.sandboxNote),
        entry('slider', STR.menu.tuning, STR.menu.tuningHint, () => this.actions.tuning()),
        content,
      ),
    );
  }

  frameFooter(): FootSpec {
    return { done: true };
  }
}
