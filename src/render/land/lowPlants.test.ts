import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../../engine/atlas';
import { generateMap } from '../../world/mapgen';
import { Biome, climateAtIndex } from '../../world/tiles';
import { RiverBanks } from '../riverBankView';
import { LOW_MOST, LowPlants, SWAYING_MOST, PAINTED, isLow, type LowJob } from './lowPlants';
import { STAMP_SIZE, layStamps, type StampPicture } from './stamps';

const LICHEN = 'land_taiga/lichen',
  picture: StampPicture = {
    ...{ w: 8, h: 4, ax: 4, ay: 3, res: 2 },
    px: new Uint8Array(8 * 4 * 4).fill(255),
  };
const texture = (wide: number, high: number) =>
  ({ orig: { width: wide, height: high } }) as unknown as Texture;
/** A sprite that stands at map point (x, y) of flat ground. */
function stands(x: number, y: number, wide = 10, high = 6) {
  const s = new Sprite();
  Object.defineProperty(s, 'texture', { value: texture(wide, high) });
  s.position.set((x - y) * 32, (x + y) * 16);
  s.zIndex = (x + y) * 100;
  return s;
}
/** The plants of a land of 4 x 4 chunks, whose painter paints at once whatever it is asked for. */
function land() {
  const objects = new Container(),
    shown = new Map<string, LowJob | undefined>(),
    state = { settled: true, asked: [] as string[], works: true };
  const plants: LowPlants = new LowPlants({
    objects,
    size: [4, 4],
    picture: () => picture,
    settled: () => state.settled,
    tint: () => 0xffffff,
    holds: (cx, cy, id) => state.works && !!shown.get(`${cx},${cy}`)?.ids.includes(id),
    repaint: (cx, cy) => {
      state.asked.push(`${cx},${cy}`);
      shown.set(`${cx},${cy}`, plants.job(cx, cy));
    },
  });
  const put = (key: string, x: number, y: number) => {
    const s = stands(x, y);
    objects.addChild(s);
    return { s, low: plants.add(s, key, x, y) };
  };
  const wait = (n = 40) => {
    for (let i = 0; i < n; i++) plants.update();
  };
  return { objects, plants, state, shown, put, wait };
}

