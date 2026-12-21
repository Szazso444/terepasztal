import { describe, expect, it, vi } from 'vitest';
import { STR, setLanguage } from '../strings';
import { namesRich } from './resTokens';
import { defaultStop, type StopPlan } from '../sim/trains';
import { clampToRange, stepNumber } from './kit';
import {
  CHECK_GATE_MS,
  CHECK_MS,
  CHECK_REFUSED_MS,
  DWELL_BIG_STEP,
  DWELL_RANGE,
  DWELL_STEP,
  MAX_DWELL,
  appendStop,
  checkLifetime,
  clickedCount,
  copiesLike,
  dispatchModes,
  draftHolds,
  editorSignature,
  foldStock,
  gateShown,
  haulShare,
  haulTone,
  likeNotice,
  locoStats,
  moveStopUp,
  movedPick,
  pruneToFree,
  refusalAt,
  removeStopAt,
  routeRuns,
  routeText,
  serviceResource,
  setPicked,
  staleGate,
  stateText,
  stateTone,
  stationRow,
  stockGroups,
  stockOrder,
  stopSummary,
  stripCars,
  trainRowText,
  trainsByDepot,
  trainsHomeAt,
  trainsShown,
  wagonSizeLine,
  wagonStats,
  type GateAnswer,
  type StationInput,
  type TrainRowInput,
} from './depotView';

// the kit's controls play a sound when pressed; the context that plays it is a browser's
vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

const row = (o: Partial<TrainRowInput> = {}): TrainRowInput => ({
  locoNames: ['Rocket'],
  wagonCount: 3,
  mode: 'schedule',
  routeNames: ['Quarry', 'Farm'],
  state: 'moving',
  blocked: false,
  next: 'Farm',
  cargoUnits: 24.4,
  weight: 31.6,
  power: 40,
  message: '',
  ...o,
});

describe('the modes the Depot offers', () => {
  it('has Maintenance only for a consist with the wagon', () => {
    expect(dispatchModes(false)).not.toContain('maintenance');
    expect(dispatchModes(true)).toEqual([...dispatchModes(false), 'maintenance']);
  });

  it('says what each of them does, under its own name', () => {
    for (const m of dispatchModes(true)) {
      expect(STR.depot.routeMode[m], m).toBeTruthy();
      expect(STR.depot.routeHint[m], m).toBeTruthy();
    }
  });
});

describe('a train in the list', () => {
  it('names its engines, wagons and route on one line', () => {
    const t = trainRowText(row({ locoNames: ['Rocket', 'Class 08'], wagonCount: 1 }));
    expect(t.consist).toBe('Rocket + Class 08 + 1 wagon · Quarry > Farm');
    expect(trainRowText(row()).consist).toBe('Rocket + 3 wagons · Quarry > Farm');
  });

  it('says how it picks its stops when it is not on a schedule', () => {
    expect(routeText('freight', ['A', 'B'])).toBe(STR.train.mode.freight);
    expect(trainRowText(row({ mode: 'contract' })).consist).toBe(
      `Rocket + 3 wagons · ${STR.train.mode.contract}`,
    );
    // a schedule with no stops leaves the route out
    expect(trainRowText(row({ routeNames: [] })).consist).toBe('Rocket + 3 wagons');
  });

  it('gives its state, the station it heads for, the load and what is aboard', () => {
    const t = trainRowText(row({ message: 'Loaded 24 coal' }));
    expect(t.status).toBe(`${STR.depot.state.moving} → Farm`);
    expect(t.load).toBe('32 / 40 t');
    expect(t.over).toBe(false);
    expect(t.aboard).toBe(`${STR.depot.cargo(24)} · Loaded 24 coal`);
    expect(t.tone).toBe('good');
  });

  it('leaves the arrow out with no station to head for, and flags overweight', () => {
    const t = trainRowText(row({ next: null, weight: 50 }));
    expect(t.status).toBe(STR.depot.state.moving);
    expect(t.over).toBe(true);
    expect(t.aboard).toBe(STR.depot.cargo(24));
  });

  it('reads a train held behind another as held, in amber', () => {
    expect(stateText('moving', true)).toBe(STR.depot.state.held);
    expect(stateTone('moving', true)).toBe('warn');
    // blocked means nothing for a train that is not moving
    expect(stateText('loading', true)).toBe(STR.depot.state.loading);
  });

  it('colours every state the game has', () => {
    const states = Object.keys(STR.depot.state).filter((s) => s !== 'held');
    expect(states.length).toBeGreaterThan(8);
    for (const s of states) expect(['', 'good', 'info', 'warn', 'bad']).toContain(stateTone(s));
    for (const s of ['noRoute', 'stranded', 'noFuel', 'noPower', 'overweight'])
      expect(stateTone(s)).toBe('bad');
    expect(stateTone('waiting')).toBe('warn');
    expect(stateTone('loading')).toBe('info');
    expect(stateTone('idle')).toBe('');
    // a state the table does not know shows as it is
    expect(stateText('somethingNew')).toBe('somethingNew');
  });
});

