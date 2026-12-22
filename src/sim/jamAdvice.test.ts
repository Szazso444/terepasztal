import { describe, it, expect, beforeEach, vi } from 'vitest';
import { jamScene, type JamScene, type Siding } from '../testing/jamScene';
import { rules, DEFAULT_RULES, daySeconds } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { resetTrainIds, type Train } from './trains';
import { STR } from '../strings';
import { contractTitle } from './contracts';
import { trainsWithoutPassingPlace } from './passingPlace';
import { Fleet } from './fleet';
import { CARGO } from './cargo';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
});

const LOOP: Siding = { kind: 'loop', at: 4, length: 2 };
const DEAD_END_FARM: Siding = { kind: 'dead-end', at: 4, throat: 'farm', length: 3 };
const DEAD_END_DEPOT: Siding = { kind: 'dead-end', at: 4, throat: 'depot', length: 3 };

/** The notices as the game refreshes them, from the fleet's own jams. */
function notices(s: JamScene) {
  const { w } = s;
  w.notices.refresh({
    trains: w.fleet.trains,
    builder: w.builder,
    power: w.power,
    wear: w.builder.wear,
    jams: w.fleet.jamGroups(),
  });
  return w.notices.list;
}

interface Run {
  s: JamScene;
  arrivals: Map<string, number>;
  /** hours at which a jam was in force with no `jam` notice naming its trains */
  unnoticed: string[];
  /** hours at which a jam was in force */
  jammedHours: number;
}

/** One train out, a second added as soon as the depot lets it, then `days` of play, checked hourly. */
function play(siding: Siding | undefined, days: number, contracts = false, town = true): Run {
  const s = jamScene({ siding, town });
  const { w } = s;
  const arrivals = new Map<string, number>();
  const prev = w.fleet.onArrive;
  w.fleet.onArrive = (t, st) => {
    if (st.def.id === 'farm') arrivals.set(t.name, (arrivals.get(t.name) ?? 0) + 1);
    prev?.(t, st);
  };
  const run: Run = { s, arrivals, unnoticed: [], jammedHours: 0 };
  let second = false;
  for (let hour = 0; hour < 24 * days; hour++) {
    s.run(daySeconds() / 24);
    if (contracts && w.contracts.active.length === 0) s.acceptOffer();
    if (!second)
      try {
        s.addTrain('T2');
        second = true;
      } catch {
        /* a train still stands at the gate */
      }
    const jams = w.fleet.jamGroups();
    if (!jams.length) continue;
    run.jammedHours++;
    const list = notices(s);
    for (const j of jams) {
      const n = list.find((x) => x.key === `jam:${j.ids.join('-')}`);
      const ok =
        !!n &&
        n.type === 'jam' &&
        j.names.every((name) => n.text.includes(name)) &&
        n.target?.kind === 'tile';
      if (!ok) run.unnoticed.push(`hour ${hour}: ${j.names.join('+')}`);
    }
  }
  return run;
}

