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
