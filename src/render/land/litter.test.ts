import { describe, expect, it } from 'vitest';
import { LITTER, LITTER_SIZE, LitterPainter, litterOf } from './litter';
import { LitterList } from './litterList';

/** An atlas of one grey stone, 8 x 6 world px at two texels each. */
function painter() {
  const data = new Uint8ClampedArray(16 * 12 * 4).fill(255);
  for (let i = 0; i < data.length; i += 4) data.set([90 + (i % 60), 90, 90], i);
  const p = new LitterPainter();
  p.load(data, 16, { 'land_stone/stones': { x: 0, y: 0, w: 16, h: 12, ax: 8, ay: 10 } }, 2);
  return p;
}
const at = { left: 0, top: 0, width: 60, height: 40, scale: 1 };

describe('small stones in the painted ground', () => {
  it('are the small ones of the sheet, and no crag', () => {
    expect(LITTER[litterOf('land_stone/scree', 0.5)]).toBe('scree');
    expect(litterOf('land_stone/scree', 1)).toBe(-1);
    expect(litterOf('land_stone/crag_a', 0.5)).toBe(-1);
    expect(litterOf('land_wood/scree', 0.5)).toBe(-1);
  });

  it('show with their foot where they lie, and the same on two chunks', () => {
    const paint = (left: number) => {
      const p = painter();
      p.begin([0, 30, 20, 0.8], { ...at, left });
      return (x: number, y: number) => {
        const c = [10, 200, 10];
        p.lay(y * 60 + x - left, c, 0xffffff, 0);
        return c;
      };
    };
    const a = paint(0),
      b = paint(20);
    expect(a(30, 18)[1]).toBeLessThan(120);
    expect(a(30, 24)).toEqual([10, 200, 10]);
    expect(a(40, 18)).toEqual([10, 200, 10]);
    for (let y = 12; y < 26; y++) for (let x = 22; x < 40; x++) expect(a(x, y)).toEqual(b(x, y));
  });

  it('has bare earth at the foot of a rock, the same on two chunks', () => {
    const of = litterOf('land_stone/apron', 0.2),
      paint = (left: number) => {
        const p = painter();
        p.begin([of, 30, 20, 0.2], { ...at, left });
        return (x: number, y: number) => {
          const c = [10, 200, 10];
          p.lay(y * 60 + x - left, c, 0xffffff, 0);
          return c;
        };
      },
      a = paint(0),
      b = paint(16);
    expect(a(30, 20)[0]).toBeGreaterThan(60);
    expect(a(30, 34)).toEqual([10, 200, 10]);
    for (let y = 10; y < 30; y++) for (let x = 16; x < 50; x++) expect(a(x, y)).toEqual(b(x, y));
  });

  it('are none without the sheet, and forget the last picture', () => {
    const bare = new LitterPainter();
    bare.begin([0, 30, 20, 0.8], at);
    expect(bare.any).toBe(false);
    const p = painter();
    p.begin([0, 30, 20, 0.8], at);
    expect(p.any).toBe(true);
    p.begin(undefined, at);
    expect(p.any).toBe(false);
  });
});

describe('the list of small stones', () => {
  it('gives a chunk its own and those just over its border, whatever the order they came in', () => {
    const make = (order: number[]) => {
      const list = new LitterList(() => {});
      for (const q of order) list.add([q, q * 5, 9 - q, 0.5], 7, 2 + q);
      return list;
    };
    const a = make([0, 1, 2]),
      b = make([2, 0, 1]);
    expect(a.count).toBe(3);
    expect(a.on(0, 0, 8, 8)).toHaveLength(3 * LITTER_SIZE);
    expect(a.on(8, 0, 8, 8)).toEqual(a.on(0, 0, 8, 8));
    expect(b.on(0, 0, 8, 8)).toEqual(a.on(0, 0, 8, 8));
    expect(a.on(24, 24, 8, 8)).toBeUndefined();
  });

  it('asks for new paint once when a stone comes or gives way', () => {
    const asked: string[] = [],
      list = new LitterList((x, y) => asked.push(`${x},${y}`)),
      one = list.add([0, 1, 1, 0.5], 12, 4);
    list.update();
    expect(asked).toContain('8,0');
    expect(asked).toContain('0,0');
    asked.length = 0;
    list.update();
    expect(asked).toEqual([]);
    list.remove(one);
    list.remove(one);
    list.update();
    expect(asked.filter((a) => a === '8,0')).toHaveLength(1);
    expect(list.count).toBe(0);
  });
});
