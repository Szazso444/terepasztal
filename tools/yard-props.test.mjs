import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAINTED, pieces, readSheets } from './yard-props.mjs';

const made = pieces(readSheets());
const atlas = JSON.parse(readFileSync('public/assets/dressing.json', 'utf8'));

describe('the town pieces of the dressing kit', () => {
  it('are packed: run `node tools/yard-props.mjs` and the packer after a change', () => {
    for (const [name, { img }] of Object.entries(made)) {
      const frame = atlas.frames[`dressing/${name}`];
      expect(frame, name).toBeDefined();
      // the packer trims clear rows and columns
      expect(frame.w, name).toBeLessThanOrEqual(img.w);
      expect(frame.h, name).toBeLessThanOrEqual(img.h);
    }
  });

  it('cut each painted piece from the sheet with its foot inside the picture', () => {
    for (const { name } of PAINTED) {
      const { img, ax, ay } = made[name];
      expect(img.h, name).toBeGreaterThan(20);
      expect(ax > 0 && ax < img.w && ay > 0 && ay <= img.h, name).toBe(true);
    }
  });
});
