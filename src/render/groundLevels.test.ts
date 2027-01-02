import { describe, expect, it } from 'vitest';
import { forAll, SEEDS, shrinkArray } from '../testing/property';
import type { Rng } from '../engine/rng';
import { tileLevels } from '../world/elevation';
import { generateMap } from '../world/mapgen';
import {
  AHEAD,
  BUDGET,
  limitFor,
  COARSEST,
  levelBytes,
  levelSpan,
  neededLevel,
  overlaps,
  planLevels,
  RELIEF,
  SPARE,
  STEEP,
  type Gaze,
  type Picture,
} from './groundLevels';

/** The painted pictures of a map `size` tiles square, as the painter places them. */
function pictures(size: number): Picture[] {
  const out: Picture[] = [];
  for (let y = 0; y < size; y += 8)
    for (let x = 0; x < size; x += 8)
      out.push({
        left: (x - y - 8) * 32 - 4,
        top: (x + y - 1) * 16 - 205,
        width: 520,
        height: 468,
      });
  return out;
}

const viewAt = (x: number, y: number, zoom: number, w = 1920, h = 1080) => ({
  x: x - w / 2 / zoom,
  y: y - h / 2 / zoom,
  w: w / zoom,
  h: h / zoom,
});
/** A 1920 x 1080 screen at `zoom`, about the point (x, y). */
const gazeAt = (x: number, y: number, zoom: number, panX = 0, panY = 0): Gaze => ({
  view: viewAt(x, y, zoom),
  scale: zoom,
  panX,
  panY,
});

/** The zooms a 1920 x 1080 camera settles at, the far view's included, and some between. */
const ZOOMS = [0.1, 0.138, 0.19, 0.263, 0.362, 0.5, 0.75, 1, 1.5, 2, 3, 4, 0.51, 0.62, 0.9, 1.2];
const anyZoom = (rng: Rng) => ZOOMS[Math.floor(rng.next() * ZOOMS.length)];
const randomGaze = (rng: Rng): Gaze => {
  const x = (rng.next() - 0.5) * 22000,
    y = rng.next() * 11000,
    gaze = gazeAt(x, y, anyZoom(rng), (rng.next() - 0.5) * 8000, (rng.next() - 0.5) * 8000);
  if (rng.next() < 0.3) {
    const scale = anyZoom(rng);
    gaze.target = { view: viewAt(x, y, scale), scale };
  }
  return gaze;
};
const path = (rng: Rng) => Array.from({ length: 6 }, () => randomGaze(rng));
const onPaths = (check: (gaze: Gaze) => void) =>
  forAll(path, (gazes) => gazes.forEach(check), {
    shrink: (gazes) => shrinkArray(gazes),
    seeds: SEEDS.slice(0, 20),
  });
const bytes = (all: Picture[], levels: { level: number }[]) =>
  all.reduce((sum, p, i) => sum + levelBytes(p.width, p.height, levels[i].level), 0);

describe('levelBytes', () => {
  it('adds the levels the card makes, odd sides rounded down', () => {
    expect(levelBytes(4, 3, 0)).toBe((12 + 2 + 1) * 4);
    expect(levelBytes(520, 468, 3) - levelBytes(520, 468, 4)).toBe(65 * 58 * 4);
  });
});

describe('neededLevel', () => {
  const chunk = pictures(8)[0];
  it('reads level 0 between zoom 0.5 and 1, and level 1 from 0.5 out', () => {
    expect([4, 2, 1, 0.75, 0.51].map((s) => neededLevel(s, chunk))).toEqual([0, 0, 0, 0, 0]);
    expect(neededLevel(0.5, chunk)).toBe(1);
    expect(neededLevel(0.26, chunk)).toBe(1);
    expect(neededLevel(0.25, chunk)).toBe(2);
    expect(neededLevel(0.1, chunk)).toBe(COARSEST);
  });
  it('asks for the finer level where rounding may draw the picture a pixel larger', () => {
    // 468 x 0.2499 is not whole: a pixel more would read level 1
    expect(neededLevel(0.2499, chunk)).toBe(1);
  });
  it('halves both sides of a chunk picture exactly down to the coarsest level', () => {
    expect(chunk.width % (1 << COARSEST)).toBe(0);
    expect(chunk.height % (1 << COARSEST)).toBe(0);
  });
});

