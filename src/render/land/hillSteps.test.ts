import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BIOME_DEFS } from '../../sim/biomes';
import { levelAt } from '../../world/elevation';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, type GameMap } from '../../world/tiles';
import { DEFAULT_RELIEF, buildRelief, reliefHeight } from '../terrainRelief';
import { HillForm } from './treads';

/** Side of a cell of the stand-in surface sheet: ten cells stacked, one per material. */
const CELL = 64;
interface Reply {
  error?: string;
  left: number;
  top: number;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}
let replies: Reply[] = [];
let send: (data: object) => Promise<void>;

beforeAll(async () => {
  const surfaces = new Uint8ClampedArray(CELL * CELL * 40).map((_, k) =>
    k % 4 === 3 ? 255 : [130, 135, 90][k % 4] + ((k * 7) % 11),
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      data = surfaces;
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        const none = () => {};
        return {
          ...{ drawImage: none, setTransform: none, beginPath: none, ellipse: none, fill: none },
          ...{ moveTo: none, lineTo: none, closePath: none },
          getImageData: () => ({ data: this.data }),
          putImageData: (image: { data: Uint8ClampedArray<ArrayBuffer> }) => {
            this.data = image.data;
          },
        };
      }
    },
  );
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal('createImageBitmap', async () => ({ width: CELL, height: CELL * 10, close() {} }));
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: url.includes('terrain-surfaces'),
    blob: async () => null,
  }));
  const self: { postMessage(m: Reply): void; onmessage?: (e: { data: object }) => Promise<void> } =
    { postMessage: (m) => void replies.push(m) };
  vi.stubGlobal('self', self);
  await import('../landscape.worker');
  send = (data) => self.onmessage!({ data });
  await send({ url: 'test://terrain-surfaces.png' });
});
afterAll(() => vi.unstubAllGlobals());

/**
 * Paints the chunks of `map` from tile (x0, y0) to (x1, y1) and gives what a player sees round a map
 * point at the zoom of play: the mean light over a third of a tile.
 */
async function painted(map: GameMap, x0: number, y0: number, x1: number, y1: number) {
  const relief = buildRelief(map, new Set()),
    at = new Map<number, number>();
  await send({
    ...{ map: { ...map }, relief, version: 1, tint: 0xffffff, city: [] },
    snowLevels: BIOME_DEFS.map((def) => def.snowLevel),
  });
  replies = [];
  const key = (X: number, Y: number) => (Y + 8192) * 32768 + X + 16384;
  for (let y = y0; y < y1; y += 8)
    for (let x = x0; x < x1; x += 8) {
      await send({ id: `${x},${y}`, x, y, w: 8, h: 8, version: 1, scale: 1 });
      const r = replies.pop()!;
      expect(r.error).toBeUndefined();
      for (let py = 0; py < r.height; py++)
        for (let px = 0; px < r.width; px++) {
          const k = (py * r.width + px) * 4;
          if (r.pixels[k + 3] === 255)
            at.set(
              key(px + Math.round(r.left), py + Math.round(r.top)),
              0.3 * r.pixels[k] + 0.59 * r.pixels[k + 1] + 0.11 * r.pixels[k + 2],
            );
        }
    }
  /** What is seen at world px (X, Y) of the picture, the mean over a strip `half` px to both sides. */
  const strip = (X: number, Y: number, half: number) => {
    let sum = 0,
      n = 0;
    for (let i = -half; i <= half; i++)
      for (let j = -1; j <= 1; j++) {
        const v = at.get(key(Math.floor(X) + i, Math.floor(Y) + j));
        if (v !== undefined) {
          sum += v;
          n++;
        }
      }
    return n ? sum / n : NaN;
  };
  const patch = (x: number, y: number) => {
    let sum = 0,
      n = 0;
    for (let a = -0.15; a <= 0.16; a += 0.05)
      for (let b = -0.15; b <= 0.16; b += 0.05) {
        const p = x + a,
          q = y + b,
          v = at.get(
            key(
              Math.floor((p - q) * 32),
              Math.floor((p + q) * 16 - reliefHeight(map, relief, p, q)),
            ),
          );
        if (v !== undefined) {
          sum += v;
          n++;
        }
      }
    return n ? sum / n : NaN;
  };
  return { patch, strip };
}