describe('a second train on a single line', () => {
  it('without a passing loop the two jam, and the player is told at every moment the jam stands', () => {
    const r = play(undefined, 10, false, false);
    expect(r.s.w.fleet.traffic.counters.deadlocks).toBeGreaterThan(0);
    expect(r.jammedHours).toBeGreaterThan(0);
    expect(r.unnoticed).toEqual([]);
  }, 300_000);

  it.each([
    ['its switch towards the farm', DEAD_END_FARM],
    ['its switch towards the depot', DEAD_END_DEPOT],
  ])(
    'a dead-end siding (%s) does not clear it',
    (_name, siding) => {
      const r = play(siding, 10, false, false);
      expect(r.s.w.fleet.traffic.counters.deadlocks).toBeGreaterThan(0);
      expect(r.unnoticed).toEqual([]);
    },
    300_000,
  );

  it.each([2, 3])(
    'a passing loop of %i tiles between the switches: no jam, both trains keep working',
    (length) => {
      const r = play({ kind: 'loop', at: 4, length }, 10, false, false);
      expect(r.s.w.fleet.traffic.counters.deadlocks).toBe(0);
      expect(r.jammedHours).toBe(0);
      expect(r.arrivals.get('T1') ?? 0).toBeGreaterThanOrEqual(5);
      expect(r.arrivals.get('T2') ?? 0).toBeGreaterThanOrEqual(5);
    },
    300_000,
  );

  it('a loop too short for the longer train (one tile between the switches, three tiles of track for a 2.3-tile train) still jams', () => {
    const r = play({ kind: 'loop', at: 4, length: 1 }, 10, false, false);
    expect(r.s.w.fleet.traffic.counters.deadlocks).toBeGreaterThan(0);
    expect(r.unnoticed).toEqual([]);
  }, 300_000);

  it('the notice and the contract dispatch: nothing is handed to a jammed train', () => {
    const r = play(undefined, 10, true);
    const { w } = r.s;
    expect(r.jammedHours).toBeGreaterThan(0);
    expect(r.unnoticed).toEqual([]);
    // every train is held: a contract accepted now has no train, and says why at once
    const held = w.fleet.jamGroups().flatMap((g) => g.ids);
    expect(w.fleet.trains.every((t) => held.includes(t.id))).toBe(true);
    for (const c of [...w.contracts.active]) w.contracts.cancel(c);
    let offer = w.contracts.offers.find((c) => c.cargo === 'wheat');
    for (let i = 0; !offer && i < 24 * 5; i++) {
      r.s.run(daySeconds() / 24);
      offer = w.contracts.offers.find((c) => c.cargo === 'wheat');
    }
    expect(offer).toBeTruthy();
    w.contracts.accept(offer!, w.clock.time);
    expect(offer!.trainId).toBeNull();
    const n = notices(r.s).find((x) => x.key === `contract:${offer!.id}:train`);
    expect(n?.text).toBe(STR.notice.contractTrainsJammed(contractTitle(offer!.name)));
    // and no contract is queued on a train that is in a jam now
    for (const t of w.fleet.trains)
      if (w.fleet.inJam(t.id)) expect(t.jobs.filter((j) => j.contractId === offer!.id)).toEqual([]);
  }, 300_000);
});

describe('a train held behind another', () => {
  it('is not stuck while the train in front loads or runs, nor once the two block each other: the jam says so', () => {
    const s = jamScene();
    const { w } = s;
    // a slow farm, so the first train loads for a long time with the second waiting behind it
    rules.productionMul = 3;
    let accepted = false;
    let second = false;
    let calmHours = 0;
    const stuckWhileWorking: string[] = [];
    let stuckInJam = 0;
    let jamHours = 0;
    for (let hour = 0; hour < 24 * 10; hour++) {
      s.run(daySeconds() / 24);
      if (!accepted) accepted = s.acceptOffer();
      if (accepted && !second)
        try {
          s.addTrain('T2');
          second = true;
        } catch {
          /* the gate is busy */
        }
      const jammed = w.fleet.jamGroups().flatMap((g) => g.ids);
      const stuck = w.fleet.traffic
        .stuckTrains(w.clock.time, w.fleet.trains, new Set(jammed))
        .map((x) => x.id);
      for (const t of w.fleet.trains) {
        const ahead = w.fleet.trains.find((o) => o.id === (t.blockedBy ?? t.claimBlocker));
        const calm = t.blocked && ahead?.state === 'loading' && !ahead.blocked;
        if (calm) {
          calmHours++;
          if (stuck.includes(t.id))
            stuckWhileWorking.push(`hour ${hour}: ${t.name} behind ${ahead.name}`);
        }
        if (jammed.includes(t.id) && stuck.includes(t.id)) stuckInJam++;
        if (jammed.includes(t.id)) jamHours++;
      }
    }
    // the train really waited behind a loading one for long, and was never called stuck for it
    expect(calmHours).toBeGreaterThan(12);
    expect(stuckWhileWorking).toEqual([]);
    // the jam is counted, and told by its own notice: its trains are not told of again as stuck
    expect(w.fleet.traffic.counters.deadlocks).toBeGreaterThan(0);
    expect(jamHours).toBeGreaterThan(0);
    expect(stuckInJam).toBe(0);
  }, 300_000);
});

