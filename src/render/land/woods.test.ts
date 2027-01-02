import { describe, expect, it } from 'vitest';
import props from '../../../public/assets/props.json';
import plants from '../../../public/assets/land_forest.json';
import stand from '../../../public/assets/land_forest-2.json';
import { hash2 } from '../../engine/rng';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { TREE_SCALE, isTree } from '../assetScale';
import { stripOf } from '../cutout';
import {
  NATIVE,
  WOOD_TREES,
  atRim,
  company,
  crowded,
  footOf,
  shadeIn,
  woodAt,
  woodTint,
  woodland,
  woodsAt,
} from './woods';

type Framed = Record<'x' | 'y' | 'w' | 'h' | 'ax' | 'ay', number> & { cut?: number[] };
const wood = { frames: { ...plants.frames, ...stand.frames } };

describe('the woods', () => {
  it('stand in stretches: a tile beside one of a wood is nearly always of the same', () => {
    let same = 0,
      all = 0;
    const seen = new Set<string>();
    for (let y = -60; y < 60; y++)
      for (let x = -60; x < 60; x++) {
        const here = woodAt(x, y);
        seen.add(here);
        all++;
        if (woodAt(x + 1, y) === here) same++;
      }
    expect(seen.size).toBe(4);
    expect(same / all).toBeGreaterThan(0.85);
  });

  it('never has a birch and a beech wood on one spot', () => {
    for (let k = 0; k < 4000; k++) {
      const { birch, beech } = woodsAt((k % 63) * 1.7, Math.floor(k / 63) * 1.3);
      expect(birch > 0 && beech > 0).toBe(false);
    }
  });

  it('gives every tree of a forest country a picture that is shipped, and leaves the rest alone', () => {
    const frames: Record<string, unknown> = { ...props.frames, ...wood.frames },
      map = generateMap(4242, { w: 96, h: 96 });
    for (const key of WOOD_TREES) expect(frames).toHaveProperty([key]);
    let trees = 0;
    for (const [i, list] of map.props) {
      if (climateAtIndex(map, i) !== Biome.Forest) continue;
      const x = (i % map.w) + map.originX,
        y = Math.floor(i / map.w) + map.originY;
      for (const p of list) {
        const grown = woodland(x, y, p),
          { kind, key } = grown;
        expect(frames, key).toHaveProperty([key]);
        expect(woodland(x, y, p)).toEqual(grown);
        expect(isTree(kind)).toBe(isTree(p.kind));
        if (!isTree(p.kind) && p.kind !== 'bush' && p.kind !== 'boulder')
          expect(key).toBe(`props/${p.kind}_${p.variant}`);
        if (isTree(p.kind)) trees++;
      }
    }
    expect(trees).toBeGreaterThan(50);
  });

  it('leaves one tree to a tile deep within, and gaps down to the floor, but few in its rim', () => {
    const map = emptyMap(3, 24, 24, Terrain.Forest);
    map.biome.fill(Biome.Forest);
    for (let y = 0; y < 24; y++) map.terrain[y * 24 + 23] = Terrain.Grass;
    const three = [0, 0.3, -0.3].map((ox) => ({ kind: 'oak' as const, variant: 0, ox, oy: ox }));
    for (let i = 0; i < 24 * 24; i++) map.props.set(i, three);
    const left = (x: number, y: number) => three.filter((p) => !crowded(map, x, y, p)).length;
    let gaps = 0,
      missing = 0;
    for (let y = 2; y < 22; y++) {
      for (let x = 2; x < 20; x++) {
        expect(left(x, y)).toBeLessThanOrEqual(1);
        if (!left(x, y)) gaps++;
      }
      // on the rim one is missing now and then, so that trunks show, and never two beside each other
      if (left(22, y) !== 2) {
        missing++;
        expect(left(22, y)).toBe(0);
        expect(left(22, y - 1)).toBe(2);
      }
    }
    expect(missing).toBeGreaterThan(2);
    expect(missing).toBeLessThan(10);
    expect(gaps / (20 * 18)).toBeGreaterThan(0.05);
    expect(gaps / (20 * 18)).toBeLessThan(0.42);
  });

  it('breaks the rows of the grid: a tree is moved on its own tile, and not beside a step', () => {
    const map = emptyMap(3, 24, 24, Terrain.Forest),
      p = { kind: 'oak' as const, variant: 0, ox: 0.1, oy: -0.1 };
    map.biome!.fill(Biome.Forest);
    map.generatedLevel = new Uint8Array(24 * 24);
    for (let y = 0; y < 24; y++) for (let x = 12; x < 24; x++) map.generatedLevel[y * 24 + x] = 1;
    const spread: number[] = [];
    for (let y = 2; y < 22; y++)
      for (let x = 2; x < 22; x++) {
        const { ox, oy } = footOf(map, x, y, p);
        expect(Math.max(Math.abs(ox), Math.abs(oy))).toBeLessThan(0.5);
        if (x === 11 || x === 12) expect([ox, oy]).toEqual([0.1, -0.1]);
        else spread.push(ox);
      }
    expect(Math.max(...spread) - Math.min(...spread)).toBeGreaterThan(0.6);
  });

  it('stands in order of light: the first row before the camera is lighter than those behind it', () => {
    const map = emptyMap(3, 24, 24, Terrain.Grass),
      p = { kind: 'oak' as const, variant: 0, ox: 0, oy: 0 },
      mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    for (let y = 4; y < 20; y++)
      for (let x = 4; x < 20; x++) map.terrain[y * 24 + x] = Terrain.Forest;
    const row = (d: number) =>
      mean(Array.from({ length: 12 }, (_, i) => shadeIn(map, 19 - d, 6 + i, p)));
    expect(row(0)).toBeLessThan(row(1));
    expect(row(1)).toBeLessThan(row(4) + 0.05);
    expect(row(0)).toBeLessThan(row(4) - 0.2);
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      const luma = (c: number) => 0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255);
      expect(luma(woodTint('oak', 1, season))).toBeLessThan(luma(woodTint('oak', 0, season)));
      // never so dark that its leaves are lost
      expect(luma(woodTint('oak', 1, season))).toBeGreaterThan(255 * 0.5);
    }
  });

  it('sets no young tree alone in the open, and no two alike beside each other', () => {
    const at = (wx: number, wy: number, wood: number) =>
      company({ wx, wy, wood, grove: 0 }, 'land_forest/beech_y', 0, wx, wy, wx, wy, (k) =>
        hash2(wx * 7 + k, wy * 7 - k * 3, 9),
      );
    let none = 0,
      all = 0;
    for (let y = -12; y < 12; y++)
      for (let x = -12; x < 12; x++) {
        const key = at(x, y, 1)![0].id;
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
          [1, 1],
          [1, -1],
        ])
          expect(at(x + dx, y + dy, 1)![0].id).not.toBe(key);
        const group = at(x, y, 0);
        all++;
        if (!group) {
          none++;
          continue;
        }
        expect(group).toHaveLength(3);
        expect(group.filter((p) => NATIVE.test(p.id))).toHaveLength(2);
        expect(group[0].id).not.toBe(group[1].id);
        // all of it lies on its own tile, whose chunk draws it
        for (const p of group) expect([Math.round(p.x) + 0, Math.round(p.y) + 0]).toEqual([x, y]);
      }
    expect(none / all).toBeGreaterThan(0.4);
    // (and none at all in the calm stretches of a meadow)
    expect(none / all).toBeLessThan(0.9);
  });

  it('has just the trees drawn at their painted size on the page read texel by texel', () => {
    expect(stand.exact).toBe(true);
    // (and the shade each of a stand throws on the next)
    const trees = Object.keys(stand.frames).filter((k) => !k.endsWith('_rim'));
    expect(trees.filter((k) => !NATIVE.test(k))).toEqual([]);
    for (const k of Object.keys(stand.frames))
      if (k.endsWith('_rim')) expect(trees).toContain(k.slice(0, -4));
    expect(Object.keys(plants.frames).filter((k) => NATIVE.test(k))).toEqual([]);
  });

  it('draws a tree of a stand at the one size its leaves are painted for', () => {
    let seen = 0;
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        const t = woodland(x, y, { kind: 'oak', variant: 0, ox: 0, oy: 0 }, true, 1);
        if (!/oak_[hklmno]|beech_[klmnop]|king/.test(t.key)) continue;
        seen++;
        expect(t.size * TREE_SCALE).toBe(1);
        expect([t.wide, t.flip]).toEqual([1, false]);
      }
    expect(seen).toBeGreaterThan(1000);
    // every corner it is drawn by is a whole number of world px from its foot, so that all of them round
    // alike and each pixel has the same whole texels, wherever it stands
    for (const [key, f] of Object.entries(stand.frames as Record<string, Framed>)) {
      for (const v of [f.x, f.y, f.w, f.h, f.ax, f.ay]) expect(v % 4, key).toBe(0);
      if (!f.cut) continue;
      const { positions } = stripOf(f.cut, f.w / 4, f.h / 4, f.ax / f.w, f.ay / f.h);
      for (const v of positions) expect(Math.abs(v - Math.round(v)), key).toBeLessThan(1e-4);
    }
  });

  it('shows no stump where a wood ends, on either side, and those within and far out', () => {
    const map = emptyMap(3, 12, 12, Terrain.Grass),
      stump = { kind: 'stump' as const, variant: 0, ox: 0, oy: 0 };
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 6; x++) map.terrain[y * 12 + x] = Terrain.Forest;
    expect([2, 4, 5, 6, 7, 9].map((x) => atRim(map, x, 5, stump))).toEqual([
      ...[false, false, true, true, false, false],
    ]);
    expect(atRim(map, 5, 5, { ...stump, kind: 'fern' })).toBe(false);
  });
});