describe('the steps of a mountain', () => {
  it('stand out from what grows on its level ground, for most of their length', async () => {
    const flat = emptyMap(5, 32, 32, Terrain.Mountain, 40, 60);
    flat.biome.fill(Biome.Mountain);
    flat.climate = flat.biome.map(() => Biome.Plains);
    flat.generatedLevel = new Uint8Array(32 * 32).fill(8);
    const { patch: seen } = await painted(flat, 8, 8, 24, 24),
      level: number[] = [];
    for (let y = 10; y <= 21; y += 0.4) for (let x = 10; x <= 21; x += 0.4) level.push(seen(x, y));
    const mean = level.reduce((a, b) => a + b, 0) / level.length,
      spread = Math.sqrt(level.reduce((a, b) => a + (b - mean) ** 2, 0) / level.length);

    // a mountain of map 777 with a stream down its side, level after level
    const map = generateMap(777, { w: 160, h: 160 }),
      { strip } = await painted(map, 120, 128, 144, 152),
      { step } = DEFAULT_RELIEF,
      tiles = new Uint8Array(160 * 160).map((_, k) => levelAt(map, k % 160, Math.floor(k / 160))),
      stony = (x: number, y: number) =>
        [Terrain.Rock, Terrain.Mountain].includes(
          map.terrain[Math.round(y) * map.w + Math.round(x)],
        ),
      hill = new HillForm(),
      stand: number[] = [];
    hill.begin(tiles, 160, 160, 120, 128, 24, 24);
    // along the line of every level, as it is drawn: the light over it against the shade under it
    for (let y = 131; y < 149; y += 0.2)
      for (let x = 123; x < 141; x += 0.06) {
        hill.read(x, y);
        const { h, gx, gy, close } = hill,
          level = Math.floor(h);
        hill.read(x + 0.06, y);
        const passes = (h - level - 0.5) * (hill.h - level - 0.5) <= 0 && h !== hill.h;
        if (!passes || close < 1 || gx + gy > -0.6 || !stony(x, y)) continue;
        const steep = Math.hypot(gx, gy),
          on = (up: number) => {
            const px = x + (gx / steep ** 2) * up,
              py = y + (gy / steep ** 2) * up;
            return strip((px - py) * 32, (px + py) * 16 - (h + up) * step, 5);
          },
          upper = [0.12, 0.2, 0.3].map(on).filter((v) => !Number.isNaN(v)),
          lower = [-0.08, -0.16, -0.26].map(on).filter((v) => !Number.isNaN(v));
        if (upper.length && lower.length) stand.push(Math.max(...upper) - Math.min(...lower));
      }
    const told = stand.filter((v) => v > 2 * spread).length / stand.length;
    expect(stand.length).toBeGreaterThan(200);
    expect(
      told,
      `spread ${spread.toFixed(1)}, ${stand.map((v) => v.toFixed(0)).join()}`,
    ).toBeGreaterThan(0.8);
  }, 240_000);

  it('are drawn where they are: the line of a level keeps within a tile of the step it tells', () => {
    const map = generateMap(777, { w: 160, h: 160 }),
      tiles = new Uint8Array(160 * 160).map((_, k) => levelAt(map, k % 160, Math.floor(k / 160))),
      hill = new HillForm();
    hill.begin(tiles, 160, 160, 120, 128, 24, 24);
    let steps = 0,
      off = 0;
    for (let y = 130; y < 150; y++)
      for (let x = 122; x < 142; x++) {
        const k = y * 160 + x;
        for (const [a, b] of [
          [1, 0],
          [0, 1],
        ]) {
          const hi = tiles[k],
            lo = tiles[k + a + b * 160];
          hill.read(x + a / 2, y + b / 2);
          if (hi <= lo || hill.close < 1) continue;
          steps++;
          // somewhere from the one tile's middle to the other's, and half a tile on, the line is passed
          hill.read(x - a * 0.5, y - b * 0.5);
          const above = hill.h;
          hill.read(x + a * 1.5, y + b * 1.5);
          if (above < lo + 0.5 || hill.h > hi - 0.5) off++;
        }
      }
    expect(steps).toBeGreaterThan(100);
    expect(off / steps).toBeLessThan(0.1);
  });
});
