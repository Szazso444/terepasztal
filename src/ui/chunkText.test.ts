import { describe, expect, it } from 'vitest';
import { STR } from '../strings';
import { Biome } from '../world/tiles';
import { holdsLine } from './chunkText';

describe('holdsLine', () => {
  it('names the biomes and says the water only when it is more than a sliver', () => {
    const land = [
      { biome: Biome.Plains, share: 60 },
      { biome: Biome.Forest, share: 40 },
    ];
    const dry = holdsLine({ water: 3, land });
    expect(dry).toMatch(/plains/i);
    expect(dry).toMatch(/forest|erd/i);
    expect(dry).not.toContain('3%');
    expect(holdsLine({ water: 40, land })).toContain(STR.overview.holdsWater(40));
  });
  it('never calls a chunk that is more water than land by its land', () => {
    const land = [{ biome: Biome.Beach, share: 100 }];
    for (let water = 51; water <= 99; water++)
      expect(holdsLine({ water, land })).toBe(STR.overview.holdsMostlyWater(water));
    expect(holdsLine({ water: 50, land })).toMatch(/beach/i);
  });
  it('says open water for a chunk with no dry land, and nothing for an empty one', () => {
    expect(holdsLine({ water: 100, land: [] })).toBe(STR.overview.holdsOnlyWater);
    expect(holdsLine({ water: 0, land: [] })).toBe('');
  });
});
