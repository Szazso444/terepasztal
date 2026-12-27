/**
 * What the outliner and the train panel say about a train, as plain data read from its fields:
 * DOM-free, so Node tests read it from literals. A field the simulation has no number for is not
 * here; nothing is made up.
 */
import { levelMul } from '../gacha/items';
import { contractTitle } from '../sim/contracts';
import { climbSpeedFactor } from '../sim/researchEffects';
import { daySeconds } from '../sim/rules';
import type { TrainState, TripStats } from '../sim/trains';
import { ENGLISH, STR } from '../strings';
import type { BuildIcon } from './buildIcons';
import { noteText } from './noteText';
import type { TrainNote } from './trainNote';
import { fmtDecimal, fmtDuration, fmtMoney } from './numberFormat';

/** A status's weight, drawn in the alert bar's `sev-` colours and the good green. */
export type Sev = 'good' | 'info' | 'attention' | 'problem' | 'critical';

/** A word or two on a status, with its icon. */
export interface Chip {
  sev: Sev;
  icon: BuildIcon;
  text: string;
}

/** The fields of a train this file reads. */
export interface TrainFacts {
  state: TrainState;
  blocked: boolean;
  /** its head is under the ground (`Train.headBelow`) */
  headBelow?: boolean;
  route: readonly number[];
  routeIndex: number;
  detour: number | null;
  wagons: readonly {
    cargo: string | null;
    amount: number;
    level: number;
    def: { capacity: number };
  }[];
  hasSteam: boolean;
  hasDiesel: boolean;
  hasElectric: boolean;
  coal: number;
  coalCap: number;
  coalRate: number;
  water: number;
  waterCap: number;
  waterRate: number;
  oilKind: string;
  oil: number;
  oilCap: number;
  oilRate: number;
  battery: number;
  batteryCap: number;
  powerRate: number;
  rangeTiles: number;
  lastTrip: TripStats | null;
  /** the loop being run; a train of the game has one, a literal in a test may leave it out */
  trip?: TripStats | null;
  freeSpeed: number;
  maxSpeed: number;
  loadFactor: number;
  holding: boolean;
  pathTotal: number;
  pathProgress: number;
  lastMessage: string;
  hungry: boolean;
  /** an atomic engine of it stands for want of fuel rods */
  outOfRods?: boolean;
  job: { name: string; destId: number } | null;
  jobs: readonly { name: string; destId: number }[];
  maintaining: boolean;
  maint: object | null;
  parkAt: object | null;
}

/** A tank this few tiles from empty reads as low. */
export const LOW_TANK_TILES = 8;

const CHIP: Record<TrainState, Pick<Chip, 'sev' | 'icon'>> = {
  moving: { sev: 'good', icon: 'play' },
  loading: { sev: 'good', icon: 'cargo' },
  waiting: { sev: 'attention', icon: 'clock' },
  yielding: { sev: 'attention', icon: 'clock' },
  repairing: { sev: 'good', icon: 'repair' },
  idle: { sev: 'info', icon: 'clock' },
  noRoute: { sev: 'problem', icon: 'rail' },
  overweight: { sev: 'problem', icon: 'alert' },
  stranded: { sev: 'critical', icon: 'alert' },
  noFuel: { sev: 'critical', icon: 'fuel' },
  noPower: { sev: 'critical', icon: 'fuel' },
};

/**
 * A train's status in a word. A train that stands for good (`stuck`, its seconds, null if it does
 * not) says so over what holds it, but not over the state that stopped it.
 */
export function trainChip(
  t: Pick<TrainFacts, 'state' | 'blocked' | 'headBelow'>,
  stuck: number | null,
): Chip {
  const chip = surfaceChip(t, stuck);
  return t.headBelow ? { ...chip, text: STR.outliner.below(chip.text) } : chip;
}
function surfaceChip(t: Pick<TrainFacts, 'state' | 'blocked'>, stuck: number | null): Chip {
  const held = t.blocked && t.state === 'moving';
  const plain = t.state === 'moving' || t.state === 'waiting' || t.state === 'yielding';
  if (stuck !== null && plain) return { sev: 'critical', icon: 'alert', text: STR.outliner.stuck };
  if (held) return { sev: 'attention', icon: 'clock', text: STR.outliner.status.held };
  return { ...CHIP[t.state], text: STR.outliner.status[t.state] };
}

/**
 * The station the train is bound for: a service stop goes before the scheduled one. A maintenance
 * train is bound for the track: the stops it keeps for later are not where it is going.
 */
