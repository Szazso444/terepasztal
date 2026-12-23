import { describe, expect, it } from 'vitest';
import { raiseOver, stackCounters, type Counter, type LabelBox } from './mapMarkers';
import { ramp } from './overviewRenderer';

const reach = { x: 50, y: 25 };
const train = (id: number, x: number, y: number, tone: Counter['tone'] = 'good') => ({
  id,
  x,
  y,
  tone,
});

describe('the counters of the far map', () => {
  it('put every train in exactly one stack', () => {
    const list = Array.from({ length: 60 }, (_, i) => train(i, (i * 37) % 400, (i * 53) % 200));
    const ids = stackCounters(list, reach).flatMap((s) => s.ids);
    expect([...ids].sort((a, b) => a - b)).toEqual(list.map((t) => t.id));
  });

  it('leave no two stacks close enough to cover each other', () => {
    const list = Array.from({ length: 60 }, (_, i) => train(i, (i * 37) % 400, (i * 53) % 200));
    const stacks = stackCounters(list, reach);
    for (const a of stacks)
      for (const b of stacks)
        if (a !== b)
          expect(Math.abs(a.x - b.x) >= reach.x || Math.abs(a.y - b.y) >= reach.y).toBe(true);
  });

  it('stand where their first train is and wear the worst of their tones', () => {
    const [s] = stackCounters([train(7, 10, 10), train(2, 20, 12, 'bad'), train(3, 5, 5)], reach);
    expect([s.lead.id, s.x, s.y, s.tone]).toEqual([7, 10, 10, 'bad']);
  });
});

describe('a sign raised over the ones under it', () => {
  const sign: LabelBox = { x: 100, y: 100, w: 50, h: 30 };
  const clear = (taken: LabelBox[], up: number) =>
    taken.every(
      (b) =>
        Math.abs(b.x - sign.x) >= (b.w + sign.w) / 2 ||
        b.y >= sign.y - up + sign.h ||
        b.y + b.h <= sign.y - up,
    );

  it('stays where it is while nothing is in its place', () => {
    expect(raiseOver([], sign)).toBe(0);
    expect(raiseOver([{ x: 200, y: 100, w: 40, h: 30 }], sign)).toBe(0);
    expect(raiseOver([{ x: 100, y: 140, w: 40, h: 30 }], sign)).toBe(0);
  });

  it('clears one sign, and the one above that too', () => {
    const one = [{ x: 110, y: 110, w: 30, h: 30 }];
    const two = [...one, { x: 90, y: 70, w: 40, h: 20 }];
    for (const taken of [one, two, [...two].reverse()]) {
      const up = raiseOver(taken, sign);
      expect(up).toBeGreaterThan(0);
      expect(clear(taken, up)).toBe(true);
    }
  });

  it('stays down, over the others, rather than fly off its place', () => {
    const tower = Array.from({ length: 12 }, (_, i) => ({ x: 100, y: 110 - i * 25, w: 40, h: 28 }));
    expect(raiseOver(tower, sign)).toBe(0);
  });
});

describe('what fades with the zoom', () => {
  it('runs from 0 to 1 and never turns back', () => {
    let last = 0;
    for (let v = -0.2; v < 1.2; v += 0.01) {
      const r = ramp(v, 0.1, 0.6);
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
    expect([ramp(0.1, 0.1, 0.6), ramp(0.6, 0.1, 0.6)]).toEqual([0, 1]);
  });
});
