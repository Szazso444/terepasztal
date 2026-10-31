import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MODE,
  GAME_MODES,
  gameMode,
  hasGlobalStock,
  setGameMode,
  supplyOfMode,
} from './gameMode';

afterEach(() => setGameMode('hard'));

describe('game mode', () => {
  it('lists the three modes and defaults to Normal', () => {
    expect(GAME_MODES).toEqual(['easy', 'normal', 'hard']);
    expect(DEFAULT_MODE).toBe('normal');
  });

  it('falls back to Normal for anything that is no mode', () => {
    setGameMode('hard');
    setGameMode(undefined);
    expect(gameMode()).toBe('normal');
    setGameMode('hard');
    setGameMode(null);
    expect(gameMode()).toBe('normal');
    setGameMode('hard');
    setGameMode('legendary' as never);
    expect(gameMode()).toBe('normal');
  });

  it('keeps the mode it is given', () => {
    for (const m of GAME_MODES) {
      setGameMode(m);
      expect(gameMode()).toBe(m);
    }
  });

  it('takes the chains from the mode', () => {
    expect(supplyOfMode('easy')).toBe('simple');
    expect(supplyOfMode('normal')).toBe('full');
    expect(supplyOfMode('hard')).toBe('full');
  });

  it('has a global stock in Easy and Normal only', () => {
    setGameMode('hard');
    expect(hasGlobalStock()).toBe(false);
    setGameMode('easy');
    expect(hasGlobalStock()).toBe(true);
    setGameMode('normal');
    expect(hasGlobalStock()).toBe(true);
  });
});
