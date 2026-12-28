// A scripted game of one difficulty in Node: the simulation of a new game (simWorld, SimStep, the
// events and situations the game wires) played by a small script, so the three modes can be
// compared day by day without a browser. It is the Node twin of the opening the browser run does
// by hand (one farm, one town station, one starter train, contracts, a daily sale), and it is used
// by `src/sim/modeOrder.test.ts` (a short run) and by the measuring script (the long ones).
//
// It stands in for the player, not for the game: no renderer, no UI, no toasts. Events and
// situations are answered by the style of play below.

import { simWorld, type SimWorld } from './simWorld';
import { rules, DEFAULT_RULES, daySeconds, modeRules, type Rules } from '../sim/rules';
import { setGameMode, supplyOfMode, hasGlobalStock, type GameMode } from '../sim/gameMode';
import { setSeasonOffset, seasonOf, productionMul } from '../sim/weather';
import { biomeAt, biomeDef } from '../sim/biomes';
import { ensureStartDepot, startDepotKind } from '../sim/startDepot';
import { SimStep, startStock, type StepContext } from '../sim/step';
import { SIM_STEP } from '../sim/time';
import { stationGates, type Station } from '../sim/stations';
import { EventSystem, freeChoice, type EventEnv, type EventWorld } from '../sim/events';
import {
  SituationSystem,
  freeApproach,
  freeStageChoice,
  type SituationEnv,
} from '../sim/situations';
import { DEFAULT_CONTENT } from '../data/content';
import { holdsEvents } from '../ui/goalLine';
import { firstLineStops } from '../ui/depotView';
import { WorldSituationMap } from '../engine/situationMap';
import type { ResourceStore } from '../sim/stores';
import type { TrackPiece } from '../world/track';
import { DIR_DX, DIR_DY, DIRS, type Dir } from '../engine/iso';

/** How the script plays. */
export type PlayStyle = 'competent' | 'sloppy';

export interface RunRow {
  day: number;
  money: number;
  earned: number;
  done: number;
  failed: number;
  fines: number;
  events: number;
  situations: number;
  situationFines: number;
  /** the goods value of what the track lost to wear, never mended or mended alike */
  wear: number;
  /** game day the next age became ready, or null */
  ageReadyDay: number | null;
  bankrupt: boolean;
  /** chunks owned, and what the land bought cost (the script buys it only with `land`) */
  chunks: number;
  landSpent: number;
}

export interface ModeRun {
  w: SimWorld;
  mode: GameMode;
  seed: number;
  style: PlayStyle;
  /** advance to game day `d` (counted from the start of the game, which begins at noon of day 0) */
  advanceTo(d: number): RunRow;
  row(): RunRow;
  /** every contract that ended: the day, how, and what it asked and paid */
  ended: { day: number; how: string; rarity: string; amount: number; payout: number }[];
  firstOffer: { cargo: string; amount: number; payout: number; days: number } | null;
  opened: boolean;
  /** the start depot and the first-line town station (null until it is placed) */
  depot: Station;
  town: () => Station | null;
}

const dayOf = (w: SimWorld) => w.clock.time / daySeconds();

