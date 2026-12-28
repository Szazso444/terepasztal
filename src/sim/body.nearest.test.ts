// `Polyline.nearest` keeps its running numbers in a typed array so that nothing is boxed. This holds
// it to the plain loop it replaced, bit for bit, on seeded polylines and on the odd numbers.
import { describe, it, expect } from 'vitest';
import { Rng } from '../engine/rng';
import { Polyline } from './body';

type P = { x: number; y: number };

/** the loop as it was, over the same points and arc lengths */
function plain(pl: Polyline, P: P, guess: number, window: number) {
  const { pts, cum } = pl;
  const seg = (arc: number) => {
    let lo = 1;
    let hi = cum.length - 1;
    if (hi < 1 || arc <= cum[0]) return 1;
    if (arc >= cum[hi]) return hi;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < arc) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  if (pts.length === 1) return [pts[0].x, pts[0].y, 0];
  const i0 = Math.max(1, seg(guess - window));
  const i1 = Math.min(pts.length - 1, seg(guess + window));
  let best = [pts[i0 - 1].x, pts[i0 - 1].y, cum[i0 - 1]];
  let bd = Infinity;
  for (let i = i0; i <= i1; i++) {
    const a = pts[i - 1];
    const dx = pts[i].x - a.x;
    const dy = pts[i].y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-12 ? ((P.x - a.x) * dx + (P.y - a.y) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const qx = a.x + dx * t;
    const qy = a.y + dy * t;
    const d = (qx - P.x) ** 2 + (qy - P.y) ** 2;
    if (d < bd) {
      bd = d;
      best = [qx, qy, cum[i - 1] + Math.sqrt(l2) * t];
    }
  }
  return best;
}

describe('Polyline.nearest', () => {
  it('gives the very bits of the plain search, -0 and NaN included', () => {
    const rng = new Rng(23);
    const odd = [0, -0, 1, -1, 0.5, NaN, Infinity, -Infinity, 1e-7];
    const num = () =>
      rng.next() < 0.15 ? odd[Math.floor(rng.next() * odd.length)] : (rng.next() - 0.5) * 6;
    // whole steps and repeated points, so that ties and chords of no length turn up
    const step = () => (rng.next() < 0.3 ? 0 : Math.round((rng.next() - 0.5) * 4) / 2);
    const off: unknown[] = [];
    for (let run = 0; run < 4000; run++) {
      const pts: P[] = [{ x: num(), y: num() }];
      const n = Math.floor(rng.next() * 12);
      for (let i = 0; i < n; i++)
        pts.push({ x: pts[i].x + step(), y: rng.next() < 0.05 ? num() : pts[i].y + step() });
      const pl = new Polyline(pts);
      for (let k = 0; k < 10; k++) {
        const P = { x: num(), y: num() };
        const guess = num() * 2;
        const window = rng.next() < 0.5 ? 1.5 : num();
        const out = { x: 0, y: 0 };
        const arc = pl.nearestInto(P, guess, window, out);
        const got = [out.x, out.y, arc];
        const want = plain(pl, P, guess, window);
        if (!got.every((v, i) => Object.is(v, want[i]))) off.push({ pts, P, guess, window, got });
      }
    }
    expect(off.slice(0, 3)).toEqual([]);
  });
});
