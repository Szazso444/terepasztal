// The age run: can a player finish the game? One run of `AgePlayer`, asked for by the environment:
//
//   AGE_MODE=normal AGE_SEED=4242 AGE_HOURS=12 AGE_LOG=age.log \
//     npx vitest run --config src/testing/ageRun.config.ts
//
// AGE_HOURS are hours of play at 1x (60 game minutes each). A line a quarter of an hour of play
// goes to AGE_LOG as the run goes, the summary after it. The run stops at the last age, at
// bankruptcy, or when nothing has changed for 90 game minutes.

import { it } from 'vitest';
import { appendFileSync, writeFileSync } from 'node:fs';
import { AgePlayer } from './agePlayer';
import { AGE_DEFS, nextAge, shownAge } from '../sim/ages';
import type { GameMode } from '../sim/gameMode';

const env = process.env;
const STILL = 90;

it('plays for the ages', () => {
  const mode = (env.AGE_MODE ?? 'normal') as GameMode;
  const seed = Number(env.AGE_SEED ?? 4242);
  const hours = Number(env.AGE_HOURS ?? 12);
  const file = env.AGE_LOG ?? 'age.log';
  writeFileSync(file, `# ${mode} seed ${seed}, up to ${hours} h\n`);
  const log = (s: string) => appendFileSync(file, s + '\n');
  const p = new AgePlayer({ mode, seed, noCard: env.AGE_NOCARD === '1' });
  const w = p.w;
  const started = Date.now();
  // every chunk bought, whoever pressed it: the goal card or the age side
  const chunks: string[] = [];
  const own = w.regions.own.bind(w.regions);
  w.regions.own = (i: number) => {
    const price = w.regions.price(i);
    const got = own(i);
    if (got) chunks.push(`${p.minute.toFixed(0)} (${price})`);
    return got;
  };
  let built = 0;
  let changedAt = 0;
  let wait = { minutes: 0, from: 0 };
  let best = 0;
  let movedAt = 0;
  let seen = 0;
  let stop = `the ${hours} hours ran out`;
  const state = () => {
    const goal = p.goal();
    const served = p.served();
    const levels: Record<number, number> = {};
    for (const h of w.houses.houses.values()) levels[h.level] = (levels[h.level] ?? 0) + 1;
    return (
      `min ${p.minute.toFixed(0)} age ${shownAge(w.economy.tier)} money ${Math.round(w.economy.money)} ` +
      (goal ? `served ${served[goal.level]}/${goal.target} (level ${goal.level}+) ` : '') +
      `served by level ${served.slice(1, 5).join('/')} houses ${JSON.stringify(levels)} ` +
      `residents ${w.houses.residentsTotal()} trains ${w.fleet.trains.length} towns ${p.townCount}\n` +
      `  sites ${p.siteWants() || 'none'}\n` +
      `  lacking ${JSON.stringify(p.lacking())} waiting "${p.waiting}"\n` +
      `  town ${p.townStocks()}\n  depot ${p.bankStocks()} delivered ${Math.round(p.res.delivered.at(-1) ?? 0)} town sales ${Math.round(p.soldFor)}\n  ${p.census()}`
    );
  };
  const writeActs = () =>
    writeFileSync(
      file.replace(/(\.log)?$/, '.acts'),
      [...p.ageActs, '--- card', ...p.log.acts].join('\n') + '\n',
    );
  for (let m = 1; m <= hours * 60; m++) {
    p.run(m);
    let levels = 0;
    for (const h of w.houses.houses.values()) levels += h.level;
    // trains, buildings and house levels
    const now = w.builder.stations.length + w.builder.buildings.size + levels + p.log.sent.length;
    const goal = p.goal();
    if (now > built) {
      if (m - changedAt > wait.minutes) wait = { minutes: m - changedAt, from: changedAt };
      built = now;
      changedAt = m;
      movedAt = m;
    }
    const served = goal ? p.served()[goal.level] : 0;
    if (w.economy.tier !== seen) {
      seen = w.economy.tier;
      best = 0;
      movedAt = m;
    }
    if (served > best) {
      best = served;
      movedAt = m;
    }
    if (m % 15 === 0) {
      log(state() + `\n  (${((Date.now() - started) / 1000).toFixed(0)} s)`);
      writeActs();
    }
    if (nextAge(w.economy.tier) === null) {
      stop = 'the last age is entered';
      break;
    }
    if (w.economy.bankrupt) {
      stop = 'bankrupt';
      break;
    }
    if (m - movedAt >= STILL) {
      stop = `nothing changed for ${STILL} minutes`;
      break;
    }
  }
  const end = Math.round(p.minute);
  if (end - changedAt > wait.minutes) wait = { minutes: end - changedAt, from: changedAt };
  const ages = [...p.ageAt].map(([t, m]) => `${AGE_DEFS[t].id} ${m.toFixed(0)}`).join(', ');
  log(
    [
      '--- summary',
      `stopped at minute ${end}: ${stop}`,
      `ages: ${ages || 'none'}`,
      `longest wait without a new train, building or house level: ${wait.minutes} min from minute ${wait.from}`,
      `first shortage: ${p.firstShort ? `${p.firstShort.good} at minute ${p.firstShort.minute.toFixed(0)}` : 'none'}`,
      state(),
      `chunks bought (minute, price): ${chunks.join(', ') || 'none'}`,
      `yards: ${p.yards()}`,
      `materials bought to keep the stock: ${JSON.stringify(p.restocked)}`,
      `run time ${((Date.now() - started) / 1000).toFixed(0)} s`,
    ].join('\n'),
  );
  writeActs();
});
