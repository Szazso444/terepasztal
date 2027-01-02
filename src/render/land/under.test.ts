import { Container, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import atlasFile from '../../../public/assets/land_under.json';
import plants from '../../../public/assets/land_forest.json';
import stand from '../../../public/assets/land_forest-2.json';
import type { AtlasRegistry } from '../../engine/atlas';
import { SEASONS } from '../../sim/weather';
import { emptyMap } from '../../world/mapgen';
import { Biome, Terrain, type PropKind } from '../../world/tiles';
import { hidesPlace } from './places';
import { fieldTree } from './fieldTrees';
import { TREE, UNDER, underOf } from './under';
import { Undergrowth } from './undergrowth';

const field = () => emptyMap(7, 30, 30, Terrain.Grass);

describe('what ties a tree to its ground', () => {
  it('is a pool and blades of pictures that are there, in every season', () => {
    for (const season of SEASONS)
      for (const key of ['props/oak_1', 'props/bush_0', 'land_plains/rose', 'props/poplar_1']) {
        const parts = underOf(field(), season, key, 9.2, 8.7, 40);
        expect(parts.some((p) => p.flat)).toBe(true);
        // a bush's own leaves come down to the ground
        expect(parts.some((p) => !p.flat)).toBe(!/bush|rose/.test(key));
        for (const p of parts) expect(atlasFile.frames).toHaveProperty([p.key]);
      }
    expect(underOf(field(), 'summer', 'props/coal_0', 9, 9, 40)).toEqual([]);
  });

  it('casts no pool on water, or in a land that has not asked for it', () => {
    const wet = field();
    wet.terrain[9 * 30 + 11] = Terrain.Water;
    const parts = underOf(wet, 'summer', 'props/oak_1', 10, 9, 40);
    expect(parts.some((p) => /pool/.test(p.key))).toBe(false);
    const dry = field();
    dry.biome.fill(Biome.Desert);
    expect(UNDER[Biome.Desert]).toBeUndefined();
    expect(underOf(dry, 'summer', 'props/oak_1', 10, 9, 40)).toEqual([]);
  });

  it('keeps a ring of uncut grass in a mown parcel, but not where a wood stands in it', () => {
    const map = field(),
      ringed = (x: number, y: number) =>
        underOf(map, 'summer', 'land_forest/oak_c', x, y, 40).some((p) => /uncut/.test(p.key)),
      tiles = Array.from({ length: 900 }, (_, i) => [i % 30, Math.floor(i / 30)]),
      mown = tiles.filter(([x, y]) => ringed(x, y));
    expect(mown.length).toBeGreaterThan(0);
    for (const [x, y] of mown) {
      map.terrain[y * 30 + x] = Terrain.Forest;
      expect(ringed(x, y)).toBe(false);
      map.terrain[y * 30 + x] = Terrain.Grass;
    }
  });

  it('leaves no shade where a flower stood that is gone with the summer', () => {
    const map = field();
    map.biome.fill(Biome.Forest);
    const parts = (season: 'summer' | 'autumn' | 'winter') =>
      underOf(map, season, 'land_forest/garlic', 9, 9, 30).length;
    expect(parts('summer')).toBeGreaterThan(0);
    expect(parts('autumn') + parts('winter')).toBe(0);
  });

  it('tells the leaves of every tree in autumn, with a shade or without, and of no bush', () => {
    const map = field();
    map.biome.fill(Biome.Forest);
    const pools = (season: 'summer' | 'autumn', key: string) =>
      underOf(map, season, key, 9, 9, 40).filter((p) => p.pool);
    expect(pools('autumn', 'land_forest/oak_b')).toHaveLength(1);
    // deep in a wood, and on a tile of its edge where no shade is laid
    map.terrain.fill(Terrain.Forest);
    expect(pools('summer', 'land_forest/oak_b')).toHaveLength(0);
    expect(pools('autumn', 'land_forest/oak_b').map((p) => p.alpha)).toEqual([0]);
    expect(pools('autumn', 'land_forest/shrub_hazel')).toHaveLength(0);
    map.terrain.fill(Terrain.Grass);
    map.terrain[9 * 30 + 10] = Terrain.Water;
    expect(pools('autumn', 'land_forest/oak_b').map((p) => p.alpha)).toEqual([0]);
  });

  it('goes wherever its tree goes: hidden, moved and dropped with it', () => {
    const atlas = {
        has: () => true,
        get: () => ({ texture: Texture.WHITE, anchorX: 0.5, anchorY: 0.5 }),
      } as unknown as AtlasRegistry,
      ground = new Container(),
      objects = new Container(),
      under = new Undergrowth(atlas, field(), ground, objects),
      tree = new Sprite(Texture.WHITE);
    objects.addChild(tree);
    tree.scale.set(40);
    tree.position.set(100, 200);
    under.add(tree, 'props/oak_1', 9, 9);
    expect(under.count).toBeGreaterThan(1);
    const pool = ground.children[0],
      was = pool.y;
    const blades = objects.children.filter((s) => s !== tree);
    expect(blades.length).toBeGreaterThan(0);
    under.setZoom(0.75);
    expect(blades.some((s) => s.visible)).toBe(false);
    under.setZoom(1.5);
    expect(blades.every((s) => s.visible)).toBe(true);
    tree.visible = false;
    tree.y += 10;
    under.update();
    expect(pool.visible).toBe(false);
    expect(pool.y).toBe(was + 10);
    tree.visible = true;
    under.update();
    under.setSeason('winter');
    expect(ground.children[0].visible).toBe(true);
    tree.destroy();
    under.update();
    expect(ground.children.length + objects.children.length).toBe(0);
  });
});

describe('the trees of open grassland', () => {
  it('are pictures that are there, of many kinds and sizes', () => {
    const map = field(),
      seen = new Map<string, number>(),
      sizes = new Set<number>();
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 30; x++) {
        const p = { kind: 'poplar' as PropKind, variant: 1, ox: 0, oy: 0 },
          t = fieldTree(map, x, y, p)!;
        expect({ ...plants.frames, ...stand.frames }).toHaveProperty([t.key]);
        expect(fieldTree(map, x, y, p)).toEqual(t);
        // before a hut or a fold a bush stands instead; a mown parcel leaves the grass standing round
        // every tree
        if (hidesPlace(map, x, y)) expect(t.key).toContain('/shrub_');
        else expect(t.key).toMatch(TREE);
        seen.set(t.kind, (seen.get(t.kind) ?? 0) + 1);
        sizes.add(Math.round(t.sy * 20));
      }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    for (const n of seen.values()) expect(n).toBeLessThan(900 * 0.6);
    expect(sizes.size).toBeGreaterThan(8);
  });

  it('have no cactus or acacia of the desert beside them, but far out in it there are', () => {
    const map = emptyMap(5, 20, 20, Terrain.Grass),
      at = (x: number, kind: PropKind) => fieldTree(map, x, 10, { kind, variant: 0, ox: 0, oy: 0 });
    map.climate = Uint8Array.from({ length: 400 }, (_, i) =>
      i % 20 < 8 ? Biome.Plains : Biome.Desert,
    );
    for (const kind of ['cactus', 'acacia'] as const) {
      for (const x of [6, 8, 10]) expect(at(x, kind)?.key, `${kind} ${x}`).toContain('dryshrub');
      expect(at(11, kind)).toBeNull();
    }
  });

  it('leaves a wood, other lands and what is no such tree as the map has them', () => {
    const map = field(),
      oak = { kind: 'oak' as PropKind, variant: 0, ox: 0, oy: 0 };
    map.terrain[5 * 30 + 5] = Terrain.Forest;
    expect(fieldTree(map, 5, 5, oak)).toBeNull();
    expect(fieldTree(map, 6, 6, { ...oak, kind: 'coal' as PropKind })).toBeNull();
    map.biome.fill(Biome.Taiga);
    expect(fieldTree(map, 6, 6, oak)).toBeNull();
  });
});
