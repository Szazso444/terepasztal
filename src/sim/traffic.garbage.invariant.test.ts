// Traffic control makes garbage every tick (`Traffic.assign`, `blockingGroups`); it was cut without
// changing a result. This pins the results: the refuge scenarios of `src/testing/trafficScenario.ts`
// (a line with switches and sidings, trains running against each other, queues, a jam with no room)
// stepped for their whole budget, and after every tick each train's state, speed, poses, claim
// limit, blocker and holds, every claim, every recovery lease and the counters, as exact float bits.
// The golden was taken on the code before the garbage was cut. The pinned twelve-train digest was
// taken again when the jammed note gained its remedy, and again when it gained the recall: it
// hashes each train's note, and that case jams (with the old wording the digest matched the old
// golden exactly).
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { rules, DEFAULT_RULES } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { resetTrainIds } from './trains';
import { blockingGroups, type WaitingTrain } from './recovery';
import {
  buildTrafficScenario,
  SCENARIO_GDT,
  SCENARIO_MAX_TICKS,
  SCENARIO_TICK_RATE,
} from '../testing/trafficScenario';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
});

/** Hashes the numbers and strings fed to it, the doubles as their bits. */
function hasher() {
  const h = createHash('sha256');
  const buf = new DataView(new ArrayBuffer(8));
  return {
    num(v: number | null) {
      buf.setFloat64(0, v ?? -12345.5);
      h.update(buf.getBigUint64(0).toString(16) + ',');
    },
    str(s: string) {
      h.update(s + ',');
    },
    done: () => h.digest('hex'),
  };
}

/** The whole traffic outcome of a scenario, tick by tick, as one digest. */
function runDigest(count: number, pinned: boolean, ticks: number) {
  const sc = buildTrafficScenario(count, pinned);
  const h = hasher();
  let waits = 0;
  for (let tick = 0; tick < ticks; tick++) {
    sc.step(SCENARIO_GDT, tick / SCENARIO_TICK_RATE);
    for (const t of sc.fleet.trains) {
      h.num(t.id);
      h.str(t.state);
      h.num(t.speed);
      h.num(t.claimLimit);
      h.num(t.claimBlocker);
      h.num(t.blockedBy);
      h.num(t.blockedTime);
      h.num(t.yieldCount);
      h.num(t.pathProgress);
      for (const p of t.poses) {
        h.num(p.x);
        h.num(p.y);
      }
    }
    for (const [k, owner] of sc.fleet.traffic.claims) {
      h.num(k);
      h.num(owner);
    }
    for (const p of sc.fleet.traffic.recoveries.active.values()) {
      h.num(p.owner);
      h.num(p.progress);
      h.num(p.progressed);
      for (const k of p.tiles) h.num(k);
      for (const k of p.rest) h.num(k);
    }
    for (const v of Object.values(sc.fleet.traffic.counters)) h.num(v);
    waits = sc.fleet.traffic.counters.waits;
  }
  h.str(JSON.stringify(sc.result().traffic));
  return { digest: h.done(), waits, claims: sc.fleet.traffic.claims.size };
}

const CASES: { count: number; pinned: boolean; golden: string }[] = [
  {
    count: 3,
    pinned: false,
    golden: 'be16d0e08bdb69bd2f8fd975f8aa82ea5b7e018893d106df4e3980751ffcbb9f',
  },
  {
    count: 4,
    pinned: true,
    golden: '06a8817a2ca7f157051460194e183fb801af69c6b31302dadcb878dd650dc0a0',
  },
  {
    count: 8,
    pinned: false,
    golden: '6ff9bbf81d2c7faa4d863a036e346df4d5cdf0cea4ff34f17119c986f11e5426',
  },
  {
    count: 12,
    pinned: false,
    golden: 'a2c1c12cc4ad9b77e125ca676ab304f2e712b8da80a1be5508635ee4d686a25c',
  },
  {
    count: 12,
    pinned: true,
    golden: 'f1dd5de6b6b6227db13ae6f79dc245cb83fc6e4e75a8fdb993beb463e3134864',
  },
];

describe('traffic control', () => {
  for (const c of CASES)
    it(`settles ${c.count} trains${c.pinned ? ', pinned' : ''} bit for bit as it did`, () => {
      const r = runDigest(c.count, c.pinned, SCENARIO_MAX_TICKS);
      // the scenario really contends: trains were held behind others
      expect(r.waits).toBeGreaterThan(0);
      expect(r.digest).toBe(c.golden);
    });

  it('groups the waiting trains as the graph walk did', () => {
    // the walk as it was, with a Map of Sets and fresh pairs
    const reference = (trains: WaitingTrain[]) => {
      const byId = new Map(trains.map((t) => [t.id, t]));
      const edges = new Map<number, Set<number>>();
      for (const t of trains) {
        const other = t.blockedBy ?? t.claimBlocker;
        if (other === null || other === t.id || !byId.has(other)) continue;
        for (const [a, b] of [
          [t.id, other],
          [other, t.id],
        ]) {
          if (!edges.has(a)) edges.set(a, new Set());
          edges.get(a)!.add(b);
        }
      }
      const seen = new Set<number>();
      const groups: number[][] = [];
      for (const id of edges.keys()) {
        if (seen.has(id)) continue;
        const group: number[] = [];
        const pending = [id];
        seen.add(id);
        while (pending.length) {
          const next = pending.pop()!;
          group.push(next);
          for (const neighbor of edges.get(next) ?? [])
            if (!seen.has(neighbor)) {
              seen.add(neighbor);
              pending.push(neighbor);
            }
        }
        groups.push(group);
      }
      return groups;
    };
    // a small deterministic generator, so the cases are the same on every run
    let s = 12345;
    const rnd = (n: number) => {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      return (s >>> 8) % n;
    };
    let nonEmpty = 0;
    for (let round = 0; round < 400; round++) {
      const n = 1 + rnd(12);
      const ids = Array.from({ length: n }, (_, i) => i * 3 + rnd(3));
      const trains: WaitingTrain[] = ids.map((id) => ({
        id,
        blockedBy: rnd(3) === 0 ? null : ids[rnd(n)] + (rnd(9) === 0 ? 1 : 0),
        claimBlocker: rnd(2) === 0 ? null : ids[rnd(n)],
        claimLimit: 0,
        blocked: false,
      }));
      const want = reference(trains);
      // called twice: a second call must not see the first's leftovers
      for (let again = 0; again < 2; again++) {
        const got = blockingGroups(trains).map((g) => g.map((t) => t.id));
        expect(got).toEqual(want);
      }
      if (want.length) nonEmpty++;
    }
    expect(nonEmpty).toBeGreaterThan(100);
  });
});
