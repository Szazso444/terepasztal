// The balance of the train-building loop: what a new game can build, that a train for waiting
// goods pays for itself, that further trains add to the haul, and that a lost train can be
// replaced. The tempo over an hour is not held: a player who only does what the goal card says
// (`obedientPlayer.ts`, with works beside the depot allowed: `rules.depotWorksReach` 8) gets its
// early trains, none of them left dry, then a few replacements of running trains, and then stops:
// once its lines are full its trains carry everything the yards make, so no step up moves more.
// Hard builds one train of its own.

import { afterEach, describe, expect, it } from 'vitest';
import { simWorld, type SimWorld } from '../testing/simWorld';
import { LoopPlayer, price } from '../testing/trainLoopPlayer';
import { ObedientPlayer } from '../testing/obedientPlayer';
import { rules, DEFAULT_RULES, modeRules } from './rules';
import { setGameMode, supplyOfMode, GAME_MODES, type GameMode } from './gameMode';
import { setSupplyMode } from './supply';
import { grantDepot, depotSiteBlocked } from './startDepot';
import { SimStep, startStock } from './step';
import { SIM_STEP } from './time';
import { defaultStop, type Train } from './trains';
import type { Station } from './stations';
import type { ResourceStore } from './stores';

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(undefined);
  setSupplyMode(undefined);
});

/** the small train the loop is tuned by: an engine and three wagons */
const TRAIN = ['mav490', 'mine_tub', 'mine_tub', 'mine_tub'];
const MATERIALS = ['iron', 'wood', 'stone', 'coal'];

function trainCost(w: SimWorld) {
  const out: Record<string, number> = {};
  for (const id of TRAIN)
    for (const [k, v] of Object.entries(w.crafting.instanceCost(id))) out[k] = (out[k] ?? 0) + v;
  return out;
}

interface Line {
  depot: Station;
  dock: Station;
  /** where the waiting goods lie */
  waiting: ResourceStore;
}

/** A flat world of `mode` with `n` lines, each a depot, straight narrow track and a warehouse. */
function lines(
  mode: GameMode,
  n: number,
  reach = 17,
): { w: SimWorld; bank: ResourceStore; all: Line[] } {
  Object.assign(rules, DEFAULT_RULES, modeRules(mode));
  const w = simWorld({ terrain: 'grass', size: 64, mode, supply: supplyOfMode(mode) });
  const item = { kind: 'straight', cls: 'narrow', cls2: 'narrow' } as const;
  const all: Line[] = [];
  for (let i = 0; i < n; i++) {
    const depot = grantDepot(w.builder, 'narrow_depot', 10, 4 + i * 5, 0)!;
    if (!depot)
      throw new Error(
        `no depot for line ${i}: ${depotSiteBlocked(w.builder, 'narrow_depot', 10, 4 + i * 5, 0)}`,
      );
    const gate = depot.gateTiles().sort((a, b) => b.x - a.x)[0];
    w.builder.free = true;
    for (let x = gate.x + 1; x <= gate.x + reach + 3; x++) w.builder.placeTrack(x, gate.y, item, 1);
    const dock = w.builder.placeStation(gate.x + reach, gate.y + 1, 'warehouse', 0)!;
    w.builder.free = false;
    all.push({ depot, dock, waiting: w.stores.dockOf(dock)! });
  }
  const bank = mode === 'hard' ? w.stores.dockOf(all[0].depot)! : w.stores.global;
  return { w, bank, all };
}

/** Coal and water in the depot, and what the crews eat. */
function supply(w: SimWorld, l: Line) {
  const store = w.stores.dockOf(l.depot)!;
  for (const [id, n] of [
    ['coal', 1000],
    ['water', 1000],
    ['food', 600],
  ] as const)
    if (store.get(id) < n) store.add(id, n - store.get(id));
}

function spare(w: SimWorld, id: string) {
  return (
    w.inventory.items.find((i) => i.defId === id && i.assigned === null) ?? w.inventory.add(id, 0)
  );
}

