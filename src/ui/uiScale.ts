/**
 * How large the interface is drawn. The panels are laid out for a window of about 1640 x 900; on a
 * larger one everything in `#ui-root` grows by one factor (CSS `zoom`, `--ui-scale`), so the text
 * stays readable and the layout keeps the same room. A smaller window keeps the size of 1 and the
 * panels' own rules for little room.
 *
 * Inside the zoomed root a `style.left` counts in the interface's own pixels, while the pointer,
 * `getBoundingClientRect` and `window.innerWidth` count in the window's: `toUi` turns one into the
 * other. `offsetWidth` and `clientWidth` already count in the interface's.
 */

import type { Point } from './tooltipStack';

/** The window the panels are laid out for. */
const ROOMY = { w: 1640, h: 900 };
/** Past this the interface grows slower than the window: a large screen shows more map as well. */
const FULL_TO = 1.15;
const PAST = 0.6;
const STEP = 0.05;

/** The factor for a window: 1 up to the roomy size, then in steps of 0.05. */
export function scaleFor(w: number, h: number): number {
  const room = Math.min(w / ROOMY.w, h / ROOMY.h);
  const want = room <= FULL_TO ? room : FULL_TO + (room - FULL_TO) * PAST;
  // the small amount keeps a value that lands on a step (1.15 / 0.05) from falling under it
  return Math.max(1, Math.round(Math.floor(want / STEP + 1e-6) * STEP * 100) / 100);
}

let scale = 1;

/** A length of the window in the interface's own pixels. */
export const toUi = (px: number): number => px / scale;

/** A tooltip's anchor in the interface's own pixels, with the bar's edge it has to stay over. */
export const pointToUi = (p: Point, by = scale): Point => ({
  ...p,
  x: p.x / by,
  y: p.y / by,
  ...(p.above === undefined ? {} : { above: p.above / by }),
});

/** The window's size in the interface's own pixels. */
export const uiWindow = () => ({ w: toUi(window.innerWidth), h: toUi(window.innerHeight) });

/** Size the interface to the window, now and whenever the window changes. */
export function followWindow() {
  const fit = () => {
    scale = scaleFor(window.innerWidth, window.innerHeight);
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  };
  fit();
  window.addEventListener('resize', fit);
}