describe('planLevels', () => {
  it('plans no more than the budget, or than the view and its edge take, on any path', () => {
    for (const size of [352, 480]) {
      const all = pictures(size);
      onPaths((gaze) => {
        const wishes = planLevels(all, gaze),
          // level 2 of every picture, and on top what a plan with no budget at all would hold
          must = planLevels(all, gaze, 0);
        const limit = Math.max(limitFor(gaze), bytes(all, must) + AHEAD);
        expect(bytes(all, wishes)).toBeLessThanOrEqual(limit);
      });
    }
  });

  it('gives no more room for more pixels: a sharp screen costs what its view reads', () => {
    const all = pictures(352),
      // the same 1920 x 1080 page with two device pixels to one of its own
      sharp = (zoom: number): Gaze => ({
        view: viewAt(0, 5600, zoom),
        scale: 2 * zoom,
        panX: 0,
        panY: 0,
      });
    for (const zoom of [1, 2, 4])
      expect(bytes(all, planLevels(all, sharp(zoom)))).toBeLessThanOrEqual(BUDGET);
    expect(limitFor(sharp(1))).toBe(limitFor(gazeAt(0, 0, 2)));
  });

  it('keeps every settled zoom within the budget, but the zoom-in’s level on top', () => {
    const all = pictures(352);
    for (const zoom of ZOOMS.slice(0, 12)) {
      const gaze = gazeAt(0, 5600, zoom),
        wishes = planLevels(all, gaze);
      expect(bytes(all, wishes)).toBeLessThanOrEqual(limitFor(gaze));
      // without what is brought ahead of time: from 0.5 in, the budget does (farther out the view
      // and its edge alone may pass it by a little)
      if (zoom >= 0.5)
        expect(
          bytes(
            all,
            wishes.map((w) => ({ level: w.now })),
          ),
        ).toBeLessThanOrEqual(BUDGET);
    }
    expect(limitFor(gazeAt(0, 0, 0.5))).toBe(BUDGET + AHEAD);
    expect(limitFor(gazeAt(0, 0, 1))).toBe(BUDGET);
  });

  it('brings the whole of a resting view a level finer than it reads, for the zoom-in', () => {
    for (const size of [160, 352]) {
      const all = pictures(size);
      for (const [x, y] of [
        [0, size * 16],
        [-size * 6, size * 14],
        [size * 4, size * 24],
      ]) {
        const gaze = gazeAt(x, y, 0.5),
          wishes = planLevels(all, gaze);
        all.forEach((p, i) => {
          if (overlaps(p, gaze.view)) expect(wishes[i].level).toBe(0);
        });
      }
    }
  });

  it('brings level 0 ahead only from a view one zoom step short of reading it', () => {
    const all = pictures(160);
    for (const zoom of [0.263, 0.362])
      for (const w of planLevels(all, gazeAt(0, 2500, zoom))) expect(w.level).toBe(w.now);
    expect(planLevels(all, gazeAt(0, 2500, 0.5)).some((w) => w.level < w.now)).toBe(true);
  });

  it('brings nothing ahead of time while the camera moves or zooms', () => {
    const all = pictures(160);
    for (const gaze of [
      gazeAt(0, 2500, 0.5, 900, 0),
      { ...gazeAt(0, 2500, 0.5), target: { view: viewAt(0, 2500, 0.362), scale: 0.362 } },
    ])
      for (const w of planLevels(all, gaze)) expect(w.level).toBe(w.now);
  });

  it('never cuts a picture coarser than the coarsest level, a grown world’s neither', () => {
    for (const size of [160, 480, 640]) {
      const all = pictures(size);
      for (const w of planLevels(all, gazeAt(0, 3000, 1)))
        expect(w.level).toBeLessThanOrEqual(COARSEST);
    }
  });

  it('gives every picture in view the level the screen reads, on any screen and any map', () => {
    for (const size of [352, 480]) wholeView(pictures(size));
  });

  const wholeView = (all: Picture[]) => {
    for (const [w, h] of [
      [1920, 1080],
      [2560, 1440],
      [2560, 1080],
      [3840, 2160],
    ])
      for (const zoom of ZOOMS)
        for (const [x, y] of [
          [0, 5600],
          [-6000, 4000],
          [9000, 9000],
        ]) {
          const gaze: Gaze = { view: viewAt(x, y, zoom, w, h), scale: zoom, panX: 0, panY: 0 },
            wishes = planLevels(all, gaze);
          all.forEach((p, i) => {
            if (overlaps(p, gaze.view))
              expect(wishes[i].level, `${w}x${h} at ${zoom}`).toBeLessThanOrEqual(
                neededLevel(zoom, p),
              );
          });
        }
  };

  it('keeps level 1 for the whole of a map it fits for, so up to zoom 0.5 nothing comes back', () => {
    const all = pictures(160);
    onPaths((gaze) => {
      for (const w of planLevels(all, gaze)) expect(w.level).toBeLessThanOrEqual(1);
    });
  });

  it('lets only the pictures farthest from the view go to level 2 where level 1 does not fit', () => {
    const all = pictures(352),
      // a camera that only just moves, so that nothing is brought ahead of time
      gaze = gazeAt(0, 5600, 0.5, 1, 0),
      wishes = planLevels(all, gaze),
      distance = (p: Picture) => Math.hypot(p.left + 260, p.top + 234 - 5600);
    const fine = all.filter((_, i) => wishes[i].level <= 1).map(distance),
      coarse = all.filter((_, i) => wishes[i].level === 2).map(distance);
    expect(coarse.length).toBeGreaterThan(0);
    expect(Math.max(...fine)).toBeLessThanOrEqual(Math.min(...coarse));
  });

  it('asks for level 0 of the view a zoom-in from 0.5 ends on, before anything else', () => {
    const all = pictures(352),
      target = { view: viewAt(0, 5600, 0.75), scale: 0.75 },
      wishes = planLevels(all, { ...gazeAt(0, 5600, 0.5), target });
    const ranks = (inTarget: boolean) =>
      all.flatMap((p, i) => (overlaps(p, target.view) === inTarget ? [wishes[i].rank] : []));
    expect(wishes.filter((w, i) => overlaps(all[i], target.view) && w.level !== 0)).toEqual([]);
    expect(Math.max(...ranks(true))).toBeLessThan(Math.min(...ranks(false)));
  });

  it('wants level 0 only where the view or the zoom under way reads it', () => {
    const all = pictures(160);
    for (const w of planLevels(all, gazeAt(0, 2500, 0.5))) expect(w.now).toBe(1);
  });

  it('reaches ahead of the way the camera moves', () => {
    const all = pictures(352),
      still = planLevels(all, gazeAt(0, 5600, 1)),
      east = planLevels(all, gazeAt(0, 5600, 1, 3000, 0));
    const ahead = (wishes: { level: number }[]) =>
      all.filter((p, i) => p.left > 1600 && wishes[i].level === 0).length;
    expect(ahead(east)).toBeGreaterThan(ahead(still));
  });
});

