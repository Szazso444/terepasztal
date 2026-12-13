import { describe, expect, it } from 'vitest';
import { FADE_TO, nearAlpha, OPEN_FROM, tubeDir } from './hyperTube';

describe('the Hyperloop Tube', () => {
  it('stands only on the tube line and reads its direction from the frame', () => {
    expect(tubeDir('track/straight_hyperloop_0')).toBe(0);
    expect(tubeDir('track/straight_hyperloop_1')).toBe(1);
    expect(tubeDir('track/straight_hyperloop_3_m0')).toBe(1);
    expect(tubeDir('track/straight_maglev_1')).toBeUndefined();
    expect(tubeDir(null)).toBeUndefined();
  });
  it('is open round the selected pod and whole again a little further off', () => {
    expect(nearAlpha(0)).toBe(0);
    expect(nearAlpha(OPEN_FROM)).toBe(0);
    expect(nearAlpha((OPEN_FROM + FADE_TO) / 2)).toBeCloseTo(0.5);
    expect(nearAlpha(FADE_TO)).toBe(1);
    expect(nearAlpha(40)).toBe(1);
  });
});
