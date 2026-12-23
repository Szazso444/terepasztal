import { afterEach, describe, expect, it } from 'vitest';
import { newGame, type ModeRun, type PlayStyle } from '../testing/modeRun';
import { DEFAULT_RULES, rules } from './rules';
import { setSeasonOffset } from './weather';
import type { GameMode } from './gameMode';

// The three difficulties are ordered in what they pay a player, not only in what they punish: a
// short fixed script plays each mode on two seeds (src/testing/modeRun.ts: one farm, one town
// station, one starter train, a contract at a time, the surplus sold each noon) and the money at a
// checkpoint must run Easy > Normal > Hard. The long measurement (120 days, many seeds, both play
// styles) is `modeExp` in the playtest notes; this is the part that fits a test run.

afterEach(() => {
  Object.assign(rules, DEFAULT_RULES);
  setSeasonOffset(0);
});

const MODES: GameMode[] = ['easy', 'normal', 'hard'];
const SEEDS = [4242, 1234];
const CHECKPOINT = 30;

function play(style: PlayStyle, seed: number, days: number): Record<GameMode, ModeRun> {
  const out = {} as Record<GameMode, ModeRun>;
  for (const mode of MODES) {
    out[mode] = newGame(mode, seed, style);
    out[mode].advanceTo(days);
  }
  return out;
}

describe('what the three difficulties pay', () => {
  for (const style of ['competent', 'sloppy'] as const)
    for (const seed of SEEDS)
      it(`runs Easy > Normal > Hard in money on day ${CHECKPOINT} (${style} play, seed ${seed})`, () => {
        const g = play(style, seed, CHECKPOINT);
        const money = MODES.map((m) => g[m].row().money);
        expect(money[0], 'Easy over Normal').toBeGreaterThan(money[1]);
        expect(money[1], 'Normal over Hard').toBeGreaterThan(money[2]);
        // no mode is bankrupt, and Hard is a harder game, not a lost one
        for (const m of MODES) expect(g[m].row().bankrupt).toBe(false);
        expect(money[2]).toBeGreaterThan(0);
      }, 600000);
});

describe('the first contract of each difficulty', () => {
  it('is a first contract in every mode: the same order of size as Normal, not many times it', () => {
    for (const seed of SEEDS) {
      const g = play('competent', seed, 8);
      const first = (m: GameMode) => g[m].firstOffer!;
      const normal = first('normal');
      expect(normal, 'Normal has an offer by day 8').toBeTruthy();
      for (const m of ['easy', 'hard'] as const) {
        const f = first(m);
        expect(f, `${m} has an offer by day 8`).toBeTruthy();
        // what a farm and a modest train can do in a week bounds the ask; what it pays follows it
        expect(f.amount, `${m} amount`).toBeGreaterThanOrEqual(normal.amount * 0.5);
        expect(f.amount, `${m} amount`).toBeLessThanOrEqual(normal.amount * 2);
        expect(f.payout, `${m} payout`).toBeGreaterThanOrEqual(normal.payout * 0.4);
        expect(f.payout, `${m} payout`).toBeLessThanOrEqual(normal.payout * 2.5);
      }
    }
  }, 600000);
});
