import { describe, expect, it } from 'vitest';
import props from '../../../public/assets/props.json';
import wood from '../../../public/assets/land_forest.json';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { isTree } from '../assetScale';
import { WOOD_TREES, atRim, crowded, woodAt, woodland, woodsAt } from './woods';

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

  it('leaves one tree to a tile deep within, and gaps down to the floor, but no hole in its rim', () => {
    const map = emptyMap(3, 24, 24, Terrain.Forest);
    map.biome.fill(Biome.Forest);
    for (let y = 0; y < 24; y++) map.terrain[y * 24 + 23] = Terrain.Grass;
    const three = [0, 0.3, -0.3].map((ox) => ({ kind: 'oak' as const, variant: 0, ox, oy: ox }));
    for (let i = 0; i < 24 * 24; i++) map.props.set(i, three);
    const left = (x: number, y: number) => three.filter((p) => !crowded(map, x, y, p)).length;
    let gaps = 0;
    for (let y = 2; y < 22; y++) {
      for (let x = 2; x < 20; x++) {
        expect(left(x, y)).toBeLessThanOrEqual(1);
        if (!left(x, y)) gaps++;
      }
      expect(left(22, y)).toBe(2);
    }
    expect(gaps / (20 * 18)).toBeGreaterThan(0.05);
    expect(gaps / (20 * 18)).toBeLessThan(0.3);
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