/** Start a new game of `mode` on `seed` as `Game.startFresh` does, minus the drawing. */
export function newGame(
  mode: GameMode,
  seed: number,
  style: PlayStyle,
  patch: Partial<Rules> = {},
  opts: { land?: boolean; hook?: (r: ModeRun) => void } = {},
): ModeRun {
  Object.assign(rules, DEFAULT_RULES);
  setGameMode(mode);
  Object.assign(rules, modeRules(mode), patch);
  setSeasonOffset(3);
  const w = simWorld({
    seed,
    mode,
    supply: supplyOfMode(mode),
    market: true,
    sites: mode === 'hard',
  });
  w.clock.time = daySeconds() * 0.5;
  w.economy.money = rules.startMoney;
  const depot = ensureStartDepot(w.builder, startDepotKind());
  if (!depot) throw new Error('no depot site');
  const dock = w.stores.dockOf(depot);
  const store: ResourceStore | undefined = hasGlobalStock()
    ? w.stores.global
    : dock
      ? w.stores.byKey(dock.key)
      : undefined;
  if (!store) throw new Error('no start store');
  for (const [id, n] of Object.entries(startStock()))
    (store as unknown as { amounts: Map<string, number> }).amounts.set(
      id,
      store.get(id) + Math.round(n * rules.startStock),
    );
  // the season a station makes in
  const season = () => {
    const s = seasonOf(w.clock.day);
    for (const st of w.builder.stations) {
      const biome = biomeDef(biomeAt(w.map, st.x, st.y)).production[st.def.id] ?? 1;
      st.productionMul = productionMul(st.def.id, s) * biome;
    }
  };
  season();

  // ---- events and situations, answered by the style
  const events = new EventSystem(seed);
  const situations = new SituationSystem(seed);
  situations.setWidth(w.map.w);
  const smap = new WorldSituationMap(() => w.builder);
  const log = { events: 0, situations: 0, situationFines: 0, fines: 0, wear: 0 };
  const eventWorld = (): EventWorld => ({
    days: w.clock.days,
    season: seasonOf(w.clock.day),
    weather: [],
    tier: w.economy.tier,
    trains: w.fleet.trains.length,
    running: w.builder.stations.length > 0 && w.fleet.trains.some((t) => t.state !== 'noRoute'),
    towns: w.towns.towns
      .filter((t) => {
        const s = w.towns.station(t);
        return !!s && !s.closed;
      })
      .map((t) => t.id),
    offers: w.contracts.offers.map((c) => c.id),
    active: w.contracts.active.map((c) => c.id),
    producers: w.builder.stations
      .filter((s) => !s.closed && s.producedCargo().length > 0)
      .map((s) => s.id),
  });
  const eventEnv = (): EventEnv => ({
    world: eventWorld(),
    economy: w.economy,
    contracts: {
      get: (id) => w.contracts.byId(id),
      addBonusOffer: (mul) => {
        const c = w.contracts.generate(w.clock.time, true);
        if (c) c.payout = Math.round(c.payout * mul);
        return !!c;
      },
    },
    notices: { note: () => {} },
    now: w.clock.time,
    daySeconds: daySeconds(),
  });
  const sitEnv = (): SituationEnv => ({
    world: eventWorld(),
    economy: w.economy,
    contracts: eventEnv().contracts,
    modifiers: events,
    map: smap,
    loss: { mul: rules.eventLossMul, fine: rules.eventFailFine },
    daySeconds: daySeconds(),
  });
  let situationsAt: number | null = null;
  // the money an unanswered situation took, read off the economy's charges
  const origCharge = w.economy.charge.bind(w.economy);
  let inSituation = false;
  w.economy.charge = (v: number, kind?: Parameters<typeof origCharge>[1]) => {
    if (inSituation) log.situationFines += v;
    return origCharge(v, kind);
  };
  const answer = () => {
    // the quick event: a competent player takes the free choice, a sloppy one lets it lapse
    // (it is answered with the free choice when the next one is due, as the desk does)
    if (events.open) {
      const def = DEFAULT_CONTENT.events.events.find((d) => d.id === events.open!.id);
      if (def) events.choose(freeChoice(def).id, eventEnv());
    }
    for (const p of [...situations.pending]) {
      if (p.kind === 'result') {
        situations.dismiss(p);
        continue;
      }
      const run = situations.running.find((r) => r.uid === p.uid);
      const def = run && situations.def(run.id);
      if (!run || !def) {
        situations.dismiss(p);
        continue;
      }
      if (p.kind === 'start') {
        // both styles start on the free approach
        situations.switchApproach(run.uid, freeApproach(def, w.economy.tier).id, sitEnv());
      } else if (style === 'competent') {
        const choices = def.stages[p.stage]?.choices ?? [];
        if (choices.length)
          situations.chooseStage(run.uid, p.stage, freeStageChoice(choices).id, sitEnv());
        else situations.dismiss(p);
      } else {
        // sloppy: the stage is left unanswered; the situation runs on without a choice
        situations.dismiss(p);
      }
    }
  };
  const held = () =>
    holdsEvents({
      hold: rules.eventsAfterFirstContract,
      maxDays: rules.eventsHoldMaxDays,
      days: w.clock.days,
      contractsDone: w.contracts.stats.completed,
    });
  const step = new SimStep(w, {
    season,
    trainSpeedMul: (below) => events.speedMul(w.clock.days, below),
    tileMul: (x, y) => situations.tileMul(x, y, w.clock.days),
    stationOutputMul: (s) => events.outputMul(w.clock.days, s.id, w.towns.townOfStation(s)?.id),
    eventHour: () => {
      events.prune(w.clock.days);
      if (held()) return;
      if (events.check(eventWorld(), rules)) {
        log.events++;
        answer();
      }
    },
    situationHour: () => {
      const env = sitEnv();
      const now = w.clock.time;
      const gone = situationsAt === null ? 0 : now - situationsAt;
      situationsAt = now;
      inSituation = true;
      try {
        situations.step(env, Math.min(Math.max(gone, 0), env.daySeconds / 24));
        if (!held()) {
          const before = situations.running.length;
          situations.check(env, rules);
          if (situations.running.length > before) log.situations++;
        }
        answer();
      } finally {
        inSituation = false;
      }
    },
  });
  const ctx: StepContext = { mode: 'play', weather: true };

  // ---- fines of contracts, wear of track
  const origEvent = w.contracts.onEvent;
  w.contracts.onEvent = (e) => {
    origEvent?.(e);
    if (e.kind === 'failed') log.fines += w.contracts.failFine(e.contract);
    if (e.kind === 'failed' || e.kind === 'completed')
      run.ended.push({
        day: Math.round((dayOf(w) - 0.5) * 10) / 10,
        how: e.kind,
        rarity: e.contract.rarity,
        amount: e.contract.amount,
        payout: e.contract.payout,
      });
  };
  // the goods the track's wear would cost to mend, valued at their prices (`lose` is private in
  // the type only)
  const wearObj = w.builder.wear as unknown as {
    lose: (x: number, y: number, p: TrackPiece, share: number) => void;
    repairDue: (p: TrackPiece, share: number) => Record<string, number>;
  };
  const origLose = wearObj.lose;
  wearObj.lose = function (x, y, p, share) {
    for (const [k, v] of Object.entries(wearObj.repairDue(p, share)))
      log.wear += v * (cargoPrice(k) ?? 0);
    return origLose.call(wearObj, x, y, p, share);
  };

  // ---- opening
  const run: ModeRun = {
    w,
    mode,
    seed,
    style,
    firstOffer: null,
    ended: [],
    opened: false,
    depot,
    town: () => town,
    advanceTo: () => {
      throw new Error('unset');
    },
    row: () => ({}) as RunRow,
  };
  run.opened = opening(w, depot);
  let ageReadyDay: number | null = null;
  let town: Station | null = null;
  let reserve = 0;
  const home = () => store;
  reserve = Math.floor(home().get('wheat'));
  let firstSold = false;
  let nextHour = Math.ceil(w.clock.time / (daySeconds() / 24)) * (daySeconds() / 24);
  let nextRepair = 0;
  let landSpent = 0;
  const hours = daySeconds() / 24;

  run.row = () => ({
    day: Math.round((dayOf(w) - 0.5) * 100) / 100,
    money: Math.round(w.economy.money),
    earned: Math.round(w.economy.earned),
    done: w.contracts.stats.completed,
    failed: w.contracts.stats.failed,
    fines: Math.round(log.fines),
    events: log.events,
    situations: log.situations,
    situationFines: Math.round(log.situationFines),
    wear: Math.round(log.wear),
    ageReadyDay,
    bankrupt: w.economy.bankrupt,
    chunks: w.regions.ownedCount(),
    landSpent: Math.round(landSpent),
  });

  const hourly = () => {
    const d = dayOf(w);
    if (ageReadyDay === null && w.economy.ageReady) ageReadyDay = Math.round((d - 0.5) * 100) / 100;
    if (!run.firstOffer && w.contracts.offers.length) {
      const o = w.contracts.offers[0];
      run.firstOffer = {
        cargo: o.cargo,
        amount: o.amount,
        payout: o.payout,
        days: o.duration / daySeconds(),
      };
    }
    // contracts
    if (w.contracts.active.length === 0) {
      const offers = w.contracts.offers.filter((c) => c.cargo === 'wheat');
      if (style === 'competent') {
        const o = offers[0];
        if (o) w.contracts.accept(o, w.clock.time);
      } else {
        // sloppy: takes the biggest ask on the board whether or not the farm can fill it in time
        const o = offers.sort((a, b) => b.amount - a.amount)[0];
        if (o) w.contracts.accept(o, w.clock.time);
      }
    }
    // the town station, once the first wheat is there
    const surplus = home().get('wheat') - reserve;
    if (!town && surplus > 0) {
      town = placeTown(w, depot);
    }
    if (town && !firstSold && d >= 0) {
      const n = Math.min(10, Math.floor(home().get('wheat') - reserve));
      if (n >= 1) {
        sell(w, home(), n);
        reserve -= n;
        firstSold = true;
      }
    }
    // a sale at noon every day
    if (Math.abs((d % 1) - 0.5) < 1 / 48) {
      const n = Math.floor(home().get('wheat') - reserve);
      if (n >= 1 && (style === 'competent' || w.contracts.active.length === 0)) sell(w, home(), n);
    }
    // with `land`, the cheapest chunk on offer is bought whenever 2,000 stay in hand
    if (opts.land && style === 'competent') {
      let best = -1;
      for (let i = 0; i < w.regions.unlocked.length; i++)
        if (!w.regions.unlocked[i] && w.regions.isRevealed(i))
          if (best < 0 || w.regions.price(i) < w.regions.price(best)) best = i;
      if (best >= 0 && w.economy.money > w.regions.price(best) + 2000) {
        const price = w.regions.price(best);
        if (w.economy.spend(price)) {
          w.regions.own(best);
          landSpent += price;
        }
      }
    }
    // a competent player mends worn track once a week
    if (style === 'competent' && d >= nextRepair) {
      nextRepair = d + 7;
      mend(w);
    }
    opts.hook?.(run);
  };

  run.advanceTo = (day: number) => {
    const end = (day + 0.5) * daySeconds();
    while (w.clock.time < end) {
      w.clock.time += SIM_STEP;
      step.run(SIM_STEP, ctx);
      if (w.clock.time >= nextHour) {
        nextHour += hours;
        hourly();
      }
    }
    return run.row();
  };
  return run;
}

