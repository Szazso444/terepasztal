import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { emptyMap } from '../world/mapgen';
import { Terrain } from '../world/tiles';
import { RegionState } from '../world/regions';
import { TrackGraph } from '../world/track';
import { Rng } from '../engine/rng';
import { Builder } from './build';
import { Economy } from './economy';
import { resetStationIds, oldGroundFactor } from './stations';
import { rules, DEFAULT_RULES, daySeconds, modeRules } from './rules';
import { content } from '../data/content';
import type { GameMode } from './gameMode';
import {
  ContractBoard,
  answerOffer,
  contractLimit,
  isFeasible,
  outputPerDay,
  supplyWithin,
  SUPPLY_MARGIN,
  type ContractEvent,
  type Contract,
} from './contracts';
import {
  CONTRACT_RARITIES,
  DEFAULT_SETTINGS,
  contractPolicyFor,
  uniformContractPolicy,
  type Settings,
} from './save';
import type { DeliveryEvent } from './trains';
import { forAll, shrinkArray, shrinkInt, SEEDS } from '../testing/property';
import { storeWith } from '../testing/storeFixtures';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

/**
 * Three producers and two towns along one line: several cargo routes to draw offers from. The
 * map is three chunks by three; the player owns the start chunk.
 */
/**
 * `before`: the yards are those of a save from before territories, which keep the output they had, so that what the goldens pin is the board and not the ground.
 */
function world(before = false) {
  const map = emptyMap(4242, 96, 96, Terrain.Grass),
    track = new TrackGraph(96, 96),
    economy = new Economy();
  const regions = new RegionState(map);
  const builder = new Builder(map, regions, track, economy, storeWith({}).stores);
  builder.free = true;
  // ground the producers can work: trees under the lumber yard, rock under the quarry (a yard on
  // bare grass makes a tenth of a unit a day, and the board rightly offers nothing for it)
  for (let y = 32; y <= 35; y++)
    for (let x = 14; x <= 36; x++)
      map.terrain[y * 96 + x] = x <= 24 ? Terrain.Forest : Terrain.Rock;
  for (let x = 2; x < 90; x++) track.place(x, 30, 'straight', 1);
  for (const [x, id] of [
    [10, 'farm'],
    [20, 'lumber'],
    [30, 'quarry'],
    [50, 'town'],
    [80, 'town'],
  ] as const)
    expect(builder.placeStation(x, 31, id)).not.toBeNull();
  if (before) {
    for (const s of builder.stations)
      if (s.def.terrain) s.terrainFactor = oldGroundFactor(map, s.x, s.y, s.def.id);
  }
  return { builder, economy, regions };
}

const SEED = 0x5eed;
const NOW = 1000;
/** `n` offers in a row; unless forced the board skips a duplicate of an open offer (null). */
const draw = (board: ContractBoard, n: number, force = false): (Contract | null)[] =>
  Array.from({ length: n }, () => board.generate(NOW, force));
/** What a save file carries: the board through JSON text. */
const saved = (board: ContractBoard) => JSON.parse(JSON.stringify(board.toJSON())) as unknown;

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  resetStationIds(1);
  vi.spyOn(Math, 'random').mockImplementation(() => {
    throw new Error('the board drew from Math.random');
  });
});
afterEach(() => vi.restoreAllMocks());

describe('ContractBoard randomness', () => {
  it('draws the same offers after a load as the board that was saved', () => {
    const { builder, economy } = world();
    const a = new ContractBoard(new Rng(SEED), builder, economy);
    expect(a.canGenerate()).toBe(true);
    draw(a, 5);
    const save = saved(a);
    const b = new ContractBoard(new Rng(SEED), builder, economy);
    b.load(save as ReturnType<ContractBoard['toJSON']>);
    const fromA = draw(a, 5);
    expect(fromA.some((c) => c !== null)).toBe(true);
    expect(draw(b, 5)).toEqual(fromA);
    // and they stay in step on offers that are never skipped
    const forcedA = draw(a, 5, true);
    expect(forcedA.every((c) => c !== null)).toBe(true);
    expect(draw(b, 5, true)).toEqual(forcedA);
  });

  it('resumes the stream from a save taken after any number of offers', () => {
    const { builder, economy } = world();
    for (const at of [0, 1, 3, 12]) {
      const ra = new Rng(SEED);
      const a = new ContractBoard(ra, builder, economy);
      draw(a, at);
      const rb = new Rng(SEED ^ 0xffff);
      const b = new ContractBoard(rb, builder, economy);
      b.load(saved(a) as ReturnType<ContractBoard['toJSON']>);
      const next = (rng: Rng) => Array.from({ length: 16 }, () => rng.next());
      expect(next(rb)).toEqual(next(ra));
    }
  });

  it('resumes a stream saved millions of draws in', () => {
    // Rng(0x5eed)'s state once outgrew exact float addition at draw 4,917,759, and from there a
    // saved stream resumed differently from the live one; this board is saved past that point.
    const { builder, economy } = world();
    const rng = new Rng(SEED);
    for (let i = 0; i < 4_917_800; i++) rng.next();
    const a = new ContractBoard(rng, builder, economy);
    draw(a, 5, true);
    const save = saved(a) as ReturnType<ContractBoard['toJSON']>;
    expect(isU32(save.rng)).toBe(true);
    const b = new ContractBoard(new Rng(SEED), builder, economy);
    b.load(save);
    const fromA = draw(a, 10, true);
    expect(fromA.every((c) => c !== null)).toBe(true);
    expect(draw(b, 10, true)).toEqual(fromA);
    expect(saveText(b)).toBe(saveText(a));
  });

  it('keeps the reseeded stream for a save written before the board kept its state', () => {
    const { builder, economy } = world();
    const a = new ContractBoard(new Rng(SEED), builder, economy);
    draw(a, 5);
    const old = saved(a) as Record<string, unknown>;
    delete old.rng;
    const b = new ContractBoard(new Rng(SEED), builder, economy);
    b.load(old as ReturnType<ContractBoard['toJSON']>);
    expect(b.toJSON().rng).toBe(new Rng(SEED).state);
    expect(b.contracts).toEqual(a.contracts);
  });
});

