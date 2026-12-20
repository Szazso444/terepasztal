import { describe, expect, it } from 'vitest';
import { ScreenStack } from './modal';

/** A rebuilt UI puts the twin of each open screen in its place: nothing closes, nothing opens. */
describe('ScreenStack.swap', () => {
  it('replaces every open screen in order and calls neither onOpen nor onClose', () => {
    const log: string[] = [];
    const screen = (id: string) => ({
      id,
      onOpen: () => log.push(`open ${id}`),
      onClose: () => log.push(`close ${id}`),
    });
    const stack = new ScreenStack<ReturnType<typeof screen>>({ show: () => {}, changed: () => {} });
    stack.open(screen('depot'));
    stack.push(screen('train'));
    log.length = 0;
    stack.swap((s) => screen(`${s.id}2`));
    expect(stack.items.map((s) => s.id)).toEqual(['depot2', 'train2']);
    expect(stack.current?.id).toBe('train2');
    expect(stack.depth).toBe(2);
    expect(log).toEqual([]);
    stack.back();
    expect(stack.current?.id).toBe('depot2');
    expect(log).toEqual(['close train2']);
  });
});
