import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasRegistry } from '../../engine/atlas';
import { emptyMap, generateMap } from '../../world/mapgen';
import atlasFile from '../../../public/assets/land_taiga.json';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { isTree } from '../assetScale';
import { ColdAir, MAX_HUTS, MAX_WISPS, coldPicture, coldTint, dimBy, mistAt } from './coldAir';
import { coldBy, placeAt } from './places';

const atlas = {
  has: () => true,
  get: () => ({ texture: Texture.EMPTY, anchorX: 0.5, anchorY: 0.5, w: 60, h: 60 }),
} as unknown as AtlasRegistry;

describe('the air of the cold country', () => {
  const map = generateMap(777, { w: 160, h: 160 }),
    at = (x: number, y: number) => ({ x: (x - y) * 32, y: (x + y) * 16 }),
    huts: [number, number][] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++)
      if (placeAt(map, x, y)?.some((p) => p.id === 'land_taiga/hut')) huts.push([x, y]);
  const around = (x: number, y: number) => ({
    x: at(x, y).x - 400,
    y: at(x, y).y - 225,
    w: 800,
    h: 450,
  });
  const air = (clear: () => boolean) => {
    const objects = new Container();
    return { objects, air: new ColdAir({ atlas, map, objects, surface: at, clear }) };
  };
  const seen = (c: Container) => c.children.filter((s) => s.visible && s.alpha > 0.02) as Sprite[];

  it('smokes over every hut in view, also while the game stands still', () => {
    expect(huts.length).toBeGreaterThan(0);
    for (const [x, y] of huts) {
      const { objects, air: a } = air(() => true);
      a.update(0, true, around(x, y), undefined);
      const over = seen(objects).filter(
        (s) => Math.abs(s.x - at(x, y).x) < 60 && s.y < at(x, y).y && s.y > at(x, y).y - 80,
      );
      expect(over.length, `${x},${y}`).toBeGreaterThan(2);
      a.update(1, false, around(x, y), undefined);
      expect(seen(objects)).toEqual([]);
    }
  });

  it('keeps its sprites few, and none where something is built', () => {
    const view = { x: -5000, y: 0, w: 10000, h: 5000 },
      { objects, air: a } = air(() => true),
      built = air(() => false);
    for (let k = 0; k < 20; k++) a.update(0.5, true, view, { tile: { x: 1, y: 0 }, strength: 0.5 });
    expect(objects.children.length).toBeLessThanOrEqual(MAX_HUTS * 7 + MAX_WISPS * 2);
    built.air.update(1, true, view, undefined);
    expect(seen(built.objects)).toEqual([]);
  });
});

describe('the mist of the bogs', () => {
  it('lies over the whole of a bog in view, not only over what is looked at first', () => {
    const map = generateMap(31337, { w: 96, h: 96 });
    // the close view, 800 x 450 world px, wherever it stands over the land
    for (let cy = 8; cy < 88; cy += 4)
      for (let cx = 8; cx < 88; cx += 4) {
        let misty = 0;
        for (let y = Math.max(0, cy - 16); y < Math.min(map.h, cy + 16); y++)
          for (let x = Math.max(0, cx - 16); x < Math.min(map.w, cx + 16); x++) {
            const sx = (x - y - cx + cy) * 32,
              sy = (x + y - cx - cy) * 16;
            if (Math.abs(sx) < 400 && sy > -225 && sy < 285 && mistAt(map, x, y)) misty++;
          }
        expect(misty, `${cx},${cy}`).toBeLessThanOrEqual(MAX_WISPS);
      }
  });
});

describe('what stands in the cold country', () => {
  it('has a picture of its own for every tree the map set there, and none where it is mild', () => {
    const map = generateMap(31337, { w: 96, h: 96 }),
      frames: Record<string, unknown> = atlasFile.frames;
    let cold = 0;
    for (const [i, list] of map.props)
      for (const p of list) {
        const x = i % map.w,
          y = Math.floor(i / map.w),
          own = coldPicture(map, x, y, p);
        if (own) expect(frames).toHaveProperty([own.key]);
        const taiga = climateAtIndex(map, i) === Biome.Taiga;
        if (taiga && isTree(p.kind) && p.kind !== 'palm') {
          cold++;
          expect(own, p.kind).not.toBeNull();
        }
        if (!taiga && !coldBy(map, x, y, 4)) expect(own).toBeNull();
      }
    expect(cold).toBeGreaterThan(100);
  });
});

describe('a leafy wood beside the cold country', () => {
  it('stands in its dim light, the nearer the dimmer, and far off in its own', () => {
    const map = emptyMap(5, 40, 20, Terrain.Forest);
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++)
        map.biome[y * map.w + x] = x < 10 ? Biome.Taiga : Biome.Forest;
    const light = (x: number) => dimBy(map, x, 10) >> 16;
    for (let x = 11; x < 16; x++) expect(light(x + 1)).toBeGreaterThan(light(x));
    expect(light(11)).toBeLessThan(200);
    expect(dimBy(map, 30, 10)).toBe(0xffffff);
    expect(coldTint(map, 11, 10, 'land_forest/bracken')).toBe(dimBy(map, 11, 10));
  });
});
