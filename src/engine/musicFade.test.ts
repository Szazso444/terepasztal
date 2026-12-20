import { describe, expect, it } from 'vitest';
import { crossfadeGains, fadePosition, MUSIC_FADE_MS } from './musicFade';

describe('the crossfade schedule', () => {
  it('lasts between three and five seconds', () => {
    expect(MUSIC_FADE_MS).toBeGreaterThanOrEqual(3000);
    expect(MUSIC_FADE_MS).toBeLessThanOrEqual(5000);
  });

  it('keeps the power constant all along: the squares of the two gains sum to one', () => {
    for (let i = 0; i <= 1000; i++) {
      const g = crossfadeGains(i / 1000);
      expect(g.out ** 2 + g.in ** 2).toBeCloseTo(1, 12);
    }
  });

  it('starts on the old track alone and ends on the new one alone, never leaving a gap', () => {
    expect(crossfadeGains(0)).toEqual({ out: 1, in: 0 });
    const end = crossfadeGains(1);
    expect(end.out).toBeCloseTo(0, 12);
    expect(end.in).toBeCloseTo(1, 12);
    // neither gain is ever above one: the middle does not double the loudness
    for (let i = 0; i <= 1000; i++) {
      const g = crossfadeGains(i / 1000);
      expect(g.out).toBeLessThanOrEqual(1);
      expect(g.in).toBeLessThanOrEqual(1);
      expect(g.out + g.in).toBeGreaterThanOrEqual(1 - 1e-12); // and no dip below the lone track
    }
  });

  it('moves one way only: the old gain falls and the new one rises', () => {
    let last = crossfadeGains(0);
    for (let i = 1; i <= 1000; i++) {
      const g = crossfadeGains(i / 1000);
      expect(g.out).toBeLessThanOrEqual(last.out);
      expect(g.in).toBeGreaterThanOrEqual(last.in);
      last = g;
    }
  });

  it('clamps a position outside the fade', () => {
    expect(crossfadeGains(-3)).toEqual(crossfadeGains(0));
    expect(crossfadeGains(7)).toEqual(crossfadeGains(1));
  });

  it('counts the fade from when the new track is heard, and stands at its start before', () => {
    expect(fadePosition(null, 99999)).toBe(0);
    expect(fadePosition(1000, 1000)).toBe(0);
    expect(fadePosition(1000, 1000 + MUSIC_FADE_MS / 2)).toBe(0.5);
    expect(fadePosition(1000, 1000 + MUSIC_FADE_MS * 3)).toBe(1);
    expect(fadePosition(1000, 500)).toBe(0);
  });
});
