import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AtlasImage } from '../engine/atlas';
import { generateLightAtlas } from './light';

class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(a: Uint8ClampedArray | number, b: number, c?: number) {
    this.width = typeof a === 'number' ? a : b;
    this.height = typeof a === 'number' ? b : (c ?? a.length / 4 / b);
    this.data = typeof a === 'number' ? new Uint8ClampedArray(a * b * 4) : a;
  }
}
let atlas: AtlasImage;
const placed: { img: FakeImageData; x: number; y: number }[] = [];
beforeAll(() => {
  vi.stubGlobal('ImageData', FakeImageData);
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        putImageData: (img: FakeImageData, x: number, y: number) => placed.push({ img, x, y }),
      }),
    }),
  });
  atlas = generateLightAtlas();
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe('the light of lamps', () => {
  it('has every frame the renderers draw, sampled smoothly', () => {
    expect(atlas.smooth).toBe(true);
    for (const k of ['fx/light_tile', 'fx/glow', 'fx/glow_small'])
      expect(atlas.frames[k], k).toBeDefined();
  });

  it('falls off without a grain or a rim', () => {
    for (const [k, f] of Object.entries(atlas.frames)) {
      const { img } = placed.find((p) => p.x === f.x && p.y === f.y)!,
        row = Math.floor(img.height / 2),
        alpha = Array.from(
          { length: img.width },
          (_, x) => img.data[(row * img.width + x) * 4 + 3],
        ),
        half = alpha.slice(0, img.width / 2);
      half.forEach((a, i) => i && expect(a, `${k} ${i}`).toBeGreaterThanOrEqual(half[i - 1]));
      expect(alpha[0], k).toBeLessThan(12);
    }
  });
});
