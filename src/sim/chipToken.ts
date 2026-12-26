/**
 * The token a resource amount travels as inside a plain string (the format is explained in
 * `src/ui/resTokens.ts`, which cuts a string at these and draws them). It lives here so the
 * simulation can write a message that names goods, such as a refused undo, without reaching into
 * the UI; the sinks that draw the message turn the token into an icon.
 */
export const CHIP_OPEN = '\uE000';
export const CHIP_CLOSE = '\uE001';

export interface ChipFields {
  id: string;
  /** the number as it is printed; empty for the icon alone */
  amount: string;
  /** the player does not have this much: drawn in the game's red */
  short: boolean;
}

/** The token for a chip. A `:` or a marker character in a part would break it, so parts are cleaned. */
export function chipToken(c: ChipFields): string {
  const clean = (s: string) => s.replace(/[:\uE000\uE001]/g, '');
  return `${CHIP_OPEN}${clean(c.id)}:${clean(c.amount)}:${c.short ? 's' : ''}${CHIP_CLOSE}`;
}

/** What a name in a text can lead to: a kind of station or works, one of them, a train, a model. */
export type LinkKind = 'stationDef' | 'worksDef' | 'station' | 'works' | 'train' | 'vehicle';

export const LINK_OPEN = '\uE002';
export const LINK_CLOSE = '\uE003';

/** A name that is a link: the sinks underline it, open its tooltip and go to it on a click. */
export function linkToken(kind: LinkKind, id: string | number, name: string): string {
  const clean = (s: string) => s.replace(/[\uE000-\uE003]/g, '');
  return `${LINK_OPEN}${kind}:${clean(String(id)).replace(/:/g, '')}:${clean(name)}${LINK_CLOSE}`;
}
