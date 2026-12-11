import { describe, expect, it } from 'vitest';
import type { EventDef } from '../data/content';
import { EventDesk } from './eventDesk';
import type { OpenEvent } from '../sim/events';

const def = {
  id: 'festival',
  weight: 1,
  when: {},
  choices: [
    { id: 'extra', effects: [{ kind: 'money', amount: -400 }] },
    { id: 'skip', effects: [] },
  ],
} as unknown as EventDef;

function rig(over: { muted?: boolean; free?: boolean; speed?: number; pay?: boolean } = {}) {
  const st = {
    open: { id: 'festival', targets: {} } as OpenEvent | null,
    muted: over.muted ?? false,
    free: over.free ?? true,
    speed: over.speed ?? 2,
    pay: over.pay ?? true,
    chosen: [] as string[],
    shown: 0,
    hidden: 0,
  };
  const desk = new EventDesk({
    open: () => st.open,
    def: (id) => (id === def.id ? def : undefined),
    muted: () => st.muted,
    free: () => st.free,
    clock: {
      get speedIndex() {
        return st.speed;
      },
      setSpeed: (i) => (st.speed = i),
    },
    choose: (id) => {
      if (id === 'extra' && !st.pay) return false;
      st.chosen.push(id);
      st.open = null;
      return true;
    },
    show: () => st.shown++,
    hide: () => st.hidden++,
  });
  return { st, desk };
}

describe('EventDesk', () => {
  it('pauses on show and restores the earlier speed after the choice', () => {
    const { st, desk } = rig({ speed: 3 });
    desk.pump();
    expect(st.shown).toBe(1);
    expect(st.speed).toBe(0);
    expect(desk.pick('skip')).toBe(true);
    expect(st.speed).toBe(3);
    expect(st.hidden).toBe(1);
  });
  it('waits while something is in the way, and does not stop the clock yet', () => {
    const { st, desk } = rig({ free: false });
    desk.pump();
    expect(st.shown).toBe(0);
    expect(st.speed).toBe(2);
  });
  it('keeps the pop-up up on a refused choice', () => {
    const { st, desk } = rig({ pay: false });
    desk.pump();
    expect(desk.pick('extra')).toBe(false);
    expect(st.speed).toBe(0);
    expect(st.open).not.toBeNull();
  });
  it('shows again, without losing the remembered speed, after the screen closed unanswered', () => {
    const { st, desk } = rig({ speed: 2 });
    desk.pump();
    desk.pump();
    expect(st.shown).toBe(2);
    desk.pick('skip');
    expect(st.speed).toBe(2);
  });
  it('answers a muted event with its free choice at once, with no pause and no pop-up', () => {
    const { st, desk } = rig({ muted: true });
    desk.pump();
    expect(st.chosen).toEqual(['skip']);
    expect(st.shown).toBe(0);
    expect(st.speed).toBe(2);
  });
  it('shows nothing, and leaves the speed, when no event is open', () => {
    const { st, desk } = rig();
    st.open = null;
    desk.pump();
    expect(st.shown).toBe(0);
    expect(st.speed).toBe(2);
  });
});