// ------------------------------------------------------------------ how many contracts

/** Own chunks, in index order, until `n` are owned. */
function ownChunks(regions: RegionState, n: number) {
  for (let i = 0; regions.ownedCount() < n && i < regions.unlocked.length; i++) regions.own(i);
  expect(regions.ownedCount()).toBe(n);
}

/** Answer each new offer as the game does, by the settings' policy for its rarity. */
function answerOffers(board: ContractBoard, settings: Settings, now: () => number) {
  board.onEvent = (e) => {
    if (e.kind !== 'offered') return;
    const policy = contractPolicyFor(settings, e.contract.rarity);
    if (policy === 'accept') board.accept(e.contract, now());
    else if (policy === 'deny') board.decline(e.contract);
  };
}

describe('contracts and the land the player owns', () => {
  const OWNED = [1, 2, 4, 9];

  it('supports one contract on the start chunk, one more for every two chunks bought, up to the cap', () => {
    expect(OWNED.map((n) => contractLimit(n))).toEqual([1, 1, 2, 5]);
    for (let n = 1; n <= 400; n++) {
      const at = contractLimit(n);
      expect(at, `${n} chunks`).toBeGreaterThanOrEqual(contractLimit(n - 1));
      expect(at, `${n} chunks`).toBeLessThanOrEqual(rules.contractOfferMax);
    }
    expect(contractLimit(400)).toBe(rules.contractOfferMax);
  });

  it('follows the tuning: the start number, the share per chunk rounded down, and the cap', () => {
    const tuned = { ...DEFAULT_RULES, contractOfferCount: 2, contractOffersPerChunk: 0.1 };
    expect(contractLimit(1, tuned)).toBe(2);
    expect(contractLimit(10, tuned)).toBe(2);
    expect(contractLimit(11, tuned)).toBe(3);
    expect(contractLimit(9, { ...tuned, contractOffersPerChunk: 0 })).toBe(2);
    expect(contractLimit(9, { ...tuned, contractOffersPerChunk: 1, contractOfferMax: 4 })).toBe(4);
    // a cap below the start number is still a cap
    expect(contractLimit(1, { ...tuned, contractOfferMax: 1 })).toBe(1);
  });

  it('keeps as many offers open as the land supports', () => {
    for (const owned of OWNED) {
      resetStationIds(1);
      const { builder, economy, regions } = world();
      ownChunks(regions, owned);
      const board = new ContractBoard(new Rng(SEED), builder, economy);
      expect(board.limit(), `${owned} chunks`).toBe(contractLimit(owned));
      board.tick(NOW);
      expect(board.offers.length, `${owned} chunks`).toBe(board.limit());
      // a refresh later the board is still at the number, not past it
      board.tick(NOW + rules.contractRefreshDays * daySeconds());
      expect(board.offers.length, `${owned} chunks, a refresh later`).toBe(board.limit());
    }
  });

  it('leaves a new offer on the board under the default settings', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    answerOffers(board, DEFAULT_SETTINGS, () => NOW);
    for (const r of CONTRACT_RARITIES)
      expect(contractPolicyFor(DEFAULT_SETTINGS, r)).toBe('prompt');
    board.tick(NOW);
    expect(board.offers.length).toBe(1);
    expect(board.active).toEqual([]);
    expect(board.offers[0].acceptedAt).toBe(0);
  });

  it('refuses an active contract past what the land supports, and takes it once land is bought', () => {
    const { builder, economy, regions } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const [a, b, c] = draw(board, 3, true) as Contract[];
    expect(board.accept(a, NOW)).toBe(true);
    expect(board.activeFull()).toBe(true);
    expect(board.accept(b, NOW)).toBe(false);
    expect(b.status).toBe('offer');
    expect(b.acceptedAt).toBe(0);
    ownChunks(regions, 3);
    expect(board.activeFull()).toBe(false);
    expect(board.accept(b, NOW)).toBe(true);
    expect(board.accept(c, NOW)).toBe(false);
    // a contract that ends frees its place
    expect(board.cancel(a)).toBe(true);
    expect(board.accept(c, NOW)).toBe(true);
    expect(board.active.length).toBe(board.limit());
  });

  /** A board with one accepted contract and `money` set to `pick(board, contract)`. */
  function accepted(pick: (board: ContractBoard, c: Contract) => number) {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const [a] = draw(board, 1, true) as Contract[];
    expect(board.accept(a, NOW)).toBe(true);
    economy.money = pick(board, a);
    const hit = vi.fn();
    economy.onBankrupt = hit;
    return { board, economy, a, hit };
  }

  it('refuses a cancel whose fine would take the last of the money, and changes nothing', () => {
    const { board, economy, a, hit } = accepted((bd, c) => bd.cancelFine(c));
    expect(board.cancelFine(a)).toBeGreaterThan(0);
    expect(board.canCancel(a)).toBe(false);
    expect(board.cancel(a)).toBe(false);
    expect(a.status).toBe('active');
    expect(economy.money).toBe(board.cancelFine(a));
    expect(economy.bankrupt).toBe(false);
    expect(hit).not.toHaveBeenCalled();
    expect(board.active).toContain(a);
  });

  it('cancels when the fine leaves some money, charging it', () => {
    const { board, economy, a, hit } = accepted((bd, c) => bd.cancelFine(c) + 1);
    expect(board.canCancel(a)).toBe(true);
    expect(board.cancel(a)).toBe(true);
    expect(a.status).toBe('cancelled');
    expect(economy.money).toBe(1);
    expect(hit).not.toHaveBeenCalled();
  });

  it('still ends the game when a contract fails at the money its fine would take', () => {
    const { board, economy, a, hit } = accepted((bd, c) => bd.failFine(c));
    expect(board.failFine(a)).toBeGreaterThan(0);
    board.tick(a.expires);
    expect(a.status).toBe('failed');
    expect(hit).toHaveBeenCalledTimes(1);
    expect(economy.bankrupt).toBe(true);
  });

  it('takes on no more than the land supports with every rarity on auto-accept', () => {
    for (const owned of OWNED) {
      resetStationIds(1);
      const { builder, economy, regions } = world();
      ownChunks(regions, owned);
      const board = new ContractBoard(new Rng(SEED), builder, economy);
      const settings = { ...DEFAULT_SETTINGS, contractPolicy: uniformContractPolicy('accept') };
      let now = NOW;
      answerOffers(board, settings, () => now);
      for (let k = 0; k < 4; k++, now += rules.contractRefreshDays * daySeconds()) {
        board.tick(now);
        const label = `${owned} chunks, refresh ${k}`;
        // the first refresh fills the land's places; later ones refill what ended
        if (k === 0) expect(board.active.length, label).toBe(board.limit());
        else expect(board.active.length, label).toBeLessThanOrEqual(board.limit());
        expect(board.offers.length, label).toBeLessThanOrEqual(board.limit());
      }
    }
  });
});

