import { describe, expect, it } from 'vitest';
import { lumaOf, mostLight, sunLight } from './sunLight';

const SAND = lumaOf([222, 200, 152]),
  GRASS = lumaOf([128, 148, 44]);
/** Below this, sand still shows its ripples (0..255). */
const BRIGHT = 219;
const lights = Array.from({ length: 120 }, (_, i) => 0.6 + i * 0.01);

describe('sunLight', () => {
  it('leaves shade and level ground as they are', () => {
    for (const luma of [0, GRASS, SAND, 255])
      for (const light of [0.4, 0.8, 1]) expect(sunLight(light, luma)).toBe(light);
  });

  it('rises with the light, without a step or a fall', () => {
    for (const luma of [0, 60, GRASS, SAND, 255])
      for (let i = 1; i < lights.length; i++) {
        const step = sunLight(lights[i], luma) - sunLight(lights[i - 1], luma);
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThanOrEqual(0.01 + 1e-9);
      }
  });

  it('never burns pale ground out, however steep and high it lies', () => {
    for (let luma = 0; luma <= 235; luma++)
      expect(luma * sunLight(1.7, luma)).toBeLessThanOrEqual(Math.max(BRIGHT, luma * 1.07) + 1e-6);
    expect(SAND * sunLight(1.6, SAND)).toBeLessThan(BRIGHT + 2);
  });

  it('gives dark ground more of the light than pale ground', () => {
    expect(sunLight(1.4, GRASS)).toBeGreaterThan(sunLight(1.4, SAND) + 0.05);
    expect(mostLight(GRASS)).toBeLessThanOrEqual(1.25);
  });
});