describe('the haul meter', () => {
  it('fills with the weight over what the engines can haul, never past full', () => {
    expect(haulShare(20, 40)).toBe(0.5);
    expect(haulShare(80, 40)).toBe(1);
    expect(haulShare(0, 40)).toBe(0);
    // engines that haul nothing: any weight is over
    expect(haulShare(5, 0)).toBe(1);
    expect(haulShare(0, 0)).toBe(0);
  });

  it('turns amber near the limit and red over it', () => {
    expect(haulTone(20, 40)).toBe('');
    expect(haulTone(34, 40)).toBe('');
    expect(haulTone(35, 40)).toBe('warn');
    expect(haulTone(40, 40)).toBe('warn');
    expect(haulTone(41, 40)).toBe('bad');
    expect(haulTone(1, 0)).toBe('bad');
  });
});

describe('the free stock, by model', () => {
  const tub = (uid: number, level = 1) => ({ uid, defId: 'mine_tub', level });

  it('makes one row of the copies of a model, and says how many are in the draft', () => {
    const [g, ...rest] = stockGroups([tub(1), tub(2), tub(3)], [2]);
    expect(rest).toEqual([]);
    expect(g.uids).toEqual([1, 2, 3]);
    expect(g.picked).toBe(1);
  });

  it('keeps copies of different levels apart, as they differ', () => {
    const rows = stockGroups([tub(1), tub(2, 3), tub(3)], [2]);
    expect(rows.map((g) => [g.level, g.uids, g.picked])).toEqual([
      [1, [1, 3], 0],
      [3, [2], 1],
    ]);
  });

  it('keeps a copy fitted with in-cab signalling apart: it works where the others do not', () => {
    const rows = stockGroups(
      [
        { uid: 1, defId: 'f7', level: 1 },
        { uid: 2, defId: 'f7', level: 1, inCab: true },
      ],
      [],
    );
    expect(rows.map((g) => [g.inCab, g.uids])).toEqual([
      [false, [1]],
      [true, [2]],
    ]);
  });

  it('holds nothing for a stock with nothing free', () => {
    expect(stockGroups([], [1, 2])).toEqual([]);
  });

  it('reads what can roll out first, by name, the higher level first, whatever is picked', () => {
    const rows = [
      { level: 1, name: 'Zebra', barred: false },
      { level: 1, name: 'Alpha', barred: true },
      { level: 1, name: 'Mule', barred: false },
      { level: 4, name: 'Mule', barred: false },
    ];
    const order = stockOrder(rows, (r) => r).map((r) => `${r.name} ${r.level}`);
    expect(order).toEqual(['Mule 4', 'Mule 1', 'Zebra 1', 'Alpha 1']);
  });
});

describe('what cannot roll out of this depot', () => {
  const line = (name: string, reason: string | null, picked = 0) => ({
    g: { name, picked },
    reason,
  });
  const names = (l: { g: { name: string } }[]) => l.map((x) => x.g.name);
  const lines = [line('A', null), line('B', 'other gauge'), line('C', 'other gauge')];

  it('folds under one line, and says what it folded', () => {
    const f = foldStock(lines, false);
    expect(names(f.shown)).toEqual(['A']);
    expect(f.folded).toBe(2);
    expect(f.reason).toBe('other gauge');
  });

  it('shows every row when it is opened, and still counts them', () => {
    const f = foldStock(lines, true);
    expect(names(f.shown)).toEqual(['A', 'B', 'C']);
    expect(f.folded).toBe(2);
  });

  it('gives no reason when the rows folded have different ones', () => {
    const f = foldStock([line('A', 'too big'), line('B', 'other gauge')], false);
    expect(f.reason).toBeNull();
  });

  it('leaves out a model in the train: it has to be seen to come off', () => {
    const f = foldStock([line('A', 'other gauge', 2), line('B', 'other gauge')], false);
    expect(names(f.shown)).toEqual(['A']);
    expect(f.folded).toBe(1);
  });

  it('folds nothing where everything can roll out', () => {
    const f = foldStock([line('A', null)], false);
    expect(f.folded).toBe(0);
    expect(f.reason).toBeNull();
  });
});

