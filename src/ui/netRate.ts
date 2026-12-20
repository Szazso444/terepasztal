/**
 * The number beside a stock on the resource bar: how much of it the game gains or loses in a day.
 *
 * What it means: units made at the shown store and delivered to it by train, less units used there
 * (works, houses, crews, train fuel and water, track repair) and taken away by train, per game
 * day, averaged over the last seven game days, or over the days there have been in a younger game.
 * What went into construction (a price paid, a site's deliveries, less what a demolition or a dig
 * gave back) is not in it: a single build must not read as a drain. It shows only from the first
 * full game day (`MIN_DAYS`), because before that it would be a guess.
 *
 * DOM-free, so Node tests read it.
 */
import type { WindowFlow } from '../sim/stores';
import { fmtDecimal, fmtInt } from './numberFormat';

/** The least days of record a rate is shown for. */
export const MIN_DAYS = 1;
/** A net this near zero reads as even. */
export const EVEN_BELOW = 0.05;
/** From here a rate prints as a whole number; below it with one decimal. */
export const WHOLE_FROM = 9.95;

/** Units a game day, over the days the window covers; null before it covers `MIN_DAYS`. */
export function perDay(units: number, flow: Pick<WindowFlow, 'days'>): number | null {
  return flow.days >= MIN_DAYS ? units / flow.days : null;
}

/** The net a game day, building left out; null while the record is too short. */
export function netPerDay(f: WindowFlow | undefined): number | null {
  if (!f) return null;
  return perDay(f.produced + f.trainsIn - f.consumed - f.trainsOut, f);
}

/** green (a gain), red (a loss), even, or nothing to say yet */
export type NetTone = 'good' | 'bad' | 'even' | 'unknown';

export function netTone(net: number | null): NetTone {
  if (net === null || !Number.isFinite(net)) return 'unknown';
  if (net > EVEN_BELOW) return 'good';
  if (net < -EVEN_BELOW) return 'bad';
  return 'even';
}

/** The minus sign the game prints, which is not the hyphen. */
export const MINUS = '\u2212';

/** A signed rate: "+12", "−5", "+0.4"; "0" when even; '' while unknown. */
export function netText(net: number | null): string {
  const tone = netTone(net);
  if (tone === 'unknown') return '';
  if (tone === 'even') return '0';
  const abs = Math.abs(net as number);
  const body = rateText(abs);
  // a rate that rounds to 0 would print as "+0": it is read as even
  if (body === '0') return '0';
  return `${(net as number) > 0 ? '+' : MINUS}${body}`;
}

/**
 * The net as the resource bar prints it beside a stock: like `netText`, but nothing at all for an
 * even net (a grey "0" after every idle stock reads as ten numbers). The tooltip keeps its "0" row.
 */
export function barNetText(net: number | null): string {
  const t = netText(net);
  return t === '0' ? '' : t;
}

/**
 * A row of the breakdown under a net, signed by which way it moves the stock: "+12" in, "−5" out.
 * The rows then add up by eye to the net above them. A rate that rounds to 0 stays "0".
 */
export function flowText(units: number, dir: 'in' | 'out'): string {
  const body = rateText(units);
  if (body === '0') return '0';
  return `${dir === 'in' ? '+' : MINUS}${body}`;
}

/** The unsigned rate a tooltip row prints: "12", "0.4". */
export function rateText(units: number): string {
  const abs = Math.abs(units);
  if (abs >= WHOLE_FROM) return fmtInt(abs);
  const tenths = Math.round(abs * 10);
  // a whole number prints whole: "+5", not "+5.0"
  return tenths % 10 === 0 ? fmtInt(tenths / 10) : fmtDecimal(tenths / 10, 1);
}
