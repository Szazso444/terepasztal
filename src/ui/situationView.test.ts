import { describe, expect, it } from 'vitest';
import { DEFAULT_CONTENT } from '../data/content';
import type { RunningSituation } from '../sim/situations';
import { STR } from '../strings';
import { situationResult, situationRow } from './situationView';

const SITUATIONS = DEFAULT_CONTENT.situations.situations;
const flood = SITUATIONS.find((s) => s.id === 'flood')!;
const run = (over: Partial<RunningSituation> = {}): RunningSituation => ({
  uid: 1,
  id: flood.id,
  startedDay: 10,
  progress: 0,
  approach: 'pumps',
  paid: ['pumps'],
  stagesDone: 0,
  place: { kind: 'bridge', id: 5, focus: { x: 1, y: 1 }, tiles: [5] },
  targets: {},
  chainDepth: 0,
  cause: null,
  ...over,
});
const yes = () => true;

describe('a running situation in the window', () => {
  it('counts the day and the days left, and never shows 0 left while it runs', () => {
    const at = (today: number) => situationRow(run(), flood, today, 0, yes);
    expect(at(10).day).toBe(STR.situations.dayOf('1', '4'));
    expect(at(11.5).day).toBe(STR.situations.dayOf('2', '4'));
    expect(at(10).left).toBe('4');
    expect(at(13.9).left).toBe('1');
    expect(at(14).day).toBe(STR.situations.dayOf('4', '4'));
    expect(at(14).left).toBe('1');
  });

  it('the outlook is good exactly when the chosen pace clears it in the days left', () => {
    for (const approach of flood.approaches)
      for (const progress of [0, 20, 60, 95])
        for (const gone of [0, 1, 2.5, 3.9]) {
          const r = situationRow(
            run({ approach: approach.id, progress }),
            flood,
            10 + gone,
            0,
            yes,
          );
          const inTime = (100 - progress) / approach.perDay <= flood.deadlineDays - gone;
          expect(r.outlook.tone, `${approach.id} ${progress} ${gone}`).toBe(
            inTime ? 'good' : 'bad',
          );
        }
  });

  it('marks one approach as chosen, which is never greyed; a paid one shows no price', () => {
    const broke = (cost: number) => cost === 0;
    const r = situationRow(
      run({ approach: 'sandbags', paid: ['pumps', 'sandbags'] }),
      flood,
      10,
      0,
      broke,
    );
    expect(r.approaches.filter((a) => a.chosen).map((a) => a.id)).toEqual(['sandbags']);
    const by = (id: string) => r.approaches.find((a) => a.id === id)!;
    expect(by('sandbags').reason).toBeNull();
    expect(by('sandbags').chips.some((c) => c.icon === 'coin')).toBe(false);
    expect(by('pumps').reason).toBeNull();
    expect(by('detour').reason).not.toBeNull();
  });

  it('names what chained it', () => {
    expect(situationRow(run(), flood, 10, 0, yes).because).toBeNull();
    const because = situationRow(run({ cause: 'snowdrift' }), flood, 10, 0, yes).because;
    expect(because).toContain(STR.situations.byId.snowdrift.title);
  });
});

describe('how a situation ended', () => {
  it('clears good with its rewards, fails bad with its nuisances, and a lost place gives nothing', () => {
    for (const d of SITUATIONS) {
      const clear = situationResult(d, 'clear', 0);
      expect(clear.tone).toBe('good');
      expect(clear.chips.length).toBe(d.clear.length);
      const fail = situationResult(d, 'fail', 0);
      expect(fail.tone).toBe('bad');
      expect(fail.chips.length).toBe(d.fail.length);
      expect(fail.text).not.toBe(clear.text);
      expect(situationResult(d, 'vanished', 0).chips).toEqual([]);
    }
  });
});
