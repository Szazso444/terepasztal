/**
 * Resource amounts that travel inside plain strings. A toast, the goal line, the status line and
 * the note at the cursor are all one string, so an amount that should show its icon is written in
 * the string as a token: a private-use character, `id:amount:flag`, and a closing one. The sinks
 * that draw it (`withIcons` in resIcon.ts) cut the string at the tokens and build each chip from
 * DOM calls and `textContent`: a token never becomes markup, whatever the text around it holds, and
 * a string that holds no token is left as it is. `stripRich` reads a string back as plain words for
 * what cannot draw an icon (a title attribute, a test).
 *
 * DOM-free, so Node tests run it.
 */
import type { Cost } from '../data/content';
import { cargoWord } from '../sim/cargo';
import {
  CHIP_CLOSE,
  CHIP_OPEN,
  chipToken,
  LINK_CLOSE,
  LINK_OPEN,
  type LinkKind,
} from '../sim/chipToken';
import { STR } from '../strings';
import { fmtInt } from './numberFormat';
import { RESOURCE_GROUPS } from './resourceOrder';

/** Private-use characters no text of the game contains: they mark where a chip stands. */
export { CHIP_OPEN, CHIP_CLOSE, chipToken };

/** One resource amount: its id (which names the icon), the amount as printed, and whether it is short. */
export interface ResChip {
  id: string;
  /** the number as it is printed; empty for the icon alone */
  amount: string;
  /** the player does not have this much: drawn in the game's red */
  short: boolean;
}

/** A name that leads somewhere (`linkToken`). */
export interface RichLink {
  link: LinkKind;
  /** the thing it names */
  to: string;
  name: string;
}

export type RichPart = string | ResChip | RichLink;

const LINKS = new RegExp(`${LINK_OPEN}([a-zA-Z]+):([^:]*):([^${LINK_CLOSE}]*)${LINK_CLOSE}`, 'g');

/** A piece between chips, cut at its links. */
function cutLinks(text: string): (string | RichLink)[] {
  if (!text.includes(LINK_OPEN)) return [text];
  const out: (string | RichLink)[] = [];
  let at = 0;
  for (const m of text.matchAll(LINKS)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ link: m[1] as LinkKind, to: m[2], name: m[3] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** A text cut into its plain pieces, chips and links, in order; a half-written token stays plain. */
export function splitRich(text: string): RichPart[] {
  return cutChips(text).flatMap<RichPart>((p) => (typeof p === 'string' ? cutLinks(p) : [p]));
}

function cutChips(text: string): (string | ResChip)[] {
  const out: (string | ResChip)[] = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf(CHIP_OPEN, at);
    const close = open < 0 ? -1 : text.indexOf(CHIP_CLOSE, open);
    if (open < 0 || close < 0) break;
    const body = text.slice(open + 1, close).split(':');
    if (body.length !== 3 || !body[0] || body[2].includes(CHIP_OPEN)) {
      // not a token of ours: keep the characters up to the open mark as text and go on after it
      out.push(text.slice(at, open + 1));
      at = open + 1;
      continue;
    }
    if (open > at) out.push(text.slice(at, open));
    out.push({ id: body[0], amount: body[1], short: body[2] === 's' });
    at = close + 1;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Whether a text carries a chip. */
export const hasChips = (text: string) => text.includes(CHIP_OPEN) || text.includes(LINK_OPEN);

/** A chip as words: "30 wood". Money is its amount alone, as `fmtMoney` prints it. */
export function chipWords(c: ResChip): string {
  if (c.id === 'money') return STR.format.money(c.amount);
  return c.amount ? `${c.amount} ${cargoWord(c.id)}` : cargoWord(c.id);
}

/** A text as plain words: each chip as its amount and the name of its resource. */
export function stripRich(text: string): string {
  return hasChips(text)
    ? splitRich(text)
        .map((p) => (typeof p === 'string' ? p : 'link' in p ? p.name : chipWords(p)))
        .join('')
    : text;
}

// ---------------------------------------------------------------- a cost as chips

/** One line of a cost: a resource and how much of it. */
export interface CostPart {
  id: string;
  amount: number;
  /** the player holds less than this much */
  short: boolean;
}

/** Money first, then the groups of the resource bar in their order, anything else after. */
const ORDER = new Map(RESOURCE_GROUPS.flat().map((id, i) => [id, i]));
const rank = (id: string) => ORDER.get(id) ?? ORDER.size;

/**
 * What a cost lists, in one order wherever it is shown, with each amount rounded up as the price
 * is paid (`scaleCost`). `have` says how much the player holds of each; a resource is short when it
 * holds less than the amount, and with no `have` nothing is.
 */
export function costParts(
  cost: Cost,
  opts: { mul?: number; have?: (id: string) => number } = {},
): CostPart[] {
  const { mul = 1, have } = opts;
  return (
    Object.entries(cost)
      // rounded up as `scaleCost` rounds a price, so the amount shown is the amount paid
      .map(([id, v]) => ({ id, amount: Math.ceil(v * mul - Math.abs(v * mul) * 1e-12) }))
      .filter((p) => p.amount > 0)
      .sort((a, b) => rank(a.id) - rank(b.id))
      .map((p) => ({ ...p, short: !!have && have(p.id) < p.amount }))
  );
}

/** The amount as it is printed: money with its thousands apart, a good as a plain count. */
export const amountText = (id: string, n: number) => (id === 'money' ? fmtInt(n) : String(n));

/** A cost as chips in one string, or the word for free; each short resource red. */
export function costRich(
  cost: Cost,
  opts: { mul?: number; have?: (id: string) => number } = {},
): string {
  const parts = costParts(cost, opts);
  if (!parts.length) return STR.build.free;
  return parts
    .map((p) => chipToken({ id: p.id, amount: amountText(p.id, p.amount), short: p.short }))
    .join(', ');
}

/** Every resource of a cost as a red chip: what a store lacks, as the reason for a refusal names it. */
export function missingRich(missing: Cost): string {
  return costRich(missing, { have: () => -1 });
}

/** Goods named in a sentence, each its icon and its name: "[wheat] wheat, [wood] wood". */
export function namesRich(ids: readonly string[]): string {
  return ids.map((id) => chipToken({ id, amount: '', short: false })).join(', ');
}

/** An amount of money as a chip: its icon after the number, as every other cost reads. */
export function moneyRich(n: number, short = false): string {
  return chipToken({ id: 'money', amount: amountText('money', n), short });
}

/**
 * A refusal as the player reads it: when a store was short of goods, the reason names them in
 * words (`PlacementCheck.missing`), and here each of them is a red chip in their place.
 */
export function placementReason(check: { reason?: string; missing?: Cost }): string | undefined {
  const { reason, missing } = check;
  if (!reason || !missing) return reason;
  const what = Object.entries(missing)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${v} ${cargoWord(k)}`)
    .join(', ');
  return what && reason.includes(what) ? reason.replace(what, () => missingRich(missing)) : reason;
}
