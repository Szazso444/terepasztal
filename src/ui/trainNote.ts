import { levelMul } from '../gacha/items';
import { daySeconds, weekSeconds } from '../sim/rules';
import type { Station } from '../sim/stations';
import { MAX_DWELL_FULL, type StopPlan, type Train, type TrainState } from '../sim/trains';
import { STR } from '../strings';
import { fmtDuration } from './numberFormat';
import { namesRich } from './resTokens';

/**
 * One line under a train's status that answers the two things a new player cannot see: why a train
 * never loads ("No wagon for wheat") and how a loading train is doing (how full, when it leaves).
 * Plain data in, plain data out: tested from literals under Node.
 */

export interface NoteWagon {
  cargo: string | null;
  amount: number;
  level: number;
  def: { capacity: number; accepts?: readonly string[] };
}

export interface NoteFacts {
  state: TrainState;
  wagons: readonly NoteWagon[];
  /** game seconds in the state */
  stateTime: number;
  /** the stations of the route, in order; empty for a train that picks its own */
  route: readonly number[];
  /** the station it stands at, and the stop it was given there */
  hereId: number | null;
  stop: Pick<StopPlan, 'waitFull' | 'load' | 'maxDwell' | 'firstDwell'> | null;
  /** the longest it waits for full wagons where the stop sets no limit (`Train.fullWait`) */
  fullWait?: number;
  /** it has not yet been round once: `firstDwell` holds */
  firstRound?: boolean;
  /** held up by the train ahead of it, which it names; null when nothing holds it or it is not known */
  behind?: { name: string; loading: boolean } | null;
}

/** What the note asks of the world. */
export interface NoteEnv {
  produced(stationId: number): readonly string[];
  /** units of a cargo in the station's hands now */
  stored(stationId: number, cargo: string): number;
  /** units of a cargo the station makes per game second */
  perSecond(stationId: number, cargo: string): number;
}

export interface TrainNote {
  /** warn: the train cannot do its job; info: it is working */
  tone: 'warn' | 'info';
  text: string;
  /** how full the wagons are, 0 to 1; null when the note is not about loading */
  fill: number | null;
}

/** The goods named, each with its icon where the note is drawn (`noteLine`). */
const names = (cargo: readonly string[]) => namesRich(cargo);

/** What a station makes per game second of a cargo it produces: the rate its tick adds. */
export function outputPerSecond(st: Station, produced: number): number {
  if (produced <= 0 || st.closed) return 0;
  return (
    ((st.productionPerWeek * st.productionMul) / weekSeconds() + st.visitorsPerDay / daySeconds()) /
    produced
  );
}

export function trainNote(f: NoteFacts, env: NoteEnv): TrainNote | null {
  const holders = f.wagons.filter((w) => w.def.capacity > 0);
  // a train on a schedule that makes goods at a stop, and no wagon that takes any of them
  if (f.route.length >= 2 && f.state !== 'idle') {
    const made = [...new Set(f.route.flatMap((id) => env.produced(id)))];
    const carrying = f.wagons.some((w) => w.cargo && w.amount > 0.5);
    if (
      made.length > 0 &&
      !carrying &&
      !holders.some((w) => (w.def.accepts ?? []).some((c) => made.includes(c)))
    )
      return { tone: 'warn', text: STR.train.noWagonFor(names(made)), fill: null };
  }
  // the amber "Held": it says whom it waits for, so the wait is not a mystery
  if (f.behind)
    return {
      tone: 'info',
      text: f.behind.loading
        ? STR.train.waitingBehindLoading(f.behind.name)
        : STR.train.waitingBehind(f.behind.name),
      fill: null,
    };
  if (f.state !== 'loading' || f.hereId === null || f.stop?.load === 'none') return null;
  const made = env.produced(f.hereId);
  const options = holders.filter((w) => (w.def.accepts ?? []).some((c) => made.includes(c)));
  const cap = options.reduce((n, w) => n + w.def.capacity * levelMul(w.level), 0);
  if (cap <= 0) return null;
  const have = options.reduce((n, w) => n + (w.cargo && made.includes(w.cargo) ? w.amount : 0), 0);
  const fill = Math.min(1, have / cap);
  const cargo = names(made.filter((c) => options.some((w) => (w.def.accepts ?? []).includes(c))));
  const head = STR.train.loadingFill(Math.round(have), Math.round(cap), cargo);
  if (!f.stop?.waitFull || fill >= 1) return { tone: 'info', text: head, fill };
  // it waits for full wagons, but never past its limit: the leaving time is the sooner of the two
  const rate = made.reduce((n, c) => n + env.perSecond(f.hereId!, c), 0);
  const most =
    (f.firstRound && f.stop.firstDwell) ||
    (f.stop.maxDwell && f.stop.maxDwell > 0 ? f.stop.maxDwell : (f.fullWait ?? MAX_DWELL_FULL));
  const limit = most - f.stateTime;
  const toFull = rate > 0 ? (cap - have) / rate : Infinity;
  const left = Math.max(0, Math.min(limit, toFull));
  return { tone: 'info', text: `${head} · ${STR.train.leavesIn(fmtDuration(left))}`, fill };
}

/**
 * The train a held train waits for: the one the traffic control holds it behind (`blockedBy`, or
 * the train whose claim stops it). Null when nothing names it, or the train is not held.
 */
export function behindOf(
  t: Pick<Train, 'state' | 'blocked' | 'blockedBy' | 'claimBlocker' | 'id'>,
  byId: (id: number) => Pick<Train, 'name' | 'state' | 'blocked' | 'id'> | undefined,
): { name: string; loading: boolean } | null {
  // the amber state: held means blocked while moving (`stateText`)
  if (!(t.blocked && t.state === 'moving')) return null;
  const id = t.blockedBy ?? t.claimBlocker;
  const other = id === null ? undefined : byId(id);
  if (!other || other.id === t.id) return null;
  return { name: other.name, loading: other.state === 'loading' };
}

/** The facts of a train, and the world around it, as the note reads them. */
export function noteFactsOf(t: Train, byId?: (id: number) => Train | undefined): NoteFacts {
  const hereId = t.atStation?.id ?? null;
  return {
    behind: byId ? behindOf(t, byId) : null,
    state: t.state,
    wagons: t.wagons,
    stateTime: t.stateTime,
    route: t.mode === 'schedule' ? t.program.map((s) => s.stationId) : [],
    hereId,
    stop: hereId === null ? null : (t.schedule.find((s) => s.stationId === hereId) ?? null),
    fullWait: t.fullWait,
    firstRound: !t.lastTrip,
  };
}

export function noteEnvOf(stationById: (id: number) => Station | undefined): NoteEnv {
  const at = (id: number) => stationById(id);
  return {
    produced: (id) => at(id)?.producedCargo() ?? [],
    stored: (id, c) => at(id)?.stored(c) ?? 0,
    perSecond: (id, _c) => {
      const st = at(id);
      return st ? outputPerSecond(st, st.producedCargo().length) : 0;
    },
  };
}

/** The note of a train on the map. */
export function trainNoteOf(
  t: Train,
  stationById: (id: number) => Station | undefined,
  byId?: (id: number) => Train | undefined,
): TrainNote | null {
  return trainNote(noteFactsOf(t, byId), noteEnvOf(stationById));
}