describe('building a train like another', () => {
  const tub = (uid: number, level = 1) => ({ uid, defId: 'mine_tub', level });
  const wanted = (level: number) => ({ defId: 'mine_tub', level });
  const engine = (uid: number, level: number, inCab = false) => ({
    uid,
    defId: 'f7',
    level,
    inCab,
  });

  it('finds a free copy of each vehicle, in the order of the train', () => {
    const free = [{ uid: 1, defId: 'rocket', level: 1 }, tub(2)];
    expect(copiesLike([wanted(1), { defId: 'rocket', level: 1 }], free)).toEqual({
      uids: [2, 1],
      missing: [],
      differ: [],
    });
  });

  it('uses each copy once, and names the vehicles it found none for', () => {
    const r = copiesLike([wanted(1), wanted(1), wanted(1)], [tub(1), tub(2)]);
    expect(r.uids).toEqual([1, 2]);
    expect(r.missing).toEqual(['mine_tub']);
  });

  it('takes the copy nearest in level, and says when it is not the same', () => {
    expect(copiesLike([wanted(3)], [tub(1, 1), tub(2, 4), tub(3, 3)])).toMatchObject({
      uids: [3],
      differ: [],
    });
    expect(copiesLike([wanted(3)], [tub(1, 1), tub(2, 4)])).toMatchObject({
      uids: [2],
      differ: ['mine_tub'],
    });
  });

  it('keeps the in-cab fitting where a fitted copy is free, ahead of the level', () => {
    const fitted = { defId: 'f7', level: 3, inCab: true };
    const r = copiesLike([fitted], [engine(1, 3), engine(2, 1, true)]);
    expect(r.uids).toEqual([2]);
    // the fitting is kept, the level is not: it says so
    expect(r.differ).toEqual(['f7']);
  });

  it('says so when no fitted copy is free', () => {
    const r = copiesLike([{ defId: 'f7', level: 1, inCab: true }], [engine(1, 1)]);
    expect(r).toMatchObject({ uids: [1], differ: ['f7'], missing: [] });
  });

  it('does not spend a fitted copy on a train that has none', () => {
    const r = copiesLike([{ defId: 'f7', level: 1 }], [engine(1, 1, true), engine(2, 1)]);
    expect(r).toMatchObject({ uids: [2], differ: [] });
  });

  it('never takes another model', () => {
    const r = copiesLike([wanted(1)], [{ uid: 1, defId: 'rocket', level: 1 }]);
    expect(r).toMatchObject({ uids: [], missing: ['mine_tub'] });
  });

  const names: Record<string, string> = { mine_tub: 'Mine Tub', f7: 'EMD F7' };
  const nameOf = (id: string) => names[id];

  it('says which vehicles are not free, and how many of each', () => {
    const said = likeNotice({ missing: ['mine_tub', 'f7', 'mine_tub'], differ: [] }, nameOf);
    expect(said).toBe(STR.depot.likeMissing('Mine Tub ×2, EMD F7'));
  });

  it('says which vehicles differ, beside those not free', () => {
    const said = likeNotice({ missing: ['mine_tub'], differ: ['f7'] }, nameOf);
    expect(said).toBe(`${STR.depot.likeMissing('Mine Tub')} · ${STR.depot.likeDiffers('EMD F7')}`);
  });

  it('says nothing of a train that came out alike', () => {
    expect(likeNotice({ missing: [], differ: [] }, nameOf)).toBeNull();
  });
});

describe('whether a press would lose the draft', () => {
  const empty = { picks: 0, stops: 0, name: '', routeMode: 'auto' };

  it('holds nothing as it stands after a dispatch', () => {
    expect(draftHolds(empty)).toBe(false);
    expect(draftHolds({ ...empty, name: '   ' })).toBe(false);
  });

  it('holds anything the player has set', () => {
    expect(draftHolds({ ...empty, picks: 1 })).toBe(true);
    expect(draftHolds({ ...empty, stops: 2 })).toBe(true);
    expect(draftHolds({ ...empty, name: 'Coal' })).toBe(true);
    expect(draftHolds({ ...empty, routeMode: 'freight' })).toBe(true);
  });
});

describe('the route as it will run', () => {
  it('is the automatic one for a custom list of under two stops', () => {
    expect(routeRuns('custom', 0)).toBe('auto');
    expect(routeRuns('custom', 1)).toBe('auto');
  });

  it('is the custom list from two stops on', () => {
    expect(routeRuns('custom', 2)).toBe('custom');
  });

  it('is what was chosen for any other mode, whatever the list holds', () => {
    expect(routeRuns('auto', 0)).toBe('auto');
    expect(routeRuns('freight', 0)).toBe('freight');
  });

  it('the automatic one of a train of maintenance machines is looking after the track', () => {
    expect(routeRuns('auto', 0, true)).toBe('maintenance');
    expect(routeRuns('custom', 1, true)).toBe('maintenance');
    // a list of stops, or a mode picked by hand, stands
    expect(routeRuns('custom', 2, true)).toBe('custom');
    expect(routeRuns('freight', 0, true)).toBe('freight');
  });
});

