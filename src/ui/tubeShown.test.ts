// The Tube's things against two age tables: with the Hyper Age hidden none of them shows, and
// with it shown they are offered (hiddenThings.test.ts covers the age itself).
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => vi.resetModules());

async function game(shown: boolean) {
  vi.doMock('../data/ages.json', async () => {
    const real = (
      await vi.importActual<{ default: { id: string; hidden?: boolean }[] }>('../data/ages.json')
    ).default;
    return { default: real.map((a) => ({ ...a, hidden: a.id === 'hyper' ? !shown : a.hidden })) };
  });
  return {
    ...(await import('./ageNews')),
    ...(await import('./buildBar')),
    ...(await import('./guideContent')),
    ...(await import('../sim/unlocks')),
  };
}

const KEYS = [
  'line:hyperloop',
  'station:tube_terminal',
  'loco:hyperloop_pod',
  'wagon:hyperloop_car',
  'wagon:hyperloop_freight',
] as const;
const NAMES = ['hyperloop tube', 'tube terminal', 'pod car', 'long-distance'];

it('brings no long-distance travellers while hidden', async () => {
  const g = await game(false);
  const { boostTravellers } = await import('../sim/tube');
  const { simWorld, station } = await import('../testing/simWorld');
  const w = simWorld({ terrain: 'grass', size: 96 });
  w.builder.free = true;
  station(w, 'tube_terminal', 4, 20);
  for (let x = 3; x < 80; x++)
    w.builder.placeTrack(x, 20, { kind: 'straight', cls: 'hyperloop' }, 1);
  const halts = [12, 70].map((x) => station(w, 'station', x, 21));
  boostTravellers(w.track, w.builder.stations, () => true);
  expect(halts.map((s) => s.travellerMul)).toEqual([1, 1]);
  expect(g.inGame('line:hyperloop')).toBe(false);
});

describe.each([false, true])('the Tube, shown: %s', (shown) => {
  it(`${shown ? 'offers' : 'keeps back'} all its things`, async () => {
    const g = await game(shown);
    for (const key of KEYS) {
      expect(g.opensIn(key), key).toBe(5);
      expect(g.isOpen(key, { tier: 5 }), key).toBe(shown);
      expect(g.isOpen(key, { tier: 4 }), key).toBe(false);
    }
    const bar = g.buildCatalog(() => true).flatMap((c) => g.modeItems(c).map((i) => i.key));
    for (const key of [
      'station:tube_terminal',
      'track:straight_hyperloop',
      'track:crossing_hyperloop_maglev',
    ])
      expect(bar.includes(key), key).toBe(shown);
    const news = g.ageNews(5);
    const ids = [...news.stations, ...news.locos, ...news.wagons].map((d) => d.id);
    for (const key of KEYS.slice(1)) expect(ids.includes(key.split(':')[1]), key).toBe(shown);
    if (!shown) {
      const words = g.guidePages().map(g.pageWords).join('\n').toLowerCase();
      for (const name of NAMES) expect(words, name).not.toContain(name);
    }
  });
});