// ------------------------------------------------------------------ properties over boards
//
// Seeded boards: producers and takers on either side of a line, an age, a board stream, and a run
// of what a game does to a board (offers drawn or forced, time passing with its refreshes, expiry
// and failures, offers accepted or declined, contracts cancelled or delivered to) with a save
// taken after any step of it.

const LINE = 30;
const KINDS = ['farm', 'lumber', 'quarry', 'pump', 'station', 'town', 'warehouse'] as const;

interface Spot {
  x: number;
  side: -1 | 1;
  kind: (typeof KINDS)[number];
}
type Op =
  | { k: 'offer'; force: boolean }
  | { k: 'wait'; days: number }
  | { k: 'accept'; i: number }
  | { k: 'decline'; i: number }
  | { k: 'cancel'; i: number }
  | { k: 'deliver'; i: number; share: number };
interface BoardCase {
  stations: Spot[];
  tier: number;
  stream: number;
  ops: Op[];
  /** the save is taken after this many ops, 0..ops.length */
  saveAt: number;
}

function genOp(rng: Rng): Op {
  const r = rng.next();
  if (r < 0.35) return { k: 'offer', force: false };
  if (r < 0.45) return { k: 'offer', force: true };
  if (r < 0.65) return { k: 'wait', days: rng.pick([0.05, 0.25, 1, 3]) };
  if (r < 0.8) return { k: 'accept', i: rng.int(0, 7) };
  if (r < 0.85) return { k: 'decline', i: rng.int(0, 7) };
  if (r < 0.9) return { k: 'cancel', i: rng.int(0, 7) };
  return { k: 'deliver', i: rng.int(0, 7), share: rng.pick([0.25, 0.5, 1]) };
}

function genBoard(rng: Rng): BoardCase {
  const spot = (kind: Spot['kind']): Spot => ({
    x: rng.int(3, 92),
    side: rng.chance(0.5) ? -1 : 1,
    kind,
  });
  // a producer and a taker first, so most boards have a route to offer on; then anything
  const stations = [spot(rng.pick(KINDS.slice(0, 4))), spot(rng.pick(KINDS.slice(5)))];
  for (let i = rng.int(0, 5); i > 0; i--) stations.push(spot(rng.pick(KINDS)));
  const ops = Array.from({ length: rng.int(0, 40) }, () => genOp(rng));
  return {
    stations,
    tier: rng.int(0, 2),
    stream: rng.int(0, 0xffffffff),
    ops,
    saveAt: rng.int(0, ops.length),
  };
}

/** Fewer ops, an earlier save, fewer stations, an earlier age. */
function* shrinkBoard(c: BoardCase): Iterable<BoardCase> {
  for (const ops of shrinkArray(c.ops)) yield { ...c, ops, saveAt: Math.min(c.saveAt, ops.length) };
  for (const saveAt of shrinkInt(c.saveAt)) yield { ...c, saveAt };
  for (const stations of shrinkArray(c.stations)) if (stations.length) yield { ...c, stations };
  for (const tier of shrinkInt(c.tier)) yield { ...c, tier };
}

function line(c: BoardCase) {
  resetStationIds(1);
  const map = emptyMap(4242, 96, 96, Terrain.Grass),
    track = new TrackGraph(96, 96);
  const builder = new Builder(
    map,
    new RegionState(map),
    track,
    new Economy(),
    storeWith({}).stores,
  );
  builder.free = true;
  // trees and rock in stripes beyond the platform rows, so a lumber yard or a quarry on either side
  // has ground to work (on bare grass the board rightly offers nothing for it)
  for (let y = LINE - 6; y <= LINE + 6; y++)
    if (Math.abs(y - LINE) > 1)
      for (let x = 0; x < 96; x++) map.terrain[y * 96 + x] = x % 2 ? Terrain.Rock : Terrain.Forest;
  for (let x = 2; x < 94; x++) track.place(x, LINE, 'straight', 1);
  // a spot already taken, or a town too close to another, is left out
  for (const s of c.stations) builder.placeStation(s.x, LINE + s.side, s.kind);
  return builder;
}

