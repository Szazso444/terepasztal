import { describe, expect, it } from 'vitest';
import { forAll, SEEDS, shrinkArray } from '../testing/property';
import type { Rng } from '../engine/rng';
import {
  BUDGET,
  budgetFor,
  floorLevel,
  levelBytes,
  neededLevel,
  planLevels,
  VIEW_CAP,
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

const inView = (p: Picture, { view }: Gaze) =>
  p.left < view.x + view.w &&
  p.left + p.width > view.x &&
  p.top < view.y + view.h &&
  p.top + p.height > view.y;

/** A 1920 x 1080 screen at `zoom`, about the point (x, y). */
const gazeAt = (x: number, y: number, zoom: number, panX = 0, panY = 0): Gaze => ({
  view: { x: x - 960 / zoom, y: y - 540 / zoom, w: 1920 / zoom, h: 1080 / zoom },
  scale: zoom,
  panX,
  panY,
});

/** The zooms a 1920 x 1080 camera settles at, the far view's included, and some between. */
const ZOOMS = [0.1, 0.138, 0.19, 0.263, 0.362, 0.5, 0.75, 1, 1.5, 2, 3, 4, 0.51, 0.62, 0.9, 1.2];
const randomGaze = (rng: Rng): Gaze =>
  gazeAt(
    (rng.next() - 0.5) * 22000,
    rng.next() * 11000,
    ZOOMS[Math.floor(rng.next() * ZOOMS.length)],
    (rng.next() - 0.5) * 8000,
    (rng.next() - 0.5) * 8000,
  );
const path = (rng: Rng) => Array.from({ length: 6 }, () => randomGaze(rng));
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
  it('is the finest level the card reads, never above the view cap', () => {
    expect([4, 2, 1, 0.75, 0.51].map((s) => neededLevel(s, chunk))).toEqual([0, 0, 0, 0, 0]);
    expect(neededLevel(0.5, chunk)).toBe(1);
    expect(neededLevel(0.26, chunk)).toBe(1);
    expect(neededLevel(0.25, chunk)).toBe(2);
    expect(neededLevel(0.1, chunk)).toBe(VIEW_CAP);
  });
  it('asks for the finer level where rounding may draw the picture a pixel larger', () => {
    // 468 x 0.2499 is not whole: a pixel more would read level 1
    expect(neededLevel(0.2499, chunk)).toBe(1);
  });
  it('halves both sides of a chunk picture exactly down to the view cap', () => {
    expect(chunk.width % (1 << VIEW_CAP)).toBe(0);
    expect(chunk.height % (1 << VIEW_CAP)).toBe(0);
  });
});

describe('planLevels', () => {
  it('never plans more than the budget, on any path of the camera over a big map', () => {
    const all = pictures(352);
    forAll(
      path,
      (gazes) => {
        for (const gaze of gazes)
          expect(bytes(all, planLevels(all, gaze))).toBeLessThanOrEqual(BUDGET);
      },
      { shrink: (gazes) => shrinkArray(gazes), seeds: SEEDS.slice(0, 20) },
    );
  });

  it('gives every picture in a settled view the level the screen reads', () => {
    const all = pictures(352);
    for (const zoom of ZOOMS.slice(0, 12))
      for (const [x, y] of [
        [0, 5600],
        [-6000, 4000],
        [9000, 9000],
        [0, 0],
      ]) {
        const gaze = gazeAt(x, y, zoom),
          wishes = planLevels(all, gaze);
        all.forEach((p, i) => {
          if (inView(p, gaze))
            expect(wishes[i].level, `zoom ${zoom} at ${x},${y}`).toBeLessThanOrEqual(
              neededLevel(zoom, p),
            );
        });
      }
  });

  it('keeps a settled view whole on a larger screen too, with as much more budget', () => {
    const all = pictures(352);
    for (const [w, h] of [
      [2560, 1440],
      [2560, 1080],
      [3840, 2160],
    ])
      for (const zoom of [0.263, 0.5, 0.75, 1, 2]) {
        const gaze: Gaze = {
            view: { x: -w / 2 / zoom, y: 5600 - h / 2 / zoom, w: w / zoom, h: h / zoom },
            scale: zoom,
            panX: 0,
            panY: 0,
          },
          wishes = planLevels(all, gaze);
        expect(bytes(all, wishes)).toBeLessThanOrEqual(budgetFor(gaze));
        all.forEach((p, i) => {
          if (inView(p, gaze))
            expect(wishes[i].level, `${w}x${h} at ${zoom}`).toBeLessThanOrEqual(
              neededLevel(zoom, p),
            );
        });
      }
    expect(budgetFor(gazeAt(0, 0, 0.5))).toBe(BUDGET);
  });

  it('leaves nothing in view more than a level short, at any zoom and on any move', () => {
    const all = pictures(352);
    forAll(
      path,
      (gazes) => {
        for (const gaze of gazes) {
          const wishes = planLevels(all, gaze);
          all.forEach((p, i) => {
            if (inView(p, gaze))
              expect(wishes[i].level).toBeLessThanOrEqual(
                Math.min(VIEW_CAP, neededLevel(gaze.scale, p) + 1),
              );
          });
        }
      },
      { shrink: (gazes) => shrinkArray(gazes), seeds: SEEDS.slice(0, 20) },
    );
  });

  it('keeps the whole of a big map above its floor for a flight out, from zoom 1 and closer', () => {
    const all = pictures(352);
    for (const zoom of [1, 1.5, 2, 4])
      for (const w of planLevels(all, gazeAt(0, 5600, zoom)))
        expect(w.level).toBeLessThanOrEqual(VIEW_CAP + 1);
  });

  it('keeps every picture: none is planned coarser than the floor', () => {
    for (const size of [160, 352, 480]) {
      const all = pictures(size),
        floor = floorLevel(all.length, 520, 468);
      for (const w of planLevels(all, gazeAt(0, 3000, 1)))
        expect(w.level).toBeLessThanOrEqual(floor);
    }
    expect(floorLevel(400, 520, 468)).toBe(VIEW_CAP);
    expect(floorLevel(1024, 520, 468)).toBe(VIEW_CAP + 1);
    expect(floorLevel(1936, 520, 468)).toBe(VIEW_CAP + 2);
  });

  it('holds, where the budget allows, what the next zoom step in and out would read', () => {
    const all = pictures(160),
      zoomed = gazeAt(0, 2500, 1),
      wishes = planLevels(all, zoomed),
      out = gazeAt(0, 2500, 0.75);
    all.forEach((p, i) => {
      if (inView(p, out)) expect(wishes[i].level).toBe(0);
    });
    const half = planLevels(all, gazeAt(0, 2500, 0.5));
    all.forEach((p, i) => {
      if (inView(p, gazeAt(0, 2500, 1))) expect(half[i].level).toBe(0);
    });
  });

  it('reaches ahead of the way the camera moves', () => {
    const all = pictures(352),
      still = planLevels(all, gazeAt(0, 5600, 1)),
      east = planLevels(all, gazeAt(0, 5600, 1, 2400, 0));
    const ahead = (wishes: { level: number }[]) =>
      all.filter((p, i) => p.left > 1900 && wishes[i].level === 0).length;
    expect(ahead(east)).toBeGreaterThan(ahead(still));
  });
});