export function nextStopId(
  t: Pick<TrainFacts, 'detour' | 'route' | 'routeIndex' | 'maintaining'>,
): number | null {
  if (t.detour !== null) return t.detour;
  if (t.maintaining) return null;
  return t.route.length ? t.route[t.routeIndex % t.route.length] : null;
}

/** What a maintenance train is doing, in place of its load and route; null for any other train. */
export function workLine(
  t: Pick<TrainFacts, 'detour' | 'maintaining' | 'maint' | 'parkAt' | 'state'>,
): string | null {
  if (!t.maintaining || t.detour !== null) return null;
  const say = STR.outliner.work;
  if (t.state === 'repairing') return say.repairing;
  if (t.maint) return say.toJob;
  return t.parkAt && t.state === 'moving' ? say.toWait : say.waiting;
}

/** The stop before the one it is bound for; none on a route of one stop. */
export function lastStopId(t: Pick<TrainFacts, 'route' | 'routeIndex'>): number | null {
  const n = t.route.length;
  return n < 2 ? null : t.route[(t.routeIndex + n - 1) % n];
}

/** What it carries, a line per good, in the order of its wagons; a crumb that would read 0 is none. */
export function cargoOf(t: Pick<TrainFacts, 'wagons'>): { res: string; amount: number }[] {
  const by = new Map<string, number>();
  for (const w of t.wagons)
    if (w.cargo && w.amount > 0) by.set(w.cargo, (by.get(w.cargo) ?? 0) + w.amount);
  return [...by].filter(([, amount]) => amount >= 0.5).map(([res, amount]) => ({ res, amount }));
}

/** What its wagons can hold in all. */
export function capacityOf(t: Pick<TrainFacts, 'wagons'>): number {
  return t.wagons.reduce((n, w) => n + w.def.capacity * levelMul(w.level), 0);
}

/** How full its wagons are, 0 to 1; 0 with no wagons. */
export function loadShare(t: Pick<TrainFacts, 'wagons'>): number {
  const cap = capacityOf(t);
  return cap > 0 ? Math.min(1, t.wagons.reduce((n, w) => n + w.amount, 0) / cap) : 0;
}

/** One tank of the train. */
export interface Tank {
  /** the resource, which names its icon */
  res: string;
  have: number;
  cap: number;
  /** whole tiles it lasts; null when the engine burns none of it */
  tiles: number | null;
  low: boolean;
}

/** Only the tanks this train has: a diesel shows oil, an electric train its battery carts. */
export function tanksOf(t: TrainFacts): Tank[] {
  const tank = (res: string, have: number, cap: number, rate: number): Tank => ({
    res,
    have,
    cap,
    tiles: rate > 0 ? Math.floor(have / rate) : null,
    low: have < rate * LOW_TANK_TILES,
  });
  const out: Tank[] = [];
  if (t.hasSteam && t.coalCap > 0) out.push(tank('coal', t.coal, t.coalCap, t.coalRate));
  if (t.hasSteam && t.waterCap > 0) out.push(tank('water', t.water, t.waterCap, t.waterRate));
  if (t.hasDiesel && t.oilCap > 0) out.push(tank(t.oilKind, t.oil, t.oilCap, t.oilRate));
  if (t.batteryCap > 0) out.push(tank('power', t.battery, t.batteryCap, t.powerRate));
  return out;
}

/** Days of the last whole loop; null before the first one closes. */
function loopDays(trip: TripStats | null): number | null {
  if (!trip || trip.endedAt <= trip.startedAt) return null;
  return (trip.endedAt - trip.startedAt) / daySeconds();
}

/** The last loop's income as a week's, as the loop's other flows are put; null before one. */
export function weeklyIncome(trip: TripStats | null): number | null {
  const days = loopDays(trip);
  return days === null ? null : (trip!.income / days) * 7;
}

/** A record of the last loop as weekly amounts, dust left out; null with nothing to show. */
export function weeklyFlow(
  trip: TripStats | null,
  rec: Record<string, number>,
  keep: (k: string) => boolean = () => true,
): { res: string; amount: number }[] | null {
  const days = loopDays(trip);
  if (days === null) return null;
  const out = Object.entries(rec)
    .filter(([k]) => keep(k))
    .map(([res, v]) => ({ res, amount: (v / days) * 7 }))
    .filter((f) => f.amount >= 0.05);
  return out.length ? out : null;
}

/** How far off the next stop is, along its path. */
export interface Arrival {
  tiles: number;
  /** game seconds, at the speed it last ran free at */
  seconds: number;
}

/**
 * The way left to the stop it runs to. Only a train running to a stop has one: a train that stands,
 * is held behind another or is making way has no such way to measure.
 */