import { cargoDef } from '../sim/cargo';
function cargoPrice(k: string): number | undefined {
  try {
    return cargoDef(k).price;
  } catch {
    return undefined;
  }
}

function sell(w: SimWorld, st: ResourceStore, n: number) {
  const qty = Math.min(Math.floor(n), Math.floor(st.get('wheat')));
  if (qty < 1) return;
  const { sell: price } = w.trade.spotQuote('wheat');
  st.take('wheat', qty);
  w.economy.earn(qty * price);
}

function mend(w: SimWorld) {
  const tiles: { x: number; y: number }[] = [];
  for (const [k, p] of w.track.pieces)
    if (p.wear.health < 0.7) tiles.push({ x: k % w.map.w, y: Math.floor(k / w.map.w) });
  if (tiles.length) w.builder.repairTrack(tiles);
}

/** Where the town station goes: three tiles along the line from the depot gate, on the far side. */
function placeTown(w: SimWorld, depot: Station): Station | null {
  for (const [x, y] of lineOf(w, depot).spots) {
    const t = w.builder.placeStation(x, y, 'town', 0);
    if (t) return t;
  }
  return null;
}

interface LineSpot {
  /** where the town station may go, best first */
  spots: [number, number][];
}
const lines = new WeakMap<SimWorld, LineSpot>();
function lineOf(w: SimWorld, depot: Station): LineSpot {
  const s = lines.get(w);
  if (s) return s;
  throw new Error('no line for ' + depot.id);
}

