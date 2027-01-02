import { existsSync, readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BIOME_DEFS } from '../../sim/biomes';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { NIGHT_TINT } from '../fx';
import { buildRelief } from '../terrainRelief';

// Which side of a step is the higher one has to show in the picture itself, whichever way the wall looks.

/** The clear evening's light (fx.ts). */
const DUSK = [1, 0.78, 0.6];
const SIZE = 48,
  CHUNK = 8;
interface Reply {
  error?: string;
  left: number;
  top: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}
let replies: Reply[] = [],
  send: (data: object) => Promise<void>;

beforeAll(async () => {
  const pictures: Record<string, PNG> = {};
  let loading: PNG;
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      data: Uint8ClampedArray | null = null;
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        const nothing = () => {};
        return {
          ...{ drawImage: nothing, setTransform: nothing, beginPath: nothing, ellipse: nothing },
          ...{ moveTo: nothing, lineTo: nothing, closePath: nothing, fill: nothing },
          getImageData: () => ({ data: this.data ?? new Uint8ClampedArray(loading.data) }),
          putImageData: (image: { data: Uint8ClampedArray }) => (this.data = image.data),
        };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(public data: Uint8ClampedArray) {}
    },
  );
  vi.stubGlobal('fetch', async (url: string) => {
    const file = `public/assets/${url.split('/').pop()!.replace(/\?.*/, '')}`;
    if (!existsSync(file)) return { ok: false };
    if (file.endsWith('.json'))
      return { ok: true, json: async () => JSON.parse(readFileSync(file, 'utf8')) };
    loading = pictures[file] ??= PNG.sync.read(readFileSync(file));
    return { ok: true, blob: async () => null };
  });
  vi.stubGlobal('createImageBitmap', async () => ({
    ...{ width: loading.width, height: loading.height, close() {} },
  }));
  const scope = { postMessage: (m: Reply) => replies.push(m), onmessage: null as unknown };
  vi.stubGlobal('self', scope);
  await import('../landscape.worker');
  send = (data) => (scope.onmessage as (e: { data: object }) => Promise<void>)({ data });
  await send({ url: 'terrain-surfaces.png' });
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

function red(level: (x: number, y: number) => number): GameMap {
  const map = emptyMap(777, SIZE, SIZE, Terrain.Sand, 0, 0),
    levels = new Uint8Array(SIZE * SIZE);
  map.biome.fill(Biome.Mesa);
  map.climate = new Uint8Array(SIZE * SIZE).fill(Biome.Mesa);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      levels[y * SIZE + x] = level(x, y) * 3;
      if (level(x, y)) map.terrain[y * SIZE + x] = Terrain.Rock;
    }
  map.generatedLevel = levels;
  return map;
}
/** A table mountain of two steps, a third of two tiles' tread on it. */
const table = (x: number, y: number) => {
    const d = Math.max(Math.abs(x - 23.5), Math.abs(y - 23.5));
    return d < 4 ? 3 : d < 6.6 ? 2 : d < 13 ? 1 : 0;
  },
  /** A bent canyon two levels deep with a ledge on one side. */
  canyon = (x: number, y: number) => {
    const d = Math.abs((x + y) / 2 - 23.5 - 2.4 * Math.sin((x - y) * 0.13));
    return d < 4 ? 0 : d < 6.5 && x + y < 47 ? 1 : 2;
  };

