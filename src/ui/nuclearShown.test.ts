// The Nuclear Age's things against two age tables: with the age hidden none of them shows
// anywhere, and with every age shown all of them do (hiddenThings.test.ts covers the rest).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => vi.resetModules());

async function game(shown: boolean) {
  vi.doMock('../data/ages.json', async () => {
    const real = (await vi.importActual<{ default: { hidden?: boolean }[] }>('../data/ages.json'))
      .default;
    return { default: real.map((a, i) => ({ ...a, hidden: !shown && (i === 3 || a.hidden) })) };
  });
  return {
    ...(await import('./ageNews')),
    ...(await import('./buildBar')),
    ...(await import('./guideContent')),
    ...(await import('./resourceOrder')),
    ...(await import('./marketView')),
    ...(await import('./tileTooltip')),
    ...(await import('./tooltipContent')),
    ...(await import('../world/tiles')),
    ...(await import('../sim/unlocks')),
  };
}

const KEYS = [
  'station:uranium_mine',
  'works:fuel_works',
  'works:reactor',
  'loco:atomic_loco',
  'wagon:flask_wagon',
  'wagon:reactor_cask_wagon',
  'wagon:heavy_water_tanker',
  'wagon:panorama_coach',
  'cargo:uranium',
  'cargo:fuel_rod',
] as const;
const NAMES = ['Uranium Mine', 'Fuel Works', 'Reactor', 'Atomovoz', 'Fuel Rods', 'Atomic engines'];

describe.each([false, true])('the Nuclear Age, shown: %s', (shown) => {
  it(`${shown ? 'offers' : 'keeps back'} all its things`, async () => {
    const g = await game(shown);
    for (const key of KEYS) {
      expect(g.opensIn(key), key).toBe(3);
      expect(g.isOpen(key, { tier: 3 }), key).toBe(shown);
      expect(g.isOpen(key, { tier: 2 }), key).toBe(false);
    }
    const bar = g.buildCatalog(() => true).flatMap((c) => g.modeItems(c).map((i) => i.key));
    for (const key of ['station:uranium_mine', 'building:fuel_works', 'building:reactor'])
      expect(bar.includes(key), key).toBe(shown);
    const news = g.ageNews(3);
    const ids = [...news.stations, ...news.works, ...news.locos, ...news.wagons].map((d) => d.id);
    for (const key of KEYS.filter((k) => !k.startsWith('cargo:')))
      expect(ids.includes(key.split(':')[1]), key).toBe(shown);
    const resources = g.barGroups(5, () => 1).flat();
    for (const id of ['uranium', 'fuel_rod']) {
      expect(resources.includes(id), id).toBe(shown);
      expect(g.tradable({ id }), id).toBe(shown);
    }
    expect(g.tileGoods(g.Terrain.Rock).some((t) => t.id === 'uranium_mine')).toBe(shown);
    const wagon =
      JSON.stringify(g.vehicleTip('steel_hopper', [])) + JSON.stringify(g.vehicleTip('boxcar', []));
    for (const id of ['uranium', 'fuel_rod']) expect(wagon.includes(id), id).toBe(shown);
    const words = g.guidePages().map(g.pageWords).join('\n');
    for (const name of NAMES) expect(words.includes(name.toLowerCase()), name).toBe(shown);
  });
});