/**
 * The opening: track from the depot gate away from the shed, a farm beside it and the first
 * starter train on the first-line schedule. Returns false when the ground allowed no line.
 */
function opening(w: SimWorld, depot: Station): boolean {
  const item = { kind: 'straight', cls: 'narrow' } as const;
  const gates = stationGates(depot.def.id, depot.x, depot.y, depot.rot);
  const shed = new Set(depot.footprint().map((t) => `${t.x},${t.y}`));
  const tried: string[] = [];
  const dirs: readonly Dir[] = [DIRS[1], DIRS[3], DIRS[2], DIRS[0]];
  for (const g of [...gates].reverse()) {
    for (const d of dirs) {
      const dx = DIR_DX[d];
      const dy = DIR_DY[d];
      if (dx !== 0 && dy !== 0) continue;
      if (shed.has(`${g.x + dx},${g.y + dy}`)) continue;
      const rot = dx !== 0 ? 1 : 0;
      let laid = 0;
      for (let i = 1; i <= 6; i++)
        if (w.builder.placeTrack(g.x + dx * i, g.y + dy * i, item, rot)) laid++;
        else break;
      if (laid < 6) {
        tried.push(`${g.x},${g.y} d${d} laid ${laid}`);
        continue;
      }
      for (const side of [1, -1]) {
        const px = dy !== 0 ? side : 0;
        const py = dx !== 0 ? side : 0;
        const farm = w.builder.placeStation(g.x + dx * 4 + px, g.y + dy * 4 + py, 'farm', 0);
        if (!farm) {
          tried.push(`${g.x},${g.y} d${d} s${side} farm`);
          continue;
        }
        if (!w.builder.platformTiles(farm).length) throw new Error('the farm found no track');
        const at = (a: number, sd: number): [number, number] => [
          g.x + dx * a + sd * px,
          g.y + dy * a + sd * py,
        ];
        lines.set(w, { spots: [2, 3, 4, 5].flatMap((a) => [at(a, -1), at(a, 1)]) });
        return makeTrain(w, depot);
      }
    }
  }
  throw new Error('no line for the opening near the depot: ' + tried.join('; '));
}

function makeTrain(w: SimWorld, depot: Station): boolean {
  const items = w.inventory.items;
  const loco = items.find((i) => i.defId === 'mav490');
  const boxes = items.filter((i) => i.defId === 'narrow_box' && i.assigned === null);
  if (!loco || boxes.length < 2) throw new Error('no starter train in the inventory');
  const auto = w.fleet.autoSchedule(depot);
  const t = w.fleet.create(
    [loco.uid],
    [boxes[0].uid, boxes[1].uid],
    firstLineStops(auto),
    'T1',
    'schedule',
    1,
  );
  if (typeof t === 'string') throw new Error('first train: ' + t);
  return true;
}
