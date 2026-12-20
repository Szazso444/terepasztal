import { describe, expect, it } from 'vitest';
import { toastSpot, widestGap, TOAST_MIN_W, type Box, type ToastSpot } from './toastSpot';

const frameAt = (w: number, h: number, win: { w: number; h: number }): Box => ({
  left: (win.w - w) / 2,
  top: (win.h - h) / 2,
  right: (win.w + w) / 2,
  bottom: (win.h + h) / 2,
});

/** where the stack ends up, as a box, given the spot */
function rectOf(spot: ToastSpot, win: { w: number; h: number }, need: number): Box {
  if (spot.kind === 'above')
    return { left: 0, right: 1, top: spot.offset, bottom: spot.offset + need };
  const bottom = win.h - spot.offset;
  return { left: 0, right: 1, top: bottom - need, bottom };
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('where the toasts stand over an open screen', () => {
  const sizes = [
    { w: 1280, h: 720 },
    { w: 1600, h: 900 },
    { w: 1920, h: 1080 },
  ];
  for (const win of sizes)
    for (const [sw, sh] of [
      [440, 300],
      [820, 560],
      [1120, 660],
      [win.w * 0.95, win.h * 0.9],
    ] as const)
      for (const need of [44, 91, 138]) {
        it(`${win.w}x${win.h}, screen ${sw}x${sh}, ${need}px of toasts: never over the head or the body`, () => {
          const frame = frameAt(sw, sh, win);
          const foot: Box = { ...frame, top: frame.bottom - 42 };
          const head: Box = { ...frame, bottom: frame.top + 40 };
          const body: Box = { ...frame, top: head.bottom, bottom: foot.top };
          const buttons: Box[] = [
            {
              left: frame.left + 8,
              right: frame.left + 100,
              top: foot.top + 6,
              bottom: foot.bottom - 6,
            },
            {
              left: frame.right - 200,
              right: frame.right - 8,
              top: foot.top + 6,
              bottom: foot.bottom - 6,
            },
          ];
          const spot = toastSpot(win, frame, foot, buttons, need);
          if (spot.kind === 'body') return; // the last resort: nothing free to be had
          let r = rectOf(spot, win, need);
          if (spot.kind === 'foot') {
            r = {
              left: spot.left,
              right: spot.left + spot.width,
              top: foot.top + 6,
              bottom: foot.bottom,
            };
            for (const b of buttons) expect(overlaps(r, b)).toBe(false);
            expect(spot.width).toBeGreaterThanOrEqual(TOAST_MIN_W);
          } else {
            r = { ...frame, ...r, left: frame.left, right: frame.right };
            expect(overlaps(r, frame)).toBe(false);
            expect(r.top).toBeGreaterThanOrEqual(0);
            expect(r.bottom).toBeLessThanOrEqual(win.h);
          }
          expect(overlaps(r, head)).toBe(false);
          expect(overlaps(r, body)).toBe(false);
        });
      }

  it('goes under the frame when there is room, over it next, and into the footer last', () => {
    const win = { w: 1920, h: 1080 };
    expect(toastSpot(win, frameAt(820, 560, win), null, [], 91).kind).toBe('below');
    const tall: Box = { left: 100, right: 1800, top: 120, bottom: 1060 };
    expect(toastSpot(win, tall, null, [], 91).kind).toBe('above');
    const full: Box = { left: 100, right: 1800, top: 10, bottom: 1070 };
    const foot: Box = { ...full, top: full.bottom - 42 };
    expect(toastSpot(win, full, foot, [], 44).kind).toBe('foot');
    expect(toastSpot(win, full, foot, [{ ...foot, top: foot.top + 4 }], 44).kind).toBe('body');
  });

  it('finds the widest stretch no button takes', () => {
    const within: Box = { left: 0, right: 1000, top: 0, bottom: 40 };
    const b = (l: number, r: number): Box => ({ left: l, right: r, top: 0, bottom: 40 });
    expect(widestGap(within, [b(0, 100), b(900, 1000)])).toEqual([100, 900]);
    expect(widestGap(within, [b(400, 600)])).toEqual([0, 400]);
    expect(widestGap(within, [b(0, 1000)])[1] - widestGap(within, [b(0, 1000)])[0]).toBe(0);
  });
});
