/**
 * `Math.hypot(x, y)`, bit for bit as V8 works it out (scaled by the larger side, the two squares
 * added), for the paths that run every tick and frame: the built-in allocates on
 * every call, this is inlined and allocates nothing.
 */
export function hypot2(x: number, y: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const max = a > b ? a : b;
  // the sides with no quotient: an infinity wins over a NaN, and nothing has no length
  if (a === Infinity || b === Infinity) return Infinity;
  if (a !== a || b !== b) return NaN;
  if (max === 0) return 0;
  const p = a / max;
  const q = b / max;
  // the compensation of the first term is exactly zero, so two terms are a plain sum
  return Math.sqrt(p * p + q * q) * max;
}
