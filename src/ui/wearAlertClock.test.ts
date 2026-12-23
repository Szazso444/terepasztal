import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClockHold } from '../sim/clockHold';
import { stackHoldsClock } from './screenKinds';
import { WearAlertScreen } from './wearAlert';
import type { Screen, ScreenManager } from './modal';

// The window of the first failed piece pauses the game and resumes it on closing. Its Depot button
// puts the Depot, which holds the clock, where the window stood. A `Game` cannot be constructed
// under Node, so its methods run on a stand-in with the prototype and the fields they read
// (as src/engine/gameMusic.test.ts does).

vi.mock('../engine/audio', async (load) => {
  const real = await load<typeof import('../engine/audio')>();
  return { ...real, sfx: vi.fn(), audio: { startMusic: vi.fn() } };
});

beforeAll(async () => {
  await import('../game');
}, 120_000);

beforeEach(() => {
  const element = () => ({ setAttribute() {}, append() {}, addEventListener() {}, style: {} });
  vi.stubGlobal('document', { createElement: element, createTextNode: (t: string) => t });
});
afterEach(() => vi.unstubAllGlobals());

const PLAYER_SPEED = 2;

async function rig(speed = PLAYER_SPEED) {
  const { Game } = await import('../game');
  const clock = {
    speedIndex: speed,
    setSpeed(i: number) {
      this.speedIndex = i;
    },
  };
  let stack: Screen[] = [];
  let menuOpen = false;
  const changed = () => game.holdForScreen(screens.holdsClock);
  const screens = {
    get current() {
      return stack.at(-1) ?? null;
    },
    get holdsClock() {
      return stackHoldsClock(stack.map((s) => s.id));
    },
    open(s: Screen) {
      const left = stack;
      stack = [s];
      for (const l of left) l.onClose?.();
      changed();
    },
    close() {
      const left = stack;
      stack = [];
      for (const l of left) l.onClose?.();
      changed();
    },
  };
  const wearAlert = new WearAlertScreen(screens as unknown as ScreenManager);
  const screen = (id: string) => ({ id }) as unknown as Screen;
  wearAlert.onDepot = () => screens.open(screen('depot'));
  const game: {
    holdForScreen(hold: boolean): void;
    onFirstWear(kind: string, x: number, y: number): void;
  } = Object.assign(Object.create(Game.prototype), {
    hold: new ClockHold(clock),
    mode: 'play',
    clock,
    economy: { bankrupt: false },
    screens,
    ui: {
      wearAlert,
      get menuOpen() {
        return menuOpen;
      },
    },
    lookAtTile() {},
  });
  game.onFirstWear('unusable', 4, 9);
  return {
    clock,
    screens,
    wearAlert,
    screen,
    openMenu: () => (menuOpen = true),
  };
}

/** The resume is queued as a microtask: let it run. */
const settle = () => Promise.resolve();

describe('the clock after the first-failure window', () => {
  it('stands while the window is up', async () => {
    const { clock } = await rig();
    expect(clock.speedIndex).toBe(0);
  });

  it('runs at the earlier speed once the window closes', async () => {
    const { clock, screens } = await rig();
    screens.close();
    await settle();
    expect(clock.speedIndex).toBe(PLAYER_SPEED);
  });

  it('stays held behind the Depot its button opens, and runs when that closes', async () => {
    const { clock, screens, wearAlert } = await rig();
    wearAlert.depot();
    await settle();
    expect(screens.current?.id).toBe('depot');
    expect(clock.speedIndex).toBe(0);
    screens.close();
    expect(clock.speedIndex).toBe(PLAYER_SPEED);
  });

  it('runs behind an information screen that takes its place', async () => {
    const { clock, screens, screen } = await rig();
    screens.open(screen('roster'));
    await settle();
    expect(clock.speedIndex).toBe(PLAYER_SPEED);
  });

  it('keeps a player who had paused it paused after the Depot', async () => {
    const { clock, screens, wearAlert } = await rig(0);
    wearAlert.depot();
    await settle();
    screens.close();
    expect(clock.speedIndex).toBe(0);
  });

  it('leaves the pause to a menu that stands over the window', async () => {
    const { clock, screens, openMenu } = await rig();
    openMenu();
    screens.close();
    await settle();
    expect(clock.speedIndex).toBe(0);
  });
});