/** A board with its own purse and clock; the game saves those apart from the board. */
interface Desk {
  board: ContractBoard;
  economy: Economy;
  now: number;
}
function desk(builder: Builder, c: BoardCase, stream: number): Desk {
  const economy = new Economy();
  economy.tier = c.tier;
  return { board: new ContractBoard(new Rng(stream), builder, economy), economy, now: 0 };
}

/** One op on a desk: what the board answered, and the purse after it. */
function act(d: Desk, op: Op): string {
  const { board, economy } = d;
  let out: unknown = null;
  if (op.k === 'offer') out = board.generate(d.now, op.force);
  else if (op.k === 'wait') {
    d.now += op.days * daySeconds();
    board.tick(d.now);
    out = board.contracts.map((c) => c.status);
  } else {
    const list = op.k === 'accept' || op.k === 'decline' ? board.offers : board.active;
    const c = list[op.i % Math.max(1, list.length)];
    if (!c) out = null;
    else if (op.k === 'accept') out = board.accept(c, d.now);
    else if (op.k === 'decline') out = (board.decline(c), c.status);
    else if (op.k === 'cancel') out = board.cancel(c);
    else {
      const station = board.builder.stationById(c.destId);
      const amount = Math.max(1, Math.round((c.amount - c.delivered) * op.share));
      out = station
        ? board.onDelivery({ cargo: c.cargo, amount, origin: c.originId, station } as DeliveryEvent)
        : null;
    }
  }
  return `${JSON.stringify(out)}|${economy.money},${economy.earned}`;
}
const run = (d: Desk, ops: readonly Op[]) => ops.map((op) => act(d, op));

/** The board's save as text, its stream state as it is: a live and a restored board name it alike. */
const saveText = (board: ContractBoard) => JSON.stringify(board.toJSON());
const isU32 = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 2 ** 32;

/** Throws at the first op where two runs part. */
function sameRun(what: string, want: string[], got: string[], from: number, ops: readonly Op[]) {
  for (let i = 0; i < Math.max(want.length, got.length); i++)
    if (want[i] !== got[i])
      throw new Error(
        `${what}: the runs part at op ${from + i} (${JSON.stringify(ops[i])})\n  want ${want[i]}\n  got  ${got[i]}`,
      );
}

describe('ContractBoard randomness, over seeded boards', () => {
  it('answers the same from the same seed', () => {
    let offered = 0;
    forAll(
      genBoard,
      (c) => {
        const builder = line(c);
        const a = desk(builder, c, c.stream);
        const b = desk(builder, c, c.stream);
        const want = run(a, c.ops);
        sameRun('two boards from one seed', want, run(b, c.ops), 0, c.ops);
        expect(saveText(b.board)).toBe(saveText(a.board));
        if (a.board.contracts.length > 1) offered++;
      },
      { shrink: shrinkBoard },
    );
    // the runs are worth comparing: most boards draw more than one offer
    expect(offered).toBeGreaterThan(SEEDS.length / 2);
  });

  it('carries on the same after a save taken after any op', () => {
    let resumed = 0;
    forAll(
      genBoard,
      (c) => {
        const builder = line(c);
        const head = c.ops.slice(0, c.saveAt);
        const tail = c.ops.slice(c.saveAt);
        const a = desk(builder, c, c.stream);
        run(a, head);
        const save = JSON.stringify(a.board.toJSON());

        // loaded into a board on another stream, the clock and purse carried over by the game
        const b = desk(builder, c, (c.stream ^ 0x5a5a5a5a) >>> 0);
        b.board.load(JSON.parse(save) as ReturnType<ContractBoard['toJSON']>);
        Object.assign(b, { now: a.now });
        Object.assign(b.economy, {
          money: a.economy.money,
          earned: a.economy.earned,
        });
        // a twin of a that reloads its own save in place
        const twin = desk(builder, c, c.stream);
        run(twin, head);
        twin.board.load(
          JSON.parse(JSON.stringify(twin.board.toJSON())) as ReturnType<ContractBoard['toJSON']>,
        );

        const want = run(a, tail);
        sameRun('loaded on another stream', want, run(b, tail), c.saveAt, tail);
        sameRun('reloaded in place', want, run(twin, tail), c.saveAt, tail);
        expect(saveText(b.board)).toBe(saveText(a.board));
        expect(saveText(twin.board)).toBe(saveText(a.board));
        if (a.board.contracts.length > 0 && tail.some((op) => op.k === 'offer')) resumed++;
      },
      { shrink: shrinkBoard },
    );
    expect(resumed).toBeGreaterThan(SEEDS.length / 4);
  });

  it('saves its stream as a 32-bit integer after any op, and loads it back unchanged', () => {
    let moved = 0;
    forAll(
      genBoard,
      (c) => {
        const builder = line(c);
        const a = desk(builder, c, c.stream);
        const b = desk(builder, c, (c.stream ^ 0x5a5a5a5a) >>> 0);
        c.ops.forEach((op, i) => {
          act(a, op);
          const save = JSON.parse(saveText(a.board)) as ReturnType<ContractBoard['toJSON']>;
          if (!isU32(save.rng))
            throw new Error(
              `after op ${i} (${JSON.stringify(op)}) the stream saved as ${save.rng}`,
            );
          b.board.load(save);
          expect(b.board.toJSON().rng).toBe(save.rng);
        });
        if (a.board.toJSON().rng !== new Rng(c.stream).state) moved++;
      },
      { shrink: shrinkBoard },
    );
    // the boards drew: most streams moved from where they were seeded
    expect(moved).toBeGreaterThan(SEEDS.length / 2);
  });

  it('keeps its own stream when a save has no number for it', () => {
    const junk: ((rng: Rng) => unknown)[] = [
      () => undefined,
      () => null,
      (rng) => String(rng.int(0, 1000)),
      () => true,
      (rng) => [rng.int(0, 1000)],
      (rng) => ({ state: rng.int(0, 1000) }),
    ];
    forAll(
      (rng) => ({ c: genBoard(rng), stream: rng.int(0, 0xffffffff), rng: rng.pick(junk)(rng) }),
      ({ c, stream, rng }) => {
        const builder = line(c);
        const a = desk(builder, c, c.stream);
        run(a, c.ops);
        const old = JSON.parse(JSON.stringify(a.board.toJSON())) as Record<string, unknown>;
        if (rng === undefined) delete old.rng;
        else old.rng = rng;
        const b = desk(builder, c, stream);
        b.board.load(old as ReturnType<ContractBoard['toJSON']>);
        expect(b.board.toJSON().rng).toBe(new Rng(stream).state);
        // everything else the save holds is back
        const { rng: _a, ...want } = a.board.toJSON();
        const { rng: _b, ...got } = b.board.toJSON();
        void _a;
        void _b;
        expect(JSON.parse(JSON.stringify(got))).toEqual(JSON.parse(JSON.stringify(want)));
      },
      { shrink: ({ c, ...rest }) => [...shrinkBoard(c)].map((s) => ({ c: s, ...rest })) },
    );
  });
});