describe('the stepper of a stock row', () => {
  const uids = [10, 11, 12];

  it('adds the next free copy, after what is already picked', () => {
    expect(setPicked([5], uids, 1, 4)).toEqual({ list: [5, 10], full: false });
    expect(setPicked([5, 10], uids, 2, 4)).toEqual({ list: [5, 10, 11], full: false });
  });

  it('takes the copy picked last off first, and keeps the order of the rest', () => {
    expect(setPicked([10, 5, 12, 11], uids, 1, 16)).toEqual({ list: [10, 5], full: false });
    expect(setPicked([10, 5], uids, 0, 16)).toEqual({ list: [5], full: false });
  });

  it('stops at the free copies, without calling the list full', () => {
    expect(setPicked([10, 11, 12], uids, 9, 16)).toEqual({ list: [10, 11, 12], full: false });
    expect(setPicked([], uids, 9, 16)).toEqual({ list: [10, 11, 12], full: false });
    expect(setPicked([10], uids, -3, 16)).toEqual({ list: [], full: false });
  });

  it('stops at the limit of the list, and says it was full', () => {
    expect(setPicked([1, 2, 3], uids, 2, 4)).toEqual({ list: [1, 2, 3, 10], full: true });
    expect(setPicked([1, 2, 3, 4], uids, 1, 4)).toEqual({ list: [1, 2, 3, 4], full: true });
    // a pick can always come off a full list
    expect(setPicked([1, 2, 3, 10], uids, 0, 4)).toEqual({ list: [1, 2, 3], full: false });
  });

  it('does not change the list it is given', () => {
    const list = [10];
    setPicked(list, uids, 3, 16);
    setPicked(list, uids, 0, 16);
    expect(list).toEqual([10]);
  });

  it('takes a click on a row for one more, and one fewer once every copy is picked', () => {
    expect(clickedCount({ uids, picked: 0 })).toBe(1);
    expect(clickedCount({ uids, picked: 2 })).toBe(3);
    expect(clickedCount({ uids, picked: 3 })).toBe(2);
    // the single copy a row used to toggle still does
    expect(clickedCount({ uids: [1], picked: 1 })).toBe(0);
  });
});

describe('the consist strip', () => {
  const stock: Record<number, { defId: string; level: number }> = {
    1: { defId: 'rocket', level: 1 },
    2: { defId: 'mav490', level: 2 },
    7: { defId: 'mine_tub', level: 1 },
    8: { defId: 'narrow_box', level: 3 },
  };
  const order = (locos: number[], wagons: number[]) =>
    stripCars(locos, wagons, (u) => stock[u]).map((c) => c.uid);

  it('shows the engines as picked, then the wagons as picked', () => {
    expect(order([2, 1], [8, 7])).toEqual([2, 1, 8, 7]);
    expect(stripCars([1], [7], (u) => stock[u])).toEqual([
      { uid: 1, defId: 'rocket', level: 1, loco: true },
      { uid: 7, defId: 'mine_tub', level: 1, loco: false },
    ]);
  });

  it('leaves out a pick that has left the stock', () => {
    expect(order([1, 99], [7])).toEqual([1, 7]);
  });

  it('is empty with nothing picked', () => {
    expect(order([], [])).toEqual([]);
  });

  it('moves a pick along the list, stopping at either end', () => {
    expect(movedPick([1, 2, 3], 3, 0)).toEqual([3, 1, 2]);
    expect(movedPick([1, 2, 3], 1, 1)).toEqual([2, 1, 3]);
    expect(movedPick([1, 2, 3], 2, -1)).toEqual([2, 1, 3]);
    expect(movedPick([1, 2, 3], 2, 9)).toEqual([1, 3, 2]);
  });

  it('leaves the list as it is for what is not in it', () => {
    expect(movedPick([1, 2], 9, 0)).toEqual([1, 2]);
  });
});

