import { describe, it, expect, beforeEach, vi } from 'vitest';
import { jamScene, type JamScene } from '../testing/jamScene';
import { rules, DEFAULT_RULES, daySeconds } from './rules';
import { setSupplyMode, DEFAULT_SUPPLY } from './supply';
import { resetTrainIds } from './trains';
import { STR } from '../strings';
import { trainToRecall } from './jamWayOut';

vi.mock('../engine/audio', () => ({ sfx: vi.fn() }));

beforeEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSupplyMode(DEFAULT_SUPPLY);
  resetTrainIds();
});

/** The notices as the game refreshes them: the stuck list as the game builds it, and the jams. */
function refresh(s: JamScene) {
  const { w } = s;
  const jams = w.fleet.jamGroups();
  const stuck = w.fleet.traffic.stuckTrains(
    w.clock.time,
    w.fleet.trains,
    new Set(jams.flatMap((j) => j.ids)),
  );
  w.notices.refresh({
    trains: w.fleet.trains,
    builder: w.builder,
    power: w.power,
    wear: w.builder.wear,
    stuck,
    jams,
  });
  return { list: w.notices.list, stuck, jams };
}

/**
 * A slow farm, so the first train loads long with the second queued behind it; then the first
 * goes back towards the second on a single line and they meet.
 */
function queueThenMeet(visit: (s: JamScene, moment: ReturnType<typeof refresh>) => void) {
  const s = jamScene();
  const { w } = s;
  rules.productionMul = 3;
  let accepted = false;
  let second = false;
  for (let sec = 0; sec < daySeconds() * 10; sec += 2) {
    s.run(2);
    if (!accepted) accepted = s.acceptOffer();
    if (accepted && !second)
      try {
        s.addTrain('T2');
        second = true;
      } catch {
        /* the gate is busy */
      }
    visit(s, refresh(s));
  }
  return w;
}

describe('one alert for two trains that block each other', () => {
  it('a train queued behind a working one is not stuck; the jam is told once, with a way out', () => {
    const queuedStuck: string[] = [];
    const doubled: string[] = [];
    let queued = 0;
    let jammed = 0;
    queueThenMeet((s, { list, stuck, jams }) => {
      const { w } = s;
      for (const t of w.fleet.trains) {
        const ahead = w.fleet.trains.find((o) => o.id === (t.blockedBy ?? t.claimBlocker));
        // held behind a train that loads or is not itself held: it waits for something that ends
        if (t.blocked && ahead && !ahead.blocked && ['loading', 'moving'].includes(ahead.state)) {
          queued++;
          if (list.some((n) => n.key === `t${t.id}:stuck`))
            queuedStuck.push(`${t.name} behind ${ahead.name} (${ahead.state}) at ${w.clock.time}`);
        }
      }
      // a train of a jam in force has no stuck notice beside the jam's
      for (const j of jams) {
        jammed++;
        for (const id of j.ids)
          if (stuck.some((x) => x.id === id) || list.some((n) => n.key === `t${id}:stuck`))
            doubled.push(`train ${id} at ${w.clock.time}`);
        const n = list.find((x) => x.key === `jam:${j.ids.join('-')}`);
        expect(n?.type).toBe('jam');
        expect(n?.action?.kind).toBe('recall');
        expect(j.ids).toContain(n?.action?.trainId);
      }
    });
    expect(queued).toBeGreaterThan(20);
    expect(jammed).toBeGreaterThan(0);
    expect(queuedStuck).toEqual([]);
    expect(doubled).toEqual([]);
  }, 600_000);

  it('two trains that wait for each other are not "stuck" before the jam is found', () => {
    let seen = 0;
    queueThenMeet((s, { stuck }) => {
      const { w } = s;
      const ring = w.fleet.trains.filter((t) => {
        const o = w.fleet.trains.find((x) => x.id === (t.blockedBy ?? t.claimBlocker));
        return !!o && o.id !== t.id && (o.blockedBy ?? o.claimBlocker) === t.id;
      });
      if (ring.length < 2) return;
      seen++;
      // the jam may be told or not yet; the ring itself never appears in the stuck list
      expect(stuck.filter((x) => ring.some((t) => t.id === x.id))).toEqual([]);
    });
    expect(seen).toBeGreaterThan(0);
  }, 600_000);

  it('the jam is not yet found: the ring still raises no stuck notice (what the player saw)', () => {
    let checked = 0;
    queueThenMeet((s) => {
      const { w } = s;
      const ring = w.fleet.trains.filter((t) => {
        const o = w.fleet.trains.find((x) => x.id === (t.blockedBy ?? t.claimBlocker));
        return !!o && o.id !== t.id && (o.blockedBy ?? o.claimBlocker) === t.id;
      });
      if (ring.length < 2) return;
      // forget the jam: the fleet has not recognised it yet
      (w.fleet as unknown as { jamLog: Map<unknown, unknown> }).jamLog.clear();
      const { list, jams } = refresh(s);
      expect(jams).toEqual([]);
      expect(list.filter((n) => n.type === 'stuck')).toEqual([]);
      checked++;
    });
    expect(checked).toBeGreaterThan(0);
  }, 600_000);
});

describe('a train stuck for no such cause', () => {
  it('still gets the stuck notice: no jam, nobody ahead that works or can move', () => {
    const s = jamScene();
    const { w } = s;
    s.run(60);
    const t = w.fleet.trains[0];
    const stats = (
      w.fleet.traffic as unknown as { stats: Map<number, { stuckSince: number | null }> }
    ).stats;
    stats.get(t.id)!.stuckSince = w.clock.time - 150;
    const { list, stuck } = refresh(s);
    expect(stuck.map((x) => x.id)).toEqual([t.id]);
    const n = list.find((x) => x.key === `t${t.id}:stuck`);
    expect(n?.text).toBe(STR.notice.stuck(t.name, 150));
  });
});

describe('trainToRecall', () => {
  const f = (id: number, cargo: number, jobs: number) => ({ id, cargo, jobs });
  it('takes the train with nothing aboard and no job', () => {
    expect(trainToRecall([f(1, 20, 1), f(2, 0, 0)])).toBe(2);
    expect(trainToRecall([f(2, 0, 0), f(1, 20, 1)])).toBe(2);
  });
  it('with both loaded or working, the one with less cargo, then fewer jobs', () => {
    expect(trainToRecall([f(1, 20, 1), f(2, 5, 1)])).toBe(2);
    expect(trainToRecall([f(1, 0, 2), f(2, 0, 1)])).toBe(2);
    expect(trainToRecall([f(1, 5, 2), f(2, 5, 1)])).toBe(2);
  });
  it('the newest train on a tie, and nothing for an empty jam', () => {
    expect(trainToRecall([f(1, 0, 0), f(4, 0, 0)])).toBe(4);
    expect(trainToRecall([f(4, 0, 0), f(1, 0, 0)])).toBe(4);
    expect(trainToRecall([])).toBeNull();
  });
});