describe('the low plants in the painted ground', () => {
  it('are low and still: nothing tall, and nothing the wind is seen to move', () => {
    expect(isLow(LICHEN, 7)).toBe(true);
    expect(isLow(LICHEN, LOW_MOST + 1)).toBe(false);
    for (const key of ['land_taiga/spruce_young', 'land_taiga/cotton_low', 'banks/grass_tall'])
      expect(isLow(key, 5), key).toBe(false);
    // heather and the dwarf birch move in the wind, and go on moving
    for (const key of ['land_taiga/heather_low', 'land_taiga/birch_dwarf', 'banks/heather']) {
      expect(isLow(key, SWAYING_MOST + 0.1), key).toBe(false);
      expect(isLow(key, SWAYING_MOST), key).toBe(true);
    }
  });

  it('leave their layer once the ground shows them, and are back when it does not', () => {
    const w = land(),
      { s } = w.put(LICHEN, 4, 4);
    expect(s.parent).toBe(w.objects);
    w.wait();
    expect(s.parent).toBeNull();
    expect(PAINTED.has(s)).toBe(true);
    w.state.works = false;
    w.wait();
    expect(s.parent).toBe(w.objects);
    expect(PAINTED.has(s)).toBe(false);
  });

  it('on a border are in the ground of every chunk they may show on, or stay pictures', () => {
    const w = land(),
      { s } = w.put(LICHEN, 7.45, 7.45);
    w.wait();
    for (const k of ['0,0', '1,0', '0,1', '1,1']) expect(w.shown.get(k)?.ids, k).toHaveLength(1);
    expect(s.parent).toBeNull();
    w.shown.set('1,1', undefined);
    w.wait();
    expect(s.parent).toBe(w.objects);
  });

  it('are gone from the ground when something is built on them', () => {
    const w = land(),
      { s } = w.put(LICHEN, 7, 4);
    w.put(LICHEN, 3, 3);
    w.wait();
    expect(w.shown.get('0,0')?.ids).toHaveLength(2);
    w.state.asked.length = 0;
    s.destroy();
    w.wait();
    expect([...w.state.asked].sort()).toEqual(['0,0', '1,0']);
    expect(w.shown.get('0,0')?.ids).toHaveLength(1);
    expect(w.shown.get('1,0')).toBeUndefined();
  });

  it('stand as pictures before a trunk or a stone whose foot they hide', () => {
    const w = land(),
      tree = stands(5, 5, 40, 60);
    w.objects.addChild(tree);
    w.plants.addTall(tree, 5, 5);
    const before = w.put(LICHEN, 5.1, 5.1),
      behind = w.put(LICHEN, 4.9, 4.9),
      beside = w.put(LICHEN, 5.6, 4.6);
    w.wait();
    expect(before.s.parent).toBe(w.objects);
    expect(behind.s.parent).toBeNull();
    expect(beside.s.parent).toBeNull();
  });

  it('are pictures while the season turns, and painted anew when it has', () => {
    const w = land(),
      { s } = w.put(LICHEN, 4, 4);
    w.wait();
    const key = w.shown.get('0,0')!.key;
    w.state.settled = false;
    expect(w.plants.job(0, 0)).toBeUndefined();
    w.wait();
    w.state.settled = true;
    w.wait();
    expect(w.shown.get('0,0')!.key).not.toBe(key);
    expect(s.parent).toBeNull();
  });

  it('give way in the land itself: under track or a house none is left in the ground', () => {
    const map = generateMap(777, { w: 160, h: 160 }),
      taken = new Set<number>(),
      objects = new Container(),
      seen: string[] = [],
      atlas = {
        has: () => true,
        get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.9, w: 10, h: 6 }),
      } as unknown as AtlasRegistry,
      plants = new LowPlants({
        objects,
        size: [20, 20],
        picture: () => picture,
        settled: () => true,
        tint: () => 0xffffff,
        holds: () => false,
        repaint: (cx, cy) => void seen.push(`${cx},${cy}`),
      }),
      banks = new RiverBanks({
        ...{ atlas, map, objects, ground: new Container(), lights: new Container() },
        context: {
          occupied: (x, y) => taken.has(y * map.w + x),
          paved: () => false,
          deck: () => false,
        },
        revealed: () => true,
        surface: (x, y) => ({ x: (x - y) * 32, y: (x + y) * 16 }),
        tint: () => 0xffffff,
        behindRails: () => false,
        foams: () => false,
        hidden: () => false,
        low: (s, key, x, y, own) => plants.add(s, key, x, y, own),
      });
    const tiles: [number, number][] = [];
    for (let y = 8; y < 24; y++)
      for (let x = 112; x < 128; x++)
        if (climateAtIndex(map, y * map.w + x) === Biome.Taiga) tiles.push([x, y]);
    for (const [x, y] of tiles) banks.build(x, y);
    const count = () => {
      for (let i = 0; i < 40; i++) plants.update();
      let n = 0;
      for (let cy = 0; cy < 4; cy++)
        for (let cx = 13; cx < 17; cx++) n += plants.job(cx, cy)?.ids.length ?? 0;
      return n;
    };
    expect(count()).toBeGreaterThan(30);
    for (const [x, y] of tiles) taken.add(y * map.w + x);
    seen.length = 0;
    for (const [x, y] of tiles) banks.build(x, y);
    expect(count()).toBe(0);
    expect(seen.length).toBeGreaterThan(0);
  });
});

describe('the painter of low plants', () => {
  const list = (x: number, y: number, k = 1) => new Float32Array([0, x, y, k, k, 0xff8040]),
    ground = (w: number, h: number) =>
      new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 40));

  it('lays a plant on its foot, in its tint, and nowhere else', () => {
    expect(list(0, 0)).toHaveLength(STAMP_SIZE);
    const px = ground(40, 30);
    layStamps(px, { left: 0, top: 0, width: 40, height: 30, scale: 1 }, list(20, 15), [picture]);
    const hit: [number, number][] = [];
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) if (px[(y * 40 + x) * 4] !== 40) hit.push([x, y]);
    // 4 x 2 world px, its foot three quarters down
    expect(Math.min(...hit.map((h) => h[0]))).toBe(18);
    expect(Math.max(...hit.map((h) => h[0]))).toBe(21);
    expect(hit.every(([, y]) => y >= 13 && y <= 15)).toBe(true);
    expect([...px.subarray((14 * 40 + 20) * 4, (14 * 40 + 20) * 4 + 4)]).toEqual([
      255, 128, 64, 255,
    ]);
  });

  it('makes the same plant of two halves, at either size: no seam between chunks', () => {
    for (const scale of [1, 2]) {
      const w = 40 * scale,
        h = 30 * scale,
        whole = ground(w, h);
      layStamps(whole, { left: 0, top: 0, width: w, height: h, scale }, list(20.3, 15.2, 1.37), [
        picture,
      ]);
      for (const left of [0, 20]) {
        const half = ground(w / 2, h);
        layStamps(half, { left, top: 0, width: w / 2, height: h, scale }, list(20.3, 15.2, 1.37), [
          picture,
        ]);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w / 2; x++)
            expect(half[(y * (w / 2) + x) * 4]).toBe(whole[(y * w + x + left * scale) * 4]);
      }
    }
  });

  it('paints nothing where the chunk has no ground of its own', () => {
    const px = new Uint8ClampedArray(20 * 20 * 4);
    layStamps(px, { left: 0, top: 0, width: 20, height: 20, scale: 1 }, list(10, 10), [picture]);
    expect(px.every((v) => v === 0)).toBe(true);
  });
});
