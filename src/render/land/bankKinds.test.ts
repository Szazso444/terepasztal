import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyMap, generateMap } from '../../world/mapgen';
import { Biome, Terrain, climateAtIndex } from '../../world/tiles';
import { BANKS, bankKindAt, bankShare, closeSteps, stepKind, type BankKind } from './bankKinds';

/** What has steps of its own: ice and the sand of a shore go by what they lie beside. */
const LAND: ReadonlySet<number> = new Set([
  ...[Terrain.Grass, Terrain.Forest, Terrain.Hill, Terrain.Rock, Terrain.Mountain],
]);
/** An islet may have the climate of the water round it: its banks are turf. */
const SEAS: ReadonlySet<number> = new Set([Biome.Ocean, Biome.Lake, Biome.River]);
const KINDS: BankKind[] = ['lip', 'soft', 'lawn', 'hill', 'sand', 'rock'];

describe('the kinds of bank', () => {
  it('are told for every climate, in one table and nowhere else', () => {
    const climates = new Set<number>();
    for (const seed of [777, 4242, 31337]) {
      const map = generateMap(seed, { w: 96, h: 96 });
      map.terrain.forEach(
        (t, i) =>
          LAND.has(t) && !SEAS.has(climateAtIndex(map, i)) && climates.add(climateAtIndex(map, i)),
      );
    }
    expect(climates.size).toBeGreaterThan(3);
    for (const climate of climates) expect(BANKS, `climate ${climate}`).toHaveProperty([climate]);
    const sea = emptyMap(5, 4, 4, Terrain.Grass);
    sea.biome.fill(Biome.Ocean);
    expect(bankKindAt(sea, 5)).toBe('lip');
    for (const banks of Object.values(BANKS))
      for (const kind of Object.values(banks)) expect(KINDS).toContain(kind);
    const dir = new URL('.', import.meta.url),
      sets = readdirSync(dir)
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'bankKinds.ts')
        .filter((f) => /const \w*_BANKS\b/.test(readFileSync(new URL(f, dir), 'utf8')));
    expect(sets, 'a list of lands by their banks beside the table').toEqual([]);
  });

  it('tell steps that follow each other from a step by itself', () => {
    const w = 20,
      lone = Uint8Array.from({ length: w * w }, (_, i) => (i % w < 10 ? 1 : 0)),
      hill = Uint8Array.from({ length: w * w }, (_, i) => Math.max(0, 9 - Math.floor((i % w) / 2)));
    for (let y = 3; y < 17; y++) {
      for (let x = 3; x < 17; x++) expect(closeSteps(lone, w, w, y * w + x)).toBe(false);
      for (let x = 4; x < 15; x++) expect(closeSteps(hill, w, w, y * w + x)).toBe(true);
    }
  });

  it('go over from one land into the next within a tile', () => {
    const map = emptyMap(5, 20, 20, Terrain.Grass);
    for (let i = 0; i < map.biome.length; i++)
      map.biome[i] = i % 20 < 10 ? Biome.Taiga : Biome.Plains;
    expect(bankKindAt(map, 5 * 20 + 9)).toBe('soft');
    expect(bankKindAt(map, 5 * 20 + 10)).not.toBe('soft');
    expect(bankShare(map, 'soft', 8.9, 5)).toBe(1);
    expect(bankShare(map, 'soft', 9.25, 5)).toBeCloseTo(0.75);
    expect(bankShare(map, 'soft', 10, 5)).toBe(0);
  });

  it('meet as one of them from either side', () => {
    for (const a of KINDS)
      for (const b of KINDS) {
        expect(stepKind(a, b)).toBe(stepKind(b, a));
        expect(stepKind(a, a)).toBe(a);
      }
    expect(stepKind('soft', 'lip')).toBe('soft');
    expect(stepKind('lawn', 'hill')).toBe('lawn');
    expect(stepKind('lawn', 'lip')).toBe('soft');
  });
});
