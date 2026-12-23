import { daySeconds } from '../sim/rules';
import { STR } from '../strings';

/** A whole number with its thousands apart, as this language writes it. */
function grouped(v: number) {
  return Math.round(v).toLocaleString('en-US').replace(/,/g, STR.format.thousandsMark);
}
/**
 * Money, whole numbers and spans of game time as the panels print them. DOM-free, so Node tests
 * can import it.
 */
export function fmtMoney(v: number) {
  const r = Math.round(v) || 0;
  // a debt reads `-$123,456`: the sign leads the whole amount, not the number inside it
  return r < 0 ? `-${STR.format.money(grouped(-r))}` : STR.format.money(grouped(r));
}
export function fmtInt(v: number) {
  return grouped(v);
}
/** A number with its decimal mark, as this language writes it. */
export function fmtDecimal(v: number, digits?: number) {
  return (digits === undefined ? String(v) : v.toFixed(digits)).replace(
    '.',
    STR.format.decimalMark,
  );
}
/**
 * A span of game days said roughly: "about 11 days", under a day "about 6 hours". The one way a
 * contract's time is told, in the goal line, the Contracts screen, the outliner and a station.
 */
export function fmtDaysAbout(days: number): string {
  const d = Math.max(0, days);
  const whole = Math.round(d);
  if (whole >= 1) return STR.format.daysAbout(whole);
  const hours = Math.round(d * 24);
  return hours >= 1 ? STR.format.hoursAbout(hours) : STR.format.underHour;
}
/** The same for game seconds. */
export function fmtSpanAbout(sec: number): string {
  return fmtDaysAbout(sec / daySeconds());
}
/** Game seconds as days, or under a day as hours and minutes. */
export function fmtDuration(sec: number) {
  const days = sec / daySeconds();
  if (days >= 1) return STR.format.days(fmtDecimal(days, 1));
  const h = Math.floor(days * 24);
  const m = Math.floor(((days * 24) % 1) * 60);
  return STR.format.hoursMinutes(h, String(m).padStart(2, '0'));
}
