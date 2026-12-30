import creditsJson from '../data/credits.json';
import pagellaLicence from './fonts/Pagella-LICENSE.txt?url&no-inline';
import ptSansLicence from './fonts/PT-Sans-LICENSE.txt?url&no-inline';

/** A licence a credited asset is used under; `required` means the licence asks for the credit. */
export interface CreditLicence {
  name: string;
  url: string;
  required: boolean;
}

/**
 * One third-party asset the game uses: what it is (`kind`), for a model the game vehicles it
 * became (ids in `locomotives.json` / `wagons.json`), its title and author as the source gives
 * them, the page it came from, and its licence (a key of `licences`).
 */
export interface Credit {
  kind: string;
  vehicles?: string[];
  title: string;
  author: string;
  url: string;
  licence: string;
}

export interface CreditsData {
  licences: Record<string, CreditLicence>;
  credits: Credit[];
}

export interface AuthorGroup {
  author: string;
  credits: Credit[];
}

export const CREDITS: CreditsData = creditsJson;

/**
 * Licence texts that ship with the game, by the title of the credit they belong to. The fonts'
 * licences ask that their text travels with the font files, and the files carry no licence of
 * their own, so the build copies these beside them and the credit links its licence here rather
 * than to the licence's web page. Every `Fonts` credit needs an entry (`credits.test.ts`).
 */
export const LICENCE_FILES: Record<string, string> = {
  'PT Sans': ptSansLicence,
  'TeX Gyre Pagella (subset)': pagellaLicence,
};

/** The kind every entry of which must ship its licence text (`LICENCE_FILES`). */
export const FONT_KIND = 'Fonts';

/** Where a credit's licence is read: the shipped text when there is one, else the licence's page. */
export function licenceLink(data: CreditsData, c: Credit): string {
  return LICENCE_FILES[c.title] ?? licenceOf(data, c).url;
}

/** The kind every entry of which must name its game vehicles. */
const MODEL_KIND = '3D model';

/** The licence of a credit; an unknown key counts as one that asks for the credit. */
export function licenceOf(data: CreditsData, c: Credit): CreditLicence {
  return data.licences[c.licence] ?? { name: c.licence, url: '', required: true };
}

/** The credits whose licence asks for them, in the file's order. */
export function requiredCredits(data: CreditsData): Credit[] {
  return data.credits.filter((c) => licenceOf(data, c).required);
}

/** The credits as one group per author, sorted by name, each in the given order. */
function byAuthor(credits: Credit[]): AuthorGroup[] {
  const groups = new Map<string, Credit[]>();
  for (const c of credits) {
    const list = groups.get(c.author) ?? [];
    list.push(c);
    groups.set(c.author, list);
  }
  return [...groups]
    .map(([author, credits]) => ({ author, credits }))
    .sort((a, b) => a.author.localeCompare(b.author, 'en', { sensitivity: 'base' }));
}

/** The other credits, one group per kind in the file's order, each kind by author. */
export function thanksByKind(data: CreditsData): { kind: string; authors: AuthorGroup[] }[] {
  const kinds = new Map<string, Credit[]>();
  for (const c of data.credits) {
    if (licenceOf(data, c).required) continue;
    const list = kinds.get(c.kind) ?? [];
    list.push(c);
    kinds.set(c.kind, list);
  }
  return [...kinds].map(([kind, credits]) => ({ kind, authors: byAuthor(credits) }));
}

/** The game names of a credit's vehicles that the game has, in the credit's order. */
export function vehicleNames(c: Credit, nameOf: (id: string) => string | undefined): string[] {
  return (c.vehicles ?? []).map(nameOf).filter((n): n is string => !!n);
}

/** What a credit's file says is wrong with it, one line each; empty when it is sound. */
export function creditProblems(data: CreditsData): string[] {
  const out: string[] = [];
  for (const [key, l] of Object.entries(data.licences))
    if (!l.name || !/^https:\/\//.test(l.url))
      out.push(`licence ${key}: needs a name and an https url`);
  data.credits.forEach((c, i) => {
    const at = `credit ${i} (${c.title || '?'})`;
    if (!data.licences[c.licence]) out.push(`${at}: unknown licence "${c.licence}"`);
    if (!c.title || !c.author || !c.kind) out.push(`${at}: needs a kind, a title and an author`);
    if (!/^https:\/\//.test(c.url)) out.push(`${at}: needs an https url`);
    if (c.kind === MODEL_KIND && !c.vehicles?.length) out.push(`${at}: names no game vehicle`);
  });
  return out;
}
