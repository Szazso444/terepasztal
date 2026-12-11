import { el } from './dom';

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
    if (text !== this.shown) this.root.textContent = text;
    if (bad !== this.bad || this.shown === null) this.root.classList.toggle('bad', bad);
    this.shown = text;
    this.bad = bad;
    this.root.style.left = `${Math.round(x)}px`;
    this.root.style.top = `${Math.round(y)}px`;
  }
}
