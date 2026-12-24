import { describe, expect, it } from 'vitest';
import { BREAK_CLEAR_SECONDS, RouteBreaks } from './routeBreak';

const at = (state: string, id = 1) => [{ id, state }];

describe('RouteBreaks', () => {
  it('names a train once for as long as its break lasts', () => {
    const b = new RouteBreaks();
    expect(b.update(at('moving'), 0)).toEqual([]);
    expect(b.update(at('noRoute'), 1)).toEqual([1]);
    for (let t = 2; t < 200; t += 0.5) expect(b.update(at('noRoute'), t)).toEqual([]);
  });
  it('does not name it again for a state that flickers inside one break', () => {
    const b = new RouteBreaks();
    b.update(at('noRoute'), 0);
    b.update(at('moving'), 1);
    expect(b.update(at('noRoute'), 1 + BREAK_CLEAR_SECONDS / 2)).toEqual([]);
  });
  it('names it again when the route breaks anew after it was well again', () => {
    const b = new RouteBreaks();
    b.update(at('noRoute'), 0);
    b.update(at('moving'), 1);
    b.update(at('moving'), 1 + BREAK_CLEAR_SECONDS);
    expect(b.update(at('noRoute'), 2 + BREAK_CLEAR_SECONDS)).toEqual([1]);
  });
  it('tells each train of two apart, and forgets one that is gone', () => {
    const b = new RouteBreaks();
    const two = (s1: string, s2: string) => [
      { id: 1, state: s1 },
      { id: 2, state: s2 },
    ];
    expect(b.update(two('noRoute', 'moving'), 0)).toEqual([1]);
    expect(b.update(two('noRoute', 'noRoute'), 1)).toEqual([2]);
    b.update([], 2);
    expect(b.update(at('noRoute'), 3)).toEqual([1]);
  });
});

describe('RouteBreaks and a standing train', () => {
  it('tells a cut way once, and the same break when it then leaves with no route', () => {
    const b = new RouteBreaks();
    expect(b.update([{ id: 1, state: 'loading', lostStop: 4 }], 0)).toEqual([1]);
    expect(b.update([{ id: 1, state: 'noRoute', lostStop: null }], 1)).toEqual([]);
  });
});
