/**
 * A wagon's `load` fit (src/data/locoFit.json) places the cargo overlay on its rendered model: a heap
 * of its own in a deep body, laid several times along a long flat, left out of a closed one. The
 * overlay is a fixed picture, so what the fit may not do is say something its wagon cannot hold.
 */
import { describe, expect, it } from 'vitest';
import { content } from '../data/content';
import { loadKind } from './frames';

/** The longest overlay that is laid several times (logs: 0.72 of a tile and a little slack). */
const OVERLAY = 0.74;
/** A well's floor is this far under a flat wagon's deck at most, world px. */
const WELL = 5;

const fitted = content.wagons.filter((w) => w.load);

describe('a wagon load fit', () => {
  it('is on shipped wagons', () => {
    expect(fitted.map((w) => w.id)).toEqual(
      expect.arrayContaining(['bathtub', 'steel_hopper', 'dump_hopper', 'bulkhead_flat']),
    );
  });

  it('has a whole number of copies and a spacing wherever there is more than one', () => {
    for (const w of fitted) {
      const { copies = 1, spacing, lift = 0 } = w.load!;
      expect(Number.isInteger(copies) && copies >= 1, `${w.id} copies`).toBe(true);
      if (copies > 1) expect(spacing, `${w.id} spacing`).toBeGreaterThan(0);
      expect(lift, `${w.id} lift`).toBeGreaterThanOrEqual(-WELL);
    }
  });

  it('keeps every copy inside the wagon it is laid on', () => {
    for (const w of fitted) {
      const { copies = 1, spacing = 0.8 } = w.load!;
      if (copies < 2) continue;
      const span = (copies - 1) * spacing + OVERLAY;
      expect(w.lengthTiles, `${w.id} has a rendered length`).toBeGreaterThan(0);
      expect(span, `${w.id}: ${copies} overlays ${spacing} apart`).toBeLessThanOrEqual(
        w.lengthTiles!,
      );
    }
  });

  it('lays no copy over the next', () => {
    for (const w of fitted) {
      const { copies = 1, spacing = 0.8 } = w.load!;
      if (copies > 1) expect(spacing, w.id).toBeGreaterThanOrEqual(OVERLAY);
    }
  });

  it('gives every deep wagon a heap of its own, once', () => {
    for (const w of fitted)
      if (w.load!.own) {
        expect(w.carries, w.id).toBe('mineral');
        expect(w.load!.copies ?? 1, w.id).toBe(1);
      }
    for (const id of ['bathtub', 'steel_hopper'])
      expect(fitted.find((w) => w.id === id)?.load?.own, id).toBe(true);
  });

  it('draws no overlay where the fit leaves it out, and one where it does not', () => {
    for (const w of fitted)
      if (w.load!.none) expect(loadKind(w, 'stone'), w.id).toBe('none');
      else expect(loadKind(w, w.carries === 'mineral' ? 'stone' : 'wood'), w.id).not.toBe('none');
  });
});
