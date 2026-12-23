import { describe, expect, it } from 'vitest';
import { UP_TILE_PX } from '../sim/body';
import { bendPoint, heightOf, type Bend } from './bodyPitch';

/** The headings rails climb along: the tile axes. */
const AXES = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const body = (cos: number, sin: number, grade: number): Bend => ({
  length: 2,
  width: 0.5,
  height: 0.6,
  cos,
  sin,
  grade,
  turn: 0,
});
/** The screen picture of the point `f` along, `w` across and `h` up a body. */
function picture(b: Bend, f: number, w: number, h: number) {
  const x = f * b.cos - w * b.sin,
    y = f * b.sin + w * b.cos;
  return [32 * (x - y), 16 * (x + y) - UP_TILE_PX * h];
}
/** The same point once the body has pitched: forward gains the grade, up leans back by it. */
const pitched = (b: Bend, f: number, w: number, h: number) =>
  picture(b, f - b.grade * h, w, h + b.grade * f);

/** Points a camera sees on the box: on the roof, the near side and the near end. */
function seen(b: Bend) {
  const points: [number, number, number][] = [];
  const end = (Math.sign(b.cos + b.sin) * b.length) / 2,
    side = (Math.sign(b.cos - b.sin) * b.width) / 2;
  for (const k of [-0.45, -0.1, 0.3, 0.45])
    for (const m of [-0.45, 0, 0.2, 0.45]) {
      points.push([k * b.length, m * b.width, b.height]);
      points.push([k * b.length, side, (m + 0.5) * b.height]);
      points.push([end, k * b.width, (m + 0.5) * b.height]);
    }
  return points;
}

describe('a body on a grade', () => {
  it('is left alone on level rail', () => {
    const out = [0, 0];
    for (const [cos, sin] of AXES)
      for (const p of [-40, 3, 55]) {
        bendPoint(p, p / 3, body(cos, sin, 0), out);
        expect(out[0]).toBeCloseTo(p, 9);
        expect(out[1]).toBeCloseTo(p / 3, 9);
      }
  });

  it('moves every point it shows as the turned body moves it', () => {
    const out = [0, 0];
    for (const [cos, sin] of AXES)
      for (const grade of [-0.25, -0.1, 0.1, 0.25]) {
        const b = body(cos, sin, grade);
        for (const [f, w, h] of seen(b)) {
          const [px, py] = picture(b, f, w, h);
          bendPoint(px, py, b, out);
          const [x, y] = pitched(b, f, w, h);
          expect(out[0], `${cos},${sin} ${grade}: ${f},${w},${h}`).toBeCloseTo(x, 6);
          expect(out[1], `${cos},${sin} ${grade}: ${f},${w},${h}`).toBeCloseTo(y, 6);
        }
      }
  });

  it('keeps its width level: the two sides of its roof rise alike', () => {
    const a = [0, 0],
      c = [0, 0];
    for (const [cos, sin] of AXES) {
      const b = body(cos, sin, 0.25),
        left = picture(b, 0.4, -0.2, b.height),
        right = picture(b, 0.4, 0.2, b.height);
      bendPoint(left[0], left[1], b, a);
      bendPoint(right[0], right[1], b, c);
      expect(c[0] - a[0]).toBeCloseTo(right[0] - left[0], 6);
      expect(c[1] - a[1]).toBeCloseTo(right[1] - left[1], 6);
    }
  });

  it('has no step anywhere, so the picture never tears, at any heading', () => {
    const p = [0, 0],
      q = [0, 0];
    // one check at the end: an expect for each of these points took half a minute
    let widest = 0;
    for (let deg = 0; deg < 360; deg += 7.5) {
      const a = (deg * Math.PI) / 180,
        b = body(Math.cos(a), Math.sin(a), 0.25);
      for (let y = -60; y <= 30; y += 3)
        for (let x = -70; x <= 70; x += 3) {
          bendPoint(x, y, b, p);
          for (const [dx, dy] of [
            [0.1, 0],
            [0, 0.1],
          ]) {
            bendPoint(x + dx, y + dy, b, q);
            widest = Math.max(widest, Math.hypot(q[0] - p[0], q[1] - p[1]));
          }
        }
    }
    expect(widest).toBeGreaterThan(0);
    expect(widest).toBeLessThan(0.45);
  });

  it('reads its height off a level picture', () => {
    for (const [cos, sin] of AXES) {
      const b = body(cos, sin, 0);
      let top = 0;
      for (const f of [-1, 1])
        for (const w of [-0.25, 0.25]) top = Math.min(top, picture(b, f, w, b.height)[1]);
      expect(heightOf(-top, b.length, b.width, cos, sin)).toBeCloseTo(b.height, 6);
    }
  });
});
