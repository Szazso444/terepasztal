import { describe, it, expect } from 'vitest';
import { farmHaltPlaced, townStationReady } from './goalSteps';

const st = (id: string) => ({ def: { id } });

describe('the goal line station steps', () => {
  it('a passenger station or another works never ticks the Farm Halt step', () => {
    for (const id of ['station', 'lumber', 'quarry', 'pump', 'town', 'warehouse', 'narrow_depot'])
      expect(
        farmHaltPlaced([st(id)], () => true),
        id,
      ).toBe(false);
    expect(farmHaltPlaced([st('station'), st('farm')], () => true)).toBe(true);
  });
  it('a Farm Halt off the depot rails does not tick it', () => {
    expect(farmHaltPlaced([st('farm')], () => false)).toBe(false);
  });
  it('two passenger stations are no town station; a town station needs a platform', () => {
    expect(townStationReady([st('station'), st('station')], () => 1)).toBe(false);
    expect(townStationReady([st('town')], () => 0)).toBe(false);
    expect(townStationReady([st('town')], () => 1)).toBe(true);
  });
});
