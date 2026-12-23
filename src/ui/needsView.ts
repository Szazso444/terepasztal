/**
 * What the panels say of what people need (`src/sim/needs.ts`), as plain data: whether a town or a
 * house gets it, what happens while it does not, and what the next house level asks for. DOM-free,
 * so Node tests read it; `needsBlock.ts` draws it.
 */
import { DECOR_DEFS } from '../sim/build';
import { BUILDING_DEFS } from '../sim/buildings';
import { cargoName } from '../sim/cargo';
import type { House, HouseRegistry } from '../sim/houses';
import { LEAVE_DAYS, MET_SHARE, NEEDS, STALL_DAYS, type NeedDef, type NeedRow } from '../sim/needs';
import { ageOfLevel } from '../sim/levels';
import { opensIn } from '../sim/unlocks';
import type { StoreRegistry } from '../sim/stores';
import type { Town } from '../sim/towns';
import { STR } from '../strings';
import { fmtDecimal, fmtInt, fmtMoney } from './numberFormat';
import { makersOf, shownCargo } from './resourceOrder';

export type NeedTone = 'good' | 'amber' | 'red';
/** Under this share a need reads red. */
const RED_SHARE = 0.5;

export interface NeedLine {
  cargo: string;
  name: string;
  /** how far it is met, whole percent rounded down */
  percent: number;
  tone: NeedTone;
  /** what is used, how long the stock lasts and what a unit brings; empty on a house */
  facts: string;
  /** for a need not met: since when and what follows */
  warn: string;
}

export interface NeedsView {
  rows: NeedLine[];
  /** a house's one line for all it goes without; empty otherwise */
  warn: string;
  /** what the residents pay a week in all; empty on a house */
  pays: string;
  /** what the next house level asks for on top; empty with nothing further */
  next: string;
  /** a house whose level asks for power: whether it has current, and how to bring it */
  power: { ok: boolean; text: string } | null;
}

/** The needs the game asks for: those of goods it shows, none while the tuning turns needs off. */
export function shownNeeds(on = true): NeedDef[] {
  return on ? NEEDS.filter((n) => shownCargo([n.good]).length > 0) : [];
}

/** The age a need is first asked in: its house level's and, for a cargo, its good's. */
export function needAge(n: NeedDef): number {
  const level = ageOfLevel(0, n.fromLevel);
  return n.good === 'power' || n.good === 'food'
    ? level
    : Math.max(level, opensIn(`cargo:${n.good}`));
}

/** The lowest house level that uses a good; null when homes do not use it. */
export function homesFrom(good: string, on = true): number | null {
  return shownNeeds(on).find((n) => n.good === good)?.fromLevel ?? null;
}

export function needTone(share: number): NeedTone {
  return share >= MET_SHARE ? 'good' : share >= RED_SHARE ? 'amber' : 'red';
}

/** The names of goods as a list in a sentence, lower case. */
export function goodsList(goods: readonly string[]): string {
  return goods.map((g) => cargoName(g).toLowerCase()).join(', ');
}

/** What the lowest level above `level` with a need of its own asks for, and who makes it. */
export function nextNeedLine(level: number, on = true): string {
  const later = shownNeeds(on).filter((n) => n.fromLevel > level);
  if (!later.length) return '';
  const at = Math.min(...later.map((n) => n.fromLevel));
  const goods = later
    .filter((n) => n.fromLevel === at)
    .map((n) =>
      STR.needs.goodAt(
        cargoName(n.good).toLowerCase(),
        makersOf(n.good)
          .map((m) => m.name)
          .join(', '),
      ),
    );
  return STR.needs.next(at, goods.join(', '));
}

/** Since when a need has gone unmet, and what follows from the longest a house has gone without. */
export function warnLine(since: number, worst: number, canLeave: boolean): string {
  const N = STR.needs;
  const then =
    worst < STALL_DAYS
      ? N.stallSoon(STALL_DAYS)
      : !canLeave
        ? N.stalled
        : worst < LEAVE_DAYS
          ? N.leaveIn(Math.max(1, Math.ceil(LEAVE_DAYS - worst)))
          : N.leavingNow;
  return N.status(N.since(Math.floor(since)), then);
}