function send(w: SimWorld, l: Line, uids: number[]): Train {
  const [loco, ...wagons] = uids;
  const stops = [
    { ...defaultStop(l.dock.id), unload: 'none' as const, waitFull: false },
    { ...defaultStop(l.depot.id), load: 'none' as const, waitFull: false },
  ];
  const t = w.fleet.create([loco], wagons, stops, undefined, 'schedule', l.depot.id);
  if (typeof t === 'string') throw new Error(t);
  return t;
}

const sendNew = (w: SimWorld, l: Line) => {
  const used = new Set<number>();
  return send(
    w,
    l,
    TRAIN.map((id) => {
      let it = w.inventory.items.find(
        (i) => i.defId === id && i.assigned === null && !used.has(i.uid),
      );
      it ??= w.inventory.add(id, 0);
      used.add(it.uid);
      return it.uid;
    }),
  );
};

function run(w: SimWorld, minutes: number) {
  const step = new SimStep(w, {});
  for (let k = 0; k < (minutes * 60) / SIM_STEP; k++) {
    w.clock.time += SIM_STEP;
    step.run(SIM_STEP, { mode: 'play', weather: false });
  }
}

describe('the first trains of a new game', () => {
  // on Normal the goods for the longer first lines (`GROUND_STRAIGHTS`) would build more trains
  const start = GAME_MODES.map((mode) => [mode, mode === 'normal' ? 5 : 2] as const);
  it.each(start)('%s: the start goods build %i small trains, no more', (mode, most) => {
    Object.assign(rules, DEFAULT_RULES, modeRules(mode));
    setGameMode(mode);
    const w = simWorld({ terrain: 'grass', size: 32, mode, supply: supplyOfMode(mode) });
    const stock = startStock();
    const trains = Math.min(
      ...Object.entries(trainCost(w)).map(([k, v]) =>
        Math.floor(((stock[k] ?? 0) * rules.startStock) / v),
      ),
    );
    expect(trains).toBe(most);
  });

  it.each([4242, 7, 1234])(
    'seed %i: the reference player has a train of its own within 20 minutes',
    { timeout: 60_000 },
    (seed) => {
      // this player puts its works by a warehouse and hauls from there: the layout of a game without
      // works beside the depot. The card's player below plays with them
      const tables = { rules: { depotWorksReach: 0 } };
      const player = new LoopPlayer({ mode: 'normal', seed, tables });
      let built = 0;
      for (let minute = 1; minute <= 20 && !built; minute++)
        built = player.run(minute).built.length;
      expect(built).toBeGreaterThanOrEqual(1);
    },
  );
});

describe('a player who does what the card says', () => {
  const games = [
    ['normal', 4242, 5],
    ['normal', 7, 5],
    ['normal', 1234, 5],
    // four by minute 12, and then more in the hour than before yards owned their ground
    ['easy', 4242, 4],
    // Hard keeps each depot's coal apart: a second depot has none, so no engine is offered for it
    ['hard', 4242, 1],
  ] as const;

  it.each(games)(
    '%s, seed %i: %i trains of its own in 12 minutes, none left dry, money kept',
    { timeout: 60_000 },
    (mode, seed, own) => {
      const tables = { rules: { depotWorksReach: 8 } };
      const player = new ObedientPlayer({ mode, seed, tables });
      const dry = new Map<number, number>();
      let worst = 0;
      let built = 0;
      for (let half = 1; half <= 26; half++) {
        player.run(half / 2);
        if (half === 24) built = player.log.sent.filter((s) => s.built.length).length;
        for (const t of player.w.fleet.trains) {
          const since = t.state === 'noFuel' ? (dry.get(t.id) ?? half) : half;
          dry.set(t.id, since);
          worst = Math.max(worst, (half - since) / 2);
        }
        expect(player.w.economy.money).toBeGreaterThan(0);
      }
      expect(built).toBeGreaterThanOrEqual(own);
      expect(worst).toBeLessThanOrEqual(5);
    },
  );
});

