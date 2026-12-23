// The tables of the train-building tempo (`trainLoopPlayer.ts`). The long runs are asked for by
// name, as they take about half a minute each:
//
//   TRAIN_LOOP=today MODES=normal SEEDS=4242 npx vitest run src/testing/trainLoop.test.ts \
//     --disableConsoleIntercept
//
// TRAIN_LOOP is `today` or a name in PROPOSALS; MODES, SEEDS, MIN (real minutes) and PLAYERS
// (`planner`, `eager`) narrow or widen the run; TRAIN_LOOP_CASE=payback or lost picks one of the
// two experiments. Without TRAIN_LOOP only the short determinism check runs.

import { describe, expect, it } from 'vitest';
import {
  LoopPlayer,
  price,
  MATERIALS,
  type LoopOptions,
  type LoopResult,
  type Tables,
} from './trainLoopPlayer';
import { daySeconds } from '../sim/rules';
import type { GameMode } from '../sim/gameMode';

const HARVEST = [30, 50, 80, 120, 170, 230];
const WORKS: Tables['works'] = {
  colliery: { in: {} },
  ironworks: { perWeek: 60 },
  grinder: { in: { stone: 3 } },
};

/** The changes tried; nothing here is in the game's data. */
export const PROPOSALS: Record<string, Tables> = {
  // cheaper trains; harvest, and with it contracts, food and town growth, left as it is
  proposal: {
    loco: { iron: 16, wood: 8, stone: 3 },
    wagon: { iron: 8, wood: 4, stone: 1 },
    works: WORKS,
    fuel: 0.5,
  },
  // twice the harvest, and trains half as dear again as above
  alternative: {
    production: HARVEST.map((v) => v * 2),
    loco: { iron: 24, wood: 12, stone: 5 },
    wagon: { iron: 12, wood: 6, stone: 2 },
    works: WORKS,
    fuel: 0.5,
  },
};

const env = process.env;
const list = (v: string | undefined, d: string) => (v ?? d).split(',');
const MIN = Number(env.MIN ?? 120);
const tables = env.TRAIN_LOOP === 'today' ? undefined : PROPOSALS[env.TRAIN_LOOP ?? ''];
const n = (v: number) => Math.round(v);
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;

function report(name: string, r: LoopResult) {
  const at = (m: number) => Math.min(m, r.samples.length - 1);
  const marks = [10, 20, 30, 60, 90, 120].filter((m) => m <= MIN);
  const engines = (m: number) => r.built.filter((b) => b.minute <= m).length;
  const perDay = (good: string, from: number, to: number) =>
    n(
      ((r.made[at(to)][good] ?? 0) - (r.made[at(from)][good] ?? 0)) /
        (((to - from) * 60) / daySeconds()),
    );
  const gaps = r.built.map((b, i) => n(b.minute - (i ? r.built[i - 1].minute : 0)));
  console.log(`\n## ${name}: ${r.mode}, seed ${r.seed}`);
  console.log(
    `train cost ${JSON.stringify(r.cost)}; lines ${r.lineLength.join(' + ')} tiles; base network at ` +
      `${r.networkAt === null ? 'never' : n(r.networkAt) + ' min'}; built ${JSON.stringify(r.placed)}`,
  );
  console.log(row(['minute', ...marks]));
  console.log(row(['---', ...marks.map(() => '---')]));
  console.log(row(['engines built', ...marks.map(engines)]));
  console.log(row(['wagons built', ...marks.map((m) => engines(m) * 3)]));
  console.log(row(['trains running', ...marks.map((m) => r.samples[at(m)].running)]));
  for (const good of MATERIALS)
    console.log(
      row([`${good} made/day`, ...marks.map((m, i) => perDay(good, marks[i - 1] ?? 0, m))]),
    );
  for (const good of MATERIALS)
    console.log(row([`${good} in stock`, ...marks.map((m) => n(r.samples[at(m)].stock[good]))]));
  console.log(row(['money', ...marks.map((m) => r.samples[at(m)].money)]));
  console.log(row(['spot sales so far', ...marks.map((m) => n(r.sales[at(m)]))]));
  console.log(row(['hauled in so far', ...marks.map((m) => n(r.delivered[at(m)]))]));
  console.log(
    `trains at minute: ${r.built.map((b) => n(b.minute)).join(', ') || 'none'}; minutes between: ` +
      `${gaps.join(', ') || '-'}`,
  );
  console.log(
    `short of one train's cost, % of the time: ` +
      MATERIALS.map((m) => `${m} ${n((100 * r.short[m]) / r.samples.length)}`).join(', '),
  );
  console.log(
    `refuelled by cart ${r.emergency} times; recalled dry ${r.recalls} times; fuel bought with nothing running ${n(r.boughtFuel)}; ` +
      `iron bought ${r.boughtIron}; bankrupt ${r.bankrupt}`,
  );
}