/** Paints a map in summer or under snow and measures every step in it. */
async function measure(
  level: (x: number, y: number) => number,
  snow = 0,
  /** what the hour multiplies each channel by */
  hour: readonly number[] = [1, 1, 1],
) {
  const map = red(level),
    relief = buildRelief(map, new Set()),
    step = relief.style.step,
    left = -SIZE * 32,
    width = SIZE * 64,
    height = SIZE * 32 + 120,
    top = -80,
    light = new Float32Array(width * height);
  await send({
    ...{ map: { ...map, props: undefined }, relief, version: 1, tint: 0xffffff, snow },
    ...{ season: snow ? 'winter' : 'summer', city: [], bed: false },
    snowLevels: BIOME_DEFS.map((d) => d.snowLevel),
  });
  for (let y = 0; y < SIZE; y += CHUNK)
    for (let x = 0; x < SIZE; x += CHUNK) {
      replies = [];
      await send({ ...{ id: 'c', x, y, w: CHUNK, h: CHUNK, version: 1, scale: 1 } });
      const r = replies[0];
      if (r.error) throw Error(r.error);
      for (let j = 0; j < r.height; j++)
        for (let i = 0; i < r.width; i++) {
          const k = (j * r.width + i) * 4,
            X = r.left + i - left,
            Y = r.top + j - top;
          if (!r.pixels[k + 3] || X < 0 || Y < 0 || X >= width || Y >= height) continue;
          light[Y * width + X] =
            0.3 * hour[0] * r.pixels[k] +
            0.59 * hour[1] * r.pixels[k + 1] +
            0.11 * hour[2] * r.pixels[k + 2];
        }
    }
  /**
   * How much darker it gets, at the most, within a few px on the way from the middle of tile (x, y)
   * over its side (dx, dy), as a share of the light there: the mean of five such ways beside each other,
   * each by itself, since a rim wanders.
   */
  const fall = (x: number, y: number, dx: number, dy: number) => {
    const z = relief.tiles![y * SIZE + x] * step,
      // px to a tile along the way
      long = Math.hypot(32, 16);
    let sum = 0;
    for (const along of [-0.4, -0.2, 0, 0.2, 0.4]) {
      const line: number[] = [];
      for (let t = 0; t < 1.5 * long; t++) {
        let all = 0;
        // as wide as three px: one grain of sand is no edge
        for (const beside of [-0.03, 0, 0.03]) {
          const a = x + (dx * t) / long + dy * (along + beside),
            b = y + (dy * t) / long + dx * (along + beside);
          all +=
            light[(Math.round((a + b) * 16 - z) - top) * width + Math.round((a - b) * 32) - left];
        }
        line.push(all / 3);
      }
      const mean = (from: number, to: number) =>
        line.slice(from, to).reduce((a, b) => a + b, 0) / (to - from);
      let most = 0;
      for (let t = 7; t + 9 < line.length; t++) {
        const up = mean(t - 6, t);
        most = Math.max(most, (up - mean(t + 2, t + 9)) / up);
      }
      sum += most;
    }
    return sum / 5;
  };
  const steps: Record<string, number[]> = { right: [], left: [], backRight: [], backLeft: [] },
    flat: number[] = [];
  for (let y = 5; y < SIZE - 5; y++)
    for (let x = 5; x < SIZE - 5; x++)
      for (const [name, dx, dy] of [
        ['right', 1, 0],
        ['left', 0, 1],
        ['backLeft', -1, 0],
        ['backRight', 0, -1],
      ] as const) {
        const own = level(x, y);
        if (level(x + dx, y + dy) < own) steps[name].push(fall(x, y, dx, dy));
        else {
          let even = true;
          for (let b = -3; b <= 3; b++)
            for (let a = -3; a <= 3; a++) if (level(x + a, y + b) !== own) even = false;
          if (even) flat.push(fall(x, y, dx, dy));
        }
      }
  flat.sort((a, b) => a - b);
  return { steps, flat };
}

describe('the levels of the red country', () => {
  for (const [name, level, snow, hour] of [
    ['table mountain', table, 0, undefined],
    ['table mountain at night', table, 0, NIGHT_TINT],
    ['canyon', canyon, 0, undefined],
    ['canyon at dusk', canyon, 0, DUSK],
    ['canyon at night', canyon, 0, NIGHT_TINT],
    ['canyon in winter', canyon, 1, undefined],
  ] as const)
    it(
      `show which side of a step is the higher one, on a ${name}`,
      { timeout: 120_000 },
      async () => {
        const { steps, flat } = await measure(level, snow, hour),
          // what nine in ten places on flat ground stay under
          calm = flat[Math.floor(flat.length * 0.9)];
        expect(flat.length).toBeGreaterThan(50);
        const shares: Record<string, number> = {};
        for (const [way, falls] of Object.entries(steps)) {
          expect(falls.length, way).toBeGreaterThan(8);
          const clear = falls.filter((f) => f > Math.max(0.1, calm * 1.3)).length;
          shares[way] = Math.round((100 * clear) / falls.length);
        }
        const all = `${JSON.stringify(shares)}, flat ground ${calm.toFixed(3)}`;
        for (const clear of Object.values(shares)) expect(clear, all).toBeGreaterThanOrEqual(90);
      },
    );
});