describe('a further train', () => {
  /** Base-price worth that reached the depot's side of the world. */
  const worth = (bank: ResourceStore, was: Record<string, number>) =>
    MATERIALS.reduce((a, k) => a + (bank.get(k) - (was[k] ?? 0)) * price(k), 0);

  it('pays back its materials in 20 minutes where iron and coal wait', () => {
    const { w, bank, all } = lines('normal', 1);
    supply(w, all[0]);
    all[0].waiting.add('iron', 600);
    all[0].waiting.add('coal', 400);
    const was = { coal: bank.get('coal') };
    const cost = Object.entries(trainCost(w)).reduce((a, [k, v]) => a + v * price(k), 0);
    sendNew(w, all[0]);
    run(w, 20);
    expect(worth(bank, was)).toBeGreaterThan(cost * 1.2);
  });

  it('adds to what comes in, up to six, each by a smaller share', { timeout: 30_000 }, () => {
    const hauled = [1, 2, 3, 4, 5, 6].map((k) => {
      const { w, bank, all } = lines('normal', 6);
      for (const l of all) {
        supply(w, l);
        l.waiting.add('iron', 600);
      }
      for (const l of all.slice(0, k)) sendNew(w, l);
      run(w, 8);
      return worth(bank, { coal: bank.get('coal') });
    });
    const gains = hauled.slice(1).map((v, i) => (v - hauled[i]) / hauled[i]);
    for (const g of gains) expect(g).toBeGreaterThan(0.05);
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThan(gains[i - 1]);
  });
});

describe('after a train is lost', () => {
  const cases = GAME_MODES.flatMap((mode) => [0, 100].map((money) => [mode, money] as const));

  it.each(cases)('%s with %i money: a new train is running within 20 minutes', (mode, money) => {
    const { w, bank, all } = lines(mode, 1, 11);
    const [l] = all;
    // the first train and its vehicles are gone, with every material; the other starter is left
    for (const id of ['mav490', 'narrow_box', 'mine_tub', 'narrow_tank'])
      w.inventory.items.splice(
        w.inventory.items.findIndex((i) => i.defId === id),
        1,
      );
    w.economy.money = money;
    supply(w, l);
    for (const [k, n] of [
      ['iron', 400],
      ['wood', 300],
      ['stone', 390],
      ['coal', 380],
    ] as const)
      l.waiting.add(k, n);
    send(
      w,
      l,
      ['rocket', 'narrow_box', 'mine_tub', 'mine_tub'].map((id) => spare(w, id).uid),
    );
    const cost = trainCost(w);
    let minutes = 0;
    // Hard keeps goods at the depot's store, which is the bank there
    while (!bank.canAfford(cost) && minutes < 19) {
      run(w, 1);
      minutes++;
    }
    expect(bank.canAfford(cost)).toBe(true);
    for (const t of [...w.fleet.trains]) w.fleet.recall(t);
    for (const id of TRAIN) expect(w.crafting.craft(id, bank, w.clock.time)?.ok).toBe(true);
    const t = sendNew(w, l);
    run(w, 1);
    expect(minutes + 1).toBeLessThanOrEqual(20);
    expect(['moving', 'loading']).toContain(t.state);
  });
});

describe('the fuel a new game has', () => {
  it.each(GAME_MODES)('%s: iron sells at five times stone, and the start coal lasts', (mode) => {
    Object.assign(rules, DEFAULT_RULES, modeRules(mode));
    setGameMode(mode);
    expect(price('iron') / price('stone')).toBeGreaterThan(4.5);
    expect(price('iron') / price('stone')).toBeLessThan(6.5);
    // two narrow engines, on the move the whole time, for over half an hour
    const perMinute = 2 * 0.04 * (rules.runningCostMul / 0.25) * 60;
    expect(startStock().coal / perMinute).toBeGreaterThan(30);
  });
});