describe('what a contract holds', () => {
  it('names no ticket, in an offer or in the save of the board', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const [offer] = draw(board, 1, true);
    expect(offer).not.toBeNull();
    expect(JSON.stringify(board.toJSON())).not.toMatch(/ticket|completedToday/i);
  });

  it('loads a board a build with tickets saved, and writes it back without them', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    draw(board, 2, true);
    const old = JSON.parse(JSON.stringify(board.toJSON())) as ReturnType<ContractBoard['toJSON']>;
    const text = JSON.stringify(board.toJSON());
    const back = new ContractBoard(new Rng(SEED ^ 1), builder, economy);
    back.load({ ...old, completedToday: 3 } as typeof old);
    expect(JSON.stringify(back.toJSON())).toBe(text);
  });

  it('pays money alone: a late delivery that finishes one adds its payout and nothing else', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const c = board.generate(NOW, true)!;
    board.accept(c, NOW);
    const before = JSON.stringify(economy.toJSON());
    const station = builder.stationById(c.destId)!;
    const money = economy.money;
    // late and first in a row: no speed bonus, no streak bonus, the payout as offered
    board.onDelivery(
      { cargo: c.cargo, amount: c.amount, origin: c.originId, station } as DeliveryEvent,
      NOW + c.duration * 0.9,
    );
    expect(c.status).toBe('done');
    expect(economy.money).toBe(money + c.payout);
    const { money: _m, earned: _e, ...rest } = JSON.parse(before) as Record<string, unknown>;
    void [_m, _e];
    expect(economy.toJSON()).toMatchObject(rest);
  });
});

describe('the offers of a build, held against golden values', () => {
  /** All an offer asks and pays, in the order the fields read on its card. */
  const terms = (c: Contract) => [
    c.templateId,
    c.name,
    c.rarity,
    c.cargo,
    c.amount,
    c.originId,
    c.destId,
    c.payout,
    c.duration,
    c.expires,
  ];
  const digest = (v: unknown) =>
    createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);

  /**
   * The goldens were taken from the build that still paid tickets, whose fields went out of every
   * contract without a draw of the stream changing. They pin the money, the number of offers and
   * their order: a change that moves one is a change to the game, not a number to update.
   * Re-blessed once, on purpose, with the Epic and Legendary rewards (15 and 50 became 6 and 12): the
   * draws, the asks and the deadlines are what they were, and only the payouts moved.
   */
  it.each([
    [0, '5f0d135b3541c7f1'],
    [1, 'a31e4fc331c40935'],
    [2, '39bb623823fa1112'],
  ])('age %i: forty offers in a row', (tier, want) => {
    const { builder, economy } = world(true);
    economy.tier = tier;
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const offers = draw(board, 40, true);
    expect(offers.every((c) => c !== null)).toBe(true);
    expect(digest(offers.map((c) => terms(c!)))).toBe(want);
  });

  /** Sixty days of daily ticks; `fast` false switches the empty-slot fill off, leaving the long refresh. */
  const sixtyDays = (fast: boolean) => {
    resetStationIds(1);
    const { builder, economy } = world(true);
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    if (!fast) (board as unknown as { nextFill: number }).nextFill = Infinity;
    const seen: unknown[] = [];
    for (let day = 0; day < 60; day++) {
      board.tick(day * daySeconds());
      seen.push(board.offers.map(terms));
    }
    expect(seen.flat().length).toBeGreaterThan(0);
    return seen;
  };

  it('the long refresh alone is the board it always was: sixty days', () => {
    expect(digest(sixtyDays(false))).toBe('b761ec23e9a88547');
  });

  it('with the empty-slot fill, the first twenty-eight days are the same and the empty slot after the first offer expires is filled', () => {
    const slow = sixtyDays(false),
      fast = sixtyDays(true);
    // an offer lives 28 days: up to then the fill has nothing to do
    expect(fast.slice(0, 28)).toEqual(slow.slice(0, 28));
    const empty = (r: unknown[]) => r.map((d) => (d as unknown[]).length === 0).join('');
    // a slot is empty for one sampled day at most (the tick an offer expires), never for a stretch
    expect(empty(fast)).not.toContain('truetrue');
    expect(empty(slow)).toContain('true'.repeat(10));
    expect(digest(fast)).toBe('febf0300562442eb');
  });
});

