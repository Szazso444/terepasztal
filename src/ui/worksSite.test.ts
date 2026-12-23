import { afterEach, describe, expect, it } from 'vitest';
import { setGameMode } from '../sim/gameMode';
import { rules } from '../sim/rules';
import { nearestDepot, worksSiteWords } from './worksSite';

const global = {};
const sites = (from: unknown) => ({ stores: { global, worksSupplier: () => from } });

describe('works beside a depot', () => {
  const was = rules.depotWorksReach;
  afterEach(() => {
    rules.depotWorksReach = was;
    setGameMode('normal');
  });

  it('says nothing while the rule is off, or outside Normal', () => {
    setGameMode('normal');
    rules.depotWorksReach = 0;
    expect(worksSiteWords(sites(global), 1, 1)).toBeNull();
    rules.depotWorksReach = 8;
    setGameMode('easy');
    expect(worksSiteWords(sites(global), 1, 1)).toBeNull();
  });
  it('tells a works on the stock from one a train has to serve', () => {
    setGameMode('normal');
    rules.depotWorksReach = 8;
    expect(worksSiteWords(sites(global), 1, 1)?.warn).toBe(false);
    expect(worksSiteWords(sites({}), 1, 1)?.warn).toBe(true);
    expect(worksSiteWords(sites(null), 1, 1)?.text).toContain('8');
  });
  it('shows the depot nearest the pointer', () => {
    const depot = (x: number) => ({ x, y: 0, def: { depot: true } });
    const stations = [depot(0), depot(20), { x: 15, y: 0, def: {} }];
    expect(nearestDepot({ stations }, 14, 0)).toBe(stations[1]);
    expect(nearestDepot({ stations: [] }, 0, 0)).toBeNull();
  });
});