describe('a jam that grows or shrinks', () => {
  it('is told once, by its larger set of trains, and other jams beside it', () => {
    const { fleet } = jamScene().w;
    const trains = [1, 2, 3, 8, 9].map(
      (id) =>
        ({
          id,
          name: `T${id}`,
          headTile: { x: id, y: 0 },
          blocked: true,
          claimBlocker: null,
        }) as unknown as Train,
    );
    vi.spyOn(fleet, 'byId').mockImplementation((id) => trains.find((t) => t.id === id));
    const log = fleet as unknown as { noteJam(group: Train[], now: number): void };
    const note = (...ids: number[]) =>
      log.noteJam(
        ids.map((id) => trains.find((t) => t.id === id)!),
        fleet.clockTime,
      );
    const told = () => fleet.jamGroups().map((g) => g.ids.join('-'));
    note(1, 2);
    note(8, 9);
    expect(told().sort()).toEqual(['1-2', '8-9']);
    // a third train runs up behind the first two
    note(3, 1, 2);
    expect(told().sort()).toEqual(['1-2-3', '8-9']);
    // and gets away: the two left are one jam, not two
    Object.assign(trains[2], { blocked: false });
    expect(told().sort()).toEqual(['1-2', '8-9']);
  });
});

describe('the notice for a contract no train can take', () => {
  it('names the jam only when a jammed train could have taken the contract', () => {
    const r = play(undefined, 10, true);
    const { w } = r.s;
    expect(r.jammedHours).toBeGreaterThan(0);
    const offer = w.contracts.offers[0] ?? w.contracts.active[0];
    expect(offer).toBeTruthy();
    const noticeFor = (c: typeof offer) => {
      c.status = 'active';
      w.contractJobs.assign(c);
      return notices(r.s).find((x) => x.key === `contract:${c.id}:train`)?.text;
    };
    // the wheat any of these trains could carry: the jam is the reason
    const wheat = { ...offer, id: 9001, cargo: 'wheat' };
    expect(noticeFor(wheat)).toBe(STR.notice.contractTrainsJammed(contractTitle(wheat.name)));
    // a cargo no wagon of the fleet takes: the jam is not the reason
    const odd = CARGO.map((c) => c.id).find((id) =>
      w.fleet.trains.every((t) => Fleet.capacityFor(t, id) <= 0),
    );
    expect(odd).toBeTruthy();
    const other = { ...offer, id: 9002, cargo: odd! };
    expect(noticeFor(other)).toBe(STR.notice.contractNoTrain(contractTitle(other.name)));
  }, 300_000);
});

describe('trainsWithoutPassingPlace', () => {
  const heads = (s: JamScene) => [s.t1.headTile];
  it('flags a line with no ring, a dead-end siding or no siding at all', () => {
    for (const siding of [undefined, DEAD_END_FARM, DEAD_END_DEPOT]) {
      const s = jamScene({ siding });
      expect(trainsWithoutPassingPlace(s.w.track, s.gate, heads(s))).toEqual([0]);
    }
  });
  it('is quiet when the line holds a passing loop', () => {
    const s = jamScene({ siding: LOOP });
    s.run(daySeconds() / 24);
    expect(trainsWithoutPassingPlace(s.w.track, s.gate, heads(s))).toEqual([]);
  });
  it('ignores a train off the track and one the gate does not reach', () => {
    const s = jamScene();
    expect(trainsWithoutPassingPlace(s.w.track, s.gate, [null])).toEqual([]);
    expect(trainsWithoutPassingPlace(s.w.track, s.gate, [{ x: 1, y: 1 }])).toEqual([]);
  });
});
