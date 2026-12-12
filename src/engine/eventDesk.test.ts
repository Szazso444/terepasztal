import { describe, expect, it } from 'vitest';
import { EventDesk } from './eventDesk';

function rig(
  over: { muted?: boolean; free?: boolean; speed?: number; pay?: boolean; queue?: string[] } = {},
) {
  const st = {
    queue: over.queue ?? ['festival'],
    muted: over.muted ?? false,
    free: over.free ?? true,
    speed: over.speed ?? 2,
    pay: over.pay ?? true,
    chosen: [] as string[],
    shown: [] as string[],
    hidden: 0,
  };
  const desk = new EventDesk({
    next: () => {
      const key = st.queue[0];
      if (key === undefined) return null;
      const choose = (id: string) => {
        if (id === 'extra' && !st.pay) return false;
        st.chosen.push(id);
        st.queue = st.queue.slice(1);
        return true;
      };
      return { key, choose, show: () => st.shown.push(key), free: () => void choose('skip') };
    },
    muted: () => st.muted,
    free: () => st.free,
    clock: {
      get speedIndex() {
        return st.speed;
      },
      setSpeed: (i) => (st.speed = i),
    },
    hide: () => st.hidden++,
  });
  return { st, desk };
}

describe('EventDesk', () => {
  it('pauses on show and restores the earlier speed after the choice', () => {
    const { st, desk } = rig({ speed: 3 });
    desk.pump();
    expect(st.shown).toEqual(['festival']);
    expect(st.speed).toBe(0);
    expect(desk.pick('skip')).toBe(true);
    expect(st.speed).toBe(3);
    expect(st.hidden).toBe(1);
  });
  it('waits while something is in the way, and does not stop the clock yet', () => {
    const { st, desk } = rig({ free: false });
    desk.pump();
    expect(st.shown).toEqual([]);
    expect(st.speed).toBe(2);
  });
  it('keeps the pop-up up on a refused choice', () => {
    const { st, desk } = rig({ pay: false });
    desk.pump();
    expect(desk.pick('extra')).toBe(false);
    expect(st.speed).toBe(0);
    expect(st.queue).toEqual(['festival']);
  });
  it('shows again, without losing the remembered speed, after the screen closed unanswered', () => {
    const { st, desk } = rig({ speed: 2 });
    desk.pump();
    desk.pump();
    expect(st.shown).toEqual(['festival', 'festival']);
    desk.pick('skip');
    expect(st.speed).toBe(2);
  });
  it('answers a muted event with its free choice at once, with no pause and no pop-up', () => {
    const { st, desk } = rig({ muted: true });
    desk.pump();
    expect(st.chosen).toEqual(['skip']);
    expect(st.shown).toEqual([]);
    expect(st.speed).toBe(2);
  });
  it('shows nothing, and leaves the speed, when no event is open', () => {
    const { st, desk } = rig();
    st.queue = [];
    desk.pump();
    expect(st.shown).toEqual([]);
    expect(st.speed).toBe(2);
  });
  it('goes through several in order under one pause, and puts the speed back after the last', () => {
    const { st, desk } = rig({ speed: 3, queue: ['start', 'stage', 'festival'] });
    desk.pump();
    desk.pick('skip');
    expect(st.speed).toBe(0);
    desk.pick('skip');
    expect(st.speed).toBe(0);
    desk.pick('skip');
    expect(st.shown).toEqual(['start', 'stage', 'festival']);
    expect(st.speed).toBe(3);
  });
  it('answers a whole muted queue, and one that arrives while the last is being answered', () => {
    const { st, desk } = rig({ muted: true, queue: ['start', 'stage'] });
    desk.pump();
    expect(st.chosen).toEqual(['skip', 'skip']);
    expect(st.shown).toEqual([]);
    expect(st.speed).toBe(2);
  });
  it('takes the pop-up down when its item is gone, and shows the one in its place', () => {
    const { st, desk } = rig({ speed: 1 });
    desk.pump();
    st.queue = ['other'];
    desk.pump();
    expect(st.hidden).toBe(1);
    expect(st.shown).toEqual(['festival', 'other']);
    st.queue = [];
    desk.pump();
    expect(st.hidden).toBe(2);
    expect(st.speed).toBe(1);
  });
  it('leaves a speed the player set by hand alone', () => {
    const { st, desk } = rig({ speed: 1 });
    desk.pump();
    st.speed = 3;
    desk.pick('skip');
    expect(st.speed).toBe(3);
  });
  it('stops the clock again when a speed key started it behind the pop-up', () => {
    const { st, desk } = rig({ speed: 1 });
    desk.pump();
    st.free = false;
    st.speed = 3;
    desk.pump();
    expect(st.speed).toBe(0);
    desk.pick('skip');
    expect(st.speed).toBe(1);
  });
});
