import { afterEach, describe, expect, it } from 'vitest';
import { newGame, type ModeRun } from '../testing/modeRun';
import { DEFAULT_RULES, rules, daySeconds } from './rules';
import { setSeasonOffset } from './weather';
import { firstLineStops } from '../ui/depotView';
import { resetTrainIds, type Train } from './trains';
import type { Contract } from './contracts';
import { jamScene } from '../testing/jamScene';
import { STR } from '../strings';
import { contractTitle } from './contracts';
import { cargoName } from './cargo';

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

  it('a contract given back is hauled by the same train once its wagons have been emptied', () => {
    const back: Contract[] = [];
    const w = play(14, (r, t) => {
      const town = r.town()!;
      town.store('food', town.roomFor('food'));
      for (const wag of t.wagons) {
        wag.cargo = 'food';
        wag.amount = 5;
        wag.origin = r.depot.id;
      }
      const prev = r.w.fleet.onJobHandedBack;
      r.w.fleet.onJobHandedBack = (tr, id, held) => {
        const c = r.w.contracts.byId(id)!;
        prev?.(tr, id, held);
        // the only train is the one that gave it back: nobody has the contract for now
        if (!back.length) expect(c.trainId).toBeNull();
        back.push(c);
        // the town eats: on its next call the train can put the Food down
        town.take('food', town.stored('food'));
      };
    });
    expect(back.length).toBeGreaterThanOrEqual(1);
    expect(back[0].trainId).toBe(w.run.w.fleet.trains[0].id);
    expect(back[0].delivered).toBeGreaterThan(0);
  }, 60_000);

  it('on the audit line most contracts of 40 days are paid, none dies empty at the origin', () => {
    const w = play(40);
    const row = w.run.row();
    expect(row.done).toBeGreaterThanOrEqual(5);
    expect(row.done).toBeGreaterThan(row.failed);
    expect(w.zeroWhileBlocked).toBe(0);
    expect(w.worstBlocked).toBeLessThanOrEqual(LOAD_CYCLE);
  }, 120_000);
});

describe('a contract whose train gave it back', () => {
  /** the opening with one train on a wheat contract, which it then gives back over Food aboard */
  function handedBack() {
    resetTrainIds();
    const s = jamScene();
    for (let h = 0; h < 24 * 6 && !s.acceptOffer(); h++) s.run(daySeconds() / 24);
    const c = s.w.contracts.active[0];
    expect(c.trainId).toBe(s.t1.id);
    s.t1.dropJob(c.id);
    s.w.fleet.onJobHandedBack!(s.t1, c.id, 'food');
    const notice = () => {
      s.w.notices.refresh({
        trains: s.w.fleet.trains,
        builder: s.w.builder,
        power: s.w.power,
        wear: s.w.builder.wear,
        jams: s.w.fleet.jamGroups(),
      });
      return s.w.notices.list.find((n) => n.key === `contract:${c.id}:train`)?.text;
    };
    return { s, c, jobs: s.w.contractJobs, notice };
  }

  it('says that the full wagons are the reason when no other train can take over', () => {
    const { c, jobs, notice } = handedBack();
    expect(c.trainId).toBeNull();
    expect(jobs.heldBack(c)).toBe('food');
    expect(notice()).toBe(STR.notice.contractTrainFull(contractTitle(c.name), cargoName('food')));
  });

  it('is open to that train again when a wagon for its cargo is emptied, not before', () => {
    const { s, c, jobs } = handedBack();
    jobs.reassignOrphans();
    expect(c.trainId).toBeNull();
    s.w.fleet.onWagonsFreed!(s.t1, new Set(['coal']));
    expect(c.trainId).toBeNull();
    s.w.fleet.onWagonsFreed!(s.t1, new Set([c.cargo]));
    expect(c.trainId).toBe(s.t1.id);
    // the same train: what blocked it is still part of the story
    expect(jobs.heldBack(c)).toBe('food');
  });

  it('does not blame the first train’s wagons once another train has it', () => {
    const { s, c, jobs } = handedBack();
    let t2: Train | null = null;
    for (let h = 0; h < 48 && !t2; h++) {
      s.run(daySeconds() / 24);
      try {
        t2 = s.addTrain('T2');
      } catch {
        /* a train still stands at the gate */
      }
    }
    // T1 may have emptied its wagons meanwhile: what counts is the contract on the other train
    s.t1.dropJob(c.id);
    s.w.fleet.onJobHandedBack!(s.t1, c.id, 'food');
    expect(c.trainId).toBe(t2!.id);
    expect(jobs.heldBack(c)).toBeNull();
  });
});
