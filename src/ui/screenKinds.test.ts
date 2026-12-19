import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ClockHold } from '../sim/clockHold';
import { SCREEN_KINDS, holdsClock, screenKind, stackHoldsClock } from './screenKinds';

/** The id of every screen the code declares: a class with `implements Screen`, or an inline one. */
function declaredIds(): string[] {
  const ids: string[] = [];
  for (const f of readdirSync(new URL('.', import.meta.url))) {
    if (!f.endsWith('.ts') || f.endsWith('.test.ts')) continue;
    const text = readFileSync(new URL(f, import.meta.url), 'utf8');
    if (/implements Screen\b/.test(text)) {
      for (const m of text.matchAll(/readonly id = '([^']+)'/g)) ids.push(m[1]);
    }
    for (const m of text.matchAll(/(?:const \w+: Screen = \{)\s*id: '([^']+)'/g)) ids.push(m[1]);
  }
  return ids;
}

describe('the kind of every screen', () => {
  const ids = declaredIds();

  it('finds the screens the code declares', () => {
    expect(ids.length).toBeGreaterThan(20);
    expect(ids).toContain('market');
    expect(ids).toContain('title');
  });

  it('is declared for each of them, in the one table, and for nothing else', () => {
    for (const id of ids) expect(Object.hasOwn(SCREEN_KINDS, id), id).toBe(true);
    for (const id of Object.keys(SCREEN_KINDS)) expect(ids, `${id} is not a screen`).toContain(id);
  });

  it('lets the clock follow from the kind: only an information screen leaves it running', () => {
    for (const [id, kind] of Object.entries(SCREEN_KINDS))
      expect(holdsClock(id), id).toBe(kind !== 'info');
  });

  it('holds the clock for what the owner named a decision, and not for what only shows', () => {
    for (const id of ['market', 'contracts', 'event-popup', 'crafting', 'depot', 'age'])
      expect(screenKind(id)).toBe('decision');
    for (const id of ['guide', 'roster', 'inspect', 'notifications', 'signals'])
      expect(screenKind(id)).toBe('info');
    for (const id of ['settings', 'saved', 'tuning', 'pause']) expect(screenKind(id)).toBe('menu');
  });

  it('holds the clock for a screen it does not know: the safe side', () => {
    expect(holdsClock('something-new')).toBe(true);
  });

  it('holds it for a stack when any one screen in it does', () => {
    expect(stackHoldsClock([])).toBe(false);
    expect(stackHoldsClock(['guide'])).toBe(false);
    expect(stackHoldsClock(['market', 'guide'])).toBe(true);
    expect(stackHoldsClock(['guide', 'market'])).toBe(true);
  });
});

/** A clock that is only a speed, as the hold sees it. */
function clockAt(speed: number) {
  return {
    speedIndex: speed,
    setSpeed(i: number) {
      this.speedIndex = i;
    },
  };
}

/**
 * The screens as the game drives them: a stack, opened alone (a hotkey), pushed, or closed from
 * the top, with the hold told the verdict after every change.
 */
function drive(speed: number, ops: ('open' | 'push' | 'back' | 'close')[], names: string[]) {
  const clock = clockAt(speed);
  const hold = new ClockHold(clock);
  let stack: string[] = [];
  let n = 0;
  for (const op of ops) {
    const id = names[n++ % names.length];
    if (op === 'open') stack = [id];
    else if (op === 'push') stack = stack.includes(id) ? stack : [...stack, id];
    else if (op === 'back') stack = stack.slice(0, -1);
    else stack = [];
    hold.screens(stackHoldsClock(stack), false);
    // the clock stands exactly when a screen that holds it is open
    if (stackHoldsClock(stack)) expect(clock.speedIndex).toBe(0);
  }
  stack = [];
  hold.screens(false, false);
  return clock.speedIndex;
}

describe('opening and closing screens', () => {
  const NAMES = ['market', 'guide', 'depot', 'roster', 'contracts', 'inspect', 'train', 'settings'];
  const OPS = ['open', 'push', 'back', 'close'] as const;

  it('ends at the speed the player had, for every speed and a thousand random sequences', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 1000; t++) {
      const speed = [0, 1, 2, 3, 4][Math.floor(rnd() * 5)];
      const ops = Array.from(
        { length: 1 + Math.floor(rnd() * 12) },
        () => OPS[Math.floor(rnd() * 4)],
      );
      const names = [...NAMES].sort(() => rnd() - 0.5);
      expect(drive(speed, [...ops], names), `${speed} ${ops.join(',')} ${names.join(',')}`).toBe(
        speed,
      );
    }
  });

  it('lets time run behind an information screen, and stops it for a decision', () => {
    const clock = clockAt(2);
    const hold = new ClockHold(clock);
    hold.screens(stackHoldsClock(['guide']), false);
    expect(clock.speedIndex).toBe(2);
    hold.screens(stackHoldsClock(['market']), false);
    expect(clock.speedIndex).toBe(0);
    hold.screens(stackHoldsClock([]), false);
    expect(clock.speedIndex).toBe(2);
  });

  it('keeps it stopped for an information screen opened over a decision, and goes back from it', () => {
    const clock = clockAt(3);
    const hold = new ClockHold(clock);
    hold.screens(stackHoldsClock(['depot']), false);
    hold.screens(stackHoldsClock(['depot', 'inspect']), false);
    expect(clock.speedIndex).toBe(0);
    hold.screens(stackHoldsClock(['depot']), false);
    expect(clock.speedIndex).toBe(0);
    hold.screens(false, false);
    expect(clock.speedIndex).toBe(3);
  });

  it('leaves a player who had paused the clock paused', () => {
    const clock = clockAt(0);
    const hold = new ClockHold(clock);
    hold.screens(true, false);
    hold.screens(false, false);
    expect(clock.speedIndex).toBe(0);
  });

  it('leaves the end of a menu pause to the menu', () => {
    const clock = clockAt(1);
    const hold = new ClockHold(clock);
    hold.stopForMenu();
    // a screen opened over the menu, and closed: the menu still holds the clock
    hold.screens(true, true);
    hold.screens(false, true);
    expect(clock.speedIndex).toBe(0);
    hold.release();
    expect(clock.speedIndex).toBe(1);
  });

  it('lets a menu that opens over a screen take the hold over', () => {
    const clock = clockAt(2);
    const hold = new ClockHold(clock);
    hold.screens(true, false);
    hold.stopForMenu();
    hold.screens(false, true);
    expect(clock.speedIndex).toBe(0);
    hold.release();
    expect(clock.speedIndex).toBe(2);
  });

  it("carries the first train's speed to the end of the hold, as the tutorial needs", () => {
    // the player dispatches from the Depot of a new game that waits stopped: the hold gives back 1x
    const clock = clockAt(0);
    const hold = new ClockHold(clock);
    hold.screens(true, false);
    hold.savedSpeed = 1;
    hold.screens(false, false);
    expect(clock.speedIndex).toBe(1);
  });
});
