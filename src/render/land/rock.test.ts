import { describe, expect, it } from 'vitest';
import { emptyMap } from '../../world/mapgen';
import { ROCK_SHEET, RockPainter, type Wall } from './rock';

/** A sheet whose every cell is a lit block with a dark lower half. */
function sheet() {
  const [w, h] = ROCK_SHEET,
    out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x % 128) - 64,
        v = y % 128;
      if (Math.abs(u) > 56 || v < 12) continue;
      out.set(v < 60 ? [210, 200, 184, 255] : [110, 104, 106, 255], (y * w + x) * 4);
    }
  return out;
}
const map = emptyMap(3, 24, 24);
const wall = (over: Partial<Wall> = {}): Wall => ({
  ...{ much: 1, tall: 4, face: 1, under: 0, rise: 60, high: 5 },
  ...over,
});
/** The cover of a picture by its world pixel. */
function paint(left: number, top: number, at: (x: number, y: number) => Wall | null, scale = 1) {
  const rocks = new RockPainter();
  rocks.take(sheet());
  const width = 160 * scale,
    height = 120 * scale;
  rocks.begin(map, { left, top, width, height, scale }, at);
  const out = [0, 0, 0];
  return {
    rocks,
    share: (() => {
      let sum = 0;
      for (let p = 0; p < width * height; p++) sum += rocks.cover(p) / (width * height);
      return sum;
    })(),
    pixel: (X: number, Y: number) => {
      const p = (Y - top) * width + X - left;
      if (!rocks.cover(p)) return 'none';
      rocks.colour(p, 0, out);
      return out.map(Math.round).join();
    },
  };
}

describe('the blocks of a wall', () => {
  it('are the same in two pictures that overlap, so a chunk shows no seam', () => {
    const a = paint(0, 0, () => wall()),
      b = paint(70, 40, () => wall());
    let stone = 0;
    for (let y = 40; y < 120; y++)
      for (let x = 70; x < 160; x++) {
        expect(b.pixel(x, y)).toBe(a.pixel(x, y));
        if (a.pixel(x, y) !== 'none') stone++;
      }
    expect(stone).toBeGreaterThan(80 * 90 * 0.6);
  });

  it('fill a wall and leave ground that is none bare', () => {
    expect(paint(0, 0, () => wall()).share).toBeGreaterThan(0.7);
    expect(paint(0, 0, () => null).share).toBe(0);
    expect(paint(0, 0, () => wall({ much: 0 })).share).toBe(0);
  });

  it('stand no higher over a crest than a low block', () => {
    // rock below the line y = 60, whose crest is there
    const p = paint(0, 0, (_, y) => (y < 60 ? null : wall({ rise: 0 })));
    for (let x = 0; x < 160; x++) for (let y = 0; y < 40; y++) expect(p.pixel(x, y)).toBe('none');
  });

  it('are darker on a wall that looks away from the light', () => {
    const mean = (face: number) => {
      const { rocks } = paint(0, 0, () => wall({ face })),
        c = [0, 0, 0];
      let sum = 0;
      for (let p = 0; p < 160 * 120; p++)
        if (rocks.cover(p)) {
          rocks.colour(p, 0, c);
          sum += c[1];
        }
      return sum;
    };
    expect(mean(-1)).toBeLessThan(mean(1) * 0.9);
  });

  it('need their sheet', () => expect(new RockPainter().ready).toBe(false));
});
