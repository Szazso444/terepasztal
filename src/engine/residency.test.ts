import { describe, expect, it } from 'vitest';
import {
  STANDIN_LEVEL,
  EDGE_HYSTERESIS,
  VIEW_MARGIN,
  vehicleBudget,
  exactLevel,
  levelFor,
  nearer,
  nextWork,
  sight,
  wantedArea,
  type Candidate,
} from './residency';
import { TUBE_FLOOR_PX } from '../art/tubeArt';
import { MAX_LEVEL } from '../world/elevation';
import { ELEV_PX } from './iso';

/** The finest level a card reads for a sheet drawn at `scale` screen pixels a texel. */
const cardLevel = (scale: number, blended: boolean) => {
  const lambda = Math.log2(1 / scale);
  return Math.max(0, blended ? Math.floor(lambda) : Math.ceil(lambda + 0.5) - 1);
};

describe('the level of a sheet kept', () => {
  it('is never coarser than the level the card reads, at any zoom and a little closer', () => {
    for (let zoom = 0.1; zoom <= 8; zoom *= 1.01)
      for (const blended of [false, true])
        for (const stretch of [1, 1.1, 1.2])
          expect(levelFor(zoom / 2, blended)).toBeLessThanOrEqual(
            cardLevel((zoom / 2) * stretch, blended),
          );
  });

  it('follows the zoom steps, pages of two texels a world pixel on a screen of one', () => {
    const at = (zoom: number) => [levelFor(zoom / 2, false), levelFor(zoom / 2, true)];
    expect(at(4)).toEqual([0, 0]);
    expect(at(2)).toEqual([0, 0]);
    expect(at(1.5)).toEqual([0, 0]);
    expect(at(1)).toEqual([1, 0]);
    expect(at(0.5)).toEqual([2, 1]);
    expect(at(0.01)).toEqual([STANDIN_LEVEL, STANDIN_LEVEL]);
  });
});

describe('the level of a blended sheet', () => {
  it('divides its size exactly, else is the next finer one that does', () => {
    expect(exactLevel(3, 4096, 4096)).toBe(3);
    expect(exactLevel(3, 4096, 2044)).toBe(2);
    expect(exactLevel(2, 4090, 512)).toBe(1);
    expect(exactLevel(2, 4096, 31)).toBe(0);
    expect(exactLevel(0, 7, 7)).toBe(0);
  });
});

describe('the bytes the vehicles may hold', () => {
  it('leaves room under 1 GB for the ground at its most and the other pictures', () => {
    const MiB = 1 << 20;
    expect(vehicleBudget(0.5) + (448 + 420) * MiB).toBeLessThan(1024 * MiB);
    expect(vehicleBudget(0.75) + (448 + 420) * MiB).toBeLessThan(1024 * MiB);
    expect(vehicleBudget(1) + (320 + 420) * MiB).toBeLessThan(1024 * MiB);
    expect(vehicleBudget(1)).toBeGreaterThan(vehicleBudget(0.75));
  });
});

describe('the area detail is wanted in', () => {
  const view = { x: 0, y: 0, w: 1000, h: 600 };
  const still = { view, zoom: 1, targetZoom: 1, panX: 0, panY: 0 };

  it('is the view while nothing moves', () => {
    expect(wantedArea(still)).toEqual(view);
  });

  it('reaches ahead of a pan, at most one view further', () => {
    expect(wantedArea({ ...still, panX: 400 })).toEqual({ x: 0, y: 0, w: 1300, h: 600 });
    expect(wantedArea({ ...still, panY: -400 })).toEqual({ x: 0, y: -300, w: 1000, h: 900 });
    expect(wantedArea({ ...still, panX: 1e9 }).w).toBe(2000);
  });

  it('is as wide as the view is about to be on the way out', () => {
    expect(wantedArea({ ...still, targetZoom: 0.5 })).toEqual({
      x: -500,
      y: -300,
      w: 2000,
      h: 1200,
    });
    expect(wantedArea({ ...still, targetZoom: 2 })).toEqual(view);
  });

  it('takes in what is within the margin, and a train about to arrive', () => {
    expect(sight(-VIEW_MARGIN, 300, 0, view).inView).toBe(true);
    expect(sight(-VIEW_MARGIN - 1, 300, 0, view).inView).toBe(false);
    expect(sight(-VIEW_MARGIN - 1, 300, 2, view).inView).toBe(true);
    expect(sight(500, 300, 0, view).distance).toBe(0);
  });

  it('covers the highest ground, a pod’s tube and a vehicle’s own picture', () => {
    expect(VIEW_MARGIN).toBeGreaterThan(MAX_LEVEL * ELEV_PX + TUBE_FLOOR_PX + 64);
  });

  it('lets a train that is drawn go only a little further out', () => {
    const x = -VIEW_MARGIN - EDGE_HYSTERESIS;
    expect(sight(x, 300, 0, view).inView).toBe(false);
    expect(sight(x, 300, 0, view, true).inView).toBe(true);
    expect(sight(x - 1, 300, 0, view, true).inView).toBe(false);
  });

  it('counts a model by its vehicle in view, else by the nearest', () => {
    const near = { inView: false, distance: 10 },
      seen = { inView: true, distance: 900 };
    expect(nearer(near, seen)).toBe(seen);
    expect(nearer(seen, near)).toBe(seen);
    expect(nearer(near, { inView: false, distance: 20 })).toBe(near);
  });
});

describe('the next work', () => {
  const c = (work: Candidate['work'], inView: boolean, distance: number) => ({
    work,
    inView,
    distance,
  });

  it('is in view first: the missing, the soft, the old season; then out of view', () => {
    const order = [
      c('load', true, 50),
      c('load', true, 80),
      c('refine', true, 1),
      c('redraw', true, 1),
      c('load', false, 1),
      c('redraw', false, 1),
    ];
    const left = new Set([...order].reverse());
    const done = [];
    for (let next = nextWork(left); next; next = nextWork(left)) {
      done.push(next);
      left.delete(next);
    }
    expect(done).toEqual(order);
  });
});
