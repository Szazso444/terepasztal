import { describe, expect, it } from 'vitest';
import { FLOOR_LEVELS, MAX_FLOOR } from '../sim/underground';
import { floorOfLevel, offChosenFloor, portalReaches } from './trainFloors';

describe('the floor a car counts for', () => {
  it('a floor tile counts for its own floor', () => {
    for (let f = 0; f <= MAX_FLOOR; f++) expect(floorOfLevel(f * FLOOR_LEVELS)).toBe(f);
  });
  it('a ramp tile counts for the floor its level is nearer to', () => {
    for (let f = 0; f < MAX_FLOOR; f++) {
      const base = f * FLOOR_LEVELS;
      expect(floorOfLevel(base + 1)).toBe(f);
      expect(floorOfLevel(base + 3)).toBe(f + 1);
    }
  });
  it('the midpoint of a ramp goes to the upper floor', () => {
    expect(floorOfLevel(2)).toBe(1);
    expect(floorOfLevel(6)).toBe(2);
  });
  it('open ground is floor 0', () => {
    expect(offChosenFloor(undefined, 0)).toBe(false);
    expect(offChosenFloor(undefined, 2)).toBe(true);
    expect(offChosenFloor(8, 2)).toBe(false);
    expect(offChosenFloor(8, 0)).toBe(true);
  });
});

describe('which cars a portal reaches', () => {
  it('its own level and open ground', () => {
    expect(portalReaches(8, 8)).toBe(true);
    expect(portalReaches(undefined, 8)).toBe(true);
    expect(portalReaches(0, 0)).toBe(true);
  });
  it('another floor never, a ramp tile only within 2 levels', () => {
    expect(portalReaches(8, 0)).toBe(false);
    expect(portalReaches(0, 8)).toBe(false);
    expect(portalReaches(1, 0)).toBe(true);
    expect(portalReaches(2, 0)).toBe(true);
    expect(portalReaches(3, 0)).toBe(false);
    expect(portalReaches(7, 8)).toBe(true);
    expect(portalReaches(5, 8)).toBe(false);
  });
});