describe('the trains of a depot', () => {
  const trains = [
    { name: 'A', home: 1 },
    { name: 'B', home: 2 },
    { name: 'C', home: 1 },
    { name: 'D', home: null },
  ];
  const names = (l: { name: string }[]) => l.map((t) => t.name);
  const depots = [
    { id: 2, name: 'Narrow' },
    { id: 1, name: 'Main' },
  ];

  it('lists the trains of the depot chosen, in the order of the fleet', () => {
    expect(names(trainsShown(trains, 'here', 1))).toEqual(['A', 'C']);
    expect(names(trainsShown(trains, 'here', 2))).toEqual(['B']);
    expect(trainsShown(trains, 'here', 3)).toEqual([]);
  });

  it('lists every train under All', () => {
    expect(names(trainsShown(trains, 'all', 1))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('lists every train when there is no depot to choose', () => {
    expect(names(trainsShown(trains, 'here', null))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('groups all the trains by depot, in the order of the depots, those of none last', () => {
    expect(trainsByDepot(trains, depots).map((g) => [g.title, names(g.trains)])).toEqual([
      ['Narrow', ['B']],
      ['Main', ['A', 'C']],
      [STR.depot.noHome, ['D']],
    ]);
  });

  it('counts the trains of a depot from where each belongs', () => {
    const homes = [1, 2, 1, null];
    expect(trainsHomeAt(homes, 1)).toBe(2);
    expect(trainsHomeAt(new Map([[{}, 2]]).values(), 2)).toBe(1);
    expect(trainsHomeAt(homes, 9)).toBe(0);
  });

  it('gives no head to a depot with no train', () => {
    const groups = trainsByDepot([{ home: 1 }], depots);
    expect(groups.map((g) => g.depotId)).toEqual([1]);
  });

  it('puts a train of a depot not on the list with those of none', () => {
    const groups = trainsByDepot([{ home: 9 }], depots);
    expect(groups.map((g) => g.title)).toEqual([STR.depot.noHome]);
  });
});

describe('the gates in the depot bar', () => {
  const answer = (at: number, lifetime: number): GateAnswer => ({ at, lifetime, reason: null });

  it('says a train can leave, or that it cannot and why', () => {
    expect(gateShown(answer(0, 1)).tone).toBe('ok');
    const shut = gateShown({ at: 0, lifetime: 1, reason: 'No track at the gates' });
    expect(shut).toEqual({
      text: STR.depot.gateShut,
      tone: 'bad',
      why: 'No track at the gates',
    });
  });

  it('shows nothing until the gate has been asked about', () => {
    expect(gateShown(undefined)).toEqual({ text: '', tone: '', why: '' });
  });

  it('asks about a depot it has no answer for before any other', () => {
    const answers = new Map([[1, answer(0, 10)]]);
    expect(staleGate([1, 2], answers, 50)).toBe(2);
  });

  it('asks about the answer that ran out longest ago, one at a time', () => {
    const answers = new Map([
      [1, answer(0, 40)],
      [2, answer(0, 10)],
    ]);
    expect(staleGate([1, 2], answers, 50)).toBe(2);
    expect(staleGate([1, 2], answers, 20)).toBe(2);
  });

  it('asks nothing while every answer stands', () => {
    const answers = new Map([[1, answer(0, 40)]]);
    expect(staleGate([1], answers, 39)).toBeNull();
    expect(staleGate([], answers, 39)).toBeNull();
  });
});

describe('what refuses a train at the depot chosen', () => {
  const main = { id: 1, name: 'Main' };

  it('is what the game answers', () => {
    expect(refusalAt({ reason: 'Too heavy', depot: main }, main)).toBe('Too heavy');
    expect(refusalAt({ reason: 'Too heavy', depot: null }, null)).toBe('Too heavy');
  });

  it('is nothing for a train that goes from there', () => {
    expect(refusalAt({ reason: null, depot: main }, main)).toBeNull();
  });

  it('names the depot chosen when the consist would go from another one', () => {
    const answer = { reason: null, depot: { id: 2 } };
    expect(refusalAt(answer, main)).toBe(STR.fleet.wrongDepot('Main'));
  });

  it('does not quote the gates of a depot the train was not asked to leave', () => {
    const answer = { reason: 'Gate 9,9: a train stands on it', depot: { id: 2 } };
    expect(refusalAt(answer, main)).toBe(STR.fleet.wrongDepot('Main'));
  });

  it('has nothing against a train when no depot is chosen', () => {
    expect(refusalAt({ reason: null, depot: main }, null)).toBeNull();
  });
});

describe('the picks of a draft that are still free', () => {
  it('keeps what is free, in the order picked, and drops what has left the stock', () => {
    expect(pruneToFree([5, 2, 9, 3], [1, 2, 3, 5])).toEqual([5, 2, 3]);
    expect(pruneToFree([5, 2], [])).toEqual([]);
    expect(pruneToFree([], [1, 2])).toEqual([]);
  });

  it('does not change the lists it is given', () => {
    const picks = [1, 2];
    pruneToFree(picks, [2]);
    expect(picks).toEqual([1, 2]);
  });
});

describe('how long the answer to "would it roll out?" stands', () => {
  const gate = { x: 1, y: 2 };

  it('asks again soon after a go', () => {
    expect(checkLifetime({ gate, routeFailed: false })).toBe(CHECK_MS);
  });

  it('asks again at every refresh after a refusal that searched nothing', () => {
    expect(checkLifetime({ gate: null, routeFailed: false })).toBe(CHECK_GATE_MS);
    expect(CHECK_GATE_MS).toBeLessThan(500);
  });

  it('asks again rarely after a route that was searched for and not found', () => {
    expect(checkLifetime({ gate: null, routeFailed: true })).toBe(CHECK_REFUSED_MS);
    expect(CHECK_REFUSED_MS).toBeGreaterThan(CHECK_MS);
  });
});

describe('the lines of a vehicle in the stock', () => {
  const loco = { type: 'steam', size: 'medium', speed: 1.25, power: 130, crew: 3 };

  it('gives an engine its type, size, speed, power and crew at its level', () => {
    expect(locoStats(loco, 1)).toBe(
      `${STR.roster.type.steam} · ${STR.roster.size.medium} · ${STR.depot.speed} 1.3 · ${STR.depot.power} 130 t · ${STR.roster.crew} 3`,
    );
    expect(locoStats(loco, 1.08)).toContain(`${STR.depot.power} 140 t`);
    // no size on the entry: small, as the game reads it
    expect(locoStats({ ...loco, size: undefined }, 1)).toContain(STR.roster.size.small);
  });

  it('gives a wagon what it carries, its size, capacity and weight', () => {
    const wagon = { carries: 'mineral', size: 'small', capacity: 32, weight: 8 };
    expect(wagonStats(wagon, 1)).toBe(
      `${STR.roster.carries.mineral} · ${STR.roster.size.small} · 32u · 8t`,
    );
    expect(wagonStats(wagon, 1.16)).toContain('37u');
  });

  it('names a maintenance wagon by its role, not a cargo class', () => {
    const line = wagonStats(
      { carries: 'bulk', size: 'small', capacity: 0, weight: 8, maintenance: true },
      1,
    );
    expect(line).toContain(STR.depot.routeMode.maintenance);
    expect(line).not.toContain(STR.roster.carries.bulk);
  });

  it('shows no capacity on a wagon card for a wagon that holds nothing', () => {
    expect(wagonSizeLine(32, 8)).toBe(`${STR.roster.capacity} 32 · ${STR.depot.weight} 8 t`);
    expect(wagonSizeLine(0, 8)).toBe(`${STR.depot.weight} 8 t`);
  });

  it('gives a refuelling cart what it adds instead', () => {
    const cart = { carries: 'mineral', capacity: 0, weight: 8, service: 'coal', serviceCap: 120 };
    expect(wagonStats({ ...cart, service: 'coal' as const }, 1)).toBe(
      `${STR.depot.cartLine('coal', 120)} · 8t`,
    );
    expect(serviceResource('fuel')).toBe('oil');
    expect(serviceResource('battery')).toBe('power');
    expect(serviceResource('coal')).toBe('coal');
  });
});

describe('the stop list edits', () => {
  const stops = (): StopPlan[] => [defaultStop(1), defaultStop(2), defaultStop(3)];

  it('moves a stop up a place and leaves the first where it is', () => {
    const s = stops();
    expect(moveStopUp(s, 2)).toBe(true);
    expect(s.map((x) => x.stationId)).toEqual([1, 3, 2]);
    expect(moveStopUp(s, 0)).toBe(false);
    expect(moveStopUp(s, 9)).toBe(false);
    expect(s.map((x) => x.stationId)).toEqual([1, 3, 2]);
  });

  it('takes a stop out, or says there was none', () => {
    const s = stops();
    expect(removeStopAt(s, 1)).toBe(true);
    expect(s.map((x) => x.stationId)).toEqual([1, 3]);
    expect(removeStopAt(s, 5)).toBe(false);
    expect(removeStopAt(s, -1)).toBe(false);
    expect(s).toHaveLength(2);
  });

  it('adds a stop at the end with the stop the game defaults to', () => {
    const s = stops();
    const added = appendStop(s, 7);
    expect(s[3]).toBe(added);
    expect(added).toEqual(defaultStop(7));
  });

  it('keeps every whole second a stop could hold exactly as the field shows it', () => {
    for (let v = 0; v <= MAX_DWELL; v++) expect(clampToRange(v, DWELL_RANGE)).toBe(v);
    expect(MAX_DWELL).toBe(600);
  });

  it('moves a time by 15 s a press and by 5 s with Shift, from any second', () => {
    expect(DWELL_STEP).toBe(15);
    expect(DWELL_BIG_STEP).toBe(5);
    expect(stepNumber(0, 1, DWELL_RANGE)).toBe(15);
    expect(stepNumber(7, 1, DWELL_RANGE)).toBe(22);
    expect(stepNumber(7, 1, DWELL_RANGE, true)).toBe(12);
    expect(stepNumber(595, 1, DWELL_RANGE)).toBe(600);
    expect(stepNumber(3, -1, DWELL_RANGE)).toBe(0);
  });
});

describe('what a stop says it does', () => {
  it('is empty for a stop that only loads and unloads as asked', () => {
    expect(stopSummary({ ...defaultStop(1), waitFull: false, refuel: false })).toEqual([]);
  });

  it('lists every setting that is not the plain one, in a fixed order', () => {
    const s: StopPlan = {
      ...defaultStop(1),
      load: 'none',
      unload: 'all',
      pass: true,
      depart: 'reverse',
      minDwell: 30,
      maxDwell: 90,
    };
    expect(stopSummary(s)).toEqual([
      STR.depot.stopSum.loadNone,
      STR.depot.stopSum.unloadAll,
      STR.depot.stopSum.waitFull,
      STR.depot.stopSum.refuel,
      STR.depot.stopSum.pass,
      STR.depot.stopSum.departReverse,
      STR.depot.stopSum.atLeast(30),
      STR.depot.stopSum.leaveAfter(90),
    ]);
  });

  it('says a stop that unloads nothing and leaves forward', () => {
    const s: StopPlan = {
      ...defaultStop(1),
      waitFull: false,
      refuel: false,
      unload: 'none',
      depart: 'forward',
    };
    expect(stopSummary(s)).toEqual([STR.depot.stopSum.unloadNone, STR.depot.stopSum.departForward]);
  });
});

describe('the Add stop list', () => {
  const st = (o: Partial<StationInput> = {}): StationInput => ({
    id: 4,
    name: 'Quarry',
    produces: ['stone', 'iron'],
    refuelsFuel: false,
    refuelsWater: false,
    hasPlatform: true,
    ...o,
  });

  it('tags a station with what it produces and whether it refuels', () => {
    const goods = namesRich(['stone', 'iron']);
    expect(stationRow(st()).tags).toEqual([goods]);
    expect(stationRow(st({ refuelsFuel: true, refuelsWater: true })).tags).toEqual([
      goods,
      STR.depot.fuelTag,
      STR.depot.waterTag,
    ]);
  });

  it('shows a dash for a station that produces nothing', () => {
    expect(stationRow(st({ produces: [] })).tags).toEqual(['-']);
  });

  it('says why a station without platform track cannot be a stop', () => {
    const r = stationRow(st({ hasPlatform: false }));
    expect(r.hasPlatform).toBe(false);
    expect(r.tags.at(-1)).toBe(STR.station.noPlatform);
  });
});

describe('when the editor draws itself again', () => {
  const rows = [
    stationRow({
      id: 1,
      name: 'A',
      produces: [],
      refuelsFuel: false,
      refuelsWater: false,
      hasPlatform: true,
    }),
  ];

  it('is the same for the same stops and the same stations', () => {
    const s = [defaultStop(1), defaultStop(2)];
    expect(editorSignature(s, rows)).toBe(editorSignature([{ ...s[0] }, { ...s[1] }], rows));
  });

  it('changes with a stop edited or a station built', () => {
    const s = [defaultStop(1), defaultStop(2)];
    const base = editorSignature(s, rows);
    expect(editorSignature([{ ...s[0], minDwell: 15 }, s[1]], rows)).not.toBe(base);
    expect(editorSignature(s, [...rows, { ...rows[0], id: 2 }])).not.toBe(base);
    expect(editorSignature(s, [{ ...rows[0], hasPlatform: false }])).not.toBe(base);
    expect(editorSignature(s.slice(0, 1), rows)).not.toBe(base);
  });
});

describe('the stop list of a custom route', async () => {
  const view = await import('./depotView');
  const stops = (...ids: number[]): StopPlan[] => ids.map((id) => defaultStop(id));
  const ids = (s: StopPlan[]) => s.map((x) => x.stationId);

  it('a stop moves down as it moves up: the two are each other inverse, and the ends stay', () => {
    for (let i = 0; i < 4; i++) {
      const s = stops(1, 2, 3, 4);
      const moved = view.moveStopDown(s, i);
      expect(moved).toBe(i < 3);
      if (moved) {
        expect(view.moveStopUp(s, i + 1)).toBe(true);
        expect(ids(s)).toEqual([1, 2, 3, 4]);
      } else expect(ids(s)).toEqual([1, 2, 3, 4]);
    }
    expect(view.moveStopDown(stops(1, 2), -1)).toBe(false);
    expect(view.moveStopDown(stops(1, 2), 5)).toBe(false);
  });

  it('a depot stop does not wait for full wagons; any other stop still does', () => {
    expect(view.newStop(1, true).waitFull).toBe(false);
    expect(view.newStop(2, false).waitFull).toBe(true);
    const s: StopPlan[] = [];
    view.appendStop(s, 7, true);
    view.appendStop(s, 8);
    expect(s.map((x) => x.waitFull)).toEqual([false, true]);
  });
});

describe('a gate a train has just rolled out of', async () => {
  const view = await import('./depotView');
  const busy = (x: number, y: number) => STR.compat.gateBusy(x, y);

  it('is told as in use, not as a failure, when only standing trains hold it', () => {
    expect(view.onlyBusyGates(busy(81, 79))).toBe(true);
    expect(view.onlyBusyGates(`${busy(81, 79)} · ${busy(82, 79)}`)).toBe(true);
    expect(view.onlyBusyGates(null)).toBe(false);
    expect(view.onlyBusyGates(STR.fleet.needTwoStops)).toBe(false);
    // a gate with no track beyond it is not in use, and does not turn a standing train red
    expect(view.onlyBusyGates(`${STR.compat.gateStub(78, 79)} · ${busy(81, 79)}`)).toBe(true);
    expect(view.onlyBusyGates(STR.compat.gateStub(78, 79))).toBe(false);
    // one gate busy, another with a real fault: the red stays
    expect(view.onlyBusyGates(`${busy(81, 79)} · ${STR.fleet.needTwoStops}`)).toBe(false);
    const shown = view.gateShown({ at: 0, lifetime: 1, reason: busy(81, 79) });
    expect(shown.tone).toBe('');
    expect(shown.text).toBe(STR.depot.gateBusyNow);
    expect(view.gateShown({ at: 0, lifetime: 1, reason: STR.fleet.needTwoStops }).tone).toBe('bad');
  });
});

describe('a depot gate is told by its side, not its tile', async () => {
  const view = await import('./depotView');
  const depot = { x: 79, y: 79, w: 2, h: 2 };

  it('finds the side the gate is on, as the isometric map shows it', () => {
    expect(view.gateSide(depot, { x: 78, y: 79 })).toBe('upperLeft');
    expect(view.gateSide(depot, { x: 81, y: 80 })).toBe('lowerRight');
    expect(view.gateSide(depot, { x: 79, y: 78 })).toBe('upperRight');
    expect(view.gateSide(depot, { x: 80, y: 81 })).toBe('lowerLeft');
  });

  it('puts the side in place of the coordinates in every refusal, in both languages', () => {
    const gates = view.gateSpots(depot, [
      { x: 78, y: 79 },
      { x: 81, y: 79 },
    ]);
    for (const lang of ['en', 'hu'] as const) {
      setLanguage(lang);
      try {
        const refusals = [
          STR.compat.gateStub(78, 79),
          STR.compat.gateNoTrack(78, 79),
          STR.compat.gateBusy(81, 79),
          STR.compat.gateTrainAhead(81, 79),
          STR.compat.gateRoom(81, 79, 1.5, 3),
          STR.compat.gateClass(81, 79, 'Narrow', 'Rocket', 'Standard'),
          STR.compat.gateNoRoute(81, 79, 'Farm'),
        ];
        for (const r of refusals) {
          const said = view.gateWords(r, gates);
          expect(said, `${lang}: ${r}`).not.toMatch(/\d\d,\d\d/);
          expect(said.toLowerCase(), r).toContain(lang === 'en' ? 'gate' : 'kapu');
        }
        expect(
          view.gateWords(`${STR.compat.gateStub(78, 79)} · ${STR.compat.gateBusy(81, 79)}`, gates),
        ).toContain(` · ${STR.compat.gateNamed(view.sideWord('lowerRight'))}`);
      } finally {
        setLanguage('en');
      }
    }
    // without positions the text is left as it was
    expect(view.gateWords(STR.compat.gateStub(78, 79), undefined)).toBe(
      STR.compat.gateStub(78, 79),
    );
  });

  it('the gate chip says what is true before track exists', () => {
    const none = view.gateAnswerOf(
      [
        { cls: null, ok: false, reason: STR.compat.gateNoTrack(78, 79) },
        { cls: 'narrow', ok: false, reason: STR.compat.gateStub(81, 79) },
      ],
      view.gateSpots(depot, [
        { x: 78, y: 79 },
        { x: 81, y: 79 },
      ]),
    );
    // the starting depot: a stub of track at its gates, no more
    expect(none.noTrack).toBe(true);
    const shown = view.gateShown({ at: 0, lifetime: 1, ...none });
    expect(shown.text).toBe(STR.depot.gateNoTrack);
    expect(shown.text).not.toBe(STR.depot.gateShut);
    expect(shown.tone).toBe('');
    // track beside one gate, a train standing on it: that is a busy gate
    const busy = view.gateAnswerOf(
      [
        { cls: null, ok: false, reason: STR.compat.gateNoTrack(78, 79) },
        { cls: 'regular', ok: false, reason: STR.compat.gateBusy(81, 79) },
      ],
      [],
    );
    expect(busy.noTrack).toBe(false);
    // a gate that is fine makes the depot free whatever the others say
    const free = view.gateAnswerOf(
      [
        { cls: null, ok: false, reason: STR.compat.gateNoTrack(78, 79) },
        { cls: 'regular', ok: true, reason: null },
      ],
      [],
    );
    expect(free.reason).toBeNull();
    expect(view.gateShown({ at: 0, lifetime: 1, ...free }).tone).toBe('ok');
  });

  it('shows one reason for a blocked Dispatch, never two', () => {
    const blocked = {
      reason: STR.fleet.needLoco,
      dock: { text: STR.fleet.needTwoStops, ok: false },
    };
    const v = view.dockView(blocked);
    expect(v.why).toBe(STR.fleet.needLoco);
    expect(v.gate).toBe('');
    const ready = view.dockView({
      reason: null,
      dock: { text: 'Depot: upper-left gate', ok: true },
    });
    expect(ready).toEqual({ gate: 'Depot: upper-left gate', why: null });
  });
});

describe('dispatchLine: a later train says where it goes, the first leaves that to the goal line', () => {
  it('is silent for the first train of the game', async () => {
    const { dispatchLine } = await import('./depotView');
    expect(dispatchLine(1, 'T1', 'Farm Halt')).toBeNull();
  });
  it('names the train and the stop for the second and later ones', async () => {
    const { dispatchLine } = await import('./depotView');
    expect(dispatchLine(2, 'T2', 'Farm Halt')).toBe(STR.depot.onItsWay('T2', 'Farm Halt'));
    expect(dispatchLine(5, 'T5', null)).toBe(STR.depot.onItsWayBare('T5'));
  });
});
