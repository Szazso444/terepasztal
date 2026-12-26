import { describe, expect, it } from 'vitest';
import { run } from './mesa-walls.mjs';

describe("the red country's cliffs", () => {
  it('ships the atlas its sheet gives', () => {
    expect(run({ check: true }).same).toBe(true);
  });
  it('gives every buttress a rim to stand by', () => {
    for (const { key, png, ax, ay } of run({ check: true }).items) {
      expect(ax, key).toBeGreaterThan(0);
      expect(ax, key).toBeLessThan(png.width);
      expect(ay, key).toBeLessThan(png.height);
    }
  });
});