/** Whether a house holds more residents than it may lose them down to. */
function canLose(h: House, houses: HouseRegistry) {
  const { capacity, startResidents } = houses.cfg;
  return h.residents > (h.level > 1 ? capacity[h.level - 2] : startResidents);
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function line(row: NeedRow, facts: string, warn: string): NeedLine {
  return {
    cargo: row.cargo,
    // `power` is written lower case for sentences; a row starts with a capital
    name: capital(cargoName(row.cargo)),
    percent: Math.floor(row.share * 100 + 1e-9),
    // a house with no current is short of power whatever the grid holds
    tone: row.met ? 'good' : needTone(Math.min(row.share, MET_SHARE - 0.01)),
    facts,
    warn,
  };
}

/** A town's needs; null while it has none to show. */
export function townNeedsView(
  houses: HouseRegistry,
  stores: Pick<StoreRegistry, 'fed'>,
  town: Town,
): NeedsView | null {
  const rows = houses.needs.townNeeds(town);
  if (!rows.length) return null;
  const list = houses.townHouses(town).filter((h) => houses.finished(h));
  const short = houses.needs.toJSON()?.short ?? [];
  const lacking = list.map((h) => ({ h, lacks: houses.needs.lacks(h) }));
  const store = list.map((h) => houses.store(h)).find((s) => !!s);
  let pays = 0;
  const out = rows.map((r) => {
    // food that was bought from the market is eaten and not paid for
    const paid = r.cargo === 'food' ? (store ? stores.fed(store.key).fromStock : 0) : r.share;
    pays += r.perWeek * paid * r.pricePerUnit;
    const facts = STR.needs.facts(
      fmtDecimal(Math.round(r.perWeek * 10) / 10),
      r.days === null
        ? null
        : r.days >= 10 || r.days < 0.1
          ? fmtInt(Math.floor(r.days))
          : fmtDecimal(r.days, 1),
      fmtMoney(r.pricePerUnit),
    );
    if (r.met) return line(r, facts, '');
    const without = lacking.filter((l) => l.lacks.includes(r.cargo));
    const since = short.find(([id, need]) => id === town.id && need === r.id)?.[2] ?? 0;
    const worst = Math.max(0, ...without.map((l) => l.h.unmetDays ?? 0));
    return line(
      r,
      facts,
      warnLine(
        since,
        worst,
        without.some((l) => canLose(l.h, houses)),
      ),
    );
  });
  return {
    rows: out,
    warn: '',
    pays: STR.needs.weekly(fmtMoney(pays)),
    next: nextNeedLine(Math.max(0, ...list.map((h) => h.level))),
    power: null,
  };
}

/** One house's needs, short; null for a house that is not finished or has no needs. */
export function houseNeedsView(houses: HouseRegistry, h: House): NeedsView | null {
  if (!houses.needs.on || !houses.finished(h)) return null;
  const { needs, lacks } = houses.needs.houseNeeds(h);
  const worst = h.unmetDays ?? 0;
  // the house's days without count every need alike, so they are said once
  // the house's days without count every need alike, so they are said once
  const rows = needs.map((r) => line(r, '', ''));
  const asksPower = shownNeeds().some((n) => n.good === 'power' && n.fromLevel <= h.level);
  const current = asksPower && houses.powered(h.x, h.y);
  return {
    rows,
    warn: lacks.length ? warnLine(worst, worst, canLose(h, houses)) : '',
    pays: '',
    next: h.level < houses.maxLevel ? nextNeedLine(h.level) : '',
    power: asksPower
      ? {
          ok: current,
          text: current
            ? STR.needs.powered
            : STR.needs.unpowered(
                DECOR_DEFS.find((d) => d.id === 'power_line')?.name ?? '',
                BUILDING_DEFS.find((d) => d.id === 'substation')?.name ?? '',
              ),
        }
      : null,
  };
}
