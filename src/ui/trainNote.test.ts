import { describe, expect, it, vi } from 'vitest';
import { MAX_DWELL_FULL } from '../sim/trains';
import { trainNote, type NoteEnv, type NoteFacts } from './trainNote';
import { rules } from '../sim/rules';
import { carriedOf, firstLineStops, loadable, runsEmpty } from './depotView';
import { content } from '../data/content';
import { defaultStop } from '../sim/trains';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const BULK = ['wood', 'wheat', 'wire'];
const MINERALS = ['coal', 'stone', 'iron'];
const wagon = (accepts: string[], cargo: string | null = null, amount = 0) => ({
  cargo,
  amount,
  level: 1,
  def: { capacity: 9, accepts },
});
/** Station 1 makes wheat at `rate` a game second; station 2 makes nothing. */
const env = (rate = 0.01): NoteEnv => ({
  produced: (id) => (id === 1 ? ['wheat'] : []),
  stored: () => 0,
  perSecond: (id) => (id === 1 ? rate : 0),
});
const facts = (over: Partial<NoteFacts>): NoteFacts => ({
  state: 'moving',
  wagons: [wagon(BULK)],
  stateTime: 0,
  route: [1, 2],
  hereId: null,
  stop: null,
  ...over,
});

describe('a train that can never load says why', () => {
  it('names the cargo when no wagon takes what the route makes', () => {
    const n = trainNote(facts({ wagons: [wagon(MINERALS), wagon(MINERALS)] }), env());
    expect(n?.tone).toBe('warn');
    expect(n?.text).toMatch(/wheat/i);
  });
  it('says it for a train with no wagons at all', () => {
    expect(trainNote(facts({ wagons: [] }), env())?.tone).toBe('warn');
  });
  it('is silent for a train with a wagon that carries it, or one that carries goods already', () => {
    expect(trainNote(facts({}), env())).toBeNull();
    expect(trainNote(facts({ wagons: [wagon(MINERALS, 'coal', 5)] }), env())).toBeNull();
  });
  it('is silent on a route that makes nothing', () => {
    expect(trainNote(facts({ route: [2, 2], wagons: [wagon(MINERALS)] }), env())).toBeNull();
  });
});

describe('a loading train says how full it is and when it leaves', () => {
  const loading = (over: Partial<NoteFacts> = {}) =>
    facts({
      state: 'loading',
      hereId: 1,
      stop: { waitFull: true, load: 'auto', maxDwell: 0 },
      wagons: [wagon(BULK, 'wheat', 3), wagon(BULK, 'wheat', 1)],
      ...over,
    });
  it('shows the fill, as a share of the wagons that can take the cargo', () => {
    const n = trainNote(loading(), env());
    expect(n?.tone).toBe('info');
    expect(n?.fill).toBeCloseTo(4 / 18);
    expect(n?.text).toContain('4/18');
  });
  it('leaves at the sooner of "full" and the wait limit', () => {
    // filling 14 units at 0.01 a second takes 1400 s: longer than the limit, which is what counts
    const slow = trainNote(loading({ stateTime: 40 }), env(0.01));
    expect(slow?.text).toContain(String(Math.round(((MAX_DWELL_FULL - 40) / 240) * 24)));
    const fast = trainNote(loading(), env(10));
    expect(fast?.text).not.toBe(slow?.text);
  });
  it('a stop that does not wait for full says no leaving time', () => {
    const n = trainNote(loading({ stop: { waitFull: false, load: 'auto', maxDwell: 0 } }), env());
    expect(n?.text).not.toMatch(/leaves|indul/);
  });
  it('a first line stop waits half the day it waited, and keeps a limit the player set', () => {
    const [a, b] = firstLineStops([defaultStop(1), { ...defaultStop(2), maxDwell: 30 }]);
    expect(a.maxDwell).toBe(rules.firstTrainWaitSeconds);
    expect(b.maxDwell).toBe(30);
    expect(rules.firstTrainWaitSeconds).toBeLessThan(MAX_DWELL_FULL);
  });
});

describe('the Depot knows what the wagons carry', () => {
  it('lists the goods of a stop a wagon takes, and none for a wagon that cannot', () => {
    expect(carriedOf(BULK, ['wheat'])).toEqual(['wheat']);
    expect(carriedOf(MINERALS, ['wheat'])).toEqual([]);
  });
  it('asks only when goods are made and nothing carries them', () => {
    expect(runsEmpty([MINERALS], ['wheat'])).toBe(true);
    expect(runsEmpty([], ['wheat'])).toBe(true);
    expect(runsEmpty([BULK], ['wheat'])).toBe(false);
    expect(runsEmpty([MINERALS], [])).toBe(false);
  });
  it('a wagon with no hold carries nothing, whatever its body is listed under', () => {
    expect(loadable({ accepts: BULK, capacity: 0 })).toEqual([]);
    expect(loadable({ accepts: BULK, capacity: 12, service: 'coal' })).toEqual([]);
    expect(loadable({ accepts: BULK, capacity: 12 })).toEqual(BULK);
    // a train of maintenance wagons alone leaves the wheat behind
    expect(runsEmpty([loadable({ accepts: BULK, capacity: 0 })], ['wheat'])).toBe(true);
  });
  it('no wagon of the game without a hold is said to carry goods', () => {
    for (const w of content.wagons) {
      if (w.capacity > 0 && !w.service) continue;
      expect(carriedOf(loadable(w), w.accepts ?? []), w.id).toEqual([]);
    }
  });
});

describe('a held train names the one it waits behind', () => {
  const by =
    (list: { id: number; name: string; state: string; blocked?: boolean }[]) => (id: number) =>
      list.find((x) => x.id === id) as never;
  const held = { id: 2, state: 'moving', blocked: true, blockedBy: 1, claimBlocker: null } as never;

  it('says whom, and that it loads, when the train ahead is loading', async () => {
    const { behindOf } = await import('./trainNote');
    const b = behindOf(held, by([{ id: 1, name: 'T1', state: 'loading' }]));
    expect(b).toEqual({ name: 'T1', loading: true });
    const n = trainNote(facts({ route: [], behind: b }), env());
    expect(n?.text).toMatch(/T1/);
    expect(n?.text).not.toBe(
      trainNote(facts({ route: [], behind: { name: 'T1', loading: false } }), env())?.text,
    );
  });
  it('names the claim holder when no train is directly in front', async () => {
    const { behindOf } = await import('./trainNote');
    const t = { id: 2, state: 'moving', blocked: true, blockedBy: null, claimBlocker: 3 } as never;
    expect(behindOf(t, by([{ id: 3, name: 'T3', state: 'moving' }]))).toEqual({
      name: 'T3',
      loading: false,
    });
  });
  it('says nothing of a train that is not held, or whose holder is unknown', async () => {
    const { behindOf } = await import('./trainNote');
    const free = {
      id: 2,
      state: 'moving',
      blocked: false,
      blockedBy: 1,
      claimBlocker: null,
    } as never;
    expect(behindOf(free, by([{ id: 1, name: 'T1', state: 'loading' }]))).toBeNull();
    expect(behindOf(held, by([]))).toBeNull();
  });
});
