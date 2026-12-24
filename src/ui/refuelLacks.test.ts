import { describe, expect, it } from 'vitest';
import type { ResourceStore } from '../sim/stores';
import type { Train } from '../sim/trains';
import { refuelLacks } from './refuelLacks';

const train = (coal: number) =>
  ({ coalCap: 50, coal, oilCap: 0, oil: 0, waterCap: 0, water: 0 }) as unknown as Train;
const store = (coal: number) =>
  ({ get: (id: string) => (id === 'coal' ? coal : 0) }) as unknown as ResourceStore;

describe('refuelLacks', () => {
  it('names a good exactly when the stock cannot cover every tank that draws on it', () => {
    const shared = store(150);
    expect(refuelLacks([train(0)], () => shared)).toEqual({});
    expect(refuelLacks([train(0), train(0)], () => shared)).toEqual({ coal: 50 });
    expect(refuelLacks([train(50)], () => null)).toEqual({});
    expect(refuelLacks([train(40)], () => null)).toEqual({ coal: 20 });
  });
});