export function arrivalOf(t: TrainFacts): Arrival | null {
  if (t.state !== 'moving' || t.blocked || t.holding || t.pathTotal <= 0) return null;
  const tiles = Math.max(0, t.pathTotal - t.pathProgress);
  const speed = t.freeSpeed > 0.01 ? t.freeSpeed : t.maxSpeed;
  return speed > 0 ? { tiles, seconds: tiles / speed } : null;
}

/** What the problem box offers. */
export type ProblemAction = 'refuel' | 'stops' | 'depot';

/** A train in trouble: what is wrong, in the simulation's own words, and what can be done. */
export interface Problem {
  sev: Sev;
  title: string;
  text: string;
  actions: ProblemAction[];
}

/** Whole hours in `sec` game seconds. */
const hoursIn = (sec: number) => Math.floor((sec / daySeconds()) * 24);

/** Notes that tell of a change of way, which a train that stands stuck has not made. */
const movedNote = (message: string) =>
  message === ENGLISH.trainNote.rerouted || message === ENGLISH.trainNote.detouring;

/** What is wrong with the train, the worst first; null with nothing wrong. */
export function problemOf(
  t: TrainFacts,
  stuck: number | null,
  /** the stop it is on its way to, when it has one: a lost route names it */
  nextStop: string | null = null,
): Problem | null {
  const P = STR.trainPanel.problem;
  const title = t.outOfRods ? STR.trainNote.noRods : STR.depot.state[t.state];
  const note = noteText(t.lastMessage);
  switch (t.state) {
    case 'noFuel':
      return {
        sev: 'critical',
        title,
        text: note || (t.outOfRods ? P.noRods : P.noFuel),
        // there is no tank to refuel from a distance: rods have to reach the depot's store
        actions: t.outOfRods ? ['stops'] : ['refuel', 'stops'],
      };
    case 'noPower':
      return {
        sev: 'critical',
        title,
        text: note ? `${note} ${P.noPower}` : P.noPower,
        actions: ['stops'],
      };
    case 'stranded':
      return { sev: 'critical', title, text: P.stranded, actions: [] };
    case 'noRoute':
      return {
        sev: 'problem',
        title,
        text: note || (nextStop ? P.noRouteTo(nextStop) : P.noRoute),
        actions: ['stops'],
      };
    case 'overweight':
      return { sev: 'problem', title, text: note || P.overweight, actions: ['depot'] };
    default:
  }
  if (stuck !== null)
    return {
      sev: 'critical',
      title: P.stuckFor(hoursIn(stuck)),
      // a note that says it moved ("rerouted around traffic") is false for a train that has not
      text: (movedNote(t.lastMessage) ? '' : note) || P.stuck,
      actions: ['stops'],
    };
  if (t.hungry) return { sev: 'attention', title: P.hungry, text: STR.train.hungry, actions: [] };
  return null;
}

/** The top speed under its load, and what is left of it on a climb. */
export function climbSpeed(t: Pick<TrainFacts, 'maxSpeed' | 'loadFactor'>): number {
  return t.maxSpeed * t.loadFactor * climbSpeedFactor();
}

/** A speed as the panels print it. */
export const fmtSpeed = (v: number) => `${fmtDecimal(v, 2)} ${STR.trainSide.tilesPerSec}`;

/** The contract it works, with how many wait behind it; null with none. */
export function jobLine(
  t: Pick<TrainFacts, 'job' | 'jobs'>,
  stationName: (id: number) => string | null,
): string | null {
  const job = t.job ?? t.jobs[0];
  if (!job) return null;
  const queued = t.jobs.length - (t.job ? 0 : 1);
  const line = STR.trainSide.onContract(contractTitle(job.name), stationName(job.destId) ?? '?');
  return queued > 0 ? `${line} · ${STR.trainSide.queuedContracts(queued)}` : line;
}

/** A good on board, against what the wagons can hold. */
export interface CargoLine {
  res: string;
  amount: number;
  /** percent of what the wagons hold */
  share: number;
}

/** A tank as the Overview tab prints it. */
export interface SupplyLine {
  res: string;
  /** percent full */
  share: number;
  tiles: number | null;
  low: boolean;
}

/** A week's flow of the last loop: its name, and what moved; null with nothing yet. */
export interface FlowLine {
  label: string;
  goods: { res: string; amount: string }[] | null;
}

