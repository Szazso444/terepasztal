import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LandscapeMap } from '../landscapeModel';
import type { TerrainRelief } from '../terrainRelief';
import { cliffs, MesaReady } from './mesaReady';

const SIZE = 64,
  map = { w: SIZE, h: SIZE } as LandscapeMap;
/** Terraces three levels high, ten tiles deep, on red ground or not. */
function relief(red: boolean) {
  const tiles = new Uint8Array(SIZE * SIZE).map((_, k) => 9 - 3 * Math.floor((k % SIZE) / 20));
  return { tiles, mesa: new Uint8Array(SIZE * SIZE).fill(red ? 1 : 0) } as unknown as TerrainRelief;
}

describe('making ready for the red country', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('takes places with a tall wall toward the eye, and none in another land', () => {
    const { tiles, mesa } = relief(true),
      found = cliffs(tiles!, mesa!, SIZE, SIZE);
    expect(found.length).toBeGreaterThan(3);
    for (const { x, y, w } of found) {
      const row = Array.from(tiles!.slice(y * SIZE + x, y * SIZE + x + w + 1));
      expect(row[0] - row[w]).toBeGreaterThan(1);
    }
    expect(cliffs(tiles!, relief(false).mesa!, SIZE, SIZE)).toEqual([]);
  });

  it('waits until the worker is idle, and never does a piece twice', async () => {
    const ready = new MesaReady(),
      seen: string[] = [],
      rest = (red = true) =>
        ready.rest(relief(red), map, async ({ x, y }) => void seen.push(`${x},${y}`));
    rest(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen).toEqual([]);
    // jobs that keep coming put it off
    for (let n = 0; n < 10; n++) {
      rest();
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(seen).toEqual([]);
    await vi.advanceTimersByTimeAsync(230);
    const begun = seen.length;
    expect(begun).toBeGreaterThan(0);
    rest();
    await vi.advanceTimersByTimeAsync(5000);
    rest();
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen.length).toBeGreaterThan(begun);
    expect(new Set(seen).size).toBe(seen.length);
  });
});
