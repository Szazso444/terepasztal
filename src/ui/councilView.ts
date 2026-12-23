/**
 * What the town hall says about its council, as plain data read from the simulation: DOM-free, so
 * Node tests read it. `councilTab.ts` draws it. The line it gives is `TownCouncil.decide`, so the
 * panel says what the next meeting will do.
 */
import type { Builder } from '../sim/build';
import { buildingDef, buildingLevel } from '../sim/buildings';
import { cargoName } from '../sim/cargo';
import { COUNCIL_LEVELS, type CouncilJob, type Decision, type TownCouncil } from '../sim/council';
import { townRankIndex } from '../sim/townRank';
import type { Town, TownRegistry } from '../sim/towns';
import { STR } from '../strings';
import { costRich, missingRich, placementReason } from './resTokens';

export interface CouncilLine {
  /** may carry resource chips (resTokens.ts) */
  text: string;
  tone: 'ok' | 'warn' | 'dim';
}

export interface CouncilNext {
  name: string;
  does: string;
  /** money and goods, as chips */
  price: string;
  button: string;
  enabled: boolean;
  /** why the button is shut; empty when it is not */
  reason: string;
}

export interface CouncilView {
  rank: string;
  residents: number;
  /** the council's name; null where nobody governs */
  title: string | null;
  does: string;
  on: boolean | null;
  reserve: number | null;
  /** what is being built in the town now */
  works: string[];
  line: CouncilLine | null;
  /** the level on offer; null at the highest */
  next: CouncilNext | null;
}

function jobName(job: CouncilJob): string {
  const J = STR.council.job;
  if (job.kind === 'house') return J.house;
  if (job.kind === 'upgrade') return J.upgrade(job.house.level + 1);
  if (job.kind === 'street') return J.street;
  if (job.kind === 'station') return J.works(job.station.name, job.station.level + 1);
  return J.works(buildingDef(job.building.id).name, buildingLevel(job.building) + 1);
}

function decisionLine(d: Decision): CouncilLine | null {
  const T = STR.council;
  switch (d.state) {
    case 'none':
      return null;
    case 'off':
      return { text: T.switchedOff, tone: 'dim' };
    case 'unfounded':
      return { text: T.unfounded, tone: 'warn' };
    case 'busy':
      return { text: T.busy, tone: 'ok' };
    case 'calm':
      return { text: T.calm(d.residents, d.capacity), tone: 'dim' };
    case 'food':
      return { text: T.food(d.have, d.need), tone: 'warn' };
    case 'goods':
      return { text: `${T.goods(jobName(d.job))} ${missingRich(d.short)}`, tone: 'warn' };
    case 'cap':
      return { text: T.cap(d.cap, d.need), tone: 'warn' };
    case 'short':
      return { text: T.short(cargoName(d.good)), tone: 'warn' };
    case 'unready':
      return { text: T.unready(cargoName(d.good)), tone: 'warn' };
    case 'noPlot':
      return { text: T.noPlot, tone: 'warn' };
    case 'ageLocked':
      return { text: T.ageLocked(d.level), tone: 'dim' };
    case 'ready':
      return { text: T.ready(jobName(d.job)), tone: 'ok' };
  }
}

function offer(
  council: TownCouncil,
  towns: TownRegistry,
  builder: Builder,
  t: Town,
): CouncilNext | null {
  const level = council.state(t.id).level;
  const next = COUNCIL_LEVELS[level];
  const hall = towns.station(t);
  if (!next || !hall) return null;
  const T = STR.council;
  const check = council.canBuyLevel(t);
  const stores = builder.stores;
  const store = stores.drawsFrom(stores.townStore(hall.x, hall.y));
  const cost = { money: check.money, ...check.cost };
  return {
    name: T.names[level],
    does: T.does[level],
    // what is short shows red, only when that is why the button is shut
    price: costRich(
      cost,
      check.ok
        ? {}
        : { have: (id) => (id === 'money' ? builder.economy.money : (store?.get(id) ?? 0)) },
    ),
    button: T.buy(T.names[level]),
    enabled: check.ok,
    reason: check.ok ? '' : (placementReason(check) ?? ''),
  };
}

export function councilView(
  council: TownCouncil,
  towns: TownRegistry,
  builder: Builder,
  t: Town,
): CouncilView {
  const T = STR.council;
  const st = council.state(t.id);
  const residents = towns.population(t);
  return {
    rank: T.ranks[townRankIndex(residents)],
    residents,
    title: st.level ? T.names[st.level - 1] : null,
    does: st.level ? T.does[st.level - 1] : T.none,
    on: st.level ? st.on : null,
    reserve: st.level ? st.reserve : null,
    works: council.works(t).map((w) => T.work(w.name, w.level, Math.floor(w.progress * 100))),
    line: decisionLine(council.decide(t)),
    next: offer(council, towns, builder, t),
  };
}

/** The list of towns' one line: who governs, and whether they are at it; null where nobody does. */
export function councilLine(council: TownCouncil, t: Town): string | null {
  const st = council.state(t.id);
  if (!st.level) return null;
  const T = STR.council;
  return `${T.names[st.level - 1]} · ${st.on ? T.governing : T.switchedOff}`;
}
