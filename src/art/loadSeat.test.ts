/**
 * A cargo overlay seats in its wagon: at every drawn facing the load's anchored box does not rise
 * above the body's, so a heap floating over a tub fails. Scoped to heaps on hopper bodies: the
 * generated hopper frames at every size, and the shipped mine tub's rendered body (read from its
 * frame table, since pixels are not decoded here).
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FrameDef } from '../engine/atlas';
import { DRAWN_FACINGS, SIZE_LEN } from '../sim/body';
import { loadFrame } from './frames';
import { generateWagonAtlas, heapFootprint, hopperFootprint } from './rolling';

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
const context = new Proxy(
  {},
  {
    get: (_, name) =>
      name === 'getImageData'
        ? (_x: number, _y: number, w: number, h: number) => new FakeImageData(w, h)
        : name === 'createLinearGradient'
          ? () => ({ addColorStop: () => undefined })
          : () => undefined,
    set: () => true,
  },
);

/** a heap may crest a little over the rim (its box also holds the far edge), never float */
const CREST = 3;
let frames: Record<string, FrameDef> = {};

beforeAll(async () => {
  vi.stubGlobal('ImageData', FakeImageData);
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
  try {
    frames = (await generateWagonAtlas()).frames;
  } finally {
    vi.unstubAllGlobals();
  }
}, 60_000);

describe('a narrow heap fits the tub', () => {
  it('its footprint is inside the tub body, rim visible all round', () => {
    const heap = heapFootprint(true, 0.6);
    const body = hopperFootprint(SIZE_LEN.tiny);
    expect(heap.len).toBeGreaterThan(0);
    expect(heap.len).toBeLessThan(body.len);
    expect(heap.wid).toBeLessThan(body.wid);
  });

  it('the regular heap is unchanged', () => {
    expect(heapFootprint(false)).toEqual({ len: 0.76, wid: 0.2 });
  });
});

describe('a load sits in its wagon', () => {
  const facings = [...DRAWN_FACINGS].sort((a, b) => a - b);

  it('the narrow heap stays under the generated tiny narrow hopper rim', () => {
    const bodies = Object.keys(frames).filter((k) => /^rolling\/wagon_hopper_tiny_n_/.test(k));
    expect(bodies.length).toBeGreaterThan(0);
    for (const fi of facings) {
      const body = frames[`rolling/wagon_hopper_tiny_n_iron_f${fi}`];
      const heap = frames[loadFrame('heap', fi, true)];
      expect(body, `body f${fi}`).toBeDefined();
      expect(heap, `heap f${fi}`).toBeDefined();
      expect(heap.ay, `heap top over body top at f${fi}`).toBeLessThanOrEqual(body.ay + CREST);
    }
  });

  it('the shipped mine tub body carries its narrow heap at every drawn facing', () => {
    const file = JSON.parse(
      readFileSync(
        new URL('../../public/assets/rolling-wagon_mine_tub-1.json', import.meta.url),
        'utf8',
      ),
    ) as { resolution?: number; frames: Record<string, FrameDef> };
    const res = file.resolution ?? 1;
    for (const fi of facings) {
      // the tub's rendered sprite set has 192 headings, four to each of the 48
      const body = file.frames[`rolling/wagon_mine_tub_body_f${fi * 4}`];
      const heap = frames[loadFrame('heap', fi, true)];
      if (!body) continue;
      expect(heap.ay, `heap top over tub top at f${fi}`).toBeLessThanOrEqual(body.ay / res + CREST);
    }
  });

  it('the regular heap stays in a standard hopper', () => {
    for (const fi of facings) {
      const body = frames[`rolling/wagon_hopper_small_iron_f${fi}`];
      const heap = frames[loadFrame('heap', fi, false)];
      if (!body) continue;
      expect(heap.ay, `f${fi}`).toBeLessThanOrEqual(body.ay + CREST);
    }
  });
});