/** The train panel's Overview tab: rounded as it is shown, so its text says when to draw again. */
export interface TrainOverview {
  chip: Chip;
  speed: string;
  topSpeed: string;
  next: string | null;
  arrival: string | null;
  problem: Problem | null;
  job: string | null;
  load: number;
  cargo: CargoLine[];
  supplies: SupplyLine[];
  /** what an electric engine draws from the grid; null without one */
  electric: string | null;
  range: string;
  income: string | null;
  /** what the last trip (or the one under way, until one has closed) set down, and what it earned */
  trip: TripLine | null;
  flows: FlowLine[];
  /** why it cannot load, or how its loading goes (`trainNote.ts`) */
  note?: TrainNote | null;
}

/** What a train delivered on a trip, what the goods were worth, and what it was paid. */
export interface TripLine {
  /** the trip is still under way: no loop has closed with a delivery yet */
  running: boolean;
  goods: { res: string; amount: number }[];
  /** the goods at their base price; null for none (people pay by the fare) */
  worth: string | null;
  /** money this train brought in on the trip (fares, a contract payout); null for none */
  paid: string | null;
}

/**
 * The trip a train's panel tells about: the last loop that closed, if it delivered or earned
 * anything, else the loop under way. A freight train earns no fare, so "what it delivered" and
 * "what that was worth" are the whole answer to "is this train doing anything".
 */
export function tripLine(t: Pick<TrainFacts, 'lastTrip' | 'trip'>): TripLine | null {
  const did = (s: TripStats | null | undefined): s is TripStats =>
    !!s && (s.income > 0 || s.paid > 0 || Object.values(s.delivered).some((v) => v >= 0.5));
  const last = did(t.lastTrip) ? t.lastTrip : null;
  const now = did(t.trip) ? t.trip : null;
  // a payment in the loop under way is shown when it happens, not when the loop closes
  const paidNow = !!now && now.income + now.paid > 0;
  const trip = paidNow ? now : (last ?? now);
  if (!trip) return null;
  return {
    running: trip === now,
    goods: Object.entries(trip.delivered)
      .filter(([, v]) => v >= 0.5)
      .map(([res, v]) => ({ res, amount: Math.round(v) })),
    worth: trip.worth > 0 ? fmtMoney(trip.worth) : null,
    paid: trip.income + trip.paid > 0 ? fmtMoney(trip.income + trip.paid) : null,
  };
}

const fmtAmount = (v: number) =>
  v >= 10 ? String(Math.round(v)) : fmtDecimal(Math.round(v * 10) / 10);

function flowLine(label: string, list: { res: string; amount: number }[] | null): FlowLine {
  return {
    label,
    goods: list && list.map((f) => ({ res: f.res, amount: fmtAmount(f.amount) })),
  };
}

/** Everything the Overview tab shows. `stuck` is the seconds it has stood; null if it has not. */
export function trainOverview(
  t: TrainFacts & { speed: number },
  stationName: (id: number) => string | null,
  stuck: number | null,
): TrainOverview {
  const next = nextStopId(t);
  const arrival = arrivalOf(t);
  const cap = capacityOf(t);
  const trip = t.lastTrip;
  const income = weeklyIncome(trip);
  return {
    chip: trainChip(t, stuck),
    speed: fmtSpeed(Math.round(t.speed * 10) / 10),
    topSpeed: fmtSpeed(t.maxSpeed),
    next: next === null ? null : stationName(next),
    arrival:
      arrival && STR.trainPanel.arrival(Math.ceil(arrival.tiles), fmtDuration(arrival.seconds)),
    problem: problemOf(t, stuck, next === null ? null : stationName(next)),
    job: jobLine(t, stationName),
    load: Math.round(loadShare(t) * 100),
    cargo: cargoOf(t).map((g) => ({
      res: g.res,
      amount: Math.round(g.amount),
      share: cap > 0 ? Math.round((g.amount / cap) * 100) : 0,
    })),
    supplies: tanksOf(t).map((k) => ({
      res: k.res,
      share: k.cap > 0 ? Math.round((k.have / k.cap) * 100) : 0,
      tiles: k.tiles,
      low: k.low,
    })),
    electric: t.hasElectric ? `${fmtDecimal(t.powerRate, 2)} ${STR.trainSide.perTile}` : null,
    range:
      t.rangeTiles === Infinity
        ? STR.trainPanel.unlimited
        : STR.trainPanel.tiles(Math.floor(t.rangeTiles)),
    income: income === null ? null : fmtMoney(income),
    trip: tripLine(t),
    flows: [
      flowLine(
        STR.trainSide.consumes,
        weeklyFlow(trip, trip?.fuel ?? {}, (k) => !k.startsWith('refuel_')),
      ),
      flowLine(STR.trainSide.collects, weeklyFlow(trip, trip?.loaded ?? {})),
      flowLine(STR.trainSide.delivers, weeklyFlow(trip, trip?.delivered ?? {})),
    ],
  };
}