/** One extra train against none, both players otherwise alike: when has its haul paid for it? */
function payback(o: LoopOptions) {
  const run = (maxBuilt: number) => {
    // eager, so the one train is built as soon as the stock covers it; the other run builds none
    const p = new LoopPlayer({ ...o, eager: true, maxBuilt, noSpare: true });
    return { p, r: p.run(MIN) };
  };
  const without = run(0);
  const with1 = run(1);
  const cost = Object.entries(with1.r.cost).reduce((a, [k, v]) => a + v * price(k), 0);
  const built = with1.r.built[0]?.minute;
  const gain = (m: number) =>
    with1.r.delivered[m] - without.r.delivered[m] - (with1.r.fuelTaken[m] - without.r.fuelTaken[m]);
  let paid: number | null = null;
  if (built !== undefined)
    for (let m = Math.ceil(built); m < with1.r.delivered.length; m++)
      if (gain(m) >= cost) {
        paid = m - built;
        break;
      }
  console.log(
    `payback ${o.mode} seed ${o.seed}: train costs ${n(cost)} at base price; built at ` +
      `${built === undefined ? 'never' : n(built)}; paid back ` +
      `${paid === null ? 'not within the run' : 'after ' + n(paid) + ' min'}; ` +
      `net haul 10/20/40 min after: ` +
      [10, 20, 40]
        .map((d) => {
          const m = n((built ?? MIN) + d);
          if (m >= with1.r.delivered.length) return '-';
          const hauled = with1.r.delivered[m] - without.r.delivered[m];
          return `${n(gain(m))} (hauled ${n(hauled)}, running ${with1.r.samples[m].running} vs ${without.r.samples[m].running})`;
        })
        .join(' / '),
  );
}

/** At minute `lose`, the money drops to `money` and the first train and its vehicles are gone. */
function lost(o: LoopOptions, lose: number, money: number) {
  const p = new LoopPlayer({ ...o, eager: true });
  p.run(lose);
  p.w.economy.money = money;
  const had = p.res.built.length;
  const gone = p.loseTrain();
  const r = p.run(MIN);
  const next = r.built[had];
  const stock = r.samples.at(-1)!.stock;
  const coalAfter = ((r.made.at(-1)!.coal ?? 0) - (r.made[lose].coal ?? 0)) | 0;
  console.log(
    `lost train ${o.mode} seed ${o.seed}, ${money} money at minute ${lose}: had a train ${gone}; ` +
      `next built ${next ? 'after ' + n(next.minute - lose) + ' min' : 'not by minute ' + MIN}; ` +
      `running at the end ${r.samples.at(-1)!.running}; coal made after the loss ${coalAfter}; ` +
      `stock at the end ${MATERIALS.map((m) => `${m} ${n(stock[m])}`).join(', ')}; ` +
      `money ${r.samples.at(-1)!.money}; bankrupt ${r.bankrupt}`,
  );
}

describe.runIf(env.TRAIN_LOOP)('train loop tables', () => {
  for (const mode of list(env.MODES, 'normal') as GameMode[])
    for (const seed of list(env.SEEDS, '4242').map(Number))
      it(`${env.TRAIN_LOOP} ${mode} ${seed}`, { timeout: 600_000 }, () => {
        const o: LoopOptions = { mode, seed, tables };
        if (env.TRAIN_LOOP_CASE === 'payback') payback(o);
        else if (env.TRAIN_LOOP_CASE === 'lost') {
          lost(o, 30, 100);
          lost(o, 30, 0);
        } else
          for (const player of list(env.PLAYERS, 'planner,eager')) {
            const p = new LoopPlayer({ ...o, eager: player === 'eager' });
            report(`${env.TRAIN_LOOP}, ${player}`, p.run(MIN));
          }
      });
});

describe('train loop player', () => {
  it('lays its lines, runs a train and repeats itself', { timeout: 60_000 }, () => {
    const play = () => {
      const p = new LoopPlayer({ mode: 'normal', seed: 4242 });
      const r = p.run(3);
      return { r, trains: p.w.fleet.trains.map((t) => t.toJSON()) };
    };
    const a = play();
    expect(a.r.lineLength.length).toBeGreaterThanOrEqual(2);
    expect(a.r.samples.at(-1)!.running).toBeGreaterThan(0);
    expect(play()).toEqual(a);
  });
});
