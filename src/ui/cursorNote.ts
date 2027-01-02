import { el } from './dom';
import { withIcons } from './resIcon';
import { toUi, uiWindow } from './uiScale';

/** The note's distance from the pointer (style.css), and the same again as room at the edge. */
const GAP = 14;

/** Does a note `width` px wide stand on the pointer's left at `x`, in a view `view` px wide? */
export function noteTurnsLeft(x: number, width: number, view: number): boolean {
  return x + GAP + width > view && x - GAP - width >= 0;
}

/**
 * The note beside the cursor while a line or a route is being laid (the author, 2026-12-08): what
 * it costs, or why it cannot go there, read where the eye already is and not in the bar at the
 * bottom. A DOM element in `#ui-root`, so it keeps its size at every zoom; the pointer passes
 * through it to the map (style.css).
 */
export class CursorNote {
  readonly root = el('div', { id: 'cursor-note' });
  private shown: string | null = null;
  private bad = false;
  /** the note's width, read again only when its text changes */
  private width = 0;
  private left = false;

  constructor() {
    this.root.style.display = 'none';
  }

  /** Show `text` beside the pointer at (x, y), in the canvas's pixels; null hides it. */
  show(text: string | null, bad: boolean, x: number, y: number) {
    if (!text) {
      if (this.shown !== null) this.root.style.display = 'none';
      this.shown = null;
      return;
    }
    if (this.shown === null) this.root.style.display = '';
    if (text !== this.shown) {
      this.root.replaceChildren(...withIcons(text));
      this.width = this.root.offsetWidth;
    }
    if (bad !== this.bad || this.shown === null) this.root.classList.toggle('bad', bad);
    this.shown = text;
    this.bad = bad;
    const left = noteTurnsLeft(toUi(x), this.width, uiWindow().w);
    if (left !== this.left) this.root.classList.toggle('left', left);
    this.left = left;
    this.root.style.left = `${Math.round(toUi(x))}px`;
    this.root.style.top = `${Math.round(toUi(y))}px`;
  }
}
