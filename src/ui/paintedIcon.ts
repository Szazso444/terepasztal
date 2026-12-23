import { el } from './dom';
import { boundAtlas } from './resIcon';
import { spriteImg } from './spritePreview';

/**
 * The painted icons of the interface: the menu bar, the build bar and its buttons, the clock, the
 * music and the goal line. `tools/interface-icons.mjs` packs them as `signs/<id>`.
 */
export type PaintedIcon =
  | 'menu'
  | 'save'
  | 'saves'
  | 'gear'
  | 'speaker'
  | 'train'
  | 'coins'
  | 'view'
  | 'bell'
  | 'book'
  | 'undo'
  | 'redo'
  | 'track'
  | 'buildings'
  | 'tools'
  | 'works'
  | 'roads'
  | 'repair'
  | 'demolish'
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'left'
  | 'right'
  | 'done'
  | 'current'
  | 'open';

export const paintedFrame = (id: PaintedIcon) => `signs/${id}`;

/**
 * An icon `size` CSS pixels a side, for a control that carries its own name; `line` draws the one
 * that stands in where the atlas has no picture of it (the file did not load).
 */
export function paintedIcon(id: PaintedIcon, size: number, line: () => Node): Node {
  const atlas = boundAtlas();
  if (!atlas?.has(paintedFrame(id))) return line();
  // four texels to a pixel: the whole picture, for the browser to bring down to the screen's own
  const picture = spriteImg(atlas, paintedFrame(id), 4, 'painted-ic');
  picture.style.width = picture.style.height = `${size}px`;
  return el('span', { class: 'painted-slot', 'aria-hidden': 'true' }, picture);
}
