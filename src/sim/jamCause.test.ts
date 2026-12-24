import { describe, expect, it } from 'vitest';
import { waitsOnDead } from './jamCause';

type Held = Parameters<typeof waitsOnDead>[0];
const train = (id: number, state: string, blockedBy: number | null) =>
  ({ id, state, blockedBy, claimBlocker: null }) as Held;
const of =
  (...list: Held[]) =>
  (id: number) =>
    list.find((t) => t.id === id);

describe('waitsOnDead', () => {
  it('is true for everyone queued behind a dry train, however far back', () => {
    const list = [train(1, 'moving', 2), train(2, 'yielding', 3), train(3, 'noFuel', null)];
    for (const t of list) expect(waitsOnDead(t, of(...list))).toBe(true);
  });
  it('is false for trains that block each other', () => {
    const list = [train(1, 'moving', 2), train(2, 'moving', 1)];
    for (const t of list) expect(waitsOnDead(t, of(...list))).toBe(false);
  });
});