describe('the first offer does not wait for the long refresh', () => {
  const DAY = daySeconds();
  /** Ticks a board in quarter-day steps from `from` for `days`, returning the time of its first offer. */
  function firstOfferAfter(board: ContractBoard, from: number, days: number): number | null {
    for (let t = from; t <= from + days * DAY; t += DAY / 8) {
      board.tick(t);
      if (board.offers.length) return t;
    }
    return null;
  }

  it.each(SEEDS.slice(0, 6))(
    'seed %i: an offer stands within a day of the first valid pair',
    (seed) => {
      const map = emptyMap(4242, 96, 96, Terrain.Grass),
        track = new TrackGraph(96, 96),
        economy = new Economy();
      const regions = new RegionState(map);
      const builder = new Builder(map, regions, track, economy, storeWith({}).stores);
      builder.free = true;
      const board = new ContractBoard(new Rng(seed), builder, economy);
      // days pass with no station at all: nothing is offered and the stream is left alone
      const before = board.rng.state;
      expect(firstOfferAfter(board, 0, 3)).toBeNull();
      expect(board.rng.state).toBe(before);
      // one producer alone is no pair either
      for (let x = 2; x < 40; x++) track.place(x, 30, 'straight', 1);
      expect(builder.placeStation(10, 31, 'farm')).not.toBeNull();
      expect(firstOfferAfter(board, 3 * DAY, 2)).toBeNull();
      expect(board.rng.state).toBe(before);
      // the acceptor arrives: the first offer is there within a game day
      const placedAt = 5 * DAY + 123;
      expect(builder.placeStation(30, 31, 'town')).not.toBeNull();
      const at = firstOfferAfter(board, placedAt, 1);
      expect(at).not.toBeNull();
      expect(at! - placedAt).toBeLessThanOrEqual(DAY);
      expect(rules.contractRefreshDays * DAY).toBeGreaterThan(DAY * 2);
    },
  );

  it('refills an emptied offer slot within a day, not at the next long refresh', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    board.tick(0);
    expect(board.offers.length).toBeGreaterThan(0);
    for (const o of [...board.offers]) board.decline(o);
    expect(board.offers).toEqual([]);
    const at = firstOfferAfter(board, 1000, 1);
    expect(at).not.toBeNull();
  });
});

describe('an offer can be met by the pair it names', () => {
  /**
   * The invariant: every offer the board makes asks no more than its origin can have by the
   * deadline (what stands there plus what it makes, with margin), and no more than a modest train
   * can carry in that time. Held over seeds, ages, ground, stock, tuning and forced offers.
   */
  interface Case {
    stream: number;
    tier: number;
    factor: number;
    stock: number;
    deadlineMul: number;
    productionMul: number;
    n: number;
  }
  const genCase = (rng: Rng): Case => ({
    stream: rng.int(0, 0xffffffff),
    tier: rng.int(0, 2),
    factor: rng.pick([0.15, 0.4, 1, 1.6]),
    stock: rng.pick([0, 0, 5, 40, 400]),
    deadlineMul: rng.pick([0.5, 1, 2]),
    productionMul: rng.pick([0.5, 1, 2]),
    n: rng.int(1, 25),
  });
  function* shrinkCase(c: Case): Iterable<Case> {
    for (const n of shrinkInt(c.n)) if (n >= 1) yield { ...c, n };
    for (const tier of shrinkInt(c.tier)) yield { ...c, tier };
  }

  it('asks nothing its origin and a modest train cannot meet in the time given', () => {
    let offered = 0;
    forAll(
      genCase,
      (c) => {
        Object.assign(rules, DEFAULT_RULES);
        rules.deadlineMul = c.deadlineMul;
        rules.productionMul = c.productionMul;
        resetStationIds(1);
        const { builder, economy } = world();
        economy.tier = c.tier;
        for (const s of builder.stations) {
          s.terrainFactor = c.factor;
          if (s.def.produces.length)
            for (const p of s.def.produces) s.storage.set(p.cargo, c.stock);
        }
        const board = new ContractBoard(new Rng(c.stream), builder, economy);
        for (let i = 0; i < c.n; i++) {
          const o = board.generate(NOW, true);
          if (!o) continue;
          offered++;
          const from = builder.stations.find((s) => s.id === o.originId)!;
          const to = builder.stations.find((s) => s.id === o.destId)!;
          expect(isFeasible(o, from, to), `${o.name}: ${o.amount} ${o.cargo}`).toBe(true);
          // the ask is no more than the share of what the origin can have by the deadline
          const days = o.duration / daySeconds();
          expect(o.amount).toBeLessThanOrEqual(
            supplyWithin(from, o.cargo, days) * SUPPLY_MARGIN + 1e-6,
          );
          expect(o.amount).toBeGreaterThanOrEqual(1);
        }
      },
      { shrink: shrinkCase },
    );
    // the runs are worth reading: most of them did draw an offer
    expect(offered).toBeGreaterThan(SEEDS.length);
  });

  it('gives the first offer of a fresh farm a size its output can fill within its deadline', () => {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    for (let i = 0; i < 20; i++) {
      const o = board.generate(NOW, true);
      if (!o) continue;
      const from = builder.stations.find((s) => s.id === o.originId)!;
      const days = o.duration / daySeconds();
      expect(from.stored(o.cargo) + outputPerDay(from) * days).toBeGreaterThanOrEqual(o.amount);
    }
  });

  it('offers nothing for a producer on ground that makes next to nothing', () => {
    const { builder, economy } = world();
    for (const s of builder.stations) s.terrainFactor = 0.001;
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    expect(board.canGenerate()).toBe(false);
    expect(board.generate(NOW, true)).toBeNull();
  });
});

