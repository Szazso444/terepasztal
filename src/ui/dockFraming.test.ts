import { describe, expect, it } from 'vitest';
import { FRAME_MARGIN, frameShift, type Box } from './dockFraming';

const view = { w: 1280, h: 720, top: 60 };
const dock: Box = { left: 8, top: 400, right: 800, bottom: 712 };

describe('frameShift', () => {
  it('leaves a point that is in the free field where it is', () => {
    expect(frameShift(640, 200, view, [dock])).toEqual([0, 0]);
  });

  it('lifts a point under the dock to above it, clear by the margin', () => {
    const [dx, dy] = frameShift(300, 500, view, [dock]);
    expect(dx).toBe(0);
    expect(500 + dy).toBeLessThanOrEqual(dock.top - FRAME_MARGIN);
  });

  it('always lands the point in the free field, whatever the boxes', () => {
    const boxes: Box[] = [dock, { left: 900, top: 300, right: 1272, bottom: 712 }];
    for (let x = 0; x <= 1280; x += 64)
      for (let y = 0; y <= 720; y += 48) {
        const [dx, dy] = frameShift(x, y, view, boxes);
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        expect(nx).toBeGreaterThanOrEqual(FRAME_MARGIN);
        expect(nx).toBeLessThanOrEqual(view.w - FRAME_MARGIN);
        expect(ny).toBeGreaterThanOrEqual(view.top + FRAME_MARGIN);
        expect(ny).toBeLessThanOrEqual(view.h - FRAME_MARGIN);
        for (const b of boxes)
          expect(
            nx > b.left - FRAME_MARGIN &&
              nx < b.right + FRAME_MARGIN &&
              ny > b.top - FRAME_MARGIN &&
              ny < b.bottom + FRAME_MARGIN,
          ).toBe(false);
      }
  });
});
