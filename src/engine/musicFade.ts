/**
 * How long an age change takes to hand the music from one set to the next: the track playing fades
 * out while the new set's first track fades in. Between 3 and 5 s is long enough not to be heard
 * as a cut and short enough not to outlast the age-up celebration by much.
 */
export const MUSIC_FADE_MS = 4000;

/** How far through the fade it is, 0 to 1: 0 before it has started (`start` is null). */
export function fadePosition(start: number | null, now: number, ms = MUSIC_FADE_MS): number {
  if (start === null) return 0;
  return Math.min(1, Math.max(0, (now - start) / ms));
}

/**
 * The two gains at a position in the fade, each a share of the music level. An equal-power curve:
 * `out² + in² = 1` all along, so the loudness holds where a linear pair would dip by 3 dB in the
 * middle and a sum of two full tracks would double. `out` is 1 at the start and 0 at the end.
 */
export function crossfadeGains(position: number): { out: number; in: number } {
  const p = Math.min(1, Math.max(0, position)) * (Math.PI / 2);
  return { out: Math.cos(p), in: Math.sin(p) };
}
