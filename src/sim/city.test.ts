// The towns' paving (src/sim/city.ts): where it lies, and that it stays by what is built.
import { describe, expect, it } from 'vitest';
import { simWorld } from '../testing/simWorld';
import { cityTiles } from './city';
import type { House } from './houses';

const SIZE = 64;
const map = () => simWorld({ terrain: 'grass', size: SIZE, seed: 3 }).map;
const house = (x: number, y: number, residents: number, level: number) =>
  ({ x, y, residents, level, progress: 1, grow: 0, full: 0 }) as House;
const at = (tiles: Set<number>) =>
  [...tiles].map((k) => ({ x: k % SIZE, y: Math.floor(k / SIZE) }));
const all = () => true;

describe('town paving', () => {
  it('stays round the houses: one tall house does not pave the meadow', () => {
    const paved = at(cityTiles(map(), [house(20, 20, 300, 4)]));
    expect(paved.length).toBe(9);
    for (const t of paved) expect(Math.max(Math.abs(t.x - 20), Math.abs(t.y - 20))).toBeLessThan(2);
  });

  it('leaves a cottage its garden, however many people live near by', () => {
    const paved = cityTiles(map(), [house(20, 20, 300, 4), house(24, 20, 20, 1)]);
    expect(paved.has(20 * SIZE + 25)).toBe(false);
    expect(paved.has(20 * SIZE + 21)).toBe(true);
  });

  it('takes in the streets and the square of a crowded town, and none of a village', () => {
    const extra = { streets: [{ x: 22, y: 22 }], squares: [{ x: 18, y: 22 }] };
    const town = cityTiles(map(), [house(20, 20, 300, 4)], all, extra);
    expect(town.has(22 * SIZE + 22)).toBe(true);
    expect(town.has(22 * SIZE + 18)).toBe(true);
    expect(cityTiles(map(), [house(20, 20, 60, 2)], all, extra).size).toBe(0);
  });

  it('closes the gaps between paved tiles, so no lone tile of grass is left among them', () => {
    // two houses with one free column between their rings
    const paved = cityTiles(map(), [house(20, 20, 140, 3), house(24, 20, 140, 3)]);
    for (const y of [19, 20, 21]) expect(paved.has(y * SIZE + 22), String(y)).toBe(true);
  });
});