describe('what a contract pays and costs: fine, speed bonus, streak', () => {
  /** A board with one contract accepted at NOW; `finish(c, elapsedShare)` delivers it that far into its deadline. */
  function desk() {
    const { builder, economy } = world();
    const board = new ContractBoard(new Rng(SEED), builder, economy);
    const take = () => {
      const c = board.generate(NOW, true)!;
      expect(board.accept(c, NOW)).toBe(true);
      return c;
    };
    const finish = (c: Contract, share: number) => {
      const station = builder.stationById(c.destId)!;
      const at = NOW + c.duration * share;
      board.onDelivery(
        { cargo: c.cargo, amount: c.amount, origin: c.originId, station } as DeliveryEvent,
        at,
      );
    };
    return { board, economy, take, finish };
  }

  it('fines a miss at the payout times the rule times the mode multiplier, and never on Easy', () => {
    const { board, take } = desk();
    const c = take();
    const fine = (mul: number) => {
      rules.failPenaltyMul = mul;
      return board.failFine(c);
    };
    expect(fine(1)).toBe(Math.round(c.payout * content.contracts.failFine));
    expect(fine(2)).toBe(Math.round(c.payout * content.contracts.failFine * 2));
    expect(fine(0)).toBe(0);
    // the shipped rule is a real fine, and Hard is twice Normal
    expect(content.contracts.failFine).toBeGreaterThan(0);
    expect(modeRules('easy').failPenaltyMul).toBe(0);
    expect(modeRules('hard').failPenaltyMul).toBe(2 * modeRules('normal').failPenaltyMul);
  });

  it('charges half the fine for a cancel: never more than failing, nothing where failing is free', () => {
    const { board, take } = desk();
    const c = take();
    expect(content.contracts.cancelFineShare).toBe(0.5);
    for (const mode of ['easy', 'normal', 'hard'] as const) {
      rules.failPenaltyMul = modeRules(mode).failPenaltyMul;
      const fail = board.failFine(c);
      const cancel = board.cancelFine(c);
      expect(cancel, mode).toBeLessThanOrEqual(fail);
      expect(Math.abs(cancel - fail / 2), mode).toBeLessThanOrEqual(0.5);
      if (fail === 0) expect(cancel, mode).toBe(0);
      else expect(cancel, mode).toBeGreaterThan(0);
    }
    rules.failPenaltyMul = modeRules('normal').failPenaltyMul;
  });

  it('never auto-accepts an offer whose fine the money does not cover, and asks instead', () => {
    const { board, economy } = desk();
    for (const policy of ['accept', 'prompt', 'deny'] as const) {
      for (const covered of [true, false]) {
        const offer = board.generate(NOW, true)!;
        economy.money = covered ? board.failFine(offer) + 1 : board.failFine(offer);
        expect(board.fineCovered(offer)).toBe(covered);
        const result = answerOffer(board, offer, policy, NOW);
        const label = `${policy}, fine ${covered ? 'covered' : 'not covered'}`;
        if (policy === 'deny') expect(result, label).toBe('declined');
        else if (policy === 'accept' && covered) expect(result, label).toBe('accepted');
        else expect(result, label).toBe('asked');
        // a left-over offer stays an offer the player is asked about; nothing else changed it
        expect(offer.status, label).toBe(
          result === 'asked' ? 'offer' : result === 'declined' ? 'expired' : 'active',
        );
        if (offer.status === 'active') board.cancel(offer);
        if (offer.status === 'offer') board.decline(offer);
      }
    }
  });

  it('counts the fines of the contracts already taken before it auto-accepts another', () => {
    const { board, economy } = desk();
    // land for two active contracts: the fines are what stands in the way, not the land
    rules.contractOfferCount = 2;
    economy.money = 1e6;
    const first = board.generate(NOW, true)!;
    expect(answerOffer(board, first, 'accept', NOW)).toBe('accepted');
    const second = board.generate(NOW, true)!;
    // enough for either fine alone, and one short of leaving anything after both
    const both = board.failFine(first) + board.failFine(second);
    economy.money = both;
    expect(board.fineCovered(second)).toBe(true);
    expect(answerOffer(board, second, 'accept', NOW)).toBe('asked');
    expect(second.status).toBe('offer');
    economy.money = both + 1;
    expect(answerOffer(board, second, 'accept', NOW)).toBe('accepted');
  });

  it('auto-accepts anything on Easy, where a miss costs nothing', () => {
    const { board, economy } = desk();
    rules.failPenaltyMul = modeRules('easy').failPenaltyMul;
    const offer = board.generate(NOW, true)!;
    economy.money = 1;
    expect(board.failFine(offer)).toBe(0);
    expect(answerOffer(board, offer, 'accept', NOW)).toBe('accepted');
  });

  it('keeps the quick-delivery window open until the share of the deadline the rule names', () => {
    const { board, take } = desk();
    const c = take();
    const bonus = Math.round(c.payout * rules.contractSpeedBonus);
    const at = (share: number) => NOW + c.duration * share;
    const w = board.speedWindow(c, at(0.1))!;
    expect(w.bonus).toBe(bonus);
    expect(w.left).toBeCloseTo(c.duration * (rules.contractSpeedWithin - 0.1), 6);
    // it agrees with what completing would pay: open exactly while the bonus applies
    for (const share of [
      0,
      0.25,
      rules.contractSpeedWithin,
      rules.contractSpeedWithin + 0.01,
      0.9,
    ]) {
      expect(board.speedWindow(c, at(share)) !== null, `at ${share}`).toBe(
        board.payoutParts(c, at(share)).speedBonus > 0,
      );
    }
    c.status = 'done';
    expect(board.speedWindow(c, at(0.1))).toBeNull();
  });

  it('says what a failure or a cancellation ended: the streak it was', () => {
    const { board, take, finish } = desk();
    const events: ContractEvent[] = [];
    board.onEvent = (e) => events.push(e);
    for (let i = 0; i < 3; i++) finish(take(), 0.9);
    expect(board.stats.streak).toBe(3);
    const a = take();
    expect(board.cancel(a)).toBe(true);
    expect(events.at(-1)).toMatchObject({ kind: 'cancelled', lostStreak: 3 });
    expect(board.stats.streak).toBe(0);
    const b = take();
    board.tick(b.expires);
    expect(events.at(-1)).toMatchObject({ kind: 'failed', lostStreak: 0 });
  });

  it('adds the speed bonus only at or before the share of the deadline the rule names', () => {
    const { board, economy, take, finish } = desk();
    const within = rules.contractSpeedWithin;
    for (const [share, quick] of [
      [0.1, true],
      [within, true],
      [within + 0.01, false],
      [0.99, false],
    ] as const) {
      const c = take();
      const before = economy.money;
      board.stats.streak = 0;
      finish(c, share);
      const want = c.payout + (quick ? Math.round(c.payout * rules.contractSpeedBonus) : 0);
      expect(economy.money - before, `finished ${share} into the deadline`).toBe(want);
    }
  });

  it('raises the streak on a completion, caps its bonus, and a failure or a cancellation ends it', () => {
    const { board, economy, take, finish } = desk();
    // a late finish earns no speed bonus, so the money shows the streak alone
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) {
      const c = take();
      const before = economy.money;
      finish(c, 0.9);
      seen.push((economy.money - before) / c.payout - 1);
      expect(board.stats.streak).toBe(i + 1);
    }
    for (let i = 0; i < seen.length; i++)
      expect(seen[i]).toBeCloseTo(
        Math.min(rules.contractStreakMax, i * rules.contractStreakStep),
        2,
      );
    expect(Math.max(...seen)).toBeCloseTo(rules.contractStreakMax, 2);
    expect(board.stats.streak).toBeGreaterThan(rules.contractStreakMax / rules.contractStreakStep);
    // a failure resets it, and so does giving one up
    const f = take();
    board.tick(f.expires);
    expect(f.status).toBe('failed');
    expect(board.stats.streak).toBe(0);
    finish(take(), 0.9);
    expect(board.stats.streak).toBe(1);
    const g = take();
    expect(board.cancel(g)).toBe(true);
    expect(board.stats.streak).toBe(0);
  });

  it('hands the parts of the payout to the completion event, adding up to what was paid', () => {
    const { board, economy, take, finish } = desk();
    const events: ContractEvent[] = [];
    board.onEvent = (e) => events.push(e);
    board.stats.streak = 3;
    const c = take();
    const before = economy.money;
    finish(c, 0.2);
    const done = events.find((e) => e.kind === 'completed')!;
    const p = done.parts!;
    expect(p.base).toBe(c.payout);
    expect(p.streak).toBe(3);
    expect(p.speedBonus).toBeGreaterThan(0);
    expect(p.streakBonus).toBeGreaterThan(0);
    expect(p.total).toBe(p.base + p.speedBonus + p.streakBonus);
    expect(economy.money - before).toBe(p.total);
  });

  it('keeps the streak through a save, and gives a save without one a streak of 0', () => {
    const { board, take, finish } = desk();
    for (let i = 0; i < 3; i++) finish(take(), 0.9);
    const saveA = saved(board) as ReturnType<ContractBoard['toJSON']>;
    expect(saveA.stats.streak).toBe(3);
    const { builder, economy } = world();
    const b = new ContractBoard(new Rng(SEED), builder, economy);
    b.load(saveA);
    expect(b.stats.streak).toBe(3);
    const old = JSON.parse(JSON.stringify(saveA)) as Record<string, Record<string, unknown>>;
    delete old.stats.streak;
    const c = new ContractBoard(new Rng(SEED), builder, economy);
    c.load(old as unknown as ReturnType<ContractBoard['toJSON']>);
    expect(c.stats.streak).toBe(0);
  });
});

describe('rarity and land in the shipped data', () => {
  it('keeps one rare roll from deciding a run', () => {
    // the mean multiplier over the weights stays under 2.5, and no rarity pays more than 15x common
    const rs = content.contracts.rarities;
    const total = rs.reduce((n, r) => n + r.weight, 0);
    const mean = rs.reduce((n, r) => n + r.weight * r.rewardMul, 0) / total;
    expect(mean).toBeLessThan(2.5);
    expect(Math.max(...rs.map((r) => r.rewardMul))).toBeLessThanOrEqual(15);
    // rarer is never worth less
    const byWeight = [...rs].sort((a, b) => b.weight - a.weight);
    for (let i = 1; i < byWeight.length; i++)
      expect(byWeight[i].rewardMul).toBeGreaterThanOrEqual(byWeight[i - 1].rewardMul);
  });

  it('prices the first ring of land by the mode: Easy below Normal below Hard', () => {
    const price = (m: GameMode) => modeRules(m).chunkCost;
    expect(price('easy')).toBeLessThan(price('normal'));
    expect(price('normal')).toBeLessThan(price('hard'));
    expect(price('normal')).toBe(DEFAULT_RULES.chunkCost);
  });
});
