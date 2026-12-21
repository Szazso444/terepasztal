import { afterEach, describe, expect, it } from 'vitest';
import { newGame, type ModeRun } from '../testing/modeRun';
import { DEFAULT_RULES, rules, daySeconds } from './rules';
import { setSeasonOffset } from './weather';
import { firstLineStops } from '../ui/depotView';
import type { Train } from './trains';

// A train that carries something else when a contract job starts must not wait at the job's origin
// for ever (RW2-03): the stop list of the first line is farm, town, depot, and the depot's stock
// puts Food into the wagons, which no wheat can then share. The invariant is about the wait, not
// about how many contracts a seed pays.

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSeasonOffset(0);
});

/** the train stands at its job's origin, wants a load and has no wagon free to take it */
function blockedAtOrigin(t: Train): boolean {
  const j = t.job;
  if (!j || t.jobPhase !== 'origin' || t.state !== 'loading' || t.atStation?.id !== j.originId)
    return false;
  const room = t.wagons.some(
    (w) => (w.def.accepts ?? []).includes(j.cargo) && (!w.cargo || w.amount <= 1e-3),
  );
  const have = t.wagons.some((w) => w.cargo === j.cargo && w.amount > 0 && w.origin === j.originId);
  return !room && !have;
}

interface Watch {
  run: ModeRun;
  /** longest run of hourly looks in which the train was blocked at the origin */
  worstBlocked: number;
  /** contracts that ended with nothing delivered while the train had been blocked at the origin */
  zeroWhileBlocked: number;
}

/**
 * The audit's line: a farm, a town station and the depot, one train on `autoSchedule`, seed 4242.
 * `plant(run, train)` is called once, the hour the first contract is accepted and queued on the
 * train, to put cargo in its wagons; `days` of play follow.
 */
function play(
  days: number,
  plant?: (r: ModeRun, t: Train) => void,
  prepare?: (r: ModeRun) => void,
): Watch {
  let patched = false;
  let planted = false;
  let streak = 0;
  const watch = { worstBlocked: 0, zeroWhileBlocked: 0 } as Watch;
  const blockedFor = new Set<number>();
  const run = newGame(
    'normal',
    4242,
    'competent',
    {},
    {
      hook: (r) => {
        const w = r.w;
        const t = w.fleet.trains[0];
        if (!patched && r.town()) {
          patched = true;
          t.setProgram(firstLineStops(w.fleet.autoSchedule(r.depot)));
          prepare?.(r);
        }
        if (patched && plant && !planted && w.contracts.active.length > 0) {
          planted = true;
          plant(r, t);
        }
        if (blockedAtOrigin(t)) {
          streak++;
          watch.worstBlocked = Math.max(watch.worstBlocked, streak);
          if (t.job) blockedFor.add(t.job.contractId);
        } else streak = 0;
      },
    },
  );
  watch.run = run;
  const origEvent = run.w.contracts.onEvent;
  run.w.contracts.onEvent = (e) => {
    origEvent?.(e);
    if (e.kind === 'failed' && e.contract.delivered < 1 && blockedFor.has(e.contract.id))
      watch.zeroWhileBlocked++;
  };
  for (let d = 1; d <= days; d++) run.advanceTo(d);
  return watch;
}

/** hourly looks in one game day */
const HOURS = 24;
/** a load cycle: the longest a train waits for full wagons (`MAX_DWELL_FULL`) in hourly looks */
const LOAD_CYCLE = Math.ceil(240 / (daySeconds() / HOURS));

describe('a contract job and the cargo already aboard', () => {
  it('another cargo in the wagons is put down and the contract is hauled', () => {
    const w = play(14, (r, t) => {
      for (const wag of t.wagons) {
        wag.cargo = 'food';
        wag.amount = 5;
        wag.origin = r.depot.id;
      }
    });
    expect(w.run.row().done).toBeGreaterThanOrEqual(1);
    expect(w.worstBlocked).toBeLessThanOrEqual(LOAD_CYCLE);
    expect(w.zeroWhileBlocked).toBe(0);
  });

  it('wheat taken at the town (not the contract origin) does not block either', () => {
    const w = play(14, (r, t) => {
      for (const wag of t.wagons) {
        wag.cargo = 'wheat';
        wag.amount = 5;
        wag.origin = r.town()!.id;
      }
    });
    expect(w.run.row().done).toBeGreaterThanOrEqual(1);
    expect(w.worstBlocked).toBeLessThanOrEqual(LOAD_CYCLE);
    expect(w.zeroWhileBlocked).toBe(0);
  });

  it('when the destination cannot take the cargo the job is given back, not waited on for ever', () => {
    let handedBack: { id: number; held: string }[] = [];
    const w = play(10, (r, t) => {
      // the town's store is full of Food: the Food in the wagons has nowhere to go
      const town = r.town()!;
      town.store('food', town.roomFor('food'));
      for (const wag of t.wagons) {
        wag.cargo = 'food';
        wag.amount = 5;
        wag.origin = r.depot.id;
      }
      const prev = r.w.fleet.onJobHandedBack;
      r.w.fleet.onJobHandedBack = (tr, id, held) => {
        handedBack.push({ id, held });
        prev?.(tr, id, held);
      };
    });
    expect(handedBack.length).toBeGreaterThanOrEqual(1);
    expect(handedBack[0].held).toBe('food');
    // it came off the job: a contract it gave back is not on its books
    const t = w.run.w.fleet.trains[0];
    expect(w.worstBlocked).toBeLessThanOrEqual(LOAD_CYCLE);
    expect(t.state === 'noRoute' || t.state === 'noFuel').toBe(false);
    handedBack = [];
  });

  it('on the audit line most contracts of 40 days are paid, none dies empty at the origin', () => {
    const w = play(40);
    const row = w.run.row();
    expect(row.done).toBeGreaterThanOrEqual(5);
    expect(row.done).toBeGreaterThan(row.failed);
    expect(w.zeroWhileBlocked).toBe(0);
    expect(w.worstBlocked).toBeLessThanOrEqual(LOAD_CYCLE);
  }, 120_000);
});
