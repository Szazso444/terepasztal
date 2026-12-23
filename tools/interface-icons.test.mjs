import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { MIRRORED, SHEETS, cutCell, mirror, place, run } from './interface-icons.mjs';

/** A `w` x `h` image, clear but for a solid square with a clear hole in it. */
function ring(w, h, [x0, y0, x1, y1], [hx0, hy0, hx1, hy1]) {
  const png = new PNG({ width: w, height: h });
  png.data.fill(0);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (x < hx0 || x >= hx1 || y < hy0 || y >= hy1)
        png.data.set([200, 150, 60, 253], (y * w + x) * 4);
  return png;
}
const alpha = (png, x, y) => png.data[(y * png.width + x) * 4 + 3];

describe('the signs atlas', () => {
  const atlas = JSON.parse(readFileSync('public/assets/signs.json', 'utf8'));
  const names = [...SHEETS.flatMap((s) => s.icons), ...Object.keys(MIRRORED)];

  it('is what the sheets build: run `node tools/interface-icons.mjs` after a change', () => {
    expect(run({ check: true }).same).toBe(true);
  });

  it('holds each icon once, a mirrored one beside the one it mirrors', () => {
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(atlas.frames).sort()).toEqual(names.map((n) => `signs/${n}`).sort());
    for (const of of Object.values(MIRRORED)) expect(names).toContain(of);
  });

  it('has an icon for all the interface and the far map ask for', () => {
    const asked = readFileSync('src/ui/paintedIcon.ts', 'utf8').match(/^ {2}\| '\w+'/gm);
    const ids = asked.map((line) => line.match(/'(\w+)'/)[1]);
    expect(ids.length).toBeGreaterThan(20);
    const locos = JSON.parse(readFileSync('src/data/locomotives.json', 'utf8'));
    const engines = locos.map((l) => (l.gauge === 'maglev' ? 'maglev' : l.type));
    const map = ['depot', 'warehouse', 'station', 'town', 'landmark'];
    const missing = [...new Set([...ids, ...engines, ...map])].filter((id) => !names.includes(id));
    expect(missing).toEqual([]);
  });
});

describe('cutting a cell', () => {
  it('keeps every part of the icon and leaves its hole clear', () => {
    const cell = ring(60, 60, [10, 10, 40, 40], [20, 20, 30, 30]);
    cell.data.set([10, 10, 10, 253], (50 * 60 + 50) * 4);
    const cut = cutCell(cell);
    expect([cut.width, cut.height]).toEqual([41, 41]);
    expect(alpha(cut, 5, 5)).toBe(255);
    expect(alpha(cut, 15, 15)).toBe(0);
    expect(alpha(cut, 40, 40)).toBeGreaterThan(0);
  });

  it('sets the icon down in the middle of its frame, clear of the edge', () => {
    const frame = place(ring(80, 40, [0, 0, 80, 40], [0, 0, 0, 0]), 32);
    for (let i = 0; i < 32; i++)
      for (const [x, y] of [
        [i, 0],
        [0, i],
        [31, i],
        [i, 31],
      ])
        expect(alpha(frame, x, y)).toBe(0);
    expect(alpha(frame, 16, 16)).toBeGreaterThan(250);
    expect(alpha(frame, 16, 4)).toBe(0);
  });

  it('mirrors left to right, and twice is the same picture', () => {
    const png = ring(20, 10, [1, 1, 8, 9], [0, 0, 0, 0]);
    const other = mirror(png);
    expect(alpha(other, 18, 5)).toBe(253);
    expect(alpha(other, 2, 5)).toBe(0);
    expect(Buffer.compare(mirror(other).data, png.data)).toBe(0);
  });
});
