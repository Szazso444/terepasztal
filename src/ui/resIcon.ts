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
import { amountText, costParts, splitRich, type ResChip, type RichLink } from './resTokens';
import type { LinkKind } from '../sim/chipToken';
import { linkGuide } from './richLinks';
import { spriteImg } from './spritePreview';
import { ttAttach } from './tooltip';
import { tipBuild } from './tooltipRender';

/** The atlas the strings' chips draw from: set once, where the UI is built. */
let bound: AtlasRegistry | null = null;
export function bindResAtlas(atlas: AtlasRegistry) {
  bound = atlas;
}
export const boundAtlas = () => bound;

/** What a resource is called on hover: funds and power too, a cargo by its own name. */
export function resName(id: string): string {
  if (id === 'money') return STR.res.funds;
  if (id === 'population') return STR.res.population;
  return cargoName(id);
}

/** The frame of a resource's icon. */
export const resFrame = (id: string) => `icons/${id}`;

/**
 * Names an icon on hover and to a screen reader. A picture that stands where a word stood has to
 * carry that word; one drawn beside its own word does not, or the word is read twice.
 */
export function nameIcon(i: HTMLElement, name: string) {
  i.title = name;
  if (i.tagName === 'IMG') i.setAttribute('alt', name);
  else {
    // no picture in the atlas: the empty span that holds its place still says what it is
    i.setAttribute('role', 'img');
    i.setAttribute('aria-label', name);
  }
}

/**
 * A resource's icon, named on hover and to a screen reader. `cls` adds to the icon's own classes;
 * the default size is the bar's small icon. An id the atlas has no icon for gives an empty span of
 * the same classes. `beside` says that its name is written next to it.
 */
export function resIcon(
  atlas: AtlasRegistry,
  id: string,
  cls = 'res-icon',
  beside = false,
): HTMLElement {
  const i = spriteImg(atlas, resFrame(id), 1, `sprite-preview ${cls}`);
  if (beside) i.title = resName(id);
  else nameIcon(i, resName(id));
  return i;
}

/** A resource standing for its name in a line: its icon, or the name itself where it has none. */
export function resMark(atlas: AtlasRegistry, id: string, cls = 'res-icon'): HTMLElement | string {
  return atlas.has(resFrame(id)) ? resIcon(atlas, id, cls) : resName(id);
}

/**
 * An amount and its icon, "30 [wood]": red when short. Without the atlas, or an icon for the id,
 * the words stand in ("30 wood"), so a chip is never an amount with nothing to say what it counts.
 * A chip with no amount is a resource named in a sentence: its icon stands for the word.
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
    // a name in a sentence: "[icon]"; with no icon, "wheat"
    out.append(icon ?? el('span', { class: 'chip-w', text: cargoWord(c.id) }));
  }
  return out;
}

/** An element about one resource opens that resource's tooltip, in place of the browser's title. */
export function linkRes(node: HTMLElement, id: string) {
  const guide = linkGuide();
  const atlas = bound;
  if (!guide?.knows(id) || !atlas) return;
  for (const e of [node, ...node.querySelectorAll('[title]')]) e.removeAttribute('title');
  ttAttach(
    node,
    `res:${id}`,
    tipBuild(atlas, () => guide.res(id) ?? []),
  );
}

/** A chip that opens its resource's tooltip, in place of the browser's own title. */
function linked(c: ResChip, atlas: AtlasRegistry | null = bound): HTMLElement {
  const out = chipEl(c, atlas);
  linkRes(out, c.id);
  return out;
}

/** An element about one thing opens that thing's tooltip (`LinkGuide.tip`). */
export function linkThing(node: HTMLElement, kind: LinkKind, to: string) {
  const guide = linkGuide();
  const atlas = bound;
  if (!guide || !atlas) return;
  node.removeAttribute('title');
  ttAttach(
    node,
    `${kind}:${to}`,
    tipBuild(atlas, () => guide.tip(kind, to) ?? []),
  );
}

/** A name that leads somewhere: underlined, with its tooltip, and a click goes to it. */
function linkEl(p: RichLink): HTMLElement {
  const out = el('span', { class: 'rich-link', text: p.name });
  const guide = linkGuide();
  if (!guide || !bound) return out;
  ttAttach(
    out,
    `${p.link}:${p.to}`,
    tipBuild(bound, () => guide.tip(p.link, p.to) ?? []),
  );
  out.addEventListener('click', (e) => {
    if (guide.go(p.link, p.to)) e.stopPropagation();
  });
  return out;
}

/** The chips of a cost, in the one order costs are listed in, each red that the player is short of. */
export function costChips(
  atlas: AtlasRegistry | null,
  cost: Cost,
  opts: { mul?: number; have?: (id: string) => number } = {},
): HTMLElement[] {
  return costParts(cost, opts).map((p) =>
    linked({ id: p.id, amount: amountText(p.id, p.amount), short: p.short }, atlas),
  );
}

/**
 * A text as nodes: its chips drawn, the ages it names given their icons, everything else as plain
 * text. A text with no token comes out as `withAgeIcons` makes it.
 */
export function withIcons(text: string): (Node | string)[] {
  return splitRich(text).flatMap((p) =>
    typeof p === 'string' ? withAgeIcons(p) : ['link' in p ? linkEl(p) : linked(p)],
  );
}

/** Put a text, chips and all, in an element, leaving it alone when it already shows that text. */
export function setRich(node: HTMLElement, text: string) {
  if (node.dataset.rich === text) return;
  node.dataset.rich = text;
  node.replaceChildren(...withIcons(text));
}
