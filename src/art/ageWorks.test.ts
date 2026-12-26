import { describe, expect, it } from 'vitest';
import { AGE_WORKS, ageWorks } from './ageWorks';
import { laboratory } from './laboratory';
import { PAL } from './palette';
import type { Picture } from './solids';

/** Tiles along x and y at rotation 0. */
const SPAN: Record<string, [number, number]> = { plastics_works: [3, 2] };
const LEVELS = [1, 2, 3, 4];

const drawn = [
  ...AGE_WORKS.map((id) => ({ id, levels: LEVELS.map((l) => ageWorks(id, l)) })),
  // the Laboratory has one level
  { id: 'laboratory', levels: [laboratory()] },
];
const every = (check: (p: Picture, id: string, where: string, rot: number) => void) => {
  for (const { id, levels } of drawn)
    levels.forEach((turns, l) =>
      turns.forEach((p, rot) => check(p, id, `${id} level ${l + 1} rotation ${rot}`, rot)),
    );
};
const same = (a: Picture, b: Picture) =>
  a.b.w === b.b.w && a.b.h === b.b.h && a.b.data.every((v, i) => v === b.b.data[i]);

describe('the works of the later ages and the Laboratory', () => {
  it('stand on their footprint: nothing is drawn past its near edges or its side corners', () => {
    every(({ b, ax, ay }, id, where, rot) => {
      const [w, h] = SPAN[id] ?? [2, 2];
      const [lx, ly] = rot % 2 ? [h, w] : [w, h];
      const out: string[] = [];
      for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
          if (!b.alpha(x, y)) continue;
          const across = (x + 0.5 - ax) / 32;
          const down = (y + 0.5 - ay) / 16;
          // a px of outline is allowed round the solid parts
          const slack = 0.1;
          if (
            (across + down) / 2 > lx / 2 + slack ||
            (down - across) / 2 > ly / 2 + slack ||
            Math.abs(across) > (lx + ly) / 2 + slack
          )
            out.push(`${x},${y}`);
        }
      expect(out, where).toEqual([]);
    });
  });

  it('keep the exact lamp colour in some panes, so that they light up at night', () => {
    every(({ b }, _id, where) => {
      let lamps = 0;
      for (let i = 0; i < b.data.length; i += 4)
        if (PAL.amber.every((v, k) => b.data[i + k] === v)) lamps++;
      expect(lamps, where).toBeGreaterThan(8);
    });
  });

  it('look different at every level and from every side', () => {
    for (const { id, levels } of drawn) {
      for (let l = 1; l < levels.length; l++)
        expect(same(levels[l][0], levels[l - 1][0]), `${id} level ${l + 1}`).toBe(false);
      for (const turns of levels)
        for (let r = 1; r < 4; r++)
          expect(same(turns[r], turns[r - 1]), `${id} turn ${r}`).toBe(false);
    }
  });

  it('draw the same picture every time', () => {
    for (const { id, levels } of drawn) {
      const again = id === 'laboratory' ? laboratory() : ageWorks(id, levels.length);
      again.forEach((p, r) => expect(same(p, levels.at(-1)![r]), `${id} ${r}`).toBe(true));
    }
  });
});
