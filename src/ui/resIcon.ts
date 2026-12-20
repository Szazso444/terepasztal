/**
 * The one place the UI draws a resource's icon, and an amount with its icon (a chip). Every panel
 * that names a cargo, power or funds goes through here, so the picture, its size classes and the
 * name on hover are the same everywhere.
 *
 * A chip is built from DOM calls and `textContent` only. Strings that carry chips (resTokens.ts)
 * are cut at their tokens by `withIcons`; text between them is never parsed as markup.
 */
import type { AtlasRegistry } from '../engine/atlas';
import type { Cost } from '../data/content';
import { cargoName, cargoWord } from '../sim/cargo';
import { STR } from '../strings';
import { withAgeIcons } from './ageIcon';
import { el } from './dom';
import { amountText, costParts, splitRich, type ResChip } from './resTokens';
import { spriteImg } from './spritePreview';

/** The atlas the strings' chips draw from: set once, where the UI is built. */
let bound: AtlasRegistry | null = null;
export function bindResAtlas(atlas: AtlasRegistry) {
  bound = atlas;
}

/** What a resource is called on hover: funds and power too, a cargo by its own name. */
export function resName(id: string): string {
  if (id === 'money') return STR.res.funds;
  if (id === 'population') return STR.res.population;
  return cargoName(id);
}

/** The frame of a resource's icon. */
export const resFrame = (id: string) => `icons/${id}`;

/**
 * A resource's icon, named on hover. `cls` adds to the icon's own classes; the default size is the
 * bar's small icon. An id the atlas has no icon for gives an empty span of the same classes.
 */
export function resIcon(atlas: AtlasRegistry, id: string, cls = 'res-icon'): HTMLElement {
  const i = spriteImg(atlas, resFrame(id), 1, `sprite-preview ${cls}`);
  i.title = resName(id);
  return i;
}

/**
 * An amount and its icon, "30 [wood]": red when short. Without the atlas, or an icon for the id,
 * the words stand in ("30 wood"), so a chip is never an amount with nothing to say what it counts.
 * A chip with no amount is a name in a sentence: its icon, then the word.
 */
export function chipEl(c: ResChip, atlas: AtlasRegistry | null = bound): HTMLElement {
  const out = el('span', { class: c.short ? 'chip short' : 'chip' });
  out.title = resName(c.id);
  const icon = atlas?.has(resFrame(c.id)) ? resIcon(atlas, c.id, 'res-icon chip-i') : null;
  if (c.amount) {
    // "30 [icon]"; with no icon, "30 wood"
    out.append(el('span', { class: 'chip-n', text: c.amount }));
    out.append(icon ?? el('span', { class: 'chip-w', text: ` ${cargoWord(c.id)}` }));
  } else {
    // a name in a sentence: "[icon] wheat"
    if (icon) out.append(icon);
    out.append(el('span', { class: 'chip-w', text: cargoWord(c.id) }));
  }
  return out;
}

/** The chips of a cost, in the one order costs are listed in, each red that the player is short of. */
export function costChips(
  atlas: AtlasRegistry | null,
  cost: Cost,
  opts: { mul?: number; have?: (id: string) => number } = {},
): HTMLElement[] {
  return costParts(cost, opts).map((p) =>
    chipEl({ id: p.id, amount: amountText(p.id, p.amount), short: p.short }, atlas),
  );
}

/**
 * A text as nodes: its chips drawn, the ages it names given their icons, everything else as plain
 * text. A text with no token comes out as `withAgeIcons` makes it.
 */
export function withIcons(text: string): (Node | string)[] {
  return splitRich(text).flatMap((p) => (typeof p === 'string' ? withAgeIcons(p) : [chipEl(p)]));
}

/** Put a text, chips and all, in an element, leaving it alone when it already shows that text. */
export function setRich(node: HTMLElement, text: string) {
  if (node.dataset.rich === text) return;
  node.dataset.rich = text;
  node.replaceChildren(...withIcons(text));
}