describe('levelSpan', () => {
  const levels = new Uint8Array(20 * 20).fill(2),
    chunk = { x: 8, y: 0, w: 8, h: 8 };
  const withLevel = (x: number, y: number, level: number) => {
    const copy = levels.slice();
    copy[y * 20 + x] = level;
    return levelSpan(copy, 20, 20, chunk);
  };
  it('is the difference over the chunk’s tiles and the next row and column', () => {
    expect(levelSpan(levels, 20, 20, chunk)).toBe(0);
    expect(withLevel(8, 0, 5)).toBe(3);
    expect(withLevel(16, 8, 0)).toBe(2);
    expect(withLevel(7, 0, 5)).toBe(0);
    expect(withLevel(8, 9, 5)).toBe(0);
    expect(withLevel(17, 0, 5)).toBe(0);
  });
  it('stops at the map’s edge', () => {
    expect(levelSpan(levels, 20, 20, { x: 16, y: 16, w: 4, h: 4 })).toBe(0);
  });
});

describe('planLevels and the relief', () => {
  /** The pictures of a generated map, each with the level difference in its tiles. */
  const generated = (size: number, seed = 4242) => {
    const levels = tileLevels(generateMap(seed, { w: size, h: size }));
    return pictures(size).map((p, i) => {
      const chunk = { x: (i % (size / 8)) * 8, y: Math.floor(i / (size / 8)) * 8, w: 8, h: 8 };
      return { ...p, relief: levelSpan(levels, size, size, chunk) };
    });
  };
  let big: ReturnType<typeof generated>, small: ReturnType<typeof generated>;
  const maps = () => {
    big ??= generated(352);
    small ??= generated(160);
    return { big, small, flat: big.map((p) => ({ ...p, relief: 0 })) };
  };

  it('plans a map of 160 as if it had no relief', () => {
    const { small } = maps(),
      flat = small.map((p) => ({ ...p, relief: 0 }));
    expect(small.some((p) => p.relief > 0)).toBe(true);
    onPaths((gaze) => expect(planLevels(small, gaze)).toEqual(planLevels(flat, gaze)));
  });

  it('takes nothing from the view, its edge or the next zoom step out', () => {
    const { big, flat } = maps();
    onPaths((gaze) => {
      const wishes = planLevels(big, gaze),
        without = planLevels(flat, gaze),
        out = viewAt(
          gaze.view.x + gaze.view.w / 2,
          gaze.view.y + gaze.view.h / 2,
          gaze.scale / 1.5,
        );
      big.forEach((p, i) => {
        expect(wishes[i].now).toBe(without[i].now);
        // what the view and the next step out read is held where it was held without relief
        for (const [area, scale] of [
          [gaze.view, gaze.scale],
          [out, gaze.scale / 1.5],
        ] as const)
          if (overlaps(p, area))
            expect(wishes[i].level).toBeLessThanOrEqual(
              Math.max(without[i].level, neededLevel(scale, p)),
            );
      });
    });
  });

  it('takes no plan past budget + RELIEF that was not past it without relief', () => {
    const { big, flat } = maps();
    expect(RELIEF).toBeLessThanOrEqual(SPARE);
    onPaths((gaze) => {
      expect(bytes(big, planLevels(big, gaze))).toBeLessThanOrEqual(
        Math.max(BUDGET + RELIEF, bytes(flat, planLevels(flat, gaze))),
      );
    });
  });

  it('holds level 1 of every steep picture from zoom 0.75 in, wherever the view', () => {
    // a 1920 x 1080 view at rest; the seeds where the steep pictures take the most
    const others = [7, 99, 11, 42, 123, 2024].map((seed) => generated(352, seed)),
      spots = [[0, 176 * 32]];
    for (let tx = 44; tx < 352; tx += 44)
      for (let ty = 44; ty < 352; ty += 44) spots.push([(tx - ty) * 32, (tx + ty) * 16]);
    for (const map of [maps().big, ...others]) {
      expect(map.some((p) => p.relief >= STEEP)).toBe(true);
      for (const zoom of [0.75, 1, 1.5, 2])
        for (const [x, y] of spots) {
          const wishes = planLevels(map, gazeAt(x, y, zoom)),
            short = map.filter((p, i) => p.relief >= STEEP && wishes[i].level > 1);
          expect(short.length, `zoom ${zoom} at ${x},${y}`).toBe(0);
        }
    }
  }, 60_000);

  it('gives a flat picture level 1 past the view only when the steeper relief has it', () => {
    const { big } = maps(),
      // a camera that only just moves, so that nothing is brought ahead of time
      gaze = gazeAt(0, 5600, 1, 1, 0),
      wishes = planLevels(big, gaze),
      far = viewAt(0, 5600, 1 / 3);
    const short = big.filter((p, i) => wishes[i].level > 1 && p.relief > 0).map((p) => p.relief),
      held = big.filter((p, i) => wishes[i].level <= 1 && !overlaps(p, far)).map((p) => p.relief);
    expect(held.length).toBeGreaterThan(0);
    expect(Math.min(...held)).toBeGreaterThan(0);
    expect(Math.max(0, ...short)).toBeLessThanOrEqual(Math.min(...held));
  });
});
