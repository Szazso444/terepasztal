import { describe, expect, it } from 'vitest';
import { civicStage, yardStage, type HouseState, type YardStage } from './dressingStage';

const LEVELS = [1, 2, 3, 4, 5, 6];
const PEOPLE = [0, 8, 12, 20, 40, 60, 100, 300, 800];
const NEAR = [0, 1, 3, 5, 7, 20];
const all: HouseState[] = LEVELS.flatMap((level) =>
  PEOPLE.flatMap((residents) => NEAR.map((neighbours) => ({ level, residents, neighbours }))),
);

describe('the stage of a yard', () => {
  it('never falls when the level, the residents or the neighbours rise', () => {
    for (const h of all) {
      const at = yardStage(h);
      for (const more of [
        { ...h, level: h.level + 1 },
        { ...h, residents: h.residents + 30 },
        { ...h, neighbours: h.neighbours + 4 },
      ])
        expect(yardStage(more), JSON.stringify(more)).toBeGreaterThanOrEqual(at);
    }
  });

  it('reaches every stage, and no crowd makes a town plot of a level 1 house', () => {
    expect(new Set(all.map(yardStage)).size).toBe(5);
    for (const h of all.filter((h) => h.level === 1)) expect(yardStage(h)).toBeLessThanOrEqual(2);
  });

  it('leaves a house that is still going up on a bare plot', () => {
    for (const h of all) expect(yardStage({ ...h, finished: false })).toBe(0);
  });

  it('gives a town hall more forecourt the more and the richer its houses', () => {
    const town = (n: number, s: YardStage) => civicStage(Array<YardStage>(n).fill(s));
    expect(town(0, 4)).toBe(0);
    for (const s of [1, 4] as const)
      for (let n = 1; n < 30; n++) expect(town(n, s)).toBeGreaterThanOrEqual(town(n - 1, s));
    expect(town(20, 4)).toBeGreaterThan(town(20, 1));
    expect(town(20, 4)).toBe(4);
  });
});
